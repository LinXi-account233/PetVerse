# -*- coding: utf-8 -*-
"""
worldgen.py —— 世界生成（提示词 + 校验 + 清洗）
================================================================
职责链：
    自然语言 → 拼提示词 → 调 MaaS → 抠 JSON → 结构校验 → 空间清洗 → 可玩性校验

设计要点：
  · 不指望模型自觉：能用代码确定性修掉的（越界、重叠、缺字段）就修，修不了的才回喂重试
  · 可玩性是一等公民：一个"宠物什么都不能做"的世界等于没生成
"""
import json
import re

from maas import MaasError

# ---------------------------------------------------------------------------
# 标签词表（必须与前端 src/tags.js 保持一致）
# ---------------------------------------------------------------------------
TAG_VOCAB = """material: solid, liquid, gas, metal, mineral, plant, gel, powder
surface: furry, smooth, rough, porous
temp: hot, warm, cold
life: warm_blooded, cold_blooded, machine
body: blob, quadruped
trait: waterproof, flammable, conductive, brittle
appearance: colorful, dull, beautiful
odor: fragrant, stinky
food: edible, toxic
diet: herbivore, carnivore, omnivore
shape: flat, round, rollable, hollow, hanging
weight: heavy, light, immovable
feel: soft, hard, sharp, sticky"""

SCHEMA_HINT = """{
  "meta": { "title": "世界名(4~8字)", "story": "一句话世界观(40~80字)", "tags": ["亮点1", "亮点2"] },
  "sky": "#rrggbb 天空色，要跟世界氛围一致",
  "ambient": { "temperature": 环境温度数字 },
  "terrain": [
    {
      "id": "英文小写唯一id", "name": "中文名",
      "pos": [x, y, z], "size": [宽, 高, 深],
      "color": "#rrggbb", "tags": ["标签1", "标签2"]
    }
  ],
  "props": [
    {
      "id": "英文小写唯一id", "name": "中文名",
      "pos": [x, y, z], "size": [宽, 高, 深],
      "color": "#rrggbb", "tags": ["标签1", "标签2"]
    }
  ],
  "pet": {
    "id": "pet", "name": "宠物名",
    "pos": [x, y, z], "color": "#rrggbb",
    "tags": ["标签1", "标签2"]
  }
}"""

