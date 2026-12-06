#!/usr/bin/env bash
set -euo pipefail
umask 077
cd /opt/codeclub
: "${BACKUP_REMOTE:?rclone remote path, e.g. b2:codeclub-backups}"
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
DIR=/var/backups/codeclub
mkdir -p "$DIR"
# umask only protects new files; tighten dumps left by an earlier run too.
chmod -R go-rwx "$DIR"
FILE="$DIR/codeclub-$STAMP.dump"
TMP="$FILE.partial"
trap 'rm -f "$TMP"' EXIT
# Dump to a temporary path so a failed pg_dump never leaves a truncated backup behind.
docker compose -f compose.yml -f compose.prod.yml exec -T postgres pg_dump -U practice -d practice -Fc > "$TMP"
test "$(stat -c %s "$TMP")" -gt 10000
mv "$TMP" "$FILE"
rclone copy "$FILE" "$BACKUP_REMOTE/"
find "$DIR" -name 'codeclub-*.dump' -mtime +7 -delete
if [ -n "${BACKUP_PING_URL:-}" ]; then curl -fsS -m 10 "$BACKUP_PING_URL" >/dev/null || true; fi
echo "backup ok $FILE"
