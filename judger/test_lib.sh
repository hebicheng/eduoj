#!/usr/bin/env bash

set -uo pipefail

JUDGER_URL="${JUDGER_URL:-http://localhost:5090}"
TOKEN="${JUDGER_TOKEN:-${TOKEN:-}}"
AUTH_ARGS=()
if [ -n "$TOKEN" ]; then
    AUTH_ARGS=(-H "Authorization: Bearer $TOKEN")
fi

PASS=0
FAIL=0
SKIP=0
TESTCASE_DIR="${TESTCASE_DIR:-$(mktemp -d /tmp/judger-testcase-XXXXXX)}"
TEST_LIB_OWNS_TMP="${TEST_LIB_OWNS_TMP:-1}"
if [ "$TEST_LIB_OWNS_TMP" = "1" ]; then
    trap 'rm -rf "$TESTCASE_DIR"' EXIT
fi

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
BOLD='\033[1m'
NC='\033[0m'

header() { echo -e "\n${BOLD}${CYAN}══════════════════════════════════════════════${NC}"; echo -e "${BOLD}${CYAN}  $*${NC}"; echo -e "${BOLD}${CYAN}══════════════════════════════════════════════${NC}"; }
ok() { echo -e "  ${GREEN}✅ PASS${NC} $*"; PASS=$((PASS + 1)); }
fail() { echo -e "  ${RED}❌ FAIL${NC} $*"; FAIL=$((FAIL + 1)); }
skip() { echo -e "  ${YELLOW}⬜ SKIP${NC} $*"; SKIP=$((SKIP + 1)); }
info() { echo -e "  ${CYAN}⏳${NC} $*"; }

require_cmds() {
    local missing=0
    for cmd in "$@"; do
        if ! command -v "$cmd" >/dev/null 2>&1; then
            echo "missing required command: $cmd" >&2
            missing=1
        fi
    done
    [ "$missing" -eq 0 ] || exit 2
}

banner() {
    header "$1"
    echo "  Target : $JUDGER_URL"
    if [ -n "$TOKEN" ]; then
        echo "  Auth   : configured (len=${#TOKEN})"
    else
        echo "  Auth   : none"
    fi
    echo "  Temp   : $TESTCASE_DIR"
    echo "  Time   : $(date -u +%Y-%m-%dT%H:%M:%SZ)"
}

json_escape() {
    python3 -c 'import json,sys; print(json.dumps(sys.stdin.read())[1:-1])'
}

jq_field() {
    local field="$1"
    python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('$field',''))" 2>/dev/null
}

judge() {
    local body="$1"
    curl -s -N -X POST "$JUDGER_URL/api/judge" \
        -H "Content-Type: application/json" "${AUTH_ARGS[@]}" \
        -d "$body" 2>/dev/null
}

run_inline() {
    local body="$1"
    curl -s -N -X POST "$JUDGER_URL/api/run" \
        -H "Content-Type: application/json" "${AUTH_ARGS[@]}" \
        -d "$body" 2>/dev/null
}

final_data() {
    local sse="$1"
    echo "$sse" | sed -n '/^event: final$/,/^$/p' | grep '^data: ' | sed 's/^data: //'
}

testcase_data() {
    local sse="$1"
    echo "$sse" | sed -n '/^event: testcase$/,/^$/p' | grep '^data: ' | sed 's/^data: //'
}

http_code() {
    curl -s -o /dev/null -w "%{http_code}" "$@"
}

assert_eq() {
    local label="$1" actual="$2" expected="$3"
    [ "$actual" = "$expected" ] && ok "$label ($actual)" || fail "$label → expected '$expected', got '$actual'"
}

assert_ne() {
    local label="$1" actual="$2" expected="$3"
    [ "$actual" != "$expected" ] && ok "$label ($actual)" || fail "$label → expected ≠ '$expected', got '$actual'"
}

