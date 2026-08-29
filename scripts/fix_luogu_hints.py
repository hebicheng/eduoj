#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
修正洛谷题目的 hints（分级提示）字段。

背景（两个叠加的问题）：
  1. 结构层：后端 Problem.hints 是 [{title, body}] 列表（ProblemService PATCH 只接受
     List<Map>），而 luogu_all.json 的 hints 是纯字符串 —— import_luogu_problems.py
     把字符串直接塞进 PATCH，被服务端静默忽略，线上洛谷题的分级提示因此丢失/错误。
     （build_lanqiao_all.py 注释已明确该坑："luogu_all.json 的纯字符串 hints 后端不识别"）
  2. 内容层：gen_luogu.py 把洛谷 hint 切成 constraints + hints 时只认「数据范围/数据规模」
     字样；36 题写成「对于 xx% 的数据 / 对于全部测试点」式的数据范围整段留在了 hints 里，
     且 constraints 为空 —— 数据范围被当成"提示"展示。

修正目标：
  * hints = 真正的「说明/提示」正文（[{title:"提示", body:<markdown>}]）
  * 数据范围段落从 hints 移出，合并回 constraints（--no-constraints 可关闭）

数据来源：
  * 默认：本地 problems/luogu_all.json 的 hints/constraints 重组（离线、可复核）
  * --recrawl：重新抓取洛谷 content.hint 原文再切分（更准，走 gen_luogu 的抓取与缓存，
    缓存重建在 problems/_raw/luogu_<PID>.json；洛谷有 WAF，默认 delay 1s）

题号 -> problemId 映射：.workbuddy/luogu_import_state_prod.json（208 题），
  problemId 失效时按标题兜底搜索。

用法：
  # 1) 本地统计（无需 token）
  python3 scripts/fix_luogu_hints.py --stats

  # 2) 生成/复核修正文件 problems/luogu_hints_fix.json（无需 token）
  python3 scripts/fix_luogu_hints.py --build [--pids 1002 1010] [--recrawl]

  # 3) 线上诊断（默认 dry-run：只对比线上 hints 与本地修正值，不写入）
  OJ_TOKEN=<JWT> python3 scripts/fix_luogu_hints.py --base-url https://oj.sicnu.ac.cn

  # 4) 实际回写（PATCH hints [+constraints]，先备份线上原值）
  OJ_TOKEN=<JWT> python3 scripts/fix_luogu_hints.py --base-url ... --apply [--pids ...]

安全措施：
  * 回写前把每题线上原值（hints/constraints）备份到 .workbuddy/luogu_hints_fix_backup.json
  * state 幂等：.workbuddy/luogu_hints_fix_state.json，重跑自动跳过已处理题
  * PATCH 前校验线上标题与本地一致；不一致则按标题搜索兜底定位
  * --no-constraints 时：只写 hints；若修正后 hints 为空而线上 hints 非空（纯数据范围题），
    为避免"清空提示又无处安放数据范围"，此类题会被跳过并计入报告
