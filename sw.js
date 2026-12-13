/* 词间 · 主应用与独立词表随同一次发布更新，图片、发音和短片按访问缓存。 */
const SHELL_CACHE = 'cijian-app-shell-v43';
const MEDIA_CACHE_MAX_ENTRIES = 1200;
const ROOT = new URL('./', self.location.href);

const CORE_SHELL_URLS = [
  './index.html',
  './app/index.html',
  './app/manifest.webmanifest',
  './app/fonts.css?v=43',
  './app/app.css?v=43',
  './app/ui-responsive.css?v=43',
  './app/reading.css?v=43',
  './app/atlas.css?v=43',
  './app/atlas/icon-192.png',
  './app/atlas/icon-512.png',
  './app/fonts/newsreader-display.woff2',
  './app/fonts/newsreader-italic.woff2',
  './app/fonts/noto-serif-titles.woff2',
  './app/ui-cockpit.css?v=43',
  './app/updates.js?v=43',
  './app/store.js?v=43',
  './app/learning-engine.js?v=43',
  './app/ui-spotlight.js?v=43',
  './app/ui-cockpit.js?v=43',
  './app/ui-touch-a11y.js?v=43',
  './app/app.js?v=43',
  './app/personal-edits.js?v=43',
  './app/lexicon-data.json?v=43',
  './app/zh-audio-manifest.js?v=43',
  './app/fonts/inter-latin.woff2',
  './app/fonts/inter-latin-ext.woff2',
  './app/fonts/inter-italic-latin.woff2',
  './app/fonts/cijian-ipa.woff2',
  './app/sounds/manifest.json',
  './app/sounds/ui.wav',
  './app/sounds/topre.wav',
  './app/sounds/cherry.wav',
  './assets/cijian.ico',
  './v30/assets/chapter-review.js?v=43',
  './v30/assets/export-personal-meanings.js?v=43',
  './v30/assets/word-notes-store.js?v=43',
  './v30/assets/simple-meanings-store.js?v=43',
  './v30/assets/chinese-audio.js?v=43',
  './v30/assets/icon-192.png',
  './v30/assets/icon-512.png',
  './vocabulary.html',
  './vocabulary.css?v=43',
  './vocabulary.js?v=43',
  './vocabulary-data.js?v=43',
  './v30/assets/site-design.css?v=43',
  './v30/assets/cijian-theme.js?v=43',
  './v30/assets/fonts/inter-latin.woff2',
  './v30/assets/fonts/inter-italic-latin.woff2',
  './v30/assets/fonts/cijian-ipa.woff2'
];
const shellKeys = new Set(CORE_SHELL_URLS.map(path => new URL(path, ROOT).href));

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    // addAll 提交整批资源。安装中断时旧 worker 仍可使用原来的完整缓存。
    await cache.addAll(Array.from(shellKeys, url => new Request(url, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(k => /^cijian-app-shell-v\d+$/.test(k) && k !== SHELL_CACHE)
      .map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') event.waitUntil(self.skipWaiting());
});

// 已听过的音频与看过的配图跨版本复用。公开版 v35 和本地版 v36 使用了不同的缓存名。
let mediaCacheName;
async function openMediaCache() {
  if (!mediaCacheName) {
    const keys = await caches.keys();
    mediaCacheName = keys.includes('cijian-app-media-v36') ? 'cijian-app-media-v36' : 'cijian-app-media-v1';
  }
  return caches.open(mediaCacheName);
}

async function cacheMedia(cache, key, response) {
  const older = await cache.keys(key, { ignoreSearch: true });
  try {
    // 部分浏览器写入失败时也会消耗响应流，保留原响应供配额回收后重试。
    await cache.put(key, response.clone());
  } catch (err) {
    if (err.name !== 'QuotaExceededError' && !/quota/i.test(err.message)) throw err;
    const keys = await cache.keys();
    const count = Math.max(20, Math.ceil(keys.length * 0.25));
    await Promise.all(keys.slice(0, count).map(k => cache.delete(k)));
    await cache.put(key, response);
  }
  await Promise.all(older.filter(req => req.url !== key).map(req => cache.delete(req)));
  const keys = await cache.keys();
  const excess = keys.length - MEDIA_CACHE_MAX_ENTRIES;
  if (excess > 0) await Promise.all(keys.slice(0, excess).map(k => cache.delete(k)));
}

async function respondRangeFromFull(req, fullRes) {
  const range = req.headers.get('range');
  if (!range || fullRes.status !== 200) return fullRes;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(range.trim());
  if (!match || (!match[1] && !match[2])) return fullRes;
  // 从头播放时直通视频流，离线缓存可同时在后台写入，首帧无需等整部下载。
  const length = Number(fullRes.headers.get('Content-Length'));
  if (match[1] === '0' && !match[2] && fullRes.body &&
      Number.isSafeInteger(length) && length > 0 && !fullRes.headers.has('Content-Encoding')) {
    const headers = new Headers(fullRes.headers);
    headers.set('Content-Range', 'bytes 0-' + (length - 1) + '/' + length);
    headers.set('Accept-Ranges', 'bytes');
    return new Response(fullRes.body, { status: 206, statusText: 'Partial Content', headers });
  }
  const buf = await fullRes.arrayBuffer();
  const total = buf.byteLength;
  const start = match[1] ? Number(match[1]) : Math.max(0, total - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), total - 1) : total - 1;
  if (start >= total || start > end) {
    return new Response(null, {
      status: 416,
      headers: { 'Content-Range': `bytes */${total}` }
    });
  }
  const headers = new Headers(fullRes.headers);
  headers.delete('Content-Encoding');
  headers.set('Content-Range', `bytes ${start}-${end}/${total}`);
  headers.set('Content-Length', String(end - start + 1));
  headers.set('Accept-Ranges', 'bytes');
  return new Response(buf.slice(start, end + 1), {
    status: 206,
    statusText: 'Partial Content',
    headers
  });
}

