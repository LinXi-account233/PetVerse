import { describe, expect, it } from 'vitest';
import { TagSet } from '../../src/shared/tags.js';
import { RuleEngine, RULES, type RuleEntityLike } from '../../src/client/core/rules.js';
import { StatusBoard } from '../../src/client/core/status.js';

function makeTestEntity(id: string, name: string, tags: string[]): RuleEntityLike & { board: StatusBoard } {
  const entity: RuleEntityLike & { board: StatusBoard } = {
    id,
    name,
    tags: new TagSet(tags),
    stats: { temperature: 22, moisture: 0, integrity: 1 },
    board: new StatusBoard(null)
  };
  entity.board.entity = entity;
  return entity;
}

describe('client/core/rules + status', () => {
  it('triggers chained emergence: furry + liquid -> wet -> chilled', () => {
    const engine = new RuleEngine(RULES);
    const pet = makeTestEntity('pet', '团子', ['furry', 'warm_blooded', 'quadruped']);
    const pond = makeTestEntity('pond', '浅塘', ['liquid', 'cold']);

    const firstHits = engine.match(pet, pond);
    expect(firstHits.map((r) => r.id)).toContain('R01');

    const r01 = firstHits.find((r) => r.id === 'R01')!;
    engine.arm(r01, pet, pond);
    for (const s of r01.then.a ?? []) pet.board.apply(s);
    expect(pet.tags.has('state:wet')).toBe(true);

    const secondHits = engine.match(pet, pond);
    expect(secondHits.map((r) => r.id)).toContain('R02');

    const explain = engine.explain(r01, pet, pond);
    expect(explain.ruleId).toBe('R01');
    expect(explain.aLabels).toContain('毛皮');
    expect(explain.bLabels).toContain('液态');
  });

  it('handles combinatorial boiling (R08) and evaporation clearing wet (R09)', () => {
    const engine = new RuleEngine(RULES);
    const slime = makeTestEntity('slime', '霜霜', ['liquid', 'cold', 'cold_blooded']);
    const lava = makeTestEntity('lava', '熔岩池', ['liquid', 'hot']);

    const hits = engine.match(slime, lava);
    expect(hits.map((r) => r.id)).toContain('R08');

    const furry = makeTestEntity('furry', '毛球', ['furry', 'warm_blooded']);
    furry.board.apply({ status: 'wet', tags: ['state:wet'], duration: 9 });
    expect(furry.tags.has('state:wet')).toBe(true);

    const evapHits = engine.match(furry, lava);
    const r09 = evapHits.find((r) => r.id === 'R09')!;
    expect(r09).toBeDefined();
    for (const s of r09.then.a ?? []) furry.board.apply(s);
    expect(furry.tags.has('state:wet')).toBe(false);
  });

  it('respects rule cooldowns until ticked', () => {
    const engine = new RuleEngine(RULES);
    const bot = makeTestEntity('bot', '机器狗', ['machine']);
    const water = makeTestEntity('water', '积水', ['liquid']);

    const hits = engine.match(bot, water);
    const r06 = hits.find((r) => r.id === 'R06')!;
    engine.arm(r06, bot, water);

    expect(engine.match(bot, water).some((r) => r.id === 'R06')).toBe(false);
    engine.tick(2.0);
    expect(engine.match(bot, water).some((r) => r.id === 'R06')).toBe(true);
  });
});
