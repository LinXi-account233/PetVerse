# Affordance 行为条目：数据结构与校验规则

> 版本 v0.1 · 对应 PetVerse M3（宠物动机与行为层）
> 配套文件：[`schema/affordance.schema.json`](../schema/affordance.schema.json)（机器可读，无注释）

---

## 0. 一句话模型

> **一条 affordance = 宠物满足什么条件 × 目标满足什么条件 → 做什么动作 → 产生什么效果。**

它不描述"猫玩毛线球"，只描述"四足 + 有爪子，遇到可滚动的轻物体，会去追"。
所以加入任何新物体、AI 生成任何新行为，都只是往这张表里加数据。

---

## 1. 带注释的完整示例

下面是**注释版**（JSONC）。真正存盘时不能带 `//`，机器可读版本见配套 schema 文件。

```jsonc
{
  // ── 标识 ────────────────────────────────────────────────
  "id": "builtin_push_rock",      // 全局唯一。内置用 builtin_ 前缀，AI 生成用 ai_ 前缀
  "name": "推石头",                // 中文展示名，出现在推理链面板
  "verb": "push",                  // 动作原语，必须来自白名单（见 §4）

  // ── 匹配条件 ────────────────────────────────────────────
  // all-of 语义：列出的标签必须全部满足。*None 表示"必须没有"。
  // self = 宠物，target = 候选物体。
  "requires": {
    "self":   ["quadruped", "paws"],   // 四条腿、有爪子
    "target": ["solid", "heavy"]       // 固体、有点重量
  },

  // ── 目标筛选（可选）──────────────────────────────────────
  "select": {
    "kinds": ["prop"],    // 只在静物里找；可选 prop / terrain
    "range": 2.2,         // 有效距离，超出不进入候选
    "maxTargets": 1
  },

  // ── 动机权重 ────────────────────────────────────────────
  // 打分时与需求的紧迫度相乘，0~3。至少要有一项 > 0，否则永不触发。
  "drive": {
    "curiosity": 1.2,     // 好奇的时候最想推
    "mood": 0.3           // 心情差也会去推两下
  },

  // ── 时间与打断 ──────────────────────────────────────────
  "timing": {
    "duration": 1.8,        // 单次动作时长（秒）
    "cooldown": 8,          // 同一物体上的最小重试间隔，必须 ≥ duration
    "priority": 0,          // 同分时的优先级，-5~5
    "interruptible": true   // 是否允许被更高分的行为打断
  },

  // ── 体力消耗（可选，不填则按动词推导）────────────────────
  "cost": { "energy": 0.02 },

  // ── 效果 ────────────────────────────────────────────────
  // 动作**完成时**结算；被打断则不结算。
  "effects": [
    { "target": "target", "kind": "physics", "impulse": [0, 0, -1.6] },
    { "target": "self",   "kind": "needs",   "needs": { "curiosity": -0.3, "mood": 0.05 } },
    { "target": "target", "kind": "vfx",     "vfx": "dust", "scale": 0.8 },
    {
      "target": "target",
      "kind": "status",
      "status": {
        "id": "disturbed", "label": "被弄乱",
        "tags": ["state:disturbed"],
        "duration": 10,
        "visual": { "tint": "#b8a98f" }
      }
    }
  ],

  "why": "四足动物会用前爪拨弄有重量的固体",
  "source": "builtin"
}
```

---

## 2. 字段说明

| 字段 | 必填 | 类型 | 说明 |
|---|---|---|---|
| `id` | ✅ | string | `^[a-z][a-z0-9_]{1,40}$`，全局唯一 |
| `name` | ✅ | string | 1~24 字 |
| `verb` | ✅ | enum | 动作原语，见 §4 |
| `requires` | ✅ | object | 至少写一组条件，见 §2.1 |
| `select` | | object | 目标筛选，见 §2.2 |
| `drive` | ✅ | object | 动机权重，至少一项 > 0 |
| `timing` | ✅ | object | `duration` 必填 |
| `cost` | | object | 体力消耗，可选 |
| `effects` | ✅ | array | 1~8 条 |
| `why` | | string | ≤ 80 字，答辩用 |
| `source` | | enum | `builtin` / `user` / `ai` |

### 2.1 `requires` 的四组条件

| 键 | 含义 |
|---|---|
| `self` | 宠物**必须全部拥有**的标签 |
| `selfNone` | 宠物**必须不带**的标签 |
| `target` | 目标物体必须全部拥有的标签 |
| `targetNone` | 目标物体必须不带的标签 |

**禁止无条件行为**：四组全空等于"对任何东西都做"，会淹没决策，语义校验直接拒绝。

### 2.2 `select`

