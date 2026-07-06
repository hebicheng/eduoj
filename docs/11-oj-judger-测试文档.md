# EduOJ · oj-judger 测试文档

| | |
|---|---|
| 版本 | v1.0 |
| 日期 | 2026-07-03 |
| 说明 | oj-judger 全量功能测试。每个用例提供独立可复现的 curl 命令。所有测试基于 C++17（C++ 覆盖面最广），关键 case 额外覆盖 Python/Java |
| 前置 | oj-judger 已启动于 `localhost:5090`，JUDGER_AUTH_TOKEN 已设（或留空跳过鉴权） |
| 关联文档 | [08-判题服务设计文档](./08-判题服务设计文档.md)、[09-oj-judger-综合能力文档](./09-oj-judger-综合能力文档.md) |

---

## 0. 测试约定

### 环境变量

```bash
export JUDGER_URL="http://localhost:5090"
export JUDGER_TOKEN=""   # 如果配了 token，填 token 本身（如 "abc123..."），无需 Bearer 前缀
                          # 如果没配 token（服务端不鉴权），留空即可
```

```
JUDGER_URL="http://<server-ip>:5090" JUDGER_TOKEN="<your-token>" ./test_all.sh
```



### SSE 输出解析

SSE 响应是多行文本流。本文档中预期 SSE 用如下格式表示：

```
event: status
data: {"judgeStatus":"compiling"}

event: final
data: {"verdict":"AC","totalTimeMs":15,"maxMemoryKb":6200,"compileOutput":"","compileError":false,"testcases":[...]}
```

### 测试用母题：A+B Problem

大部分测试使用 A+B 问题及其变体。输入两个整数，输出它们的和。

---

## 1. 编译测试

### 1.1 CE — 语法错误

**目的**：验证编译错误被正确捕获并返回 CE verdict + 编译输出。

**测试用例** (`mate.json`)：

```json
{
  "version": 1,
  "testcases": [
    {"index": 1, "inputFile": "1.in", "outputFile": "1.out", "hidden": false}
  ],
  "checker": {"type": "standard"}
}
```

**`1.in`**：
```
3 5
```

**`1.out`**：
```
8
```

**源码**：
```cpp
#include <iostream>
using namespace std;              // 故意写错！应该是 using namespace std;
int main() {
    int a, b;
    cin >> a >> b;
    cout << a + b << endl;
    return 0;
}
```

**上传测试用例**：

```bash
# 生成 mate.json
cat > /tmp/ce-mate.json << 'JSONEOF'
{"version":1,"testcases":[{"index":1,"inputFile":"1.in","outputFile":"1.out","hidden":false}],"checker":{"type":"standard"}}
JSONEOF
echo "3 5" > /tmp/ce-1.in
echo "8" > /tmp/ce-1.out

# 上传
curl -s -X POST $JUDGER_URL/api/testcase/upload \
  -H "Authorization: Bearer $JUDGER_TOKEN" \
  -F "tcId=test-ce-001" \
  -F "mate.json=@/tmp/ce-mate.json;type=application/json" \
  -F "1.in=@/tmp/ce-1.in" \
  -F "1.out=@/tmp/ce-1.out" | python3 -m json.tool
```

**判题请求**：

```bash
curl -s -N -X POST $JUDGER_URL/api/judge \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $JUDGER_TOKEN" \
  -d '{
    "tcId": "test-ce-001",
    "submissionId": "test-ce-001",
    "source": "#include <iostream>\nusing namespace std;\nint main() {\n    int a, b;\n    cin >> a >> b;\n    cout << a + b << endl;\n    return 0;\n}",
    "language": "cpp17",
    "timeLimitMs": 1000,
    "memoryLimitMb": 256,
    "stopOnFirstFailure": true
  }'
```

**预期结果**：

```
✅ verdict = CE
✅ compileError = true
✅ compileOutput 非空，包含编译错误信息（如 "using" 相关错误）
✅ testcases 数组为空（编译失败不进入运行阶段）
```

具体 SSE 事件：

```
event: status
data: {"judgeStatus":"compiling"}

event: final
data: {"verdict":"CE","totalTimeMs":0,"maxMemoryKb":0,"compileOutput":"...编译错误信息...","compileError":true}
```

---

### 1.2 编译成功

**目的**：验证正常编译通过后进入运行阶段。

**源码**（正确版本）：
```cpp
#include <iostream>
using namespace std;
int main() {
    int a, b;
    cin >> a >> b;
    cout << a + b << endl;
    return 0;
}
```

**判题请求**：

```bash
curl -s -N -X POST $JUDGER_URL/api/judge \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $JUDGER_TOKEN" \
  -d '{
    "tcId": "test-ce-001",
    "submissionId": "test-compile-ok",
    "source": "#include <iostream>\nusing namespace std;\nint main() {\n    int a, b;\n    cin >> a >> b;\n    cout << a + b << endl;\n    return 0;\n}",
    "language": "cpp17",
    "timeLimitMs": 1000,
    "memoryLimitMb": 256,
    "stopOnFirstFailure": true
  }'
```

**预期结果**：

```
✅ 先收到 event:status {judgeStatus:"compiling"}
✅ 然后收到 event:status {judgeStatus:"running"}
✅ 最后收到 event:final, compileError=false, compileOutput=""
```

---

## 2. 运行结果测试

### 2.1 AC — Accepted

**目的**：验证正确答案返回 AC。

**源码**：A+B 正确实现（同上 §1.2）。

**预期 SSE**：

```
event: status
data: {"judgeStatus":"compiling"}

event: status
data: {"judgeStatus":"running","done":0,"total":1}

event: testcase
data: {"tcIndex":1,"verdict":"AC","timeMs":12,"memoryKb":6100}

event: final
data: {"verdict":"AC","totalTimeMs":12,"maxMemoryKb":6100,"compileOutput":"","compileError":false,"testcases":[{"tcIndex":1,"verdict":"AC","timeMs":12,"memoryKb":6100}]}
```

