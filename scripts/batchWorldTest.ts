import fs from 'node:fs';
import { playability, sanitizeWorld, validateWorld } from '../src/server/services/worldGen.js';
import type { WorldData } from '../src/shared/types.js';

const BASE = process.env.PETVERSE_URL || 'http://127.0.0.1:8848';

const PROMPTS = [
  '一只毛茸茸的小狗在雪地和冒着热气的温泉之间巡逻',
  '一只机械猫在废弃工厂里巡视',
  '一只冰霜史莱姆闯进熔岩洞穴',
  '沙漠绿洲边，一只小蜥蜴在仙人掌和石堆之间爬',
  '樱花庭院里，一只白兔在花瓣堆里打滚',
  '太空站舱内，一台维修机器人绕着一堆管线走',
  '雨林树屋旁，一只小猴在藤蔓和果堆之间跳',
  '炼金实验室里，一只会说话的猫头鹰守在药瓶旁',
  '火山脚下，一只小火龙在岩浆和黑曜石之间游荡',
  '海底珊瑚礁，一只小海马在贝壳和水草之间漂',
  '秋日公园长椅上，一只橘猫在落叶堆里睡觉',
  '冰雪球场上，一只机器狗在冰面和雪堆之间巡逻'
];

async function testOne(prompt: string): Promise<Record<string, unknown>> {
  const t0 = performance.now();
  const resp = await fetch(`${BASE}/api/world`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt }),
    signal: AbortSignal.timeout(180_000)
  });
  const body = (await resp.json()) as {
    ok?: boolean;
    error?: string;
    world?: WorldData;
    attempts?: number;
  };
  const sec = +((performance.now() - t0) / 1000).toFixed(1);

  if (!body.ok || !body.world) {
    return { prompt, ok: false, sec, error: body.error ?? `HTTP ${resp.status}` };
  }

  const w = body.world;
  const err = validateWorld(w);
  const fixed = sanitizeWorld(w);
  const plays = playability(w);
  const base = w.terrain[0];
  const hasBase =
    Boolean(base) && base!.size[0] >= 23 && base!.size[2] >= 23;

  return {
    prompt,
    ok: !err && plays.length > 0,
    sec,
    attempts: body.attempts ?? 1,
    title: w.meta.title,
    hasBase,
    props: (w.props ?? []).length,
    repaired: fixed,
    plays
  };
}

async function main(): Promise<void> {
  const outIdx = process.argv.indexOf('--out');
  const outFile = outIdx >= 0 ? process.argv[outIdx + 1] : undefined;

  const results: Array<Record<string, unknown>> = [];
  for (const p of PROMPTS) {
    const r = await testOne(p);
    results.push(r);
    console.log(
      `[${r.ok ? 'PASS' : 'FAIL'}] ${String(r.title ?? p).padEnd(12)} | ${String(r.sec)}s | props=${String(r.props ?? 0)} | plays=${JSON.stringify(r.plays ?? r.error)}`
    );
  }

  if (outFile) {
    fs.writeFileSync(outFile, JSON.stringify(results, null, 2), 'utf-8');
    console.log(`\n结果已保存至 ${outFile}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
