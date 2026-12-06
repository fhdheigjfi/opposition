#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""合成 反方.html，再把它放进 docs/index.html（GitHub Pages 从 /docs 发布）。

用法：python publish.py
"""
import io
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent

r = subprocess.run([sys.executable, str(HERE / "build_html.py")], cwd=str(HERE))
if r.returncode != 0:
    print("❌ build_html.py 没通过，docs/ 不更新", file=sys.stderr)
    sys.exit(r.returncode)

built = HERE / "反方.html"
docs = HERE / "docs"
docs.mkdir(exist_ok=True)
shutil.copyfile(built, docs / "index.html")

size = (docs / "index.html").stat().st_size
print(f"✅ docs/index.html 已更新（{size / 1024:.1f} KB）")
print("   GitHub Pages：Settings → Pages → Source 选 Deploy from a branch，")
print("   Branch 选 main、目录选 /docs，保存即可。")