| 键 | 默认 | 说明 |
|---|---|---|
| `kinds` | `["prop"]` | 候选类别：`prop`（静物）/ `terrain`（地形块） |
| `range` | `2.0` | 有效距离，0.5~8 |
| `maxTargets` | `1` | 一次最多作用几个目标，1~4 |

### 2.3 效果的五种类型

| `kind` | 作用 | 关键字段 |
|---|---|---|
| `needs` | 增减需求值 | `needs: { hunger / curiosity / energy / mood }`，-1~1 |
| `status` | 挂状态（复用 StatusBoard） | `status: { id, tags, duration, mods, visual }` |
| `tags` | **永久**增删标签（改变物体本质） | `add` / `remove` |
| `physics` | 施加冲量 | `impulse: [x, y, z]`，±20 以内 |
| `vfx` | 放一次粒子 | `vfx` 必须是特效预设表里的 id |

> ⚠️ `tags` 型效果是"不可逆"的，用多了会让世界越跑越脏。规则：只用于"花被摘掉""石头被磨平"这类**语义上真的改变**的场景。

---

## 3. 校验规则

分三层。第一层由 JSON Schema 自动完成，后两层必须写代码。

### 第一层：结构校验（JSON Schema）

由 `schema/affordance.schema.json` 负责：类型、必填、枚举、数值范围、数组长度、唯一性。
不通过 → **直接拒绝**，不进入运行时。

### 第二层：语义校验（12 条）

| # | 规则 | 严重度 | 理由 |
|---|---|---|---|
| S01 | `verb` 已在动画注册表登记（或允许兜底） | error | 否则宠物会"做动作但不动" |
| S02 | `requires` 四组不能全空 | error | 无条件行为会淹没决策 |
| S03 | `requires` 里的标签在词表内，或登记为 `custom:` | warn | 未登记标签永远匹配不到，等于死行为 |
| S04 | `drive` 至少一项 > 0 | error | 全零 → 永远选不上 |
| S05 | `cooldown >= duration` | error | 否则行为重叠，动画打架 |
| S06 | `effects` 非空 | error | 无效果的行为是空转 |
| S07 | `status` 效果必须带 `tags` | error | 没标签的状态不参与后续规则，等于死状态 |
| S08 | `vfx` id 在预设表内 | error | 否则静默无表现 |
| S09 | `needs` 的键只能是四个之一 | error | Schema 已拦，代码仍需兜底 |
| S10 | `id` 唯一性：`builtin` 不可被覆盖，`user` 覆盖 `user`，`ai` 覆盖 `ai` | error | 防止 AI 覆盖内置行为 |
| S11 | 与已存在行为**条件完全相同** | warn | 冗余，通常是 AI 重复生成 |
| S12 | `effects` 里出现两条同 `target` + 同 `kind` | warn | 可能重复结算 |
| S13 | `source: "ai"` 的行为带 `kind: "tags"` 效果 | error | **AI 无权永久改变物体本质**，见 §10 |

### 第三层：运行时校验（跑起来之后才能发现）

| # | 规则 | 处理 |
|---|---|---|
| R01 | **静默失效**：加载 5 分钟后一次都没被选中 | 审计面板标灰，并给出原因（没有匹配物体 / 需求权重太低） |
| R02 | **饥饿死锁**：宠物饿但所有 `edible` 物体都不可达 | 审计面板告警，提示场景缺食物 |
| R03 | **抖动**：同一行为在 10 秒内被反复打断 3 次以上 | 临时提高其 `priority`，避免"永远做不完" |
| R04 | **冷却堆积**：同物体上排队的行为 > 3 条 | 只保留分数最高的 3 条 |

### 错误码表

| 码 | 含义 | 处置 |
|---|---|---|
| `A001` | id 格式不合法 | 拒绝 |
| `A002` | id 冲突（builtin 被覆盖） | 拒绝 |
| `A003` | verb 不在白名单 | 拒绝 |
| `A010` | requires 全空 | 拒绝 |
| `A011` | 标签格式非法 | 拒绝 |
| `A012` | 标签不在词表 | 接受 + 告警 |
| `A020` | drive 全为 0 | 拒绝 |
| `A030` | duration 越界 | 拒绝 |
| `A031` | cooldown < duration | 拒绝 |
| `A040` | effects 为空 | 拒绝 |
| `A041` | 效果 kind 未知 | 拒绝 |
| `A042` | vfx 未登记 | 拒绝 |
| `A043` | status 缺 tags | 拒绝 |
| `W001` | 条件与已有行为重复 | 接受 + 告警 |
| `W002` | 静默失效（运行时） | 接受 + 面板标记 |
| `W003` | 10 秒内被打断 ≥3 次 | 接受 + 临时提优先级 |

