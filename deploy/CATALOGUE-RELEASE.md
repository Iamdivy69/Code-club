# Production catalogue release

Run this procedure from the reviewed release revision. Use its case-free
`integration/catalogue/release-runtime-summary.json` and the matching private
candidate tree and review manifest. The API image deployed on the app server
must contain `scripts/catalogue-publish.mts`. Have the email of an active
`SUPER_ADMIN` ready.

## Generate the allowlist and transfer the release files

Run on the release workstation in Git Bash. The pilot releases all 250 imported
problems in all six languages (owner decision, 3 December 2026). The allowlist
lists, per problem, only the languages whose reference solutions passed the
release check at the problem's reviewed digest, so it comes straight from the
committed release summary. Re-run the release check first if the summary is
older than the candidate tree.

```bash
set -euo pipefail
umask 077
APP_SSH='deployment-user@private-app-server'
RELEASE_DIR=$(mktemp -d .local/catalogue/pilot-release.XXXXXXXX)
CANDIDATE=.local/catalogue/candidate

npx tsx scripts/catalogue-allowlist.mts --out "$RELEASE_DIR/released-catalogue.json"
# Expect 250 problems and 1,488 language pairs; investigate any shortfall before releasing.
jq -e '(.entries | length) == 250 and ([.entries[].languages | length] | add) == 1488' \
  "$RELEASE_DIR/released-catalogue.json" >/dev/null

STAGE=$(ssh "$APP_SSH" 'umask 077; mktemp -d /var/tmp/codeclub-catalogue.XXXXXXXX')
tar -C "$CANDIDATE" -cf - problems reviewed.json | \
  ssh "$APP_SSH" "umask 077; tar --no-same-permissions --no-same-owner -xf - -C '$STAGE'"
scp "$RELEASE_DIR/released-catalogue.json" "$APP_SSH:$STAGE/released-catalogue.json"
ssh "$APP_SSH" "chmod 600 '$STAGE/released-catalogue.json'"
printf 'Server staging directory %s\n' "$STAGE"
```

Keep `problems` and `reviewed.json` on the workstation, in the owner-only
staging directories, and on the private app server. Transfer them over SSH.
Keep them out of Git, public buckets, logs, and build contexts.

## Back up, compare, import, and publish

Run on the Linux app server from `/opt/codeclub`. Set `STAGE` to the printed
server directory and `ADMIN_EMAIL` to the release actor. Take a fresh backup
and record the reported dump path. The database target below comes from
`compose.prod.yml`. Use the actual hostname, port, and database name if the
production deployment overrides that configuration.

```bash
set -euo pipefail
umask 077
cd /opt/codeclub
STAGE='/var/tmp/codeclub-catalogue.REPLACE_ME'
ADMIN_EMAIL='super-admin@institution.example'
TARGET=postgres:5432/practice
compose() { docker compose -f compose.yml -f compose.prod.yml "$@"; }

sudo bash -c 'set -a; . /etc/codeclub/ops.env; set +a; bash ./deploy/backup.sh'
IN_API=$(compose exec -T api sh -c 'umask 077; mktemp -d /tmp/codeclub-catalogue.XXXXXXXX')
tar -C "$STAGE" -cf - problems reviewed.json | \
  compose exec -T api sh -c 'umask 077; tar --no-same-permissions --no-same-owner -xf - -C "$1"' sh "$IN_API"

import_catalogue() {
  compose exec -T -w /app api npm run catalogue:import -- \
    --source "$IN_API/problems" --manifest "$IN_API/reviewed.json" "$@"
}
publish_catalogue() {
  compose exec -T -w /app api ./node_modules/.bin/tsx scripts/catalogue-publish.mts \
    --source=code-club --admin-email="$ADMIN_EMAIL" "$@"
}
import_catalogue --compare
```

Review every classification. The `new`, `unchanged`, and explicitly approved
`updated` counts must add up to 250. Resolve all invalid, unsupported, and
conflicting entries before applying. Keep the output in the owner-only session.

```bash
import_catalogue --apply
import_catalogue --compare
publish_catalogue
```

Confirm that the second comparison reports 250 unchanged entries. The publisher
preview must show `imported: 250` and `contestOnly: 0`. Review the pending count
and confirm the database target before publishing.

```bash
publish_catalogue --apply --confirm-target="$TARGET"
publish_catalogue
```

Confirm `alreadyPublished: 250` and `pending: 0`. The Admin Audit view records
one **Problem published** event per transition under `ADMIN_EMAIL`. A repeat
publication creates zero events if the state is already current.

## Install the allowlist and verify

Make a private copy of the current file for rollback. The bind-mounted file
must be readable by the API's `node` user. Write the verified file to that
path, then restart only `api` to load the new digest-bound allowlist.

```bash
test -f deploy/released-catalogue.json
cp deploy/released-catalogue.json "$STAGE/previous-allowlist.json"
cat "$STAGE/released-catalogue.json" > deploy/released-catalogue.json
compose restart api

curl -fsS "https://<pilot-host>/api/practice/health" | \
  jq -e '.database == "ready" and .judge0 == "configured" and .coordination == "redis-ready"'
jq '{releasedImports: (.entries | length), languagePairs: ([.entries[].languages | length] | add)}' \
  deploy/released-catalogue.json
```

Retry health while the API starts. In a signed-in learner session, inspect the
`/api/practice/problems` response in the browser's Network panel. The launch
catalogue should contain 267 problems, all executable: 17 originals and 250
released imports, none `executionPending`. A released import lists all six
languages. Open an original and a few imports (one class-style, one with trees
or linked lists) in the solver and verify Run and Submit. Leave the auth headers and cookies
out of the release record. Record the catalogue and allowlist counts, the backup
path, and the release revision.

If verification fails, restore the previous allowlist from `STAGE` and restart
only `api`. If the import itself needs rollback, use the fresh backup and the
database restoration procedure with the owner, accounting for writes made
since that backup.

After release verification, remove the `problems` directory and `reviewed.json`
from both staging directories. Retain the previous allowlist privately with
the release record.
