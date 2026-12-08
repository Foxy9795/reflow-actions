#!/usr/bin/env bash
set -euo pipefail
v=$1
d="${GRAFANA_BUILDS:-$PWD}/grafana-$v"
r=$(mktemp -d "$PWD/instance-$v-XXXXXX")
export GF_SERVER_HTTP_ADDR=127.0.0.1 GF_SERVER_HTTP_PORT=31853 GF_AUTH_ANONYMOUS_ENABLED=true GF_AUTH_ANONYMOUS_ORG_ROLE=Admin GF_AUTH_DISABLE_LOGIN_FORM=true
export GF_ANALYTICS_REPORTING_ENABLED=false GF_ANALYTICS_CHECK_FOR_UPDATES=false GF_ANALYTICS_CHECK_FOR_PLUGIN_UPDATES=false GF_PLUGINS_PREINSTALL_DISABLED=true
export GF_PATHS_DATA="$r/data" GF_PATHS_LOGS="$r/logs" GF_PATHS_PLUGINS="$r/plugins"
mkdir -p "$r/plugins"
"$d/bin/grafana" server --homepath "$d" >"$r/grafana.log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true' EXIT
for i in $(seq 1 120); do
 if curl --noproxy '*' -sf http://127.0.0.1:31853/api/health >"$r/health.json"; then break; fi
 if ! kill -0 "$pid" 2>/dev/null; then tail -30 "$r/grafana.log"; exit 1; fi
 sleep 0.2
done
cat "$r/health.json" >&2
curl --noproxy "*" -sv http://127.0.0.1:31853/dashboards -o "$r/dashboard.html" 2>"$r/curl.log"; wc -c "$r/dashboard.html"; tail -12 "$r/curl.log" >&2
if [ "$#" -lt 2 ]; then set -- "$1" grafana-probe.mjs; fi
runner=$2
shift 2
node "$runner" "${BROWSER_BIN:-/tmp/chromium}" http://127.0.0.1:31853/dashboards "$r/chromium" "$@" >"grafana-$v-$runner.json"
