# -*- coding: utf-8 -*-
"""
app.py —— HTTP 服务入口（FastAPI）
================================================================
职责只有三件：路由、静态托管、健康检查。
业务逻辑全在 worldgen / affordance_gen / storage 里，这个文件保持薄。

启动：
    python server/app.py
    # 或
    uvicorn app:app --host 0.0.0.0 --port 8848

接口：
    GET  /healthz            各依赖联通状态（MaaS / Redis / MySQL）
    POST /api/world          { prompt } -> 世界 JSON
    POST /api/affordances    { world } -> 新玩法数组
    POST /api/archives       { world, title? } -> 存档到 RDS
    GET  /api/archives       最近存档列表
    GET  /api/archives/{id}  取回某个存档
"""
import os
import sys

# 让 "python server/app.py" 与 "uvicorn app:app" 两种方式都能 import 同目录模块
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from config import Settings
from maas import MaasClient
from worldgen import generate_world
from affordance_gen import generate_affordances
from objectgen import generate_objects
from storage import RuntimeStore, ArchiveStore

settings = Settings()
client = MaasClient(settings)
runtime = RuntimeStore(settings.redis_url, settings.session_ttl)
archive = ArchiveStore(settings.mysql_url, settings.sqlite_path)

app = FastAPI(title="PetVerse API", version="0.3.0",
              description="幻宠界 PetVerse：标签驱动的涌现世界")


# ---------------------------------------------------------------------------
# 健康检查：一眼看出每个依赖是不是慢的/降级的
# ---------------------------------------------------------------------------
@app.get("/healthz")
def healthz():
    return {
        "ok": True,
        "config": settings.describe(),
        "storage": {
            "runtime": runtime.health(),
            "archive": archive.health(),
        },
    }


# ---------------------------------------------------------------------------
# 造物
# ---------------------------------------------------------------------------
@app.post("/api/world")
async def api_world(req: Request):
    body = await req.json()
    prompt = (body or {}).get("prompt", "").strip()
    if not prompt:
        return JSONResponse({"ok": False, "error": "prompt 为空"}, status_code=400)

    result = generate_world(client, prompt)
    if result.get("ok"):
        # 顺手把这一局的世界快照塞进 Redis，供多标签页/断线恢复使用
        try:
            runtime.save_session((body or {}).get("sid", "default"),
                                 {"prompt": prompt, "world": result["world"]})
        except Exception as e:
            print("[warn] 保存运行时快照失败：%s" % e)
    return JSONResponse(result, status_code=200 if result.get("ok") else 502)


# ---------------------------------------------------------------------------
# 学新玩法
# ---------------------------------------------------------------------------
@app.post("/api/affordances")
async def api_affordances(req: Request):
    body = await req.json()
    world = (body or {}).get("world")
    if not isinstance(world, dict):
        return JSONResponse({"ok": False, "error": "缺少 world"}, status_code=400)
    result = generate_affordances(client, world)
    return JSONResponse(result, status_code=200 if result.get("ok") else 502)


# ---------------------------------------------------------------------------
# 按文本新增物体（增量，不重建世界）
# ---------------------------------------------------------------------------
@app.post("/api/objects")
async def api_objects(req: Request):
    body = await req.json()
    prompt = (body or {}).get("prompt", "").strip()
    world = (body or {}).get("world")
    if not prompt:
        return JSONResponse({"ok": False, "error": "prompt 为空"}, status_code=400)
    if not isinstance(world, dict):
        return JSONResponse({"ok": False, "error": "缺少 world"}, status_code=400)
    result = generate_objects(client, prompt, world)
    return JSONResponse(result, status_code=200 if result.get("ok") else 502)


# ---------------------------------------------------------------------------
# 世界存档（RDS）
# ---------------------------------------------------------------------------
@app.post("/api/archives")
async def api_archive_save(req: Request):
    body = await req.json()
    world = (body or {}).get("world")
    if not isinstance(world, dict):
        return JSONResponse({"ok": False, "error": "缺少 world"}, status_code=400)
    meta = world.get("meta") or {}
    saved = archive.save_world(
        title=(body or {}).get("title") or meta.get("title") or "未命名世界",
        story=meta.get("story", ""),
        world=world,
        source=(body or {}).get("source", "ai"),
    )
    saved["backend"] = archive.kind
    return {"ok": True, "archive": saved}


@app.get("/api/archives")
def api_archive_list(limit: int = 20):
    return {"ok": True, "items": archive.list_worlds(limit), "backend": archive.kind}


@app.get("/api/archives/{wid}")
def api_archive_get(wid: int):
    item = archive.get_world(wid)
    if not item:
        return JSONResponse({"ok": False, "error": "不存在"}, status_code=404)
    return {"ok": True, **item}


# ---------------------------------------------------------------------------
# 静态资源：放在最后挂载，避免抢走上面的 API 路由
# ---------------------------------------------------------------------------
app.mount("/", StaticFiles(directory=settings.root, html=True), name="static")


def main():
    import uvicorn
    print("=" * 62)
    print(" 幻宠界 PetVerse 服务")
    print("   配置来源 : %s" % settings.config_source)
    print("   推理后端 : %s（%s）" % (settings.maas_label, settings.maas_provider))
    print("   模型     : %s" % settings.maas_model)
    if len(settings.maas_backends) > 1:
        print("   备用后端 : %d 个，按 config.json 的 presets 顺序尝试"
              % (len(settings.maas_backends) - 1))
    print("   Redis    : %s" % (runtime.kind if runtime.kind else "memory"))
    print("   存档     : %s" % archive.kind)
    print("   地址     : http://%s:%d" % (settings.host, settings.port))
    print("=" * 62)
    uvicorn.run(app, host=settings.host, port=settings.port, log_level="info")


if __name__ == "__main__":
    main()
