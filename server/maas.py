# -*- coding: utf-8 -*-
"""
maas.py —— 华为云 MaaS 客户端
================================================================
只做一件事：把"发一条对话"包装成带超时、重试、错误映射的可靠调用。
提示词、校验、业务逻辑都不在这里，避免这个文件变成第二个上帝类。

关于错误码（已实测）：
  401 ModelArts.81003  鉴权失败 —— Key 无效、过期、或不是 MaaS 的 Key
  403 ModelArts.81006  资源被冻结 —— 常见于欠费或瞬时限流
  404 ModelArts.81009  模型不存在 —— model 参数写错
  429                  调用过于频繁 / 额度用尽
"""
import json
import ssl
import sys
import time
import urllib.error
import urllib.request


class MaasError(Exception):
    def __init__(self, code, body):
        super().__init__("%s: %s" % (code, body[:200]))
        self.code = code
        self.body = body


# 只在需要时创建；verify 交给系统默认证书
_CTX = ssl.create_default_context()


class MaasClient:
    def __init__(self, settings, retries=4):
        self.endpoint = settings.maas_endpoint
        self.model = settings.maas_model
        self.api_key = settings.maas_api_key
        self.retries = retries

    def chat(self, messages, max_tokens=2400, temperature=0.8):
        """返回 (content, usage)。失败抛 MaasError。"""
        if not self.api_key:
            raise MaasError(0, "未配置 MAAS_API_KEY")

        payload = json.dumps({
            "model": self.model,
            "messages": messages,
            "max_tokens": max_tokens,
            "temperature": temperature,
            "stream": False,
        }).encode("utf-8")

        last = None
        for attempt in range(self.retries):
            req = urllib.request.Request(self.endpoint, data=payload, method="POST", headers={
                "Authorization": "Bearer " + self.api_key,
                "Content-Type": "application/json",
            })
            try:
                with urllib.request.urlopen(req, timeout=180, context=_CTX) as r:
                    data = json.loads(r.read().decode("utf-8"))
                choice = data["choices"][0]["message"]
                return choice.get("content") or "", data.get("usage", {})
            except urllib.error.HTTPError as e:
                detail = ""
                try:
                    detail = e.read().decode("utf-8", "replace")
                except Exception:
                    pass
                last = MaasError(e.code, detail)
                # 403/429/5xx 多半是瞬时限流，退避重试；4xx 其余的直接抛
                if e.code in (403, 408, 429, 500, 502, 503) and attempt < self.retries - 1:
                    wait = 1.5 * (2 ** attempt)
                    sys.stderr.write("[maas] %s，%.0fs 后重试（%d/%d）\n"
                                     % (e.code, wait, attempt + 1, self.retries))
                    sys.stderr.flush()
                    time.sleep(wait)
                    continue
                raise last
            except Exception as e:
                last = MaasError(0, "%s: %s" % (type(e).__name__, e))
                if attempt < self.retries - 1:
                    time.sleep(1.5 * (2 ** attempt))
                    continue
                raise last
        raise last

    def probe(self):
        """健康检查：发一次极小的请求，判断服务是否可用"""
        try:
            self.chat([{"role": "user", "content": "hi"}], max_tokens=4, temperature=0)
            return {"ok": True}
        except MaasError as e:
            return {"ok": False, "code": e.code, "error": e.body[:160]}


def friendly_error(e):
    """把上游错误翻译成给人看的中文"""
    if not isinstance(e, MaasError):
        return "内部错误：%s" % e
    if e.code == 401:
        return "API Key 无效或已过期（401），请检查 MAAS_API_KEY"
    if e.code == 403:
        return "华为云返回 403：模型服务资源被冻结或账号欠费，请到费用中心确认"
    if e.code == 404:
        return "模型不存在（404），请检查模型名称"
    if e.code == 429:
        return "调用过于频繁或额度用尽（429），请稍后重试"
    if e.code == 0:
        return e.body[:200]
    return "MaaS 返回 %s：%s" % (e.code, e.body[:200])
