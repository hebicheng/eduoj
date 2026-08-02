#!/bin/bash
# oj-judger SSE 效果演示脚本
# 启动判题服务 → 上传测试用例 → 提交判题 → 展示 SSE 流
set -e

JUDGER_DIR="/Users/hebicheng/workspace/OJ-New/Judger"
PORT=5090
DATA_DIR="/tmp/judge-demo-data"
TMP_DIR="/tmp/judge-demo-tmp"

echo "========================================="
echo "  oj-judger SSE 演示"
echo "========================================="

# 1. 清理 & 准备
echo ""
echo "[1/4] 准备测试用例..."
rm -rf "$DATA_DIR" "$TMP_DIR"
mkdir -p /tmp/demo-send

# 4 个测试点
cat > /tmp/demo-send/mate.json << 'MEOF'
{
  "version": 1,
  "testcases": [
    {"index": 1, "inputFile": "1.in", "outputFile": "1.out", "hidden": false},
    {"index": 2, "inputFile": "2.in", "outputFile": "2.out", "hidden": false},
    {"index": 3, "inputFile": "3.in", "outputFile": "3.out", "hidden": false},
    {"index": 4, "inputFile": "4.in", "outputFile": "4.out", "hidden": true}
  ],
  "checker": {"type": "standard"}
}
MEOF

echo '3 5'        > /tmp/demo-send/1.in
echo '8'          > /tmp/demo-send/1.out
echo '10 20'      > /tmp/demo-send/2.in
echo '30'         > /tmp/demo-send/2.out
echo '100 200'    > /tmp/demo-send/3.in
echo '300'        > /tmp/demo-send/3.out
echo '1 2'        > /tmp/demo-send/4.in
echo '3'          > /tmp/demo-send/4.out

# 2. 编译 & 启动服务
echo "[2/4] 编译并启动判题服务..."
cd "$JUDGER_DIR"
go build -o /tmp/oj-judger-demo ./cmd/oj-judger/ 2>&1
/tmp/oj-judger-demo \
  -http-addr=":$PORT" \
  -judge-testcase-dir="$DATA_DIR" \
  -judge-tmp-dir="$TMP_DIR" &
JUDGER_PID=$!
sleep 2

# 3. 上传测试用例
echo "[3/4] 上传测试用例..."
curl -s -X POST "http://localhost:$PORT/api/testcase/upload" \
  -F 'tcId=demo-001' \
  -F 'mate.json=@/tmp/demo-send/mate.json' \
  -F '1.in=@/tmp/demo-send/1.in' \
  -F '1.out=@/tmp/demo-send/1.out' \
  -F '2.in=@/tmp/demo-send/2.in' \
  -F '2.out=@/tmp/demo-send/2.out' \
  -F '3.in=@/tmp/demo-send/3.in' \
  -F '3.out=@/tmp/demo-send/3.out' \
  -F '4.in=@/tmp/demo-send/4.in' \
  -F '4.out=@/tmp/demo-send/4.out' | python3 -m json.tool

# 4. 提交判题（展示 SSE 流）
echo ""
echo "[4/4] 提交判题 —— 观察 SSE 事件流"
echo "========================================="
echo "  ← 以下是 SSE 实时推送的事件 →"
echo "========================================="
echo ""

# 用颜色标记不同事件类型
curl -s -N -X POST "http://localhost:$PORT/api/judge" \
  -H 'Content-Type: application/json' \
  -d '{
    "tcId": "demo-001",
    "submissionId": "s-demo-001",
    "source": "#include <iostream>\nusing namespace std;\nint main() {\n  int a, b;\n  cin >> a >> b;\n  cout << a + b << endl;\n  return 0;\n}",
    "language": "cpp17",
    "timeLimitMs": 1000,
    "memoryLimitMb": 256,
    "stopOnFirstFailure": false
  }' 2>&1 | while IFS= read -r line; do
  case "$line" in
    event:\ status*)
      echo -e "\033[1;34m$line\033[0m" ;;  # 蓝色 = 状态
    event:\ testcase*)
      echo -e "\033[1;33m$line\033[0m" ;;  # 黄色 = 测试点结果
    event:\ final*)
      echo -e "\033[1;32m$line\033[0m" ;;  # 绿色 = 最终汇总
    data:*)
      echo "$line" | python3 -m json.tool 2>/dev/null || echo "$line" ;;
    *)
      echo "$line" ;;
  esac
done

echo ""
echo "========================================="
echo "  演示结束"
echo "========================================="

# 5. 清理
kill $JUDGER_PID 2>/dev/null
wait $JUDGER_PID 2>/dev/null