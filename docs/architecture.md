# PetVerse 系统架构说明

## 1. 设计哲学：正交标签与组合爆炸

PetVerse 不对任何具体物种或物体做硬编码分支，而是将一切交互抽象为 **标签集合的匹配与状态派生**：

```text
自然语言描述 ──> MaaS 大模型 ──> 带语义标签的世界 JSON
                                      │
          ┌───────────────────────────┴───────────────────────────┐
          ▼                                                       ▼
   物理化学规则层 (rules.ts)                               行为决策层 (brain.ts)
   实体 A 标签 × 实体 B 标签                                需求紧迫度 × 动机权重 × 距离 × 新鲜度
          │                                                       │
          ▼                                                       ▼
   状态看板 (status.ts) ──> 派生新标签 (state:*)            动作原语 (animation.ts) + 效果结算
          │                 (可触发下一跳链式规则)
          ▼
   外观与粒子层 (appearance.ts / effects.ts) + 推理链面板 (uiManager.ts)
```

- **单一事实来源 (`src/shared/`)**：14 维标签词表 `VOCAB`、体质到能力推导表 `CAP_RULES`、12 个动作原语白名单 `VERBS` 与全栈类型均定义在 `src/shared/`，前后端与测试脚本共享同一份契约。
- **可解释推理链**：每次规则命中都会生成 `A 标签 × B 标签 → [规则 ID] 规则名 → 效果` 的结构化解释，实时展示在侧边栏。

---

## 2. 前后端分层职责

### 前端 (`src/client/`)

| 分层 | 目录 | 职责 |
|---|---|---|
| 纯逻辑层 | `src/client/core/` | `rules.ts`、`status.ts`、`needs.ts`、`affordance.ts`、`brain.ts`。零 Three.js / DOM 依赖，可直接在 Node Vitest 中高速单测 |
| 3D 世界层 | `src/client/world/` | `samples.ts`、`worldLoader.ts`、`appearance.ts`、`effects.ts`。负责 Three.js Mesh、Cannon-es 刚体装配与粒子特效 |
| 动作控制层 | `src/client/engine/` | `petController.ts`、`animation.ts`。Cannon 向下射线感知、FSM（Idle / Patrol / React）、拖拽抓取与 13 组姿态插值 |
| 界面交互层 | `src/client/ui/` | `api.ts`、`uiManager.ts`。后端接口调用与侧边栏、检查器、JSON 抽屉、行为审计面板渲染 |

### 服务端 (`src/server/`)

| 分层 | 目录 | 职责 |
|---|---|---|
| 配置层 | `src/server/config/env.ts` | 统一加载 `.env` / 环境变量 / `~/.petverse/credentials.json`，提供脱敏配置摘要 |
| 推理与校验层 | `src/server/services/` | `maasClient.ts`（多后端容错 + 指数退避）、`worldGen.ts`（三轮自纠 + 空间清洗 + 可玩性校验）、`objectGen.ts`、`affordanceGen.ts` |
| 存储抽象层 | `src/server/storage/` | 统一 `RuntimeStore` 与 `ArchiveStore` 接口，受 `STORAGE_MODE` 控制 |
| 路由层 | `src/server/routes/` | 薄 Fastify 路由（`/healthz`、`/api/world`、`/api/affordances`、`/api/objects`、`/api/archives`） |

---

## 3. 存储双模式 (`STORAGE_MODE`)

通过环境变量 `STORAGE_MODE` 显式控制存储实现，业务代码不感知底层差异：

| 模式 | `RuntimeStore`（高频会话/日志） | `ArchiveStore`（世界存档持久化） | 适用场景 |
|---|---|---|---|
| `local`（默认） | 进程内存 `Map`（含 TTL 过期清理） | Node 24 原生 `node:sqlite`（默认 `~/.petverse/petverse.db`） | 本地开发、单机演示、自动化测试 |
| `cloud` | `ioredis`（前缀 `pv:`，统一 TTL） | `mysql2/promise`（启动幂等执行 `db/migrations/*.sql`） | Docker Compose、华为云 ECS + DCS + RDS 部署 |
