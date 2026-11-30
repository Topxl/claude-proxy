#!/usr/bin/env bash
# SIGTERM pendant un tour en vol : la requete doit finir en 200, puis le process sort.
set -euo pipefail
ICI="$(cd "$(dirname "$0")" && pwd)"
HOME=/tmp/proxytest-drain PORT=8979 CLAUDE_BIN="$ICI/faux-claude-lent" node "$ICI/../server.js" > /tmp/proxytest-drain.log 2>&1 &
PID=$!
trap 'kill $PID 2>/dev/null; rm -rf /tmp/proxytest-drain' EXIT
sleep 2
B='{"model":"claude-opus-5","max_tokens":50,"messages":[{"role":"user","content":"salut drain"}]}'
curl -s -o /tmp/proxytest-drain.out -w '%{http_code}\n' -H 'content-type: application/json' -d "$B" http://127.0.0.1:8979/v1/messages > /tmp/proxytest-drain.code &
C=$!
sleep 1; kill -TERM $PID
sleep 0.5
if curl -s -m 2 http://127.0.0.1:8979/v1/messages -d "$B" >/dev/null 2>&1; then echo "ECHEC : nouvelle connexion acceptee pendant le drain"; exit 1; fi
wait $C
[ "$(cat /tmp/proxytest-drain.code)" = 200 ] || { echo "ECHEC : requete en vol coupee ($(cat /tmp/proxytest-drain.code))"; exit 1; }
for i in $(seq 20); do kill -0 $PID 2>/dev/null || break; sleep 0.5; done
kill -0 $PID 2>/dev/null && { echo "ECHEC : process encore vivant"; exit 1; }
grep -q "drain" /tmp/proxytest-drain.log
echo "OK : requete en vol finie (200) pendant SIGTERM, process sorti"
