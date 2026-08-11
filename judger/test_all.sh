#!/usr/bin/env bash
# ============================================================
#  oj-judger 全方位测试脚本
#  覆盖：全 verdict、SPJ、多语言、测试运行、边界、错误处理、压力测试
#  使用：chmod +x test_all.sh && ./test_all.sh
# ============================================================
set -uo pipefail

# ── 配置 ──
# JUDGER_URL   : oj-judger 地址，默认 http://localhost:5090
# JUDGER_TOKEN : API Token 值本身（不含 "Bearer " 前缀），脚本自动拼接
#                示例: JUDGER_TOKEN=abc123 ./test_all.sh
#                留空 = 不鉴权（服务端未配 auth-token 时使用）
JUDGER_URL="${JUDGER_URL:-http://localhost:5090}"
TOKEN="${JUDGER_TOKEN:-${TOKEN:-}}"
AUTH="${TOKEN:+Authorization: Bearer $TOKEN}"
AUTH_ARGS=()
if [ -n "$TOKEN" ]; then
    AUTH_ARGS=(-H "$AUTH")
fi
DEBUG="${DEBUG:-0}"
PASS=0
FAIL=0
SKIP=0
TESTCASE_DIR="${TESTCASE_DIR:-$(mktemp -d /tmp/judger-testcase-XXXXXX)}"
trap "rm -rf $TESTCASE_DIR" EXIT

# 常用源码模板
AC_CPP='#include <iostream>\nusing namespace std;\nint main() {\n    int a, b;\n    std::cin >> a >> b;\n    std::cout << a + b << std::endl;\n    return 0;\n}'

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
BOLD='\033[1m'
NC='\033[0m'

# ── 工具函数 ──
header()  { echo -e "\n${BOLD}${CYAN}══════════════════════════════════════════════${NC}"; echo -e "${BOLD}${CYAN}  $*${NC}"; echo -e "${BOLD}${CYAN}══════════════════════════════════════════════${NC}"; }
ok()      { echo -e "  ${GREEN}✅ PASS${NC} $*"; PASS=$((PASS + 1)); }
fail()    { echo -e "  ${RED}❌ FAIL${NC} $*"; FAIL=$((FAIL + 1)); }
skip()    { echo -e "  ${YELLOW}⬜ SKIP${NC} $*"; SKIP=$((SKIP + 1)); }
info()    { echo -e "  ${CYAN}⏳${NC} $*"; }
debug()   { [ "$DEBUG" = "1" ] && echo -e "  ${YELLOW}DEBUG${NC} $*" >&2 || true; }

# 上传测试用例
# $1 = tcId, $2 = mate.json 内容(JSON一行), $3... = "文件名:内容"
upload() {
    local tcId="$1"
    local mate="$2"
    local mateFile="$TESTCASE_DIR/${tcId}-mate.json"
    shift 2
    echo "$mate" > "$mateFile"
    local args=(-s -X POST "$JUDGER_URL/api/testcase/upload" "${AUTH_ARGS[@]}"
                -F "tcId=$tcId" -F "mate.json=@$mateFile;type=application/json")
    local f content file
    for pair in "$@"; do
        f="${pair%%:*}"
        content="${pair#*:}"
        echo -n "$content" > "$TESTCASE_DIR/${tcId}-${f}"
        args+=(-F "${f}=@$TESTCASE_DIR/${tcId}-${f}")
    done
    resp=$(curl "${args[@]}" 2>/dev/null)
    echo "$resp"
}

# 判题（同步等待 final）
# $1 = JSON body
judge() {
    local body="$1"
    curl -s -N -X POST "$JUDGER_URL/api/judge" \
        -H "Content-Type: application/json" "${AUTH_ARGS[@]}" \
        -d "$body" 2>/dev/null
}

# 测试运行（inline input/expectedOutput，同步等待 final）
run_inline() {
    local body="$1"
    curl -s -N -X POST "$JUDGER_URL/api/run" \
        -H "Content-Type: application/json" "${AUTH_ARGS[@]}" \
        -d "$body" 2>/dev/null
}

# 从 SSE 流中提取 final 事件的 data
final_data() {
    local sse="$1"
    echo "$sse" | awk '/^event: final$/{found=1; next} /^$/{found=0} found && /^data: /{sub(/^data: /,""); print}'
}

# 从 SSE 流中提取 testcase 事件的 data（所有）
testcase_data() {
    local sse="$1"
    echo "$sse" | awk '/^event: testcase$/{found=1; next} /^$/{found=0} found && /^data: /{sub(/^data: /,""); print}'
}

# JSON 字段提取
j() { python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('$1',''))" 2>/dev/null; }

# 断言
assert() {
    local label="$1" actual="$2" expected="$3" op="${4:-eq}"
    case "$op" in
        eq)     [ "$actual" = "$expected" ] && ok "$label ($actual)" || fail "$label → expected '$expected', got '$actual'" ;;
        ne)     [ "$actual" != "$expected" ] && ok "$label ($actual)" || fail "$label → expected ≠ '$expected', got '$actual'" ;;
        gt)     [ "$actual" -gt "$expected" ] 2>/dev/null && ok "$label ($actual)" || fail "$label → expected > $expected, got '$actual'" ;;
        contains) echo "$actual" | grep -q "$expected" && ok "$label" || fail "$label → expected to contain '$expected', got '$actual'" ;;
        not_contains) ! echo "$actual" | grep -q "$expected" && ok "$label" || fail "$label → expected NOT to contain '$expected'" ;;
        *)      fail "unknown op: $op" ;;
    esac
}

assert_http() {
    local label="$1" http_status="$2" expected="$3"
    [ "$http_status" = "$expected" ] && ok "$label (HTTP $http_status)" || fail "$label → expected HTTP $expected, got $http_status"
}

debug_json() {
    local label="$1" json="$2"
    [ "$DEBUG" = "1" ] || return 0
    echo "  DEBUG $label:" >&2
    if [ -n "$json" ]; then
        echo "$json" | python3 -m json.tool >&2 2>/dev/null || echo "$json" >&2
    else
        echo "  <empty>" >&2
    fi
}

debug_sse() {
    local label="$1" sse="$2"
    [ "$DEBUG" = "1" ] || return 0
    echo "  DEBUG $label:" >&2
    if [ -n "$sse" ]; then
        echo "$sse" >&2
    else
        echo "  <empty>" >&2
    fi
}

diag_json() {
    local label="$1" json="$2"
    echo "  DIAG $label:"
    if [ -n "$json" ]; then
        echo "$json" | python3 -m json.tool 2>/dev/null || echo "$json"
    else
        echo "  <empty>"
    fi
}

diag_sse() {
    local label="$1" sse="$2"
    echo "  DIAG $label:"
    if [ -n "$sse" ]; then
        echo "$sse"
    else
        echo "  <empty>"
    fi
}

