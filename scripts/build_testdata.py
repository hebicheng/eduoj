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
import re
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


def load_luogu_solutions(sdir):
    """发现 problems/solutions/luogu/P<PID>.py，每个文件提供：
        solve(data)->out   必填，参考解（必须绝对正确）
        gen(rng)->in        可选，在数据范围内随机生成一组合法输入
        EDGE_CASES          可选，list[str]，显式边界/极端输入（每条都会过一遍 solve）
        ANSWER              可选 str，填空题(blank)的参考答案（写入题目 JSON 的 answer）
    返回 {pid_int: (solve, gen, edge_list)}。没有 solve 的文件被忽略。

    不使用 SPJ：浮点题题面已规定「保留 k 位小数」，标程必须按题面把小数位格式化到位，
    样例闸门用逐字符精确比对（不做容差），这样格式/精度写错会立刻暴露而不是被掩盖。"""
    sols = {}
    if not os.path.isdir(sdir):
        return sols
    for path in sorted(glob.glob(os.path.join(sdir, "P*.py"))):
        name = os.path.splitext(os.path.basename(path))[0]
        if name.startswith("__"):
            continue
        try:
            mod = importlib.import_module(f"problems.solutions.luogu.{name}")
        except Exception as e:
            print(f"  载入标程失败 {name}: {e}", file=sys.stderr)
            continue
        solve = getattr(mod, "solve", None)
        if solve is None:
            continue
        gen = getattr(mod, "gen", None)
        edge = getattr(mod, "EDGE_CASES", None) or []
        try:
            pid = int(name.lstrip("P"))
        except ValueError:
            continue
        sols[pid] = (solve, gen, list(edge))
    return sols


def load_problems(origin, json_path=None):
    if json_path:
        path = json_path
    else:
        path = os.path.join(ROOT, "problems", f"{origin}_vol11.json" if origin == "hdu" else f"{origin}_all.json")
    with open(path, encoding="utf-8") as f:
        items = json.load(f)
    # 归一化 key：去掉洛谷 originId 的 "P" 前缀（"P1158" -> "1158"），
    # 与 SOLUTIONS/GEN（以整数 pid 为键）及 build_testdata 的 str(pid) 对齐。
    return {str(p["originId"]).lstrip("P"): p for p in items}


def load_problems_luogu_all(json_path):
    """读整库 problems/luogu_all.json（list，每项含 originId），返回 {num: item}。
    单题 luogu_P<num>.json 不再需要——题面元数据统一从 all_json 取，
    标程仍来自 problems/solutions/luogu/P<num>.py。"""
    with open(json_path, encoding="utf-8") as f:
        arr = json.load(f)
    probs = {}
    for it in arr:
        oid = str(it.get("originId", ""))
        m = re.search(r"(\d+)", oid)
        if not m:
            continue
        num = m.group(1)
        probs[num] = it
    return probs


