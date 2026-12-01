import type { WorldData } from '../../shared/types.js';

export const SAMPLES: Record<string, WorldData> = {
  meadow: {
    meta: {
      title: '朝露草原',
      story:
        '一只毛茸茸的小兽在晨露未干的草原上巡逻。它不知道的是：踩进浅塘会湿透，湿透的毛皮会失温，而湿漉漉的脚印会让金属甲板悄悄生锈。',
      tags: ['基线场景', 'R01 浸湿', 'R02 失温', 'R05 锈蚀']
    },
    sky: '#cfe0d8',
    ambient: { temperature: 22 },
    terrain: [
      { id: 'grass', name: '草原', pos: [0, 0.2, 0], size: [24, 0.4, 24], color: '#a9cc72', tags: ['solid', 'plant', 'warm'] },
      { id: 'pond', name: '浅塘', pos: [5, 0.3, 3], size: [7, 0.6, 7], color: '#7fb6d6', tags: ['liquid', 'cold', 'smooth'] },
      { id: 'plate', name: '金属甲板', pos: [-5.5, 0.24, -3.5], size: [6, 0.48, 4], color: '#9aa4ad', tags: ['solid', 'metal', 'conductive'] }
    ],
    pet: {
      id: 'pet',
      name: '团子',
      pos: [0, 1.4, 0],
      tags: ['furry', 'warm_blooded', 'quadruped', 'flammable'],
      color: '#f0b070'
    }
  },

  elements: {
    meta: {
      title: '元素之隙',
      story:
        '一只由低温胶质构成的史莱姆，遇见一池熔岩。它身上没有写"会沸腾"，熔岩上也没有写"能让别人沸腾"——是 R08 在两者相遇的瞬间推演出了相变。',
      tags: ['组合爆炸', 'R08 沸腾', 'R07 迟钝', 'R10 冻结']
    },
    sky: '#3b3437',
    ambient: { temperature: 40 },
    terrain: [
      { id: 'basalt', name: '玄武岩台', pos: [0, 0.2, 0], size: [24, 0.4, 24], color: '#5b5560', tags: ['solid', 'mineral', 'hot'] },
      { id: 'lava', name: '熔岩池', pos: [5, 0.34, 3], size: [8, 0.68, 8], color: '#e8663c', tags: ['liquid', 'hot'] },
      { id: 'ice', name: '冰面', pos: [-5.5, 0.3, -3], size: [7, 0.6, 7], color: '#cfe9f4', tags: ['solid', 'cold', 'smooth'] }
    ],
    pet: {
      id: 'pet',
      name: '霜霜',
      pos: [0, 1.4, 0],
      tags: ['liquid', 'cold', 'cold_blooded', 'blob'],
      color: '#9fd8e8'
    }
  },

  factory: {
    meta: {
      title: '锈蚀工厂',
      story:
        '一台仍在执行为宠物设计的巡逻程序的侦察单元。它巡逻的路线穿过一片积水和裸露的金属甲板——对机械体来说，这两样东西的含义与对毛皮动物完全不同。',
      tags: ['同一套规则', 'R06 短路', 'R05 锈蚀']
    },
    sky: '#cdd6dc',
    ambient: { temperature: 18 },
    terrain: [
      { id: 'floor', name: '水泥地', pos: [0, 0.2, 0], size: [24, 0.4, 24], color: '#9b9992', tags: ['solid', 'mineral', 'warm'] },
      { id: 'water', name: '积水', pos: [4.5, 0.3, 3.5], size: [7, 0.6, 6], color: '#7c9fb4', tags: ['liquid', 'cold'] },
      { id: 'deck', name: '金属甲板', pos: [-4.5, 0.28, -3.5], size: [8, 0.56, 5], color: '#8d949b', tags: ['solid', 'metal', 'conductive'] }
    ],
    pet: {
      id: 'pet',
      name: '侦察单元 S-07',
      pos: [0, 1.4, 0],
      tags: ['machine', 'conductive', 'quadruped'],
      color: '#c8ced4'
    }
  },

  playground: {
    meta: {
      title: '午后庭院',
      story:
        '一块石头、两簇野花、一只皮球和半截原木。没有人告诉它该玩什么——好奇、饥饿和体力各自在打分，它只是选了分数最高的那件事。',
      tags: ['静物交互', '行为打分', '自主选择']
    },
    sky: '#dbe8de',
    ambient: { temperature: 24 },
    terrain: [
      { id: 'lawn', name: '草坪', pos: [0, 0.2, 0], size: [24, 0.4, 24], color: '#a9cc72', tags: ['solid', 'plant', 'warm'] }
    ],
    props: [
      { id: 'rock1', name: '河卵石', pos: [3.2, 0.55, 2.2], size: [0.9, 0.7, 0.8], color: '#9aa4ad', tags: ['solid', 'mineral', 'rough', 'heavy', 'flat'] },
      { id: 'flower1', name: '野雏菊', pos: [-3.2, 0.45, 2.0], size: [0.5, 0.5, 0.5], color: '#f4d35e', tags: ['plant', 'fragrant', 'colorful', 'edible', 'soft'] },
      { id: 'flower2', name: '小雏菊', pos: [-3.9, 0.45, 2.8], size: [0.45, 0.45, 0.45], color: '#f7e07a', tags: ['plant', 'fragrant', 'colorful', 'edible', 'soft'] },
      { id: 'ball1', name: '皮球', pos: [0.2, 0.45, -3.2], size: [0.55, 0.55, 0.55], color: '#e8663c', tags: ['round', 'rollable', 'light'] },
      { id: 'log1', name: '倒下的原木', pos: [-4.4, 0.5, -3.0], size: [2.6, 0.5, 0.55], color: '#8a6a4f', tags: ['solid', 'plant', 'flat', 'heavy'] }
    ],
    pet: {
      id: 'pet',
      name: '团子',
      pos: [0, 1.3, 0],
      tags: ['furry', 'warm_blooded', 'quadruped', 'herbivore'],
      color: '#f0b070'
    }
  }
};
