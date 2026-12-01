import { describe, expect, it } from 'vitest';
import type { WorldData } from '../../src/shared/types.js';
import type { LlmClient } from '../../src/server/services/maasClient.js';
import {
  extractJson,
  generateWorld,
  playability,
  sanitizeWorld,
  validateWorld
} from '../../src/server/services/worldGen.js';

describe('server/services/worldGen', () => {
  it('extracts JSON wrapped in markdown fences or prose', () => {
    const wrapped = '思考完成：\n```json\n{"a": 1}\n```';
    expect(extractJson(wrapped)).toEqual({ a: 1 });
  });

  it('sanitizes out-of-bounds boxes, overlapping props, and pet spawn collisions', () => {
    const world: WorldData = {
      meta: { title: '测试世界', story: '测试', tags: [] },
      sky: '#cfe0d8',
      ambient: { temperature: 22 },
      terrain: [{ id: 'base', name: '底座', pos: [0, 0.2, 0], size: [24, 0.4, 24], color: '#a9cc72', tags: ['solid'] }],
      props: [
        { id: 'p1', name: '石1', pos: [11.8, 0.5, 0], size: [1, 1, 1], color: '#888888', tags: ['solid', 'heavy'] },
        { id: 'p2', name: '球', pos: [0, 0.5, 0], size: [1, 1, 1], color: '#ff0000', tags: ['rollable'] },
        { id: 'p3', name: '花', pos: [0.1, 0.5, 0], size: [1, 1, 1], color: '#ffff00', tags: ['fragrant', 'colorful'] }
      ],
      pet: { id: 'pet', name: '团子', pos: [0, 1.3, 0], color: '#f0b070', tags: ['furry', 'quadruped', 'warm_blooded'] }
    };

    expect(validateWorld(world)).toBeNull();
    const fixed = sanitizeWorld(world);
    expect(fixed).toBeGreaterThan(0);
    expect(world.props![0]!.pos[0]).toBeLessThanOrEqual(11.5);
    expect(world.props![2]!.pos[0]).not.toBe(0.1);
    expect(world.pet.pos[2]).not.toBe(0);
    expect(playability(world)).toContain('追球');
    expect(playability(world)).toContain('推石头');
  });

  it('self-corrects invalid first LLM response and succeeds on retry', async () => {
    let calls = 0;
    const mockClient: LlmClient = {
      async chat() {
        calls++;
        if (calls === 1) {
          return { content: 'not json at all', usage: { total_tokens: 10 } };
        }
        return {
          content: JSON.stringify({
            meta: { title: '冰雪乐园', story: '测试世界', tags: ['冰雪'] },
            sky: '#cfe0d8',
            ambient: { temperature: 2 },
            terrain: [
              { id: 'base', name: '冰原', pos: [0, 0.2, 0], size: [24, 0.4, 24], color: '#cfe9f4', tags: ['solid', 'cold'] }
            ],
            props: [
              { id: 'ball', name: '雪球', pos: [2, 0.4, 2], size: [0.6, 0.6, 0.6], color: '#ffffff', tags: ['rollable', 'cold'] }
            ],
            pet: { id: 'pet', name: '小狗', pos: [0, 1.3, 0], color: '#f0b070', tags: ['furry', 'warm_blooded', 'quadruped'] }
          }),
          usage: { total_tokens: 120 }
        };
      }
    };

    const res = await generateWorld(mockClient, '一只小狗在雪地里玩球');
    expect(res.ok).toBe(true);
    expect(res.attempts).toBe(2);
    expect(res.plays).toContain('追球');
  });
});
