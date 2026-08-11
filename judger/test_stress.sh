#!/usr/bin/env bash
# Concurrency and soak tests for oj-judger.
# Usage:
#   JUDGER_URL=http://server:5090 JUDGER_TOKEN=... ./test_stress.sh
#   STRESS_TOTAL=200 STRESS_CONCURRENCY=8 STRESS_LANGS=cpp17,python3,java21,go ./test_stress.sh
#   SOAK_SECONDS=600 STRESS_TOTAL=40 STRESS_CONCURRENCY=4 ./test_stress.sh

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=test_lib.sh
source "$SCRIPT_DIR/test_lib.sh"

require_cmds curl python3 sed grep awk date seq wc tr

RUN_ID="stress-$(date +%s)-$$"
TC_ID="tc-$RUN_ID"
STRESS_TOTAL="${STRESS_TOTAL:-100}"
STRESS_CONCURRENCY="${STRESS_CONCURRENCY:-8}"
STRESS_LANGS="${STRESS_LANGS:-cpp17,python3,java21,go}"
SOAK_SECONDS="${SOAK_SECONDS:-0}"

if ! [ "$STRESS_TOTAL" -gt 0 ] 2>/dev/null; then
    echo "STRESS_TOTAL must be a positive integer" >&2
    exit 2
fi
if ! [ "$STRESS_CONCURRENCY" -gt 0 ] 2>/dev/null; then
    echo "STRESS_CONCURRENCY must be a positive integer" >&2
    exit 2
fi

IFS=',' read -r -a LANGS <<< "$STRESS_LANGS"

source_for_lang() {
    local lang="$1"
    case "$lang" in
        cpp17)
            cpp_ab_source
            ;;
        python3)
            cat <<'PY'
a, b = map(int, input().split())
print(a + b)
PY
            ;;
        java21)
            cat <<'JAVA'
import java.util.Scanner;
public class Main {
    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        int a = sc.nextInt();
        int b = sc.nextInt();
        System.out.println(a + b);
    }
}
JAVA
            ;;
        go)
            cat <<'GO'
package main
import "fmt"
func main() {
    var a, b int
    fmt.Scan(&a, &b)
    fmt.Println(a + b)
}
GO
            ;;
        *)
            return 1
            ;;
    esac
}

memory_for_lang() {
    case "$1" in
        java21) echo 512 ;;
        go) echo 384 ;;
        python3) echo 320 ;;
        *) echo 256 ;;
    esac
}

time_for_lang() {
    case "$1" in
        go) echo 5000 ;;
        java21) echo 4000 ;;
        python3) echo 3000 ;;
        *) echo 2000 ;;
    esac
}

run_one_job() {
    local index="$1" lang="$2" out_file="$3"
    local source time_ms memory_mb sse verdict
    source="$(source_for_lang "$lang")" || {
        printf 'FAIL unsupported-lang %s\n' "$lang" > "$out_file"
        return 0
    }
    time_ms="$(time_for_lang "$lang")"
    memory_mb="$(memory_for_lang "$lang")"
    sse="$(judge_source "$TC_ID" "$RUN_ID-$lang-$index" "$lang" "$source" "$time_ms" "$memory_mb")"
    verdict="$(final_verdict "$sse")"
    if [ "$verdict" = "AC" ]; then
        printf 'OK %s\n' "$lang" > "$out_file"
    else
        printf 'FAIL %s %s\n' "$lang" "${verdict:-empty}" > "$out_file"
        printf '%s\n' "$sse" > "$out_file.sse"
    fi
}

run_batch() {
    local total="$1" concurrency="$2" prefix="$3"
    local launched=0 active=0 index lang out_file pid
    local pids=()

    while [ "$launched" -lt "$total" ]; do
        while [ "$active" -lt "$concurrency" ] && [ "$launched" -lt "$total" ]; do
            launched=$((launched + 1))
            lang="${LANGS[$(((launched - 1) % ${#LANGS[@]}))]}"
            out_file="$TESTCASE_DIR/$prefix-$launched.txt"
            run_one_job "$launched" "$lang" "$out_file" &
            pid=$!
            pids+=("$pid")
            active=$((active + 1))
        done

        wait "${pids[0]}"
        pids=("${pids[@]:1}")
        active=$((active - 1))
    done

    for pid in "${pids[@]}"; do
        wait "$pid"
    done
}

