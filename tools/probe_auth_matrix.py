# -*- coding: utf-8 -*-
"""
probe_auth_matrix.py —— 用同一把 Key 试多种鉴权头，看哪种被服务端接受。
81003 表示"Bearer 后面的内容解析不了"，所以要确认这把 Key 到底属于哪种凭证。
"""
import csv
import json
import ssl
import urllib.error
import urllib.request

CSV_PATH = r"D:\desktop\学习\华为ICT创新赛\PetVerse\ModelArts.csv"
URL = "https://api.modelarts-maas.com/v2/models"

CTX = ssl.create_default_context()
CTX.check_hostname = False
CTX.verify_mode = ssl.CERT_NONE


def load_row():
    with open(CSV_PATH, "r", encoding="utf-8-sig") as f:
        return next(csv.DictReader(f))


def call(headers, url=URL):
    req = urllib.request.Request(url, headers=headers, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=20, context=CTX) as r:
            return r.status, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")
    except Exception as e:
        return None, "%s: %s" % (type(e).__name__, e)


def brief(body):
    try:
        d = json.loads(body)
        if isinstance(d, dict):
            if "error" in d:
                return "%s | %s" % (d["error"].get("code"), d["error"].get("message", "")[:110])
            return json.dumps(d, ensure_ascii=False)[:200]
    except Exception:
        pass
    return " ".join(body.split())[:200]


def main():
    row = load_row()
    key = row["api_key"].strip()
    proj = row.get("project_id", "").strip()
    dom = row.get("domain_id", "").strip()

    variants = [
        ("Bearer（标准）", {"Authorization": "Bearer " + key}),
        ("Bearer + ProjectId", {"Authorization": "Bearer " + key, "X-Project-Id": proj}),
        ("X-Auth-Token", {"X-Auth-Token": key}),
        ("Authorization 裸值", {"Authorization": key}),
        ("api-key 头", {"api-key": key}),
        ("X-Api-Key 头", {"X-Api-Key": key}),
        ("AK/SK 形式(AK=key)", {"X-Auth-Token": key, "X-Domain-Id": dom}),
    ]

    for name, h in variants:
        status, body = call(h)
        # 掩码
        body = body.replace(key, key[:6] + "***")
        print("[%s] %s" % (status if status else "ERR", name))
        print("     " + brief(body))
    print("-" * 70)

    # 顺手确认域名解析与 TLS 是否正常（排除网络问题）
    import socket
    try:
        ip = socket.gethostbyname("api.modelarts-maas.com")
        print("DNS api.modelarts-maas.com ->", ip)
    except Exception as e:
        print("DNS 解析失败：", e)


if __name__ == "__main__":
    main()
