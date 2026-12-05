/* 词间 · 新版工作台离线 Service Worker（覆盖 app/、核心词库与按需媒体缓存） */
const SHELL_CACHE = 'cijian-app-shell-v34';
const MEDIA_CACHE = 'cijian-app-media-v1';

const SHELL_URLS = [
  './index.html',
  './app/index.html',
  './app/manifest.webmanifest',
  './app/fonts.css?v=34',
  './app/app.css?v=34',
  './app/store.js?v=34',
  './app/app.js?v=34',
  './app/personal-edits.js?v=31',
  './app/phrases.json?v=31',
  './app/image-versions.json?v=31',
  './app/fonts/inter-latin.woff2',
  './app/fonts/inter-italic-latin.woff2',
  './app/fonts/cijian-ipa.woff2',
  './app/sounds/manifest.json',
  './assets/cijian.ico',
  './v30/course.json?v=31',
  './v30/assets/chapter-review.js?v=31',
  './v30/assets/export-personal-meanings.js?v=31',
  './v30/assets/word-notes-store.js?v=34',
  './v30/assets/simple-meanings-store.js?v=34',
  './v30/assets/chinese-audio.js?v=34',
  './v30/assets/icon-192.png',
  './v30/assets/icon-512.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then(cache => cache.addAll(SHELL_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(k => k.startsWith('cijian-app-shell-') && k !== SHELL_CACHE)
          .map(k => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

function isMediaAsset(pathname) {
  return /\.(?:webp|png|ico|mp3|wav|woff2)$/i.test(pathname)
    || pathname.endsWith('/chinese-audio-manifest.js');
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Navigation requests: network-first with cached app shell fallback
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then(res => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(SHELL_CACHE).then(c => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(async () => {
          const hit = await caches.match(req, { ignoreSearch: true });
          if (hit) return hit;
          return caches.match('./app/index.html');
        })
    );
    return;
  }

  // Heavy immutable media & lazy Chinese audio manifest: cache-first
  if (isMediaAsset(url.pathname)) {
    event.respondWith(
      caches.match(req).then(hit => {
        if (hit) return hit;
        return fetch(req).then(res => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(MEDIA_CACHE).then(c => c.put(req, copy)).catch(() => {});
          }
          return res;
        });
      })
    );
    return;
  }

  // App code & JSON data: stale-while-revalidate
  event.respondWith(
    caches.match(req).then(hit => {
      const net = fetch(req).then(res => {
        if (res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(SHELL_CACHE).then(c => c.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => hit);
      return hit || net;
    })
  );
});
