#!/usr/bin/env python3
"""
HDU 测试点校验：用 Solutions_For_HDU 标程跑 testdata/hdu/<pid>/*.in，
与现有 .out 比对；产出错配/超时/崩溃报告及标程耗时统计。
只做校验与报告，不写任何数据文件。

用法:
  python3 scripts/hdu_verify.py                # 全量
  python3 scripts/hdu_verify.py --pids 2000 2010
  python3 scripts/hdu_verify.py --report-json /tmp/hdu_report.json
"""
import os, sys, json, subprocess, argparse, shutil, tempfile, time

ROOT = "/Users/hebicheng/workspace/OJ-New"
REFDIR = os.path.join(ROOT, "problems/Solutions_For_HDU")
TDDIR = os.path.join(ROOT, "problems/testdata/hdu")
VOL = os.path.join(ROOT, "problems/hdu_vol11.json")
BIN = tempfile.mkdtemp(prefix="_hdubin_")
JAVA_BIN = tempfile.mkdtemp(prefix="_hdujava_")

JAVA_HOME = "/opt/homebrew/Cellar/openjdk@21/21.0.11/libexec/openjdk.jdk/Contents/Home"


def load_meta():
    meta = {}
    for p in json.load(open(VOL)):
        meta[p["originId"]] = p
    return meta


def compile_ref(pid):
    src = os.path.join(REFDIR, pid + ".cpp")
    jsrc = os.path.join(REFDIR, pid + ".java")
    if os.path.exists(src):
        out = os.path.join(BIN, pid)
        for std in ("c++17", "c++14"):
            r = subprocess.run(["g++", "-O2", "-std=" + std, "-o", out, src],
                               capture_output=True, text=True, timeout=120)
            if r.returncode == 0:
                return ("cpp", out, "")
        return (None, None, r.stderr[-800:])
    if os.path.exists(jsrc):
        # public class Main 必须在 Main.java 中，复制到临时目录再编译
        tmp_main = os.path.join(JAVA_BIN, "Main.java")
        shutil.copy(jsrc, tmp_main)
        r = subprocess.run([os.path.join(JAVA_HOME, "bin/javac"), "-d", JAVA_BIN, tmp_main],
                           capture_output=True, text=True, timeout=120)
        if r.returncode == 0:
            main_cls = None
            code = open(jsrc, encoding="utf-8", errors="replace").read()
            for token in code.split():
                pass
            # 从 public class 名推断
            import re
            m = re.search(r"public\s+class\s+(\w+)", code)
            main_cls = m.group(1) if m else "Main"
            return ("java", os.path.join(JAVA_BIN, main_cls), "")
        return (None, None, r.stderr[-800:])
    return (None, None, "no ref source")


def run_ref(kind, path, inp_bytes, timeout):
    t0 = time.time()
    try:
        if kind == "cpp":
            r = subprocess.run([path], input=inp_bytes, capture_output=True, timeout=timeout)
        else:
            env = dict(os.environ, JAVA_HOME=JAVA_HOME)
            r = subprocess.run([os.path.join(JAVA_HOME, "bin/java"), "-Xmx512m",
                                "-cp", JAVA_BIN, os.path.basename(path)],
                               input=inp_bytes, capture_output=True, timeout=timeout, env=env)
        return r.stdout, time.time() - t0, "ok"
    except subprocess.TimeoutExpired:
        return None, timeout, "timeout"
    except Exception as e:
        return None, time.time() - t0, f"error:{e}"


def norm(b):
    if b is None:
        return None
    s = b.decode("utf-8", errors="replace").replace("\r\n", "\n").replace("\r", "\n")
    lines = [ln.rstrip() for ln in s.split("\n")]
    while lines and lines[-1] == "":
        lines.pop()
    return "\n".join(lines)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pids", nargs="*")
    ap.add_argument("--report-json")
    args = ap.parse_args()

    meta = load_meta()
    pids = args.pids or sorted(os.listdir(TDDIR))
    report = {}
    bad = 0
    for pid in pids:
        d = os.path.join(TDDIR, pid)
        if not os.path.isdir(d) or pid.startswith("_"):
            continue
        kind, path, cerr = compile_ref(pid)
        entry = {"kind": kind, "compile_err": cerr.strip() if cerr else "", "tests": []}
        if not kind:
            report[pid] = entry
            print(f"[{pid}] COMPILE FAIL\n{cerr[-400:]}")
            bad += 1
            continue
        tl = meta.get(pid, {}).get("timeLimitMs", 2000)
        ver_timeout = max(10.0, min(tl / 1000.0 * 5, 30.0))
        ins = sorted([f for f in os.listdir(d) if f.endswith(".in")],
                     key=lambda x: (len(x), x))
        for f in ins:
            base = f[:-3]
            out_f = os.path.join(d, base + ".out")
            inp = open(os.path.join(d, f), "rb").read()
            expected = open(out_f, "rb").read() if os.path.exists(out_f) else None
            got, dt, status = run_ref(kind, path, inp, ver_timeout)
            t = {"file": f, "in_bytes": len(inp), "ref_time_s": round(dt, 3), "status": status}
            if status != "ok":
                t["match"] = None
            else:
                exp_n = norm(expected)
                got_n = norm(got)
                t["match"] = (got_n == exp_n)
                if not t["match"]:
                    t["expected_head"] = (exp_n or "")[:200]
                    t["got_head"] = (got_n or "")[:200]
            entry["tests"].append(t)
        nmis = sum(1 for t in entry["tests"] if t["match"] is False)
        ntime = sum(1 for t in entry["tests"] if t["status"] == "timeout")
        maxt = max((t["ref_time_s"] for t in entry["tests"]), default=0)
        report[pid] = entry
        flag = "OK" if (nmis == 0 and ntime == 0) else "BAD"
        if flag == "BAD":
            bad += 1
        print(f"[{pid}] {flag} kind={kind} tests={len(entry['tests'])} "
              f"mismatch={nmis} timeout={ntime} max_ref_time={maxt}s tl={tl}ms")
    print(f"\nTOTAL problems={len(report)} bad={bad}")
    if args.report_json:
        json.dump(report, open(args.report_json, "w"), ensure_ascii=False, indent=1)
        print("report ->", args.report_json)
    shutil.rmtree(BIN, ignore_errors=True)


if __name__ == "__main__":
    main()
