#!/usr/bin/env bash
# NFR-07: back up the database and uploaded files.
# Usage (Docker):  ./scripts/backup.sh            -> backups/salms-YYYYmmdd-HHMM.tar.gz
set -euo pipefail
cd "$(dirname "$0")/.."
source .env
STAMP=$(date +%Y%m%d-%H%M)
DIR=backups/tmp-$STAMP
mkdir -p "$DIR"
docker compose exec -T db pg_dump -U "${POSTGRES_USER:-salms}" -Fc "${POSTGRES_DB:-salms}" > "$DIR/database.dump"
docker compose exec -T backend tar -C /data -cf - private_media > "$DIR/private_media.tar"
tar -C "$DIR" -czf "backups/salms-$STAMP.tar.gz" .
rm -rf "$DIR"
echo "Backup written: backups/salms-$STAMP.tar.gz"
# Keep the last 14 backups
ls -1t backups/salms-*.tar.gz | tail -n +15 | xargs -r rm --
