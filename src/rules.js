/* =============================================================================
 * rules.js —— 规则表 + 规则引擎（PetVerse 的"物理定律层"）
 * -----------------------------------------------------------------------------
 * 这是整个项目的核心：一张**纯数据**的规则表。里面没有一行 if (pet == 'cat')。
 *
 * 规则长这样：
 *   { 匹配条件 a 的标签、b 的标签 }  ->  { 给 a 挂状态、给 b 挂状态、放特效 }
 * 其中 a = 主体（宠物/生物），b = 客体（脚下的地形）。
 *
 * 为什么它能"组合爆炸"：
 *   岩浆没有 lava 这个标签，它只是 [liquid, hot]；
 *   冰霜史莱姆也没有专属标签，它只是 [liquid, cold, cold_blooded]。
 *   于是 R08 这条"低温液体 × 高温液体 -> 沸腾"的通用规则，
 *   在两者相遇时自动命中 —— 没有为此写一行业务代码。
 * ========================================================================== */
(function (global) {
  'use strict';

  const T = global.PV.tags;

  /**
   * 规则表。
   * 字段说明：
   *   id        唯一编号，答辩时可以直接指着屏幕念
   *   name      中文名
   *   priority  同时命中多条时，大的先结算
   *   cooldown  同一对实体的冷却秒数，避免每帧刷屏
   *   match.a   主体标签条件 { all, any, none }
   *   match.b   客体标签条件
   *   match.statA / statB  数值属性阈值（体温、湿度等），可选
   *   then.a/b  要挂到实体上的"状态"，见 status.js 的规格
   *   then.world 世界级特效（蒸汽、水花……）
   *   why       一句话解释，直接进"推理链"面板
   */
  const RULES = [
    /* ---------------------------------------------------------------
     * R01 毛皮浸湿 —— 最基础的"数据 -> 状态"转化
     * 只要毛皮 + 液体，就湿。不关心是猫是狗是兔子。
     * ------------------------------------------------------------- */
    {
      id: 'R01',
      name: '毛皮浸湿',
      priority: 90,
      cooldown: 0.6,
      match: {
        a: { all: ['surface:furry'], none: ['state:wet'] },
        b: { all: ['material:liquid'] }
      },
      then: {
        a: [{
          status: 'wet',
          label: '湿透',
          tags: ['state:wet'],
          duration: 9,
          mods: { speed: 0.55 },
          visual: { tint: 0x6fb6ff, wobble: 1.6, particle: 'drip' },
          stats: { moisture: 0.6, temperature: -3 }
        }],
        world: [{ vfx: 'ripple' }]
      },
      why: '毛皮纤维会吸附液体，表面积水膜带走体热'
    },

    /* ---------------------------------------------------------------
     * R02 失温 —— 状态派生出来的"第二层规则"
     * 注意 match.a 里用了 state:wet：这个标签由 R01 动态挂上去，
     * 说明规则之间可以链式触发，这就是"涌现"而非"预设"。
     * ------------------------------------------------------------- */
    {
      id: 'R02',
      name: '失温颤抖',
      priority: 70,
      cooldown: 3,
      match: {
        a: { all: ['state:wet', 'life:warm_blooded'], none: ['state:chilled'] },
        b: { any: ['material:liquid', 'temp:cold'], none: ['temp:hot'] }
      },
      then: {
        a: [{
          status: 'chilled',
          label: '失温',
          tags: ['state:chilled'],
          duration: 6,
          mods: { speed: 0.7 },
          visual: { tint: 0x8fb5d6, wobble: 2.4, particle: 'none' }
        }]
      },
      why: '湿透的恒温动物持续散热，体温下降导致肌肉颤抖、行动迟缓'
    },

    /* ---------------------------------------------------------------
     * R03 灼烧 —— 毛皮遇到高温
     * ------------------------------------------------------------- */
    {
      id: 'R03',
      name: '毛发烧焦',
      priority: 85,
      cooldown: 2,
      match: {
        a: { all: ['surface:furry'], none: ['state:scorched'] },
        b: { all: ['temp:hot'] }
      },
      then: {
        a: [{
          status: 'scorched',
          label: '灼烧',
          tags: ['state:scorched'],
          duration: 7,
          mods: { speed: 0.75 },
          visual: { tint: 0xff8a4c, wobble: 0.7, particle: 'ember' },
          stats: { temperature: 9, integrity: -0.08 }
        }]
      },
      why: '高温使角蛋白变性，毛皮碳化并伴随灼痛反应'
    },

    /* ---------------------------------------------------------------
     * R04 燃烧 —— 可燃物 + 高温，与 R03 独立组合
     * 一个实体可以同时"可燃"且"有毛"，于是两条规则同时命中。
     * ------------------------------------------------------------- */
    {
      id: 'R04',
      name: '可燃物起燃',
      priority: 80,
      cooldown: 2,
      match: {
        a: { all: ['trait:flammable'], none: ['state:burning'] },
        b: { all: ['temp:hot'] }
      },
      then: {
        a: [{
          status: 'burning',
          label: '燃烧',
          tags: ['state:burning'],
          duration: 8,
          mods: { speed: 0.6 },
          visual: { tint: 0xff6a3d, wobble: 1.2, particle: 'flame' },
          stats: { temperature: 15, integrity: -0.12 }
        }],
        world: [{ vfx: 'smoke' }]
      },
      why: '可燃物达到燃点后持续放热，形成自持燃烧'
    },

    /* ---------------------------------------------------------------
     * R05 金属锈蚀 —— 效果挂在"客体"（地形）上
     * 宠物湿着走过金属板，锈在板子上，不在宠物身上。
     * ------------------------------------------------------------- */
    {
      id: 'R05',
      name: '金属锈蚀',
      priority: 60,
      cooldown: 1.5,
      match: {
        a: { all: ['state:wet'] },
        b: { all: ['material:metal'], none: ['state:rusted'] }
      },
      then: {
        b: [{
          status: 'rusted',
          label: '锈蚀',
          tags: ['state:rusted'],
          duration: 999,
          mods: {},
          visual: { tint: 0x9a5a33 },
          stats: { integrity: -0.1 }
        }]
      },
      why: '铁在潮湿环境中发生电化学腐蚀，生成疏松的氧化铁'
    },

    /* ---------------------------------------------------------------
     * R06 短路 —— 机械体 + 液体
     * 同一摊水，对"毛皮"是失温，对"机械"是短路。规则只看标签差异。
     * ------------------------------------------------------------- */
    {
      id: 'R06',
      name: '机械短路',
      priority: 88,
      cooldown: 1.2,
      match: {
        a: { all: ['life:machine'], none: ['state:shocked'] },
        b: { all: ['material:liquid'] }
      },
      then: {
        a: [{
          status: 'shocked',
          label: '短路',
          tags: ['state:shocked'],
          duration: 4,
          mods: { speed: 0.25 },
          visual: { tint: 0xffe15c, wobble: 3.2, particle: 'spark' },
          stats: { integrity: -0.15 }
        }],
        world: [{ vfx: 'spark' }]
      },
      why: '液体导电，湿气使电路板绝缘失效并产生电弧'
    },

    /* ---------------------------------------------------------------
     * R07 冷血迟钝 —— 体温随环境变化
     * ------------------------------------------------------------- */
    {
      id: 'R07',
      name: '冷血迟钝',
      priority: 65,
      cooldown: 3,
      match: {
        a: { all: ['life:cold_blooded'], none: ['state:torpid'] },
        b: { all: ['temp:cold'], none: ['temp:hot'] }
      },
      then: {
        a: [{
          status: 'torpid',
          label: '迟钝',
          tags: ['state:torpid'],
          duration: 8,
          mods: { speed: 0.45 },
          visual: { tint: 0xa8c8c0, wobble: 1.0 }
        }]
      },
      why: '冷血动物无法自主产热，低温下代谢速率骤降'
    },

    /* ---------------------------------------------------------------
     * R08 沸腾 —— 【组合爆炸的招牌案例】
     * 低温液体 × 高温液体，双方各自都没写"沸腾"，
     * 是这条规则在两者相遇时推演出来的。
     * ------------------------------------------------------------- */
    {
      id: 'R08',
      name: '低温液体遇高温液体 → 沸腾',
      priority: 95,
      cooldown: 2,
      match: {
        a: { all: ['material:liquid', 'temp:cold'], none: ['state:boiling'] },
        b: { all: ['material:liquid', 'temp:hot'] }
      },
      then: {
        a: [{
          status: 'boiling',
          label: '沸腾',
          tags: ['state:boiling'],
          duration: 6,
          mods: { speed: 0.4 },
          visual: { tint: 0xffd9a0, wobble: 2.8, particle: 'steam' },
          stats: { temperature: 18, integrity: -0.05 }
        }],
        b: [{
          status: 'boiling',
          label: '沸腾',
          tags: ['state:boiling'],
          duration: 6,
          mods: {},
          visual: { tint: 0xffb066 }
        }],
        world: [{ vfx: 'steam', scale: 2.4 }]
      },
      why: '两液相接触，高温侧向低温侧剧烈传热，越过沸点后发生相变'
    },

    /* ---------------------------------------------------------------
     * R09 蒸发 —— 湿身进入高温环境，水汽被带走（状态的"清除"）
     * 展现了同一套规则也能做"减法"。
     * ------------------------------------------------------------- */
    {
      id: 'R09',
      name: '湿身蒸发',
      priority: 75,
      cooldown: 1,
      match: {
        a: { all: ['state:wet'] },
        b: { all: ['temp:hot'] }
      },
      then: {
        a: [{ clear: 'wet' }],
        world: [{ vfx: 'steam', scale: 1.2 }]
      },
      why: '高温环境使水膜迅速汽化，蒸发吸热反而带走更多体热'
    },

    /* ---------------------------------------------------------------
     * R10 冻结 —— 液体接触低温固体
     * ------------------------------------------------------------- */
    {
      id: 'R10',
      name: '液体冻结',
      priority: 85,
      cooldown: 2,
      match: {
        a: { all: ['material:liquid'], none: ['state:frozen'] },
        b: { all: ['temp:cold', 'material:solid'] }
      },
      then: {
        a: [{
          status: 'frozen',
          label: '冻结',
          tags: ['state:frozen'],
          duration: 7,
          mods: { speed: 0.3 },
          visual: { tint: 0xcfe9ff, wobble: 0.3, particle: 'frost' }
        }]
      },
      why: '低温表面使液体失去潜热，分子排列成晶格，流动性消失'
    }
  ];

  /**
   * 数值属性的阈值判断。
   * 只允许"属性名 + 比较"，属性名仍然是通用的（temperature / moisture / integrity），
   * 不涉及任何具体物体。
   */
  function statMatch(stats, spec) {
    if (!spec) return true;
    for (const name in spec) {
      const cond = spec[name];
      const v = stats[name];
      if (v === undefined) return false;
      if (cond.gte !== undefined && !(v >= cond.gte)) return false;
      if (cond.lte !== undefined && !(v <= cond.lte)) return false;
    }
    return true;
  }

  class RuleEngine {
    constructor(rules) {
      // 优先级高的先结算，保证"沸腾"压过"失温"
      this.rules = rules.slice().sort((x, y) => (y.priority || 0) - (x.priority || 0));
      this.cooldowns = new Map(); // ruleId|aId|bId -> 剩余秒数
    }

    _key(rule, a, b) { return rule.id + '|' + a.id + '|' + b.id; }

    /** 每帧推进冷却计时 */
    tick(dt) {
      this.cooldowns.forEach((v, k) => {
        const nv = v - dt;
        if (nv <= 0) this.cooldowns.delete(k); else this.cooldowns.set(k, nv);
      });
    }

    /**
     * 匹配：给定主体与客体，返回命中的规则列表（已按优先级排序）。
     * 纯函数式：只看标签与数值，不看实体身份。
     */
    match(a, b) {
      const hits = [];
      const aTags = a.tags, bTags = b.tags;
      for (const rule of this.rules) {
        if (this.cooldowns.has(this._key(rule, a, b))) continue;
        if (!aTags.match(rule.match.a)) continue;
        if (!bTags.match(rule.match.b)) continue;
        if (!statMatch(a.stats, rule.match.statA)) continue;
        if (!statMatch(b.stats, rule.match.statB)) continue;
        hits.push(rule);
      }
      return hits;
    }

    /** 记录冷却，防止同一对实体每帧重复触发 */
    arm(rule, a, b) {
      if (rule.cooldown) this.cooldowns.set(this._key(rule, a, b), rule.cooldown);
    }

    /** 生成一条可读的推理链文本，供 UI 与答辩演示使用 */
    explain(rule, a, b) {
      // 从实体身上挑出"这条规则真正用到的"标签，翻译成中文，拼成推理链
      const collect = (entity, spec) => {
        const wanted = new Set([].concat(spec.all || [], spec.any || []).map((t) => T.normalize(t)));
        const out = [];
        entity.tags.list().forEach((tag) => {
          if (wanted.has(tag)) out.push(T.labelOf(tag));
        });
        return out;
      };
      const la = collect(a, rule.match.a);
      const lb = collect(b, rule.match.b);
      return {
        ruleId: rule.id,
        ruleName: rule.name,
        aName: a.name,
        bName: b.name,
        aLabels: la.length ? la : ['—'],
        bLabels: lb.length ? lb : ['—'],
        why: rule.why
      };
    }
  }

  global.PV.rules = { RULES, RuleEngine, statMatch };
})(window);
