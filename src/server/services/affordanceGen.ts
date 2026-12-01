import type { AffordanceDef, MaasUsage, WorldData } from '../../shared/types.js';
import { VERBS } from '../../shared/verbs.js';
import { friendlyError, type ChatMessage, type LlmClient } from './maasClient.js';
import { extractJson } from './worldGen.js';

const AFFORDANCE_PROMPT = `你是「幻宠界 PetVerse」的行为设计师。
玩家已经有一个世界：一只宠物，加上一堆静物。你的任务是**为这只宠物设计 1~3 条新的玩法**。

设计铁律：
1. requires.target 里出现的标签，必须是场景中**真实存在**的某个静物的标签，否则这条行为永远不会触发。
2. verb 只能从白名单里选：${VERBS.join(' ')}
3. 禁止使用 "tags" 类型的效果（那会永久改变物体本质，AI 没有这个权限）。
4. drive 至少要有一项大于 0，否则这条行为永远不会被选中。
5. cooldown 必须大于等于 duration。
6. effects 里挂 status 时，status.tags 必须写，否则状态不参与后续规则。

输出格式：只输出一个 JSON 数组，不要 markdown 代码块，不要解释。
数组元素结构：
{
  "id": "ai_<英文短名>",
  "name": "中文名(2~6字)",
  "verb": "白名单动词",
  "requires": { "self": ["宠物标签"], "target": ["静物标签"] },
  "select": { "kinds": ["prop"], "range": 1.0~4.0 },
  "drive": { "hunger|curiosity|energy|mood": 0~3 },
  "timing": { "duration": 0.5~8, "cooldown": 大于等于duration, "interruptible": true },
  "cost": { "energy": 0~0.1 },
  "effects": [
    { "target": "self|target", "kind": "needs", "needs": { "curiosity": -0.3 } }
  ],
  "why": "一句话解释，会显示在推理链面板上"
}

示例（场景里有一根倒下的原木，标签含 flat/heavy）：
[{"id":"ai_jump_log","name":"跳上原木","verb":"rear","requires":{"self":["quadruped"],"target":["flat"]},"select":{"kinds":["prop"],"range":1.6},"drive":{"curiosity":1.1},"timing":{"duration":1.4,"cooldown":12,"interruptible":true},"effects":[{"target":"self","kind":"needs","needs":{"curiosity":-0.3,"mood":0.12}},{"target":"target","kind":"status","status":{"id":"stepped","label":"被踩过","tags":["state:stepped"],"duration":15,"visual":{"tint":"#c9b79c"}}}],"why":"平整的高地会诱发攀爬尝试"}]

现在开始，只输出 JSON 数组。`;

export function worldAffordanceSummary(world: Partial<WorldData>): string {
  const pet = world.pet;
  const lines: string[] = [`宠物「${pet?.name ?? '宠物'}」标签：${(pet?.tags ?? []).join(', ')}`];
  const props = world.props ?? [];
  if (props.length) {
    lines.push('场景静物：');
    for (const p of props) {
      lines.push(`  - ${p.name || p.id}：${(p.tags ?? []).join(', ')}`);
    }
  } else {
    lines.push('场景里目前没有静物。');
  }
  return lines.join('\n');
}

export function validateAffordances(items: unknown): string | null {
  if (!Array.isArray(items) || items.length === 0) return '输出不是非空数组';
  for (let i = 0; i < items.length; i++) {
    const raw = items[i];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return `第 ${i + 1} 条不是对象`;
    const it = raw as Record<string, unknown>;
    for (const k of ['id', 'name', 'verb', 'requires', 'drive', 'timing', 'effects']) {
      if (!(k in it)) return `第 ${i + 1} 条缺少 ${k}`;
    }
    if (!VERBS.includes(it.verb as AffordanceDef['verb'])) {
      return `第 ${i + 1} 条动词非法：${String(it.verb)}`;
    }
    const rawId = String(it.id);
    if (!rawId.startsWith('ai_')) it.id = `ai_${rawId.replace(/^ai_/, '')}`;

    const effects = (it.effects as Array<Record<string, unknown>> | undefined) ?? [];
    for (const eff of effects) {
      if (eff.kind === 'tags') {
        return `第 ${i + 1} 条使用了 tags 效果（AI 无权永久改变物体）`;
      }
    }
    it.source = 'ai';
  }
  return null;
}

export interface AffordanceGenerationResult {
  ok: boolean;
  affordances?: AffordanceDef[];
  usage?: MaasUsage;
  attempts?: number;
  error?: string;
}

export async function generateAffordances(
  client: LlmClient,
  world: Partial<WorldData>,
  maxAttempts = 2
): Promise<AffordanceGenerationResult> {
  const messages: ChatMessage[] = [
    { role: 'system', content: AFFORDANCE_PROMPT },
    { role: 'user', content: `当前世界：\n${worldAffordanceSummary(world)}` }
  ];

  let lastErr = '玩法生成失败';
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let content = '';
    let usage: MaasUsage = {};
    try {
      const res = await client.chat(messages, 1600, 0.9);
      content = res.content;
      usage = res.usage;
    } catch (err) {
      return { ok: false, error: friendlyError(err) };
    }

    try {
      let data = extractJson(content);
      if (data && typeof data === 'object' && !Array.isArray(data) && 'affordances' in data) {
        data = (data as { affordances: unknown }).affordances;
      }
      const err = validateAffordances(data);
      if (err) throw new Error(err);
      return { ok: true, affordances: data as AffordanceDef[], usage, attempts: attempt };
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
      messages.push(
        { role: 'assistant', content: content.slice(0, 3000) },
        { role: 'user', content: `上面的输出有问题（${lastErr}）。请只输出修正后的 JSON 数组。` }
      );
    }
  }

  return { ok: false, error: lastErr };
}
