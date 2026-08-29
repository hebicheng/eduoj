#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
把本地重新生成的 HDU 测试数据（problems/testdata/hdu/<pid>/<pid>.zip）通过 API
重新绑定到 OJ 上已导入的题目。

流程（与 import_hdu_problems.py 的绑定语义一致）：
  1. 解析 pid -> problemId：优先用导入 state 里记录的 problemId（GET 校验 title 一致），
     失败则用管理端题目列表按 title(+source=HDU) 搜索兜底。
  2. POST /api/testcases 上传新 zip，拿到新 testcaseId。
  3. PATCH /api/problems/{problemId} {"testcaseId": new} 绑定（服务端 TestcaseService.bind
     自动解绑旧用例并对账；已发布题目可直接 PATCH，无需重新发布）。
  4. GET 复核 problem.testcaseId == 新 id，写 rebind state（幂等，重跑跳过已绑定题）。

说明：
  * 判题链路按 problem.testcaseId -> TestcaseService.ensureSynced(tcId) 拉数据，
    新 tcId 首次判题时自动上传判题机，因此无需关心 testcaseVersion/缓存。
  * --sync-samples 可选：把 hdu_vol11.json 里规范化后的官方样例(\r\n -> \n)同步到题目，
    修正导入时带入的 CRLF（对字符串题的样例展示有影响）。

用法：
    OJ_TOKEN=<jwt> python3 scripts/hdu_rebind_testdata.py --base-url https://oj.example.com
    python3 scripts/hdu_rebind_testdata.py --base-url ... --pids 2000 2001 --dry-run
    python3 scripts/hdu_rebind_testdata.py --base-url ... --sync-samples --delay 1
