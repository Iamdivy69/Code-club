import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
const workerSource = await readFile(new URL('../public/practice-reading/sw.js', import.meta.url), 'utf8');
const readerSource = await readFile(new URL('../public/practice-reading/reader.js', import.meta.url), 'utf8');
const publicResponse = () => new Response('{"problem":{"title":"fresh"}}', { headers: { 'Content-Type': 'application/json', 'X-CodeClub-Public-Reading': '1' } });
function worker() {
  const listeners = new Map();
  const entries = new Map();
  const state = { network: async () => publicResponse(), putFails: false, deleteFails: false };
  const cache = {
    async put(request, response) { if (state.putFails) throw Error('quota'); entries.set(request.url, response.clone()); },
    async match(request) { return entries.get(request.url)?.clone(); },
    async delete(request) { if (state.deleteFails) throw Error('storage'); entries.delete(request.url); },
  };
  runInNewContext(workerSource, { self: { location: { origin: 'https://practice.test' }, addEventListener(name, handler) { listeners.set(name, handler); } },
    caches: { async open() { return cache; } }, fetch: request => state.network(request), URL, Request, Response, Headers });
  state.request = async () => {
    let response;
    listeners.get('fetch')({ request: new Request('https://practice.test/api/practice/reading/example'), respondWith(value) { response = value; } });
    return response;
  };
  return state;
}
test('cache quota failure preserves the successful network response', async () => {
  const browser = worker(); browser.putFails = true;
  const response = await browser.request();
  assert.equal(response.status, 200); assert.equal((await response.json()).problem.title, 'fresh');
  assert.equal(response.headers.get('X-CodeClub-Offline'), null);
});
test('withdrawal survives failed cache deletion and prevents stale offline fallback', async () => {
  const browser = worker(); await browser.request(); browser.deleteFails = true;
  browser.network = async () => new Response('{}', { status: 404 });
  assert.equal((await browser.request()).status, 404);
  browser.network = async () => { throw Error('offline'); };
  assert.equal((await browser.request()).status, 503);
});
test('server outages serve the last public version, while uncached outages retain server status', async () => {
  const browser = worker(); await browser.request(); browser.network = async () => new Response('bad gateway', { status: 502 });
  const cached = await browser.request(); assert.equal(cached.status, 200); assert.equal(cached.headers.get('X-CodeClub-Offline'), '1');
  const empty = worker(); empty.network = browser.network; assert.equal((await empty.request()).status, 502);
});
function reader() {
  class Node {
    hidden = true; children = []; value = ''; listeners = {}; textContent = '';
    append(...nodes) { this.children.push(...nodes); }
    replaceChildren(...nodes) { this.children = nodes; }
    addEventListener(name, handler) { this.listeners[name] = handler; }
  }
  const nodes = new Map();
  const state = { network: async () => new Response('{"problems":[]}'), deletions: 0 };
  const document = { querySelector(selector) { if (!nodes.has(selector)) nodes.set(selector, new Node()); return nodes.get(selector); }, createElement() { return new Node(); } };
  const context = { document, navigator: { onLine: true }, location: { search: '' }, history: {},
    caches: { async open() { return { async keys() { return []; }, async delete() { state.deletions++; }, async match() {} }; } },
    fetch: (...args) => state.network(...args), URL, URLSearchParams, Option: class extends Node { constructor(text, value) { super(); this.textContent = text; this.value = value; } },
    window: { addEventListener() {} }, setTimeout() {}, clearTimeout() {} };
  runInNewContext(readerSource, context);
  const api = { context, nodes, setNetwork(fn) { state.network = fn; }, getDeletions() { return state.deletions; } };
  Object.defineProperty(api, 'network', { get: () => state.network, set: (fn) => { state.network = fn; } });
  Object.defineProperty(api, 'deletions', { get: () => state.deletions });
  return api;
}
const problem = slug => ({ slug, title: slug, topic: 'Arrays', difficulty: 'EASY', description: 'description', examples: [], constraints: [], hints: [], contentVersion: 1 });
const body = slug => new Response(JSON.stringify({ problem: problem(slug) }));
test('a newer selection wins when responses resolve out of order', async () => {
  const browser = reader(); const pending = new Map();
  browser.setNetwork(url => new Promise(resolve => pending.set(url.split('/').pop(), resolve)));
  const first = browser.context.load('first'); const second = browser.context.load('second');
  pending.get('second')(body('second')); await second;
  pending.get('first')(body('first')); await first;
  assert.equal(browser.nodes.get('#problem').children[0].textContent, 'second');
});
test('failed and malformed new selections cannot leave the previous article visible', async () => {
  const browser = reader(); browser.setNetwork(async () => body('first')); await browser.context.load('first');
  browser.setNetwork(async () => { throw Error('offline'); }); await browser.context.load('second');
  assert.equal(browser.nodes.get('#problem').hidden, true); assert.equal(browser.nodes.get('#problem').children.length, 0);
  browser.setNetwork(async () => new Response('{"problem":{"title":"broken"}}')); await browser.context.load('broken');
  assert.equal(browser.nodes.get('#problem').hidden, true);
});
test('reading works without service worker support and tolerates unavailable CacheStorage', async () => {
  const browser = reader(); browser.context.caches.open = async () => { throw Error('storage disabled'); };
  browser.setNetwork(async () => body('online')); await browser.context.load('online');
  assert.equal(browser.nodes.get('#problem').hidden, false);
  assert.match(browser.nodes.get('#status').textContent, /Online public version/);
});
test('reader explicitly deletes withdrawn material even without a controlling worker', async () => {
  const browser = reader(); browser.setNetwork(async () => new Response('{"message":"withdrawn"}', { status: 410 }));
  await browser.context.load('withdrawn'); assert.equal(browser.getDeletions(), 1); assert.equal(browser.nodes.get('#problem').hidden, true);
});
