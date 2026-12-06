/**
 * Load-test accounts use one shared password, so the seed must never run against an arbitrary
 * DATABASE_URL copied from production. Only loopback is accepted unless the operator names extra
 * hosts explicitly in LOAD_SEED_HOSTS.
 */
export function loadSeedHost(databaseUrl: string, allowList = process.env.LOAD_SEED_HOSTS) {
  const url = new URL(databaseUrl);
  const allowed = (allowList ?? '127.0.0.1,localhost,[::1]')
    .split(',').map((host) => host.trim().toLowerCase()).filter(Boolean);
  if (!allowed.includes(url.hostname.toLowerCase())) {
    throw new Error('Refusing to seed load accounts on ' + url.hostname +
      '. Add the host to LOAD_SEED_HOSTS only for a disposable staging database.');
  }
  return url;
}
