import type {
  AffordanceDef,
  AffordanceSource,
  NeedKey,
  ValidationIssue,
  ValidationResult
} from '../../shared/types.js';
import { NEED_KEYS, VERBS, VFX_IDS } from '../../shared/verbs.js';
import { normalizeTag, shortName, VOCAB } from '../../shared/tags.js';

export const BUILTIN: readonly AffordanceDef[] = [
  {
    id: 'builtin_admire_flower',
    name: '赏花',
    verb: 'sniff',
    requires: { self: ['eyes'], target: ['fragrant', 'colorful'] },
    select: { kinds: ['prop'], range: 1.9 },
    drive: { curiosity: 1.0, mood: 0.5 },
    timing: { duration: 2.6, cooldown: 15, priority: 0, interruptible: true },
    effects: [
      { target: 'self', kind: 'needs', needs: { curiosity: -0.35, mood: 0.18 } },
      {
        target: 'target',
        kind: 'status',
        status: {
          id: 'visited',
          label: '被探望',
          tags: ['state:visited'],
          duration: 30,
          visual: { wobble: 0.6 }
        }
      },
      { target: 'target', kind: 'vfx', vfx: 'petal', scale: 0.6 }
    ],
    why: '花香与色彩会诱发嗅探，这是探索行为的一种',
    source: 'builtin'
  },
  {
    id: 'builtin_push_rock',
    name: '推石头',
    verb: 'push',
    requires: { self: ['paws'], target: ['heavy', 'solid'] },
    select: { kinds: ['prop'], range: 2.2 },
    drive: { curiosity: 1.2, mood: 0.3 },
    timing: { duration: 1.8, cooldown: 8, priority: 0, interruptible: true },
    cost: { energy: 0.03 },
    effects: [
      { target: 'target', kind: 'physics', impulse: [0, 0, -1.6] },
      { target: 'self', kind: 'needs', needs: { curiosity: -0.3, mood: 0.05, energy: -0.01 } },
      { target: 'target', kind: 'vfx', vfx: 'dust', scale: 0.8 }
    ],
    why: '四足动物会用前爪拨弄有重量的固体',
    source: 'builtin'
  },
  {
    id: 'builtin_sit_rock',
    name: '趴下歇脚',
    verb: 'sit',
    requires: { self: ['quadruped'], target: ['flat'] },
    select: { kinds: ['prop', 'terrain'], range: 2.6 },
    drive: { energy: 1.4 },
    timing: { duration: 6, cooldown: 30, priority: 0, interruptible: true },
    cost: { energy: 0 },
    effects: [{ target: 'self', kind: 'needs', needs: { energy: 0.3, mood: 0.05 } }],
    why: '体力见底时会寻找平整表面休息',
    source: 'builtin'
  },
  {
    id: 'builtin_chase_ball',
    name: '追球',
    verb: 'chase',
    requires: { self: ['quadruped'], target: ['rollable'] },
    select: { kinds: ['prop'], range: 3.6 },
    drive: { curiosity: 1.15 },
    timing: { duration: 3.2, cooldown: 10, priority: 0, interruptible: true },
    cost: { energy: 0.05 },
    effects: [{ target: 'self', kind: 'needs', needs: { curiosity: -0.4, mood: 0.22, energy: -0.03 } }],
    why: '会滚动的东西触发追逐本能',
    source: 'builtin'
  },
  {
    id: 'builtin_nibble_flower',
    name: '啃花',
    verb: 'nibble',
    requires: { self: ['herbivore', 'mouth'], target: ['edible'] },
    select: { kinds: ['prop'], range: 1.7 },
    drive: { hunger: 1.6 },
    timing: { duration: 2.2, cooldown: 20, priority: 1, interruptible: false },
    effects: [
      { target: 'self', kind: 'needs', needs: { hunger: -0.45, mood: 0.05 } },
      { target: 'target', kind: 'tags', remove: ['edible', 'colorful'], add: ['withered'] }
    ],
    why: '食草动物见到可食用植物会啃食，植物随之枯萎',
    source: 'builtin'
  }
];

