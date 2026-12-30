#!/usr/bin/env bash
# Disposable databases only. Spring smoke tests run first with scheduling and consumers paused.
set -euo pipefail
cd "$(dirname "$0")/../server"
pg=''
cache=''
mq=''
cleanup() {
  if [[ -n $cache ]]; then docker rm -f "$cache" >/dev/null; fi
  if [[ -n $mq ]]; then docker rm -f "$mq" >/dev/null; fi
  if [[ -n $pg ]]; then docker rm -f "$pg" >/dev/null; fi
}
trap cleanup EXIT
POSTGRES_PASSWORD=$(python3 -c 'import secrets; print(secrets.token_hex(24))')
RABBITMQ_DEFAULT_PASS=$(python3 -c 'import secrets; print(secrets.token_hex(24))')
export POSTGRES_PASSWORD RABBITMQ_DEFAULT_PASS
pg=$(docker run -d --rm -e POSTGRES_PASSWORD -e POSTGRES_DB=oj_test -p 127.0.0.1::5432 postgres:17-alpine)
mq=$(docker run -d --rm -e RABBITMQ_DEFAULT_PASS -e RABBITMQ_DEFAULT_USER=oj_test -p 127.0.0.1::5672 rabbitmq:4.3.2-management)
cache=$(docker run -d --rm -p 127.0.0.1::6379 redis:7-alpine)
for i in {1..60}; do
  if docker exec "$pg" pg_isready -h 127.0.0.1 -U postgres -d oj_test >/dev/null && docker exec "$mq" rabbitmq-diagnostics -q check_running >/dev/null 2>&1; then break; fi
  sleep 1
done
docker exec "$pg" createdb -U postgres oj_smoke
OJ_TEST_PG_PORT=$(docker port "$pg" 5432/tcp | cut -d: -f2)
OJ_TEST_MQ_PORT=$(docker port "$mq" 5672/tcp | cut -d: -f2)
OJ_TEST_REDIS_PORT=$(docker port "$cache" 6379/tcp | cut -d: -f2)
export OJ_TEST_PG_PORT OJ_TEST_MQ_PORT OJ_TEST_REDIS_PORT
OJ_TEST_JWT_SECRET=$(python3 -c 'import secrets; print(secrets.token_hex(48))')
OJ_TEST_AUDIT_SECRET=$(python3 -c 'import secrets; print(secrets.token_hex(32))')
export OJ_TEST_JWT_SECRET OJ_TEST_AUDIT_SECRET
mvn -pl eduoj-app -am -Dtest=SmokeTest -Dsurefire.failIfNoSpecifiedTests=false test
mvn -pl eduoj-app -am -Dtest=JudgeStreamTest,SubmissionAcceptanceTest,StandingRegressionTest -Dsurefire.failIfNoSpecifiedTests=false test
