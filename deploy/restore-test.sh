#!/usr/bin/env bash
set -euo pipefail
FILE=${1:?usage: restore-test.sh <dump>}
NAME=cc-ai-restore-test
docker rm -f -v "$NAME" >/dev/null 2>&1 || true
docker run -d --name "$NAME" -e POSTGRES_USER=practice -e POSTGRES_PASSWORD=restore_only -e POSTGRES_DB=practice postgres:16-alpine >/dev/null
trap 'docker rm -f -v "$NAME" >/dev/null' EXIT
ready=0
for i in $(seq 1 30); do docker exec "$NAME" pg_isready -U practice -d practice >/dev/null 2>&1 && { ready=1; break; }; sleep 1; done
[ "$ready" = 1 ] || { echo "restore test: PostgreSQL did not become ready" >&2; exit 1; }
ready=0
for i in $(seq 1 30); do
  sleep 1
  docker exec "$NAME" psql -U practice -d practice -Atc 'select 1' >/dev/null 2>&1 && { ready=1; break; }
done
[ "$ready" = 1 ] || { echo "restore test: PostgreSQL did not accept queries" >&2; exit 1; }
docker exec -i "$NAME" pg_restore -U practice -d practice --no-owner --exit-on-error < "$FILE"
docker exec "$NAME" psql -U practice -d practice -At -c \
  "select 'users', count(*) from users union all select 'practice_submissions', count(*) from practice_submissions union all select 'sessions', count(*) from sessions;"
echo "restore ok"