**断言**：

| 断言 | 期望 |
|------|------|
| verdict (testcase) | `AC` |
| verdict (final) | `AC` |
| timeMs | > 0 |
| memoryKb | > 0 |
| compileError | `false` |
| compileOutput | `""` |

---

### 2.2 WA — Wrong Answer

**目的**：验证答案错误返回 WA，且携带 diff 信息。

**测试用例** (`1.in`: `3 5`, `1.out`: `8`)

**源码**（输出错误答案）：
```cpp
#include <iostream>
using namespace std;
int main() {
    int a, b;
    cin >> a >> b;
    cout << a * b << endl;   // 乘法，不是加法
    return 0;
}
```

**预期 SSE (testcase event)**：

```json
{
  "tcIndex": 1,
  "verdict":"WA",
  "timeMs": 15,
  "memoryKb": 6200,
  "input": "3 5",
  "expected": "8",
  "output": "15"
}
```

**断言**：

| 断言 | 期望 |
|------|------|
| verdict | `WA` |
| input | 包含 `3 5`（hidden=false 所以附带） |
| expected | 包含 `8` |
| output | 包含 `15` |

---

### 2.3 PE — Presentation Error（Standard Checker）

**目的**：验证仅空白差异时返回 PE，且附带 diff。

**源码**（输出正确但多余空格）：
```cpp
#include <iostream>
using namespace std;
int main() {
    int a, b;
    cin >> a >> b;
    cout << "  " << a + b << "  " << endl;   // 多余空格
    return 0;
}
```

**预期**：

| 断言 | 期望 |
|------|------|
| verdict | `PE` |
| input | 包含 `3 5` |
| expected | 包含 `8` |
| output | 包含空格和 `8` |

---

### 2.4 PE 不存在（Strict Checker）

**目的**：Strict Checker 下，空白差异直接判 WA。

**测试用例** — 使用严格 checker：

```json
{"version":1,"testcases":[{"index":1,"inputFile":"1.in","outputFile":"1.out","hidden":false}],"checker":{"type":"strict"}}
```

**源码**：同 §2.3（多余空格）。

**断言**：

| 断言 | 期望 |
|------|------|
| verdict | `WA`（不是 PE） |

---

### 2.5 TLE — Time Limit Exceeded

**目的**：验证死循环超时返回 TLE。

**源码**（死循环）：
```cpp
int main() {
    while (true) {}
    return 0;
}
```

**判题参数**：`timeLimitMs: 200`（设短时限快速触发）

**断言**：

| 断言 | 期望 |
|------|------|
| verdict | `TLE` |
| timeMs | 接近 200ms |

---

### 2.6 MLE — Memory Limit Exceeded

**目的**：验证超内存返回 MLE。

**源码**（大量分配内存）：
```cpp
#include <cstdlib>
int main() {
    // 分配 512MB，超过 256MB 限制
    const size_t size = 512 * 1024 * 1024;
    char* p = new char[size];
    for (size_t i = 0; i < size; i += 4096) p[i] = 0;  // 确保分配
    return 0;
}
```

**判题参数**：`memoryLimitMb: 256`

**断言**：

| 断言 | 期望 |
|------|------|
| verdict | `MLE` |

---

### 2.7 RE — Runtime Error (SIGSEGV)

**目的**：验证段错误返回 RE。

**源码**（空指针解引用）：
```cpp
int main() {
    int* p = nullptr;
    *p = 42;
    return 0;
}
```

**断言**：

| 断言 | 期望 |
|------|------|
| verdict | `RE` |
| exitStatus | 非 0 |
| signal | 11 (SIGSEGV) |

---

### 2.8 RE — Runtime Error (非 0 退出)

**目的**：验证非 0 退出码返回 RE。

**源码**：
```cpp
int main() {
    return 1;  // 非 0
}
```

**断言**：

| 断言 | 期望 |
|------|------|
| verdict | `RE` |
| exitStatus | 1 |

---

### 2.9 OLE — Output Limit Exceeded

**目的**：验证输出超出限制返回 OLE。

**源码**（无限输出）：
```cpp
#include <iostream>
int main() {
    while (true) {
        std::cout << "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" << std::endl;
    }
    return 0;
}
```

**判题参数**：`outputLimitKb: 64`（限制 64KB 输出）

**断言**：

| 断言 | 期望 |
|------|------|
| verdict | `OLE` |

---

## 3. 短路控制测试

### 3.1 stopOnFirstFailure = true（遇错即停）

**目的**：第一个非 AC 点之后的所有点标记为 SKIPPED。

**测试用例**：3 个测试点。第 2 个期望输出错误。

```json
{
  "version": 1,
  "testcases": [
    {"index": 1, "inputFile": "1.in", "outputFile": "1.out", "hidden": false},
    {"index": 2, "inputFile": "2.in", "outputFile": "2.out", "hidden": false},
    {"index": 3, "inputFile": "3.in", "outputFile": "3.out", "hidden": false}
  ],
  "checker": {"type": "standard"}
}
```

- `1.in`: `1 1`, `1.out`: `2`  ✅
- `2.in`: `2 2`, `2.out`: `999` ❌ (期望错误)
- `3.in`: `3 3`, `3.out`: `6`  ✅ (但会被跳过)

**源码**：A+B 正确实现。

**预期 testcases 数组**：

```json
[
  {"tcIndex":1,"verdict":"AC"},
  {"tcIndex":2,"verdict":"WA"},
  {"tcIndex":3,"verdict":"SKIPPED","timeMs":0,"memoryKb":0}
]
```