SYSTEM_PROMPT = """你是「幻宠界 PetVerse」的世界造物主。玩家用一句话描述想要的世界，你要把它变成一个 JSON。
前端会直接拿这个 JSON 生成 3D 世界，并依靠"标签组合"自动推演物理与化学反馈，所以标签选得对不对，决定了世界好不好玩。

# 输出格式（违反即失败）
只输出一个 JSON 对象。不要 markdown 代码块，不要前后解释，不要注释。

# JSON 结构
%s

# 空间规则
- 世界是一个 24×24 的方形展台。
- terrain 的第一块必须是铺满全台的底座：pos 为 [0, 0.2, 0]，size 为 [24, 0.4, 24]。
- 之后再放 2~4 块有特点的地形，长宽不超过 9，pos 的 y 等于该块高度的一半（例如 size 高 0.6 则 y=0.3）。
- 地形之间不要完全重叠，摆成一眼能看清的布局，所有物体都要落在 ±11 的范围内。
- **props 是宠物可以玩的静物**（石头、花草、球、木头……），放 2~5 件，
  长宽高在 0.3~2.5 之间，pos 的 y 等于高度的一半，不要和地形或宠物出生点重叠。
- 宠物 pos 放在底座上方，y 取 1.3 左右。

# 玩法规则（很重要，决定这个世界好不好玩）
- props 里**至少有两件静物能分别触发不同的互动**，否则世界很单调。
  可用的互动组合（宠物标签 × 静物标签）：
  · furry / machine × liquid           → 浸湿、短路
  · eyes × fragrant + colorful          → 赏花
  · quadruped + paws × heavy + solid    → 推石头
  · quadruped × flat                    → 趴下歇脚
  · quadruped × rollable                → 追球
  · herbivore + mouth × edible          → 啃食
- 静物可用的标签：solid liquid metal mineral plant gel powder /
  furry smooth rough porous / hot warm cold /
  colorful dull beautiful / fragrant stinky / edible toxic /
  flat round rollable hollow hanging / heavy light immovable / soft hard sharp sticky
- 每件静物的标签 2~4 个，要有区分度，不要所有静物都长一个样。

# 标签规则（最重要）
标签必须从下面的词表里选，一个物体可以同时拥有多个维度的标签。
%s

- 宠物至少要有：1 个 life 标签 + 1 个 surface 或 body 标签。
- 每块地形要有 1~3 个标签，并且**至少有一块地形能和宠物产生反应**，否则世界没有看点。
- 反应是由标签组合出来的，你不需要写出反应，只要把标签选对。例如：
  · 宠物有 furry，地形有 liquid → 会湿透失温
  · 宠物有 machine，地形有 liquid → 会短路
  · 宠物有 liquid+cold，地形有 liquid+hot → 会沸腾
  · 地形有 metal，宠物湿了 → 金属会锈蚀

# 示例
{"meta":{"title":"霜火交界","story":"一只低温胶质史莱姆闯进熔岩地带，它的身体既是水，也是冰。","tags":["组合爆炸","相变"]},"sky":"#3b3437","ambient":{"temperature":40},"terrain":[{"id":"basalt","name":"玄武岩台","pos":[0,0.2,0],"size":[24,0.4,24],"color":"#5b5560","tags":["solid","mineral","hot"]},{"id":"lava","name":"熔岩池","pos":[5,0.3,3],"size":[8,0.6,8],"color":"#e8663c","tags":["liquid","hot"]}],"props":[{"id":"rock1","name":"火山岩","pos":[-4,0.4,2],"size":[1.2,0.8,1.0],"color":"#6b5f57","tags":["solid","mineral","flat","heavy"]},{"id":"vent1","name":"硫磺喷气孔","pos":[-2,0.35,-4],"size":[0.6,0.7,0.6],"color":"#c9c26a","tags":["mineral","hot"]}],"pet":{"id":"pet","name":"霜霜","pos":[0,1.3,0],"color":"#9fd8e8","tags":["liquid","cold","cold_blooded","blob"]}}

现在开始。只输出 JSON。"""


def build_messages(user_prompt):
    system = SYSTEM_PROMPT % (SCHEMA_HINT, TAG_VOCAB)
    return [
        {"role": "system", "content": system},
        {"role": "user", "content": "玩家想要的世界：" + user_prompt},
    ]


# ---------------------------------------------------------------------------
# 解析：容忍代码块、前言、顶层数组
# ---------------------------------------------------------------------------
def extract_json(text):
    if not text:
        raise ValueError("模型返回空内容")
    t = text.strip()
    t = re.sub(r"^```(?:json)?\s*", "", t)
    t = re.sub(r"\s*```$", "", t)
    try:
        return json.loads(t)
    except Exception:
        pass
    starts = [i for i in (t.find("{"), t.find("[")) if i >= 0]
    ends = [i for i in (t.rfind("}"), t.rfind("]")) if i >= 0]
    if not starts or not ends:
        raise ValueError("输出里没有 JSON")
    return json.loads(t[min(starts):max(ends) + 1])


HEX = re.compile(r"^#[0-9a-fA-F]{6}$")


def _is_vec3(v):
    return isinstance(v, list) and len(v) == 3 and all(isinstance(x, (int, float)) for x in v)


