#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
把 problems/luogu_all.json 里更新好的 tags（NOIP + 算法标签）同步到生产环境已导入的洛谷题目。

前置语义（已按服务端代码核实）：
  * 题号映射：.workbuddy/luogu_import_state_prod.json（208 题，5 题「疑似错题」未导入）
  * PATCH /api/problems/{id} {"tags":[...]}：已存在 approved 标签复用，新名字建 pending
  * 为避免 pending 残留：先用超管 POST /api/tags 把缺失标签直接建成 approved（立即生效）
  * 幂等：state 记录已同步题，重跑跳过

用法：
  OJ_TOKEN=<SUPER JWT> python3 scripts/luogu_update_tags.py --base-url https://oj.sicnu.ac.cn
  python3 scripts/luogu_update_tags.py --base-url ... --dry-run
"""
import argparse
import json
import os
import sys
import time
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[1]
ALL_JSON = ROOT / "problems" / "luogu_all.json"
STATE_PATH = ROOT / ".workbuddy" / "luogu_import_state_prod.json"
SYNC_STATE = ROOT / ".workbuddy" / "luogu_tags_sync_state.json"
SUMMARY = ROOT / ".workbuddy" / "luogu_tags_sync_summary.json"
REQUEST_TIMEOUT = 60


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
            last = f"HTTP {r.status_code}"
        except requests.RequestException as e:
            last = repr(e)
        if attempt < retries - 1:
            time.sleep(2 + attempt * 2)
    raise RuntimeError(f"重试失败 {method} {url}: {last}")


def norm_token(t):
    t = (t or "").strip()
    return t[7:].strip() if t.lower().startswith("bearer ") else t


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--token", default=os.environ.get("OJ_TOKEN", ""))
    ap.add_argument("--base-url", default=os.environ.get("OJ_BASE_URL", ""))
    ap.add_argument("--json", default=str(ALL_JSON))
    ap.add_argument("--state", default=str(STATE_PATH))
    ap.add_argument("--sync-state", default=str(SYNC_STATE))
    ap.add_argument("--pids", nargs="*", default=None, help="只同步指定 originId（如 1002 1010）")
    ap.add_argument("--delay", type=float, default=1.0)
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--force", action="store_true", help="忽略已同步记录，强制重同步")
    ap.add_argument("--skip-tag-ensure", action="store_true",
                    help="跳过标签预创建/批准（新标签将落为 pending，由超管后台自行批准）")
    args = ap.parse_args()

    if not args.base_url:
        sys.exit("缺少 --base-url")
    token = norm_token(args.token)
    if not token and not args.dry_run:
        sys.exit("缺少 --token")
    base = args.base_url.rstrip("/")

    problems = json.loads(Path(args.json).read_text(encoding="utf-8"))
    state = json.loads(Path(args.state).read_text(encoding="utf-8"))
    sync_state = {} if args.force else (
        json.loads(Path(args.sync_state).read_text(encoding="utf-8"))
        if Path(args.sync_state).exists() else {})

    # 待同步题（originId 数字 -> 元数据 + tags）；以导入 state 为准，未导入的题直接跳过
    wanted = {str(p["originId"]).lstrip("P"): p for p in problems}
    if args.pids:
        wanted = {k: v for k, v in wanted.items() if k in {str(x).lstrip("P") for x in args.pids}}
    not_imported = sorted((k for k in wanted if k not in state), key=int)
    wanted = {k: v for k, v in wanted.items() if k in state}
    if not_imported:
        print(f"未导入（跳过）{len(not_imported)} 题: {not_imported}")
    print(f"待同步 {len(wanted)} 题")

    s = requests.Session()
    s.headers.update({"User-Agent": "python-oj-luogu-tags/1.0"})

    # ── 第一步：预创建缺失的算法标签为 approved ──
    all_names = sorted({t for p in wanted.values() for t in p["tags"]})
    print(f"涉及标签 {len(all_names)} 个，先确保全部为 approved：")
    if not args.dry_run and token and not args.skip_tag_ensure:
        # 已有标签（管理端全量拉取，分页）
        existing = {}
        page = 1
        while True:
            r = _request(s, "get", f"{base}/api/tags/manage",
                         headers={"Authorization": f"Bearer {token}"},
                         params={"pageNo": page, "pageSize": "100"})
            items = r.get("items") if isinstance(r, dict) else (r if isinstance(r, list) else [])
            if not items:
                break
            for it in items:
                existing[it["name"]] = it
            total = (r.get("page") or {}).get("total") if isinstance(r, dict) else None
            if total is None or page * 100 >= int(total):
                break
            page += 1
        print(f"  服务端已有标签 {len(existing)} 个")
        for name in all_names:
            cur = existing.get(name)
            if cur and cur.get("status") == "approved":
                continue
            if cur:  # 存在但 pending/rejected：走 review 批准
                _request(s, "post", f"{base}/api/tags/{cur['id']}/review",
                         headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
                         json={"action": "approve"})
                print(f"  批准 pending 标签: {name}")
            else:    # 不存在：超管直建，approved 生效
                _request(s, "post", f"{base}/api/tags",
                         headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
                         json={"name": name})
                print(f"  新建 approved 标签: {name}")
            time.sleep(0.3)

    # ── 第二步：逐题 PATCH tags ──
    print("-" * 60)
    ok = skip = fail = 0
    summary = []
    for idx, (pid_num, p) in enumerate(sorted(wanted.items(), key=lambda x: int(x[0])), 1):
        try:
            if not args.force and pid_num in sync_state:
                skip += 1
                continue
            entry = state.get(pid_num) or {}
            problem_id = entry.get("problemId")
            # 标题校验（state 可能过期）
            cur = None
            if problem_id:
                try:
                    r = s.get(f"{base}/api/problems/{problem_id}",
                              headers={"Authorization": f"Bearer {token}"}, timeout=REQUEST_TIMEOUT)
                    cur = _check(r) if r.status_code == 200 else None
                except Exception:
                    cur = None
            if cur is None or cur.get("title") != p["title"]:
                # 兜底：按标题搜索
                hits = _request(s, "get", f"{base}/api/problems",
                                headers={"Authorization": f"Bearer {token}"},
                                params={"owner": "all", "search": p["title"], "pageSize": "20"})
                items = hits.get("items") if isinstance(hits, dict) else hits
                exact = [h for h in (items or []) if h.get("title") == p["title"]]
                if len(exact) != 1:
                    raise RuntimeError(f"无法唯一定位题目（候选 {len(exact)} 个）")
                problem_id = str(exact[0]["id"])
                cur = exact[0]
            print(f"[{idx}/{len(wanted)}] {pid_num} {p['title'][:28]} -> {problem_id} "
                  f"tags={p['tags']}", flush=True)
            if args.dry_run:
                ok += 1
                summary.append({"originId": pid_num, "problemId": problem_id, "dryRun": True})
                continue
            _request(s, "patch", f"{base}/api/problems/{problem_id}",
                     headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
                     json={"tags": p["tags"]})
            sync_state[pid_num] = {"problemId": problem_id, "tags": p["tags"]}
            Path(args.sync_state).parent.mkdir(parents=True, exist_ok=True)
            Path(args.sync_state).write_text(json.dumps(sync_state, ensure_ascii=False, indent=2), encoding="utf-8")
            ok += 1
            summary.append({"originId": pid_num, "problemId": problem_id, "tags": p["tags"]})
            time.sleep(args.delay)
        except Exception as e:
            fail += 1
            print(f"    失败: {e}", flush=True)
            summary.append({"originId": pid_num, "error": str(e)[:300]})
            time.sleep(args.delay)

    Path(SUMMARY).write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    print("-" * 60)
    print(f"完成：成功 {ok}（跳过已同步 {skip}，失败 {fail}）")
    sys.exit(1 if fail else 0)


if __name__ == "__main__":
    main()
