const CACHE = 'practice-reading-public-v1';
const PREFIX = 'practice-reading-public-';
const status = document.querySelector('#status');
const saved = document.querySelector('#saved');
const article = document.querySelector('#problem');
const validSlug = value => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && value.length <= 200;
const unavailable = new Set();
let activeSlug = '';
let renderEpoch = 0;
function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}
function validProblem(problem) {
  return problem && validSlug(problem.slug) && ['title', 'topic', 'difficulty', 'description'].every(key => typeof problem[key] === 'string')
    && Array.isArray(problem.examples) && problem.examples.every(item => item && typeof item.input === 'string' && typeof item.output === 'string' && typeof item.index === 'number')
    && typeof problem.contentVersion === 'number'
    && ['constraints', 'hints'].every(key => Array.isArray(problem[key]) && problem[key].every(value => typeof value === 'string'))
    && (!problem.editorial || typeof problem.editorial === 'string');
}
function render(problem) {
  if (!validProblem(problem)) throw new Error('Invalid public reading material.');
  article.replaceChildren(element('h1', problem.title), element('p', problem.topic + ' · ' + problem.difficulty),
    element('p', problem.description), element('h2', 'Examples'));
  for (const example of problem.examples) {
    article.append(element('h3', 'Example ' + (example.index + 1)), element('p', 'Input'), element('pre', example.input), element('p', 'Output'), element('pre', example.output));
  }
  article.append(element('h2', 'Constraints'));
  const list = document.createElement('ul');
  for (const line of problem.constraints) list.append(element('li', line));
  article.append(list);
  for (const [index, hint] of problem.hints.entries()) {
    const details = document.createElement('details');
    details.append(element('summary', 'Hint ' + (index + 1)), element('p', hint));
    article.append(details);
  }
  if (problem.editorial) {
    const details = document.createElement('details');
    details.append(element('summary', 'Editorial'), element('p', problem.editorial));
    article.append(details);
  }
  if (problem.executionPending) article.append(element('p', 'Read & edit · Code execution is not available for this problem yet.'));
  const link = element('a', 'Open editor when connected');
  link.href = '/practice/solve/' + encodeURIComponent(problem.slug);
  article.append(link);
  article.hidden = false;
}
async function updateSaved() {
  try {
  const cache = await caches.open(CACHE);
  const options = [new Option('Choose a problem', '')];
  for (const request of await cache.keys()) {
    const response = await cache.match(request);
    try {
      const { problem } = await response.json();
      if (!validProblem(problem) || unavailable.has(problem.slug)) throw new Error('Invalid cached material');
      options.push(new Option(problem.title, problem.slug));
    } catch { await cache.delete(request).catch(() => {}); }
  }
  saved.replaceChildren(...options);
  saved.value = activeSlug;
  } catch { /* Online reading remains usable when storage is unavailable. */ }
}
async function load(slug) {
  if (!validSlug(slug)) return;
  const generation = ++renderEpoch;
  activeSlug = slug;
  article.hidden = true;
  article.replaceChildren();
  status.textContent = 'Loading public reading material…';
  try {
    const response = await fetch('/api/practice/reading/' + encodeURIComponent(slug), { credentials: 'omit', cache: 'no-store' });
    const data = await response.json();
    if (generation !== renderEpoch) return;
    if (!response.ok) {
      if ([403, 404, 410].includes(response.status)) {
        unavailable.add(slug);
        await caches.open(CACHE).then(cache => cache.delete('/api/practice/reading/' + encodeURIComponent(slug))).catch(() => {});
      }
      article.hidden = true;
      article.replaceChildren();
      status.textContent = data.message || 'Public reading material is unavailable.';
    } else {
      unavailable.delete(slug);
      render(data.problem);
      status.textContent = response.headers.get('X-CodeClub-Offline') === '1'
        ? 'Offline · Reading the saved public version. Reconnect to check for updates.'
        : (navigator.serviceWorker?.controller ? 'Saved on this device - Public version ' : 'Online public version ') + data.problem.contentVersion + '.';
    }
    await updateSaved();
  } catch { if (generation === renderEpoch) { article.hidden = true; article.replaceChildren(); status.textContent = 'Could not load this problem. Check your connection and retry.'; } }

}
async function refreshSaved() {
  const generation = renderEpoch;
  const selected = activeSlug;
  try {
    const cache = await caches.open(CACHE);
    const requests = (await cache.keys()).filter(request => !new URL(request.url).pathname.endsWith('/' + selected));
    let removed = 0;
    let cursor = 0;
    async function check() {
      while (cursor < requests.length) {
        const request = requests[cursor++];
        try {
          const response = await fetch(request.url, { credentials: 'omit', cache: 'no-store' });
          if ([403, 404, 410].includes(response.status)) {
            removed++;
            unavailable.add(new URL(request.url).pathname.split('/').pop());
            await cache.delete(request).catch(() => {});
          }
        } catch { /* A failed connection does not establish withdrawal. */ }
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, requests.length) }, check));
    await updateSaved();
    if (generation !== renderEpoch) return;
    if (selected) {
      await load(selected);
      if (unavailable.has(selected) && generation === renderEpoch) {
        activeSlug = ''; saved.value = '';
        status.textContent = removed ? 'Removed ' + removed + ' unavailable saved problem(s).'
          : 'This saved problem is no longer available.';
      }
    } else status.textContent = removed ? 'Removed ' + removed + ' unavailable saved problem(s).'
      : navigator.onLine ? 'Saved public material checked.' : 'Offline - Choose previously saved material.';
  } catch { if (selected && generation === renderEpoch) await load(selected); }
}

