# 幻宠界 PetVerse

> 华为 ICT 大赛 2026-2027（第十一届）创新赛 · 赛题 1「基于华为云产品打造 AI 创新应用」
> M1 里程碑：标签驱动的涌现式物理引擎（可运行原型）

## 这是什么

一句话：**让大模型当造物主**。用户用自然语言描述一只宠物和一片地形，模型产出带语义标签的 JSON，
前端不做任何"猫怕水"式的硬编码，只让规则表去匹配标签组合，于是自动推演出失温、锈蚀、沸腾、短路……

同一套代码，换一份 JSON 就是一个新世界。

## 怎么跑

### 方式一：双击（最快）

```
index.html
```

不需要服务器、不需要 Node、不需要联网 —— 依赖库虽然放在 `vendor/`，但都是经典 `<script>`，
`file://` 协议下可以直接加载（只有 ES Module 会被 CORS 拦住，本项目刻意没有用）。

### 方式二：单文件版（发给评委 / 上传用）

```bash
python build_single_file.py
```

生成 `dist/PetVerse.html`（约 0.80 MB），所有脚本已内联，仍是双击即开。

### 方式三：带 AI 造物（服务端）

```bash
pip install -r requirements.txt
# 把 server/config.example.json 复制成 server/config.json，填入 MaaS Key
python server/app.py
# 然后打开 http://127.0.0.1:8848
```

启动后，左上角会出现「自然语言造物」输入框：写一句话，华为云 MaaS 会生成一个世界 JSON 并直接加载。

- 配置优先级：**环境变量 > `server/config.json` > `~/.petverse/credentials.json` > 默认值**
- `server/config.json` 已在 `.gitignore` 里，**不会进仓库**；仓库里只有 `config.example.json`
- 前端不接触 Key，只调用同源的 `/api/world`
- 存储可选：配了 `REDIS_URL` / `MYSQL_URL` 就用云上实例，没配自动降级为内存 / SQLite（`/healthz` 会标注当前模式）
- 演示时可用 `http://127.0.0.1:8848/?prompt=一只机器狗在结冰的湖边巡逻` 直接触发造物，录视频省一次输入

#### 接口一览

| 方法 | 路径 | 作用 |
|---|---|---|
| GET | `/healthz` | 各依赖连通状态（MaaS / Redis / MySQL），密钥只显示掩码 |
| POST | `/api/world` | `{prompt}` → 世界 JSON（含三轮自纠、空间清洗、可玩性校验） |
| POST | `/api/affordances` | `{world}` → AI 为这个世界设计的新玩法 |
| POST | `/api/archives` | `{world}` → 存进 RDS（未配置则 SQLite） |
| GET | `/api/archives` | 最近的世界存档列表 |

#### 容器化部署

```bash
cp .env.example .env      # 填 MaaS Key 与存储连接串
docker compose up -d      # 应用 + 本地 Redis 兜底
```

### 操作

- 拖拽旋转视角、滚轮缩放、双击复位
- 左上角切换三个内置世界
- 「打开世界 JSON」可以粘贴任意世界数据，点「加载世界」即时重建

### 自检（改完规则表建议跑一次）

```
index.html?selftest=1       规则层：把宠物依次传送到每块地形上，统计命中的规则
index.html?selftest=brain   行为层：把宠物丢进庭院模拟 3 分钟，统计它选了什么
index.html?pose=sit         动画调试：强制摆某个姿势（idle/walk/sniff/push/paw/sit/rear/chase/nibble/celebrate/flee）
index.html?learn=1          打开就让 AI 为当前世界设计新玩法（需要本地服务）
index.html?audit=1          打开就展开行为审计面板
```

行为层自检的一次实测结果：

```
started 18 / finished 16 / interrupted 2
byVerb: chase 7, sit 4, push 3, nibble 2
needs : 饥饿 1.00, 体力 0.13, 好奇 0.59, 心情 0.72
```

也就是说：它先追球，玩累了去趴下歇脚，饿了去啃花，中途被更好玩的东西打断过两次。

## 目录结构

