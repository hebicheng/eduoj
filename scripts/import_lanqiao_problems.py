#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
批量导入蓝桥杯练习系统题目到 OJ 后端，并发布 / 设为公共可见。

数据来源（scripts/build_lanqiao_all.py 产出）：
  * 题目 problems/lanqiao_all.json（list，每项含 originId=gpid、statement 已含
    "#### 输入描述/#### 输出描述" 小节、constraints 为数据范围、hints 为
    [{title,body}]——后端 PATCH 契约结构，直接透传）
  * 测试数据 problems/testdata/lanqiao/<gpid>/<gpid>.zip

流程（与 import_luogu_problems.py 一致）：
    * 题目与用例解耦：先 POST /api/testcases 上传 zip 拿到 testcaseId，
      再 POST /api/problems 建题，PATCH 绑定 testcaseId + hints，最后
      publish + 设为公共可见。
    * 幂等：state 文件记录 gpid -> problemId/testcaseId/已发布/已公共，
      重跑跳过已完成题，只补齐缺失步骤。
    * 全部为 program 类型标准判题（无 SPJ / 无填空题）。

用法：
    OJ_TOKEN=<jwt> python3 scripts/import_lanqiao_problems.py --base-url https://oj.xx --delay 2
    python3 scripts/import_lanqiao_problems.py --dry-run          # 仅校验数据与 zip
    python3 scripts/import_lanqiao_problems.py --pids 5 36 227     # 只导指定 gpid
