#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
标程校验 + 测试数据生成 + 打包（EduOJ 题库补充项目）

流程：
  1. 加载爬好的题目 JSON（problems/hdu_vol11.json 等）
  2. 对每个有标程的题：
     a) 用标程跑官方样例，比对输出是否一致（可靠性闸门）
     b) 以官方样例 + 随机生成器产出 N 组用例，标程算出 .out
     c) 写入 problems/testdata/<origin>/<pid>/{k.in,k.out} 并打成 .zip
  3. 打印校验报告

用法：
  python3 scripts/build_testdata.py --origin hdu --pids 2000 2001 2002 2003 2004 2005 2006 2007 2008 2009
  python3 scripts/build_testdata.py --origin hdu --all
"""
import argparse
import glob
import importlib
import io
import json
import os
import random
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)


def load_solutions(origin):
    """自动发现 problems/solutions/<origin>*.py 并合并 SOLUTIONS / GEN 字典。"""
    pkg = f"problems.solutions"
    sol_dir = os.path.join(ROOT, "problems", "solutions")
    SOL, GEN = {}, {}
    for path in sorted(glob.glob(os.path.join(sol_dir, f"{origin}*.py"))):
        name = os.path.splitext(os.path.basename(path))[0]
        if name in ("common", "edges"):
            continue
        mod = importlib.import_module(f"{pkg}.{name}")
        SOL.update(getattr(mod, "SOLUTIONS", {}))
        GEN.update(getattr(mod, "GEN", {}))
    return SOL, GEN


def load_edges(origin):
    """加载 problems/solutions/edges.py 中 {origin: {pid: [case,...]}} 的边界用例。"""
    try:
        mod = importlib.import_module("problems.solutions.edges")
        all_edges = getattr(mod, "EDGE", {})
        return dict(all_edges.get(origin, {}))
    except Exception:
        return {}


def norm(s):
    return s.replace("\r\n", "\n").rstrip("\n")


def load_problems(origin):
    path = os.path.join(ROOT, "problems", f"{origin}_vol11.json" if origin == "hdu" else f"{origin}_all.json")
    with open(path, encoding="utf-8") as f:
        items = json.load(f)
    return {p["originId"]: p for p in items}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--origin", required=True, choices=["hdu", "luogu"])
    ap.add_argument("--pids", nargs="*", default=None)
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--extra", type=int, default=25, help="每组额外随机用例数")
    ap.add_argument("--seed", type=int, default=20260825)
    args = ap.parse_args()

    SOL, GEN = load_solutions(args.origin)
    probs = load_problems(args.origin)
    EDGE = load_edges(args.origin)

    pids = args.pids if args.pids else (list(SOL.keys()) if args.all else [])
    rng = random.Random(args.seed)

    total = len(pids)
    passed = 0
    print(f"校验 + 生成：origin={args.origin}  题数={total}  extra={args.extra}")
    print("-" * 70)
    for pid in pids:
        pid_i = int(pid)
        sol = SOL.get(pid_i)
        if sol is None:
            print(f"  [{pid}] 无标程，跳过")
            continue
        prob = probs.get(str(pid))
        if prob is None:
            print(f"  [{pid}] 未找到爬取数据，跳过")
            continue
        # a) 校验官方样例
        ok = True
        for s in prob.get("samples", []):
            got = norm(sol(s["input"]))
            exp = norm(s["output"])
            if got != exp:
                ok = False
                print(f"  [{pid}] 样例不符!\n    输入:{s['input']!r}\n    期望:{exp!r}\n    实际:{got!r}")
                break
        flag = "PASS" if ok else "FAIL"
        if ok:
            passed += 1
        # b) 生成用例（官方样例 + 随机 + 边界/极端）
        cases = [s["input"] for s in prob.get("samples", [])]
        gen = GEN.get(pid_i)
        if gen:
            cases += [gen(rng) for _ in range(args.extra)]
        edge = EDGE.get(pid_i)
        if edge:
            cases += list(edge)
        # c) 写文件 + zip
        td_dir = os.path.join(ROOT, "problems", "testdata", args.origin, str(pid))
        os.makedirs(td_dir, exist_ok=True)
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            for i, case in enumerate(cases, start=1):
                in_text = norm(case) + "\n"
                out_text = sol(case)
                out_text = out_text if out_text.endswith("\n") else out_text + "\n"
                with open(os.path.join(td_dir, f"{i}.in"), "w", encoding="utf-8", newline="") as f:
                    f.write(in_text)
                with open(os.path.join(td_dir, f"{i}.out"), "w", encoding="utf-8", newline="") as f:
                    f.write(out_text)
                zf.writestr(f"{i}.in", in_text)
                zf.writestr(f"{i}.out", out_text)
        zip_path = os.path.join(td_dir, f"{pid}.zip")
        with open(zip_path, "wb") as f:
            f.write(buf.getvalue())
        print(f"  [{pid}] {flag}  用例={len(cases)}  zip={os.path.relpath(zip_path, ROOT)}")
    print("-" * 70)
    print(f"校验通过 {passed}/{total}")


if __name__ == "__main__":
    main()
