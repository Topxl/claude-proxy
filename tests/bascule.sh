#!/usr/bin/env bash
# Test : un changement de modele ouvre une session neuve elaguee, puis la
# nouvelle session se reprend normalement. Proxy isole, faux CLI.
set -euo pipefail
ICI="$(cd "$(dirname "$0")" && pwd)"
HOME=/tmp/proxytest-bascule PORT=8978 CLAUDE_BIN="$ICI/faux-claude" \
  node "$ICI/../server.js" > /tmp/proxytest-bascule.log 2>&1 &
PID=$!
trap 'kill $PID 2>/dev/null; rm -rf /tmp/proxytest-bascule' EXIT
sleep 2
node "$ICI/bascule.mjs"
sleep 1
grep "\[sess\]" /tmp/proxytest-bascule.log
B=$(grep -c "motif=changement-modele" /tmp/proxytest-bascule.log || true)
R=$(grep -c "\[sess\] reprise" /tmp/proxytest-bascule.log || true)
[ "$B" = 1 ] || { echo "ECHEC : $B session(s) neuve(s) pour bascule, 1 attendue"; exit 1; }
[ "$R" = 2 ] || { echo "ECHEC : $R reprises, 2 attendues (avant et apres la bascule)"; exit 1; }
echo "OK : bascule = session neuve, $R reprises"