"""
import argparse
import io
import json
import sys
import time
import zipfile
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[1]
BASE_URL = "http://localhost:8081"
ALL_JSON = ROOT / "problems" / "lanqiao_all.json"
TESTDATA_DIR = ROOT / "problems" / "testdata" / "lanqiao"
STATE_PATH = ROOT / ".workbuddy" / "lanqiao_import_state.json"
SUMMARY_PATH = ROOT / ".workbuddy" / "lanqiao_import_summary.json"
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


def load_state(path: Path) -> dict:
    if path.exists():
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            return {}
    return {}


def save_state(path: Path, state: dict):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")


def _count_zip_pairs(zip_bytes):
    """统计 zip 内可配对的 .in/.out 用例数（用于上传后一致性校验）。"""
    try:
        z = zipfile.ZipFile(io.BytesIO(zip_bytes))
    except Exception:
        return None
    ins, outs = set(), set()
    for n in z.namelist():
        if "__MACOSX" in n:
            continue
        base = n.rstrip("/").rsplit("/", 1)[-1]
        if not base or base.startswith("._") or base.startswith(".DS_Store"):
            continue
        low = base.lower()
        dot = base.rfind(".")
        key = base[:dot] if dot > 0 else base
        if low.endswith(".in") or low.endswith(".input"):
            ins.add(key)
        elif low.endswith(".out") or low.endswith(".output"):
            outs.add(key)
    return len(ins & outs)


def get_testcase(s, token, tc_id):
    """查询测试数据元数据（含 caseCount），用于上传后确认解析完成。"""
    try:
        r = s.get(f"{BASE_URL}/api/testcases/{tc_id}",
                  headers={"Authorization": f"Bearer {token}"}, timeout=REQUEST_TIMEOUT)
    except requests.RequestException:
        return None
    if r.status_code == 404:
        return None
    try:
        return _check(r)
    except RuntimeError:
        return None


def upload_testcase(s, token, num, zip_bytes) -> str:
    resp = _request(s, "post", f"{BASE_URL}/api/testcases",
                    headers={"Authorization": f"Bearer {token}"},
                    files={"file": (f"{num}.zip", io.BytesIO(zip_bytes), "application/zip")})
    tc_id = resp.get("id") if isinstance(resp, dict) else None
    if not tc_id:
        raise RuntimeError(f"上传用例未返回 id: {resp}")
    tc_id = str(tc_id)
    # 上传后显式确认用例数与本地 zip 解析一致，再进入建题/绑题
    expected = _count_zip_pairs(zip_bytes)
    view = get_testcase(s, token, tc_id)
    got = (view or {}).get("caseCount")
    if not got or int(got) <= 0:
        raise RuntimeError(f"上传后校验失败：testcase {tc_id} 用例数为 0/缺失（resp={view}）")
    if expected is not None and int(got) != expected:
        raise RuntimeError(f"上传后校验不一致：testcase {tc_id} 服务端 {got} ≠ 本地 {expected}")
    print(f"    上传校验通过：cases={got}")
    return tc_id


def create_problem(s, token, p) -> str:
    payload = {
        "title": p["title"],
        "type": p.get("type", "program"),
        "difficulty": p["difficulty"],
        "kind": "asset",
        "manageScope": "admin",
        "assetScope": "public",
        "source": p.get("source", "lanqiao"),
        "practiceMode": "acm",
        "timeLimitMs": p["timeLimitMs"],
        "memoryLimitMb": p["memoryLimitMb"],
        "tags": p.get("tags") or ["蓝桥杯"],
        "statement": p["statement"],
        "constraints": p.get("constraints", ""),
        "samples": p.get("samples") or [{"input": "", "output": ""}],
    }
    resp = _request(s, "post", f"{BASE_URL}/api/problems",
                    headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
                    json=payload)
    problem_id = resp.get("id") if isinstance(resp, dict) else None
    if not problem_id:
        raise RuntimeError(f"创建题目未返回 id: {resp}")
    return str(problem_id)


def bind_testcase(s, token, problem_id, testcase_id, hints):
    # hints 只能经 PATCH 写入（ProblemService.create 不读 hints 字段），
    # 结构必须是 [{title, body}]，纯字符串会被后端忽略
    payload = {"testcaseId": testcase_id, "hints": hints or []}
    _request(s, "patch", f"{BASE_URL}/api/problems/{problem_id}",
             headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
             json=payload)


def publish_problem(s, token, problem_id):
    _request(s, "post", f"{BASE_URL}/api/problems/{problem_id}/publish",
             headers={"Authorization": f"Bearer {token}"})


def set_public(s, token, problem_id):
    _request(s, "post", f"{BASE_URL}/api/problems/{problem_id}/public-visibility",
             headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
             json={"publicVisible": True})


def get_problem(s, token, problem_id):
    if not problem_id:
        return None
    try:
        r = s.get(f"{BASE_URL}/api/problems/{problem_id}",
                  headers={"Authorization": f"Bearer {token}"}, timeout=REQUEST_TIMEOUT)
    except requests.RequestException:
        return None
    if r.status_code == 404:
        return None
    try:
        return _check(r)
    except RuntimeError:
        return None


def _oversized_files(zp, limit=32 * 1024 * 1024):
    """返回 zip 内超过 limit 字节的文件列表 [(name, size), ...]。"""
    try:
        z = zipfile.ZipFile(zp)
    except Exception:
        return []
    return [(zi.filename, zi.file_size) for zi in z.infolist() if zi.file_size > limit]


def main():
    global BASE_URL
    ap = argparse.ArgumentParser(description="批量导入蓝桥杯题目（含发布/公共可见）")
    ap.add_argument("--token", default="", help="管理员 JWT；也可通过 OJ_TOKEN 环境变量传入")
    ap.add_argument("--base-url", default="http://localhost:8081", help="后端地址")
    ap.add_argument("--all-json", default=str(ALL_JSON), help="整库 JSON 路径")
    ap.add_argument("--testdata-dir", default=str(TESTDATA_DIR), help="测试数据根目录")
    ap.add_argument("--state", default=str(STATE_PATH), help="幂等 state 文件路径")
    ap.add_argument("--pids", nargs="*", default=None, help="只处理指定 gpid")
    ap.add_argument("--no-publish", dest="publish", action="store_false", help="不发布")
    ap.add_argument("--no-public", dest="public", action="store_false", help="不设为公共可见")
    ap.add_argument("--only-publish", action="store_true",
                    help="跳过建题/绑用例，仅对已有题目补齐发布+公共可见")
    ap.add_argument("--reset-state", action="store_true", help="清空 state 后全量重建")
    ap.add_argument("--dry-run", action="store_true", help="仅校验数据与 payload，不调用后端")
    ap.add_argument("--delay", type=float, default=2.0, help="每题之间的间隔秒数")
    args = ap.parse_args()

    BASE_URL = args.base_url.rstrip("/")
    state_path = Path(args.state)
    token = args.token or __import__("os").environ.get("OJ_TOKEN", "")
    if not token and not args.dry_run:
        sys.exit("缺少 JWT：请设置环境变量 OJ_TOKEN 或传 --token。")

    p = Path(args.all_json)
    if not p.exists():
        sys.exit(f"all_json 不存在: {p}")
    arr = json.loads(p.read_text(encoding="utf-8"))
    if not isinstance(arr, list):
        sys.exit(f"all_json 必须是 list，实际 {type(arr).__name__}")
    items = []
    for it in arr:
        num = str(it.get("originId", "") or "")
        if not num:
            print(f"  跳过无 originId 的项: {it.get('title', '?')}", file=sys.stderr)
            continue
        items.append((num, it))
    if args.pids:
        wanted = {x.lstrip("T") for x in args.pids for x in x.replace(",", " ").split()}
        items = [(n, it) for n, it in items if n in wanted]
    items.sort(key=lambda x: int(x[0]))

    testdata_dir = Path(args.testdata_dir)
    print(f"目标服务: {BASE_URL}")
    print(f"题目数: {len(items)}")
    print(f"测试数据目录: {testdata_dir}")
    print(f"发布: {args.publish}  公共可见: {args.public}  仅发布: {args.only_publish}  间隔: {args.delay}s")
    print("-" * 60)

    if not args.only_publish and not args.dry_run:
        missing = [(n, testdata_dir / n / f"{n}.zip") for n, _ in items
                   if not (testdata_dir / n / f"{n}.zip").exists()]
        if missing:
            for n, zp in missing:
                print(f"  缺少 zip: gpid={n} -> {zp}")
            sys.exit("请先生成测试数据：python3 scripts/build_lanqiao_all.py")

    if args.dry_run:
        print("DRY RUN：数据与 payload 校验通过，未调用后端。")
        for n, it in items[:20]:
            zp = testdata_dir / n / f"{n}.zip"
            hints = it.get("hints") or []
            print(f"  gpid={n} {it['title'][:30]} diff={it['difficulty']} "
                  f"tl={it['timeLimitMs']} ml={it['memoryLimitMb']} "
                  f"constraints={'Y' if it.get('constraints') else 'N'} hints={len(hints)} "
                  f"sample_in_len={len((it.get('samples') or [{'input': ''}])[0]['input'])} "
                  f"zip={'OK' if zp.exists() else 'MISSING'}")
        if len(items) > 20:
            print(f"  ... 共 {len(items)} 题")
        return

    if args.reset_state:
        save_state(state_path, {})
    state = load_state(state_path)

    s = requests.Session()
    s.headers.update({"User-Agent": "python-oj-import/1.0"})

    summary = []
    failed = []
    for idx, (num, p) in enumerate(items, start=1):
        st = state.get(num, {})
        if st.get("problemId") and st.get("published") and st.get("public"):
            print(f"[{idx}/{len(items)}] gpid={num} 已完成，跳过")
            continue
        problem_id = st.get("problemId")
        print(f"[{idx}/{len(items)}] gpid={num} {p['title'][:40]}", flush=True)
        try:
            existing = get_problem(s, token, problem_id) if problem_id else None
            cur = existing if existing is not None else {}
            if args.only_publish and not existing:
                print(f"    跳过：仅发布模式下未找到已有题目({problem_id})")
                summary.append({"gpid": num, "title": p["title"], "skipped": "no-existing"})
                time.sleep(args.delay)
                continue
            if existing is None:
                zp = testdata_dir / num / f"{num}.zip"
                zip_bytes = zp.read_bytes()
                over = _oversized_files(zp)
                if over:
                    names = ", ".join(f"{n}({sz / 1024 / 1024:.1f}MB)" for n, sz in over)
                    raise RuntimeError(f"含超过 32MB 的文件被服务器拒绝上传：{names}")
                tc_id = upload_testcase(s, token, num, zip_bytes)
                print(f"    testcaseId={tc_id} zip_size={len(zip_bytes)}")
                time.sleep(args.delay / 2)
                problem_id = create_problem(s, token, p)
                print(f"    problemId={problem_id}")
                time.sleep(args.delay / 2)
                hints = p.get("hints") or []
                bind_testcase(s, token, problem_id, tc_id, hints)
                print(f"    已绑定 testcase" + (f" + hints({len(hints)})" if hints else ""))
                st = {"problemId": problem_id, "testcaseId": tc_id,
                      "published": False, "public": False}

            if args.publish and cur.get("status") != "published":
                publish_problem(s, token, problem_id)
                st["published"] = True
                print("    已发布")
            elif args.publish:
                st["published"] = True

            if args.public and cur.get("visibility") != "public":
                set_public(s, token, problem_id)
                st["public"] = True
                print("    已设为公共可见")
            elif args.public:
                st["public"] = True

            state[num] = st
            save_state(state_path, state)
            summary.append({"gpid": num, "title": p["title"], "difficulty": p["difficulty"],
                            "problemId": problem_id, "testcaseId": st.get("testcaseId"),
                            "published": st["published"], "public": st["public"]})
        except Exception as e:
            print(f"    !! 导入失败，本题跳过：{e}")
            summary.append({"gpid": num, "title": p["title"], "skipped": "error",
                            "error": str(e)[:300]})
            failed.append(num)
        time.sleep(args.delay)

    SUMMARY_PATH.parent.mkdir(parents=True, exist_ok=True)
    SUMMARY_PATH.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    ok = len([x for x in summary if "skipped" not in x])
    print("=" * 60)
    print(f"完成：处理 {ok} / {len(summary)} 题")
    if failed:
        print(f"!! 失败 {len(failed)} 题（未写入 state，可修复后重跑补齐）：{sorted(failed, key=int)}")
    print(f"汇总已写入: {SUMMARY_PATH}")


if __name__ == "__main__":
    main()
