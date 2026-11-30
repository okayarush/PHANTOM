#!/usr/bin/env bash
set -euo pipefail

APP_PASSWORD="${PHANTOM_APP_DB_PASSWORD:-phantom_local_dev_only_pw}"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-EOSQL
DO \$\$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'phantom_app') THEN
    CREATE ROLE phantom_app
      WITH LOGIN
      NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE
      NOBYPASSRLS
      PASSWORD '${APP_PASSWORD}';
  END IF;
END
\$\$;
EOSQL
