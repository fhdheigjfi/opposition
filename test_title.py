# 测标题收尾逻辑（不调模型，直接拿真实超长标题试）
#
# 以前这里抄了一份 _verify_items 里的收尾逻辑单测——阈值改了它照样绿，等于假测试。
# 现在直接调真代码，逻辑一变这里立刻红。
import server as s

ok = fail = 0


def t(name, got, want):
    global ok, fail
    good = got == want
    print(f"  [{'PASS' if good else 'FAIL'}] {name}" + ("" if good else f"\n         got={got!r}\n        want={want!r}"))
    if good:
        ok += 1
    else:
        fail += 1


IDX = [{"n": 0, "title": "t", "author": "a", "votes": 1, "url": "u",
        "text": "随便一段正文，长度够做摘录校验就行。", "created": ""}]


def apply(item):
    """走真实的 _verify_items（编号存在、不给 quote → 保留但标未核上，不影响标题）。"""
    it = {"cites": [0], "quote": ""}
    it.update(item)
    valid, _, _ = s._verify_items([it], IDX)
    return valid[0]


print("—— 阈值：规格 24 字，模型自查负责；本地只在 >28 时兜底 ——")
for n in (24, 26, 27, 28):
    r = apply({"hit": "一" * n})
    t(f"{n} 字不动", len(r["hit"]), n)
r = apply({"hit": "一" * 29})
t("29 字要收", len(r["hit"]) <= 26, True)

print("\n—— 真实超长标题 ——")
real = "他用群体平均作息掩盖了个体差异，取消早八对早起型学生不公"
r = apply({"hit": real})
t(f"{len(real)} 字 → 兜底不触发，原样保留", r["hit"], real)

longer = "他用群体平均作息掩盖了个体差异，取消早八对早起型学生不公平也不合理"
r = apply({"hit": longer})
t(f"{len(longer)} 字 → 收尾后不超过 26", len(r["hit"]) <= 26, True)
t("在逗号处收尾，不留半句", r["hit"].endswith("个体差异"), True)
print(f"         结果：{r['hit']!r}")

print("\n—— 不该动的 ——")
for s_ in ["信用卡透支初衷是便利，不是没钱才用",
           "他只说了成绩差，没说取消早八能提高成绩",
           "13% 只来自一个居家组，撑不起所有团队"]:
    r = apply({"hit": s_})
    t(f"保留原样（{len(s_)} 字）", r["hit"], s_)

print("\n—— 没有标点可退的情况 ——")
long_nopunct = "远程办公让员工缺乏即时沟通导致信息损耗累积项目周期拉长严重"
r = apply({"hit": long_nopunct})
t(f"{len(long_nopunct)} 字无标点 → 硬切到 26", len(r["hit"]), 26)
t("结尾无悬空标点", r["hit"][-1] not in "，、； ", True)

print(f"\n总结：{ok} 通过，{fail} 失败")
raise SystemExit(1 if fail else 0)