const TAG_RE = /^[a-z][a-z0-9_]*(:[a-z][a-z0-9_]*)?$/;
const isTagList = (v: unknown): v is string[] =>
  Array.isArray(v) && v.length > 0 && v.every((t) => typeof t === 'string' && TAG_RE.test(t));

/** 对应 docs/affordance-schema.md 的 S01~S13 校验规则 */
export function validateAffordance(entry: Partial<AffordanceDef> & Record<string, unknown>): ValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  const E = (code: string, msg: string) => errors.push({ code, msg });
  const W = (code: string, msg: string) => warnings.push({ code, msg });

  for (const k of ['id', 'name', 'verb', 'requires', 'drive', 'timing', 'effects'] as const) {
    if (entry[k] === undefined || entry[k] === null) E('A001', `缺少必填字段 ${k}`);
  }
  if (errors.length) return { ok: false, errors, warnings };

  if (!VERBS.includes(entry.verb!)) E('A003', `动词不在白名单：${String(entry.verb)}`);
  if (!/^[a-z][a-z0-9_]{1,40}$/.test(String(entry.id))) E('A001', `id 格式非法：${String(entry.id)}`);

  const req = entry.requires ?? {};
  const reqKeys = ['self', 'selfNone', 'target', 'targetNone'] as const;
  const groups = reqKeys.map((k) => req[k]).filter(Boolean);
  if (!groups.length) E('A010', 'requires 全空，等于对任何东西都做');

  for (const k of reqKeys) {
    const list = req[k];
    if (list !== undefined && !isTagList(list)) E('A011', `requires.${k} 不是合法标签数组`);
  }

  for (const k of reqKeys) {
    for (const tag of req[k] ?? []) {
      const norm = normalizeTag(tag);
      if (norm && !VOCAB[shortName(norm)]) {
        W('A012', `未登记标签：${tag}（会被收进 custom 维度，可能永远匹配不到）`);
      }
    }
  }

  const drive = entry.drive ?? {};
  let driveSum = 0;
  for (const [k, v] of Object.entries(drive)) {
    if (!NEED_KEYS.includes(k as NeedKey)) E('A020', `drive 里有未知需求键：${k}`);
    else driveSum += Math.max(0, Number(v) || 0);
  }
  if (driveSum <= 0) E('A020', 'drive 全为 0，这条行为永远不会被选中');

  const tm = entry.timing!;
  const dur = tm.duration;
  if (typeof dur !== 'number' || dur < 0.2 || dur > 30) E('A030', 'duration 必须在 0.2~30 之间');

  const cd = tm.cooldown ?? 0;
  if (typeof cd !== 'number' || cd < 0) E('A031', 'cooldown 非法');
  else if (cd < dur) E('A031', `cooldown(${cd}) 小于 duration(${dur})，行为会重叠`);

  const sel = entry.select ?? {};
  if (sel.range !== undefined && (sel.range < 0.5 || sel.range > 8)) E('A032', 'range 必须 0.5~8');

  if (!Array.isArray(entry.effects) || entry.effects.length === 0) E('A040', 'effects 为空');
  if (errors.length) return { ok: false, errors, warnings };

  const kindsSeen = new Set<string>();
  entry.effects!.forEach((eff, i) => {
    const where = `effects[${i}]`;
    const KINDS = ['needs', 'status', 'tags', 'physics', 'vfx'];
    if (!KINDS.includes(eff.kind)) {
      E('A041', `${where} 未知效果类型 ${String((eff as { kind?: unknown }).kind)}`);
      return;
    }
    if (!['self', 'target', 'world'].includes(eff.target)) E('A041', `${where} 非法的 target`);

    const key = `${eff.target}|${eff.kind}`;
    if (kindsSeen.has(key)) W('W001', `${where} 与前面的效果重复（同 target + 同 kind）`);
    kindsSeen.add(key);

    if (eff.kind === 'needs') {
      if (!eff.needs || !Object.keys(eff.needs).length) {
        E('A041', `${where} 缺少 needs`);
      } else {
        for (const [k, val] of Object.entries(eff.needs)) {
          if (!NEED_KEYS.includes(k as NeedKey)) E('A041', `${where} 未知需求键 ${k}`);
          else if (typeof val !== 'number' || Math.abs(val) > 1) E('A041', `${where} needs.${k} 超出 ±1`);
        }
      }
    }

    if (eff.kind === 'status') {
      const st = eff.status;
      if (!st || !st.id) E('A041', `${where} 缺少 status.id`);
      if (!st || !isTagList(st.tags)) E('A043', `${where} status 缺 tags，挂上去也不会参与规则`);
    }

    if (eff.kind === 'vfx' && !VFX_IDS.includes(eff.vfx)) {
      E('A042', `${where} 未登记的 vfx：${String(eff.vfx)}`);
    }

    if (eff.kind === 'physics' && (!Array.isArray(eff.impulse) || eff.impulse.length !== 3)) {
      E('A041', `${where} impulse 必须是三维数组`);
    }

    if (eff.kind === 'tags' && entry.source === 'ai') {
      E('A013', `${where} AI 生成的行为不能使用 tags 效果（永久改变物体本质），请改用 status`);
    }
  });

  return { ok: errors.length === 0, errors, warnings };
}

