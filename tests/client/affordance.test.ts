import { describe, expect, it } from 'vitest';
import type { AffordanceDef } from '../../src/shared/types.js';
import {
  AffordanceRegistry,
  BUILTIN,
  validateAffordance
} from '../../src/client/core/affordance.js';

function makeValidAiAffordance(overrides: Partial<AffordanceDef> = {}): AffordanceDef {
  return {
    id: 'ai_sniff_flower_test',
    name: '闻闻花香',
    verb: 'circle',
    requires: { self: ['eyes'], target: ['fragrant'] },
    select: { kinds: ['prop'], range: 2 },
    drive: { curiosity: 1.1 },
    timing: { duration: 1.5, cooldown: 5, interruptible: true },
    effects: [{ target: 'self', kind: 'needs', needs: { curiosity: -0.25 } }],
    why: '花香引起注意',
    source: 'ai',
    ...overrides
  };
}

describe('client/core/affordance', () => {
  it('validates all builtin affordances cleanly', () => {
    const reg = new AffordanceRegistry();
    for (const entry of BUILTIN) {
      const res = reg.add(entry, 'builtin');
      expect(res.ok).toBe(true);
      expect(res.errors).toEqual([]);
    }
    expect(reg.size()).toBe(BUILTIN.length);
  });

  it('rejects S01~S13 violations with specific error codes', () => {
    const badVerb = validateAffordance(makeValidAiAffordance({ verb: 'fly' as AffordanceDef['verb'] }));
    expect(badVerb.ok).toBe(false);
    expect(badVerb.errors[0]?.code).toBe('A003');

    const emptyReq = validateAffordance(makeValidAiAffordance({ requires: {} }));
    expect(emptyReq.ok).toBe(false);
    expect(emptyReq.errors.some((e) => e.code === 'A010')).toBe(true);

    const zeroDrive = validateAffordance(makeValidAiAffordance({ drive: { curiosity: 0 } }));
    expect(zeroDrive.ok).toBe(false);
    expect(zeroDrive.errors.some((e) => e.code === 'A020')).toBe(true);

    const badCooldown = validateAffordance(
      makeValidAiAffordance({ timing: { duration: 4, cooldown: 2 } })
    );
    expect(badCooldown.ok).toBe(false);
    expect(badCooldown.errors.some((e) => e.code === 'A031')).toBe(true);

    const aiTags = validateAffordance(
      makeValidAiAffordance({
        effects: [{ target: 'target', kind: 'tags', add: ['withered'] }]
      })
    );
    expect(aiTags.ok).toBe(false);
    expect(aiTags.errors.some((e) => e.code === 'A013')).toBe(true);
  });

  it('prevents overwriting builtin affordances and deduplicates identical signatures', () => {
    const reg = new AffordanceRegistry();
    for (const entry of BUILTIN) reg.add(entry, 'builtin');

    const overwrite = reg.add(
      makeValidAiAffordance({ id: BUILTIN[0]!.id }),
      'ai'
    );
    expect(overwrite.ok).toBe(false);
    expect(overwrite.errors[0]?.code).toBe('A002');

    const dupSig = reg.add(
      makeValidAiAffordance({
        id: 'ai_dup_chase',
        verb: 'chase',
        requires: { self: ['quadruped'], target: ['rollable'] }
      }),
      'ai'
    );
    expect(dupSig.ok).toBe(true);
    expect(dupSig.warnings[0]?.code).toBe('W002');
    expect(reg.get('ai_dup_chase')).toBeUndefined();
  });

  it('rolls back entire batch if any affordance fails validation', () => {
    const reg = new AffordanceRegistry();
    const res = reg.addBatch(
      [
        makeValidAiAffordance({ id: 'ai_batch_ok' }),
        makeValidAiAffordance({ id: 'ai_batch_bad', verb: 'teleport' as AffordanceDef['verb'] })
      ],
      'ai'
    );
    expect(res.ok).toBe(false);
    expect(reg.get('ai_batch_ok')).toBeUndefined();
  });
});
