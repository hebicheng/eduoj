#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
批量导入 HDU vol.11 题目到 OJ 后端，并发布 / 设为公共可见。

生产环境用法（一条命令即可）：
    OJ_TOKEN=<jwt> python3 scripts/import_hdu_problems.py \
        --base-url https://oj.sicnu.ac.cn \
        --state /tmp/prod_hdu_state.json \
        --delay 2

说明：
    * 鉴权只支持 JWT（环境变量 OJ_TOKEN，或参数 --token）。
      后端登录需要滑动验证码（aj.captcha），脚本不内置破解，请由管理员
      在浏览器登录后从请求头拷贝 Authorization 的 Bearer token 传入。
    * 题目与用例解耦：先 POST /api/testcases 上传 zip 拿到 testcaseId，
      再 POST /api/problems 建题，PATCH 绑定（并写入 hints），最后 publish + 设为公共可见。
    * 每题默认打标签 ["基础", "HDU"]（与题面自带 tags 合并去重）。
    * 幂等：用 state 文件记录 originId -> problemId/testcaseId/已发布/已公共，
      重跑不会重复建题；已建好的题只补齐"发布/公共可见"等缺失步骤。
    * 慢速友好：--delay 控制每题之间的间隔（默认 2s），并对 5xx/网络抖动自动重试，
      适合配置不高的生产服务器，避免压垮。
    * 默认即发布并设为公共可见（--no-publish / --no-public 可关闭）。

前置：先生成测试数据 zip（build_testdata.py --origin hdu --all）。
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
BASE_URL = os.environ.get("OJ_BASE_URL", "http://localhost:8081").rstrip("/")
TOKEN = os.environ.get("OJ_TOKEN", "")
JSON_PATH = ROOT / "problems" / "hdu_vol11.json"
TESTDATA_DIR = ROOT / "problems" / "testdata" / "hdu"
STATE_PATH = ROOT / ".workbuddy" / "hdu_import_state.json"
REQUEST_TIMEOUT = 120
DEFAULT_TAGS = ["基础", "HDU"]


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


def upload_testcase(s, token, pid, zip_bytes) -> str:
    name = f"{pid}.zip"
    resp = _request(
        s, "post", f"{BASE_URL}/api/testcases",
        headers={"Authorization": f"Bearer {token}"},
        files={"file": (name, io.BytesIO(zip_bytes), "application/zip")},
    )
    tc_id = resp.get("id") if isinstance(resp, dict) else None
    if not tc_id:
        raise RuntimeError(f"上传用例未返回 id: {resp}")
    return str(tc_id)


def create_problem(s, token, p, sample_in, sample_out) -> str:
    payload = {
        "title": p["title"],
        "type": p.get("type", "program"),
        "difficulty": p["difficulty"],
        "kind": "asset",
        "manageScope": "admin",
        "assetScope": "public",
        "source": p.get("source", "HDU"),
        "practiceMode": "acm",
        "timeLimitMs": p["timeLimitMs"],
        "memoryLimitMb": p["memoryLimitMb"],
        "tags": sorted(set((p.get("tags") or []) + DEFAULT_TAGS)),
        "statement": p["statement"],
        "inputDescription": p["inputDescription"],
        "outputDescription": p["outputDescription"],
        "constraints": p.get("constraints", ""),
        "samples": p.get("samples", [{"input": sample_in, "output": sample_out}]),
    }
    resp = _request(
        s, "post", f"{BASE_URL}/api/problems",
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
        json=payload,
    )
    problem_id = resp.get("id") if isinstance(resp, dict) else None
    if not problem_id:
        raise RuntimeError(f"创建题目未返回 id: {resp}")
    return str(problem_id)


def bind_testcase(s, token, problem_id, testcase_id, hints):
    # hints 只能经 PATCH 写入（ProblemService.create 不读 hints 字段）
    _request(
        s, "patch", f"{BASE_URL}/api/problems/{problem_id}",
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
        json={"testcaseId": testcase_id, "hints": hints or []},
    )


def publish_problem(s, token, problem_id):
    _request(
        s, "post", f"{BASE_URL}/api/problems/{problem_id}/publish",
        headers={"Authorization": f"Bearer {token}"},
    )


def set_public(s, token, problem_id):
    _request(
        s, "post", f"{BASE_URL}/api/problems/{problem_id}/public-visibility",
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
        json={"publicVisible": True},
    )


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


