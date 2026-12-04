import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';

async function compile(relative, plugins = []) {
  const bundle = await build({
    entryPoints: [fileURLToPath(new URL(relative, import.meta.url))], bundle: true,
    write: false, platform: 'node', format: 'cjs', jsx: 'automatic', plugins,
  });
  return (fixture = {}) => {
    const module = { exports: {} };
    runInNewContext(bundle.outputFiles[0].text, { module, exports: module.exports, fixture });
    return module.exports;
  };
}

const { adminPages } = (await compile('../src/features/admin/admin-pages.ts'))();
const { importResultsCsv } = (await compile('../src/features/admin/import-results.ts'))();

test('administration navigation follows the university and platform role boundary', () => {
  const paths = role => Array.from(adminPages(role), page => page[0]);
  assert.deepEqual(paths('ADMIN'), ['analytics', 'users', 'teachers', 'classes', 'imports', 'audit', 'roadmap']);
  assert.deepEqual(paths('SUPER_ADMIN'), [...paths('ADMIN'), 'universities', 'admins']);
  for (const role of ['STUDENT', 'TEACHER', undefined]) assert.deepEqual(paths(role), []);
});

test('import results preserve row order and escape CSV formulas and quoting', () => {
  const csv = importResultsCsv({
    success: [
      { row: 4, email: 'one@example.test', name: ' =SUM(1,2)', temporaryPassword: 'abc123' },
      { row: 2, email: 'two@example.test', name: 'Name, "Quoted"' },
    ],
    failed: [{ row: 3, email: 'bad@example.test', error: 'Invalid domain.' }],
  });
  assert.equal(csv, [
    'row,name,email,status,temporaryPassword,error',
    '"2","Name, ""Quoted""","two@example.test","Created","",""',
    '"3","","bad@example.test","Failed","","Invalid domain."',
    '"4","\' =SUM(1,2)","one@example.test","Created","abc123",""',
    '',
  ].join('\r\n'));
});

const dependencies = {
  react: 'export const createContext = () => ({ Provider: {} }), useContext = () => null, useEffect = () => {}, useState = (initial) => [initial, value => fixture.users.push(value)];',
  'react/jsx-runtime': 'export const jsx = (_type, props) => props;',
  './api': 'export const api = { post: (...args) => fixture.post(...args) }, saveToken = (token) => fixture.tokens.push(token), refreshSession = () => Promise.resolve(null);',
  '../features/practice/reading-storage': 'export const clearReadingStorage = () => Promise.resolve();',
};
const session = await compile('../src/app/session.tsx', [{
  name: 'session-dependencies',
  setup(builder) {
    builder.onResolve({ filter: /.*/ }, ({ path }) => Object.hasOwn(dependencies, path) ? { path, namespace: 'fixture' } : undefined);
    builder.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path }) => ({ contents: dependencies[path] }));
  },
}]);

test('first-login challenge creates no browser session until password setup succeeds', async () => {
  const challenge = { mustResetPassword: true, resetToken: 'challenge', expiresIn: 600 };
  const signedIn = { user: { id: 'account', role: 'TEACHER' }, accessToken: 'real-access-token' };
  const fixture = { tokens: [], users: [], requests: [], post(url, payload) {
    this.requests.push([url, JSON.parse(JSON.stringify(payload))]);
    return Promise.resolve({ data: url === '/auth/login' ? challenge : signedIn });
  } };
  const { value } = session(fixture).SessionProvider({});
  assert.equal(await value.login('teacher@example.test', 'temporary-password'), challenge);
  assert.deepEqual(fixture.tokens, [null]);
  assert.deepEqual(fixture.users, [null]);
  await value.completeFirstLogin(challenge.resetToken, 'new-password');
  assert.deepEqual(fixture.tokens, [null, 'real-access-token']);
  assert.deepEqual(fixture.users, [null, signedIn.user]);
  assert.deepEqual(fixture.requests[1], ['/auth/first-login-reset', { token: 'challenge', newPassword: 'new-password' }]);
});
