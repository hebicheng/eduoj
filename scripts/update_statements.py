#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
把已准备好的“重写版题面”通过接口 PATCH 回生产环境已导入的题目。

前置条件：
    * problems/hdu_vol11.json 已被 rebuild_statements.py 重写（含换行 +
      输入：/输出： + 数学 $...$ 包裹）。
    * .workbuddy/hdu_prod_state.json 记录了 originId -> problemId 的生产映射
      （建题时生成）。

行为：
    * 只读 state 中已导入（有 problemId）的题目，定位后 PATCH 题面。
    * 仅更新 statement / inputDescription / outputDescription；
      不改动 tags、已发布状态、公共可见状态。
    * 幂等：默认先 GET 当前题面，与本地新题面对比，完全一致则跳过；
      也可 --no-check 强制全量重写（仍安全，因 PATCH 是幂等的）。
    * 慢速友好：--delay 控制每题间隔，5xx / 网络抖动自动重试（4 次）。
    * 支持 --dry-run（仅打印将要更新的题目，不调用后端）。

用法：
    OJ_TOKEN=<jwt> python3 scripts/update_statements.py \
        --base-url https://oj.sicnu.ac.cn --delay 2

    # 先试跑，不碰后端
    python3 scripts/update_statements.py --dry-run

    # 只更新某区间（按 originId）
    OJ_TOKEN=<jwt> python3 scripts/update_statements.py --start 2000 --end 2050
