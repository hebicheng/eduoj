#!/usr/bin/env bash
# EduOJ 部署配置初始化：自动生成密钥/token 并生成两个 env 文件到 /etc/eduoj/。
# 用法：
#   sudo ./scripts/gen-deploy-env.sh            # 生成 /etc/eduoj/*.env（自动生成密钥）
#   sudo ./scripts/gen-deploy-env.sh --clean    # 重新生成（覆盖已有文件，密钥全部更换）
#
# 生成后仍需要手动改这几项：
#   /etc/eduoj/eduoj-backend.env : EDUOJ_JUDGER_ENDPOINT、COS_SECRET_ID/KEY/BUCKET
#   /etc/eduoj/oj-judger.env     : JUDGER_AUTH_TOKEN（必须与后端 EDUOJ_JUDGER_TOKEN 一致！
#                                   本脚本两端写同一个值，如手动改需保持两边一致）
# 校验：systemd 用 EnvironmentFile=/etc/eduoj/*.env 加载，见 deploy/*.service

set -euo pipefail

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../deploy" && pwd)"
ETC_DIR="/etc/eduoj"

if [ "$(id -u)" -ne 0 ]; then
  echo "请用 sudo 运行（需要写 /etc/eduoj）" >&2
  exit 1
fi

if [ "${1:-}" = "--clean" ]; then
  rm -f "$ETC_DIR/eduoj-backend.env" "$ETC_DIR/oj-judger.env"
fi
mkdir -p "$ETC_DIR"
[ -f "$ETC_DIR/eduoj-backend.env" ] && { echo "已存在 $ETC_DIR/eduoj-backend.env，跳过（--clean 重新生成）" >&2; exit 1; }

# 生成随机值
JWT_SECRET="$(openssl rand -hex 32)"
AUDIT_SALT="$(openssl rand -hex 16)"
JUDGER_TOKEN="$(openssl rand -hex 32)"
MQ_PASSWORD="$(openssl rand -hex 12)"

# ── 后端 env ──
cp "$DEPLOY_DIR/eduoj-backend.env.example" "$ETC_DIR/eduoj-backend.env"
sed -i.bak \
  -e "s|EDUOJ_JWT_SECRET=<替换：openssl rand -hex 32>|EDUOJ_JWT_SECRET=${JWT_SECRET}|" \
  -e "s|SPRING_RABBITMQ_PASSWORD=<替换>|SPRING_RABBITMQ_PASSWORD=${MQ_PASSWORD}|" \
  -e "s|EDUOJ_AUDIT_IP_HASH_SECRET=<替换：openssl rand -hex 16>|EDUOJ_AUDIT_IP_HASH_SECRET=${AUDIT_SALT}|" \
  -e "s|EDUOJ_JUDGER_ENDPOINT=http://<judger服务器IP>:5090|EDUOJ_JUDGER_ENDPOINT=http://127.0.0.1:5090|" \
  -e "s|EDUOJ_JUDGER_TOKEN=<替换：与 judger 一致>|EDUOJ_JUDGER_TOKEN=${JUDGER_TOKEN}|" \
  "$ETC_DIR/eduoj-backend.env"
rm -f "$ETC_DIR/eduoj-backend.env.bak"

# ── judger env ──
cp "$DEPLOY_DIR/oj-judger.env.example" "$ETC_DIR/oj-judger.env"
sed -i.bak \
  -e "s|JUDGER_AUTH_TOKEN=<替换：与后端 EDUOJ_JUDGER_TOKEN 一致>|JUDGER_AUTH_TOKEN=${JUDGER_TOKEN}|" \
  "$ETC_DIR/oj-judger.env"
rm -f "$ETC_DIR/oj-judger.env.bak"

chmod 600 "$ETC_DIR/eduoj-backend.env" "$ETC_DIR/oj-judger.env"

echo "✅ 已生成："
echo "  $ETC_DIR/eduoj-backend.env  （JWT/RabbitMQ/审计盐/Judger token 已自动填充）"
echo "  $ETC_DIR/oj-judger.env      （JUDGER_AUTH_TOKEN 与后端保持一致）"
echo ""
echo "⚠️  还需手动修改 eduoj-backend.env："
echo "  1. EDUOJ_JUDGER_ENDPOINT  → judger 实际 IP（本机则保持 127.0.0.1）"
echo "  2. COS_SECRET_ID / COS_SECRET_KEY / COS_BUCKET / STORAGE_PUBLIC_BASE_URL"
echo "  3. 如 RabbitMQ 密码用了自定的，改 SPRING_RABBITMQ_PASSWORD"
echo ""
echo "下一步：把 deploy/eduoj.service 与 deploy/oj-judger.service 拷到"
echo "  /etc/systemd/system/ 后 systemctl daemon-reload && enable --now"