**断言**：

| 断言 | 期望 |
|------|------|
| final.verdict | `WA` (首个非 AC) |
| testcases[0].verdict | `AC` |
| testcases[1].verdict | `WA` |
| testcases[2].verdict | `SKIPPED` |
| testcases[2].timeMs | `0` |
| testcases[2].memoryKb | `0` |

---

### 3.2 stopOnFirstFailure = false（评完所有点）

**目的**：即使有失败，后续点也继续执行。

同上测试用例，`stopOnFirstFailure: false`。

**断言**：

| 断言 | 期望 |
|------|------|
| final.verdict | `WA` |
| testcases[0].verdict | `AC` |
| testcases[1].verdict | `WA` |
| testcases[2].verdict | `AC`（继续执行了） |

---

## 4. Hidden 测试点

**目的**：hidden=true 的测试点在 WA 时不返回 input/expected/output。

**测试用例**：

```json
{
  "version": 1,
  "testcases": [
    {"index": 1, "inputFile": "1.in", "outputFile": "1.out", "hidden": true}
  ],
  "checker": {"type": "standard"}
}
```

**源码**：输出错误答案（同 §2.2）。

**断言**：

| 断言 | 期望 |
|------|------|
| testcase.verdict | `WA` |
| testcase.input | **不存在** |
| testcase.expected | **不存在** |
| testcase.output | **不存在** |

---

## 5. SPJ (Special Judge) 测试

> **变更说明**：SPJ 源码不再通过 `POST /api/testcase/upload` 以 mate.json `spj.sourceFile` 的方式传入。
> 改为由 `POST /api/judge` 和 `POST /api/run` 的请求体直接携带 `spjLanguage` + `spjSource`。
> 这样 SPJ 配置（checker 类型 + 源码 + 语言）由 OJ Backend 持有并通过接口显式传入判题机，
> 避免了"判题机从 mate.json 读 checker、但后端从未把 SPJ 源码同步到判题机"的 wiring 缺口。

### 5.1 SPJ — AC

**目的**：SPJ 判定通过。SPJ 源码通过 judge 请求体传入。

**SPJ 源码**（浮点容差 `1e-6`）：
```cpp
#include <iostream>
#include <fstream>
#include <cmath>
using namespace std;

int main(int argc, char* argv[]) {
    ifstream fin(argv[1]);     // input
    ifstream fout(argv[2]);    // user output
    ifstream fans(argv[3]);    // expected output

    double expected, actual;
    fans >> expected;
    fout >> actual;

    if (!fout) { cout << "WA\nNo output" << endl; return 0; }
    if (fabs(expected - actual) < 1e-6) {
        cout << "AC\nPrecision OK" << endl;
    } else {
        cout << "WA\nExpected " << expected << " got " << actual << endl;
    }
    return 0;
}
```

**mate.json**（不含 `checker`/`spj` 节点）：
```json
{
  "version": 1,
  "testcases": [
    {"index": 1, "inputFile": "1.in", "outputFile": "1.out", "hidden": false}
  ]
}
```

`1.in`: `1 3`（计算 1/3）
`1.out`: `0.333333`

**上传测试数据**（不再上传 SPJ 源码）：
```bash
curl -s -X POST $JUDGER_URL/api/testcase/upload \
  -H "Authorization: Bearer $JUDGER_TOKEN" \
  -F "tcId=test-spj-001" \
  -F 'mate.json={"version":1,"testcases":[{"index":1,"inputFile":"1.in","outputFile":"1.out","hidden":false}]}' \
  -F '1.in=1 3' \
  -F '1.out=0.333333' | python3 -m json.tool
```

**源码**（输出 0.333333）：
```cpp
#include <iostream>
#include <iomanip>
using namespace std;
int main() {
    double a, b;
    cin >> a >> b;
    cout << fixed << setprecision(6) << a / b << endl;
    return 0;
}
```

**判题请求**（SPJ 源码通过 `spjSource` 传入）：
```bash
SPJ_SRC='#include <iostream>\n#include <fstream>\n#include <cmath>\nusing namespace std;\nint main(int argc, char* argv[]) {\n    ifstream fin(argv[1]), fout(argv[2]), fans(argv[3]);\n    double expected, actual;\n    fans >> expected;\n    fout >> actual;\n    if (!fout) { cout << "WA\\nNo output" << endl; return 0; }\n    if (fabs(expected - actual) < 1e-6) { cout << "AC\\nPrecision OK" << endl; }\n    else { cout << "WA\\nExpected " << expected << " got " << actual << endl; }\n    return 0;\n}\n'

SPJ_JSON=$(python3 -c "import json,sys; print(json.dumps(sys.stdin.read())[:-1])" <<< "$SPJ_SRC")

curl -s -N -X POST $JUDGER_URL/api/judge \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $JUDGER_TOKEN" \
  -d "$(cat <<EOF
{
  "tcId": "test-spj-001",
  "submissionId": "spj-ac-001",
  "source": "#include <iostream>\n#include <iomanip>\nusing namespace std;\nint main() { double a,b; cin>>a>>b; cout<<fixed<<setprecision(6)<<a/b<<endl; return 0; }",
  "language": "cpp17",
  "timeLimitMs": 1000,
  "memoryLimitMb": 256,
  "checker": "spj",
  "spjLanguage": "cpp17",
  "spjSource": $SPJ_JSON
}
EOF
)"
```

**断言**：

| 断言 | 期望 |
|------|------|
| verdict | `AC` |

---

### 5.2 SPJ — WA

**目的**：SPJ 判定不通过。

**源码**：输出错误值（0.5 而非 0.333333）。

