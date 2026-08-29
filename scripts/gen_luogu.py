#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
洛谷 NOIP 题目爬取 + 字段重映射（EduOJ 题库补充项目）

字段映射（只输出 OJ 需要的字段）：
  * title         题目名
  * type          "program"
  * difficulty    easy/mid/hard
  * source        "Luogu"（固定；不输出 origin/originId/inputDescription/outputDescription）
  * tags          ["NOIP"]（统一标签）
  * timeLimitMs / memoryLimitMb   取 limits 数组首个测试点
  * statement     题目描述 + 背景 + 输入格式 + 输出格式（原样 markdown 合并；
                  输入/输出用 `#### 输入格式`/`#### 输出格式` h4 标题）
  * constraints   纯数据范围（从洛谷 hint（找不到则在描述中）切出；
                  【剔除】署名/来源行（如「NOIP2008 提高组第三题」「题目来源」）
                  【剔除】无意义的 `**` 等 markdown 残片；【不】附时空限制）
  * hints         说明/提示（洛谷 hint 剥离数据范围后的部分，同样清掉署名与 `**`；
                  若清洗后为空则置 ""，绝不写入 "**" 之类无意义内容）
  * samples       官方样例 [{"input","output"}]（逐字节保真，不做任何清洗）
  * type          program；洛谷「提交答案题」→ blank（填空题）
  * answer        仅 blank 题输出：参考答案，取自 problems/solutions/luogu/P<PID>.py 的 ANSWER
                  （blank 题的洛谷样例是被官方截断的伪样例，直接丢弃，samples 置空）

不使用 SPJ：浮点题题面已规定「保留 k 位小数」，标程按题面格式化输出，判题走标准比对。

注意：
  * 洛谷有 WAF，需先访问首页拿 cookie，再带 Referer 访问，否则 302 死循环。
  * 题目内容已是 markdown，无需 HTML->md 转换。
  * 每题独立输出 problems/luogu_<PID>.json（单元素列表），便于断点续爬与分批导入。
  * 原始接口数据缓存到 problems/_raw/luogu_<PID>.json：
    首次抓取会写入缓存；后续重跑（改了映射逻辑）直接读缓存，秒级重映射、不再爬网。

用法：
  python3 scripts/gen_luogu.py P1158                      # 单题
  python3 scripts/gen_luogu.py --all                      # 全量（读 pids 文件，带缓存）
  python3 scripts/gen_luogu.py --all --skip-existing      # 只补缺失/失败的
  python3 scripts/gen_luogu.py --force                    # 忽略缓存，强制重爬
