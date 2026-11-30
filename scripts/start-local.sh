#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

API_PORT="${API_PORT:-4000}"
WEB_PORT="${WEB_PORT:-5173}"

port_in_use() {
  lsof -iTCP:"$1" -sTCP:LISTEN -t >/dev/null 2>&1
}

# Find free ports if defaults are already taken
while port_in_use "$API_PORT"; do
  API_PORT=$((API_PORT + 1))
done
while port_in_use "$WEB_PORT"; do
  WEB_PORT=$((WEB_PORT + 1))
done

API_PID=""
WEB_PID=""

cleanup() {
  echo ""
  echo "[PHANTOM] Shutting down local servers..."
  if [[ -n "$WEB_PID" ]] && kill -0 "$WEB_PID" 2>/dev/null; then
    kill "$WEB_PID" 2>/dev/null || true
  fi
  if [[ -n "$API_PID" ]] && kill -0 "$API_PID" 2>/dev/null; then
    kill "$API_PID" 2>/dev/null || true
  fi
  wait 2>/dev/null || true
}
trap cleanup EXIT INT TERM

if [[ ! -d "$ROOT_DIR/node_modules" ]]; then
  echo "[PHANTOM] Installing root workspace dependencies..."
  npm install
fi

if [[ ! -d "$ROOT_DIR/apps/web/node_modules" ]]; then
  echo "[PHANTOM] Installing frontend dependencies..."
  npm install --workspaces=false --prefix "$ROOT_DIR/apps/web"
fi

echo "[PHANTOM] Starting demo API server on http://127.0.0.1:${API_PORT} ..."
PORT="$API_PORT" npx tsx "$ROOT_DIR/scripts/dev-demo-server.ts" &
API_PID=$!

# Wait for API /health
for _ in $(seq 1 40); do
  if curl -fsS "http://127.0.0.1:${API_PORT}/health" >/dev/null 2>&1; then
    break
  fi
  if ! kill -0 "$API_PID" 2>/dev/null; then
    echo "[PHANTOM] API server exited unexpectedly."
    exit 1
  fi
  sleep 0.25
done

echo "[PHANTOM] Starting Vite frontend on http://127.0.0.1:${WEB_PORT} ..."
PHANTOM_API_URL="http://127.0.0.1:${API_PORT}" \
  npm --prefix "$ROOT_DIR/apps/web" run dev -- --host 127.0.0.1 --port "$WEB_PORT" --bypass-lock &
WEB_PID=$!

for _ in $(seq 1 40); do
  if curl -fsS "http://127.0.0.1:${WEB_PORT}" >/dev/null 2>&1; then
    break
  fi
  sleep 0.25
done

if command -v open >/dev/null 2>&1; then
  open "http://127.0.0.1:${WEB_PORT}" >/dev/null 2>&1 || true
fi

echo ""
echo "=========================================================="
echo "  PHANTOM Local Demo Ready"
echo "  Frontend: http://127.0.0.1:${WEB_PORT}"
echo "  API:      http://127.0.0.1:${API_PORT}"
echo "  Press Ctrl+C to stop both servers."
echo "=========================================================="
echo ""

wait
