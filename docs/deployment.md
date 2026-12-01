# PetVerse 部署指南

## 1. 本地开发模式（`STORAGE_MODE=local`）

适合本机开发与功能验证，无需安装 Redis 或 MySQL：

```bash
npm install
cp .env.example .env
# 在 .env 中填入 MAAS_API_KEY（可选，未填时仍可使用内置世界与自检）
npm run dev
```

访问 `http://127.0.0.1:5173`。

---

## 2. 本地生产构建与运行

```bash
npm run build
npm start
```

构建产物输出至：
- 前端静态资源：`dist/client/`
- 服务端 JS 产物：`dist/server/`

Fastify 监听 `PORT`（默认 `8848`），单端口同时提供页面与 API。可通过 `GET /healthz` 确认当前存储后端与推理服务状态。

---

## 3. Docker Compose 部署（App + Redis + MySQL）

适用于快速验证云端依赖形态或单台云服务器一键拉起：

```bash
cp .env.example .env
# 确保填入 MAAS_API_KEY
docker compose up -d --build
```

默认暴露 `8080` 端口：
- 健康检查：`curl http://127.0.0.1:8080/healthz`
- 访问页面：`http://<服务器IP>:8080`

---

## 4. 华为云托管 RDS / DCS 部署

在华为云主机（ECS / HECS）对接托管 MySQL（RDS）与 Redis（DCS）时：

1. 在 `.env` 中显式指定：
   ```dotenv
   STORAGE_MODE=cloud
   PORT=8080
   REDIS_URL=redis://:<password>@<dcs-private-ip>:6379/0
   MYSQL_URL=mysql://<user>:<password>@<rds-private-ip>:3306/petverse
   MAAS_PROVIDER=huawei
   MAAS_API_KEY=<your-maas-key>
   ```
2. 仅启动应用容器或直接运行 Node 进程：
   ```bash
   docker build -t petverse:latest .
   docker run -d --name petverse --restart unless-stopped -p 8080:8080 --env-file .env petverse:latest
   ```
3. 服务端启动时会自动按文件名升序执行 `db/migrations/*.sql`，并在 `schema_migrations` 表记录版本，保证幂等。
