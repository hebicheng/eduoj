#!/usr/bin/env bash
# Executed in a dedicated release directory via sudo. No changes to system packages.
set -euo pipefail
umask 077
release=$(pwd -P)
base=$(cd ../.. && pwd -P)
[[ $EUID == 0 && $release == "$base"/releases/* && $base == */oj-new && -s REVISION ]] || exit 2
exec 9>"$base/deploy.lock"
flock -n 9 || { echo 'Another deployment is running' >&2; exit 1; }
if docker compose version >/dev/null 2>&1; then compose=(docker compose); else compose=(docker-compose); fi
cd deploy/new
run=$base/runtime
if [[ ${1:-0} == web && ( ! -e $run/ready || -e ../../SEED ) ]]; then
  echo 'Web-only deployment requires an initialized site and no seed' >&2
  exit 2
fi
if [[ ! -d $run ]]; then
  # Refuse to regenerate credentials over an existing volume.
  if docker volume inspect eduojnew_pg >/dev/null 2>&1; then echo 'Existing DB needs original runtime directory' >&2; exit 1; fi
  tmp=$(mktemp -d "$base/.init.XXXXXX")
  pg=$(openssl rand -hex 24); mq=$(openssl rand -hex 24); judge=$(openssl rand -hex 32)
  printf 'POSTGRES_DB=eduoj\nPOSTGRES_USER=eduoj\nPOSTGRES_PASSWORD=%s\n' "$pg" >"$tmp/db.env"
  printf 'RABBITMQ_DEFAULT_USER=eduoj\nRABBITMQ_DEFAULT_PASS=%s\n' "$mq" >"$tmp/mq.env"
  printf 'JUDGER_AUTH_TOKEN=%s\n' "$judge" >"$tmp/judger.env"
  cat >"$tmp/api.env" <<ENV
SPRING_DATASOURCE_PASSWORD=$pg
SPRING_RABBITMQ_PASSWORD=$mq
EDUOJ_JUDGER_TOKEN=$judge
EDUOJ_JWT_SECRET=$(openssl rand -hex 48)
EDUOJ_AUDIT_IP_HASH_SECRET=$(openssl rand -hex 32)
COS_SECRET_ID=unconfigured
COS_SECRET_KEY=unconfigured
ENV
  openssl rand -hex 18 >"$tmp/super.initial"
  install -d -o 10001 -g 10001 -m 700 "$tmp/testcase"
  mv "$tmp" "$run"
