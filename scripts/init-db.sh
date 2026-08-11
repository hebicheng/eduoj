#!/usr/bin/env bash
# EduOJ 部署：初始化 PostgreSQL 数据库与用户。
# 依赖 /etc/eduoj/eduoj-backend.env（gen-deploy-env.sh 已生成）。
# 用法：sudo ./scripts/init-db.sh
#
# 说明：
#   - 密码从 /etc/eduoj/eduoj-backend.env 读取（SPRING_DATASOURCE_PASSWORD），
#     未配置时回退 eduoj_dev（与 application.yml 默认一致）。
#   - 数据库表结构由后端启动时 Flyway 自动创建，本脚本只建库和用户。
#   - 已有旧库（Flyway history 非单基线）先执行 reset_flyway_baseline.sql。

set -euo pipefail

ENV_FILE="/etc/eduoj/eduoj-backend.env"
[ -f "$ENV_FILE" ] || { echo "✗ 未找到 $ENV_FILE，先执行 scripts/gen-deploy-env.sh" >&2; exit 1; }

# 读取 env（不 export 到系统，仅本脚本使用）
set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

DB_PASSWORD="${SPRING_DATASOURCE_PASSWORD:-eduoj_dev}"

echo "正在创建数据库用户 eduoj 与数据库 eduoj ..."
sudo -u postgres psql -v pw="$DB_PASSWORD" <<'SQL'
CREATE USER eduoj WITH PASSWORD :'pw';
CREATE DATABASE eduoj OWNER eduoj;
GRANT ALL PRIVILEGES ON DATABASE eduoj TO eduoj;
SQL

echo "✅ 完成。表结构将由后端首次启动时 Flyway 自动创建（含 4 个种子账号）。"
