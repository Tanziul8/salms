#!/usr/bin/env bash
# Restore a backup made by backup.sh. THIS REPLACES the current database and files.
# Usage:  ./scripts/restore.sh backups/salms-YYYYmmdd-HHMM.tar.gz
set -euo pipefail
cd "$(dirname "$0")/.."
source .env
FILE=${1:?give the backup file}
read -r -p "This will overwrite the current database and uploaded files. Type RESTORE to continue: " ok
[ "$ok" = "RESTORE" ] || { echo "Cancelled."; exit 1; }
DIR=$(mktemp -d)
tar -C "$DIR" -xzf "$FILE"
docker compose exec -T db pg_restore -U "${POSTGRES_USER:-salms}" -d "${POSTGRES_DB:-salms}" --clean --if-exists < "$DIR/database.dump"
docker compose exec -T backend sh -c 'rm -rf /data/private_media/* && tar -C /data -xf -' < "$DIR/private_media.tar"
rm -rf "$DIR"
echo "Restore complete."
