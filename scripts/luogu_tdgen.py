#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
洛谷测试数据生成器（数据准备阶段，不导入）。

对每题：
  1. 读取 problems/luogu_P<pid>.json：官方样例 + 数据范围 + 时空限制。
  2. 调用 problems/gen/luogu/P<pid>.py 的 cases(rng) 获取结构化的输入用例，
     覆盖：官方样例 / 最小边界 / 小范围 / 中范围 / 最大范围 / 极端退化 / 性能最坏情形。
  3. 编译 problems/_refs/P<pid>.src.{cpp,txt,c}（统一按 C++ 编译）为标程，
     对每个用例运行得到 .out：
       - 官方样例必须与标程输出逐字符一致（闸门；不过则该题标程/样例有问题，跳过不写）
       - 超时 / 运行错误 / 编译失败的用例记录为 runfail，不写入 testcase
  4. 写入 problems/testdata/luogu/<pid>/{k.in,k.out} 并打成 <pid>.zip。
  5. 汇总报告：每题用例数、样例闸门结果、runfail 明细、最大输入规模 vs 数据范围。

用法：
  python3 scripts/luogu_tdgen.py --pids 1002 1003 1004
  python3 scripts/luogu_tdgen.py --all
  python3 scripts/luogu_tdgen.py --all --only-fail    # 只重跑上次失败/告警的题
