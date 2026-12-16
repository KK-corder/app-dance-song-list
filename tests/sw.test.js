import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const code = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
const SCOPE = 'https://kk-corder.github.io/app-dance-song-list/';

function loadSw() {
  const listeners = {};
  const cachedRequests = [];
  const sandbox = {
    URL,
    Promise,
    console,
    self: {
      addEventListener: (type, fn) => { listeners[type] = fn; },
      registration: { scope: SCOPE },
      skipWaiting: () => Promise.resolve(),
      clients: { claim: () => Promise.resolve() },
    },
    caches: {
      open: async () => ({ addAll: async (list) => { cachedRequests.push(...list); }, put: async () => {} }),
      match: async () => undefined,
      keys: async () => [],
      delete: async () => true,
    },
    fetch: async () => ({ ok: true, clone() { return this; } }),
    Response: { error: () => ({ ok: false }) },
  };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  return { listeners, sandbox, cachedRequests };
}

function dispatchFetch(listeners, url, method = 'GET') {
  let responded = false;
  listeners.fetch({ request: { url, method }, respondWith: () => { responded = true; } });
  return responded;
}

test('外の通信（youtube.com・googleapis.com・ytimg.com など）は横取りしない', () => {
  const { listeners } = loadSw();
  for (const url of [
    'https://itunes.apple.com/search?term=Song&entity=song&limit=10&country=JP',
    'https://www.youtube.com/iframe_api',
    'https://www.youtube.com/embed/dQw4w9WgXcQ?playsinline=1',
    'https://www.googleapis.com/youtube/v3/search?part=snippet&q=x&key=K',
    'https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg',
    'https://s.ytimg.com/yts/jsbin/www-widgetapi.js',
    'https://www.youtube-nocookie.com/embed/x',
    'https://example.com/index.html',
  ]) {
    assert.equal(dispatchFetch(listeners, url), false, url);
  }
});

test('アプリの殻だけを受け持つ（同じ場所の HTML・CSS・JS・アイコン）', () => {
  const { listeners } = loadSw();
  assert.equal(dispatchFetch(listeners, SCOPE), true);
  assert.equal(dispatchFetch(listeners, `${SCOPE}?demo=1`), true);
  assert.equal(dispatchFetch(listeners, `${SCOPE}js/app.js`), true);
  assert.equal(dispatchFetch(listeners, `${SCOPE}styles.css`), true);
  assert.equal(dispatchFetch(listeners, `${SCOPE}icons/icon-192.png`), true);
  // 殻に載っていないもの・ほかのリポジトリ・POST は受け持たない
  assert.equal(dispatchFetch(listeners, `${SCOPE}import/choreo.import.json`), false);
  assert.equal(dispatchFetch(listeners, 'https://kk-corder.github.io/other-app/index.html'), false);
  assert.equal(dispatchFetch(listeners, `${SCOPE}index.html`, 'POST'), false);
});

test('キャッシュに入れるのは殻のファイルだけで、外の URL を含まない', async () => {
  const { listeners, cachedRequests } = loadSw();
  let p;
  listeners.install({ waitUntil: (x) => { p = x; } });
  await p;
  assert.ok(cachedRequests.length > 5);
  for (const u of cachedRequests) assert.ok(!/^https?:/.test(u), u);
  assert.ok(cachedRequests.includes('js/app.js'));
  assert.match(code, /const CACHE_NAME = 'dance-song-list-shell-v\d+'/);
});

test('殻の一覧のファイルは全部ある', async () => {
  const { listeners, cachedRequests } = loadSw();
  let p;
  listeners.install({ waitUntil: (x) => { p = x; } });
  await p;
  const { existsSync } = await import('node:fs');
  for (const rel of cachedRequests) {
    if (rel === './') continue;
    assert.ok(existsSync(new URL(`../${rel}`, import.meta.url)), rel);
  }
});
