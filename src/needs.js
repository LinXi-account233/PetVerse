/* =============================================================================
 * needs.js —— 需求系统（宠物为什么会想做某件事）
 * -----------------------------------------------------------------------------
 * 四个值，全部归一化到 0~1，且统一成"**紧迫度**"：
 *   数值越大 = 越急需被满足
 *
 *   hunger    饥饿    随时间上升；越大越饿
 *   curiosity 好奇    随时间上升；越大越无聊、越想探索
 *   energy    体力    随时间下降；这是"剩余体力"，越大越有劲
 *   mood      心情    向 0.55 回归；越低越不开心
 *
 * 注意 energy 的语义是"剩余"，所以它的紧迫度是 (1 - energy)。
 * 这样打分器只需要一种写法，不用为"体力是反的"写特例。
 * ========================================================================== */
(function (global) {
  'use strict';

  // 每秒变化速率（正=增加紧迫度）
  const RATES = {
    hunger: +0.010,     // 约 100 秒饿一点，10 分钟从 0 到 1
    curiosity: +0.020,  // 好奇涨得快，宠物才会不停找事做
    energy: -0.008,     // 约 2 分钟掉一小截
    mood: 0             // 单独处理：向基线回归
  };

  const MOOD_BASELINE = 0.55;
  const MOOD_PULL = 0.02;   // 回归速度

  const KEY_LIST = ['hunger', 'curiosity', 'energy', 'mood'];

  function clamp01(v) {
    return v < 0 ? 0 : (v > 1 ? 1 : v);
  }

  class Needs {
    constructor(init) {
      this.hunger = 0.35;
      this.energy = 0.90;
      this.curiosity = 0.45;
      this.mood = 0.60;
      if (init) {
        KEY_LIST.forEach((k) => {
          if (typeof init[k] === 'number') this[k] = clamp01(init[k]);
        });
      }
    }

    /** 每帧推进。dt 单位秒 */
    update(dt) {
      this.hunger = clamp01(this.hunger + RATES.hunger * dt);
      this.curiosity = clamp01(this.curiosity + RATES.curiosity * dt);
      this.energy = clamp01(this.energy + RATES.energy * dt);
      // 心情不是单调量，它向基线回归
      const d = MOOD_BASELINE - this.mood;
      this.mood = clamp01(this.mood + (d > 0 ? 1 : -1) * Math.min(Math.abs(d), MOOD_PULL * dt));
    }

    /**
     * 紧迫度：所有需求统一成"越大越急"。
     * 打分器用它乘动机权重。
     */
    urgency() {
      return {
        hunger: this.hunger,
        curiosity: this.curiosity,
        energy: 1 - this.energy,
        mood: 1 - this.mood
      };
    }

    /** 应用效果里的 needs 增量（-1~1） */
    apply(delta) {
      if (!delta) return;
      KEY_LIST.forEach((k) => {
        if (typeof delta[k] === 'number') {
          this[k] = clamp01(this[k] + delta[k]);
        }
      });
    }

    /** 是否明显疲劳（给频率公式和 UI 用） */
    isTired() { return this.energy < 0.3; }

    toJSON() {
      return { hunger: this.hunger, energy: this.energy, curiosity: this.curiosity, mood: this.mood };
    }
  }

  global.PV.needs = { Needs, RATES, MOOD_BASELINE, clamp01, KEY_LIST };
})(window);
