#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 <path-to-backup.sql.gz|path-to-backup.sql|s3://bucket/key.sql.gz>" >&2
  exit 1
fi

SOURCE="$1"
DB_URL="${ADMIN_DATABASE_URL:-${DATABASE_URL:-}}"
AWS_REGION="${AWS_REGION:-ap-south-1}"

if [[ -z "$DB_URL" ]]; then
  echo "Error: ADMIN_DATABASE_URL or DATABASE_URL must be set." >&2
  exit 1
fi

TMP_FILE=""
cleanup() {
  if [[ -n "$TMP_FILE" && -f "$TMP_FILE" ]]; then
    rm -f "$TMP_FILE"
  fi
}
trap cleanup EXIT

LOCAL_FILE="$SOURCE"
if [[ "$SOURCE" == s3://* ]]; then
  TMP_FILE="$(mktemp /tmp/phantom-restore-XXXXXX.sql.gz)"
  echo "[restore] Downloading $SOURCE ..."
  aws s3 cp "$SOURCE" "$TMP_FILE" --region "$AWS_REGION"
  LOCAL_FILE="$TMP_FILE"
fi

if [[ ! -f "$LOCAL_FILE" ]]; then
  echo "Error: Backup file not found: $LOCAL_FILE" >&2
  exit 1
fi

echo "[restore] Restoring from $LOCAL_FILE ..."
if [[ "$LOCAL_FILE" == *.gz ]]; then
  gunzip -c "$LOCAL_FILE" | psql "$DB_URL" -v ON_ERROR_STOP=1
else
  psql "$DB_URL" -v ON_ERROR_STOP=1 -f "$LOCAL_FILE"
fi

echo "[restore] Restore completed successfully."
