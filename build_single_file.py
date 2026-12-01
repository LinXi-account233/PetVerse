#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
build_single_file.py —— 把多文件开发版打包成一个 index.html
------------------------------------------------------------------
用途：初赛提交要求"代码文件"，评委也未必愿意配环境。打包后只剩一个 HTML，
      双击就能跑，断网也能跑，避免现场翻车。

用法：
    python build_single_file.py
输出：
    dist/PetVerse.html
"""
import os
import re
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
SRC_HTML = os.path.join(ROOT, "index.html")
OUT_DIR = os.path.join(ROOT, "dist")
OUT_HTML = os.path.join(OUT_DIR, "PetVerse.html")

# 匹配 <script src="xxx"></script>，把外链脚本替换成内联内容
SCRIPT_RE = re.compile(r'<script\s+src="([^"]+)"\s*>\s*</script>')


def read_text(path):
    with open(path, "r", encoding="utf-8") as f:
        return f.read()


def main():
    html = read_text(SRC_HTML)

    def repl(match):
        rel = match.group(1)
        path = os.path.join(ROOT, rel.replace("/", os.sep))
        if not os.path.isfile(path):
            print("[!] 找不到脚本：%s" % rel)
            sys.exit(1)
        code = read_text(path)
        # 防止脚本里出现 </script> 提前闭合标签
        code = code.replace("</script>", "<\\/script>")
        print("[+] 内联 %-28s %8.1f KB" % (rel, len(code.encode("utf-8")) / 1024.0))
        return "<script>\n%s\n</script>" % code

    html = SCRIPT_RE.sub(repl, html)

    # 打包版去掉"多文件开发版"的说明，并标注生成信息
    html = html.replace(
        "这是\"多文件开发版\"。所有脚本都是经典 <script>（不是 ES Module），",
        "这是\"单文件发布版\"（由 build_single_file.py 自动生成，请勿直接编辑）。\n  所有脚本都已内联，没有任何外部依赖，")
    html = html.replace("<title>幻宠界 PetVerse · 标签驱动的涌现世界</title>",
                        "<title>幻宠界 PetVerse · 单文件版</title>")

    os.makedirs(OUT_DIR, exist_ok=True)
    with open(OUT_HTML, "w", encoding="utf-8") as f:
        f.write(html)

    size = os.path.getsize(OUT_HTML) / 1024.0 / 1024.0
    print("\n[OK] 已生成 %s（%.2f MB）" % (OUT_HTML, size))
    print("     直接双击打开即可，无需服务器、无需联网。")


if __name__ == "__main__":
    main()
