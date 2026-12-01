import type { EntityStats, RuleDef, RuleExplainChain, StatCondition } from '../../shared/types.js';
import { labelOf, normalizeTag, TagSet } from '../../shared/tags.js';

export interface RuleEntityLike {
  id: string;
  name: string;
  tags: TagSet;
  stats: EntityStats;
}

/**
 * 10 条内置物理/化学规则表（纯数据驱动，无任何实体名判断）。
 */
export const RULES: readonly RuleDef[] = [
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
      a: [
        {
          status: 'wet',
          label: '湿透',
          tags: ['state:wet'],
          duration: 9,
          mods: { speed: 0.55 },
          visual: { tint: 0x6fb6ff, wobble: 1.6, particle: 'drip' },
          stats: { moisture: 0.6, temperature: -3 }
        }
      ],
      world: [{ vfx: 'ripple' }]
    },
    why: '毛皮纤维会吸附液体，表面积水膜带走体热'
  },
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
      a: [
        {
          status: 'chilled',
          label: '失温',
          tags: ['state:chilled'],
          duration: 6,
          mods: { speed: 0.7 },
          visual: { tint: 0x8fb5d6, wobble: 2.4, particle: 'none' }
        }
      ]
    },
    why: '湿透的恒温动物持续散热，体温下降导致肌肉颤抖、行动迟缓'
  },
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
      a: [
        {
          status: 'scorched',
          label: '灼烧',
          tags: ['state:scorched'],
          duration: 7,
          mods: { speed: 0.75 },
          visual: { tint: 0xff8a4c, wobble: 0.7, particle: 'ember' },
          stats: { temperature: 9, integrity: -0.08 }
        }
      ]
    },
    why: '高温使角蛋白变性，毛皮碳化并伴随灼痛反应'
  },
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
      a: [
        {
          status: 'burning',
          label: '燃烧',
          tags: ['state:burning'],
          duration: 8,
          mods: { speed: 0.6 },
          visual: { tint: 0xff6a3d, wobble: 1.2, particle: 'flame' },
          stats: { temperature: 15, integrity: -0.12 }
        }
      ],
      world: [{ vfx: 'smoke' }]
    },
    why: '可燃物达到燃点后持续放热，形成自持燃烧'
  },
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
      b: [
        {
          status: 'rusted',
          label: '锈蚀',
          tags: ['state:rusted'],
          duration: 999,
          mods: {},
          visual: { tint: 0x9a5a33 },
          stats: { integrity: -0.1 }
        }
      ]
    },
    why: '铁在潮湿环境中发生电化学腐蚀，生成疏松的氧化铁'
  },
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
      a: [
        {
          status: 'shocked',
          label: '短路',
          tags: ['state:shocked'],
          duration: 4,
          mods: { speed: 0.25 },
          visual: { tint: 0xffe15c, wobble: 3.2, particle: 'spark' },
          stats: { integrity: -0.15 }
        }
      ],
      world: [{ vfx: 'spark' }]
    },
    why: '液体导电，湿气使电路板绝缘失效并产生电弧'
  },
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
      a: [
        {
          status: 'torpid',
          label: '迟钝',
          tags: ['state:torpid'],
          duration: 8,
          mods: { speed: 0.45 },
          visual: { tint: 0xa8c8c0, wobble: 1.0 }
        }
      ]
    },
    why: '冷血动物无法自主产热，低温下代谢速率骤降'
  },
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
      a: [
        {
          status: 'boiling',
          label: '沸腾',
          tags: ['state:boiling'],
          duration: 6,
          mods: { speed: 0.4 },
          visual: { tint: 0xffd9a0, wobble: 2.8, particle: 'steam' },
          stats: { temperature: 18, integrity: -0.05 }
        }
      ],
      b: [
        {
          status: 'boiling',
          label: '沸腾',
          tags: ['state:boiling'],
          duration: 6,
          mods: {},
          visual: { tint: 0xffb066 }
        }
      ],
      world: [{ vfx: 'steam', scale: 2.4 }]
    },
    why: '两液相接触，高温侧向低温侧剧烈传热，越过沸点后发生相变'
  },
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
      a: [
        {
          status: 'frozen',
          label: '冻结',
          tags: ['state:frozen'],
          duration: 7,
          mods: { speed: 0.3 },
          visual: { tint: 0xcfe9ff, wobble: 0.3, particle: 'frost' }
        }
      ]
    },
    why: '低温表面使液体失去潜热，分子排列成晶格，流动性消失'
  }
];

export function statMatch(
  stats: EntityStats,
  spec?: Record<string, StatCondition>
): boolean {
  if (!spec) return true;
  for (const [name, cond] of Object.entries(spec)) {
    const v = stats[name];
    if (v === undefined) return false;
    if (cond.gte !== undefined && !(v >= cond.gte)) return false;
    if (cond.lte !== undefined && !(v <= cond.lte)) return false;
  }
  return true;
}

export class RuleEngine {
  readonly rules: RuleDef[];
  private readonly cooldowns = new Map<string, number>();

  constructor(rules: readonly RuleDef[] = RULES) {
    this.rules = rules.slice().sort((x, y) => (y.priority || 0) - (x.priority || 0));
  }

  private key(rule: RuleDef, a: RuleEntityLike, b: RuleEntityLike): string {
    return `${rule.id}|${a.id}|${b.id}`;
  }

  tick(dt: number): void {
    for (const [k, v] of this.cooldowns.entries()) {
      const nv = v - dt;
      if (nv <= 0) this.cooldowns.delete(k);
      else this.cooldowns.set(k, nv);
    }
  }

  match(a: RuleEntityLike, b: RuleEntityLike): RuleDef[] {
    const hits: RuleDef[] = [];
    for (const rule of this.rules) {
      if (this.cooldowns.has(this.key(rule, a, b))) continue;
      if (!a.tags.match(rule.match.a)) continue;
      if (!b.tags.match(rule.match.b)) continue;
      if (!statMatch(a.stats, rule.match.statA)) continue;
      if (!statMatch(b.stats, rule.match.statB)) continue;
      hits.push(rule);
    }
    return hits;
  }

  arm(rule: RuleDef, a: RuleEntityLike, b: RuleEntityLike): void {
    if (rule.cooldown) this.cooldowns.set(this.key(rule, a, b), rule.cooldown);
  }

  explain(rule: RuleDef, a: RuleEntityLike, b: RuleEntityLike): RuleExplainChain {
    const collect = (entity: RuleEntityLike, spec: RuleDef['match']['a']): string[] => {
      const wanted = new Set(
        [...(spec.all ?? []), ...(spec.any ?? [])]
          .map((t) => normalizeTag(t))
          .filter((x): x is string => x !== null)
      );
      const out: string[] = [];
      for (const tag of entity.tags.list()) {
        if (wanted.has(tag)) out.push(labelOf(tag));
      }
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
      effects: [],
      why: rule.why
    };
  }
}
