#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
批量导入洛谷 NOIP 题目到 OJ 后端，并发布 / 设为公共可见。

题目 JSON 约定：
  * 默认读取整库 problems/luogu_all.json（list 形式，每项含 originId），
    单题 luogu_P<num>.json 不再需要（用 --batch-dir/--json 可回退到旧模式）。
  * item 仅含 OJ 字段：title, type, difficulty, source("Luogu"), tags(["NOIP"]),
    timeLimitMs, memoryLimitMb, statement, constraints, hints, samples
  * 题号从 item.originId（如 "P1158"）推断，无需文件名编码。

流程（与 import_hdu_problems.py 一致）：
    * 题目与用例解耦：先 POST /api/testcases 上传 zip 拿到 testcaseId，
      再 POST /api/problems 建题，PATCH 绑定（并写入 hints），最后 publish + 设为公共可见。
    * 幂等：用 state 文件记录 num -> problemId/testcaseId/已发布/已公共，
      重跑不会重复建题；已建好的题只补齐"发布/公共可见"等缺失步骤。
    * 慢速友好：--delay 控制每题之间的间隔（默认 2s），并对 5xx/网络抖动自动重试。
    * 默认即发布并设为公共可见（--no-publish / --no-public 可关闭）。

前置：测试数据 zip 已在 problems/testdata/luogu/<num>/<num>.zip（build_testdata.py --all-luogu 生成）。

用法：
    OJ_TOKEN=<jwt> python3 scripts/import_luogu_problems.py --base-url https://oj.sicnu.ac.cn --delay 2
    python3 scripts/import_luogu_problems.py --dry-run            # 仅校验 all_json + 本地 zip
    python3 scripts/import_luogu_problems.py --pids 1158 1002      # 只导指定题