assert_contains() {
    local label="$1" actual="$2" expected="$3"
    echo "$actual" | grep -q "$expected" && ok "$label" || fail "$label → expected to contain '$expected', got '$actual'"
}

assert_not_contains() {
    local label="$1" actual="$2" expected="$3"
    ! echo "$actual" | grep -q "$expected" && ok "$label" || fail "$label → expected NOT to contain '$expected'"
}

assert_gt() {
    local label="$1" actual="$2" expected="$3"
    [ "$actual" -gt "$expected" ] 2>/dev/null && ok "$label ($actual)" || fail "$label → expected > $expected, got '$actual'"
}

assert_ge() {
    local label="$1" actual="$2" expected="$3"
    [ "$actual" -ge "$expected" ] 2>/dev/null && ok "$label ($actual)" || fail "$label → expected >= $expected, got '$actual'"
}

assert_le() {
    local label="$1" actual="$2" expected="$3"
    [ "$actual" -le "$expected" ] 2>/dev/null && ok "$label ($actual)" || fail "$label → expected <= $expected, got '$actual'"
}

assert_one_of() {
    local label="$1" actual="$2"
    shift 2
    local expected
    for expected in "$@"; do
        if [ "$actual" = "$expected" ]; then
            ok "$label ($actual)"
            return 0
        fi
    done
    fail "$label → expected one of '$*', got '$actual'"
}

assert_http() {
    local label="$1" actual="$2" expected="$3"
    [ "$actual" = "$expected" ] && ok "$label (HTTP $actual)" || fail "$label → expected HTTP $expected, got $actual"
}

upload_inline() {
    local tcId="$1"
    local mate="$2"
    shift 2
    local dir="$TESTCASE_DIR/$tcId"
    mkdir -p "$dir"
    printf '%s' "$mate" > "$dir/mate.json"
    local args=(-s -X POST "$JUDGER_URL/api/testcase/upload" "${AUTH_ARGS[@]}"
                -F "tcId=$tcId"
                -F "mate.json=@$dir/mate.json;type=application/json")
    local pair name content
    for pair in "$@"; do
        name="${pair%%:*}"
        content="${pair#*:}"
        printf '%s' "$content" > "$dir/$name"
        args+=(-F "$name=@$dir/$name")
    done
    curl "${args[@]}" 2>/dev/null
}

upload_dir() {
    local tcId="$1"
    local dir="$2"
    local args=(-s -X POST "$JUDGER_URL/api/testcase/upload" "${AUTH_ARGS[@]}"
                -F "tcId=$tcId"
                -F "mate.json=@$dir/mate.json;type=application/json")
    local file base
    while IFS= read -r file; do
        base="$(basename "$file")"
        [ "$base" = "mate.json" ] && continue
        args+=(-F "$base=@$file")
    done < <(find "$dir" -maxdepth 1 -type f | sort)
    curl "${args[@]}" 2>/dev/null
}

judge_source() {
    local tcId="$1" submissionId="$2" language="$3" source="$4" timeMs="$5" memoryMb="$6"
    local escaped
    escaped="$(printf '%s' "$source" | json_escape)"
    judge "{\"tcId\":\"$tcId\",\"submissionId\":\"$submissionId\",\"source\":\"$escaped\",\"language\":\"$language\",\"timeLimitMs\":$timeMs,\"memoryLimitMb\":$memoryMb}"
}

# 带 SPJ 的判题请求（checker/spjLanguage/spjSource 由调用方直接传入）
judge_source_spj() {
    local tcId="$1" submissionId="$2" language="$3" source="$4" timeMs="$5" memoryMb="$6" spjLang="$7" spjSrc="$8"
    local escaped_src escaped_spj
    escaped_src="$(printf '%s' "$source" | json_escape)"
    escaped_spj="$(printf '%s' "$spjSrc" | json_escape)"
    judge "{\"tcId\":\"$tcId\",\"submissionId\":\"$submissionId\",\"source\":\"$escaped_src\",\"language\":\"$language\",\"timeLimitMs\":$timeMs,\"memoryLimitMb\":$memoryMb,\"checker\":\"spj\",\"spjLanguage\":\"$spjLang\",\"spjSource\":\"$escaped_spj\"}"
}

