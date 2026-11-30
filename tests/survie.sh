#!/usr/bin/env bash
# Relance du PROXY : le CLI survit au SIGTERM, le proxy suivant le reprend ; le bouton d'arret tue toujours.
set -uo pipefail
ICI="$(cd "$(dirname "$0")" && pwd)"
exec node "$ICI/survie.mjs"
