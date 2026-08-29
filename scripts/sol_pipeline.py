#!/usr/bin/env python3
"""
从洛谷题解页提取"公开、完整、可编译"的标程。
优化: 使用 ?orderBy=weight, 列表接口已内嵌每篇正文与点赞数,
       每题只需 1 次请求, 取权重最高且含完整程序(cpp/py)的题解。

用法:
  python3 scripts/sol_pipeline.py --pids 1002 1003
  python3 scripts/sol_pipeline.py --sample 20
  python3 scripts/sol_pipeline.py --all
  --ratio-only        只统计比例, 不落盘
  --max-check N       每题最多检查前 N 篇题解(默认 5)
"""
import os, re, json, sys, time, argparse, subprocess

ROOT = "/Users/hebicheng/workspace/OJ-New"
COOKIE = open(os.path.expanduser("~/.luogu_cookie")).read().strip()
REFDIR = os.path.join(ROOT, "problems/_refs")
PROBDIR = os.path.join(ROOT, "problems/testdata/luogu")
UA = "Mozilla/5.0"
os.makedirs(REFDIR, exist_ok=True)

def fetch(url, retries=3):
    for _ in range(retries):
        try:
            out = subprocess.run(
                ["curl","-sL","--max-time","20", url,
                 "-H","User-Agent: "+UA,
                 "-H","Referer: https://www.luogu.com.cn/",
                 "-H","Cookie: "+COOKIE,
                 "-H","X-Requested-With: XMLHttpRequest"],
                capture_output=True, text=True, timeout=25)
            if out.returncode == 0 and out.stdout.strip():
                return out.stdout
        except Exception:
            pass
        time.sleep(1)
    return ""

def load_obj(html):
    s = html.find('{"instance"')
    if s == -1:
        return None
    e = html.find("</script>", s)
    try:
        return json.loads(html[s:e])
    except Exception:
        return None

def get_solutions(pid):
    """返回 (total_count, [(lid, upvote, content), ...]) 按权重排序, 内嵌正文"""
    url = f"https://www.luogu.com.cn/problem/solution/P{pid}?orderBy=weight&_contentOnly=1"
    o = load_obj(fetch(url))
    if not o:
        return 0, []
    try:
        sols = o["data"]["solutions"]
    except Exception:
        return 0, []
    total = sols.get("count", 0)
    res = []
    for s in sols.get("result", []):
        res.append((s["lid"], s.get("upvote") or 0, s.get("content") or ""))
    return total, res

CODE_RE = re.compile(r"```(\w*)\n(.*?)```", re.S)

def is_complete(code):
    c = code.lower()
    return ("int main" in c) or ("def main" in c) or ("void main" in c)

def select_best(sols, max_check):
    """在权重排序的题解里, 找第一个含完整程序的代码块"""
    for lid, up, content in sols[:max_check]:
        codes = CODE_RE.findall(content or "")
        # 优先 cpp 完整程序, 其次 py, 其次任意完整程序
        ranked = []
        for lang, code in codes:
            lang = lang.lower()
            complete = is_complete(code)
            if not complete:
                continue
            cpp = lang in ("cpp","c++","c")
            py = lang in ("py","python")
            sc = (10 if cpp else 5 if py else 1)
            ranked.append((sc, lid, lang, code))
        if ranked:
            ranked.sort(reverse=True)
            return ranked[0][1], ranked[0][2], ranked[0][3]  # lid,lang,code
    # 没有完整程序: 退而求其次, 取最长且含 #include/def 的代码块
    for lid, up, content in sols[:max_check]:
        codes = CODE_RE.findall(content or "")
        for lang, code in codes:
            if ("#include" in code) or ("def " in code) or ("import " in code):
                return lid, lang.lower(), code
    return None

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pids", nargs="*")
    ap.add_argument("--sample", type=int)
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--ratio-only", action="store_true")
    ap.add_argument("--max-check", type=int, default=5)
    a = ap.parse_args()

    if a.pids:
        pids = a.pids
    elif a.all:
        pids = [d for d in sorted(os.listdir(PROBDIR)) if os.path.isdir(os.path.join(PROBDIR,d))]
    elif a.sample:
        allp = [d for d in sorted(os.listdir(PROBDIR)) if os.path.isdir(os.path.join(PROBDIR,d))]
        step = max(1, len(allp)//a.sample)
        pids = allp[::step][:a.sample]
    else:
        pids = ["1002"]

    print(f"# sampling {len(pids)} problems", file=sys.stderr)
    stats = {"total":0,"has_solution":0,"has_code":0,"saved":0}
    lang_count = {}
    details = []
    for pid in pids:
        stats["total"] += 1
        total, sols = get_solutions(pid)
        if not sols:
            details.append((pid, total, "no_solution"))
            time.sleep(0.3)
            continue
        stats["has_solution"] += 1
        sel = select_best(sols, a.max_check)
        if not sel:
            details.append((pid, total, "no_extractable_code"))
            time.sleep(0.3)
            continue
        lid, lang, code = sel
        stats["has_code"] += 1
        lang_count[lang] = lang_count.get(lang,0)+1
        details.append((pid, total, f"ok:{lang}:{lid}"))
        if not a.ratio_only:
            ext = "cpp" if lang in ("cpp","c++","c") else ("py" if lang in ("py","python") else "txt")
            sp = os.path.join(REFDIR, f"P{pid}.src.{ext}")
            open(sp,"w").write(code)
            json.dump({"lid":lid,"lang":lang,"path":sp},
                      open(os.path.join(REFDIR,f"P{pid}.meta.json"),"w"),
                      ensure_ascii=False, indent=2)
            stats["saved"] += 1
        time.sleep(0.4)

    print("=== STATS ===")
    print(json.dumps(stats, ensure_ascii=False, indent=2))
    print("langs:", lang_count)
    print("--- details ---")
    for d in details:
        print(d)

if __name__ == "__main__":
    main()