```bash
curl -s -N -X POST $JUDGER_URL/api/judge \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $JUDGER_TOKEN" \
  -d "$(cat <<EOF
{
  "tcId": "test-spj-001",
  "submissionId": "spj-wa-001",
  "source": "#include <iostream>\nint main() { std::cout << 0.5 << std::endl; return 0; }",
  "language": "cpp17",
  "timeLimitMs": 1000,
  "memoryLimitMb": 256,
  "checker": "spj",
  "spjLanguage": "cpp17",
  "spjSource": $SPJ_JSON
}
EOF
)"
```

**断言**：

| 断言 | 期望 |
|------|------|
| verdict | `WA` |

---

### 5.3 SPJ — 编译失败 → SE

**目的**：SPJ 源码编译失败返回 SE。

```bash
BAD_SPJ=$(python3 -c "import json,sys; print(json.dumps(sys.stdin.read())[:-1])" <<< "this is not valid C++ code {{{{")

curl -s -N -X POST $JUDGER_URL/api/judge \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $JUDGER_TOKEN" \
  -d "$(cat <<EOF
{
  "tcId": "test-spj-001",
  "submissionId": "spj-ce-001",
  "source": "int main(){}",
  "language": "cpp17",
  "timeLimitMs": 1000,
  "memoryLimitMb": 256,
  "checker": "spj",
  "spjLanguage": "cpp17",
  "spjSource": $BAD_SPJ
}
EOF
)"
```

**断言**：

| 断言 | 期望 |
|------|------|
| verdict | `SE` |
| error | 包含 "SPJ compile" |

---

### 5.4 SPJ — 运行异常 → SE

**目的**：SPJ 自身运行崩溃返回 SE。

```bash
BAD_SPJ=$(python3 -c "import json,sys; print(json.dumps(sys.stdin.read())[:-1])" <<< "int main() { int* p = nullptr; *p = 42; return 0; }")

curl -s -N -X POST $JUDGER_URL/api/judge \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $JUDGER_TOKEN" \
  -d "$(cat <<EOF
{
  "tcId": "test-spj-001",
  "submissionId": "spj-re-001",
  "source": "int main(){}",
  "language": "cpp17",
  "timeLimitMs": 1000,
  "memoryLimitMb": 256,
  "checker": "spj",
  "spjLanguage": "cpp17",
  "spjSource": $BAD_SPJ
}
EOF
)"
```

**断言**：

| 断言 | 期望 |
|------|------|
| verdict | `SE` |

注意：SPJ stdout 解析需要 > 0 行；空输出会导致 "SPJ produced no output"。

---

### 5.5 SPJ — 参数校验

**目的**：checker=spj 但缺少必要参数时返回 400。

| 场景 | 请求体 | 期望 HTTP |
|------|--------|-----------|
| 缺 `spjSource` | `checker=spj, spjLanguage=cpp17` | `400` |
| 缺 `spjLanguage` | `checker=spj, spjSource=...` | `400` |
| 未知 `spjLanguage` | `checker=spj, spjLanguage=rust, spjSource=...` | `400` |

---

### 5.6 SPJ — 测试运行 `/api/run` 也支持

**目的**：验证 `/api/run`（inline 运行）也支持 SPJ。

```bash
curl -s -N -X POST $JUDGER_URL/api/run \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $JUDGER_TOKEN" \
  -d "$(cat <<EOF
{
  "runId": "run-spj-ac-001",
  "source": "#include <iostream>\n#include <iomanip>\nusing namespace std;\nint main() { double a,b; cin>>a>>b; cout<<fixed<<setprecision(6)<<a/b<<endl; return 0; }",
  "language": "cpp17",
  "testcases": [{"input": "1 3", "expectedOutput": "0.333333\n"}],
  "checker": "spj",
  "spjLanguage": "cpp17",
  "spjSource": $SPJ_JSON,
  "timeLimitMs": 1000,
  "memoryLimitMb": 256
}
EOF
)"
```

**断言**：

| 断言 | 期望 |
|------|------|
| final verdict | `AC` |

---

## 6. 多语言测试

### 6.1 Python 3 — AC

**源码**：
```python
a, b = map(int, input().split())
print(a + b)
```

**语言**：`python3`

**断言**：verdict = `AC`

---

### 6.2 Java 17 — AC

**源码**：
```java
import java.util.Scanner;
public class Main {
    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        int a = sc.nextInt();
        int b = sc.nextInt();
        System.out.println(a + b);
    }
}
```

**语言**：`java17`

**断言**：verdict = `AC`

---

### 6.3 Java — CE（类名不对）

**源码**：
```java
import java.util.Scanner;
public class WrongName {   // 类名必须是 Main
    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        System.out.println(sc.nextInt() + sc.nextInt());
    }
}
```

**断言**：

| 断言 | 期望 |
|------|------|
| verdict | `CE` |
| compileError | `true` |

---

### 6.4 Python 3 — RE

**源码**（运行时错误）：
```python
x = 1 / 0
```

**断言**：

| 断言 | 期望 |
|------|------|
| verdict | `RE` |

---

### 6.5 Go — AC

**源码**：
```go
package main
import "fmt"
func main() {
    var a, b int
    fmt.Scan(&a, &b)
    fmt.Println(a + b)
}
```

**语言**：`go`

**断言**：verdict = `AC`

---

## 7. 测试运行 API

`/api/run` 用于做题页”样例测试”：请求里直接传源码和 testcases 数组，编译一次后逐测试用例运行，SSE 流式返回。不依赖已上传的 testcase。

### 7.1 Inline Run — AC（单测试用例）

