# -*- coding: utf-8 -*-
"""
batch_world_test.py —— 用一批提示词压测"AI 造世界"
=====================================================
对每个提示词：调 /api/world -> 结构校验 -> 空间校验 -> 可玩性校验，汇总成表。

检查项：
  ok        接口是否成功
  base      第一块地形是不是 24×24 的底座
  bounds    所有物体是否落在 ±12 的台面内
  overlap   地形/静物之间是否重叠
  spawn     宠物出生点是否卡在物体里
  life      宠物是否有生命维度标签
  props     静物数量
  plays     至少一条内置行为能命中（否则这世界"没得玩"）

用法：
    python tools/batch_world_test.py [--out result.json]
"""
import argparse
import json
import os
import sys
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), "server"))
import petverse_server as S  # noqa: E402

BASE = "http://127.0.0.1:8848"

PROMPTS = [
    "一只毛茸茸的小狗在雪地和冒着热气的温泉之间巡逻",
    "一只机械猫在废弃工厂里巡视",
    "一只冰霜史莱姆闯进熔岩洞穴",
    "沙漠绿洲边，一只小蜥蜴在仙人掌和石堆之间爬",
    "樱花庭院里，一只白兔在花瓣堆里打滚",
    "太空站舱内，一台维修机器人绕着一堆管线走",
    "雨林树屋旁，一只小猴在藤蔓和果堆之间跳",
    "炼金实验室里，一只会说话的猫头鹰守在药瓶旁",
    "火山脚下，一只小火龙在岩浆和黑曜石之间游荡",
    "海底珊瑚礁，一只小海马在贝壳和水草之间漂",
    "秋日公园长椅上，一只橘猫在落叶堆里睡觉",
    "冰雪球场上，一只机器狗在冰面和雪堆之间巡逻",
]

# ---- 内置行为的匹配条件（与 src/affordance.js 保持一致）----
BUILTIN = [
    ("赏花", ["eyes"], ["fragrant", "colorful"]),
    ("推石头", ["paws"], ["heavy", "solid"]),
    ("趴下歇脚", ["quadruped"], ["flat"]),
    ("追球", ["quadruped"], ["rollable"]),
    ("啃花", ["herbivore", "mouth"], ["edible"]),
]

CAP_RULES = {
    "quadruped": ["eyes", "nose", "paws", "mouth"],
    "blob": ["eyes", "mouth"],
    "machine": ["eyes"],
    "furry": ["claws"],
}


def derive_caps(tags):
    out = set()
    for t in tags:
        for c in CAP_RULES.get(t, []):
            out.add(c)
    return out


def norm(tags):
    """把短名规范成集合，用于检查和比较"""
    return set(tags or [])


def aabb(o):
    x, y, z = o["pos"]
    w, h, d = o["size"]
    return (x - w / 2, x + w / 2, y - h / 2, y + h / 2, z - d / 2, z + d / 2)


def overlap(a, b):
    ax0, ax1, ay0, ay1, az0, az1 = aabb(a)
    bx0, bx1, by0, by1, bz0, bz1 = aabb(b)
    return (ax0 < bx1 and ax1 > bx0 and ay0 < by1 and ay1 > by0 and az0 < bz1 and az1 > bz0)


