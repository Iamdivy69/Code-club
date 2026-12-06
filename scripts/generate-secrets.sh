#!/usr/bin/env bash
set -euo pipefail
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out "$tmp/jwt.key" 2>/dev/null
openssl rsa -in "$tmp/jwt.key" -pubout -out "$tmp/jwt.pub" 2>/dev/null
echo "JWT_PRIVATE_KEY=$(base64 < "$tmp/jwt.key" | tr -d '\n')"
echo "JWT_PUBLIC_KEY=$(base64 < "$tmp/jwt.pub" | tr -d '\n')"
echo "PRACTICE_PROFILE_SIGN_SECRET=$(openssl rand -hex 32)"
echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)"
echo "PRACTICE_STAFF_PASSWORD=$(openssl rand -base64 18)"