```bash
curl -s -N -X POST $JUDGER_URL/api/run \
  -H “Content-Type: application/json” \
  -H “Authorization: Bearer $JUDGER_TOKEN” \
  -d '{
    “runId”: “run-ac-001”,
    “source”: “#include <iostream>\nusing namespace std;\nint main(){int a,b;cin>>a>>b;cout<<a+b<<endl;}”,
    “language”: “cpp17”,
    “testcases”: [{“input”: “3 5\n”, “expectedOutput”: “8\n”}],
    “checker”: “standard”,
    “timeLimitMs”: 1000,
    “memoryLimitMb”: 256
  }'
```

**断言**：

| 断言 | 期望 |
|------|------|
| final.verdict | `AC` |
| testcase.verdict | `AC` |
| testcase.input | `3 5` |
| testcase.expected | `8` |
| testcase.output | `8` |

### 7.2 Inline Run — WA（单测试用例）

```bash
curl -s -N -X POST $JUDGER_URL/api/run \
  -H “Content-Type: application/json” \
  -H “Authorization: Bearer $JUDGER_TOKEN” \
  -d '{
    “runId”: “run-wa-001”,
    “source”: “#include <iostream>\nusing namespace std;\nint main(){int a,b;cin>>a>>b;cout<<a+b<<endl;}”,
    “language”: “cpp17”,
    “testcases”: [{“input”: “3 5\n”, “expectedOutput”: “9\n”}],
    “checker”: “standard”,
    “timeLimitMs”: 1000,
    “memoryLimitMb”: 256
  }'
```

**断言**：final.verdict = `WA`，并返回 input/expected/output，便于前端展示运行差异。

### 7.3 Inline Run — 仅运行不比对

不传 `expectedOutput` 时，只判断程序是否正常运行。此时 testcase.verdict = `AC` 表示”运行成功”，不代表正式提交通过。

```bash
curl -s -N -X POST $JUDGER_URL/api/run \
  -H “Content-Type: application/json” \
  -H “Authorization: Bearer $JUDGER_TOKEN” \
  -d '{
    “runId”: “run-no-expected-001”,
    “source”: “#include <iostream>\nint main(){std::cout << \”hello\” << std::endl;}”,
    “language”: “cpp17”,
    “testcases”: [{“input”: “”}],
    “timeLimitMs”: 1000,
    “memoryLimitMb”: 256
  }'
```

**断言**：final.verdict = `AC`，testcase.output = `hello`。

### 7.4 Inline Run — RE + stderr

```bash
curl -s -N -X POST $JUDGER_URL/api/run \
  -H “Content-Type: application/json” \
  -H “Authorization: Bearer $JUDGER_TOKEN” \
  -d '{
    “runId”: “run-re-001”,
    “source”: “#include <iostream>\nint main(){std::cerr << \”boom\”; return 1;}”,
    “language”: “cpp17”,
    “testcases”: [{“input”: “”}],
    “timeLimitMs”: 1000,
    “memoryLimitMb”: 256
  }'
```

**断言**：

| 断言 | 期望 |
|------|------|
| final.verdict | `RE` |
| testcase.stderr | 包含 `boom` |

### 7.5 Inline Run — 多测试用例（一次编译，三次运行）

```bash
curl -s -N -X POST $JUDGER_URL/api/run \
  -H “Content-Type: application/json” \
  -H “Authorization: Bearer $JUDGER_TOKEN” \
  -d '{
    “runId”: “run-multi-001”,
    “source”: “#include <iostream>\nusing namespace std;\nint main(){int a,b;cin>>a>>b;cout<<a+b<<endl;}”,
    “language”: “cpp17”,
    “testcases”: [
      {“input”: “3 5\n”, “expectedOutput”: “8\n”},
      {“input”: “10 20\n”, “expectedOutput”: “30\n”},
      {“input”: “100 200\n”, “expectedOutput”: “300\n”}
    ],
    “checker”: “standard”,
    “timeLimitMs”: 1000,
    “memoryLimitMb”: 256
  }'
```

**断言**：

| 断言 | 期望 |
|------|------|
| final.verdict | `AC` |
| SSE testcase 事件数 | 3 |
| 三个 testcase 的 verdict | 全部 `AC` |
| 三个 testcase 的 tcIndex | `1`, `2`, `3` |
| final.totalTimeMs | > 0 |
| final.testcases 长度 | 3 |

### 7.6 Inline Run — 参数校验

```bash
# 不支持的语言
curl -s -X POST $JUDGER_URL/api/run \
  -H “Content-Type: application/json” \
  -H “Authorization: Bearer $JUDGER_TOKEN” \
  -d '{“runId”:”bad-run-lang”,”source”:”int main(){}”,”language”:”rust”,”testcases”:[{“input”:””}],”timeLimitMs”:1000,”memoryLimitMb”:256}'

# 未知 checker
curl -s -X POST $JUDGER_URL/api/run \
  -H “Content-Type: application/json” \
  -H “Authorization: Bearer $JUDGER_TOKEN” \
  -d '{“runId”:”bad-run-checker”,”source”:”int main(){}”,”language”:”cpp17”,”testcases”:[{“input”:””}],”checker”:”fuzzy”,”timeLimitMs”:1000,”memoryLimitMb”:256}'

# spj 但缺 spjSource → 400
curl -s -X POST $JUDGER_URL/api/run \
  -H “Content-Type: application/json” \
  -H “Authorization: Bearer $JUDGER_TOKEN” \
  -d '{“runId”:”bad-run-spj”,”source”:”int main(){}”,”language”:”cpp17”,”testcases”:[{“input”:””}],”checker”:”spj”,”spjLanguage”:”cpp17”,”timeLimitMs”:1000,”memoryLimitMb”:256}'
```

**断言**：均返回 HTTP `400`。

---

## 8. 边界情况测试

### 8.1 空输入

**目的**：题目无输入时程序正常运行。

**源码**：
```cpp
#include <iostream>
int main() {
    std::cout << "42" << std::endl;
    return 0;
}
```

