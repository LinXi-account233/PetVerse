/* =============================================================================
 * brain.js —— 决策层（宠物"想做什么"）
 * -----------------------------------------------------------------------------
 * 三件事：
 *   1. 需求推进（needs）
 *   2. 打分选行为：score = Σ 权重×紧迫度 × 距离衰减 × 新鲜度
 *   3. 行为栈：执行、完成、被打断
 *
 * 两条关键规则（按设计约定实现）：
 *   · 交互频率由体力决定：interval = 1.4 / (0.25 + 0.85×energy)，越有劲越频繁
 *   · 打断概率由好奇度决定：p = curiosity^1.5 × novelty
 *
 * 这里没有任何"猫""狗""石头"的字样，只有标签、动词和数值。
 * ========================================================================== */
(function (global) {
  'use strict';

  const BASE_INTERVAL = 1.4;   // 基准决策间隔（秒）
  const NOVELTY_WINDOW = 30;   // 新鲜度窗口（秒）
  const INTERRUPT_TICK = 0.25; // 打断检查频率
  const INTERRUPT_MARGIN = 1.15; // 新目标要比当前好 15% 才值得打断

  class Brain {
    /**
     * @param {Object} pet        world.pet
     * @param {Object} controller PetController
     * @param {Object} world      world 对象（要读 props / terrain）
     * @param {Object} registry   Affordance Registry
     * @param {Object} effects    EffectSystem
     */
    constructor(pet, controller, world, registry, effects) {
      this.pet = pet;
      this.ctrl = controller;
      this.world = world;
      this.reg = registry;
      this.fx = effects;

      this.needs = new global.PV.needs.Needs(pet.needsInit);
      pet.needs = this.needs;

      this.action = null;          // 当前行为 { entry, target, t, dur, score }
      this.timer = 0.8;            // 距离下次决策的秒数
      this.checkTimer = 0;         // 打断检查累计
      this.time = 0;

      this.cooldowns = new Map();  // "affId|targetId" -> 可再次使用的时间
      this.lastPlayed = new Map(); // targetId -> 上次交互时间

      this.log = [];               // 行为日志，UI 与答辩用
      this.stats = { started: 0, finished: 0, interrupted: 0 };
      this.lastDecision = null;

      // 防抖：打断后短暂禁止再次打断，并让"下一次要打断"的门槛逐步提高。
      // 否则会出现死循环：好奇度高→频繁打断→行为永远做不完→好奇度降不下来。
      this.interruptCooldown = 0;
      this.consecutiveInterrupts = 0;
    }

    /* ---------------- 主循环 ---------------- */
    update(dt) {
      this.time += dt;
      this.needs.update(dt);
      if (this.interruptCooldown > 0) this.interruptCooldown -= dt;

      if (this.action) {
        this.progress(dt);
      } else {
        this.timer -= dt;
        if (this.timer <= 0) this.decide();
      }
    }

    /** 交互间隔：体力越高越短（见设计 §7.1） */
    interval() {
      const e = this.needs.energy;
      return Math.max(0.5, Math.min(6.0, BASE_INTERVAL / (0.25 + 0.85 * e)));
    }

    /* ---------------- 决策 ---------------- */
    decide() {
      const best = this.best(null);
      if (!best) {
        // 没得玩：不强制站住，交给控制器自己闲逛，看起来更自然
        this.timer = this.interval() * 0.6;
        return;
      }
      this.start(best);
    }

    /** 给所有行为 × 所有目标打分，取最高 */
    best(excludeAffId) {
      const urgency = this.needs.urgency();
      const all = this.reg.all();
      let best = null;
      for (let i = 0; i < all.length; i++) {
        const entry = all[i];
        if (excludeAffId && entry.id === excludeAffId) continue;
        const targets = this.candidates(entry);
        for (let j = 0; j < targets.length; j++) {
          const tgt = targets[j];
          const s = this.score(entry, tgt, urgency);
          if (s > 0 && (!best || s > best.score)) {
            best = { entry: entry, target: tgt, score: s, dist: this.distTo(tgt) };
          }
        }
      }
      return best;
    }

    /** 目标候选：类别对、标签对、距离够 */
    candidates(entry, ignoreRange) {
      const req = entry.requires || {};

      // 先看宠物自己够不够格（self / selfNone）
      if (req.self && !this.pet.tags.hasAll(req.self)) return [];
      if (req.selfNone && !this.pet.tags.hasNone(req.selfNone)) return [];

      const kinds = (entry.select && entry.select.kinds) || ['prop'];
      const range = (entry.select && entry.select.range) || 2.0;
      const pool = [];
      if (kinds.indexOf('prop') >= 0 && this.world.props) pool.push.apply(pool, this.world.props);
      if (kinds.indexOf('terrain') >= 0) pool.push.apply(pool, this.world.terrain);

      const out = [];
      for (let i = 0; i < pool.length; i++) {
        const e = pool[i];
        // requires.target / targetNone 是"标签数组"，all-of / none-of 语义
        if (req.target && !e.tags.hasAll(req.target)) continue;
        if (req.targetNone && !e.tags.hasNone(req.targetNone)) continue;
        // 审计时忽略距离：只要世界里存在这样的物体，就说明"这条行为不是死的"
        if (!ignoreRange && this.distTo(e) > range) continue;
        out.push(e);
      }
      return out;
    }

    /** 宠物到目标的距离（地形按盒面算，避免大块地形永远太远） */
    distTo(entity) {
      const p = this.pet.body.position;
      const b = entity.body.position;
      if (entity.kind === 'terrain' && entity.size) {
        const dx = Math.max(Math.abs(p.x - b.x) - entity.size[0] / 2, 0);
        const dz = Math.max(Math.abs(p.z - b.z) - entity.size[2] / 2, 0);
        return Math.hypot(dx, dz);
      }
      return Math.hypot(p.x - b.x, p.z - b.z);
    }

    /**
     * 打分。
     *   score = Σ 动机权重 × 紧迫度
     *         × 距离衰减
     *         × 新鲜度
     *         × 冷却（在冷却中直接为 0）
     */
    score(entry, target, urgency) {
      if (this.onCooldown(entry, target)) return 0;

      let s = 0;
      const drive = entry.drive;
      for (const k in drive) s += drive[k] * (urgency[k] || 0);
      if (s <= 0) return 0;

      const range = (entry.select && entry.select.range) || 2.0;
      const prox = Math.max(0.15, 1 - this.distTo(target) / range);
      return s * prox * this.novelty(target);
    }

    /** 新鲜度：刚玩过的物体分数衰减，防止一直玩同一个 */
    novelty(target) {
      const last = this.lastPlayed.get(target.id);
      if (last === undefined) return 1;
      const age = this.time - last;
      return Math.max(0.2, Math.min(1, 1 - age / NOVELTY_WINDOW));
    }

    onCooldown(entry, target) {
      const key = entry.id + '|' + target.id;
      const until = this.cooldowns.get(key);
      return until !== undefined && this.time < until;
    }

    /* ---------------- 行为生命周期 ---------------- */
    start(cand) {
      const entry = cand.entry;
      this.action = {
        entry: entry,
        target: cand.target,
        t: 0,
        dur: entry.timing.duration,
        score: cand.score,
        walked: 0
      };
      this.stats.started++;
      this.ctrl.goTo(cand.target.body.position.x, cand.target.body.position.z,
                     (entry.select && entry.select.range ? entry.select.range * 0.45 : 0.9));
      this._log(entry, cand.target, cand.score, 'start');
    }

    progress(dt) {
      const a = this.action;
      const stop = (a.entry.select && a.entry.select.range ? a.entry.select.range * 0.45 : 0.9);
      const d = this.distTo(a.target);

      if (d > stop) {
        // 还在路上：继续走，动作时间不累加
        this.ctrl.goTo(a.target.body.position.x, a.target.body.position.z, stop);
        a.walked += dt;
        if (a.walked > 6) this.abandon(null, '走不过去');   // 兜底，防止卡死
        return;
      }

      // 到位：站住做动作
      this.ctrl.hold(a.dur - a.t);
      a.t += dt;

      // 打断检查（按固定频率，不要每帧随机）
      this.checkTimer += dt;
      if (this.checkTimer >= INTERRUPT_TICK) {
        this.checkTimer = 0;
        this.maybeInterrupt();
      }

      if (a.t >= a.dur) this.finish();
    }

    /**
     * 打断：好奇度越高越容易放弃手上的事（见设计 §7.2）
     *   p = curiosity^1.5 × novelty
     */
    maybeInterrupt() {
      const a = this.action;
      if (!a) return;
      if (this.interruptCooldown > 0) return;          // 刚打断过，先消停一会儿
      if (a.entry.timing && a.entry.timing.interruptible === false) return;
      if (a.t / a.dur > 0.8) return;    // 快做完了就别打断

      const cand = this.best(a.entry.id);
      if (!cand) return;
      // 连续打断会抬高门槛：第一次 1.15 倍，之后每次 +0.12，最多到 1.63 倍
      const margin = INTERRUPT_MARGIN + 0.12 * Math.min(this.consecutiveInterrupts, 4);
      if (cand.score <= a.score * margin) return;

      const p = Math.min(0.95, Math.pow(this.needs.curiosity, 1.5) * this.novelty(cand.target));
      if (Math.random() < p) this.abandon(cand, '被打断');
    }

    finish() {
      const a = this.action;
      this._applyEffects(a.entry, this.pet, a.target, 1);
      this._settle(a.entry, a.target);
      this.stats.finished++;
      this.consecutiveInterrupts = 0;
      this._log(a.entry, a.target, a.score, 'finish');
      this.action = null;
      this.timer = this.interval();
    }

    abandon(next, reason) {
      const a = this.action;
      if (!a) return;
      this.stats.interrupted++;
      this.consecutiveInterrupts++;
      // 打断也按 35% 结算需求：做了半截也是做了，
      // 这样好奇度会下降，不会陷入"越打断越想做、越做越被打断"的死循环
      this._applyEffects(a.entry, this.pet, a.target, 0.35);
      this.needs.apply({ mood: -0.03 });   // 被打断会有点挫败
      this.interruptCooldown = 1.2;
      this._log(a.entry, a.target, a.score, 'interrupt', reason);
      this.action = null;
      if (next) this.start(next);
      else this.timer = this.interval() * 0.5;
    }

    /** 结算完成后的冷却与新鲜度 */
    _settle(entry, target) {
      const cd = (entry.timing && entry.timing.cooldown) || 0;
      this.cooldowns.set(entry.id + '|' + target.id, this.time + Math.max(cd, entry.timing.duration));
      this.lastPlayed.set(target.id, this.time);
      const cost = entry.cost && entry.cost.energy;
      if (cost) this.needs.apply({ energy: -cost });
    }

    /* ---------------- 效果结算 ---------------- */
    _applyEffects(entry, self, target, scale) {
      const k = scale === undefined ? 1 : scale;
      const world = this.world;
      entry.effects.forEach((eff) => {
        const who = eff.target === 'self' ? self : (eff.target === 'target' ? target : null);

        if (eff.kind === 'needs') {
          if (!who) return;
          // 打断时按比例结算，所以这里要缩放
          const delta = {};
          for (const key in eff.needs) delta[key] = eff.needs[key] * k;
          if (who === self) this.needs.apply(delta);
          else if (who.needs) who.needs.apply(delta);
          return;
        }

        // 打断时不结算这三类"完成才有意义"的效果
        if (k < 1) return;

        if (eff.kind === 'status') {
          if (!who || !who.board) return;
          who.board.apply(eff.status);
          if (who.kind === 'terrain') world.applyEntityVisual(who);
          return;
        }

        if (eff.kind === 'tags') {
          if (!who) return;
          if (eff.add) who.tags.addAll(eff.add);
          if (eff.remove) eff.remove.forEach((t) => who.tags.remove(t));
          if (who.kind === 'terrain') world.applyEntityVisual(who);
          return;
        }

        if (eff.kind === 'physics') {
          if (!who || !who.body) return;
          const p = self.body.position, t = who.body.position;
          const dx = t.x - p.x, dz = t.z - p.z;
          const len = Math.hypot(dx, dz) || 1;
          const mag = Math.hypot(eff.impulse[0], eff.impulse[1], eff.impulse[2]) * 0.9;
          who.body.wakeUp();
          who.body.applyImpulse(
            new CANNON.Vec3((dx / len) * mag, eff.impulse[1], (dz / len) * mag),
            who.body.position
          );
          return;
        }

        if (eff.kind === 'vfx') {
          if (!who || !this.fx) return;
          const pos = who.mesh ? who.mesh.position.clone() : new THREE.Vector3();
          this.fx.spawn(eff.vfx, pos.add(new THREE.Vector3(0, 0.3, 0)), { scale: eff.scale || 1 });
        }
      });
    }

    _log(entry, target, score, result, note) {
      this.log.push({
        t: +this.time.toFixed(1),
        id: entry.id,
        name: entry.name,
        verb: entry.verb,
        target: target.name || target.id,
        result: result,
        score: +(score || 0).toFixed(2),
        note: note || ''
      });
      if (this.log.length > 200) this.log.shift();
    }

    /* ---------------- 审计：谁在生效、谁是死的 ---------------- */
    audit() {
      const rows = this.reg.all().map((entry) => {
        // 世界里有几个匹配物体（不看距离），以及此刻有几个在范围内
        const all = this.candidates(entry, true);
        const near = this.candidates(entry, false);
        const fired = this.log.some((l) => l.id === entry.id);
        return {
          id: entry.id,
          name: entry.name,
          verb: entry.verb,
          source: entry.source,
          targets: all.length,
          inRange: near.length,
          sample: all.length ? (all[0].name || all[0].id) : null,
          fired: fired
        };
      });
      return {
        total: rows.length,
        available: rows.filter((r) => r.targets > 0).length,
        neverFired: rows.filter((r) => r.targets > 0 && !r.fired).length,
        dead: rows.filter((r) => r.targets === 0 && !r.fired),
        rows: rows
      };
    }

    /** 给 UI 的一行摘要 */
    statusLine() {
      if (!this.action) return '发呆中';
      return this.action.entry.name + ' · ' + (this.action.target.name || this.action.target.id) +
             ' · ' + Math.round(this.action.t / this.action.dur * 100) + '%';
    }
  }

  global.PV.brain = { Brain, BASE_INTERVAL, NOVELTY_WINDOW };
})(window);