---

## 4. 动词白名单

AI **只能组合**这些动词，不能发明新动词。新增动词 = 人写一次动画。

| 动词 | 含义 | 动画状态 |
|---|---|---|
| `idle` | 原地待着 | 已有 |
| `approach` | 走向目标 | 已有 |
| `circle` | 绕目标转 | 待实现（走兜底） |
| `sniff` | 低头嗅 | 待实现（走兜底） |
| `push` | 顶/推 | 待实现（走兜底） |
| `paw` | 爪子拨弄 | 待实现（走兜底） |
| `sit` | 坐下 | 待实现（走兜底） |
| `rear` | 立起来 | 待实现（走兜底） |
| `chase` | 追逐 | 待实现（走兜底） |
| `nibble` | 啃咬 | 待实现（走兜底） |
| `celebrate` | 蹦跳 | 待实现（走兜底） |
| `flee` | 跑开 | 待实现（走兜底） |

**兜底动画**：`approach` + 面向目标 + 轻微点头/起伏。能看出"它在对那个东西做什么"，但姿态不精确。
接口约定：`animation.register(verb, { enter, update, exit })`，未注册自动走兜底，不会崩。

---

## 5. 词表维度扩展（已合并至 `src/shared/tags.ts`）

除了基础的 material / surface / temp / life / body / trait / state 七个维度，静物交互还依赖以下维度（前后端由 `src/shared/tags.ts` 统一维护）：

| 维度 | 标签 | 用于 |
|---|---|---|
| `appearance` | colorful, dull, beautiful | 赏 |
| `odor` | fragrant, stinky | 闻 |
| `food` | edible, toxic | 吃 |
| `shape` | flat, round, rollable, hollow, hanging | 追 / 坐 / 钻 |
| `weight` | heavy, light, immovable | 推 / 叼 |
| `feel` | soft, hard, sharp, sticky | 抓 / 磨 |
| `cap`（宠物能力） | eyes, nose, paws, claws, mouth | 动作前置条件 |

**宠物能力标签默认由体质推导**，不用每条都写：

```
quadruped → paws, nose, eyes
blob      → eyes
machine   → eyes
furry     → +claws（可选）
```

推导只是**默认值**，JSON 里显式写了 `cap` 标签就以显式为准。这样既不用每条宠物都列能力，也保留了覆盖能力。

---

## 6. 三个完整示例

### 6.1 赏花（内置）

```json
{
  "id": "builtin_admire_flower",
  "name": "赏花",
  "verb": "sniff",
  "requires": { "self": ["eyes"], "target": ["fragrant", "colorful"] },
  "select": { "kinds": ["prop"], "range": 1.8 },
  "drive": { "curiosity": 1.0, "mood": 0.5 },
  "timing": { "duration": 2.6, "cooldown": 15, "interruptible": true },
  "effects": [
    { "target": "self", "kind": "needs", "needs": { "curiosity": -0.35, "mood": 0.18 } },
    { "target": "target", "kind": "status", "status": {
        "id": "visited", "label": "被探望", "tags": ["state:visited"], "duration": 30,
        "visual": { "wobble": 0.6 } } },
    { "target": "target", "kind": "vfx", "vfx": "petal", "scale": 0.6 }
  ],
  "why": "花香与色彩会诱发嗅探，这是探索行为的一种"
}
```

### 6.2 坐下歇脚（内置）

```json
{
  "id": "builtin_sit_rock",
  "name": "趴下歇脚",
  "verb": "sit",
  "requires": { "self": ["quadruped"], "target": ["flat"] },
  "select": { "kinds": ["prop", "terrain"], "range": 2.5 },
  "drive": { "energy": 1.4 },
  "timing": { "duration": 6, "cooldown": 30, "interruptible": true },
  "cost": { "energy": 0 },
  "effects": [
    { "target": "self", "kind": "needs", "needs": { "energy": 0.3, "mood": 0.05 } }
  ],
  "why": "体力见底时会寻找平整表面休息"
}
```

### 6.3 AI 生成的行为（示意）

场景里新放入一个"风铃"（`hanging` + `sound` 由水声/铃声标签），AI 推理出新行为：

```json
{
  "id": "ai_bat_chime",
  "name": "拨弄风铃",
  "verb": "rear",
  "requires": { "self": ["paws"], "target": ["hanging"] },
  "select": { "kinds": ["prop"], "range": 1.5 },
  "drive": { "curiosity": 1.3 },
  "timing": { "duration": 1.5, "cooldown": 20 },
  "effects": [
    { "target": "self", "kind": "needs", "needs": { "curiosity": -0.4, "mood": 0.2 } },
    { "target": "target", "kind": "physics", "impulse": [0, 0.4, 0] }
  ],
  "why": "会晃动的悬挂物激发拍打冲动",
  "source": "ai"
}
```

