import { describe, expect, it } from 'vitest';
import { TagSet } from '../../src/shared/tags.js';
import { AffordanceRegistry, BUILTIN } from '../../src/client/core/affordance.js';
import { Brain, type BrainEntityLike, type BrainPetLike } from '../../src/client/core/brain.js';
import { StatusBoard } from '../../src/client/core/status.js';

describe('client/core/brain', () => {
  it('selects matching affordance, completes action, and updates audit', () => {
    const reg = new AffordanceRegistry();
    for (const entry of BUILTIN) reg.add(entry, 'builtin');

    const pet: BrainPetLike = {
      id: 'pet',
      name: '团子',
      kind: 'pet',
      tags: new TagSet(['furry', 'quadruped', 'eyes', 'paws', 'mouth', 'herbivore']),
      body: { position: { x: 0, y: 1.3, z: 0 } },
      board: new StatusBoard(null),
      needsInit: { hunger: 0.9, curiosity: 0.2, energy: 0.9, mood: 0.7 }
    };

    const flower: BrainEntityLike = {
      id: 'flower1',
      name: '野雏菊',
      kind: 'prop',
      tags: new TagSet(['plant', 'fragrant', 'colorful', 'edible']),
      body: { position: { x: 0.4, y: 0.45, z: 0 } },
      board: new StatusBoard(null)
    };

    const ball: BrainEntityLike = {
      id: 'ball1',
      name: '皮球',
      kind: 'prop',
      tags: new TagSet(['round', 'rollable', 'light']),
      body: { position: { x: 5, y: 0.45, z: 0 } },
      board: new StatusBoard(null)
    };

    const ctrl = {
      goTo: () => {},
      hold: () => {}
    };
    const world = {
      terrain: [],
      props: [flower, ball],
      applyEntityVisual: () => {}
    };

    const brain = new Brain(pet, ctrl, world, reg, null);
    for (let i = 0; i < 60; i++) brain.update(0.1);

    expect(brain.stats.started).toBeGreaterThanOrEqual(1);
    expect(brain.stats.finished).toBeGreaterThanOrEqual(1);
    expect(flower.tags.has('withered')).toBe(true);

    const audit = brain.audit();
    expect(audit.total).toBe(BUILTIN.length);
    expect(audit.available).toBeGreaterThanOrEqual(1);
    expect(audit.rows.find((r) => r.id === 'builtin_nibble_flower')?.fired).toBe(true);
    expect(audit.dead.length).toBeGreaterThanOrEqual(1);
  });
});
