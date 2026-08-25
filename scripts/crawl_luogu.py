#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
洛谷题目爬取器（EduOJ 题库补充项目）

注意：洛谷有 WAF，需先访问首页拿 cookie，再带 Referer 访问，否则 302 死循环。
题目数据内嵌在页面 <script>{"instance":"main",...}</script> 的 JSON 中：
  data.problem.content = {name, background, description, formatI, formatO, hint, locale}
  data.problem.samples = [["input", "output"], ...]
  data.problem.limits  = {time:[ms...], memory:[KB...]}
  data.problem.difficulty = 1..7

用法：
  python3 scripts/crawl_luogu.py --section 100            # 抓取某题单下所有题
  python3 scripts/crawl_luogu.py --pid P1000 P1001 P1421  # 抓指定题
  python3 scripts/crawl_luogu.py --section 100 --out data/crawl_samples/luogu_100.json
"""
import argparse
import json
import re
import sys
import urllib.request
from http.cookiejar import CookieJar

BASE = "https://www.luogu.com.cn"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
HEADERS = {"User-Agent": UA, "Accept-Language": "zh-CN,zh;q=0.9"}

DIFF_MAP = {  # 洛谷 difficulty 数字 -> eduOJ
    1: "easy", 2: "easy", 3: "mid", 4: "mid", 5: "hard", 6: "hard", 7: "hard",
}


def _session():
    jar = CookieJar()
    return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))


def _get(op, url, referer=None):
    h = dict(HEADERS)
    if referer:
        h["Referer"] = referer
    last = None
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers=h)
            with op.open(req, timeout=30) as r:
                return r.read().decode("utf-8", "ignore")
        except Exception as e:  # 含 302/429/超时，重试
            last = e
            import time
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"抓取失败 {url}: {last}")


def _parse_blob(html):
    m = re.search(r'<script[^>]*>(\{"instance":"main".*?)</script>', html, re.S)
    if not m:
        raise RuntimeError("未找到内嵌题目 JSON")
    return json.loads(m.group(1))


def get_problem(op, pid):
    html = _get(op, f"{BASE}/problem/{pid}", referer=f"{BASE}/training/100")
    blob = _parse_blob(html)
    prob = blob["data"]["problem"]
    c = prob.get("content", {})
    samples = prob.get("samples", [])
    limits = prob.get("limits", {})
    times = limits.get("time", [1000])
    mems = limits.get("memory", [524288])
    diff = prob.get("difficulty")
    diff_str = DIFF_MAP.get(diff, "easy")

    # 约束：取 hint 中的数据范围，并剥离洛谷插入的「广告」区块；附上时空限制
    hint = c.get("hint", "") or ""
    hint = re.split(r'\n?\s*\**广告\**', hint)[0]
    time_ms = times[0]
    mem_mb = mems[0] // 1024
    constraints = hint.strip()
    if not constraints:
        constraints = "（洛谷未提供显式数据范围）"
    constraints += f"\n\n时空限制：{time_ms} ms / {mem_mb} MB"

    statement = (c.get("background", "") or "").strip()
    if c.get("description"):
        statement = (statement + "\n\n" + c["description"]).strip()

    return {
        "origin": "luogu",
        "originId": pid,
        "title": c.get("name") or prob.get("name") or pid,
        "type": "program",
        "difficulty": diff_str,
        "source": f"Luogu {pid}",
        "tags": prob.get("tags", []),
        "timeLimitMs": time_ms,
        "memoryLimitMb": mem_mb,
        "statement": statement,
        "inputDescription": (c.get("formatI") or "").strip(),
        "outputDescription": (c.get("formatO") or "").strip(),
        "constraints": constraints.strip(),
        "samples": [{"input": s[0], "output": s[1]} for s in samples],
    }


def get_section_problems(op, tid):
    html = _get(op, f"{BASE}/training/{tid}", referer=f"{BASE}/training/list?type=srqc-jc")
    # 题单页内嵌 JSON 含题目列表
    m = re.search(r'<script[^>]*>(\{"instance":"main".*?)</script>', html, re.S)
    pids = []
    titles = {}
    if m:
        try:
            blob = json.loads(m.group(1))
            probs = blob["data"]["training"].get("problems", [])
            for p in probs:
                pid = p.get("pid") or p.get("id") or p.get("problemId")
                if pid:
                    pids.append(pid)
                    titles[pid] = p.get("title") or p.get("name")
        except Exception:
            pass
    if not pids:  # 回退：从 HTML 链接提取
        pids = re.findall(r'/problem/(P\d+)', html)
    # 去重保序
    seen, uniq = set(), []
    for p in pids:
        if p not in seen:
            seen.add(p)
            uniq.append(p)
    return uniq, titles


def list_sections(op):
    html = _get(op, f"{BASE}/training/list?type=srqc-jc",
                referer=f"{BASE}/training/list?type=srqc-jc")
    secs = re.findall(r'<a href="/training/(\d+)">([^<]+)</a>', html)
    seen, out = set(), []
    for sid, title in secs:
        if sid in seen:
            continue
        seen.add(sid)
        out.append({"id": int(sid), "title": title.strip()})
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--section", type=int, default=None)
    ap.add_argument("--all-sections", action="store_true")
    ap.add_argument("--list-sections", action="store_true")
    ap.add_argument("--pid", nargs="*", default=None)
    ap.add_argument("--out", default=None)
    args = ap.parse_args()

    op = _session()
    _get(op, f"{BASE}/", referer=None)  # 拿 cookie

    if args.list_sections:
        secs = list_sections(op)
        print(json.dumps(secs, ensure_ascii=False, indent=2))
        return

    items = []
    if args.pid:
        for pid in args.pid:
            print(f"抓取洛谷 {pid} ...", file=sys.stderr)
            items.append(get_problem(op, pid))
    elif args.all_sections:
        for sec in list_sections(op):
            pids, titles = get_section_problems(op, sec["id"])
            print(f"题单 #{sec['id']} {sec['title']} 共 {len(pids)} 题", file=sys.stderr)
            for pid in pids:
                items.append(get_problem(op, pid))
    elif args.section is not None:
        pids, titles = get_section_problems(op, args.section)
        print(f"题单 #{args.section} 共 {len(pids)} 题，抓取中 ...", file=sys.stderr)
        for pid in pids:
            print(f"  {pid} ({titles.get(pid, '')})", file=sys.stderr)
            items.append(get_problem(op, pid))
    else:
        print("请指定 --pid / --section / --all-sections", file=sys.stderr)
        sys.exit(1)

    text = json.dumps(items, ensure_ascii=False, indent=2)
    if args.out:
        import os
        os.makedirs(os.path.dirname(args.out) or ".", exist_ok=True)
        with open(args.out, "w", encoding="utf-8") as f:
            f.write(text)
        print(f"已写入 {args.out}", file=sys.stderr)
    else:
        print(text)


if __name__ == "__main__":
    main()
