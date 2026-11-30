#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MIGRATIONS_DIR="$ROOT_DIR/migrations"
DB_URL="${ADMIN_DATABASE_URL:-${DATABASE_URL:-}}"

if [[ -z "$DB_URL" ]]; then
  echo "Error: ADMIN_DATABASE_URL or DATABASE_URL must be set." >&2
  exit 1
fi

MIGRATION_FILES=(
  "0001_initial_schema.sql"
  "0002_phase_i_j_intelligence_defence.sql"
  "0003_worker_runtime.sql"
  "0004_session_rls_lookup.sql"
)

for file in "${MIGRATION_FILES[@]}"; do
  full_path="$MIGRATIONS_DIR/$file"
  if [[ ! -f "$full_path" ]]; then
    echo "[migrate] Skipping missing migration: $file"
    continue
  fi
  echo "[migrate] Applying $file ..."
  psql "$DB_URL" -v ON_ERROR_STOP=1 -f "$full_path"
done

echo "[migrate] Granting least-privilege permissions to phantom_app ..."
psql "$DB_URL" -v ON_ERROR_STOP=1 <<'EOSQL'
DO $$
DECLARE
  fn_sig text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'phantom_app') THEN
    GRANT USAGE ON SCHEMA public TO phantom_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO phantom_app;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO phantom_app;

    ALTER DEFAULT PRIVILEGES IN SCHEMA public
      GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO phantom_app;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public
      GRANT USAGE, SELECT ON SEQUENCES TO phantom_app;

    FOR fn_sig IN
      SELECT p.oid::regprocedure::text
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND p.proname LIKE 'phantom\_%session%' ESCAPE '\'
    LOOP
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO phantom_app', fn_sig);
    END LOOP;
  END IF;
END
$$;
EOSQL

echo "[migrate] Completed successfully."
