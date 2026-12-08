// アプリの殻（同じ場所の HTML・CSS・JS・アイコン）だけをキャッシュする。
// youtube.com・googleapis.com・ytimg.com などの外の通信は横取りしない（respondWith を呼ばない）。
// 殻を変えたら CACHE_NAME の数字を上げる。
const CACHE_NAME = 'dance-song-list-shell-v12';
const SHELL = [
  './',
  'index.html',
  'styles.css',
  'manifest.webmanifest',
  'js/app.js',
  'js/model.js',
  'js/storage.js',
  'js/youtube.js',
  'js/actions.js',
  'js/practice.js',
  'js/player.js',
  'js/gesture.js',
  'js/demo.js',
  'js/myvideo.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
];

// 殻のファイルか（同じオリジンで、この SW の場所の中にあり、SHELL に載っているもの）
function isShellRequest(url, method, scopeUrl) {
  if (method !== 'GET') return false;
  let u;
  let scope;
  try { u = new URL(url); scope = new URL(scopeUrl); } catch (e) { return false; }
  if (u.origin !== scope.origin) return false;
  if (!u.pathname.startsWith(scope.pathname)) return false;
  const rel = u.pathname.slice(scope.pathname.length);
  return rel === '' || SHELL.includes(rel);
}

if (typeof self !== 'undefined' && typeof self.addEventListener === 'function') {
  self.addEventListener('install', (event) => {
    event.waitUntil(caches.open(CACHE_NAME).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
  });

  self.addEventListener('activate', (event) => {
    event.waitUntil(
      caches.keys()
        .then((keys) => Promise.all(keys.filter((k) => k.startsWith('dance-song-list-') && k !== CACHE_NAME).map((k) => caches.delete(k))))
        .then(() => self.clients.claim()),
    );
  });

  self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (!isShellRequest(req.url, req.method, self.registration.scope)) return; // 外の通信はそのまま通す
    event.respondWith(
      caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req)),
    );
  });
}
