# AGENTS.md —— 接手这个仓库前，先读我

> 给代码智能体与人类开发者的项目级工程规范。

## 一、阅读顺序

| 顺序 | 文件 | 为什么读 |
|---|---|---|
| 1 | **本文件** | 5 分钟了解全局架构、核心铁律与工程约束 |
| 2 | [docs/architecture.md](docs/architecture.md) | 标签驱动引擎、规则推理链、存储双模式与目录分层 |
| 3 | [docs/affordance-schema.md](docs/affordance-schema.md) | 行为条目的数据结构、S01~S13 校验规则、频率与打断公式 |
| 4 | [README.md](README.md) | 运行方式、目录结构、测试与自检命令 |

## 二、这是什么

「幻宠界 PetVerse」是一个**标签驱动的涌现式 3D 宠物世界**（Node.js + TypeScript 全栈架构）。

核心思想：用户说一句话 → 华为云 MaaS（或任意 OpenAI 兼容后端）生成带语义标签的世界 JSON → 前端用规则表匹配标签组合，自动推演出失温、锈蚀、沸腾、短路、赏花、推石头……**同一套代码，换一份 JSON 就是一个新世界**。

技术栈：
- **共享领域层（`src/shared/`）**：TypeScript 单一事实来源（14 维标签词表、能力推导、动词白名单、核心类型契约）
- **前端（`src/client/`）**：Vite + TypeScript + `three` + `cannon-es`
- **服务端（`src/server/`）**：Node.js (>=24) + TypeScript + Fastify
- **存储双模式**：通过 `STORAGE_MODE=local | cloud` 显式切换
  - `local`（本地开发）：进程内存 RuntimeStore + Node 24 内置 `node:sqlite`
  - `cloud`（云端部署）：`ioredis`（DCS Redis）+ `mysql2`（RDS MySQL，启动幂等执行 `db/migrations/*.sql`）

## 三、三条铁律（违反任何一条都算 bug）

1. **不许硬编码物体名**。不写 `if (pet == 'cat' && ground == 'water')`，只写标签组合规则。新增动物/地形/静物一律靠新增标签与数据。
2. **扩展优先走数据，不走代码**。能通过「新增 JSON / 新增规则条目 / 新增行为条目」实现的，就不改引擎。
3. **华为云相关细节必须核实**。API 字段、鉴权方式、模型名、区域、规格，不许凭印象编造。

## 四、目录结构

```text
PetVerse/
├── src/
│   ├── shared/      # 前后端共享标签词表、动词白名单与类型定义
│   ├── client/      # Vite + Three.js + Cannon-es 前端（core / engine / world / ui）
│   └── server/      # Fastify + TypeScript 服务端（config / services / storage / routes）
├── scripts/         # TS 工具脚本（批量世界生成压测、MaaS 连通性探测）
├── tests/           # Vitest 单元测试与 Fastify 路由集成测试
├── db/migrations/   # MySQL 建表迁移脚本
├── schema/          # 行为条目 JSON Schema
└── docs/            # 架构说明、行为规范、部署指南与过程留证
```

## 五、怎么跑

```bash
npm install
cp .env.example .env      # 如需 AI 造物，填入 MAAS_API_KEY；默认 STORAGE_MODE=local

# 开发模式（Vite :5173 + Fastify :8848 联动热更新）
npm run dev

# 生产构建与单端口运行
npm run build
npm start                 # 默认监听 http://127.0.0.1:8848
```

## 六、怎么验证（改完必须跑）

```bash
npm run typecheck         # 前后端严格 TypeScript 类型检查
npm test                  # Vitest 单元测试与路由集成测试
npm run build             # Vite 前端打包 + tsc 服务端编译

# 运行期自检参数（打开页面时附带）
#   ?selftest=1           规则层：宠物依次传送到每块地形，统计命中规则
#   ?selftest=brain       行为层：庭院仿真 3 分钟，统计行为打分与打断
#   ?pose=sit             动画调试：强制摆指定动作原语
#   ?audit=1              打开即展开行为审计面板

npm run probe:maas        # MaaS 连通性探测
npm run test:batch        # 批量世界生成压测（需先启动服务与配置 MaaS Key）
```

## 七、禁忌清单

- ❌ 不要把 `.env`、`*.key`、`*.pem` 或任何明文密钥提交进仓库（已在 `.gitignore`）
- ❌ 不要引入 Python 依赖或绕开 `src/shared/` 各自维护一份标签词表
- ❌ 不要把存储读写塞进路由或 AI 生成业务逻辑，统一走 `src/server/storage/` 与 `src/server/config/env.ts`
- ❌ 不要在演示路径上留下未捕获异常
