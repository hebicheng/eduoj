#!/usr/bin/env bash
# Resource and API boundary tests for oj-judger.
# Usage: JUDGER_URL=http://server:5090 JUDGER_TOKEN=... ./test_limits.sh

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=test_lib.sh
source "$SCRIPT_DIR/test_lib.sh"

require_cmds curl python3 sed grep awk date seq

RUN_ID="lim-$(date +%s)-$$"
TC_ID="tc-$RUN_ID"

json_field_expr() {
    local expr="$1"
    python3 -c "import json,sys; d=json.load(sys.stdin); print($expr)" 2>/dev/null
}

banner "oj-judger 资源边界测试"
check_judger_available
upload_ab_data "$TC_ID"

header "1. 运行资源限制"

SRC_BUSY='int main() { while (true) {} return 0; }'
START_NS=$(date +%s)
SSE=$(judge_source "$TC_ID" "$RUN_ID-cpu-tle" "cpp17" "$SRC_BUSY" 200 256)
END_NS=$(date +%s)
FINAL=$(final_data "$SSE")
assert_eq "CPU TLE / verdict" "$(echo "$FINAL" | jq_field verdict)" "TLE"
assert_le "CPU TLE / wall seconds bounded" "$((END_NS - START_NS))" "8"

SRC_SLEEP=$(cat <<'CPP'
#include <unistd.h>
int main() {
    sleep(10);
    return 0;
}
CPP
)
SSE=$(judge_source "$TC_ID" "$RUN_ID-wall-tle" "cpp17" "$SRC_SLEEP" 500 256)
FINAL=$(final_data "$SSE")
assert_eq "Wall TLE / verdict" "$(echo "$FINAL" | jq_field verdict)" "TLE"

SRC_MLE=$(cat <<'CPP'
#include <cstdlib>
int main() {
    const size_t n = 256ULL * 1024ULL * 1024ULL;
    volatile char* p = new char[n];
    for (size_t i = 0; i < n; i += 4096) p[i] = 1;
    return 0;
}
CPP
)
SSE=$(judge_source "$TC_ID" "$RUN_ID-mle" "cpp17" "$SRC_MLE" 5000 32)
FINAL=$(final_data "$SSE")
assert_one_of "Memory limit / verdict" "$(echo "$FINAL" | jq_field verdict)" "MLE" "RE" "TLE"

SRC_STACK=$(cat <<'CPP'
int f(int x) {
    volatile char buf[1024 * 1024];
    buf[0] = x;
    return f(x + 1) + buf[0];
}
int main() { return f(1); }
CPP
)
SSE=$(judge_source "$TC_ID" "$RUN_ID-stack" "cpp17" "$SRC_STACK" 2000 32)
FINAL=$(final_data "$SSE")
assert_one_of "Stack overflow / verdict" "$(echo "$FINAL" | jq_field verdict)" "RE" "MLE" "TLE"

SRC_OLE=$(cat <<'CPP'
#include <iostream>
#include <string>
int main() {
    std::string block(1024, 'A');
    while (true) std::cout << block;
    return 0;
}
CPP
)
SSE=$(judge_source_extra "$TC_ID" "$RUN_ID-ole" "cpp17" "$SRC_OLE" 2000 256 '"outputLimitKb":32')
FINAL=$(final_data "$SSE")
assert_one_of "Output limit / verdict" "$(echo "$FINAL" | jq_field verdict)" "OLE" "TLE"

header "2. 输出与隐藏数据边界"

TC_HIDDEN="tc-$RUN_ID-hidden"
upload_inline "$TC_HIDDEN" \
    '{"version":1,"testcases":[{"index":1,"inputFile":"1.in","outputFile":"1.out","hidden":true}],"checker":{"type":"standard"}}' \
    "1.in:123 456" "1.out:999" >/dev/null
SRC_WRONG=$(cat <<'CPP'
#include <iostream>
int main() {
    long long a, b;
    std::cin >> a >> b;
    std::cout << (a + b) << '\n';
    return 0;
}
CPP
)
SSE=$(judge_source "$TC_HIDDEN" "$RUN_ID-hidden-wa" "cpp17" "$SRC_WRONG" 1000 256)
TC=$(testcase_data "$SSE")
assert_eq "Hidden WA / verdict" "$(echo "$TC" | jq_field verdict)" "WA"
assert_eq "Hidden WA / input blank" "$(echo "$TC" | jq_field input)" ""
assert_eq "Hidden WA / expected blank" "$(echo "$TC" | jq_field expected)" ""
assert_eq "Hidden WA / output blank" "$(echo "$TC" | jq_field output)" ""