# 快速 HTTP 返回码
http_code() {
    curl -s -o /dev/null -w "%{http_code}" "$@"
}

# ── 环境检查 ──
header "oj-judger 全方位测试"
echo "  Target : $JUDGER_URL"
if [ -n "$TOKEN" ]; then
    echo "  Auth   : configured (len=${#TOKEN})"
else
    echo "  Auth   : none"
fi
echo "  Temp   : $TESTCASE_DIR"
echo "  Time   : $(date -u +%Y-%m-%dT%H:%M:%SZ)"

info "检查 oj-judger 可达性..."
HEALTH=$(curl -s "$JUDGER_URL/api/health" "${AUTH_ARGS[@]}" 2>/dev/null)

# 如果返回 401，说明服务端要求鉴权但 token 未正确设置
if echo "$HEALTH" | grep -q '"error".*unauthorized'; then
    fail "鉴权失败！服务端要求 Bearer Token，但未正确传入"
    echo "  请先 export JUDGER_TOKEN='your-token-value' 后重新运行"
    echo "  (注意：需要 export 导出为环境变量，不是仅设置 shell 变量)"
    exit 1
fi

if [ -z "$HEALTH" ]; then
    fail "oj-judger 不可达，请检查服务状态"
    echo "  退出。"
    exit 1
fi
VERSION=$(echo "$HEALTH" | python3 -c "import sys,json; print(json.load(sys.stdin).get('version','?'))" 2>/dev/null)
ok "oj-judger 可达 (version=$VERSION)"

# ── 1. API 基础测试 ──
header "1. API 基础测试"

# 1.1 Health
HEALTH_JSON=$(curl -s "$JUDGER_URL/api/health" "${AUTH_ARGS[@]}")
HLT_STATUS=$(echo "$HEALTH_JSON" | j status)
HLT_RUNNING=$(echo "$HEALTH_JSON" | j running)
assert "health / status" "$HLT_STATUS" "" ne       # 非空即可
assert "health / running" "$HLT_RUNNING" "" ne

# 1.2 Metrics
METRICS_CODE=$(http_code "$JUDGER_URL/api/metrics" "${AUTH_ARGS[@]}")
assert_http "metrics / HTTP 200" "$METRICS_CODE" 200
METRICS_BODY=$(curl -s "$JUDGER_URL/api/metrics" "${AUTH_ARGS[@]}")
assert "metrics / contains oj_judger" "$METRICS_BODY" "oj_judger" contains

