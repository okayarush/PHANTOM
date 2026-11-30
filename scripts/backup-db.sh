#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKUP_DIR="${PHANTOM_BACKUP_DIR:-$ROOT_DIR/backups}"
DB_URL="${ADMIN_DATABASE_URL:-${DATABASE_URL:-}}"
S3_BUCKET="${PHANTOM_BACKUP_S3_BUCKET:-}"
AWS_REGION="${AWS_REGION:-ap-south-1}"

if [[ -z "$DB_URL" ]]; then
  echo "Error: ADMIN_DATABASE_URL or DATABASE_URL must be set." >&2
  exit 1
fi

mkdir -p "$BACKUP_DIR"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="$BACKUP_DIR/phantom-db-${TIMESTAMP}.sql.gz"

echo "[backup] Dumping database to $OUT_FILE ..."
pg_dump "$DB_URL" --no-owner --no-privileges | gzip -c > "$OUT_FILE"
chmod 600 "$OUT_FILE"

if [[ -n "$S3_BUCKET" ]]; then
  S3_KEY="backups/$(basename "$OUT_FILE")"
  echo "[backup] Uploading to s3://${S3_BUCKET}/${S3_KEY} (SSE-AES256) ..."
  aws s3 cp "$OUT_FILE" "s3://${S3_BUCKET}/${S3_KEY}" \
    --region "$AWS_REGION" \
    --sse AES256
fi

echo "[backup] Done: $OUT_FILE"