fi
ln -sfn "$run" runtime
install -d -m 700 "$base/data"
install -d -o 10001 -g 10001 -m 755 "$base/data/uploads"
install -d -o 10001 -g 10001 -m 700 "$base/data/feedback"
ln -sfn "$base/data" data
dc() { "${compose[@]}" -p eduojnew -f compose.yml "$@"; }
# Use docker exec -i for stdin on hosts running legacy Compose.
container_exec() {
  local id
  id=$(dc ps -q "$1" </dev/null) || return 1
  [[ $id =~ ^[0-9a-f]{12,64}$ ]] || return 1
  shift
  docker exec -i "$id" "$@"
}
sql() { container_exec db psql -X -qAt -v ON_ERROR_STOP=1 -U eduoj -d eduoj "$@"; }
dc config -q
check_web() {
  local url=http://127.0.0.1:18190/new asset type expected
  curl -fsS "$url/login" | grep -q '/new/assets/' || return 1
  for asset in favicon.svg captcha/css/{verify,captcha-theme}.css captcha/js/{jquery.min,crypto-js,ase,verify}.js; do
    case $asset in
      *.css) expected='^text/css$' ;;
      *.js) expected='^(application|text)/javascript$' ;;
      *.svg) expected='^image/svg[+]xml$' ;;
    esac
    type=$(curl -fsS --max-time 5 -o /dev/null -w '%{http_code} %{content_type}' "$url/$asset") || { echo "Failed to fetch $asset" >&2; return 1; }
    type=${type%%;*}
    if [[ $type != '200 '* || ! ${type#200 } =~ $expected ]]; then
      echo "Unexpected response for $asset: $type" >&2; return 1
    fi
  done
}
publish_web() {
  local attempt
  dc up -d --no-deps web
  for attempt in {1..8}; do
    if curl -fs --max-time 3 -o /dev/null http://127.0.0.1:18190/new/login; then break; fi
    sleep 1
  done
  check_web
}
if [[ ${1:-0} == web ]]; then
  dc build web
  publish_web
  ln -sfn "$release" "$base/current"
  dc ps web
  exit 0
fi
if [[ -s ../../SEED ]]; then
  digest=$(cat ../../SEED)
  [[ $digest =~ ^[0-9a-f]{64}$ ]] || exit 2
  seed=$base/imports/$digest
  (cd "$seed"; echo "$digest  SHA256SUMS" | sha256sum -c -; sha256sum -c --quiet SHA256SUMS)
  if [[ -e runtime/ready && ! -e runtime/imported-$digest ]]; then echo 'Refusing to overwrite live problem bank' >&2; exit 1; fi
fi
dc build
if [[ ${1:-0} == prepare ]]; then dc pull db cache mq; exit 0; fi
if [[ -e runtime/ready ]]; then
  mkdir -p "$base/backups"
  tar -C "$base/data" -czf "$base/backups/$(basename "$release")-images.tar.gz" uploads feedback
  container_exec db pg_dump -U eduoj -Fc eduoj </dev/null >"$base/backups/${release##*/}.dump"
fi
dc up -d db cache mq judger api
wait_for() {
  for attempt in {1..90}; do if "$@" >/dev/null 2>&1; then return; fi; sleep 3; done
  dc ps; echo 'Service readiness timeout' >&2; exit 1
}
api_health() { container_exec api wget -qO- http://127.0.0.1:8081/actuator/health </dev/null; }
wait_for api_health
wait_for container_exec judger sh -c 'curl -fsS -H "Authorization: Bearer $JUDGER_AUTH_TOKEN" http://127.0.0.1:5090/api/health' </dev/null
container_exec judger sh -c 'curl -fsS --max-time 35 -H "Authorization: Bearer $JUDGER_AUTH_TOKEN" -H "Content-Type: application/json" --data-binary @- http://127.0.0.1:5090/api/run' <judge-smoke.json |
  awk '/^event: *final/ {final=1; next} final && /^data:/ {ok=($0 ~ /^data: *[{]"verdict": *"AC"/); final=0} END {exit !ok}' || { echo 'Judger smoke failed'; exit 1; }
echo 'Judger smoke AC'
if [[ ! -e runtime/ready ]]; then
  [[ $(sql </dev/null -c 'select count(*) from users') == 4 ]] || exit 1
  hash=$(container_exec api java AdminHash <runtime/super.initial)
  [[ $hash == '$argon2id$'* ]] || exit 1
  sql <<SQL
UPDATE users SET status=CASE WHEN id=1 THEN 'active' ELSE 'disabled' END,
  password_hash=CASE WHEN id=1 THEN '$hash' ELSE 'disabled' END WHERE id BETWEEN 1 AND 4;
SQL
  if [[ -n ${seed:-} && ! -f runtime/imported-$digest ]]; then
    [[ $(sql </dev/null -c 'select count(*) from problems') == 0 ]] || exit 1
    rsync -a --chown=10001:10001 "$seed/testcase/" runtime/testcase/
    (cd runtime; grep '  testcase/' "$seed/SHA256SUMS" | sha256sum -c --quiet -)
    sql <"$seed/bank.sql"
    touch "runtime/imported-$digest"
  fi
  touch runtime/ready
fi
sql </dev/null -c 'select count(*),count(testcase_id) from problems; select count(*),sum(case_count) from problem_testcase;'
publish_web
wait_for curl -fsS http://127.0.0.1:18190/new/api/system/public
ln -sfn "$release" "$base/current"
if [[ ${1:-0} == 1 ]]; then bash edge.sh; fi
dc ps