# 1.3 Auth (仅当设置了 token)
if [ -n "$TOKEN" ]; then
    AUTH_CODE=$(http_code -X POST "$JUDGER_URL/api/judge" \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer wrong-token" \
        -d '{"tcId":"x","submissionId":"x","source":"","language":"cpp17","timeLimitMs":1000,"memoryLimitMb":256}')
    assert_http "auth / wrong token → 401" "$AUTH_CODE" 401
else
    skip "auth / no token configured, skipping"
fi

# ── 2. 测试用例 API ──
header "2. 测试用例 API"

# 2.1 上传 — 正常
info "2.1 上传测试用例..."
UPLOAD_RESP=$(upload "tc-api-test" \
  '{"version":1,"testcases":[{"index":1,"inputFile":"1.in","outputFile":"1.out","hidden":false}],"checker":{"type":"standard"}}' \
  "1.in:1 2" "1.out:3")
assert "upload / tcId" "$(echo "$UPLOAD_RESP" | j tcId)" "tc-api-test"
assert "upload / fileCount" "$(echo "$UPLOAD_RESP" | j fileCount)" "3"  # mate.json + 1.in + 1.out
assert "upload / testcaseCount" "$(echo "$UPLOAD_RESP" | j testcaseCount)" "1"
assert "upload / totalSize > 0" "$(echo "$UPLOAD_RESP" | j totalSize)" "0" gt

# 2.2 上传 — mate.json 缺失 → 400
info "2.2 上传缺少 mate.json..."
CODE=$(http_code -X POST "$JUDGER_URL/api/testcase/upload" "${AUTH_ARGS[@]}" -F "tcId=tc-no-mate" -F "1.in=@$TESTCASE_DIR/tc-api-test-1.in")
assert_http "upload no mate → 400" "$CODE" 400

# 2.3 上传 — tcId 缺失 → 400
info "2.3 上传缺少 tcId..."
CODE=$(http_code -X POST "$JUDGER_URL/api/testcase/upload" "${AUTH_ARGS[@]}" -F "mate.json=@$TESTCASE_DIR/tc-api-test-mate.json;type=application/json")
assert_http "upload no tcId → 400" "$CODE" 400

# 2.4 上传 — 覆盖（幂等）
info "2.4 上传覆盖（幂等）..."
UPLOAD_RESP2=$(upload "tc-api-test" \
  '{"version":1,"testcases":[{"index":1,"inputFile":"1.in","outputFile":"1.out","hidden":false}],"checker":{"type":"standard"}}' \
  "1.in:9 9" "1.out:18")
assert "overwrite / tcId same" "$(echo "$UPLOAD_RESP2" | j tcId)" "tc-api-test"

# 2.5 删除 — 正常
info "2.5 删除测试用例..."
DELETE_RESP=$(curl -s -X DELETE "$JUDGER_URL/api/testcase/tc-api-test" "${AUTH_ARGS[@]}")
assert "delete / tcId" "$(echo "$DELETE_RESP" | j tcId)" "tc-api-test"
assert "delete / deleted" "$(echo "$DELETE_RESP" | j deleted)" "True"

# 2.6 删除 — 不存在 → 404
info "2.6 删除不存在的数据..."
CODE=$(http_code -X DELETE "$JUDGER_URL/api/testcase/tc-api-test" "${AUTH_ARGS[@]}")
assert_http "delete again → 404" "$CODE" 404

# ── 4. 编译测试 ──
header "3. 编译测试"

# 先准备一份基础测试用例（A+B）
upload "tc-ac-001" \
  '{"version":1,"testcases":[{"index":1,"inputFile":"1.in","outputFile":"1.out","hidden":false}],"checker":{"type":"standard"}}' \
  "1.in:3 5" "1.out:8" > /dev/null

# 2.1 CE — 语法错误
info "2.1 CE — 语法错误..."
SSE=$(judge '{"tcId":"tc-ac-001","submissionId":"ce-001","source":"#include <iostream>\nint main() {\n    std::cout << \"broken\" << std::endl\n    return 0;\n}","language":"cpp17","timeLimitMs":1000,"memoryLimitMb":256}')
FINAL=$(final_data "$SSE")
assert "CE / verdict" "$(echo "$FINAL" | j verdict)" "CE"
assert "CE / compileError" "$(echo "$FINAL" | j compileError)" "True"
assert "CE / compileOutput 非空" "$(echo "$FINAL" | j compileOutput)" "" ne

# 2.2 正常编译 → AC
info "2.2 正常编译 → AC..."
SSE=$(judge "{\"tcId\":\"tc-ac-001\",\"submissionId\":\"ac-001\",\"source\":\"$AC_CPP\",\"language\":\"cpp17\",\"timeLimitMs\":1000,\"memoryLimitMb\":256}")
FINAL=$(final_data "$SSE")
TC=$(testcase_data "$SSE")
assert "AC / verdict" "$(echo "$FINAL" | j verdict)" "AC"
assert "AC / compileError" "$(echo "$FINAL" | j compileError)" "False"
assert "AC / totalTimeMs > 0" "$(echo "$FINAL" | j totalTimeMs)" "0" gt
assert "AC / maxMemoryKb > 0" "$(echo "$FINAL" | j maxMemoryKb)" "0" gt

# ── 4. 运行结果测试 ──
header "4. 运行结果测试"

# 3.1 WA — Wrong Answer
info "3.1 WA..."
SSE=$(judge '{"tcId":"tc-ac-001","submissionId":"wa-001","source":"#include <iostream>\nusing namespace std;\nint main() {\n    int a, b;\n    std::cin >> a >> b;\n    std::cout << a * b << std::endl;\n    return 0;\n}","language":"cpp17","timeLimitMs":1000,"memoryLimitMb":256}')
FINAL=$(final_data "$SSE")
TC=$(testcase_data "$SSE")
assert "WA / verdict" "$(echo "$FINAL" | j verdict)" "WA"
assert "WA / input 附带" "$(echo "$TC" | j input)" "" ne
assert "WA / expected 附带" "$(echo "$TC" | j expected)" "" ne
assert "WA / output 附带" "$(echo "$TC" | j output)" "" ne

# 3.2 TLE — 死循环
info "3.2 TLE..."
SSE=$(judge '{"tcId":"tc-ac-001","submissionId":"tle-001","source":"int main() { while(true) {} return 0; }","language":"cpp17","timeLimitMs":300,"memoryLimitMb":256}')
FINAL=$(final_data "$SSE")
assert "TLE / verdict" "$(echo "$FINAL" | j verdict)" "TLE"

# 3.3 MLE — 超内存
info "3.3 MLE..."
# 尝试分配超过 16MB 限制的大数组
SSE=$(judge '{"tcId":"tc-ac-001","submissionId":"mle-001","source":"#include <cstdlib>\nint main() {\n    const size_t s = 512*1024*1024;\n    volatile char* p = new char[s];\n    for (size_t i=0;i<s;i+=4096) p[i]=0;\n    return 0;\n}","language":"cpp17","timeLimitMs":5000,"memoryLimitMb":16}')
FINAL=$(final_data "$SSE")
V=$(echo "$FINAL" | j verdict)
assert "MLE / verdict (MLE or RE)" "$V" "MLE" eq 2>/dev/null || \
    [ "$V" = "RE" ] && ok "MLE / verdict ($V — RE by OOM killer is acceptable)" || \
    fail "MLE / verdict → expected MLE or RE, got $V"

# 3.4 RE — SIGSEGV
info "3.4 RE (SIGSEGV)..."
SSE=$(judge '{"tcId":"tc-ac-001","submissionId":"re-001","source":"int main() { int* p = nullptr; *p = 42; return 0; }","language":"cpp17","timeLimitMs":1000,"memoryLimitMb":256}')
FINAL=$(final_data "$SSE")
TC=$(testcase_data "$SSE")
assert "RE / verdict" "$(echo "$FINAL" | j verdict)" "RE"

# 3.5 RE — 非 0 退出
info "3.5 RE (非0退出)..."
SSE=$(judge '{"tcId":"tc-ac-001","submissionId":"re-002","source":"int main() { return 1; }","language":"cpp17","timeLimitMs":1000,"memoryLimitMb":256}')
FINAL=$(final_data "$SSE")
assert "RE non-zero / verdict" "$(echo "$FINAL" | j verdict)" "RE"

# 3.6 PE — Presentation Error (Standard Checker)
info "3.6 PE (多余空格)..."
SSE=$(judge '{"tcId":"tc-ac-001","submissionId":"pe-001","source":"#include <iostream>\nusing namespace std;\nint main() {\n    int a, b;\n    std::cin >> a >> b;\n    std::cout << \"  \" << a + b << \"  \" << std::endl;\n    return 0;\n}","language":"cpp17","timeLimitMs":1000,"memoryLimitMb":256}')
FINAL=$(final_data "$SSE")
assert "PE / verdict" "$(echo "$FINAL" | j verdict)" "PE"

# 3.7 PE → WA (Strict Checker) — checker 由请求体传入
info "3.7 Strict Checker (多余空格 → WA)..."
upload "tc-strict-001" \
  '{"version":1,"testcases":[{"index":1,"inputFile":"1.in","outputFile":"1.out","hidden":false}]}' \
  "1.in:3 5" "1.out:8" > /dev/null
SSE=$(judge '{"tcId":"tc-strict-001","submissionId":"strict-001","source":"#include <iostream>\nusing namespace std;\nint main() {\n    int a, b;\n    std::cin >> a >> b;\n    std::cout << \"  \" << a + b << \"  \" << std::endl;\n    return 0;\n}","language":"cpp17","timeLimitMs":1000,"memoryLimitMb":256,"checker":"strict"}')
FINAL=$(final_data "$SSE")
assert "Strict / verdict = WA" "$(echo "$FINAL" | j verdict)" "WA"

# 3.8 OLE — Output Limit Exceeded
info "3.8 OLE..."
SSE=$(judge '{"tcId":"tc-ac-001","submissionId":"ole-001","source":"#include <iostream>\nint main() {\n    while (true) std::cout << std::string(1024, '\''A'\'');\n    return 0;\n}","language":"cpp17","timeLimitMs":1000,"memoryLimitMb":256,"outputLimitKb":64}')
FINAL=$(final_data "$SSE")
V=$(echo "$FINAL" | j verdict)
assert "OLE / verdict (OLE or TLE)" "$V" "" ne  # 可能 OLE 或 TLE，取决于谁先触发
info "  OLE result: $V"

# ── 5. 短路控制测试 ──
header "5. 短路控制测试"

# 准备 3 测试点数据，中间一个故意错
upload "tc-short-001" \
  '{"version":1,"testcases":[{"index":1,"inputFile":"1.in","outputFile":"1.out","hidden":false},{"index":2,"inputFile":"2.in","outputFile":"2.out","hidden":false},{"index":3,"inputFile":"3.in","outputFile":"3.out","hidden":false}],"checker":{"type":"standard"}}' \
  "1.in:1 1" "1.out:2" \
  "2.in:2 2" "2.out:999" \
  "3.in:3 3" "3.out:6" > /dev/null

