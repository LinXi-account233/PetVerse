# -*- coding: utf-8 -*-
"""
config.py —— 配置加载
================================================================
优先级（高的覆盖低的）：
    环境变量  >  server/config.json  >  ~/.petverse/credentials.json  >  内置默认值

为什么要有 config.json：
    调参方便。改 Key、换模型、换 Redis 地址不用碰代码，也不用重启命令行。
为什么还要环境变量：
    云上部署时用环境变量注入，密钥不会落到磁盘镜像里。

⚠️ server/config.json 里有明文密钥，已经在 .gitignore 里。
   开源前务必确认 `git status` 看不到它，仓库里只应该有 config.example.json。
"""
import json
import os

HOME = os.path.expanduser("~")
LOCAL_CRED = os.path.join(HOME, ".petverse", "credentials.json")
CONFIG_JSON = os.path.join(os.path.dirname(os.path.abspath(__file__)), "config.json")


def _read_json(path):
    if not os.path.isfile(path):
        return {}
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception as e:
        print("[config] 读取 %s 失败：%s" % (path, e))
        return {}


class Settings:
    def __init__(self):
        cfg = _read_json(CONFIG_JSON)
        cred = _read_json(LOCAL_CRED)

        maas = cfg.get("maas", {}) or {}
        redis_cfg = cfg.get("redis", {}) or {}
        mysql_cfg = cfg.get("mysql", {}) or {}
        server = cfg.get("server", {}) or {}

        self.root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

        # ---- 服务 ----
        self.host = os.environ.get("HOST") or server.get("host", "0.0.0.0")
        self.port = int(os.environ.get("PORT") or server.get("port", 8848))

        # ---- 华为云 MaaS ----
        self.maas_endpoint = (os.environ.get("MAAS_ENDPOINT")
                              or maas.get("endpoint")
                              or cred.get("endpoint")
                              or "https://api.modelarts-maas.com/v2/chat/completions")
        self.maas_model = (os.environ.get("MAAS_MODEL")
                           or maas.get("model")
                           or cred.get("model")
                           or "deepseek-v4.1-flash-1017")
        self.maas_api_key = (os.environ.get("MAAS_API_KEY")
                             or maas.get("api_key")
                             or cred.get("api_key")
                             or "")

        # ---- 存储 ----
        self.redis_url = os.environ.get("REDIS_URL") or redis_cfg.get("url", "")
        self.mysql_url = os.environ.get("MYSQL_URL") or mysql_cfg.get("url", "")
        self.sqlite_path = (os.environ.get("SQLITE_PATH")
                            or mysql_cfg.get("sqlite_path")
                            or os.path.join(HOME, ".petverse", "petverse.db"))
        self.session_ttl = int(os.environ.get("SESSION_TTL") or redis_cfg.get("ttl", 3600))

        self.config_source = "config.json" if cfg else ("credentials.json" if cred else "defaults")

    def describe(self):
        """给 /healthz 的安全摘要：绝不输出密钥本体"""
        k = self.maas_api_key
        return {
            "config_source": self.config_source,
            "port": self.port,
            "maas": {
                "endpoint": self.maas_endpoint,
                "model": self.maas_model,
                "key_present": bool(k),
                "key_masked": ("%s***%s" % (k[:4], k[-4:])) if len(k) > 12 else "",
            },
            "redis_url": self.redis_url or "(未配置，使用内存降级)",
            "mysql_url": self.mysql_url or "(未配置，使用 SQLite 降级)",
            "sqlite_path": self.sqlite_path,
        }