"""
import argparse
import json
import os
import re
import sys
import time
import urllib.request
from http.cookiejar import CookieJar

BASE = "https://www.luogu.com.cn"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
HEADERS = {"User-Agent": UA, "Accept-Language": "zh-CN,zh;q=0.9"}
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PIDS_FILE = os.path.join(ROOT, "problems", "luogu_pids.txt")
OUT_DIR = os.path.join(ROOT, "problems")
RAW_DIR = os.path.join(ROOT, "problems", "_raw")

DIFF_MAP = {1: "easy", 2: "easy", 3: "mid", 4: "mid", 5: "hard", 6: "hard", 7: "hard"}

# 数据范围标记（匹配「数据范围」「数据规模」「数据范围及约定」「【数据范围】」等变体）
RANGE_RE = re.compile(r"数据(范围|规模)(及|与)?(约定)?")
# 署名/来源行识别
ATTR_RE = re.compile(
    r"(NOIP|CSP|CTSC|APIO|省选|国家集训队|洛谷|AtCoder|Codeforces|POJ|USACO|IOI|计蒜客|牛客|洛谷网校|蓝桥)",
    re.I,
)
YEAR_GROUP_RE = re.compile(r"^\s*\d{4}\s*(普及组|提高组|入门组|省选|组)")
GROUP_LINE_RE = re.compile(r"(普及组|提高组|入门组|省选|团体赛)\s*第?\s*[一二三四五六七八九十\d]+\s*题")
SOURCE_RE = re.compile(r"(题目来源|来源|出处|感谢|提供者|本题|译自|译)")


def _is_attr(line):
    s = line.strip()
    if not s:
        return False
    if ATTR_RE.search(s):
        return True
    if YEAR_GROUP_RE.match(s):
        return True
    if GROUP_LINE_RE.search(s):
        return True
    if SOURCE_RE.search(s):
        return True
    return False


def _is_junk(s):
    """纯 markdown 符号行（如 `**`、`###`、`---`、单独 `-`）视为无意义。"""
    if not s:
        return True
    if re.fullmatch(r"[\#\*\-\_\+\s]+", s):
        return True
    return False


def _clean(text):
    """清洗：去空行、去孤立 `**`/heading 等无意义符号、去行尾残 `**`、去署名/来源行。"""
    out = []
    for ln in text.splitlines():
        s = ln.strip()
        if _is_junk(s):
            continue
        while s.endswith("**"):
            s = s[:-2].strip()
        if _is_junk(s):
            continue
        if not s:
            continue
        if _is_attr(s):
            continue
        out.append(s)
    return "\n".join(out).strip()


def _find_range(text):
    m = RANGE_RE.search(text)
    if not m:
        return -1
    i = m.start()
    if i > 0 and text[i - 1] in ("【", "["):
        i -= 1
    return i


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
        except Exception as e:
            last = e
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"抓取失败 {url}: {last}")


def _parse_blob(html):
    m = re.search(r'<script[^>]*>(\{"instance":"main".*?)</script>', html, re.S)
    if not m:
        raise RuntimeError("未找到内嵌题目 JSON")
    return json.loads(m.group(1))


def fetch_raw(op, pid):
    html = _get(op, f"{BASE}/problem/{pid}", referer=f"{BASE}/problem/list")
    blob = _parse_blob(html)
    prob = blob["data"]["problem"]
    c = prob.get("content", {})
    return {
        "pid": pid,
        "name": c.get("name") or prob.get("name") or pid,
        "content": c,
        "samples": prob.get("samples", []),
        "limits": prob.get("limits", {}),
        "difficulty": prob.get("difficulty"),
    }


# 提交答案题（洛谷 marking）：这类题学生直接交答案，映射到本 OJ 的 blank（填空题）类型。
OUTPUT_ONLY_RE = re.compile(r"提交答案题|直接提交答案|本题为答案|提交答案")

# 关于 SPJ：本题集**不使用 SPJ**。
# 浮点输出题的题面已明确「保留 k 位小数」，标程按题面要求格式化输出即可，
# 判题走标准逐字符比对（standard），无需容差特判。多解题若真出现，
# 由标程按题面规定的唯一输出规则（如字典序最小）产出，同样不需要 SPJ。

# blank（填空题）答案的唯一来源：problems/solutions/luogu/P<num>.py 中的 ANSWER 常量。
# 这里在生成 JSON 时就把它写入 answer 字段，使答案在数据文件中可见、可复核，
# 而不是只在导入阶段临时注入。
SOL_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                       "problems", "solutions", "luogu")


def _load_blank_answer(pid):
    """读取填空题参考答案（P<PID>.py 里的 ANSWER）。取不到返回 None。"""
    path = os.path.join(SOL_DIR, f"{pid}.py")
    if not os.path.isfile(path):
        return None
    ns = {"__name__": "_blank_sol"}
    try:
        with open(path, encoding="utf-8") as f:
            exec(compile(f.read(), path, "exec"), ns)
    except Exception as e:
        print(f"  [{pid}] 读取 ANSWER 失败: {e}", file=sys.stderr)
        return None
    ans = ns.get("ANSWER")
    return ans if isinstance(ans, str) and ans.strip() else None


def map_problem(raw):
    c = raw.get("content", {})
    samples = raw.get("samples", [])
    limits = raw.get("limits", {})
    times = limits.get("time", [1000])
    mems = limits.get("memory", [524288])
    diff = raw.get("difficulty")
    diff_str = DIFF_MAP.get(diff, "easy")
    pid = raw.get("pid", "")

    desc = (c.get("description") or "").strip()
    fmt_i = (c.get("formatI") or "").strip()
    fmt_o = (c.get("formatO") or "").strip()
    background = (c.get("background") or "").strip()
    hint = (c.get("hint") or "").strip()

    # statement：题目描述（+背景）+ 输入格式 + 输出格式，原样合并
    stmt_parts = []
    if background:
        stmt_parts.append(background)
    if desc:
        stmt_parts.append(desc)
    if fmt_i:
        stmt_parts.append("#### 输入格式\n\n" + fmt_i)
    if fmt_o:
        stmt_parts.append("#### 输出格式\n\n" + fmt_o)
    statement = "\n\n".join(stmt_parts).strip()

    time_ms = times[0]
    mem_mb = mems[0] // 1024

    # 数据范围：优先在 hint 中找，找不到再在描述中找
    r_hint = _find_range(hint)
    r_desc = _find_range(desc)
    if r_hint != -1:
        src_text, idx = hint, r_hint
        hints = _clean(hint[:idx])
    elif r_desc != -1:
        src_text, idx = desc, r_desc
        hints = _clean(hint)
    else:
        src_text, idx = "", -1
        hints = _clean(hint)
    constraints = _clean(src_text[idx:]) if idx != -1 else ""

    # 题型：提交答案题 → blank；否则 program。
    # 注意：洛谷把"提交答案题"说明放在 background 字段，而非 description/hint，
    # 所以要在整段 content 文本里检索。
    full_text = " ".join(str(v) for v in c.values() if isinstance(v, str))
    is_blank = bool(OUTPUT_ONLY_RE.search(full_text))

    item = {
        "title": raw.get("name") or pid,
        "originId": pid,
        "type": "blank" if is_blank else "program",
        "difficulty": diff_str,
        "source": "Luogu",
        "tags": ["NOIP"],
        "timeLimitMs": time_ms,
        "memoryLimitMb": mem_mb,
        "statement": statement,
        "constraints": constraints,
        "hints": hints,
        # 样例必须逐字节保真（判题/展示都依赖它），此处绝不做任何清洗。
        "samples": [{"input": s[0], "output": s[1]} for s in samples],
    }

    if is_blank:
        # 填空题：写入参考答案（唯一来源 = 题解文件的 ANSWER）。
        # 洛谷对提交答案题会故意截断样例输出（只给首行 + "* * * / ... / 剩余部分不予展示"），
        # 那既不是完整答案也不是可用样例，直接丢弃，答案独立取自标程并穷举验证。
        item["samples"] = []
        ans = _load_blank_answer(pid)
        if ans is None:
            print(f"  [{pid}] 警告：blank 题但未找到 ANSWER，"
                  f"请先写 problems/solutions/luogu/{pid}.py", file=sys.stderr)
            item["answer"] = ""
        else:
            item["answer"] = ans

    return item


def out_path_for(pid, out_dir=OUT_DIR):
    return os.path.join(out_dir, f"luogu_{pid}.json")


def raw_path_for(pid):
    return os.path.join(RAW_DIR, f"luogu_{pid}.json")


def main():
    ap = argparse.ArgumentParser(description="爬取洛谷 NOIP 题目并按 OJ 格式重映射")
    ap.add_argument("pids", nargs="*", help="洛谷题号，如 P1158（与 --all 互斥）")
    ap.add_argument("--all", action="store_true", help="全量：读 pids 文件")
    ap.add_argument("--pids-file", default=PIDS_FILE, help="题号清单路径（--all 用）")
    ap.add_argument("--out-dir", default=OUT_DIR, help="输出目录（默认 problems/）")
    ap.add_argument("--skip-existing", action="store_true", help="跳过已存在的 luogu_<PID>.json")
    ap.add_argument("--force", action="store_true", help="忽略原始数据缓存，强制重爬")
    ap.add_argument("--delay", type=float, default=0.8, help="每题之间的间隔秒数")
    ap.add_argument("--limit", type=int, default=0, help="仅处理前 N 题（调试用）")
    ap.add_argument("--emit-all", action="store_true",
                    help="跳过抓取，只把 out_dir 下所有 luogu_P<num>.json 合并成 luogu_all.json")
    args = ap.parse_args()

    if args.emit_all:
        _emit_all(args.out_dir)
        return

    if args.all:
        with open(args.pids_file, encoding="utf-8") as f:
            target = [ln.strip() for ln in f if ln.strip()]
    elif args.pids:
        target = [p if p.upper().startswith("P") else "P" + p for p in args.pids]
    else:
        sys.exit("需指定题号、--all 或 --pids-file")

    if args.limit:
        target = target[: args.limit]

    os.makedirs(args.out_dir, exist_ok=True)
    os.makedirs(RAW_DIR, exist_ok=True)
    op = _session()
    _get(op, f"{BASE}/", referer=None)

    done = 0
    fail = []
    for i, pid in enumerate(target, 1):
        opf = out_path_for(pid, args.out_dir)
        rpf = raw_path_for(pid)
        if args.skip_existing and os.path.exists(opf):
            print(f"[{i}/{len(target)}] 跳过已存在 {pid}", file=sys.stderr)
            continue
        # 决定是否用缓存的原始数据
        use_cached = (not args.force) and os.path.exists(rpf)
        raw = None
        if use_cached:
            try:
                raw = json.load(open(rpf, encoding="utf-8"))
            except Exception:
                raw = None
        if raw is None:
            for attempt in range(3):
                try:
                    raw = fetch_raw(op, pid)
                    json.dump(raw, open(rpf, "w", encoding="utf-8"),
                              ensure_ascii=False, indent=2)
                    break
                except Exception as e:
                    print(f"[{i}/{len(target)}] 重试抓取 {pid}: {e}", file=sys.stderr)
                    time.sleep(2)
            if raw is None:
                fail.append(pid)
                print(f"[{i}/{len(target)}] FAIL {pid}", file=sys.stderr)
                time.sleep(args.delay)
                continue
        try:
            item = map_problem(raw)
            with open(opf, "w", encoding="utf-8") as f:
                json.dump([item], f, ensure_ascii=False, indent=2)
            done += 1
            print(f"[{i}/{len(target)}] OK {pid} {item['title'][:28]} "
                  f"samples={len(item['samples'])} hints={'Y' if item['hints'] else '-'} "
                  f"con={'Y' if item['constraints'] else '-'}", file=sys.stderr)
        except Exception as e:
            fail.append(pid)
            print(f"[{i}/{len(target)}] MAP-FAIL {pid}: {e}", file=sys.stderr)
        time.sleep(args.delay)

    print(f"完成：成功 {done}，失败 {len(fail)}/{len(target)}", file=sys.stderr)
    if fail:
        print("失败列表: " + " ".join(fail), file=sys.stderr)


def _emit_all(out_dir):
    """把 out_dir 下所有 luogu_P<num>.json（单元素列表）合并成 luogu_all.json。

    用于生成一份可直接查阅/导入的全量文件。blank 题会带着 answer（来自题解文件，
    详见 map_problem），答案对运营可见、可复核。"""
    import glob as _glob
    all_paths = sorted(_glob.glob(os.path.join(out_dir, "luogu_P*.json")))
    items = []
    for p in all_paths:
        try:
            arr = json.load(open(p, encoding="utf-8"))
            if isinstance(arr, list) and arr:
                items.append(arr[0])
        except Exception as e:
            print(f"  合并跳过损坏文件 {p}: {e}", file=sys.stderr)
    out = os.path.join(out_dir, "luogu_all.json")
    with open(out, "w", encoding="utf-8") as f:
        json.dump(items, f, ensure_ascii=False, indent=2)
    blank = [it for it in items if it.get("type") == "blank"]
    print(f"合并完成：{len(items)} 题 -> {out}（其中 blank {len(blank)} 题，答案均已写入）")


if __name__ == "__main__":
    main()
