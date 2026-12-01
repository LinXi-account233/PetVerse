import type { NeedKey, Verb, VfxId } from './types.js';

/** 动作原语白名单：前端动画与 AI 玩法生成共享同一份列表 */
export const VERBS: readonly Verb[] = [
  'idle',
  'approach',
  'circle',
  'sniff',
  'push',
  'paw',
  'sit',
  'rear',
  'chase',
  'nibble',
  'celebrate',
  'flee'
];

export const NEED_KEYS: readonly NeedKey[] = ['hunger', 'curiosity', 'energy', 'mood'];

export const VFX_IDS: readonly VfxId[] = [
  'drip',
  'steam',
  'flame',
  'ember',
  'spark',
  'smoke',
  'frost',
  'ripple',
  'dust',
  'petal'
];

/** 体质标签 -> 默认能力标签推导表 */
export const CAP_RULES: ReadonlyArray<{ when: string; caps: readonly string[] }> = [
  { when: 'quadruped', caps: ['eyes', 'nose', 'paws', 'mouth'] },
  { when: 'blob', caps: ['eyes', 'mouth'] },
  { when: 'machine', caps: ['eyes'] },
  { when: 'furry', caps: ['claws'] }
];

/** 服务端与压测共用的基础可玩性检查规则 */
export const PLAY_RULES: ReadonlyArray<{
  name: string;
  selfReq: readonly string[];
  targetReq: readonly string[];
}> = [
  { name: '赏花', selfReq: ['eyes'], targetReq: ['fragrant', 'colorful'] },
  { name: '推石头', selfReq: ['paws'], targetReq: ['heavy', 'solid'] },
  { name: '趴下歇脚', selfReq: ['quadruped'], targetReq: ['flat'] },
  { name: '追球', selfReq: ['quadruped'], targetReq: ['rollable'] },
  { name: '啃花', selfReq: ['herbivore', 'mouth'], targetReq: ['edible'] }
];
