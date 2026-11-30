#!/usr/bin/env bash
# Ancien nom : depuis le 2026-11-30, plus d'attente du calme.
# KillMode=process garde les CLI, le nouveau proxy reprend les tours sur disque.
# Garde le code de sortie : 0 si le proxy repond apres la relance, 1 sinon.
set -uo pipefail
PROXY_SEUL=1 "$HOME/.local/bin/relance-tout"
systemctl --user is-active --quiet claude-proxy.service && curl -sf -m 5 http://127.0.0.1:8000/health >/dev/null
