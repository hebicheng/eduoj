#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
HDU 题目爬取器（EduOJ 题库补充项目）

- list_vol(vol): 抓取 listproblem.php?vol=11 的题目列表（GB2312 解码）
  返回 [{pid, title, ac, sub}, ...]
- get_problem(pid): 抓取 showproblem.php?pid=X 的题面/样例/约束，输出 eduOJ 格式 dict

eduOJ 文档字段（用于后续批量导入，区别于创建接口参数）：
  origin / originId / title / type / difficulty / source / tags
  timeLimitMs / memoryLimitMb
  statement / inputDescription / outputDescription / constraints
  samples: [{input, output}]

用法：
  python3 scripts/crawl_hdu.py --list 11
  python3 scripts/crawl_hdu.py --pid 2000 2001 2003
  python3 scripts/crawl_hdu.py --vol 11 --out data/crawl_samples/hdu.json
"""
import argparse
import json
import re
import sys
import urllib.request
from urllib.parse import urlencode

BASE = "https://acm.hdu.edu.cn"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"


def _get(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode("gb2312", "ignore")


def list_vol(vol=11):
    html = _get(f"{BASE}/listproblem.php?vol={vol}")
    calls = re.findall(
        r'p\(([01]),(\d+),(-?\d+),"([^"]*)",(\d+),(\d+)\)', html)
    out = []
    for _color, pid, _solved, title, ac, sub in calls:
        out.append({"pid": int(pid), "title": title,
                    "ac": int(ac), "sub": int(sub)})
    return out


def get_problem(pid):
    html = _get(f"{BASE}/showproblem.php?pid={pid}")
    tm = re.search(r"<h1[^>]*>(.*?)</h1>", html, re.S)
    title = re.sub(r"<[^>]+>", "", tm.group(1)).strip() if tm else ""

    # 每个区块：<div class=panel_title>标题</div> <div class=panel_content>内容</div>
    blocks = re.findall(
        r'<div class=panel_title[^>]*>(.*?)</div>\s*'
        r'<div class=panel_content>(.*?)</div>', html, re.S)
    sec = {}
    for name, content in blocks:
        name = re.sub(r"<[^>]+>", "", name).strip()
        text = re.sub(r"<[^>]+>", " ", content)
        text = (text.replace("&nbsp;", " ").replace("&lt;", "<")
                .replace("&gt;", ">").replace("&amp;", "&"))
        sec[name] = re.sub(r"\s+", " ", text).strip()

    # 样例：<pre> 块，按 输入/输出 交替配对
    pres = re.findall(r"<pre[^>]*>(.*?)</pre>", html, re.S)
    samples = []
    for p in pres:
        inner = re.sub(r"<[^>]+>", "", p)
        samples.append(inner.strip())
    paired = []
    i = 0
    while i + 1 < len(samples):
        paired.append({"input": samples[i], "output": samples[i + 1]})
        i += 2
    if not paired and samples:
        paired.append({"input": samples[0], "output": ""})

    statement = sec.get("Problem Description", "")
    input_desc = sec.get("Input", "")
    output_desc = sec.get("Output", "")
    hint = sec.get("Hint", "")
    source = sec.get("Source", "")
    constraints = hint if hint else "（HDU 未提供显式数据范围）"

    return {
        "origin": "hdu",
        "originId": str(pid),
        "title": title,
        "type": "program",
        "difficulty": None,  # HDU 无难度，待人工/启发式补充
        "source": f"HDU {pid}" + (f" / {source}" if source else ""),
        "tags": [],
        "timeLimitMs": 1000,
        "memoryLimitMb": 32,
        "statement": statement,
        "inputDescription": input_desc,
        "outputDescription": output_desc,
        "constraints": constraints,
        "samples": paired,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--vol", type=int, default=None)
    ap.add_argument("--list", type=int, default=None, dest="list_vol")
    ap.add_argument("--pid", nargs="*", type=int, default=None)
    ap.add_argument("--out", default=None)
    args = ap.parse_args()

    items = []
    if args.pid:
        for pid in args.pid:
            print(f"抓取 HDU {pid} ...", file=sys.stderr)
            items.append(get_problem(pid))
    elif args.vol is not None or args.list_vol is not None:
        vol = args.vol if args.vol is not None else args.list_vol
        lst = list_vol(vol)
        print(f"HDU vol={vol} 共 {len(lst)} 题，抓取题面中 ...", file=sys.stderr)
        for it in lst:
            items.append(get_problem(it["pid"]))
    else:
        print("请指定 --pid / --vol / --list", file=sys.stderr)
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