"""
import argparse
import json
import os
import sys
import time
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[1]
BASE_URL = os.environ.get("OJ_BASE_URL", "http://localhost:8081").rstrip("/")
TOKEN = os.environ.get("OJ_TOKEN", "")
JSON_PATH = ROOT / "problems" / "hdu_vol11.json"
STATE_PATH = ROOT / ".workbuddy" / "hdu_prod_state.json"
REQUEST_TIMEOUT = 120


def _check(resp: requests.Response):
    if resp.status_code >= 400:
        raise RuntimeError(f"HTTP {resp.status_code} {resp.url}\n{resp.text[:1500]}")
    try:
        body = resp.json()
    except Exception as exc:
        raise RuntimeError(f"非 JSON 响应 {resp.url}: {resp.text[:500]}") from exc
    if isinstance(body, dict) and "data" in body:
        return body["data"]
    return body


def _request(s, method, url, *, retries=4, **kw):
    """带重试的请求：仅对 5xx / 网络异常重试（4xx 视为逻辑错误，立即抛出）。"""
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


def get_problem(s, token, problem_id):
    if not problem_id:
        return None
    try:
        r = s.get(
            f"{BASE_URL}/api/problems/{problem_id}",
            headers={"Authorization": f"Bearer {token}"},
            timeout=REQUEST_TIMEOUT,
        )
    except requests.RequestException:
        return None
    if r.status_code == 404:
        return None
    try:
        return _check(r)
    except RuntimeError:
        return None


def patch_statement(s, token, problem_id, statement, input_description, output_description):
    """仅更新题面相关字段，不动 tags / 发布 / 公共可见。"""
    _request(
        s, "patch", f"{BASE_URL}/api/problems/{problem_id}",
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
        json={
            "statement": statement,
            "inputDescription": input_description,
            "outputDescription": output_description,
        },
    )


def main():
    global BASE_URL
    ap = argparse.ArgumentParser(description="把重写后的题面 PATCH 回已导入题目")
    ap.add_argument("--token", default="", help="管理员 JWT；也可通过 OJ_TOKEN 环境变量传入")
    ap.add_argument("--base-url", default=BASE_URL, help="后端地址，默认 http://localhost:8081")
    ap.add_argument("--json", default=str(JSON_PATH), help="重写后的题目 JSON 路径")
    ap.add_argument("--state", default=str(STATE_PATH), help="originId->problemId 映射文件")
    ap.add_argument("--start", type=int, default=0, help="起始 originId（含）")
    ap.add_argument("--end", type=int, default=9999, help="结束 originId（含）")
    ap.add_argument("--limit", type=int, default=0, help="最多更新多少题（0=不限）")
    ap.add_argument("--no-check", action="store_true",
                    help="跳过 GET 比对，强制全量重写（PATCH 本身幂等，仍安全）")
    ap.add_argument("--dry-run", action="store_true", help="仅打印将要更新的题目，不调用后端")
    ap.add_argument("--delay", type=float, default=2.0,
                    help="每题之间的间隔秒数（低配服务器请调大，如 2~5）")
    args = ap.parse_args()

    BASE_URL = args.base_url.rstrip("/")
    token = args.token or TOKEN

    if not args.dry_run and not token:
        sys.exit("缺少 JWT：请设置环境变量 OJ_TOKEN 或传 --token（在浏览器登录后从请求头拷贝 Bearer token）。")

    json_path = Path(args.json)
    if not json_path.exists():
        sys.exit(f"找不到题目文件: {json_path}")
    problems = json.loads(json_path.read_text(encoding="utf-8"))
    if not isinstance(problems, list):
        sys.exit(f"{json_path} 顶层应为列表")

    state_path = Path(args.state)
    if not state_path.exists():
        sys.exit(f"找不到 state 映射文件: {state_path}")
    state = json.loads(state_path.read_text(encoding="utf-8"))

    # 用 (originId -> 题目) 定位；仅处理 state 中已导入（有 problemId）的题目
    by_origin = {str(p.get("originId")): p for p in problems}
    selected = []
    for oid, st in state.items():
        pid = st.get("problemId")
        if not pid:
            continue
        p = by_origin.get(oid)
        if not p:
            print(f"  [警告] state 中的 originId={oid} 在题目 JSON 中找不到，跳过")
            continue
        if args.start <= int(oid) <= args.end:
            selected.append((oid, pid, p))
    selected.sort(key=lambda x: int(x[0]))

    if args.limit:
        selected = selected[: args.limit]

    print(f"目标服务: {BASE_URL}")
    print(f"将更新题目数: {len(selected)}（state 共 {len(state)} 条映射）")
    print(f"比对当前题面: {not args.no_check}  间隔: {args.delay}s  dry-run: {args.dry_run}")
    print("-" * 60)

    if args.dry_run:
        for oid, pid, p in selected[:10]:
            st = p.get("statement", "")
            print(f"  originId={oid} problemId={pid} title={p['title'][:40]} "
                  f"stmt_len={len(st)} 含输入：={'输入：' in st} 含输出：={'输出：' in st}")
        if len(selected) > 10:
            print(f"  ... 其余 {len(selected) - 10} 题省略")
        print("DRY RUN：未调用后端。")
        return

    s = requests.Session()
    s.headers.update({"User-Agent": "python-oj-update-statement/1.0"})

    summary = {"updated": [], "skipped": [], "error": []}
    for idx, (oid, pid, p) in enumerate(selected, start=1):
        print(f"[{idx}/{len(selected)}] originId={oid} problemId={pid} {p['title'][:40]}", flush=True)
        new_stmt = p.get("statement", "")
        new_in = p.get("inputDescription", "")
        new_out = p.get("outputDescription", "")

        # 幂等：比对当前题面，已一致则跳过
        if not args.no_check:
            cur = get_problem(s, token, pid)
            if cur is None:
                print(f"    跳过：无法获取当前题面（可能无权限或不存在）")
                summary["error"].append({"originId": oid, "problemId": pid, "reason": "get_failed"})
                time.sleep(args.delay)
                continue
            if cur.get("statement", "") == new_stmt:
                print(f"    跳过：题面已是最新")
                summary["skipped"].append({"originId": oid, "problemId": pid})
                time.sleep(args.delay)
                continue

        try:
            patch_statement(s, token, pid, new_stmt, new_in, new_out)
            print(f"    已更新题面 (len={len(new_stmt)})")
            summary["updated"].append({"originId": oid, "problemId": pid, "title": p["title"]})
        except RuntimeError as e:
            print(f"    失败：{e}")
            summary["error"].append({"originId": oid, "problemId": pid, "reason": str(e)[:200]})

        time.sleep(args.delay)

    out_path = ROOT / ".workbuddy" / "hdu_statement_update_summary.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    print("=" * 60)
    print(f"完成：更新 {len(summary['updated'])} / 跳过 {len(summary['skipped'])} / 失败 {len(summary['error'])}")
    print(f"汇总已写入: {out_path}")


if __name__ == "__main__":
    main()
