#!/usr/bin/env bash
# Run locally. Default deploys the current source, including uncommitted code.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
host=${OJ_HOST:-oj}
ref= seed= stage=0 edge=0 update=0 export_bank=0 web_only=0
while (($#)); do
  case $1 in
    --help|-h)
      cat <<'HELP'
Run from the local repository with SSH access to oj.
  scripts/deploy-new.sh                       Build current source (including worktree changes)
  scripts/deploy-new.sh --update              Fetch and deploy origin/main without checkout
  scripts/deploy-new.sh --ref COMMIT          Build the selected local Git revision
  scripts/deploy-new.sh --web-only --ref HEAD Build and replace only the existing /new/ web service
  scripts/deploy-new.sh --from-ss --edge      Initial deployment with a read-only bank export
  scripts/deploy-new.sh --seed DIR --edge     Initial deployment with a previously verified export
  --stage uploads and verifies only. --edge installs the /new/ host route after smoke tests.
Git revisions must include deploy/new, scripts/deploy-new.sh, .dockerignore and the base path changes.
The target keeps state in ~/oj-new/runtime. No data imports occur during routine updates.
HELP
      exit 0 ;;
    --update) update=1; shift ;;
    --from-ss) export_bank=1; shift ;;
    --ref) ref=$2; shift 2 ;;
    --seed) seed=$2; shift 2 ;;
    --stage) stage=1; shift ;;
    --web-only) web_only=1; shift ;;
    --edge) edge=1; shift ;;
    *) echo 'See scripts/deploy-new.sh --help' >&2; exit 2 ;;
  esac
done
if ((web_only)); then
  [[ -z $seed && $export_bank == 0 && $edge == 0 ]] || { echo '--web-only cannot import data or change edge routes' >&2; exit 2; }
fi
[[ $host =~ ^[a-zA-Z0-9_][a-zA-Z0-9@._-]*$ ]] || exit 2
if ((update)); then
  [[ -z $ref && -z $seed && $export_bank == 0 ]] || exit 2
  git --no-pager fetch --no-tags origin refs/heads/main
  ref=$(git --no-pager rev-parse --verify 'FETCH_HEAD^{commit}')
fi
if ((export_bank)); then
  [[ -z $seed ]] || exit 2
  seed=backups/ss-bank-$(date -u +%Y%m%dT%H%M%SZ)
  python3 deploy/new/export-bank.py "$seed"
  bash deploy/new/test-import.sh "$seed"
fi
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
mkdir "$work/src"
paths=(.dockerignore deploy/new scripts/deploy-new.sh server/pom.xml 'server/*/pom.xml' 'server/*/src/main/*' web/package.json web/package-lock.json web/index.html web/tsconfig.app.json web/tsconfig.json web/vite.config.ts web/.env.production web/public web/src judger)
rev=$(git --no-pager rev-parse --verify "${ref:-HEAD}^{commit}")
if [[ -n $ref ]]; then
  git --no-pager archive "$rev" -- .dockerignore deploy/new scripts/deploy-new.sh server web judger | tar -xf - -C "$work/src"
else
  git --no-pager ls-files -co --exclude-standard -z -- "${paths[@]}" |
    while IFS= read -r -d '' file; do
      if [[ -f $file && ! -L $file ]]; then printf '%s\0' "$file"; fi
    done | rsync -a --from0 --files-from=- ./ "$work/src/"
fi
# Keep local development credentials out of release archives and Docker build layers.
python3 - "$work/src" <<'PY'
import os,re,sys,shutil
from pathlib import Path
root=Path(sys.argv[1])
for d in root.glob('server/*/src/test'):
    shutil.rmtree(d)
config=root/'server/eduoj-app/src/main/resources/application.yml'
names='SPRING_DATASOURCE_PASSWORD|SPRING_RABBITMQ_PASSWORD|EDUOJ_JUDGER_TOKEN|EDUOJ_JWT_SECRET|EDUOJ_AUDIT_IP_HASH_SECRET|COS_SECRET_ID|COS_SECRET_KEY'
config.write_text(re.sub(r'\$\{('+names+r'):[^}]*\}',r'${\1}',config.read_text()))
# Scope registry and Go proxy settings to the source copy used by this release.
mirror=os.environ.get('OJ_REGISTRY','docker.m.daocloud.io/library').strip('/')
if mirror and not re.fullmatch('[a-z0-9./:-]+',mirror): sys.exit('Invalid registry')
if mirror:
    for name in ('deploy/new/api.Dockerfile','deploy/new/web.Dockerfile','judger/Dockerfile','deploy/new/compose.yml'):
        path=root/name
        content=re.sub(r'(?m)^(FROM |    image: )',lambda m: m[1]+mirror+'/', path.read_text())
        if name=='judger/Dockerfile':
            content=content.replace('RUN CGO_ENABLED=0', 'RUN GOPROXY=https://goproxy.cn,direct CGO_ENABLED=0')
        path.write_text(content)
for p in ('deploy/new/remote.sh','web/src/shared/ui/AppLink.tsx','server/eduoj-app/pom.xml','judger/Dockerfile'):
    if not (root/p).is_file(): sys.exit('Incomplete release: '+p)
PY
if ((web_only)); then
  grep -q 'publish_web()' "$work/src/deploy/new/remote.sh" || { echo 'Revision does not support --web-only' >&2; exit 2; }
  edge=web
fi
release=$(date -u +%Y%m%dT%H%M%SZ)-${rev:0:12}-$$
remote=oj-new/releases/$release
printf '%s %s\n' "$rev" "${ref:-worktree}" >"$work/src/REVISION"
ssh "$host" "umask 077; mkdir -p oj-new/releases oj-new/imports && mkdir $remote"
rsync -az --no-owner --no-group "$work/src/" "$host:$remote/"
if [[ -n $seed ]]; then
  [[ -s $seed/SHA256SUMS && -s $seed/bank.sql && -d $seed/testcase ]] || exit 2
  digest=$(shasum -a 256 "$seed/SHA256SUMS" | cut -d' ' -f1)
  ssh "$host" "umask 077; mkdir -p oj-new/imports/$digest"
  rsync -az --partial --no-owner --no-group "$seed/" "$host:oj-new/imports/$digest/"
  ssh "$host" "set -e; cd oj-new/imports/$digest; echo '$digest  SHA256SUMS' | sha256sum -c -; sha256sum -c --quiet SHA256SUMS; echo $digest > ../../releases/$release/SEED"
fi
cmd="cd $remote && sudo bash deploy/new/remote.sh $edge"
if ((stage)); then
  printf 'Staged. Activate with: ssh -t %s \x27%s\x27\n' "$host" "$cmd"
else
  ssh -t "$host" "$cmd"
fi