TC_DIFF="tc-$RUN_ID-diff"
LONG_EXPECTED="$(python3 -c 'print("E"*800)')"
LONG_OUTPUT="$(python3 -c 'print("O"*800)')"
upload_inline "$TC_DIFF" \
    '{"version":1,"testcases":[{"index":1,"inputFile":"1.in","outputFile":"1.out","hidden":false}],"checker":{"type":"strict"}}' \
    "1.in:" "1.out:$LONG_EXPECTED" >/dev/null
SRC_LONG_OUT=$(cat <<CPP
#include <iostream>
int main() {
    std::cout << "$LONG_OUTPUT";
    return 0;
}
CPP
)
SSE=$(judge_source "$TC_DIFF" "$RUN_ID-diff-trunc" "cpp17" "$SRC_LONG_OUT" 1000 256)
TC=$(testcase_data "$SSE")
OUT_LEN=$(echo "$TC" | json_field_expr 'len(d.get("output",""))')
EXP_LEN=$(echo "$TC" | json_field_expr 'len(d.get("expected",""))')
assert_eq "Diff truncation / verdict" "$(echo "$TC" | jq_field verdict)" "WA"
if [ "$OUT_LEN" -le 259 ] 2>/dev/null && [ "$EXP_LEN" -le 259 ] 2>/dev/null; then
    ok "Diff truncation / output and expected <= 259 chars"
else
    fail "Diff truncation → output=$OUT_LEN expected=$EXP_LEN"
fi

header "3. 请求与上传边界"

CODE=$(http_code -X POST "$JUDGER_URL/api/judge" \
    -H "Content-Type: application/json" "${AUTH_ARGS[@]}" \
    -d "{\"tcId\":\"$TC_ID\",\"submissionId\":\"$RUN_ID-src-empty\",\"source\":\"\",\"language\":\"cpp17\",\"timeLimitMs\":1000,\"memoryLimitMb\":256}")
assert_http "source empty → 400" "$CODE" 400

BIG_SRC_FILE="$TESTCASE_DIR/big-source.json"
python3 - "$TC_ID" "$RUN_ID-bigsrc" > "$BIG_SRC_FILE" <<'PY'
import json
import sys
tc_id, sub_id = sys.argv[1], sys.argv[2]
source = "/*" + ("x" * (1024 * 1024 + 1)) + "*/\nint main(){return 0;}\n"
print(json.dumps({
    "tcId": tc_id,
    "submissionId": sub_id,
    "source": source,
    "language": "cpp17",
    "timeLimitMs": 1000,
    "memoryLimitMb": 256,
}))
PY
CODE=$(http_code -X POST "$JUDGER_URL/api/judge" \
    -H "Content-Type: application/json" "${AUTH_ARGS[@]}" \
    --data-binary "@$BIG_SRC_FILE")
assert_http "source > 1MiB → 400" "$CODE" 400

CODE=$(http_code -X POST "$JUDGER_URL/api/judge" \
    -H "Content-Type: application/json" "${AUTH_ARGS[@]}" \
    -d "{\"tcId\":\"$TC_ID\",\"submissionId\":\"$RUN_ID-time-high\",\"source\":\"int main(){return 0;}\",\"language\":\"cpp17\",\"timeLimitMs\":60001,\"memoryLimitMb\":256}")
assert_http "timeLimitMs > max → 400" "$CODE" 400

CODE=$(http_code -X POST "$JUDGER_URL/api/judge" \
    -H "Content-Type: application/json" "${AUTH_ARGS[@]}" \
    -d "{\"tcId\":\"$TC_ID\",\"submissionId\":\"$RUN_ID-output-high\",\"source\":\"int main(){return 0;}\",\"language\":\"cpp17\",\"timeLimitMs\":1000,\"memoryLimitMb\":256,\"outputLimitKb\":262145}")
assert_http "outputLimitKb > max → 400" "$CODE" 400

BAD_MATE_DIR="$TESTCASE_DIR/bad-mates"
mkdir -p "$BAD_MATE_DIR"
printf '1 2' > "$BAD_MATE_DIR/1.in"
printf '3' > "$BAD_MATE_DIR/1.out"

