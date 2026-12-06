#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把 index.html + data.js + app.js 合成单文件 反方.html。

合成前做两项检查：
1. data.js / app.js 里不许出现 `</script`（大小写不敏感）——
   单文件内联时，HTML 解析器看到 `</script` 就认为脚本结束，
   后面的代码全部丢失。**实测踩过**：app.js 注释里写了字面的 script 标签写法，
   线上页面只剩空壳，示例和所有渲染逻辑都没了。
2. 注入点必须唯一且存在，否则合成出来是个坏文件。

用法：python build_html.py
"""
import io
import re
import sys

FILES = ("data.js", "pen.js", "app.js")
MARK = "<script>\n</script>"

html = io.open("index.html", encoding="utf-8").read()
data = io.open("data.js", encoding="utf-8").read()
# pen.js 必须排在 app.js 之前：app.js 里 window.Pen 要能取到
pen = io.open("pen.js", encoding="utf-8").read()
app = io.open("app.js", encoding="utf-8").read()

# 1) 拦截 </script
bad = []
for name, src in zip(FILES, (data, pen, app)):
    for m in re.finditer(r"</\s*script", src, re.IGNORECASE):
        line = src[:m.start()].count("\n") + 1
        bad.append(f"{name}:{line} 出现 {m.group(0)!r}")
if bad:
    print("❌ 合成中止：以下位置会让 HTML 解析器提前结束脚本块", file=sys.stderr)
    for b in bad:
        print("   " + b, file=sys.stderr)
    print("   改写成不含标签字面量的说法（例如「可执行脚本标签」）。", file=sys.stderr)
    sys.exit(1)

# 2) 注入点检查
n = html.count(MARK)
if n != 1:
    print(f"❌ 合成中止：index.html 里注入点数量是 {n}（应为 1）", file=sys.stderr)
    sys.exit(1)

out = html.replace(MARK, "<script>\n" + data + "\n\n" + pen + "\n\n" + app + "\n</script>")
io.open("反方.html", "w", encoding="utf-8").write(out)

# 3) 合成后自检：脚本块必须完整，渲染入口必须在
checks = {
    "含 CASES 数据": "const CASES =" in out,
    "含 renderExamples 定义": "function renderExamples" in out,
    "含 init 调用": "renderExamples();" in out,
    "含 safeHtml 定义": "function safeHtml" in out,
    "含 renderFollow 定义": "function renderFollow" in out,
    "含 renderSkeleton 定义": "function renderSkeleton" in out,
    "含 Pen 朱批层": "root.Pen" in out,
    "朱批已接线": "registerPen('rewrite'" in out,
    # 合成后只剩一对脚本块：index.html 里那个空占位被整段替换掉了
    "脚本块数正确": out.count("<script>") == 1 and out.count("</script>") == 1,
}
print("反方.html 已生成：%.1f KB" % (len(out.encode("utf-8")) / 1024))
for k, v in checks.items():
    print(f"  {'✅' if v else '❌'} {k}")
if not all(checks.values()):
    print("❌ 合成结果不自洽，别部署。", file=sys.stderr)
    sys.exit(1)
print("✅ 自检通过")
