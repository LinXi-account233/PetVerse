# 幻宠界 PetVerse

> 标签驱动的涌现式 3D 宠物世界 · **Node.js + TypeScript + Vite + Fastify + Three.js + Cannon-es**

一句话：**让大模型当造物主**。用户用自然语言描述一只宠物和一片地形，模型产出带语义标签的 JSON，前端不做任何"猫怕水"式的硬编码，只让规则表去匹配标签组合，自动推演出失温、锈蚀、沸腾、短路、赏花、推石头……

**同一套代码，换一份 JSON 就是一个新世界。**

---

## 快速开始

### 环境要求

- **Node.js >= 24.0.0**（使用 Node 24 原生内置 `node:sqlite`，本地零编译依赖）
- npm >= 10

### 1. 安装依赖与环境配置

```bash
npm install
cp .env.example .env
```

本地开发默认 `STORAGE_MODE=local`，**无需安装 Redis 或 MySQL** 即可启动完整系统；如需使用 AI 造物 / 新玩法设计 / 增量添加物体，请在 `.env` 中填入 `MAAS_API_KEY`。

### 2. 开发模式（热更新）

```bash
npm run dev
```

- 前端 Vite Dev Server：`http://127.0.0.1:5173`（自动将 `/api/*` 与 `/healthz` 代理至后端）
- 后端 Fastify API：`http://127.0.0.1:8848`

### 3. 生产构建与单端口运行

```bash
npm run build
npm start
```

打开 `http://127.0.0.1:8848`（端口由 `.env` 的 `PORT` 控制），Fastify 会同时托管 `dist/client/` 静态页面与所有 API。

---

## 目录结构

```text
PetVerse/
├── index.html                  # Vite 前端入口
├── package.json                # 统一工程脚本与依赖
├── tsconfig.*.json             # Base / Client / Server 严格 TS 配置
├── vite.config.ts              # Vite 构建与开发代理配置
├── vitest.config.ts            # Vitest 测试配置
├── .env.example                # 环境变量模板（含 STORAGE_MODE）
├── Dockerfile                  # node:24-slim 多阶段生产镜像
├── docker-compose.yml          # Node App + Redis + MySQL 容器编排
├── db/
│   └── migrations/001_init.sql # RDS MySQL 建表迁移脚本
├── schema/
│   └── affordance.schema.json  # 行为条目 JSON Schema（Draft-07）
├── src/
│   ├── shared/                 # 前后端共享领域层（单一事实来源）
│   │   ├── tags.ts             # 14 维标签词表、能力推导、TagSet
│   │   ├── verbs.ts            # 12 动词白名单、VFX 预设、可玩性规则
│   │   └── types.ts            # 全栈共享 TS 接口定义
│   ├── client/                 # 前端应用
│   │   ├── core/               # 纯逻辑层（rules / status / needs / affordance / brain）
│   │   ├── engine/             # 宠物感知 FSM 与 13 个动作原语
│   │   ├── world/              # 示例世界、Three+Cannon 世界加载器、外观与粒子特效
│   │   ├── ui/                 # API 封装与界面面板管理
│   │   ├── styles/main.css     # 移轴与玻璃拟态样式
│   │   └── main.ts             # 装配与主循环、调试入口
│   └── server/                 # Fastify Node.js 服务端
│       ├── config/env.ts       # 环境变量与多后端配置加载（含密钥脱敏）
│       ├── services/           # MaaS 客户端、世界生成三轮自纠、玩法与物体生成
│       ├── storage/            # local(Memory+node:sqlite) / cloud(ioredis+mysql2)
│       ├── routes/             # /healthz、/api/world|affordances|objects、/api/archives
│       ├── app.ts              # Fastify 应用装配与静态托管
│       └── index.ts            # 服务启动入口
├── scripts/                    # TS 工具脚本（probeMaas / batchWorldTest）
├── tests/                      # Vitest 单元测试与 Fastify 路由集成测试
└── docs/                       # 架构、Schema 与部署文档
```

---

## 环境变量与存储模式

| 变量 | 默认值 | 说明 |
|---|---|---|
| `STORAGE_MODE` | `local` | `local` 使用内存 + `node:sqlite`；`cloud` 使用 `ioredis` + `mysql2` |
| `PORT` | `8848` | 服务监听端口（Docker 默认 `8080`） |
| `REDIS_URL` | 空 | `STORAGE_MODE=cloud` 时必填 |
| `MYSQL_URL` | 空 | `STORAGE_MODE=cloud` 时必填 |
| `MAAS_PROVIDER` | `huawei` | `huawei` / `deepseek` / 自定义 OpenAI 兼容 |
| `MAAS_API_KEY` | 空 | 推理服务密钥（不填不影响内置世界运行） |
| `MAAS_PRESETS` | 空 | 可选 JSON 数组，配置多后端按顺序容错降级 |

---

## 接口一览

| 方法 | 路径 | 作用 |
|---|---|---|
| `GET` | `/healthz` | 各依赖连通状态（`storageMode` / MaaS / 运行态 / 存档，密钥仅掩码） |
| `POST` | `/api/world` | `{ prompt }` → 世界 JSON（含三轮自纠、空间清洗、可玩性校验） |
| `POST` | `/api/affordances` | `{ world }` → AI 为当前世界设计的新玩法数组 |
| `POST` | `/api/objects` | `{ prompt, world }` → 增量添加 1~3 个静态物体 |
| `POST` | `/api/archives` | `{ world, title? }` → 保存世界存档 |
| `GET` | `/api/archives` | 获取最近的世界存档列表 |
| `GET` | `/api/archives/:id` | 按 ID 读取单个世界存档 |

---

## 测试与调试

### 自动化检查

```bash
npm run typecheck    # TypeScript 严格检查（Client + Server）
npm test             # Vitest 单元测试 + Fastify 路由集成测试
npm run build        # 完整构建 dist/client 与 dist/server
```

### 运行期调试参数

- `?selftest=1`：规则层自检，把宠物依次传送到每块地形并统计命中的规则
- `?selftest=brain`：行为层自检，模拟 180 秒并输出行为打分、打断与需求统计
- `?world=elements`：直接加载指定内置世界（`meadow` / `elements` / `factory` / `playground`）
- `?pose=sit`：强制摆出指定动作原语
- `?prompt=一只机器狗在结冰的湖边巡逻`：打开页面自动触发 AI 造物
- `?learn=1`：打开页面自动让 AI 设计新玩法
- `?audit=1`：打开页面自动展开行为审计面板

---

## 容器化部署

```bash
cp .env.example .env
# 在 .env 中填入 MAAS_API_KEY
docker compose up -d --build
```

详情请参阅 [docs/architecture.md](docs/architecture.md) 与 [docs/deployment.md](docs/deployment.md)。
