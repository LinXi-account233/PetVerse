/* =============================================================================
 * pet.js —— 宠物控制器（PetVerse 的"行为层"）
 * -----------------------------------------------------------------------------
 * 三件事：
 *   1. 感知：用 Cannon 的射线向下探测，拿到脚下方块身上的标签
 *   2. 决策：有限状态机 Idle / Patrol / React —— 状态之间只按"感知结果 + 状态量"迁移
 *   3. 执行：把速度交给物理体，把外观交给 appearance.update
 *
 * 注意：这一段代码里同样没有任何"这是什么动物"的判断。
 * 它只问三件事：我脚下是什么标签？我身上挂什么状态？我还剩多少速度？
 * ========================================================================== */
(function (global) {
  'use strict';

  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

  /* ---------------------------------------------------------------------------
   * 接触阴影贴图：用 canvas 现画一张径向渐变，
   * 比依赖 shadowMap 更稳（换机器、换显卡都不会消失），也更快。
   * ------------------------------------------------------------------------ */
  function makeBlobTexture() {
    const size = 128;
    const cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const ctx = cv.getContext('2d');
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(20,28,26,0.55)');
    g.addColorStop(0.55, 'rgba(20,28,26,0.22)');
    g.addColorStop(1, 'rgba(20,28,26,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(cv);
    tex.minFilter = THREE.LinearFilter;
    return tex;
  }

  const STATE = { IDLE: 'Idle', PATROL: 'Patrol', REACT: 'React' };

  const STATE_LABEL = {
    Idle: '发呆',
    Patrol: '巡逻',
    React: '环境反应'
  };

  class PetController {
    /**
     * @param {Object} world     PV.world.loadWorldFromJSON 的返回值
     * @param {Object} engine    RuleEngine
     * @param {Object} effectSys EffectSystem
     */
    constructor(world, engine, effectSys) {
      this.world = world;
      this.pet = world.pet;
      this.body = world.pet.body;
      this.engine = engine;
      this.effects = effectSys;

      this.state = STATE.IDLE;
      this.stateTimer = 0.6;
      this.waypoint = null;
      this.facing = 0;          // 当前朝向（弧度）
      this.baseSpeed = 2.6;

      // 决策层接管时用：_busy = 正在执行一个动作，不要随机游走
      this._busy = false;
      this._busyTimer = 0;
      this.brain = null;

      // 抓取交互：用户用鼠标把宠物拎起来，拖到别处放下
      this.grabbed = false;
      this.grabY = 1.5;

      // 感知结果
      this.ground = null;       // 脚下实体
      this.contacts = [];       // 正在接触的实体（含脚下）

      // 供 UI 读取
      this.report = {
        state: STATE.IDLE,
        stateLabel: STATE_LABEL[STATE.IDLE],
        groundName: '—',
        speedRatio: 1,
        distance: 0
      };

      // 推理链回调：由 UI 注入
      this.onExplain = null;

      // 世界边界（取最大地形块的尺寸推断，避免宠物走出世界）
      this.bounds = this._computeBounds();

      // ---- 接触阴影：一张跟随宠物、随高度缩放的软贴图 ----
      this.shadow = new THREE.Mesh(
        new THREE.PlaneGeometry(1.9, 1.9),
        new THREE.MeshBasicMaterial({
          map: makeBlobTexture(),
          transparent: true,
          opacity: 0.55,
          depthWrite: false
        })
      );
      this.shadow.rotation.x = -Math.PI / 2;
      this.shadow.renderOrder = 1;
      world.group.parent.add(this.shadow);
    }

    _computeBounds() {
      let maxX = 4, maxZ = 4;
      this.world.terrain.forEach((t) => {
        if (!t.size) return;
        const halfX = t.body.position.x + t.size[0] / 2;
        const halfZ = t.body.position.z + t.size[2] / 2;
        maxX = Math.max(maxX, Math.abs(halfX) - 1.6);
        maxZ = Math.max(maxZ, Math.abs(halfZ) - 1.6);
      });
      return { x: maxX, z: maxZ };
    }

    /* ------------------------------------------------------------------
     * 感知：Cannon 射线向下探，取命中的刚体 -> 实体
     * ------------------------------------------------------------------ */
    senseGround() {
      const p = this.body.position;
      const from = new CANNON.Vec3(p.x, p.y + 0.3, p.z);
      const to = new CANNON.Vec3(p.x, p.y - 2.2, p.z);

      let best = null;
      let bestDist = Infinity;

      // 只对地形刚体做射线，天然排除了宠物自己
      for (let i = 0; i < this.world.terrain.length; i++) {
        const t = this.world.terrain[i];
        const result = new CANNON.RaycastResult();
        const ray = new CANNON.Ray(from, to);
        ray.intersectBody(t.body, result);
        if (result.hasHit && result.distance < bestDist) {
          bestDist = result.distance;
          best = t;
        }
      }
      this.ground = best;
      return best;
    }

    /** 接触检测：宠物中心落在某个地形块的平面范围内即视为"踩在上面" */
    senseContacts() {
      const p = this.body.position;
      const list = [];
      this.world.terrain.forEach((t) => {
        const half = V3(t.size[0] / 2, 0, t.size[2] / 2);
        const d = t.body.position;
        if (Math.abs(p.x - d.x) <= half.x + 0.35 && Math.abs(p.z - d.z) <= half.z + 0.35) {
          const top = d.y + t.size[1] / 2;
          if (p.y <= top + 0.9) list.push(t);
        }
      });
      this.contacts = list;
      return list;
    }

    /* ------------------------------------------------------------------
     * 决策：有限状态机
     * ------------------------------------------------------------------ */
    think(dt) {
      this.stateTimer -= dt;

      // ---- 环境反应优先级最高：一旦被规则挂了状态，先停下来"反应"一下 ----
      const speedMul = this.pet.board.speedMul();
      if (speedMul < 0.8 && this.state !== STATE.REACT) {
        this._enter(STATE.REACT, 1.1);
        return;
      }

      // ---- 决策层正在执行动作：站住，别自己乱跑 ----
      if (this._busy) {
        this._busyTimer -= dt;
        if (this._busyTimer > 0) return;
        this._busy = false;
      }

      switch (this.state) {
        case STATE.REACT:
          if (this.stateTimer <= 0) this._enter(STATE.PATROL, 0);
          break;

        case STATE.IDLE:
          if (this.stateTimer <= 0) {
            this.waypoint = this._pickWaypoint();
            this._enter(STATE.PATROL, 3.5);
          }
          break;

        case STATE.PATROL: {
          // 到达目标点 或 超时，就歇一会儿
          if (!this.waypoint) { this._enter(STATE.IDLE, 1.2); break; }
          const p = this.body.position;
          const d = Math.hypot(this.waypoint.x - p.x, this.waypoint.z - p.z);
          const stop = this.waypoint.stop || 0.7;
          if (d < stop || this.stateTimer <= 0) {
            this.waypoint = null;
            this._enter(STATE.IDLE, 0.8 + Math.random() * 1.4);
          }
          break;
        }
      }
    }

    /** 决策层：走到某个点（stop 为到达半径） */
    goTo(x, z, stop) {
      this._busy = false;
      this.waypoint = { x: x, z: z, stop: stop || 0.8 };
      this.state = STATE.PATROL;
      this.stateTimer = 8;
    }

    /** 决策层：原地做动作，暂时不要移动 */
    hold(t) {
      this._busy = true;
      this._busyTimer = Math.min(t || 0.5, 0.6);
      this.waypoint = null;
    }

    /* ------------------------------------------------------------------
     * 抓取交互：鼠标拎起宠物、拖动、放下。
     * 只改物理位置与速度，不碰任何"这是什么动物"的判断。
     * ------------------------------------------------------------------ */
    grab() {
      this.grabbed = true;
      this._busy = true;
      this._busyTimer = 1e9;          // 抓在手里期间禁止决策层接管
      this.waypoint = null;
      this.grabY = Math.max(this.body.position.y + 0.9, 1.3);
      this.body.velocity.set(0, 0, 0);
      this.body.angularVelocity.set(0, 0, 0);
    }

    /** 鼠标拖动时更新水平位置，竖直高度由 _updateGrabbed 固定 */
    grabMove(x, z) {
      if (!this.grabbed) return;
      this.body.position.x = x;
      this.body.position.z = z;
    }

    /** 松手：恢复自由，交给重力自然落地 */
    release() {
      if (!this.grabbed) return;
      this.grabbed = false;
      this._busy = false;
      this._busyTimer = 0;
      this.body.velocity.set(0, 0, 0);
      this.body.angularVelocity.set(0, 0, 0);
      this.state = STATE.IDLE;
      this.stateTimer = 0.4;
      if (this.shadow) this.shadow.material.opacity = 0.55;
    }

    /** 被抓在手里时的每帧表现：悬停、跟随、四脚离地 */
    _updateGrabbed(dt) {
      const body = this.body;
      // 高度锁定在拎起高度，速度清零，物理就不会把宠物往下拽
      body.position.y = this.grabY;
      body.velocity.set(0, 0, 0);
      body.angularVelocity.set(0, 0, 0);

      const p = body.position;
      this.pet.mesh.position.set(p.x, p.y - 0.42, p.z);
      this.pet.mesh.rotation.y = this.facing;

      // 用 rear 姿势表现"被拎起来"，视觉上四脚离地
      const visual = this.pet.board.visual();
      this.pet.appearance.update(dt, {
        verb: 'rear', moving: false, speedRatio: 0, visual: visual
      });
      this.effects.ambientTick(this.pet, dt, visual);

      // 悬空时影子淡出，落地后由正常逻辑恢复
      if (this.shadow) this.shadow.material.opacity = 0;

      this.report.state = STATE.IDLE;
      this.report.stateLabel = '被拎起来';
      this.report.groundName = '悬空';
      this.report.moving = false;
      this.report.speedRatio = 0;
    }

    _enter(state, timer) {
      this.state = state;
      this.stateTimer = timer;
      if (state === STATE.REACT) {
        // 反应动作：原地抖一下，并把速度归零（配合外观层的 wobble）
        this.body.velocity.x *= 0.2;
        this.body.velocity.z *= 0.2;
      }
    }

    _pickWaypoint() {
      // 优先朝"没走过"的随机点走，简单游荡，不需要导航网格
      return {
        x: (Math.random() * 2 - 1) * this.bounds.x,
        z: (Math.random() * 2 - 1) * this.bounds.z
      };
    }

    /* ------------------------------------------------------------------
     * 执行：把决策翻译成物理速度
     * ------------------------------------------------------------------ */
    move(dt) {
      const body = this.body;
      const p = body.position;

      // 速度 = 基础速度 × 状态修正 × 体温修正（体温越偏离适宜值越慢）
      const statusMul = this.pet.board.speedMul();
      const temp = this.pet.stats.temperature;
      const tempMul = Math.max(0.5, 1 - Math.abs(temp - 24) / 90);
      const speedRatio = Math.max(0, Math.min(1, statusMul * tempMul));

      let vx = 0, vz = 0;
      let moving = false;

      if (this.state === STATE.PATROL && this.waypoint) {
        const dx = this.waypoint.x - p.x;
        const dz = this.waypoint.z - p.z;
        const len = Math.hypot(dx, dz) || 1;
        const speed = this.baseSpeed * speedRatio;
        vx = (dx / len) * speed;
        vz = (dz / len) * speed;
        moving = len > 0.35;
        // 朝向平滑转向
        const targetFacing = Math.atan2(dx, dz);
        let diff = targetFacing - this.facing;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.facing += diff * Math.min(1, dt * 6);
      }

      // 直接给水平速度，垂直方向交给重力（这样上下台阶自然）
      body.velocity.x = vx;
      body.velocity.z = vz;

      this.report.speedRatio = speedRatio;
      this.report.moving = moving;
    }

    /* ------------------------------------------------------------------
     * 每帧主流程
     * ------------------------------------------------------------------ */
    update(dt) {
      // 被抓在手里：只跟随鼠标悬停，不感知、不决策、不自己乱走
      if (this.grabbed) { this._updateGrabbed(dt); return; }
      const ground = this.senseGround();
      this.senseContacts();
      this.think(dt);
      this.move(dt);

      // 规则结算：脚下 + 所有接触到的地形
      const targets = this.contacts.length ? this.contacts : (ground ? [ground] : []);
      targets.forEach((t) => this._evaluate(t));

      // 状态倒计时
      this.pet.board.tick(dt);

      // 同步渲染位置
      const p = this.body.position;
      this.pet.mesh.position.set(p.x, p.y - 0.42, p.z);
      this.pet.mesh.rotation.y = this.facing;

      // 接触阴影：贴在脚下方块的上表面，离地越高越淡越小
      if (this.shadow) {
        const gy = ground && ground.size
          ? ground.body.position.y + ground.size[1] / 2
          : 0.4;
        const h = Math.max(0, p.y - 0.42 - gy);
        this.shadow.position.set(p.x, gy + 0.012, p.z);
        const k = Math.max(0.5, 1 - h * 0.22);
        this.shadow.scale.set(k, k, k);
        this.shadow.material.opacity = 0.55 * Math.max(0.12, 1 - h * 0.4);
      }

      // 外观更新：动词给姿态层，visual 给颜色与抖动
      const visual = this.pet.board.visual();
      let verb = null;
      if (global.__PV_FORCE_POSE__) {
        // 调试/截图用：?pose=sniff 强制摆某个姿势，并让它站住
        verb = global.__PV_FORCE_POSE__;
        this._busy = true;
        this._busyTimer = 0.5;
        this.body.velocity.x *= 0.5;
        this.body.velocity.z *= 0.5;
      } else if (this.brain && this.brain.action) {
        verb = this.brain.action.entry.verb;
      } else if (this.report.moving) {
        verb = 'walk';
      }
      this.pet.appearance.update(dt, {
        verb: verb,
        moving: this.report.moving,
        speedRatio: this.report.speedRatio,
        visual: visual
      });

      // 持续型粒子（湿透滴水、燃烧冒火……）
      this.effects.ambientTick(this.pet, dt, visual);

      // 更新报告
      this.report.state = this.state;
      this.report.stateLabel = STATE_LABEL[this.state];
      this.report.groundName = ground ? ground.name : '悬空';
      this.report.speedRatio = this.report.speedRatio;
    }

    /** 结算一条"宠物 × 地形"的规则 */
    _evaluate(target) {
      const hits = this.engine.match(this.pet, target);
      if (!hits.length) return;

      hits.forEach((rule) => {
        this.engine.arm(rule, this.pet, target);

        const applied = [];
        // ---- 主体效果 ----
        (rule.then.a || []).forEach((spec) => {
          const r = this.pet.board.apply(spec);
          if (r.applied) applied.push(spec.label || spec.status);
          else if (r.cleared) applied.push('解除' + spec.clear);
        });
        // ---- 客体效果 ----
        (rule.then.b || []).forEach((spec) => {
          const r = target.board.apply(spec);
          if (r.applied) applied.push(target.name + '·' + (spec.label || spec.status));
        });
        // ---- 世界特效 ----
        (rule.then.world || []).forEach((fx) => {
          const pos = this.pet.mesh.position.clone().add(V3(0, 0.2, 0));
          this.effects.spawn(fx.vfx, pos, { scale: fx.scale || 1 });
        });

        // ---- 推理链 ----
        const chain = this.engine.explain(rule, this.pet, target);
        chain.effects = applied.length ? applied : ['状态刷新'];
        if (this.onExplain) this.onExplain(chain);
      });

      // 客体视觉需要刷新（锈蚀、沸腾的地面）
      this.world.terrain.forEach((t) => {
        if (t.board.active.size > 0) global.PV.world.applyEntityVisual(t, this.world.group.parent);
      });
    }
  }

  global.PV.pet = { PetController, STATE, STATE_LABEL };
})(window);