**`1.in`**：空文件
**`1.out`**：`42`

**断言**：verdict = `AC`

---

### 8.2 大输出

**目的**：正常的大输出不被截断。

**源码**：输出 60000 字符（< 64MB 默认限制）。

```cpp
#include <iostream>
int main() {
    for (int i = 0; i < 1000; i++) {
        std::cout << std::string(60, 'A') << std::endl;
    }
    return 0;
}
```

**断言**：

| 断言 | 期望 |
|------|------|
| verdict | `WA`（大输出不匹配期望） |
| (非 TLE/OLE) | — |

---

### 8.3 大量测试点

**目的**：20 个测试点全部正确执行。

**测试用例**：20 个点，每个 `i+0` → `i`。

**断言**：

| 断言 | 期望 |
|------|------|
| final.verdict | `AC` |
| testcases 长度 | `20` |
| 全部 verdict | `AC` |

---

## 9. 错误处理测试

### 9.1 tcId 不存在 → HTTP 404

```bash
curl -s -X POST $JUDGER_URL/api/judge \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $JUDGER_TOKEN" \
  -d '{"tcId":"nonexistent-tc-id","submissionId":"test","source":"int main(){}","language":"cpp17","timeLimitMs":1000,"memoryLimitMb":256}'
```

**断言**：

| 断言 | 期望 |
|------|------|
| HTTP status | `404` |
| body.error | `testcase not found` |

---

### 9.2 语言不支持 → HTTP 400

```bash
curl -s -X POST $JUDGER_URL/api/judge \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $JUDGER_TOKEN" \
  -d '{"tcId":"test-ce-001","submissionId":"test","source":"int main(){}","language":"rust","timeLimitMs":1000,"memoryLimitMb":256}'
```

**断言**：

| 断言 | 期望 |
|------|------|
| HTTP status | `400` |
| body.error | 包含 `unknown language` |

---

### 9.3 参数越界 → HTTP 400

```bash
# timeLimitMs = 0
curl -s -X POST $JUDGER_URL/api/judge \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $JUDGER_TOKEN" \
  -d '{"tcId":"test-ce-001","submissionId":"test","source":"int main(){}","language":"cpp17","timeLimitMs":0,"memoryLimitMb":256}'

# memoryLimitMb = 5000
curl -s -X POST $JUDGER_URL/api/judge \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $JUDGER_TOKEN" \
  -d '{"tcId":"test-ce-001","submissionId":"test","source":"int main(){}","language":"cpp17","timeLimitMs":1000,"memoryLimitMb":5000}'
```

**断言**：

| 断言 | 期望 |
|------|------|
| HTTP status | `400` |
| body.error | 包含 `timeLimitMs must be 1..60000` / `memoryLimitMb must be 1..4096` |

---

### 9.4 等槽超时 → HTTP 503

**目的**：并发满载时，新请求等待 60s 后返回 503。

**测试方法**：
1. 设 `parallelism=1`
2. 发送一个长时间判题请求（如死循环 TLE 测试）
3. 立即再发一个请求

```bash
# 终端 1：占用唯一的并发槽
curl -s -N -X POST $JUDGER_URL/api/judge \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $JUDGER_TOKEN" \
  -d '{"tcId":"test-tle","submissionId":"test","source":"int main(){while(true){}}","language":"cpp17","timeLimitMs":60000,"memoryLimitMb":256}'

# 终端 2：等 60s 后被拒绝
curl -s -X POST $JUDGER_URL/api/judge \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $JUDGER_TOKEN" \
  -d '{"tcId":"test-ce-001","submissionId":"test","source":"...","language":"cpp17","timeLimitMs":1000,"memoryLimitMb":256}'
```

**断言**：

| 断言 | 期望 |
|------|------|
| HTTP status | `503` |
| body.error | 包含 `judge queue full` |
| body.queued | > 0 |
| body.running | = 1 |

---

## 10. API 测试

### 10.1 Health Check

```bash
curl -s $JUDGER_URL/api/health | python3 -m json.tool
```

**预期响应**：

```json
{
  "status": "ok",
  "version": "1.1.0",
  "uptime": 3600,
  "concurrency": 8,
  "running": 0,
  "queued": 0
}
```

**断言**：

| 断言 | 期望 |
|------|------|
| HTTP status | `200` |
| status | `ok` 或 `degraded` |
| version | `1.1.0` |
| concurrency | 正整数 |
| running | ≥ 0 |
| queued | ≥ 0 |

---

### 10.2 Prometheus Metrics

```bash
curl -s $JUDGER_URL/api/metrics | head -20
```

**预期**：输出 Prometheus 文本格式指标。

**断言**：输出中包含 `oj_judger_requests_total`、`oj_judger_running`、`oj_judger_uptime_seconds` 等指标。

---

### 10.3 测试用例上传 — 文件缺失 → 400

```bash
# mate.json 引用不存在的文件
cat > /tmp/bad-mate.json << 'EOF'
{"version":1,"testcases":[{"index":1,"inputFile":"missing.in","outputFile":"1.out"}],"checker":{"type":"standard"}}
EOF
echo "8" > /tmp/bad-1.out

curl -s -X POST $JUDGER_URL/api/testcase/upload \
  -H "Authorization: Bearer $JUDGER_TOKEN" \
  -F "tcId=test-bad-001" \
  -F "mate.json=@/tmp/bad-mate.json;type=application/json" \
  -F "1.out=@/tmp/bad-1.out" | python3 -m json.tool
```

**断言**：

| 断言 | 期望 |
|------|------|
| HTTP status | `400` |
| body.error | 包含 `not found in upload` |

---

### 10.4 测试用例删除