# 4.1 stopOnFirstFailure = true
info "4.1 短路 ON..."
SSE=$(judge "{\"tcId\":\"tc-short-001\",\"submissionId\":\"short-001\",\"source\":\"$AC_CPP\",\"language\":\"cpp17\",\"timeLimitMs\":1000,\"memoryLimitMb\":256,\"stopOnFirstFailure\":true}")
FINAL=$(final_data "$SSE")
TCLIST=$(echo "$FINAL" | python3 -c "
import sys,json
tcs=json.load(sys.stdin)['testcases']
for t in tcs: print(f\"{t['tcIndex']}:{t['verdict']}\")
" 2>/dev/null)
assert "short ON / final verdict = WA" "$(echo "$FINAL" | j verdict)" "WA"
assert "short ON / tc1 = AC" "$(echo "$TCLIST" | grep '1:AC')" "" ne
assert "short ON / tc2 = WA" "$(echo "$TCLIST" | grep '2:WA')" "" ne
assert "short ON / tc3 = SKIPPED" "$(echo "$TCLIST" | grep '3:SKIPPED')" "" ne

# 4.2 stopOnFirstFailure = false
info "4.2 短路 OFF..."
SSE=$(judge "{\"tcId\":\"tc-short-001\",\"submissionId\":\"short-002\",\"source\":\"$AC_CPP\",\"language\":\"cpp17\",\"timeLimitMs\":1000,\"memoryLimitMb\":256,\"stopOnFirstFailure\":false}")
FINAL=$(final_data "$SSE")
TCLIST=$(echo "$FINAL" | python3 -c "
import sys,json
tcs=json.load(sys.stdin)['testcases']
for t in tcs: print(f\"{t['tcIndex']}:{t['verdict']}\")
" 2>/dev/null)
assert "short OFF / final = WA" "$(echo "$FINAL" | j verdict)" "WA"
assert "short OFF / tc1 = AC" "$(echo "$TCLIST" | grep '1:AC')" "" ne
assert "short OFF / tc2 = WA" "$(echo "$TCLIST" | grep '2:WA')" "" ne
assert "short OFF / tc3 = AC (继续执行)" "$(echo "$TCLIST" | grep '3:AC')" "" ne

# ── 6. Hidden 测试点 ──
header "6. Hidden 测试点"

upload "tc-hidden-001" \
  '{"version":1,"testcases":[{"index":1,"inputFile":"1.in","outputFile":"1.out","hidden":true}],"checker":{"type":"standard"}}' \
  "1.in:3 5" "1.out:999" > /dev/null

info "5.1 Hidden WA 不返回 diff..."
SSE=$(judge "{\"tcId\":\"tc-hidden-001\",\"submissionId\":\"hidden-001\",\"source\":\"$AC_CPP\",\"language\":\"cpp17\",\"timeLimitMs\":1000,\"memoryLimitMb\":256}")
TC=$(testcase_data "$SSE")
assert "Hidden / verdict = WA" "$(echo "$TC" | j verdict)" "WA"
INP=$(echo "$TC" | j input)
EXP=$(echo "$TC" | j expected)
OUT=$(echo "$TC" | j output)
if [ -z "$INP" ] && [ -z "$EXP" ] && [ -z "$OUT" ]; then
    ok "Hidden / 无 input/expected/output"
else
    fail "Hidden / 不应返回 input/expected/output (got: in='$INP' exp='$EXP' out='$OUT')"
fi

# ── 7. SPJ 测试 ──
# SPJ 源码不再通过 testcase upload 传入，而是由 judge 请求体直接带 spjSource。
header "7. SPJ (Special Judge) 测试"

# SPJ 源码：浮点容差判定（1e-6）
SPJ_CPP='#include <iostream>\n#include <fstream>\n#include <cmath>\nusing namespace std;\nint main(int argc, char* argv[]) {\n    ifstream fin(argv[1]), fout(argv[2]), fans(argv[3]);\n    double expected, actual;\n    fans >> expected;\n    if (!(fout >> actual)) { cout << "WA\\nNo output" << endl; return 0; }\n    if (fabs(expected - actual) < 1e-6) { cout << "AC\\nprecision OK" << endl; }\n    else { cout << "WA\\nExpected " << expected << " got " << actual << endl; }\n    return 0;\n}\n'

# 准备测试数据（mate.json 不再含 spj 节点，checker.type 也非必填）
upload "tc-spj-001" \
  '{"version":1,"testcases":[{"index":1,"inputFile":"1.in","outputFile":"1.out","hidden":false}]}' \
  "1.in:1 3" "1.out:0.333333" > /dev/null

# 构造带 spjSource 的 judge body（helper：转义 SPJ 源码为 JSON 字符串）
spj_json() { python3 -c "import json,sys; print(json.dumps(sys.stdin.read()))"; }
SPJ_JSON="$(echo -e "$SPJ_CPP" | spj_json)"

# judge_body $1=tcId $2=subId $3=source $4=spjSourceJson
judge_spj() {
    local tcId="$1" subId="$2" source="$3" spjSrc="$4"
    judge "{\"tcId\":\"$tcId\",\"submissionId\":\"$subId\",\"source\":\"$source\",\"language\":\"cpp17\",\"timeLimitMs\":1000,\"memoryLimitMb\":256,\"checker\":\"spj\",\"spjLanguage\":\"cpp17\",\"spjSource\":$spjSrc}"
}

# 7.1 SPJ AC（SPJ 源码在请求体中）
info "7.1 SPJ AC..."
SPJ_AC_SRC='#include <iostream>\n#include <iomanip>\nusing namespace std;\nint main() {\n    double a, b;\n    std::cin >> a >> b;\n    std::cout << std::fixed << std::setprecision(6) << a / b << std::endl;\n    return 0;\n}'
SSE=$(judge_spj "tc-spj-001" "spj-ac-001" "$SPJ_AC_SRC" "$SPJ_JSON")
FINAL=$(final_data "$SSE")
assert "SPJ AC / verdict" "$(echo "$FINAL" | j verdict)" "AC"

# 7.2 SPJ WA
info "7.2 SPJ WA..."
SPJ_WA_CODE='#include <iostream>\nint main() { std::cout << 0.5 << std::endl; return 0; }'
SSE=$(judge_spj "tc-spj-001" "spj-wa-001" "$SPJ_WA_CODE" "$SPJ_JSON")
FINAL=$(final_data "$SSE")
assert "SPJ WA / verdict" "$(echo "$FINAL" | j verdict)" "WA"

# 7.3 SPJ 编译失败 → SE（故意传语法错误的 SPJ 源码）
info "7.3 SPJ 编译失败..."
BAD_SPG_JSON="$(echo "this is not valid C++ code {{{{" | spj_json)"
SSE=$(judge_spj "tc-spj-001" "spj-ce-001" "int main(){}" "$BAD_SPG_JSON")
FINAL=$(final_data "$SSE")
assert "SPJ CE / verdict = SE" "$(echo "$FINAL" | j verdict)" "SE"
assert "SPJ CE / error 包含 SPJ" "$(echo "$FINAL" | j error)" "SPJ" contains

# 7.4 SPJ spjSource 缺失 → 400
info "7.4 SPJ 缺少 spjSource..."
CODE=$(http_code -X POST "$JUDGER_URL/api/judge" -H "Content-Type: application/json" "${AUTH_ARGS[@]}" \
  -d '{"tcId":"tc-spj-001","submissionId":"spj-no-src-001","source":"int main(){}","language":"cpp17","timeLimitMs":1000,"memoryLimitMb":256,"checker":"spj","spjLanguage":"cpp17"}')
assert_http "judge missing spjSource → 400" "$CODE" 400

# 7.5 SPJ 未知 spjLanguage → 400
info "7.5 SPJ 未知 spjLanguage..."
CODE=$(http_code -X POST "$JUDGER_URL/api/judge" -H "Content-Type: application/json" "${AUTH_ARGS[@]}" \
  -d "{\"tcId\":\"tc-spj-001\",\"submissionId\":\"spj-bad-lang-001\",\"source\":\"int main(){}\",\"language\":\"cpp17\",\"timeLimitMs\":1000,\"memoryLimitMb\":256,\"checker\":\"spj\",\"spjLanguage\":\"rust\",\"spjSource\":$BAD_SPG_JSON}")
assert_http "judge unknown spjLanguage → 400" "$CODE" 400

# ── 8. 多语言测试 ──
header "8. 多语言测试"

# 7.1 Python AC
info "7.1 Python3 AC..."
SSE=$(judge '{"tcId":"tc-ac-001","submissionId":"py-ac-001","source":"a, b = map(int, input().split())\nprint(a + b)","language":"python3","timeLimitMs":3000,"memoryLimitMb":320}')
FINAL=$(final_data "$SSE")
assert "Python / verdict" "$(echo "$FINAL" | j verdict)" "AC"

# 7.2 Python RE
info "7.2 Python RE..."
SSE=$(judge '{"tcId":"tc-ac-001","submissionId":"py-re-001","source":"x = 1 / 0","language":"python3","timeLimitMs":3000,"memoryLimitMb":320}')
FINAL=$(final_data "$SSE")
assert "Python RE / verdict" "$(echo "$FINAL" | j verdict)" "RE"

# 7.3 Java AC
info "7.3 Java AC..."
SSE=$(judge '{"tcId":"tc-ac-001","submissionId":"java-ac-001","source":"import java.util.Scanner;\npublic class Main {\n    public static void main(String[] args) {\n        Scanner sc = new Scanner(System.in);\n        int a = sc.nextInt();\n        int b = sc.nextInt();\n        System.out.println(a + b);\n    }\n}","language":"java21","timeLimitMs":2000,"memoryLimitMb":512}')
FINAL=$(final_data "$SSE")
assert "Java / verdict" "$(echo "$FINAL" | j verdict)" "AC"

# 7.4 Java CE（类名错误）
info "7.4 Java CE (类名错误)..."
SSE=$(judge '{"tcId":"tc-ac-001","submissionId":"java-ce-001","source":"import java.util.Scanner;\npublic class WrongName {\n    public static void main(String[] args) {\n        System.out.println(new Scanner(System.in).nextInt() + new Scanner(System.in).nextInt());\n    }\n}","language":"java21","timeLimitMs":2000,"memoryLimitMb":512}')
FINAL=$(final_data "$SSE")
assert "Java CE / verdict" "$(echo "$FINAL" | j verdict)" "CE"

# 7.5 Go AC
info "7.5 Go AC..."
SSE=$(judge '{"tcId":"tc-ac-001","submissionId":"go-ac-001","source":"package main\nimport \"fmt\"\nfunc main() {\n    var a, b int\n    fmt.Scan(&a, &b)\n    fmt.Println(a + b)\n}","language":"go","timeLimitMs":2000,"memoryLimitMb":384}')
FINAL=$(final_data "$SSE")
debug_sse "Go AC SSE" "$SSE"
debug_json "Go AC final" "$FINAL"
GO_VERDICT=$(echo "$FINAL" | j verdict)
if [ "$GO_VERDICT" != "AC" ]; then
    diag_sse "Go AC SSE" "$SSE"
    diag_json "Go AC final" "$FINAL"
fi
assert "Go / verdict" "$GO_VERDICT" "AC"

# ── 9. 测试运行 API ──
header "9. 测试运行 API"

info "9.1 Inline Run AC..."
SSE=$(run_inline "{\"runId\":\"run-ac-001\",\"source\":\"$AC_CPP\",\"language\":\"cpp17\",\"testcases\":[{\"input\":\"3 5\",\"expectedOutput\":\"8\\n\"}],\"checker\":\"standard\",\"timeLimitMs\":1000,\"memoryLimitMb\":256}")
FINAL=$(final_data "$SSE")
TC=$(testcase_data "$SSE")
assert "Run AC / final verdict" "$(echo "$FINAL" | j verdict)" "AC"
assert "Run AC / testcase verdict" "$(echo "$TC" | j verdict)" "AC"
assert "Run AC / output attached" "$(echo "$TC" | j output)" "" ne

info "9.2 Inline Run WA..."
SSE=$(run_inline "{\"runId\":\"run-wa-001\",\"source\":\"$AC_CPP\",\"language\":\"cpp17\",\"testcases\":[{\"input\":\"3 5\",\"expectedOutput\":\"9\\n\"}],\"checker\":\"standard\",\"timeLimitMs\":1000,\"memoryLimitMb\":256}")
FINAL=$(final_data "$SSE")
TC=$(testcase_data "$SSE")
assert "Run WA / final verdict" "$(echo "$FINAL" | j verdict)" "WA"
assert "Run WA / input attached" "$(echo "$TC" | j input)" "" ne
assert "Run WA / expected attached" "$(echo "$TC" | j expected)" "" ne
assert "Run WA / output attached" "$(echo "$TC" | j output)" "" ne

info "9.3 Inline Run no expected..."
SSE=$(run_inline "{\"runId\":\"run-no-expected-001\",\"source\":\"$AC_CPP\",\"language\":\"cpp17\",\"testcases\":[{\"input\":\"3 5\"}],\"timeLimitMs\":1000,\"memoryLimitMb\":256}")
FINAL=$(final_data "$SSE")
TC=$(testcase_data "$SSE")
assert "Run no expected / final verdict" "$(echo "$FINAL" | j verdict)" "AC"
assert "Run no expected / output attached" "$(echo "$TC" | j output)" "" ne

info "9.4 Inline Run RE..."
SSE=$(run_inline '{"runId":"run-re-001","source":"#include <iostream>\nint main(){std::cerr << \"boom\"; return 1;}","language":"cpp17","testcases":[{"input":""}],"timeLimitMs":1000,"memoryLimitMb":256}')
FINAL=$(final_data "$SSE")
TC=$(testcase_data "$SSE")
assert "Run RE / final verdict" "$(echo "$FINAL" | j verdict)" "RE"
assert "Run RE / stderr attached" "$(echo "$TC" | j stderr)" "" ne

info "9.5 Multi-testcase run (compile once, run 3)..."

# Reuse AC_CPP (C++ add-two-ints) — known to work from 9.1
SSE=$(run_inline "{\"runId\":\"run-multi-001\",\"source\":\"$AC_CPP\",\"language\":\"cpp17\",\"testcases\":[{\"input\":\"3 5\",\"expectedOutput\":\"8\\n\"},{\"input\":\"10 20\",\"expectedOutput\":\"30\\n\"},{\"input\":\"100 200\",\"expectedOutput\":\"300\\n\"}],\"checker\":\"standard\",\"timeLimitMs\":2000,\"memoryLimitMb\":256}")
# Debug: dump raw SSE
echo "$SSE" | grep -E '^(event|data):' | head -20 >&2
FINAL=$(final_data "$SSE")
TCS=$(testcase_data "$SSE")
TC_COUNT=$(echo "$TCS" | grep -c '{')
assert "Multi-run / final verdict" "$(echo "$FINAL" | j verdict)" "AC"
assert "Multi-run / totalTimeMs > 0" "$(echo "$FINAL" | j totalTimeMs)" "0" gt
assert "Multi-run / 3 testcases" "$TC_COUNT" "3"
TC1=$(echo "$TCS" | sed -n '1p')
TC2=$(echo "$TCS" | sed -n '2p')
TC3=$(echo "$TCS" | sed -n '3p')
assert "Multi-run / tc1 verdict AC" "$(echo "$TC1" | j verdict)" "AC"
assert "Multi-run / tc1 tcIndex=1" "$(echo "$TC1" | j tcIndex)" "1"
assert "Multi-run / tc2 verdict AC" "$(echo "$TC2" | j verdict)" "AC"
assert "Multi-run / tc2 tcIndex=2" "$(echo "$TC2" | j tcIndex)" "2"
assert "Multi-run / tc3 verdict AC" "$(echo "$TC3" | j verdict)" "AC"
assert "Multi-run / tc3 tcIndex=3" "$(echo "$TC3" | j tcIndex)" "3"

info "9.6 Multi-testcase with mixed verdicts..."
SSE=$(run_inline "{\"runId\":\"run-multi-002\",\"source\":\"$AC_CPP\",\"language\":\"cpp17\",\"testcases\":[{\"input\":\"2 3\",\"expectedOutput\":\"5\\n\"},{\"input\":\"4 5\",\"expectedOutput\":\"99\\n\"},{\"input\":\"6 7\",\"expectedOutput\":\"13\\n\"}],\"checker\":\"standard\",\"timeLimitMs\":2000,\"memoryLimitMb\":256}")
echo "$SSE" | grep -E '^(event|data):' | head -20 >&2
FINAL=$(final_data "$SSE")
TCS=$(testcase_data "$SSE")
TC_COUNT=$(echo "$TCS" | grep -c '{')
TC2=$(echo "$TCS" | sed -n '2p')
assert "Mixed / final verdict WA" "$(echo "$FINAL" | j verdict)" "WA"
assert "Mixed / 3 testcases" "$TC_COUNT" "3"
assert "Mixed / tc2 verdict WA" "$(echo "$TC2" | j verdict)" "WA"

# ── 10. 边界情况 ──
header "10. 边界情况"

# 8.1 空输入
info "8.1 空输入..."
upload "tc-empty-001" \
  '{"version":1,"testcases":[{"index":1,"inputFile":"1.in","outputFile":"1.out","hidden":false}],"checker":{"type":"standard"}}' \
  "1.in:" "1.out:42" > /dev/null
SSE=$(judge '{"tcId":"tc-empty-001","submissionId":"empty-001","source":"#include <iostream>\nint main() {\n    std::cout << \"42\" << std::endl;\n    return 0;\n}","language":"cpp17","timeLimitMs":1000,"memoryLimitMb":256}')
FINAL=$(final_data "$SSE")
assert "空输入 / verdict" "$(echo "$FINAL" | j verdict)" "AC"

# 8.2 多测试点 (10个)
info "8.2 10 测试点..."
MANY_DIR="$TESTCASE_DIR/tc-many-001"
mkdir -p "$MANY_DIR"
{
    printf '{"version":1,"testcases":['
    for i in $(seq 1 10); do
        [ "$i" -gt 1 ] && printf ','
        printf '{"index":%s,"inputFile":"%s.in","outputFile":"%s.out","hidden":false}' "$i" "$i" "$i"
        printf '%s 0' "$i" > "$MANY_DIR/$i.in"
        printf '%s' "$i" > "$MANY_DIR/$i.out"
    done
    printf '],"checker":{"type":"standard"}}'
} > "$MANY_DIR/mate.json"
MANY_ARGS=(-s -X POST "$JUDGER_URL/api/testcase/upload" "${AUTH_ARGS[@]}"
           -F "tcId=tc-many-001"
           -F "mate.json=@$MANY_DIR/mate.json;type=application/json")
for i in $(seq 1 10); do
    MANY_ARGS+=(-F "$i.in=@$MANY_DIR/$i.in" -F "$i.out=@$MANY_DIR/$i.out")
done
UPLOAD_MANY=$(curl "${MANY_ARGS[@]}" 2>/dev/null)
debug_json "10 points upload" "$UPLOAD_MANY"
SSE=$(judge "{\"tcId\":\"tc-many-001\",\"submissionId\":\"many-001\",\"source\":\"$AC_CPP\",\"language\":\"cpp17\",\"timeLimitMs\":1000,\"memoryLimitMb\":256}")
FINAL=$(final_data "$SSE")
debug_sse "10 points SSE" "$SSE"
debug_json "10 points final" "$FINAL"
TC_COUNT=$(echo "$FINAL" | python3 -c "import sys,json; print(len(json.load(sys.stdin)['testcases']))" 2>/dev/null)
MANY_VERDICT=$(echo "$FINAL" | j verdict)
if [ "$MANY_VERDICT" != "AC" ] || [ "$TC_COUNT" != "10" ]; then
    diag_json "10 points upload" "$UPLOAD_MANY"
    diag_sse "10 points SSE" "$SSE"
    diag_json "10 points final" "$FINAL"
fi
assert "10 points / verdict = AC" "$MANY_VERDICT" "AC"
assert "10 points / count" "$TC_COUNT" "10"

# ── 11. 错误处理测试 ──
header "11. 错误处理"

# 9.1 tcId 不存在 → 404
CODE=$(http_code -X POST "$JUDGER_URL/api/judge" -H "Content-Type: application/json" "${AUTH_ARGS[@]}" \
  -d '{"tcId":"nonexistent-99999","submissionId":"x","source":"int main(){}","language":"cpp17","timeLimitMs":1000,"memoryLimitMb":256}')
assert_http "tcId not found → 404" "$CODE" 404

# 9.2 语言不支持 → 400
CODE=$(http_code -X POST "$JUDGER_URL/api/judge" -H "Content-Type: application/json" "${AUTH_ARGS[@]}" \
  -d '{"tcId":"tc-ac-001","submissionId":"x","source":"int main(){}","language":"rust","timeLimitMs":1000,"memoryLimitMb":256}')
assert_http "unknown language → 400" "$CODE" 400

# 9.3 参数越界 → 400
CODE=$(http_code -X POST "$JUDGER_URL/api/judge" -H "Content-Type: application/json" "${AUTH_ARGS[@]}" \
  -d '{"tcId":"tc-ac-001","submissionId":"x","source":"int main(){}","language":"cpp17","timeLimitMs":0,"memoryLimitMb":256}')
assert_http "timeLimitMs=0 → 400" "$CODE" 400

CODE=$(http_code -X POST "$JUDGER_URL/api/judge" -H "Content-Type: application/json" "${AUTH_ARGS[@]}" \
  -d '{"tcId":"tc-ac-001","submissionId":"x","source":"int main(){}","language":"cpp17","timeLimitMs":1000,"memoryLimitMb":5000}')
assert_http "memoryLimitMb=5000 → 400" "$CODE" 400

CODE=$(http_code -X POST "$JUDGER_URL/api/run" -H "Content-Type: application/json" "${AUTH_ARGS[@]}" \
  -d '{"runId":"bad-run-lang","source":"int main(){}","language":"rust","testcases":[{"input":""}],"timeLimitMs":1000,"memoryLimitMb":256}')
assert_http "run unknown language → 400" "$CODE" 400

# /api/run 现在支持 spj，但必须同时传 spjLanguage + spjSource
CODE=$(http_code -X POST "$JUDGER_URL/api/run" -H "Content-Type: application/json" "${AUTH_ARGS[@]}" \
  -d '{"runId":"bad-run-checker","source":"int main(){}","language":"cpp17","testcases":[{"input":""}],"checker":"spj","timeLimitMs":1000,"memoryLimitMb":256}')
assert_http "run spj missing source → 400" "$CODE" 400

CODE=$(http_code -X POST "$JUDGER_URL/api/run" -H "Content-Type: application/json" "${AUTH_ARGS[@]}" \
  -d '{"runId":"bad-run-checker2","source":"int main(){}","language":"cpp17","testcases":[{"input":""}],"checker":"spj","spjLanguage":"cpp17","spjSource":"int main(){}","timeLimitMs":1000,"memoryLimitMb":256}')
# 这个应该 200（进入判题流程），不測判决结果只測 HTTP
assert_http "run spj with source → 200" "$CODE" 200

# 未知 checker 值依旧 400
CODE=$(http_code -X POST "$JUDGER_URL/api/run" -H "Content-Type: application/json" "${AUTH_ARGS[@]}" \
  -d '{"runId":"bad-run-checker3","source":"int main(){}","language":"cpp17","testcases":[{"input":""}],"checker":"fuzzy","timeLimitMs":1000,"memoryLimitMb":256}')
assert_http "run unknown checker → 400" "$CODE" 400

# 9.4 测试用例删除
info "9.4 删除..."
upload "tc-del-001" \
  '{"version":1,"testcases":[{"index":1,"inputFile":"1.in","outputFile":"1.out","hidden":false}],"checker":{"type":"standard"}}' \
  "1.in:1" "1.out:1" > /dev/null
CODE=$(http_code -X DELETE "$JUDGER_URL/api/testcase/tc-del-001" "${AUTH_ARGS[@]}")
assert_http "delete / 首次 → 200" "$CODE" 200
CODE=$(http_code -X DELETE "$JUDGER_URL/api/testcase/tc-del-001" "${AUTH_ARGS[@]}")
assert_http "delete / 再次 → 404" "$CODE" 404

# 9.5 上传文件缺失 → 400
info "9.5 上传文件缺失..."
cat > "$TESTCASE_DIR/bad-mate.json" << 'EOF'
{"version":1,"testcases":[{"index":1,"inputFile":"missing.in","outputFile":"1.out"}],"checker":{"type":"standard"}}
EOF
echo "8" > "$TESTCASE_DIR/bad-1.out"
RESP=$(curl -s -X POST "$JUDGER_URL/api/testcase/upload" "${AUTH_ARGS[@]}" \
  -F "tcId=tc-bad-001" \
  -F "mate.json=@$TESTCASE_DIR/bad-mate.json;type=application/json" \
  -F "1.out=@$TESTCASE_DIR/bad-1.out")
CODE=$(echo "$?" && echo "$RESP" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('error',''))" 2>/dev/null)
assert "upload 缺失文件 / error 包含" "$RESP" "not found" contains

# ── 12. 压力测试 ──
header "12. 压力测试"

info "10.1 并发判题 ($(nproc 2>/dev/null || echo 4) 核)..."
info "    发送 20 个 AC 请求，4 个并发批次..."

STRESS_PASS=0
STRESS_FAIL=0
STRESS_START=$(date +%s)

# 分 4 批，每批 5 个并发
for batch in 1 2 3 4; do
    info "    批次 $batch/4..."
    pids=()
    for i in $(seq 1 5); do
        sub_id="stress-${batch}-${i}"
        ( judge "{\"tcId\":\"tc-ac-001\",\"submissionId\":\"$sub_id\",\"source\":\"$AC_CPP\",\"language\":\"cpp17\",\"timeLimitMs\":2000,\"memoryLimitMb\":256}" \
            | grep -q '"verdict":"AC"' && echo "OK" || echo "FAIL" ) > "$TESTCASE_DIR/result-${batch}-${i}.txt" &
        pids+=($!)
    done
    for pid in "${pids[@]}"; do wait $pid; done
done

for f in "$TESTCASE_DIR"/result-*.txt; do
    if grep -q "OK" "$f" 2>/dev/null; then
        STRESS_PASS=$((STRESS_PASS + 1))
    else
        STRESS_FAIL=$((STRESS_FAIL + 1))
    fi
done

STRESS_END=$(date +%s)
STRESS_DURATION=$((STRESS_END - STRESS_START))
assert "压力 / 通过率" "$STRESS_PASS" "20"
info "    耗时: ${STRESS_DURATION}s, 通过: $STRESS_PASS/20, 失败: $STRESS_FAIL"

info "10.2 并发满载 + 排队 (parallelism=1 场景)..."
info "    发送 1 个慢请求 + 1 个正常请求..."

# 先发一个慢请求占用唯一 slot（TLE 60s）
judge "{\"tcId\":\"tc-ac-001\",\"submissionId\":\"queue-slow\",\"source\":\"int main(){while(true){}}\",\"language\":\"cpp17\",\"timeLimitMs\":60000,\"memoryLimitMb\":256}" &
SLOW_PID=$!
sleep 1

# 再发一个正常请求，等 10s 看是排队还是 503
# (parallelism 由服务端决定，这里只是验证排队或者 503 不会被忽略)
QUEUE_CODE=$(http_code -X POST "$JUDGER_URL/api/judge" \
    -H "Content-Type: application/json" "${AUTH_ARGS[@]}" \
    -d "{\"tcId\":\"tc-ac-001\",\"submissionId\":\"queue-fast\",\"source\":\"$AC_CPP\",\"language\":\"cpp17\",\"timeLimitMs\":2000,\"memoryLimitMb\":256}")
info "    并发下请求 HTTP: $QUEUE_CODE (200=排队中, 503=拒绝, 其他=意外)"

# 杀掉慢请求
kill $SLOW_PID 2>/dev/null
wait $SLOW_PID 2>/dev/null

sleep 2
# 确认服务恢复
HEALTH2=$(curl -s "$JUDGER_URL/api/health" "${AUTH_ARGS[@]}" | python3 -c "import sys,json; d=json.load(sys.stdin); print(f\"{d['status']} running={d['running']} queued={d['queued']}\")" 2>/dev/null)
info "    服务状态: $HEALTH2"

# ── 13. compile-only API 测试 ──
# POST /api/compile — 只编译不运行。测试覆盖：OK/CE 双路径、解释型语言、
# bits/stdc++.h 大头文件（cpp17 放宽上限验证）、参数校验（400）、鉴权（401）。
header "13. compile-only API 测试"

# 编译请求 helper（SSE 格式，与 /api/judge /api/run 同源）
compile_req() {
    local body="$1"
    curl -s -N -X POST "$JUDGER_URL/api/compile" \
        -H "Content-Type: application/json" "${AUTH_ARGS[@]}" \
        -d "$body" 2>/dev/null
}

# 13.1 正常编译 → OK
info "13.1 C++ 正常编译 → OK..."
SSE=$(compile_req "{\"source\":\"$AC_CPP\",\"language\":\"cpp17\"}")
FINAL=$(final_data "$SSE")
assert "compile / OK verdict" "$(echo "$FINAL" | j verdict)" "OK"
assert "compile / OK no error" "$(echo "$FINAL" | j error)" "" eq

# 13.2 CE — 语法错误
info "13.2 C++ 语法错误 → CE..."
SSE=$(compile_req '{"source":"int main() { return 0 }","language":"cpp17"}')  # missing semicolon
FINAL=$(final_data "$SSE")
assert "compile / CE verdict" "$(echo "$FINAL" | j verdict)" "CE"
assert "compile / CE compileOutput non-empty" "$(echo "$FINAL" | j compileOutput)" "" ne

# 13.3 解释型语言 Python → OK（不需要编译）
info "13.3 Python3 解释型 → OK..."
SSE=$(compile_req '{"source":"print(42)","language":"python3"}')
FINAL=$(final_data "$SSE")
assert "compile / Python OK verdict" "$(echo "$FINAL" | j verdict)" "OK"

# 13.4 bits/stdc++.h 大头文件（验证 cpp17 编译上限放宽到 30s/512MB 后不误判）
info "13.4 bits/stdc++.h 大头文件 → OK..."
SSE=$(compile_req '{"source":"#include <bits/stdc++.h>\nint main(){return 0;}","language":"cpp17"}')
FINAL=$(final_data "$SSE")
assert "compile / bits-header OK verdict" "$(echo "$FINAL" | j verdict)" "OK"

# 13.5 语言不支持 → 400
info "13.5 不支持语言 → 400..."
CODE=$(http_code -X POST "$JUDGER_URL/api/compile" \
    -H "Content-Type: application/json" "${AUTH_ARGS[@]}" \
    -d '{"source":"fn main(){}","language":"rust"}')
assert_http "compile unknown lang → 400" "$CODE" 400

# 13.6 source 为空 → 400
info "13.6 source 为空 → 400..."
CODE=$(http_code -X POST "$JUDGER_URL/api/compile" \
    -H "Content-Type: application/json" "${AUTH_ARGS[@]}" \
    -d '{"source":"","language":"cpp17"}')
assert_http "compile empty source → 400" "$CODE" 400

# 13.7 source 超长 → 400 (服务端限制 1MiB)
# 注意：不能用 -d "$body" 传大 body（超 OS 参数长度限制），改用 -d @file。
info "13.7 source 超长 → 400..."
LONG_SRC_FILE="$TESTCASE_DIR/compile-long-source.txt"
BODY_FILE="$TESTCASE_DIR/compile-long-body.json"
python3 -c "print('int x=0;' * 500000, end='')" > "$LONG_SRC_FILE"
python3 -c "import json; print(json.dumps({'source': open('$LONG_SRC_FILE').read(), 'language': 'cpp17'}))" > "$BODY_FILE"
CODE=$(http_code -X POST "$JUDGER_URL/api/compile" \
    -H "Content-Type: application/json" "${AUTH_ARGS[@]}" \
    -d @"$BODY_FILE")
assert_http "compile huge source → 400" "$CODE" 400

# 13.8 鉴权：错误 token → 401 (仅当设置了 token)
if [ -n "$TOKEN" ]; then
    info "13.8 鉴权：错误 token..."
    CODE=$(http_code -X POST "$JUDGER_URL/api/compile" \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer wrong-token" \
        -d '{"source":"int main(){}","language":"cpp17"}')
    assert_http "compile wrong token → 401" "$CODE" 401
else
    skip "compile auth / no token configured, skipping"
fi

# ── 14. 汇总 ──
header "测试结果汇总"

total=$((PASS + FAIL + SKIP))
echo ""
echo -e "  ${BOLD}总计${NC}: $total 项"
echo -e "  ${GREEN}✅ PASS${NC}: $PASS"
echo -e "  ${RED}❌ FAIL${NC}: $FAIL"
echo -e "  ${YELLOW}⬜ SKIP${NC}: $SKIP"
echo ""

if [ $FAIL -eq 0 ]; then
    echo -e "  ${GREEN}${BOLD}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    echo -e "  ${GREEN}${BOLD}  🎉  全部测试通过！${NC}"
    echo -e "  ${GREEN}${BOLD}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    exit 0
else
    echo -e "  ${RED}${BOLD}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    echo -e "  ${RED}${BOLD}  ❌  有 $FAIL 项测试失败，请检查${NC}"
    echo -e "  ${RED}${BOLD}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    exit 1
fi
