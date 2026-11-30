#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

COMPOSE_FILE="docker-compose.prod.yml"

if [[ ! -f .env ]]; then
  echo "Error: .env file not found in ${ROOT_DIR}. Copy .env.example and set production values." >&2
  exit 1
fi

set -a
# shellcheck disable=SC1091
source .env
set +a

echo "[deploy] Building production containers ..."
docker compose -f "$COMPOSE_FILE" build

echo "[deploy] Starting PostgreSQL ..."
docker compose -f "$COMPOSE_FILE" up -d postgres

echo "[deploy] Waiting for PostgreSQL healthcheck ..."
for _ in $(seq 1 30); do
  if docker compose -f "$COMPOSE_FILE" exec -T postgres \
    pg_isready -U "${POSTGRES_USER:-phantom_admin}" -d "${POSTGRES_DB:-phantom}" >/dev/null 2>&1; then
    break
  fi
  sleep 2
done

echo "[deploy] Applying database migrations ..."
for file in \
  migrations/0001_initial_schema.sql \
  migrations/0002_phase_i_j_intelligence_defence.sql \
  migrations/0003_worker_runtime.sql \
  migrations/0004_session_rls_lookup.sql; do
  if [[ -f "$file" ]]; then
    echo "[deploy] Applying $file ..."
    docker compose -f "$COMPOSE_FILE" exec -T postgres \
      psql -U "${POSTGRES_USER:-phantom_admin}" -d "${POSTGRES_DB:-phantom}" -v ON_ERROR_STOP=1 < "$file"
  fi
done

echo "[deploy] Starting api, worker, and web ..."
docker compose -f "$COMPOSE_FILE" up -d

echo "[deploy] Waiting for API readiness (/ready) ..."
for i in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:80/ready" >/dev/null 2>&1; then
    echo "[deploy] /ready succeeded."
    break
  fi
  if [[ "$i" -eq 30 ]]; then
    echo "Error: /ready did not become healthy in time." >&2
    docker compose -f "$COMPOSE_FILE" logs --tail=50 api
    exit 1
  fi
  sleep 2
done

echo "[deploy] Running smoke test ..."
npx tsx scripts/smoke-test.ts "http://127.0.0.1:80"

echo "[deploy] Deployment succeeded."
