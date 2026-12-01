import type { IncrementalObjectSpec, MaasUsage, Vec3Tuple, WorldData } from '../../shared/types.js';
import { TAG_VOCAB_PROMPT, VALID_STATIC_TAGS } from '../../shared/tags.js';
import { friendlyError, type ChatMessage, type LlmClient } from './maasClient.js';
import { extractJson, HEX_RE, isVec3 } from './worldGen.js';

const MAX_OBJECTS = 3;

const OBJECT_PROMPT = `你是「幻宠界 PetVerse」的物体设计师。
玩家已经有一个世界，现在想往里面**新增静态物体**。你要把玩家这句话变成 1~3 个物体定义。

输出格式：只输出一个 JSON 数组，不要 markdown 代码块，不要解释。
数组元素结构：
{
  "kind": "prop" 或 "terrain",
  "id": "英文小写唯一id",
  "name": "中文名",
  "pos": [x, y, z],
  "size": [宽, 高, 深],
  "color": "#rrggbb",
  "tags": ["标签1", "标签2"]
}

规则：
- 只生成静态物体（静物 prop 或地形 terrain），不要生成宠物。
- kind=prop 表示宠物能玩、能推的静物，长宽高在 0.3~3 之间。
- kind=terrain 表示一块地形，长宽不超过 9，高度在 0.2~2 之间。
- 所有物体落在 ±11 范围内，不要和已有物体严重重叠。
- pos 的 y 是物体中心高度：prop 放在地面顶面（约 0.4）之上，y ≈ 0.4 + 高度/2；terrain 的 y = 高度/2。
- 每件物体 2~4 个标签，必须有区分度；标签只能从词表里选，禁止 state: 前缀。
- 一次最多 3 个；玩家没要求数量时给 1 个即可。
- 反应由标签组合推演，不需要你写反应，把标签选对即可。

标签词表：
${TAG_VOCAB_PROMPT}

现在开始，只输出 JSON 数组。`;

export function worldObjectSummary(world: Partial<WorldData>): string {
  const lines: string[] = [];
  const pet = world.pet;
  lines.push(`宠物「${pet?.name ?? '宠物'}」标签：${(pet?.tags ?? []).join(', ')}`);
  const terrain = world.terrain ?? [];
  if (terrain.length) {
    lines.push('已有地形：');
    for (const t of terrain) {
      lines.push(`  - ${t.name || t.id}(${t.id}) pos=${JSON.stringify(t.pos)} tags=${(t.tags ?? []).join(', ')}`);
    }
  }
  const props = world.props ?? [];
  if (props.length) {
    lines.push('已有静物：');
    for (const p of props) {
      lines.push(`  - ${p.name || p.id}(${p.id}) pos=${JSON.stringify(p.pos)} tags=${(p.tags ?? []).join(', ')}`);
    }
  }
  return lines.join('\n');
}

export function validateObjects(items: unknown, existingIds: readonly string[]): string | null {
  if (!Array.isArray(items) || items.length === 0) return '输出不是非空数组';
  if (items.length > MAX_OBJECTS) items.length = MAX_OBJECTS;

  const used = new Set(existingIds);
  for (let i = 0; i < items.length; i++) {
    const raw = items[i];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return `第 ${i + 1} 个不是对象`;
    const it = raw as Record<string, unknown>;
    const kind = (it.kind as string | undefined) || 'prop';
    if (kind !== 'prop' && kind !== 'terrain') return `第 ${i + 1} 个 kind 非法：${kind}`;
    it.kind = kind;

    const tags = it.tags;
    if (!Array.isArray(tags) || tags.length === 0) return `第 ${i + 1} 个没有 tags`;
    for (const tag of tags) {
      if (typeof tag !== 'string' || !VALID_STATIC_TAGS.has(tag)) {
        return `第 ${i + 1} 个含非法标签：${String(tag)}`;
      }
    }

    let oid = String(it.id ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '') || `${kind}_new`;
    while (used.has(oid)) oid += '_2';
    used.add(oid);
    it.id = oid;
    if (!it.name) it.name = oid;

    if (!isVec3(it.pos)) it.pos = [0, kind === 'prop' ? 0.4 : 0.3, 0];
    if (!isVec3(it.size)) it.size = kind === 'prop' ? [0.6, 0.6, 0.6] : [4, 0.4, 4];

    const [lo, hi] = kind === 'prop' ? [0.3, 3.0] : [0.5, 9.0];
    const size = (it.size as Vec3Tuple).map((x) => Math.max(lo, Math.min(hi, Number(x)))) as Vec3Tuple;
    it.size = size;

    if (!HEX_RE.test(String(it.color ?? ''))) it.color = '#9aa4ad';

    const pos = it.pos as Vec3Tuple;
    for (const axis of [0, 2] as const) {
      const limit = 11 - size[axis] / 2;
      pos[axis] = Math.max(-limit, Math.min(limit, pos[axis]));
    }
  }
  return null;
}

export interface ObjectGenerationResult {
  ok: boolean;
  objects?: IncrementalObjectSpec[];
  usage?: MaasUsage;
  attempts?: number;
  error?: string;
}

export async function generateObjects(
  client: LlmClient,
  prompt: string,
  world: Partial<WorldData>,
  maxAttempts = 2
): Promise<ObjectGenerationResult> {
  const existingIds = [...(world.terrain ?? []), ...(world.props ?? [])]
    .map((e) => e.id)
    .filter(Boolean);

  const messages: ChatMessage[] = [
    { role: 'system', content: OBJECT_PROMPT },
    { role: 'user', content: `当前世界：\n${worldObjectSummary(world)}\n\n玩家想添加：${prompt}` }
  ];

  let lastErr = '物体生成失败';
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let content = '';
    let usage: MaasUsage = {};
    try {
      const res = await client.chat(messages, 1200, 0.9);
      content = res.content;
      usage = res.usage;
    } catch (err) {
      return { ok: false, error: friendlyError(err) };
    }

    try {
      let data = extractJson(content);
      if (data && typeof data === 'object' && !Array.isArray(data) && 'objects' in data) {
        data = (data as { objects: unknown }).objects;
      }
      const err = validateObjects(data, existingIds);
      if (err) throw new Error(err);
      return { ok: true, objects: data as IncrementalObjectSpec[], usage, attempts: attempt };
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
      messages.push(
        { role: 'assistant', content: content.slice(0, 2000) },
        { role: 'user', content: `上面的输出有问题（${lastErr}）。请只输出修正后的 JSON 数组。` }
      );
    }
  }

  return { ok: false, error: lastErr };
}
