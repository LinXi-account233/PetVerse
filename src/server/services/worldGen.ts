import type { MaasUsage, PropSpec, TerrainSpec, Vec3Tuple, WorldData } from '../../shared/types.js';
import { deriveCapSetFromStrings, TAG_VOCAB_PROMPT } from '../../shared/tags.js';
import { PLAY_RULES } from '../../shared/verbs.js';
import { friendlyError, MaasError, type ChatMessage, type LlmClient } from './maasClient.js';

export const HEX_RE = /^#[0-9a-fA-F]{6}$/;

export function isVec3(v: unknown): v is Vec3Tuple {
  return (
    Array.isArray(v) &&
    v.length === 3 &&
    v.every((x) => typeof x === 'number' && Number.isFinite(x))
  );
}

const SCHEMA_HINT = `{
  "meta": { "title": "世界名(4~8字)", "story": "一句话世界观(40~80字)", "tags": ["亮点1", "亮点2"] },
  "sky": "#rrggbb 天空色，要跟世界氛围一致",
  "ambient": { "temperature": 环境温度数字 },
  "terrain": [
    {
      "id": "英文小写唯一id", "name": "中文名",
      "pos": [x, y, z], "size": [宽, 高, 深],
      "color": "#rrggbb", "tags": ["标签1", "标签2"]
    }
  ],
  "props": [
    {
      "id": "英文小写唯一id", "name": "中文名",
      "pos": [x, y, z], "size": [宽, 高, 深],
      "color": "#rrggbb", "tags": ["标签1", "标签2"]
    }
  ],
  "pet": {
    "id": "pet", "name": "宠物名",
    "pos": [x, y, z], "color": "#rrggbb",
    "tags": ["标签1", "标签2"]
  }
}`;

const SYSTEM_PROMPT = `你是「幻宠界 PetVerse」的世界造物主。玩家用一句话描述想要的世界，你要把它变成一个 JSON。
前端会直接拿这个 JSON 生成 3D 世界，并依靠"标签组合"自动推演物理与化学反馈，所以标签选得对不对，决定了世界好不好玩。

# 输出格式（违反即失败）
只输出一个 JSON 对象。不要 markdown 代码块，不要前后解释，不要注释。

# JSON 结构
${SCHEMA_HINT}

# 空间规则
- 世界是一个 24×24 的方形展台。
- terrain 的第一块必须是铺满全台的底座：pos 为 [0, 0.2, 0]，size 为 [24, 0.4, 24]。
- 之后再放 2~4 块有特点的地形，长宽不超过 9，pos 的 y 等于该块高度的一半（例如 size 高 0.6 则 y=0.3）。
- 地形之间不要完全重叠，摆成一眼能看清的布局，所有物体都要落在 ±11 的范围内。
- **props 是宠物可以玩的静物**（石头、花草、球、木头……），放 2~5 件，
  长宽高在 0.3~2.5 之间，pos 的 y 等于高度的一半，不要和地形或宠物出生点重叠。
- 宠物 pos 放在底座上方，y 取 1.3 左右。

# 玩法规则（很重要，决定这个世界好不好玩）
- props 里**至少有两件静物能分别触发不同的互动**，否则世界很单调。
  可用的互动组合（宠物标签 × 静物标签）：
  · furry / machine × liquid           → 浸湿、短路
  · eyes × fragrant + colorful          → 赏花
  · quadruped + paws × heavy + solid    → 推石头
  · quadruped × flat                    → 趴下歇脚
  · quadruped × rollable                → 追球
  · herbivore + mouth × edible          → 啃食
- 静物可用的标签：solid liquid metal mineral plant gel powder /
  furry smooth rough porous / hot warm cold /
  colorful dull beautiful / fragrant stinky / edible toxic /
  flat round rollable hollow hanging / heavy light immovable / soft hard sharp sticky
- 每件静物的标签 2~4 个，要有区分度，不要所有静物都长一个样。

# 标签规则（最重要）
标签必须从下面的词表里选，一个物体可以同时拥有多个维度的标签。
${TAG_VOCAB_PROMPT}

- 宠物至少要有：1 个 life 标签 + 1 个 surface 或 body 标签。
- 每块地形要有 1~3 个标签，并且**至少有一块地形能和宠物产生反应**，否则世界没有看点。
- 反应是由标签组合出来的，你不需要写出反应，只要把标签选对。例如：
  · 宠物有 furry，地形有 liquid → 会湿透失温
  · 宠物有 machine，地形有 liquid → 会短路
  · 宠物有 liquid+cold，地形有 liquid+hot → 会沸腾
  · 地形有 metal，宠物湿了 → 金属会锈蚀

# 示例
{"meta":{"title":"霜火交界","story":"一只低温胶质史莱姆闯进熔岩地带，它的身体既是水，也是冰。","tags":["组合爆炸","相变"]},"sky":"#3b3437","ambient":{"temperature":40},"terrain":[{"id":"basalt","name":"玄武岩台","pos":[0,0.2,0],"size":[24,0.4,24],"color":"#5b5560","tags":["solid","mineral","hot"]},{"id":"lava","name":"熔岩池","pos":[5,0.3,3],"size":[8,0.6,8],"color":"#e8663c","tags":["liquid","hot"]}],"props":[{"id":"rock1","name":"火山岩","pos":[-4,0.4,2],"size":[1.2,0.8,1.0],"color":"#6b5f57","tags":["solid","mineral","flat","heavy"]},{"id":"vent1","name":"硫磺喷气孔","pos":[-2,0.35,-4],"size":[0.6,0.7,0.6],"color":"#c9c26a","tags":["mineral","hot"]}],"pet":{"id":"pet","name":"霜霜","pos":[0,1.3,0],"color":"#9fd8e8","tags":["liquid","cold","cold_blooded","blob"]}}

现在开始。只输出 JSON。`;

