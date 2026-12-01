# Load test

**Staging only. Never run this against production.** The seed creates 300 accounts and the
scenario logs in as all of them and submits code continuously; that is abuse traffic.

## 1. Seed the accounts (once per staging database)

Run inside the staging api container, or locally with `DATABASE_URL` pointing at staging:

```bash
docker compose -f compose.yml -f compose.prod.yml exec \
  -e LOAD_SEED_CONFIRM=staging -e LOAD_ACCOUNTS=300 -e LOAD_PASSWORD='<load-test-only>' \
  api node dist/seed-load-accounts.js
```

It prints `{ requested, created, skipped }`. It refuses to run unless `LOAD_SEED_CONFIRM=staging`
and `NODE_ENV` is not `production`. Emails are `load-001@load.test` ... `load-NNN@load.test`;
a second run creates nothing.

## 2. Run the scenario

```bash
k6 run \
  -e BASE_URL=https://staging.example.com \
  -e ACCOUNTS=300 \
  -e SLUG=count-above \
  -e LANGUAGE=python \
  -e CODE_FILE=./accepted.py \
  -e LOAD_PASSWORD='<load-test-only>' \
  loadtest/contest.js
```

`SLUG` must be an original problem with execution enabled (an imported problem needs a
released catalogue entry). `CODE_FILE` is a solution that the problem accepts.

Pass criteria: both `http_req_duration` thresholds and `checks rate>0.99` are green, the API
returns no 5xx, and the judge queue drains within two minutes after the run (V05).