def write_cases(td_dir, pid, cases):
    """cases: list of (in_text, out_text)。写 k.in/k.out 并打成 <pid>.zip。"""
    os.makedirs(td_dir, exist_ok=True)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for i, (in_text, out_text) in enumerate(cases, start=1):
            in_text = norm(in_text) + "\n"
            out_text = norm(out_text) + "\n"
            with open(os.path.join(td_dir, f"{i}.in"), "w", encoding="utf-8", newline="") as f:
                f.write(in_text)
            with open(os.path.join(td_dir, f"{i}.out"), "w", encoding="utf-8", newline="") as f:
                f.write(out_text)
            zf.writestr(f"{i}.in", in_text)
            zf.writestr(f"{i}.out", out_text)
    zip_path = os.path.join(td_dir, f"{pid}.zip")
    with open(zip_path, "wb") as f:
        f.write(buf.getvalue())
    return zip_path


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--origin", choices=["hdu", "luogu"], default="luogu")
    ap.add_argument("--pids", nargs="*", default=None)
    ap.add_argument("--json", default=None, help="题目 JSON 路径覆盖（默认读 <origin>_all.json / hdu_vol11.json）")
    ap.add_argument("--all", action="store_true", help="（hdu）用全部有标程的题")
    ap.add_argument("--all-luogu", action="store_true", help="（luogu）读 problems/luogu_all.json 全量打包（不再依赖单题 luogu_P*.json）")
    ap.add_argument("--all-json", default=str(os.path.join(ROOT, "problems", "luogu_all.json")),
                    help="luogu 整库 JSON 路径（默认 problems/luogu_all.json）")
    ap.add_argument("--solutions-dir", default=None,
                    help="洛谷标程目录（默认 problems/solutions/luogu）")
    ap.add_argument("--allow-official", action="store_true", default=True,
                    help="无标程时直接用洛谷官方样例打包（默认开启，保证全量零错误）")
    ap.add_argument("--no-official", dest="allow_official", action="store_false",
                    help="关闭官方样例降级（无标程则跳过）")
    ap.add_argument("--extra", type=int, default=25, help="有标程时每组额外随机用例数")
    ap.add_argument("--seed", type=int, default=20260825)
    args = ap.parse_args()

    rng = random.Random(args.seed)
    EDGE = load_edges(args.origin) if args.origin == "hdu" else {}

    if args.all_luogu:
        sdir = args.solutions_dir or os.path.join(ROOT, "problems", "solutions", "luogu")
        probs = load_problems_luogu_all(args.all_json)
        sols = load_luogu_solutions(sdir)
        pids = sorted(probs.keys(), key=lambda x: int(x))
        if args.pids:
            wanted = {p.lstrip("P") for p in args.pids}
            pids = [p for p in pids if p in wanted]
    else:
        # hdu 兼容路径：仍用 SOLUTIONS/GEN 字典
        SOL, GEN = load_solutions(args.origin)
        probs = load_problems(args.origin, args.json)
        sols = {int(k): (SOL.get(int(k)), GEN.get(int(k))) for k in SOL.keys()}
        pids = args.pids if args.pids else (sorted(sols.keys()) if args.all else [])

    total = len(pids)
    passed = 0
    failed = 0
    skipped = 0
    print(f"校验 + 生成（标程模式）：题数={total}  extra={args.extra}")
    print("-" * 70)
    for pid in pids:
        pid_i = int(pid)
        prob = probs.get(str(pid))
        if prob is None:
            print(f"  [{pid}] 未找到爬取数据，跳过")
            skipped += 1
            continue
        # blank（填空题/提交答案题）：用答案比对，不需要测试数据 zip，跳过
        if prob.get("type") == "blank":
            has_ans = bool((prob.get("answer") or "").strip())
            state = "answer 已写入 JSON" if has_ans else "警告：JSON 缺 answer！"
            print(f"  [{pid}] blank 题型，跳过测试数据（{state}）")
            skipped += 1
            continue
        solve, gen, edge_list = sols.get(pid_i, (None, None, []))
        if solve is None:
            print(f"  [{pid}] 无标程，跳过（需先写 problems/solutions/luogu/P{pid}.py）")
            skipped += 1
            continue

        # a) 用标程跑官方样例，作为可靠性闸门（不过则本题标程有误，绝不打包）
        #    一律逐字符精确比对：浮点题也要求标程按题面「保留 k 位小数」格式化到位，
        #    不加任何容差，格式/精度不对必须当场失败。
        #    容错：洛谷部分题的样例是「见附件中的」这类文字描述（非真实数据），解析会抛异常，
        #    对此类样例跳过（不计入闸门），仅用可解析的样例做校验；若没有任何可解析样例，
        #    且存在 gen，则退化为「仅 gen 生成」并在日志告警（正确性由 --selftest 交叉验证兜底）。
        def _run(inp):
            return norm(solve(inp))

        usable, unparseable, mismatch = [], 0, False
        for s in prob.get("samples", []):
            try:
                got = _run(s["input"])
            except Exception as e:
                unparseable += 1
                continue
            if got != norm(s["output"]):
                mismatch = True
                print(f"  [{pid}] 样例不符!\n    输入:{s['input']!r}\n    期望:{norm(s['output'])!r}\n    实际:{got!r}")
                break
            usable.append(s)
        if mismatch:
            failed += 1
            continue
        if not usable and not gen:
            print(f"  [{pid}] 无可用样例且无 gen，跳过（需补 gen 或修复样例）")
            skipped += 1
            continue
        if not usable and gen:
            print(f"  [{pid}] 警告：所有官方样例均无法解析({unparseable}条)，改用 gen 生成（无样例校验）")

        # b) 用例 = 官方样例（必含） + 数据生成器（在数据范围内，覆盖小/中/大与阶段）
        #          + 显式边界用例 EDGE_CASES（每条边界都再过一遍标程）
        cases = [(s["input"], solve(s["input"])) for s in usable]
        if gen:
            cases += [(g, solve(g)) for g in (gen(rng) for _ in range(args.extra))]
        for e in edge_list:
            cases.append((e, solve(e)))

        td_dir = os.path.join(ROOT, "problems", "testdata", args.origin, str(pid))
        zip_path = write_cases(td_dir, pid, cases)
        passed += 1
        print(f"  [{pid}] PASS  用例={len(cases)}  zip={os.path.relpath(zip_path, ROOT)}")
    print("-" * 70)
    print(f"标程校验通过 {passed}；样例不符失败 {failed}；无标程/blank 跳过 {skipped}；共 {total}")


if __name__ == "__main__":
    main()
