(() => {
  'use strict';

  const S = window.CijianStore;
  if (!S) {
    const bootEl = document.getElementById('boot');
    if (bootEl) {
      bootEl.textContent = '核心数据模块加载失败，请刷新页面重试（如为离线压缩包，请完整解压后再打开）。';
    }
    return;
  }
  const E = () => window.CijianEngine || null;
  const SP = () => window.CijianSpotlight || null;
  const CK = () => window.CijianCockpit || null;
  const TA = () => window.CijianTouchA11y || null;
  let desktop;

  const view = document.getElementById('view');
  const shellEl = document.querySelector('.shell');
  const drawerActive = () => shellEl.classList.contains('mobile-side-open') || Boolean(view.querySelector('.rail-drawer-open'));
  document.querySelector('.skip')?.addEventListener('click', e => {
    e.preventDefault();
    view.focus();
  });
  const storageBannerEl = document.getElementById('storage-banner');
  const detailDlg = document.getElementById('detail');
  const editorDlg = document.getElementById('editor');
  const spotlightDlg = document.getElementById('spotlight');
  const lightboxDlg = document.getElementById('lightbox');
  const theaterDlg = document.getElementById('theater');
  const shortcutsDlg = document.getElementById('shortcuts');
  const sideChapters = document.getElementById('side-chapters');
  const sideGoal = document.getElementById('side-goal');
  const navTotal = document.getElementById('nav-total');
  const navDue = document.getElementById('nav-due');
  const navHard = document.getElementById('nav-hard');
  const navLeech = document.getElementById('nav-leech');
  const navFav = document.getElementById('nav-fav');
  const sideChCount = document.getElementById('side-ch-count');
  const toastEl = document.getElementById('toast');
  const PAGE_SIZE = 50;
  const SVGNS = 'http://www.w3.org/2000/svg';
  const isMac = /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);
  const MOD = isMac ? '⌘' : 'Ctrl';
  const spKbd = document.querySelector('#open-spotlight kbd');
  if (spKbd && isMac) spKbd.textContent = '⌘ K';
  let onLookupSlash = null;
  let onTheaterClosed = null;
  let onDetailClosed = null;
  let onRatingUndone = null;
  let onExternalSync = null;
  let cancelStudyTimers = null;
  let wordLowerMap = null;
  let wordLowerMapLen = -1;
  const prefetchedEnAudio = new Set();

  function isTypingBlocked(e) {
    return Boolean(e && (e.isComposing || e.key === 'Process' || e.keyCode === 229 || e.target?.closest?.('[contenteditable="true"]')));
  }
  function isInputTarget(el) {
    return Boolean(el?.closest?.('input:not(.typing-input), textarea, select, [contenteditable="true"]'));
  }
  function isAnyInputTarget(el) {
    return Boolean(el?.closest?.('input, textarea, select, [contenteditable="true"]'));
  }
  function getWordByLower(str) {
    if (!str) return null;
    if (!wordLowerMap || wordLowerMapLen !== S.words.length) {
      wordLowerMap = new Map();
      for (const w of S.words) {
        if (w?.word) wordLowerMap.set(w.word.toLowerCase(), w);
      }
      wordLowerMapLen = S.words.length;
    }
    return wordLowerMap.get(String(str).trim().toLowerCase()) || null;
  }
  function setSafeBgImage(el, rawUrl) {
    if (!el) return;
    if (!rawUrl || typeof rawUrl !== 'string') { el.style.backgroundImage = ''; return; }
    const trimmed = rawUrl.trim();
    if (!trimmed || /^(?:javascript|vbscript):/i.test(trimmed)) { el.style.backgroundImage = ''; return; }
    const safe = trimmed.replace(/["\\()\r\n]/g, ch => encodeURIComponent(ch));
    el.style.backgroundImage = `url("${safe}")`;
  }
  function prefetchEnglishAudio(items, curIdx, count = 2) {
    if (location.protocol === 'file:' || !Array.isArray(items) || !items.length) return;
    for (let k = 1; k <= count; k++) {
      const nw = items[curIdx + k];
      if (!nw) break;
      const url = S.zhAudio?.()?.englishUrl?.(nw) || S.mediaUrl(nw.audioUrl);
      if (!url || url.startsWith('file:') || prefetchedEnAudio.has(url)) continue;
      if (prefetchedEnAudio.size >= 500) prefetchedEnAudio.clear();
      prefetchedEnAudio.add(url);
      fetch(url, { cache: 'force-cache' }).catch(() => { prefetchedEnAudio.delete(url); });
    }
  }
  function callRateWord(wordId, rating, meta = {}) {
    const cleanMeta = Object.assign({}, meta);
    if (cleanMeta.confusedWordId && !cleanMeta.confusedWithId) cleanMeta.confusedWithId = cleanMeta.confusedWordId;
    if (cleanMeta.confusedWithId && !cleanMeta.confusedWordId) cleanMeta.confusedWordId = cleanMeta.confusedWithId;
    return S.rateWord(wordId, rating, false, cleanMeta);
  }
  function playWordCompat(w, withZhOrOpts) {
    if (!w) return Promise.resolve(false);
    try {
      if (withZhOrOpts && typeof withZhOrOpts === 'object') {
        const res = S.playWord(w, withZhOrOpts);
        return Promise.resolve(res).catch(() => false);
      }
      const res = S.playWord(w, withZhOrOpts);
      return Promise.resolve(res).catch(() => false);
    } catch (_) {
      return Promise.resolve(false);
    }
  }

  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : String(v));
    }
    append(el, kids);
    return el;
  }
  function append(el, kids) {
    for (const kid of kids.flat(Infinity)) {
      if (kid == null || kid === false) continue;
      el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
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
  function shuffleArr(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  function setIcon(btn, name) { btn?.querySelector('use')?.setAttribute('href', '#i-' + name); }
  function eqBars() { return h('span', { class: 'eq', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')); }

  let toastTimer, coveredMessage = '';
  // Remove the answer from pending feedback without moving focus or
  // shortening the time available for Undo. Update the live region as well.
  function coverFeedback() {
    if (!coveredMessage) return;
    const msg = coveredMessage;
    coveredMessage = '';
    (toastEl.querySelector('.toast-msg') || toastEl).textContent = msg;
    if (!toastEl.hidden) TA()?.announce?.(msg);
  }
  function hideToast() {
    clearTimeout(toastTimer);
    try { if (typeof toastEl.hidePopover === 'function' && toastEl.matches(':popover-open')) toastEl.hidePopover(); } catch (_) {}
    toastEl.hidden = true;
    toastEl.classList.remove('has-action');
  }
  function toast(message, actionOpts = null) {
    coveredMessage = actionOpts?.covered && actionOpts.covered !== message ? actionOpts.covered : '';
    const hasAction = Boolean(actionOpts && typeof actionOpts.onClick === 'function' && actionOpts.label);
    if (hasAction) {
      const actBtn = h('button', {
        type: 'button',
        class: 'toast-action',
        'data-sfx': 'none',
        onclick: e => {
          e.stopPropagation();
          hideToast();
          try { actionOpts.onClick(); } catch (_) {}
        }
      }, actionOpts.label);
      toastEl.replaceChildren(h('span', { class: 'toast-msg' }, message), actBtn);
      toastEl.classList.add('has-action');
    } else {
      toastEl.textContent = message;
      toastEl.classList.remove('has-action');
    }
    toastEl.hidden = false;
    TA()?.announce?.(message);
    try {
      if (typeof toastEl.showPopover === 'function') {
        if (toastEl.matches(':popover-open')) toastEl.hidePopover();
        toastEl.showPopover();
      }
    } catch (_) {}
    clearTimeout(toastTimer);
    const dur = Number.isFinite(actionOpts?.durationMs) ? actionOpts.durationMs : (hasAction ? 4400 : 2600);
    toastTimer = setTimeout(hideToast, dur);
  }

  let storageBannerDismissed = false;
  function syncStorageBanner(errEvent = null) {
    if (!storageBannerEl) return;
    const st = typeof S.storageStatus === 'function' ? (S.storageStatus() || {}) : { persistent: true, quotaExceeded: false, quarantined: false };
    const hasQuota = Boolean(st.quotaExceeded || errEvent?.type === 'quota');
    const hasQuarantine = Boolean(
      (Array.isArray(st.quarantined) ? st.quarantined.length > 0 : st.quarantined)
      || errEvent?.type === 'corrupt'
      || errEvent?.type === 'quarantined'
    );
    const nonPersistent = st.persistent === false || errEvent?.type === 'blocked';
    if (errEvent) storageBannerDismissed = false;
    if (storageBannerDismissed || (!hasQuota && !hasQuarantine && !nonPersistent)) {
      storageBannerEl.hidden = true;
      storageBannerEl.classList.remove('is-error', 'is-warn');
      return;
    }
    const isErr = hasQuota || hasQuarantine;
    const msg = hasQuota
      ? '浏览器本地存储空间已满，新学习记录可能无法持久保存，请立即导出 JSON 备份。'
      : hasQuarantine
        ? '检测到部分损坏的本地记录，已自动隔离保护（未覆盖原始备份），建议导出并检查数据。'
        : '当前处于无痕或存储受限模式，关闭页面后学习进度将丢失，建议及时导出备份。';
    storageBannerEl.classList.toggle('is-error', isErr);
    storageBannerEl.classList.toggle('is-warn', !isErr);
    storageBannerEl.replaceChildren(
      h('span', { class: 'sb-msg' }, msg),
      h('div', { class: 'sb-acts' },
        h('button', {
          type: 'button',
          class: 'btn quiet',
          style: 'height:28px;padding:0 .65rem;font-size:.78rem',
          onclick: () => { S.exportAllBackup?.(); toast('已导出 JSON 备份'); }
        }, icon('download', 'xs'), '导出备份'),
        h('button', {
          type: 'button',
          class: 'icon-btn bare',
          style: 'width:28px;height:28px',
          'aria-label': '关闭存储提醒',
          onclick: () => { storageBannerDismissed = true; storageBannerEl.hidden = true; }
        }, icon('close', 'xs'))));
    storageBannerEl.hidden = false;
  }

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const pad2 = S.pad2 || (n => String(n).padStart(2, '0'));
  const pad3 = n => String(n).padStart(3, '0');
  const fmt = n => Number(n || 0).toLocaleString('en-US');

  async function copyText(str, label = '已复制', hideValue = false) {
    let ok = false;
    if (navigator.clipboard?.writeText) {
      try { await navigator.clipboard.writeText(str); ok = true; } catch (_) {}
    }
    if (!ok) {
      // Fallback for file:// offline packages & non-HTTPS LAN URLs where navigator.clipboard is restricted
      try {
        const prevFocus = document.activeElement;
        const ta = document.createElement('textarea');
        ta.value = String(str ?? '');
        ta.setAttribute('readonly', '');
        ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;pointer-events:none';
        document.body.append(ta);
        ta.select();
        ta.setSelectionRange(0, ta.value.length);
        ok = Boolean(document.execCommand && document.execCommand('copy'));
        ta.remove();
        if (prevFocus && prevFocus.isConnected && typeof prevFocus.focus === 'function') {
          prevFocus.focus({ preventScroll: true });
        }
      } catch (_) { ok = false; }
    }
    if (ok) { S.sfx('star'); toast(hideValue || S.opts.hideWord ? label : label + '：' + str, { covered: label }); }
    else { S.sfx('error'); toast('复制失败，请手动选中复制'); }
  }

  function highlight(text, q) {
    const src = String(text || '');
    if (!q) return src;
    const i = src.toLowerCase().indexOf(q);
    if (i < 0) return src;
    return [src.slice(0, i), h('mark', null, src.slice(i, i + q.length)), src.slice(i + q.length)];
  }

  // Fallback regex blanker used only when plain string redaction is explicitly required (e.g. Lightbox / Typing fallback)
  const BLANK_IRREG = {
    goose: ['geese'], foot: ['feet'], tooth: ['teeth'], mouse: ['mice'], louse: ['lice'],
    woman: ['women'], child: ['children'], ox: ['oxen'], person: ['people'],
    datum: ['data'], medium: ['media'], criterion: ['criteria'], phenomenon: ['phenomena'],
    fungus: ['fungi'], alga: ['algae'], cactus: ['cacti'], radius: ['radii'],
    nucleus: ['nuclei'], syllabus: ['syllabi'], focus: ['foci'], stimulus: ['stimuli'],
    alumnus: ['alumni'], analysis: ['analyses'], basis: ['bases'], crisis: ['crises'],
    thesis: ['theses'], hypothesis: ['hypotheses'], axis: ['axes'], oasis: ['oases'],
    volcano: ['volcanic'], die: ['dying'], lie: ['lying'], tie: ['tying']
  };
  function blankWord(text, word, wordObj = null) {
    if (!text || !word) return text;
    if (E()?.spelling?.tokenizeCloze) {
      const wObj = wordObj || getWordByLower(word);
      const toks = E().spelling.tokenizeCloze(text, word, {
        maskRootStems: true,
        extraAlts: wObj && S.altSpellingsOf ? S.altSpellingsOf(wObj) : [],
        wordObj: wObj || undefined
      });
      return toks.map(t => (t.mask ? '_____' : t.text)).join('');
    }
    const w = word.trim(), wl = w.toLowerCase();
    const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const parts = [esc(w) + "[a-zA-Z']*"];
    if (!wl.includes(' ') && !wl.includes('-') && wl.length >= 3) {
      if (BLANK_IRREG[wl]) for (const alt of BLANK_IRREG[wl]) parts.push(esc(alt) + "[a-zA-Z']*");
      if (wl.length >= 3 && /[^aeiou]y$/i.test(wl)) parts.push(esc(wl.slice(0, -1)) + 'i(?:es|ed|er|ers|est|ly|ng|fication|fications)?');
      if (wl.length >= 4 && wl.endsWith('e') && !/(?:ee|oe|ye)$/i.test(wl)) {
        parts.push(esc(wl.slice(0, -1)) + '(?:ing|ed|es|er|ers|or|ors|al|ally|ic|ical|ion|ions|ation|ations|ive|ively|able|ible|ance|ence|ant|ent|ist|ism|ise|ize|ised|ized|ising|izing)');
      }
      if (wl.length >= 4 && wl.endsWith('ce')) parts.push(esc(wl.slice(0, -2)) + 'ci(?:al|ally)');
      if (wl.length >= 4 && wl.endsWith('f')) parts.push(esc(wl.slice(0, -1)) + 'ves');
      if (wl.length >= 4 && wl.endsWith('fe')) parts.push(esc(wl.slice(0, -2)) + 'ves');
      if (wl.length >= 5 && wl.endsWith('man')) parts.push(esc(wl.slice(0, -3)) + 'men');
      if (wl.length >= 5 && wl.endsWith('o')) parts.push(esc(wl.slice(0, -1)) + 'ic[a-zA-Z]*');
    }
    return text.replace(new RegExp('\\b(?:' + parts.join('|') + ')\\b', 'ig'), '_____');
  }

  // Non-destructive root-stem-safe token renderer:
  // - In hard-blank mode (Typing dictation): replaces target & root stems with a clean blank slot so zero letters leak.
  // - In soft-mask mode (Card / Theater / Detail with blur-w): wraps matched tokens in <span class="cloze-tok">original</span>
  //   so CSS redacts them AND clicking / pressing 'P' (.is-peek / .is-peek-all) reveals the real inflected word!
  function renderMaskedText(text, w, mode = 'none') {
    const src = String(text || '');
    if (!src || !w || mode === 'none') return src;
    if (E()?.spelling?.tokenizeCloze) {
      const toks = E().spelling.tokenizeCloze(src, w.word, {
        maskRootStems: true,
        extraAlts: S.altSpellingsOf ? S.altSpellingsOf(w) : [],
        wordObj: w
      });
      if (mode === 'accent') return toks.map(t => t.mask ? h('strong', null, t.text) : t.text);
      if (mode === 'hard') {
        return toks.map(t => (t.mask ? h('span', { class: 'cloze-blank is-empty', 'aria-label': '待拼写空白' }, '_____') : t.text));
      }
      return toks.map(t => (t.mask ? h('span', { class: 'cloze-tok' }, t.text) : t.text));
    }
    return mode === 'accent' ? src : blankWord(src, w.word, w);
  }

  function fmtRate(r) { const n = Number(r || 1); return (Number.isInteger(n) ? n.toFixed(1) : String(n)) + '×'; }
  function inlineJump(triggerEl, curNum, total, onGo) {
    const input = h('input', { type: 'number', class: 'pos-jump-input num', min: '1', max: String(total), value: String(curNum), 'aria-label': `输入 1 到 ${total} 之间的序号` });
    const form = h('form', { class: 'pos-jump-form', onsubmit: e => {
      e.preventDefault();
      const n = input.valueAsNumber;
      if (Number.isInteger(n) && n >= 1 && n <= total) { done = true; form.replaceWith(triggerEl); onGo(n); }
      else { S.sfx('error'); input.select(); }
    } }, input, h('span', { class: 'num' }, '/ ' + total));
    let done = false;
    const cancel = () => { if (done) return; done = true; form.replaceWith(triggerEl); };
    input.addEventListener('keydown', e => {
      e.stopPropagation();
      if (isTypingBlocked(e)) return;
      if (e.key === 'Escape') { e.preventDefault(); cancel(); triggerEl.focus(); }
    });
    input.addEventListener('blur', () => setTimeout(cancel, 120));
    triggerEl.replaceWith(form);
    input.focus();
    input.select();
  }

  function meaningNode(w, cls = 'meaning') {
    const wrap = h('p', { class: cls });
    const groups = S.meaningGroups(w);
    for (const g of groups) {
      const senses = S.splitGlosses(g.text).map(s => s.trim()).filter(Boolean);
      wrap.append(h('span', { class: 'mgroup' }, g.pos ? h('span', { class: 'pos' }, g.pos) : null, senses.map(s => h('span', { class: 'sense' }, s))));
    }
    if (!groups.length) wrap.textContent = '暂无中文释义';
    return wrap;
  }

  // Famous IELTS listening UK-vs-US pronunciation traps (shown subtly beside US IPA)
  const UK_IPA_HINTS = {
    herb: '/hɜːb/', clerk: '/klɑːk/', schedule: '/ˈʃɛdʒuːl/', laboratory: '/ləˈbɒrətri/',
    garage: '/ˈɡærɑːʒ/', vitamin: '/ˈvɪtəmɪn/', dynasty: '/ˈdɪnəsti/', leisure: '/ˈlɛʒə/',
    mobile: '/ˈməʊbaɪl/', fertile: '/ˈfɜːtaɪl/', hostile: '/ˈhɒstaɪl/', fragile: '/ˈfrædʒaɪl/',
    missile: '/ˈmɪsaɪl/', versatile: '/ˈvɜːsətaɪl/', privacy: '/ˈprɪvəsi/',
    advertisement: '/ədˈvɜːtɪsmənt/', aluminium: '/ˌæljəˈmɪniəm/', vase: '/vɑːz/'
  };

  function ipaNodes(w, ipaCls = 'ipa', ukCls = 'uk-ipa') {
    const out = [];
    if (w?.ipa) {
      const dual = w.ipa.includes('·');
      out.push(h('span', { class: ipaCls, lang: 'en', title: dual ? '美式音标 · 默认朗读首个读音' : null }, w.ipa));
    }
    const uk = w?.word ? UK_IPA_HINTS[w.word.toLowerCase()] : null;
    if (uk) {
      out.push(h('span', { class: ukCls, lang: 'en', title: '雅思听力常见英音读法' }, h('b', null, '英'), uk));
    }
    return out;
  }

  function altSpellingBadge(w) {
    const alts = S.altSpellingsOf ? S.altSpellingsOf(w) : [];
    if (!alts.length) return null;
    const primaryAlt = alts[0];
    const isUs = /or$|ize$|ization$|yze$|og$|er$|ense$|mold|plow|artifact|aluminum|gray|tire|sulfur|program|maneuver|enroll|fulfill|skeptic|draft|curb|jewelry|disk|whiskey|check|story|barbeque|inquire|dispatch/i.test(primaryAlt);
    return h('span', {
      class: 'us-alt-badge',
      lang: 'en',
      title: '听写时两种拼写都可以使用'
    }, h('b', null, isUs ? '美' : '异'), primaryAlt);
  }

  function renderRelationsStrip(w, maskWord = false) {
    if (!S.relationsOf) return null;
    const rel = S.relationsOf(w);
    const groups = [
      ['family', '同族', rel.family?.slice(0, 4) || []],
      ['synonyms', '同义', rel.synonyms?.slice(0, 4) || []],
      ['antonyms', '反义', rel.antonyms?.slice(0, 3) || []],
      ['confusables', '易混', rel.confusables?.slice(0, 4) || []]
    ].filter(([, , arr]) => arr.length > 0);
    if (!groups.length) return null;

    return h('div', { class: 'rel-strip', 'aria-label': '关联词群网络' },
      groups.map(([kind, label, arr]) =>
        h('div', { class: 'rel-row' },
          h('span', { class: 'rel-kind', 'data-kind': kind }, label),
          arr.map((rw, idx) => {
            const shortM = S.splitGlosses(S.meaningGroups(rw)[0]?.text || '')[0] || '';
            return h('button', {
              type: 'button',
              class: 'rel-chip',
              title: maskWord ? '已遮挡关联词' : `${rw.word}：${S.plainMeaning(rw)}（点击查看详情，Shift+点击跳去该词）`,
              onclick: e => {
                e.stopPropagation();
                const strip = e.currentTarget.closest('.rel-strip');
                const cardBlurred = e.currentTarget.closest('.blur-w:not(.is-peek-all)');
                if (cardBlurred && strip && !strip.classList.contains('is-peek')) {
                  strip.classList.add('is-peek');
                  return;
                }
                if (e.shiftKey) {
                  if (detailDlg.open) detailDlg.close();
                  location.hash = '#/study?w=' + encodeURIComponent(rw.id);
                } else {
                  openDetail(arr, idx, {}, { pushHistory: detailDlg.open });
                }
              }
            }, h('b', { lang: 'en' }, rw.word), shortM ? h('small', null, shortM) : null);
          }))));
  }

  function renderDiffPanel(gradeRes, targetWordStr) {
    if (!gradeRes || !Array.isArray(gradeRes.diffOps)) return null;
    return h('div', { class: 'diff-panel', role: 'region', 'aria-label': '拼写差异诊断' },
      h('div', { class: 'diff-head' },
        h('span', null, '正确拼写　', h('b', { lang: 'en' }, targetWordStr)),
        gradeRes.errorLabel && gradeRes.errorLabel !== '拼写字母偏差' ? h('span', { class: 'diff-tags' }, h('span', { class: 'diff-tag' }, gradeRes.errorLabel)) : null),
      h('div', { class: 'diff-ops', lang: 'en' }, gradeRes.diffOps.map(op => {
        if (op.op === 'ok') return h('span', { class: 'diff-ch is-ok', title: '正确' }, op.expected);
        if (op.op === 'missing') return h('span', { class: 'diff-ch is-missing', title: '漏写字母：' + op.expected }, op.expected, h('small', null, '漏'));
        if (op.op === 'extra') return h('span', { class: 'diff-ch is-extra', title: '多打字母：' + op.actual }, op.actual, h('small', null, '多'));
        if (op.op === 'swap') return h('span', { class: 'diff-ch is-swap', title: '顺序颠倒' }, h('del', null, op.actual), h('ins', null, op.expected));
        return h('span', { class: 'diff-ch is-sub', title: '字母误写' }, h('del', null, op.actual), h('ins', null, op.expected));
      })));
  }

  function renderContrastCard(targetW, pickedW, onNext, onRefreshRail) {
    const c = E()?.distractors?.buildContrast?.(targetW, pickedW);
    const renderSegs = (segs, fallback) => Array.isArray(segs) && segs.length
      ? segs.map(s => (s.diff ? h('mark', { class: 'diff-hl' }, s.text) : s.text))
      : fallback;
    const pickedHard = pickedW ? ['again', 'vague'].includes(S.masteryMap()[pickedW.id]) : false;
    let addPickedBtn = null;
    if (pickedW && !pickedHard) {
      addPickedBtn = h('button', {
        type: 'button', class: 'btn quiet', style: 'height:26px;padding:0 .55rem;font-size:.74rem',
        onclick: () => {
          callRateWord(pickedW.id, 'again', { mode: 'quiz' });
          S.sfx('tap');
          addPickedBtn.textContent = '已入生词本';
          addPickedBtn.disabled = true;
          syncSidebar();
          onRefreshRail?.();
        }
      }, '+ 误选词入生词本');
    }

    return h('div', { class: 'contrast-card', role: 'region', 'aria-label': '易混词对比解析', 'aria-live': 'polite' },
      h('div', { class: 'contrast-grid' },
        h('div', { class: 'contrast-item is-target' },
          h('div', { class: 'contrast-item-head' },
            h('span', { class: 'contrast-role' }, '✓ 正确答案'),
            speakerButton(targetW, '播放正确答案 ' + targetW.word)),
          h('b', { lang: 'en' }, renderSegs(c?.targetDiff, targetW.word)),
          targetW.ipa ? h('span', { class: 'ipa', lang: 'en' }, targetW.ipa) : null,
          h('p', { class: 'zh' }, S.plainMeaning(targetW))),
        pickedW ? h('div', { class: 'contrast-item is-picked' },
          h('div', { class: 'contrast-item-head' },
            h('span', { class: 'contrast-role' }, '✗ 你的误选' + (c?.reasonTag ? ' · ' + c.reasonTag : '')),
            speakerButton(pickedW, '播放误选词 ' + pickedW.word)),
          h('b', { lang: 'en' }, renderSegs(c?.pickedDiff, pickedW.word)),
          pickedW.ipa ? h('span', { class: 'ipa', lang: 'en' }, pickedW.ipa) : null,
          h('p', { class: 'zh' }, S.plainMeaning(pickedW))) : null),
      h('div', { class: 'contrast-foot' },
        c?.diagnosticHint && c.reasonTag !== '词义辨析' ? h('span', null, c.diagnosticHint) : null,
        h('div', { style: 'display:inline-flex;align-items:center;gap:.45rem' },
          addPickedBtn,
          h('button', { type: 'button', class: 'btn primary', style: 'height:30px;padding:0 .82rem;font-size:.8rem', onclick: onNext }, '下一题', h('span', { class: 'desk-only' }, '（Enter）'), icon('right', 'sm')))));
  }

  function favButton(w, extraCls = '', onToggle, btnOpts = {}) {
    const on = S.favSet().has(w.id);
    const maskWord = Boolean(btnOpts?.maskWord);
    const labelOf = st => (st ? '取消收藏' : '收藏') + (maskWord ? '当前词' : ' ' + w.word);
    const btn = h('button', { type: 'button', class: 'icon-btn bare fav ' + extraCls, 'data-sfx': 'none', 'aria-pressed': String(on), 'aria-label': labelOf(on), title: on ? '取消收藏' : '收藏' }, icon(on ? 'star-fill' : 'star'));
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const now = S.toggleFav(w.id);
      S.sfx(now ? 'star' : 'unstar');
      btn.setAttribute('aria-pressed', String(now));
      btn.setAttribute('aria-label', labelOf(now));
      btn.title = now ? '取消收藏' : '收藏';
      setIcon(btn, now ? 'star-fill' : 'star');
      syncSidebar();
      toast(now ? (maskWord ? '已收藏当前词' : '已收藏 ' + w.word) : '已取消收藏', { covered: now ? '已收藏当前词' : '' });
      onToggle?.(now);
    });
    return btn;
  }

  function speakerButton(w, label, btnOpts = {}) {
    const maskWord = Boolean(btnOpts?.maskWord);
    return h('button', { type: 'button', class: 'icon-btn bare', 'data-sfx': 'none', 'aria-label': label || (maskWord ? '播放当前词发音' : '播放 ' + w.word + ' 的发音'), title: '只听英文发音',
      onclick: e => {
        e.stopPropagation();
        if (view.dataset.mode === 'card' && !document.querySelector('dialog[open]')) cancelStudyTimers?.();
        playWordCompat(w, false);
      } }, icon('speaker'));
  }

  function progressRing(pct, size = 64) {
    const r = size === 32 ? 12.5 : 26, cx = size / 2, c = 2 * Math.PI * r;
    const off = c * (1 - Math.min(100, Math.max(0, pct)) / 100);
    const svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
    const tr = document.createElementNS(SVGNS, 'circle');
    tr.setAttribute('class', size === 32 ? 't' : 'track'); tr.setAttribute('cx', String(cx)); tr.setAttribute('cy', String(cx)); tr.setAttribute('r', String(r));
    const fl = document.createElementNS(SVGNS, 'circle');
    fl.setAttribute('class', size === 32 ? 'f' : 'fill'); fl.setAttribute('cx', String(cx)); fl.setAttribute('cy', String(cx)); fl.setAttribute('r', String(r));
    fl.setAttribute('stroke-dasharray', c.toFixed(1)); fl.setAttribute('stroke-dashoffset', off.toFixed(1));
    svg.append(tr, fl);
    if (size === 32) return h('div', { class: 'mini-ring', 'aria-hidden': 'true' }, svg);
    return h('div', { class: 'ring', 'aria-hidden': 'true' }, svg, h('span', { class: 'num' }, pct.toFixed(0) + '%'));
  }

  // ================= SIDEBAR SYNC (IN-PLACE DOM PATCHING) =================
  let activeChapterId = null;
  let lastScrolledChapterId = null;
  let onSidebarChapterPick = null;
  let sideChapterNodes = null;
  let sideGoalRefs = null;

  function syncShellSidebar() {
    const open = S.opts.sidebar !== false && !shellEl.classList.contains('reading-focus');
    shellEl?.classList.toggle('side-collapsed', !open);
    document.querySelectorAll('.side-toggle').forEach(b => b.setAttribute('aria-pressed', String(open)));
  }
  function makeSidebarToggle() {
    const open = S.opts.sidebar !== false;
    return h('button', {
      type: 'button', class: 'icon-btn bare side-toggle', 'data-sfx': 'none', 'aria-pressed': String(open),
      'aria-label': '展开或收起左侧栏（[）', title: '展开/收起左侧栏（[）',
      onclick: () => { S.opts.sidebar = S.opts.sidebar === false; S.saveOpts(); syncShellSidebar(); S.sfx(S.opts.sidebar ? 'toggleOn' : 'toggleOff'); }
    }, icon('sidebar-left'));
  }
  function makeHomeBtn(cls = '') {
    return h('a', {
      class: 'btn quiet top-home only-collapsed' + (cls ? ' ' + cls : ''),
      href: '#/study', title: '返回词卡学习',
      onclick: e => { if (location.hash === '#/study') { e.preventDefault(); route(); } }
    }, icon('book', 'sm'), '词卡');
  }

  function ensureSideGoalDom() {
    if (sideGoalRefs && sideGoalRefs.root.isConnected) return sideGoalRefs;
    const ringWrap = progressRing(0, 32);
    const fillCircle = ringWrap.querySelector('circle.f');
    const titleEl = h('b', { class: 'num' }, '');
    const subEl = h('small', null, '');
    const streakEl = h('span', { class: 'streak-tag num', hidden: true }, '');
    sideGoal.replaceChildren(
      ringWrap,
      h('div', { class: 'side-goal-copy' }, titleEl, subEl),
      streakEl
    );
    sideGoalRefs = { root: ringWrap, fillCircle, titleEl, subEl, streakEl, circ: 2 * Math.PI * 12.5 };
    return sideGoalRefs;
  }

  function ensureSideChaptersDom() {
    if (sideChapterNodes && sideChapterNodes.size === S.chapters.length && sideChapters.childElementCount === S.chapters.length) {
      return sideChapterNodes;
    }
    sideChapterNodes = new Map();
    const frag = document.createDocumentFragment();
    S.chapters.forEach((c, i) => {
      const countEl = h('span', { class: 'ct num' }, '');
      const barFillEl = h('span', { style: 'width:0%' });
      const btn = h('button', {
        type: 'button', class: 'sch-item',
        onclick: () => {
          if (onSidebarChapterPick) onSidebarChapterPick(c.id);
          else location.hash = '#/study?c=' + encodeURIComponent(c.id);
        }
      },
        h('span', { class: 'no num' }, pad2(i + 1)),
        h('span', { class: 'nm' }, c.name),
        countEl,
        h('span', { class: 'bar', 'aria-hidden': 'true' }, barFillEl));
      sideChapterNodes.set(c.id, { btn, countEl, barFillEl });
      frag.append(btn);
    });
    sideChapters.replaceChildren(frag);
    return sideChapterNodes;
  }

  function syncSidebar() {
    if (!S.chapters?.length) return;
    navTotal.textContent = fmt(S.words.length);
    sideChCount.textContent = S.chapters.length + ' 章';

    const due = S.dueWords().length;
    navDue.textContent = due ? String(due) : '';
    navDue.classList.toggle('due', due > 0);
    if (navHard) {
      const hard = S.hardWords().length;
      navHard.textContent = hard ? String(hard) : '';
    }
    if (navLeech) {
      const leeches = S.leechWords ? S.leechWords().length : 0;
      navLeech.textContent = leeches ? String(leeches) : '';
      navLeech.classList.toggle('leech', leeches > 0);
    }
    if (navFav) {
      const fav = S.favSet().size;
      navFav.textContent = fav ? String(fav) : '';
    }

    const today = S.todayCount(), goal = Math.max(1, S.opts.dailyGoal || 30), streak = S.streakDays();
    const gRefs = ensureSideGoalDom();
    const pct = Math.min(100, Math.max(0, today / goal * 100));
    const dashOff = (gRefs.circ * (1 - pct / 100)).toFixed(1);
    if (gRefs.fillCircle && gRefs.fillCircle.getAttribute('stroke-dashoffset') !== dashOff) {
      gRefs.fillCircle.setAttribute('stroke-dashoffset', dashOff);
    }
    gRefs.titleEl.textContent = '今日 ' + today + ' / ' + goal + ' 词';
    const daily = view.querySelector('.sprint-today');
    if (daily) daily.textContent = '今日 ' + today + ' / ' + goal;
    const topGoal = view.querySelector('.desktop-goal');
    if (topGoal) {
      topGoal.querySelector('.f').setAttribute('stroke-dashoffset', dashOff);
      topGoal.querySelector('span').textContent = '今日 ' + today + ' / ' + goal;
    }
    desktop?.sync();
    gRefs.subEl.textContent = today >= goal ? '今日目标已达成' : '再学 ' + (goal - today) + ' 词达标';
    gRefs.streakEl.hidden = !streak;
    if (streak) gRefs.streakEl.textContent = streak + ' 天';

    const p = S.progress();
    const m = S.masteryMap();
    const nodes = ensureSideChaptersDom();
    for (const c of S.chapters) {
      const ref = nodes.get(c.id);
      if (!ref) continue;
      const chWords = S.byChapter.get(c.id) || [];
      const total = chWords.length;
      const seenSet = p[c.id];
      let seen = 0;
      if (seenSet instanceof Set) {
        for (const w of chWords) if (seenSet.has(w.id) || m[w.id]) seen++;
      } else {
        seen = S.seenCount(p, c.id);
      }
      const isCur = c.id === activeChapterId;
      if (isCur) ref.btn.setAttribute('aria-current', 'true');
      else ref.btn.removeAttribute('aria-current');
      const ctText = String(total);
      const desc = c.name + '，共 ' + total + ' 词，已浏览 ' + seen + ' 词';
      if (ref.btn.title !== desc) {
        ref.btn.title = desc;
        ref.btn.setAttribute('aria-label', desc);
      }
      if (ref.countEl.textContent !== ctText) ref.countEl.textContent = ctText;
      const barW = total ? (seen / total * 100).toFixed(1) + '%' : '0%';
      if (ref.barFillEl.style.width !== barW) ref.barFillEl.style.width = barW;
      if (seen === 0) ref.barFillEl.setAttribute('data-zero', 'true');
      else ref.barFillEl.removeAttribute('data-zero');
    }
    if (activeChapterId && activeChapterId !== lastScrolledChapterId) {
      lastScrolledChapterId = activeChapterId;
      nodes.get(activeChapterId)?.btn?.scrollIntoView({ block: 'nearest' });
    }
  }

  // ================= GLOBAL SPOTLIGHT (Ctrl+K — Delegates to Super Spotlight Module) =================
  function openSpotlight(initialQuery = '') {
    cancelStudyTimers?.();
    if (SP()?.open) {
      SP().open(typeof initialQuery === 'string' ? initialQuery : '');
      return;
    }
    if (spotlightDlg.open) return;
    let q = typeof initialQuery === 'string' ? initialQuery : '', activeIdx = 0, items = [];
    const input = h('input', { type: 'text', value: q, placeholder: '搜英文、美式拼写、中文释义、搭配、例句、笔记或命令…', 'aria-label': '全局搜索', autocomplete: 'off', spellcheck: 'false' });
    const listEl = h('ul', { class: 'sp-list', role: 'listbox' });
    function compute() {
      const s = q.trim().toLowerCase();
      const hits = s ? S.words.filter(w => S.haystack(w).includes(s)).slice(0, 16) : S.words.slice(0, 8);
      items = hits.map(w => ({ kind: 'word', w }));
      activeIdx = 0;
      listEl.replaceChildren(...items.map((it, idx) => h('li', { class: 'sp-item' + (idx === activeIdx ? ' active' : ''), role: 'option', onclick: () => { spotlightDlg.close(); location.hash = '#/study?w=' + encodeURIComponent(it.w.id); } },
        h('div', { class: 'sp-copy' }, h('b', { lang: 'en' }, it.w.word), h('p', null, S.plainMeaning(it.w))))));
    }
    input.addEventListener('input', () => { q = input.value; compute(); });
    spotlightDlg.replaceChildren(h('div', { class: 'sp-head' }, icon('search'), input), listEl);
    compute();
    spotlightDlg.showModal();
    input.focus();
  }
  spotlightDlg.addEventListener('click', e => { if (!SP()?.open && e.target === spotlightDlg) spotlightDlg.close(); });
  document.getElementById('open-spotlight')?.addEventListener('click', e => { e.currentTarget.blur(); openSpotlight(); });

  // ================= ARTWORK LIGHTBOX =================
  let lbWord = null;
  // Older study plates can include a printed headword. Keep the same unlabelled
  // picture from initial paint through zoom whenever the learner is recalling it.
  function missingArt(event) {
    const im = event.currentTarget;
    if (!im.isConnected || !window.CijianIllustrated?.retryPicture) return;
    const frame = im.closest('.art');
    if (!frame) return;
    const src = im.src;
    frame.classList.remove('has-preview');
    const retry = window.CijianIllustrated.retryPicture(h, icon, () => {
      frame.prepend(im);
      im.src = src;
    });
    im.replaceWith(retry);
  }

  function practiceArt(w, conceal = true) {
    const imageUrl = conceal && window.CijianIllustrated?.pictureFor?.(w);
    return imageUrl ? { ...w, imageUrl, imageZoomUrl: null } : w;
  }

  function openLightbox(w, opts = {}) {
    cancelStudyTimers?.();
    const zoomUrl = S.mediaUrl(w.imageZoomUrl || w.imageUrl);
    const fallbackUrl = w.imageZoomUrl && w.imageUrl ? S.mediaUrl(w.imageUrl) : '';
    if (!zoomUrl) return;
    lbWord = opts.picture && !w.id ? null : w;
    const { pureImage = false, maskWord = false, maskMeaning = false } = opts;
    const col = S.collocationsOf(w)[0];
    const cap = opts.picture
      ? h('div', { class: 'lb-cap lb-cap-pure' },
          h('div', { class: 'lb-cap-head' },
            pureImage ? h('span', { class: 'lb-pure-tip' }, '看图猜词') : h('h3', { lang: 'en' }, opts.picture.w),
            w.id ? speakerButton(w, '试听发音', { maskWord: pureImage }) : null),
          h('p', null, pureImage ? opts.picture.question : opts.picture.alt))
      : pureImage
      ? h('div', { class: 'lb-cap lb-cap-pure' },
          h('span', { class: 'lb-pure-tip' }, '答题预览模式 · 已隐藏词条答案'),
          h('div', { class: 'lb-cap-head' },
            h('button', { type: 'button', class: 'lb-spk', 'data-sfx': 'none', 'aria-label': '试听发音（Space）', title: '试听发音（Space）', onclick: () => playWordCompat(w, false) }, icon('speaker', 'xs')),
            h('span', { class: 'lb-esc', style: 'margin-top:0' }, 'Space 听发音 · Esc 关闭')))
      : h('div', { class: 'lb-cap' },
          h('div', { class: 'lb-cap-main' },
            h('div', { class: 'lb-cap-head' },
              h('h3', { lang: 'en' }, maskWord ? '••••••' : w.word),
              !maskWord ? ipaNodes(w, 'ipa', 'th-uk-ipa') : null,
              h('button', { type: 'button', class: 'lb-spk', 'data-sfx': 'none', 'aria-label': '试听发音（Space）', title: '试听发音（Space）', onclick: () => playWordCompat(w, false) }, icon('speaker', 'xs'))),
            h('p', null, maskMeaning ? '中文释义已隐藏' : S.plainMeaning(w)),
            !maskWord && S.definitionEn(w) ? h('p', { class: 'def', lang: 'en' }, S.definitionEn(w)) : null),
          h('div', { class: 'lb-cap-side' },
            col ? [h('b', { class: 'lb-cap-col', lang: 'en' }, maskWord ? blankWord(col.en, w.word, w) : col.en), !maskMeaning && col.zh ? h('p', { class: 'lb-cap-colzh' }, col.zh) : null] : null,
            h('div', { class: 'lb-esc' }, 'Space 试听 · Esc 关闭')));

    let triedFallback = false;
    const shown = opts.preview?.cloneNode(false);
    if (shown) {
      shown.classList.add('lb-preview');
      shown.removeAttribute('width');
      shown.removeAttribute('height');
    }
    const imgEl = h('img', {
      alt: pureImage || maskWord ? '配图预览' : w.word + ' 高清配图',
      decoding: 'async', fetchpriority: 'high',
      onload: () => { if (shown?.isConnected) shown.replaceWith(imgEl); },
      onerror: () => {
        if (shown) {
          if (shown.isConnected && lightboxDlg.open) toast('高清图暂时无法加载，已保留词卡配图');
          return;
        }
        if (!triedFallback && fallbackUrl && fallbackUrl !== zoomUrl) {
          triedFallback = true;
          imgEl.src = fallbackUrl;
          return;
        }
        imgEl.replaceWith(h('div', { class: 'noimg', style: 'min-height:240px;display:grid;place-items:center' }, '离线或网络异常，高清配图暂无法载入'));
      },
      src: zoomUrl
    });
    lightboxDlg.replaceChildren(
      h('div', { class: 'lb-wrap' },
        shown || imgEl,
        h('button', { type: 'button', class: 'icon-btn lb-close', 'aria-label': '关闭大图', onclick: () => lightboxDlg.close() }, icon('close')),
        cap));
    lightboxDlg.setAttribute('tabindex', '-1');
    lightboxDlg.showModal();
    lightboxDlg.focus({ preventScroll: true });
  }
  lightboxDlg.addEventListener('click', e => { if (e.target === lightboxDlg) lightboxDlg.close(); });
  lightboxDlg.addEventListener('keydown', e => {
    if (isTypingBlocked(e)) return;
    if (e.key === ' ' && lbWord) { e.preventDefault(); playWordCompat(lbWord, false); }
  });
  lightboxDlg.addEventListener('close', () => {
    lbWord = null;
    requestAnimationFrame(() => {
      if (document.activeElement?.closest?.('.art')) {
        document.activeElement.blur();
        view.focus({ preventScroll: true });
      }
    });
  });

  // ================= EDITORS (MEANING & NOTE WITH UNSAVED-CHANGE GUARD) =================
  let editorDirtyCheck = null;
  let editorDiscardArmedAt = 0;
  function tryCloseEditor(force = false) {
    if (force || !editorDirtyCheck || !editorDirtyCheck()) {
      editorDirtyCheck = null;
      editorDiscardArmedAt = 0;
      editorDlg.close();
      return;
    }
    const now = performance.now();
    if (now - editorDiscardArmedAt < 3500) {
      editorDirtyCheck = null;
      editorDiscardArmedAt = 0;
      editorDlg.close();
      return;
    }
    editorDiscardArmedAt = now;
    S.sfx('tap');
    toast('有未保存的修改，再按一次 Esc 或点击关闭放弃');
  }
  editorDlg.addEventListener('cancel', e => {
    if (editorDirtyCheck && editorDirtyCheck()) {
      e.preventDefault();
      tryCloseEditor(false);
    }
  });
  editorDlg.addEventListener('click', e => { if (e.target === editorDlg) tryCloseEditor(false); });
  editorDlg.addEventListener('close', () => { editorDirtyCheck = null; editorDiscardArmedAt = 0; });

  function twoStepDangerBtn(label, confirmLabel, onConfirm) {
    let armed = false, timer = null;
    const btn = h('button', { type: 'button', class: 'btn quiet', 'data-sfx': 'none', onclick: () => {
      if (!armed) {
        armed = true;
        btn.textContent = confirmLabel;
        btn.classList.add('danger-confirm');
        S.sfx('tap');
        clearTimeout(timer);
        timer = setTimeout(() => { armed = false; btn.textContent = label; btn.classList.remove('danger-confirm'); }, 3200);
        return;
      }
      clearTimeout(timer); armed = false;
      onConfirm();
    } }, label);
    editorDlg.addEventListener('close', () => { clearTimeout(timer); armed = false; }, { once: true });
    return btn;
  }

  function openMeaningEditor(w, onSaved, edOpts = {}) {
    cancelStudyTimers?.();
    const maskWord = Boolean(edOpts?.maskWord);
    const current = S.meaningGroups(w);
    const rows = current.length ? current.map(g => ({ pos: g.pos || '', text: g.text || '' })) : [{ pos: '', text: '' }];
    const initialSnap = JSON.stringify(rows);
    const listEl = h('div', { style: 'display:grid;gap:.5rem' });
    let activePosInput = null;
    let saving = false;

    const doSave = async () => {
      if (saving) return;
      saving = true;
      try {
        await S.saveMeanings(w, rows);
        tryCloseEditor(true);
        S.sfx('star');
        toast('释义已保存');
        onSaved?.();
      } catch (e) {
        S.sfx('error');
        toast(e.message || '保存失败');
      } finally {
        saving = false;
      }
    };

    const onEditorKeyDown = e => {
      if (isTypingBlocked(e)) return;
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); doSave(); }
    };

    function renderRows(focusLast = false) {
      const single = rows.length <= 1;
      listEl.replaceChildren(...rows.map((r, i) => {
        const posIn = h('input', { class: 'ed-input', type: 'text', value: r.pos, placeholder: '词性 n.', maxlength: '40', 'aria-label': '词性',
          onfocus: () => { activePosInput = { input: posIn, row: r }; },
          oninput: e => { r.pos = e.target.value; },
          onkeydown: onEditorKeyDown });
        const txtIn = h('input', { class: 'ed-input', type: 'text', value: r.text, placeholder: '中文释义（分号分隔）', maxlength: '1000', 'aria-label': '中文释义',
          oninput: e => { r.text = e.target.value; },
          onkeydown: onEditorKeyDown });
        if (i === 0 && !activePosInput) activePosInput = { input: posIn, row: r };
        const del = single ? null : h('button', { type: 'button', class: 'icon-btn bare', style: 'width:32px;height:32px', 'aria-label': '删除此行', onclick: () => { rows.splice(i, 1); activePosInput = null; renderRows(false); } }, icon('close', 'sm'));
        return h('div', { class: 'ed-row' + (single ? ' single' : '') }, posIn, txtIn, del);
      }));
      if (focusLast) {
        const lastRow = listEl.lastElementChild;
        const posInput = lastRow?.querySelector('input:first-child');
        if (posInput) {
          activePosInput = { input: posInput, row: rows[rows.length - 1] };
          posInput.focus();
        }
      }
    }
    renderRows(false);

    const posChips = h('div', { class: 'pos-chips' },
      h('span', null, '常用词性'),
      ['n.', 'v.', 'adj.', 'adv.', 'prep.', 'conj.'].map(p =>
        h('button', { type: 'button', class: 'pos-chip', onclick: () => {
          const target = (activePosInput && activePosInput.input?.isConnected)
            ? activePosInput
            : { input: listEl.querySelector('.ed-row input'), row: rows[0] };
          if (target?.input && target.row) { target.row.pos = p; target.input.value = p; target.input.nextElementSibling?.focus(); }
        } }, p)));

    const resetBtn = twoStepDangerBtn('恢复默认', '再点确认恢复', async () => {
      try { await S.resetMeanings(w); tryCloseEditor(true); S.sfx('tap'); toast('已恢复默认释义'); onSaved?.(); }
      catch (e) { S.sfx('error'); toast(e.message || '恢复失败'); }
    });

    editorDirtyCheck = () => JSON.stringify(rows) !== initialSnap;
    editorDiscardArmedAt = 0;

    editorDlg.replaceChildren(
      h('div', { class: 'dlg-head' },
        h('div', null, h('p', { class: 'eyebrow' }, maskWord ? '当前词条（已遮挡英文）' : w.word), h('h2', { id: 'ed-title' }, '编辑中文释义')),
        h('button', { type: 'button', class: 'icon-btn bare', 'aria-label': '关闭', onclick: () => tryCloseEditor(false) }, icon('close'))),
      h('div', { class: 'ed-body' },
        listEl,
        posChips,
        h('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:.5rem;flex-wrap:wrap' },
          h('button', { type: 'button', class: 'btn quiet', onclick: () => { if (rows.length < 8) { rows.push({ pos: '', text: '' }); renderRows(true); } } }, '+ 添加一条词性'),
          h('p', { class: 'ed-hint' }, `按 ${MOD}+↵ 快速保存 · Esc 取消`))),
      h('div', { class: 'ed-foot' },
        resetBtn,
        h('div', { class: 'right' },
          h('button', { type: 'button', class: 'btn', onclick: () => tryCloseEditor(false) }, '取消'),
          h('button', { type: 'button', class: 'btn primary', 'data-sfx': 'none', title: `保存（${MOD}+Enter）`, onclick: doSave }, '保存'))));
    editorDlg.showModal();
    editorDlg.querySelector('.ed-row input:nth-child(2)')?.focus();
  }

  function openNoteEditor(w, onSaved, edOpts = {}) {
    cancelStudyTimers?.();
    const maskWord = Boolean(edOpts?.maskWord);
    const initialNote = S.noteOf(w);
    let saving = false;
    const doSave = async () => {
      if (saving) return;
      saving = true;
      try { await S.saveNote(w, box.value); tryCloseEditor(true); S.sfx('star'); toast('笔记已保存'); onSaved?.(); }
      catch (e) { S.sfx('error'); toast(e.message || '保存失败'); }
      finally { saving = false; }
    };
    const charCountEl = h('span', { class: 'note-char-count num' }, `${initialNote.length} / 5000`);
    const initialState = S.isBundledNote(w) ? '内置笔记' : initialNote.trim() ? '已保存' : '空白';
    const saveStateEl = h('span', { class: 'note-save-state' }, initialState);
    const box = h('textarea', { class: 'note-box', 'aria-label': '我的笔记', maxlength: '5000', placeholder: `写下联想、词根词缀、搭配或易错点…（${MOD}+Enter 快捷保存）`,
      oninput: () => {
        charCountEl.textContent = `${box.value.length} / 5000`;
        saveStateEl.textContent = box.value === initialNote ? initialState : '未保存';
      },
      onkeydown: e => {
        if (isTypingBlocked(e)) return;
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); doSave(); }
      } });
    box.value = initialNote;
    const clearBtn = twoStepDangerBtn('清空', '再点确认清空', async () => {
      try { await S.saveNote(w, ''); tryCloseEditor(true); S.sfx('tap'); toast('已清空笔记'); onSaved?.(); }
      catch (e) { S.sfx('error'); toast(e.message || '清空失败'); }
    });

    editorDirtyCheck = () => box.value !== initialNote;
    editorDiscardArmedAt = 0;

    editorDlg.replaceChildren(
      h('div', { class: 'dlg-head' },
        h('div', null, h('p', { class: 'eyebrow' }, maskWord ? '当前词条（已遮挡英文）' : w.word), h('h2', { id: 'ed-title' }, '编辑笔记')),
        h('button', { type: 'button', class: 'icon-btn bare', 'aria-label': '关闭', onclick: () => tryCloseEditor(false) }, icon('close'))),
      h('div', { class: 'ed-body' },
        box,
        h('div', { class: 'note-meta' }, charCountEl, saveStateEl),
        h('p', { class: 'ed-hint' }, `按 ${MOD}+↵ 快速保存 · Esc 取消`)),
      h('div', { class: 'ed-foot' },
        clearBtn,
        h('div', { class: 'right' },
          h('button', { type: 'button', class: 'btn', onclick: () => tryCloseEditor(false) }, '取消'),
          h('button', { type: 'button', class: 'btn primary', 'data-sfx': 'none', title: `保存（${MOD}+Enter）`, onclick: doSave }, '保存'))));
    editorDlg.showModal();
    box.focus();
  }

  // ================= SHORTCUTS CHEATSHEET (?) =================
  function openShortcuts() {
    cancelStudyTimers?.();
    if (shortcutsDlg.open) { shortcutsDlg.close(); return; }
    const groups = [
      ['全局导航', [
        ['超级搜索 / 命令面板', [MOD, 'K']],
        ['撤销上次熟悉度标记', [MOD, 'Z']],
        ['速查（词表页聚焦搜索）', ['/']],
        ['折叠左侧目录栏', ['[']],
        ['快捷键指南', ['?']]
      ]],
      ['词卡精读', [
        ['专注阅读 / 退出专注', ['Z', 'Esc']],
        ['中英试听 / 停止', ['Space']],
        ['上一词 / 下一词', ['←', '→']],
        ['不认识 / 模糊 / 掌握 / 熟词', ['1', '2', '3', '4']],
        ['切换遮挡 / 按住或轻按查看', ['H', 'P']],
        ['收藏 / 笔记 / 随机', ['S', 'N', 'R']],
        ['展开 / 收起右侧词列', [']']]
      ]],
      ['语境挖空 · 拼写 · 速测', [
        ['切语境挖空 / 拼写 / 速测', ['C', 'T', 'Q']],
        ['拼写提示 / 看答案跳过', ['F2', 'Enter']],
        ['四选一快速作答', ['1–4']],
        ['测验重听发音', ['Space']],
        ['作答后快速进入下一题', ['Enter']],
        ['编辑器快速保存', [MOD, '↵']]
      ]],
      ['沉浸剧场 · 详情抽屉', [
        ['进入 / 退出剧场', ['F', 'Esc']],
        ['播放 / 暂停连播', ['Space']],
        ['切换上一词 / 下一词', ['←', '→']],
        ['标记熟悉度 / 熟词', ['1', '2', '3', '4']],
        ['按住或轻按查看 / 收藏', ['P', 'S']],
        ['详情词群返回上一词', ['Alt', '←']]
      ]]
    ];
    shortcutsDlg.replaceChildren(
      h('div', { class: 'dlg-head' },
        h('div', null, h('p', { class: 'eyebrow' }, 'Keyboard Shortcuts'), h('h2', null, '全站快捷键指南')),
        h('button', { type: 'button', class: 'icon-btn bare', 'aria-label': '关闭', onclick: () => shortcutsDlg.close() }, icon('close'))),
      h('div', { class: 'ed-body' },
        h('div', { class: 'sc-grid' }, groups.map(([title, rows]) =>
          h('section', { class: 'sc-group' },
            h('h3', null, title),
            rows.map(([desc, ks]) => h('div', { class: 'sc-row' }, h('span', null, desc), h('span', { class: 'sc-keys' }, ks.map(k => h('kbd', null, k))))))))),
      h('div', { class: 'ed-foot' },
        h('span', { class: 'ed-hint' }, '输入框聚焦或中文输入法组合态时单键快捷键自动暂停；移动端支持左右轻扫切词与按住查看'),
        h('button', { type: 'button', class: 'btn primary', onclick: () => shortcutsDlg.close() }, '知道了')));
    shortcutsDlg.showModal();
  }
  shortcutsDlg.addEventListener('click', e => { if (e.target === shortcutsDlg) shortcutsDlg.close(); });
  document.getElementById('open-help')?.addEventListener('click', () => openShortcuts());

  // ================= RATING UNDO HELPER (Ctrl+Z & TOAST ACTION) =================
  let theaterRefreshFn = null;
  function performUndoRating() {
    if (typeof S.undoLastRating !== 'function') return false;
    const pending = S.canUndoRating?.();
    const undone = S.undoLastRating();
    if (!undone) {
      if (pending) toast('这条评分已在其他页面更新，已保留最新记录');
      return false;
    }
    restoreSavedSprintOnUndo(undone);
    S.sfx('tap');
    syncSidebar();
    const wObj = (undone.word && typeof undone.word === 'object') ? undone.word : S.byId.get(undone.id);
    const wordText = wObj?.word || (typeof undone.word === 'string' ? undone.word : '');
    const covered = '已撤销上次熟悉度标记';
    const concealed = S.opts.hideWord || theaterDlg.open || (detailDlg.open && ctx.maskWord) ||
      (view.dataset.route === 'lookup' && lookup.hideWord) || ['typing', 'cloze', 'quiz'].includes(view.dataset.mode) ||
      !!view.querySelector('.pic-page.is-guessing');
    const label = wordText && !concealed ? '已撤销「' + wordText + '」的熟悉度标记' : covered;
    onRatingUndone?.(undone);
    if (detailDlg.open) renderDetail();
    if (theaterDlg.open) theaterRefreshFn?.();
    toast(label, { covered });
    return true;
  }
  function showRatingToast(msg, canUndo = false, covered = '') {
    if (canUndo && S.canUndoRating?.()) {
      toast(msg, { label: '撤销', onClick: performUndoRating, durationMs: 4200, covered });
    } else {
      toast(msg, { covered });
    }
  }

  // ================= CINEMA CONTINUOUS THEATER (MULTI-CHAPTER + MEDIA SESSION + WAKE LOCK) =================
  let theaterResetIdleFn = null;
  function openTheater(initialChapterId, initialWordId, initialDeck = '', selection = []) {
    if (theaterDlg.open) return;
    cancelStudyTimers?.();
    S.stopAudio();
    const validDecks = ['due', 'hard', 'leech', 'fav', 'note', 'custom', 'selection'];
    const baseChapter = initialChapterId && S.byChapter.has(initialChapterId) ? initialChapterId : (S.chapters[0]?.id || '');
    let selectedChs = new Set(baseChapter ? [baseChapter] : []);
    let specialDeck = validDecks.includes(initialDeck) ? initialDeck : '';
    let drawerOpen = false, settingsOpen = false, blurW = false, blurM = false, playing = false, runId = 0, idx = 0;
    let anchorWordId = initialWordId || null, idleTimer = null;
    let deckSnapshot = null;
    const ratingHistory = [];
    let previewing = false;
    let wakeLockSentinel = null;

    async function acquireWakeLock() {
      if (!playing || wakeLockSentinel || !navigator.wakeLock?.request) return;
      try {
        const sentinel = await navigator.wakeLock.request('screen');
        if (!playing || !theaterDlg.open) { try { sentinel.release(); } catch (_) {} return; }
        wakeLockSentinel = sentinel;
        sentinel.addEventListener('release', () => { if (wakeLockSentinel === sentinel) wakeLockSentinel = null; }, { once: true });
      } catch (_) {}
    }
    function releaseWakeLock() {
      const s = wakeLockSentinel;
      wakeLockSentinel = null;
      if (s) try { s.release().catch(() => {}); } catch (_) {}
    }
    const onVisChange = () => {
      if (document.visibilityState === 'visible' && playing && theaterDlg.open) acquireWakeLock();
    };
    document.addEventListener('visibilitychange', onVisChange);

    function syncMediaSession(w) {
      if (!('mediaSession' in navigator)) return;
      try {
        if (!w) {
          navigator.mediaSession.metadata = null;
          navigator.mediaSession.playbackState = 'none';
          return;
        }
        navigator.mediaSession.playbackState = playing || previewing ? 'playing' : 'paused';
        if (w && typeof MediaMetadata === 'function') {
          const img = w.imageUrl ? S.mediaUrl(w.imageUrl) : '';
          let absImg = '';
          if (img) { try { absImg = new URL(img, location.href).href; } catch (_) {} }
          navigator.mediaSession.metadata = new MediaMetadata({
            title: blurW ? '词间 · 盲听模式' : w.word,
            artist: blurM ? (S.chapterName.get(w.chapter) || '词间') : S.plainMeaning(w),
            album: '词间 · 雅思词汇真经',
            artwork: absImg ? [{ src: absImg, sizes: '512x512', type: 'image/webp' }] : []
          });
        }
      } catch (_) {}
    }
    function bindMediaSessionHandlers() {
      if (!('mediaSession' in navigator)) return;
      const setHandler = (act, fn) => { try { navigator.mediaSession.setActionHandler(act, fn); } catch (_) {} };
      setHandler('play', () => { if (!playing) startPlay(); });
      const pause = () => { if (playing || previewing) { stopPlay(); render(); } };
      setHandler('pause', pause);
      setHandler('stop', pause);
      setHandler('previoustrack', () => step(-1));
      setHandler('nexttrack', () => step(1));
    }
    function clearMediaSessionHandlers() {
      if (!('mediaSession' in navigator)) return;
      for (const act of ['play', 'pause', 'stop', 'previoustrack', 'nexttrack']) {
        try { navigator.mediaSession.setActionHandler(act, null); } catch (_) {}
      }
      syncMediaSession(null);
    }

    function buildFreshQueue() {
      if (specialDeck === 'selection') return [...selection];
      if (specialDeck === 'due') return [...S.dueWords()];
      if (specialDeck === 'hard') return [...S.hardWords()];
      if (specialDeck === 'leech') return [...(S.leechWords ? S.leechWords() : [])];
      if (specialDeck === 'fav') { const f = S.favSet(); return S.words.filter(w => f.has(w.id)); }
      if (specialDeck === 'note') return S.words.filter(w => S.noteOf(w).trim());
      if (specialDeck === 'custom') { const cs = S.customMeaningIds(); return S.words.filter(w => cs.has(w.id)); }
      const out = [];
      for (const c of S.chapters) if (selectedChs.has(c.id)) out.push(...(S.byChapter.get(c.id) || []));
      return out;
    }

    function queue() {
      if (specialDeck) {
        if (!deckSnapshot) deckSnapshot = buildFreshQueue();
        return deckSnapshot;
      }
      deckSnapshot = null;
      return buildFreshQueue();
    }

    const q0 = queue();
    if (anchorWordId) { const i = q0.findIndex(w => w.id === anchorWordId); if (i >= 0) idx = i; }

    function resetIdle() {
      theaterDlg.classList.remove('th-idle');
      clearTimeout(idleTimer);
      if (playing && !drawerOpen && !settingsOpen) {
        idleTimer = setTimeout(() => { if (playing && !drawerOpen && !settingsOpen) theaterDlg.classList.add('th-idle'); }, 3400);
      }
    }
    theaterResetIdleFn = resetIdle;

    function playbackError() {
      if (S.lastAudioError === 'PAUSED') return;
      toast(S.lastAudioError === 'NotAllowedError' ? '浏览器已拦截发音，请点击播放重试' : '录音暂时无法播放，请稍后重试');
    }
    async function speakTheaterOnce(w, manual = false) {
      if (!w || playing) return;
      const pref = manual ? (S.opts.zh ? 'both' : 'en') : (S.opts.autoSpeak ?? 'en');
      if (pref === 'off') return;
      const run = ++runId;
      previewing = true;
      syncMediaSession(w);
      const ok = await playWordCompat(w, pref === 'both');
      if (run !== runId || !theaterDlg.open) return;
      previewing = false;
      syncMediaSession(w);
      if (!ok) playbackError();
    }
    function stopPlay() {
      playing = previewing = false; runId++;
      S.stopAudio();
      clearTimeout(idleTimer);
      theaterDlg.classList.remove('th-idle');
      releaseWakeLock();
      syncMediaSession(queue()[idx]);
    }
    async function startPlay() {
      const q = queue();
      if (!q.length) { S.sfx('error'); toast('当前范围没有可连播的单词'); return; }
      const run = ++runId;
      previewing = false;
      playing = true; render(); resetIdle();
      acquireWakeLock();
      try {
        while (playing && run === runId) {
          const list = queue();
          if (!list.length) { stopPlay(); render(); return; }
          if (idx >= list.length) idx = 0;
          const w = list[idx];
          const playedId = w.id;
          anchorWordId = playedId;
          syncMediaSession(w);
          const reps = Math.max(1, S.opts.repeats || 1);
          for (let r = 0; r < reps; r++) {
            const ok = await playWordCompat(w);
            if (!playing || run !== runId || !theaterDlg.open) return;
            if (!ok || S.lastAudioError === 'PAUSED') {
              stopPlay(); render();
              playbackError();
              return;
            }
            if (r < reps - 1) await sleep(350);
            if (!playing || run !== runId || !theaterDlg.open) return;
          }
          S.markSeenWord(w);
          const goalReached = S.bumpActivity(w.id);
          syncSidebar();
          if (goalReached) toast('今日学习目标已达成！');
          await sleep(Math.max(0.1, S.opts.gap ?? 0.6) * 1000);
          if (!playing || run !== runId || !theaterDlg.open) return;
          const nextList = queue();
          if (!nextList.length) { stopPlay(); render(); S.sfx('celebrate'); toast('沉浸连播已完成'); return; }
          const curPos = nextList.findIndex(x => x.id === playedId);
          if (curPos >= 0) {
            if (curPos >= nextList.length - 1) { stopPlay(); render(); S.sfx('celebrate'); toast('沉浸连播已完成'); return; }
            idx = curPos + 1;
          } else {
            if (idx >= nextList.length) { stopPlay(); render(); S.sfx('celebrate'); toast('沉浸连播已完成'); return; }
          }
          render();
        }
      } catch (_) {
        if (run === runId) { stopPlay(); render(); }
      } finally {
        if (run === runId && !playing) releaseWakeLock();
      }
    }

    function step(d) {
      const list = queue();
      if (!list.length) return;
      const next = idx + d;
      if (next < 0 || next >= list.length) return;
      const was = playing;
      stopPlay();
      idx = next;
      anchorWordId = list[idx]?.id || anchorWordId;
      S.sfx('flip');
      render();
      if (was) startPlay();
      else speakTheaterOnce(list[idx]);
    }

    function syncTheaterAfterDeckMutation(prevId) {
      const nextList = queue();
      if (idx >= nextList.length) idx = Math.max(0, nextList.length - 1);
      const nextW = nextList[idx];
      const moved = !nextW || nextW.id !== prevId;
      if (moved) {
        const wasPlaying = playing;
        stopPlay();
        render();
        if (wasPlaying && nextW) startPlay();
        else if (nextW) speakTheaterOnce(nextW);
      } else {
        render();
      }
    }

    function rateInTheater(r) {
      const list = queue(), w = list[idx];
      if (!w) return;
      const prevId = w.id;
      const { state, goalReached, intervalLabel, canUndo } = callRateWord(w.id, r, { mode: 'theater' });
      if (canUndo) {
        ratingHistory.push({ deck: specialDeck, word: w, index: idx });
        if (ratingHistory.length > 10) ratingHistory.shift();
      }
      S.sfx(goalReached ? 'celebrate' : (r === 'easy' ? 'good' : state));
      syncSidebar();
      if (deckSnapshot && ['due', 'hard', 'leech'].includes(specialDeck)) {
        if (r === 'good' || r === 'easy') {
          deckSnapshot.splice(idx, 1);
        } else if (r === 'again' || (specialDeck === 'due' && r === 'vague')) {
          deckSnapshot.splice(idx, 1);
          const gap = r === 'again' ? 3 : 5;
          deckSnapshot.splice(Math.min(deckSnapshot.length, idx + gap), 0, w);
        }
      }
      const msg = goalReached ? '今日学习目标已达成！'
        : r === 'again' ? '已标为不认识 · 稍后本轮重现'
        : r === 'vague' ? '已标为模糊 · ' + intervalLabel
        : r === 'easy' ? '已标为熟词 · ' + intervalLabel
        : '已掌握 · ' + intervalLabel;
      showRatingToast(msg, canUndo);
      syncTheaterAfterDeckMutation(prevId);
    }

    function favInTheater() {
      const list = queue(), w = list[idx];
      if (!w) return;
      const prevId = w.id;
      const on = S.toggleFav(w.id);
      if (!on && specialDeck === 'fav' && deckSnapshot) {
        deckSnapshot = deckSnapshot.filter(x => x.id !== w.id);
      }
      S.sfx(on ? 'star' : 'unstar');
      syncSidebar();
      toast(on ? (blurW ? '已收藏当前词' : '已收藏 ' + w.word) : '已取消收藏', { covered: on ? '已收藏当前词' : '' });
      syncTheaterAfterDeckMutation(prevId);
    }

    let unbindSwipe = null;
    function render() {
      if (blurW) coverFeedback();
      unbindSwipe?.(); unbindSwipe = null;
      const list = queue();
      if (idx >= list.length) idx = Math.max(0, list.length - 1);
      const w = list[idx];
      if (w) { anchorWordId = w.id; S.markSeenWord(w); }
      const img = w ? S.mediaUrl(w.imageUrl) : '';
      const col = w ? S.collocationsOf(w)[0] : null;
      const ex = w && S.examplesOf ? S.examplesOf(w)[0] : null;
      const mState = w ? (S.masteryMap()[w.id] || '') : '';
      const srsRec = w && S.srsRecordOf ? S.srsRecordOf(w.id) : null;
      const isEasyMastered = mState === 'good' && srsRec?.lastRating === 'easy';
      const isFav = w ? S.favSet().has(w.id) : false;
      const deckNames = { selection: '当前词单', due: '今日复习', hard: '生词本', leech: '顽固错词', fav: '我的收藏', note: '笔记词列', custom: '自编释义' };
      const scopeText = specialDeck ? (deckNames[specialDeck] || specialDeck) : selectedChs.size === 1 ? S.chapterName.get([...selectedChs][0]) : '已选 ' + selectedChs.size + ' 章';
      const pct = list.length ? ((idx + 1) / list.length * 100).toFixed(2) : '0';

      const keepCurrentAfterScope = () => {
        deckSnapshot = null;
        const nextList = queue();
        const found = anchorWordId ? nextList.findIndex(x => x.id === anchorWordId) : -1;
        idx = found >= 0 ? found : 0;
      };
      const savedMulti = (S.opts.theaterChapters || []).filter(id => S.byChapter.has(id));

      const drawer = drawerOpen ? h('div', { class: 'th-drawer', role: 'region', 'aria-label': '选择连播范围' },
        h('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:.5rem;flex-wrap:wrap' },
          h('b', { style: 'font-size:.88rem' }, '连播范围（可多选章节）'),
          h('div', { style: 'display:flex;gap:.35rem;align-items:center;flex-wrap:wrap' },
            h('button', { type: 'button', class: 'th-pill', style: 'height:28px;font-size:.76rem', onclick: () => { stopPlay(); specialDeck = ''; selectedChs = new Set([baseChapter]); keepCurrentAfterScope(); drawerOpen = false; render(); } }, '仅当前章'),
            savedMulti.length > 1 ? h('button', { type: 'button', class: 'th-pill', style: 'height:28px;font-size:.76rem', onclick: () => { stopPlay(); specialDeck = ''; selectedChs = new Set(savedMulti); keepCurrentAfterScope(); drawerOpen = false; render(); } }, `上次多选（${savedMulti.length}章）`) : null,
            h('button', { type: 'button', class: 'th-pill', style: 'height:28px;font-size:.76rem', 'aria-pressed': String(specialDeck === 'due'), onclick: () => { stopPlay(); specialDeck = specialDeck === 'due' ? '' : 'due'; keepCurrentAfterScope(); drawerOpen = false; render(); } }, '今日复习'),
            h('button', { type: 'button', class: 'th-pill', style: 'height:28px;font-size:.76rem', 'aria-pressed': String(specialDeck === 'leech'), onclick: () => { stopPlay(); specialDeck = specialDeck === 'leech' ? '' : 'leech'; keepCurrentAfterScope(); drawerOpen = false; render(); } }, '顽固错词'),
            h('button', { type: 'button', class: 'th-pill', style: 'height:28px;font-size:.76rem', 'aria-pressed': String(specialDeck === 'hard'), onclick: () => { stopPlay(); specialDeck = specialDeck === 'hard' ? '' : 'hard'; keepCurrentAfterScope(); drawerOpen = false; render(); } }, '生词本'),
            h('button', { type: 'button', class: 'th-pill', style: 'height:28px;font-size:.76rem', 'aria-pressed': String(specialDeck === 'fav'), onclick: () => { stopPlay(); specialDeck = specialDeck === 'fav' ? '' : 'fav'; keepCurrentAfterScope(); drawerOpen = false; render(); } }, '收藏'),
            h('button', { type: 'button', class: 'th-pill', style: 'height:28px;font-size:.76rem', onclick: () => { stopPlay(); specialDeck = ''; S.chapters.forEach(c => selectedChs.add(c.id)); S.opts.theaterChapters = [...selectedChs]; S.saveOpts(); keepCurrentAfterScope(); render(); } }, '全选'),
            h('button', { type: 'button', class: 'th-pill', style: 'height:28px;padding:0 .5rem', 'aria-label': '收起范围面板', onclick: () => { drawerOpen = false; render(); } }, icon('close', 'xs')))),
        h('div', { class: 'th-drawer-grid' }, S.chapters.map((c, i) =>
          h('button', { type: 'button', class: 'th-ch-btn', 'aria-pressed': String(!specialDeck && selectedChs.has(c.id)), onclick: () => {
            stopPlay(); specialDeck = '';
            if (selectedChs.has(c.id)) { if (selectedChs.size > 1) selectedChs.delete(c.id); } else selectedChs.add(c.id);
            S.opts.theaterChapters = [...selectedChs]; S.saveOpts(); keepCurrentAfterScope(); render();
          } }, h('span', null, pad2(i + 1) + ' ' + c.name), h('small', { class: 'num', style: 'opacity:.65' }, String((S.byChapter.get(c.id) || []).length)))))) : null;

      const thArtFig = h('figure', { class: 'th-art' });
      if (w && img) {
        const thImg = h('img', {
          alt: blurW ? '配图' : w.word,
          decoding: 'async',
          onerror: () => thArtFig.replaceChildren(h('span', { class: 'noimg' }, '配图暂无法载入')),
          src: img
        });
        thArtFig.append(thImg);
      } else if (w) {
        thArtFig.append(h('span', { class: 'noimg' }, '暂无配图'));
      }

      const thStage = w ? h('div', { class: 'th-stage' + (blurW ? ' th-blur-w' : '') + (blurM ? ' th-blur-m' : '') },
        thArtFig,
        h('div', { class: 'th-copy' },
          h('p', { class: 'th-ch' }, 'Chapter ' + pad2(S.chapterNo.get(w.chapter)) + ' · ' + S.chapterName.get(w.chapter)),
          h('h2', { class: 'th-word', lang: 'en' }, w.word),
          h('div', { class: 'th-ipa-row' },
            ipaNodes(w, 'th-ipa', 'th-uk-ipa'),
            h('button', { type: 'button', class: 'th-spk', 'data-sfx': 'none', 'aria-label': blurW ? '朗读当前词' : '朗读 ' + w.word, title: '试听当前词发音',
              onclick: () => { if (playing) { stopPlay(); render(); } speakTheaterOnce(w, true); } }, icon('speaker', 'sm'))),
          h('p', { class: 'th-meaning' }, S.plainMeaning(w)),
          col ? h('div', { class: 'th-colloc' },
            h('b', { lang: 'en' }, renderMaskedText(col.en, w, blurW ? 'soft' : 'none')),
            col.zh ? h('span', { class: 'zh' }, col.zh) : null) : null,
          ex ? h('div', { class: 'th-colloc', style: 'border-left-color:#6fd8b6;margin-top:.65rem' },
            h('b', { lang: 'en', style: 'font-weight:450;font-size:.94rem' }, renderMaskedText(ex.en, w, blurW ? 'soft' : 'none')),
            ex.zh ? h('span', { class: 'zh' }, ex.zh) : null) : null))
        : h('div', { style: 'display:grid;place-items:center;gap:.8rem;color:rgba(244,243,239,.72);z-index:2;text-align:center' },
            h('div', null, '当前范围没有可连播的单词'),
            h('button', { type: 'button', class: 'th-pill', onclick: () => { specialDeck = ''; keepCurrentAfterScope(); render(); } }, '返回所选章节'));

      if (w && (blurW || blurM)) {
        thStage.addEventListener('click', e => {
          if (e.target.closest('button, a')) return;
          const target = e.target.closest('.cloze-tok, .th-colloc span, .th-word, .th-ipa, .th-uk-ipa, .th-meaning');
          if (target) target.classList.toggle('is-peek');
        });
      }
      if (w && TA()?.bindSwipe) {
        unbindSwipe = TA().bindSwipe(thStage, { onPrev: () => step(-1), onNext: () => step(1) });
      }

      const thBg = h('div', { class: 'th-bg' });
      setSafeBgImage(thBg, img);

      const thSettingsBtn = h('button', {
        type: 'button',
        class: 'th-pill th-settings-btn',
        'aria-expanded': String(settingsOpen),
        'aria-controls': 'th-settings-panel',
        'aria-label': '连播语速与遮挡设置',
        title: '连播语速、重复、停顿与遮挡设置',
        onclick: () => { settingsOpen = !settingsOpen; drawerOpen = false; render(); resetIdle(); }
      }, icon('sliders', 'sm'), h('span', null, '设置'));

      const thSettingsPanel = h('div', {
        id: 'th-settings-panel',
        class: 'th-group th-settings-panel' + (settingsOpen ? ' is-open' : ''),
        role: 'region',
        'aria-label': '剧场连播与遮挡设置'
      },
        h('button', { type: 'button', class: 'th-pill', onclick: () => { const rs = [0.75, 1, 1.25, 1.5]; S.opts.rate = rs[(rs.indexOf(S.opts.rate) + 1) % rs.length]; S.saveOpts(); render(); } }, '语速 ' + fmtRate(S.opts.rate)),
        h('button', { type: 'button', class: 'th-pill', onclick: () => { S.opts.repeats = (S.opts.repeats % 3) + 1; S.saveOpts(); render(); } }, '每词 ' + S.opts.repeats + ' 遍'),
        h('button', { type: 'button', class: 'th-pill', onclick: () => { const gs = [0.2, 0.6, 1, 2]; S.opts.gap = gs[(gs.indexOf(S.opts.gap) + 1) % gs.length]; S.saveOpts(); render(); } }, '停顿 ' + S.opts.gap + 's'),
        S.opts.zh ? h('button', { type: 'button', class: 'th-pill', onclick: () => { S.opts.zhFirst = !S.opts.zhFirst; S.saveOpts(); render(); } }, S.opts.zhFirst ? '中 → 英' : '英 → 中') : null,
        h('button', { type: 'button', class: 'th-pill', 'aria-pressed': String(S.opts.zh), onclick: () => { S.opts.zh = !S.opts.zh; S.saveOpts(); render(); } }, S.opts.zh ? '中英双读' : '仅读英文'),
        h('button', { type: 'button', class: 'th-pill', 'aria-pressed': String(blurW), title: '遮英文（按住或轻按 P 查看）', onclick: () => { blurW = !blurW; render(); } }, icon('eye-off', 'sm'), '遮英文'),
        h('button', { type: 'button', class: 'th-pill', 'aria-pressed': String(blurM), title: '遮中文（按住或轻按 P 查看）', onclick: () => { blurM = !blurM; render(); } }, icon('eye-off', 'sm'), '遮中文'));

      theaterDlg.classList.toggle('is-settings-open', settingsOpen);
      theaterDlg.replaceChildren(...[
        h('div', { class: 'th-progress', 'aria-hidden': 'true' }, h('span', { style: 'width:' + pct + '%' })),
        thBg,
        h('div', { class: 'th-scrim' }),
        h('header', { class: 'th-top' },
          h('div', { class: 'th-group' },
            h('div', { class: 'th-brand' }, h('b', null, '词间 · 沉浸连播剧场')),
            h('button', { type: 'button', class: 'th-pill th-scope-btn', 'aria-pressed': String(drawerOpen), onclick: () => { drawerOpen = !drawerOpen; settingsOpen = false; render(); resetIdle(); } },
              scopeText + ' · ' + fmt(list.length) + ' 词', icon('down', 'sm'))),
          h('div', { class: 'th-group th-top-acts' },
            w ? h('button', { type: 'button', class: 'th-pill th-fav', 'data-sfx': 'none', 'aria-pressed': String(isFav), title: '收藏当前词（S）', onclick: favInTheater }, icon(isFav ? 'star-fill' : 'star', 'sm'), isFav ? '已收藏' : '收藏') : null,
            w ? h('button', { type: 'button', class: 'th-pill th-rate th-again', 'data-sfx': 'none', 'aria-pressed': String(mState === 'again'), title: '不认识（1）', onclick: () => rateInTheater('again') }, '不认识') : null,
            w ? h('button', { type: 'button', class: 'th-pill th-rate th-vague', 'data-sfx': 'none', 'aria-pressed': String(mState === 'vague'), title: '模糊（2）', onclick: () => rateInTheater('vague') }, '模糊') : null,
            w ? h('button', { type: 'button', class: 'th-pill th-rate th-good', 'data-sfx': 'none', 'aria-pressed': String(mState === 'good' && !isEasyMastered), title: '已掌握（3）', onclick: () => rateInTheater('good') }, '已掌握') : null,
            w ? h('button', { type: 'button', class: 'th-pill th-rate easy th-easy', 'data-sfx': 'none', 'aria-pressed': String(Boolean(isEasyMastered)), title: '熟词归档（4）', onclick: () => rateInTheater('easy') }, '熟词') : null,
            thSettingsBtn,
            h('button', { type: 'button', class: 'th-pill', onclick: () => theaterDlg.close() }, icon('close', 'sm'), '退出'))),
        drawer,
        thStage,
        h('footer', { class: 'th-bar' },
          thSettingsPanel,
          h('div', { class: 'th-group th-transport' },
            h('button', { type: 'button', class: 'th-pill', 'data-sfx': 'none', disabled: idx <= 0 || !list.length, onclick: () => step(-1) }, icon('left', 'sm'), '上一词'),
            h('button', { type: 'button', class: 'th-play', 'data-sfx': 'none', disabled: !list.length, onclick: () => { if (playing) { stopPlay(); render(); } else startPlay(); } },
              icon(playing ? 'stop' : 'play', 'sm'), playing ? '暂停连播' : '开始连播', playing ? eqBars() : null),
            h('button', { type: 'button', class: 'th-pill', 'data-sfx': 'none', disabled: idx >= list.length - 1 || !list.length, onclick: () => step(1) }, '下一词', icon('right', 'sm'))),
          h('div', { class: 'th-pos num' }, list.length ? (idx + 1) + ' / ' + list.length : '0 / 0'))
      ].filter(Boolean));

      // Preserve focus inside theaterDlg after replaceChildren so keyboard shortcuts NEVER die!
      if (theaterDlg.open && !theaterDlg.contains(document.activeElement)) {
        theaterDlg.focus({ preventScroll: true });
      }

      syncMediaSession(w);
      const next = list[idx + 1];
      if (next?.imageUrl) { const im = new Image(); im.decoding = 'async'; im.src = S.mediaUrl(next.imageUrl); }
      prefetchEnglishAudio(list, idx, 2);
      S.zhAudio()?.warm?.(list, idx, S.spokenMeaning);
    }

    // Undo restores the review queue too, including the position before a retry was moved.
    theaterRefreshFn = () => {
      const previous = ratingHistory.pop();
      stopPlay();
      if (['due', 'hard', 'leech'].includes(specialDeck)) {
        if (previous?.deck === specialDeck && deckSnapshot) {
          deckSnapshot = deckSnapshot.filter(x => x.id !== previous.word.id);
          idx = Math.min(previous.index, deckSnapshot.length);
          deckSnapshot.splice(idx, 0, previous.word);
        } else {
          deckSnapshot = buildFreshQueue();
          idx = Math.max(0, deckSnapshot.findIndex(x => x.id === anchorWordId));
        }
      }
      render();
    };

    const onClickOutside = e => {
      if (drawerOpen && !e.target.closest('.th-drawer') && !e.target.closest('.th-scope-btn')) {
        drawerOpen = false; render(); resetIdle();
      }
      if (settingsOpen && !e.target.closest('.th-settings-panel') && !e.target.closest('.th-settings-btn')) {
        settingsOpen = false; render(); resetIdle();
      }
    };
    const onMove = () => resetIdle();
    const onKey = e => {
      if (isTypingBlocked(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      resetIdle();
      if (e.repeat && /^[1-4sf ]$/i.test(e.key)) { e.preventDefault(); return; }
      if (e.key === ' ' && e.target.closest('button')) return;
      if (e.key === 'Escape' && (drawerOpen || settingsOpen)) {
        e.preventDefault(); e.stopPropagation();
        drawerOpen = false; settingsOpen = false; render();
        return;
      }
      if (e.key === ' ') { e.preventDefault(); if (playing) { stopPlay(); render(); } else startPlay(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
      else if (e.key === '1') { e.preventDefault(); rateInTheater('again'); }
      else if (e.key === '2') { e.preventDefault(); rateInTheater('vague'); }
      else if (e.key === '3') { e.preventDefault(); rateInTheater('good'); }
      else if (e.key === '4') { e.preventDefault(); rateInTheater('easy'); }
      else if (e.key === 's' || e.key === 'S') { e.preventDefault(); favInTheater(); }
      else if (e.key === 'f' || e.key === 'F') { e.preventDefault(); e.stopPropagation(); theaterDlg.close(); }
    };
    theaterDlg.addEventListener('click', onClickOutside);
    theaterDlg.addEventListener('mousemove', onMove, { passive: true });
    theaterDlg.addEventListener('touchstart', onMove, { passive: true });
    theaterDlg.addEventListener('keydown', onKey);
    const onPageHide = () => {
      if (!theaterDlg.open) return;
      stopPlay();
      render();
    };
    window.addEventListener('pagehide', onPageHide);
    const onClose = () => {
      stopPlay();
      releaseWakeLock();
      clearMediaSessionHandlers();
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisChange);
      theaterRefreshFn = null;
      theaterResetIdleFn = null;
      theaterDlg.classList.remove('is-settings-open');
      unbindSwipe?.(); unbindSwipe = null;
      theaterDlg.removeEventListener('click', onClickOutside);
      theaterDlg.removeEventListener('mousemove', onMove);
      theaterDlg.removeEventListener('touchstart', onMove);
      theaterDlg.removeEventListener('keydown', onKey);
      theaterDlg.removeEventListener('close', onClose);
      syncSidebar();
      onTheaterClosed?.();
    };
    theaterDlg.addEventListener('close', onClose);

    bindMediaSessionHandlers();
    render();
    theaterDlg.setAttribute('tabindex', '-1');
    theaterDlg.showModal();
    theaterDlg.focus({ preventScroll: true });
    if (q0[idx]) speakTheaterOnce(q0[idx]);
  }

  // ================= ROUTING =================
  const routes = {};
  let cleanup = null;
  const titles = { study: '学习', lookup: '词表', mine: '我的数据' };

  function route(preserveScroll = false) {
    const keepY = preserveScroll ? window.scrollY : 0;
    cleanup?.(); cleanup = null;
    onSidebarChapterPick = null;
    desktop?.setReader(null);
    onLookupSlash = null;
    onTheaterClosed = null;
    onDetailClosed = null;
    onRatingUndone = null;
    onExternalSync = null;
    cancelStudyTimers = null;
    S.stopAudio();
    [detailDlg, editorDlg, spotlightDlg, lightboxDlg, theaterDlg, shortcutsDlg].forEach(d => { if (d?.open) d.close(); });
    const m = location.hash.match(/^#\/(\w+)(?:\?(.*))?$/);
    const name = m && routes[m[1]] ? m[1] : 'study';
    const params = Object.fromEntries(new URLSearchParams(m?.[2] || ''));
    updateNavigation(name, params);
    document.title = titles[name] + ' · 词间';
    view.dataset.route = name;
    delete view.dataset.mode;
    view.classList.remove('audio-study');
    view.replaceChildren();
    cleanup = routes[name](params) || null;
    TA()?.syncRoute?.({ route: name, params });
    window.scrollTo(0, preserveScroll ? keepY : 0);
  }

  function updateNavigation(name, params) {
    const navKey = name === 'study' && params.deck === 'due' ? 'review'
      : name === 'study' && params.deck === 'hard' ? 'hard'
      : name === 'study' && params.deck === 'leech' ? 'leech'
      : name === 'study' && params.deck === 'fav' ? 'fav'
      : name;
    document.querySelectorAll('.side-nav [data-route]').forEach(a => {
      if (a.dataset.route === navKey) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  }

  // ================= STUDY (READING, PRACTICE AND MICRO-SPRINTS) =================
  const SPRINT_SS_KEY = 'cijian.sprint.v1';

  // Ctrl+Z also works from the word list and statistics, where no card view is mounted.
  // A different sprint started in the meantime must retain its own queue and cursor.
  function restoreSavedSprintOnUndo(undone) {
    const before = undone.sprintBefore;
    const word = S.byId.get(undone.id);
    if (!before || !word) return;
    try {
      const saved = JSON.parse(sessionStorage.getItem(SPRINT_SS_KEY));
      const batch = saved?.snap?.batchNumber === before.batchNumber
        ? saved.snap : saved?.snap?.savedBatches?.find(([n]) => n === before.batchNumber)?.[1];
      if (!saved || saved.chapter !== word.chapter || saved.size !== before.batchSize ||
          saved.size !== S.opts.sprintSize || batch?.batchStartedAt !== before.batchStartedAt) {
        if (saved) undone.sprintBefore = null;
        return;
      }
      sessionStorage.setItem(SPRINT_SS_KEY, JSON.stringify({
        ...saved, wordId: undone.id, showSummary: false, snap: before
      }));
      const pos = S.ls.get(S.POS_KEY, null);
      if (pos?.chapter === saved.chapter && pos.id === saved.wordId) {
        S.ls.set(S.POS_KEY, { chapter: saved.chapter, id: undone.id });
      }
    } catch (_) { /* In private browsing the active view can still restore in memory. */ }
  }

  // Practice uses the same filter and ordering as the word list, including after reload.
  function wordsInList({ query = '', scope, chapter, sort }) {
    const q = query.normalize('NFKC').trim().toLowerCase();
    const printed = q && window.CijianIllustrated?.findPrinted?.(q);
    let base;
    if (scope === 'all') base = S.words;
    else if (scope === 'fav') { const f = S.favSet(); base = S.words.filter(w => f.has(w.id)); }
    else if (scope === 'hard') base = S.hardWords();
    else if (scope === 'leech') base = S.leechWords ? S.leechWords() : [];
    else if (scope === 'note') base = S.words.filter(w => S.noteOf(w).trim());
    else if (scope === 'custom') { const cs = S.customMeaningIds(); base = S.words.filter(w => cs.has(w.id)); }
    else base = S.byChapter.get(chapter) || [];
    const rows = printed?.number ? base.filter(w => w.id === printed.id)
      : q ? base.filter(w => S.haystack(w).includes(q)) : [...base];
    if (sort === 'az') {
      rows.sort((a, b) => a.word.localeCompare(b.word));
    } else if (sort === 'hard') {
      const m = S.masteryMap(), score = w => m[w.id] === 'again' ? 0 : m[w.id] === 'vague' ? 1 : m[w.id] === 'good' ? 3 : 2;
      rows.sort((a, b) => score(a) - score(b));
    } else if (q) {
      const rank = w => {
        const forms = [w.word, ...S.altSpellingsOf(w)].map(word => word.toLowerCase());
        return forms[0] === q ? -1 : forms.includes(q) ? 0 : forms.some(x => x.startsWith(q)) ? 1 : forms.some(x => x.includes(q)) ? 2 : 3;
      };
      rows.sort((a, b) => rank(a) - rank(b));
    }
    return rows;
  }

  routes.study = params => {
    const VALID_DECKS = ['due', 'hard', 'leech', 'fav', 'note', 'custom', 'selection'];
    const VALID_MODES = ['card', 'cloze', 'typing', 'quiz', 'illustrated'];
    let deck = VALID_DECKS.includes(params.deck) ? params.deck : '';
    let mode = VALID_MODES.includes(params.mode) ? params.mode : 'card';
    let soundStudy = params.mode === 'listen';
    const modeSuffix = () => soundStudy ? '&mode=listen' : mode === 'card' ? '' : '&mode=' + mode;
    let chapter = S.chapters[0]?.id || '', index = 0;
    const rawW = (params.w || '').trim();
    const startWord = rawW
      ? (S.byId.get(rawW) || S.words.find(x => x.word.toLowerCase() === rawW.toLowerCase() || (S.altSpellingsOf?.(x) || []).some(a => a.toLowerCase() === rawW.toLowerCase())))
      : null;
    const saved = S.ls.get(S.POS_KEY, null);
    // Only a plain entry resumes illustrated reading. Explicit links and review decks win.
    if (!Object.keys(params).length && (saved?.mode === 'illustrated' || saved?.pic)
        && S.byId.get(saved.id)?.chapter === saved.chapter) mode = 'illustrated';
    if (!deck) {
      if (startWord) { chapter = startWord.chapter; index = Math.max(0, (S.byChapter.get(chapter) || []).indexOf(startWord)); }
      else if (params.c && S.byChapter.has(params.c)) {
        chapter = params.c;
        const chList = S.byChapter.get(chapter) || [];
        const pi = Number.parseInt(params.i, 10);
        if (Number.isFinite(pi) && pi >= 0 && pi < chList.length) index = pi;
        else if (mode === 'illustrated') {
          const first = window.CijianIllustrated?.firstId(chapter);
          if (first) index = Math.max(0, chList.findIndex(w => w.id === first));
        }
      }
      else if (saved && S.byChapter.has(saved.chapter)) {
        chapter = saved.chapter;
        const i = (S.byChapter.get(chapter) || []).findIndex(w => w.id === saved.id);
        index = i >= 0 ? i : 0;
      }
    }

    function snapshotDeck(d) {
      if (d === 'selection') return wordsInList({ scope: params.scope, query: params.q, chapter: params.c, sort: params.sort });
      if (d === 'due') return [...S.dueWords()];
      if (d === 'hard') return [...S.hardWords()];
      if (d === 'leech') return [...(S.leechWords ? S.leechWords() : [])];
      if (d === 'fav') { const f = S.favSet(); return S.words.filter(w => f.has(w.id)); }
      if (d === 'note') return S.words.filter(w => S.noteOf(w).trim());
      if (d === 'custom') { const cs = S.customMeaningIds(); return S.words.filter(w => cs.has(w.id)); }
      return [];
    }
    let sessionQueue = deck ? snapshotDeck(deck) : null;
    let sessionCleared = 0;
    let customDrillPool = null;
    const canIllustrate = () => !deck && !customDrillPool && window.CijianIllustrated?.hasChapter(chapter);
    if (mode === 'illustrated' && !canIllustrate()) mode = 'card';
    let pictures = null, previousExtra = null, previousGuess = false;
    let resumeExtra = mode === 'illustrated' && !deck
      ? (startWord || (params.c && params.guess === '1') ? params.pic : !params.c ? saved?.pic : undefined) : undefined;
    function pictureReader(initial) {
      if (pictures && pictures.chapter !== chapter) {
        pictures.leave();
        pictures = null;
      }
      if (!pictures) pictures = window.CijianIllustrated.create({
        chapter, initial, selectChapter, restoreArt: resumeExtra,
        stage, h, icon, favButton, wordWidthEm, playWord: playWordCompat, toast,
        swipe: TA()?.bindSwipe, openLightbox, openDetail,
        select(word, passive, extra) {
          if (mode !== 'illustrated') return;
          if (pictures?.guessing) coverFeedback();
          if (word && (current() !== word || previousExtra !== extra || previousGuess !== !!pictures?.guessing)) {
            syncIndexToWord(word);
            persist(!passive);
          }
          syncSidebar();
          scheduleDwellActivity(current());
        },
        note: w => openNoteEditor(w, () => {}),
        switchMode
      });
      resumeExtra = undefined;
      return pictures;
    }

    // Micro-Sprint session tracker (Card mode optional 15/20/30-word focused sprint, strictly chapter-only!)
    let sprintSession = null;
    let showSprintSummary = false;
    function clearSprintSnapshot() {
      try { sessionStorage.removeItem(SPRINT_SS_KEY); } catch (_) {}
    }
    function saveSprintSnapshot() {
      if (!sprintSession || deck || customDrillPool || typeof sprintSession.serialize !== 'function') {
        if (!sprintSession) clearSprintSnapshot();
        return;
      }
      try {
        sessionStorage.setItem(SPRINT_SS_KEY, JSON.stringify({
          chapter,
          size: Number(S.opts.sprintSize || 0),
          wordId: current()?.id,
          showSummary: showSprintSummary,
          snap: sprintSession.serialize()
        }));
      } catch (_) {}
    }
    function tryRestoreSprint() {
      if (deck || customDrillPool) return false;
      const sz = Number(S.opts.sprintSize || 0);
      if (sz <= 0 || typeof E()?.session?.restore !== 'function') return false;
      try {
        const raw = sessionStorage.getItem(SPRINT_SS_KEY);
        if (!raw) return false;
        const parsed = JSON.parse(raw);
        if (!parsed || parsed.chapter !== chapter || parsed.size !== sz || !parsed.snap) return false;
        const chPool = S.byChapter.get(chapter) || [];
        const restored = E().session.restore(parsed.snap, chPool);
        if (!restored || restored.mode !== 'card' || restored.deck || restored.batchSize !== sz) return false;
        // A refresh keeps the current target in the URL. A link to a different word takes priority.
        const summary = Boolean(parsed.showSummary && restored.isBatchComplete());
        const id = summary ? (parsed.wordId || parsed.snap.queue.at(-1)?.id) : restored.current()?.word?.id;
        const ci = chPool.findIndex(w => w.id === id);
        // Older versions sometimes showed a summary after a jump past unrated words.
        const resumeSkipped = parsed.showSummary && !summary && chPool[index]?.id === parsed.wordId;
        if (ci < 0 || ((startWord || params.c) && index !== ci && !resumeSkipped)) return false;
        sprintSession = restored;
        showSprintSummary = summary;
        index = ci;
        if (resumeSkipped) saveSprintSnapshot();
        return true;
      } catch (_) {
        clearSprintSnapshot();
        return false;
      }
    }
    function rebuildSprint() {
      showSprintSummary = false;
      const sz = Number(S.opts.sprintSize || 0);
      // P0 Fix: NEVER create a sprintSession inside due/hard/leech/fav/custom decks or missed drills!
      if (deck || customDrillPool || sz <= 0 || !E()?.session?.create) {
        sprintSession = null;
        if (!deck && !customDrillPool) clearSprintSnapshot();
        return;
      }
      const base = list().slice(index);
      sprintSession = base.length ? E().session.create({ pool: base, batchSize: sz, mode: 'card', deck: '' }) : null;
      saveSprintSnapshot();
    }

    let auto = false, autoRun = 0, autoMutatedCurrent = false, listening = false;
    // Continuation is scoped to this card and tab. Graded progress is separate.
    let pausedAt = '', nextGroupAt = '', speedButton = null;
    let typingRun = 0, rateAdvanceTimer = null, pendingRateGuard = null, dwellTimer = null, quizTimer = null, clozeTimer = null;
    let copyResizeObs = null;
    cancelStudyTimers = (keepAuto = false) => {
      if (auto && !keepAuto) stopAuto();
      clearTimeout(rateAdvanceTimer);
      clearTimeout(dwellTimer);
      clearTimeout(quizTimer);
      clearTimeout(clozeTimer);
      rateAdvanceTimer = dwellTimer = quizTimer = clozeTimer = null;
      pendingRateGuard = null;
    };

    // Typing state (supports 'guided' slot typing & 'exam' free blind typing + persistent mobile input + UK/US equivalence)
    const SENTINEL = '\u200B';
    let typed = '', activeTargetStr = '', showHint = false, answerShown = false, usedHint = false, wordWrong = 0, wordRatedAgain = false;
    let sessionOk = 0, sessionWrong = 0, wordsDone = 0, firstTryCleanWords = 0, streakOk = 0, typingFinished = false;
    let typingAdvancing = false, pendingTypingRemove = null, typingMisses = [];
    let examDraft = '', examGradeResult = null, examUkUsBanner = '';
    let lastImeWarnAt = 0;

    function clampTypingCursor() {
      try {
        const len = persistentTypingInput.value.length;
        if (persistentTypingInput.selectionStart !== len || persistentTypingInput.selectionEnd !== len) {
          persistentTypingInput.setSelectionRange(len, len);
        }
      } catch (_) {}
    }

    // Persistent hidden input for guided typing so mobile virtual keyboards NEVER collapse between words!
    const persistentTypingInput = h('input', {
      class: 'typing-input', type: 'text', value: SENTINEL,
      autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', 'aria-label': '拼写盲打输入框',
      onfocus: () => clampTypingCursor(),
      onclick: () => clampTypingCursor(),
      oncompositionstart: () => {
        if (performance.now() - lastImeWarnAt > 3000) { lastImeWarnAt = performance.now(); toast('检测到中文输入法，按 Shift 切回英文更跟手'); }
      },
      oninput: e => {
        if (e.isComposing) return;
        const val = e.target.value;
        if (val.length < SENTINEL.length) {
          e.target.value = SENTINEL;
          clampTypingCursor();
          handleTypeBackspace();
          return;
        }
        const added = val.startsWith(SENTINEL) ? val.slice(SENTINEL.length) : val.replace(/\u200B/g, '');
        e.target.value = SENTINEL;
        clampTypingCursor();
        for (const c of added) {
          if (/[a-zA-Z'\- ]/.test(c)) handleTypeChar(c);
        }
      }
    });

    function resetTypingWord() {
      typed = ''; activeTargetStr = ''; showHint = false; answerShown = false; usedHint = false; wordWrong = 0; wordRatedAgain = false; typingFinished = false;
      examDraft = ''; examGradeResult = null; examUkUsBanner = '';
      typingAdvancing = false; pendingTypingRemove = null; typingRun++;
      persistentTypingInput.value = SENTINEL;
      clampTypingCursor();
    }
    function finalizePendingTypingRemove() {
      if (!pendingTypingRemove) return false;
      const fn = pendingTypingRemove;
      pendingTypingRemove = null;
      fn();
      return true;
    }

    let railFilter = 'all', railQuery = '';
    const narrowRailMQ = window.matchMedia('(max-width: 1200px)');
    let railDrawerOpen = false;
    let unbindCardSwipe = null;
    let railCacheKey = '';
    let railRowById = new Map();
    let railCurrentId = null;

    // Quiz state (4 IELTS types: en2zh, img2en, audio2zh, audio2en)
    let quizType = ['en2zh', 'img2en', 'audio2zh', 'audio2en'].includes(params.qtype) ? params.qtype : 'en2zh';
    let quizSize = 10, quizPool = [], quizIdx = 0, quizOpts = [], quizPicked = null, quizMisses = [], quizScore = 0, quizPeekZh = false, quizAnswerRun = 0;

    // Cloze state (Context & Collocation Cloze: choice & fill)
    let clozeStyle = S.opts.clozeStyle === 'fill' ? 'fill' : 'choice';
    let clozeSource = 'example'; // 'example' | 'colloc'
    let clozeSize = 10, clozePool = [], clozeIdx = 0, clozeQ = null, clozePicked = null, clozeFillDraft = '', clozeFillGrade = null, clozeMisses = [], clozeScore = 0, clozeRun = 0;

    const list = () => (customDrillPool ? customDrillPool : deck ? (sessionQueue || []) : (S.byChapter.get(chapter) || []));
    const current = () => {
      if (mode === 'card' && !deck && !customDrillPool && sprintSession && !showSprintSummary) {
        const sc = sprintSession.current();
        if (sc?.word) return sc.word;
      }
      return list()[index];
    };

    const crumbNo = h('span', { class: 'crumb-no num' });
    const crumbTitle = h('h1');
    const crumbEn = h('span', { class: 'crumb-en' });
    const compactModes = matchMedia('(max-width:599px)');
    const modeBtns = {};
    function chooseMode(k) {
      closeTopMore();
      if (k === 'listen' && soundStudy) { listen(); return; }
      if (k === 'typing' && mode === k) { focusActiveTypingControl(); return; }
      if (k !== mode || soundStudy) switchMode(k);
    }
    const modePanel = h('div', { class: 'reader-popup mode-menu', id: 'study-modes',
      role: 'group', 'aria-label': '练习模式', hidden: true },
      desktop.modes.filter(([, , , hint]) => hint).map(([k, label, symbol, hint]) => (modeBtns[k] = h('button', {
        type: 'button', 'data-pick': k, 'aria-pressed': 'false', onclick: () => chooseMode(k)
      }, icon(symbol, 'sm'), h('span', null, label, h('small', null, hint)), icon('check', 'sm i-check')))));
    const modeTrigger = h('button', {
      type: 'button', class: 'mode-trigger btn quiet', title: '听读、拼写、填空和测试',
      'aria-expanded': 'false', 'aria-controls': modePanel.id,
      onclick: () => toggleTools(modeTrigger, modePanel)
    });

    const blurWBtn = h('button', { type: 'button', class: 'btn quiet top-mask', 'data-sfx': 'none', 'aria-pressed': String(S.opts.hideWord), 'aria-label': '遮住英文单词', title: '遮住英文单词（H 切换 · 按住或轻按 P 查看）',
      onclick: () => { S.opts.hideWord = !S.opts.hideWord; S.saveOpts(); S.sfx(S.opts.hideWord ? 'toggleOn' : 'toggleOff'); closeTopMore(); syncTopActions(); syncLayout(); persist(); renderStage(); } }, icon('eye-off', 'sm'), '遮英文');
    const blurMBtn = h('button', { type: 'button', class: 'btn quiet top-mask', 'data-sfx': 'none', 'aria-pressed': String(S.opts.hideMeaning), 'aria-label': '遮住中文释义', title: '遮住中文释义（H 切换 · 按住或轻按 P 查看）',
      onclick: () => { S.opts.hideMeaning = !S.opts.hideMeaning; S.saveOpts(); S.sfx(S.opts.hideMeaning ? 'toggleOn' : 'toggleOff'); closeTopMore(); syncTopActions(); syncLayout(); renderStage(); } }, icon('eye-off', 'sm'), '遮中文');
    const theaterBtn = h('button', { type: 'button', class: 'btn quiet', title: '沉浸连播剧场（F）', onclick: () => { closeTopMore(); openTheater(chapter, current()?.id, deck, sessionQueue); } }, icon('cinema', 'sm'), h('span', null, '沉浸剧场'));
    const shuffleBtn = h('button', { type: 'button', class: 'icon-btn bare', 'data-sfx': 'none', 'aria-label': '随机一词', title: '随机一词（R）', onclick: () => { closeTopMore(); shuffle(); } }, icon('shuffle'), h('span', null, '随机一词'));
    // Measure the actual typeface once per entry. A 'w' and an 'i' need very different space.
    const metrics = document.createElement('canvas').getContext('2d');
    function wordWidthEm(word) {
      if (!metrics) return word.length * .6;
      const token = desktop.wide.matches ? '--sans' : '--serif';
      metrics.font = 'bold 100px ' + getComputedStyle(document.documentElement).getPropertyValue(token);
      return Math.max(1, metrics.measureText(word).width / 100 - .03 * word.length);
    }
    const wideCardMQ = window.matchMedia('(min-width: 961px)');
    function placeAudioControls(card) {
      const audio = card?.querySelector('.foot-left');
      if (!audio) return;
      if (mode !== 'card') return;
      const fav = card.querySelector('.fav');
      if (wideCardMQ.matches) {
        card.querySelector('.plate-col').append(audio);
        if (fav) card.querySelector('.headword-row').append(fav);
      } else {
        card.querySelector('.card-footer').prepend(audio);
        if (fav) card.querySelector('.entry-meta').append(fav);
      }
    }
    function positionProgress() {
      const bar = stage.querySelector('.sprint-bar');
      if (!bar) return;
      if (wideCardMQ.matches) stage.querySelector('.peer-nav .next')?.before(bar);
      else stage.querySelector('.card')?.before(bar);
    }
    const onAudioLayout = () => {
      placeAudioControls(stage.querySelector('.card'));
      placeQuizFeedback();
      positionProgress();
      const heading = stage.querySelector('.headword-row #headword');
      if (heading) heading.style.setProperty('--word-em', wordWidthEm(heading.textContent));
    };
    wideCardMQ.addEventListener('change', onAudioLayout);

    // This is transient. Keep the reader's saved pane preferences intact.
    let focused = false;
    const focusLabel = h('span', null, '专注阅读');
    const focusBtn = h('button', { type: 'button', class: 'btn quiet focus-btn', 'aria-pressed': 'false',
      title: '专注阅读（Z）', onclick: () => setReadingFocus(!focused) }, icon('focus'), focusLabel);
    function setReadingFocus(on) {
      if (on === focused) return;
      closeTopMore();
      focused = on;
      shellEl.classList.toggle('reading-focus', on);
      railToggle.hidden = on || mode !== 'card' || !list().length;
      focusBtn.setAttribute('aria-pressed', String(on));
      if (!on && !desktop.wide.matches) topMoreBtn.focus({ preventScroll: true });
      focusLabel.textContent = on ? '退出专注' : '专注阅读';
      focusBtn.title = on ? '退出专注（Esc）' : '专注阅读（Z）';
      syncShellSidebar();
      syncLayout();
    }
    const toggleRailPanel = () => {
      closeTopMore();
      if (narrowRailMQ.matches) {
        railDrawerOpen = !railDrawerOpen;
        if (railDrawerOpen) cancelStudyTimers();
        S.sfx(railDrawerOpen ? 'toggleOn' : 'toggleOff');
      } else {
        S.opts.rail = !S.opts.rail;
        S.saveOpts();
        S.sfx(S.opts.rail ? 'toggleOn' : 'toggleOff');
      }
      syncLayout();
    };
    const railToggle = h('button', { type: 'button', class: 'btn quiet rail-toggle', 'data-sfx': 'none', 'aria-pressed': String(S.opts.rail), 'aria-label': '展开或收起词列', title: '展开/收起词列（]）',
      onclick: toggleRailPanel }, icon('sidebar'), h('span', null, '本章词列'));

    // Single open disclosure. Every action stays reachable by keyboard and touch.
    let tools = null;
    const shortcutsBtn = h('button', { type: 'button', class: 'btn quiet', onclick: () => {
      closeTopMore(); openShortcuts();
    } }, icon('keyboard'), '快捷键', h('kbd', null, '?'));
    const markBtn = h('button', { type: 'button', class: 'btn quiet', 'aria-haspopup': 'dialog',
      onclick: openRatingPicker }, icon('check'), '标记熟悉度');
    const topSecondary = h('div', { id: 'top-secondary', class: 'reader-popup', role: 'group', 'aria-label': '学习工具', hidden: true },
      theaterBtn, h('button', { class: 'btn quiet focus-menu', type: 'button', onclick: () => {
        setReadingFocus(true);
        focusBtn.focus({ preventScroll: true });
      } }, icon('focus'), '专注阅读'),
      railToggle, markBtn, shuffleBtn, blurWBtn, blurMBtn, shortcutsBtn);
    const topMoreBtn = h('button', {
      type: 'button', class: 'icon-btn bare top-more-btn', 'aria-label': '更多学习工具', title: '更多学习工具',
      'aria-expanded': 'false', 'aria-controls': topSecondary.id,
      onclick: () => toggleTools(topMoreBtn, topSecondary)
    }, icon('more'));
    function closeTopMore(restore = true) {
      if (!tools) return;
      const { trigger, panel } = tools;
      tools = null;
      panel.hidden = true;
      trigger.setAttribute('aria-expanded', 'false');
      if (restore && !trigger.hidden) trigger.focus({ preventScroll: true });
      if (view.contains(stage)) scheduleDwellActivity(current());
    }
    function toggleTools(trigger, panel) {
      const same = tools?.panel === panel;
      closeTopMore(false);
      if (same) { trigger.focus({ preventScroll: true }); return; }
      if (mode === 'card') cancelStudyTimers();
      if (panel === topSecondary) {
        markBtn.hidden = !!stage.querySelector('.rate-shortcut') || !stage.querySelector('.card .foot-left') || typingAdvancing;
      }
      tools = { trigger, panel };
      panel.hidden = false;
      trigger.setAttribute('aria-expanded', 'true');
      const choices = [...panel.querySelectorAll('button')].filter(b => !b.disabled && b.getClientRects().length);
      const choice = choices.find(b => b.getAttribute('aria-pressed') === 'true') || choices[0];
      if (choice) {
        // A short landscape screen may have left this menu scrolled to the last action.
        panel.scrollTop = Math.max(0, choice.offsetTop - (panel.clientHeight - choice.offsetHeight) / 2);
        choice.focus({ preventScroll: true });
      }
    }
    function onOutsideTools(e) {
      if (tools && !tools.panel.contains(e.target) && !tools.trigger.contains(e.target)) closeTopMore(false);
    }
    function onToolsKey(e) {
      if (!tools) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { closeTopMore(); return; }
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); closeTopMore(); return; }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      const choices = [...tools.panel.querySelectorAll('button')].filter(b => !b.disabled && b.getClientRects().length);
      if (!choices.length) return;
      const i = choices.indexOf(document.activeElement);
      const step = e.key === 'ArrowDown' ? 1 : -1;
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? choices.length - 1 : (i + step + choices.length) % choices.length;
      choices[next].focus();
    }
    document.addEventListener('pointerdown', onOutsideTools, true);
    document.addEventListener('focusin', onOutsideTools, true);
    window.addEventListener('keydown', onToolsKey, true);
    const closeOnResize = () => closeTopMore(false);
    compactModes.addEventListener('change', closeOnResize);
    desktop.wide.addEventListener('change', closeOnResize);

    const studyHomeBtn = makeHomeBtn();
    const modeStrip = desktop.picker(chooseMode, true);
    const eye = h('button', { type: 'button', class: 'icon-btn bare desk-only eye-mask',
      'aria-label': '切换遮挡', title: '遮中文、遮英文或全部显示（H）', onclick: cycleMask }, icon('eye'));
    const dailyPlan = h('button', {
      type: 'button', class: 'desktop-goal desk-only', 'aria-haspopup': 'dialog', title: '调整学习计划',
      onclick: () => {
        if (!deck && !customDrillPool && mode === 'card') openStudyPlan();
        else location.hash = '#/mine?settings=1';
      }
    }, progressRing(0, 32), h('span', { class: 'num' }));
    const topbar = h('header', { class: 'topbar study-top' },
      h('div', { class: 'crumb' }, makeSidebarToggle(), studyHomeBtn, crumbNo, icon('right', 'desk-only crumb-sep'), crumbTitle, crumbEn),
      modeStrip,
      h('div', { class: 'top-actions' },
        h('div', { class: 'mode-picker' }, modeTrigger, modePanel),
        dailyPlan, eye, focusBtn, topMoreBtn, topSecondary));

    const stage = h('div', { class: 'study-stage' });
    // A new retry already appears in the group progress. Avoid inserting an
    // extra reminder above the next card while the reader is grading.
    const showDueReminder = S.dueWords().length > 0;
    const railList = h('ul', { class: 'rail-list' });
    const railTitle = h('b'), railCount = h('small', { class: 'num' });
    const railSearch = h('input', { class: 'rail-filter', type: 'search', placeholder: '筛选本列单词…', 'aria-label': '筛选本列单词',
      oninput: e => { railQuery = e.target.value.trim().toLowerCase(); renderRail(true); } });
    const railTabBtns = {};
    const railTabs = h('div', { class: 'rail-tabs', role: 'group', 'aria-label': '词列筛选' },
      [['all', '全部'], ['hard', '生词'], ['fav', '收藏'], ['note', '笔记']].map(([k, lbl]) =>
        (railTabBtns[k] = h('button', { type: 'button', 'aria-pressed': String(railFilter === k), onclick: () => { railFilter = k; renderRail(true); } }, lbl))));
    const railCloseBtn = h('button', { type: 'button', class: 'icon-btn bare rail-drawer-close', 'aria-label': '收起词列', title: '收起词列（]）',
      onclick: () => { railDrawerOpen = false; syncLayout(); } }, icon('close', 'sm'));
    const rail = h('aside', { class: 'word-rail', 'aria-label': '词列' },
      h('div', { class: 'rail-head' }, railTitle, h('span', { class: 'rail-head-right' }, railCount, railCloseBtn)),
      h('div', { class: 'rail-controls' }, railSearch, railTabs),
      railList);
    const railBackdrop = h('div', { class: 'rail-backdrop', hidden: true, onclick: () => { railDrawerOpen = false; syncLayout(); } });
    const split = h('div', { class: 'study-split' }, stage, railBackdrop, rail);
    view.append(topbar, split);

    function cycleMask() {
      if (!S.opts.hideMeaning && !S.opts.hideWord) S.opts.hideMeaning = true;
      else if (S.opts.hideMeaning && !S.opts.hideWord) { S.opts.hideMeaning = false; S.opts.hideWord = true; }
      else { S.opts.hideMeaning = false; S.opts.hideWord = false; }
      S.saveOpts();
      S.sfx((S.opts.hideMeaning || S.opts.hideWord) ? 'toggleOn' : 'toggleOff');
      syncTopActions(); syncLayout(); persist(); renderStage();
    }
    desktop.setReader({
      current, deck: () => deck, selection: () => params.scope, mask: () => mode === 'illustrated' ? !!pictures?.guessing : mode !== 'card' || S.opts.hideWord || Boolean(customDrillPool),
      select: (word, i) => {
        if (mode === 'illustrated' && window.CijianIllustrated?.hasChapter(word.chapter)) {
          if (word.chapter === chapter) pictureReader().jump(word);
          else selectChapter(word.chapter, i);
          return true;
        }
        if (mode !== 'card' || deck || customDrillPool) return false;
        if (chapter === word.chapter) jumpToWord(i);
        else {
          selectChapter(word.chapter, i);
          autoSpeakCurrent();
        }
        return true;
      }
    });

    function syncTopActions() {
      view.dataset.mode = mode;
      if (mode === 'card' ? S.opts.hideWord : mode !== 'illustrated' || pictures?.guessing) coverFeedback();
      const empty = list().length === 0;
      const chosen = soundStudy ? 'listen' : mode;
      for (const [k, b] of Object.entries(modeBtns)) {
        b.setAttribute('aria-pressed', String(chosen === k));
        b.disabled = empty;
      }
      const showPictures = !!canIllustrate();
      modeStrip.hidden = empty;
      modeStrip.querySelector('[data-kind=illustrated]').hidden = !showPictures;
      view.classList.toggle('audio-study', soundStudy);
      for (const b of modeStrip.children) {
        b.setAttribute('aria-pressed', String(chosen === b.dataset.kind));
        b.disabled = empty;
      }
      const hidden = S.opts.hideWord || S.opts.hideMeaning;
      eye.hidden = mode !== 'card' || empty;
      eye.setAttribute('aria-pressed', String(Boolean(hidden)));
      setIcon(eye, hidden ? 'eye-off' : 'eye');
      topSecondary.querySelector('.focus-menu').hidden = mode !== 'card' || empty;
      desktop.sync();
      blurWBtn.setAttribute('aria-pressed', String(S.opts.hideWord));
      blurMBtn.setAttribute('aria-pressed', String(S.opts.hideMeaning));
      blurWBtn.disabled = blurMBtn.disabled = theaterBtn.disabled = shuffleBtn.disabled = railToggle.disabled = topMoreBtn.disabled = empty;
      blurWBtn.hidden = blurMBtn.hidden = mode !== 'card' || empty;
      const label = desktop.modes.find(item => item[0] === chosen)[1];
      const practicing = !!modeBtns[chosen];
      modeTrigger.setAttribute('aria-label', '切换练习，当前' + label);
      modeTrigger.classList.toggle('active', practicing);
      modeTrigger.replaceChildren(h('span', null, practicing ? label : '练习'), icon('down', 'sm i-down'));
      modeTrigger.hidden = empty;
      if (focused && (mode !== 'card' || empty)) setReadingFocus(false);
      focusBtn.hidden = mode !== 'card' || empty;
      railToggle.hidden = focused || focusBtn.hidden;
      shuffleBtn.hidden = mode === 'quiz' || mode === 'cloze' || mode === 'illustrated' || empty;
      topMoreBtn.hidden = empty;
      if (topMoreBtn.hidden) closeTopMore(false);
    }
    function syncLayout() {
      const empty = list().length === 0;
      const isNarrow = narrowRailMQ.matches;
      const wasDrawer = split.classList.contains('rail-drawer-open');
      const railVisible = !focused && mode === 'card' && !empty && (isNarrow ? railDrawerOpen : S.opts.rail);
      split.classList.toggle('with-rail', !isNarrow && railVisible);
      split.classList.toggle('rail-drawer-open', isNarrow && railVisible);
      split.classList.toggle('blur-rail-w', mode === 'card' && S.opts.hideWord);
      const wasHidden = rail.hidden;
      rail.hidden = !railVisible;
      if (railVisible && wasHidden) renderRail(true);
      if (wasDrawer !== (isNarrow && railVisible)) {
        requestAnimationFrame(() => {
          if (!split.isConnected) return;
          const target = split.classList.contains('rail-drawer-open') ? railCloseBtn : topMoreBtn;
          target.focus({ preventScroll: true });
        });
      }
      railBackdrop.hidden = !(isNarrow && railVisible);
      railToggle.setAttribute('aria-pressed', String(railVisible));
      railToggle.querySelector('span').textContent = railVisible ? '收起词列' : '展开词列';
      if (wasDrawer && !railVisible) scheduleDwellActivity(current());
    }
    const onRailMQChange = () => { if (!narrowRailMQ.matches) railDrawerOpen = false; syncLayout(); };
    narrowRailMQ.addEventListener('change', onRailMQChange);

    function switchMode(next, drillWords = null) {
      if (next === 'illustrated' && !canIllustrate()) return;
      const returningFromPictures = mode === 'illustrated';
      if (returningFromPictures) {
        pictures?.followVisible();
        pictures?.leave();
        pictures = null;
        // Follow an explicitly selected word without discarding previous ratings or retries.
        if (sprintSession && current() && sprintSession.current()?.word?.id !== current().id) {
          sprintSession.jumpToWord(current().id, list());
          saveSprintSnapshot();
        }
      }
      pausedAt = nextGroupAt = '';
      soundStudy = next === 'listen' && list().length > 0;
      if (next === 'listen') next = 'card';
      closeTopMore();
      stopAuto(); cancelStudyTimers();
      finalizePendingTypingRemove();
      const leavingDrill = Boolean(customDrillPool);
      customDrillPool = Array.isArray(drillWords) && drillWords.length ? [...drillWords] : null;
      // A completed review still needs a way back to the card view's empty state.
      mode = list().length ? next : 'card';
      if (customDrillPool) index = 0;
      else if (leavingDrill) index = Math.min(index, Math.max(0, list().length - 1));
      if (deck && !customDrillPool) {
        const sp = new URLSearchParams({ deck });
        if (deck === 'selection') {
          for (const key of ['scope', 'q', 'c', 'sort']) if (params[key]) sp.set(key, params[key]);
        }
        try { history.replaceState(null, '', '#/study?' + sp + modeSuffix()); } catch (_) {}
      }
      if (returningFromPictures || mode === 'illustrated') {
        stage.scrollTop = 0;
        window.scrollTo({ top: 0, behavior: 'instant' });
      }
      resetTypingWord();
      sessionOk = 0; sessionWrong = 0; wordsDone = 0; firstTryCleanWords = 0; streakOk = 0; typingMisses = [];
      showSprintSummary = Boolean(mode === 'card' && !customDrillPool && sprintSession?.isBatchComplete());
      if (showSprintSummary) {
        const snap = sprintSession.serialize();
        const lastId = snap.lastRatedId || snap.queue.at(-1)?.id;
        syncIndexToWord(S.byId.get(lastId));
      } else if (mode === 'card' && sprintSession) {
        syncIndexToWord(sprintSession.current()?.word);
      }
      syncTopActions(); syncLayout(); renderCrumb(); persist();
      if (mode === 'quiz') startQuiz(customDrillPool);
      else if (mode === 'cloze') startCloze(customDrillPool);
      else {
        if (mode === 'card' && !deck && !customDrillPool && S.opts.sprintSize > 0 && !sprintSession) rebuildSprint();
        renderStage(); renderRail(true);
        if (soundStudy && !showSprintSummary) listen();
        if (mode === 'typing' && current()) {
          playWordCompat(current(), false);
          requestAnimationFrame(() => focusActiveTypingControl());
        }
      }
    }

    let bookDialog;
    function openCardDirectory(event) {
      if (mode === 'illustrated') { pictureReader().directory(true); return; }
      if (bookDialog?.open || mode !== 'card' || deck || customDrillPool) return;
      stopAuto(); cancelStudyTimers(); closeTopMore();
      const dialog = bookDialog = window.CijianIllustrated.openDirectory({
        h, icon, chapter, currentId: current()?.id, chaptersFirst: !!event,
        selectChapter: (id, i, selection) => {
          // A supplemental illustration has no stand-alone recording.
          if (soundStudy && (!selection.card || selection.card.id)) {
            if (chapter === id) {
              if (i === index && !showSprintSummary) listen();
              else jumpToWord(i);
            } else {
              selectChapter(id, i, { fromBook: true });
              if (!showSprintSummary) autoSpeakCurrent();
            }
          } else {
            if (selection.card) soundStudy = false;
            if (chapter === id && !selection.card) jumpToWord(i);
            else selectChapter(id, i, selection);
          }
        }
      });
      dialog.addEventListener('close', () => { if (bookDialog === dialog) bookDialog = null; }, { once: true });
    }

    function renderCrumb() {
      const n = list().length;
      if (customDrillPool) {
        crumbNo.textContent = '巩固'; crumbTitle.textContent = '错词加练'; crumbEn.textContent = `${n} 词专项巩固`; activeChapterId = null;
      } else if (deck === 'selection') {
        crumbNo.textContent = '词单';
        crumbTitle.textContent = params.q ? '搜索结果' : params.scope === 'all' ? '全部单词' : '当前词单';
        crumbEn.textContent = n + ' 词'; activeChapterId = null;
      } else if (deck === 'due') {
        crumbNo.textContent = '复习'; crumbTitle.textContent = n ? '待复习 ' + n + ' 词' : '今日复习';
        crumbEn.textContent = sessionCleared ? `剩余 ${n} 词 · 本轮已巩固 ${sessionCleared} 词` : `${n} 词待复习`;
        activeChapterId = null;
      } else if (deck === 'leech') {
        crumbNo.textContent = '复习'; crumbTitle.textContent = '顽固错词'; crumbEn.textContent = `${n} 个高频易忘词`; activeChapterId = null;
      } else if (deck === 'hard') {
        crumbNo.textContent = '复习'; crumbTitle.textContent = '生词本'; crumbEn.textContent = `${n} 词`; activeChapterId = null;
      } else if (deck === 'fav') {
        crumbNo.textContent = '复习'; crumbTitle.textContent = '我的收藏'; crumbEn.textContent = `${n} 词`; activeChapterId = null;
      } else if (deck === 'note') {
        crumbNo.textContent = '复习'; crumbTitle.textContent = '带笔记词'; crumbEn.textContent = `${n} 词`; activeChapterId = null;
      } else if (deck === 'custom') {
        crumbNo.textContent = '复习'; crumbTitle.textContent = '自编释义'; crumbEn.textContent = `${n} 词`; activeChapterId = null;
      } else {
        crumbNo.textContent = '第 ' + pad2(S.chapterNo.get(chapter)) + ' 章';
        const name = S.chapterName.get(chapter);
        if ((mode === 'illustrated' || mode === 'card') && window.CijianIllustrated?.openDirectory) {
          crumbTitle.replaceChildren(h('button', {
            type: 'button', class: 'book-index-trigger', 'aria-haspopup': 'dialog',
            title: '打开全书目录', 'aria-label': name + '，打开全书目录', onclick: openCardDirectory
          }, h('span', null, name), icon('down', 'sm')));
        } else crumbTitle.textContent = name;
        crumbEn.textContent = S.chapterEn.get(chapter);
        activeChapterId = chapter;
      }
      syncSidebar();
    }

    function buildRailDotsNodes(w, m, favs) {
      const st = m[w.id] || '', hasNote = !!S.noteOf(w).trim(), isFav = favs.has(w.id);
      return [
        isFav ? h('span', { class: 'rail-fav', title: '已收藏', 'aria-label': '已收藏' }, '★') : null,
        hasNote ? h('span', { class: 'dot has-note', title: '有笔记' }) : null,
        st ? h('span', { class: 'dot ' + st }) : null
      ].filter(Boolean);
    }

    function patchRailWord(wordId) {
      if (railFilter !== 'all') { renderRail(true); return; }
      const entry = railRowById.get(wordId);
      if (!entry || !entry.dotsEl?.isConnected) return;
      const w = S.byId.get(wordId);
      if (!w) return;
      entry.dotsEl.replaceChildren(...buildRailDotsNodes(w, S.masteryMap(), S.favSet()));
    }

    function renderRail(forceRebuild = false) {
      if (rail.hidden) return;
      const items = list(), m = S.masteryMap(), favs = S.favSet();
      const curW = current();
      const maskRailEn = mode === 'card' && S.opts.hideWord;
      for (const [k, b] of Object.entries(railTabBtns)) b.setAttribute('aria-pressed', String(railFilter === k));
      railTitle.textContent = deck === 'due' ? '到期词列' : deck === 'leech' ? '顽固词列' : deck === 'hard' ? '生词列表' : deck === 'fav' ? '收藏列表' : deck === 'note' ? '笔记词列' : deck === 'custom' ? '自编词列' : deck === 'selection' ? '当前词单' : '本章词列';
      const curIdxInList = curW ? Math.max(0, items.findIndex(x => x.id === curW.id)) : index;
      railCount.textContent = items.length ? (Math.min(curIdxInList + 1, items.length) + ' / ' + items.length) : '0';

      const key = `${deck}|${chapter}|${customDrillPool ? 'drill' : ''}|${railFilter}|${railQuery}|${maskRailEn ? 1 : 0}|${items.length}|${items[0]?.id || ''}|${items[items.length - 1]?.id || ''}`;
      if (!forceRebuild && key === railCacheKey && railFilter === 'all' && !railQuery && railRowById.size === items.length) {
        const nextCurId = curW?.id || items[index]?.id || null;
        if (railCurrentId && railCurrentId !== nextCurId) {
          railRowById.get(railCurrentId)?.li?.removeAttribute('aria-current');
        }
        if (nextCurId) {
          const curEntry = railRowById.get(nextCurId);
          if (curEntry) {
            curEntry.li.setAttribute('aria-current', 'true');
            curEntry.dotsEl.replaceChildren(...buildRailDotsNodes(curEntry.w, m, favs));
            if (railCurrentId !== nextCurId) curEntry.li.scrollIntoView({ block: 'nearest' });
          }
        }
        railCurrentId = nextCurId;
        return;
      }

      railCacheKey = key;
      railRowById = new Map();
      railCurrentId = curW?.id || items[index]?.id || null;
      const frag = document.createDocumentFragment();
      let count = 0;
      items.forEach((w, i) => {
        const st = m[w.id] || '', hasNote = !!S.noteOf(w).trim(), isFav = favs.has(w.id);
        if (railFilter === 'hard' && st !== 'again' && st !== 'vague') return;
        if (railFilter === 'fav' && !isFav) return;
        if (railFilter === 'note' && !hasNote) return;
        if (railQuery && !w.word.toLowerCase().includes(railQuery) && !(S.altSpellingsOf?.(w) || []).some(a => a.toLowerCase().includes(railQuery)) && !S.plainMeaning(w).toLowerCase().includes(railQuery)) return;
        const isCur = curW ? w.id === curW.id : i === index;
        const dotsEl = h('span', { class: 'rail-dots' }, ...buildRailDotsNodes(w, m, favs));
        const li = h('li', { class: 'rail-item', 'aria-current': isCur ? 'true' : null },
          h('button', {
            type: 'button', class: 'rail-main', 'data-sfx': 'none',
            onclick: () => { jumpToWord(i); if (narrowRailMQ.matches) { railDrawerOpen = false; syncLayout(); } }
          },
            h('span', { class: 'rn num' }, pad2(i + 1)),
            h('span', { class: 'rw', lang: 'en' }, w.word)),
          h('span', { class: 'rail-right' },
            h('button', { type: 'button', class: 'rail-spk', 'data-sfx': 'none', 'aria-label': maskRailEn ? '播放当前词发音' : '播放 ' + w.word, title: '听发音',
              onclick: e => { e.stopPropagation(); cancelStudyTimers(); playWordCompat(w, false); } }, icon('speaker', 'xs')),
            dotsEl));
        railRowById.set(w.id, { li, dotsEl, w });
        frag.append(li);
        count++;
      });
      if (railQuery || railFilter !== 'all') railCount.textContent = count + ' 个匹配';
      if (count) railList.replaceChildren(frag);
      else railList.replaceChildren(h('li', { style: 'padding:1.5rem .5rem;text-align:center;color:var(--faint);font-size:.82rem' }, '无匹配词条'));
      railList.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'center' });
    }

    function persist(markSeen = true) {
      const w = current();
      if (!w) return;
      const extra = mode === 'illustrated' ? pictures?.supplement : null;
      const guessing = mode === 'illustrated' && !!pictures?.guessing;
      if (markSeen && !extra && (!guessing || pictures.canCount(w))) S.markSeenWord(w);
      if (deck || customDrillPool) return;
      previousExtra = extra || null;
      previousGuess = guessing;
      // The dictionary anchor and the optional practice card are deliberately separate.
      const pos = { chapter, id: w.id };
      if (mode === 'illustrated') pos.mode = mode;
      if (extra) pos.pic = extra;
      if (guessing) pos.guess = true;
      S.ls.set(S.POS_KEY, pos);
      const chList = S.byChapter.get(chapter) || [];
      const realIdx = Math.max(0, chList.findIndex(x => x.id === w.id));
      const hideSlug = guessing || mode === 'typing' || mode === 'cloze' || (mode === 'card' && S.opts.hideWord);
      const q = (hideSlug
        ? 'c=' + encodeURIComponent(chapter) + '&i=' + realIdx
        : 'w=' + encodeURIComponent(w.id)) + modeSuffix() + (guessing ? '&guess=1' : '') + (extra ? '&pic=' + encodeURIComponent(extra) : '');
      // Keep this tab's current card while opening a review list or another tool.
      const studyLink = document.querySelector('[data-mnav="study"]');
      const resume = mode === 'illustrated' ? '#/study?' + q : '#/study';
      if (studyLink) studyLink.setAttribute('href', resume);
      desktop.chapterLink(resume);
      if (mode === 'card') desktop.sync();
      try { history.replaceState(null, '', '#/study?' + q); } catch (_) {}
    }

    function stopAuto(stopPlayback = true) {
      auto = false;
      autoRun++;
      if (stopPlayback) S.stopAudio();
      setListening(S.isPlaying);
      syncAuto();
    }
    function selectChapter(id, initialIndex = 0, pictureChoice) {
      if (!deck && !customDrillPool && id === chapter && !pictureChoice?.card) return;
      if (pictureChoice?.card && window.CijianIllustrated?.hasChapter(id)) mode = 'illustrated';
      stopAuto(); cancelStudyTimers(); closeTopMore();
      deck = ''; sessionQueue = null; sessionCleared = 0; customDrillPool = null;
      updateNavigation('study', {});
      TA()?.syncRoute?.({ navKey: 'study' });
      if (mode === 'illustrated') {
        pictures?.leave();
        pictures = null;
        if (!window.CijianIllustrated?.hasChapter(id)) mode = 'card';
        else if (arguments.length < 2) {
          // A chapter header starts its reading order. A specific word keeps its own group.
          const first = window.CijianIllustrated.firstId(id);
          initialIndex = Math.max(0, (S.byChapter.get(id) || []).findIndex(w => w.id === first));
        }
      }
      chapter = id; index = initialIndex; resetTypingWord();
      // Render the chapter tree with the destination's mask from the first paint.
      if (pictureChoice?.card && mode === 'illustrated') pictureReader(pictureChoice);
      sessionOk = 0; sessionWrong = 0; wordsDone = 0; firstTryCleanWords = 0; streakOk = 0; typingMisses = [];
      clearSprintSnapshot();
      rebuildSprint();
      syncTopActions(); syncLayout(); renderCrumb();
      if (mode === 'quiz') startQuiz();
      else if (mode === 'cloze') startCloze();
      else {
        renderStage('next');
        renderRail(true);
        // A supplementary card uses its group's anchor only for restoring the group.
        persist(!pictureChoice?.card || (!!pictureChoice.card.id && !pictureChoice.guessing));
        if (pictureChoice) {
          stage.scrollTop = 0;
          window.scrollTo({ top: 0, behavior: 'instant' });
        }
      }
    }
    onSidebarChapterPick = selectChapter;
    onTheaterClosed = () => {
      if (deck) {
        const curId = current()?.id;
        sessionQueue = snapshotDeck(deck);
        const found = curId ? sessionQueue.findIndex(x => x.id === curId) : -1;
        index = found >= 0 ? found : Math.min(index, Math.max(0, sessionQueue.length - 1));
        sprintSession = null;
      }
      syncTopActions(); syncLayout(); renderCrumb();
      if (mode === 'quiz') renderQuiz();
      else if (mode === 'cloze') renderCloze();
      else renderStage();
      renderRail(true);
    };
    onDetailClosed = mutated => {
      if (!mutated) return;
      if (deck) {
        const curId = current()?.id;
        sessionQueue = snapshotDeck(deck);
        const found = curId ? sessionQueue.findIndex(x => x.id === curId) : -1;
        index = found >= 0 ? found : Math.min(index, Math.max(0, sessionQueue.length - 1));
      }
      syncTopActions(); syncLayout(); renderCrumb();
      if (mode === 'quiz') renderQuiz();
      else if (mode === 'cloze') renderCloze();
      else renderStage();
      renderRail(true);
    };
    onRatingUndone = undone => {
      cancelStudyTimers();
      const uw = (undone?.word && typeof undone.word === 'object') ? undone.word : S.byId.get(undone?.id);
      if (deck && sessionQueue) {
        sessionQueue = snapshotDeck(deck);
        if (uw) {
          const found = sessionQueue.findIndex(x => x.id === uw.id);
          if (found >= 0) index = found;
          else if (index >= sessionQueue.length) index = Math.max(0, sessionQueue.length - 1);
        }
        sessionCleared = Math.max(0, sessionCleared - 1);
      } else if (uw && uw.chapter === chapter) {
        const before = undone.sprintBefore;
        if (before && before.batchSize === S.opts.sprintSize) {
          const restored = E()?.session?.restore(before, S.byChapter.get(chapter) || []);
          if (restored?.current()?.word?.id === uw.id) {
            sprintSession = restored;
            showSprintSummary = false;
            if (mode === 'card' && !customDrillPool) {
              syncIndexToWord(uw);
              saveSprintSnapshot();
              persist();
            }
          }
        } else if (!sprintSession && mode === 'card' && !customDrillPool) {
          syncIndexToWord(uw);
          persist();
        }
      }
      syncTopActions(); syncLayout(); renderCrumb();
      if (mode === 'quiz') renderQuiz();
      else if (mode === 'cloze') renderCloze();
      else renderStage();
      renderRail(true);
    };
    onExternalSync = () => {
      // Only collection decks track membership in real time. Do not replace a
      // scheduled review queue or reorder a drill while the reader is answering.
      if (mode === 'card' && !customDrillPool && ['fav', 'note', 'custom', 'selection'].includes(deck)) {
        const id = current()?.id;
        sessionQueue = snapshotDeck(deck);
        const pos = sessionQueue.findIndex(w => w.id === id);
        index = pos >= 0 ? pos : Math.max(0, Math.min(index, sessionQueue.length - 1));
        if (current()?.id !== id) { stopAuto(); cancelStudyTimers(); }
      }
      syncTopActions(); syncLayout(); renderCrumb();
      if (mode === 'card') { renderStage(); renderRail(true); }
      if (mode === 'illustrated') pictures?.refreshFavorites();
    };

    function autoSpeakCurrent() {
      const w = current();
      if (!w || auto) return;
      if (mode === 'typing') { playWordCompat(w, false); return; }
      if (mode !== 'card') return;
      if (soundStudy) { listen(); return; }
      if (S.opts.hideWord) return;
      const pref = S.opts.autoSpeak ?? 'en';
      if (pref === 'en') playWordCompat(w, false);
      else if (pref === 'both') playWordCompat(w, !S.opts.hideMeaning && !stage.querySelector('.card.blur-m'));
    }

    // Active dwell threshold raised to 4.0s so accidental 1.5s page opens do not inflate daily streak (SRS-08 fixed!)
    function scheduleDwellActivity(w) {
      clearTimeout(dwellTimer);
      const reading = () => mode === 'card' || (mode === 'illustrated' && pictures?.canCount(w));
      if (!w || auto || !reading() || document.hidden || showSprintSummary) return;
      dwellTimer = setTimeout(() => {
        if (document.hidden || tools || drawerActive() || document.querySelector('dialog[open]') ||
          current()?.id !== w.id || !reading() || showSprintSummary) return;
        recordCardActivity(w);
      }, 4000);
    }

    function recordCardActivity(w) {
      if (mode === 'illustrated') S.markSeenWord(w);
      const goalReached = S.bumpActivity(w.id);
      syncSidebar();
      const counter = stage.querySelector('.sprint-today');
      if (counter) counter.textContent = '今日 ' + S.todayCount() + ' / ' + S.opts.dailyGoal;
      if (goalReached) toast('今日学习目标已达成！');
    }

    const onStudyPageHide = () => { pictures?.stop(); cancelStudyTimers(); S.stopAudio(); };
    window.addEventListener('pagehide', onStudyPageHide);
    const onReadingVisibility = () => scheduleDwellActivity(current());
    document.addEventListener('visibilitychange', onReadingVisibility);
    document.addEventListener('close', onReadingVisibility, true);
    const drawerObserver = new MutationObserver(records => {
      const open = shellEl.classList.contains('mobile-side-open');
      if (records.some(r => r.oldValue.split(/\s+/).includes('mobile-side-open') !== open)) {
        if (open) cancelStudyTimers();
        else onReadingVisibility();
      }
    });
    drawerObserver.observe(shellEl, { attributeFilter: ['class'], attributeOldValue: true });

    function syncIndexToWord(w) {
      if (!w) return;
      const idxInList = list().findIndex(x => x.id === w.id);
      if (idxInList >= 0) index = idxInList;
    }

    function stepSprint(delta, target, playOnArrival = true) {
      if (mode !== 'card' || deck || customDrillPool || !sprintSession) return false;
      if (!target && showSprintSummary) return true;
      // Arrows follow the retry queue. Explicit chapter positions always refer to a word ID.
      const nextInfo = target ? sprintSession.jumpToWord(target.id, list()) : sprintSession.browse(delta, list());
      if (!nextInfo?.word) return true;
      cancelStudyTimers();
      stopAuto(); S.sfx('flip');
      showSprintSummary = false;
      syncIndexToWord(nextInfo.word);
      saveSprintSnapshot();
      renderStage(delta > 0 ? 'next' : 'prev'); renderRail(); persist(); syncSidebar();
      if (playOnArrival) autoSpeakCurrent();
      return true;
    }

    function jumpToWord(i) {
      const target = list()[i];
      if (!target || (i === index && !showSprintSummary)) return;
      if (!stepSprint(i - index, target)) go(i);
    }

    function go(i, keepAuto) {
      const delta = i - index;
      if (!keepAuto && Math.abs(delta) === 1 && stepSprint(delta)) return;
      if (finalizePendingTypingRemove()) {
        cancelStudyTimers(keepAuto);
        if (!keepAuto) { stopAuto(); S.sfx('flip'); }
        resetTypingWord();
        if (i < index && i >= 0) index = i;
        syncTopActions(); syncLayout(); renderCrumb(); renderStage('next'); renderRail(true); persist(); syncSidebar();
        if (!keepAuto) autoSpeakCurrent();
        return;
      }
      const items = list();
      if (i < 0 || i >= items.length || i === index) return;
      cancelStudyTimers(keepAuto);
      if (!keepAuto) { stopAuto(); S.sfx('flip'); }
      const dir = i > index ? 'next' : 'prev';
      index = i; resetTypingWord();
      renderStage(dir); renderRail(); persist(); syncSidebar();
      if (!keepAuto) autoSpeakCurrent();
    }

    function shuffle() {
      const n = list().length;
      if (n < 2) return;
      const i = Math.floor(Math.random() * (n - 1));
      jumpToWord(i < index ? i : i + 1);
    }

    function clearCurrentRating() {
      const w = current();
      if (!w || typingAdvancing) return;
      const before = mode === 'card' && !deck && !customDrillPool ? sprintSession?.serialize() : null;
      if (!S.clearWordRating(w.id, before)) return;
      cancelStudyTimers();
      if (before && sprintSession.forgetResult(w.id)) saveSprintSnapshot();
      S.sfx('tap');
      if (deck === 'due' || deck === 'hard' || deck === 'leech') {
        sessionQueue = snapshotDeck(deck);
        if (index >= sessionQueue.length) index = Math.max(0, sessionQueue.length - 1);
        resetTypingWord();
      }
      syncTopActions(); syncLayout(); renderCrumb();
      if (mode === 'quiz') renderQuiz();
      else if (mode === 'cloze') renderCloze();
      else renderStage();
      renderRail(true);
      showRatingToast('已清除熟悉度标记', true);
    }

    // Keep grading, changing a grade, and clearing one in the same place.
    function openRatingPicker() {
      closeTopMore();
      const w = current();
      if (!w || showSprintSummary || typingAdvancing) return;
      stopAuto(); cancelStudyTimers();
      const state = S.masteryMap()[w.id];
      const selected = state === 'good' && S.srsRecordOf(w.id)?.lastRating === 'easy' ? 'easy' : state;
      const choices = [['again', '不认识'], ['vague', '模糊'], ['good', '已掌握'], ['easy', '熟词']];
      editorDlg.replaceChildren(
        h('div', { class: 'dlg-head' }, h('h2', { id: 'ed-title' }, mode === 'card' && !S.opts.hideWord ? '自评 · ' + w.word : '自评熟悉度'),
          h('button', { type: 'button', class: 'icon-btn bare', 'aria-label': '关闭', onclick: () => editorDlg.close() }, icon('close'))),
        h('p', { class: 'rating-instruction' }, !deck && !customDrillPool && mode === 'card'
          ? '选完自动换词，没记住的词会在本组再练。'
          : deck === 'due' && list().length === 1 ? '还剩这一个词。没记住可以留到稍后再练。' : '右侧是预计复习间隔。'),
        h('div', { class: 'ed-body rating-picker', onkeydown: e => {
          if (e.repeat || e.ctrlKey || e.altKey || e.metaKey || !/^[1-4]$/.test(e.key)) return;
          e.preventDefault();
          e.stopPropagation();
          e.currentTarget.querySelectorAll('button')[Number(e.key) - 1].click();
        } }, choices.map(([rating, label], i) =>
          h('button', { type: 'button', class: 'btn quiet', 'data-sfx': 'none', 'data-r': rating,
            'aria-pressed': String(rating === selected), onclick: () => {
              editorDlg.close();
              if (current()?.id === w.id) rateCurrent(rating);
            }
          }, h('kbd', { 'aria-hidden': 'true' }, String(i + 1)), label, h('small', null, S.nextIntervalLabel(w.id, rating))))));
      if (state) editorDlg.querySelector('.rating-picker').append(
        h('button', { class: 'btn quiet rating-clear', type: 'button', onclick: () => {
          editorDlg.close();
          if (current()?.id === w.id) clearCurrentRating();
        } }, '清除标记'));
      editorDlg.showModal();
      (editorDlg.querySelector('.rating-picker [aria-pressed=true]') ||
        editorDlg.querySelector('.rating-picker button'))?.focus({ preventScroll: true });
    }

    function rateCurrent(r) {
      const w = current();
      if (!w || typingAdvancing || showSprintSummary) return;
      // Guard rapid double-tap of same rating during 220ms auto-advance transition
      if (rateAdvanceTimer && pendingRateGuard && pendingRateGuard.id === w.id && pendingRateGuard.r === r) return;
      clearTimeout(rateAdvanceTimer);
      rateAdvanceTimer = null;
      pendingRateGuard = null;

      const isDue = deck === 'due';
      const isHard = deck === 'hard';
      const isLeech = deck === 'leech';
      // Attach transient queue state to the same undo entry as the rating, never to the SRS record.
      const sprintBefore = mode === 'card' && sprintSession && !deck && !customDrillPool
        ? sprintSession.serialize() : null;
      const { state, goalReached, intervalLabel, becameLeech, curedLeech, canUndo } = callRateWord(w.id, r, { mode, sprintBefore });
      S.sfx(goalReached ? 'celebrate' : (r === 'easy' ? 'good' : state));

      const statusToast = () => {
        const name = mode === 'card' && !S.opts.hideWord && !customDrillPool ? w.word + ' · ' : '';
        const grade = { again: '不认识', vague: '模糊', good: '已掌握', easy: '熟词' }[r];
        const retry = r === 'again' || r === 'vague';
        const timing = retry && sprintBefore && !sprintSession.serialize().exhausted.includes(w.id) ? '本组再练'
          : retry && (isDue || ((isLeech || isHard) && r === 'again'))
            ? (sessionQueue?.length === 1 ? '保留待复习' : '本轮再练')
            : intervalLabel;
        const extra = goalReached ? ' · 达成今日目标' : becameLeech ? ' · 已加入顽固错词'
          : curedLeech ? ' · 已移出顽固错词' : '';
        const feedback = grade + ' · ' + timing + extra;
        showRatingToast(name + feedback, canUndo, feedback);
      };

      // Micro-Sprint session intra-batch closed-loop handling in Card mode
      if (sprintBefore) {
        sprintSession.recordResult({ wordId: w.id, outcome: r });
        statusToast();
        if (sprintSession.isBatchComplete()) {
          stopAuto();
          showSprintSummary = true;
          saveSprintSnapshot();
          S.sfx('celebrate');
          renderCrumb(); renderStage(); renderRail();
          return;
        }
        const nextCur = sprintSession.current();
        if (nextCur?.word) syncIndexToWord(nextCur.word);
        saveSprintSnapshot();
        if (auto) autoMutatedCurrent = true;
        renderCrumb(); renderStage('next'); renderRail(); persist();
        if (!auto) rateAdvanceTimer = setTimeout(autoSpeakCurrent, 180);
        return;
      }

      if ((isDue || isHard || isLeech) && sessionQueue) {
        if (r === 'good' || r === 'easy') {
          sessionCleared++;
          const qi = sessionQueue.findIndex(x => x.id === w.id);
          if (qi >= 0) sessionQueue.splice(qi, 1);
          if (index >= sessionQueue.length) index = Math.max(0, sessionQueue.length - 1);
          if (auto) autoMutatedCurrent = true;
          resetTypingWord();
          statusToast();
          syncTopActions(); syncLayout(); renderCrumb(); renderStage('next'); renderRail(true);
          if (sessionQueue.length && !auto) rateAdvanceTimer = setTimeout(autoSpeakCurrent, 180);
          return;
        }
        if (r === 'again' || (isDue && r === 'vague')) {
          const qi = sessionQueue.findIndex(x => x.id === w.id);
          if (qi >= 0) sessionQueue.splice(qi, 1);
          const gap = r === 'again' ? 3 : 5;
          const reinsertAt = Math.min(sessionQueue.length, index + gap);
          sessionQueue.splice(reinsertAt, 0, w);
          if (index >= sessionQueue.length) index = 0;
          if (auto) autoMutatedCurrent = true;
          resetTypingWord();
          statusToast();
          renderCrumb(); renderStage('next'); renderRail(true);
          if (sessionQueue.length > 1 && !auto) rateAdvanceTimer = setTimeout(autoSpeakCurrent, 180);
          return;
        }
        statusToast();
        renderCrumb(); renderStage(); renderRail();
        if (index < sessionQueue.length - 1 && !auto) {
          pendingRateGuard = { id: w.id, r };
          rateAdvanceTimer = setTimeout(() => { pendingRateGuard = null; go(index + 1, auto); }, 200);
        }
        return;
      }

      statusToast();
      renderCrumb(); renderStage(); renderRail();
      // Preserve inline autoplay if active (RACE-01 fixed!)
      if ((r === 'good' || r === 'easy') && index < list().length - 1 && !auto) {
        pendingRateGuard = { id: w.id, r };
        rateAdvanceTimer = setTimeout(() => { pendingRateGuard = null; go(index + 1, false); }, 220);
      }
    }

    let playBtn, autoBtn, prevBtn, nextBtn, typingSlots, examInputEl, typingHintBtn, typingRevealBtn;
    let cardFavBtn = null;
    function keyHint(key) {
      return h('span', { class: 'desk-only' }, '（' + key + '）');
    }
    function focusActiveTypingControl() {
      if (mode !== 'typing' || typingFinished) return;
      if (S.opts.typingStyle === 'exam') examInputEl?.focus({ preventScroll: true });
      else { persistentTypingInput?.focus({ preventScroll: true }); clampTypingCursor(); }
    }

    function sequenceName() {
      return !S.opts.zh ? '英文' : S.opts.zhFirst ? '中 → 英' : '英 → 中';
    }
    function syncSpeed() {
      if (!speedButton) return;
      const speed = (S.opts.rate || 1) + '×';
      speedButton.querySelector('.sound-rate').textContent = speed;
      const label = '播放设置，' + sequenceName() + '，语速 ' + speed + '，每词 ' + S.opts.repeats + ' 遍';
      speedButton.title = label;
      speedButton.setAttribute('aria-label', label);
    }
    function setListening(on) {
      listening = on;
      if (!playBtn) return;
      setIcon(playBtn, auto ? 'loop' : on ? 'stop' : 'play');
      const ready = soundStudy && S.opts.zh ? sequenceName() : S.opts.zh ? '双语试听' : '英文试听';
      playBtn.querySelector('.lbl').textContent = auto ? '重听' : on ? '停止' : ready;
      playBtn.title = auto ? '从本词开头重听，随后继续连播' : on ? '停止播放' : '播放本词 · ' + sequenceName();
      playBtn.setAttribute('aria-label', auto ? '重听当前词并继续连播' : on ? '停止播放' : ready + '，播放本词');
      playBtn.querySelector('.eq')?.remove();
      if (on && !auto) playBtn.append(eqBars());
      if (auto) playBtn.removeAttribute('aria-pressed');
      else playBtn.setAttribute('aria-pressed', String(on));
    }
    const unsubPlayState = S.onPlayState(on => { if (!auto) setListening(on); });
    function syncAuto() {
      if (!autoBtn) return;
      const id = current()?.id;
      if (nextGroupAt && nextGroupAt !== id) nextGroupAt = '';
      if (pausedAt && pausedAt !== id) pausedAt = '';
      autoBtn.setAttribute('aria-pressed', String(auto));
      autoBtn.classList.toggle('primary', auto);
      playBtn?.classList.toggle('primary', !auto);
      const text = auto ? '暂停连播' : nextGroupAt ? '下一组' : pausedAt ? '继续连播' : '连播';
      autoBtn.title = auto ? '暂停，保留当前词' : nextGroupAt ? '从下一组开始连播' : pausedAt
        ? '从当前词开头继续连播' : sprintSession && !customDrillPool ? '连播至本组末尾' : '连播当前列表';
      autoBtn.replaceChildren(icon(auto ? 'stop' : nextGroupAt ? 'right' : 'loop', 'sm'), text);
    }
    function pauseSequence() {
      pausedAt = current()?.id || '';
      stopAuto();
    }
    function playbackBlocked(w, continuous) {
      const trigger = playBtn;
      toast('点一下开始' + (continuous ? '连播' : '朗读'), {
        label: '播放', durationMs: 5400, onClick: () => {
          if (!trigger?.isConnected || w.id !== current()?.id || S.isPlaying || document.querySelector('dialog[open]')) return;
          if (continuous) runAuto(); else listen();
        }
      });
    }
    async function listen() {
      if (auto) { pauseSequence(); return; }
      if (listening || S.isPlaying) { S.stopAudio(); setListening(false); return; }
      const w = current();
      if (!w) return;
      if (mode === 'card') cancelStudyTimers();
      setListening(true);
      try {
        const ok = await playWordCompat(w);
        if (!auto) setListening(S.isPlaying);
        if (ok) {
          recordCardActivity(w);
        } else if (!auto && !S.isPlaying && S.lastAudioError && S.lastAudioError !== 'PAUSED') {
          if (S.lastAudioError === 'NotAllowedError') playbackBlocked(w, false);
          else toast(navigator.onLine === false ? '录音未缓存，请联网后播放' : '录音暂时无法播放');
        }
      } catch (_) {
        if (!auto) setListening(false);
      }
    }
    async function runAuto() {
      if (!current()) return;
      cancelStudyTimers();
      pausedAt = nextGroupAt = '';
      const run = ++autoRun;
      auto = true; syncAuto(); setListening(true);
      try {
        while (auto && run === autoRun) {
          autoMutatedCurrent = false;
          const w = current();
          if (!w) { stopAuto(); return; }
          const reps = Math.max(1, S.opts.repeats || 1);
          let ok = false;
          for (let r = 0; r < reps; r++) {
            ok = await playWordCompat(w);
            if (!auto || run !== autoRun) return;
            if (!ok) {
              // The old clip may have yielded to a different player. Do not stop its replacement.
              stopAuto(false);
              if (S.lastAudioError === 'NotAllowedError') playbackBlocked(w, true);
              else if (S.lastAudioError && S.lastAudioError !== 'PAUSED') toast(navigator.onLine === false ? '录音未缓存，连播已暂停' : '录音暂时无法播放，连播已暂停');
              return;
            }
            if (r < reps - 1) await sleep(350);
            if (!auto || run !== autoRun) return;
          }
          S.markSeenWord(w);
          recordCardActivity(w);
          await sleep(Math.max(0.1, S.opts.gap ?? 0.6) * 1000);
          if (!auto || run !== autoRun) return;
          // RACE-01 Fix: if user rated & spliced queue during playback/gap, current() already points to the next word!
          if (autoMutatedCurrent) {
            if (!list().length) { stopAuto(); toast('本轮连播结束'); return; }
            setListening(true);
            continue;
          }
          if (mode === 'card' && !deck && !customDrillPool && sprintSession && !showSprintSummary) {
            const next = sprintSession.neighbor(1, list());
            if (!next || next.crossesBatch) {
              if (next?.crossesBatch) nextGroupAt = w.id;
              stopAuto();
              toast(nextGroupAt ? '本组听完了，可以继续下一组' : '本章连播结束');
              return;
            }
            const nextInfo = sprintSession.jumpTo(next.queueIndex);
            if (nextInfo?.word) syncIndexToWord(nextInfo.word);
            saveSprintSnapshot();
            renderStage('next'); renderRail(); persist();
            setListening(true);
            continue;
          }
          if (index >= list().length - 1) { stopAuto(); toast('本轮连播结束'); return; }
          go(index + 1, true);
          setListening(true);
        }
      } catch (_) {
        if (run === autoRun) stopAuto();
      }
    }
    function toggleAuto() {
      if (auto) { pauseSequence(); return; }
      if (nextGroupAt && nextGroupAt === current()?.id) {
        nextGroupAt = '';
        hideToast();
        stepSprint(1, null, false);
      }
      runAuto();
    }

    // ================= TYPING MODE (GUIDED SLOTS + EXAM BLIND TYPING + UK/US EQUIVALENCE + DIFF) =================
    function getTypingAcceptedForms(w) {
      if (!w) return [];
      const alts = S.altSpellingsOf ? S.altSpellingsOf(w) : [];
      if (E()?.spelling?.getAcceptedVariants) return E().spelling.getAcceptedVariants(w.word, alts);
      return [w.word, ...alts];
    }

    function renderTypingSlots() {
      if (!typingSlots || !current()) return;
      const w = current();
      const target = activeTargetStr || w.word;
      typingSlots.classList.toggle('compact', target.length >= 12);
      const frag = [];
      let chunk = [];
      const flush = () => {
        if (!chunk.length) return;
        frag.push(h('span', { class: 'word-chunk', style: '--letters:' + chunk.length }, chunk));
        chunk = [];
      };
      [...target].forEach((ch, i) => {
        if (ch === ' ') {
          flush();
          frag.push(h('span', { class: 'ch space', 'aria-hidden': 'true' }, ' '));
        } else if (ch === '-') {
          flush();
          frag.push(h('span', { class: 'ch hyphen', 'aria-hidden': 'true' }, '-'));
        } else {
          const hinted = showHint && (answerShown || i === typed.length);
          const cls = i < typed.length ? 'ch done' : 'ch' + (i === typed.length ? ' cur' : '') + (hinted ? ' hint' : '');
          chunk.push(h('span', { class: cls }, i < typed.length || hinted ? ch : '_'));
        }
      });
      flush();
      typingSlots.replaceChildren(...frag);
      stage.querySelector('.pron')?.classList.toggle('typing-ipa-mask', !showHint);
      if (typingHintBtn) typingHintBtn.replaceChildren(showHint ? '隐藏提示' : '提示', keyHint('F2'));
      if (typingRevealBtn) typingRevealBtn.title = answerShown ? (index < list().length - 1 ? '跳过本词（Enter）' : '完成本词（Enter）') : '看答案会将该词加入生词本';
      if (typingRevealBtn) typingRevealBtn.replaceChildren(answerShown ? (index < list().length - 1 ? '跳过' : '完成本词') : '看答案', keyHint('Enter'));
    }

    function recordTypingMiss(w, wrongStr) {
      if (!w) return;
      let existing = typingMisses.find(m => m.word.id === w.id);
      if (!existing) {
        existing = { word: w, wrongInput: wrongStr || '' };
        typingMisses.push(existing);
      } else if (wrongStr && !existing.wrongInput) {
        existing.wrongInput = wrongStr;
      }
    }

    // A drill has its own fixed pool. Only the parent review queue shrinks.
    function removeReviewedWord(id) {
      if (!sessionQueue || !['due', 'hard', 'leech'].includes(deck)) return;
      const qi = sessionQueue.findIndex(x => x.id === id);
      if (qi < 0) return;
      sessionQueue.splice(qi, 1);
      sessionCleared++;
      if (!customDrillPool) {
        if (qi < index) index--;
        index = Math.min(index, Math.max(0, sessionQueue.length - 1));
      }
    }

    function completeTypedWord(w, cleanRecall, variantBannerText = '') {
      wordsDone++;
      if (cleanRecall) { streakOk++; firstTryCleanWords++; }
      else { streakOk = 0; recordTypingMiss(w, ''); }
      S.markSeenWord(w);
      const isReviewDeck = (deck === 'due' || deck === 'hard' || deck === 'leech') && sessionQueue;
      let goalReached = false;
      const retryingMiss = customDrillPool && ['again', 'vague'].includes(S.masteryMap()[w.id]);
      const verified = cleanRecall && (isReviewDeck || retryingMiss);
      const isLast = index >= list().length - 1;
      if (verified) {
        const res = callRateWord(w.id, 'good', { mode: 'typing' });
        goalReached = res.goalReached;
        if (customDrillPool) removeReviewedWord(w.id);
        else pendingTypingRemove = () => removeReviewedWord(w.id);
      } else {
        goalReached = S.bumpActivity(w.id);
      }
      S.sfx(goalReached || isLast ? 'celebrate' : 'good');
      const wordAcc = wordsDone > 0 ? Math.round(firstTryCleanWords / wordsDone * 100) : 100;
      if (variantBannerText) toast(variantBannerText);
      else if (isLast) toast(`本列拼写已完成！共 ${wordsDone} 词 · 首遍全对率 ${wordAcc}%`);
      else if (goalReached) toast('今日学习目标已达成！');
      else toast(verified ? '拼写正确，已掌握' : cleanRecall ? '拼写正确' : '已完成订正');
      syncSidebar();
      typingAdvancing = true;
      // Changing the typing style resets the word and would discard its pending removal.
      stage.querySelectorAll('.typing-box button').forEach(btn => { btn.disabled = true; });
      if (examInputEl) examInputEl.readOnly = true;
      const run = ++typingRun;
      (async () => {
        try {
          await Promise.race([playWordCompat(w, { withZh: false, delayMs: 160 }), sleep(2700)]);
          await sleep(260);
          if (run !== typingRun || mode !== 'typing') return;
          const removed = finalizePendingTypingRemove();
          typingAdvancing = false;
          if (isLast || !list().length) {
            typingFinished = true;
            syncTopActions(); syncLayout(); renderCrumb(); renderStage(); renderRail(true);
          } else if (removed) {
            resetTypingWord();
            syncTopActions(); syncLayout(); renderCrumb(); renderStage('next'); renderRail(true);
            if (current()) { autoSpeakCurrent(); requestAnimationFrame(focusActiveTypingControl); }
          } else {
            go(index + 1);
            requestAnimationFrame(focusActiveTypingControl);
          }
        } catch (_) {
          if (run === typingRun) typingAdvancing = false;
        }
      })();
    }

    function revealTypingAnswer() {
      const w = current();
      if (!w || typingAdvancing || typingFinished) return;
      recordTypingMiss(w, S.opts.typingStyle === 'exam' ? examDraft : typed);
      if (!wordRatedAgain) {
        wordRatedAgain = true;
        callRateWord(w.id, 'again', { mode: 'typing' });
        patchRailWord(w.id); syncSidebar();
      }
      if (!answerShown && !examGradeResult) {
        answerShown = true;
        showHint = true; usedHint = true; streakOk = 0;
        S.sfx('tap');
        if (S.opts.typingStyle === 'exam') {
          // The previous attempt is already saved in typingMisses. Clear the input
          // so the revealed answer is visible and a second Enter really skips.
          examDraft = ''; examGradeResult = null;
          renderStage();
          requestAnimationFrame(focusActiveTypingControl);
        } else renderTypingSlots();
        toast('已加入生词本，可以跟着答案再拼一次');
        return;
      }
      wordsDone++;
      if (index < list().length - 1) {
        go(index + 1);
        requestAnimationFrame(focusActiveTypingControl);
      } else {
        typingFinished = true;
        renderStage();
      }
    }

    function handleTypeBackspace() {
      if (S.opts.typingStyle === 'exam' || !typed.length || typingAdvancing) return;
      while (typed.length > 1 && (typed[typed.length - 1] === ' ' || typed[typed.length - 1] === '-')) {
        typed = typed.slice(0, -1);
      }
      typed = typed.slice(0, -1);
      if (!typed.length) activeTargetStr = '';
      S.sfx('back');
      renderTypingSlots();
    }

    function handleTypeChar(ch) {
      const w = current();
      if (!w || typingFinished || typingAdvancing || S.opts.typingStyle === 'exam') return;
      const forms = getTypingAcceptedForms(w);
      let target = activeTargetStr || w.word;
      if (ch === ' ') {
        // Natural spacebar on multi-word headwords (e.g. "carbon dioxide") plays dedicated spacebar SFX without stopping audio!
        if (typed.endsWith(' ') || target[typed.length] === ' ') {
          S.sfx('space');
          return;
        }
        listen();
        return;
      }
      if (ch === '-' && typed.endsWith('-')) return;

      // Check if user's prefix + ch matches canonical headword OR an official US/UK accepted variant!
      const advanceSeparators = (str, pref) => {
        let p = pref;
        while (p.length < str.length && (str[p.length] === ' ' || str[p.length] === '-')) {
          p += str[p.length];
        }
        return p;
      };

      let matchedForm = null;
      let nextTyped = '';
      for (const candForm of [target, ...forms]) {
        if (typed && !candForm.toLowerCase().startsWith(typed.toLowerCase())) continue;
        const alignedPref = advanceSeparators(candForm, candForm.slice(0, typed.length));
        if (alignedPref.length < candForm.length && candForm[alignedPref.length].toLowerCase() === ch.toLowerCase()) {
          matchedForm = candForm;
          nextTyped = alignedPref + candForm[alignedPref.length];
          break;
        }
      }

      if (matchedForm) {
        activeTargetStr = matchedForm;
        typed = advanceSeparators(matchedForm, nextTyped);
        sessionOk++;
        renderTypingSlots();
        if (typed.length === matchedForm.length) {
          const cleanRecall = !usedHint && wordWrong === 0;
          const isAlt = matchedForm.toLowerCase() !== w.word.toLowerCase();
          const banner = isAlt ? `✓ 美/英拼写双通正确（${matchedForm} ⇄ 词书词头 ${w.word}）` : '';
          completeTypedWord(w, cleanRecall, banner);
        } else {
          S.sfx('key');
        }
      } else {
        wordWrong++; sessionWrong++; streakOk = 0;
        recordTypingMiss(w, typed + ch);
        S.sfx('error');
        if (wordWrong === 3 && !wordRatedAgain) {
          wordRatedAgain = true;
          const res = callRateWord(w.id, 'again', { mode: 'typing' });
          patchRailWord(w.id); syncSidebar();
          toast(res?.becameLeech ? `错 3 次 · 已归入「顽固错词」` : '错 3 次，已自动加入生词本');
        }
        if (typingSlots) { typingSlots.classList.remove('shake'); void typingSlots.offsetWidth; typingSlots.classList.add('shake'); }
      }
    }

    function resetCorrection() {
      if (!examGradeResult) return;
      examGradeResult = null;
      examInputEl?.classList.remove('is-bad');
      examInputEl?.removeAttribute('aria-invalid');
      stage.querySelector('.typing-box .diff-panel')?.remove();
      typingHintBtn?.replaceChildren(showHint ? '隐藏提示' : '提示', keyHint('F2'));
      if (typingRevealBtn && !answerShown) typingRevealBtn.title = '看答案会将该词加入生词本';
      typingRevealBtn?.replaceChildren(answerShown ? (index < list().length - 1 ? '跳过' : '完成本词') : '看答案');
    }

    function submitExamTyping() {
      const w = current();
      if (!w || typingFinished || typingAdvancing) return;
      const val = (examInputEl?.value ?? examDraft).trim();
      if (!val) {
        if (answerShown) revealTypingAnswer();
        else {
          toast('请先输入单词', { durationMs: 1400 });
          examInputEl?.focus({ preventScroll: true });
        }
        return;
      }
      const grade = E()?.spelling?.grade
        ? E().spelling.grade(w.word, val, { extraAlts: S.altSpellingsOf ? S.altSpellingsOf(w) : [] })
        : { ok: val.toLowerCase() === w.word.toLowerCase(), exact: val.toLowerCase() === w.word.toLowerCase(), isUsUkVariant: false, diffOps: [] };
      if (grade.ok) {
        sessionOk += w.word.length;
        examGradeResult = null;
        examUkUsBanner = grade.isUsUkVariant ? (grade.variantBanner || `✓ 美/英拼写双通正确（${val} ⇄ 词书词头：${w.word}）`) : '';
        if (examInputEl) { examInputEl.classList.remove('is-bad'); examInputEl.classList.add('is-ok'); }
        const cleanRecall = !usedHint && wordWrong === 0;
        completeTypedWord(w, cleanRecall, examUkUsBanner);
      } else {
        wordWrong++; sessionWrong++; streakOk = 0;
        examDraft = val;
        examGradeResult = grade;
        recordTypingMiss(w, val);
        S.sfx('error');
        const typoWord = getWordByLower(val);
        const confusedWordId = typoWord && typoWord.id !== w.id ? typoWord.id : undefined;
        if (!wordRatedAgain) {
          wordRatedAgain = true;
          const res = callRateWord(w.id, 'again', { mode: 'typing', confusedWordId });
          patchRailWord(w.id); syncSidebar();
          if (res?.becameLeech) toast(`已累计遗忘 ${S.srsRecordOf(w.id).lapses} 次 · 已归入「顽固错词」`);
        }
        renderStage();
        requestAnimationFrame(() => {
          if (examInputEl) { examInputEl.focus(); examInputEl.select(); }
        });
      }
    }

    // ================= QUIZ ENGINE (4 IELTS TYPES + SMART CONFUSABLES + CONTRASTIVE CARD + FULL AUDIO) =================
    function startQuiz(customPool) {
      clearTimeout(quizTimer); quizAnswerRun++;
      const base = customPool || list();
      const shuffled = shuffleArr(base);
      quizPool = customPool ? shuffled : shuffled.slice(0, quizSize === 0 ? shuffled.length : Math.min(quizSize, shuffled.length));
      quizIdx = 0; quizPicked = null; quizMisses = []; quizScore = 0; quizPeekZh = false;
      buildQuizQuestion();
      renderQuiz();
    }
    function buildQuizQuestion() {
      const w = quizPool[quizIdx];
      if (!w) { quizOpts = []; return; }
      let distractors = [];
      if (E()?.distractors?.pick) {
        distractors = E().distractors.pick(w, 3, {
          quizType,
          srsRecord: S.srsRecordOf ? S.srsRecordOf(w.id) : null
        });
      }
      if (distractors.length < 3) {
        const normM = x => S.plainMeaning(x).replace(/[\s；;，,]/g, '');
        const usedM = new Set([normM(w), ...distractors.map(normM)]);
        for (const x of shuffleArr(S.words)) {
          if (distractors.length >= 3) break;
          if (x.id === w.id || distractors.some(d => d.id === x.id)) continue;
          const mk = normM(x);
          if (mk && usedM.has(mk)) continue;
          usedM.add(mk);
          distractors.push(x);
        }
      }
      quizOpts = shuffleArr([w, ...distractors.slice(0, 3)]);
      quizPicked = null;
      quizPeekZh = false;
      const nextQ = quizPool[quizIdx + 1];
      if (nextQ?.imageUrl) { const pre = new Image(); pre.decoding = 'async'; pre.src = S.mediaUrl(practiceArt(nextQ).imageUrl); }
      prefetchEnglishAudio(quizPool, quizIdx, 2);
      if (quizType === 'img2en' || quizType === 'audio2zh' || quizType === 'audio2en') {
        playWordCompat(w, false);
      }
    }
    function advanceQuiz() {
      clearTimeout(quizTimer); quizAnswerRun++;
      if (mode !== 'quiz') return;
      quizIdx++;
      if (quizIdx < quizPool.length) buildQuizQuestion();
      else { quizPicked = null; S.sfx('celebrate'); }
      renderQuiz();
      if (!wideCardMQ.matches) window.scrollTo({ top: 0, behavior: 'instant' });
    }
    function answerQuiz(optWord) {
      if (quizPicked !== null) return;
      const target = quizPool[quizIdx];
      if (!target) return;
      quizPicked = optWord.id;
      const ok = optWord.id === target.id;
      const run = ++quizAnswerRun;
      S.markSeenWord(target);
      if (ok) {
        quizScore++;
        const prevSt = S.masteryMap()[target.id] || '';
        const nextRating = ((quizType === 'en2zh' || quizType === 'audio2zh') && prevSt === 'again') ? 'vague' : 'good';
        const { goalReached } = callRateWord(target.id, nextRating, { mode: 'quiz' });
        // Recognition after a lapse is only a partial recall. Keep it for verification.
        if (nextRating === 'good') removeReviewedWord(target.id);
        S.sfx(goalReached ? 'celebrate' : 'good');
        if (goalReached) toast('今日学习目标已达成！');
      } else {
        S.sfx('error');
        if (!quizMisses.some(m => m.id === target.id)) quizMisses.push(target);
        callRateWord(target.id, 'again', { mode: 'quiz', confusedWordId: optWord.id });
      }
      const audioPromise = playWordCompat(target, { withZh: false, delayMs: 160 });
      syncTopActions(); renderCrumb(); renderRail();
      renderQuiz();
      if (!ok && !wideCardMQ.matches) {
        const feedback = stage.querySelector('.contrast-card');
        const bottom = document.querySelector('.mobile-tabbar')?.getBoundingClientRect().top || innerHeight;
        if (feedback && feedback.getBoundingClientRect().bottom > bottom - 10) {
          feedback.scrollIntoView({ block: 'nearest', behavior: 'instant' });
        }
      }
      if (ok && !desktop.wide.matches) {
        // The compact quiz advances after pronunciation. Desktop waits for Next / Enter.
        Promise.all([Promise.race([audioPromise, sleep(2700)]), sleep(680)])
          .then(() => {
            if (run === quizAnswerRun && mode === 'quiz' && quizPicked === target.id) advanceQuiz();
          })
          .catch(() => {});
      }
    }

    // On desktop, keep both choices and the explanation beside one another.
    // Reuse the image and controls when the browser crosses the layout breakpoint.
    function placeQuizFeedback() {
      const body = stage.querySelector('.question .quiz-body');
      const feedback = body?.querySelector('.contrast-card');
      if (!feedback) return;
      const picture = body.querySelector('.art-frame');
      if (wideCardMQ.matches) {
        body.append(feedback);
        feedback.querySelector('.is-target').append(picture);
      } else {
        body.append(picture);
        body.querySelector('.quiz-left').append(feedback);
      }
    }

    function renderQuiz() {
      if (!quizPool.length) {
        stage.replaceChildren(h('div', { class: 'empty-card' },
          h('span', { class: 'empty-ico' }, icon('quiz')),
          h('b', null, '当前词列为空，无法出题'),
          h('p', null, '先回到学习词卡浏览单词或切换章节，再开启四选一速测。'),
          h('div', { class: 'empty-acts' }, h('button', { type: 'button', class: 'btn primary', onclick: () => switchMode('card') }, '返回词卡'))));
        return;
      }
      const wrongCount = quizMisses.length;
      const head = h('div', { class: 'quiz-head' },
        h('div', { class: 'seg', role: 'group', 'aria-label': '题型' },
          [['en2zh', '看英选义'], ['img2en', '看图选词'], ['audio2zh', '纯听音辨义'], ['audio2en', '听音辨形']].map(([k, lbl]) =>
            h('button', { type: 'button', 'aria-pressed': String(quizType === k), disabled: quizPicked !== null,
              onclick: () => {
                if (quizType === k) return;
                quizType = k;
                S.stopAudio();
                if (quizIdx < quizPool.length) buildQuizQuestion();
                renderQuiz();
              } }, lbl))),
        h('div', { class: 'quiz-head-right' },
          (quizScore > 0 || wrongCount > 0) ? h('span', { class: 'quiz-score-pill num' },
            '答对 ', h('span', { class: 'ok-n' }, String(quizScore)), ' · 错 ', h('span', { class: 'bad-n' }, String(wrongCount))) : null,
          h('div', { class: 'seg compact', role: 'group', 'aria-label': '题量' },
            [[10, '10 题'], [20, '20 题'], [0, deck ? '全部' : '整章']].map(([n, lbl]) =>
              h('button', { type: 'button', 'aria-pressed': String(quizSize === n), disabled: quizPicked !== null, onclick: () => { if (quizSize === n) return; quizSize = n; startQuiz(); } }, lbl)))));

      if (quizIdx >= quizPool.length) {
        const pct = Math.round(quizScore / quizPool.length * 100);
        const hasMoreInDeck = list().length > 0;
        const subtitle = quizMisses.length
          ? `错题已自动收录进生词本（${quizMisses.length} 词）· 按 Enter 重测错词`
          : !hasMoreInDeck
            ? '本轮复习完成，按 Enter 返回词卡'
            : sessionQueue && ['due', 'hard', 'leech'].includes(deck)
              ? `还有 ${sessionQueue.length} 个词需要巩固，按 Enter 继续复习`
              : '全部答对，按 Enter 再来一轮';
        stage.replaceChildren(h('div', { class: 'quiz-wrap' }, hasMoreInDeck ? head : null,
          h('div', { class: 'card quiz-summary' },
            progressRing(pct, 64),
            h('h2', null, `本轮完成 · 答对 ${quizScore} / ${quizPool.length}`),
            h('p', { class: 'crumb-sub' }, subtitle),
            quizMisses.length ? h('ul', { class: 'quiz-miss-list' }, quizMisses.map((w, mi) =>
              h('li', { class: 'quiz-miss-row' },
                h('button', { type: 'button', class: 'quiz-miss-main', title: '点击查看词条详情', onclick: () => openDetail(quizMisses, mi) },
                  h('b', { lang: 'en' }, w.word), h('span', null, S.plainMeaning(w))),
                speakerButton(w, '试听 ' + w.word)))) : null,
            h('div', { style: 'display:flex;gap:.6rem;margin-top:.5rem;flex-wrap:wrap;justify-content:center' },
              quizMisses.length ? h('button', { type: 'button', class: 'btn primary', onclick: () => startQuiz(quizMisses) }, '重测错词（' + quizMisses.length + '）') : null,
              quizMisses.length ? h('button', { type: 'button', class: 'btn', onclick: () => switchMode('typing', quizMisses) }, '去拼写错词') : null,
              hasMoreInDeck ? h('button', { type: 'button', class: 'btn' + (quizMisses.length ? '' : ' primary'), onclick: () => startQuiz() }, '再来一轮') : null,
              h('button', { type: 'button', class: 'btn' + (!quizMisses.length && !hasMoreInDeck ? ' primary' : ' quiet'), onclick: () => switchMode('card') }, '回到词卡')))));
        return;
      }

      const w = quizPool[quizIdx], picture = practiceArt(w), img = S.mediaUrl(picture.imageUrl);
      const isWrong = quizPicked !== null && quizPicked !== w.id;
      const pickedObj = isWrong ? (quizOpts.find(o => o.id === quizPicked) || S.byId.get(quizPicked)) : null;
      const isAudioOnly = quizType === 'audio2zh' || quizType === 'audio2en';
      const chooseEnOption = quizType === 'img2en' || quizType === 'audio2en';
      const maskQuizFav = (chooseEnOption || isAudioOnly) && quizPicked === null;
      const maskArtBeforeAnswer = isAudioOnly && quizPicked === null;

      const optsEl = h('div', { class: 'quiz-opts' }, quizOpts.map((opt, idx) => {
        const isCorrect = opt.id === w.id, isPicked = quizPicked === opt.id;
        const cls = 'quiz-opt' + (quizPicked !== null ? (isCorrect ? ' ok' : isPicked ? ' bad' : '') : '');
        return h('button', { type: 'button', class: cls, 'data-sfx': 'none', disabled: quizPicked !== null, onclick: () => answerQuiz(opt) },
          h('span', { class: 'qk num' }, String(idx + 1)),
          h('span', { lang: chooseEnOption ? 'en' : 'zh-CN', style: chooseEnOption ? 'font-family:var(--display);font-size:1.12rem' : '' },
            chooseEnOption ? opt.word : S.plainMeaning(opt)),
          quizPicked !== null && isCorrect ? h('span', { class: 'desk-only ok-mark' }, icon('check')) : null);
      }));
      const showZhNow = quizPeekZh || quizPicked !== null;
      const wrongBar = isWrong ? renderContrastCard(w, pickedObj, advanceQuiz, () => renderRail()) : null;

      const promptHeader = quizType === 'en2zh'
        ? [h('h2', { class: 'headword', lang: 'en', style: '--word-em:' + wordWidthEm(w.word) }, w.word), h('div', { class: 'pron' }, ipaNodes(w), speakerButton(w))]
        : quizType === 'audio2zh'
          ? [
              h('div', { class: 'quiz-prompt-row' },
                h('button', { type: 'button', class: 'btn primary', 'data-sfx': 'none', onclick: () => playWordCompat(w, false) }, icon('headphones', 'sm'), '重听发音', keyHint('Space')),
                quizPicked !== null ? h('span', { class: 'plate', lang: 'en' }, w.word + ' ' + (w.ipa || '')) : h('span', { class: 'plate' }, '盲听辨义 · 作答后揭晓词形与插画'))
            ]
          : [
              h('div', { class: 'quiz-prompt-row' },
                h('button', { type: 'button', class: 'btn' + (isAudioOnly ? ' primary' : ''), 'data-sfx': 'none', onclick: () => playWordCompat(w, false) }, icon(isAudioOnly ? 'headphones' : 'speaker', 'sm'), '听发音', keyHint('Space')),
                !showZhNow ? h('button', { type: 'button', class: 'btn quiet', onclick: () => { quizPeekZh = true; renderQuiz(); } }, icon('eye', 'sm'), '显示中文提示') : null),
              showZhNow ? h('p', { class: 'quiz-zh-hint' }, S.plainMeaning(w)) : null
            ];

      // Keep the four original question types and length choices behind compact controls.
      const compactChoice = (group, label) => {
        const buttons = [...group.querySelectorAll('button')];
        return h('select', { 'aria-label': label, disabled: quizPicked !== null,
          onchange: e => buttons[e.target.selectedIndex].click() }, buttons.map(btn =>
            h('option', { selected: btn.getAttribute('aria-pressed') === 'true' }, btn.textContent)));
      };
      const controls = h('div', { class: 'desk-only q-head' },
        compactChoice(head.querySelector('.seg'), '题型'),
        compactChoice(head.querySelector('.seg.compact'), '题量'),
        h('progress', { value: quizIdx + 1, max: quizPool.length, 'aria-label': '测试进度' }),
        h('span', null, '第 ' + (quizIdx + 1) + ' / ' + quizPool.length + ' 题'));
      const footer = h('div', { class: 'quiz-foot' },
        h('span', null, icon('keyboard'), quizPicked === null ? '按 1–4 键选择答案' : '按 Enter 键继续'),
        quizPicked !== null ? h('button', { class: 'btn primary', type: 'button', onclick: advanceQuiz },
          quizIdx + 1 === quizPool.length ? '查看结果' : '下一题', icon('arrow')) : null);
      stage.replaceChildren(h('div', { class: 'quiz-wrap question', 'data-type': quizType }, head, controls,
        h('article', { class: 'card' },
          h('div', { class: 'card-progress', 'aria-hidden': 'true' }, h('span', { style: 'width:' + ((quizIdx + 1) / quizPool.length * 100).toFixed(1) + '%' })),
          h('div', { class: 'quiz-body' },
            h('div', { class: 'quiz-left' },
              h('div', { class: 'entry-meta' },
                h('span', { class: 'plate num' }, `第 ${quizIdx + 1} / ${quizPool.length} 题`),
                h('span', { class: 'plate desk-only' }, '按键 1–4 速答'),
                favButton(w, '', () => patchRailWord(w.id), { maskWord: maskQuizFav })),
              promptHeader,
              optsEl,
              wrongBar),
            h('div', { class: 'art-frame' },
              h('figure', {
                class: 'art' + (maskArtBeforeAnswer ? ' art-audio-masked' : ''),
                tabindex: '0', role: 'button',
                'aria-label': maskArtBeforeAnswer ? '盲听模式，点击重听发音' : '放大查看配图',
                title: maskArtBeforeAnswer ? '点击重听发音（作答后揭晓插画）' : '点击放大配图',
                onclick: () => {
                  if (maskArtBeforeAnswer) playWordCompat(w, false);
                  else openLightbox(picture, { pureImage: quizPicked === null });
                },
                onkeydown: e => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault(); e.stopPropagation();
                    if (maskArtBeforeAnswer) playWordCompat(w, false);
                    else openLightbox(picture, { pureImage: quizPicked === null });
                  }
                }
              },
                img ? h('img', { src: img, alt: '配图提示', decoding: 'async', onerror: missingArt }) : h('span', { class: 'noimg' }, '暂无配图'))))), footer));
      if (wrongBar && wideCardMQ.matches) placeQuizFeedback();
    }

    // ================= CONTEXT & COLLOCATION CLOZE ENGINE (4-CHOICE & IELTS EXAM GAP-FILL) =================
    let clozeInputEl = null;
    function startCloze(customPool) {
      clearTimeout(clozeTimer); clozeRun++;
      const base = customPool || list();
      const shuffled = shuffleArr(base);
      clozePool = customPool ? shuffled : shuffled.slice(0, clozeSize === 0 ? shuffled.length : Math.min(clozeSize, shuffled.length));
      clozeIdx = 0; clozePicked = null; clozeFillDraft = ''; clozeFillGrade = null; clozeMisses = []; clozeScore = 0;
      buildCurrentCloze();
      renderCloze();
    }
    function buildCurrentCloze() {
      const w = clozePool[clozeIdx];
      if (!w) { clozeQ = null; return; }
      clozePicked = null; clozeFillDraft = ''; clozeFillGrade = null;
      const srsRec = S.srsRecordOf ? S.srsRecordOf(w.id) : null;
      if (E()?.cloze?.buildQuestion) {
        clozeQ = E().cloze.buildQuestion(w, {
          preferExample: clozeSource === 'example',
          distractorCount: 3,
          srsRecord: srsRec,
          exampleIndex: srsRec?.reps || 0
        });
      } else {
        const col = S.collocationsOf(w)[0] || { en: w.word, zh: S.plainMeaning(w) };
        clozeQ = {
          word: w, sourceType: 'collocation', promptEn: col.en,
          promptTokens: [{ text: col.en.replace(new RegExp(w.word, 'ig'), ''), mask: false }, { text: w.word, mask: true }],
          promptZh: col.zh || S.plainMeaning(w),
          maskedDefTokens: [], targetAnswer: w.word, acceptedAnswers: [w.word],
          choices: shuffleArr([w, ...S.words.filter(x => x.id !== w.id).slice(0, 3)])
        };
      }
      const nextW = clozePool[clozeIdx + 1];
      if (nextW?.imageUrl) { const pre = new Image(); pre.decoding = 'async'; pre.src = S.mediaUrl(practiceArt(nextW).imageUrl); }
      prefetchEnglishAudio(clozePool, clozeIdx, 2);
    }
    function advanceCloze() {
      clearTimeout(clozeTimer); clozeRun++;
      if (mode !== 'cloze') return;
      clozeIdx++;
      if (clozeIdx < clozePool.length) buildCurrentCloze();
      else { clozePicked = null; S.sfx('celebrate'); }
      renderCloze();
      if (!wideCardMQ.matches) window.scrollTo({ top: 0, behavior: 'instant' });
    }
    function answerClozeChoice(optWord) {
      if (!clozeQ || clozePicked !== null) return;
      const target = clozeQ.word;
      clozePicked = optWord.id;
      const ok = optWord.id === target.id;
      const run = ++clozeRun;
      S.markSeenWord(target);
      if (ok) {
        clozeScore++;
        const { goalReached } = callRateWord(target.id, 'good', { mode: 'cloze' });
        removeReviewedWord(target.id);
        S.sfx(goalReached ? 'celebrate' : 'good');
        if (goalReached) toast('今日学习目标已达成！');
      } else {
        S.sfx('error');
        if (!clozeMisses.some(m => m.id === target.id)) clozeMisses.push(target);
        callRateWord(target.id, 'again', { mode: 'cloze', confusedWordId: optWord.id });
      }
      const audioP = playWordCompat(target, { withZh: false, delayMs: 160 });
      syncTopActions(); renderCrumb(); renderRail(); renderCloze();
      if (ok) {
        Promise.all([Promise.race([audioP, sleep(2700)]), sleep(720)])
          .then(() => {
            if (run === clozeRun && mode === 'cloze' && clozePicked === target.id) advanceCloze();
          })
          .catch(() => {});
      }
    }
    function submitClozeFill(reveal = false) {
      if (!clozeQ || clozePicked !== null) return;
      const target = clozeQ.word;
      const val = (clozeInputEl?.value ?? clozeFillDraft).trim();
      if (!val && !reveal) {
        toast('请先填写单词', { durationMs: 1400 });
        clozeInputEl?.focus({ preventScroll: true });
        return;
      }
      if (reveal) {
        clozePicked = '__REVEAL__';
        clozeFillDraft = '';
        clozeFillGrade = null;
        if (!clozeMisses.some(m => m.id === target.id)) clozeMisses.push(target);
        callRateWord(target.id, 'again', { mode: 'cloze' });
        S.sfx('tap');
        playWordCompat(target, { withZh: false, delayMs: 120 });
        syncTopActions(); renderCrumb(); renderRail(); renderCloze();
        return;
      }
      const norm = val.toLowerCase().replace(/\s+/g, ' ');
      const primaryAns = (clozeQ.targetAnswer || target.word).toLowerCase();
      const accepted = (clozeQ.acceptedAnswers || [target.word]).map(a => a.toLowerCase());
      let ok = accepted.includes(norm);
      let grade = null;
      if (!ok && E()?.spelling?.grade) {
        grade = E().spelling.grade(clozeQ.targetAnswer || target.word, val, {
          extraAlts: [...(clozeQ.acceptedAnswers || []), ...(S.altSpellingsOf ? S.altSpellingsOf(target) : [])]
        });
        ok = grade.ok;
      }
      clozeFillDraft = val;
      const run = ++clozeRun;
      S.markSeenWord(target);
      if (ok) {
        clozePicked = target.id;
        clozeScore++;
        const { goalReached } = callRateWord(target.id, 'good', { mode: 'cloze' });
        removeReviewedWord(target.id);
        S.sfx(goalReached ? 'celebrate' : 'good');
        if (goalReached) toast('今日学习目标已达成！');
        else if (grade?.isUsUkVariant || norm !== primaryAns) toast('✓ 英美拼写/词形匹配正确（语境原词：' + (clozeQ.targetAnswer || target.word) + '）');
        const audioP = playWordCompat(target, { withZh: false, delayMs: 160 });
        syncTopActions(); renderCrumb(); renderRail(); renderCloze();
        Promise.all([Promise.race([audioP, sleep(2700)]), sleep(760)])
          .then(() => {
            if (run === clozeRun && mode === 'cloze' && clozePicked === target.id) advanceCloze();
          })
          .catch(() => {});
      } else {
        clozePicked = '__WRONG_FILL__';
        clozeFillGrade = grade;
        if (!clozeMisses.some(m => m.id === target.id)) clozeMisses.push(target);
        const typoWord = getWordByLower(val);
        const confusedWordId = typoWord && typoWord.id !== target.id ? typoWord.id : undefined;
        callRateWord(target.id, 'again', { mode: 'cloze', confusedWordId });
        S.sfx('error');
        playWordCompat(target, { withZh: false, delayMs: 160 });
        renderCrumb(); renderRail(); renderCloze();
      }
    }

    function renderCloze() {
      clozeInputEl = null;
      if (!clozePool.length) {
        stage.replaceChildren(h('div', { class: 'empty-card' },
          h('span', { class: 'empty-ico' }, icon('cloze')),
          h('b', null, '当前词列为空，无法生成语境挖空'),
          h('p', null, '先选择任意章节或生词本，即可进入雅思双语例句与搭配语境特训。'),
          h('div', { class: 'empty-acts' }, h('button', { type: 'button', class: 'btn primary', onclick: () => switchMode('card') }, '返回词卡'))));
        return;
      }
      const head = h('div', { class: 'quiz-head' },
        h('div', { style: 'display:flex;align-items:center;gap:.45rem;flex-wrap:wrap' },
          h('div', { class: 'seg', role: 'group', 'aria-label': '挖空题型' },
            [['choice', '语境四选一'], ['fill', '语境填空']].map(([k, lbl]) =>
              h('button', { type: 'button', 'aria-pressed': String(clozeStyle === k), disabled: clozePicked !== null, onclick: () => { if (clozeStyle === k) return; clozeStyle = S.opts.clozeStyle = k; S.saveOpts(); renderCloze(); } }, lbl))),
          h('div', { class: 'seg compact', role: 'group', 'aria-label': '语料来源' },
            [['example', '例句优先'], ['colloc', '搭配优先']].map(([k, lbl]) =>
              h('button', { type: 'button', 'aria-pressed': String(clozeSource === k), disabled: clozePicked !== null,
                onclick: () => { if (clozeSource === k) return; clozeSource = k; buildCurrentCloze(); renderCloze(); } }, lbl)))),
        h('div', { class: 'quiz-head-right' },
          (clozeScore > 0 || clozeMisses.length > 0) ? h('span', { class: 'quiz-score-pill num' },
            '答对 ', h('span', { class: 'ok-n' }, String(clozeScore)), ' · 错 ', h('span', { class: 'bad-n' }, String(clozeMisses.length))) : null,
          h('div', { class: 'seg compact', role: 'group', 'aria-label': '题量' },
            [[10, '10 题'], [20, '20 题'], [0, deck ? '全部' : '整章']].map(([n, lbl]) =>
              h('button', { type: 'button', 'aria-pressed': String(clozeSize === n), disabled: clozePicked !== null, onclick: () => { if (clozeSize === n) return; clozeSize = n; startCloze(); } }, lbl)))));

      if (clozeIdx >= clozePool.length || !clozeQ) {
        const pct = clozePool.length ? Math.round(clozeScore / clozePool.length * 100) : 100;
        const hasMoreInDeck = list().length > 0;
        const subtitle = clozeMisses.length
          ? `有 ${clozeMisses.length} 个错词已加入生词本，按 Enter 重练`
          : hasMoreInDeck ? '全部答对，按 Enter 再来一轮' : '本轮复习完成，按 Enter 返回词卡';
        stage.replaceChildren(h('div', { class: 'quiz-wrap' }, hasMoreInDeck ? head : null,
          h('div', { class: 'card quiz-summary' },
            progressRing(pct, 64),
            h('h2', null, `语境挖空完成 · 答对 ${clozeScore} / ${clozePool.length}`),
            h('p', { class: 'crumb-sub' }, subtitle),
            clozeMisses.length ? h('ul', { class: 'quiz-miss-list' }, clozeMisses.map((w, mi) =>
              h('li', { class: 'quiz-miss-row' },
                h('button', { type: 'button', class: 'quiz-miss-main', onclick: () => openDetail(clozeMisses, mi) },
                  h('b', { lang: 'en' }, w.word), h('span', null, S.plainMeaning(w))),
                speakerButton(w, '试听 ' + w.word)))) : null,
            h('div', { style: 'display:flex;gap:.6rem;margin-top:.5rem;flex-wrap:wrap;justify-content:center' },
              clozeMisses.length ? h('button', { type: 'button', class: 'btn primary', onclick: () => startCloze(clozeMisses) }, `重练错词（${clozeMisses.length}）`) : null,
              hasMoreInDeck ? h('button', { type: 'button', class: 'btn' + (clozeMisses.length ? '' : ' primary'), onclick: () => startCloze() }, '再来一轮') : null,
              h('button', { type: 'button', class: 'btn' + (!clozeMisses.length && !hasMoreInDeck ? ' primary' : ' quiet'), onclick: () => switchMode('card') }, '回到词卡')))));
        return;
      }

      const w = clozeQ.word, picture = practiceArt(w), img = S.mediaUrl(picture.imageUrl);
      const answered = clozePicked !== null;
      const isOk = clozePicked === w.id;
      const revealed = clozePicked === '__REVEAL__';
      const nextLabel = clozeIdx + 1 === clozePool.length ? '查看结果' : '下一题';
      const pickedWrongObj = (answered && !isOk && clozeStyle === 'choice') ? (clozeQ.choices.find(c => c.id === clozePicked) || null) : null;

      const sentenceNodes = (clozeQ.promptTokens || []).map(t => {
        if (!t.mask) return t.text;
        if (!answered) return h('span', { class: 'cloze-blank' }, '______');
        return h('span', { class: 'cloze-blank filled ok', title: '正确词形' }, t.text || clozeQ.targetAnswer || w.word);
      });

      const defClue = clozeQ.maskedDefTokens?.length
        ? h('p', { class: 'cloze-def', lang: 'en' },
            '释义提示 · ',
            clozeQ.maskedDefTokens.map(t => (t.mask ? (answered ? h('b', null, t.text) : '_____') : t.text)))
        : null;

      let interactionEl;
      if (clozeStyle === 'choice') {
        interactionEl = h('div', null,
          h('div', { class: 'quiz-opts' }, clozeQ.choices.map((opt, idx) => {
            const isCorrect = opt.id === w.id, isPicked = clozePicked === opt.id;
            const cls = 'quiz-opt' + (answered ? (isCorrect ? ' ok' : isPicked ? ' bad' : '') : '');
            return h('button', { type: 'button', class: cls, 'data-sfx': 'none', disabled: answered, onclick: () => answerClozeChoice(opt) },
              h('span', { class: 'qk num' }, String(idx + 1)),
              h('span', { lang: 'en', style: 'font-family:var(--display);font-size:1.08rem' }, opt.word));
          })),
          answered && !isOk && pickedWrongObj ? renderContrastCard(w, pickedWrongObj, advanceCloze, () => renderRail()) : null,
          answered && (isOk || !pickedWrongObj) ? h('div', { class: 'quiz-feedback', style: 'margin-top:.55rem' },
            h('div', null, '标准答案：', h('b', { lang: 'en' }, clozeQ.targetAnswer || w.word), h('small', null, (w.ipa ? ' ' + w.ipa + ' · ' : ' ') + S.plainMeaning(w))),
            h('button', { type: 'button', class: 'btn primary', onclick: advanceCloze }, nextLabel, icon('right', 'sm'))) : null);
      } else {
        clozeInputEl = h('input', {
          type: 'text', class: 'exam-input' + (answered ? (isOk ? ' is-ok' : ' is-bad') : ''),
          value: clozeFillDraft, disabled: answered,
          placeholder: answered ? '' : '输入所缺的单词', enterkeyhint: 'done',
          autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', 'aria-label': '语境填空输入框',
          oninput: e => {
            if (toastEl.textContent === '请先填写单词') hideToast();
            clozeFillDraft = e.target.value;
            if (!e.isComposing) S.sfx(e.inputType === 'deleteContentBackward' ? 'back' : 'key');
          },
          onkeydown: e => {
            if (isTypingBlocked(e)) return;
            if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); submitClozeFill(); }
          }
        });
        interactionEl = h('div', { class: 'fill-actions' },
          !answered ? [
            h('div', { class: 'exam-input-wrap' }, clozeInputEl,
              h('button', { type: 'button', class: 'btn primary', onclick: () => submitClozeFill() }, '提交')),
            h('button', { type: 'button', class: 'btn quiet cloze-reveal',
              title: '看答案会将该词加入生词本', onclick: () => submitClozeFill(true) }, '看答案')
          ] : [
            !revealed && !isOk ? h('div', { class: 'fill-miss' }, '你的答案　', h('del', { lang: 'en' }, clozeFillDraft)) : null,
            clozeFillGrade ? renderDiffPanel(clozeFillGrade, clozeQ.targetAnswer || w.word) : null,
            h('div', { class: 'fill-solution', role: 'status' },
              h('div', null,
                !clozeFillGrade ? h('b', { lang: 'en' }, clozeQ.targetAnswer || w.word) : null,
                h('span', { class: 'ipa', lang: 'en' }, w.ipa || ''), h('p', null, S.plainMeaning(w))),
              speakerButton(w, '试听 ' + w.word)),
            h('div', { class: 'fill-next' },
              h('span', null, isOk ? '答对了' : '已加入生词本'),
              h('button', { type: 'button', class: 'btn primary', onclick: advanceCloze }, nextLabel, icon('right', 'sm')))
          ]);
      }

      stage.replaceChildren(h('div', { class: 'quiz-wrap cloze-wrap' }, head,
        h('article', { class: 'card' },
          h('div', { class: 'card-progress', 'aria-hidden': 'true' }, h('span', { style: 'width:' + ((clozeIdx + 1) / clozePool.length * 100).toFixed(1) + '%' })),
          h('div', { class: 'quiz-body' },
            h('div', { class: 'quiz-left' },
              h('div', { class: 'entry-meta' },
                h('span', { class: 'plate num' }, `第 ${clozeIdx + 1} / ${clozePool.length} 题`),
                h('span', { class: 'plate' }, clozeQ.sourceType === 'example' ? '例句填空' : '搭配填空'),
                answered && isOk && clozeStyle === 'choice' ? speakerButton(w, '试听 ' + w.word) : null,
                favButton(w, '', () => patchRailWord(w.id), { maskWord: !answered })),
              h('div', { class: 'cloze-sentence' },
                h('div', { lang: 'en' }, sentenceNodes),
                clozeQ.promptZh ? h('span', { class: 'zh' }, clozeQ.promptZh) : null),
              defClue,
              interactionEl),
            h('div', { class: 'art-frame' },
              h('figure', {
                class: 'art', tabindex: '0', role: 'button', 'aria-label': '放大查看配图',
                onclick: () => openLightbox(picture, { pureImage: !answered }),
                onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); openLightbox(picture, { pureImage: !answered }); } }
              }, img ? h('img', { src: img, alt: '语境插画提示', decoding: 'async', onerror: missingArt }) : h('span', { class: 'noimg' }, '暂无配图')))))));
      if (!answered && clozeStyle === 'fill') {
        const field = clozeInputEl;
        requestAnimationFrame(() => field?.focus({ preventScroll: true }));
      }
      if (answered && !isOk) {
        const nextButton = stage.querySelector('.contrast-foot .primary, .fill-next .primary');
        if (nextButton) {
          const label = nextButton.firstChild;
          if (label?.nodeType === Node.TEXT_NODE) label.textContent = nextLabel;
          requestAnimationFrame(() => {
            if (!nextButton.isConnected) return;
            const r = nextButton.getBoundingClientRect();
            const bar = document.querySelector('.mobile-tabbar')?.getBoundingClientRect();
            const bottom = Math.min(innerHeight, bar?.top || innerHeight);
            if (r.bottom > bottom - 8 || r.top < 56) {
              nextButton.scrollIntoView({ block: wideCardMQ.matches ? 'center' : 'end', behavior: 'instant' });
            }
          });
        }
      }
    }

    function openPlaySettings() {
      const w = current();
      if (!w) return;
      const resume = auto;
      if (auto) pauseSequence(); else stopAuto();
      cancelStudyTimers();
      // A settings preview is never a study action. Its cancellation must not
      // stop the real sequence started by the dialog's Continue button.
      let demo = 0, previewing = false;
      const sample = h('button', { type: 'button', class: 'btn test-sound', 'data-sfx': 'none',
        'aria-pressed': 'false', onclick: async () => {
          if (previewing) { endDemo(); return; }
          const token = ++demo;
          previewing = true;
          sample.setAttribute('aria-pressed', 'true');
          sample.replaceChildren(icon('stop', 'sm'), '停止试听');
          const ok = await playWordCompat(w);
          if (demo !== token) return;
          endDemo(false);
          if (!ok && editorDlg.open && S.lastAudioError !== 'PAUSED') toast('暂时无法试听，请重试');
        } }, icon('play', 'sm'), '试听本词');
      function endDemo(stop = true) {
        if (!previewing) return;
        demo++;
        previewing = false;
        if (stop) S.stopAudio();
        sample.setAttribute('aria-pressed', 'false');
        sample.replaceChildren(icon('play', 'sm'), '试听本词');
      }
      editorDlg.addEventListener('close', () => endDemo(), { once: true });
      // Update the selected control in place, including when using the keyboard.
      const choices = (label, items, cur, onPick, preview = false) => {
        const group = h('div', { class: 'seg compact', role: 'group', 'aria-label': label });
        for (const [v, text, tip] of items) {
          const pick = h('button', { type: 'button', title: tip || null, 'aria-pressed': String(cur === v),
            'data-sfx': preview ? 'none' : null, onclick: () => {
              for (const item of group.children) item.setAttribute('aria-pressed', String(item === pick));
              endDemo();
              onPick(v); S.saveOpts(); syncSpeed(); setListening(false);
            }
          }, text);
          group.append(pick);
        }
        return h('div', { class: 'ps-group' }, h('span', null, label), group);
      };
      const soundOptions = h('div', { class: 'ps-row', hidden: S.opts.sfx === false },
        choices('音色', S.SFX_STYLES.map(s => [s.id, s.name, s.desc]), S.opts.sfxStyle || 'topre', v => {
          S.opts.sfxStyle = v; S.previewSfx(v);
        }, true),
        choices('按键音量', [[0.25, '25%'], [0.5, '50%'], [0.75, '75%'], [1, '100%']], S.opts.sfxVolume ?? .75, v => {
          S.opts.sfxVolume = v; S.previewSfx(S.opts.sfxStyle);
        }, true));
      const sounds = h('input', { type: 'checkbox', 'data-sfx-switch': '1', checked: S.opts.sfx !== false,
        onchange: () => {
          S.opts.sfx = sounds.checked; soundOptions.hidden = !sounds.checked;
          S.saveOpts(); syncSfxBtn();
          if (sounds.checked) S.sfx('toggleOn', true);
        }
      });
      editorDlg.replaceChildren(
        h('div', { class: 'dlg-head' }, h('h2', { id: 'ed-title' }, '播放与音效'),
          h('button', { type: 'button', class: 'icon-btn bare', 'aria-label': '关闭', onclick: () => editorDlg.close() }, icon('close'))),
        h('div', { class: 'ed-body play-settings' },
          h('div', { class: 'ps-row' },
            choices('朗读顺序', [['en', '仅英文'], ['en-zh', '英 → 中'], ['zh-en', '中 → 英']],
              !S.opts.zh ? 'en' : S.opts.zhFirst ? 'zh-en' : 'en-zh', v => {
                S.opts.zh = v !== 'en';
                if (S.opts.zh) S.opts.zhFirst = v === 'zh-en';
              }),
            mode === 'card' && !soundStudy && choices('精读换词时', [['off', '关闭'], ['en', '英文'], ['both', '双语']], S.opts.autoSpeak ?? 'en', v => { S.opts.autoSpeak = v; }),
            choices('语速', [[.75, '0.75×'], [1, '1×'], [1.25, '1.25×'], [1.5, '1.5×']], S.opts.rate, v => { S.opts.rate = v; })),
          h('div', { class: 'ps-row' },
            choices('每词连播', [[1, '1 遍'], [2, '2 遍'], [3, '3 遍']], S.opts.repeats, v => { S.opts.repeats = v; }),
            choices('词间停顿', [[.2, '0.2 秒'], [.6, '0.6 秒'], [1, '1 秒'], [2, '2 秒']], S.opts.gap, v => { S.opts.gap = v; })),
          h('details', { class: 'sound-fx' }, h('summary', null, '点击与按键音效'),
            h('label', { class: 'switch', 'data-sfx': 'none' }, sounds, '启用音效'), soundOptions)),
        h('div', { class: 'ed-foot sound-footer' }, sample,
          h('button', { type: 'button', class: 'btn primary' + (resume ? ' resume-sound' : ''), onclick: () => {
            endDemo();
            editorDlg.close();
            if (resume && current()?.id === w.id && sample.isConnected) runAuto();
          } }, resume ? '继续连播' : '完成')));
      editorDlg.showModal();
    }

    function openStudyPlan() {
      stopAuto(); cancelStudyTimers();
      const activeSize = sprintSession ? S.opts.sprintSize : 0;
      const goals = [...new Set([15, 30, 50, 100, S.opts.dailyGoal])].sort((a, b) => a - b);
      const choices = (title, name, values, selected) => h('fieldset', { class: 'plan-options' },
        h('legend', null, title),
        h('div', null, values.map(value => h('label', null,
          h('input', { type: 'radio', name, value, checked: value === selected }),
          h('span', null, value ? value + ' 词' : '自由浏览')))));
      const form = h('form', { class: 'study-plan', onsubmit: e => {
        e.preventDefault();
        const size = Number(form.elements.namedItem('size').value);
        S.opts.dailyGoal = Number(form.elements.goal.value);
        if (size !== activeSize) {
          S.opts.sprintSize = size;
          rebuildSprint();
        }
        S.saveOpts();
        editorDlg.close();
        syncSidebar(); renderStage(); renderRail(); persist();
        (wideCardMQ.matches ? dailyPlan : stage.querySelector('.plan-trigger'))?.focus({ preventScroll: true });
      } },
        h('div', { class: 'dlg-head' }, h('h2', { id: 'ed-title' }, '学习计划'),
          h('button', { type: 'button', class: 'icon-btn bare', 'aria-label': '关闭', onclick: () => editorDlg.close() }, icon('close'))),
        h('div', { class: 'ed-body' },
          choices('每日目标', 'goal', goals, S.opts.dailyGoal),
          h('p', { class: 'ed-hint' }, '同一天重复学习的单词只计一次。每天凌晨 4 点更新目标进度。'),
          choices('每组词数', 'size', [15, 20, 30, 0], activeSize),
          h('p', { class: 'ed-hint' }, '翻页可跨组，不计入评分。更改组大小后，从当前词重新分组，已保存的评分不变。')),
        h('div', { class: 'ed-foot' },
          h('button', { type: 'button', class: 'btn quiet', onclick: () => editorDlg.close() }, '取消'),
          h('button', { type: 'submit', class: 'btn primary' }, '保存计划')));
      editorDlg.replaceChildren(form);
      editorDlg.addEventListener('close', () => {
        if (view.contains(stage) && current() && !showSprintSummary) scheduleDwellActivity(current());
      }, { once: true });
      editorDlg.showModal();
    }

    function renderSprintTopBar() {
      if (mode !== 'card' || deck || customDrillPool) return null;
      const prog = sprintSession?.getProgress();
      const playing = soundStudy && sprintSession?.current();
      const done = playing ? playing.index + 1 : prog ? prog.visitedUnique : index + 1;
      const total = playing ? playing.total : prog ? prog.batchTotal : list().length;
      const retry = prog?.isRetry ? '重练中' : prog?.pendingRetries ? '待重练 ' + prog.pendingRetries : '';
      const label = prog ? '第 ' + prog.batchNumber + ' 组' : '自由浏览';
      return h('section', { class: 'sprint-bar', 'aria-label': '学习进度' },
        h('div', { class: 'sprint-bar-left' },
          h('b', null, label),
          h('progress', { 'aria-label': playing ? '本组听读位置' : prog ? '本组进度' : '本章位置', max: total, value: done }),
          h('span', { class: 'num', title: playing ? '当前听读位置 / 连播队列词数' : prog ? '本组已完成词数 / 本组总词数' : '当前词序号 / 本章总词数' },
            h('span', { class: 'progress-kind' }, playing ? '听读 ' : prog ? '已完成 ' : '本章 '), done + ' / ' + total),
          retry ? h('span', { class: 'sprint-relearn-pill' }, retry) : null),
        h('div', { class: 'sprint-bar-right' },
          h('button', { type: 'button', class: 'plan-trigger btn quiet', 'aria-haspopup': 'dialog',
            title: '学习计划，调整每日目标和每组词数', onclick: openStudyPlan },
            h('span', { class: 'sprint-today num' }, '今日 ' + S.todayCount() + ' / ' + S.opts.dailyGoal),
            icon('sliders', 'sm'), h('span', { class: 'plan-label' }, '学习计划'))));
    }

    let activeReference = '搭配';
    function renderReference(sections) {
      const entries = sections.filter(([, body]) => body);
      if (!entries.length) return null;
      const tabs = h('div', { class: 'reference-tabs', role: 'group', 'aria-label': '单词用法' });
      const panel = h('div', { class: 'reference-panel' });
      const select = (name, body) => {
        for (const btn of tabs.children) btn.setAttribute('aria-pressed', String(btn.textContent === name));
        panel.replaceChildren(body);
      };
      for (const [name, body] of entries) {
        tabs.append(h('button', { type: 'button', onclick: () => {
          activeReference = name;
          select(name, body);
          // On a short phone the sticky playback bar can cover the newly selected examples.
          // Scroll only on an explicit selection, never when mounting a new card.
          if (window.matchMedia('(max-width: 768px)').matches) {
            const footer = stage.querySelector('.card-footer');
            const room = Math.min(footer?.getBoundingClientRect().top ?? innerHeight,
              document.querySelector('.mobile-tabbar:not([hidden])')?.getBoundingClientRect().top || innerHeight);
            const overflow = panel.getBoundingClientRect().bottom - room + 10;
            const available = tabs.getBoundingClientRect().top - topbar.getBoundingClientRect().bottom - 8;
            const shift = Math.min(overflow, available);
            if (shift > 0) window.scrollBy({ top: shift, behavior: 'instant' });
          }
        } }, name));
      }
      select(...(entries.find(([name]) => name === activeReference) || entries[0]));
      return h('div', { class: 'word-reference' }, tabs, panel);
    }

    function renderStage(dir) {
      unbindCardSwipe?.(); unbindCardSwipe = null;
      copyResizeObs?.disconnect(); copyResizeObs = null;
      cardFavBtn = null;
      if (mode === 'illustrated') {
        playBtn = autoBtn = null;
        pictureReader().draw(current(), dir);
        scheduleDwellActivity(current());
        return;
      }
      if (mode === 'quiz') { renderQuiz(); return; }
      if (mode === 'cloze') { renderCloze(); return; }
      const items = list(), total = items.length;
      if (!total && !(mode === 'typing' && typingFinished)) {
        clearTimeout(dwellTimer);
        const nextDue = deck === 'due' ? S.nextDueInfo() : null;
        const fmtSoon = ms => {
          const mins = Math.max(1, Math.ceil(ms / 60000));
          return mins >= 120 ? Math.round(mins / 60) + ' 小时' : mins + ' 分钟';
        };
        const dueDesc = sessionCleared
          ? `这轮复习了 ${sessionCleared} 个单词。可以继续学习新词。`
          : nextDue?.count
            ? `还有 ${nextDue.count} 个词在复习计划里，下一个词约在 ${fmtSoon(nextDue.soonestMs)}后到期。`
            : '给词卡评分后，这里会显示今天需要复习的单词。';
        const emptyMap = {
          due: ['spark', sessionCleared ? '本轮复习完成' : '今日暂无到期复习', dueDesc],
          leech: ['flame', '暂无顽固错词', '累计遗忘 4 次的词会自动加入这里，方便集中练习。'],
          hard: ['bookmark', '生词本里还没有单词', '在学习词卡时将单词标记为「不认识」或「模糊」，会自动收录到这里。'],
          fav: ['star', '还没有收藏词汇', '学习词卡时点击单词旁的星标（或按快捷键 S），即可随时收藏重点词。'],
          note: ['edit', '还没有笔记', '学习时按 N 或点击卡片底部的笔记框，即可记录联想、例句与易错点。'],
          custom: ['edit', '还没有自编释义', '点击中文释义旁的铅笔图标，即可定制属于自己的简明释义。']
        };
        const [ico, title, desc] = emptyMap[deck] || ['book', '当前词列为空', '换个章节继续学习吧。'];
        const lastPos = S.ls.get(S.POS_KEY, null);
        const hardCount = deck === 'due' ? S.hardWords().length : 0;
        stage.replaceChildren(h('div', { class: 'empty-card' },
          h('span', { class: 'empty-ico' }, icon(ico)),
          h('b', null, title),
          h('p', null, desc),
          h('div', { class: 'empty-acts' },
            hardCount ? h('a', { class: 'btn primary', href: '#/study?deck=hard' }, `复习生词本（${hardCount}）`, icon('arrow', 'sm'))
              : h('a', { class: 'btn primary', href: lastPos?.id ? '#/study' : '#/study?c=' + S.chapters[0].id }, lastPos?.id ? '继续上次学习' : '去学习第 1 章', icon('arrow', 'sm')),
            h('a', { class: 'btn', href: '#/lookup?scope=all' }, '浏览全书词表'))));
        return;
      }

      // Micro-Sprint Battle Report Summary Card
      if (mode === 'card' && sprintSession && showSprintSummary) {
        const sum = sprintSession.getSummary();
        const missedWords = (sum.missedItems || []).map(it => it.word).filter(Boolean);
        const clearedN = typeof sum.clearedUnique === 'number' ? sum.clearedUnique : sum.totalUnique;
        const exhaustedN = typeof sum.exhaustedUnique === 'number' ? sum.exhaustedUnique : 0;
        const sumHeadline = exhaustedN > 0
          ? `第 ${sum.batchNumber} 组学习结束 · ${clearedN} / ${sum.totalUnique} 词达标（${exhaustedN} 词待专项巩固）`
          : `第 ${sum.batchNumber} 组完成 · 已掌握 ${sum.totalUnique} 词`;
        stage.replaceChildren(
          renderSprintTopBar(),
          h('div', { class: 'sprint-summary' },
            progressRing(sum.accuracyPct, 64),
            h('h2', null, sumHeadline),
            h('div', { class: 'sprint-kpis num' },
              h('div', { class: 'sprint-kpi' }, h('b', null, sum.accuracyPct + '%'), h('span', null, '首答正确率')),
              h('div', { class: 'sprint-kpi' }, h('b', null, String(sum.promotedCount)), h('span', null, '进阶词数')),
              h('div', { class: 'sprint-kpi' }, h('b', null, missedWords.length ? String(missedWords.length) : '0'), h('span', null, exhaustedN > 0 ? '需再巩固' : '本组错词')),
              h('div', { class: 'sprint-kpi' }, h('b', null, Math.max(1, Math.round(sum.durationSec / 60)) + 'm'), h('span', null, '专注用时'))),
            missedWords.length ? h('ul', { class: 'quiz-miss-list' }, missedWords.map((mw, mi) =>
              h('li', { class: 'quiz-miss-row' },
                h('button', { type: 'button', class: 'quiz-miss-main', onclick: () => openDetail(missedWords, mi) },
                  h('b', { lang: 'en' }, mw.word), h('span', null, S.plainMeaning(mw))),
                speakerButton(mw, '试听 ' + mw.word)))) : null,
            h('div', { style: 'display:flex;gap:.6rem;flex-wrap:wrap;justify-content:center;margin-top:.35rem' },
              missedWords.length ? h('button', { type: 'button', class: 'btn primary', onclick: () => switchMode('cloze', missedWords) }, `错词填空（${missedWords.length}）`) : null,
              missedWords.length ? h('button', { type: 'button', class: 'btn', onclick: () => switchMode('typing', missedWords) }, `错词拼写强化`) : null,
              (() => {
                const curChIdx = S.chapters.findIndex(c => c.id === chapter);
                const nextCh = curChIdx >= 0 && curChIdx < S.chapters.length - 1 ? S.chapters[curChIdx + 1] : null;
                if (sum.hasNextBatch) {
                  return h('button', {
                    type: 'button', class: 'btn' + (missedWords.length ? '' : ' primary'),
                    onclick: () => {
                      showSprintSummary = false;
                      if (sprintSession.nextBatch && sprintSession.nextBatch()) {
                        const nc = sprintSession.current();
                        if (nc?.word) syncIndexToWord(nc.word);
                      }
                      saveSprintSnapshot();
                      renderStage('next'); renderRail(); persist(); autoSpeakCurrent();
                    }
                  }, `继续下一组（余 ${sum.remainingPoolCount} 词）`, icon('arrow', 'sm'));
                }
                if (nextCh) {
                  return h('button', {
                    type: 'button', class: 'btn' + (missedWords.length ? '' : ' primary'),
                    onclick: () => {
                      showSprintSummary = false;
                      clearSprintSnapshot();
                      chapter = nextCh.id; index = 0;
                      rebuildSprint();
                      renderCrumb(); renderStage('next'); renderRail(true); persist(); syncSidebar(); autoSpeakCurrent();
                    }
                  }, `本章已通关 · 前往下一章（${nextCh.name}）`, icon('arrow', 'sm'));
                }
                return h('button', {
                  type: 'button', class: 'btn' + (missedWords.length ? '' : ' primary'),
                  onclick: () => { S.opts.sprintSize = 0; S.saveOpts(); sprintSession = null; showSprintSummary = false; clearSprintSnapshot(); index = 0; renderStage(); renderRail(); }
                }, '全书末章已通关 · 自由浏览');
              })(),
              h('button', {
                type: 'button', class: 'btn quiet',
                onclick: () => { S.opts.sprintSize = 0; S.saveOpts(); sprintSession = null; showSprintSummary = false; clearSprintSnapshot(); renderStage(); }
              }, '切回整章浏览'))));
        return;
      }

      // Upgraded Typing Summary Card (First-try word accuracy + Full Missed List + 1-Click Retry Missed Words!)
      if (mode === 'typing' && typingFinished) {
        const wordAcc = wordsDone > 0 ? Math.round(firstTryCleanWords / wordsDone * 100) : 0;
        const missedOnly = typingMisses.map(m => m.word);
        const canRestart = !sessionQueue || sessionQueue.length > 0;
        stage.replaceChildren(h('div', { class: 'card quiz-summary', style: 'max-width:620px' },
          progressRing(wordAcc, 64),
          h('h2', null, `本列拼写听写完成 · 共 ${wordsDone} 词`),
          h('p', { class: 'crumb-sub' }, typingMisses.length
            ? `首遍全对率 ${wordAcc}% · ${typingMisses.length} 个词需要再练，按 Enter 重拼`
            : `首遍全对率 ${wordAcc}% · 按 Enter ${canRestart ? '再练一轮' : '返回词卡'}`),
          typingMisses.length ? h('ul', { class: 'quiz-miss-list' }, typingMisses.map((it, mi) =>
            h('li', { class: 'quiz-miss-row' },
              h('button', { type: 'button', class: 'quiz-miss-main', onclick: () => openDetail(missedOnly, mi) },
                h('span', null, h('b', { lang: 'en' }, it.word.word), it.wrongInput ? h('small', { style: 'margin-left:.45rem;color:var(--coral);text-decoration:line-through' }, it.wrongInput) : null),
                h('span', null, S.plainMeaning(it.word))),
              speakerButton(it.word, '试听 ' + it.word.word)))) : null,
          h('div', { style: 'display:flex;gap:.6rem;margin-top:.5rem;flex-wrap:wrap;justify-content:center' },
            typingMisses.length ? h('button', { type: 'button', class: 'btn primary', onclick: () => switchMode('typing', missedOnly) }, `仅重拼错词（${typingMisses.length}）`) : null,
            canRestart ? h('button', { type: 'button', class: 'btn' + (typingMisses.length ? '' : ' primary'), onclick: () => {
              customDrillPool = null; index = 0; resetTypingWord();
              sessionOk = 0; sessionWrong = 0; wordsDone = 0; firstTryCleanWords = 0; streakOk = 0; typingMisses = []; typingFinished = false;
              renderCrumb(); renderStage('next'); renderRail(true); persist(); autoSpeakCurrent();
              requestAnimationFrame(focusActiveTypingControl);
            } }, '重新拼写整列') : null,
            h('button', { type: 'button', class: 'btn' + (!typingMisses.length && !canRestart ? ' primary' : ' quiet'), onclick: () => switchMode('card') }, '回到词卡'))));
        return;
      }

      if (index >= total) index = total - 1;
      const w = current(), note = S.noteOf(w).trim(), mState = S.masteryMap()[w.id] || '';
      const srsRec = S.srsRecordOf ? S.srsRecordOf(w.id) : null;
      const isRetryNow = mode === 'card' && sprintSession && sprintSession.current()?.isRetry;
      const autoMaskRetry = Boolean(isRetryNow && !S.opts.hideWord && !S.opts.hideMeaning);
      const collocs = S.collocationsOf(w);
      const examples = S.examplesOf ? S.examplesOf(w) : (w.exampleEn ? [{ en: w.exampleEn, zh: w.exampleZh || '' }] : []);
      const maskEn = mode === 'typing' || (mode === 'card' && S.opts.hideWord);
      const picture = practiceArt(w, maskEn);
      const img = S.mediaUrl(picture.imageUrl);
      const maskZh = mode === 'card' && (S.opts.hideMeaning || autoMaskRetry);
      const maskMode = mode === 'typing' ? 'hard' : maskEn ? 'soft' : 'none';
      const blurCls = mode === 'card' ? (S.opts.hideWord ? ' blur-w' : '') + ((S.opts.hideMeaning || autoMaskRetry) ? ' blur-m' : '') : '';

      // Right Pure Museum-Framed 1:1 Gallery Plate
      const art = h('figure', { class: 'art', tabindex: '0', role: 'button', 'aria-label': maskEn ? '放大查看配图' : '放大查看 ' + w.word + ' 配图', title: '点击放大配图',
        onclick: () => openLightbox(picture, { maskWord: maskEn, maskMeaning: maskZh }),
        onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); openLightbox(picture, { maskWord: maskEn, maskMeaning: maskZh }); } } });
      if (img) {
        const im = h('img', {
          alt: maskEn ? '配图' : w.word + ' 配图',
          fetchpriority: 'high', decoding: 'async',
          onload: e => {
            e.currentTarget.classList.remove('loading');
            art.classList.remove('has-preview');
          },
          onerror: missingArt,
          src: img
        });
        if (!im.complete || !im.naturalWidth) {
          im.classList.add('loading');
          if (picture === w) window.CijianIllustrated?.previewStudy(art, w);
        }
        art.append(im, h('span', { class: 'art-zoom-badge', 'aria-hidden': 'true' }, icon('zoom', 'xs'), h('span', null, '放大配图')));
      } else art.append(h('span', { class: 'noimg' }, '暂无配图'));
      const plateCol = h('div', { class: 'plate-col' }, h('div', { class: 'art-frame' }, art));

      // Integrated IELTS Collocations (up to 3 pairs, non-destructive root-stem-safe masking!)
      const collocEl = collocs.length ? h('div', { class: 'colloc-inline' },
        h('div', { class: 'colloc-head' },
          h('p', { class: 'label' }, '常用搭配'),
          !maskEn ? h('button', { type: 'button', class: 'copy-mini', 'data-sfx': 'none', 'aria-label': '复制搭配', title: '复制搭配', onclick: () => copyText(collocs.slice(0, 3).map(c => c.en).join('\n'), '已复制搭配', true) }, icon('copy', 'xs')) : null),
        h('ul', { class: 'colloc-list' }, collocs.slice(0, 3).map(c =>
          h('li', null,
            h('b', { lang: 'en' }, renderMaskedText(c.en, w, maskMode === 'none' ? 'accent' : maskMode)),
            c.zh ? h('span', { class: 'zh' }, c.zh) : null)))) : null;

      // Left Lexicon Headword / Typing Block
      let headBlock, wordEm;
      if (mode === 'typing') {
        const isExam = S.opts.typingStyle === 'exam';
        const subBar = h('div', { class: 'typing-mode-bar' },
          h('div', { class: 'seg compact', role: 'group', 'aria-label': '听写子模式' },
            [['guided', '跟打导学'], ['exam', '盲打听写']].map(([k, lbl]) =>
              h('button', {
                type: 'button', 'aria-pressed': String((S.opts.typingStyle || 'guided') === k),
                onclick: () => { if (S.opts.typingStyle === k) return; S.opts.typingStyle = k; S.saveOpts(); resetTypingWord(); renderStage(); requestAnimationFrame(focusActiveTypingControl); }
              }, lbl))),
          S.altSpellingsOf(w).length ? h('span', { class: 'plate', title: '接受词库中的英式和美式拼写' }, '英美拼写均可') : null);

        typingHintBtn = h('button', { type: 'button', class: 'btn quiet', style: 'height:26px;padding:0 .55rem;font-size:.76rem', onclick: e => {
          e.currentTarget.blur();
          if (examGradeResult) {
            examDraft = ''; showHint = false; resetCorrection(); renderStage();
            requestAnimationFrame(focusActiveTypingControl);
            return;
          }
          showHint = !showHint;
          if (showHint) { usedHint = true; streakOk = 0; }
          if (isExam) renderStage(); else renderTypingSlots();
          requestAnimationFrame(focusActiveTypingControl);
        } }, examGradeResult ? '重新拼写' : showHint ? '隐藏提示' : '提示', examGradeResult ? null : keyHint('F2'));
        typingRevealBtn = h('button', { type: 'button', class: 'btn quiet', style: 'height:26px;padding:0 .55rem;font-size:.76rem', title: answerShown || examGradeResult ? (index < total - 1 ? '跳过本词' : '完成本词') : '看答案会将该词加入生词本', onclick: e => {
          e.currentTarget.blur();
          revealTypingAnswer();
        } }, answerShown || examGradeResult ? (index < total - 1 ? '跳过' : '完成本词') : '看答案', isExam ? null : keyHint('Enter'));

        const wordAcc = wordsDone > 0 ? Math.round(firstTryCleanWords / wordsDone * 100) : null;
        const metaRow = h('div', { class: 'typing-meta' },
          typingHintBtn,
          typingRevealBtn,
          wordsDone ? h('span', { class: 'acc-pill num' }, '已完成 ' + wordsDone + ' 词') : null,
          wordAcc !== null ? h('span', { class: 'acc-pill num' }, '首遍全对 ' + wordAcc + '%') : null,
          streakOk >= 3 ? h('span', { class: 'acc-pill num' }, '连对 ' + streakOk) : null);

        if (isExam) {
          typingSlots = null;
          const lenHint = E()?.spelling?.getLengthHint?.(w.word, S.altSpellingsOf ? S.altSpellingsOf(w) : []) || String(w.word.length);
          examInputEl = h('input', {
            type: 'text',
            class: 'exam-input' + (examGradeResult ? ' is-bad' : ''), enterkeyhint: 'done',
            value: examDraft,
            placeholder: answerShown && showHint ? w.word : '输入单词（' + lenHint + ' 个字母）',
            'aria-invalid': examGradeResult ? 'true' : null,
            autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', 'aria-label': '盲打听写输入框',
            oncompositionstart: () => {
              if (performance.now() - lastImeWarnAt > 3000) { lastImeWarnAt = performance.now(); toast('检测到中文输入法，按 Shift 切回英文'); }
            },
            oninput: e => {
              if (toastEl.textContent === '请先输入单词') hideToast();
              resetCorrection();
              examDraft = e.target.value;
              if (!e.isComposing) S.sfx(e.inputType === 'deleteContentBackward' ? 'back' : 'key');
            },
            onkeydown: e => {
              if (isTypingBlocked(e)) return;
              if (e.key === 'F2') { e.preventDefault(); e.stopPropagation(); if (examGradeResult) { typingHintBtn?.click(); return; } showHint = !showHint; if (showHint) { usedHint = true; streakOk = 0; } renderStage(); requestAnimationFrame(focusActiveTypingControl); }
              else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); submitExamTyping(); }
            }
          });
          headBlock = h('div', { class: 'typing-box' },
            h('h2', { class: 'sr-only', id: 'headword' }, '盲打听写'),
            subBar,
            h('div', { class: 'exam-input-wrap' },
              examInputEl,
              h('button', { type: 'button', class: 'btn primary', style: 'height:46px;padding:0 1rem', onclick: submitExamTyping }, '提交')),
            showHint && !answerShown && !examGradeResult
              ? h('div', { class: 'typing-clue', role: 'status' }, '首字母 ', h('b', { lang: 'en' }, w.word.charAt(0))) : null,
            examGradeResult ? renderDiffPanel(examGradeResult, w.word) : null,
            metaRow);
        } else {
          examInputEl = null;
          typingSlots = h('div', { class: 'typing-slots', lang: 'en', onclick: () => { persistentTypingInput.focus({ preventScroll: true }); clampTypingCursor(); } });
          renderTypingSlots();
          headBlock = h('div', { class: 'typing-box' },
            h('h2', { class: 'sr-only', id: 'headword' }, '跟打拼写听写'),
            subBar,
            typingSlots,
            persistentTypingInput,
            metaRow);
        }
      } else {
        typingSlots = examInputEl = typingHintBtn = typingRevealBtn = null;
        cardFavBtn = favButton(w, '', on => {
          if (deck !== 'fav' || on) { patchRailWord(w.id); return; }
          stopAuto();
          cancelStudyTimers();
          sessionQueue = snapshotDeck(deck);
          index = Math.max(0, Math.min(index, sessionQueue.length - 1));
          syncTopActions(); syncLayout(); renderCrumb(); renderStage(); renderRail(true);
        }, { maskWord: maskEn });
        wordEm = wordWidthEm(w.word);
        headBlock = h('div', { class: 'headword-row' },
          h('h2', { class: 'headword', id: 'headword', lang: 'en', style: '--word-em:' + wordEm }, w.word),
          altSpellingBadge(w),
          cardFavBtn);
      }

      const editMeaningBtn = h('button', { type: 'button', class: 'edit-inline', 'aria-label': '编辑中文释义', title: '编辑中文释义',
        onclick: () => openMeaningEditor(w, () => renderStage(), { maskWord: maskEn }) }, icon('edit'));
      const openNote = () => openNoteEditor(w, () => { renderStage(); patchRailWord(w.id); }, { maskWord: maskEn });
      const noteEl = note
        ? h('div', { class: 'note-card' },
            h('div', { class: 'note-card-head' },
              h('p', { class: 'label' }, S.isBundledNote(w) ? '内置笔记' : '我的笔记'),
              h('button', { type: 'button', class: 'edit-inline', 'aria-label': '编辑笔记', title: '编辑笔记（N）',
                onclick: e => { e.stopPropagation(); openNote(); } }, icon('edit'))),
            h('p', { class: 'note-text' }, renderMaskedText(note, w, maskMode)))
        : h('button', { type: 'button', class: 'note-card is-empty', title: '点击添加笔记（N）', onclick: openNote },
            h('span', { class: 'note-card-head' },
              h('span', { class: 'label' }, '我的笔记'),
              h('span', { class: 'edit-inline', 'aria-hidden': 'true' }, icon('edit'))),
            h('span', { class: 'note-text' }, '添加笔记'));

      const def = S.definitionEn(w);
      const isEasyMastered = mState === 'good' && srsRec?.lastRating === 'easy';
      const stateLabel = isEasyMastered ? '熟词' : mState === 'again' ? '不认识' : mState === 'vague' ? '模糊' : mState === 'good' ? '已掌握' : '';
      const statePlate = mode !== 'card' && stateLabel ? h('span', { class: 'plate st-' + mState + ' plate-with-clear' },
        stateLabel,
        h('button', { type: 'button', class: 'plate-clear', 'aria-label': '清除熟悉度标记', title: '清除熟悉度标记', onclick: e => { e.stopPropagation(); clearCurrentRating(); } }, icon('close', 'xs'))) : null;
      const leechPlate = (srsRec && srsRec.leech)
        ? h('span', { class: 'plate st-leech', title: '该词已累计遗忘 ' + srsRec.lapses + ' 次，建议补充联想笔记或做语境挖空' }, icon('flame', 'xs'), `顽固 ×${srsRec.lapses}`)
        : null;

      const dispPos = Math.max(0, items.findIndex(x => x.id === w.id));
      const plateJumpBtn = h('button', { type: 'button', class: 'plate num pos-btn',
        title: '第 ' + (dispPos + 1) + ' 词，共 ' + total + ' 词。点击跳转',
        'aria-label': '跳转词序，当前第 ' + (dispPos + 1) + ' 词，共 ' + total + ' 词',
        onclick: () => {
          if (mode === 'card') cancelStudyTimers();
          inlineJump(plateJumpBtn, dispPos + 1, total, n => jumpToWord(n - 1));
        }
      }, 'No. ' + pad3(dispPos + 1), icon('down', 'xs'));
      let copyMain;
      const exampleJumpBtn = mode === 'typing' && examples.length ? h('button', {
        type: 'button', class: 'plate typing-examples', title: '滚动查看双语例句',
        onclick: () => {
          const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
          if (wideCardMQ.matches) copyMain.scrollTo({ top: copyMain.scrollHeight, behavior });
          else exampleList.scrollIntoView({ block: 'start', behavior });
        }
      }, '例句 ↓') : null;
      const relEl = mode === 'card' ? renderRelationsStrip(w, maskEn) : null;

      let peekHoldBtn = null;
      if (blurCls) {
        peekHoldBtn = h('button', {
          type: 'button',
          class: 'peek-hold-btn',
          'data-sfx': 'none',
          'aria-pressed': 'false',
          title: '按住查看全部，松手恢复遮挡；轻按可锁定/恢复（快捷键 P）'
        }, icon('eye-off', 'xs'), '按住查看');
      }

      const pronRow = h('div', {
        class: 'pron' + (mode === 'typing' && !showHint ? ' typing-ipa-mask' : ''),
        onclick: mode === 'typing' && !showHint ? e => {
          if (e.target.closest('button')) return;
          e.currentTarget.classList.toggle('is-peek');
        } : null
      }, ipaNodes(w), speakerButton(w, '只听英文发音', { maskWord: maskEn }));

      const exampleList = examples.length ? h('div', { class: 'usage-examples' },
        mode === 'typing' ? h('div', { class: 'typing-example-head' }, h('b', null, '双语例句'),
          h('button', { type: 'button', class: 'btn quiet typing-return', onclick: () => {
            focusActiveTypingControl();
            if (wideCardMQ.matches) copyMain.scrollTo({ top: 0, behavior: 'instant' });
            else headBlock.scrollIntoView({ block: 'start', behavior: 'instant' });
          } }, '回到拼写 ↑')) : null,
        examples.slice(0, 2).map(ex => h('blockquote', { class: 'example' },
          h('p', { class: 'en', lang: 'en' }, renderMaskedText(ex.en, w, maskMode)),
          ex.zh ? h('p', { class: 'zh' }, ex.zh) : null))) : null;
      const reference = mode === 'card'
        ? renderReference([['搭配', collocEl], ['例句', exampleList], ['关联词', relEl]])
        : [collocEl, exampleList];

      copyMain = h('div', { class: 'copy-main' },
        h('div', { class: 'entry-meta' },
          total > 1 ? plateJumpBtn : null,
          deck || customDrillPool ? h('span', { class: 'plate' }, S.chapterName.get(w.chapter)) : null,
          statePlate,
          leechPlate,
          exampleJumpBtn,
          peekHoldBtn,
          mode === 'card' ? h('button', { class: 'rate-shortcut', type: 'button', 'aria-haspopup': 'dialog',
            'aria-label': '自评熟悉度' + (stateLabel ? '，当前' + stateLabel : ''), 'data-grade': mState,
            title: '标记熟悉度并安排复习（1–4）', onclick: openRatingPicker },
            icon('check', 'sm'), stateLabel || '自评', icon('down', 'xs')) : null,
          mode === 'card' && !maskEn ? h('button', { type: 'button', class: 'copy-mini', 'data-sfx': 'none', 'aria-label': '复制单词', title: '复制单词', onclick: () => copyText(w.word, '已复制') }, icon('copy', 'xs')) : null),
        headBlock,
        pronRow,
        h('div', { class: 'meaning-row' }, meaningNode(w), editMeaningBtn),
        def ? h('p', { class: 'def', lang: 'en' }, renderMaskedText(def, w, maskMode)) : null,
        reference);

      const scrollCueBtn = h('button', { type: 'button', class: 'scroll-cue', 'aria-label': '向下滚动查看更多内容',
        onclick: () => copyMain.scrollTo({ top: copyMain.scrollHeight, behavior: 'smooth' }) }, '查看更多 ↓');
      const copyScrollWrap = h('div', { class: 'copy-scroll-wrap' }, copyMain, scrollCueBtn);
      const syncScrollCue = () => {
        // Exclude the cue's own space when changing reference tabs or resizing.
        const cuePadding = parseFloat(getComputedStyle(copyMain).paddingBottom) || 0;
        const hasMore = copyMain.scrollHeight - cuePadding - copyMain.scrollTop > copyMain.clientHeight + 2;
        copyScrollWrap.classList.toggle('has-more', hasMore);
      };
      copyMain.addEventListener('scroll', syncScrollCue, { passive: true });
      if (typeof ResizeObserver === 'function') {
        copyResizeObs = new ResizeObserver(syncScrollCue);
        copyResizeObs.observe(copyMain);
        copyMain.querySelectorAll('.reference-panel, .headword-row').forEach(node => copyResizeObs.observe(node));
      }
      const copy = h('div', { class: 'copy' }, copyScrollWrap, noteEl);

      // Use a single set of playback controls at every viewport width.
      playBtn = h('button', { type: 'button', class: 'btn primary play', 'data-sfx': 'none', onclick: () => auto ? runAuto() : listen() }, icon('play', 'sm'), h('span', { class: 'lbl' }, ''));
      autoBtn = h('button', { type: 'button', class: 'btn auto', 'data-sfx': 'none', onclick: () => toggleAuto() }, icon('loop', 'sm'), '连播');
      speedButton = h('button', { type: 'button', class: 'btn quiet sound-settings', 'aria-haspopup': 'dialog',
        onclick: openPlaySettings }, icon('sliders', 'sm'), h('span', { class: 'sound-rate num' }));
      syncSpeed(); setListening(auto || S.isPlaying); syncAuto();

      const card = h('article', { class: 'card' + blurCls, 'aria-labelledby': 'headword', 'data-dir': dir || null },
        mode !== 'card' || deck ? h('div', { class: 'card-progress', 'aria-hidden': 'true' }, h('span', { style: 'width:' + ((dispPos + 1) / total * 100).toFixed(2) + '%' })) : null,
        h('div', { class: 'card-body' }, copy, plateCol),
        h('div', { class: 'card-footer' },
          h('div', { class: 'foot-left' }, playBtn, mode === 'card' ? autoBtn : null, speedButton)));

      if (mode === 'card') {
        card.classList.toggle('long-entry', wordEm > 6.75);
        placeAudioControls(card);
      }
      if (blurCls) {
        // Independent target matching: .cloze-tok vs .colloc-list .zh vs .example .zh vs .us-alt-badge
        card.addEventListener('click', e => {
          if (e.target.closest('button, a, input, textarea')) return;
          const target = e.target.closest('.cloze-tok, .colloc-list .zh, .example .zh, .us-alt-badge, .headword, .pron, .meaning-row, .def, .note-card:not(.is-empty), .rel-strip');
          if (target) target.classList.toggle('is-peek');
        });
        if (peekHoldBtn) {
          let peekPtrDownAt = 0, peekPtrWasPeeked = false, peekPtrActive = false, peekPtrId = null;
          const endPeekPtr = (forceRevert = false) => {
            if (!peekPtrActive) return;
            peekPtrActive = false;
            peekHoldBtn.classList.remove('is-holding');
            if (peekPtrId !== null) {
              try { peekHoldBtn.releasePointerCapture(peekPtrId); } catch (_) {}
              peekPtrId = null;
            }
            const heldMs = performance.now() - peekPtrDownAt;
            if (forceRevert || heldMs >= 220) {
              card.classList.remove('is-peek-all');
              peekHoldBtn.setAttribute('aria-pressed', 'false');
            } else if (peekPtrWasPeeked) {
              card.classList.remove('is-peek-all');
              peekHoldBtn.setAttribute('aria-pressed', 'false');
              S.sfx('tap');
            } else {
              card.classList.add('is-peek-all');
              peekHoldBtn.setAttribute('aria-pressed', 'true');
            }
          };
          peekHoldBtn.addEventListener('pointerdown', e => {
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();
            peekPtrActive = true;
            peekPtrId = e.pointerId;
            peekPtrDownAt = performance.now();
            peekPtrWasPeeked = card.classList.contains('is-peek-all');
            try { peekHoldBtn.setPointerCapture(e.pointerId); } catch (_) {}
            peekHoldBtn.classList.add('is-holding');
            if (!peekPtrWasPeeked) {
              card.classList.add('is-peek-all');
              peekHoldBtn.setAttribute('aria-pressed', 'true');
              S.sfx('tap');
            }
          });
          peekHoldBtn.addEventListener('pointerup', e => { e.stopPropagation(); endPeekPtr(false); });
          peekHoldBtn.addEventListener('pointercancel', () => endPeekPtr(true));
          peekHoldBtn.addEventListener('lostpointercapture', () => { if (peekPtrActive) endPeekPtr(true); });
          peekHoldBtn.addEventListener('click', e => {
            e.stopPropagation();
            if (e.detail === 0) {
              const on = card.classList.toggle('is-peek-all');
              peekHoldBtn.setAttribute('aria-pressed', String(on));
              S.sfx('tap');
            }
          });
        }
      }
      const inSprint = Boolean(mode === 'card' && sprintSession && !showSprintSummary);
      if (TA()?.bindSwipe) {
        unbindCardSwipe = TA().bindSwipe(card, {
          onPrev: () => (inSprint ? stepSprint(-1) : go(dispPos - 1)),
          onNext: () => (inSprint ? stepSprint(1) : go(dispPos + 1))
        });
      }

      // Contextual Prev / Next Flanking Bar Underneath Card (Sprint-Retry-Aware!)
      const prev = inSprint ? sprintSession.neighbor(-1, items) : null;
      const nextPeer = inSprint ? sprintSession.neighbor(1, items) : null;
      const prevW = inSprint ? prev?.word : items[dispPos - 1];
      const nextW = inSprint ? nextPeer?.word : items[dispPos + 1];
      const endText = inSprint && dispPos < total - 1 ? '重练队尾' : '已是末词';
      const maskPeerEn = maskEn;
      const maskPeerZh = mode === 'typing' || maskZh;
      prevBtn = h('button', { type: 'button', class: 'peer-btn prev', 'data-sfx': 'none', disabled: !prevW, title: prevW ? (maskPeerEn ? '上一词（←）' : '上一词：' + prevW.word + '（←）') : '已是第 1 词', onclick: () => (inSprint ? stepSprint(-1) : go(dispPos - 1)) },
        icon('left', 'sm'),
        h('span', { class: 'peer-copy' },
          h('b', { lang: 'en' }, prevW ? (maskPeerEn ? '••••••' : prevW.word) : '已是首词'),
          prevW ? h('small', null, prev?.crossesBatch ? '上一组' : maskPeerZh ? '上一词' : S.plainMeaning(prevW)) : null));
      nextBtn = h('button', { type: 'button', class: 'peer-btn next', 'data-sfx': 'none', disabled: !nextW, title: nextW ? (maskPeerEn ? '下一词（→）' : '下一词：' + nextW.word + '（→）') : endText, onclick: () => (inSprint ? stepSprint(1) : go(dispPos + 1)) },
        h('span', { class: 'peer-copy' },
          h('b', { lang: 'en' }, nextW ? (maskPeerEn ? '••••••' : nextW.word) : endText),
          nextW ? h('small', null, nextPeer?.crossesBatch ? '下一组' : maskPeerZh ? '下一词' : S.plainMeaning(nextW)) : null),
        icon('right', 'sm'));
      const peerNav = h('nav', { class: 'peer-nav', 'aria-label': '相邻词条导航' },
        prevBtn,
        mode === 'typing' ? h('div', { class: 'peer-center' },
          h('span', { class: 'keys' }, h('kbd', null, 'F2'), ' 提示', h('span', { class: 'ksep' }, '·'),
            h('kbd', null, 'Enter'), S.opts.typingStyle === 'exam' ? ' 提交' : ' 答案')) : null,
        nextBtn);

      if (deck === 'due' && mode === 'card' && total === 1) {
        peerNav.setAttribute('aria-label', '本轮仅剩一词');
        peerNav.replaceChildren(h('a', { class: 'btn quiet review-resume', href: '#/study' },
          '返回学习', icon('right', 'sm')));
      }

      const briefEl = (mode === 'card' && !customDrillPool && CK()?.renderBriefStrip)
        ? CK().renderBriefStrip({
            deck, mode,
            dueCount: showDueReminder ? S.dueWords().length : 0,
            leechCount: S.leechWords ? S.leechWords().length : 0,
            navigate: hash => { location.hash = hash; }
          })
        : null;

      stage.replaceChildren(...[briefEl, renderSprintTopBar(), card, peerNav].filter(Boolean));
      positionProgress();
      if (dir && window.matchMedia('(max-width: 960px)').matches && !isAnyInputTarget(document.activeElement)) {
        // Keep the new headword in view after rating from the bottom of a long card.
        if (stage.getBoundingClientRect().top < 0) window.scrollTo({ top: 0, behavior: 'instant' });
      }
      requestAnimationFrame(syncScrollCue);
      scheduleDwellActivity(w);

      if (mode === 'typing') requestAnimationFrame(focusActiveTypingControl);

      const next = items[dispPos + 1];
      if (next?.imageUrl && !navigator.connection?.saveData) {
        const pre = new Image();
        pre.fetchPriority = 'low';
        pre.decoding = 'async';
        pre.src = S.mediaUrl(practiceArt(next, maskEn).imageUrl);
      }
      if (canIllustrate() && mode === 'card') window.CijianIllustrated.warmGroup(w);
      prefetchEnglishAudio(items, dispPos, 2);
      S.zhAudio()?.warm?.(items, dispPos, S.spokenMeaning);
    }

    const onKey = e => {
      if (e.defaultPrevented || drawerActive()) {
        if (!e.defaultPrevented && railDrawerOpen && e.key === ']' && !isInputTarget(e.target)) toggleRailPanel();
        return;
      }
      if (isTypingBlocked(e)) {
        if (mode === 'typing' && performance.now() - lastImeWarnAt > 3000) {
          lastImeWarnAt = performance.now();
          toast('检测到中文输入法，按 Shift 切回英文更跟手');
        }
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || detailDlg.open || editorDlg.open || spotlightDlg.open || lightboxDlg.open || theaterDlg.open || shortcutsDlg.open) return;
      if (e.key === 'Escape' && focused && !isInputTarget(e.target)) { e.preventDefault(); setReadingFocus(false); return; }
      if (mode === 'card' && !focusBtn.hidden && e.key.toLowerCase() === 'z' && !isInputTarget(e.target)) {
        e.preventDefault();
        if (!e.repeat) setReadingFocus(!focused);
        return;
      }
      if (isInputTarget(e.target)) return;
      if (mode === 'illustrated') { pictures?.key(e); return; }
      if (mode === 'card' && showSprintSummary) {
        if (e.key === 'Enter' && !e.target.closest('button, a') && !e.repeat) {
          e.preventDefault();
          stage.querySelector('.sprint-summary .btn.primary')?.click();
        }
        return;
      }

      // UX-07 Fix: Never hijack Enter when user explicitly Tab-focused a button or link!
      const focusedInteractive = e.target.closest?.('button, a');

      if (mode === 'quiz') {
        if (quizIdx >= quizPool.length) {
          if (e.key === 'Enter' && !focusedInteractive) {
            e.preventDefault();
            if (quizMisses.length) startQuiz(quizMisses);
            else if (list().length) startQuiz();
            else switchMode('card');
          }
          return;
        }
        // Enter fast-advances on BOTH correct and wrong answers
        if (quizPicked !== null && e.key === 'Enter' && !focusedInteractive) {
          e.preventDefault(); advanceQuiz(); return;
        }
        if (['1', '2', '3', '4'].includes(e.key) && quizOpts[Number(e.key) - 1]) { e.preventDefault(); answerQuiz(quizOpts[Number(e.key) - 1]); }
        else if (e.key === ' ' && !focusedInteractive && quizPool[quizIdx]) { e.preventDefault(); playWordCompat(quizPool[quizIdx], false); }
        return;
      }

      if (mode === 'cloze') {
        if (clozeIdx >= clozePool.length) {
          if (e.key === 'Enter' && !focusedInteractive) {
            e.preventDefault();
            if (clozeMisses.length) startCloze(clozeMisses);
            else if (list().length) startCloze();
            else switchMode('card');
          }
          return;
        }
        // Enter fast-advances on BOTH correct and wrong answers
        if (clozePicked !== null && e.key === 'Enter' && !focusedInteractive) {
          e.preventDefault(); advanceCloze(); return;
        }
        if (clozeStyle === 'choice' && clozePicked === null && ['1', '2', '3', '4'].includes(e.key) && clozeQ?.choices?.[Number(e.key) - 1]) {
          e.preventDefault(); answerClozeChoice(clozeQ.choices[Number(e.key) - 1]);
        } else if (e.key === ' ' && !focusedInteractive && clozeQ?.word && clozePicked !== null) {
          e.preventDefault(); playWordCompat(clozeQ.word, false);
        }
        return;
      }

      if (mode === 'typing') {
        if (typingFinished) {
          if (e.key === 'Enter' && !focusedInteractive) {
            e.preventDefault();
            if (typingMisses.length) switchMode('typing', typingMisses.map(m => m.word));
            else if (sessionQueue && !sessionQueue.length) switchMode('card');
            else {
              customDrillPool = null; index = 0; resetTypingWord();
              sessionOk = 0; sessionWrong = 0; wordsDone = 0; firstTryCleanWords = 0; streakOk = 0; typingMisses = []; typingFinished = false;
              renderCrumb(); renderStage('next'); renderRail(true); persist(); autoSpeakCurrent();
              requestAnimationFrame(focusActiveTypingControl);
            }
          }
          return;
        }
        if (S.opts.typingStyle === 'exam') {
          if (e.key === 'ArrowLeft') { e.preventDefault(); go(index - 1); }
          else if (e.key === 'ArrowRight') { e.preventDefault(); go(index + 1); }
          else if (e.key === ' ' && !focusedInteractive) { e.preventDefault(); listen(); }
          else if (e.key === 'F2') {
            e.preventDefault();
            showHint = !showHint;
            if (showHint) { usedHint = true; streakOk = 0; }
            S.sfx(showHint ? 'toggleOn' : 'toggleOff');
            renderStage();
            requestAnimationFrame(focusActiveTypingControl);
          }
          else if (e.key === 'Enter' && !focusedInteractive) { e.preventDefault(); submitExamTyping(); }
          else if (e.key.length === 1 && /[a-zA-Z'\-]/.test(e.key) && examInputEl) {
            e.preventDefault();
            examInputEl.focus({ preventScroll: true });
            resetCorrection();
            examDraft = (examInputEl.value || '') + e.key;
            examInputEl.value = examDraft;
            S.sfx('key');
          }
          return;
        }
        if (e.target === persistentTypingInput) {
          if (e.key === 'F2') {
            e.preventDefault();
            showHint = !showHint;
            if (showHint) { usedHint = true; streakOk = 0; }
            S.sfx(showHint ? 'toggleOn' : 'toggleOff');
            renderTypingSlots();
            return;
          }
          if (e.key === 'Enter') { e.preventDefault(); revealTypingAnswer(); return; }
          if (e.key === 'ArrowLeft') { e.preventDefault(); go(index - 1); return; }
          if (e.key === 'ArrowRight') { e.preventDefault(); go(index + 1); return; }
          return;
        }
        if (e.key === 'F2') {
          e.preventDefault();
          showHint = !showHint;
          if (showHint) { usedHint = true; streakOk = 0; }
          S.sfx(showHint ? 'toggleOn' : 'toggleOff');
          renderTypingSlots();
          return;
        }
        if (e.key === 'Backspace') { e.preventDefault(); handleTypeBackspace(); return; }
        if (e.key === 'Enter' && !focusedInteractive) { e.preventDefault(); revealTypingAnswer(); return; }
        if (e.key.length === 1 && /[a-zA-Z'\- ]/.test(e.key) && (!focusedInteractive || e.key !== ' ')) {
          e.preventDefault(); handleTypeChar(e.key); return;
        }
        if (e.key === 'ArrowLeft') { e.preventDefault(); go(index - 1); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); go(index + 1); }
        // Hard boundary: NEVER fall through from typing mode into card shortcuts (1-4, r, t, c, q, f, s, h, n, ])
        return;
      }

      if (e.key === 'ArrowLeft') go(index - 1);
      else if (e.key === 'ArrowRight') go(index + 1);
      else if (e.key === 'r' || e.key === 'R') shuffle();
      else if (e.key === 't' || e.key === 'T') { S.sfx('tap'); switchMode(mode === 'typing' ? 'card' : 'typing'); }
      else if (e.key === 'c' || e.key === 'C') { S.sfx('tap'); switchMode(mode === 'cloze' ? 'card' : 'cloze'); }
      else if (e.key === 'q' || e.key === 'Q') { S.sfx('tap'); switchMode(mode === 'quiz' ? 'card' : 'quiz'); }
      else if (e.key === 'f' || e.key === 'F') { S.sfx('tap'); openTheater(chapter, current()?.id, deck, sessionQueue); }
      else if ((e.key === 's' || e.key === 'S') && mode === 'card' && current()) {
        e.preventDefault();
        if (!e.repeat) cardFavBtn?.click();
      }
      else if ((e.key === 'h' || e.key === 'H') && mode === 'card') cycleMask();
      else if ((e.key === 'n' || e.key === 'N') && current()) {
        e.preventDefault(); S.sfx('tap');
        const maskNow = mode === 'typing' || (mode === 'card' && S.opts.hideWord);
        openNoteEditor(current(), () => { renderStage(); patchRailWord(current()?.id); }, { maskWord: maskNow });
      }
      else if (!e.repeat && ['1', '2', '3', '4'].includes(e.key) && current()) {
        rateCurrent(e.key === '1' ? 'again' : e.key === '2' ? 'vague' : e.key === '3' ? 'good' : 'easy');
      }
      else if (e.key === ']' && mode === 'card' && !focused) { toggleRailPanel(); }
      else if (e.key === ' ' && !e.target.closest('button, a, [role="button"], summary')) { e.preventDefault(); listen(); }
    };
    document.addEventListener('keydown', onKey);

    if (mode === 'card' && !deck && !customDrillPool && S.opts.sprintSize > 0) {
      if (!tryRestoreSprint()) rebuildSprint();
    }
    // A reload or an explicit return to a guessing card must not reveal it.
    // An ordinary deep link still opens the requested word with its answer.
    if (mode === 'illustrated' && (params.guess === '1' || (!Object.keys(params).length && saved?.guess === true))) {
      pictureReader({ guessing: true });
    }
    syncTopActions(); syncLayout(); renderCrumb();
    if (mode === 'quiz') startQuiz();
    else if (mode === 'cloze') startCloze();
    else {
      renderStage();
      renderRail(true);
      // The dedicated catalog launcher opens at the last position, without counting a new word.
      if (params.directory === '1' && !deck && window.CijianIllustrated?.openDirectory) {
        if (mode === 'illustrated') pictureReader().directory();
        else if (mode === 'card') openCardDirectory();
        else persist();
      } else persist();
    }
    if (soundStudy && current() && !showSprintSummary && params.directory !== '1') listen();

    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onOutsideTools, true);
      document.removeEventListener('focusin', onOutsideTools, true);
      window.removeEventListener('keydown', onToolsKey, true);
      compactModes.removeEventListener('change', closeOnResize);
      desktop.wide.removeEventListener('change', closeOnResize);
      narrowRailMQ.removeEventListener('change', onRailMQChange);
      wideCardMQ.removeEventListener('change', onAudioLayout);
      window.removeEventListener('pagehide', onStudyPageHide);
      document.removeEventListener('visibilitychange', onReadingVisibility);
      document.removeEventListener('close', onReadingVisibility, true);
      drawerObserver.disconnect();
      if (focused) {
        shellEl.classList.remove('reading-focus');
        syncShellSidebar();
      }
      copyResizeObs?.disconnect(); copyResizeObs = null;
      closeTopMore(false);
      pictures?.leave();
      if (bookDialog?.open) bookDialog.close();
      unbindCardSwipe?.();
      unsubPlayState();
      cancelStudyTimers?.();
      typingRun++; autoRun++; quizAnswerRun++; clozeRun++; auto = false;
    };
  };

  // ================= LOOKUP (FULL-WIDTH TABLE / MOBILE CARD STREAM + INLINE EDIT + PRINT ENTRY) =================
  const lookup = { scope: 'chapter', chapter: null, query: '', sort: 'default', page: 1, hideWord: false, hideMeaning: false };
  let lookupRender = null;

  routes.lookup = params => {
    if (params.c && S.byChapter.has(params.c)) { lookup.chapter = params.c; lookup.scope = 'chapter'; }
    if (params.scope && ['chapter', 'all', 'hard', 'leech', 'fav', 'note', 'custom'].includes(params.scope)) { lookup.scope = params.scope; }
    if (params.q !== undefined) lookup.query = params.q;
    if (params.sort && ['default', 'az', 'hard'].includes(params.sort)) lookup.sort = params.sort;
    if (params.page !== undefined) {
      const pn = Number.parseInt(params.page, 10);
      lookup.page = Number.isFinite(pn) && pn >= 1 ? pn : 1;
    } else if (params.c || params.scope) {
      lookup.page = 1;
    }
    if (!lookup.chapter) lookup.chapter = S.ls.get(S.POS_KEY, null)?.chapter || S.chapters[0].id;

    function lookupParams() {
      const sp = new URLSearchParams();
      sp.set('scope', lookup.scope);
      if (lookup.scope === 'chapter' && lookup.chapter) sp.set('c', lookup.chapter);
      if (lookup.query.trim()) sp.set('q', lookup.query.trim());
      if (lookup.sort !== 'default') sp.set('sort', lookup.sort);
      return sp;
    }
    function syncLookupUrl() {
      const sp = lookupParams();
      if (lookup.page > 1) sp.set('page', String(lookup.page));
      try { history.replaceState(null, '', '#/lookup?' + sp.toString()); } catch (_) {}
    }

    const crumbTitle = h('h1');
    const countEl = h('span', { class: 'crumb-sub num', role: 'status' });
    const search = h('input', { type: 'search', placeholder: '搜索英文、美式拼写、释义、搭配、例句或笔记…（/）', 'aria-label': '搜索单词', value: lookup.query, autocomplete: 'off', spellcheck: 'false' });

    const scopeBtns = {};
    const scopeSeg = h('div', { class: 'seg', role: 'group', 'aria-label': '筛选范围' },
      [['chapter', '本章'], ['all', '全书'], ['hard', '生词'], ['leech', '顽固'], ['fav', '收藏'], ['note', '有笔记'], ['custom', '自编释义']].map(([k, label]) =>
        (scopeBtns[k] = h('button', { type: 'button', onclick: () => { lookup.scope = k; lookup.page = 1; render(); } }, label))));
    const sortBtns = {};
    const sortSeg = h('div', { class: 'seg compact', role: 'group', 'aria-label': '排序方式' },
      [['default', '默认'], ['az', 'A–Z'], ['hard', '生词优先']].map(([k, label]) =>
        (sortBtns[k] = h('button', { type: 'button', onclick: () => { lookup.sort = k; lookup.page = 1; render(); } }, label))));

    const printSheetLink = h('a', { class: 'btn quiet', href: '../vocabulary.html', title: '打开单页印刷级离线词表（支持分列遮盖打印 A4 默写卷）' }, icon('print', 'sm'), h('span', null, '印刷词表'));
    const thumbBtn = h('button', { type: 'button', class: 'btn', 'aria-pressed': String(S.opts.thumbs), onclick: () => { S.opts.thumbs = !S.opts.thumbs; S.saveOpts(); render(); } }, icon('image', 'sm'), h('span', null, '缩略图'));
    const hideW = h('button', { type: 'button', title: '遮住英文', onclick: () => { lookup.hideWord = !lookup.hideWord; render(); } }, icon('eye-off'), '英文');
    const hideM = h('button', { type: 'button', title: '遮住中文', onclick: () => { lookup.hideMeaning = !lookup.hideMeaning; render(); } }, icon('eye-off'), '中文');
    const reviewLink = h('a', { class: 'btn primary', hidden: true, href: '#/study?deck=hard' }, '刷生词本', icon('arrow', 'sm'));
    const topPager = h('div', { class: 'lookup-pager-top', hidden: true });
    const listHost = h('div'), pager = h('div', { class: 'pagination' });

    const listHeading = h('h2');
    const listCount = h('span', { class: 'num', role: 'status' });
    const listSort = h('select', { 'aria-label': '词单排序', onchange: () => {
      lookup.sort = listSort.value; lookup.page = 1; render();
    } }, Object.entries(sortBtns).map(([value, btn]) => h('option', { value }, value === 'default' ? '按词序' : btn.textContent)));
    const printList = h('a', { class: 'btn quiet', href: '../vocabulary.html' }, icon('print'), '打印词表');
    const launch = h('a', { class: 'btn primary' }, '开始学习', icon('arrow'));
    const listTitle = h('div', { class: 'list-title' }, listHeading, listCount,
      h('div', { class: 'list-tools' }, printList, listSort, launch));
    let studyMode = 'card';
    const listModes = desktop.picker(k => { studyMode = k; refreshLaunch(); });
    function refreshLaunch() {
      for (const btn of listModes.children) {
        btn.setAttribute('aria-pressed', String(studyMode === btn.dataset.kind));
        btn.disabled = !visibleRows.length;
      }
      launch.hidden = !visibleRows.length;
      if (launch.hidden) return;
      const practiceList = lookup.query.trim() || lookup.scope === 'all' || lookup.sort !== 'default';
      const next = practiceList ? '#/study?deck=selection&' + lookupParams() : reviewLink.getAttribute('href');
      launch.href = next + (studyMode === 'card' ? '' : '&mode=' + studyMode);
      const label = listModes.querySelector('[aria-pressed=true]').textContent;
      launch.firstChild.textContent = studyMode === 'card' ? '开始学习' : '开始' + label;
    }
    const masks = h('div', { class: 'seg', role: 'group', 'aria-label': '遮挡自测' }, hideW, hideM);
    const listEye = h('button', { type: 'button', class: 'icon-btn bare desk-only', title: '遮中文、遮英文或全部显示',
      'aria-label': '切换遮挡', onclick: () => {
        const off = !lookup.hideMeaning && !lookup.hideWord;
        lookup.hideWord = !off && !lookup.hideWord;
        lookup.hideMeaning = off;
        render();
      } }, icon('eye'));
    const topbar = h('header', { class: 'topbar two-col desk-top' },
      h('div', { class: 'crumb' }, makeSidebarToggle(), makeHomeBtn(),
        h('h1', { class: 'desk-only' }, '雅思词汇真经'), crumbTitle, countEl),
      listModes, h('div', { class: 'top-actions' }, reviewLink, printSheetLink, thumbBtn, masks,
        h('a', { href: '#/mine', class: 'desktop-goal desk-only', title: '查看学习记录' }, progressRing(0,32), h('span')), listEye));
    const listBar = h('div', { class: 'lookup-bar' }, listTitle,
      h('div', { class: 'searchbox' }, icon('search', 'sm'), search), scopeSeg,
      h('span', { class: 'spacer' }), topPager, sortSeg);
    onLookupSlash = () => requestAnimationFrame(() => { search.focus(); search.select(); });
    const resultHint = h('div', { class: 'lookup-search-hint', hidden: true });
    view.append(topbar, h('div', { class: 'page-pad' }, listBar, resultHint, listHost, pager));

    onSidebarChapterPick = id => { lookup.chapter = id; lookup.scope = 'chapter'; lookup.page = 1; render(); };
    let timer;
    function applySearch() {
      clearTimeout(timer);
      lookup.query = search.value;
      lookup.page = 1;
      render();
    }
    search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(applySearch, 140); });
    search.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || isTypingBlocked(e) || !search.value.trim()) return;
      e.preventDefault();
      if (e.repeat) return;
      applySearch();
      if (visibleRows.length) openDetail(visibleRows, 0, { maskWord: lookup.hideWord, maskMeaning: lookup.hideMeaning });
    });


    let visibleRows = [];
    function render() {
      for (const [k, b] of Object.entries(scopeBtns)) b.setAttribute('aria-pressed', String(lookup.scope === k));
      for (const [k, b] of Object.entries(sortBtns)) b.setAttribute('aria-pressed', String(lookup.sort === k));
      thumbBtn.setAttribute('aria-pressed', String(S.opts.thumbs));
      if (lookup.hideWord) coverFeedback();
      hideW.setAttribute('aria-pressed', String(lookup.hideWord));
      hideM.setAttribute('aria-pressed', String(lookup.hideMeaning));
      activeChapterId = lookup.scope === 'chapter' ? lookup.chapter : null;
      view.dataset.scope = lookup.scope;
      view.dataset.chapter = lookup.chapter;
      search.placeholder = desktop.wide.matches ? '在词单中搜索' : '搜索英文、美式拼写、释义、搭配、例句或笔记…（/）';
      listSort.value = lookup.sort;
      listEye.setAttribute('aria-pressed', String(lookup.hideWord || lookup.hideMeaning));
      setIcon(listEye, lookup.hideWord || lookup.hideMeaning ? 'eye-off' : 'eye');
      syncSidebar();

      if (lookup.scope === 'chapter' && lookup.chapter) {
        printSheetLink.href = '../vocabulary.html?chapter=' + encodeURIComponent(lookup.chapter);
      } else {
        printSheetLink.href = '../vocabulary.html';
      }

      const q = lookup.query.normalize('NFKC').trim().toLowerCase();
      const rows = wordsInList(lookup);
      const printed = q && window.CijianIllustrated?.findPrinted?.(q);
      const exact = q && lookup.scope !== 'all' && (printed?.id ? S.byId.get(printed.id)
        : S.words.find(w => w.word.toLowerCase() === q) ||
          S.words.find(w => S.altSpellingsOf(w).some(alt => alt.toLowerCase() === q)));
      resultHint.replaceChildren();
      if (exact && !rows.includes(exact) && !lookup.hideWord) {
        resultHint.append(h('button', { type: 'button', class: 'lookup-exact', onclick: () => {
          lookup.scope = 'all'; lookup.sort = 'default'; lookup.page = 1; render();
          search.focus({ preventScroll: true });
        } }, '在全书查看 ', h('b', { lang: 'en' }, exact.word),
          ' · ' + S.chapterName.get(exact.chapter), icon('right', 'sm')));
      }
      if (printed && !printed.id && !lookup.hideWord) {
        resultHint.append(h('a', { class: 'lookup-exact', href: printed.href },
          '图解补充词 ' + printed.label + ' · ', h('b', { lang: 'en' }, printed.c.w), icon('right', 'sm')));
      }
      resultHint.hidden = !resultHint.childElementCount;
      visibleRows = rows;
      const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
      lookup.page = Math.min(lookup.page, pages);
      syncLookupUrl();
      const start = (lookup.page - 1) * PAGE_SIZE;
      const slice = rows.slice(start, start + PAGE_SIZE);
      const labels = { all: '全书词表', fav: '我的收藏', hard: '生词本', leech: '顽固高频错词', note: '带笔记词汇', custom: '自编释义词汇' };
      crumbTitle.textContent = labels[lookup.scope] || ('第 ' + pad2(S.chapterNo.get(lookup.chapter)) + ' 章 · ' + S.chapterName.get(lookup.chapter));
      countEl.textContent = '·  ' + fmt(rows.length) + ' 词' + (q ? ' 匹配「' + lookup.query.trim() + '」' : '');

      const reviewLabels = { chapter: '去背这一章 ', hard: '刷生词本 ', leech: '攻克顽固词 ', fav: '刷收藏 ', note: '刷笔记词 ', custom: '刷自编词 ' };
      const canReview = Boolean(reviewLabels[lookup.scope]) && rows.length > 0;
      reviewLink.hidden = !canReview;
      if (canReview) {
        reviewLink.href = lookup.scope === 'chapter'
          ? ('#/study?c=' + encodeURIComponent(lookup.chapter))
          : ('#/study?deck=' + lookup.scope);
        reviewLink.firstChild.textContent = reviewLabels[lookup.scope];
      }

      printList.href = printSheetLink.href;
      listHeading.textContent = crumbTitle.textContent;
      listCount.textContent = fmt(rows.length) + ' 词';
      refreshLaunch();
      if (!rows.length) {
        topPager.hidden = true;
        listHost.replaceChildren(h('div', { class: 'list empty' },
          h('b', null, !resultHint.hidden ? '当前词单没有对应词条' : q ? '没有找到匹配的单词' : '当前列表为空'),
          !resultHint.hidden ? null : q && lookup.scope !== 'all' ? h('button', { type: 'button', class: 'btn', style: 'margin-top:.85rem', onclick: () => { lookup.scope = 'all'; render(); } }, '在全书中搜索') : '换个筛选范围试试。'));
        pager.replaceChildren();
        return;
      }

      const showChapterChip = lookup.scope !== 'chapter';
      const m = S.masteryMap();
      const maskRowEn = lookup.hideWord;
      const tbody = h('tbody');
      slice.forEach((w, i) => {
        const note = S.noteOf(w).trim(), groups = S.meaningGroups(w), st = m[w.id] || '';
        const collocation = desktop.wide.matches && S.collocationsOf(w)[0]?.en;
        const usage = collocation && (!note || (lookup.scope !== 'note' && S.isBundledNote(w) && !q)) ? collocation : note;
        const editM = h('button', { type: 'button', class: 'edit-inline', 'aria-label': maskRowEn ? '编辑当前词释义' : '编辑 ' + w.word + ' 释义', title: '编辑释义',
          onclick: e => { e.stopPropagation(); openMeaningEditor(w, refreshEdits, { maskWord: maskRowEn }); } }, icon('edit'));
        const editN = h('button', { type: 'button', class: 'edit-inline', 'aria-label': maskRowEn ? '编辑当前词笔记' : '编辑 ' + w.word + ' 笔记', title: note ? '编辑笔记' : '添加笔记',
          onclick: e => { e.stopPropagation(); openNoteEditor(w, refreshEdits, { maskWord: maskRowEn }); } }, icon('edit'));
        const chChip = showChapterChip ? h('button', { type: 'button', class: 'ch-chip', title: '仅查看该章词表',
          onclick: e => { e.stopPropagation(); lookup.chapter = w.chapter; lookup.scope = 'chapter'; lookup.page = 1; render(); } },
          pad2(S.chapterNo.get(w.chapter)) + ' ' + S.chapterName.get(w.chapter)) : null;
        const matchAlt = q && S.altSpellingsOf(w).find(alt => alt.toLowerCase().includes(q) && !w.word.toLowerCase().includes(q));
        const openRowDetail = () => openDetail(rows, start + i, { maskWord: lookup.hideWord, maskMeaning: lookup.hideMeaning });
        const tr = h('tr', {
          tabindex: '0',
          onclick: e => {
            if (e.target.closest('button, a')) return;
            const maskedCell = (lookup.hideWord && e.target.closest('td.w'))
              || (lookup.hideMeaning && e.target.closest('td.m'))
              || ((lookup.hideWord || lookup.hideMeaning) && e.target.closest('td.note'));
            if (maskedCell) { maskedCell.classList.toggle('is-peek'); return; }
            openRowDetail();
          },
          onkeydown: e => {
            if (e.target !== tr) return;
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openRowDetail(); }
          }
        },
          h('td', { class: 'n num' }, String(start + i + 1)),
          S.opts.thumbs ? h('td', { class: 'thumb' }, w.imageUrl ? h('img', { src: S.mediaUrl(practiceArt(w, maskRowEn).imageUrl), alt: '', loading: 'lazy', decoding: 'async', onerror: e => { e.currentTarget.style.display = 'none'; } }) : null) : null,
          h('td', { class: 'a' }, speakerButton(w, '', { maskWord: maskRowEn })),
          h('td', { class: 'w' },
            h('button', { type: 'button', class: 'sr-only', onclick: e => { e.stopPropagation(); openRowDetail(); } }, maskRowEn ? '查看词条详情' : '查看 ' + w.word + ' 详情'),
            h('div', { class: 'w-line' }, h('b', { lang: 'en' }, highlight(w.word, q)), st ? h('span', { class: 'dot ' + st }) : null),
            h('small', { lang: 'en' }, w.ipa || '', matchAlt ? ' · ' + matchAlt : null, chChip)),
          h('td', { class: 'm' }, h('div', { class: 'cell-inline' },
            h('span', { class: 'txt' }, groups.length ? groups.map((g, k) => [k ? '　' : '', g.pos ? h('span', { class: 'pos' }, g.pos) : null, highlight(g.text, q)]) : '—'), editM)),
          h('td', { class: 'note' }, h('div', { class: 'cell-inline' },
            usage ? h('span', { class: 'note-txt' }, highlight(usage, q))
              : h('span', { style: 'color:var(--faint);font-size:.8rem' }, '—'), editN)),
          h('td', { class: 'f' }, favButton(w, '', () => { if (lookup.scope === 'fav') render(); }, { maskWord: maskRowEn })),
          h('td', { class: 'go' }, icon('right', 'sm')));
        if (desktop.wide.matches) {
          tr.querySelector('.n').remove();
          const wordCell = tr.querySelector('.w'), pronunciation = tr.querySelector('.a');
          pronunciation.append(h('small', { lang: 'en' }, w.ipa || ''));
          wordCell.after(pronunciation);
          wordCell.querySelector('small').replaceChildren(...[matchAlt, chChip].filter(Boolean));
        }
        if (q && !maskRowEn && !lookup.hideMeaning && !matchAlt && !printed?.number &&
            !w.word.toLowerCase().includes(q) && !S.plainMeaning(w).toLowerCase().includes(q)) {
          const line = S.haystack(w).split('\n').find(t => t.includes(q));
          if (line) {
            const at = line.indexOf(q), left = Math.max(0, at - 24), right = at + q.length + 30;
            const snippet = (left ? '…' : '') + line.slice(left, right).trim() + (right < line.length ? '…' : '');
            tr.querySelector('td.w').append(h('div', { class: 'lookup-match' }, highlight(snippet, q)));
          }
        }
        tbody.append(tr);
      });
      listHost.replaceChildren(h('div', { class: 'list' + (lookup.hideMeaning ? ' mask-m' : '') + (lookup.hideWord ? ' mask-w' : '') },
        h('table', null,
          h('caption', { class: 'sr-only' }, '词汇表'),
          desktop.wide.matches ? h('colgroup', null,
            S.opts.thumbs ? h('col', { style: 'width:62px' }) : null,
            h('col', { style: 'width:' + (S.opts.thumbs ? 'calc(29% - 62px)' : '29%') }),
            h('col', { style: 'width:20%' }), h('col', { style: 'width:22%' }),
            h('col'), h('col', { style: 'width:40px' }), h('col', { style: 'width:27px' })) : null,
          h('thead', null, h('tr', null, desktop.wide.matches ? [
            h('th', { colspan: S.opts.thumbs ? 2 : 1 }, '单词'), h('th', null, '发音'), h('th', null, '中文释义'),
            h('th', null, '常用搭配 / 笔记'), h('th', { colspan: 2 }, h('span', { class: 'sr-only' }, '操作'))
          ] : [
            h('th', null, '#'),
            S.opts.thumbs ? h('th', null, '配图') : null,
            h('th', null, h('span', { class: 'sr-only' }, '发音')),
            h('th', null, '单词'), h('th', null, '中文释义'), h('th', null, '笔记'),
            h('th', null, h('span', { class: 'sr-only' }, '收藏')), h('th', null, h('span', { class: 'sr-only' }, '详情'))])),
          tbody)));

      const toTop = () => listHost.scrollIntoView({ block: 'start', behavior: 'smooth' });
      const goPage = p => { lookup.page = Math.min(pages, Math.max(1, p)); render(); toTop(); };
      topPager.hidden = pages <= 1;
      if (pages > 1) {
        const topJump = h('button', { type: 'button', class: 'pos-btn num', title: '点击输入页码跳转', onclick: () => inlineJump(topJump, lookup.page, pages, goPage) }, h('b', null, String(lookup.page)), ' / ' + pages);
        topPager.replaceChildren(
          h('button', { type: 'button', class: 'icon-btn bare', disabled: lookup.page <= 1, 'aria-label': '上一页', onclick: () => goPage(lookup.page - 1) }, icon('left', 'sm')),
          topJump,
          h('button', { type: 'button', class: 'icon-btn bare', disabled: lookup.page >= pages, 'aria-label': '下一页', onclick: () => goPage(lookup.page + 1) }, icon('right', 'sm')));
        const botJump = h('button', { type: 'button', class: 'pos-btn num', title: '点击输入页码跳转', onclick: () => inlineJump(botJump, lookup.page, pages, goPage) }, h('b', null, String(lookup.page)), ' / ' + pages);
        pager.replaceChildren(...[
          pages > 3 ? h('button', { type: 'button', class: 'btn quiet', disabled: lookup.page <= 1, onclick: () => goPage(1) }, '首页') : null,
          h('button', { type: 'button', class: 'btn', disabled: lookup.page <= 1, onclick: () => goPage(lookup.page - 1) }, icon('left', 'sm'), '上一页'),
          botJump,
          h('button', { type: 'button', class: 'btn', disabled: lookup.page >= pages, onclick: () => goPage(lookup.page + 1) }, '下一页', icon('right', 'sm')),
          pages > 3 ? h('button', { type: 'button', class: 'btn quiet', disabled: lookup.page >= pages, onclick: () => goPage(pages) }, '末页') : null
        ].filter(Boolean));
      } else {
        pager.replaceChildren();
      }
    }
    function refreshEdits() {
      desktop.refreshNotes();
      render();
    }
    render();
    lookupRender = mutated => mutated ? refreshEdits() : render();
    desktop.wide.addEventListener('change', render);
    onExternalSync = refreshEdits;
    onRatingUndone = () => render();
    return () => { desktop.wide.removeEventListener('change', render); clearTimeout(timer); lookupRender = null; onLookupSlash = null; };
  };

  // ================= DETAIL DIALOG (HISTORY BACK STACK + SEQUENTIAL AUTOSAVE + ANTI-SPOILER) =================
  let ctx = { list: [], i: 0, maskWord: false, maskMeaning: false };
  let detailHistory = [];
  let detailMutated = false;
  let detailNoteUnlocked = false;
  let detailAutosaveTimer = null;
  let noteDirty = false, noteSavePromise = null, returnFocus = null, detailUnsubPlay = null, unbindDetailSwipe = null;

  async function openDetail(list, i, maskOpts = {}, navOpts = {}) {
    cancelStudyTimers?.();
    if (!Array.isArray(list) || !list.length) return;
    const clampedIdx = Math.max(0, Math.min(list.length - 1, Number(i) || 0));
    if (detailDlg.open) {
      if (!(await saveNoteIfDirty(true))) return;
      const prevWord = ctx.list[ctx.i];
      if (navOpts?.pushHistory && prevWord) {
        detailHistory.push({
          list: ctx.list,
          i: ctx.i,
          maskWord: ctx.maskWord,
          maskMeaning: ctx.maskMeaning,
          word: prevWord
        });
        if (detailHistory.length > 30) detailHistory.shift();
      }
    } else {
      returnFocus = document.activeElement;
      detailHistory = [];
      detailMutated = false;
    }
    ctx = { list, i: clampedIdx, maskWord: Boolean(maskOpts?.maskWord), maskMeaning: Boolean(maskOpts?.maskMeaning) };
    detailNoteUnlocked = false;
    renderDetail();
    if (!detailDlg.open) detailDlg.showModal();
  }

  async function popDetailHistory() {
    if (!detailHistory.length) return false;
    if (!(await saveNoteIfDirty(true))) return true;
    S.stopAudio();
    S.sfx('flip');
    const prev = detailHistory.pop();
    ctx = { list: prev.list, i: prev.i, maskWord: prev.maskWord, maskMeaning: prev.maskMeaning };
    detailNoteUnlocked = false;
    renderDetail();
    return true;
  }

  async function saveNoteIfDirty(silentToast = false) {
    clearTimeout(detailAutosaveTimer);
    detailAutosaveTimer = null;
    if (noteSavePromise) {
      const prevOk = await noteSavePromise;
      if (!prevOk || !noteDirty) return prevOk;
    }
    if (!noteDirty) return true;
    noteSavePromise = (async () => {
      let savedAny = false;
      try {
        while (noteDirty) {
          const box = detailDlg.querySelector('.note-box');
          const w = ctx.list[ctx.i];
          if (!box || !w) { noteDirty = false; break; }
          const val = box.value;
          noteDirty = false;
          await S.saveNote(w, val);
          savedAny = true;
          detailMutated = true;
          const stateEl = detailDlg.querySelector('.note-save-state');
          if (stateEl && !noteDirty) stateEl.textContent = val.trim() ? '已保存' : '';
        }
        if (savedAny && !silentToast) toast('笔记已保存');
        return true;
      } catch (e) {
        noteDirty = true;
        toast(e.message || '笔记保存失败');
        return false;
      } finally {
        noteSavePromise = null;
      }
    })();
    return noteSavePromise;
  }

  function renderDetail() {
    clearTimeout(detailAutosaveTimer); detailAutosaveTimer = null;
    detailUnsubPlay?.(); detailUnsubPlay = null;
    unbindDetailSwipe?.(); unbindDetailSwipe = null;
    noteDirty = false;
    const w = ctx.list[ctx.i];
    if (!w) { if (detailDlg.open) detailDlg.close(); return; }
    const picture = practiceArt(w, ctx.maskWord);
    const total = ctx.list.length, img = S.mediaUrl(picture.imageUrl), def = S.definitionEn(w), collocs = S.collocationsOf(w);
    const examples = S.examplesOf ? S.examplesOf(w) : (w.exampleEn ? [{ en: w.exampleEn, zh: w.exampleZh || '' }] : []);
    const mState = S.masteryMap()[w.id] || '';
    const srsRec = S.srsRecordOf ? S.srsRecordOf(w.id) : null;
    const isEasyMastered = mState === 'good' && srsRec?.lastRating === 'easy';
    const maskMode = ctx.maskWord ? 'soft' : 'none';
    const curNote = S.noteOf(w);

    const chList = S.byChapter.get(w.chapter) || [];
    const chWordIdx = Math.max(0, chList.findIndex(x => x.id === w.id));
    const studyHref = ctx.maskWord
      ? `#/study?c=${encodeURIComponent(w.chapter)}&i=${chWordIdx}`
      : `#/study?w=${encodeURIComponent(w.id)}`;

    let noteSection;
    if ((ctx.maskWord || ctx.maskMeaning) && !detailNoteUnlocked && curNote.trim()) {
      noteSection = [
        h('div', { class: 'note-card' },
          h('div', { class: 'note-card-head' },
            h('p', { class: 'label' }, S.isBundledNote(w) ? '内置笔记' : '我的笔记'),
            h('button', {
              type: 'button', class: 'btn quiet', style: 'height:26px;padding:0 .55rem;font-size:.75rem',
              onclick: e => {
                e.stopPropagation();
                detailNoteUnlocked = true;
                renderDetail();
                requestAnimationFrame(() => detailDlg.querySelector('.note-box')?.focus());
              }
            }, icon('edit', 'xs'), '编辑笔记')),
          h('p', { class: 'note-text' }, renderMaskedText(curNote, w, maskMode))),
        h('div', { class: 'note-row' },
          h('span', { class: 'note-meta' }, h('span', { class: 'note-char-count' }, `${curNote.length} / 5000`), h('span', { class: 'note-save-state' }, '遮挡保护中')),
          h('a', { href: studyHref, onclick: () => detailDlg.close() }, '在学习页打开 →'))
      ];
    } else {
      const noteBox = h('textarea', { class: 'note-box', 'aria-label': '我的笔记', maxlength: '5000', placeholder: `写下联想、搭配或易错点…（${MOD}+Enter 立刻保存，停顿自动保存）` });
      noteBox.value = curNote;
      const charCountEl = h('span', { class: 'note-char-count' }, `${noteBox.value.length} / 5000`);
      const saveStateEl = h('span', { class: 'note-save-state' }, S.isBundledNote(w) ? '内置笔记' : noteBox.value.trim() ? '已保存' : '');
      noteBox.addEventListener('input', () => {
        noteDirty = true;
        charCountEl.textContent = `${noteBox.value.length} / 5000`;
        saveStateEl.textContent = '未保存';
        clearTimeout(detailAutosaveTimer);
        detailAutosaveTimer = setTimeout(() => { saveNoteIfDirty(true); }, 1200);
      });
      noteBox.addEventListener('keydown', async e => {
        if (isTypingBlocked(e)) return;
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault();
          if (await saveNoteIfDirty(false)) S.sfx('star');
        }
      });
      noteBox.addEventListener('blur', () => saveNoteIfDirty(true));
      noteSection = [
        h('p', { class: 'label', style: 'margin-top:1.05rem' }, '笔记'),
        noteBox,
        h('div', { class: 'note-row' },
          h('span', { class: 'note-meta' }, charCountEl, saveStateEl),
          h('a', { href: studyHref, onclick: () => detailDlg.close() }, '在学习页打开 →'))
      ];
    }

    const prevSnap = detailHistory.length ? detailHistory[detailHistory.length - 1] : null;
    const backBtn = prevSnap ? h('button', {
      type: 'button',
      class: 'detail-back-btn',
      title: '返回上一查看词条（Alt+←）',
      onclick: () => popDetailHistory()
    }, icon('left', 'xs'), '返回 ', h('span', { lang: 'en' }, prevSnap.maskWord ? '上一词' : (prevSnap.word?.word || '上一词'))) : null;

    const closeBtn = h('button', { type: 'button', class: 'icon-btn d-close' + (img ? '' : ' plain'), 'aria-label': '关闭', onclick: () => detailDlg.close() }, icon('close'));
    const editMeaningBtn = h('button', { type: 'button', class: 'edit-inline', 'aria-label': '编辑中文释义', title: '编辑中文释义', onclick: () => openMeaningEditor(w, () => { detailMutated = true; renderDetail(); }, { maskWord: ctx.maskWord }) }, icon('edit'));
    const dSrs = h('div', { class: 'd-srs-bar' },
      h('span', { class: 'label', style: 'margin:0' }, '熟悉度标记'),
      h('div', { class: 'srs-group', role: 'group', 'aria-label': '标记熟悉度' },
        [['again', '不认识', '1'], ['vague', '模糊', '2'], ['good', '已掌握', '3'], ['easy', '熟词', '4']].map(([r, label, k]) => {
          const pressed = r === 'easy' ? isEasyMastered : (mState === r && !(r === 'good' && isEasyMastered));
          return h('button', { type: 'button', class: 'srs-chip', 'data-r': r, 'data-sfx': 'none', 'aria-pressed': String(Boolean(pressed)), title: label + '（' + k + '）', onclick: () => rateDetailWord(w, r) },
            h('span', { class: 's-dot', 'aria-hidden': 'true' }), label, h('kbd', null, k));
        }),
        mState ? h('button', { type: 'button', class: 'btn quiet', style: 'height:30px;padding:0 .5rem;font-size:.75rem', title: '清除熟悉度标记', onclick: () => { S.clearWordRating(w.id); detailMutated = true; S.sfx('tap'); toast('已清除熟悉度标记'); syncSidebar(); renderDetail(); } }, '清除') : null));

    const dPlayLbl = h('span', { class: 'lbl' }, '');
    const dPlayBtn = h('button', { type: 'button', class: 'btn primary', 'data-sfx': 'none', style: 'height:32px;padding:0 .85rem;margin-left:.3rem',
      onclick: () => { if (S.isPlaying) S.stopAudio(); else playWordCompat(w); } }, icon('play', 'sm'), dPlayLbl);
    const syncDetailPlay = on => {
      setIcon(dPlayBtn, on ? 'stop' : 'play');
      dPlayLbl.textContent = on ? '停止' : (S.opts.zh ? '中英试听' : '英文试听');
      dPlayBtn.querySelector('.eq')?.remove();
      if (on) dPlayBtn.append(eqBars());
      dPlayBtn.setAttribute('aria-pressed', String(on));
    };
    syncDetailPlay(S.isPlaying);
    detailUnsubPlay = S.onPlayState(syncDetailPlay);

    const dBlurCls = (ctx.maskWord ? ' blur-w' : '') + (ctx.maskMeaning ? ' blur-m' : '');
    const dBody = h('div', { class: 'd-body' + dBlurCls },
      h('div', { class: 'entry-meta' },
        h('span', { class: 'plate' }, 'Ch ' + pad2(S.chapterNo.get(w.chapter)) + ' · ' + S.chapterName.get(w.chapter)),
        (srsRec && srsRec.leech) ? h('span', { class: 'plate st-leech' }, icon('flame', 'xs'), `顽固 ×${srsRec.lapses}`) : null),
      h('div', { class: 'headword-row' }, h('h2', { class: 'headword', id: 'd-word', lang: 'en' }, w.word), altSpellingBadge(w), favButton(w, '', () => { detailMutated = true; }, { maskWord: ctx.maskWord })),
      h('div', { class: 'pron' }, ipaNodes(w), dPlayBtn),
      h('div', { class: 'meaning-row' }, meaningNode(w), editMeaningBtn),
      def ? h('p', { class: 'def', lang: 'en' }, renderMaskedText(def, w, maskMode)) : null,
      collocs.length ? h('div', { class: 'colloc-inline' },
        h('p', { class: 'label' }, '雅思高频搭配'),
        h('ul', { class: 'colloc-list' }, collocs.slice(0, 3).map(c => h('li', null, h('b', { lang: 'en' }, renderMaskedText(c.en, w, maskMode)), h('span', { class: 'zh' }, c.zh))))) : null,
      examples.length ? [
        h('hr', { class: 'rule' }),
        h('p', { class: 'label' }, '雅思语境例句'),
        ...examples.slice(0, 2).map((ex, ei) =>
          h('blockquote', { class: 'example', style: ei > 0 ? 'margin-top:.5rem' : null },
            h('p', { class: 'en', lang: 'en' }, renderMaskedText(ex.en, w, maskMode)),
            ex.zh ? h('p', { class: 'zh' }, ex.zh) : null))
      ] : null,
      renderRelationsStrip(w, ctx.maskWord),
      dSrs,
      noteSection);

    if (dBlurCls) {
      dBody.addEventListener('click', e => {
        if (e.target.closest('button, a, input, textarea')) return;
        const target = e.target.closest('.cloze-tok, .colloc-list .zh, .example .zh, .us-alt-badge, .headword, .pron, .meaning-row, .def, .note-card:not(.is-empty), .rel-strip');
        if (target) target.classList.toggle('is-peek');
      });
    }

    let heroEl;
    if (img) {
      const heroBg = h('div', { class: 'd-hero-bg' });
      setSafeBgImage(heroBg, img);
      const heroImg = h('img', {
        src: img,
        alt: ctx.maskWord ? '配图' : w.word + ' 配图',
        decoding: 'async',
        onclick: () => openLightbox(picture, { maskWord: ctx.maskWord, maskMeaning: ctx.maskMeaning }),
        style: 'cursor:zoom-in',
        onerror: () => {
          heroEl.replaceWith(h('div', { class: 'd-topbar' },
            h('div', { style: 'display:inline-flex;align-items:center;gap:.55rem;min-width:0' }, backBtn, h('p', { class: 'eyebrow', style: 'margin:0' }, S.chapterName.get(w.chapter))),
            h('button', { type: 'button', class: 'icon-btn d-close plain', 'aria-label': '关闭', onclick: () => detailDlg.close() }, icon('close'))));
        }
      });
      heroEl = h('div', { class: 'd-hero' }, heroBg, backBtn, heroImg, closeBtn);
    } else {
      heroEl = h('div', { class: 'd-topbar' },
        h('div', { style: 'display:inline-flex;align-items:center;gap:.55rem;min-width:0' }, backBtn, h('p', { class: 'eyebrow', style: 'margin:0' }, S.chapterName.get(w.chapter))),
        closeBtn);
    }

    const scroller = h('div', { class: 'd-scroll', tabindex: '-1', style: 'outline:none' }, heroEl, dBody);
    if (TA()?.bindSwipe) {
      unbindDetailSwipe = TA().bindSwipe(scroller, { onPrev: () => stepDetail(-1), onNext: () => stepDetail(1) });
    }

    detailDlg.replaceChildren(
      scroller,
      h('div', { class: 'd-foot' },
        h('button', { type: 'button', class: 'btn quiet', 'data-sfx': 'none', disabled: ctx.i === 0, onclick: () => stepDetail(-1) }, icon('left', 'sm'), '上一词'),
        h('span', { class: 'pos-btn num', style: 'pointer-events:none' }, h('b', null, String(ctx.i + 1)), ' / ' + total),
        h('button', { type: 'button', class: 'btn quiet', 'data-sfx': 'none', disabled: ctx.i >= total - 1, onclick: () => stepDetail(1) }, '下一词', icon('right', 'sm'))));
    scroller.scrollTop = 0;
    requestAnimationFrame(() => {
      // Preserve focus if the reader already started typing or chose a control.
      if (detailDlg.open && scroller.isConnected && !detailDlg.contains(document.activeElement)) {
        scroller.focus({ preventScroll: true });
      }
    });
  }

  function rateDetailWord(w, r) {
    const { state, goalReached, intervalLabel, canUndo } = callRateWord(w.id, r, { mode: 'detail' });
    detailMutated = true;
    S.sfx(goalReached ? 'celebrate' : (r === 'easy' ? 'good' : state));
    const msg = goalReached ? '今日学习目标已达成！' : r === 'again' ? '已标为不认识 · 10分钟后复习' : r === 'vague' ? '已标为模糊 · ' + intervalLabel : r === 'easy' ? '已标为熟词归档 · ' + intervalLabel : '已掌握 · ' + intervalLabel;
    showRatingToast(msg, canUndo);
    syncSidebar(); renderDetail();
  }
  async function stepDetail(d) {
    const next = ctx.i + d;
    if (next < 0 || next >= ctx.list.length) return;
    if (!(await saveNoteIfDirty(true))) return;
    S.stopAudio(); S.sfx('flip'); ctx.i = next; detailNoteUnlocked = false; renderDetail();
  }
  detailDlg.addEventListener('keydown', e => {
    if (isTypingBlocked(e) || isAnyInputTarget(e.target) || e.metaKey || e.ctrlKey || editorDlg.open) return;
    if (e.altKey) {
      if (e.key === 'ArrowLeft' && detailHistory.length) { e.preventDefault(); popDetailHistory(); }
      return;
    }
    const w = ctx.list[ctx.i];
    if (e.key === 'ArrowLeft') stepDetail(-1);
    else if (e.key === 'ArrowRight') stepDetail(1);
    else if (e.key === ' ' && w && !e.target.closest('button, a')) { e.preventDefault(); if (S.isPlaying) S.stopAudio(); else playWordCompat(w); }
    else if (!e.repeat && ['1', '2', '3', '4'].includes(e.key) && w) {
      e.preventDefault();
      rateDetailWord(w, e.key === '1' ? 'again' : e.key === '2' ? 'vague' : e.key === '3' ? 'good' : 'easy');
    }
  });
  detailDlg.addEventListener('click', e => { if (e.target === detailDlg) detailDlg.close(); });
  detailDlg.addEventListener('close', () => {
    clearTimeout(detailAutosaveTimer); detailAutosaveTimer = null;
    detailUnsubPlay?.(); detailUnsubPlay = null;
    unbindDetailSwipe?.(); unbindDetailSwipe = null;
    detailHistory = [];
    detailNoteUnlocked = false;
    S.stopAudio();
    saveNoteIfDirty(true).finally(() => {
      const mutated = detailMutated;
      detailMutated = false;
      lookupRender?.(mutated);
      onDetailClosed?.(mutated);
    });
    if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
    returnFocus = null;
  });

  // ================= MINE COCKPIT DASHBOARD =================
  function openBackupConfirm(parsed, onImported) {
    const { data, summary } = parsed;
    const resume = S.byId.get(data.pos?.id);
    const chapter = resume && resume.chapter === data.pos.chapter && S.chapterName.get(resume.chapter);
    const extra = chapter && window.CijianIllustrated?.supplementFor?.(resume, data.pos.pic);
    const guessing = data.pos?.mode === 'illustrated' && data.pos.guess === true;
    const mode = guessing ? '看图猜词' : extra || data.pos?.mode === 'illustrated' ? '图解' : '精读';
    const prefs = !!data.opts && typeof data.opts === 'object' && !Array.isArray(data.opts);
    let importing = false;
    let confirmBtn = null;
    editorDlg.replaceChildren(
      h('div', { class: 'dlg-head' },
        h('h2', { id: 'ed-title' }, '预览备份'),
        h('button', { type: 'button', class: 'icon-btn bare', 'aria-label': '关闭', onclick: () => { if (!importing) editorDlg.close(); } }, icon('close'))),
      h('div', { class: 'ed-body' },
        h('p', { style: 'margin:0;font-size:.88rem;color:var(--ink-2);line-height:1.6' },
          (summary.exportedAt ? `导出于 ${summary.exportedAt}。` : '') + '确认后将按更新时间合并学习记录、笔记和释义。'),
        chapter || prefs ? h('p', { class: 'backup-position' },
          chapter ? ['恢复到', mode, '「', chapter, '」', guessing ? null : h('b', { lang: 'en' }, extra?.w || resume.word), '。'] : null,
          prefs ? '学习偏好也会按这份备份恢复。' : null) : null,
        h('div', { class: 'stats', style: 'grid-template-columns:repeat(4,1fr)' },
          h('div', { class: 'stat' }, h('b', { class: 'num' }, String(summary.notes)), h('span', null, '笔记')),
          h('div', { class: 'stat' }, h('b', { class: 'num' }, String(summary.meanings)), h('span', null, '自编释义')),
          h('div', { class: 'stat' }, h('b', { class: 'num' }, String(summary.favorites)), h('span', null, '收藏')),
          h('div', { class: 'stat' }, h('b', { class: 'num' }, String(summary.mastery)), h('span', null, '掌握记录')))),
      h('div', { class: 'ed-foot' },
        h('span', { class: 'ed-hint' }, '建议导入前先导出一份当前备份'),
        h('div', { class: 'right' },
          h('button', { type: 'button', class: 'btn', onclick: () => { if (!importing) editorDlg.close(); } }, '取消'),
          (confirmBtn = h('button', { type: 'button', class: 'btn primary', 'data-sfx': 'none', onclick: async () => {
            if (importing) return;
            importing = true;
            confirmBtn.disabled = true;
            confirmBtn.textContent = '导入中…';
            try {
              await S.applyBackupData(data);
              editorDlg.close();
              syncThemeBtn();
              syncSidebar();
              syncStorageBanner();
              S.sfx('celebrate');
              toast('已合并备份');
              onImported?.();
            } catch (err) {
              importing = false;
              confirmBtn.disabled = false;
              confirmBtn.textContent = '确认导入';
              S.sfx('error');
              toast('导入失败：' + (err.message || '格式错误'));
            }
          } }, '确认导入')))));
    editorDlg.showModal();
  }

  routes.mine = (params = {}) => {
    activeChapterId = null;
    syncSidebar();
    const refreshMine = () => route(true);
    onDetailClosed = mutated => { if (mutated) refreshMine(); };
    onRatingUndone = () => refreshMine();
    onExternalSync = () => refreshMine();
    if (CK()?.renderMine) {
      CK().renderMine(view, {
        makeSidebarToggle,
        makeHomeBtn,
        openTheater,
        openBackupConfirm,
        openDetailWord: (w, list, idx) => openDetail(Array.isArray(list) && list.length ? list : [w], typeof idx === 'number' ? idx : 0),
        syncSidebar,
        syncSfxBtn,
        syncThemeBtn,
        toast,
        navigate: hash => { if (location.hash === hash) route(); else location.hash = hash; },
        refreshMine
      });
      if (params.settings) requestAnimationFrame(desktop.showSettings);
      return;
    }
    view.append(h('div', { class: 'page-pad' }, h('p', null, '正在读取学习数据…')));
  };

  // ================= TRUE HOLD-TO-PEEK (P KEY CAPTURE PHASE) =================
  // Handles Study card, Detail dialog & Theater stage; leaves #/lookup table cleanly to ui-touch-a11y.js!
  let peekKeyState = null;
  function syncPeekHoldPill(el) {
    const pill = el?.querySelector?.('.peek-hold-btn');
    if (pill) pill.setAttribute('aria-pressed', String(el.classList.contains('is-peek-all')));
  }
  function clearPeekKeyHold(forceRevert) {
    if (!peekKeyState) return;
    const { el, downAt, wasPeeked } = peekKeyState;
    peekKeyState = null;
    if (!el || !el.isConnected) return;
    const heldMs = performance.now() - downAt;
    if (forceRevert || heldMs >= 220) {
      el.classList.remove('is-peek-all');
    } else if (wasPeeked) {
      el.classList.remove('is-peek-all');
      S.sfx('tap');
    } else {
      el.classList.add('is-peek-all');
    }
    syncPeekHoldPill(el);
  }
  document.addEventListener('keydown', e => {
    if (isTypingBlocked(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (drawerActive() || (e.key !== 'p' && e.key !== 'P')) return;
    if (isAnyInputTarget(e.target)) return;
    if (editorDlg.open || spotlightDlg.open || lightboxDlg.open || shortcutsDlg.open) return;
    if (!detailDlg.open && !theaterDlg.open && view.dataset.mode === 'typing') return;

    let target = null;
    if (detailDlg.open) target = detailDlg.querySelector('.d-body.blur-w, .d-body.blur-m');
    else if (theaterDlg.open) target = theaterDlg.querySelector('.th-stage.th-blur-w, .th-stage.th-blur-m');
    else if (view.dataset.route === 'study') target = view.querySelector('.study-stage .card.blur-w, .study-stage .card.blur-m');
    if (!target) return;

    e.preventDefault();
    e.stopImmediatePropagation();
    if (theaterDlg.open) theaterResetIdleFn?.();
    if (e.repeat || peekKeyState) return;
    const wasPeeked = target.classList.contains('is-peek-all');
    peekKeyState = { el: target, downAt: performance.now(), wasPeeked };
    if (!wasPeeked) {
      target.classList.add('is-peek-all');
      syncPeekHoldPill(target);
      S.sfx('tap');
    }
  }, { capture: true });
  document.addEventListener('keyup', e => {
    if ((e.key === 'p' || e.key === 'P') && peekKeyState) clearPeekKeyHold(false);
  }, { capture: true });
  window.addEventListener('blur', () => clearPeekKeyHold(true));

  // ================= GLOBAL SHORTCUTS, SFX & THEME (ACCESSIBLE FOCUS PRESERVATION) =================
  // Gentle pointer-only focus transfer inside study toolbar/footer so Space triggers card audio without destroying keyboard Tab navigation
  document.addEventListener('click', e => {
    if (e.detail <= 0) return; // Keyboard Enter/Space click (e.detail === 0) ALWAYS keeps focus!
    const el = e.target.closest?.('.card-footer button, .plate-col .foot-left button');
    if (!el || el.disabled || el.closest('dialog')) return;
    queueMicrotask(() => { if (document.activeElement === el) view.focus({ preventScroll: true }); });
  }, { capture: true, passive: true });

  document.addEventListener('click', e => {
    const el = e.target.closest?.('button, a, [role="button"], .sp-item');
    if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return;
    if (el.closest('[data-sfx="none"]')) return;
    S.sfx('tap');
  }, { passive: true });

  document.addEventListener('keydown', e => {
    if (isTypingBlocked(e)) return;
    if (drawerActive()) return;
    const anyBlockingDlg = detailDlg.open || editorDlg.open || theaterDlg.open || lightboxDlg.open || shortcutsDlg.open;
    const lowerKey = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && lowerKey === 'k') {
      if (anyBlockingDlg) return;
      e.preventDefault(); S.sfx('tap');
      if (spotlightDlg.open) spotlightDlg.close();
      else openSpotlight();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && lowerKey === 'z') {
      if (isAnyInputTarget(e.target) || editorDlg.open || spotlightDlg.open || shortcutsDlg.open) return;
      if (typeof S.canUndoRating === 'function' && S.canUndoRating()) {
        e.preventDefault();
        performUndoRating();
      }
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey || anyBlockingDlg || spotlightDlg.open) return;
    if (isAnyInputTarget(e.target) || view.dataset.mode === 'typing') return;
    if (e.key === '?') {
      e.preventDefault(); S.sfx('tap'); openShortcuts();
    } else if (e.key === '[' && !shellEl.classList.contains('reading-focus')) {
      e.preventDefault(); S.opts.sidebar = S.opts.sidebar === false; S.saveOpts(); syncShellSidebar(); S.sfx(S.opts.sidebar ? 'toggleOn' : 'toggleOff');
    } else if (e.key === '/') {
      e.preventDefault(); S.sfx('tap');
      if (onLookupSlash) onLookupSlash();
      else openSpotlight();
    }
  });

  const sfxBtn = document.getElementById('sfx-toggle');
  function syncSfxBtn() {
    const on = S.opts.sfx !== false;
    const styleName = S.SFX_STYLES.find(s => s.id === (S.opts.sfxStyle || 'topre'))?.name || '静电容';
    document.querySelectorAll('[data-sfx-switch]').forEach(el => { el.checked = on; });
    if (!sfxBtn) return;
    sfxBtn.setAttribute('aria-pressed', String(on));
    sfxBtn.setAttribute('aria-label', on ? '关闭点击与按键音效' : '开启点击与按键音效');
    sfxBtn.title = on ? `点击与按键音效：已开启（${styleName}）` : '点击与按键音效：已静音';
  }
  syncSfxBtn();
  sfxBtn?.addEventListener('click', () => {
    S.opts.sfx = S.opts.sfx === false;
    S.saveOpts();
    syncSfxBtn();
    if (S.opts.sfx) S.sfx('toggleOn', true);
    toast(S.opts.sfx ? '已开启点击与按键音效' : '点击音效已静音');
  });

  const themeBtn = document.getElementById('theme');
  function syncThemeBtn() {
    const dark = document.documentElement.dataset.theme === 'dark';
    const wide = window.matchMedia('(min-width: 961px)').matches;
    const themeColor = wide ? (dark ? '#0e1726' : '#dcecff') : (dark ? '#101714' : '#f6f5f0');
    document.documentElement.style.background = dark ? themeColor : '';
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', themeColor);
    document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')?.setAttribute('content', dark ? 'black-translucent' : 'default');
    themeBtn.setAttribute('aria-pressed', String(dark));
    themeBtn.setAttribute('aria-label', dark ? '切换日间模式' : '切换夜间模式');
    themeBtn.title = dark ? '切换日间模式' : '切换夜间模式';
  }
  syncThemeBtn();
  window.matchMedia('(min-width: 961px)').addEventListener('change', syncThemeBtn);
  function toggleTheme() {
    const root = document.documentElement;
    const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
    S.sfx(next === 'dark' ? 'toggleOff' : 'toggleOn');
    root.classList.add('theme-switching');
    root.dataset.theme = next;
    try { localStorage.setItem('cijian.theme.v1', next); } catch (_) {}
    syncThemeBtn();
    void root.offsetWidth;
    requestAnimationFrame(() => root.classList.remove('theme-switching'));
  }
  themeBtn.addEventListener('click', toggleTheme);
  window.addEventListener('hashchange', () => route());

  let pendingExternalSync = false;
  const handleExternalSync = info => {
    if (info?.key === 'cijian.theme.v1') {
      try {
        document.documentElement.dataset.theme = localStorage.getItem(info.key) === 'dark' ? 'dark' : 'light';
      } catch (_) { return; }
      syncThemeBtn();
      return;
    }
    // Rebuilding a dialog or re-routing the data page destroys focused inputs.
    // Apply the newest stored state once the last dialog has closed.
    if (document.querySelector('dialog[open]')) {
      pendingExternalSync = true;
      return;
    }
    pendingExternalSync = false;
    syncShellSidebar();
    syncSfxBtn();
    syncThemeBtn();
    syncSidebar();
    syncStorageBanner();
    onExternalSync?.();
  };
  document.addEventListener('close', () => {
    if (pendingExternalSync) queueMicrotask(() => handleExternalSync());
  }, true);
  if (typeof S.onSync === 'function') S.onSync(handleExternalSync);
  else window.addEventListener('storage', handleExternalSync);
  S.onStorageError?.(err => syncStorageBanner(err));
  syncStorageBanner();

  syncShellSidebar();
  S.loadData().then(() => {
    E()?.init?.(S);
    SP()?.init?.({
      spotlightDlg,
      openDetailWord: (w, list, idx) => openDetail(Array.isArray(list) && list.length ? list : [w], typeof idx === 'number' ? idx : 0),
      openTheater,
      openShortcuts,
      toggleTheme,
      toggleSfx: () => sfxBtn?.click(),
      navigate: hash => { if (location.hash === hash) route(); else location.hash = hash; }
    });
    TA()?.init?.({
      shellEl,
      openSpotlight: () => openSpotlight(),
      navigate: hash => { if (location.hash === hash) route(); else location.hash = hash; }
    });
    desktop = window.CijianDesktop.create({ h, icon, makeSidebarToggle, themeBtn, sfxBtn, view });
    syncSidebar();
    syncStorageBanner();
    route();
    window.dispatchEvent(new Event('cijian:ready'));
  }).catch(err => {
    const bootEl = document.getElementById('boot');
    const extra = h('a', { href: '../vocabulary.html', class: 'btn quiet' }, '先看词表');
    bootEl?.replaceWith(h('div', { class: 'boot', style: 'flex-wrap:wrap;max-width:40rem;margin:0 auto;padding:7rem 1.5rem;text-align:center' },
      location.protocol === 'file:' ? (err.message || '请完整解压离线包后再试') : '暂时无法打开词库，请检查网络后重试。',
      h('button', { type: 'button', class: 'btn primary', onclick: () => location.reload() }, '重新加载'), extra));
  });
})();
