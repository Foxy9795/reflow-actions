#!/usr/bin/env bash
set -euo pipefail
python -m http.server --bind 127.0.0.1 --directory fixture 31854 >fixture-server.log 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true' EXIT
for i in $(seq 1 30); do
 curl --noproxy '*' -sf http://127.0.0.1:31854/ >/dev/null && break
 sleep 0.2
done
for x in missing menu fixed; do
 d=$(mktemp -d "$PWD/synthetic-$x-XXXXXX")
 node workflow-runner.mjs "${BROWSER_BIN:-/tmp/chromium}" "http://127.0.0.1:31854/?mode=$x" "$d" contract-portal.json node_modules/axe-core/axe.min.js > "portal-$x.json"
done
