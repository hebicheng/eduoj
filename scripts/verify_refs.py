#!/usr/bin/env python3
"""
校验并(可选)用洛谷题解标程重算测试输出。
对 problems/_refs/P{pid}.src.{cpp,py}:
  1. 编译(cpp 加 -I stdc_h 桩头, 失败退 c++14; py 用解释器)
  2. 跑 testdata/luogu/{pid}/ 下所有 .in, 与现有 .out 比对
  3. 可选: --rewrite 用标程输出覆盖 .out 并重建 .zip

用法:
  python3 scripts/verify_refs.py --report         只产出校验报告
  python3 scripts/verify_refs.py --rewrite         覆盖 .out 并重建 zip
  python3 scripts/verify_refs.py --pids 1002 2668 只校验指定题
"""
import os, sys, json, subprocess, argparse, zipfile, shutil, resource

ROOT = "/Users/hebicheng/workspace/OJ-New"
REFDIR = os.path.join(ROOT, "problems/_refs")
TDDIR = os.path.join(ROOT, "problems/testdata/luogu")
STDC = os.path.join(REFDIR, "stdc_h")
BIN = "/tmp/_refbin"

def find_refs():
    refs = {}
    for f in os.listdir(REFDIR):
        if f.startswith("P") and ".src." in f:
            pid = f[1:f.index(".src.")]
            ext = f.split(".")[-1]
            refs[pid] = (os.path.join(REFDIR, f), ext)
    return refs

def compile_cpp(sp):
    for std in ("c++17","c++14"):
        cmd = ["g++","-O2","-std="+std,"-x","c++","-I",STDC,"-o",BIN, sp]
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
        if r.returncode == 0:
            return True, std, ""
    return False, None, r.stderr[:500]

def run_cpp(inp):
    try:
        r = subprocess.run([BIN], input=inp, capture_output=True, text=True, timeout=30)
        return r.stdout
    except Exception as e:
        return f"__ERR__{e}"

def run_py(sp, inp):
    try:
        r = subprocess.run([sys.executable, sp], input=inp, capture_output=True, text=True, timeout=30)
        return r.stdout
    except Exception as e:
        return f"__ERR__{e}"

def normalize(s):
    return "\n".join(x.rstrip() for x in s.replace("\r\n","\n").split("\n")).strip()+"\n" if s is not None else ""

def rebuild_zip(pid):
    d = os.path.join(TDDIR, pid)
    ins = sorted([f for f in os.listdir(d) if f.endswith(".in")],
                 key=lambda x:int(x[:-3]))
    zp = os.path.join(d, pid+".zip")
    tmp = zp+".tmp"
    with zipfile.ZipFile(tmp,"w",zipfile.ZIP_DEFLATED) as z:
        for i,inp in enumerate(ins,1):
            out = inp[:-3]+".out"
            z.write(os.path.join(d,inp), str(i)+".in")
            if os.path.exists(os.path.join(d,out)):
                z.write(os.path.join(d,out), str(i)+".out")
    shutil.move(tmp, zp)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--report", action="store_true")
    ap.add_argument("--rewrite", action="store_true")
    ap.add_argument("--pids", nargs="*")
    a = ap.parse_args()

    refs = find_refs()
    if a.pids:
        refs = {p:refs[p] for p in a.pids if p in refs}
    print(f"# refs to process: {len(refs)}", file=sys.stderr)

    stats = {"total":0,"compiled":0,"runnable":0,"all_match":0,"mismatch":0,"compile_fail":0,"no_testdata":0}
    report = []
    for pid, (sp, ext) in sorted(refs.items()):
        is_cpp = ext not in ("py","python")
        stats["total"] += 1
        # compile
        if is_cpp:
            ok, std, err = compile_cpp(sp)
            if not ok:
                stats["compile_fail"] += 1
                report.append((pid,"COMPILE_FAIL",err))
                continue
            stats["compiled"] += 1
        stats["runnable"] += 1
        # run against testdata
        d = os.path.join(TDDIR, pid)
        if not os.path.isdir(d):
            stats["no_testdata"] += 1
            report.append((pid,"NO_TESTDATA",""))
            continue
        ins = sorted([f for f in os.listdir(d) if f.endswith(".in")],
                     key=lambda x:int(x[:-3]))
        if not ins:
            report.append((pid,"NO_IN",""))
            continue
        mism = 0; total = 0
        for inp in ins:
            total += 1
            data = open(os.path.join(d,inp)).read()
            if is_cpp:
                act = run_cpp(data)
            else:
                act = run_py(sp, data)
            outp = os.path.join(d, inp[:-3]+".out")
            exp = open(outp).read() if os.path.exists(outp) else ""
            if normalize(act) != normalize(exp):
                mism += 1
                if a.rewrite and not act.startswith("__ERR__"):
                    open(outp,"w").write(act)
        if mism == 0:
            stats["all_match"] += 1
            report.append((pid,"ALL_MATCH",total))
        else:
            stats["mismatch"] += 1
            report.append((pid,f"MISMATCH {mism}/{total}",""))
            if a.rewrite:
                rebuild_zip(pid)

    print("=== STATS ===")
    print(json.dumps(stats, ensure_ascii=False, indent=2))
    print("--- report ---")
    for r in report:
        print(r)

if __name__ == "__main__":
    main()
