#!/usr/bin/env bash
set -uo pipefail
: "${CODECLUB_DOMAIN:?}" "${HEALTH_PING_URL:?}"
body=$(curl -fsS -m 10 "https://$CODECLUB_DOMAIN/api/practice/health") || { curl -fsS -m 10 "$HEALTH_PING_URL/fail" -d "health endpoint down" >/dev/null; exit 1; }
echo "$body" | grep -q '"database":"ready"' || { curl -fsS -m 10 "$HEALTH_PING_URL/fail" -d "db: $body" >/dev/null; exit 1; }
echo "$body" | grep -q '"coordination":"redis-ready"' || { curl -fsS -m 10 "$HEALTH_PING_URL/fail" -d "redis: $body" >/dev/null; exit 1; }
used=$(df --output=pcent / | tail -1 | tr -dc '0-9')
[ -n "$used" ] || { curl -fsS -m 10 "$HEALTH_PING_URL/fail" -d "disk check unusable" >/dev/null; exit 1; }
[ "$used" -lt 80 ] || { curl -fsS -m 10 "$HEALTH_PING_URL/fail" -d "disk ${used}%" >/dev/null; exit 1; }
curl -fsS -m 10 "$HEALTH_PING_URL" >/dev/null