export function buildWorldMessages(userPrompt: string): ChatMessage[] {
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: `玩家想要的世界：${userPrompt}` }
  ];
}

export function extractJson(text: string): unknown {
  if (!text) throw new Error('模型返回空内容');
  let t = text.trim();
  t = t.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
  try {
    return JSON.parse(t);
  } catch {
    /* 回退到括号截断 */
  }
  const starts = [t.indexOf('{'), t.indexOf('[')].filter((i) => i >= 0);
  const ends = [t.lastIndexOf('}'), t.lastIndexOf(']')].filter((i) => i >= 0);
  if (!starts.length || !ends.length) {
    throw new Error('输出里没有 JSON');
  }
  const start = Math.min(...starts);
  const end = Math.max(...ends);
  return JSON.parse(t.slice(start, end + 1));
}

export function validateWorld(d: unknown): string | null {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return '顶层不是对象';
  const obj = d as Record<string, unknown>;

  if (!obj.meta || typeof obj.meta !== 'object' || Array.isArray(obj.meta)) obj.meta = {};
  const meta = obj.meta as Record<string, unknown>;
  if (typeof meta.title !== 'string' || !meta.title) meta.title = '无题世界';
  if (typeof meta.story !== 'string') meta.story = '';
  if (!Array.isArray(meta.tags)) meta.tags = [];

  if (typeof obj.sky !== 'string' || !HEX_RE.test(obj.sky)) obj.sky = '#dfe9ea';
  const amb = obj.ambient as Record<string, unknown> | undefined;
  if (!amb || typeof amb !== 'object' || typeof amb.temperature !== 'number') {
    obj.ambient = { temperature: 22 };
  }

  if (!Array.isArray(obj.terrain) || obj.terrain.length === 0) return 'terrain 为空';
  for (let i = 0; i < obj.terrain.length; i++) {
    const t = obj.terrain[i] as Record<string, unknown> | undefined;
    if (!t || typeof t !== 'object') return `terrain[${i}] 不是对象`;
    if (!t.id) t.id = `t${i}`;
    if (!t.name) t.name = t.id;
    if (!Array.isArray(t.tags) || t.tags.length === 0) return `地形 ${String(t.id)} 没有 tags`;
    if (!isVec3(t.pos)) t.pos = [0, 0.2, 0];
    if (!isVec3(t.size)) t.size = [4, 0.4, 4];
    if (!HEX_RE.test(String(t.color ?? ''))) t.color = '#9aa4ad';
  }

  const pet = obj.pet as Record<string, unknown> | undefined;
  if (!pet || typeof pet !== 'object' || Array.isArray(pet)) return '缺少 pet';
  if (!Array.isArray(pet.tags) || pet.tags.length === 0) return 'pet 没有 tags';
  if (!pet.id) pet.id = 'pet';
  if (!pet.name) pet.name = '宠物';
  if (!isVec3(pet.pos)) pet.pos = [0, 1.3, 0];
  if (!HEX_RE.test(String(pet.color ?? ''))) pet.color = '#f0b070';

  if (!Array.isArray(obj.props)) {
    delete obj.props;
  } else {
    const clean: PropSpec[] = [];
    obj.props.forEach((raw, i) => {
      if (!raw || typeof raw !== 'object') return;
      const pr = raw as Record<string, unknown>;
      if (!pr.id) pr.id = `p${i}`;
      if (!pr.name) pr.name = pr.id;
      if (!Array.isArray(pr.tags) || pr.tags.length === 0) return;
      if (!isVec3(pr.pos)) pr.pos = [0, 0.4, 0];
      if (!isVec3(pr.size)) {
        pr.size = [0.6, 0.6, 0.6];
      } else {
        pr.size = pr.size.map((x) => Math.max(0.2, Math.min(3.0, Number(x)))) as Vec3Tuple;
      }
      if (!HEX_RE.test(String(pr.color ?? ''))) pr.color = '#9aa4ad';
      clean.push(pr as unknown as PropSpec);
    });
    obj.props = clean;
  }

  return null;
}

type BoxItem = { pos: Vec3Tuple; size: Vec3Tuple };

