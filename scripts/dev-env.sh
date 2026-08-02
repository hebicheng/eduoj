#!/usr/bin/env bash
# EduOJ 本地开发环境一键检查与启动助手
# 用法:
#   ./scripts/dev-env.sh status   # 检查各组件状态（默认）
#   ./scripts/dev-env.sh up       # 启动缺失的基础组件（brew services，macOS）
#   ./scripts/dev-env.sh backend  # 启动后端 (mvn spring-boot:run)
#   ./scripts/dev-env.sh frontend # 启动前端 (npm run dev)
# 说明: 判题机 oj-judger 需 Linux 沙箱，本地 macOS 为降级模式，仅联调用。

set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RED=$'\033[31m'; GREEN=$'\033[32m'; YELLOW=$'\033[33m'; NC=$'\033[0m'

check_port() { # $1=port $2=name
  if nc -z 127.0.0.1 "$1" 2>/dev/null; then
    echo -e "  ${GREEN}✅${NC} $2 (:$1) 在运行"
    return 0
  else
    echo -e "  ${RED}❌${NC} $2 (:$1) 未监听"
    return 1
  fi
}

status() {
  echo "EduOJ 本地环境状态:"
  check_port 5432 "PostgreSQL"
  check_port 6379 "Redis"
  check_port 5672 "RabbitMQ"
  check_port 8081 "后端 eduoj-app"
  check_port 5173 "前端 Vite"
}

up() {
  echo "启动缺失组件 (brew services)..."
  nc -z 127.0.0.1 5432 2>/dev/null || brew services start postgresql@16
  nc -z 127.0.0.1 6379 2>/dev/null || brew services start redis
  nc -z 127.0.0.1 5672 2>/dev/null || brew services start rabbitmq
  echo -e "${GREEN}完成。若 PG 首次初始化，需手动建库:${NC}"
  echo "  createdb eduoj && psql eduoj -c \"CREATE USER eduoj WITH PASSWORD 'eduoj_dev'; GRANT ALL ON DATABASE eduoj TO eduoj;\""
}

backend() {
  echo "启动后端 (默认 dev profile, 端口 8081)..."
  cd "$ROOT/server" && mvn spring-boot:run
}

frontend() {
  echo "启动前端 (Vite, 端口 5173, MSW + 真实后端混合)..."
  cd "$ROOT/web" && npm run dev
}

case "${1:-status}" in
  status)  status ;;
  up)      up ;;
  backend) backend ;;
  frontend) frontend ;;
  *) echo "用法: $0 {status|up|backend|frontend}"; exit 1 ;;
esac
