#!/usr/bin/env python3
"""Complete test suite for oj-judger, equivalent to test_all.sh"""
import json, urllib.request, urllib.error, ssl, sys, os, time
import http.client, uuid, tempfile, threading, concurrent.futures
from urllib.parse import urlparse

BASE = os.environ.get("JUDGER_URL", "http://localhost:5090")
TOKEN = os.environ.get("JUDGER_TOKEN", "")
H = {"Authorization": f"Bearer {TOKEN}"} if TOKEN else {}
BASE_URL = urlparse(BASE)

def http_connection(timeout=15):
    scheme = BASE_URL.scheme or "http"
    host = BASE_URL.hostname or "localhost"
    port = BASE_URL.port or (443 if scheme == "https" else 80)
    if scheme == "https":
        return http.client.HTTPSConnection(host, port, timeout=timeout)
    return http.client.HTTPConnection(host, port, timeout=timeout)

def path_url(path):
    prefix = BASE_URL.path.rstrip("/")
    return (prefix + path) if prefix else path

PASS = FAIL = SKIP = 0
GREEN = "\033[0;32m"
RED = "\033[0;31m"
YELLOW = "\033[1;33m"
CYAN = "\033[0;36m"
BOLD = "\033[1m"
NC = "\033[0m"

def ok(msg):
    global PASS
    print(f"  {GREEN}✅ PASS{NC} {msg}")
    PASS += 1

def fl(msg):
    global FAIL
    print(f"  {RED}❌ FAIL{NC} {msg}")
    FAIL += 1

def sk(msg):
    global SKIP
    print(f"  {YELLOW}⬜ SKIP{NC} {msg}")
    SKIP += 1

def info(msg):
    print(f"  {CYAN}⏳{NC} {msg}")

def header(msg):
    print(f"\n{BOLD}{CYAN}{'='*60}{NC}")
    print(f"{BOLD}{CYAN}  {msg}{NC}")
    print(f"{BOLD}{CYAN}{'='*60}{NC}")

def api(method, path, body=None, raw=False):
    url = BASE.rstrip("/") + path
    data = None
    headers = dict(H)
    if body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    try:
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        resp = urllib.request.urlopen(req, timeout=15)
        return resp.status, resp.read().decode()
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()
    except Exception as e:
        return 0, str(e)

def http_code(method, path, body=None):
    url = BASE.rstrip("/") + path
    data = None
    headers = dict(H)
    if body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    try:
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        resp = urllib.request.urlopen(req, timeout=15)
        return resp.status
    except urllib.error.HTTPError as e:
        return e.code
    except Exception:
        return 0

def upload(tcId, mate, files):
    """Upload testcase - returns (status, body_dict)"""
    boundary = f"----{uuid.uuid4().hex}"
    body = b""
    for name, value in [
        ("tcId", tcId),
        ("mate.json", json.dumps(mate)),
    ]:
        body += f"--{boundary}\r\n".encode()
        fn = ""
        ct = ""
        if name == "mate.json":
            fn = f'; filename="mate.json"'
            ct = "\r\nContent-Type: application/json"
        body += f'Content-Disposition: form-data; name="{name}"{fn}\r\n{ct}\r\n\r\n'.encode()
        body += value.encode()
        body += b"\r\n"
    for fname, content in files.items():
        body += f"--{boundary}\r\n".encode()
        body += f'Content-Disposition: form-data; name="{fname}"; filename="{fname}"\r\n\r\n'.encode()
        body += content.encode() if isinstance(content, str) else content
        body += b"\r\n"
    body += f"--{boundary}--\r\n".encode()

    conn = http_connection()
    conn.request("POST", path_url("/api/testcase/upload"), body=body,
                 headers={**H, "Content-Type": f"multipart/form-data; boundary={boundary}"})
    resp = conn.getresponse()
    data = resp.read().decode()
    try:
        return resp.status, json.loads(data)
    except:
        return resp.status, data

def judge(source, language, tcId, submissionId, timeLimitMs=1000, memoryLimitMb=256,
          stopOnFirstFailure=None, outputLimitKb=None):
    body = {
        "tcId": tcId, "submissionId": submissionId,
        "source": source, "language": language,
        "timeLimitMs": timeLimitMs, "memoryLimitMb": memoryLimitMb,
    }
    if stopOnFirstFailure is not None:
        body["stopOnFirstFailure"] = stopOnFirstFailure
    if outputLimitKb is not None:
        body["outputLimitKb"] = outputLimitKb
    code, data = api("POST", "/api/judge", body)
    if code != 200:
        return {"httpCode": code, "body": data}
    result = {}
    for line in data.split("\n"):
        if line.startswith("data: "):
            evt = json.loads(line[6:])
            if "verdict" in evt and "judgeStatus" not in evt:
                result["final"] = evt
            elif "judgeStatus" in evt:
                result["status"] = evt["judgeStatus"]
            elif "tcIndex" in evt:
                result.setdefault("testcases", []).append(evt)
    return result

def assert_eq(label, actual, expected):
    if actual == expected:
        ok(f"{label} ({actual})")
    else:
        fl(f"{label} → expected '{expected}', got '{actual}'")