export function signatureOf(e: Pick<AffordanceDef, 'verb' | 'requires'>): string {
  const norm = (arr?: readonly string[]) =>
    (arr ?? [])
      .map((t) => normalizeTag(t) ?? t)
      .sort()
      .join(',');
  return [e.verb, norm(e.requires?.self), norm(e.requires?.target)].join('|');
}

export interface RegistryLogItem {
  level: 'ok' | 'warn' | 'error';
  id: string;
  code: string;
  msg: string;
}

export class AffordanceRegistry {
  private readonly map = new Map<string, AffordanceDef>();
  readonly log: RegistryLogItem[] = [];

  add(entry: AffordanceDef, source?: AffordanceSource): ValidationResult {
    const e: AffordanceDef = { ...entry, source: source ?? entry.source ?? 'user' };
    const r = validateAffordance(e as AffordanceDef & Record<string, unknown>);
    if (!r.ok) {
      for (const x of r.errors) this.log.push({ level: 'error', id: e.id, code: x.code, msg: x.msg });
      return r;
    }

    const old = this.map.get(e.id);
    if (old && old.source === 'builtin' && e.source !== 'builtin') {
      const err = { code: 'A002', msg: `内置行为不可覆盖：${e.id}` };
      this.log.push({ level: 'error', id: e.id, code: 'A002', msg: err.msg });
      return { ok: false, errors: [err], warnings: [] };
    }

    const sig = signatureOf(e);
    for (const other of this.map.values()) {
      if (other.id === e.id) continue;
      if (signatureOf(other) === sig) {
        const w = { code: 'W002', msg: `与「${other.name}」条件完全相同，已跳过` };
        this.log.push({ level: 'warn', id: e.id, code: 'W002', msg: w.msg });
        return { ok: true, errors: [], warnings: [w] };
      }
    }

    this.map.set(e.id, e);
    for (const x of r.warnings) this.log.push({ level: 'warn', id: e.id, code: x.code, msg: x.msg });
    this.log.push({ level: 'ok', id: e.id, code: 'OK', msg: `已加载（${e.source}）` });
    return r;
  }

  addBatch(list: AffordanceDef[], source: AffordanceSource): {
    ok: boolean;
    results: Array<{ id: string; result: ValidationResult }>;
  } {
    const results = list.map((e) => ({
      id: e.id,
      result: validateAffordance({ ...e, source } as AffordanceDef & Record<string, unknown>)
    }));
    if (results.some((x) => !x.result.ok)) return { ok: false, results };
    for (const e of list) this.add(e, source);
    return { ok: true, results };
  }

  remove(id: string): boolean {
    const e = this.map.get(id);
    if (!e || e.source === 'builtin') return false;
    return this.map.delete(id);
  }

  removeBySource(source: AffordanceSource): number {
    let n = 0;
    for (const e of Array.from(this.map.values())) {
      if (e.source === source) {
        this.map.delete(e.id);
        n++;
      }
    }
    return n;
  }

  all(): AffordanceDef[] {
    return Array.from(this.map.values());
  }

  get(id: string): AffordanceDef | undefined {
    return this.map.get(id);
  }

  size(): number {
    return this.map.size;
  }
}
