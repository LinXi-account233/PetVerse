# -*- coding: utf-8 -*-
"""
affordance_gen.py —— 为"已经存在的世界"生成新玩法
================================================================
输入：世界 JSON（宠物标签 + 静物标签）
输出：1~3 条 affordance，前端过 S01~S13 校验后热加载

铁律：AI 不能发明动词（只能用白名单），也不能用 tags 效果永久改物体。
"""
from maas import MaasError, friendly_error
from worldgen import extract_json

VERBS = ["idle", "approach", "circle", "sniff", "push", "paw", "sit", "rear",
         "chase", "nibble", "celebrate", "flee"]

AFFORDANCE_PROMPT = """你是「幻宠界 PetVerse」的行为设计师。
玩家已经有一个世界：一只宠物，加上一堆静物。你的任务是**为这只宠物设计 1~3 条新的玩法**。

设计铁律：
1. requires.target 里出现的标签，必须是场景中**真实存在**的某个静物的标签，否则这条行为永远不会触发。
2. verb 只能从白名单里选：%s
3. 禁止使用 "tags" 类型的效果（那会永久改变物体本质，AI 没有这个权限）。
4. drive 至少要有一项大于 0，否则这条行为永远不会被选中。
5. cooldown 必须大于等于 duration。
6. effects 里挂 status 时，status.tags 必须写，否则状态不参与后续规则。

输出格式：只输出一个 JSON 数组，不要 markdown 代码块，不要解释。
数组元素结构：
{
  "id": "ai_<英文短名>",
  "name": "中文名(2~6字)",
  "verb": "白名单动词",
  "requires": { "self": ["宠物标签"], "target": ["静物标签"] },
  "select": { "kinds": ["prop"], "range": 1.0~4.0 },
  "drive": { "hunger|curiosity|energy|mood": 0~3 },
  "timing": { "duration": 0.5~8, "cooldown": 大于等于duration, "interruptible": true },
  "cost": { "energy": 0~0.1 },
  "effects": [
    { "target": "self|target", "kind": "needs", "needs": { "curiosity": -0.3 } }
  ],
  "why": "一句话解释，会显示在推理链面板上"
}

示例（场景里有一根倒下的原木，标签含 flat/heavy）：
[{"id":"ai_jump_log","name":"跳上原木","verb":"rear","requires":{"self":["quadruped"],"target":["flat"]},"select":{"kinds":["prop"],"range":1.6},"drive":{"curiosity":1.1},"timing":{"duration":1.4,"cooldown":12,"interruptible":true},"effects":[{"target":"self","kind":"needs","needs":{"curiosity":-0.3,"mood":0.12}},{"target":"target","kind":"status","status":{"id":"stepped","label":"被踩过","tags":["state:stepped"],"duration":15,"visual":{"tint":"#c9b79c"}}}],"why":"平整的高地会诱发攀爬尝试"}]

现在开始，只输出 JSON 数组。"""


def world_summary(world):
    """把世界压成模型能看懂的摘要"""
    pet = world.get("pet") or {}
    lines = ["宠物「%s」标签：%s" % (pet.get("name", "宠物"), ", ".join(pet.get("tags") or []))]
    props = world.get("props") or []
    if props:
        lines.append("场景静物：")
        for p in props:
            lines.append("  - %s：%s" % (p.get("name") or p.get("id"), ", ".join(p.get("tags") or [])))
    else:
        lines.append("场景里目前没有静物。")
    return "\n".join(lines)


def validate_affordances(items):
    """服务端粗筛；真正的 S01~S13 在前端 Registry 里做"""
    if not isinstance(items, list) or not items:
        return "输出不是非空数组"
    for i, it in enumerate(items):
        if not isinstance(it, dict):
            return "第 %d 条不是对象" % (i + 1)
        for k in ("id", "name", "verb", "requires", "drive", "timing", "effects"):
            if k not in it:
                return "第 %d 条缺少 %s" % (i + 1, k)
        if it["verb"] not in VERBS:
            return "第 %d 条动词非法：%s" % (i + 1, it["verb"])
        if not str(it["id"]).startswith("ai_"):
            it["id"] = "ai_" + str(it["id"]).lstrip("ai_")
        for eff in it.get("effects") or []:
            if eff.get("kind") == "tags":
                return "第 %d 条使用了 tags 效果（AI 无权永久改变物体）" % (i + 1)
        it["source"] = "ai"
    return None


def generate_affordances(client, world, max_attempts=2):
    system = AFFORDANCE_PROMPT % " ".join(VERBS)
    messages = [
        {"role": "system", "content": system},
        {"role": "user", "content": "当前世界：\n" + world_summary(world)},
    ]

    last_err = None
    for attempt in range(1, max_attempts + 1):
        try:
            content, usage = client.chat(messages, max_tokens=1600, temperature=0.9)
        except MaasError as e:
            return {"ok": False, "error": friendly_error(e)}

        try:
            data = extract_json(content)
            if isinstance(data, dict) and "affordances" in data:
                data = data["affordances"]
            err = validate_affordances(data)
            if err:
                raise ValueError(err)
            return {"ok": True, "affordances": data, "usage": usage, "attempts": attempt}
        except Exception as e:
            last_err = "%s" % e
            messages += [
                {"role": "assistant", "content": (content or "")[:3000]},
                {"role": "user", "content": "上面的输出有问题（%s）。请只输出修正后的 JSON 数组。" % last_err},
            ]
    return {"ok": False, "error": last_err}
