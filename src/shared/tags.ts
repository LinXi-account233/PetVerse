import type { TagMatchSpec } from './types.js';
import { CAP_RULES } from './verbs.js';

export interface TagVocabMeta {
  dim: string;
  label: string;
}

/**
 * 14 维标签词表（PetVerse 的原子层，前后端共享同一份定义）。
 * - 未登记标签在前端规范化时会被归入 `custom:` 维度，不阻塞大模型自由发挥。
 * - 服务端生成校验时会使用 `STATIC_VOCAB_PROMPT` 约束输出质量。
 */
export const VOCAB: Record<string, TagVocabMeta> = {
  // ---- 材质维度 ----
  solid:   { dim: 'material', label: '固态' },
  liquid:  { dim: 'material', label: '液态' },
  gas:     { dim: 'material', label: '气态' },
  metal:   { dim: 'material', label: '金属' },
  mineral: { dim: 'material', label: '矿物' },
  plant:   { dim: 'material', label: '植物' },
  gel:     { dim: 'material', label: '胶质' },
  powder:  { dim: 'material', label: '粉末' },

  // ---- 表面维度 ----
  furry:   { dim: 'surface', label: '毛皮' },
  smooth:  { dim: 'surface', label: '光滑' },
  rough:   { dim: 'surface', label: '粗糙' },
  porous:  { dim: 'surface', label: '多孔' },

  // ---- 温度维度 ----
  hot:  { dim: 'temp', label: '高温' },
  warm: { dim: 'temp', label: '常温' },
  cold: { dim: 'temp', label: '低温' },

  // ---- 生命维度 ----
  warm_blooded: { dim: 'life', label: '恒温动物' },
  cold_blooded: { dim: 'life', label: '冷血动物' },
  machine:      { dim: 'life', label: '机械体' },

  // ---- 体质维度 ----
  blob:      { dim: 'body', label: '不定形' },
  quadruped: { dim: 'body', label: '四足' },

  // ---- 性状维度 ----
  waterproof: { dim: 'trait', label: '防水' },
  flammable:  { dim: 'trait', label: '可燃' },
  conductive: { dim: 'trait', label: '导电' },
  brittle:    { dim: 'trait', label: '易碎' },

  // ---- 外观维度 ----
  colorful:  { dim: 'appearance', label: '色彩鲜艳' },
  dull:      { dim: 'appearance', label: '黯淡' },
  beautiful: { dim: 'appearance', label: '好看' },

  // ---- 气味维度 ----
  fragrant: { dim: 'odor', label: '有香气' },
  stinky:   { dim: 'odor', label: '有异味' },

  // ---- 食性维度 ----
  edible:    { dim: 'food', label: '可食用' },
  toxic:     { dim: 'food', label: '有毒' },
  herbivore: { dim: 'diet', label: '食草' },
  carnivore: { dim: 'diet', label: '食肉' },
  omnivore:  { dim: 'diet', label: '杂食' },

  // ---- 形状维度 ----
  flat:     { dim: 'shape', label: '平整' },
  round:    { dim: 'shape', label: '球形' },
  rollable: { dim: 'shape', label: '可滚动' },
  hollow:   { dim: 'shape', label: '中空' },
  hanging:  { dim: 'shape', label: '悬挂' },

  // ---- 重量维度 ----
  heavy:     { dim: 'weight', label: '沉重' },
  light:     { dim: 'weight', label: '轻' },
  immovable: { dim: 'weight', label: '不可移动' },

  // ---- 触感维度 ----
  soft:   { dim: 'feel', label: '柔软' },
  hard:   { dim: 'feel', label: '坚硬' },
  sharp:  { dim: 'feel', label: '锋利' },
  sticky: { dim: 'feel', label: '黏' },

  // ---- 宠物能力维度 ----
  eyes:  { dim: 'cap', label: '有视觉' },
  nose:  { dim: 'cap', label: '有嗅觉' },
  paws:  { dim: 'cap', label: '有爪掌' },
  claws: { dim: 'cap', label: '有利爪' },
  mouth: { dim: 'cap', label: '有口' },

  // ---- 状态维度（仅运行期派生，不暴露给造物提示词）----
  wet:      { dim: 'state', label: '湿透' },
  chilled:  { dim: 'state', label: '失温' },
  torpid:   { dim: 'state', label: '迟钝' },
  burning:  { dim: 'state', label: '燃烧' },
  scorched: { dim: 'state', label: '灼烧' },
  rusted:   { dim: 'state', label: '锈蚀' },
  shocked:  { dim: 'state', label: '触电' },
  frozen:   { dim: 'state', label: '冰冻' },
  boiling:  { dim: 'state', label: '沸腾' }
};