async function clearAll() {
  renderEpoch++;
  activeSlug = '';
  article.hidden = true;
  article.replaceChildren();
  saved.replaceChildren(new Option('Choose a problem', ''));
  navigator.serviceWorker.controller?.postMessage({ type: 'CLEAR' });
  await Promise.all((await caches.keys()).filter(key => key.startsWith(PREFIX)).map(key => caches.delete(key)));
  status.textContent = 'Saved reading material cleared.';
}
saved.addEventListener('change', () => void load(saved.value));
document.querySelector('#refresh').addEventListener('click', () => void refreshSaved());
document.querySelector('#remove').addEventListener('click', async () => {
  renderEpoch++;
  if (activeSlug) await (await caches.open(CACHE)).delete('/api/practice/reading/' + encodeURIComponent(activeSlug));
  activeSlug = '';
  article.hidden = true;
  article.replaceChildren();
  await updateSaved();
  status.textContent = 'Saved copy removed.';
});
document.querySelector('#clear').addEventListener('click', () => void clearAll());
window.addEventListener('online', () => void refreshSaved());
if ('BroadcastChannel' in window) {
  const channel = new BroadcastChannel('practice-reading');
  channel.onmessage = event => { if (event.data?.type === 'CLEAR') void clearAll(); };
}
(async () => {
  const slug = new URLSearchParams(location.search).get('slug');
  const initiallyControlled = Boolean(navigator.serviceWorker?.controller);
  if (slug && validSlug(slug)) void load(slug);
  if (!('serviceWorker' in navigator) || !('caches' in window)) {
    if (!slug) status.textContent = 'Online reading is available. Offline storage is unsupported in this browser.';
    return;
  }
  try {
    await navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' });
    await Promise.race([navigator.serviceWorker.ready, new Promise((_, reject) => setTimeout(() => reject(new Error('Timed out')), 7000))]);
    await updateSaved();
    if (!navigator.serviceWorker.controller) await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out')), 7000);
      navigator.serviceWorker.addEventListener('controllerchange', () => { clearTimeout(timer); resolve(); }, { once: true });
    });
  } catch { /* Offline caching is best effort; online reading still works. */ }
  if (activeSlug && !initiallyControlled) await load(activeSlug);
  else if (!activeSlug) await refreshSaved();
})();


// Discovery always requires the network. Only selected public payloads are cached.
const browse = document.querySelector('#browse');
browse.addEventListener('change', () => { if (browse.value) { history.replaceState(null, '', '?slug=' + encodeURIComponent(browse.value)); void load(browse.value); } });
async function refreshIndex() {
  try {
    const response = await fetch('/api/practice/reading-index', { credentials: 'omit', cache: 'no-store' });
    if (!response.ok) throw new Error('Unavailable');
    const { problems } = await response.json();
    browse.replaceChildren(new Option('Choose a published problem', ''), ...problems.map(problem => new Option(problem.title + ' · ' + problem.topic + ' · ' + problem.difficulty, problem.slug)));
  } catch { browse.replaceChildren(new Option('Reconnect to browse public problems', '')); }
}
window.addEventListener('online', () => void refreshIndex());
void refreshIndex();
