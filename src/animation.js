/* =============================================================================
 * animation.js —— 姿态层（动词原语 -> 骨骼姿态）
 * -----------------------------------------------------------------------------
 * 设计：每个动词只负责算出"**目标姿态**"（一组数值），
 * 由 Animation 统一做平滑插值再贴到模型上。
 *
 * 好处有三：
 *   1. 新增动词 = 加一个纯函数，不用碰渲染
 *   2. 动作之间不会硬切，永远有过渡
 *   3. 行为表里写了没实现的动词，自动落到 fallback（走过去 + 点头），不会崩
 *
 * 姿态字段（全部是"相对静止姿态的偏移"）：
 *   bodyY/bodyZ      身体上下左右位移
 *   bodyPitch        俯仰（正=鼻子朝下）
 *   bodyRoll         侧倾
 *   squashY          压扁（sit 时压下去）
 *   headPitch/Yaw    头部俯仰与左右转
 *   tailWag/Pitch    尾巴摆动
 *   legAmp/legSpeed  四足摆动的幅度与频率
 *   legsFixed        直接指定四条腿的角度（优先级高于摆动）
 * ========================================================================== */
(function (global) {
  'use strict';

  function blank() {
    return {
      bodyY: 0, bodyZ: 0, bodyPitch: 0, bodyRoll: 0, squashY: 1,
      headPitch: 0, headYaw: 0, tailWag: 0, tailPitch: 0,
      legAmp: 0, legSpeed: 0, legsFixed: null
    };
  }

  /* ---------------------------------------------------------------------------
   * 动词表。每个函数签名：(时间t, 上下文ctx) -> 姿态
   * ctx = { speedRatio, moving }
   * ------------------------------------------------------------------------ */
  const ANIMS = {
    /** 发呆：呼吸感 + 偶尔甩尾 */
    idle: function (t) {
      const p = blank();
      p.bodyY = Math.sin(t * 2.0) * 0.022;
      p.headPitch = Math.sin(t * 0.8) * 0.07;
      p.headYaw = Math.sin(t * 0.45) * 0.12;
      p.tailWag = Math.sin(t * 1.5) * 0.15;
      return p;
    },

    /** 走路：四腿交替，身体起伏 */
    walk: function (t, c) {
      const p = blank();
      const sp = 0.6 + (c.speedRatio || 1) * 0.7;
      p.legSpeed = 10 * sp;
      p.legAmp = 0.55 * Math.max(0.4, c.speedRatio || 1);
      p.bodyY = Math.abs(Math.sin(t * 10 * sp)) * 0.035;
      p.bodyPitch = 0.04;
      p.tailWag = Math.sin(t * 5) * 0.22;
      return p;
    },

    /** 靠近：比走路更专注，头略前伸 */
    approach: function (t, c) {
      const p = ANIMS.walk(t, c);
      p.headPitch = 0.14 + Math.sin(t * 3) * 0.04;
      p.bodyPitch = 0.06;
      return p;
    },

    /** 绕圈：走路 + 侧倾，看起来像在打量 */
    circle: function (t, c) {
      const p = ANIMS.walk(t, c);
      p.bodyRoll = 0.16;
      p.headYaw = Math.sin(t * 1.8) * 0.35;
      return p;
    },

    /** 嗅：低头、贴近、小幅前后探 */
    sniff: function (t) {
      const p = blank();
      p.bodyY = -0.05;
      p.bodyPitch = 0.06;
      p.headPitch = 0.55 + Math.sin(t * 5) * 0.10;
      p.headYaw = Math.sin(t * 1.3) * 0.18;
      p.tailWag = Math.sin(t * 3) * 0.2;
      return p;
    },

    /** 推：低头前顶，一冲一冲 */
    push: function (t) {
      const p = blank();
      const shove = Math.max(0, Math.sin(t * 4.5));
      p.bodyPitch = 0.20;
      p.bodyZ = 0.06 + shove * 0.10;
      p.bodyY = -0.03;
      p.headPitch = 0.35;
      // 前腿撑住、后腿蹬地
      p.legsFixed = [-0.35 - shove * 0.25, -0.35 - shove * 0.25, 0.55, 0.55];
      return p;
    },

    /** 拨弄：一只前爪抬起挥动 */
    paw: function (t) {
      const p = blank();
      p.bodyPitch = 0.10;
      p.bodyY = -0.02;
      p.headPitch = 0.30;
      const swipe = Math.sin(t * 5.5);
      p.legsFixed = [-0.9 + swipe * 0.55, 0.15, 0.15, 0.15];
      return p;
    },

    /** 坐下：后半身沉下去，头抬起来 */
    sit: function (t) {
      const p = blank();
      p.bodyY = -0.24;
      p.bodyPitch = -0.16;
      p.squashY = 0.92;
      p.headPitch = -0.12 + Math.sin(t * 1.6) * 0.04;
      p.legsFixed = [-0.55, -0.55, -1.15, -1.15];
      p.tailWag = Math.sin(t * 2.2) * 0.25;
      return p;
    },

    /** 立起来：前身抬高、前爪悬空 */
    rear: function (t) {
      const p = blank();
      p.bodyPitch = -0.52;
      p.bodyY = 0.12 + Math.sin(t * 3) * 0.03;
      p.headPitch = -0.30;
      p.legsFixed = [-1.25 + Math.sin(t * 6) * 0.25, -1.25 + Math.sin(t * 6 + 1) * 0.25, -0.35, -0.35];
      p.tailWag = Math.sin(t * 4) * 0.3;
      return p;
    },

    /** 追：压低身体、高频迈步 */
    chase: function (t, c) {
      const p = blank();
      p.legSpeed = 17;
      p.legAmp = 0.72;
      p.bodyY = Math.abs(Math.sin(t * 17)) * 0.05;
      p.bodyPitch = 0.14;
      p.headPitch = 0.10;
      p.tailWag = Math.sin(t * 10) * 0.25;
      return p;
    },

    /** 啃：低头小幅快速点头，身体基本不动 */
    nibble: function (t) {
      const p = blank();
      p.bodyY = -0.06;
      p.bodyPitch = 0.10;
      p.headPitch = 0.75 + Math.sin(t * 9) * 0.12;
      p.legsFixed = [0.05, 0.05, 0.05, 0.05];
      return p;
    },

    /** 开心：原地蹦 */
    celebrate: function (t) {
      const p = blank();
      const hop = Math.max(0, Math.sin(t * 6.5));
      p.bodyY = hop * 0.16;
      p.bodyPitch = -0.08 * hop;
      p.headPitch = -0.18 * hop;
      p.tailWag = Math.sin(t * 15) * 0.45;
      p.legsFixed = [-0.4 * hop, -0.4 * hop, 0.3 * hop, 0.3 * hop];
      return p;
    },

    /** 逃：身体更低、步频更高、头往后收 */
    flee: function (t) {
      const p = blank();
      p.legSpeed = 19;
      p.legAmp = 0.8;
      p.bodyPitch = 0.18;
      p.headPitch = -0.22;
      p.bodyY = Math.abs(Math.sin(t * 19)) * 0.055;
      return p;
    },

    /** 兜底：没实现的动词走这个 —— 站住 + 轻微点头，看得出"在做点什么" */
    fallback: function (t) {
      const p = blank();
      p.bodyY = Math.sin(t * 2.4) * 0.025;
      p.bodyPitch = 0.08;
      p.headPitch = 0.22 + Math.sin(t * 4.5) * 0.16;
      p.tailWag = Math.sin(t * 2.8) * 0.2;
      return p;
    }
  };

  /**
   * 姿态播放器：负责插值与贴骨。
   * 所有数值都向目标姿态指数逼近，所以动词切换不会有跳变。
   */
  class Animation {
    constructor(parts) {
      this.parts = parts;
      this.verb = 'idle';
      this.t = 0;
      this.cur = blank();
      this.legs = [0, 0, 0, 0];
      this.speed = 12;   // 姿态插值速度
    }

    /** 切换动词；未注册的自动落到 fallback */
    play(verb) {
      const v = ANIMS[verb] ? verb : 'fallback';
      if (v === this.verb) return;
      this.verb = v;
      this.t = 0;
    }

    /** 当前动词是否走的是兜底动画（可选：给审计面板用） */
    isFallback() {
      return this.verb === 'fallback';
    }

    update(dt, ctx) {
      this.t += dt;
      const fn = ANIMS[this.verb] || ANIMS.fallback;
      const tgt = fn(this.t, ctx || {});

      // ---- 标量插值 ----
      const k = Math.min(1, dt * this.speed);
      for (const key in this.cur) {
        if (key === 'legsFixed') continue;
        const to = tgt[key] === undefined ? 0 : tgt[key];
        this.cur[key] += (to - this.cur[key]) * k;
      }

      // ---- 四条腿 ----
      const legs = this.parts.legs || [];
      for (let i = 0; i < legs.length; i++) {
        let target;
        if (tgt.legsFixed && tgt.legsFixed[i] !== undefined) {
          target = tgt.legsFixed[i];
        } else {
          const phase = legs[i].userData.phase || 0;
          target = Math.sin(this.t * tgt.legSpeed + phase) * tgt.legAmp;
        }
        this.legs[i] += (target - this.legs[i]) * Math.min(1, dt * 16);
      }

      this._apply();
    }

    _apply() {
      const p = this.parts;
      const c = this.cur;
      p.pivot.position.y = c.bodyY;
      p.pivot.position.z = c.bodyZ;
      p.pivot.rotation.x = c.bodyPitch;
      p.pivot.rotation.z = c.bodyRoll;
      p.pivot.scale.y = c.squashY;

      if (p.head) {
        p.head.rotation.x = c.headPitch;
        p.head.rotation.y = c.headYaw;
      }
      if (p.tail) {
        p.tail.rotation.x = 0.4 + c.tailPitch;
        p.tail.rotation.y = c.tailWag;
      }
      if (p.legs) {
        for (let i = 0; i < p.legs.length; i++) {
          p.legs[i].rotation.x = this.legs[i];
        }
      }
    }
  }

  global.PV.animation = { ANIMS, Animation };
})(window);