"""
import argparse
import glob
import importlib
import io
import json
import os
import re
import sys
import time
import zipfile
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
SCRIPTS_DIR = ROOT / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

BASE_URL = os.environ.get("OJ_BASE_URL", "http://localhost:8081").rstrip("/")
TOKEN = os.environ.get("OJ_TOKEN", "")
TESTDATA_DIR = ROOT / "problems" / "testdata" / "luogu"
STATE_PATH = ROOT / ".workbuddy" / "luogu_import_state.json"
REQUEST_TIMEOUT = 120
DEFAULT_TAGS = ["NOIP"]

# SPJ（特殊判题）题：以标准判题会误杀合法异解，必须走 SPJ。
# SPJ 源码放在 problems/_refs/spj/P<num>.spj.cpp（judger 用 cpp17 编译运行）。
SPJ_PIDS = {"7115", "8866"}
SPJ_DIR = ROOT / "problems" / "_refs" / "spj"
SPJ_LANG = "cpp17"
# 标题里标了“错题”的题直接跳过（疑似错题 / 数据过水等），不导入。
EXCLUDE_TITLE_HINTS = ("错题",)

# 从 luogu_P<num>.json 文件名提取题号
PID_RE = re.compile(r"luogu_P(\d+)\.json$", re.I)


def load_spj_source(num):
    """读取 SPJ 源码；非 SPJ 题或文件缺失返回 None。"""
    if num not in SPJ_PIDS:
        return None
    p = SPJ_DIR / f"P{num}.spj.cpp"
    if not p.exists():
        print(f"  [警告] SPJ 题 P{num} 缺少 SPJ 源码 {p}，将退回标准判题", file=sys.stderr)
        return None
    return p.read_text(encoding="utf-8")


def _tags(p):
    """统一标签：NOIP。"""
    return sorted(set(DEFAULT_TAGS))


def _num_from_path(path):
    m = PID_RE.search(os.path.basename(str(path)))
    return m.group(1) if m else None


def _num_from_origin(p):
    """从题目 JSON 的 originId（如 "P1158"）提取题号。"""
    oid = str(p.get("originId", "") or "")
    m = re.search(r"(\d+)", oid)
    return m.group(1) if m else ""


def _num_of(p):
    """从题目 JSON 取洛谷题号（优先 originId 里的数字，其次文件名/title 中的数字）。"""
    oid = str(p.get("originId", "") or "")
    m = re.search(r"(\d+)", oid)
    if m:
        return m.group(1)
    m = re.search(r"P(\d+)", str(p.get("title", "") or ""))
    if m:
        return m.group(1)
    return ""


def blank_answer(p, num):
    """取填空题(blank)参考答案。首选题目 JSON 的 answer 字段（gen_luogu 已写入、可复核），
    JSON 里没有时才回退到题解文件 P<num>.py 的 ANSWER。"""
    ans = (p.get("answer") or "").strip()
    if ans:
        return ans
    try:
        mod = importlib.import_module(f"problems.solutions.luogu.P{num}")
    except Exception:
        return ""
    return (getattr(mod, "ANSWER", "") or "").strip()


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
    """查询测试数据元数据（含 caseCount），用于上传后确认是否真正解析完成。"""
    try:
        r = s.get(
            f"{BASE_URL}/api/testcases/{tc_id}",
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


def upload_testcase(s, token, num, zip_bytes) -> str:
    name = f"{num}.zip"
    resp = _request(
        s, "post", f"{BASE_URL}/api/testcases",
        headers={"Authorization": f"Bearer {token}"},
        files={"file": (name, io.BytesIO(zip_bytes), "application/zip")},
    )
    tc_id = resp.get("id") if isinstance(resp, dict) else None
    if not tc_id:
        raise RuntimeError(f"上传用例未返回 id: {resp}")
    tc_id = str(tc_id)
    # 上传后显式确认：后端 POST 虽同步完成解压/配对/登记，但这里再 GET 校验
    # 用例数非 0 且与本地 zip 解析一致，确保“上传完成”后再进行建题/绑题下一步。
    expected = _count_zip_pairs(zip_bytes)
    view = get_testcase(s, token, tc_id)
    got = (view or {}).get("caseCount")
    if not got or int(got) <= 0:
        raise RuntimeError(f"上传后校验失败：testcase {tc_id} 用例数为 0/缺失（resp={view}）")
    if expected is not None and int(got) != expected:
        raise RuntimeError(
            f"上传后校验不一致：testcase {tc_id} 服务端用例数 {got} ≠ 本地 zip 解析 {expected}")
    print(f"    上传校验通过：cases={got}")
    return tc_id


def create_problem(s, token, p, sample_in, sample_out, *, answer=None) -> str:
    payload = {
        "title": p["title"],
        "type": p.get("type", "program"),
        "difficulty": p["difficulty"],
        "kind": "asset",
        "manageScope": "admin",
        "assetScope": "public",
        "source": p.get("source", "Luogu"),
        "practiceMode": "acm",
        "timeLimitMs": p["timeLimitMs"],
        "memoryLimitMb": p["memoryLimitMb"],
        "tags": _tags(p),
        "statement": p["statement"],
        "constraints": p.get("constraints", ""),
        "samples": p.get("samples", [{"input": sample_in, "output": sample_out}]),
    }
    # 填空题：用 answer 字符串比对，下发 blankConfig。
    # 浮点题一律不使用 SPJ，按题面「保留 k 位小数」走标准逐字符比对。
    if p.get("type") == "blank":
        ans = answer if answer is not None else blank_answer(p, _num_of(p))
        payload["answer"] = ans
        payload["blankConfig"] = {
            "answer": ans,
            "caseSensitive": False,
            "trimWhitespace": True,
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


def bind_testcase(s, token, problem_id, testcase_id, hints, *, spj_code=None, spj_lang=SPJ_LANG):
    # hints 只能经 PATCH 写入（ProblemService.create 不读 hints 字段）
    # SPJ 题：同一 PATCH 内附带 checkerType/spjCode/spjLanguage
    payload = {"testcaseId": testcase_id, "hints": hints or []}
    if spj_code:
        payload["checkerType"] = "spj"
        payload["spjCode"] = spj_code
        payload["spjLanguage"] = spj_lang
    _request(
        s, "patch", f"{BASE_URL}/api/problems/{problem_id}",
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
        json=payload,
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


def _zip_path(testdata_dir, num):
    """用例 zip 放在 testdata/luogu/<num>/<num>.zip。"""
    return testdata_dir / num / f"{num}.zip"


def _oversized_files(zp, limit=32 * 1024 * 1024):
    """返回 zip 内超过 limit 字节的文件列表 [(name, size), ...]。"""
    try:
        z = zipfile.ZipFile(zp)
    except Exception:
        return []
    return [(zi.filename, zi.file_size) for zi in z.infolist() if zi.file_size > limit]


def main():
    global BASE_URL
    ap = argparse.ArgumentParser(description="批量导入洛谷 NOIP 题目（含发布/公共可见）")
    ap.add_argument("--token", default="", help="管理员 JWT；也可通过 OJ_TOKEN 环境变量传入")
    ap.add_argument("--base-url", default=BASE_URL, help="后端地址，默认 http://localhost:8081")
    ap.add_argument("--json", default=None, help="单题 JSON 路径（从文件名推断题号）")
    ap.add_argument("--batch-dir", default=None,
                    help="批量目录，遍历其中所有 luogu_P*.json（默认 problems/）")
    ap.add_argument("--all-json", nargs="?", const=str(ROOT / "problems" / "luogu_all.json"),
                    default=None,
                    help="整库 JSON（list 形式，每项含 originId）。默认 problems/luogu_all.json；"
                         "指定后忽略 --batch-dir/--json，单题 luogu_P*.json 不再需要")
    ap.add_argument("--testdata-dir", default=str(TESTDATA_DIR), help="测试数据根目录")
    ap.add_argument("--state", default=str(STATE_PATH), help="幂等 state 文件路径")
    ap.add_argument("--pids", nargs="*", default=None, help="只处理指定题号（如 1158 或 P1158）")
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
    # 未显式指定任何源时，默认使用整库 luogu_all.json
    if not (args.all_json or args.batch_dir or args.json):
        args.all_json = str(ROOT / "problems" / "luogu_all.json")
    state_path = Path(args.state)

    token = args.token or TOKEN
    if not token and not args.dry_run:
        sys.exit("缺少 JWT：请设置环境变量 OJ_TOKEN 或传 --token（在浏览器登录后从请求头拷贝 Bearer token）。")

    # 收集待处理项：(num, item)
    items = []
    if args.all_json:
        p = Path(args.all_json)
        if not p.exists():
            sys.exit(f"all_json 不存在: {p}")
        try:
            arr = json.loads(p.read_text(encoding="utf-8"))
        except Exception as e:
            sys.exit(f"无法解析 all_json {p}: {e}")
        if not isinstance(arr, list):
            sys.exit(f"all_json 必须是 list，实际 {type(arr).__name__}")
        skipped_wrong = 0
        for it in arr:
            num = _num_from_origin(it)
            if not num:
                print(f"  跳过无 originId 的项: {it.get('title','?')}", file=sys.stderr)
                continue
            title = it.get("title") or ""
            if any(h in title for h in EXCLUDE_TITLE_HINTS):
                skipped_wrong += 1
                print(f"  跳过疑似错题: {title}")
                continue
            items.append((num, it))
        print(f"已从 all_json 载入 {len(items)} 题: {p}"
              + (f"（排除疑似错题 {skipped_wrong} 题）" if skipped_wrong else ""))
    elif args.batch_dir:
        for path in sorted(glob.glob(os.path.join(args.batch_dir, "luogu_P*.json"))):
            num = _num_from_path(path)
            if not num:
                continue
            try:
                arr = json.loads(Path(path).read_text(encoding="utf-8"))
                item = arr[0] if isinstance(arr, list) else arr
            except Exception as e:
                print(f"  跳过无法解析 {path}: {e}", file=sys.stderr)
                continue
            title = item.get("title") or ""
            if any(h in title for h in EXCLUDE_TITLE_HINTS):
                print(f"  跳过疑似错题: {title}")
                continue
            items.append((num, item))
    elif args.json:
        path = Path(args.json)
        num = _num_from_path(path) or "0"
        arr = json.loads(path.read_text(encoding="utf-8"))
        item = arr[0] if isinstance(arr, list) else arr
        title = item.get("title") or ""
        if any(h in title for h in EXCLUDE_TITLE_HINTS):
            sys.exit(f"该单题标记为疑似错题，已跳过：{title}")
        items.append((num, item))
    else:
        sys.exit("需指定 --all-json / --batch-dir 或 --json")

    if args.pids:
        wanted = set()
        for p in args.pids:
            for part in p.replace(",", " ").split():
                wanted.add(part.lstrip("P"))
        items = [(n, it) for n, it in items if n in wanted]
    items.sort(key=lambda x: int(x[0]))

    testdata_dir = Path(args.testdata_dir)
    print(f"目标服务: {BASE_URL}")
    print(f"题目数: {len(items)}")
    print(f"测试数据目录: {testdata_dir}")
    print(f"标签: {DEFAULT_TAGS}")
    print(f"发布: {args.publish}  公共可见: {args.public}  仅发布: {args.only_publish}  间隔: {args.delay}s")
    print("-" * 60)

    if not args.only_publish and not args.dry_run:
        missing = []
        for num, p in items:
            # 填空题(blank)无需测试数据 zip（答案比对），跳过
            if p.get("type") == "blank":
                continue
            zp = _zip_path(testdata_dir, num)
            if not zp.exists():
                missing.append((num, zp))
        if missing:
            for num, zp in missing:
                print(f"  缺少 zip: num={num} -> {zp}")
            sys.exit("请先生成测试数据：python3 scripts/build_testdata.py --all-luogu")

    if args.dry_run:
        print("DRY RUN：数据与 payload 校验通过，未调用后端。")
        spj_count = 0
        for num, p in items[:20]:
            samples = p.get("samples") or [{"input": "", "output": ""}]
            tags = _tags(p)
            zp = _zip_path(testdata_dir, num)
            typ = p.get("type", "program")
            is_spj = num in SPJ_PIDS and load_spj_source(num) is not None
            if is_spj:
                spj_count += 1
            extra = f" answer={'Y' if (p.get('answer') or '').strip() else 'N'}" if typ == "blank" else ""
            print(f"  num={num} title={p['title'][:30]} diff={p['difficulty']} "
                  f"type={typ} judge={'spj' if is_spj else 'standard'} hints_len={len(p.get('hints') or '')} "
                  f"sample_in_len={len(samples[0]['input'])} "
                  f"zip={'OK' if (typ=='blank' or zp.exists()) else 'MISSING'}{extra}")
        if len(items) > 20:
            print(f"  ... 共 {len(items)} 题（仅显示前 20；其中 SPJ {spj_count}+ 题）")
        print(f"导入集题数（已排除疑似错题）= {len(items)}；SPJ 题={sorted(SPJ_PIDS & {n for n,_ in items})}")
        return

    if args.reset_state:
        save_state(state_path, {})
    state = load_state(state_path)

    s = requests.Session()
    s.headers.update({"User-Agent": "python-oj-import/1.0"})

    summary = []
    failed = []
    for idx, (num, p) in enumerate(items, start=1):
        st = state.get(str(num), {})
        # 已完成（已建题+已发布+已公开）的题直接跳过：不发任何请求、不 sleep，减轻服务器压力
        if st.get("problemId") and st.get("published") and st.get("public"):
            print(f"[{idx}/{len(items)}] num={num} 已完成，跳过")
            continue
        problem_id = st.get("problemId")
        tc_id = st.get("testcaseId")

        print(f"[{idx}/{len(items)}] num={num} {p['title'][:40]}", flush=True)

        try:
            is_blank = p.get("type") == "blank"
            if is_blank:
                print(f"    [blank 填空题] 答案比对，无测试数据 zip")

            existing = get_problem(s, token, problem_id) if problem_id else None
            cur = existing if existing is not None else {}
            if args.only_publish and not existing:
                print(f"    跳过：仅发布模式下未找到已有题目({problem_id})")
                summary.append({"num": num, "title": p["title"], "skipped": "no-existing"})
                time.sleep(args.delay)
                continue
            if existing is None:
                if is_blank:
                    # 填空题：无测试数据，直接建题并下发 answer/blankConfig
                    samples = p.get("samples") or [{"input": "", "output": ""}]
                    problem_id = create_problem(
                        s, token, p, samples[0]["input"], samples[0]["output"],
                        answer=blank_answer(p, num),
                    )
                    print(f"    problemId={problem_id} (blank)")
                    tc_id = None
                    st = {"problemId": problem_id, "testcaseId": None,
                          "published": False, "public": False}
                else:
                    zp = _zip_path(testdata_dir, num)
                    zip_bytes = zp.read_bytes()
                    # 32MB 单文件上限防护：提前跳过，避免整轮崩溃
                    over = _oversized_files(zp)
                    if over:
                        names = ", ".join(f"{n}({sz/1024/1024:.1f}MB)" for n, sz in over)
                        raise RuntimeError(f"含超过 32MB 的文件被服务器拒绝上传：{names}")
                    tc_id = upload_testcase(s, token, num, zip_bytes)
                    print(f"    testcaseId={tc_id} zip_size={len(zip_bytes)}")
                    time.sleep(args.delay / 2)
                    samples = p.get("samples") or [{"input": "", "output": ""}]
                    problem_id = create_problem(
                        s, token, p, samples[0]["input"], samples[0]["output"],
                    )
                    print(f"    problemId={problem_id}")
                    time.sleep(args.delay / 2)
                    hints = p.get("hints") or []
                    spj_code = load_spj_source(num)
                    bind_testcase(s, token, problem_id, tc_id, hints, spj_code=spj_code)
                    judge_label = f" + SPJ({SPJ_LANG})" if spj_code else ""
                    print(f"    已绑定 testcase" + (f" + hints({len(hints)})" if hints else "") + judge_label)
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

            state[str(num)] = st
            save_state(state_path, state)
            summary.append({
                "num": num, "title": p["title"], "difficulty": p["difficulty"],
                "problemId": problem_id, "testcaseId": tc_id,
                "published": st["published"], "public": st["public"],
            })
        except Exception as e:
            print(f"    !! 导入失败，本题跳过：{e}")
            summary.append({"num": num, "title": p["title"], "skipped": "error",
                            "error": str(e)[:300]})
            failed.append(num)
        time.sleep(args.delay)

    out_path = ROOT / ".workbuddy" / "luogu_import_summary.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    ok = len([x for x in summary if "skipped" not in x])
    print("=" * 60)
    print(f"完成：处理 {ok} / {len(summary)} 题")
    if failed:
        print(f"!! 失败 {len(failed)} 题（未写入 state，可修复后重跑补齐）：{sorted(failed, key=lambda x: int(x))}")
    print(f"汇总已写入: {out_path}")


if __name__ == "__main__":
    main()
