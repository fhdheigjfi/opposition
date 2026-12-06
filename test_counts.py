# -*- coding: utf-8 -*-
"""零额度验证：数量规格在成功路径上不能注水；模型失败时必须报错而不是给半成品。"""
import io, json, os, sys, contextlib
os.environ["USE_MODEL_QUERIES"] = "0"
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import server as S

TEXTS = [
    "远程办公会让新人失去非正式学习的机会，很多知识是在工位边聊天时传递的，这一点线上再好的工具也补不上。",
    "管理成本其实上升了，会议变多、沟通变慢，跨时区协作尤其明显。",
    "我不否认效率，但把「在家能干活」直接等同于「团队能长期作战」是两回事。",
    "公司取消办公室省下的租金，最后并没有变成员工福利，这是个价值分配问题。",
    "对资深员工友好，对刚毕业的人不友好，这类政策往往默认你已经有人脉和判断力。",
    "数据上多数研究只测了短期产出，没测三五年后的团队能力。",
    "创新需要的偶然碰撞被系统性减少了，这个损失很难量化，但不是不存在。",
    "如果所有人都远程，城市集聚效应就没了，长期看对行业是不利的。",
]


def fake_items():
    return [{
        "Title": f"反对观点 {i+1}", "ContentText": t,
        "AuthorName": f"作者{i+1}", "VoteUpCount": 500 - i * 10,
        "Url": f"https://www.zhihu.com/question/1/answer/{i+1}",
    } for i, t in enumerate(TEXTS)]


def mock_chat(fail_wide=False, fail_deep=False, wide_n=6, deep_n=6, bad_quote=0):
    """假模型：按 prompt 特征区分 fast / wide / deep 三种调用。"""
    def dirs_of(n):
        return [{
            "title": f"方向{i+1}", "line": "一句话", "evidence": "证据",
            "cites": [i % 8],
            "quote": ("编造摘录" * 4) if i < bad_quote else TEXTS[i % 8][:20],
        } for i in range(n)]

    def atks_of(n):
        return [{
            "layer": 1, "tag": "事实", "hit": f"反方{i+1}",
            "body": "正文", "premise": "前提", "boundary": "边界",
            "src": "出处", "srcUrl": "",
            "quote": TEXTS[i % 8][:20], "cites": [i % 8],
        } for i in range(n)]

    def fake(messages, role="think", max_tokens=6000, temperature=0.2):
        prompt = messages[-1]["content"]
        if "再挑**最多" in prompt:
            kind = "fast"
        elif "可能被攻击的方向" in prompt:
            kind = "wide"
        else:
            kind = "deep"
        if kind in ("wide", "fast") and fail_wide:
            raise RuntimeError("模型未返回可解析 JSON（模拟失败）")
        if kind == "deep" and fail_deep:
            raise RuntimeError("模型未返回可解析 JSON（模拟失败）")

        base = {"claim": "远程办公提高效率", "nodes": [], "weakPoint": "以效率代长期",
                "scope": {"对象": "互联网公司", "口径": "短期产出"}}
        if kind == "wide":
            base["directions"] = dirs_of(wide_n)
        elif kind == "fast":
            base["directions"] = dirs_of(wide_n)
            base["attacks"] = atks_of(deep_n)
            base["rewrite"] = "改写后的版本"
        else:
            base["attacks"] = atks_of(deep_n)
            base["rewrite"] = "改写后的版本"
        return json.dumps(base)
    return fake


def run_case(name, mode, n_dirs, n_deep, expect_error=False, **kw):
    S.zhihu_search = lambda q, n=10: fake_items()
    S.chat = mock_chat(**kw)
    S.cache_get = lambda *a, **k: None
    S.cache_put = lambda *a, **k: None
    err = None
    with contextlib.redirect_stderr(io.StringIO()):
        try:
            r = S.run_redteam("远程办公能提高效率", mode=mode, n_dirs=n_dirs, n_deep=n_deep)
        except Exception as e:
            r, err = None, e

    if expect_error:
        ok = err is not None
        print(f"[{'PASS' if ok else 'FAIL'}] {name:<24} 期望报错 → "
              f"{'已报错：' + str(err)[:44] if err else '没报错，返回了半成品'}")
        return ok

    if err:
        print(f"[FAIL] {name:<24} 意外报错：{err}")
        return False
    a = r["audit"]
    if mode == "fast":
        # 快速模式不出深挖：requested.attacks 本来就是 0。
        # 原来这里统一要求「至少 1 条深挖」，是快速模式还出深挖那个年代的断言，
        # 和现在的设计矛盾——它会让这条用例永远红着，掩盖真正的回归。
        ok = (a["produced"]["directions"] <= a["requested"]["directions"]
              and a["produced"]["attacks"] == 0)
    else:
        ok = (a["produced"]["directions"] <= a["requested"]["directions"]
              and a["produced"]["attacks"] <= a["requested"]["attacks"]
              and a["produced"]["attacks"] >= 1)
    print(f"[{'PASS' if ok else 'FAIL'}] {name:<24} 请求 {a['requested']} → 实得 {a['produced']} "
          f"| dropped={a['dropped']}")
    return ok


cases = [
    ("深度 3方向2深挖", "deep", 3, 2, False, {}),
    ("深度 6方向3深挖", "deep", 6, 3, False, {}),
    ("快速 3 条", "fast", 3, 2, False, {}),
    ("快速 6 条", "fast", 6, 3, False, {}),
    ("模型少给2个方向 用户要6", "deep", 6, 3, False, {"wide_n": 2}),
    ("6方向前4个编造 用户要3", "deep", 3, 2, False, {"bad_quote": 4}),
    ("深度模型挂了 必须报错", "deep", 3, 2, True, {"fail_wide": True}),
    ("深度只挂后半程 必须报错", "deep", 3, 2, True, {"fail_deep": True}),
    ("快速模型挂了 必须报错", "fast", 3, 2, True, {"fail_wide": True, "fail_deep": True}),
]
results = [run_case(*c[:5], **c[5]) for c in cases]
print("\n总结：", "全部通过" if all(results) else "仍有不通过")