```bash
# 正常删除
curl -s -X DELETE $JUDGER_URL/api/testcase/test-bad-001 \
  -H "Authorization: Bearer $JUDGER_TOKEN" | python3 -m json.tool

# 重复删除
curl -s -X DELETE $JUDGER_URL/api/testcase/test-bad-001 \
  -H "Authorization: Bearer $JUDGER_TOKEN" | python3 -m json.tool
```

**断言**：

| 断言 | 期望 |
|------|------|
| 首次 HTTP status | `200`，deleted = `true` |
| 二次 HTTP status | `404` |

---

### 10.5 鉴权测试

**目的**：Token 错误时返回 401（仅在设置了 `JUDGER_AUTH_TOKEN` 时）。

```bash
curl -s -X POST $JUDGER_URL/api/judge \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer wrong-token" \
  -d '{"tcId":"test","submissionId":"test","source":"","language":"cpp17","timeLimitMs":1000,"memoryLimitMb":256}'
```

**断言**：

| 条件 | 期望 |
|------|------|
| 设置了 AUTH_TOKEN | HTTP `401` |
| 未设置 AUTH_TOKEN | HTTP `400`（正常校验错误） |

---

## 11. mate.json 格式测试

### 11.1 缺少 checker.type

```json
{"version":1,"testcases":[{"index":1,"inputFile":"1.in","outputFile":"1.out"}]}
```

**断言**：HTTP `400`，错误信息包含 `missing checker.type`

---

### 11.2 版本不支持

```json
{"version":99,"testcases":[...]}
```

**断言**：HTTP `400`，错误信息包含 `unsupported mate.json version`

---

### 11.3 无测试点

```json
{"version":1,"testcases":[],"checker":{"type":"standard"}}
```

**断言**：HTTP `400`，错误信息包含 `no test cases`

---

## 12. 测试清场

```bash
# 清理所有测试用例
for id in test-ce-001 test-spj-001 test-tle test-short test-full; do
  curl -s -X DELETE $JUDGER_URL/api/testcase/$id \
    -H "Authorization: Bearer $JUDGER_TOKEN" > /dev/null 2>&1
done
echo "Cleanup done"
```

---

## 13. 测试结果汇总表

| # | 测试用例 | 类别 | Verdict | HTTP |
|---|---------|------|---------|:--:|
| 1.1 | 语法错误 | CE | CE | 200 |
| 1.2 | 正常编译 | 编译 | AC | 200 |
| 2.1 | 答案正确 | AC | AC | 200 |
| 2.2 | 答案错误 | WA | WA (含 diff) | 200 |
| 2.3 | 格式错误 (Standard) | PE | PE (含 diff) | 200 |
| 2.4 | 格式错误 (Strict) | WA | WA | 200 |
| 2.5 | 死循环超时 | TLE | TLE | 200 |
| 2.6 | 内存超限 | MLE | MLE | 200 |
| 2.7 | 段错误 | RE | RE (signal=11) | 200 |
| 2.8 | 非 0 退出 | RE | RE (exitStatus=1) | 200 |
| 2.9 | 输出超限 | OLE | OLE | 200 |
| 3.1 | 短路=true | SKIP | WA (第3点SKIPPED) | 200 |
| 3.2 | 短路=false | 全部执行 | WA (3点全执行) | 200 |
| 4 | Hidden 测试点 | WA | WA (无diff) | 200 |
| 5.1 | SPJ AC | AC | AC | 200 |
| 5.2 | SPJ WA | WA | WA | 200 |
| 5.3 | SPJ CE | SE | SE | 200 |
| 5.4 | SPJ RE | SE | SE | 200 |
| 6.1 | Python AC | AC | AC | 200 |
| 6.2 | Java AC | AC | AC | 200 |
| 6.3 | Java CE | CE | CE | 200 |
| 6.4 | Python RE | RE | RE | 200 |
| 6.5 | Go AC | AC | AC | 200 |
| 7.1 | Inline Run AC | AC | AC | 200 |
| 7.2 | Inline Run WA | WA | WA | 200 |
| 7.3 | Inline Run no expected | 测试运行 | AC | 200 |
| 7.4 | Inline Run RE | RE | RE | 200 |
| 7.5 | Inline Run 参数校验 | — | — | 400 |
| 8.1 | 空输入 | AC | AC | 200 |
| 8.2 | 大输出 | WA | WA | 200 |
| 8.3 | 20 测试点 | AC | AC (全部) | 200 |
| 9.1 | tcId 不存在 | — | — | 404 |
| 9.2 | 语言不支持 | — | — | 400 |
| 9.3 | 参数越界 | — | — | 400 |
| 9.4 | 等槽超时 | — | — | 503 |
| 10.1 | Health Check | — | — | 200 |
| 10.2 | Metrics | — | — | 200 |
| 10.3 | 上传文件缺失 | — | — | 400 |
| 10.4 | 删除测试用例 | — | — | 200/404 |
| 10.5 | Token 鉴权 | — | — | 401 |

**总计：41 个测试用例，覆盖 10 种 verdict、5 种语言、3 种 checker、所有 API 端点、测试运行和主要错误分支。**

---

## 14. 自动化测试分层

当前 `judger/test_all.sh` 已经适合作为日常功能冒烟测试：它覆盖 API、上传/删除测试用例、常见 verdict、SPJ、多语言、hidden、短路控制和基础并发。对生产级判题服务器来说，这还不够，因为真正高风险的问题通常出现在沙箱边界、资源耗尽、并发排队和长时间运行之后。

建议把测试分成四层：