"""
import argparse
import json
import os
import re
import sys
import time
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
if str(ROOT / "scripts") not in sys.path:
    sys.path.insert(0, str(ROOT / "scripts"))

ALL_JSON = ROOT / "problems" / "luogu_all.json"
IMPORT_STATE = ROOT / ".workbuddy" / "luogu_import_state_prod.json"
FIX_JSON = ROOT / "problems" / "luogu_hints_fix.json"
FIX_STATE = ROOT / ".workbuddy" / "luogu_hints_fix_state.json"
BACKUP_JSON = ROOT / ".workbuddy" / "luogu_hints_fix_backup.json"
REQUEST_TIMEOUT = 60

HINT_TITLE = "提示"

# ── 数据范围段落识别 ──────────────────────────────────────────────────────────
# 关键词式：「数据范围/数据规模(及|与)约定」「【数据范围】」
KW_RE = re.compile(r"数据(范围|规模)(及|与)?(约定)?")
# 句式：「对于(全部|所有)?(的)?(测试点|测试数据|数据)」「…的数据，」「100%」
FOR_RE = re.compile(r"对于\s*(全部|所有)?(的)?\s*(测试点|测试数据|数据)")
DATA_PCT_RE = re.compile(r"的数据\s*[，,。]|100\s*\\?%\s*的|\\%\s*的")
LEQ_RE = re.compile(r"\\le(q)?\b|≤|\\le q")
# 「保证 + 数字/不等式」视为数据约定
ASSURE_RE = re.compile(r"^保证\b")
# 「N% 的数据 / N% 数据满足」（含 LaTeX 夹层：对于 $100\%$ 数据，满足 …）
PCT_DATA_RE = re.compile(r"\d\s*\\?%\s*\$*\s*的?\s*数据")
# 「对于(不同的)?测试点/测试数据，…约定/保证 …」规模表头
FOR_TEST_RE = re.compile(r"对于.{0,8}?(测试点|测试数据)")
# 洛谷的数据更新记录行（如 "- 2024-11-18 数据中加入了样例…"），随范围段一起移走
UPD_RE = re.compile(r"^[-*]?\s*\d{4}-\d{2}-\d{2}")


def para_is_range(para: str) -> bool:
    """单个段落是否属于数据范围/数据约定。"""
    s = para.strip()
    if not s:
        return False
    s = re.sub(r"^[-*]\s+", "", s)  # 去列表符号，便于匹配
    if KW_RE.search(s):
        return True
    if FOR_RE.match(s) and (DATA_PCT_RE.search(s) or LEQ_RE.search(s)):
        return True
    if PCT_DATA_RE.search(s):
        return True
    if FOR_TEST_RE.search(s):
        return True
    if re.search(r"的数据\s*[，,。]", s):
        return True
    if ASSURE_RE.match(s) and (LEQ_RE.search(s) or re.search(r"\d", s)):
        return True
    if UPD_RE.match(s):
        return True
    return False


def split_hint_md(hints_md: str):
    """把 hints 字符串按空行分段，切成 (真提示md, 数据范围md)。两者都可能为空串。"""
    paras = [p.strip() for p in re.split(r"\n\s*\n", hints_md or "") if p.strip()]
    # 无空行时退化为按行切（_clean 产物可能是单换行连接）
    if len(paras) <= 1 and "\n" in (hints_md or ""):
        paras = [ln.strip() for ln in (hints_md or "").splitlines() if ln.strip()]
    rng = [p for p in paras if para_is_range(p)]
    real = [p for p in paras if not para_is_range(p)]
    return "\n\n".join(real), "\n\n".join(rng)


def _norm_ws(s: str) -> str:
    return re.sub(r"\s+", "", s or "")


def merge_constraints(cur_cons: str, add_md: str) -> str:
    """把新切出的数据范围段落并入 constraints；已被包含的段不重复追加。"""
    add_md = (add_md or "").strip()
    if not add_md:
        return (cur_cons or "").strip()
    cur = (cur_cons or "").strip()
    if not cur:
        return add_md
    if _norm_ws(add_md) in _norm_ws(cur):
        return cur
    return cur + "\n\n" + add_md


def correct_item(item: dict):
    """对单个 luogu_all.json 条目计算修正值。
    返回 dict(title, old_hints, old_constraints, new_hints(list[{title,body}]),
              new_constraints, moved_to_constraints, note)；无变化时 changed=False。"""
    old_h = (item.get("hints") or "").strip()
    old_c = (item.get("constraints") or "").strip()
    real, rng = split_hint_md(old_h)
    new_cons = merge_constraints(old_c, rng) if rng else old_c
    new_hints = [{"title": HINT_TITLE, "body": real}] if real else []
    # 是否需要动线上：hints 非空（本地有真提示要写入），或范围段要挪进 constraints
    changed = bool(new_hints) or (bool(rng) and _norm_ws(new_cons) != _norm_ws(old_c))
    note = ""
    if not real and old_h:
        note = "hints 全部为数据范围 → 清空 hints" + (
            "，范围并入 constraints" if rng else "（constraints 已含，范围段将被丢弃）")
    return {
        "originId": item.get("originId"),
        "title": item.get("title"),
        "old_hints": old_h,
        "old_constraints": old_c,
        "new_hints": new_hints,
        "new_constraints": new_cons,
        "moved_to_constraints": bool(rng),
        "note": note,
        "changed": changed,
    }


# ── 洛谷重爬（--recrawl）────────────────────────────────────────────────────
RAW_DIR = ROOT / "problems" / "_raw"


def recrawl_hint(pid_num: str) -> str:
    """重新抓取洛谷 content.hint 原文（带本地缓存）。失败返回空串。"""
    try:
        from gen_luogu import RAW_DIR as _GRAW, _get, _session, fetch_raw  # noqa: E402
    except Exception as e:
        print(f"  [recrawl] 无法复用 gen_luogu 抓取逻辑: {e}", file=sys.stderr)
        return ""
    pid = f"P{pid_num}"
    rpath = Path(_GRAW) / f"luogu_{pid}.json"
    if rpath.exists():
        try:
            return (json.loads(rpath.read_text(encoding="utf-8"))
                    .get("content", {}).get("hint") or "").strip()
        except Exception:
            pass
    try:
        op = _session()
        _get(op, "https://www.luogu.com.cn/", referer=None)
        raw = fetch_raw(op, pid)
        rpath.parent.mkdir(parents=True, exist_ok=True)
        rpath.write_text(json.dumps(raw, ensure_ascii=False, indent=2), encoding="utf-8")
        return (raw.get("content", {}).get("hint") or "").strip()
    except Exception as e:
        print(f"  [recrawl] {pid} 抓取失败: {e}", file=sys.stderr)
        return ""


def correct_item_recrawl(item: dict, pid_num: str):
    """用洛谷原文 hint 重新切分（比本地重组更准：原文含被 _clean 剔掉的行）。"""
    hint = recrawl_hint(pid_num)
    if not hint:
        return None
    # 原文切分：优先按「数据范围」关键词切段，否则按段落识别
    m = KW_RE.search(hint)
    if m:
        i = m.start()
        if i > 0 and hint[i - 1] in ("【", "["):
            i -= 1
        real, rng = hint[:i].strip(), hint[i:].strip()
        # 真提示里可能仍混有「对于 xx% 的数据」句式段，再过一遍段落识别
        r2, g2 = split_hint_md(real)
        real, rng = (r2, (g2 + "\n\n" + rng).strip()) if g2 else (real, rng)
    else:
        real, rng = split_hint_md(hint)
    old_c = (item.get("constraints") or "").strip()
    new_cons = merge_constraints(old_c, rng) if rng else old_c
    return {
        "originId": item.get("originId"),
        "title": item.get("title"),
        "old_hints": (item.get("hints") or "").strip(),
        "old_constraints": old_c,
        "new_hints": [{"title": HINT_TITLE, "body": real}] if real else [],
        "new_constraints": new_cons,
        "moved_to_constraints": bool(rng),
        "note": "recrawl" if real else "recrawl（提示为空，范围为数据段）",
        "changed": True,
    }


# ── 本地阶段：统计 / 生成修正文件 ────────────────────────────────────────────
def load_items():
    arr = json.loads(ALL_JSON.read_text(encoding="utf-8"))
    return {str(it["originId"]).lstrip("P"): it for it in arr}


def build_fix(pids=None, recrawl=False):
    items = load_items()
    out = {}
    for num, item in sorted(items.items(), key=lambda x: int(x[0])):
        if pids and num not in pids:
            continue
        fix = correct_item_recrawl(item, num) if recrawl else correct_item(item)
        if fix is None:
            continue
        out[num] = fix
    return out


def print_stats(fix_map, import_state):
    cats = {"pure_range": [], "mixed": [], "real_hint": [], "empty": []}
    for num, item in load_items().items():
        h = (item.get("hints") or "").strip()
        if not h:
            cats["empty"].append(num)
            continue
        real, rng = split_hint_md(h)
        if rng and not real:
            cats["pure_range"].append(num)
        elif rng:
            cats["mixed"].append(num)
        else:
            cats["real_hint"].append(num)
    imp = lambda lst: [n for n in lst if n in import_state]
    print(f"luogu_all.json 共 {len(load_items())} 题；已导入（state）{len(import_state)} 题")
    print()
    print("hints 内容分类（本地判定）：")
    for key, label in (("pure_range", "纯数据范围（误当提示，应清空并入约束）"),
                       ("mixed", "混合（数据范围 + 真提示，需切分）"),
                       ("real_hint", "真提示（仅需改写为 [{title,body}] 结构）"),
                       ("empty", "无 hints（无需处理）")):
        print(f"  {label}: {len(cats[key])}（已导入 {len(imp(cats[key]))}）")
    todo = [n for n in (cats["pure_range"] + cats["mixed"] + cats["real_hint"]) if n in import_state]
    print(f"  ⇒ 待修正（已导入且有 hints）: {len(todo)} 题")
    if FIX_JSON.exists():
        print(f"修正文件已存在: {FIX_JSON}（{len(json.loads(FIX_JSON.read_text(encoding='utf-8')))} 题）")


# ── 线上阶段：诊断 / 回写 ────────────────────────────────────────────────────
def norm_token(t):
    t = (t or "").strip()
    return t[7:].strip() if t.lower().startswith("bearer ") else t


def _check(resp: requests.Response):
    if resp.status_code == 401:
        raise RuntimeError("401 Unauthorized：token 无效或已过期")
    if resp.status_code >= 400:
        raise RuntimeError(f"HTTP {resp.status_code} {resp.url}\n{resp.text[:1000]}")
    body = resp.json()
    return body.get("data") if isinstance(body, dict) and "data" in body else body


def _request(s, method, url, *, retries=3, **kw):
    last = None
    for attempt in range(retries):
        try:
            r = s.request(method, url, timeout=REQUEST_TIMEOUT, **kw)
            if r.status_code < 500:
                return _check(r)
            last = f"HTTP {r.status_code} {r.text[:200]}"
        except requests.RequestException as e:
            last = repr(e)
        if attempt < retries - 1:
            time.sleep(2 + attempt * 2)
    raise RuntimeError(f"重试失败 {method} {url}: {last}")


def locate_problem(s, token, base, num, fix, import_state):
    """定位线上题目：优先 import state 的 problemId，标题不符则按标题搜索兜底。"""
    entry = import_state.get(num) or {}
    pid = entry.get("problemId")
    cur = None
    if pid:
        try:
            r = s.get(f"{base}/api/problems/{pid}",
                      headers={"Authorization": f"Bearer {token}"}, timeout=REQUEST_TIMEOUT)
            cur = _check(r) if r.status_code == 200 else None
        except Exception:
            cur = None
    if cur is not None and cur.get("title") == fix["title"]:
        return str(cur["id"]), cur
    hits = _request(s, "get", f"{base}/api/problems",
                    headers={"Authorization": f"Bearer {token}"},
                    params={"owner": "all", "search": fix["title"], "pageSize": "20"})
    items = hits.get("items") if isinstance(hits, dict) else hits
    exact = [h for h in (items or []) if h.get("title") == fix["title"] and h.get("source") == "Luogu"]
    if len(exact) != 1:
        raise RuntimeError(f"无法唯一定位题目（候选 {len(exact)} 个）")
    return str(exact[0]["id"]), exact[0]


def db_hints_summary(cur) -> str:
    h = cur.get("hints")
    if not h:
        return "空"
    if isinstance(h, str):
        return f"字符串(异常结构, {len(h)}字)"
    if isinstance(h, list):
        return f"list[{len(h)}]: " + " | ".join(
            (x.get("body") or "")[:40].replace("\n", " ") for x in h if isinstance(x, dict))
    return str(type(h))


def run_remote(args, fix_map, import_state):
    base = args.base_url.rstrip("/")
    token = norm_token(args.token)
    if not token:
        sys.exit("缺少 --token / OJ_TOKEN")
    s = requests.Session()
    s.headers.update({"User-Agent": "python-oj-hints-fix/1.0"})

    state = {}
    if FIX_STATE.exists() and not args.force:
        state = json.loads(FIX_STATE.read_text(encoding="utf-8"))
    backup = {}
    if BACKUP_JSON.exists():
        backup = json.loads(BACKUP_JSON.read_text(encoding="utf-8"))

    print(f"目标服务: {base}")
    print(f"待处理: {len(fix_map)} 题   apply={args.apply}   "
          f"constraints 回写={'开' if args.constraints else '关'}   "
          f"recrawl={'开' if args.recrawl else '关'}   delay={args.delay}s")
    print("-" * 70)

    stats = {"match": 0, "patched": 0, "skipped_state": 0, "dryrun": 0,
             "skipped_guard": 0, "fail": 0}
    report = []
    for idx, (num, fix) in enumerate(sorted(fix_map.items(), key=lambda x: int(x[0])), 1):
        try:
            if not args.force and num in state:
                stats["skipped_state"] += 1
                continue
            # 未导入的题（如标题含「疑似错题」被排除的 5 题）直接跳过，不算失败
            if num not in import_state:
                stats["skipped_notimported"] = stats.get("skipped_notimported", 0) + 1
                print(f"[{idx}/{len(fix_map)}] {num} {fix['title'][:30]} -> 未导入，跳过")
                continue
            problem_id, cur = locate_problem(s, token, base, num, fix, import_state)
            cur_hints = cur.get("hints") or []
            cur_cons = (cur.get("constraints") or "").strip()
            local_hints = fix["new_hints"]
            local_cons = fix["new_constraints"]
            hints_same = _norm_ws(json.dumps(cur_hints, ensure_ascii=False, sort_keys=True)) == _norm_ws(
                json.dumps(local_hints, ensure_ascii=False, sort_keys=True))
            cons_same = (not fix["moved_to_constraints"]) or _norm_ws(cur_cons) == _norm_ws(local_cons)

            print(f"[{idx}/{len(fix_map)}] {num} {fix['title'][:30]} -> {problem_id}")
            print(f"    线上 hints: {db_hints_summary(cur)}")

            if hints_same and (cons_same or not fix["moved_to_constraints"]):
                stats["match"] += 1
                print("    已一致，跳过")
                state[num] = {"problemId": problem_id, "action": "match"}
                continue
            if not args.apply:
                stats["dryrun"] += 1
                print("    [dry-run] 将 PATCH hints"
                      + (" +constraints" if fix["moved_to_constraints"] and not cons_same else ""))
                report.append({"num": num, "problemId": problem_id, "action": "patch-dry"})
                continue

            # 守卫：--no-constraints 时，纯数据范围题（修正后 hints 为空但线上有值）不能只清空
            if not local_hints and cur_hints and not args.constraints:
                stats["skipped_guard"] += 1
                print("    !! 修正后 hints 为空且需移动数据范围，但 constraints 回写已关闭 → 跳过")
                report.append({"num": num, "problemId": problem_id, "action": "guard-skip"})
                continue

            payload = {"hints": local_hints}
            if args.constraints and not cons_same:
                payload["constraints"] = local_cons
            # 备份线上原值
            backup[problem_id] = {"num": num, "title": fix["title"],
                                  "hints": cur_hints, "constraints": cur.get("constraints")}
            _request(s, "patch", f"{base}/api/problems/{problem_id}",
                     headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
                     json=payload)
            stats["patched"] += 1
            state[num] = {"problemId": problem_id,
                          "patched": sorted(payload.keys()),
                          "hintsCount": len(local_hints)}
            print(f"    已 PATCH: hints({len(local_hints)} 条)"
                  + (" +constraints" if "constraints" in payload else ""))
            report.append({"num": num, "problemId": problem_id, "action": "patched",
                           "patched": sorted(payload.keys())})
        except Exception as e:
            stats["fail"] += 1
            print(f"    !! 失败: {e}", flush=True)
            report.append({"num": num, "error": str(e)[:300]})
            time.sleep(args.delay)
            continue
        time.sleep(args.delay)

    # 落盘 state / backup / report
    FIX_STATE.parent.mkdir(parents=True, exist_ok=True)
    FIX_STATE.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
    BACKUP_JSON.write_text(json.dumps(backup, ensure_ascii=False, indent=2), encoding="utf-8")
    rep_path = ROOT / ".workbuddy" / "luogu_hints_fix_report.json"
    rep_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")

    print("-" * 70)
    print(f"完成：一致 {stats['match']}，回写 {stats['patched']}，"
          f"dry-run 待写 {stats['dryrun']}，守卫跳过 {stats['skipped_guard']}，"
          f"已处理跳过 {stats['skipped_state']}，"
          f"未导入跳过 {stats.get('skipped_notimported', 0)}，失败 {stats['fail']}")
    print(f"备份: {BACKUP_JSON}（{len(backup)} 题）  报告: {rep_path}")
    if args.apply and stats["fail"]:
        sys.exit(1)


def main():
    ap = argparse.ArgumentParser(description="修正洛谷题目 hints 字段（本地生成 + 线上回写）")
    ap.add_argument("--build", action="store_true", help="生成本地修正文件 problems/luogu_hints_fix.json")
    ap.add_argument("--recrawl", action="store_true",
                    help="重新抓取洛谷 hint 原文再切分（更准；默认用本地 luogu_all.json 重组）")
    ap.add_argument("--base-url", default=os.environ.get("OJ_BASE_URL", ""))
    ap.add_argument("--token", default=os.environ.get("OJ_TOKEN", ""))
    ap.add_argument("--pids", nargs="*", default=None, help="只处理指定题号（如 1002 或 P1002）")
    ap.add_argument("--apply", action="store_true", help="实际 PATCH（默认只诊断/dry-run）")
    ap.add_argument("--constraints", dest="constraints", action="store_true", default=True,
                    help="同时把误入 hints 的数据范围写回 constraints（默认开）")
    ap.add_argument("--no-constraints", dest="constraints", action="store_false",
                    help="不动 constraints（此时纯数据范围题会被守卫跳过）")
    ap.add_argument("--force", action="store_true", help="忽略 state 幂等记录强制重跑")
    ap.add_argument("--delay", type=float, default=1.0)
    args = ap.parse_args()

    pids = None
    if args.pids:
        pids = {str(x).lstrip("P") for x in args.pids}

    import_state = {}
    if IMPORT_STATE.exists():
        import_state = json.loads(IMPORT_STATE.read_text(encoding="utf-8"))

    # ── 本地阶段：无 base-url 时只做统计/生成，不联网 ──
    if not args.base_url:
        fix_map = None
        if args.build or args.recrawl or args.pids:
            # 全量构建写 problems/luogu_hints_fix.json（供线上阶段复用）；
            # 带 --pids 的局部构建只写临时文件，避免覆盖全量文件
            out_path = FIX_JSON if not pids else (
                ROOT / ".workbuddy" / "luogu_hints_fix_partial.json")
            fix_map = build_fix(pids, recrawl=args.recrawl)
            out_path.parent.mkdir(parents=True, exist_ok=True)
            out_path.write_text(json.dumps(fix_map, ensure_ascii=False, indent=2),
                                encoding="utf-8")
            print(f"已生成修正文件: {out_path}（{len(fix_map)} 题）")
        print_stats(fix_map, import_state)
        return

    # ── 线上阶段：优先用已生成的全量修正文件，否则现算 ──
    if FIX_JSON.exists() and not (pids or args.recrawl):
        fix_map = json.loads(FIX_JSON.read_text(encoding="utf-8"))
    else:
        fix_map = build_fix(pids, recrawl=args.recrawl)
    run_remote(args, fix_map, import_state)


if __name__ == "__main__":
    main()