function aabb(o: BoxItem): [number, number, number, number, number, number] {
  const [x, y, z] = o.pos;
  const [w, h, d] = o.size;
  return [x - w / 2, x + w / 2, y - h / 2, y + h / 2, z - d / 2, z + d / 2];
}

function overlap(a: BoxItem, b: BoxItem): boolean {
  const [ax0, ax1, ay0, ay1, az0, az1] = aabb(a);
  const [bx0, bx1, by0, by1, bz0, bz1] = aabb(b);
  return ax0 < bx1 && ax1 > bx0 && ay0 < by1 && ay1 > by0 && az0 < bz1 && az1 > bz0;
}

export function sanitizeWorld(world: WorldData): number {
  let fixed = 0;
  const props = world.props ?? [];
  const allBoxes: Array<TerrainSpec | PropSpec> = [...world.terrain, ...props];

  for (const o of allBoxes) {
    if (!isVec3(o.pos) || !isVec3(o.size)) continue;
    for (const axis of [0, 2] as const) {
      const limit = 12 - o.size[axis] / 2;
      if (o.pos[axis] > limit) {
        o.pos[axis] = limit;
        fixed++;
      } else if (o.pos[axis] < -limit) {
        o.pos[axis] = -limit;
        fixed++;
      }
    }
  }

  for (let i = 0; i < props.length; i++) {
    for (let j = i + 1; j < props.length; j++) {
      const a = props[i]!;
      const b = props[j]!;
      if (!overlap(a, b)) continue;
      const nx = a.pos[0] + (a.size[0] + b.size[0]) / 2 + 0.4;
      b.pos[0] = Math.min(nx, 12 - b.size[0] / 2);
      fixed++;
    }
  }

  if (isVec3(world.pet?.pos)) {
    const [px, , pz] = world.pet.pos;
    for (const p of props) {
      const [x0, x1, , , z0, z1] = aabb(p);
      if (px > x0 - 0.4 && px < x1 + 0.4 && pz > z0 - 0.4 && pz < z1 + 0.4) {
        world.pet.pos[2] = Math.min(z1 + 1.2, 11);
        fixed++;
      }
    }
  }

  return fixed;
}

export function petCaps(world: WorldData): Set<string> {
  return deriveCapSetFromStrings(world.pet?.tags ?? []);
}

export function playability(world: WorldData): string[] {
  const caps = petCaps(world);
  const hits: string[] = [];
  for (const rule of PLAY_RULES) {
    if (!rule.selfReq.every((req) => caps.has(req))) continue;
    const matched = (world.props ?? []).some((p) => {
      const pTags = new Set(p.tags ?? []);
      return rule.targetReq.every((req) => pTags.has(req));
    });
    if (matched) hits.push(rule.name);
  }
  return hits;
}

export interface WorldGenerationResult {
  ok: boolean;
  world?: WorldData;
  usage?: MaasUsage;
  attempts?: number;
  repaired?: number;
  plays?: string[];
  error?: string;
}

export async function generateWorld(
  client: LlmClient,
  prompt: string,
  maxAttempts = 3
): Promise<WorldGenerationResult> {
  const messages = buildWorldMessages(prompt);
  let lastErr = '生成失败';

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const temp = attempt === 1 ? 0.8 : 0.5;
    let content = '';
    let usage: MaasUsage = {};
    try {
      const res = await client.chat(messages, 4096, temp);
      content = res.content;
      usage = res.usage;
    } catch (err) {
      if (err instanceof MaasError) return { ok: false, error: friendlyError(err) };
      return { ok: false, error: friendlyError(err) };
    }

    if (!content.trim()) {
      lastErr = '模型返回空内容（token 预算可能被推理耗尽）';
      messages.push(
        { role: 'assistant', content: '（上一次没有输出）' },
        { role: 'user', content: '请直接输出完整 JSON，不要长篇推理。' }
      );
      continue;
    }

    try {
      const data = extractJson(content);
      const err = validateWorld(data);
      if (err) throw new Error(`结构校验失败：${err}`);

      const world = data as WorldData;
      const fixed = sanitizeWorld(world);
      const plays = playability(world);
      if (!plays.length) {
        const capsList = Array.from(petCaps(world)).sort().join(', ');
        throw new Error(
          `这个世界没有可玩性：宠物能力只有 [${capsList}]，没有任何静物能和它组合出互动。` +
            '请给至少一件静物补上对应标签（eyes 需要 fragrant+colorful，quadruped 需要 flat 或 rollable，paws 需要 heavy+solid），其余结构尽量保持不变。'
        );
      }

      return { ok: true, world, usage, attempts: attempt, repaired: fixed, plays };
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
      messages.push(
        { role: 'assistant', content: content.slice(0, 4000) },
        { role: 'user', content: `上面的输出有问题（${lastErr}）。请只输出修正后的完整 JSON，不要任何解释。` }
      );
    }
  }

  return { ok: false, error: lastErr };
}