| 层级 | 脚本 | 运行时机 | 目标 |
|---|---|---|---|
| 功能冒烟 | `test_all.sh` | 每次代码变更、部署后 | 验证主流程和常见判题结果 |
| 安全强化 | `test_security.sh` | 修改 seccomp、mount、cgroup、权限配置后；上线前 | 验证危险 syscall、路径穿越、文件系统隔离、进程滥用不会逃逸 |
| 资源边界 | `test_limits.sh` | 修改判题参数、语言配置、runner 后；上线前 | 验证 TLE/MLE/OLE、hidden 泄漏、请求上限、多测试点完整性 |
| 压力稳定 | `test_stress.sh` | 上线前、扩容/调并发后、版本发布前 | 验证多语言并发、失败混合负载、指标和可选 soak 稳定性 |

推荐上线前至少跑：

```bash
cd judger

JUDGER_URL="http://<server-ip>:5090" \
JUDGER_TOKEN="<token>" \
./test_all.sh

JUDGER_URL="http://<server-ip>:5090" \
JUDGER_TOKEN="<token>" \
./test_security.sh

JUDGER_URL="http://<server-ip>:5090" \
JUDGER_TOKEN="<token>" \
./test_limits.sh

JUDGER_URL="http://<server-ip>:5090" \
JUDGER_TOKEN="<token>" \
STRESS_TOTAL=200 \
STRESS_CONCURRENCY=8 \
STRESS_LANGS=cpp17,python3,java17,go \
./test_stress.sh
```

如果要做发布前 soak：

```bash
JUDGER_URL="http://<server-ip>:5090" \
JUDGER_TOKEN="<token>" \
STRESS_TOTAL=40 \
STRESS_CONCURRENCY=4 \
SOAK_SECONDS=1800 \
./test_stress.sh
```

### 14.1 `test_security.sh`

覆盖内容：

- 鉴权失败返回 `401`，不会进入判题逻辑。
- `tcId`、`submissionId`、multipart 字段名、`mate.json` 引用文件路径不能路径穿越。
- 用户代码不能创建网络 socket。
- 用户代码不能使用 `ptrace`。
- 用户代码不能 `unshare` 新 namespace。
- 用户代码不能直接读取宿主 `/judge-testcase/<tcId>`。
- 用户代码不能写只读系统挂载路径。
- fork 压力不会拖垮服务，测试后 `/api/health` 仍可用。

说明：危险行为的 verdict 允许是 `RE`、`SE`、`TLE`、`MLE`、`OLE` 或 `WA`，关键断言是不能返回 `AC`，且服务仍然健康。不同 Linux 内核、seccomp 返回策略和 cgroup 行为会影响具体 verdict。

### 14.2 `test_limits.sh`

覆盖内容：

- CPU 死循环触发 `TLE`，且墙钟耗时受控。
- `sleep` 类低 CPU 程序也能按 wall clock 触发 `TLE`。
- 超内存触发 `MLE` 或可接受的 `RE/TLE`。
- 栈溢出触发 `RE/MLE/TLE`。
- 超输出触发 `OLE` 或可接受的 `TLE`。
- hidden 测试点 WA 时不返回 `input/expected/output`。
- 非 hidden 的长 diff 会被截断，避免响应体过大。
- 空源码、超过 1MiB 源码、超最大时间/输出限制会返回 `400`。
- `mate.json` 版本、测试点下标、checker 类型错误会返回 `400`。
- 30 个测试点能完整返回 30 条结果。
- SPJ 自身超时会返回 `SE`，不会挂住主判题流程。

### 14.3 `test_stress.sh`

默认参数：

```bash
STRESS_TOTAL=100
STRESS_CONCURRENCY=8
STRESS_LANGS=cpp17,python3,java17,go
SOAK_SECONDS=0
```

覆盖内容：

- 多语言 AC 请求并发执行，全部返回 `AC`。
- 压力前后 `/api/health` 可用，压力后 `running=0`、`queued=0`。
- `/api/metrics` 的 `oj_judger_requests_total` 至少增加请求数。
- 混合 `WA/TLE/RE/CE` 失败负载不会产生 `SE` 或空 final。
- 设置 `SOAK_SECONDS>0` 后循环压测，适合观察内存、文件句柄、cgroup 和临时目录是否泄漏。

建议生产验收门槛：

- `test_all.sh`、`test_security.sh`、`test_limits.sh` 必须全部通过。
- `test_stress.sh` 在目标机器上至少用预期峰值并发的 1 到 2 倍跑一次。
- 发布前 soak 建议 30 分钟起步；正式生产前建议 2 小时以上，并同步观察系统指标。
- 任何 `SE` 都要当作服务缺陷调查，除非对应 case 明确是在验证沙箱阻断危险行为。

### 14.4 仍建议补充的测试

现有脚本已经能覆盖主流程和关键风险，但要达到长期生产级，还建议继续补：

- 单元测试：`runner`、`checker`、`testcase.Manager`、`limiter` 的表驱动测试，避免 shell 脚本只在集成层发现问题。
- 沙箱配置矩阵：Ubuntu 版本、cgroup v1/v2、Docker 内/宿主运行、不同内核版本、不同 JDK/Go/GCC 版本。
- 编译缓存策略测试：如果后续引入目录级缓存，需要验证缓存命中、失效、并发竞争和跨用户隔离。
- 大测试用例测试：单文件几十 MB、多文件几百个、上传覆盖中断恢复、删除与判题并发。
- SPJ 安全测试：SPJ 本身死循环、超内存、超输出、返回非法 verdict、尝试读写宿主路径。
- 队列策略测试：低 `JUDGER_PARALLELISM` 下排队、超时、客户端断连、服务优雅关闭。
- 可观测性测试：Prometheus 指标单调递增、错误 verdict 分类正确、日志不泄露 token/源码敏感片段。
- 清理测试：异常退出后 `/judge-tmp`、filestore、cgroup scope 没有持续增长。
- 回归语料库：收集真实 OJ 代码样本，包括超大源码、模板元编程、Java 多类、Go 首次冷编译、Python 大递归等。