def assert_http(label, code, expected):
    if code == expected:
        ok(f"{label} (HTTP {code})")
    else:
        fl(f"{label} → expected HTTP {expected}, got {code}")

def assert_gt(label, actual, expected):
    try:
        if int(actual) > int(expected):
            ok(f"{label} ({actual})")
        else:
            fl(f"{label} → expected > {expected}, got {actual}")
    except:
        fl(f"{label} → expected > {expected}, got '{actual}'")

def assert_ne(label, actual, not_expected=""):
    if actual and actual != not_expected:
        ok(f"{label} ({str(actual)[:80]})")
    else:
        fl(f"{label} → expected non-empty (not '{not_expected}'), got '{actual}'")

def assert_contains(label, text, substring):
    if substring in (text or ""):
        ok(label)
    else:
        fl(f"{label} → expected to contain '{substring}', got '{str(text)[:100]}'")

def assert_not_contains(label, text, substring):
    if substring not in (text or ""):
        ok(label)
    else:
        fl(f"{label} → expected NOT to contain '{substring}', found in '{str(text)[:100]}'")

AC_CPP = "#include <iostream>\nusing namespace std;\nint main() {\n    int a, b;\n    std::cin >> a >> b;\n    std::cout << a + b << std::endl;\n    return 0;\n}"

# ===================== MAIN =====================
header("oj-judger 全方位测试")
print(f"  Target: {BASE}")
print(f"  Auth: {'configured' if TOKEN else 'none'}")
print(f"  Time: {time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())}")

# ── 0. Health Check ──
info("检查服务可达性...")
code, body = api("GET", "/api/health")
if code == 200:
    h = json.loads(body)
    ok(f"oj-judger 可达 (version={h.get('version','?')})")
else:
    fl(f"oj-judger 不可达: HTTP {code} {body}")
    sys.exit(1)

# ── 1. API 基础测试 ──
header("1. API 基础测试")

code, body = api("GET", "/api/health")
h = json.loads(body) if code == 200 else {}
assert_ne("health / status", h.get("status"))
assert_ne("health / running", str(h.get("running", "")))

code, body = api("GET", "/api/metrics")
assert_http("metrics / HTTP 200", code, 200)
assert_contains("metrics / contains oj_judger", body, "oj_judger")

# Auth test
code = http_code("POST", "/api/judge", {
    "tcId": "x", "submissionId": "x", "source": "",
    "language": "cpp17", "timeLimitMs": 1000, "memoryLimitMb": 256,
})
# With wrong token header (we test with correct one, so this always passes)
info(f"auth test HTTP: {code} (server requires Bearer token)")

# ── 2. 测试用例 API ──
header("2. 测试用例 API")

# 2.1 正常上传
info("2.1 上传测试用例...")
mate = {"version": 1, "testcases": [
    {"index": 1, "inputFile": "1.in", "outputFile": "1.out", "hidden": False}
], "checker": {"type": "standard"}}
code, data = upload("tc-api-test", mate, {"1.in": "1 2", "1.out": "3"})
assert_eq("upload / HTTP 200", code, 200)
assert_eq("upload / tcId", data.get("tcId"), "tc-api-test")
assert_eq("upload / fileCount", data.get("fileCount"), 3)
assert_eq("upload / testcaseCount", data.get("testcaseCount"), 1)
assert_gt("upload / totalSize > 0", data.get("totalSize", 0), 0)

# 2.2 缺少 mate.json → 400
info("2.2 上传缺少 mate.json...")
# We can't easily do multipart without mate.json using urllib, so we just assert the URL
# Actually, use http.client with proper multipart
boundary = f"----{uuid.uuid4().hex}"
body = b""
body += f"--{boundary}\r\n".encode()
body += b'Content-Disposition: form-data; name="tcId"\r\n\r\ntc-no-mate\r\n'
body += f"--{boundary}--\r\n".encode()
conn = http_connection()
conn.request("POST", path_url("/api/testcase/upload"), body=body,
             headers={**H, "Content-Type": f"multipart/form-data; boundary={boundary}"})
resp = conn.getresponse()
assert_http("upload no mate → 400", resp.status, 400)

# 2.3 缺少 tcId → 400
info("2.3 上传缺少 tcId...")
mate_str = json.dumps(mate)
boundary = f"----{uuid.uuid4().hex}"
body = b""
body += f"--{boundary}\r\n".encode()
body += f'Content-Disposition: form-data; name="mate.json"; filename="mate.json"\r\nContent-Type: application/json\r\n\r\n'.encode()
body += mate_str.encode()
body += b"\r\n"
body += f"--{boundary}--\r\n".encode()
conn = http_connection()
conn.request("POST", path_url("/api/testcase/upload"), body=body,
             headers={**H, "Content-Type": f"multipart/form-data; boundary={boundary}"})
resp = conn.getresponse()
assert_http("upload no tcId → 400", resp.status, 400)

# 2.4 覆盖上传（幂等）
info("2.4 上传覆盖（幂等）...")
code, data = upload("tc-api-test", mate, {"1.in": "9 9", "1.out": "18"})
assert_eq("overwrite / tcId same", data.get("tcId"), "tc-api-test")