# 带 SPJ 的测试运行请求
run_inline_spj() {
    local runId="$1" language="$2" source="$3" timeMs="$4" memoryMb="$5" spjLang="$6" spjSrc="$7" extra="$8"
    local escaped_src escaped_spj
    escaped_src="$(printf '%s' "$source" | json_escape)"
    escaped_spj="$(printf '%s' "$spjSrc" | json_escape)"
    run_inline "{\"runId\":\"$runId\",\"source\":\"$escaped_src\",\"language\":\"$language\",\"testcases\":[$extra],\"checker\":\"spj\",\"spjLanguage\":\"$spjLang\",\"spjSource\":\"$escaped_spj\",\"timeLimitMs\":$timeMs,\"memoryLimitMb\":$memoryMb}"
}

judge_source_extra() {
    local tcId="$1" submissionId="$2" language="$3" source="$4" timeMs="$5" memoryMb="$6" extra="$7"
    local escaped comma=""
    escaped="$(printf '%s' "$source" | json_escape)"
    if [ -n "$extra" ]; then
        comma=",$extra"
    fi
    judge "{\"tcId\":\"$tcId\",\"submissionId\":\"$submissionId\",\"source\":\"$escaped\",\"language\":\"$language\",\"timeLimitMs\":$timeMs,\"memoryLimitMb\":$memoryMb$comma}"
}

final_verdict() {
    final_data "$1" | jq_field verdict
}

health_json() {
    curl -s "$JUDGER_URL/api/health" "${AUTH_ARGS[@]}" 2>/dev/null
}

metrics_text() {
    curl -s "$JUDGER_URL/api/metrics" "${AUTH_ARGS[@]}" 2>/dev/null
}

metric_value() {
    local metrics="$1" name="$2"
    echo "$metrics" | awk -v n="$name" '$1 == n { print $2; found=1 } END { if (!found) print "" }'
}

delete_testcase() {
    local tcId="$1"
    curl -s -X DELETE "$JUDGER_URL/api/testcase/$tcId" "${AUTH_ARGS[@]}" >/dev/null 2>&1 || true
}

upload_ab_data() {
    local tcId="$1" input="${2:-3 5}" output="${3:-8}" hidden="${4:-false}"
    upload_inline "$tcId" \
        "{\"version\":1,\"testcases\":[{\"index\":1,\"inputFile\":\"1.in\",\"outputFile\":\"1.out\",\"hidden\":$hidden}],\"checker\":{\"type\":\"standard\"}}" \
        "1.in:$input" "1.out:$output" >/dev/null
}

cpp_ab_source() {
    cat <<'CPP'
#include <iostream>
using namespace std;
int main() {
    long long a, b;
    cin >> a >> b;
    cout << a + b << '\n';
    return 0;
}
CPP
}

print_summary() {
    local total=$((PASS + FAIL + SKIP))
    echo ""
    echo -e "  ${BOLD}总计${NC}: $total 项"
    echo -e "  ${GREEN}✅ PASS${NC}: $PASS"
    echo -e "  ${RED}❌ FAIL${NC}: $FAIL"
    echo -e "  ${YELLOW}⬜ SKIP${NC}: $SKIP"
    echo ""
    [ "$FAIL" -eq 0 ]
}

check_judger_available() {
    local health status
    health="$(curl -s "$JUDGER_URL/api/health" "${AUTH_ARGS[@]}" 2>/dev/null)"
    if [ -z "$health" ]; then
        fail "oj-judger 不可达 ($JUDGER_URL)"
        exit 1
    fi
    status="$(echo "$health" | jq_field status)"
    assert_ne "health / status non-empty" "$status" ""
}
