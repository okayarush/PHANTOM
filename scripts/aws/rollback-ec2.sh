#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

TARGET_REF="${1:-HEAD~1}"
COMPOSE_FILE="docker-compose.prod.yml"

echo "[rollback] Rolling back repository to ${TARGET_REF} ..."
git fetch --all --tags || true
git checkout "$TARGET_REF"

echo "[rollback] Rebuilding and restarting containers ..."
docker compose -f "$COMPOSE_FILE" build
docker compose -f "$COMPOSE_FILE" up -d

echo "[rollback] Verifying /health and /ready ..."
for i in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:80/health" >/dev/null 2>&1 && \
     curl -fsS "http://127.0.0.1:80/ready" >/dev/null 2>&1; then
    echo "[rollback] Rollback healthy at ${TARGET_REF}."
    exit 0
  fi
  if [[ "$i" -eq 30 ]]; then
    echo "Error: Service failed health/readiness check after rollback." >&2
    exit 1
  fi
  sleep 2
done
