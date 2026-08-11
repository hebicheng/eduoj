#!/usr/bin/env python3
"""Diagnostic test script for oj-judger - tests each API with detailed output."""
import json, os, urllib.request, ssl, sys, time
from urllib.parse import urlparse

BASE = os.environ.get("JUDGER_URL", "http://localhost:5090")
TOKEN = os.environ.get("JUDGER_TOKEN", "")
BASE_URL = urlparse(BASE)
PASS, FAIL, SKIP = 0, 0, 0

def http_connection(timeout=15):
    scheme = BASE_URL.scheme or "http"
    host = BASE_URL.hostname or "localhost"
    port = BASE_URL.port or (443 if scheme == "https" else 80)
    if scheme == "https":
        import http.client
        return http.client.HTTPSConnection(host, port, timeout=timeout)
    import http.client
    return http.client.HTTPConnection(host, port, timeout=timeout)

def path_url(path):
    prefix = BASE_URL.path.rstrip("/")
    return (prefix + path) if prefix else path

GREEN = "\033[0;32m"
RED = "\033[0;31m"
YELLOW = "\033[1;33m"
CYAN = "\033[0;36m"
NC = "\033[0m"

def ok(msg):
    global PASS
    print(f"  {GREEN}✅ PASS{NC} {msg}")
    PASS += 1

def fail(msg):
    global FAIL
    print(f"  {RED}❌ FAIL{NC} {msg}")
    FAIL += 1

def skip(msg):
    global SKIP
    print(f"  {YELLOW}⬜ SKIP{NC} {msg}")
    SKIP += 1

def info(msg):
    print(f"  {CYAN}⏳{NC} {msg}")

def api(method, path, body=None, return_code=False):
    """Make an API call, optionally returning HTTP status code."""
    url = BASE.rstrip("/") + path
    headers = {"Authorization": f"Bearer {TOKEN}"} if TOKEN else {}
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    try:
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        resp = urllib.request.urlopen(req, timeout=15)
        if return_code:
            return resp.status, resp.read().decode()
        return resp.status, resp.read().decode()
    except urllib.error.HTTPError as e:
        if return_code:
            return e.code, e.read().decode()
        return e.code, e.read().decode()
    except Exception as e:
        return 0, str(e)

def upload(tcId, mate, files):
    """Upload testcase using multipart form."""
    import http.client
    from io import BytesIO
    import uuid

    boundary = f"----{uuid.uuid4().hex}"
    body = BytesIO()

    def add_field(name, value, filename=None, content_type=None):
        body.write(f"--{boundary}\r\n".encode())
        if filename:
            body.write(f'Content-Disposition: form-data; name="{name}"; filename="{filename}"\r\n'.encode())
            if content_type:
                body.write(f"Content-Type: {content_type}\r\n".encode())
            body.write(b"\r\n")
            body.write(value if isinstance(value, bytes) else value.encode())
        else:
            body.write(f'Content-Disposition: form-data; name="{name}"\r\n\r\n'.encode())
            body.write(value if isinstance(value, bytes) else value.encode())
        body.write(b"\r\n")

    # mate.json
    add_field("tcId", tcId)
    add_field("mate.json", json.dumps(mate), "mate.json", "application/json")

    for fname, content in files.items():
        add_field(fname, content, fname)

    body.write(f"--{boundary}--\r\n".encode())
    body_data = body.getvalue()

    # Use http.client for more control
    conn = http_connection()
    headers = {
        "Content-Type": f"multipart/form-data; boundary={boundary}",
    }
    if TOKEN:
        headers["Authorization"] = f"Bearer {TOKEN}"
    conn.request("POST", path_url("/api/testcase/upload"), body=body_data, headers=headers)
    resp = conn.getresponse()
    data = resp.read().decode()
    return resp.status, data

def judge(source, language, tcId, submissionId, timeLimitMs=1000, memoryLimitMb=256,
          stopOnFirstFailure=None, outputLimitKb=None):
    """Submit a judge request and parse SSE response."""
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

    # Parse SSE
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
        fail(f"{label} → expected '{expected}', got '{actual}'")

def assert_contains(label, text, substring):
    if substring in (text or ""):
        ok(label)
    else:
        fail(f"{label} → expected to contain '{substring}', got '{text[:100]}'")

