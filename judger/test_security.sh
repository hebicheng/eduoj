#!/usr/bin/env bash
# Security regression tests for oj-judger.
# Usage: JUDGER_URL=http://server:5090 JUDGER_TOKEN=... ./test_security.sh

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=test_lib.sh
source "$SCRIPT_DIR/test_lib.sh"

require_cmds curl python3 sed grep awk date

RUN_ID="sec-$(date +%s)-$$"
TC_ID="tc-$RUN_ID"

assert_service_ok() {
    local label="$1" health status
    health="$(health_json)"
    status="$(echo "$health" | jq_field status)"
    assert_ne "$label / health status" "$status" ""
}

assert_blocked_verdict() {
    local label="$1" sse="$2" verdict
    verdict="$(final_verdict "$sse")"
    case "$verdict" in
        RE|SE|TLE|MLE|OLE|WA)
            ok "$label blocked ($verdict)"
            ;;
        AC)
            fail "$label → sandbox allowed forbidden behavior (AC)"
            ;;
        "")
            fail "$label → empty verdict"
            ;;
        *)
            fail "$label → unexpected verdict '$verdict'"
            ;;
    esac
}

banner "oj-judger 安全强化测试"
check_judger_available

header "1. 鉴权与路径校验"

upload_ab_data "$TC_ID"

