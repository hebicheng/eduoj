#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
seed=${1:?pass a bank export directory}
[[ -f $seed/bank.sql ]] || { echo 'Bank is not ready'; exit 1; }
export POSTGRES_PASSWORD=$(python3 -c 'import secrets;print(secrets.token_hex(24))')
container=$(docker run --network none -d --rm -e POSTGRES_PASSWORD -e POSTGRES_DB=eduoj postgres:17-alpine)
unset POSTGRES_PASSWORD
trap 'docker stop "$container" >/dev/null' EXIT
for attempt in {1..45}; do
  if docker exec "$container" pg_isready -U postgres -h 127.0.0.1 >/dev/null; then break; fi
  sleep 1
done
sql() { docker exec -i "$container" psql -XqAt -U postgres -d eduoj -v ON_ERROR_STOP=1; }
for i in {1..10}; do sql <server/eduoj-app/src/main/resources/db/v1/V"$i"__*.sql >/dev/null; done
sql <"$seed/bank.sql"
sql <<'SQL'
SELECT kind,visibility,status,count(*) FROM problems GROUP BY 1,2,3;
SELECT count(*),sum(case_count),count(synced_at) FROM problem_testcase;
SELECT count(*) FROM tags;
SELECT count(*) FROM problems WHERE judge_config->>'checkerType'='spj';
DO $$ BEGIN
IF EXISTS(SELECT FROM problems p LEFT JOIN problem_testcase t ON t.id=p.testcase_id
          WHERE (p.type='program' OR p.testcase_id IS NOT NULL) AND t.id IS NULL)
 OR EXISTS(SELECT FROM problems WHERE kind='context' AND visibility='public')
 OR EXISTS(SELECT FROM problem_testcase WHERE synced_at IS NOT NULL OR case_count <> jsonb_array_length(mate_json->'testcases'))
 OR EXISTS(SELECT FROM problems p CROSS JOIN LATERAL jsonb_array_elements_text(p.tag_ids) x
           LEFT JOIN tags t ON t.id=x::bigint WHERE t.id IS NULL)
 THEN RAISE EXCEPTION 'Invalid import'; END IF; END $$;
SQL
if sql <"$seed/bank.sql" >/dev/null 2>&1; then echo 'Unexpected second import'; exit 1; fi
echo 'Validated schema, references, visibility and duplicate-import guard'
