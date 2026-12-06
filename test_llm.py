#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""模型连通性自检。每家只发一次极短的请求，几乎不花钱。

用法：
    python test_llm.py              # 依次自检 LLM_*（首选）和 LLM2_*（备选）
    python test_llm.py --models     # 只列模型，不消耗生成额度
    python test_llm.py --only LLM2  # 只测其中一家（LLM / LLM2）

它读同目录 .env，和 server.py 完全同一套配置——这边通了，网页那边就通了。
星辰（teleai）跟 DeepSeek 只在两个字段名上不一样，这里按域名自动分：
    输出上限  max_completion_tokens（星辰） / max_tokens（其余）
    关思考    enable_thinking=false（星辰） / thinking:{type:disabled}（DeepSeek）
"""

import json
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def load_env(key):
    import os
    v = os.environ.get(key, "").strip()
    if v:
        return v
    envf = ROOT / ".env"
    if envf.exists():
        for line in envf.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line.startswith(key + "="):
                return line.split("=", 1)[1].strip().strip('"').strip("'")
    return ""


def style_of(base):
    b = base.lower()
    if "deepseek" in b:
        return "deepseek"
    if "teleai" in b:
        return "teleai"
    return "openai"


def mk(prefix):
    base = load_env(prefix + "_BASE_URL").rstrip("/")
    key = load_env(prefix + "_API_KEY")
    model = load_env(prefix + "_MODEL")
    if not (base and key and model):
        return None
    return {
        "prefix": prefix,
        "base": base,
        "key": key,
        "model": model,
        "fast": load_env(prefix + "_MODEL_FAST") or model,
        "style": (load_env(prefix + "_STYLE") or style_of(base)).lower(),
        "thinking": (load_env(prefix + "_THINKING") or "off").lower(),
    }


def call(p, path, body=None, timeout=60):
    url = p["base"] + path if path.startswith("/") else p["base"] + "/" + path
    data = json.dumps(body, ensure_ascii=False).encode("utf-8") if body is not None else None
    req = urllib.request.Request(url, data=data, method="POST" if data else "GET", headers={
        "Authorization": f"Bearer {p['key']}",
        "Content-Type": "application/json",
    })
    t0 = time.time()
    with urllib.request.urlopen(req, timeout=timeout) as r:
        raw = r.read().decode("utf-8", "replace")
    return json.loads(raw), time.time() - t0


def check_one(p, role, list_only):
    print(f"\n=== {role}：{p['prefix']}（{p['base']}）===")
    print(f"  MODEL     : {p['model']}   快任务: {p['fast']}")
    print(f"  协议风格  : {p['style']}   思考: {p['thinking']}")

    print("  — /models —")
    try:
        payload, _ = call(p, "/models", timeout=20)
        ids = [m.get("id") for m in payload.get("data") or []]
        for i in ids:
            mark = ""
            if i == p["model"]:
                mark = "   ← 主力"
            elif i == p["fast"]:
                mark = "   ← 快任务"
            print(f"    · {i}{mark}")
        for name, tag in ((p["model"], "主力"), (p["fast"], "快任务")):
            if ids and name not in ids:
                print(f"    ! {tag} {name} 不在列表里：名字拼错，或者控制台没订阅这个模型")
        if not ids:
            print("    (返回空列表，跳过比对)")
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", "replace")[:300]
        print(f"    ✗ HTTP {e.code}: {detail}")
        if e.code in (401, 403):
            print("    → 密钥不对，或账号没开通这个接口。")
            return False
        print("    → 这家不提供 /models，不影响调用，继续试生成。")
    except Exception as e:
        print(f"    ✗ {type(e).__name__}: {e}")
        print("    → 列表拿不到，继续试生成。")

    if list_only:
        return True

    print(f"  — 试生成（{p['model']}，输出上限 64）—")
    body = {
        "model": p["model"],
        "messages": [{"role": "user", "content": "只回两个字：能通"}],
        "temperature": 0,
        "stream": False,
    }
    if p["style"] == "teleai":
        body["max_completion_tokens"] = 64
        if p["thinking"] == "off":
            body["enable_thinking"] = False
    else:
        body["max_tokens"] = 64
        if p["thinking"] == "off" and p["style"] == "deepseek":
            body["thinking"] = {"type": "disabled"}
    try:
        payload, dt = call(p, "/chat/completions", body)
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", "replace")[:400]
        print(f"    ✗ HTTP {e.code}: {detail}")
        print("    → 429 是频率；402 是余额；400 多半是输出上限字段、模型名或未订阅。")
        return False
    except Exception as e:
        print(f"    ✗ {type(e).__name__}: {e}")
        return False

    ch = (payload.get("choices") or [{}])[0]
    msg = ch.get("message") or {}
    content = (msg.get("content") or "").strip()
    usage = payload.get("usage") or {}
    print(f"    回复     : {content[:80]!r}")
    print(f"    耗时     : {dt:.2f}s")
    print(f"    用量     : 输入 {usage.get('prompt_tokens', '?')} / 输出 {usage.get('completion_tokens', '?')}")
    print(f"    结束原因 : {ch.get('finish_reason')}")
    think = msg.get("reasoning_content") or msg.get("reasoning") or ""
    if think:
        print(f"    说明     : 这个模型带思考，思考 {len(think)} 字（正文之外）")
    if not content:
        print("    ✗ 正文是空的——预算可能全被思考吃掉了。")
        return False
    print("    ✓ 通了。")
    return True


def main():
    only = None
    if "--only" in sys.argv:
        i = sys.argv.index("--only")
        if i + 1 < len(sys.argv):
            only = sys.argv[i + 1].upper()
    list_only = "--models" in sys.argv

    print("— 配置检查 —")
    providers = []
    for prefix, role in (("LLM", "首选"), ("LLM2", "备选")):
        if only and prefix != only:
            continue
        p = mk(prefix)
        if p is None:
            missing = [k for k in ("BASE_URL", "API_KEY", "MODEL")
                       if not load_env(f"{prefix}_{k}")]
            print(f"  {role} {prefix}_* : 未配全（缺 {', '.join(missing)}）→ 这家跳过")
            continue
        providers.append((p, role))
        print(f"  {role} {prefix}_* : {re.sub(r'^https?://', '', p['base'])}")

    if not providers:
        print("\n✗ 一家都没配全。补进 .env 再跑一次。")
        return 1

    results = [(role, p["prefix"], check_one(p, role, list_only)) for p, role in providers]

    print("\n— 结论 —")
    for role, prefix, ok in results:
        print(f"  {role} {prefix}: {'可用' if ok else '不可用'}")
    if len(results) > 1 and not all(ok for _, _, ok in results):
        print("  提供方链会按顺序兜底：能用的那家照常出结果。")
    return 0 if any(ok for _, _, ok in results) else 1


if __name__ == "__main__":
    sys.exit(main())
