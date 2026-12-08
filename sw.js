/* 词间 · 雅思词汇真经 Service Worker (v35)
 * - 统一 v35 应用外壳预缓存（主工作台 + 新增引擎/UI模块 + 离线单页词表）
 * - 修复 Chromium/Safari <audio> Range 请求返回 206 Partial Content 导致 Cache API 缓存静默失败问题
 * - 支持 ignoreSearch 离线兜底匹配，消除 ?t= 动态时间戳污染 SHELL_CACHE
 * - 按 pathname 精准区分 /vocabulary.html 与 /app/index.html 导航离线回退
 */
const SHELL_CACHE = 'cijian-app-shell-v35';
const MEDIA_CACHE = 'cijian-app-media-v1';

const SHELL_URLS = [
  './index.html',
  './app/index.html',
  './app/manifest.webmanifest',
  './app/fonts.css?v=35',
  './app/app.css?v=35',
  './app/ui-responsive.css?v=35',
  './app/ui-cockpit.css?v=35',
  './app/store.js?v=35',
  './app/learning-engine.js?v=35',
  './app/ui-spotlight.js?v=35',
  './app/ui-cockpit.js?v=35',
  './app/ui-touch-a11y.js?v=35',
  './app/app.js?v=35',
  './app/personal-edits.js?v=35',
  './app/lexicon-data.json?v=35',
  './app/zh-audio-manifest.js?v=35',
  './app/image-versions.json?v=35',
  './app/fonts/inter-latin.woff2',
  './app/fonts/inter-latin-ext.woff2',
  './app/fonts/inter-italic-latin.woff2',
  './app/fonts/cijian-ipa.woff2',
  './app/sounds/manifest.json',
  './app/sounds/sfx-bundle.js?v=35',
  './app/sounds/ui.wav',
  './app/sounds/topre.wav',
  './app/sounds/cherry.wav',
  './assets/cijian.ico',
  './v30/assets/chapter-review.js?v=35',
  './v30/assets/export-personal-meanings.js?v=35',
  './v30/assets/word-notes-store.js?v=35',
  './v30/assets/simple-meanings-store.js?v=35',
  './v30/assets/chinese-audio.js?v=35',
  './v30/assets/icon-192.png',
  './v30/assets/icon-512.png',
  './vocabulary.html',
  './vocabulary.css?v=35',
  './vocabulary.js?v=35',
  './vocabulary-data.js?v=35',
  './v30/assets/site-design.css?v=35',
  './v30/assets/cijian-theme.js?v=35',
  './v30/assets/cijian-motion.js?v=35'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then(async cache => {
        await Promise.allSettled(
          SHELL_URLS.map(async rel => {
            const res = await fetch(rel, { cache: 'reload' });
            if (res.ok && res.status === 200) {
              await cache.put(rel, res);
            }
          })
        );
      })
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
    || pathname.endsWith('/chinese-audio-manifest.js')
    || pathname.endsWith('/zh-audio-manifest.js');
}

function canonicalCacheKey(urlObj) {
  // Strip ephemeral cache-busting ?t=... timestamps so SHELL_CACHE never leaks entries
  if (urlObj.searchParams.has('t')) {
    return urlObj.origin + urlObj.pathname;
  }
  return urlObj.href;
}

async function matchWithFallback(cacheName, req, canonicalUrl) {
  const cache = await caches.open(cacheName);
  let hit = await cache.match(canonicalUrl || req);
  if (!hit) hit = await cache.match(req, { ignoreSearch: true });
  return hit || null;
}

async function respondRangeFromFull(req, fullRes) {
  const rangeHeader = req.headers.get('range');
  if (!rangeHeader || fullRes.status !== 200) return fullRes;
  const m = /^bytes=(\d+)-(\d*)$/i.exec(rangeHeader.trim());
  if (!m) return fullRes;
  const buf = await fullRes.arrayBuffer();
  const total = buf.byteLength;
  const start = Number(m[1]);
  const end = m[2] ? Math.min(Number(m[2]), total - 1) : total - 1;
  if (!Number.isFinite(start) || start >= total || start > end) {
    return new Response(null, {
      status: 416,
      headers: { 'Content-Range': `bytes */${total}` }
    });
  }
  const headers = new Headers(fullRes.headers);
  headers.set('Content-Range', `bytes ${start}-${end}/${total}`);
  headers.set('Content-Length', String(end - start + 1));
  headers.set('Accept-Ranges', 'bytes');
  return new Response(buf.slice(start, end + 1), {
    status: 206,
    statusText: 'Partial Content',
    headers
  });
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // 1. Navigation requests: network-first with pathname-aware offline shell fallback
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then(res => {
          if (res.ok && res.status === 200) {
            const copy = res.clone();
            caches.open(SHELL_CACHE).then(c => c.put(url.origin + url.pathname, copy)).catch(() => {});
          }
          return res;
        })
        .catch(async () => {
          const exact = await caches.match(req, { ignoreSearch: true });
          if (exact) return exact;
          if (url.pathname.endsWith('/vocabulary.html')) {
            const vocabHit = await caches.match('./vocabulary.html', { ignoreSearch: true });
            if (vocabHit) return vocabHit;
          }
          return (await caches.match('./app/index.html', { ignoreSearch: true }))
            || caches.match('./index.html', { ignoreSearch: true });
        })
    );
    return;
  }

  // 2. Media & audio clips: Range-safe cache-first (stores full 200 response so <audio> MP3s cache reliably offline)
  if (isMediaAsset(url.pathname)) {
    const cleanMediaUrl = url.origin + url.pathname;
    const isRange = req.headers.has('range');
    event.respondWith((async () => {
      const hit = await matchWithFallback(MEDIA_CACHE, req, cleanMediaUrl)
        || await matchWithFallback(SHELL_CACHE, req, cleanMediaUrl);
      if (hit) {
        return isRange ? respondRangeFromFull(req, hit.clone()) : hit;
      }
      try {
        // Fetch clean full 200 OK asset without Range header so Cache API accepts it
        const fullRes = await fetch(url.href);
        if (fullRes.ok && fullRes.status === 200 && fullRes.type === 'basic') {
          const cache = await caches.open(MEDIA_CACHE);
          cache.put(cleanMediaUrl, fullRes.clone()).catch(() => {});
          return isRange ? respondRangeFromFull(req, fullRes) : fullRes;
        }
        if (isRange) return fetch(req);
        return fullRes;
      } catch (err) {
        if (isRange) return fetch(req);
        throw err;
      }
    })());
    return;
  }

  // 3. App code & JSON data: stale-while-revalidate with ignoreSearch offline fallback
  const cacheKey = canonicalCacheKey(url);
  event.respondWith((async () => {
    const cache = await caches.open(SHELL_CACHE);
    const hit = (await cache.match(cacheKey)) || (await cache.match(req, { ignoreSearch: true }));
    const netPromise = fetch(req)
      .then(res => {
        if (res.ok && res.status === 200 && res.type === 'basic') {
          cache.put(cacheKey, res.clone()).catch(() => {});
        }
        return res;
      })
      .catch(() => hit);
    return hit || netPromise;
  })());
});