def check_world(w):
    r = {}
    # base
    t0 = (w.get("terrain") or [{}])[0]
    r["base"] = bool(
        t0.get("size") == [24, 0.4, 24] and t0.get("pos") == [0, 0.2, 0]
    )

    # bounds
    objs = (w.get("terrain") or []) + (w.get("props") or [])
    r["bounds"] = True
    for o in objs:
        try:
            x, y, z = o["pos"]
            ww, hh, dd = o["size"]
        except Exception:
            r["bounds"] = False
            break
        if abs(x) + ww / 2 > 12.5 or abs(z) + dd / 2 > 12.5:
            r["bounds"] = False

    # overlap（底座不算，因为所有东西都站在它上面）
    r["overlap"] = 0
    terr = (w.get("terrain") or [])[1:]
    props = w.get("props") or []
    for i in range(len(terr)):
        for j in range(i + 1, len(terr)):
            if overlap(terr[i], terr[j]):
                r["overlap"] += 1
    for i in range(len(props)):
        for j in range(i + 1, len(props)):
            if overlap(props[i], props[j]):
                r["overlap"] += 1

    # 宠物出生点是否陷在静物里
    pet = w.get("pet") or {}
    r["spawn"] = True
    if pet.get("pos"):
        px, py, pz = pet["pos"]
        for p in props:
            x0, x1, y0, y1, z0, z1 = aabb(p)
            if x0 - 0.5 < px < x1 + 0.5 and z0 - 0.5 < pz < z1 + 0.5:
                r["spawn"] = False

    # 标签
    ptags = norm(pet.get("tags"))
    caps = derive_caps(ptags) | ptags
    r["life"] = bool(ptags & {"warm_blooded", "cold_blooded", "machine"})

    r["props"] = len(props)

    # 可玩性：至少一条内置行为能命中
    plays = []
    for name, self_req, tgt_req in BUILTIN:
        if not all(s in caps for s in self_req):
            continue
        for p in props:
            if all(t in norm(p.get("tags")) for t in tgt_req):
                plays.append(name)
                break
    r["plays"] = sorted(set(plays))
    r["playable"] = len(plays) > 0
    return r


def call_world(prompt):
    body = json.dumps({"prompt": prompt}).encode("utf-8")
    req = urllib.request.Request(BASE + "/api/world", data=body,
                                 headers={"Content-Type": "application/json"}, method="POST")
    t0 = time.time()
    with urllib.request.urlopen(req, timeout=300) as resp:
        d = json.loads(resp.read().decode("utf-8"))
    d["_elapsed"] = round(time.time() - t0, 1)
    d["_prompt"] = prompt
    return d


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=r"C:\Temp\world_batch.json")
    args = ap.parse_args()

    rows = []
    for i, p in enumerate(PROMPTS):
        print("[%2d/%d] %s" % (i + 1, len(PROMPTS), p[:24]))
        try:
            d = call_world(p)
        except Exception as e:
            rows.append({"prompt": p, "ok": False, "error": "%s: %s" % (type(e).__name__, e)})
            time.sleep(3)   # 失败后缓一下，避免持续触发限流
            continue
        # 连续请求之间留间隔：平台对突发调用会返回 403/81006
        if i < len(PROMPTS) - 1:
            time.sleep(2)

        row = {"prompt": p, "ok": d.get("ok"), "elapsed": d.get("_elapsed"),
               "attempts": d.get("attempts"),
               "tokens": (d.get("usage") or {}).get("total_tokens")}
        if not d.get("ok"):
            row["error"] = d.get("error")
        else:
            w = d["world"]
            row["title"] = (w.get("meta") or {}).get("title")
            row["pet"] = (w.get("pet") or {}).get("name")
            row["checks"] = check_world(w)
            row["world"] = w
        rows.append(row)

    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(rows, f, ensure_ascii=False, indent=2)

    # ---- 汇总 ----
    ok = [r for r in rows if r["ok"]]
    print("\n" + "=" * 78)
    print("成功 %d / %d" % (len(ok), len(rows)))
    if ok:
        ev = [r["elapsed"] for r in ok]
        tk = [r["tokens"] or 0 for r in ok]
        print("平均耗时 %.1fs  最长 %.1fs   平均 tokens %d" % (sum(ev) / len(ev), max(ev), sum(tk) / len(tk)))
        print("%-22s %-6s %-5s %-5s %-8s %-6s %s" % ("场景", "耗时", "静物", "底座", "可玩行为", "重叠", "结论"))
        for r in ok:
            c = r["checks"]
            verdict = "OK" if (c["base"] and c["bounds"] and c["playable"] and c["overlap"] == 0 and c["life"]) else "检查"
            print("%-22s %5.1fs %5d %5s %-8d %6d %s" % (
                r["title"][:10], r["elapsed"], c["props"], "Y" if c["base"] else "N",
                len(c["plays"]), c["overlap"], verdict))
    for r in rows:
        if not r["ok"]:
            print("FAIL", r["prompt"][:20], r.get("error"))
    print("明细已写入", args.out)


if __name__ == "__main__":
    main()
