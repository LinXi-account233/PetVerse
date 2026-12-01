# -*- coding: utf-8 -*-
"""
maas.py —— 通用推理客户端（OpenAI 兼容，多后端顺序尝试）
================================================================
只做一件事：把"发一条对话"包装成带超时、重试、错误映射的可靠调用。
提示词、校验、业务逻辑都不在这里，避免这个文件变成第二个上帝类。

华为云 MaaS、DeepSeek 以及任何 OpenAI 兼容的 /chat/completions 服务都用同一套格式。
settings.maas_backends 是按 config.json 里 presets 顺序排好的后端列表：
从第一个开始尝试，第一个成功就返回；失败就自动往下排，全部失败才抛最后一条错误。

常见错误码（各后端语义相近）：
  401  鉴权失败 —— Key 无效、过期，或不属于当前后端
  402  余额不足 —— DeepSeek 等按量付费账户欠费
  403  资源被冻结 / 无权限 —— 常见于欠费或瞬时限流
  404  接口或模型不存在 —— endpoint / model 写错
  429  调用过于频繁 / 额度用尽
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
        self.retries = retries
        backends = getattr(settings, "maas_backends", None)
        if not backends:
            # 兜底：settings 没有后端列表时，用旧单后端字段组一个
            backends = [{
                "name": getattr(settings, "maas_label", "推理服务"),
                "provider": getattr(settings, "maas_provider", "custom"),
                "label": getattr(settings, "maas_label", "推理服务"),
                "endpoint": settings.maas_endpoint,
                "model": settings.maas_model,
                "api_key": settings.maas_api_key,
            }]
        self.backends = backends
        # 兼容旧属性，指向第一个（主）后端
        p = backends[0]
        self.provider = p.get("provider")
        self.label = p.get("label")
        self.endpoint = p.get("endpoint")
        self.model = p.get("model")
        self.api_key = p.get("api_key")

    def chat(self, messages, max_tokens=2400, temperature=0.8):
        """按顺序尝试各后端；第一个成功即返回 (content, usage)。全部失败抛最后一个 MaasError。"""
        last = None
        for b in self.backends:
            try:
                return self._chat_one(b, messages, max_tokens, temperature)
            except MaasError as e:
                last = e
                sys.stderr.write("[llm] 后端「%s」失败（%s），按顺序尝试下一个\n"
                                 % (b.get("name"), e.code))
                sys.stderr.flush()
                continue
        raise last or MaasError(0, "没有可用的推理后端")

    def _chat_one(self, b, messages, max_tokens, temperature):
        """向单个后端发请求，带内部退避重试。"""
        if not b.get("endpoint") or not b.get("model"):
            raise MaasError(0, "后端「%s」缺少 endpoint / model" % b.get("name"))
        if not b.get("api_key"):
            raise MaasError(0, "后端「%s」未配置 API Key" % b.get("name"))

        payload = json.dumps({
            "model": b.get("model"),
            "messages": messages,
            "max_tokens": max_tokens,
            "temperature": temperature,
            "stream": False,
        }).encode("utf-8")

        last = None
        for attempt in range(self.retries):
            req = urllib.request.Request(b.get("endpoint"), data=payload, method="POST", headers={
                "Authorization": "Bearer " + b.get("api_key"),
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
                # 403/429/5xx 多半是瞬时限流，退避重试；4xx 其余的直接抛（交给外层换下一个后端）
                if e.code in (403, 408, 429, 500, 502, 503) and attempt < self.retries - 1:
                    wait = 1.5 * (2 ** attempt)
                    sys.stderr.write("[llm] %s，%.0fs 后重试（%d/%d）\n"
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
        """健康检查：按顺序探测，第一个可用的后端即返回 ok。"""
        last = None
        for b in self.backends:
            try:
                self._chat_one(b, [{"role": "user", "content": "hi"}], 4, 0)
                return {"ok": True, "backend": b.get("name"), "provider": b.get("provider")}
            except MaasError as e:
                last = e
        if last is None:
            return {"ok": False, "code": 0, "error": "没有可用的推理后端"}
        return {"ok": False, "code": last.code, "error": last.body[:160]}


def friendly_error(e):
    """把上游错误翻译成给人看的中文（不绑定具体厂商）"""
    if not isinstance(e, MaasError):
        return "内部错误：%s" % e
    if e.code == 401:
        return "鉴权失败（401）：API Key 无效或已过期，请检查对应后端的 Key"
    if e.code == 402:
        return "账户余额不足（402），请充值或换用其他推理后端"
    if e.code == 403:
        return "服务返回 403：资源被冻结或无权限（常见于欠费/限流），请检查账户状态"
    if e.code == 404:
        return "接口或模型不存在（404），请检查 endpoint 与 model 名称"
    if e.code == 429:
        return "调用过于频繁或额度用尽（429），请稍后重试"
    if e.code >= 500:
        return "推理服务返回 %s（服务端错误），请稍后重试" % e.code
    if e.code == 0:
        return e.body[:200]
    return "推理服务返回 %s：%s" % (e.code, e.body[:200])