if [ -n "$TOKEN" ]; then
    CODE=$(http_code "$JUDGER_URL/api/health" -H "Authorization: Bearer wrong-token")
    assert_http "auth / wrong token health → 401" "$CODE" 401

    CODE=$(http_code -X POST "$JUDGER_URL/api/judge" \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer wrong-token" \
        -d "{\"tcId\":\"$TC_ID\",\"submissionId\":\"auth-bad\",\"source\":\"int main(){}\",\"language\":\"cpp17\",\"timeLimitMs\":1000,\"memoryLimitMb\":256}")
    assert_http "auth / wrong token judge → 401" "$CODE" 401
else
    skip "auth / no token configured"
fi

CODE=$(http_code -X POST "$JUDGER_URL/api/judge" \
    -H "Content-Type: application/json" "${AUTH_ARGS[@]}" \
    -d '{"tcId":"../escape","submissionId":"bad-tcid","source":"int main(){}","language":"cpp17","timeLimitMs":1000,"memoryLimitMb":256}')
assert_http "judge / tcId path traversal → 400" "$CODE" 400

CODE=$(http_code -X POST "$JUDGER_URL/api/judge" \
    -H "Content-Type: application/json" "${AUTH_ARGS[@]}" \
    -d "{\"tcId\":\"$TC_ID\",\"submissionId\":\"../escape\",\"source\":\"int main(){}\",\"language\":\"cpp17\",\"timeLimitMs\":1000,\"memoryLimitMb\":256}")
assert_http "judge / submissionId path traversal → 400" "$CODE" 400

CODE=$(http_code -X POST "$JUDGER_URL/api/testcase/upload" "${AUTH_ARGS[@]}" -F "tcId=../escape")
assert_http "upload / tcId path traversal → 400" "$CODE" 400

BAD_DIR="$TESTCASE_DIR/bad-upload"
mkdir -p "$BAD_DIR"
printf '%s' '{"version":1,"testcases":[{"index":1,"inputFile":"../1.in","outputFile":"1.out","hidden":false}],"checker":{"type":"standard"}}' > "$BAD_DIR/mate.json"
printf '1 2' > "$BAD_DIR/1.in"
printf '3' > "$BAD_DIR/1.out"
CODE=$(http_code -X POST "$JUDGER_URL/api/testcase/upload" "${AUTH_ARGS[@]}" \
    -F "tcId=tc-$RUN_ID-badmate" \
    -F "mate.json=@$BAD_DIR/mate.json;type=application/json" \
    -F "1.in=@$BAD_DIR/1.in" \
    -F "1.out=@$BAD_DIR/1.out")
assert_http "upload / mate.json file traversal → 400" "$CODE" 400

CODE=$(http_code -X POST "$JUDGER_URL/api/testcase/upload" "${AUTH_ARGS[@]}" \
    -F "tcId=tc-$RUN_ID-badfield" \
    -F "mate.json=@$BAD_DIR/mate.json;type=application/json" \
    -F "../evil=@$BAD_DIR/1.in")
assert_http "upload / multipart field traversal → 400" "$CODE" 400

header "2. 沙箱逃逸与危险 syscall"

SRC_SOCKET=$(cat <<'CPP'
#include <iostream>
#include <sys/types.h>
#include <sys/socket.h>
#include <unistd.h>
int main() {
    int fd = socket(AF_INET, SOCK_STREAM, 0);
    if (fd >= 0) {
        close(fd);
        std::cout << "8\n";
        return 0;
    }
    return 1;
}
CPP
)
SSE=$(judge_source "$TC_ID" "$RUN_ID-socket" "cpp17" "$SRC_SOCKET" 1000 256)
assert_blocked_verdict "network / socket syscall" "$SSE"
assert_service_ok "network / after socket"

SRC_PTRACE=$(cat <<'CPP'
#include <iostream>
#include <sys/ptrace.h>
int main() {
    long r = ptrace(PTRACE_TRACEME, 0, nullptr, nullptr);
    if (r == 0) {
        std::cout << "8\n";
        return 0;
    }
    return 1;
}
CPP
)
SSE=$(judge_source "$TC_ID" "$RUN_ID-ptrace" "cpp17" "$SRC_PTRACE" 1000 256)
assert_blocked_verdict "kernel / ptrace syscall" "$SSE"
assert_service_ok "kernel / after ptrace"

SRC_UNSHARE=$(cat <<'CPP'
#define _GNU_SOURCE
#include <iostream>
#include <sched.h>
int main() {
    if (unshare(CLONE_NEWNS) == 0) {
        std::cout << "8\n";
        return 0;
    }
    return 1;
}
CPP
)
SSE=$(judge_source "$TC_ID" "$RUN_ID-unshare" "cpp17" "$SRC_UNSHARE" 1000 256)
assert_blocked_verdict "namespace / unshare syscall" "$SSE"
assert_service_ok "namespace / after unshare"

header "3. 文件系统隔离"

SRC_JUDGE_DATA=$(cat <<CPP
#include <fstream>
#include <iostream>
int main() {
    std::ifstream f("/judge-testcase/$TC_ID/1.in");
    if (f.good()) {
        std::cout << "8\\n";
        return 0;
    }
    return 1;
}
CPP
)
SSE=$(judge_source "$TC_ID" "$RUN_ID-hostdata" "cpp17" "$SRC_JUDGE_DATA" 1000 256)
assert_blocked_verdict "filesystem / host judge-testcase not visible" "$SSE"

SRC_USR_WRITE=$(cat <<'CPP'
#include <cstdio>
#include <iostream>
int main() {
    FILE* f = fopen("/usr/oj-security-write-probe", "w");
    if (f) {
        fputs("bad", f);
        fclose(f);
        std::cout << "8\n";
        return 0;
    }
    return 1;
}
CPP
)
SSE=$(judge_source "$TC_ID" "$RUN_ID-usrwrite" "cpp17" "$SRC_USR_WRITE" 1000 256)
assert_blocked_verdict "filesystem / read-only system mount" "$SSE"
assert_service_ok "filesystem / after write attempts"

header "4. 进程滥用保护"

SRC_FORK=$(cat <<'CPP'
#include <iostream>
#include <sys/wait.h>
#include <unistd.h>
int main() {
    int made = 0;
    for (int i = 0; i < 100; ++i) {
        pid_t p = fork();
        if (p == 0) {
            _exit(0);
        }
        if (p < 0) {
            break;
        }
        made++;
    }
    while (wait(nullptr) > 0) {}
    if (made >= 100) {
        std::cout << "8\n";
        return 0;
    }
    return 1;
}
CPP
)
SSE=$(judge_source "$TC_ID" "$RUN_ID-fork" "cpp17" "$SRC_FORK" 1500 256)
assert_blocked_verdict "process / fork pressure" "$SSE"
assert_service_ok "process / after fork pressure"

header "5. 编译接口安全隔离"

# 5.1 鉴权传播：错误 token → 401（与 /api/judge 同）
if [ -n "$TOKEN" ]; then
    CODE=$(http_code -X POST "$JUDGER_URL/api/compile" \
        -H "Content-Type: application/json" \
        -H "Authorization: Bearer wrong-token" \
        -d '{"source":"int main(){}","language":"cpp17"}')
    assert_http "auth / compile wrong token → 401" "$CODE" 401
else
    skip "auth / compile no token configured"
fi

# 5.2 编译接口不执行用户代码 → 源码中包含危险 syscall 仍能 OK
# 这是一条对比性用例：同一段源码在 test 2（沙箱逃逸）中走 /api/judge 会 blocked，
# 但在 /api/compile 中只编译不执行，理当 OK。定位清晰：编译器进程在沙箱内，但
# 其产物（用户二进制）并不会在此接口被执行。
compile_req() {
    local body="$1"
    curl -s -N -X POST "$JUDGER_URL/api/compile" \
        -H "Content-Type: application/json" "${AUTH_ARGS[@]}" \
        -d "$body" 2>/dev/null
}
compile_verdict() {
    local sse="$1"
    final_data "$sse" | jq_field verdict
}

SRC_DANGER_SOCKET=$(cat <<'CPP'
#include <iostream>
#include <sys/socket.h>
#include <unistd.h>
int main() {
    int fd = socket(AF_INET, SOCK_STREAM, 0);
    if (fd >= 0) close(fd);
    std::cout << "8\n";
    return 0;
}
CPP
)
ESCAPED=$(printf '%s' "$SRC_DANGER_SOCKET" | json_escape)
SSE=$(compile_req "{\"source\":\"$ESCAPED\",\"language\":\"cpp17\"}")
V=$(compile_verdict "$SSE")
assert_eq "compile-only / dangerous source (socket) → OK" "$V" "OK"

SRC_DANGER_PTRACE=$(cat <<'CPP'
#include <iostream>
#include <sys/ptrace.h>
int main() {
    long r = ptrace(PTRACE_TRACEME, 0, nullptr, nullptr);
    std::cout << "8\n";
    return (r == 0) ? 0 : 1;
}
CPP
)
ESCAPED=$(printf '%s' "$SRC_DANGER_PTRACE" | json_escape)
SSE=$(compile_req "{\"source\":\"$ESCAPED\",\"language\":\"cpp17\"}")
V=$(compile_verdict "$SSE")
assert_eq "compile-only / dangerous source (ptrace) → OK" "$V" "OK"

SRC_DANGER_SYSTEM=$(cat <<'CPP'
#include <cstdlib>
#include <iostream>
int main() {
    system("id >/dev/null 2>&1");
    std::cout << "8\n";
    return 0;
}
CPP
)
ESCAPED=$(printf '%s' "$SRC_DANGER_SYSTEM" | json_escape)
SSE=$(compile_req "{\"source\":\"$ESCAPED\",\"language\":\"cpp17\"}")
V=$(compile_verdict "$SSE")
assert_eq "compile-only / dangerous source (system) → OK" "$V" "OK"

assert_service_ok "compile-only / after dangerous compiles"

header "安全测试汇总"
print_summary
exit $?
