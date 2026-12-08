(() => {
  'use strict';

  const SVGNS = 'http://www.w3.org/2000/svg';
  const MOBILE_QUERY = '(max-width: 768px)';

  let initialized = false;
  let hooks = {};
  let mobileMQ = null;
  let shellEl = null;
  let backdropEl = null;
  let tabbarEl = null;
  let dueBadgeEl = null;
  let srLiveEl = null;
  let srFlip = false;
  let srTimer = null;
  let lastOutsideFocus = null;
  const dialogFocusStack = new Map();

  function store() {
    return window.CijianStore;
  }

  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : String(v));
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid == null || kid === false || kid === true) continue;
      el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }

  function icon(name, cls) {
    const s = document.createElementNS(SVGNS, 'svg');
    s.setAttribute('class', 'i' + (cls ? ' ' + cls : ''));
    s.setAttribute('aria-hidden', 'true');
    const u = document.createElementNS(SVGNS, 'use');
    u.setAttribute('href', '#i-' + name);
    s.append(u);
    return s;
  }

  function ensureViewportFitCover() {
    const meta = document.querySelector('meta[name="viewport"]');
    if (!meta) return;
    const content = meta.getAttribute('content') || '';
    if (!content.includes('viewport-fit')) {
      meta.setAttribute('content', content.replace(/,\s*$/, '') + ', viewport-fit=cover');
    }
  }

  function ensureSrLive() {
    if (srLiveEl && srLiveEl.isConnected) return srLiveEl;
    srLiveEl = document.getElementById('sr-live');
    if (!srLiveEl) {
      srLiveEl = h('div', {
        id: 'sr-live',
        class: 'sr-only',
        role: 'status',
        'aria-live': 'polite',
        'aria-atomic': 'true'
      });
      document.body.append(srLiveEl);
    }
    return srLiveEl;
  }

  function announce(text) {
    const clean = String(text || '').trim();
    if (!clean) return;
    const el = ensureSrLive();
    clearTimeout(srTimer);
    srFlip = !srFlip;
    srTimer = setTimeout(() => {
      el.textContent = clean + (srFlip ? '\u200B' : '');
    }, 35);
  }

  // ================= 1. MOBILE OFF-CANVAS SIDEBAR DRAWER (<= 768px) =================
  function isMobile() {
    return Boolean(mobileMQ?.matches);
  }

  function syncMobileToggleAria(open) {
    if (!isMobile()) return;
    document.querySelectorAll('.side-toggle').forEach(btn => {
      btn.setAttribute('aria-expanded', String(open));
      btn.setAttribute('aria-pressed', String(open));
    });
  }

  function openMobileSidebar() {
    shellEl = hooks.shellEl || shellEl || document.querySelector('.shell');
    if (!shellEl || !isMobile()) return;
    shellEl.classList.add('mobile-side-open');
    backdropEl?.classList.add('is-open');
    backdropEl?.removeAttribute('aria-hidden');
    syncMobileToggleAria(true);
    store()?.sfx?.('toggleOn');
    const firstFocus = shellEl.querySelector('.sidebar [aria-current="true"], .sidebar .side-search, .sidebar a');
    requestAnimationFrame(() => firstFocus?.focus?.({ preventScroll: true }));
  }

  function closeMobileSidebar(restoreToggle = false) {
    shellEl = hooks.shellEl || shellEl || document.querySelector('.shell');
    if (!shellEl || !shellEl.classList.contains('mobile-side-open')) return;
    shellEl.classList.remove('mobile-side-open');
    backdropEl?.classList.remove('is-open');
    backdropEl?.setAttribute('aria-hidden', 'true');
    syncMobileToggleAria(false);
    if (restoreToggle) {
      const btn = document.querySelector('.topbar .side-toggle');
      requestAnimationFrame(() => btn?.focus?.({ preventScroll: true }));
    }
  }

  function toggleMobileSidebar() {
    shellEl = hooks.shellEl || shellEl || document.querySelector('.shell');
    if (!shellEl) return;
    if (shellEl.classList.contains('mobile-side-open')) closeMobileSidebar(true);
    else openMobileSidebar();
  }

  // ================= 2. TOUCH SWIPE GESTURE ENGINE =================
  function hasHorizontalScrollBetween(target, rootEl) {
    let cur = target instanceof Element ? target : null;
    while (cur && cur !== rootEl && cur !== document.body) {
      if (cur.scrollWidth > cur.clientWidth + 10) {
        const ox = getComputedStyle(cur).overflowX;
        if (ox === 'auto' || ox === 'scroll') return true;
      }
      cur = cur.parentElement;
    }
    return false;
  }

  function bindSwipe(el, handlers = {}) {
    if (!el) return () => {};
    let startX = 0, startY = 0, startT = 0, tracking = false;

    const IGNORE_SELECTOR = 'input, textarea, select, [contenteditable="true"], .pos-jump-form, .play-settings, .th-drawer, .sp-list, .rail-list, .ck-forecast-svg';

    const onTouchStart = e => {
      if (e.touches.length !== 1) { tracking = false; return; }
      const target = e.target;
      if (target?.closest?.(IGNORE_SELECTOR)) { tracking = false; return; }
      if (hasHorizontalScrollBetween(target, el)) { tracking = false; return; }
      const t = e.touches[0];
      startX = t.clientX;
      startY = t.clientY;
      startT = performance.now();
      tracking = true;
    };

    const onTouchMove = e => {
      if (!tracking || e.touches.length > 1) tracking = false;
    };

    const onTouchEnd = e => {
      if (!tracking) return;
      tracking = false;
      const dt = performance.now() - startT;
      if (dt > 800) return;
      const sel = window.getSelection?.();
      if (sel && String(sel).trim().length > 0) return;
      const t = e.changedTouches?.[0];
      if (!t) return;
      const dx = t.clientX - startX;
      const dy = t.clientY - startY;
      if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.8) {
        if (dx < 0) handlers.onNext?.();
        else handlers.onPrev?.();
      }
    };

    const onTouchCancel = () => { tracking = false; };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: true });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchCancel, { passive: true });

    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchCancel);
    };
  }

  // ================= 3. MOBILE BOTTOM 5-TAB FROSTED NAVIGATION BAR =================
  function mountMobileNavigation() {
    shellEl = hooks.shellEl || document.querySelector('.shell');
    if (!shellEl) return;

    if (!backdropEl) {
      backdropEl = h('div', {
        class: 'mobile-side-backdrop',
        'aria-hidden': 'true',
        onclick: () => closeMobileSidebar(true)
      });
      shellEl.after(backdropEl);
    }

    if (!tabbarEl) {
      dueBadgeEl = h('span', { class: 'mnav-badge num', id: 'mnav-due-badge' });
      tabbarEl = h('nav', { class: 'mobile-tabbar', 'aria-label': '移动端底部主导航' },
        h('a', { class: 'mnav-item', href: '#/study', 'data-mnav': 'study' },
          icon('book'), h('span', null, '词卡')),
        h('a', { class: 'mnav-item', href: '#/study?deck=due', 'data-mnav': 'review' },
          icon('spark'), h('span', null, '复习'), dueBadgeEl),
        h('button', {
          type: 'button',
          class: 'mnav-item',
          'data-mnav': 'spotlight',
          'aria-label': '打开全局搜索与命令面板',
          onclick: () => {
            closeMobileSidebar(false);
            if (typeof hooks.openSpotlight === 'function') hooks.openSpotlight();
            else if (window.CijianSpotlight) window.CijianSpotlight.open();
            else document.getElementById('open-spotlight')?.click();
          }
        }, icon('search'), h('span', null, '速查')),
        h('a', { class: 'mnav-item', href: '#/lookup', 'data-mnav': 'lookup' },
          icon('list'), h('span', null, '词表')),
        h('a', { class: 'mnav-item', href: '#/mine', 'data-mnav': 'mine' },
          icon('user'), h('span', null, '我的'))
      );
      document.body.append(tabbarEl);
    }

    // Mirror sidebar #nav-due badge text into mobile bottom tab badge automatically
    const sideDue = document.getElementById('nav-due');
    if (sideDue && dueBadgeEl) {
      const syncDueText = () => {
        dueBadgeEl.textContent = sideDue.textContent || '';
      };
      syncDueText();
      const obs = new MutationObserver(syncDueText);
      obs.observe(sideDue, { childList: true, characterData: true, subtree: true });
    }

    // Fallback interactive binding only if #side-goal is not already a native <a href="#/mine">
    const sideGoal = document.getElementById('side-goal');
    if (sideGoal && sideGoal.tagName !== 'A' && !sideGoal.dataset.ckInteractive) {
      sideGoal.dataset.ckInteractive = '1';
      sideGoal.setAttribute('role', 'link');
      sideGoal.setAttribute('tabindex', '0');
      sideGoal.style.cursor = 'pointer';
      const goMine = () => {
        closeMobileSidebar(false);
        if (typeof hooks.navigate === 'function') hooks.navigate('#/mine');
        else location.hash = '#/mine';
      };
      sideGoal.addEventListener('click', goMine);
      sideGoal.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          goMine();
        }
      });
    }
  }

  function syncRoute(routeInfo) {
    closeMobileSidebar(false);
    if (!tabbarEl) return;

    let activeKey = routeInfo?.navKey || '';
    if (!activeKey) {
      const m = location.hash.match(/^#\/(\w+)(?:\?(.*))?$/);
      const name = m ? m[1] : 'study';
      const params = Object.fromEntries(new URLSearchParams(m?.[2] || ''));
      activeKey = (name === 'study' && params.deck === 'due') ? 'review'
        : name === 'lookup' ? 'lookup'
        : name === 'mine' ? 'mine'
        : 'study';
    } else if (activeKey === 'hard' || activeKey === 'fav') {
      activeKey = 'study';
    }

    tabbarEl.querySelectorAll('[data-mnav]').forEach(item => {
      if (item.dataset.mnav === activeKey) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    });

    if (dueBadgeEl) {
      const S = store();
      const dueN = typeof routeInfo?.dueCount === 'number'
        ? routeInfo.dueCount
        : (typeof S?.dueWords === 'function' ? S.dueWords().length : 0);
      dueBadgeEl.textContent = dueN > 0 ? String(dueN) : (document.getElementById('nav-due')?.textContent || '');
    }
  }

  // ================= 4. VISUALVIEWPORT VIRTUAL KEYBOARD ADAPTATION =================
  function setupVisualViewport() {
    const root = document.documentElement;
    const isTextInput = el => {
      if (!el || !(el instanceof HTMLElement)) return false;
      if (el.tagName === 'TEXTAREA' || el.isContentEditable) return true;
      if (el.tagName !== 'INPUT') return false;
      const t = (el.getAttribute('type') || 'text').toLowerCase();
      return !['checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'file', 'color'].includes(t);
    };

    const updateViewport = () => {
      const vv = window.visualViewport;
      const vh = vv ? vv.height : window.innerHeight;
      root.style.setProperty('--vvh', Math.round(vh) + 'px');
      const fullH = window.screen?.availHeight ? Math.min(window.innerHeight, window.screen.availHeight) : window.innerHeight;
      const shrunk = vv ? (Math.max(window.innerHeight, fullH) - vv.height > 105) : false;
      const kbOpen = window.innerWidth <= 960 && shrunk && isTextInput(document.activeElement);
      root.classList.toggle('kb-open', kbOpen);
      if (kbOpen) {
        const target = document.activeElement?.classList?.contains('typing-input')
          ? document.querySelector('.typing-slots, .exam-input')
          : document.activeElement;
        target?.scrollIntoView?.({ block: 'center', behavior: 'instant' });
      }
    };

    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', updateViewport, { passive: true });
      window.visualViewport.addEventListener('scroll', updateViewport, { passive: true });
    }
    window.addEventListener('resize', updateViewport, { passive: true });
    document.addEventListener('focusin', () => setTimeout(updateViewport, 60), { passive: true });
    document.addEventListener('focusout', () => setTimeout(updateViewport, 80), { passive: true });
    updateViewport();
  }

  // ================= 5. DIALOG FOCUS STACK & 'P' KEY PEEK ACCESSIBILITY =================
  function setupDialogFocusManagement() {
    const dlgIds = ['detail', 'editor', 'spotlight', 'lightbox', 'theater', 'shortcuts'];

    document.addEventListener('focusin', e => {
      const t = e.target;
      if (t instanceof HTMLElement && !t.closest('dialog')) {
        lastOutsideFocus = t;
      }
    }, { passive: true });

    document.addEventListener('pointerdown', e => {
      const btn = e.target?.closest?.('button, a, [tabindex], [role="button"]');
      if (btn instanceof HTMLElement && !btn.closest('dialog')) {
        lastOutsideFocus = btn;
      }
    }, { capture: true, passive: true });

    for (const id of dlgIds) {
      const dlg = document.getElementById(id);
      if (!dlg) continue;

      const obs = new MutationObserver(() => {
        if (dlg.open && !dialogFocusStack.has(dlg)) {
          const active = (document.activeElement && document.activeElement !== document.body && !dlg.contains(document.activeElement))
            ? document.activeElement
            : lastOutsideFocus;
          dialogFocusStack.set(dlg, active || null);
        }
      });
      obs.observe(dlg, { attributes: true, attributeFilter: ['open'] });

      dlg.addEventListener('close', () => {
        const opener = dialogFocusStack.get(dlg);
        dialogFocusStack.delete(dlg);
        requestAnimationFrame(() => {
          const anyStillOpen = dlgIds.some(otherId => document.getElementById(otherId)?.open);
          if (anyStillOpen) {
            if (opener && opener.isConnected && opener.closest('dialog[open]')) {
              opener.focus({ preventScroll: true });
            }
            return;
          }
          if (document.activeElement && document.activeElement !== document.body && document.activeElement.id !== 'view') {
            return; // Respect explicit focus restoration (e.g. detailDlg returnFocus)
          }
          if (opener && opener.isConnected && opener.offsetParent !== null) {
            opener.focus({ preventScroll: true });
          } else {
            document.getElementById('view')?.focus?.({ preventScroll: true });
          }
        });
      });
    }
  }

  function setupMobileSidebarAndKeyboardHooks() {
    mobileMQ = window.matchMedia(MOBILE_QUERY);
    mobileMQ.addEventListener('change', () => {
      if (!mobileMQ.matches) closeMobileSidebar(false);
    });

    // Intercept .side-toggle clicks ONLY on mobile <= 768px so desktop S.opts.sidebar is never overwritten
    document.addEventListener('click', e => {
      if (!isMobile()) return;
      const toggleBtn = e.target?.closest?.('.side-toggle');
      if (toggleBtn) {
        e.preventDefault();
        e.stopImmediatePropagation();
        toggleMobileSidebar();
        return;
      }
      const inSidebarAction = e.target?.closest?.('.sidebar .sch-item, .sidebar .side-nav a, .sidebar #side-goal, .sidebar .brand, .sidebar #open-spotlight, .sidebar #open-help');
      if (inSidebarAction) {
        requestAnimationFrame(() => closeMobileSidebar(false));
      }
    }, true);

    // Swipe left on open mobile sidebar to dismiss
    const sidebarEl = document.querySelector('.sidebar');
    if (sidebarEl) {
      bindSwipe(sidebarEl, { onNext: () => closeMobileSidebar(true) });
    }

    // Global keyboard enhancements: Esc closes mobile drawer; 'P' peeks masked card / detail / theater content
    document.addEventListener('keydown', e => {
      if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === 'Escape' && shellEl?.classList.contains('mobile-side-open')) {
        const anyDlgOpen = Boolean(document.querySelector('dialog[open]'));
        if (!anyDlgOpen) {
          e.preventDefault();
          closeMobileSidebar(true);
          return;
        }
      }

      if ((e.key === 'p' || e.key === 'P') && !e.target?.closest?.('input, textarea, select, [contenteditable="true"]')) {
        const blockingDlg = ['editor', 'spotlight', 'lightbox', 'shortcuts'].some(id => document.getElementById(id)?.open);
        if (blockingDlg) return;

        const detailOpen = document.getElementById('detail')?.open;
        if (detailOpen) {
          const dBody = document.querySelector('#detail .d-body.blur-w, #detail .d-body.blur-m');
          if (dBody) {
            e.preventDefault();
            const on = dBody.classList.toggle('is-peek-all');
            store()?.sfx?.(on ? 'toggleOn' : 'toggleOff');
            announce(on ? '已临时显示详情遮挡内容' : '已恢复遮挡');
          }
          return;
        }

        const theaterOpen = document.getElementById('theater')?.open;
        if (theaterOpen) {
          const thStage = document.querySelector('#theater .th-stage.th-blur-w, #theater .th-stage.th-blur-m');
          if (thStage) {
            e.preventDefault();
            const on = thStage.classList.toggle('is-peek-all');
            store()?.sfx?.(on ? 'toggleOn' : 'toggleOff');
            announce(on ? '已临时显示当前词遮挡内容' : '已恢复遮挡');
          }
          return;
        }

        const maskedCard = document.querySelector('.study-stage .card.blur-w, .study-stage .card.blur-m');
        if (maskedCard) {
          e.preventDefault();
          const on = maskedCard.classList.toggle('is-peek-all');
          store()?.sfx?.(on ? 'toggleOn' : 'toggleOff');
          announce(on ? '已临时显示当前词遮挡内容' : '已恢复遮挡');
        }
      }
    });

    window.addEventListener('hashchange', () => syncRoute());
  }

  function init(nextHooks = {}) {
    hooks = Object.assign({}, hooks, nextHooks);
    if (initialized) {
      syncRoute();
      return;
    }
    initialized = true;
    ensureViewportFitCover();
    ensureSrLive();
    mountMobileNavigation();
    setupMobileSidebarAndKeyboardHooks();
    setupVisualViewport();
    setupDialogFocusManagement();
    syncRoute();
  }

  window.CijianTouchA11y = Object.freeze({
    init,
    syncRoute,
    bindSwipe,
    announce,
    openMobileSidebar,
    closeMobileSidebar
  });
})();