def assert_ne(label, actual, not_expected=""):
    if actual and actual != not_expected:
        ok(f"{label} ({actual[:80]})")
    else:
        fail(f"{label} → expected non-empty (not '{not_expected}'), got '{actual}'")

# ── Main ──
print(f"\n{CYAN}══════════════════════════════════════{NC}")
print(f"  oj-judger 诊断测试")
print(f"  Target: {BASE}")
print(f"{CYAN}══════════════════════════════════════{NC}\n")

# ── 1. Health & Metrics ──
info("1. Health check...")
code, body = api("GET", "/api/health")
health = json.loads(body)
assert_eq("health/status", health.get("status"), "ok")
assert_eq("health/version", health.get("version"), "1.1.0")

info("2. Metrics...")
code, body = api("GET", "/api/metrics")
assert_eq("metrics/HTTP", code, 200)
assert_contains("metrics/content", body, "oj_judger")

# ── 2. Upload Test Data ──
info("3. Upload testcase (A+B)...")
mate = {"version": 1, "testcases": [
    {"index": 1, "inputFile": "1.in", "outputFile": "1.out", "hidden": False}
], "checker": {"type": "standard"}}
files = {"1.in": "3 5", "1.out": "8"}
code, body = upload("tc-debug-001", mate, files)
data = json.loads(body)
assert_eq("upload/HTTP", code, 200)
assert_eq("upload/tcId", data.get("tcId"), "tc-debug-001")
assert_eq("upload/testcaseCount", data.get("testcaseCount"), 1)

# ── 3. Test Judging (the core) ──
print(f"\n{CYAN}── Core Judging Tests ──{NC}")

# 3.1 C++17 AC
info("4. C++17 AC...")
cpp_ac = """#include <iostream>
using namespace std;
int main() {
    int a, b;
    cin >> a >> b;
    cout << a + b << endl;
    return 0;
}"""
r = judge(cpp_ac, "cpp17", "tc-debug-001", "cpp-ac-001")
if r.get("httpCode"):
    fail(f"C++ AC → HTTP {r['httpCode']}: {r.get('body','')[:200]}")
else:
    v = r.get("final", {}).get("verdict", "?")
    co = r.get("final", {}).get("compileOutput", "")
    ce = r.get("final", {}).get("compileError", False)
    err = r.get("final", {}).get("error", "")
    if v == "AC":
        ok(f"C++ AC / verdict={v}")
    else:
        fail(f"C++ AC / verdict={v}, compileError={ce}, compileOutput='{co[:200]}', error='{err[:200]}'")

# 3.2 C++17 CE
info("5. C++17 CE (syntax error)...")
cpp_ce = """#include <iostream>
using namespace std;
int main() {
    int a, b;
    cin >> a >> b;
    cout << a + b << endl;
    return 0;
"""  # missing }
r = judge(cpp_ce, "cpp17", "tc-debug-001", "cpp-ce-001")
if r.get("httpCode"):
    fail(f"C++ CE → HTTP {r['httpCode']}")
else:
    v = r.get("final", {}).get("verdict", "?")
    co = r.get("final", {}).get("compileOutput", "")
    assert_eq("CE / verdict", v, "CE")
    assert_ne("CE / compileOutput non-empty", co)

# 3.3 C++17 WA
info("6. C++17 WA...")
cpp_wa = """#include <iostream>
using namespace std;
int main() {
    int a, b;
    cin >> a >> b;
    cout << a * b << endl;
    return 0;
}"""
r = judge(cpp_wa, "cpp17", "tc-debug-001", "cpp-wa-001")
if r.get("httpCode"):
    fail(f"C++ WA → HTTP {r['httpCode']}")
else:
    v = r.get("final", {}).get("verdict", "?")
    tc = r.get("testcases", [{}])[0] if r.get("testcases") else {}
    assert_eq("WA / verdict", v, "WA")
    assert_ne("WA / input included (非hidden)", tc.get("input", ""))

# 3.4 TLE
info("7. TLE (infinite loop)...")
r = judge("int main() { while(true) {} return 0; }", "cpp17", "tc-debug-001", "tle-001", timeLimitMs=300)
if r.get("httpCode"):
    fail(f"TLE → HTTP {r['httpCode']}")
