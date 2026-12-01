# -*- coding: utf-8 -*-
"""
objectgen.py —— 按用户文本往当前世界增量添加静态物体
================================================================
输入：用户一句话 + 当前世界（只取摘要）
输出：1~3 个静态物体定义（kind: prop | terrain），前端增量装配，不重建世界。

铁律：
  · 只加静态物体，不生成宠物、不改现有物体。
  · 标签必须来自 worldgen.TAG_VOCAB，且不允许 state: 前缀（状态是运行期产物，不是物体本质）。
"""
import re

from maas import MaasError, friendly_error
from worldgen import TAG_VOCAB, extract_json, HEX, _is_vec3

# 把 worldgen 的词表摊平成合法标签集合
VALID_TAGS = set()
for _line in TAG_VOCAB.splitlines():
    if ':' in _line:
        VALID_TAGS.update(t.strip() for t in _line.split(':', 1)[1].split(',') if t.strip())

MAX_OBJECTS = 3

OBJECT_PROMPT = """你是「幻宠界 PetVerse」的物体设计师。
玩家已经有一个世界，现在想往里面**新增静态物体**。你要把玩家这句话变成 1~3 个物体定义。

输出格式：只输出一个 JSON 数组，不要 markdown 代码块，不要解释。
数组元素结构：
{
  "kind": "prop" 或 "terrain",
  "id": "英文小写唯一id",
  "name": "中文名",
  "pos": [x, y, z],
  "size": [宽, 高, 深],
  "color": "#rrggbb",
  "tags": ["标签1", "标签2"]
}

规则：
- 只生成静态物体（静物 prop 或地形 terrain），不要生成宠物。
- kind=prop 表示宠物能玩、能推的静物，长宽高在 0.3~3 之间。
- kind=terrain 表示一块地形，长宽不超过 9，高度在 0.2~2 之间。
- 所有物体落在 ±11 范围内，不要和已有物体严重重叠。
- pos 的 y 是物体中心高度：prop 放在地面顶面（约 0.4）之上，y ≈ 0.4 + 高度/2；terrain 的 y = 高度/2。
- 每件物体 2~4 个标签，必须有区分度；标签只能从词表里选，禁止 state: 前缀。
- 一次最多 3 个；玩家没要求数量时给 1 个即可。
- 反应由标签组合推演，不需要你写反应，把标签选对即可。

标签词表：
%s

现在开始，只输出 JSON 数组。"""


def world_summary(world):
    """把当前世界压成模型能看懂的摘要（地形 + 静物 + 宠物标签）"""
    lines = []
    pet = world.get("pet") or {}
    lines.append("宠物「%s」标签：%s" % (pet.get("name", "宠物"), ", ".join(pet.get("tags") or [])))
    terrain = world.get("terrain") or []
    if terrain:
        lines.append("已有地形：")
        for t in terrain:
            lines.append("  - %s(%s) pos=%s tags=%s" % (
                t.get("name") or t.get("id"), t.get("id"),
                t.get("pos"), ", ".join(t.get("tags") or [])))
    props = world.get("props") or []
    if props:
        lines.append("已有静物：")
        for p in props:
            lines.append("  - %s(%s) pos=%s tags=%s" % (
                p.get("name") or p.get("id"), p.get("id"),
                p.get("pos"), ", ".join(p.get("tags") or [])))
    return "\n".join(lines)


def validate_objects(items, existing_ids):
    """服务端粗筛：结构、标签、数值、ID 唯一性。几何高度交给前端 terrainTopAt 扶正。"""
    if not isinstance(items, list) or not items:
        return "输出不是非空数组"
    if len(items) > MAX_OBJECTS:
        del items[MAX_OBJECTS:]

    used = set(existing_ids)
    for i, it in enumerate(items):
        if not isinstance(it, dict):
            return "第 %d 个不是对象" % (i + 1)
        kind = it.get("kind") or "prop"
        if kind not in ("prop", "terrain"):
            return "第 %d 个 kind 非法：%s" % (i + 1, kind)
        it["kind"] = kind

        tags = it.get("tags")
        if not isinstance(tags, list) or not tags:
            return "第 %d 个没有 tags" % (i + 1)
        for tag in tags:
            if not isinstance(tag, str) or tag not in VALID_TAGS:
                return "第 %d 个含非法标签：%s" % (i + 1, tag)

        oid = re.sub(r"[^a-z0-9_]", "", str(it.get("id") or "").lower()) or (kind + "_new")
        while oid in used:
            oid += "_2"
        used.add(oid)
        it["id"] = oid
        it.setdefault("name", oid)

        if not _is_vec3(it.get("pos")):
            it["pos"] = [0, (0.4 if kind == "prop" else 0.3), 0]
        if not _is_vec3(it.get("size")):
            it["size"] = [0.6, 0.6, 0.6] if kind == "prop" else [4, 0.4, 4]
        lo, hi = (0.3, 3.0) if kind == "prop" else (0.5, 9.0)
        it["size"] = [max(lo, min(hi, float(x))) for x in it["size"]]

        if not HEX.match(str(it.get("color", ""))):
            it["color"] = "#9aa4ad"

        # 越界收一收（高度不动，前端会按地形顶面扶正）
        for axis in (0, 2):
            limit = 11 - it["size"][axis] / 2
            it["pos"][axis] = max(-limit, min(limit, it["pos"][axis]))
    return None


def generate_objects(client, prompt, world, max_attempts=2):
    existing_ids = [e.get("id") for e in
                    (world.get("terrain") or []) + (world.get("props") or [])
                    if isinstance(e, dict) and e.get("id")]
    system = OBJECT_PROMPT % TAG_VOCAB
    messages = [
        {"role": "system", "content": system},
        {"role": "user", "content": "当前世界：\n%s\n\n玩家想添加：%s" % (world_summary(world), prompt)},
    ]

    last_err = None
    for attempt in range(1, max_attempts + 1):
        try:
            content, usage = client.chat(messages, max_tokens=1200, temperature=0.9)
        except MaasError as e:
            return {"ok": False, "error": friendly_error(e)}

        try:
            data = extract_json(content)
            if isinstance(data, dict) and "objects" in data:
                data = data["objects"]
            err = validate_objects(data, existing_ids)
            if err:
                raise ValueError(err)
            return {"ok": True, "objects": data, "usage": usage, "attempts": attempt}
        except Exception as e:
            last_err = "%s" % e
            messages += [
                {"role": "assistant", "content": (content or "")[:2000]},
                {"role": "user", "content": "上面的输出有问题（%s）。请只输出修正后的 JSON 数组。" % last_err},
            ]
    return {"ok": False, "error": last_err}