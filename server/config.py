# -*- coding: utf-8 -*-
"""
config.py —— 配置加载
================================================================
优先级（2026-12 起调整）：
    server/config.json  >  环境变量  >  内置后端默认  >  ~/.petverse/credentials.json

也就是说：**config.json 里写了的字段，环境变量不再覆盖**。
云上容器没有 config.json（已在 .dockerignore 排除），所以部署时仍然靠环境变量注入。

多预设推理后端：
    config.json 的 maas.presets 是一个有序数组，可放多个后端（华为云 MaaS / DeepSeek /
    任意 OpenAI 兼容服务）。运行时从第一项开始尝试，失败自动往下排。
    presets 里的 api_key 留空时会回退环境变量，方便把 Key 放 .env。

⚠️ server/config.json 里有明文密钥，已经在 .gitignore 里。
   开源前务必确认 `git status` 看不到它，仓库里只应该有 config.example.json。
"""
import json
import os

HOME = os.path.expanduser("~")
LOCAL_CRED = os.path.join(HOME, ".petverse", "credentials.json")
CONFIG_JSON = os.path.join(os.path.dirname(os.path.abspath(__file__)), "config.json")

# 内置推理后端：这里只放"默认值"，真正生效的值由 config.json / 环境变量覆盖。
PROVIDERS = {
    "huawei": {
        "label": "华为云 MaaS",
        "endpoint": "https://api.modelarts-maas.com/v2/chat/completions",
        "model": "deepseek-v4.1-flash-1017",
    },
    "deepseek": {
        "label": "DeepSeek",
        "endpoint": "https://api.deepseek.com/chat/completions",
        "model": "deepseek-flash",
    },
}


def _provider_base(provider):
    """取某个后端的内置默认；未知 provider 视为 custom，沿用华为端点但 label 保留原名。"""
    base = PROVIDERS.get(provider)
    if base is None:
        return {"label": provider,
                "endpoint": PROVIDERS["huawei"]["endpoint"],
                "model": PROVIDERS["huawei"]["model"]}
    return base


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

        # ---- 服务（config > env）----
        self.host = server.get("host") or os.environ.get("HOST") or "0.0.0.0"
        self.port = int(server.get("port") or os.environ.get("PORT") or 8848)

        # ---- 推理后端：config.json > 环境变量 > 内置默认 > 凭据 ----
        env_provider = os.environ.get("MAAS_PROVIDER") or os.environ.get("LLM_PROVIDER")
        env_endpoint = os.environ.get("MAAS_ENDPOINT") or os.environ.get("LLM_ENDPOINT")
        env_model = os.environ.get("MAAS_MODEL") or os.environ.get("LLM_MODEL")
        env_key = os.environ.get("MAAS_API_KEY") or os.environ.get("LLM_API_KEY")

        self.maas_backends = []

        # 1) 优先按 config.json 的 presets 顺序组装后端列表
        presets = maas.get("presets")
        if isinstance(presets, list) and presets:
            for p in presets:
                if not isinstance(p, dict):
                    continue
                provider = p.get("provider") or maas.get("provider") or env_provider or "huawei"
                base = _provider_base(provider)
                self.maas_backends.append({
                    "name": p.get("name") or base["label"],
                    "provider": provider,
                    "label": base["label"],
                    "endpoint": p.get("endpoint") or base["endpoint"] or cred.get("endpoint"),
                    "model": p.get("model") or base["model"] or cred.get("model"),
                    # 预设自身的 Key 优先；留空则回退环境变量，方便把 Key 放 .env
                    "api_key": p.get("api_key") or env_key or cred.get("api_key") or "",
                })

        # 2) 没有 presets（或结构非法）时，退回单后端写法
        if not self.maas_backends:
            provider = maas.get("provider") or env_provider or "huawei"
            base = _provider_base(provider)
            self.maas_backends.append({
                "name": base["label"],
                "provider": provider,
                "label": base["label"],
                "endpoint": maas.get("endpoint") or env_endpoint or base["endpoint"] or cred.get("endpoint"),
                "model": maas.get("model") or env_model or base["model"] or cred.get("model"),
                "api_key": maas.get("api_key") or env_key or cred.get("api_key") or "",
            })

        # 兼容字段：都指向第一预设（主后端）
        primary = self.maas_backends[0]
        self.maas_provider = primary["provider"]
        self.maas_label = primary["label"]
        self.maas_endpoint = primary["endpoint"]
        self.maas_model = primary["model"]
        self.maas_api_key = primary["api_key"]

        # ---- 存储（config > env）----
        self.redis_url = redis_cfg.get("url") or os.environ.get("REDIS_URL") or ""
        self.mysql_url = mysql_cfg.get("url") or os.environ.get("MYSQL_URL") or ""
        self.sqlite_path = (mysql_cfg.get("sqlite_path")
                            or os.environ.get("SQLITE_PATH")
                            or os.path.join(HOME, ".petverse", "petverse.db"))
        self.session_ttl = int(redis_cfg.get("ttl") or os.environ.get("SESSION_TTL") or 3600)

        self.config_source = "config.json" if cfg else ("credentials.json" if cred else "defaults")

    def describe(self):
        """给 /healthz 的安全摘要：绝不输出密钥本体"""
        def mask(x):
            return ("%s***%s" % (x[:4], x[-4:])) if len(x) > 12 else ""

        backends = [{
            "name": b["name"],
            "provider": b["provider"],
            "label": b["label"],
            "endpoint": b["endpoint"],
            "model": b["model"],
            "key_present": bool(b["api_key"]),
            "key_masked": mask(b["api_key"]),
        } for b in self.maas_backends]

        return {
            "config_source": self.config_source,
            "port": self.port,
            "maas": {
                "provider": self.maas_provider,
                "label": self.maas_label,
                "endpoint": self.maas_endpoint,
                "model": self.maas_model,
                "key_present": bool(self.maas_api_key),
                "key_masked": mask(self.maas_api_key),
                "backends": backends,
            },
            "redis_url": self.redis_url or "(未配置，使用内存降级)",
            "mysql_url": self.mysql_url or "(未配置，使用 SQLite 降级)",
            "sqlite_path": self.sqlite_path,
        }