```
index.html              入口（开发版，多文件）
build_single_file.py    打包成单文件
server/
  app.py                FastAPI 入口：路由、静态托管、/healthz
  config.py             配置加载（环境变量 > config.json > 本地凭据 > 默认值）
  maas.py               华为云 MaaS 客户端（超时、退避重试、错误翻译）
  worldgen.py           世界生成：提示词 + 解析 + 结构校验 + 空间清洗 + 可玩性校验
  affordance_gen.py     行为生成：提示词 + 校验 + 去重
  petverse_server.py    兼容启动壳（等价于 python server/app.py）
  config.example.json   配置模板（config.json 本身被 gitignore）
  storage/
    redis_store.py      运行时状态（Redis / 内存降级）
    mysql_store.py      世界存档（MySQL / SQLite 降级）
src/
  tags.js        标签系统：词表、规范化、能力推导、"维度:名字"标签集合
  rules.js       规则表 + 规则引擎（物理化学层）
  status.js      状态系统：状态挂标签、速度修正、外观指令、计时
  effects.js     粒子特效（预设表，id -> 行为参数）
  world.js       loadWorldFromJSON：JSON -> Mesh + 刚体 + 标签（含静物 props）
  appearance.js  外观层：标签 -> 形态与材质
  pet.js         宠物控制器：射线感知 + FSM + 规则结算
  animation.js   姿态层：13 个动词原语（idle/walk/sniff/push/sit/rear/…）+ 姿态插值
  needs.js       需求系统：饥饿 / 体力 / 好奇 / 心情
  affordance.js  行为表 + 校验器（S01~S13）
  brain.js       决策层：打分选行为、行为栈、打断
  ui.js          推理链面板 / 状态面板 / JSON 抽屉 / AI 造物
  main.js        装配与主循环
docs/
  affordance-schema.md   行为条目的数据结构、校验规则、频率与打断公式
schema/
  affordance.schema.json 机器可读 JSON Schema（Draft-07）
tools/
  probe_modelarts.py     MaaS 连通性探测（改 Key 后先跑这个）
  probe_auth_matrix.py   多种鉴权头对照，排查 401 用
vendor/          Three r128 + Cannon 0.6.2（本地，断网可用）
dist/PetVerse.html  打包产物
```

## AI 链路（M2）

```
一句话
  └─> 浏览器 POST /api/world
        └─> 本地服务：拼 System Prompt（结构 + 标签词表 + 空间规则）
              └─> 华为云 MaaS  /v2/chat/completions  (deepseek-v4.1-flash-1017)
                    └─> 模型输出 JSON
                          └─> 服务端：去代码块 → 解析 → 结构校验 → 不合格则带错误重试一次
                                └─> 返回世界 JSON → loadWorldFromJSON()
```

关键设计：**把"什么算合法世界"写死在校验器里，而不是指望模型自觉**。
模型偶尔会漏 `color`、把 `pos` 写成两个数、或者包一层 markdown 代码块 —— 这些都在
`validate_world()` 里被补正或拒绝重试，前端永远拿不到脏数据。

实测一次生成约 9 秒、1500~2000 tokens（其中推理 token 占六成左右）。

## 核心机制：一条规则长什么样

```js
{
  id: 'R08',
  name: '低温液体遇高温液体 → 沸腾',
  match: {
    a: { all: ['material:liquid', 'temp:cold'] },   // 主体标签
    b: { all: ['material:liquid', 'temp:hot'] }     // 客体标签
  },
  then: {
    a: [{ status: 'boiling', tags: ['state:boiling'], mods: { speed: 0.4 },
          visual: { tint: 0xffd9a0, wobble: 2.8, particle: 'steam' } }],
    world: [{ vfx: 'steam' }]
  },
  why: '两液相接触，高温侧向低温侧剧烈传热，越过沸点后发生相变'
}
```

注意：**熔岩没有 `lava` 标签，冰霜史莱姆也没有专属标签**。它们只是 `[液态, 高温]` 和
`[液态, 低温, 冷血]`。规则 R08 不认识它们，只认识标签组合 —— 这就是"组合爆炸"。

### 状态会派生标签，于是规则能链式触发

`R01` 给毛皮挂上 `wet` 状态时，会把 `state:wet` 塞进它的标签集合；
下一帧 `R02` 就能匹配到 `state:wet + 恒温动物`，推出"失温"。
写新规则时不需要改引擎，也不需要改渲染 —— 只要往规则表里加一条。

## 规则一览（M1 已实现 10 条）