**这里体现了核心价值**：风铃这个物体是新的，`ai_bat_chime` 这条行为也是新的，但引擎一行没改。

---

## 7. 频率与打断（按你的要求）

### 7.1 交互频率由体力决定

宠物不是每帧都在决策，而是按体力拉开间隔：

```
interval = clamp( T_BASE / (0.25 + 0.85 × energy), 0.5, 6.0 )     T_BASE = 1.4s

energy = 1.0 → 1.27s    精力充沛，频繁交互
energy = 0.5 → 2.07s
energy = 0.0 → 5.60s    精疲力尽，半天才动一下
```

**体力越高，间隔越短，交互越频繁**。这让"玩累了会歇"变成自然结果，不需要额外写逻辑。

另外每个动作有 `cost.energy`，玩得越多掉得越快，形成自调节：不会一直高频。

### 7.2 打断概率由好奇度决定

动作进行中，每 0.25 秒检查一次有没有更诱人的目标：

```
pInterrupt = clamp( curiosity^1.5 × novelty, 0, 0.95 )

novelty = clamp( 1 - (now - lastInteracted) / 30, 0.2, 1 )   // 30 秒新鲜度窗口
```

触发前提（三个条件同时满足）：

1. 新候选分数 > 当前动作分数 × 1.15（避免来回切换）
2. 当前动作进度 < 80%
3. 当前动作 `interruptible != false`

打断的代价：`mood -= 0.03`，避免宠物无限抖动、什么都做不完。
同一行为 10 秒内被打断 3 次以上 → 触发 `W003`，临时提高优先级让它做完。

---

## 8. 热加载与回滚

- 新增行为只在**决策间隙**（行为栈为空时）合并，不打断进行中的动作
- 合并失败 → 整个批次回滚，保留上一版，并把 `A0xx` 错误打到审计面板
- 每个批次带 `source`，支持一键卸载"本批次 AI 生成的全部行为"

---

## 9. 已确定的决策

| # | 决策 | 结论 |
|---|---|---|
| 1 | 宠物能力标签（eyes / nose / paws / claws / mouth） | **由体质标签自动推导，可显式覆盖** |
| 2 | `tags` 型效果（永久改变物体本质） | **不开放给 AI**；只允许 `builtin` / `user`，以及世界事件（季节、天气） |

推导规则：

```
quadruped → paws, nose, eyes
blob      → eyes
machine   → eyes
furry     → claws（附加）
```

JSON 里显式写了 `cap` 标签就以显式为准，推导结果只是默认值。

---

## 10. 标签的分层（由决策 2 引出）

既然天气和季节要改标签，就会出现一个必须解决的问题：

> 下雨给湖面加了 `wet`，天晴要把它去掉——但如果这时宠物自己也因为踩水挂了 `wet` 状态，粗暴删除会把宠物的湿也一起删掉。

所以标签不能是"一个集合，随便增删"，必须**分来源存放**：

```js
entity.tags = {
  base:   Set,                    // JSON 里写的固有标签，永不自动删除
  layers: Map<layerId, Set>,      // 按来源分层
}

// 有效标签 = base ∪ 所有 layers 的并集
```

层有三类，各有各的生命周期：

| 层 | 来源 | 生命周期 | 例子 |
|---|---|---|---|
| `status:<id>` | 规则 / 行为挂的状态 | 计时到期 | 宠物湿透 6 秒 |
| `event:<id>` | 天气、季节 | 事件结束时整层移除 | 降雨期间全场景 `wet` |
| `user:<id>` | 用户手动编辑 / 剧情脚本 | 手动或条件移除 | 剧本里"花被摘掉了" |

这样：

- 天晴移除 `event:rain` 层，湖面的 `wet` 消失
- 宠物身上 `status:wet` 层还在，它会继续湿着——**这才是正确行为**
- 表达式的"有没有 wet"取的是并集，规则层完全不用改

这也顺手解决了现在 `StatusBoard` 里"两个状态抢同一个标签"的隐患：**标签的归属由层决定，不再靠引用计数猜**。

---

## 11. 下一步实现顺序

1. `needs` 四值 + 衰减 + 紧迫度
2. 打分器 + 行为栈 + 打断（含 §7 的两个公式）
3. 行为表 + 校验器（S01~S13）
4. 标签分层改造（`base + layers`）
5. props 接入（dynamic body）
6. 动画原语 4 个 + 兜底
7. 审计面板
8. 接 AI 生成 affordance
