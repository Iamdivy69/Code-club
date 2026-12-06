# Deployment operations

These scripts run on the Linux app VM in `/opt/codeclub`, next to `compose.yml` and
`compose.prod.yml`. They are not run by the app container.

## Environment for cron

Cron starts with an empty environment, so the URLs and remote names live in a root-owned file:

```bash
sudo install -m 600 -o root -g root /dev/null /etc/codeclub/ops.env
sudoedit /etc/codeclub/ops.env     # BACKUP_REMOTE=..., BACKUP_PING_URL=..., CODECLUB_DOMAIN=..., HEALTH_PING_URL=...
```

Each cron command loads it first with `set -a; . /etc/codeclub/ops.env; set +a;`.

## Cron lines

```cron
# Nightly database backup at 02:15 UTC.
15 2 * * * set -a; . /etc/codeclub/ops.env; set +a; bash /opt/codeclub/deploy/backup.sh >> /var/log/codeclub-backup.log 2>&1

# Dead-man health switch every five minutes.
*/5 * * * * set -a; . /etc/codeclub/ops.env; set +a; bash /opt/codeclub/deploy/health-check.sh >> /var/log/codeclub-health.log 2>&1
```

`health-check.sh` pings `HEALTH_PING_URL` only when the API, database, Redis and disk are
healthy. A missing ping is what raises the alert on healthchecks.io.

## Weekly restore test

Run once a week, from a copy of last night's dump:

```bash
scp backup-host:/var/backups/codeclub/codeclub-<stamp>.dump .
sudo bash /opt/codeclub/deploy/restore-test.sh ./codeclub-<stamp>.dump
```

It restores into a throwaway `cc-ai-restore-test` container, prints row counts for `users`,
`practice_submissions` and `sessions`, and removes the container. Compare the counts with
production before keeping the backup.
