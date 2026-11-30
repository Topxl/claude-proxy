#!/usr/bin/env bash
# Relance douce du gateway : avec marqueur, un client qui raccroche laisse le fils vivre
# et le rejeu recoit tout le texte une fois ; sans marqueur, le fils est tue.
set -uo pipefail
ICI="$(cd "$(dirname "$0")" && pwd)"
D=/tmp/proxytest-orphelin; rm -rf "$D"; mkdir -p "$D"
HOME=$D PORT=8981 CLAUDE_BIN="$ICI/faux-claude-orphelin" FAUX_DIR=$D RELANCE_MARQUEUR=$D/marqueur GATEWAY_ETAT=$D/gateway_state.json \
  node "$ICI/../server.js" > $D/log 2>&1 &
PID=$!
trap 'kill $PID 2>/dev/null; [ -n "${GARDER:-}" ] || rm -rf "${D:?}"' EXIT
sleep 2
node "$ICI/orphelin.mjs" "$D"