count_ok() {
    local prefix="$1"
    grep -h '^OK ' "$TESTCASE_DIR"/"$prefix"-*.txt 2>/dev/null | wc -l | tr -d ' '
}

count_fail() {
    local prefix="$1"
    grep -h '^FAIL ' "$TESTCASE_DIR"/"$prefix"-*.txt 2>/dev/null | wc -l | tr -d ' '
}

print_fail_samples() {
    local prefix="$1"
    grep -h '^FAIL ' "$TESTCASE_DIR"/"$prefix"-*.txt 2>/dev/null | sed -n '1,10p'
}

metric_or_zero() {
    local metrics="$1" name="$2" value
    value="$(metric_value "$metrics" "$name")"
    printf '%s' "${value:-0}"
}

run_mixed_one() {
    local i="$1" out_file="$2" sse
    case $((i % 4)) in
        0) sse="$(judge_source "$TC_MIX" "$RUN_ID-mix-wa-$i" "cpp17" "$SRC_WA" 1000 256)" ;;
        1) sse="$(judge_source "$TC_MIX" "$RUN_ID-mix-tle-$i" "cpp17" "$SRC_TLE" 300 256)" ;;
        2) sse="$(judge_source "$TC_MIX" "$RUN_ID-mix-re-$i" "cpp17" "$SRC_RE" 1000 256)" ;;
        3) sse="$(judge_source "$TC_MIX" "$RUN_ID-mix-ce-$i" "cpp17" "$SRC_CE" 1000 256)" ;;
    esac
    printf '%s\n' "$sse" > "$out_file"
}

run_mixed_batch() {
    local total="$1" concurrency="$2"
    local launched=0 active=0 pid
    local pids=()

    while [ "$launched" -lt "$total" ]; do
        while [ "$active" -lt "$concurrency" ] && [ "$launched" -lt "$total" ]; do
            launched=$((launched + 1))
            run_mixed_one "$launched" "$TESTCASE_DIR/mix-$launched.sse" &
            pid=$!
            pids+=("$pid")
            active=$((active + 1))
        done
        wait "${pids[0]}"
        pids=("${pids[@]:1}")
        active=$((active - 1))
    done

    for pid in "${pids[@]}"; do
        wait "$pid"
    done
}

banner "oj-judger 压力与稳定性测试"
echo "  Total  : $STRESS_TOTAL"
echo "  Conc   : $STRESS_CONCURRENCY"
echo "  Langs  : $STRESS_LANGS"
echo "  Soak   : ${SOAK_SECONDS}s"

check_judger_available
upload_ab_data "$TC_ID"

header "1. 指标基线"
HEALTH_BEFORE="$(health_json)"
METRICS_BEFORE="$(metrics_text)"
REQ_BEFORE="$(metric_or_zero "$METRICS_BEFORE" "oj_judger_requests_total")"
assert_ne "health before / status" "$(echo "$HEALTH_BEFORE" | jq_field status)" ""
assert_ne "metrics before / requests_total" "$REQ_BEFORE" ""

header "2. 并发 AC 压力"
START=$(date +%s)
run_batch "$STRESS_TOTAL" "$STRESS_CONCURRENCY" "stress"
END=$(date +%s)
OK_COUNT="$(count_ok stress)"
FAIL_COUNT="$(count_fail stress)"
assert_eq "stress / AC count" "$OK_COUNT" "$STRESS_TOTAL"
assert_eq "stress / fail count" "$FAIL_COUNT" "0"
info "    elapsed=$((END - START))s ok=$OK_COUNT fail=$FAIL_COUNT"
if [ "$FAIL_COUNT" != "0" ]; then
    info "    first failures:"
    print_fail_samples stress
fi

