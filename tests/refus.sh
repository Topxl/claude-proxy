#!/usr/bin/env bash
# Test : refus du modele. /anthropic (Hermes) = tour arrete, 1 seul lancement. /v1 = texte comme avant.
set -uo pipefail
ICI="$(cd "$(dirname "$0")" && pwd)"; T=/tmp/proxytest-refus; rm -rf "${T:?}"; mkdir -p "$T"
HOME="$T" PORT=8978 CLAUDE_BIN="$ICI/faux-claude-refus" node "$ICI/../server.js" > "$T/log" 2>&1 &
PID=$!; trap 'kill $PID 2>/dev/null; cp "$T/log" /tmp/refus.log; rm -rf "${T:?}"' EXIT; sleep 2
appel() { curl -s -m 20 "http://127.0.0.1:8978$1" -H 'content-type: application/json' \
  -d '{"model":"claude-haiku-5-5","max_tokens":20,"messages":[{"role":"user","content":"salut"}]}'; }
KO=0
R=$(appel /anthropic/v1/messages); [[ "$R" == *REFUS_MODELE* ]] && echo "OK : /anthropic arrete" || { echo "ECHEC /anthropic : $R"; KO=1; }
N=$(grep -c "REFUS_MODELE\|echec" "$T/log"); echo "lignes echec journal : $N"
R=$(appel /v1/messages); [[ "$R" == *"can't help"* && "$R" != *REFUS_MODELE* ]] && echo "OK : /v1 renvoie le texte" || { echo "ECHEC /v1 : $R"; KO=1; }
exit $KO
