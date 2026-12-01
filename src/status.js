/* =============================================================================
 * status.js —— 状态系统（PetVerse 的"中间层"）
 * -----------------------------------------------------------------------------
 * 规则命中后不会直接改渲染代码，而是给实体挂一个"状态"：
 *
 *   status = { status:'wet', label:'湿透', tags:['state:wet'],
 *              duration:9, mods:{speed:0.55},
 *              visual:{ tint:0x6fb6ff, wobble:1.6, particle:'drip' },
 *              stats:{ moisture:0.6 } }
 *
 * 状态做三件事，且只有这三件：
 *   1. 往实体的标签集合里塞标签（于是可以被下一条规则再次匹配 —— 链式涌现）
 *   2. 提供数值修正（速度倍率）与外观指令（色偏、抖动、粒子）
 *   3. 兜住持续时间，到点自动摘掉标签
 *
 * 渲染层不认识 "wet" 这个词，它只认识 tint / wobble / particle。
 * 想加新状态？在规则表里写一条，不需要改这里，也不需要改渲染。
 * ========================================================================== */
(function (global) {
  'use strict';

  class StatusBoard {
    constructor(entity) {
      this.entity = entity;
      this.active = new Map();   // statusId -> 状态实例
      this.onChange = null;      // 变化回调，用于 UI 刷新
    }

    /**
     * 挂载一个状态。已存在则只续时间，不重复加标签。
     * 支持 { clear: 'wet' } 这种"摘状态"的指令（用于蒸发）。
     */
    apply(spec) {
      // ---- 清除型指令 ----
      if (spec.clear) {
        const changed = this.clear(spec.clear);
        return { applied: false, cleared: changed };
      }
      // ---- 叠加型指令 ----
      const exist = this.active.get(spec.status);
      if (exist) {
        exist.expire = Math.max(exist.expire, spec.duration || 5);
        return { applied: false, refreshed: true };
      }
      const st = Object.assign({}, spec, { expire: spec.duration || 5 });
      this.active.set(spec.status, st);

      if (spec.tags) this.entity.tags.addAll(spec.tags);
      if (spec.stats) {
        for (const k in spec.stats) {
          const base = this.entity.stats[k] === undefined ? 0 : this.entity.stats[k];
          this.entity.stats[k] = base + spec.stats[k];
        }
      }
      this._changed();
      return { applied: true, status: st };
    }

    /** 摘掉一个状态，并回收它带来的标签（别的状态也在用就保留） */
    clear(statusId) {
      const st = this.active.get(statusId);
      if (!st) return false;
      this.active.delete(statusId);
      if (st.tags) {
        st.tags.forEach((tag) => {
          const stillUsed = Array.from(this.active.values())
            .some((other) => other.tags && other.tags.indexOf(tag) >= 0);
          if (!stillUsed) this.entity.tags.remove(tag);
        });
      }
      this._changed();
      return true;
    }

    clearAll() {
      this.active.forEach((st) => this.clear(st.status));
    }

    /** 每帧推进：到期自动摘除 */
    tick(dt) {
      const expired = [];
      this.active.forEach((st) => {
        st.expire -= dt;
        if (st.expire <= 0) expired.push(st.status);
      });
      if (expired.length) {
        expired.forEach((id) => this.clear(id));
      }
    }

    /** 速度倍率：所有状态相乘。没有任何状态时是 1。 */
    speedMul() {
      let m = 1;
      this.active.forEach((st) => {
        if (st.mods && typeof st.mods.speed === 'number') m *= st.mods.speed;
      });
      return m;
    }

    /** 外观指令的合并结果：渲染层只吃这一份数据 */
    visual() {
      const out = { tint: null, wobble: 0, particles: [] };
      this.active.forEach((st) => {
        if (!st.visual) return;
        if (st.visual.tint != null) out.tint = st.visual.tint; // 后挂的覆盖先挂的
        if (st.visual.wobble) out.wobble = Math.max(out.wobble, st.visual.wobble);
        if (st.visual.particle && st.visual.particle !== 'none') out.particles.push(st.visual.particle);
      });
      return out;
    }

    /** 状态列表，UI 上以红标签显示 */
    labels() {
      return Array.from(this.active.values()).map((st) => ({
        id: st.status,
        label: st.label || st.status,
        remain: Math.max(0, st.expire)
      }));
    }

    has(statusId) { return this.active.has(statusId); }

    _changed() { if (this.onChange) this.onChange(this); }
  }

  /**
   * 环境趋向：体温回归环境温度、湿度自然衰减。
   * 这是个纯函数，参数来自世界 JSON 的 ambient，不写死任何生物。
   */
  function homeostasis(entity, ambient, dt) {
    const s = entity.stats;
    const target = ambient.temperature;
    // 一阶趋近：数值越大回归越快，模拟热交换
    s.temperature += (target - s.temperature) * Math.min(1, dt * 0.35);
    if (s.moisture > 0) s.moisture = Math.max(0, s.moisture - dt * 0.05);
    if (s.integrity < 1) s.integrity = Math.min(1, s.integrity + dt * 0.01);
  }

  global.PV.status = { StatusBoard, homeostasis };
})(window);