def main():
    global BASE_URL
    ap = argparse.ArgumentParser(description="批量导入 HDU vol.11 题目（含发布/公共可见）")
    ap.add_argument("--token", default="", help="管理员 JWT；也可通过 OJ_TOKEN 环境变量传入")
    ap.add_argument("--base-url", default=BASE_URL, help="后端地址，默认 http://localhost:8081")
    ap.add_argument("--json", default=str(JSON_PATH), help="题目 JSON 路径")
    ap.add_argument("--testdata-dir", default=str(TESTDATA_DIR), help="测试数据根目录")
    ap.add_argument("--state", default=str(STATE_PATH), help="幂等 state 文件路径")
    ap.add_argument("--start", type=int, default=0, help="起始 originId（含）")
    ap.add_argument("--end", type=int, default=9999, help="结束 originId（含）")
    ap.add_argument("--no-publish", dest="publish", action="store_false", help="不发布")
    ap.add_argument("--no-public", dest="public", action="store_false", help="不设为公共可见")
    ap.add_argument("--only-publish", action="store_true",
                    help="跳过建题/绑用例，仅对已有题目补齐发布+公共可见")
    ap.add_argument("--reset-state", action="store_true", help="清空 state 后全量重建")
    ap.add_argument("--dry-run", action="store_true", help="仅校验数据与 payload，不调用后端")
    ap.add_argument("--delay", type=float, default=2.0,
                    help="每题之间的间隔秒数（低配服务器请调大，如 2~5）")
    args = ap.parse_args()

    BASE_URL = args.base_url.rstrip("/")
    state_path = Path(args.state)

    token = args.token or TOKEN
    if not token and not args.dry_run:
        sys.exit("缺少 JWT：请设置环境变量 OJ_TOKEN 或传 --token（在浏览器登录后从请求头拷贝 Bearer token）。")

    json_path = Path(args.json)
    if not json_path.exists():
        sys.exit(f"找不到题目文件: {json_path}")
    problems = json.loads(json_path.read_text(encoding="utf-8"))
    if not isinstance(problems, list):
        sys.exit(f"{json_path} 顶层应为列表")

    testdata_dir = Path(args.testdata_dir)
    selected = [p for p in problems if args.start <= int(p.get("originId", 0)) <= args.end]
    selected.sort(key=lambda p: int(p["originId"]))

    print(f"目标服务: {BASE_URL}")
    print(f"题目数: {len(selected)} (来源 JSON: {len(problems)})")
    print(f"测试数据目录: {testdata_dir}")
    print(f"标签: 题面自带 + {DEFAULT_TAGS}")
    print(f"发布: {args.publish}  公共可见: {args.public}  仅发布: {args.only_publish}  间隔: {args.delay}s")
    print("-" * 60)

    if not args.only_publish:
        missing = []
        for p in selected:
            pid = int(p["originId"])
            zp = testdata_dir / str(pid) / f"{pid}.zip"
            if not zp.exists():
                missing.append((pid, zp))
        if missing:
            for pid, zp in missing:
                print(f"  缺少 zip: pid={pid} -> {zp}")
            sys.exit("请先生成测试数据：python3 scripts/build_testdata.py --origin hdu --all")

    if args.dry_run:
        print("DRY RUN：数据与 payload 校验通过，未调用后端。")
        for p in selected[:3]:
            pid = int(p["originId"])
            samples = p.get("samples") or [{"input": "", "output": ""}]
            tags = sorted(set((p.get("tags") or []) + DEFAULT_TAGS))
            print(f"  pid={pid} title={p['title'][:40]} diff={p['difficulty']} "
                  f"tags={tags} hints={p.get('hints')} sample_in_len={len(samples[0]['input'])}")
        return

    if args.reset_state:
        save_state(state_path, {})
    state = load_state(state_path)

    s = requests.Session()
    s.headers.update({"User-Agent": "python-oj-import/1.0"})

    summary = []
    for idx, p in enumerate(selected, start=1):
        pid = int(p["originId"])
        st = state.get(str(pid), {})
        problem_id = st.get("problemId")
        tc_id = st.get("testcaseId")

        print(f"[{idx}/{len(selected)}] pid={pid} {p['title'][:40]}", flush=True)

        existing = get_problem(s, token, problem_id) if problem_id else None
        cur = existing if existing is not None else {}
        if args.only_publish and not existing:
            print(f"    跳过：仅发布模式下未找到已有题目({problem_id})")
            summary.append({"originId": pid, "title": p["title"], "skipped": "no-existing"})
            time.sleep(args.delay)
            continue
        if existing is None:
            zp = testdata_dir / str(pid) / f"{pid}.zip"
            zip_bytes = zp.read_bytes()
            tc_id = upload_testcase(s, token, pid, zip_bytes)
            print(f"    testcaseId={tc_id} zip_size={len(zip_bytes)}")
            time.sleep(args.delay / 2)
            samples = p.get("samples") or [{"input": "", "output": ""}]
            problem_id = create_problem(s, token, p, samples[0]["input"], samples[0]["output"])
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
            print(f"    已发布")
        elif args.publish:
            st["published"] = True

        if args.public and cur.get("visibility") != "public":
            set_public(s, token, problem_id)
            st["public"] = True
            print(f"    已设为公共可见")
        elif args.public:
            st["public"] = True

        state[str(pid)] = st
        save_state(state_path, state)
        summary.append({
            "originId": pid, "title": p["title"], "difficulty": p["difficulty"],
            "problemId": problem_id, "testcaseId": tc_id,
            "published": st["published"], "public": st["public"],
        })
        time.sleep(args.delay)

    out_path = ROOT / ".workbuddy" / "hdu_import_summary.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    ok = len([x for x in summary if "skipped" not in x])
    print("=" * 60)
    print(f"完成：处理 {ok} / {len(summary)} 题")
    print(f"汇总已写入: {out_path}")


if __name__ == "__main__":
    main()
