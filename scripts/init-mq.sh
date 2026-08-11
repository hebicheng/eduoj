#!/usr/bin/env bash
# EduOJ 部署：创建 RabbitMQ 判题队列账号。
# 依赖 /etc/eduoj/eduoj-backend.env（gen-deploy-env.sh 已生成）。
# 用法：sudo ./scripts/init-mq.sh
#
# 说明：
#   - 密码从 /etc/eduoj/eduoj-backend.env 读取（SPRING_RABBITMQ_PASSWORD），
#     与后端连接密码同源，不会不一致。
#   - 队列拓扑（judge.direct / submit / run / dlq）由后端启动时自动声明，无需手动建。

set -euo pipefail

ENV_FILE="/etc/eduoj/eduoj-backend.env"
[ -f "$ENV_FILE" ] || { echo "✗ 未找到 $ENV_FILE，先执行 scripts/gen-deploy-env.sh" >&2; exit 1; }

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

MQ_PASSWORD="${SPRING_RABBITMQ_PASSWORD:?请先在 eduoj-backend.env 配置 SPRING_RABBITMQ_PASSWORD}"

echo "正在创建 RabbitMQ 用户 eduoj ..."
sudo rabbitmqctl add_user eduoj "$MQ_PASSWORD"
sudo rabbitmqctl set_permissions -p / eduoj '.*' '.*' '.*'

echo "✅ 完成。"
