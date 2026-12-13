// Load before the app so even a previous worker serving cached scripts can announce an update.
(() => {
  'use strict';
  if (location.protocol === 'file:' || !('serviceWorker' in navigator)) return;
  const worker = navigator.serviceWorker;
  const url = new URL('../sw.js', document.currentScript.src);
  let controlled = Boolean(worker.controller);
  worker.addEventListener('controllerchange', () => {
    if (!controlled) { controlled = true; return; }
    if (document.getElementById('update-notice')) return;
    const notice = document.createElement('aside');
    notice.id = 'update-notice';
    notice.setAttribute('role', 'status');
    notice.style.cssText = 'position:fixed;inset:auto 12px calc(72px + env(safe-area-inset-bottom)) auto;z-index:90;display:flex;align-items:center;gap:10px;padding:6px 12px;border-radius:12px;background:#174f40;color:#fff;box-shadow:0 6px 24px #0002;font:14px/1.5 system-ui';
    notice.append('词间有新版本');
    for (const [label, action] of [['刷新', () => location.reload()], ['稍后', () => notice.remove()]]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.style.cssText = 'border:0;background:none;color:inherit;cursor:pointer;padding:10px 6px;font:inherit;text-decoration:underline';
      button.addEventListener('click', action);
      notice.append(button);
    }
    document.body.append(notice);
  });
  worker.register(url, { updateViaCache: 'none' }).catch(() => {
    // A failed install must leave the current page and its data intact.
  });
})();
