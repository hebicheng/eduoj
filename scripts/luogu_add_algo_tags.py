#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
给 problems/luogu_all.json 的所有题补充洛谷算法标签（type=算法）：
  1. 走洛谷题目列表接口 /problem/list?type=luogu&page=N（按 pid 升序、每条自带数字 tags）
     翻页收集目标题的 tags；不进列表的题回退逐题抓详情页。
     缓存 problems/_raw/luogu_numeric_tags.json，重跑只补缺。
  2. 用 problems/_refs/luogu_tags_zhCN.json 字典翻译，筛「算法」类（type=2）
  3. 按洛谷返回顺序取前 3 个，与现有 tags（如 ["NOIP"]）合并去重写回
写回前备份 luogu_all.json.bak_tags。
"""
import json, os, re, shutil, sys, time

import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ALL_JSON = os.path.join(ROOT, "problems", "luogu_all.json")
TAGS_DICT = os.path.join(ROOT, "problems", "_refs", "luogu_tags_zhCN.json")
CACHE_PATH = os.path.join(ROOT, "problems", "_raw", "luogu_numeric_tags.json")
BACKUP = ALL_JSON + ".bak_tags"
BASE = "https://www.luogu.com.cn"
UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36"
PAGE_DELAY = 0.5
LIST_CAP = 400          # 翻页安全上限
TAGS_RE = re.compile(r'"tags":\[([0-9,]*)\]')


def save_cache(m):
    os.makedirs(os.path.dirname(CACHE_PATH), exist_ok=True)
    json.dump(m, open(CACHE_PATH, "w"), ensure_ascii=False, indent=0)


def fetch_detail_tags(s, pid):
    """回退：单题详情页抓数字 tags（页面内嵌 "tags":[...]）。"""
    r = s.get(f"{BASE}/problem/{pid}", params={"_contentOnly": "1"}, timeout=25, allow_redirects=True)
    if r.status_code != 200:
        raise RuntimeError(f"HTTP {r.status_code}")
    m = TAGS_RE.search(r.text)
    if not m:
        raise RuntimeError("未找到 tags 字段")
    return [int(x) for x in m.group(1).split(",") if x]


def main():
    problems = json.load(open(ALL_JSON, encoding="utf-8"))
    targets = {p["originId"] for p in problems}
    print(f"题目数: {len(targets)}")

    tags_map = {}
    if os.path.exists(CACHE_PATH):
        tags_map = json.load(open(CACHE_PATH, encoding="utf-8"))
        print(f"缓存已有 {len(tags_map)} 条")

    todo = targets - set(tags_map)
    print(f"需收集 {len(todo)} 题")

    if todo:
        s = requests.Session()
        s.headers.update({"User-Agent": UA, "Referer": BASE + "/problem/list"})
        s.get(BASE + "/", timeout=20)  # 预热 cookie

        got = 0
        page = 1
        max_pid_num = max(int(p[1:]) for p in todo)
        while page <= LIST_CAP:
            r = s.get(f"{BASE}/problem/list", params={"type": "luogu", "page": page},
                      timeout=25, allow_redirects=True)
            if r.status_code != 200:
                print(f"  第{page}页 HTTP {r.status_code}，重试", file=sys.stderr)
                time.sleep(3)
                continue
            m = re.search(r'<script id="lentille-context" type="application/json">(.*?)</script>', r.text, re.S)
            if not m:
                print(f"  第{page}页 未找到内嵌数据，重试", file=sys.stderr)
                time.sleep(3)
                continue
            data = json.loads(m.group(1))
            result = data.get("data", {}).get("problems", {}).get("result", [])
            if not result:
                print(f"  第{page}页 无数据，停止翻页")
                break
            new = 0
            for item in result:
                pid = item.get("pid")
                if pid and pid not in tags_map:
                    tags_map[pid] = item.get("tags") or []
                    if pid in todo:
                        got += 1
                        new += 1
            if page % 20 == 0:
                save_cache(tags_map)
                print(f"  第{page}页 累计新收集 {got}", flush=True)
            # 本页最大 pid 已超过目标最大值且本页无新增 -> 后面不会再有了
            page_max = max((int(x["pid"][1:]) for x in result if x.get("pid")), default=0)
            if got >= len(todo) or (new == 0 and page_max > max_pid_num):
                break
            page += 1
            time.sleep(PAGE_DELAY)
        save_cache(tags_map)
        print(f"列表翻页完成：新收集 {got} / {len(todo)}")

    # 回退：仍缺的逐题抓详情页
    missing = sorted(targets - set(k for k, v in tags_map.items() if v is not None and k in targets))
    missing = [p for p in missing if p not in tags_map]
    if missing:
        print(f"列表未覆盖 {len(missing)} 题，逐题回退抓取: {missing[:10]}...")
        for pid in missing:
            try:
                tags_map[pid] = fetch_detail_tags(s, pid)
                time.sleep(1.0)
            except Exception as e:
                print(f"  {pid} 回退失败: {e}", file=sys.stderr)
                tags_map[pid] = []
            save_cache(tags_map)

    # 翻译 + 筛算法类（type=2）+ 取前3 + 合并
    tagdict = {t["id"]: t for t in json.load(open(TAGS_DICT, encoding="utf-8"))["tags"]}
    stat = {"0": 0, "1-2": 0, "3": 0}
    for p in problems:
        pid = p["originId"]
        algo = []
        for tid in tags_map.get(pid, []):
            t = tagdict.get(tid)
            if t and t.get("type") == 2 and t["name"] not in algo:
                algo.append(t["name"])
            if len(algo) >= 3:
                break
        merged = list(dict.fromkeys((p.get("tags") or []) + algo))
        p["tags"] = merged
        key = "3" if len(algo) >= 3 else ("0" if len(algo) == 0 else "1-2")
        stat[key] += 1
    print(f"算法标签统计: 满3个={stat['3']} 1~2个={stat['1-2']} 无={stat['0']}")

    if not os.path.exists(BACKUP):
        shutil.copy(ALL_JSON, BACKUP)
        print(f"已备份 -> {BACKUP}")
    json.dump(problems, open(ALL_JSON, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    print(f"已写回 {ALL_JSON}")
    for p in problems[:3]:
        print(f"  样例 {p['originId']} tags={p['tags']}")


if __name__ == "__main__":
    main()
