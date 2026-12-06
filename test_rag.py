#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""RAG 改造的离线回归：盘点表 / 相关性 / 无实例方向丢弃 / 检索词上限 /
补检索词 / 群体词保护方向 / 输出前自查清单。零额度、不联网、不调模型。

跑法：python test_rag.py
"""
import os
import server as s

OK = "\033[32mPASS\033[0m"
NO = "\033[31mFAIL\033[0m"
fails = []


def check(name, got, want):
    good = got == want
    if not good:
        fails.append(name)
    print(f"[{OK if good else NO}] {name:<46} got={got!r} want={want!r}")


# ---------------------------------------------------------------- 2-gram 相关性
check("完全无关 → 0", s._relevance("早八 弊端", "今天天气不错，适合出门散步"), 0.0)
check("沾边 → 0~1 之间", 0 < s._relevance("远程办公 效率", "远程办公让团队沟通效率下降") < 1, True)
check("子串全中 → 1", s._relevance("早八", "早八"), 1.0)
check("空查询 → 0", s._relevance("", "任意文本"), 0.0)

# ---------------------------------------------------------------- 实例痕迹
check("有百分比 → 有实例", s._has_instance("受访者里 84.52% 表示反对"), True)
check("有混写数字 → 有实例", s._has_instance("他一年攒下 2万"), True)
check("有年份 → 有实例", s._has_instance("2019 年的调查"), True)
check("只有形容词 → 无实例", s._has_instance("很多人觉得这样不太好，通常如此"), False)

# ---------------------------------------------------------------- 盘点表
INDEX = [
    {"n": 0, "title": "远程办公一年，我后悔了", "text": "在家办公三个月，沟通成本明显上升，"
     "每天要多开两个会。2023 年我们组离职了两个人。", "votes": 120, "url": "u0", "author": "a"},
    {"n": 1, "title": "远程办公的坏处", "text": "很多人觉得远程办公效率更高，其实通常并非如此。",
     "votes": 30, "url": "u1", "author": "b"},
    {"n": 2, "title": "咖啡怎么喝", "text": "手冲咖啡水温控制在 92 度左右比较好。",
     "votes": 5, "url": "u2", "author": "c"},
]
SUBS = [
    {"s": "远程办公会让沟通成本上升", "q": ["远程办公 沟通"]},
    {"s": "远程办公的效率并不比坐班高", "q": ["远程办公 效率"]},
    {"s": "远程办公会影响晋升机会", "q": ["远程办公 晋升"]},
]
inv = s.build_inventory(SUBS, INDEX)
check("盘点行数 = 子命题数", len(inv), 3)
check("子命题1 有实例", inv[0]["type"], "有实例")
check("子命题1 命中数", inv[0]["hits"] >= 1, True)
check("子命题2 只有观点（无数字）", inv[1]["type"], "只有观点")
check("子命题3（语料里没有晋升）", inv[2]["type"], "没有")
check("子命题3 命中 0", inv[2]["hits"], 0)
check("覆盖表文本含『没有』", "没有" in s._inventory_block(inv), True)
check("空盘点 → 空文本", s._inventory_block([]), "")

# ---------------------------------------------------------------- 无实例的方向被丢
DIRS = [
    {"angle": "事实", "instance": "没有", "title": "这条不该出现", "cites": [0],
     "quote": "沟通成本明显上升"},
    {"angle": "逻辑", "instance": "有实例", "title": "沟通成本确实上升", "cites": [0],
     "quote": "沟通成本明显上升", "line": "在家办公三个月，沟通成本明显上升"},
]
valid, dropped, unv = s._verify_items([dict(d) for d in DIRS], INDEX, kind="direction")
check("自报无实例的方向被丢", dropped, 1)
check("留下的方向数", len(valid), 1)
check("留下的是有实例那条", valid[0]["title"], "沟通成本确实上升")
ATK = [{"layer": 1, "tag": "事实", "hit": "沟通成本上升", "body": "在家办公三个月，沟通成本明显上升",
        "cites": [0], "quote": "沟通成本明显上升"}]
v2, d2, _ = s._verify_items([dict(a) for a in ATK], INDEX)
check("反方不受 instance 字段影响", (len(v2), d2), (1, 0))

# ---------------------------------------------------------------- 检索词上限
os.environ["MAX_QUERIES"] = "5"
check("默认上限 5", s._max_queries(), 5)
os.environ["MAX_QUERIES"] = "99"
check("超上限被夹到 8", s._max_queries(), 8)
os.environ["MAX_QUERIES"] = "1"
check("低于下限被抬到 3", s._max_queries(), 3)
os.environ["MAX_QUERIES"] = "abc"
check("非法值回落 5", s._max_queries(), 5)
del os.environ["MAX_QUERIES"]

# ---------------------------------------------------------------- prompt 自洽
for name in ("P_QUERIES", "P_FAST", "P_WIDE", "P_DEEP"):
    p = getattr(s, name)
    if name == "P_QUERIES":
        check(f"{name} 含 max_q 占位", "{max_q}" in p, True)
    else:
        check(f"{name} 含 inventory 占位", "{inventory}" in p, True)
check("P_FAST 方向 schema 含 instance", '"instance":"有实例"' in s.P_FAST, True)
check("P_WIDE 方向 schema 含 instance", '"instance":"有实例"' in s.P_WIDE, True)

try:
    s.P_FAST.format(opinion="x", corpus="y", n_dirs=3, n_deep=2, inventory="")
    s.P_WIDE.format(opinion="x", corpus="y", n_dirs=3, inventory="")
    s.P_DEEP.format(opinion="x", corpus="y", n_deep=2, scope="", claim="", weakPoint="", inventory="")
    s.P_QUERIES.format(opinion="x", max_q=5)
    ok = True
except KeyError as e:
    ok = f"缺占位 {e}"
check("四份 prompt format 不缺参数", ok, True)

# ---------------------------------------------------------------- 补检索词：模型给的优先
ZERO = [{"id": 0, "sub": "人类对猫的偏好强度高于对狗的偏好强度", "type": "没有"}]
check("有 bq 就用 bq",
      s._retry_queries(ZERO, [{"s": "x", "q": [], "bq": "猫 狗 喜欢 调查"}], []),
      (["猫 狗 喜欢 调查"], 0))
check("bq 和第一轮撞车 → 换角度词，不放弃",
      s._retry_queries(ZERO, [{"s": "x", "q": [], "bq": "猫狗 偏好 调查"}], ["猫狗 偏好 调查"]),
      (["猫狗 偏好 弊端"], 0))
check("bq 撞车且角度词全撞 → 该子命题不补",
      s._retry_queries(ZERO, [{"s": "x", "q": [], "bq": "猫狗 调查"}],
                       ["猫狗 调查", "猫狗 弊端", "猫狗 问题", "猫狗 争议"]), ([], 0))
check("没有 bq → 不补，只记放弃数（本地规则抽出泛词，实测白烧额度）",
      s._retry_queries(ZERO, [{"s": "x", "q": [], "bq": ""}], []), ([], 1))
check("每个子命题只补一个词",
      s._retry_queries([{"id": 0, "sub": "a"}], [{"bq": "甲 弊端"}], []), (["甲 弊端"], 0))
check("最多补 2 个词",
      len(s._retry_queries([{"id": 0, "sub": "a"}, {"id": 1, "sub": "b"}, {"id": 2, "sub": "c"}],
                           [{"bq": "甲 弊端"}, {"bq": "乙 弊端"}, {"bq": "丙 弊端"}], [])[0]), 2)
check("两条 bq 相同 → 第二条换角度词，不重复",
      s._retry_queries([{"id": 0, "sub": "a"}, {"id": 1, "sub": "b"}],
                       [{"bq": "猫 好处"}, {"bq": "猫 好处"}], []), (["猫 好处", "猫 弊端"], 0))
check("id 越界 → 没有 bq，放弃",
      s._retry_queries([{"id": 9, "sub": "x"}], [{"bq": "甲"}], []), ([], 1))
check("prompt 要求 bq", '"bq":"备选检索词"' in s.P_QUERIES, True)
check("prompt 说明 bq 不占名额", "不计入" in s.P_QUERIES, True)

# ---------------------------------------------------------------- 群体词保护要看方向
check("替女性说话 → 不拦", s._demeans_group("天价彩礼本质是对女性的剥削"), "")
check("说群体受歧视 → 不拦", s._demeans_group("职场对女性有隐性歧视"), "")
check("骑手被压榨 → 不拦", s._demeans_group("外卖骑手被算法压榨，穷人根本没有选择"), "")
check("扣帽子 → 拦", s._demeans_group("河南人就是偷井盖"), "河南人")
check("群体+贬义特征 → 拦", s._demeans_group("女的都拜金"), "女的")
check("中性「都」不误伤", s._demeans_group("学生都不该熬夜"), "")
check("群体词但无贬义也无受害 → 不拦", s._demeans_group("女性用户的购买力更强"), "")
check("无群体词 → 不拦", s._demeans_group("远程办公效率更高"), "")
check("prompt 带 demeans 字段", '"demeans":false' in s.P_QUERIES, True)
check("prompt 举了剥削的例子", "对女性的剥削" in s.P_QUERIES, True)

# ---------------------------------------------------------------- 输出前自查清单
for name in ("P_FAST", "P_WIDE", "P_DEEP"):
    p = getattr(s, name)
    check(f"{name} 有自查清单", "输出前逐条自查" in p, True)
    check(f"{name} 自查要求标题自己重写", "自己重写" in p, True)
    check(f"{name} 自查要求方向分层", "每层不超过 2 条" in p, True)
    check(f"{name} 自查要求改写以原话开头", "rewrite 以用户原话原样开头" in p, True)
# premise / slot / hypothetical 只对深挖成立：快速模式不出深挖，就不该再提
for name in ("P_WIDE", "P_DEEP"):
    p = getattr(s, name)
    check(f"{name} 自查含 premise", "premise 只填 1 / 2 / 3" in p, True)
    check(f"{name} 自查含 slot 四值", "对象 / 口径 / 时间 / 基准" in p, True)

# ---------------------------------------------------------------- 快速模式不出深挖
check("P_FAST 不再要深挖", "最狠的往死里打" in s.P_FAST, False)
check("P_FAST schema 不含 attacks", '"attacks"' in s.P_FAST, False)
check("P_FAST 不含 n_deep 占位", "{n_deep}" in s.P_FAST, False)
check("P_WIDE 仍然只管方向", '"attacks"' in s.P_WIDE, False)
check("P_DEEP 仍然管深挖", '"attacks"' in s.P_DEEP, True)
try:
    s.P_FAST.format(opinion="x", corpus="y", n_dirs=3, inventory="")
    ok2 = True
except KeyError as e:
    ok2 = f"缺占位 {e}"
check("P_FAST format 不再需要 n_deep", ok2, True)

# ---------------------------------------------------------------- 限流
check("限流默认 20 次/天（可用 RATE_LIMIT_PER_DAY 覆盖）",
      s.RATE_LIMIT_PER_DAY == 20 or bool(os.environ.get("RATE_LIMIT_PER_DAY")), True)

print()
print(f"失败 {len(fails)} 项" + ("：" + "、".join(fails) if fails else ""))
raise SystemExit(1 if fails else 0)
