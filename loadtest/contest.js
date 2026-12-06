import http from 'k6/http';
import { check, sleep } from 'k6';
import { uuidv4 } from 'https://jslib.k6.io/k6-utils/1.4.0/index.js';

const BASE = __ENV.BASE_URL;                 // e.g. https://staging.example.com
const ACCOUNTS = Number(__ENV.ACCOUNTS || 300);
const SLUG = __ENV.SLUG;                     // an ORIGINAL executable problem
const LANGUAGE = __ENV.LANGUAGE || 'python';
const CODE = open(__ENV.CODE_FILE);          // accepted solution for SLUG

export const options = {
  scenarios: { contest: { executor: 'ramping-vus', startVUs: 0,
    stages: [{ duration: '1m', target: 150 }, { duration: '5m', target: 300 }, { duration: '1m', target: 0 }] } },
  thresholds: {
    'http_req_duration{kind:read}': ['p(95)<500'],
    'http_req_duration{kind:submit}': ['p(95)<10000'],
    'checks': ['rate>0.99'],
  },
};

let token;
export default function () {
  if (!token) {
    const n = String(((__VU - 1) % ACCOUNTS) + 1).padStart(3, '0');
    const res = http.post(`${BASE}/api/auth/login`, JSON.stringify({ email: `load-${n}@load.test`, password: __ENV.LOAD_PASSWORD }),
      { headers: { 'content-type': 'application/json' }, tags: { kind: 'login' } });
    check(res, { 'login 200': (r) => r.status === 200 });
    token = res.json('accessToken');
    if (!token) fail(`login failed for load-${n}@load.test (status ${res.status}): ${res.body}`);
  }
  const auth = { headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' } };
  check(http.get(`${BASE}/api/practice/problems/${SLUG}`, { ...auth, tags: { kind: 'read' } }), { 'read 200': (r) => r.status === 200 });
  sleep(3 + Math.random() * 4);
  const sub = http.post(`${BASE}/api/practice/judge/submit`,
    JSON.stringify({ problemSlug: SLUG, language: LANGUAGE, code: CODE, requestKey: uuidv4() }),
    { ...auth, tags: { kind: 'submit' }, timeout: '60s' });
  check(sub, {
    'submit 200 accepted': (r) => r.status === 200 && r.json('submission.verdict') === 'ACCEPTED',
  });
  sleep(6 + Math.random() * 6);              // stay under 10 submits/min per user
}