else:
    v = r.get("final", {}).get("verdict", "?")
    assert_eq("TLE / verdict", v, "TLE")

# 3.5 RE (SIGSEGV)
info("8. RE (SIGSEGV)...")
r = judge("int main() { int* p = nullptr; *p = 42; return 0; }", "cpp17", "tc-debug-001", "re-001")
if r.get("httpCode"):
    fail(f"RE → HTTP {r['httpCode']}")
else:
    v = r.get("final", {}).get("verdict", "?")
    assert_eq("RE / verdict", v, "RE")

# 3.6 Python3
info("9. Python3 AC...")
r = judge("a, b = map(int, input().split())\nprint(a + b)", "python3", "tc-debug-001", "py-ac-001",
          timeLimitMs=3000, memoryLimitMb=320)
if r.get("httpCode"):
    fail(f"Python3 → HTTP {r['httpCode']}")
else:
    v = r.get("final", {}).get("verdict", "?")
    assert_eq("Python3 / verdict", v, "AC")

# 3.7 Java
info("10. Java AC...")
java_ac = """import java.util.Scanner;
public class Main {
    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        int a = sc.nextInt();
        int b = sc.nextInt();
        System.out.println(a + b);
    }
}"""
r = judge(java_ac, "java21", "tc-debug-001", "java-ac-001", timeLimitMs=2000, memoryLimitMb=512)
if r.get("httpCode"):
    fail(f"Java → HTTP {r['httpCode']}")
else:
    v = r.get("final", {}).get("verdict", "?")
    assert_eq("Java / verdict", v, "AC")

# 3.8 Go
info("11. Go AC...")
go_ac = """package main
import "fmt"
func main() {
    var a, b int
    fmt.Scan(&a, &b)
    fmt.Println(a + b)
}"""
r = judge(go_ac, "go", "tc-debug-001", "go-ac-001", timeLimitMs=2000, memoryLimitMb=384)
if r.get("httpCode"):
    fail(f"Go → HTTP {r['httpCode']}")
else:
    v = r.get("final", {}).get("verdict", "?")
    assert_eq("Go / verdict", v, "AC")

# ── 4. Error Handling ──
print(f"\n{CYAN}── Error Handling ──{NC}")

info("12. Unknown tcId → 404...")
code, _ = api("POST", "/api/judge", {
    "tcId": "nonexistent-999", "submissionId": "x",
    "source": "int main(){}", "language": "cpp17",
    "timeLimitMs": 1000, "memoryLimitMb": 256,
})
assert_eq("404 / unknown tcId", code, 404)

info("13. Unknown language → 400...")
code, _ = api("POST", "/api/judge", {
    "tcId": "tc-debug-001", "submissionId": "x",
    "source": "int main(){}", "language": "rust",
    "timeLimitMs": 1000, "memoryLimitMb": 256,
})
assert_eq("400 / unknown language", code, 400)

info("14. timeLimitMs=0 → 400...")
code, _ = api("POST", "/api/judge", {
    "tcId": "tc-debug-001", "submissionId": "x",
    "source": "int main(){}", "language": "cpp17",
    "timeLimitMs": 0, "memoryLimitMb": 256,
})
assert_eq("400 / timeLimitMs=0", code, 400)

# ── 5. Summary ──
print(f"\n{CYAN}══════════════════════════════════════{NC}")
print(f"  测试结果汇总")
print(f"{CYAN}══════════════════════════════════════{NC}")
print(f"  ✅ PASS: {PASS}")
print(f"  ❌ FAIL: {FAIL}")
print(f"  ⬜ SKIP: {SKIP}")

if FAIL == 0:
    print(f"\n  {GREEN}🎉 全部通过！{NC}")
else:
    print(f"\n  {RED}❌ {FAIL} 项失败{NC}")
    print(f"\n  根因分析：")
    print(f"  - 如果所有判题都失败 (CE/SE)，沙箱环境未正常工作")
    print(f"  - 可能原因：Docker 未用 --privileged 启动")
    print(f"  - 或 cgroup 未正确挂载/内核版本不支持")

sys.exit(0 if FAIL == 0 else 1)
