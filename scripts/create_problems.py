#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
批量创建题目脚本（EduOJ / OJ-New）

流程：
  1. 管理员登录，拿到 Bearer token
  2. 为每道题生成 5 组"正确"测试用例（x.in / x.out）
  3. 把用例打成 zip（1.in..5.in, 1.out..5.out），并落盘到 WORKDIR 便于检查
  4. POST /api/testcases 上传 zip，拿到 testcaseId
  5. POST /api/problems 创建题目并直接绑定 testcaseId
  6.（可选）POST /api/problems/{id}/publish 发布

题目：5 道编程题（program）+ 5 道函数题（function）。
所有预期输出 x.out 由下方 Python 参考解实时计算，保证用例正确。

运行前请确认后端已在 BASE_URL 启动、且 judger 可达（上传用例时会尝试同步判题机）。
运行方式：
    python3 scripts/create_problems.py
可调环境变量：OJ_BASE_URL / OJ_ADMIN_USER / OJ_ADMIN_PASS / OJ_PUBLISH / OJ_WORKDIR
"""

import io
import os
import sys
import zipfile

try:
    import requests
except ImportError:
    sys.exit("缺少依赖 requests，请先执行: pip install requests")

# ───────────────────────────── 可配置项 ─────────────────────────────
BASE_URL = os.environ.get("OJ_BASE_URL", "http://localhost:8081").rstrip("/")
ADMIN_USER = os.environ.get("OJ_ADMIN_USER", "super")
ADMIN_PASS = os.environ.get("OJ_ADMIN_PASS", "admin123")
PUBLISH = os.environ.get("OJ_PUBLISH", "1") == "1"   # 创建后是否发布
WORKDIR = os.environ.get("OJ_WORKDIR", "/tmp/oj_seed")  # zip 中间产物存放目录
REQUEST_TIMEOUT = 30  # 秒

# ───────────────────────────── 参考解（保证 x.out 正确）─────────────────────────────
# 输入为原始 stdin 文本，输出为原始 stdout 文本（脚本会补换行）。

def ref_add(s: str) -> str:
    a, b = map(int, s.split())
    return str(a + b)

def ref_max2(s: str) -> str:
    a, b = map(int, s.split())
    return str(max(a, b))

def ref_fact(s: str) -> str:
    n = int(s.strip())
    r = 1
    for i in range(2, n + 1):
        r *= i
    return str(r)

def ref_fib(s: str) -> str:
    n = int(s.strip())
    a, b = 0, 1
    for _ in range(n):
        a, b = b, a + b
    return str(a)

def ref_sum(s: str) -> str:
    parts = s.split()
    n = int(parts[0]) if parts else 0
    arr = list(map(int, parts[1:1 + n]))
    return str(sum(arr))


# ───────────────────────────── 函数题模板 ─────────────────────────────
# 评测时拼接顺序：wrapperPre + 用户代码 + wrapperPost。
# 模板中的函数名必须与 wrapperPost 调用的函数名一致。

TEMPLATES = {
    "add": {
        "cpp17": {
            "skeleton": "int add(int a, int b) {\n    // TODO: 返回 a + b\n    return 0;\n}",
            "wrapperPre": "#include <iostream>\nusing namespace std;",
            "wrapperPost": "int main() {\n    int a, b;\n    cin >> a >> b;\n    cout << add(a, b) << endl;\n    return 0;\n}",
        },
        "python3": {
            "skeleton": "def add(a, b):\n    # TODO: 返回 a + b\n    return 0",
            "wrapperPre": "",
            "wrapperPost": "if __name__ == \"__main__\":\n    import sys\n    data = sys.stdin.read().split()\n    if data:\n        a, b = int(data[0]), int(data[1])\n        print(add(a, b))",
        },
    },
    "maxTwo": {
        "cpp17": {
            "skeleton": "int maxTwo(int a, int b) {\n    // TODO: 返回 a 和 b 中的较大值\n    return 0;\n}",
            "wrapperPre": "#include <iostream>\nusing namespace std;",
            "wrapperPost": "int main() {\n    int a, b;\n    cin >> a >> b;\n    cout << maxTwo(a, b) << endl;\n    return 0;\n}",
        },
        "python3": {
            "skeleton": "def max_two(a, b):\n    # TODO: 返回 a 和 b 中的较大值\n    return 0",
            "wrapperPre": "",
            "wrapperPost": "if __name__ == \"__main__\":\n    import sys\n    data = sys.stdin.read().split()\n    if data:\n        a, b = int(data[0]), int(data[1])\n        print(max_two(a, b))",
        },
    },
    "factorial": {
        "cpp17": {
            "skeleton": "long long factorial(int n) {\n    // TODO: 返回 n!（n >= 0）\n    return 1;\n}",
            "wrapperPre": "#include <iostream>\nusing namespace std;",
            "wrapperPost": "int main() {\n    int n;\n    cin >> n;\n    cout << factorial(n) << endl;\n    return 0;\n}",
        },
        "python3": {
            "skeleton": "def factorial(n):\n    # TODO: 返回 n!（n >= 0）\n    return 1",
            "wrapperPre": "",
            "wrapperPost": "if __name__ == \"__main__\":\n    import sys\n    data = sys.stdin.read().split()\n    if data:\n        n = int(data[0])\n        print(factorial(n))",
        },
    },
    "fib": {
        "cpp17": {
            "skeleton": "long long fib(int n) {\n    // TODO: 返回第 n 项斐波那契数（fib(0)=0, fib(1)=1）\n    return 0;\n}",
            "wrapperPre": "#include <iostream>\nusing namespace std;",
            "wrapperPost": "int main() {\n    int n;\n    cin >> n;\n    cout << fib(n) << endl;\n    return 0;\n}",
        },
        "python3": {
            "skeleton": "def fib(n):\n    # TODO: 返回第 n 项斐波那契数（fib(0)=0, fib(1)=1）\n    return 0",
            "wrapperPre": "",
            "wrapperPost": "if __name__ == \"__main__\":\n    import sys\n    data = sys.stdin.read().split()\n    if data:\n        n = int(data[0])\n        print(fib(n))",
        },
    },
    "sumArray": {
        "cpp17": {
            "skeleton": "long long sumArray(int n, const int* arr) {\n    // TODO: 返回数组 arr 前 n 个元素之和\n    long long s = 0;\n    for (int i = 0; i < n; i++) s += arr[i];\n    return s;\n}",
            "wrapperPre": "#include <iostream>\n#include <vector>\nusing namespace std;",
            "wrapperPost": "int main() {\n    int n;\n    cin >> n;\n    vector<int> arr(n);\n    for (int i = 0; i < n; i++) cin >> arr[i];\n    cout << sumArray(n, arr.data()) << endl;\n    return 0;\n}",
        },
        "python3": {
            "skeleton": "def sum_array(n, arr):\n    # TODO: 返回数组 arr 前 n 个元素之和\n    return 0",
            "wrapperPre": "",
            "wrapperPost": "if __name__ == \"__main__\":\n    import sys\n    data = sys.stdin.read().split()\n    if data:\n        n = int(data[0])\n        arr = list(map(int, data[1:1 + n]))\n        print(sum_array(n, arr))",
        },
    },
}


# ───────────────────────────── 题目定义 ─────────────────────────────
# 每道题：标题、难度、类型、题面信息、参考解、5 组输入、函数模板键（仅函数题）。
# 函数题与编程题复用同一套计算逻辑，确保测试数据一致且正确。

PROBLEMS = [
    # ───── 编程题 ×5 ─────
    {
        "key": "add", "type": "program", "title": "A + B（编程题）", "difficulty": "easy",
        "statement": r"读入两个整数 $a$ 和 $b$，输出它们的和。",
        "inputDescription": r"一行，包含两个用空格分隔的整数 $a$、$b$。",
        "outputDescription": r"一行，一个整数，表示 $a + b$。",
        "constraints": r"$$-10^9 \le a, b \le 10^9$$",
        "ref": ref_add,
        "cases": ["1 2", "0 0", "-5 5", "100 200", "999 1"],
    },
    {
        "key": "maxTwo", "type": "program", "title": "两数最大值（编程题）", "difficulty": "easy",
        "statement": r"读入两个整数 $a$ 和 $b$，输出其中的较大值。",
        "inputDescription": r"一行，包含两个用空格分隔的整数 $a$、$b$。",
        "outputDescription": r"一行，一个整数，表示 $\max(a, b)$。",
        "constraints": r"$$-10^9 \le a, b \le 10^9$$",
        "ref": ref_max2,
        "cases": ["3 7", "-1 -9", "0 5", "10 10", "-100 100"],
    },
    {
        "key": "factorial", "type": "program", "title": "阶乘（编程题）", "difficulty": "easy",
        "statement": r"读入一个非负整数 $n$，输出 $n$ 的阶乘 $n!$。",
        "inputDescription": r"一行，一个整数 $n$。",
        "outputDescription": r"一行，一个整数，表示 $n!$。",
        "constraints": r"$$0 \le n \le 12$$",
        "ref": ref_fact,
        "cases": ["0", "1", "5", "10", "12"],
    },
    {
        "key": "fib", "type": "program", "title": "斐波那契第 n 项（编程题）", "difficulty": "mid",
        "statement": r"读入一个非负整数 $n$，输出斐波那契数列的第 $n$ 项（$\operatorname{fib}(0)=0,\ \operatorname{fib}(1)=1$）。",
        "inputDescription": r"一行，一个整数 $n$。",
        "outputDescription": r"一行，一个整数，表示 $\operatorname{fib}(n)$。",
        "constraints": r"$$0 \le n \le 20$$",
        "ref": ref_fib,
        "cases": ["0", "1", "5", "10", "20"],
    },
    {
        "key": "sumArray", "type": "program", "title": "数组求和（编程题）", "difficulty": "easy",
        "statement": r"先读入数组长度 $n$，再读入 $n$ 个整数，输出这 $n$ 个整数之和。",
        "inputDescription": r"第一行一个整数 $n$；第二行 $n$ 个用空格分隔的整数。",
        "outputDescription": r"一行，一个整数，表示数组元素之和。",
        "constraints": r"$$0 \le n \le 100$；$-10^4 \le \text{arr}[i] \le 10^4$$",
        "ref": ref_sum,
        "cases": ["3\n1 2 3", "1\n5", "5\n-1 -2 -3 -4 -5", "4\n10 20 30 40", "0\n"],
    },
    # ───── 函数题 ×5 ─────
    {
        "key": "add", "type": "function", "title": "实现 add 函数", "difficulty": "easy",
        "statement": r"实现函数 `int add(int a, int b)`，返回 $a + b$。",
        "inputDescription": r"一行，两个用空格分隔的整数 $a$、$b$（由评测框架读入并传入函数）。",
        "outputDescription": r"一行，一个整数，即 $a + b$。",
        "constraints": r"$$-10^9 \le a, b \le 10^9$$",
        "ref": ref_add,
        "cases": ["1 2", "0 0", "-5 5", "100 200", "999 1"],
    },
    {
        "key": "maxTwo", "type": "function", "title": "实现 maxTwo 函数", "difficulty": "easy",
        "statement": r"实现函数 `int maxTwo(int a, int b)`，返回 $a$ 和 $b$ 中的较大值。",
        "inputDescription": r"一行，两个用空格分隔的整数 $a$、$b$。",
        "outputDescription": r"一行，一个整数，即 $\max(a, b)$。",
        "constraints": r"$$-10^9 \le a, b \le 10^9$$",
        "ref": ref_max2,
        "cases": ["3 7", "-1 -9", "0 5", "10 10", "-100 100"],
    },
    {
        "key": "factorial", "type": "function", "title": "实现 factorial 函数", "difficulty": "easy",
        "statement": r"实现函数 `long long factorial(int n)`，返回 $n!$（$n \ge 0$）。",
        "inputDescription": r"一行，一个整数 $n$。",
        "outputDescription": r"一行，一个整数，即 $n!$。",
        "constraints": r"$$0 \le n \le 12$$",
        "ref": ref_fact,
        "cases": ["0", "1", "5", "10", "12"],
    },
    {
        "key": "fib", "type": "function", "title": "实现 fib 函数", "difficulty": "mid",
        "statement": r"实现函数 `long long fib(int n)`，返回第 $n$ 项斐波那契数（$\operatorname{fib}(0)=0,\ \operatorname{fib}(1)=1$）。",
        "inputDescription": r"一行，一个整数 $n$。",
        "outputDescription": r"一行，一个整数，即 $\operatorname{fib}(n)$。",
        "constraints": r"$$0 \le n \le 20$$",
        "ref": ref_fib,
        "cases": ["0", "1", "5", "10", "20"],
    },
    {
        "key": "sumArray", "type": "function", "title": "实现 sumArray 函数", "difficulty": "easy",
        "statement": r"实现函数 `long long sumArray(int n, const int* arr)`，返回数组前 $n$ 个元素之和。",
        "inputDescription": r"第一行一个整数 $n$；第二行 $n$ 个整数（由评测框架读入并传入函数）。",
        "outputDescription": r"一行，一个整数，即数组元素之和。",
        "constraints": r"$$0 \le n \le 100$；$-10^4 \le \text{arr}[i] \le 10^4$$",
        "ref": ref_sum,
        "cases": ["3\n1 2 3", "1\n5", "5\n-1 -2 -3 -4 -5", "4\n10 20 30 40", "0\n"],
    },
]


# ───────────────────────────── HTTP 辅助 ─────────────────────────────

def _check(resp):
    if resp.status_code >= 400:
        sys.exit(f"请求失败 {resp.status_code}: {resp.url}\n{resp.text[:2000]}")
    try:
        body = resp.json()
    except Exception:
        sys.exit(f"响应不是 JSON: {resp.text[:500]}")
    if isinstance(body, dict) and "data" in body:
        return body["data"]
    return body


def login():
    resp = requests.post(
        f"{BASE_URL}/api/auth/login",
        json={"username": ADMIN_USER, "password": ADMIN_PASS},
        timeout=REQUEST_TIMEOUT,
    )
    data = _check(resp)
    token = data.get("token")
    if not token:
        sys.exit(f"登录成功但未返回 token，响应: {data}")
    return token


def upload_testcase(token, zip_bytes, zip_name):
    resp = requests.post(
        f"{BASE_URL}/api/testcases",
        headers={"Authorization": f"Bearer {token}"},
        files={"file": (zip_name, zip_bytes, "application/zip")},
        timeout=REQUEST_TIMEOUT,
    )
    data = _check(resp)
    tc_id = data.get("id")
    if not tc_id:
        sys.exit(f"上传用例成功但未返回 id，响应: {data}")
    return tc_id


def create_problem(token, payload):
    resp = requests.post(
        f"{BASE_URL}/api/problems",
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
        json=payload,
        timeout=REQUEST_TIMEOUT,
    )
    data = _check(resp)
    pid = data.get("id")
    if pid is None:
        sys.exit(f"创建题目成功但未返回 id，响应: {data}")
    return pid


def publish_problem(token, pid):
    resp = requests.post(
        f"{BASE_URL}/api/problems/{pid}/publish",
        headers={"Authorization": f"Bearer {token}"},
        timeout=REQUEST_TIMEOUT,
    )
    return _check(resp)


# ───────────────────────────── 用例 zip 生成 ─────────────────────────────

def build_zip(ref, cases):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for i, raw_in in enumerate(cases, start=1):
            in_text = raw_in if raw_in.endswith("\n") else raw_in + "\n"
            out_text = ref(raw_in)
            out_text = out_text if out_text.endswith("\n") else out_text + "\n"
            zf.writestr(f"{i}.in", in_text)
            zf.writestr(f"{i}.out", out_text)
    return buf.getvalue()


# ───────────────────────────── 主流程 ─────────────────────────────

def main():
    os.makedirs(WORKDIR, exist_ok=True)
    print(f"目标服务: {BASE_URL}")
    print(f"管理员账号: {ADMIN_USER}")
    print(f"zip 落盘目录: {WORKDIR}")
    print(f"创建后自动发布: {PUBLISH}")
    print("-" * 60)

    token = login()
    print("✓ 登录成功，已获取 token")

    created = []
    for idx, p in enumerate(PROBLEMS, start=1):
        key, ptype, title = p["key"], p["type"], p["title"]
        print(f"[{idx}/{len(PROBLEMS)}] 处理《{title}》（{ptype}）...")

        # 1) 生成并落盘 zip
        zip_bytes = build_zip(p["ref"], p["cases"])
        zip_name = f"{ptype}_{key}.zip"
        zip_path = os.path.join(WORKDIR, zip_name)
        with open(zip_path, "wb") as f:
            f.write(zip_bytes)
        print(f"    用例 zip 已生成: {zip_path}")

        # 2) 上传用例
        tc_id = upload_testcase(token, zip_bytes, zip_name)
        print(f"    用例上传成功, testcaseId={tc_id}")

        # 3) 组装题目 payload
        sample_in = p["cases"][0]
        sample_out = p["ref"](p["cases"][0])
        payload = {
            "title": title,
            "type": ptype,
            "difficulty": p["difficulty"],
            "kind": "asset",
            "manageScope": "admin",
            "source": "批量导入脚本",
            "practiceMode": "acm",
            "timeLimitMs": 1000,
            "memoryLimitMb": 256,
            "tags": ["基础"],
            "statement": p["statement"],
            "inputDescription": p["inputDescription"],
            "outputDescription": p["outputDescription"],
            "constraints": p["constraints"],
            "sampleInput": sample_in,
            "sampleOutput": sample_out,
            "samples": [{"input": sample_in, "output": sample_out}],
            "testcaseId": tc_id,
        }
        if ptype == "function":
            payload["allowedLanguages"] = ["cpp17", "python3"]
            payload["functionTemplates"] = TEMPLATES[key]

        # 4) 创建题目
        pid = create_problem(token, payload)
        print(f"    题目创建成功, problemId={pid}")

        # 5)（可选）发布
        published = False
        if PUBLISH:
            publish_problem(token, pid)
            published = True
            print(f"    题目已发布")

        created.append({
            "title": title, "type": ptype, "problemId": pid,
            "testcaseId": tc_id, "zip": zip_path, "published": published,
        })

    # 汇总
    print("=" * 60)
    print(f"完成，共创建 {len(created)} 道题：")
    for c in created:
        flag = "已发布" if c["published"] else "草稿"
        print(f"  - [{c['type']}] {c['title']}  problemId={c['problemId']}  "
              f"testcaseId={c['testcaseId']}  ({flag})")
    summary_path = os.path.join(WORKDIR, "summary.json")
    with open(summary_path, "w", encoding="utf-8") as f:
        json.dump(created, f, ensure_ascii=False, indent=2)
    print(f"汇总已写入: {summary_path}")


if __name__ == "__main__":
    main()
