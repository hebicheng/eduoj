#!/usr/bin/env bash
# Only the existing oj host uses this layout. Never replace an unknown configuration.
set -euo pipefail
site=/etc/nginx/conf.d/http-servers/main-server.conf
snippet=/etc/nginx/eduoj-new.locations
include="    include $snippet;"
nginx -t
old=$(curl -kfsS --max-time 10 https://127.0.0.1:14430/api/version)
[[ -n $old && -f $site && ! -L $site ]] || exit 1
check() {
  [[ $(curl -kfsS --max-time 10 https://127.0.0.1:14430/api/version) == "$old" ]] &&
  curl -kfsS --max-time 10 https://127.0.0.1:443/new/problems | grep -q '/new/assets/' &&
  curl -kfsS --max-time 10 https://127.0.0.1:443/new/api/system/public | grep -q 'siteName'
}
if grep -Fxq "$include" "$site"; then cmp edge.conf "$snippet"; check; exit; fi
[[ ! -e $snippet && $(grep -Ec '^server *[{]' "$site") == 1 ]] || exit 1
if grep -q '/new' "$site"; then echo 'Route already exists' >&2; exit 1; fi
grep -Eq 'listen +14430 +ssl' "$site"
backup=$site.ojnew-$(date +%s).bak
cp -p "$site" "$backup"
rollback() {
  cp -p "$backup" "$site"
  rm -f "$snippet"
  nginx -t && nginx -s reload
}
trap rollback ERR
install -m 644 edge.conf "$snippet"
sed -i "/^server *[{]/a\\$include" "$site"
nginx -t
nginx -s reload
for i in {1..10}; do if check; then trap - ERR; exit 0; fi; sleep 1; done
rollback
exit 1
