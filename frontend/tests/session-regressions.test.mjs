import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
const compiled = await build({ entryPoints: [fileURLToPath(new URL('../src/app/api.ts', import.meta.url))], bundle: true, write: false,
  platform: 'node', format: 'cjs', define: { 'import.meta.env.VITE_API_URL': '""' },
  plugins: [{ name: 'test-axios', setup(builder) {
    builder.onResolve({ filter: /^axios$/ }, () => ({ path: 'axios', namespace: 'fixture' }));
    builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: 'export default globalThis.fixtureAxios;' }));
  } }],
});
function client() {
  const handlers = {};
  const state = { events: [], posts: 0, refresh: async () => { throw Error('not configured'); } };
  const client = { interceptors: { request: { use(handler) { handlers.request = handler; } }, response: { use(_success, error) { handlers.error = error; } } },
    post() { state.posts++; return state.refresh(); }, async request(value) { state.retried = value; return { data: 'retried' }; } };
  const module = { exports: {} };
  runInNewContext(compiled.outputFiles[0].text, { module, exports: module.exports,
    fixtureAxios: { create() { return client; }, isAxiosError(error) { return error?.axios === true; } },
    window: { dispatchEvent(event) { state.events.push(event.type); } }, Event: class { constructor(type) { this.type = type; } },
  });
  state.api = module.exports; state.handlers = handlers;
  state.authorization = () => { let token; handlers.request({ headers: { set(_key, value) { token = value; } } }); return token; };
  return state;
}
const unauthorized = () => ({ axios: true, response: { status: 401 }, config: { url: '/practice/study/overview' } });
test('transient refresh outages retain the current token and do not expire the session', async () => {
  const state = client(); state.api.saveToken('existing-token');
  const outage = { axios: true, response: { status: 503 } }; state.refresh = async () => { throw outage; };
  await assert.rejects(state.handlers.error(unauthorized()), error => error === outage);
  assert.equal(state.authorization(), 'Bearer existing-token'); assert.deepEqual(state.events, []);
});
test('a rejected refresh credential expires the session and clears the bearer token', async () => {
  const state = client(); state.api.saveToken('expired-token'); state.refresh = async () => { throw { axios: true, response: { status: 401 } }; };
  await assert.rejects(state.handlers.error(unauthorized()), /Your session expired/);
  assert.equal(state.authorization(), undefined); assert.deepEqual(state.events, ['practice-session-expired']);
});
test('a successful refresh retries the original request once with the new token', async () => {
  const state = client(); state.api.saveToken('expired-token');
  state.refresh = async () => ({ data: { accessToken: 'replacement', user: { id: 'learner' } } });
  const config = { url: '/practice/study/overview', headers: { set() {} } };
  const result = await state.handlers.error({ axios: true, response: { status: 401 }, config });
  assert.deepEqual(result, { data: 'retried' });
  assert.equal(config.refreshed, true);
  assert.equal(state.retried, config);
  assert.equal(state.authorization(), 'Bearer replacement');
  config.refreshed = true;
  state.posts = 0;
  await assert.rejects(state.handlers.error({ axios: true, response: { status: 401 }, config }), error => error.config === config);
  assert.equal(state.posts, 0);
});
test('concurrent refreshes share one request and publish the replacement token', async () => {
  const state = client(); let finish; state.refresh = () => new Promise(resolve => { finish = resolve; });
  const first = state.api.refreshSession(); const second = state.api.refreshSession();
  assert.equal(state.posts, 1); finish({ data: { accessToken: 'replacement', user: { id: 'learner' } } });
  assert.equal((await first).id, 'learner'); assert.equal((await second).id, 'learner'); assert.equal(state.authorization(), 'Bearer replacement');
});
