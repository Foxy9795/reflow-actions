#!/usr/bin/env bash
# Run only against disposable localhost-only official Grafana test instances.
set -euo pipefail
: "${GRAFANA_BUILDS:?An absolute directory containing grafana-12.4.0 and grafana-12.4.4 is required}"
repo=$(cd "$(dirname "$0")/.." && pwd)
port=${GRAFANA_PORT:-31857}
for version in 12.4.0 12.4.4; do
  (
    work=$(mktemp -d)
    build="$GRAFANA_BUILDS/grafana-$version"
    mkdir -p "$work/plugins"
    export GF_SERVER_HTTP_ADDR=127.0.0.1 GF_SERVER_HTTP_PORT="$port"
    export GF_AUTH_ANONYMOUS_ENABLED=true GF_AUTH_ANONYMOUS_ORG_ROLE=Admin GF_AUTH_DISABLE_LOGIN_FORM=true
    export GF_ANALYTICS_REPORTING_ENABLED=false GF_ANALYTICS_CHECK_FOR_UPDATES=false
    export GF_ANALYTICS_CHECK_FOR_PLUGIN_UPDATES=false GF_PLUGINS_PREINSTALL_DISABLED=true
    export GF_PATHS_DATA="$work/data" GF_PATHS_LOGS="$work/logs" GF_PATHS_PLUGINS="$work/plugins"
    if curl --noproxy '*' -fs "http://127.0.0.1:$port/api/health" >/dev/null; then
      echo "An instance is already serving on port $port; choose GRAFANA_PORT." >&2
      exit 2
    fi
    "$build/bin/grafana" server --homepath "$build" >"$work/server.log" 2>&1 &
    pid=$!
    trap 'kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; rm -rf "$work"' EXIT
    ready=0
    for _ in $(seq 1 120); do
      if curl --noproxy '*' -fs "http://127.0.0.1:$port/api/health" >/dev/null; then ready=1; break; fi
      if ! kill -0 "$pid" 2>/dev/null; then tail -20 "$work/server.log" >&2; exit 2; fi
      sleep .2
    done
    if [ "$ready" != 1 ]; then echo "Grafana did not become ready" >&2; exit 2; fi
    browser=()
    if [ -n "${BROWSER_BIN:-}" ]; then browser=(--browser "$BROWSER_BIN"); fi
    status=0
    node "$repo/bin/reflow-actions.mjs" check "$repo/examples/grafana.json" \
      --base-url "http://127.0.0.1:$port" "${browser[@]}" --format json \
      --output "$work/result.json" || status=$?
    if [[ "$version:$status" != 12.4.0:1 && "$version:$status" != 12.4.4:0 ]]; then
      test ! -f "$work/result.json" || cat "$work/result.json" >&2
      echo "Unexpected version/exit-code pair: $version/$status" >&2
      exit 1
    fi
    cat "$work/result.json"
  )
done
