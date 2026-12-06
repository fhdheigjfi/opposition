#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""提供方链的离线回归：首选/备选、失败自动切换、冷却、字段名按协议分家。
零额度、不联网、不调真模型。

跑法：python test_provider.py
"""
import io
import json
import os
import time

import server as s

OK = "\033[32mPASS\033[0m"
NO = "\033[31mFAIL\033[0m"
fails = []


def check(name, got, want):
    good = got == want
    if not good:
        fails.append(name)
    print(f"[{OK if good else NO}] {name:<50} got={got!r} want={want!r}")


def env(**kw):
    """临时接管 _load_env：只认这里给的键，其余一律当空。

    不能只改 os.environ——_load_env 还会回落读同目录 .env，
    那 .env 里就摆着真实配置，测试会被它污染。
    """
    real = s._load_env
    s._load_env = lambda k: kw.get(k, "")
    return lambda: setattr(s, "_load_env", real)


# ---------------------------------------------------------------- 配全才算一家
restore = env(LLM_BASE_URL="https://api-maas.teleai.com.cn/v1", LLM_API_KEY="",
              LLM_MODEL="Xing4.1-Preview")
check("缺 key → 整家跳过", s._mk_provider("LLM"), None)
restore()

restore = env(LLM_BASE_URL="https://api-maas.teleai.com.cn/v1", LLM_API_KEY="k",
              LLM_MODEL="")
check("缺模型名 → 整家跳过", s._mk_provider("LLM"), None)
restore()

restore = env(LLM_BASE_URL="https://api-maas.teleai.com.cn/v1", LLM_API_KEY="k",
              LLM_MODEL="Xing4.1-Preview")
p = s._mk_provider("LLM")
check("配全 → 拿到 provider", bool(p), True)
check("域名当名字", p["name"], "api-maas.teleai.com.cn")
check("星辰自动认成 teleai 协议", p["style"], "teleai")
check("没写快任务模型 → 复用主力", p["fast"], "Xing4.1-Preview")
check("没写上限 → 默认 8000", p["max_tokens"], 8000)
check("没写思考 → 默认 off", p["thinking"], "off")
check("没写超时 → 默认 90", p["timeout"], 90)
restore()

restore = env(LLM_BASE_URL="https://api.deepseek.com/v1", LLM_API_KEY="k",
              LLM_MODEL="deepseek-v4-pro", LLM_MODEL_FAST="deepseek-flash",
              LLM_MAX_TOKENS="8192", LLM_TIMEOUT="45", LLM_THINKING="off")
p = s._mk_provider("LLM")
check("DeepSeek 自动认成 deepseek 协议", p["style"], "deepseek")
check("快任务模型读到了", p["fast"], "deepseek-flash")
check("上限 / 超时按 .env 走", (p["max_tokens"], p["timeout"]), (8192, 45))
restore()

restore = env(LLM_BASE_URL="https://api.deepseek.com/v1", LLM_API_KEY="k",
              LLM_MODEL="m", LLM_STYLE="teleai", LLM_MAX_TOKENS="abc")
p = s._mk_provider("LLM")
check("STYLE 可强制覆盖域名判断", p["style"], "teleai")
check("上限填了非数字 → 回默认不炸", p["max_tokens"], 8000)
restore()

# LLM_ 和 LLM2_ 互不串台
restore = env(LLM_BASE_URL="https://a.test/v1", LLM_API_KEY="ka", LLM_MODEL="ma",
              LLM2_BASE_URL="https://b.test/v1", LLM2_API_KEY="kb", LLM2_MODEL="mb")
check("两家各读各的", (s._mk_provider("LLM")["model"], s._mk_provider("LLM2")["model"]), ("ma", "mb"))
restore()


# ---------------------------------------------------------------- 请求体字段
class FakeResp(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def call_with(p, payload, max_tokens=14000):
    box = {}

    def fake_urlopen(req, timeout=None):
        box["body"] = json.loads(req.data.decode("utf-8"))
        box["url"] = req.full_url
        box["auth"] = req.get_header("Authorization")
        return FakeResp(json.dumps(payload, ensure_ascii=False).encode("utf-8"))

    real = s.urllib.request.urlopen
    s.urllib.request.urlopen = fake_urlopen
    try:
        out = s._llm_chat([{"role": "user", "content": "hi"}], p["model"],
                          max_tokens, 0.2, p)
    finally:
        s.urllib.request.urlopen = real
    return box, out


TELE = {"name": "api-maas.teleai.com.cn", "base": "https://api-maas.teleai.com.cn/v1",
        "key": "k-tele", "model": "Xing4.1-Preview", "fast": "Xing4.0-29B-A4B",
        "max_tokens": 16000, "timeout": 90, "thinking": "off", "style": "teleai"}
DS = {"name": "api.deepseek.com", "base": "https://api.deepseek.com/v1",
      "key": "k-ds", "model": "deepseek-v4-pro", "fast": "deepseek-flash",
      "max_tokens": 8192, "timeout": 90, "thinking": "off", "style": "deepseek"}
OKP = {"choices": [{"message": {"content": "能通"}, "finish_reason": "stop"}],
       "usage": {"prompt_tokens": 5, "completion_tokens": 2}}

box, out = call_with(TELE, OKP)
check("星辰：输出上限走 max_completion_tokens",
      box["body"].get("max_completion_tokens"), 14000)
check("星辰：不带已弃用的 max_tokens", "max_tokens" in box["body"], False)
check("星辰：关思考发 enable_thinking=false", box["body"].get("enable_thinking"), False)
check("星辰：不发 DeepSeek 的 thinking 字段", "thinking" in box["body"], False)
check("星辰：端点拼对", box["url"], "https://api-maas.teleai.com.cn/v1/chat/completions")
check("星辰：带自己的密钥", box["auth"], "Bearer k-tele")
check("星辰：正文原样返回", out, "能通")

box, _ = call_with(DS, OKP)
check("DeepSeek：输出上限走 max_tokens", box["body"].get("max_tokens"), 8192)
check("DeepSeek：超上限被夹住", box["body"]["max_tokens"], 8192)
check("DeepSeek：关思考发 thinking:disabled",
      box["body"].get("thinking"), {"type": "disabled"})
check("DeepSeek：不发 enable_thinking", "enable_thinking" in box["body"], False)

# base 里已经写了完整端点就别再拼一次
FULL = dict(TELE, base="https://api-maas.teleai.com.cn/v1/chat/completions")
box, _ = call_with(FULL, OKP)
check("base 已含端点 → 不重复拼",
      box["url"], "https://api-maas.teleai.com.cn/v1/chat/completions")

# 思考把预算吃光：星辰的思考字段叫 reasoning，也得认
THINK = {"choices": [{"message": {"content": "", "reasoning": "我想了很久……"},
                     "finish_reason": "stop"}]}
try:
    call_with(TELE, THINK)
    check("星辰 reasoning 有内容而正文空 → 报截断", "没报错", "OUTPUT_TRUNCATED")
except RuntimeError as e:
    check("星辰 reasoning 有内容而正文空 → 报截断", "OUTPUT_TRUNCATED" in str(e), True)

TRUNC = {"choices": [{"message": {"content": "{ \"a\": "}, "finish_reason": "length"}]}
try:
    call_with(TELE, TRUNC)
    check("finish_reason=length → 报截断", "没报错", "OUTPUT_TRUNCATED")
except RuntimeError as e:
    check("finish_reason=length → 报截断", "OUTPUT_TRUNCATED" in str(e), True)

# ---------------------------------------------------------------- 失败自动切备选
s.PROVIDERS = [TELE, DS]
s.USE_LLM = True
s._PROVIDER_DOWN.clear()
s._LAST_USED.update({"name": "zhida", "model": "zhida"})

tried = []


def boom_or_ok(messages, model, max_tokens, temperature, p):
    tried.append(p["name"])
    if p["name"] == TELE["name"]:
        raise RuntimeError("[api-maas.teleai.com.cn] 模型接口 HTTP 401: 密钥不对")
    return "备选出的结果"


real_chat = s._llm_chat
s._llm_chat = boom_or_ok
try:
    out = s.chat([{"role": "user", "content": "hi"}])
    check("首选失败 → 备选接手", out, "备选出的结果")
    check("两家都试过", tried, [TELE["name"], DS["name"]])
    check("首选进了冷却", s._PROVIDER_DOWN.get(TELE["name"], 0) > time.time(), True)

    tried.clear()
    out = s.chat([{"role": "user", "content": "hi"}])
    check("冷却期内直接走备选，不再白等首选", tried, [DS["name"]])
    check("备选结果照常", out, "备选出的结果")

    # 冷却过期后首选重新回到队首
    s._PROVIDER_DOWN[TELE["name"]] = time.time() - 1
    tried.clear()
    s._llm_chat = lambda m, mo, mt, t, p: (tried.append(p["name"]), "首选出的结果")[1]
    check("冷却过期 → 首选重新排第一", s.chat([{"role": "user", "content": "hi"}]), "首选出的结果")
    check("只调了首选", tried, [TELE["name"]])

    # 全在冷却里也必须有模型可用
    s._PROVIDER_DOWN = {TELE["name"]: time.time() + 60, DS["name"]: time.time() + 60}
    tried.clear()
    s._llm_chat = boom_or_ok
    out = s.chat([{"role": "user", "content": "hi"}])
    check("全在冷却 → 仍然全试一遍", tried, [TELE["name"], DS["name"]])
    check("全在冷却 → 备选还是出了结果", out, "备选出的结果")

    # 两家都挂：抛的是最后那家的错，不吞
    s._PROVIDER_DOWN.clear()

    def all_dead(messages, model, max_tokens, temperature, p):
        raise RuntimeError(f"[{p['name']}] 挂了")

    s._llm_chat = all_dead
    try:
        s.chat([{"role": "user", "content": "hi"}])
        check("两家都挂 → 抛错不吞", "没报错", "抛错")
    except RuntimeError as e:
        check("两家都挂 → 抛错不吞", "挂了" in str(e), True)

    # 快任务用各家自己的快模型
    s._PROVIDER_DOWN.clear()
    seen = []

    def record(messages, model, max_tokens, temperature, p):
        seen.append(model)
        return "ok"

    s._llm_chat = record
    s.chat([{"role": "user", "content": "hi"}], role="fast")
    check("快任务用首选的快模型", seen, [TELE["fast"]])
    s.chat([{"role": "user", "content": "hi"}], role="think")
    check("主任务用首选的主力模型", seen[-1], TELE["model"])
finally:
    s._llm_chat = real_chat
    s._PROVIDER_DOWN.clear()

# ---------------------------------------------------------------- 记账 / 天花板
real_chat2 = s._llm_chat
try:
    s._llm_chat = lambda messages, model, max_tokens, temperature, p: (
        s._LAST_USED.update({"name": p["name"], "model": model}), "ok")[1]
    s._PROVIDER_DOWN.clear()
    s.chat([{"role": "user", "content": "hi"}])
    check("记账记的是真正出结果的那家", s._LAST_USED["model"], TELE["model"])
finally:
    s._llm_chat = real_chat2

check("预算天花板按链上最紧那家算",
      min(p["max_tokens"] for p in s.PROVIDERS), 8192)

print()
if fails:
    print(f"\033[31m{len(fails)} 条没过：\033[0m " + " / ".join(fails))
    raise SystemExit(1)
print("\033[32m全部通过\033[0m")