header "3. 压力后健康与指标"
sleep 1
HEALTH_AFTER="$(health_json)"
METRICS_AFTER="$(metrics_text)"
REQ_AFTER="$(metric_or_zero "$METRICS_AFTER" "oj_judger_requests_total")"
RUNNING_AFTER="$(echo "$HEALTH_AFTER" | jq_field running)"
QUEUED_AFTER="$(echo "$HEALTH_AFTER" | jq_field queued)"
assert_ne "health after / status" "$(echo "$HEALTH_AFTER" | jq_field status)" ""
assert_eq "health after / running drained" "$RUNNING_AFTER" "0"
assert_eq "health after / queued drained" "$QUEUED_AFTER" "0"
REQ_DELTA=$(python3 - "$REQ_BEFORE" "$REQ_AFTER" <<'PY'
import sys
try:
    print(int(float(sys.argv[2])) - int(float(sys.argv[1])))
except Exception:
    print("")
PY
)
assert_ge "metrics / requests delta" "$REQ_DELTA" "$STRESS_TOTAL"

header "4. 混合失败负载"
MIX_TOTAL="${MIX_TOTAL:-20}"
MIX_CONCURRENCY="${MIX_CONCURRENCY:-4}"
if ! [ "$MIX_TOTAL" -gt 0 ] 2>/dev/null; then
    fail "mixed load / MIX_TOTAL must be positive"
    MIX_TOTAL=1
fi
if ! [ "$MIX_CONCURRENCY" -gt 0 ] 2>/dev/null; then
    fail "mixed load / MIX_CONCURRENCY must be positive"
    MIX_CONCURRENCY=1
fi
TC_MIX="tc-$RUN_ID-mix"
upload_ab_data "$TC_MIX"
SRC_WA='int main(){return 0;}'
SRC_TLE='int main(){while(true){} return 0;}'
SRC_RE='int main(){int* p=0; *p=1; return 0;}'
SRC_CE='int main( { return 0; }'
run_mixed_batch "$MIX_TOTAL" "$MIX_CONCURRENCY"
MIX_SE=0
MIX_EMPTY=0
for f in "$TESTCASE_DIR"/mix-*.sse; do
    verdict="$(final_verdict "$(cat "$f")")"
    case "$verdict" in
        WA|TLE|RE|CE) ;;
        SE) MIX_SE=$((MIX_SE + 1)) ;;
        "") MIX_EMPTY=$((MIX_EMPTY + 1)) ;;
        *) fail "mixed load / unexpected verdict '$verdict'" ;;
    esac
done
assert_eq "mixed load / SE count" "$MIX_SE" "0"
assert_eq "mixed load / empty final count" "$MIX_EMPTY" "0"

if [ "$SOAK_SECONDS" -gt 0 ] 2>/dev/null; then
    header "5. Soak 稳定性"
    SOAK_END=$(( $(date +%s) + SOAK_SECONDS ))
    SOAK_ROUND=0
    SOAK_FAIL=0
    while [ "$(date +%s)" -lt "$SOAK_END" ]; do
        SOAK_ROUND=$((SOAK_ROUND + 1))
        prefix="soak-$SOAK_ROUND"
        run_batch "$STRESS_TOTAL" "$STRESS_CONCURRENCY" "$prefix"
        round_fail="$(count_fail "$prefix")"
        if [ "$round_fail" != "0" ]; then
            SOAK_FAIL=$((SOAK_FAIL + round_fail))
            print_fail_samples "$prefix"
        fi
        health="$(health_json)"
        if [ -z "$health" ]; then
            fail "soak / service unreachable in round $SOAK_ROUND"
            SOAK_FAIL=$((SOAK_FAIL + 1))
            break
        fi
        info "    soak round=$SOAK_ROUND fail=$round_fail running=$(echo "$health" | jq_field running) queued=$(echo "$health" | jq_field queued)"
    done
    assert_eq "soak / accumulated failures" "$SOAK_FAIL" "0"
else
    skip "soak / set SOAK_SECONDS>0 to enable"
fi

header "压力测试汇总"
print_summary
exit $?
