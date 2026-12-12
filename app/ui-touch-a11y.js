(() => {
  'use strict';

  const SVGNS = 'http://www.w3.org/2000/svg';
  const MOBILE_QUERY = '(max-width: 768px)';

  let initialized = false;
  let hooks = {};
  let mobileMQ = null;
  let shellEl = null;
  let sidebarEl = null;
  let workspaceEl = null;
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

  function setInert(el, on) {
    if (!el) return;
    el.inert = Boolean(on);
    if (on) el.setAttribute('aria-hidden', 'true');
    else el.removeAttribute('aria-hidden');
  }

  // ================= 1. SIDEBAR & WORD-RAIL INERT / DIALOG ACCESSIBILITY =================
  function isMobile() {
    return Boolean(mobileMQ?.matches);
  }

  function syncSidebarInert() {
    shellEl = hooks.shellEl || shellEl || document.querySelector('.shell');
    sidebarEl = sidebarEl || shellEl?.querySelector('.sidebar');
    workspaceEl = workspaceEl || document.getElementById('view') || shellEl?.querySelector('.workspace');
    if (!shellEl || !sidebarEl) return;

    const mobile = isMobile();
    const drawerOpen = mobile && shellEl.classList.contains('mobile-side-open');
    const desktopCollapsed = !mobile && shellEl.classList.contains('side-collapsed');

    // The rail becomes a modal drawer at 1200px, earlier than the mobile sidebar.
    const railOpen = !drawerOpen && Boolean(workspaceEl?.querySelector('.study-split.rail-drawer-open'));
    const sidebarHidden = desktopCollapsed || (mobile && !drawerOpen) || railOpen;
    setInert(sidebarEl, sidebarHidden);

    if (drawerOpen) {
      sidebarEl.setAttribute('role', 'dialog');
      sidebarEl.setAttribute('aria-modal', 'true');
      sidebarEl.setAttribute('aria-label', '章节目录与导航');
    } else {
      sidebarEl.removeAttribute('role');
      sidebarEl.removeAttribute('aria-modal');
      sidebarEl.setAttribute('aria-label', '主侧栏');
    }

    // Lock background workspace & mobile tabbar whenever off-canvas sidebar drawer is open
    if (drawerOpen) {
      setInert(workspaceEl, true);
      setInert(tabbarEl, true);
    } else if (railOpen) {
      // Keep workspace interactive so .word-rail inside it stays interactive, inert its sibling panes + tabbar
      setInert(workspaceEl, false);
      setInert(document.querySelector('.workspace > .topbar'), true);
      setInert(document.querySelector('.study-stage'), true);
      setInert(tabbarEl, true);
      const rail = document.querySelector('.word-rail');
      if (rail) {
        rail.setAttribute('role', 'dialog');
        rail.setAttribute('aria-modal', 'true');
      }
    } else {
      setInert(workspaceEl, false);
      setInert(document.querySelector('.workspace > .topbar'), false);
      setInert(document.querySelector('.study-stage'), false);
      setInert(tabbarEl, false);
      const rail = document.querySelector('.word-rail');
      if (rail) {
        rail.removeAttribute('role');
        rail.removeAttribute('aria-modal');
      }
    }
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
    syncSidebarInert();
    store()?.sfx?.('toggleOn');
    // The first frame can still have visibility:hidden during the slide-in.
    const focusSearch = () => {
      if (!shellEl.classList.contains('mobile-side-open') || sidebarEl.contains(document.activeElement)) return;
      sidebarEl.querySelector('.side-search')?.focus({ preventScroll: true });
    };
    requestAnimationFrame(focusSearch);
    const slide = sidebarEl.getAnimations?.().find(a => a.transitionProperty === 'visibility');
    slide?.finished.then(focusSearch, () => {});
  }

  function closeMobileSidebar(restoreToggle = false) {
    shellEl = hooks.shellEl || shellEl || document.querySelector('.shell');
    if (!shellEl || !shellEl.classList.contains('mobile-side-open')) return;
    shellEl.classList.remove('mobile-side-open');
    backdropEl?.classList.remove('is-open');
    backdropEl?.setAttribute('aria-hidden', 'true');
    syncMobileToggleAria(false);
    syncSidebarInert();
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

  // ================= 2. EDGE-SAFE TOUCH SWIPE GESTURE ENGINE =================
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
    const EDGE_GUARD = 24; // Avoid fighting iOS/Android system back-navigation edge swipes

    const IGNORE_SELECTOR = 'input, textarea, select, [contenteditable="true"], .pos-jump-form, .play-settings, .th-drawer, .th-settings-panel, .sp-list, .rail-list, .ck-forecast-svg, .peek-hold-btn';

    const onTouchStart = e => {
      if (e.touches.length !== 1) { tracking = false; return; }
      const target = e.target;
      if (target?.closest?.(IGNORE_SELECTOR)) { tracking = false; return; }
      if (hasHorizontalScrollBetween(target, el)) { tracking = false; return; }
      const t = e.touches[0];
      if (!handlers.allowEdge && (t.clientX < EDGE_GUARD || t.clientX > window.innerWidth - EDGE_GUARD)) {
        tracking = false;
        return;
      }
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
    sidebarEl = shellEl.querySelector('.sidebar');
    workspaceEl = document.getElementById('view') || shellEl.querySelector('.workspace');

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

    // Observe .shell class changes (side-collapsed / mobile-side-open) & #view rail-drawer-open for inert sync
    const shellObs = new MutationObserver(() => syncSidebarInert());
    shellObs.observe(shellEl, { attributes: true, attributeFilter: ['class'] });
    if (workspaceEl) {
      const viewObs = new MutationObserver(records => {
        if (records.some(r => r.target.matches('.study-split'))) syncSidebarInert();
      });
      viewObs.observe(workspaceEl, { subtree: true, attributes: true, attributeFilter: ['class'] });
    }

    // Mirror sidebar #nav-due badge text into mobile bottom tab badge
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
    syncSidebarInert();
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

  // ================= 4. VISUALVIEWPORT VIRTUAL KEYBOARD ADAPTATION (Zero Scroll-Fighting!) =================
  function setupVisualViewport() {
    const root = document.documentElement;
    let prevKbOpen = false;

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
      // ONLY center input on the rising edge when the soft keyboard opens — never hijack manual user scrolling!
      if (kbOpen && !prevKbOpen) {
        const target = document.activeElement?.classList?.contains('typing-input')
          ? document.querySelector('.typing-slots, .exam-input')
          : document.activeElement;
        target?.scrollIntoView?.({ block: 'center', behavior: 'instant' });
      }
      prevKbOpen = kbOpen;
    };

    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', updateViewport, { passive: true });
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
            return;
          }
          if (opener && opener.isConnected && opener.offsetParent !== null && !opener.closest('[inert]')) {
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
      syncSidebarInert();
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
    const side = document.querySelector('.sidebar');
    if (side) {
      bindSwipe(side, { allowEdge: true, onNext: () => closeMobileSidebar(true) });
    }

    // Global keyboard enhancements: Esc closes mobile drawer/rail; 'P' peeks masked Lookup table (and falls back cleanly if app.js didn't handle)
    document.addEventListener('keydown', e => {
      if (e.defaultPrevented || e.isComposing || e.key === 'Process' || e.keyCode === 229 || e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === 'Escape') {
        const anyDlgOpen = Boolean(document.querySelector('dialog[open]'));
        if (!anyDlgOpen) {
          if (shellEl?.classList.contains('mobile-side-open')) {
            e.preventDefault();
            closeMobileSidebar(true);
            return;
          }
          const railClose = document.querySelector('.study-split.rail-drawer-open .rail-drawer-close');
          if (railClose) {
            e.preventDefault();
            railClose.click();
            return;
          }
        }
      }

      if ((e.key === 'p' || e.key === 'P') && !e.target?.closest?.('input, textarea, select, [contenteditable="true"]')) {
        const blockingDlg = ['editor', 'spotlight', 'lightbox', 'shortcuts'].some(id => document.getElementById(id)?.open);
        if (blockingDlg) return;

        // Lookup table whole-page peek (#/lookup)
        const maskedList = document.querySelector('#view .list.mask-w, #view .list.mask-m');
        if (maskedList && !document.getElementById('detail')?.open && !document.getElementById('theater')?.open) {
          e.preventDefault();
          const on = maskedList.classList.toggle('is-peek-all');
          store()?.sfx?.(on ? 'toggleOn' : 'toggleOff');
          announce(on ? '已临时显示词表遮挡列' : '已恢复词表遮挡');
          return;
        }

        // Fallback peek for Detail / Theater / Study Card only when app.js hold-to-peek hasn't handled it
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

  // CSS blur only changes the pixels. Mirror the hidden text in the accessibility
  // tree, keeping speech, note, chapter and other controls available throughout.
  function setupAnswerMasks() {
    const previous = new WeakMap();
    const panels = '.card, .d-body, .th-stage, .list, .word-rail';

    function sync(panel) {
      if (!panel?.isConnected) return;
      // Restore attributes before applying the new state, including single-item
      // reveals and toggling a whole card while a reference panel is detached.
      for (const [el, name, value] of previous.get(panel) || []) {
        if (value === null) el.removeAttribute(name);
        else el.setAttribute(name, value);
      }
      previous.delete(panel);
      if (panel.classList.contains('is-peek-all')) return;
      const changed = [];
      function set(el, name, value) {
        if (!el || el.getAttribute(name) === value) return;
        changed.push([el, name, el.getAttribute(name)]);
        el.setAttribute(name, value);
      }
      function hide(selector) {
        for (const el of panel.querySelectorAll(selector)) set(el, 'aria-hidden', 'true');
      }
      // A heading also names its card/dialog via aria-labelledby. Keep the
      // heading, and hide only the text. Table IPA may share a <small> with a button.
      function concealText(el) {
        for (const child of Array.from(el.childNodes)) {
          if (child.nodeType === Node.TEXT_NODE && child.data) {
            const span = document.createElement('span');
            span.className = 'masked-text';
            child.replaceWith(span);
            span.append(child);
            set(span, 'aria-hidden', 'true');
          } else if (child.classList?.contains('masked-text')) {
            set(child, 'aria-hidden', 'true');
          }
        }
      }

      if (panel.matches('.blur-w, .th-blur-w')) {
        const heading = panel.querySelector('.headword:not(.is-peek), .th-word:not(.is-peek)');
        if (heading) {
          concealText(heading);
          set(heading, 'lang', 'zh-CN');
          set(heading, 'aria-label', '英文已遮挡，按 P 查看');
        }
        hide('.pron:not(.is-peek) :is(.ipa, .uk-ipa), .us-alt-badge:not(.is-peek), .def:not(.is-peek), .cloze-tok:not(.is-peek), .th-ipa:not(.is-peek), .th-uk-ipa:not(.is-peek)');
        hide('.rel-strip:not(.is-peek) .rel-chip :is(b, small)');
      }
      if (panel.matches('.blur-m, .th-blur-m')) {
        hide('.meaning-row:not(.is-peek) .meaning, .note-card:not(.is-empty):not(.is-peek) .note-text, .th-meaning:not(.is-peek)');
        hide(':is(.colloc-list li, .example, .th-colloc):not(.is-peek) .zh:not(.is-peek)');
      }
      if (panel.matches('.card')) hide('.pron.typing-ipa-mask:not(.is-peek) :is(.ipa, .uk-ipa)');
      if (panel.matches('.mask-w')) {
        hide('td.w:not(.is-peek) b');
        for (const ipa of panel.querySelectorAll('td.w:not(.is-peek) small')) concealText(ipa);
      }
      if (panel.matches('.mask-m')) hide('td.m:not(.is-peek) .txt');
      if (panel.matches('.mask-w, .mask-m')) hide('td.note:not(.is-peek) .note-txt');
      if (panel.matches('.blur-rail-w .word-rail')) {
        for (const row of panel.querySelectorAll('.rail-item:not(.is-peek)')) {
          const label = '第 ' + row.querySelector('.rn').textContent + ' 词';
          set(row.querySelector('.rw'), 'aria-hidden', 'true');
          set(row.querySelector('.rail-main'), 'aria-label', label + '，英文已遮挡');
          set(row.querySelector('.rail-spk'), 'aria-label', '播放' + label + '发音');
        }
      }
      if (changed.length) previous.set(panel, changed);
    }

    // Batch changes by panel. A card flip or audio indicator must not rescan
    // hundreds of words in the rail. Only class changes that affect masks matter.
    const observe = new MutationObserver(records => {
      const dirty = new Set();
      for (const { type, target, oldValue, addedNodes } of records) {
        if (type === 'attributes') {
          const before = (oldValue || '').split(/\s+/);
          const toggled = name => before.includes(name) !== target.classList.contains(name);
          if (toggled('blur-rail-w')) dirty.add(target.querySelector('.word-rail'));
          if (toggled('is-peek') || toggled('is-peek-all') || toggled('typing-ipa-mask')) {
            dirty.add(target.closest(panels));
          }
        } else if (target.matches('.rail-list, .reference-panel')) {
          dirty.add(target.closest(panels));
        } else if (target.id === 'detail') {
          dirty.add(target.querySelector('.d-body'));
        } else {
          for (const el of addedNodes) {
            if (el.matches?.('.card, .list, .th-stage')) dirty.add(el);
          }
        }
      }
      dirty.forEach(sync);
    });
    for (const el of document.querySelectorAll('#view, #detail, #theater')) {
      observe.observe(el, { childList: true, subtree: true, attributeFilter: ['class'], attributeOldValue: true });
      el.querySelectorAll(panels).forEach(sync);
    }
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
    setupAnswerMasks();
    syncSidebarInert();
    syncRoute();
  }

  window.CijianTouchA11y = Object.freeze({
    init,
    syncRoute,
    syncSidebarInert,
    bindSwipe,
    announce,
    openMobileSidebar,
    closeMobileSidebar
  });
})();
