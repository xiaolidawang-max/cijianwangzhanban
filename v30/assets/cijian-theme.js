'use strict';

(() => {
  const KEY = 'cijian.theme.v1';
  const root = document.documentElement;

  function readTheme() {
    try {
      const saved = window.localStorage.getItem(KEY);
      if (saved === 'dark' || saved === 'light') return saved;
    } catch (_) {}
    return 'light';
  }

  function applyTheme(theme) {
    const mode = theme === 'dark' ? 'dark' : 'light';
    root.dataset.theme = mode;
    root.style.colorScheme = mode;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', mode === 'dark' ? '#111614' : '#f5f2eb');
    document.querySelectorAll('.ci-theme-toggle').forEach(btn => {
      const isDark = mode === 'dark';
      btn.setAttribute('aria-pressed', String(isDark));
      btn.setAttribute('aria-label', isDark ? '切换到日间纸韵模式' : '切换到夜间墨韵模式');
      btn.setAttribute('title', isDark ? '日间纸韵' : '夜间墨韵');
    });
  }

  function toggleTheme() {
    const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
    try { window.localStorage.setItem(KEY, next); } catch (_) {}
    applyTheme(next);
  }

  function createToggleButton() {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ci-theme-toggle';
    const isDark = root.dataset.theme === 'dark';
    btn.setAttribute('aria-pressed', String(isDark));
    btn.setAttribute('aria-label', isDark ? '切换到日间纸韵模式' : '切换到夜间墨韵模式');
    btn.setAttribute('title', isDark ? '日间纸韵' : '夜间墨韵');
    btn.innerHTML =
      '<svg class="ci-icon-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z"/>' +
      '</svg>' +
      '<svg class="ci-icon-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<circle cx="12" cy="12" r="4"/>' +
        '<path d="M12 2.5v2M12 19.5v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2.5 12h2M19.5 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>' +
      '</svg>';
    btn.addEventListener('click', toggleTheme);
    return btn;
  }

  function mountToggles() {
    document.querySelectorAll('.ci-header-inner').forEach(inner => {
      if (inner.querySelector('.ci-theme-toggle')) return;
      const nav = inner.querySelector('.ci-nav');
      if (nav) nav.appendChild(createToggleButton());
    });
  }

  applyTheme(readTheme());

  window.addEventListener('storage', event => {
    if (event.key === KEY) applyTheme(readTheme());
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountToggles);
  } else {
    mountToggles();
  }

  const observer = new MutationObserver(mountToggles);
  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true });
  } else {
    document.addEventListener('DOMContentLoaded', () => {
      observer.observe(document.body, { childList: true, subtree: true });
    });
  }

  window.CijianTheme = Object.freeze({ get: readTheme, set: applyTheme, toggle: toggleTheme });
})();