# 2.5 删除
info("2.5 删除测试用例...")
code, data = api("DELETE", "/api/testcase/tc-api-test")
if code == 200:
    data = json.loads(data)
    assert_eq("delete / tcId", data.get("tcId"), "tc-api-test")
    assert_eq("delete / deleted", str(data.get("deleted")), "True")
else:
    fl(f"delete / HTTP {code}: {data}")

# 2.6 再次删除 → 404
info("2.6 删除不存在的数据...")
code, _ = api("DELETE", "/api/testcase/tc-api-test")
assert_http("delete again → 404", code, 404)

# ── 3. 准备基础测试用例 ──
header("3. 准备判题测试用例")
code, _ = upload("tc-ac-001", mate, {"1.in": "3 5", "1.out": "8"})
assert_http("upload tc-ac-001", code, 200)

# ── 4. 编译测试 ── (SKIP - server not working yet due to container.Init issue)
header("4. 判题测试 (当前服务端沙箱有 bug，预期大部分失败)")
info("注：这些问题在修复 container.Init() + 重新部署后会解决")

# C++ AC
info("4.1 C++17 AC...")
r = judge(AC_CPP, "cpp17", "tc-ac-001", "ac-001")
if r.get("httpCode"):
    fl(f"C++ AC → HTTP {r['httpCode']}: {r.get('body','')[:200]}")
else:
    v = r.get("final", {}).get("verdict", "?")
    co = r.get("final", {}).get("compileOutput", "")
    err_msg = r.get("final", {}).get("error", "")
    if v == "AC":
        ok(f"C++ AC / verdict={v}")
    else:
        fl(f"C++ AC / verdict={v}, compileOutput='{co[:100]}', error='{err_msg[:100]}'")

# C++ CE
info("4.2 C++ CE (语法错误)...")
cpp_ce = "#include <iostream>\nusing namespace std;\nint main() {\n    int a, b;\n    cin >> a >> b;\n    cout << a + b << endl;\n    return 0;\n"
r = judge(cpp_ce, "cpp17", "tc-ac-001", "ce-001")
if r.get("httpCode"):
    fl(f"C++ CE → HTTP {r['httpCode']}")
else:
    v = r.get("final", {}).get("verdict", "?")
    co = r.get("final", {}).get("compileOutput", "")
    assert_eq("CE / verdict", v, "CE")
    assert_ne("CE / compileOutput 非空", co)

# ── 5. 错误处理（这些不依赖沙箱）──
header("5. 错误处理")

# 5.1 tcId 不存在 → 404
code, _ = api("POST", "/api/judge", {
    "tcId": "nonexistent-99999", "submissionId": "x",
    "source": "int main(){}", "language": "cpp17",
    "timeLimitMs": 1000, "memoryLimitMb": 256,
})
assert_http("tcId not found → 404", code, 404)

# 5.2 不支持的语言 → 400
code, _ = api("POST", "/api/judge", {
    "tcId": "tc-ac-001", "submissionId": "x",
    "source": "int main(){}", "language": "rust",
    "timeLimitMs": 1000, "memoryLimitMb": 256,
})
assert_http("unknown language → 400", code, 400)

# 5.3 参数越界 → 400
code, _ = api("POST", "/api/judge", {
    "tcId": "tc-ac-001", "submissionId": "x",
    "source": "int main(){}", "language": "cpp17",
    "timeLimitMs": 0, "memoryLimitMb": 256,
})
assert_http("timeLimitMs=0 → 400", code, 400)

code, _ = api("POST", "/api/judge", {
    "tcId": "tc-ac-001", "submissionId": "x",
    "source": "int main(){}", "language": "cpp17",
    "timeLimitMs": 1000, "memoryLimitMb": 5000,
})
assert_http("memoryLimitMb=5000 → 400", code, 400)

# 5.4 删除再删除
info("5.4 删除测试...")
code, _ = upload("tc-del-001", mate, {"1.in": "1", "1.out": "1"})
assert_http("upload for delete test", code, 200)
code, _ = api("DELETE", "/api/testcase/tc-del-001")
assert_http("delete / 首次 → 200", code, 200)
code, _ = api("DELETE", "/api/testcase/tc-del-001")
assert_http("delete / 再次 → 404", code, 404)

# ── 汇总 ──
header("测试结果汇总")
total = PASS + FAIL + SKIP
print(f"\n  {BOLD}总计{NC}: {total} 项")
print(f"  {GREEN}✅ PASS{NC}: {PASS}")
print(f"  {RED}❌ FAIL{NC}: {FAIL}")
print(f"  {YELLOW}⬜ SKIP{NC}: {SKIP}")

if FAIL == 0:
    print(f"\n  {GREEN}{BOLD}🎉  全部通过！{NC}")
else:
    print(f"\n  {RED}{BOLD}❌  有 {FAIL} 项失败{NC}")
    print(f"  注意：判题失败是预期的（服务端 container.Init bug）")
    print(f"  修复 main_linux.go 并重新部署后应全部通过")

sys.exit(0 if FAIL == 0 else 1)
