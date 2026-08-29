#!/usr/bin/env python3
"""用 problems/_refs 下的洛谷题解标程，重算全部测试数据的 .out 并重建 zip。

- 标程统一按 C++ 编译（含无语言标签的 .txt 用 -x c++）。
- 每输入 15s 超时预算，避免卡死；超时/异常输入保留旧 .out，该题标记待复核。
- 重建的 zip 始终保持 {N}.in/{N}.out 完整（失败输入用旧 .out 兜底）。
"""
import os, sys, glob, zipfile, subprocess, re

ROOT = "/Users/hebicheng/workspace/OJ-New"
REFDIR = f"{ROOT}/problems/_refs"
STDC = f"{REFDIR}/stdc_h"
TDDIR = f"{ROOT}/problems/testdata/luogu"
LOGDIR = f"{ROOT}/_rebuild_log"
os.makedirs(LOGDIR, exist_ok=True)

def log(msg):
    print(msg, flush=True)

def find_src(pid):
    for ext in ("cpp", "txt", "c"):
        p = f"{REFDIR}/P{pid}.src.{ext}"
        if os.path.exists(p):
            return p
    return None

def compile_src(sp, pid):
    BIN = f"/tmp/_refbin_{pid}"
    for std in ("c++14", "c++17"):
        r = subprocess.run(["g++", "-O2", "-std=" + std, "-x", "c++",
                            "-I", STDC, "-o", BIN, sp],
                           capture_output=True, text=True, timeout=60)
        if r.returncode == 0:
            return BIN, ""
    return None, r.stderr[:600]

def run_bin(binpath, inp, timeout=15):
    try:
        r = subprocess.run([binpath], input=inp, capture_output=True, text=True, timeout=timeout)
        return r.stdout, r.returncode
    except subprocess.TimeoutExpired:
        return None, -9
    except Exception as e:
        return None, -1

def numkey(p):
    m = re.search(r"(\d+)\.in$", p)
    return int(m.group(1)) if m else 1 << 30

def rebuild(pid):
    sp = find_src(pid)
    if not sp:
        return "NO_SRC", 0, 0
    binpath, err = compile_src(sp, pid)
    if not binpath:
        return ("COMPILE_FAIL", 0, 0, err)
    d = f"{TDDIR}/{pid}"
    ins = sorted(glob.glob(f"{d}/*.in"), key=numkey)
    if not ins:
        return "NO_INPUT", 0, 0
    total = len(ins)
    ok = 0
    fail = 0
    changed = 0
    zippath = f"{d}/{pid}.zip"
    with zipfile.ZipFile(zippath, "w", zipfile.ZIP_DEFLATED) as zf:
        for i, inf in enumerate(ins, 1):
            inp = open(inf, encoding="utf-8", errors="ignore").read()
            oldoutp = inf[:-3] + ".out"
            oldout = open(oldoutp, encoding="utf-8", errors="ignore").read() if os.path.exists(oldoutp) else None
            out, rc = run_bin(binpath, inp)
            if out is None:
                # 运行失败：保留旧 .out 兜底
                out = oldout if oldout is not None else ""
                fail += 1
            else:
                # 写回新 .out（覆盖）
                with open(oldoutp, "w", encoding="utf-8") as fo:
                    fo.write(out)
                ok += 1
                if oldout is not None and oldout != out:
                    changed += 1
            zf.writestr(f"{i}.in", inp)
            zf.writestr(f"{i}.out", out)
    return "OK", total, fail, changed

def main():
    only = sys.argv[1:]  # 可选：只处理指定 pid 列表
    pids = only if only else sorted(
        [name for name in os.listdir(TDDIR) if os.path.isdir(f"{TDDIR}/{name}")],
        key=lambda x: int(x) if x.isdigit() else 1 << 30)
    log(f"# total problems to process: {len(pids)}")
    summary = []
    for pid in pids:
        if not os.path.isdir(f"{TDDIR}/{pid}"):
            continue
        res = rebuild(pid)
        status = res[0]
        if status == "COMPILE_FAIL":
            log(f"[COMPILE_FAIL] {pid}: {res[3][:200]}")
            summary.append((pid, "COMPILE_FAIL", 0, 0, 0))
        elif status == "NO_SRC":
            log(f"[NO_SRC] {pid}")
            summary.append((pid, "NO_SRC", 0, 0, 0))
        elif status == "NO_INPUT":
            log(f"[NO_INPUT] {pid}")
            summary.append((pid, "NO_INPUT", 0, 0, 0))
        else:
            _, total, fail, changed = res
            mark = "  <-- REVIEW(run fail)" if fail > 0 else ""
            log(f"[OK] {pid}: total={total} ok={total-fail} runfail={fail} changed_vs_old={changed}{mark}")
            summary.append((pid, "OK", total, fail, changed))
    # 写报告
    with open(f"{LOGDIR}/report.txt", "w") as rf:
        rf.write(f"# rebuild report: {len(summary)} problems\n")
        rf.write("# pid\tstatus\ttotal\trunfail\tchanged_vs_old\n")
        for pid, st, total, fail, changed in summary:
            rf.write(f"{pid}\t{st}\t{total}\t{fail}\t{changed}\n")
    reviews = [s for s in summary if s[1] == "COMPILE_FAIL" or s[1] == "NO_SRC" or (s[1] == "OK" and s[3] > 0)]
    log(f"# DONE. review-needed: {len(reviews)}")
    for s in reviews:
        log(f"  REVIEW {s[0]} {s[1]} total={s[2]} runfail={s[3]} changed={s[4]}")
    # 偏差统计：有多少题 old .out 被改动过（排除预跑的 P1002/P1040/P6033）
    changed_probs = [s for s in summary if s[1] == "OK" and s[4] > 0]
    log(f"# problems whose .out changed vs old AI data: {len(changed_probs)}")
    for s in sorted(changed_probs, key=lambda x: -x[4])[:40]:
        log(f"  CHANGED {s[0]} {s[4]}/{s[2]} groups differ")

if __name__ == "__main__":
    main()
