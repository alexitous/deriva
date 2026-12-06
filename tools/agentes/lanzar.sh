#!/usr/bin/env bash
# Lanza un agente de Claude Code para una tarea, en su propia rama y directorio.
# Uso: tools/agentes/lanzar.sh <id-tarea> <modelo> [turnos-max]
#   tools/agentes/lanzar.sh H0.1 sonnet
set -u
ID="$1"; MODELO="$2"; TURNOS="${3:-300}"
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
BASE="${REPO}-wt"
WT="$BASE/$ID"
LOGS="$BASE/logs"
mkdir -p "$LOGS"

if [ ! -f "$REPO/docs/tareas/$ID.md" ]; then
  echo "No existe docs/tareas/$ID.md" >&2; exit 2
fi
if [ ! -d "$WT" ]; then
  git -C "$REPO" worktree add -q -b "tarea/$ID" "$WT" main || exit 3
fi

RUTAS="/root/.hermes/tools/node-26.12.1-linux-x64/bin:/root/.hermes/tools/npm-12.2.2-linux-x64/bin"
AJUSTES="{\"env\":{\"PATH\":\"$PATH:$RUTAS\"}}"
ENCARGO="Eres el agente de la tarea $ID del proyecto DERIVA. Lee CLAUDE.md y docs/tareas/$ID.md y ejecuta la tarea completa de principio a fin, sin preguntar. Trabajas en la rama tarea/$ID dentro de este directorio; no salgas de él. Termina con un commit y con el informe final que pide CLAUDE.md."

cd "$WT" || exit 4
echo "[$(date '+%F %T')] inicio $ID modelo=$MODELO" >> "$LOGS/$ID.log"
claude -p "$ENCARGO" \
  --model "$MODELO" \
  --permission-mode auto \
  --settings "$AJUSTES" \
  --max-turns "$TURNOS" \
  --output-format json > "$LOGS/$ID.json" 2>> "$LOGS/$ID.log"
COD=$?
echo "[$(date '+%F %T')] fin $ID codigo=$COD" >> "$LOGS/$ID.log"

python3 - "$LOGS/$ID.json" "$ID" <<'PY'
import json, sys
ruta, tarea = sys.argv[1], sys.argv[2]
try:
    d = json.load(open(ruta))
except Exception as e:
    print(f"{tarea}: salida ilegible ({e})"); sys.exit(1)
print(f"=== {tarea}: {d.get('subtype')} · turnos {d.get('num_turns')} · "
      f"{round(d.get('duration_ms', 0) / 60000)} min · modelos {list(d.get('modelUsage', {}))}")
print(d.get('result') or '(sin informe)')
PY
git -C "$WT" status --short | head -20
git -C "$WT" log --oneline main..HEAD | head -20
exit $COD