# ---------------------------------------------------------------------------
# 结构校验 + 缺字段补正
# ---------------------------------------------------------------------------
def validate_world(d):
    if not isinstance(d, dict):
        return "顶层不是对象"

    d.setdefault("meta", {})
    if not isinstance(d["meta"], dict):
        d["meta"] = {}
    d["meta"].setdefault("title", "无题世界")
    d["meta"].setdefault("story", "")
    d["meta"].setdefault("tags", [])

    if not isinstance(d.get("sky"), str) or not HEX.match(d["sky"]):
        d["sky"] = "#dfe9ea"
    amb = d.get("ambient")
    if not isinstance(amb, dict) or not isinstance(amb.get("temperature"), (int, float)):
        d["ambient"] = {"temperature": 22}

    terrain = d.get("terrain")
    if not isinstance(terrain, list) or not terrain:
        return "terrain 为空"
    for i, t in enumerate(terrain):
        if not isinstance(t, dict):
            return "terrain[%d] 不是对象" % i
        if not t.get("id"):
            t["id"] = "t%d" % i
        t.setdefault("name", t["id"])
        if not isinstance(t.get("tags"), list) or not t["tags"]:
            return "地形 %s 没有 tags" % t["id"]
        if not _is_vec3(t.get("pos")):
            t["pos"] = [0, 0.2, 0]
        if not _is_vec3(t.get("size")):
            t["size"] = [4, 0.4, 4]
        if not HEX.match(str(t.get("color", ""))):
            t["color"] = "#9aa4ad"

    pet = d.get("pet")
    if not isinstance(pet, dict):
        return "缺少 pet"
    if not isinstance(pet.get("tags"), list) or not pet["tags"]:
        return "pet 没有 tags"
    pet.setdefault("id", "pet")
    pet.setdefault("name", "宠物")
    if not _is_vec3(pet.get("pos")):
        pet["pos"] = [0, 1.3, 0]
    if not HEX.match(str(pet.get("color", ""))):
        pet["color"] = "#f0b070"

    # ---- 静物：结构不对就丢，缺字段补默认值，过大的缩到 3 米内 ----
    props = d.get("props")
    if not isinstance(props, list):
        d.pop("props", None)
    else:
        clean = []
        for i, pr in enumerate(props):
            if not isinstance(pr, dict):
                continue
            pr.setdefault("id", "p%d" % i)
            pr.setdefault("name", pr["id"])
            if not isinstance(pr.get("tags"), list) or not pr["tags"]:
                continue
            if not _is_vec3(pr.get("pos")):
                pr["pos"] = [0, 0.4, 0]
            if not _is_vec3(pr.get("size")):
                pr["size"] = [0.6, 0.6, 0.6]
            else:
                pr["size"] = [max(0.2, min(3.0, float(x))) for x in pr["size"]]
            if not HEX.match(str(pr.get("color", ""))):
                pr["color"] = "#9aa4ad"
            clean.append(pr)
        d["props"] = clean
    return None


# ---------------------------------------------------------------------------
# 空间清洗：确定性能修的就不麻烦模型
# ---------------------------------------------------------------------------
def _aabb(o):
    x, y, z = o["pos"]
    w, h, d = o["size"]
    return (x - w / 2, x + w / 2, y - h / 2, y + h / 2, z - d / 2, z + d / 2)


def _overlap(a, b):
    ax0, ax1, ay0, ay1, az0, az1 = _aabb(a)
    bx0, bx1, by0, by1, bz0, bz1 = _aabb(b)
    return ax0 < bx1 and ax1 > bx0 and ay0 < by1 and ay1 > by0 and az0 < bz1 and az1 > bz0


def sanitize_world(world):
    """修三类空间问题，返回修了几处"""
    fixed = 0
    props = world.get("props") or []

    # 1) 越界
    for o in (world.get("terrain") or []) + props:
        if not _is_vec3(o.get("pos")) or not _is_vec3(o.get("size")):
            continue
        for axis in (0, 2):
            limit = 12 - o["size"][axis] / 2
            if o["pos"][axis] > limit:
                o["pos"][axis] = limit
                fixed += 1
            elif o["pos"][axis] < -limit:
                o["pos"][axis] = -limit
                fixed += 1

    # 2) 静物重叠：沿 x 推开
    for i in range(len(props)):
        for j in range(i + 1, len(props)):
            if not _overlap(props[i], props[j]):
                continue
            nx = props[i]["pos"][0] + (props[i]["size"][0] + props[j]["size"][0]) / 2 + 0.4
            props[j]["pos"][0] = min(nx, 12 - props[j]["size"][0] / 2)
            fixed += 1

    # 3) 宠物出生点陷在静物里
    pet = world.get("pet") or {}
    if _is_vec3(pet.get("pos")):
        px, _, pz = pet["pos"]
        for p in props:
            x0, x1, y0, y1, z0, z1 = _aabb(p)
            if x0 - 0.4 < px < x1 + 0.4 and z0 - 0.4 < pz < z1 + 0.4:
                pet["pos"][2] = min(z1 + 1.2, 11)
                fixed += 1
    return fixed