printf '%s' '{"version":2,"testcases":[{"index":1,"inputFile":"1.in","outputFile":"1.out","hidden":false}],"checker":{"type":"standard"}}' > "$BAD_MATE_DIR/mate.json"
CODE=$(http_code -X POST "$JUDGER_URL/api/testcase/upload" "${AUTH_ARGS[@]}" \
    -F "tcId=tc-$RUN_ID-version" \
    -F "mate.json=@$BAD_MATE_DIR/mate.json;type=application/json" \
    -F "1.in=@$BAD_MATE_DIR/1.in" \
    -F "1.out=@$BAD_MATE_DIR/1.out")
assert_http "upload / unsupported mate version → 400" "$CODE" 400

printf '%s' '{"version":1,"testcases":[{"index":0,"inputFile":"1.in","outputFile":"1.out","hidden":false}],"checker":{"type":"standard"}}' > "$BAD_MATE_DIR/mate.json"
CODE=$(http_code -X POST "$JUDGER_URL/api/testcase/upload" "${AUTH_ARGS[@]}" \
    -F "tcId=tc-$RUN_ID-index" \
    -F "mate.json=@$BAD_MATE_DIR/mate.json;type=application/json" \
    -F "1.in=@$BAD_MATE_DIR/1.in" \
    -F "1.out=@$BAD_MATE_DIR/1.out")
assert_http "upload / testcase index <= 0 → 400" "$CODE" 400

printf '%s' '{"version":1,"testcases":[{"index":1,"inputFile":"1.in","outputFile":"1.out","hidden":false}],"checker":{"type":"unknown"}}' > "$BAD_MATE_DIR/mate.json"
CODE=$(http_code -X POST "$JUDGER_URL/api/testcase/upload" "${AUTH_ARGS[@]}" \
    -F "tcId=tc-$RUN_ID-checker" \
    -F "mate.json=@$BAD_MATE_DIR/mate.json;type=application/json" \
    -F "1.in=@$BAD_MATE_DIR/1.in" \
    -F "1.out=@$BAD_MATE_DIR/1.out")
assert_http "upload / unknown checker → 400" "$CODE" 400

header "4. 多测试点结果完整性"

MANY_TC="tc-$RUN_ID-many"
MANY_DIR="$TESTCASE_DIR/$MANY_TC"
mkdir -p "$MANY_DIR"
{
    printf '{"version":1,"testcases":['
    for i in $(seq 1 30); do
        [ "$i" -gt 1 ] && printf ','
        printf '{"index":%s,"inputFile":"%s.in","outputFile":"%s.out","hidden":false}' "$i" "$i" "$i"
        printf '%s 1' "$i" > "$MANY_DIR/$i.in"
        printf '%s' "$((i + 1))" > "$MANY_DIR/$i.out"
    done
    printf '],"checker":{"type":"standard"}}'
} > "$MANY_DIR/mate.json"
upload_dir "$MANY_TC" "$MANY_DIR" >/dev/null
SSE=$(judge_source_extra "$MANY_TC" "$RUN_ID-many-ac" "cpp17" "$(cpp_ab_source)" 1000 256 '"stopOnFirstFailure":false')
FINAL=$(final_data "$SSE")
COUNT=$(echo "$FINAL" | json_field_expr 'len(d.get("testcases") or [])')
assert_eq "30 points / verdict" "$(echo "$FINAL" | jq_field verdict)" "AC"
assert_eq "30 points / result count" "$COUNT" "30"

header "5. SPJ 运行边界"

# SPJ 源码不再通过 testcase upload 传入，直接由 judge 请求体带 spjSource
SPJ_TLE_TC="tc-$RUN_ID-spj-tle"
SPJ_DIR="$TESTCASE_DIR/$SPJ_TLE_TC"
mkdir -p "$SPJ_DIR"
# mate.json 不再含 spj 节点
printf '%s' '{"version":1,"testcases":[{"index":1,"inputFile":"1.in","outputFile":"1.out","hidden":false}]}' > "$SPJ_DIR/mate.json"
printf '3 5' > "$SPJ_DIR/1.in"
printf '8' > "$SPJ_DIR/1.out"
upload_dir "$SPJ_TLE_TC" "$SPJ_DIR" >/dev/null

# SPJ 源码：故意死循环 → 触发 TLE → 判 SE
SPJ_TLE_SRC='int main() { while (true) {} return 0; }'
SSE=$(judge_source_spj "$SPJ_TLE_TC" "$RUN_ID-spj-tle" "cpp17" "$(cpp_ab_source)" 300 256 "cpp17" "$SPJ_TLE_SRC")
FINAL=$(final_data "$SSE")
assert_eq "SPJ TLE / final verdict" "$(echo "$FINAL" | jq_field verdict)" "SE"

header "资源边界测试汇总"
print_summary
exit $?
