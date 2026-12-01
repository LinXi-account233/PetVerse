# -*- coding: utf-8 -*-
"""
probe_modelarts.py —— 探测华为云 ModelArts / MaaS 的接入点是否可用
只做只读探测（列模型 / 发一条最小对话），不写入任何数据。
密钥从 CSV 读取，输出中对密钥做掩码，避免泄漏到日志。
"""
import csv
import json
import ssl
import sys
import urllib.error
import urllib.request

CSV_PATH = r"D:\desktop\学习\华为ICT创新赛\PetVerse\ModelArts.csv"


def load_key():
    with open(CSV_PATH, "r", encoding="utf-8-sig") as f:
        row = next(csv.DictReader(f))
    return row["api_key"].strip(), row


CTX = ssl.create_default_context()
CTX.check_hostname = False
CTX.verify_mode = ssl.CERT_NONE


def call(url, method="GET", payload=None, key=""):
    data = None
    headers = {
        "Authorization": "Bearer " + key,
        "Content-Type": "application/json",
        "User-Agent": "PetVerse-Probe/1.0",
    }
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=25, context=CTX) as r:
            body = r.read().decode("utf-8", "replace")
            return r.status, body
    except urllib.error.HTTPError as e:
        try:
            body = e.read().decode("utf-8", "replace")
        except Exception:
            body = ""
        return e.code, body
    except Exception as e:  # DNS / TLS / 超时
        return None, "%s: %s" % (type(e).__name__, e)


def short(text, n=400):
    text = " ".join(text.split())
    return text[:n] + ("…" if len(text) > n else "")


def main():
    key, row = load_key()
    print("密钥长度=%d  掩码=%s…%s  scope=%s  workspace_id=%s"
          % (len(key), key[:6], key[-4:], row.get("scope"), row.get("workspace_id")))
    print("project_id=%s  domain_id=%s" % (row.get("project_id"), row.get("domain_id")))
    print("-" * 78)

    tests = [
        ("MaaS V2 模型列表", "GET", "https://api.modelarts-maas.com/v2/models", None),
        ("MaaS V1 模型列表", "GET", "https://api.modelarts-maas.com/v1/models", None),
        ("MaaS V2 对话(DeepSeek-V3)", "POST", "https://api.modelarts-maas.com/v2/chat/completions",
         {"model": "DeepSeek-V3", "messages": [{"role": "user", "content": "hi"}], "max_tokens": 8}),
        ("MaaS V1 对话(DeepSeek-V3)", "POST", "https://api.modelarts-maas.com/v1/chat/completions",
         {"model": "DeepSeek-V3", "messages": [{"role": "user", "content": "hi"}], "max_tokens": 8}),
    ]

    for name, method, url, payload in tests:
        status, body = call(url, method, payload, key)
        # 掩码：万一服务端回显了密钥
        body = body.replace(key, key[:6] + "***" + key[-4:])
        print("[%s] %s" % (status if status else "ERR", name))
        print("      %s" % url)
        print("      %s" % short(body))
        print()


if __name__ == "__main__":
    main()