"""
import argparse
import io
import json
import os
import sys
import time
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[1]
JSON_PATH = ROOT / "problems" / "hdu_vol11.json"
TESTDATA_DIR = ROOT / "problems" / "testdata" / "hdu"
STATE_PATH = ROOT / ".workbuddy" / "hdu_prod_state.json"
REBIND_STATE = ROOT / ".workbuddy" / "hdu_rebind_state.json"
SUMMARY_PATH = ROOT / ".workbuddy" / "hdu_rebind_summary.json"
REQUEST_TIMEOUT = 120


def _check(resp: requests.Response):
    if resp.status_code == 401:
        raise RuntimeError("401 Unauthorized：token 无效或已过期，请重新提供管理员 JWT")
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


def load_json(path: Path, default):
    if path.exists():
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            return default
    return default


def save_json(path: Path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def get_problem(s, token, base, problem_id):
    if not problem_id:
        return None
    try:
        r = s.get(f"{base}/api/problems/{problem_id}",
                  headers={"Authorization": f"Bearer {token}"}, timeout=REQUEST_TIMEOUT)
    except requests.RequestException:
        return None
    if r.status_code == 404:
        return None
    return _check(r)


def search_problem(s, token, base, title):
    """管理端按标题搜索，返回 title 完全一致且 source=HDU（或缺失）的题目列表。"""
    r = _request(s, "get", f"{base}/api/problems",
                 headers={"Authorization": f"Bearer {token}"},
                 params={"owner": "all", "search": title, "pageSize": "50"})
    items = r.get("items") if isinstance(r, dict) else r
    out = []
    for it in items or []:
        if it.get("title") != title:
            continue
        src = (it.get("source") or "").strip().upper()
        if src and "HDU" not in src:
            continue
        out.append(it)
    return out


def resolve_problem_id(s, token, base, pid, meta, state_entry, report):
    """返回 (problemId, 来源, 当前题目视图)；来源: state|search。"""
    cand = (state_entry or {}).get("problemId")
    p = get_problem(s, token, base, cand)
    if p and p.get("title") == meta["title"]:
        return str(p["id"]), "state", p
    if p:
        report.append(f"[{pid}] state 中 problemId={cand} 存在但 title 不一致"
                      f"(服务端={p.get('title')!r} 本地={meta['title']!r})，改用搜索")
    hits = search_problem(s, token, base, meta["title"])
    if len(hits) == 1:
        return str(hits[0]["id"]), "search", hits[0]
    if len(hits) > 1:
        ids = [h.get("id") for h in hits]
        raise RuntimeError(f"[{pid}] 按标题搜索到多道同名词题 {ids}，需人工确认")
    raise RuntimeError(f"[{pid}] 服务端未找到题目（state problemId={cand}，title={meta['title']!r}）")


def main():
    ap = argparse.ArgumentParser(description="重新绑定 HDU 题目的测试数据（上传新 zip + PATCH testcaseId）")
    ap.add_argument("--token", default=os.environ.get("OJ_TOKEN", ""), help="管理员 JWT")
    ap.add_argument("--base-url", default=os.environ.get("OJ_BASE_URL", ""), help="后端地址")
    ap.add_argument("--json", default=str(JSON_PATH), help="题目元数据 JSON（title 依据）")
    ap.add_argument("--testdata-dir", default=str(TESTDATA_DIR))
    ap.add_argument("--state", default=str(STATE_PATH), help="导入 state（problemId 映射来源）")
    ap.add_argument("--rebind-state", default=str(REBIND_STATE), help="本次重绑的幂等 state")
    ap.add_argument("--pids", nargs="*", default=None, help="只处理指定 originId（默认全部 98 题）")
    ap.add_argument("--delay", type=float, default=1.0, help="每题间隔秒数")
    ap.add_argument("--dry-run", action="store_true", help="只做解析与校验，不上传不绑定")
    ap.add_argument("--force", action="store_true", help="忽略 rebind state，强制重绑")
    ap.add_argument("--sync-samples", action="store_true",
                    help="同时用本地 JSON 的官方样例覆盖题目 samples（修正 CRLF）")
    args = ap.parse_args()

    if not args.base_url:
        sys.exit("缺少 --base-url（或环境变量 OJ_BASE_URL）")
    if not args.token and not args.dry_run:
        sys.exit("缺少 --token（或环境变量 OJ_TOKEN）")
    base = args.base_url.rstrip("/")

    problems = json.loads(Path(args.json).read_text(encoding="utf-8"))
    meta = {str(p["originId"]): p for p in problems}
    pids = args.pids or sorted(meta, key=int)
    state = load_json(Path(args.state), {})
    rebind = {} if args.force else load_json(Path(args.rebind_state), {})

    # 本地 zip 预检
    zips = {}
    problems_missing_zip = []
    for pid in pids:
        zp = Path(args.testdata_dir) / pid / f"{pid}.zip"
        if not zp.exists():
            problems_missing_zip.append(pid)
            continue
        zips[pid] = zp.read_bytes()
    if problems_missing_zip:
        sys.exit(f"缺少本地 zip: {problems_missing_zip}")
    print(f"目标服务: {base}")
    print(f"题目数: {len(pids)}  zip 预检通过  sync_samples={args.sync_samples}  "
          f"dry_run={args.dry_run}  force={args.force}  delay={args.delay}s")
    print("-" * 60)

    s = requests.Session()
    s.headers.update({"User-Agent": "python-oj-rebind/1.0"})
    # 归一化：允许用户粘贴带 "Bearer " 前缀的 token，避免出现 "Bearer Bearer ..."
    token = args.token.strip()
    if token.lower().startswith("bearer "):
        token = token[7:].strip()
    summary, report = [], []
    ok = fail = skipped = 0

    for idx, pid in enumerate(pids, 1):
        p = meta[pid]
        try:
            if not args.force and pid in rebind and rebind[pid].get("testcaseId"):
                print(f"[{idx}/{len(pids)}] pid={pid} 已重绑过(testcaseId={rebind[pid]['testcaseId']})，跳过")
                skipped += 1
                summary.append({"originId": pid, "skipped": "already-rebound"})
                continue

            if args.dry_run and not token:
                print(f"    dry-run 无 token，跳过联网解析 problemId")
                ok += 1
                summary.append({"originId": pid, "problemId": None, "dryRun": True,
                                "zipBytes": len(zips[pid])})
                continue

            problem_id, how, cur = resolve_problem_id(s, token, base, pid, p, state.get(pid), report)
            old_tc = cur.get("testcaseId")
            print(f"[{idx}/{len(pids)}] pid={pid} {p['title'][:36]} -> problemId={problem_id}({how}) "
                  f"旧tc={old_tc}", flush=True)
            if args.dry_run:
                ok += 1
                summary.append({"originId": pid, "problemId": problem_id,
                                "oldTestcaseId": old_tc, "dryRun": True,
                                "zipBytes": len(zips[pid])})
                continue

            resp = _request(s, "post", f"{base}/api/testcases",
                            headers={"Authorization": f"Bearer {token}"},
                            files={"file": (f"{pid}.zip", io.BytesIO(zips[pid]), "application/zip")})
            new_tc = resp.get("id") if isinstance(resp, dict) else None
            if not new_tc:
                raise RuntimeError(f"上传用例未返回 id: {resp}")
            print(f"    新 testcaseId={new_tc} zip={len(zips[pid])}B")

            payload = {"testcaseId": str(new_tc)}
            if args.sync_samples:
                payload["samples"] = p.get("samples") or []
            _request(s, "patch", f"{base}/api/problems/{problem_id}",
                     headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
                     json=payload)

            after = get_problem(s, token, base, problem_id)
            if not after or str(after.get("testcaseId") or "") != str(new_tc):
                raise RuntimeError(f"绑定复核失败: problem.testcaseId={after.get('testcaseId') if after else None}")
            print(f"    绑定复核 OK ({old_tc} -> {new_tc})")

            rebind[pid] = {"problemId": problem_id, "testcaseId": str(new_tc),
                           "oldTestcaseId": old_tc, "title": p["title"]}
            save_json(Path(args.rebind_state), rebind)
            ok += 1
            summary.append({"originId": pid, "problemId": problem_id,
                            "oldTestcaseId": old_tc, "newTestcaseId": str(new_tc)})
            time.sleep(args.delay)
        except Exception as e:
            fail += 1
            print(f"    失败: {e}", flush=True)
            summary.append({"originId": pid, "error": str(e)[:500]})
            time.sleep(args.delay)

    save_json(SUMMARY_PATH, summary)
    print("-" * 60)
    if report:
        print("注意事项：")
        for line in report:
            print("  " + line)
    print(f"完成：成功 {ok} / {len(pids)}（跳过 {skipped}，失败 {fail}）")
    print(f"汇总: {SUMMARY_PATH}")
    sys.exit(1 if fail else 0)


if __name__ == "__main__":
    main()
