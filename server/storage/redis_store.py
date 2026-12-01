# -*- coding: utf-8 -*-
"""
redis_store.py —— 运行时状态存储（Redis / 内存降级）
================================================================
存什么：当前世界快照、宠物需求、行为日志。
特点：高频读写、可以丢（丢了最多是"这一局从头开始"），所以全部带 TTL。

为什么要有降级：Redis 连不上时如果直接 500，评委点开页面就是白屏。
降级到进程内存后功能照常，只是重启即失。
"""
import json
import time


class RuntimeStore:
    def __init__(self, url="", ttl=3600, prefix="pv:"):
        self.url = url
        self.ttl = ttl
        self.prefix = prefix
        self.kind = "memory"
        self._mem = {}
        self._client = None
        self._err = ""

        if url:
            try:
                import redis  # 延迟导入：没装也能跑降级模式
                client = redis.Redis.from_url(url, decode_responses=True,
                                              socket_connect_timeout=3, socket_timeout=3)
                client.ping()
                self._client = client
                self.kind = "redis"
            except Exception as e:
                self._err = "%s: %s" % (type(e).__name__, e)
                print("[storage] Redis 不可用，降级到内存：%s" % self._err)

    # ---------------- 会话快照 ----------------
    def save_session(self, sid, payload):
        key = self.prefix + "session:" + sid
        data = json.dumps(payload, ensure_ascii=False)
        if self._client:
            self._client.setex(key, self.ttl, data)
        else:
            self._mem[key] = (data, time.time() + self.ttl)
        return True

    def get_session(self, sid):
        key = self.prefix + "session:" + sid
        if self._client:
            raw = self._client.get(key)
        else:
            item = self._mem.get(key)
            if not item:
                return None
            raw, expire = item
            if expire < time.time():
                self._mem.pop(key, None)
                return None
        return json.loads(raw) if raw else None

    # ---------------- 行为日志 ----------------
    def push_log(self, sid, entry, maxlen=200):
        key = self.prefix + "log:" + sid
        line = json.dumps(entry, ensure_ascii=False)
        if self._client:
            pipe = self._client.pipeline()
            pipe.lpush(key, line)
            pipe.ltrim(key, 0, maxlen - 1)
            pipe.expire(key, self.ttl)
            pipe.execute()
        else:
            arr = self._mem.setdefault(key, [])
            if isinstance(arr, list):
                arr.insert(0, entry)
                del arr[maxlen:]

    def get_log(self, sid, limit=50):
        key = self.prefix + "log:" + sid
        if self._client:
            return [json.loads(x) for x in self._client.lrange(key, 0, limit - 1)]
        arr = self._mem.get(key, [])
        return arr[:limit] if isinstance(arr, list) else []

    def health(self):
        if self._client:
            try:
                self._client.ping()
                return {"ok": True, "backend": "redis"}
            except Exception as e:
                return {"ok": False, "backend": "redis", "error": str(e)}
        return {"ok": True, "backend": "memory",
                "note": "未配置 Redis 或连接失败，运行在内存降级模式" + (("：" + self._err) if self._err else "")}
