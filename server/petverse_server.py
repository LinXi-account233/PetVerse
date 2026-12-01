# -*- coding: utf-8 -*-
"""
petverse_server.py —— 兼容启动入口（已重构为薄壳）
================================================================
真正的实现在 app.py / worldgen.py / maas.py / storage/。
保留这个文件名只是为了兼容以前的启动命令：

    python server/petverse_server.py

等价于：

    python server/app.py
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from app import main  # noqa: E402

if __name__ == "__main__":
    main()