/** 供世界/物体生成提示词与服务端标签校验使用的静态词表（不含 cap 与 state） */
const PROMPT_DIMS = [
  'material',
  'surface',
  'temp',
  'life',
  'body',
  'trait',
  'appearance',
  'odor',
  'food',
  'diet',
  'shape',
  'weight',
  'feel'
] as const;

export const TAG_VOCAB_PROMPT: string = PROMPT_DIMS.map((dim) => {
  const names = Object.entries(VOCAB)
    .filter(([, meta]) => meta.dim === dim)
    .map(([key]) => key);
  return `${dim}: ${names.join(', ')}`;
}).join('\n');

export const VALID_STATIC_TAGS: ReadonlySet<string> = new Set(
  Object.entries(VOCAB)
    .filter(([, meta]) => meta.dim !== 'state' && meta.dim !== 'cap')
    .map(([key]) => key)
);

/** 把简写标签规范化为 `维度:名字` */
export function normalizeTag(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const t = raw.trim();
  if (!t) return null;
  if (t.indexOf(':') > 0) return t;
  const meta = VOCAB[t];
  if (meta) return `${meta.dim}:${t}`;
  VOCAB[t] = { dim: 'custom', label: t };
  return `custom:${t}`;
}

export function shortName(tag: string): string {
  const i = tag.indexOf(':');
  return i >= 0 ? tag.slice(i + 1) : tag;
}

export function labelOf(tag: string): string {
  const meta = VOCAB[shortName(tag)];
  return meta ? meta.label : shortName(tag);
}

export function dimOf(tag: string): string {
  const i = tag.indexOf(':');
  return i >= 0 ? tag.slice(0, i) : 'custom';
}

export class TagSet {
  private readonly items = new Set<string>();

  constructor(tags?: readonly string[] | null) {
    if (tags) this.addAll(tags);
  }

  addAll(tags?: readonly string[] | null): this {
    for (const t of tags ?? []) {
      const n = normalizeTag(t);
      if (n) this.items.add(n);
    }
    return this;
  }

  add(tag: string): this {
    const n = normalizeTag(tag);
    if (n) this.items.add(n);
    return this;
  }

  remove(tag: string): this {
    const n = normalizeTag(tag);
    if (n) this.items.delete(n);
    return this;
  }

  has(tag: string): boolean {
    const n = normalizeTag(tag);
    return n ? this.items.has(n) : false;
  }

  hasAny(list?: readonly string[]): boolean {
    return (list ?? []).some((t) => this.has(t));
  }

  hasAll(list?: readonly string[]): boolean {
    return (list ?? []).every((t) => this.has(t));
  }

  hasNone(list?: readonly string[]): boolean {
    return !(list ?? []).some((t) => this.has(t));
  }

  list(): string[] {
    return Array.from(this.items);
  }

  clone(): TagSet {
    return new TagSet(this.list());
  }

  /** 规则匹配的核心：{ all, any, none } */
  match(spec?: TagMatchSpec | null): boolean {
    if (!spec) return true;
    if (spec.all && !this.hasAll(spec.all)) return false;
    if (spec.any && !this.hasAny(spec.any)) return false;
    if (spec.none && !this.hasNone(spec.none)) return false;
    return true;
  }
}

/** 由体质标签推导默认宠物能力 */
export function deriveCaps(tags: TagSet): string[] {
  const out: string[] = [];
  for (const rule of CAP_RULES) {
    if (tags.has(rule.when)) {
      for (const c of rule.caps) {
        if (!out.includes(c)) out.push(c);
      }
    }
  }
  return out;
}

/** 根据原始标签数组计算完整能力集合（包含显式与推导） */
export function deriveCapSetFromStrings(rawTags: readonly string[]): Set<string> {
  const capSet = new Set(rawTags);
  for (const rule of CAP_RULES) {
    if (capSet.has(rule.when)) {
      for (const c of rule.caps) capSet.add(c);
    }
  }
  return capSet;
}
