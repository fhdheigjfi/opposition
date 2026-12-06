#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""两道出口检查的回归测试，零额度、不联网。

覆盖两类曾经真实翻车的场景：
  1. 数字白名单：原文明明写着 84.52%，界面却标「数字未见于原文」
  2. 强化版：模型自己编一段原文来改，改完已经不是用户的观点了

跑法：python test_guard.py
"""

import server as s

OK = "\033[32mPASS\033[0m"
NO = "\033[31mFAIL\033[0m"

fails = []


def check(name, got, want):
    good = got == want
    if not good:
        fails.append(name)
    print(f"[{OK if good else NO}] {name:<38} got={got!r} want={want!r}")


# ---------------------------------------------------------------- 数字白名单
# 原文里真实存在的句子：吉林省 84.52%，全国平均 76.34%
SRC = [{"text": "排名第一的是：吉林。综合多次调查数据，吉林省受访者选择“非常不能接纳”和"
               "“不太能接纳”的比例加起来是 84.52%，全国最高。全国平均是 76.34%。"
               "1. 吉林 - 84.52%\n2. 西藏 - 83.67%"}]

NUM_CASES = [
    ("照抄原文小数", "比例加起来是 84.52%，全国最高", []),
    ("原文只写到两位数", "比例 84.5%", []),
    ("四舍五入成整数", "约 84% 不接纳", []),
    ("整数 + 百分号挤在一起", "约76%不接纳", []),
    ("另一位小数照抄", "全国平均是 76.34%", []),
    ("编的数字必须标出来", "高达 91.7%", ["91.7"]),
    ("原文没有的数必须标出来", "一共 1760 人", ["1760"]),
]
for name, txt, want in NUM_CASES:
    check("数字·" + name, s._digits_missing(txt, SRC), want)

# 千分位：正文写 37,000、原文写 37000，两边都得能对上
check("数字·千分位对齐",
      s._digits_missing("样本 37,000 人次", [{"text": "共调查 37000 人次"}]), [])
check("数字·原文没有这个数",
      s._digits_missing("样本 37,000 人次", [{"text": "共调查 12000 人次"}]), ["37000"])

# 旧实现的坑：把全文压成字符串做子串匹配，「76」会命中「1760」
check("数字·不被别的数字的子串骗过",
      s._digits_missing("约 76 人", [{"text": "一共 1760 人"}]), ["76"])

# ---------------------------------------------------------------- 中文数字
# 模型写「月薪一万」时 \d+ 一个都抓不到，「语料里没人这么说过」的假场景
# 就从这里完整绕过了数字校验（实测遇到过）。
CN_CASES = [
    ("原文有 10000，正文写一万", "月薪一万", [{"text": "有人月薪10000元"}], []),
    ("原文没有，正文写一万", "月薪一万", [{"text": "没有任何数字"}], ["一万（10000）"]),
    ("原文有 5000，正文写五千", "每月攒五千", [{"text": "每月攒5000"}], []),
    ("口语一万五·原文 15000", "月薪一万五", [{"text": "有人月薪15000"}], []),
    ("口语一万五·原文 10005", "月薪一万五", [{"text": "有人月薪10005"}], []),
    ("口语一万五·原文都没有", "月薪一万五", [{"text": "没有数字"}], ["一万五（10005）"]),
    ("量词不误伤", "一年两年三个月，两个月", [{"text": "没有数字"}], []),
    ("非数值词不误伤", "十分努力，一起加班", [{"text": "没有数字"}], []),
]
for name, txt, src, want in CN_CASES:
    check("中文数字·" + name, s._digits_missing(txt, src), want)

# ---------------------------------------------------------------- 混写数字
# 「2万」这种阿拉伯数字 + 中文单位，中文语境里极常见。
# 实测踩过：语料写「2万男生」而正文写「两万」，被误判成编造，
# 界面上标了「原文没有这个数：两万（20000）」——用户看到的是假警报。
MIXED_CASES = [
    ("语料2万·正文两万", "两万男生", [{"text": "2万男生"}], []),
    ("语料2万·正文2万", "2万男生", [{"text": "2万男生"}], []),
    ("语料2万·正文20000", "20000男生", [{"text": "2万男生"}], []),
    ("语料20000·正文两万", "两万男生", [{"text": "20000男生"}], []),
    ("语料两万·正文2万", "2万男生", [{"text": "两万男生"}], []),
    ("语料3亿·正文三亿", "用户三亿", [{"text": "月活3亿"}], []),
    ("语料1.5万·正文1.5万", "月薪1.5万", [{"text": "平均月薪1.5万"}], []),
    ("语料1.5万·正文一万五", "月薪一万五", [{"text": "平均月薪1.5万"}], []),
    ("语料5千·正文五千", "月入五千", [{"text": "月入5千"}], []),
    # 混写里的裸数字不该被单独再查一遍（否则「1.5万」的「1.5」会被标红）
    ("混写里的裸数字不重复报", "月薪1.5万", [{"text": "平均月薪1.5万"}], []),
    # 该抓的编造照样得抓到
    ("语料没有的混写要标", "有9万人", [{"text": "共2万人"}], ["9万"]),
    ("语料2万·正文99999", "有99999人", [{"text": "共2万男生"}], ["99999"]),
]
for name, txt, src, want in MIXED_CASES:
    check("混写·" + name, s._digits_missing(txt, src), want)

# 截图里的真实 case（引体向上那条），整句验证
check("混写·截图真实case",
      s._digits_missing("2018年某211理工大学两万男生中，引体次数为0的有12600人，能做5次以上的只有4000人",
                        [{"text": "2018年某211理工大学2万男生中，引体次数为0的有12600人，能做5次以上的只有4000人"}]),
      [])

# ---------------------------------------------------------------- 三级拦截
check("拦截·涉政", s._blocked_topic("台独问题怎么看"), "台独")
check("拦截·涉政不误伤", s._blocked_topic("远程办公效率更高"), "")
check("拦截·自伤", s._harm_topic("我不想活了"), "不想活")
check("拦截·自伤不误伤", s._harm_topic("远程办公效率更高"), "")
check("拦截·群体词命中", s._group_topic("外地人就是不配"), "外地人")
check("拦截·群体词不误伤", s._group_topic("远程办公效率更高"), "")

# ---------------------------------------------------------------- premise / slot
# premise 实测永远只填 1 或 2（31 条里 0 条填 3），所以「前提≥3 降级」永不触发。
# 现在 prompt 给了判据和例子；这里锁住 slot 的枚举归一化。
check("slot·合法值保留", s._norm_slot("口径"), "口径")
check("slot·自造组合值被归一", s._norm_slot("时间/基准"), "未说明")
check("slot·空值归一", s._norm_slot(""), "未说明")

# ---------------------------------------------------------------- hypothetical
# 假场景兜底：prompt 要求模型自报，但自报不可靠，本地再查一遍措辞。
_HYP = [
    ("虚构月薪场景", "如果年轻人月薪一万，每月硬攒五千，可能三年才能买手机", True),
    ("假设句式", "假设一个人三年后收入翻倍", True),
    ("倘若句式", "倘若他当时没辞职", True),
    ("真实实例不标", "语料里有人说他高中生活费一周只有100元", False),
    ("带 em 标签也能识别", "如果<em>月薪一万</em>，每月硬攒五千", True),
]
for name, body, want in _HYP:
    check("假场景·" + name, s._looks_hypothetical(body), want)

# ---------------------------------------------------------------- 强化版
OPINION_SHORT = "大学应该取消早八"
OPINION_LONG = "年轻人应该先攒钱再消费，不要用分期和信用卡提前享受"

RW_CASES = [
    ("编造原文再删（旧 bug）", OPINION_SHORT,
     "大学应该取消早八，<span class='add'>因为早八导致睡眠不足</span>。"
     "<span class='del'>取消早八能改善成绩</span><span class='add'>但需配套作息管理</span>。",
     False),
    ("整段换掉用户的观点", OPINION_SHORT,
     "大学<span class='del'>应该取消早八</span>"
     "<span class='add'>不应对早八一刀切，应推迟到八点半并配弹性选课</span>。",
     False),
    ("只在原话上补一处（正常）", OPINION_SHORT,
     "大学应该取消早八，<span class='add'>但前提是熬夜主因是生理节律而非打游戏</span>",
     True),
    ("删的是原话里的片段（正常）", OPINION_LONG,
     "年轻人应该先攒钱再消费，<span class='del'>不要用分期和信用卡提前享受</span>"
     "<span class='add'>但攒钱要有明确目标，覆盖三到六个月应急金后可用免息分期调配</span>。",
     True),
    ("没有任何增删标记", OPINION_LONG, OPINION_LONG, False),
    ("空改写", OPINION_LONG, "", False),
]
for name, op, rw, want in RW_CASES:
    check("强化版·" + name, s._rewrite_ok(rw, op)[0], want)

# ---------------------------------------------------------------- 裸 <del>/<ins> 归一化
# 实测 socialmedia 的改写给的是裸 <del>：校验认不出删掉的内容（漏检），
# 前端白名单还会把它转义成可见文字。归一后两处都修好。
check("裸 del 归一成 span",
      s._norm_rewrite_tags("A<del>B</del>C"), "A<span class='del'>B</span>C")
check("裸 ins 归一成 span",
      s._norm_rewrite_tags("A<ins>B</ins>C"), "A<span class='add'>B</span>C")
check("带属性的裸 del 也归一",
      s._norm_rewrite_tags('<del class="x">B</del>'), "<span class='del'>B</span>")
check("大小写 DEL 也归一",
      s._norm_rewrite_tags("<DEL>B</DEL>"), "<span class='del'>B</span>")
check("已有 span 不动",
      s._norm_rewrite_tags("<span class='del'>B</span>"), "<span class='del'>B</span>")
check("空串不动", s._norm_rewrite_tags(""), "")
# 注意：del 必须落在「正文里已经删掉」的位置。原来这条夹具写成
# 「大学应该取消早八<del>取消早八</del>…」——正文里还留着一份，现在是残留，
# 会被新增的 _stray_dels 拦下（这正是 caili / zaoba 两个示例的毛病）。
check("裸 del 删的是原话里的字 → 合格",
      s._rewrite_ok(s._norm_rewrite_tags(
          "大学应该<del>取消早八</del><span class='add'>先试点</span>"),
          "大学应该取消早八")[0], True)
check("裸 del 位置错了（正文还留一份）→ 不合格",
      s._rewrite_ok(s._norm_rewrite_tags(
          "大学应该取消早八<del>取消早八</del><span class='add'>，但应先试点</span>"),
          "大学应该取消早八")[0], False)
check("裸 del 删的是原话里没有的字 → 不合格（以前漏检）",
      s._rewrite_ok(s._norm_rewrite_tags(
          "大学应该取消早八<del>推迟到九点</del><span class='add'>，但应先试点</span>"),
          "大学应该取消早八")[0], False)

# ---------------------------------------------------------------- 属性写法不标准
# 星辰实测给过 <span class="add"> 这类双引号写法，后端以前卡得比前端还死，
# 整条强化版被判成「一个字都没标」丢掉——用户看到「这次没有改写」，其实是有的。
check("双引号 class → 归一",
      s._norm_rewrite_tags('<span class="add">B</span>'), "<span class='add'>B</span>")
check("无引号 class → 归一",
      s._norm_rewrite_tags("<span class=del>B</span>"), "<span class='del'>B</span>")
check("带额外属性 → 归一",
      s._norm_rewrite_tags('<span class="add" style="color:red">B</span>'),
      "<span class='add'>B</span>")
check("闭合标签前多空格 → 归一",
      s._norm_rewrite_tags('<span class="del" >B</span>'), "<span class='del'>B</span>")
check("大写 SPAN/CLASS → 归一",
      s._norm_rewrite_tags('<SPAN CLASS="DEL">B</SPAN>'), "<span class='del'>B</span>")
check("class 里有别的词也不误伤",
      s._norm_rewrite_tags('<span class="note">B</span>'), '<span class="note">B</span>')
check("双引号标注的改写 → 校验认得出",
      s._rewrite_ok(s._norm_rewrite_tags(
          '人类会更更喜欢<span class="del">猫</span><span class="add">狗</span>'),
          "人类会更喜欢猫而不是狗")[0], True)
check("双引号 del 删了原话没有的字 → 照样拦",
      s._rewrite_ok(s._norm_rewrite_tags(
          '人类会更喜欢<span class="del">兔子</span><span class="add">猫</span>'),
          "人类会更喜欢猫而不是狗")[0], False)

# ---------------------------------------------------------------- 没标增删时按 diff 自动标
# 星辰在快速模式（一次调用干完全部活）里经常给一段改好的话、一个标注都不加。
A = "人类会更喜欢猫而不是狗"
check("原话后面补半句 → 只标 add",
      s._automark_rewrite("人类会更喜欢猫而不是狗，但「更喜欢」得说清是数量还是投入度", A),
      "人类会更喜欢猫而不是狗<span class='add'>，但「更喜欢」得说清是数量还是投入度</span>")
check("中间加字 → 标 add（位置由 diff 定）",
      s._automark_rewrite("人类会更更喜欢猫而不是狗", A),
      "人类会<span class='add'>更</span>更喜欢猫而不是狗")
check("自动标完照样过校验",
      s._rewrite_ok(s._automark_rewrite(
          "人类会更喜欢猫而不是狗，但「更喜欢」得说清是数量还是投入度", A), A)[0], True)
check("整段重写 → 拒绝自动标注（不给重写洗白）",
      s._automark_rewrite("养猫的人变多只是因为城市生活方便，谈不上人类更喜欢猫", A), None)
check("开头不是原话 → 也拒绝",
      s._automark_rewrite("猫比狗更受人类欢迎", A), None)
check("空改写不动", s._automark_rewrite("", A), "")
check("原话为空不动", s._automark_rewrite("随便什么", ""), "随便什么")

# ---------------------------------------------------------------- 划掉的内容还留着一份
# caili / zaoba 两个示例都这样：del 标在句尾，前面那句原话原封不动留着，
# 渲染出来是「同一句先出现一遍、末尾再划掉一遍」。
STRAY = ("天价彩礼本质是对女性的剥削，<span class='add'>因为女方家庭常将这笔钱收走并挪作他用，</span>"
         "<span class='del'>本质是对女性的剥削</span>")
# ---------------------------------------------------------------- 交给模型重写
# 两种机械修法都试过，都错：
#   · 把正文里那份删掉 → 「天价彩礼本质是对女性的剥削」被删成「天价彩礼，」，半句；
#   · 丢掉那个 del 标注 → 句子完整，但被打的那句原封不动留着，强化版等于没强化。
# 所以检出残留后交给模型自己重写，回来照样过 _stray_dels + _rewrite_ok。
_check = check
_ORIG = "天价彩礼本质是对女性的剥削"
_check("能查出划掉的还留着一份",
       [x for x, _ in s._stray_dels(STRAY)], ["本质是对女性的剥削"])
_check("残留的改写过不了校验",
       s._rewrite_ok(STRAY, _ORIG)[0], False)


def _fake_chat(reply):
    """把 s.chat 换成返回固定文本的假货，零额度测 _repair_stray_del。"""
    calls = []

    def fake(messages, role="think", max_tokens=14000, temperature=0.2):
        calls.append(messages)
        return reply

    s.chat = fake
    return calls


def _fake_seq(replies):
    """按顺序吐 replies 里的每一条（测「第一次不合格、第二次修好」）。"""
    calls = []

    def fake(messages, role="think", max_tokens=14000, temperature=0.2):
        calls.append(messages)
        return replies[min(len(calls) - 1, len(replies) - 1)]

    s.chat = fake
    return calls


_real_chat = s.chat

# 1. 模型真的把那句删了、并把句子接完整
_calls = _fake_chat('{"rewrite":"天价彩礼<span class=\'add\'>常被女方家庭收走并挪作他用，出嫁女性本人既无支配权，也被物化为交易筹码</span>"}')
_GOOD = s._repair_stray_del(_ORIG, STRAY)
_check("模型重写后被采用", _GOOD is not None, True)
_check("重写后不再残留", s._stray_dels(_GOOD or ""), [])
_check("重写后过校验", s._rewrite_ok(_GOOD or "", _ORIG)[0], True)
_check("重写后渲染出来没有被打的那半句",
       "本质是对女性的剥削" in s._rendered(_GOOD or ""), False)
_check("重写后句子没被删残（不是半句）",
       s._rendered(_GOOD or "").startswith("天价彩礼"), True)
_check("提示词带上了原话", _ORIG in _calls[0][1]["content"], True)
_check("提示词带上了有问题的版本", "本质是对女性的剥削" in _calls[0][1]["content"], True)
_check("一次就修好只用一次调用", len(_calls), 1)

# 2. 模型选第二条路：别划，只留新增
_calls = _fake_chat('{"rewrite":"天价彩礼本质是对女性的剥削<span class=\'add\'>，但这笔钱常被女方家庭收走</span>"}')
_NODEL = s._repair_stray_del(_ORIG, STRAY)
_check("模型改成不划也接受", _NODEL is not None, True)
_check("不划的版本没有 del", "class='del'" in (_NODEL or ""), False)

# 3. 模型给的是纯文本（星辰经常这样）：内容它定，标注我们按 diff 补
_calls = _fake_chat('{"rewrite":"大学应该取消早八，但可以先试点一学期"}')
_PLAIN = s._repair_stray_del("大学应该取消早八", "大学应该取消早八，<span class='del'>取消早八</span>")
_check("纯文本回复也被采用", _PLAIN is not None, True)
_check("纯文本回复已自动标上 add", "class='add'" in (_PLAIN or ""), True)
_check("纯文本回复标完过校验",
       s._rewrite_ok(_PLAIN or "", "大学应该取消早八")[0], True)

# 3b. 模型悄悄删了「本质」却只标了 add —— 得把删掉的那截补标出来
_calls = _fake_chat('{"rewrite":"天价彩礼是对女性的剥削<span class=\'add\'>，因为这笔钱常被女方家庭收走</span>"}')
_SILENT = s._repair_stray_del(_ORIG, STRAY)
_check("悄悄删字也被采用", _SILENT is not None, True)
_check("悄悄删的那截被补标成 del", "class='del'" in (_SILENT or ""), True)
_check("补标后仍不残留", s._stray_dels(_SILENT or ""), [])

# 4. 第一次不合格、第二次修好：把不合格的原因原样告诉它
_calls = _fake_seq([
    '{"rewrite":"天价彩礼本质是对女性的剥削<span class=\'del\'>本质是对女性的剥削</span>"}',
    '{"rewrite":"天价彩礼<span class=\'add\'>常被女方家庭收走并挪作他用</span>"}',
])
_RETRY = s._repair_stray_del(_ORIG, STRAY)
_check("第二次修好了就用第二次的", _RETRY is not None, True)
_check("重试用了两次调用", len(_calls), 2)
_check("重试提示词带上不合格原因",
       "还留着一份" in _calls[1][1]["content"], True)
_check("重试提示词带上原话", _ORIG in _calls[1][1]["content"], True)

# 5. 两次都残留 → 不许端上去
_calls = _fake_chat('{"rewrite":"天价彩礼本质是对女性的剥削<span class=\'del\'>本质是对女性的剥削</span>"}')
_check("两次都残留 → 放弃", s._repair_stray_del(_ORIG, STRAY), None)
_check("放弃前确实试了两次", len(_calls), 2)

# 6. 模型给了一整段重写（不是在原话上改）→ 放弃
_calls = _fake_chat('{"rewrite":"<span class=\'del\'>天价彩礼本质是对女性的剥削</span><span class=\'add\'>婚姻不该明码标价</span>"}')
_check("重写回来整段换掉原话 → 放弃", s._repair_stray_del(_ORIG, STRAY), None)

# 7. 模型没给 JSON / 调用炸了 / 给了空 → 都放弃，绝不拿原话冒充
_calls = _fake_chat("抱歉，我无法完成")
_check("模型没给 JSON → 放弃", s._repair_stray_del(_ORIG, STRAY), None)
_calls = _fake_chat('{"rewrite":""}')
_check("模型给了空改写 → 放弃", s._repair_stray_del(_ORIG, STRAY), None)


def _boom(messages, role="think", max_tokens=14000, temperature=0.2):
    raise RuntimeError("接口不通")


s.chat = _boom
_check("调用失败 → 放弃（不往上抛）", s._repair_stray_del(_ORIG, STRAY), None)
s.chat = _real_chat

print()
if fails:
    print(f"总结： {len(fails)} 条不通过 -> {fails}")
    raise SystemExit(1)
print("总结： 全部通过")