| ID | 主体条件 | 客体条件 | 效果 |
|---|---|---|---|
| R01 | 毛皮 · 未湿 | 液态 | 湿透（速度 ×0.55、滴水、变蓝） |
| R02 | 湿透 · 恒温 | 液态/低温且非高温 | 失温（速度 ×0.7、颤抖） |
| R03 | 毛皮 · 未灼伤 | 高温 | 灼烧（速度 ×0.75、体温 +9、完整度 −8%） |
| R04 | 可燃 · 未燃烧 | 高温 | 燃烧（速度 ×0.6、冒烟、体温 +15） |
| R05 | 湿透 | 金属 | 金属锈蚀（变色、完整度 −10%） |
| R06 | 机械体 | 液态 | 短路（速度 ×0.25、火花、完整度 −15%） |
| R07 | 冷血 | 低温且非高温 | 迟钝（速度 ×0.45） |
| R08 | 液态 · 低温 | 液态 · 高温 | 沸腾（双方都挂状态 + 蒸汽） |
| R09 | 湿透 | 高温 | 解除湿透 + 蒸汽（蒸发） |
| R10 | 液态 | 低温 · 固态 | 冻结（速度 ×0.3、冰晶） |

想加"岩浆流淌""冰霜蔓延"，只需新增标签与规则，不用动 `pet.js` 一行。

## 世界 JSON 格式

```json
{
  "meta":   { "title": "朝露草原", "story": "……", "tags": ["基线场景"] },
  "sky":    "#cfe0d8",
  "ambient":{ "temperature": 22 },
  "terrain":[
    { "id":"pond", "name":"浅塘", "pos":[5,0.3,3], "size":[7,0.6,7],
      "color":"#7fb6d6", "tags":["liquid","cold","smooth"] }
  ],
  "pet": { "id":"pet", "name":"团子", "pos":[0,1.4,0],
           "color":"#f0b070",
           "tags":["furry","warm_blooded","quadruped","flammable"] }
}
```

`pos` 是盒子中心，`size` 是长宽高。标签可以写简称（`cold`），系统会按词表补成
`temp:cold`；词表里没有的标签会被自动收进 `custom:` 维度，不会报错 —— 这是留给大模型自由发挥的口子。

## 与赛题 1 的对应关系（当前进度）

| 赛题要求 | PetVerse 的落点 | 状态 |
|---|---|---|
| 应用场景创新性 | 自然语言造物 + 规则推演的沙盒世界 | 场景已成型 |
| 商用落地潜力 | 宠物陪伴 / 儿童自然教育 / 具身智能体训练环境 | 待写进方案 |
| 技术架构完备 | 数据层、规则层、状态层、行为层、表现层解耦 | M1 已完成 |
| 运用华为 AI 技术 | 华为云 MaaS（deepseek-v4.1-flash-1017）生成世界 JSON，并为世界设计新玩法 | **M2 已完成** |

## 行为审计与 AI 学玩法

### 行为审计（`行为审计` 按钮）

一份"谁在生效、谁是死的"清单：

```
7 条行为 · 本轮可执行 7 条 · 从未触发 6 条 · 无匹配目标 0 条
● 追球   builtin  1 个目标          ← 绿：触发过
● 赏花   builtin  2 个目标          ← 橙：世界里有目标，但还没被选中
  目标在范围外，走过去才会触发
● 嗅雏菊 ai       2 个目标
```

灰点代表"场景里根本没有匹配物体"，这条行为永远不会触发 —— 这是 AI 生成行为最容易出的问题，
现在被显性化了。

### 让 AI 为当前世界设计新玩法（`让 AI 为当前世界设计新玩法` 按钮）

把世界的 `pet.tags` 与每件静物的标签发给模型，让它产出 1~3 条新的 affordance：

```
POST /api/affordances   { world: {...} }
→ { ok, affordances: [ {...}, ... ] }
```

前端拿到后逐条过 `Registry.add()` 的 S01~S13 校验，通过的立刻可用。
实测一次 5 秒、约 1500 tokens，生成过：`嗅雏菊`（herbivore × fragrant）、
`拨卵石`（quadruped × flat+heavy）、被跳过一条与内置"追球"重复的。

**这就是"加入花朵后它自己学会赏花"的完整闭环**：物体是新的，行为也是新的，引擎一行没改。

## 下一步（按优先级）

1. **让 AI 不只造地形，还能造"事件"**：例如“下雨了”“火山喷发”，即运行时注入标签而不是重建世界
2. **规则表扩充**：让"岩浆 × 冰霜"这类组合有更多中间态（融化、凝固、爆炸）
3. **特效用贴图化**：目前是 Points 粒子，加 sprite 会更像"模型"
4. **3 分钟演示视频脚本**：按"造物 → 行走 → 状态链 → 组合爆炸 → 换世界"的节奏剪

## 已知问题

- 无头浏览器（SwiftShader）下 Three 的 shadowMap 不产生遮挡，因此改用**接触阴影贴图**，保证换机器不变形
- 地形目前是轴对齐盒子，没有高度差与坡度；宠物靠"接触检测"而非物理触发判定地形