async function serveMedia(event, key) {
  const cache = await openMediaCache();
  const exact = await cache.match(key);
  if (exact) return respondRangeFromFull(event.request, exact);
  let response;
  try {
    // 去掉 Range 取得完整媒体文件。Cache API 不接受 206，按播放器请求切片返回。
    response = await fetch(event.request.url);
  } catch (err) {
    const stale = await cache.match(key, { ignoreSearch: true });
    if (stale) return respondRangeFromFull(event.request, stale);
    throw err;
  }
  if (response.status === 200 && response.type === 'basic') {
    event.waitUntil(cacheMedia(cache, key, response.clone()).catch(() => {}));
  }
  return respondRangeFromFull(event.request, response);
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || !req.url.startsWith(ROOT.href)) return;
  const url = new URL(req.url);
  if (req.mode === 'navigate') {
    // 根目录必须返回自己的跳转页，否则 ./app.js 等相对路径会错误地指向仓库根目录。
    // 这里只改缓存键，保留浏览器地址栏中的查询参数和章节锚点。
    if (url.pathname === ROOT.pathname + 'app') {
      url.pathname += '/';
      event.respondWith(Response.redirect(url.href));
      return;
    }
    url.search = '';
    if (url.pathname.endsWith('/')) url.pathname += 'index.html';
  } else if (url.searchParams.has('t')) {
    url.searchParams.delete('t');
  }

  url.hash = '';
  if (shellKeys.has(url.href)) {
    // 页面、脚本与词库按同一版本读取。新版本由 worker 安装流程整体替换。
    event.respondWith((async () => {
      const cache = await caches.open(SHELL_CACHE);
      const hit = await cache.match(url.href);
      return hit ? respondRangeFromFull(req, hit) : fetch(req);
    })());
  } else if (/\.(?:webp|png|jpe?g|gif|svg|ico|mp3|mp4|wav|woff2)$/i.test(url.pathname)) {
    event.respondWith(serveMedia(event, url.href));
  }
});