# ---------------------------------------------------------------------------
# 可玩性：世界能不能让宠物做点什么
# ---------------------------------------------------------------------------
CAP_RULES = {
    "quadruped": ["eyes", "nose", "paws", "mouth"],
    "blob": ["eyes", "mouth"],
    "machine": ["eyes"],
    "furry": ["claws"],
}
PLAY_RULES = [
    ("赏花", ["eyes"], ["fragrant", "colorful"]),
    ("推石头", ["paws"], ["heavy", "solid"]),
    ("趴下歇脚", ["quadruped"], ["flat"]),
    ("追球", ["quadruped"], ["rollable"]),
    ("啃花", ["herbivore", "mouth"], ["edible"]),
]


def pet_caps(world):
    tags = set((world.get("pet") or {}).get("tags") or [])
    caps = set(tags)
    for k, v in CAP_RULES.items():
        if k in tags:
            caps.update(v)
    return caps


def playability(world):
    caps = pet_caps(world)
    hits = []
    for name, self_req, tgt_req in PLAY_RULES:
        if not set(self_req).issubset(caps):
            continue
        for p in world.get("props") or []:
            if set(tgt_req).issubset(set(p.get("tags") or [])):
                hits.append(name)
                break
    return hits


# ---------------------------------------------------------------------------
# 主流程
# ---------------------------------------------------------------------------
def generate_world(client, prompt, max_attempts=3):
    """
    返回 {ok, world, usage, attempts, repaired, plays} 或 {ok:False, error}
    最多三轮：解析/校验/可玩性任一失败，就把问题回喂给模型重写。
    """
    messages = build_messages(prompt)
    last_err = None

    for attempt in range(1, max_attempts + 1):
        temp = 0.8 if attempt == 1 else 0.5
        try:
            content, usage = client.chat(messages, max_tokens=4096, temperature=temp)
        except MaasError as e:
            from maas import friendly_error
            return {"ok": False, "error": friendly_error(e)}

        if not (content or "").strip():
            last_err = "模型返回空内容（token 预算可能被推理耗尽）"
            messages += [
                {"role": "assistant", "content": "（上一次没有输出）"},
                {"role": "user", "content": "请直接输出完整 JSON，不要长篇推理。"},
            ]
            continue

        try:
            data = extract_json(content)
            err = validate_world(data)
            if err:
                raise ValueError("结构校验失败：" + err)

            fixed = sanitize_world(data)
            plays = playability(data)
            if not plays:
                raise ValueError(
                    "这个世界没有可玩性：宠物能力只有 %s，没有任何静物能和它组合出互动。"
                    "请给至少一件静物补上对应标签（eyes 需要 fragrant+colorful，"
                    "quadruped 需要 flat 或 rollable，paws 需要 heavy+solid），其余结构尽量保持不变。"
                    % sorted(pet_caps(data)))

            return {"ok": True, "world": data, "usage": usage,
                    "attempts": attempt, "repaired": fixed, "plays": plays}
        except Exception as e:
            last_err = "%s" % e
            messages += [
                {"role": "assistant", "content": (content or "")[:4000]},
                {"role": "user", "content": "上面的输出有问题（%s）。请只输出修正后的完整 JSON，不要任何解释。" % last_err},
            ]

    return {"ok": False, "error": last_err}