"""
import argparse
import glob
import importlib
import io
import json
import os
import random
import re
import resource
import signal
import subprocess
import sys
import time
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

REFDIR = os.path.join(ROOT, "problems", "_refs")
STDC = os.path.join(REFDIR, "stdc_h")
GENPKG = "problems.gen.luogu"
TDDIR = os.path.join(ROOT, "problems", "testdata", "luogu")
BINDIR = os.path.join(ROOT, "problems", "_tmpbin")
REPORT = os.path.join(ROOT, "_rebuild_log", "luogu_tdgen_report.txt")
SPJ = set()
_spjf = os.path.join(REFDIR, "luogu_spj.txt")
if os.path.exists(_spjf):
    with open(_spjf, encoding="utf-8") as _f:
        SPJ = {ln.strip() for ln in _f if ln.strip()}
MEM_LIMIT = 2_000_000_000  # 2GB
os.makedirs(BINDIR, exist_ok=True)


def norm(s):
    return (s or "").replace("\r\n", "\n").rstrip("\n")


def judge_match(got, want):
    """与判题机 StandardChecker 一致：按行分割、去行尾空白、去尾部空行后比对。"""
    def lines(t):
        ls = (t or "").replace("\r\n", "\n").split("\n")
        while ls and ls[-1].strip() == "":
            ls.pop()
        return [ln.rstrip(" \t\r") for ln in ls]
    return lines(got) == lines(want)


# luogu_all.json 缓存：题面元数据统一从这里取，不再依赖单题 luogu_P<pid>.json
_ALL_JSON_PATH = os.path.join(ROOT, "problems", "luogu_all.json")
_ALL_JSON_CACHE = None


def _all_json_index():
    global _ALL_JSON_CACHE
    if _ALL_JSON_CACHE is not None:
        return _ALL_JSON_CACHE
    idx = {}
    p = _ALL_JSON_PATH
    if os.path.exists(p):
        try:
            arr = json.load(open(p, encoding="utf-8"))
            for it in arr:
                oid = str(it.get("originId", ""))
                m = re.search(r"(\d+)", oid)
                if m:
                    idx[m.group(1)] = it
        except Exception as e:
            print(f"  [warn] 读取 luogu_all.json 失败: {e}", file=sys.stderr)
    _ALL_JSON_CACHE = idx
    return idx


def load_problem(pid):
    """优先从 luogu_all.json 取题面元数据；找不到时回退到单题 luogu_P<pid>.json。"""
    idx = _all_json_index()
    if pid in idx:
        return idx[pid]
    path = os.path.join(ROOT, "problems", f"luogu_P{pid}.json")
    if not os.path.exists(path):
        return None
    item = json.load(open(path, encoding="utf-8"))
    return item[0] if isinstance(item, list) else item


def find_src(pid):
    for ext in ("cpp", "txt", "c"):
        p = os.path.join(REFDIR, f"P{pid}.src.{ext}")
        if os.path.exists(p):
            return p
    return None


def compile_ref(pid, src):
    binp = os.path.join(BINDIR, f"P{pid}.bin")
    if os.path.exists(binp) and os.path.getmtime(binp) >= os.path.getmtime(src):
        return binp, None
    for std in ("c++17", "c++14"):
        r = subprocess.run(
            ["g++", "-O2", "-std=" + std, "-x", "c++", "-I", STDC, "-o", binp, src],
            capture_output=True, text=True, timeout=90)
        if r.returncode == 0:
            return binp, None
    return None, r.stderr[:600]


def _limit():
    try:
        resource.setrlimit(resource.RLIMIT_AS, (MEM_LIMIT, MEM_LIMIT))
    except Exception:
        pass


def run_case(binp, inp, timeout):
    with open(os.path.join(ROOT, "_rebuild_log", "luogu_tdgen_live.log"), "a", encoding="utf-8") as _lf:
        _lf.write(f"  [run_case] bin={os.path.basename(binp)} timeout={timeout} in_tokens={len(inp.split())}\n")
    t0 = time.time()
    try:
        p = subprocess.Popen(
            [binp], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            stderr=subprocess.PIPE, start_new_session=True, preexec_fn=_limit)
    except Exception as e:
        return None, f"ERR:{str(e)[:40]}"
    try:
        out, _err = p.communicate(inp.encode("utf-8", "replace"), timeout=timeout)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(os.getpgid(p.pid), signal.SIGKILL)
        except Exception:
            pass
        try:
            p.wait(timeout=5)
        except Exception:
            pass
        with open(os.path.join(ROOT, "_rebuild_log", "luogu_tdgen_live.log"), "a", encoding="utf-8") as _lf:
            _lf.write(f"  [run_case] TLE after {time.time()-t0:.1f}s (killed pgid)\n")
        return None, "TLE"
    with open(os.path.join(ROOT, "_rebuild_log", "luogu_tdgen_live.log"), "a", encoding="utf-8") as _lf:
        _lf.write(f"  [run_case] done rc={p.returncode} in {time.time()-t0:.1f}s\n")
    if p.returncode != 0:
        return None, f"RTE(rc={p.returncode})"
    return out.decode("utf-8", "replace"), "OK"


def load_gen(pid):
    try:
        mod = importlib.import_module(f"{GENPKG}.P{pid}")
        cases = getattr(mod, "cases", None)
        if not callable(cases):
            return None
        return cases
    except Exception as e:
        return f"IMPORT_FAIL:{str(e)[:80]}"


def write_cases(pid, cases):
    """cases: list of (in_text, out_text)。写 k.in/k.out 并打成 zip。"""
    d = os.path.join(TDDIR, pid)
    os.makedirs(d, exist_ok=True)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for i, (inp, out) in enumerate(cases, 1):
            zf.writestr(f"{i}.in", inp)
            zf.writestr(f"{i}.out", out)
    # 落盘 .in/.out（与现有目录保持一致，便于人工检查）
    for i, (inp, out) in enumerate(cases, 1):
        with open(os.path.join(d, f"{i}.in"), "w", encoding="utf-8") as f:
            f.write(inp)
        with open(os.path.join(d, f"{i}.out"), "w", encoding="utf-8") as f:
            f.write(out)
    # 清理多余的旧用例文件
    existing = {int(re.search(r"(\d+)\.in$", p).group(1))
                for p in glob.glob(os.path.join(d, "*.in"))}
    for i in existing:
        if i > len(cases):
            for ext in (".in", ".out"):
                p = os.path.join(d, f"{i}{ext}")
                if os.path.exists(p):
                    os.remove(p)
    with open(os.path.join(d, f"{pid}.zip"), "wb") as f:
        f.write(buf.getvalue())
    return os.path.join(d, f"{pid}.zip")


def summarize_size(pid, inp):
    """粗略估计输入的“规模”用于报告：行数 + 总 token 数。"""
    lines = inp.count("\n") + 1
    toks = len(inp.split())
    return lines, toks


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pids", nargs="*")
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--only-fail", action="store_true")
    ap.add_argument("--timeout-mult", type=float, default=5.0,
                   help="单用例超时 = timeLimitMs * mult（下限 3000ms）")
    ap.add_argument("--seed", type=int, default=20260826)
    ap.add_argument("--report-only", action="store_true",
                   help="只输出当前已生成数据的覆盖报告，不重新生成")
    args = ap.parse_args()

    if args.all:
        # 题号从 luogu_all.json 发现，不再依赖单题 luogu_P<pid>.json
        idx = _all_json_index()
        pids = sorted((p for p in idx if p.isdigit()), key=int)
    elif args.pids:
        pids = [p.lstrip("P") for p in args.pids]
    else:
        sys.exit("需 --pids 或 --all")

    lines = []
    logpath = os.path.join(ROOT, "_rebuild_log", "luogu_tdgen_live.log")
    def log(s):
        print(s, flush=True)
        lines.append(s)
        with open(logpath, "a", encoding="utf-8") as lf:
            lf.write(s + "\n")

    total = len(pids)
    ok = fail = skip = 0
    summary = []
    log(f"=== luogu tdgen: {total} problems, seed={args.seed} ===")
    for pid in pids:
        prob = load_problem(pid)
        if prob is None:
            log(f"[{pid}] 无题目 JSON，跳过")
            skip += 1
            summary.append((pid, "NO_PROB", 0, 0, 0))
            continue
        if prob.get("type") == "blank":
            log(f"[{pid}] blank 题，跳过")
            skip += 1
            summary.append((pid, "BLANK", 0, 0, 0))
            continue

        samples = prob.get("samples", [])
        src = find_src(pid)
        if src is None:
            log(f"[{pid}] 无标程，跳过")
            skip += 1
            summary.append((pid, "NO_REF", 0, 0, 0))
            continue

        gen = load_gen(pid)
        if gen is None or isinstance(gen, str):
            log(f"[{pid}] 无生成器（{gen if isinstance(gen,str) else '缺 cases()'}），跳过")
            skip += 1
            summary.append((pid, "NO_GEN", 0, 0, 0))
            continue

        binp, cerr = compile_ref(pid, src)
        if binp is None:
            log(f"[{pid}] 标程编译失败: {cerr[:200]}")
            fail += 1
            summary.append((pid, "COMPILE_FAIL", 0, 0, 0))
            continue

        rng = random.Random(args.seed ^ int(pid))
        # 官方样例（必含 + 闸门）
        extra = []
        try:
            def _alarm(*_a):
                raise TimeoutError("gen timeout")
            signal.signal(signal.SIGALRM, _alarm)
            signal.alarm(30)
            try:
                extra = gen(rng)
            finally:
                signal.alarm(0)
        except Exception as e:
            log(f"[{pid}] 生成器异常: {repr(e)[:150]}")
            fail += 1
            summary.append((pid, "GEN_FAIL", 0, 0, 0))
            continue

        tl_ms = max(int(prob.get("timeLimitMs") or 1000) * args.timeout_mult, 3000)
        tl = tl_ms / 1000.0  # 单用例超时（秒）
        cases = []
        runfail = []
        sample_fail = False
        # 官方样例
        usable_samples = 0
        for s in samples:
            if not (s and s.get("input")):
                continue
            out, st = run_case(binp, s["input"], tl)
            if st == "OK" and (pid in SPJ and (out or "").strip() or judge_match(out, s.get("output", ""))):
                cases.append((s["input"], out))
                usable_samples += 1
            elif st == "OK":
                sample_fail = True
                log(f"[{pid}] 样例不符!\n  输入: {s['input']!r}\n  期望: {norm(s.get('output',''))!r}\n  实际: {norm(out)!r}")
                break
            else:
                runfail.append(("sample", st))
        if sample_fail:
            fail += 1
            summary.append((pid, "SAMPLE_MISMATCH", len(cases), len(runfail), 0))
            continue

        # 生成器用例（去重，避免与样例重复）
        seen = {s["input"] for s in samples if s and s.get("input")}
        n_gen = 0
        for g in extra:
            if g is None:
                continue
            if g in seen:
                continue
            seen.add(g)
            out, st = run_case(binp, g, tl)
            if st == "OK":
                cases.append((g, out))
                n_gen += 1
            else:
                runfail.append(("gen", st, g[:60]))
        if not cases:
            log(f"[{pid}] 无任何可用用例（样例全不可用 + gen 全失败）")
            fail += 1
            summary.append((pid, "NO_CASES", 0, len(runfail), 0))
            continue

        zp = write_cases(pid, cases)
        ok += 1
        # 规模统计
        max_in = max(cases, key=lambda c: len(c[0].split()))
        max_tok = len(max_in[0].split())
        summary.append((pid, "OK", len(cases), len(runfail), max_tok))
        rfl = f" runfail={runfail}" if runfail else ""
        log(f"[{pid}] OK 用例={len(cases)}（样例{usable_samples}+gen{n_gen}）max_tokens={max_tok} zip={os.path.relpath(zp, ROOT)}{rfl}")

    log("-" * 72)
    log(f"完成：OK {ok}，失败 {fail}，跳过 {skip}，共 {total}")
    if ok:
        with open(REPORT, "w", encoding="utf-8") as f:
            f.write("# pid\tstatus\tcases\trunfail\tmax_tokens\n")
            for row in summary:
                f.write("\t".join(map(str, row)) + "\n")
        log(f"报告写入 {REPORT}")


if __name__ == "__main__":
    main()
