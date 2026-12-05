(() => {
  'use strict';

  const S = window.CijianStore;
  const view = document.getElementById('view');
  const shellEl = document.querySelector('.shell');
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

  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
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
  function setIcon(btn, name) { btn.querySelector('use')?.setAttribute('href', '#i-' + name); }
  function eqBars() { return h('span', { class: 'eq', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')); }

  let toastTimer;
  function toast(message) {
    toastEl.textContent = message;
    toastEl.hidden = false;
    try {
      if (typeof toastEl.showPopover === 'function') {
        if (toastEl.matches(':popover-open')) toastEl.hidePopover();
        toastEl.showPopover();
      }
    } catch (_) {}
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      try { if (typeof toastEl.hidePopover === 'function' && toastEl.matches(':popover-open')) toastEl.hidePopover(); } catch (_) {}
      toastEl.hidden = true;
    }, 2500);
  }
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const pad2 = S.pad2;
  const pad3 = n => String(n).padStart(3, '0');
  const fmt = n => n.toLocaleString('en-US');

  async function copyText(str, label = '已复制', hideValue = false) {
    try { await navigator.clipboard.writeText(str); S.sfx('star'); toast(hideValue ? label : label + '：' + str); }
    catch (_) { S.sfx('error'); toast('复制失败，请手动选中复制'); }
  }

  function highlight(text, q) {
    if (!q) return text;
    const i = text.toLowerCase().indexOf(q);
    if (i < 0) return text;
    return [text.slice(0, i), h('mark', null, text.slice(i, i + q.length)), text.slice(i + q.length)];
  }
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
  function blankWord(text, word) {
    if (!text || !word) return text;
    const w = word.trim();
    const wl = w.toLowerCase();
    const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const parts = [esc(w) + "[a-zA-Z']*"];
    if (!wl.includes(' ') && !wl.includes('-') && wl.length >= 3) {
      if (BLANK_IRREG[wl]) {
        for (const alt of BLANK_IRREG[wl]) parts.push(esc(alt) + "[a-zA-Z']*");
      }
      if (wl.length >= 4 && /[^aeiou]y$/i.test(wl)) {
        parts.push(esc(wl.slice(0, -1)) + 'i(?:es|ed|er|ers|est|ly|ng|fication|fications)?');
      }
      if (wl.length >= 4 && wl.endsWith('e') && !/(?:ee|oe|ye)$/i.test(wl)) {
        parts.push(esc(wl.slice(0, -1)) + '(?:ing|ed|es|er|ers|or|ors|al|ally|ic|ical|ion|ions|ation|ations|ive|ively|able|ible|ance|ence|ant|ent|ist|ism|ise|ize|ised|ized|ising|izing)');
      }
      if (wl.length >= 4 && wl.endsWith('ce')) {
        parts.push(esc(wl.slice(0, -2)) + 'ci(?:al|ally)');
      }
      if (wl.length >= 4 && wl.endsWith('f')) parts.push(esc(wl.slice(0, -1)) + 'ves');
      if (wl.length >= 4 && wl.endsWith('fe')) parts.push(esc(wl.slice(0, -2)) + 'ves');
      if (wl.length >= 5 && wl.endsWith('man')) parts.push(esc(wl.slice(0, -3)) + 'men');
      if (wl.length >= 5 && wl.endsWith('o')) parts.push(esc(wl.slice(0, -1)) + 'ic[a-zA-Z]*');
    }
    return text.replace(new RegExp('\\b(?:' + parts.join('|') + ')\\b', 'ig'), '_____');
  }
  function fmtRate(r) { const n = Number(r || 1); return (Number.isInteger(n) ? n.toFixed(1) : String(n)) + '×'; }
  function inlineJump(triggerEl, curNum, total, onGo) {
    const input = h('input', { type: 'number', class: 'pos-jump-input num', min: '1', max: String(total), value: String(curNum), 'aria-label': `输入 1 到 ${total} 之间的序号` });
    const form = h('form', { class: 'pos-jump-form', onsubmit: e => {
      e.preventDefault();
      const n = parseInt(input.value, 10);
      if (Number.isFinite(n) && n >= 1 && n <= total) { done = true; form.replaceWith(triggerEl); onGo(n); }
      else { S.sfx('error'); input.select(); }
    } }, input, h('span', { class: 'num' }, '/ ' + total));
    let done = false;
    const cancel = () => { if (done) return; done = true; form.replaceWith(triggerEl); };
    input.addEventListener('keydown', e => {
      e.stopPropagation();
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
      toast(now ? (maskWord ? '已收藏当前词' : '已收藏 ' + w.word) : '已取消收藏');
      onToggle?.(now);
    });
    return btn;
  }

  function speakerButton(w, label, btnOpts = {}) {
    const maskWord = Boolean(btnOpts?.maskWord);
    return h('button', { type: 'button', class: 'icon-btn bare', 'data-sfx': 'none', 'aria-label': label || (maskWord ? '播放当前词发音' : '播放 ' + w.word + ' 的发音'), title: '只听英文发音',
      onclick: e => { e.stopPropagation(); S.playWord(w, false); } }, icon('speaker'));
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

  // ================= SIDEBAR SYNC =================
  let activeChapterId = null;
  let onSidebarChapterPick = null;

  function syncShellSidebar() {
    const open = S.opts.sidebar !== false;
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

  function syncSidebar() {
    navTotal.textContent = fmt(S.words.length);
    sideChCount.textContent = S.chapters.length + ' 章';

    const due = S.dueWords().length;
    navDue.textContent = due ? String(due) : '';
    navDue.classList.toggle('due', due > 0);
    if (navHard) {
      const hard = S.hardWords().length;
      navHard.textContent = hard ? String(hard) : '';
    }
    if (navFav) {
      const fav = S.favSet().size;
      navFav.textContent = fav ? String(fav) : '';
    }

    const today = S.todayCount(), goal = S.opts.dailyGoal || 30, streak = S.streakDays();
    sideGoal.replaceChildren(...[
      progressRing(Math.min(100, today / goal * 100), 32),
      h('div', { class: 'side-goal-copy' },
        h('b', { class: 'num' }, '今日 ' + today + ' / ' + goal + ' 词'),
        h('small', null, today >= goal ? '今日目标已达成' : '再学 ' + (goal - today) + ' 词达标')),
      streak ? h('span', { class: 'streak-tag num' }, streak + ' 天') : null
    ].filter(Boolean));

    const p = S.progress();
    sideChapters.replaceChildren(...S.chapters.map((c, i) => {
      const total = S.byChapter.get(c.id).length, seen = S.seenCount(p, c.id);
      return h('button', {
        type: 'button', class: 'sch-item', 'aria-current': c.id === activeChapterId ? 'true' : null,
        onclick: () => {
          if (onSidebarChapterPick) onSidebarChapterPick(c.id);
          else location.hash = '#/study?c=' + encodeURIComponent(c.id);
        }
      },
        h('span', { class: 'no num' }, pad2(i + 1)),
        h('span', { class: 'nm' }, c.name),
        h('span', { class: 'ct num' }, seen ? seen + '/' + total : String(total)),
        h('span', { class: 'bar', 'aria-hidden': 'true' }, h('span', { 'data-zero': seen === 0 ? 'true' : null, style: 'width:' + (seen / total * 100).toFixed(1) + '%' })));
    }));
    sideChapters.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }

  // ================= GLOBAL SPOTLIGHT (Ctrl+K) =================
  function openSpotlight() {
    if (spotlightDlg.open) return;
    document.getElementById('open-spotlight')?.blur();
    let q = '', activeIdx = 0, items = [], totalWordHits = 0;
    const input = h('input', { type: 'text', placeholder: '搜英文、中文释义、搭配、笔记、章节或命令…', 'aria-label': '全局搜索', autocomplete: 'off', spellcheck: 'false' });
    const clearBtn = h('button', { type: 'button', class: 'sp-clear', hidden: true, 'aria-label': '清空搜索词', title: '清空', onclick: () => { q = input.value = ''; clearBtn.hidden = true; compute(); input.focus(); } }, icon('close', 'xs'));
    const escBtn = h('button', { type: 'button', class: 'sp-esc', 'aria-label': '关闭搜索（Esc）', title: '关闭（Esc）', onclick: () => spotlightDlg.close() }, h('kbd', null, 'Esc'));
    const listEl = h('ul', { class: 'sp-list', role: 'listbox' });
    const footCount = h('span', { class: 'num' }, '全书 ' + fmt(S.words.length) + ' 词');

    const quickCommands = [
      { id: 'home', name: '回到词卡学习', sub: '回到当前学习词卡主页', keys: 'home study 首页 词卡 返回 主页', ic: 'book', run: () => { if (location.hash === '#/study') route(); else location.hash = '#/study'; } },
      { id: 'theme', name: '切换日间 / 夜间模式', sub: '外观主题', keys: 'theme 暗黑 夜间 日间 主题', ic: 'moon', run: () => document.getElementById('theme')?.click() },
      { id: 'theater', name: '进入沉浸连播剧场', sub: '全屏自动听读', keys: 'theater 剧场 连播 沉浸 f', ic: 'cinema', run: () => {
        const hashQ = location.hash.includes('?') ? new URLSearchParams(location.hash.split('?')[1]) : null;
        const activeDeck = location.hash.startsWith('#/study') ? (hashQ?.get('deck') || '') : '';
        const sv = S.ls.get(S.POS_KEY, null);
        openTheater(sv?.chapter || S.chapters[0].id, sv?.id, activeDeck);
      } },
      { id: 'due', name: '开始今日到期复习', sub: 'SRS 间隔复习队列', keys: 'due 复习 今日 到期', ic: 'spark', run: () => { location.hash = '#/study?deck=due'; } },
      { id: 'fav', name: '刷我的收藏词汇', sub: '星标收藏队列', keys: 'fav star 收藏 星标', ic: 'star', run: () => { location.hash = '#/study?deck=fav'; } },
      { id: 'typing', name: '进入拼写听写模式', sub: '键盘盲打训练', keys: 'typing 拼写 听写 打字', ic: 'keyboard', run: () => { const sv = S.ls.get(S.POS_KEY, null); location.hash = '#/study?mode=typing' + (sv?.chapter ? '&c=' + encodeURIComponent(sv.chapter) : ''); } },
      { id: 'help', name: '查看全站快捷键指南', sub: '键位总览', keys: 'help 快捷键 帮助 ?', ic: 'help', run: () => openShortcuts() }
    ];

    function matchSnippet(w, s) {
      if (!s) return '';
      const pm = S.plainMeaning(w).toLowerCase();
      if (w.word.toLowerCase().includes(s) || pm.includes(s)) return '';
      const ex = S.plainExtras(w);
      if (ex.toLowerCase().includes(s)) return '扩展义项：' + ex;
      const n = S.noteOf(w).trim();
      if (n.toLowerCase().includes(s)) return '笔记：' + n.replace(/\n+/g, ' ');
      const def = S.definitionEn(w);
      if (def.toLowerCase().includes(s)) return def;
      const col = S.collocationsOf(w).find(c => (c.en + ' ' + c.zh).toLowerCase().includes(s));
      if (col) return '搭配：' + col.en + (col.zh ? ' · ' + col.zh : '');
      return '';
    }

    function compute() {
      const s = q.trim().toLowerCase();
      clearBtn.hidden = !q;
      if (!s) {
        totalWordHits = 0;
        footCount.textContent = '全书 ' + fmt(S.words.length) + ' 词';
        const recent = S.hardWords().slice(0, 4);
        const picks = recent.length ? recent : S.words.slice(0, 4);
        items = [
          { kind: 'sec', label: recent.length ? '近期待巩固生词' : '推荐词条' },
          ...picks.map(w => ({ kind: 'word', w })),
          { kind: 'sec', label: '快捷操作' },
          ...quickCommands.slice(0, 4).map(cmd => ({ kind: 'cmd', cmd }))
        ];
      } else {
        const cmdHits = quickCommands.filter(c => c.name.includes(s) || c.keys.includes(s)).slice(0, 2).map(cmd => ({ kind: 'cmd', cmd }));
        const chNumMatch = s.match(/^(?:第\s*|ch\s*)?0?(\d{1,2})\s*章?$/i);
        const targetChNo = chNumMatch ? Number(chNumMatch[1]) : 0;
        const chHits = S.chapters
          .filter(c => {
            const no = S.chapterNo.get(c.id);
            return (targetChNo && no === targetChNo)
              || c.name.includes(s)
              || S.chapterEn.get(c.id).toLowerCase().includes(s)
              || String(no).padStart(2, '0') === s;
          })
          .slice(0, 3)
          .map(c => ({ kind: 'chapter', c }));
        const wHits = S.words.filter(w => S.haystack(w).includes(s));
        totalWordHits = wHits.length;
        footCount.textContent = totalWordHits > 14 ? `命中 ${fmt(totalWordHits)} 词 · 显示前 14 条` : totalWordHits ? `命中 ${fmt(totalWordHits)} 词` : '无匹配词条';
        const rank = w => {
          const x = w.word.toLowerCase();
          if (x === s) return 0;
          if (x.startsWith(s)) return 1;
          if (x.includes(s)) return 2;
          if (S.plainMeaning(w).toLowerCase().includes(s)) return 3;
          return 4;
        };
        wHits.sort((a, b) => rank(a) - rank(b));
        items = [...chHits, ...wHits.slice(0, 14).map(w => ({ kind: 'word', w })), ...cmdHits];
      }
      activeIdx = items.findIndex(it => it.kind !== 'sec');
      renderList();
    }

    function pick(item) {
      if (!item || item.kind === 'sec') return;
      spotlightDlg.close();
      view.focus({ preventScroll: true });
      if (item.kind === 'cmd') { item.cmd.run(); return; }
      const target = item.kind === 'chapter' ? '#/study?c=' + encodeURIComponent(item.c.id) : '#/study?w=' + encodeURIComponent(item.w.id);
      if (location.hash === target) route(); else location.hash = target;
    }

    function stepActive(delta) {
      if (!items.length) return;
      let next = activeIdx;
      for (let tries = 0; tries < items.length; tries++) {
        next = Math.min(items.length - 1, Math.max(0, next + delta));
        if (items[next]?.kind !== 'sec') { activeIdx = next; syncActive(); return; }
        if (next === 0 || next === items.length - 1) return;
      }
    }

    function renderList() {
      const s = q.trim().toLowerCase();
      if (!items.length) {
        listEl.replaceChildren(h('li', { style: 'padding:2rem;text-align:center;color:var(--faint)' }, '没有找到匹配的单词、释义或章节'));
        return;
      }
      listEl.replaceChildren(...items.map((it, idx) => {
        if (it.kind === 'sec') return h('li', { class: 'sp-sec', 'aria-hidden': 'true' }, it.label);
        if (it.kind === 'cmd') {
          const c = it.cmd;
          return h('li', { class: 'sp-item' + (idx === activeIdx ? ' active' : ''), role: 'option', onclick: () => pick(it), onmouseenter: () => { activeIdx = idx; syncActive(); } },
            h('span', { class: 'sp-cmd-ico' }, icon(c.ic, 'sm')),
            h('div', { class: 'sp-copy' }, h('b', { style: 'font-family:var(--sans);font-size:.88rem' }, c.name), h('p', { class: 'sp-hit-sub' }, c.sub)),
            h('span', { class: 'sp-tag' }, '命令'));
        }
        if (it.kind === 'chapter') {
          const c = it.c;
          return h('li', { class: 'sp-item' + (idx === activeIdx ? ' active' : ''), role: 'option', onclick: () => pick(it), onmouseenter: () => { activeIdx = idx; syncActive(); } },
            h('span', { class: 'crumb-no num' }, 'Ch ' + pad2(S.chapterNo.get(c.id))),
            h('div', { class: 'sp-copy' }, h('b', null, c.name), h('small', null, S.chapterEn.get(c.id))),
            h('span', { class: 'sp-tag num' }, S.byChapter.get(c.id).length + ' 词'));
        }
        const w = it.w, img = S.mediaUrl(w.imageUrl), snip = matchSnippet(w, s);
        return h('li', { class: 'sp-item' + (idx === activeIdx ? ' active' : ''), role: 'option', onclick: () => pick(it), onmouseenter: () => { activeIdx = idx; syncActive(); } },
          img ? h('img', { class: 'sp-thumb', src: img, alt: '', decoding: 'async' }) : null,
          h('div', { class: 'sp-copy' },
            h('div', null, h('b', { lang: 'en' }, highlight(w.word, s)), h('small', { lang: 'en' }, w.ipa || '')),
            h('p', null, highlight(S.plainMeaning(w), s)),
            snip ? h('p', { class: 'sp-hit-sub' }, highlight(snip, s)) : null),
          speakerButton(w),
          h('span', { class: 'sp-tag' }, S.chapterName.get(w.chapter)));
      }));
    }

    function syncActive() {
      [...listEl.children].forEach((li, i) => li.classList.toggle('active', i === activeIdx));
      listEl.children[activeIdx]?.scrollIntoView({ block: 'nearest' });
    }

    input.addEventListener('input', () => { q = input.value; compute(); });
    input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); stepActive(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); stepActive(-1); }
      else if (e.key === 'Tab') {
        const it = items[activeIdx];
        if (it?.kind === 'word') { e.preventDefault(); S.playWord(it.w, false); }
      }
      else if (e.key === 'Escape') { e.preventDefault(); spotlightDlg.close(); }
      else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); pick(items[activeIdx]); }
    });

    spotlightDlg.replaceChildren(
      h('div', { class: 'sp-head' }, icon('search'), input, clearBtn, escBtn),
      listEl,
      h('div', { class: 'sp-foot' }, h('span', null, '↑ ↓ 选择 · Tab 试听 · Enter 直达'), footCount));
    compute();
    spotlightDlg.showModal();
    input.focus();
  }
  spotlightDlg.addEventListener('click', e => { if (e.target === spotlightDlg) spotlightDlg.close(); });
  document.getElementById('open-spotlight').addEventListener('click', e => { e.currentTarget.blur(); openSpotlight(); });

  // ================= ARTWORK LIGHTBOX =================
  let lbWord = null;
  function openLightbox(w, opts = {}) {
    const img = S.mediaUrl(w.imageUrl);
    if (!img) return;
    lbWord = w;
    const { pureImage = false, maskWord = false, maskMeaning = false } = opts;
    const col = S.collocationsOf(w)[0];
    const cap = pureImage
      ? h('div', { class: 'lb-cap lb-cap-pure' },
          h('span', { class: 'lb-pure-tip' }, '答题预览模式 · 已隐藏词条答案'),
          h('div', { class: 'lb-cap-head' },
            h('button', { type: 'button', class: 'lb-spk', 'data-sfx': 'none', 'aria-label': '试听发音（Space）', title: '试听发音（Space）', onclick: () => S.playWord(w, false) }, icon('speaker', 'xs')),
            h('span', { class: 'lb-esc', style: 'margin-top:0' }, 'Space 听发音 · Esc 关闭')))
      : h('div', { class: 'lb-cap' },
          h('div', { class: 'lb-cap-main' },
            h('div', { class: 'lb-cap-head' },
              h('h3', { lang: 'en' }, maskWord ? '••••••' : w.word),
              !maskWord ? ipaNodes(w, 'ipa', 'th-uk-ipa') : null,
              h('button', { type: 'button', class: 'lb-spk', 'data-sfx': 'none', 'aria-label': '试听发音（Space）', title: '试听发音（Space）', onclick: () => S.playWord(w, false) }, icon('speaker', 'xs'))),
            h('p', null, maskMeaning ? '中文释义已隐藏' : S.plainMeaning(w)),
            !maskWord && S.definitionEn(w) ? h('p', { class: 'def', lang: 'en' }, S.definitionEn(w)) : null),
          h('div', { class: 'lb-cap-side' },
            col ? [h('b', { class: 'lb-cap-col', lang: 'en' }, maskWord ? blankWord(col.en, w.word) : col.en), !maskMeaning && col.zh ? h('p', { class: 'lb-cap-colzh' }, col.zh) : null] : null,
            h('div', { class: 'lb-esc' }, 'Space 试听 · Esc 关闭')));
    lightboxDlg.replaceChildren(
      h('div', { class: 'lb-wrap' },
        h('img', { src: img, alt: pureImage || maskWord ? '配图预览' : w.word + ' 高清配图' }),
        h('button', { type: 'button', class: 'icon-btn lb-close', 'aria-label': '关闭大图', onclick: () => lightboxDlg.close() }, icon('close')),
        cap));
    lightboxDlg.showModal();
  }
  lightboxDlg.addEventListener('click', e => { if (e.target === lightboxDlg) lightboxDlg.close(); });
  lightboxDlg.addEventListener('keydown', e => { if (e.key === ' ' && lbWord) { e.preventDefault(); S.playWord(lbWord, false); } });
  lightboxDlg.addEventListener('close', () => {
    lbWord = null;
    // Prevent focus staying on <figure class="art"> where Space/Enter would immediately re-open the lightbox
    requestAnimationFrame(() => {
      if (document.activeElement?.closest?.('.art')) {
        document.activeElement.blur();
        view.focus({ preventScroll: true });
      }
    });
  });

  // ================= EDITORS (MEANING & NOTE) =================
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
    return btn;
  }

  function openMeaningEditor(w, onSaved, edOpts = {}) {
    const maskWord = Boolean(edOpts?.maskWord);
    const current = S.meaningGroups(w);
    const rows = current.length ? current.map(g => ({ pos: g.pos || '', text: g.text || '' })) : [{ pos: '', text: '' }];
    const listEl = h('div', { style: 'display:grid;gap:.5rem' });
    let activePosInput = null;

    const doSave = async () => {
      try { await S.saveMeanings(w, rows); editorDlg.close(); S.sfx('star'); toast('释义已保存'); onSaved?.(); }
      catch (e) { S.sfx('error'); toast(e.message || '保存失败'); }
    };

    function renderRows() {
      const single = rows.length <= 1;
      listEl.replaceChildren(...rows.map((r, i) => {
        const posIn = h('input', { class: 'ed-input', type: 'text', value: r.pos, placeholder: '词性 n.', maxlength: '40', 'aria-label': '词性',
          onfocus: () => { activePosInput = { input: posIn, row: r }; },
          oninput: e => { r.pos = e.target.value; } });
        const txtIn = h('input', { class: 'ed-input', type: 'text', value: r.text, placeholder: '中文释义（分号分隔）', maxlength: '1000', 'aria-label': '中文释义',
          oninput: e => { r.text = e.target.value; },
          onkeydown: e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); doSave(); } } });
        if (i === 0 && !activePosInput) activePosInput = { input: posIn, row: r };
        const del = single ? null : h('button', { type: 'button', class: 'icon-btn bare', style: 'width:32px;height:32px', 'aria-label': '删除此行', onclick: () => { rows.splice(i, 1); activePosInput = null; renderRows(); } }, icon('close', 'sm'));
        return h('div', { class: 'ed-row' + (single ? ' single' : '') }, posIn, txtIn, del);
      }));
    }
    renderRows();

    const posChips = h('div', { class: 'pos-chips' },
      h('span', null, '常用词性'),
      ['n.', 'v.', 'adj.', 'adv.', 'prep.', 'conj.'].map(p =>
        h('button', { type: 'button', class: 'pos-chip', onclick: () => {
          const target = activePosInput || { input: listEl.querySelector('.ed-row input'), row: rows[0] };
          if (target?.input && target.row) { target.row.pos = p; target.input.value = p; target.input.nextElementSibling?.focus(); }
        } }, p)));

    const resetBtn = twoStepDangerBtn('恢复默认', '再点确认恢复', async () => {
      try { await S.resetMeanings(w); editorDlg.close(); S.sfx('tap'); toast('已恢复默认释义'); onSaved?.(); }
      catch (e) { S.sfx('error'); toast(e.message || '恢复失败'); }
    });

    editorDlg.replaceChildren(
      h('div', { class: 'dlg-head' },
        h('div', null, h('p', { class: 'eyebrow' }, maskWord ? '当前词条（已遮挡英文）' : w.word), h('h2', { id: 'ed-title' }, '编辑中文释义')),
        h('button', { type: 'button', class: 'icon-btn bare', 'aria-label': '关闭', onclick: () => editorDlg.close() }, icon('close'))),
      h('div', { class: 'ed-body' },
        listEl,
        posChips,
        h('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:.5rem;flex-wrap:wrap' },
          h('button', { type: 'button', class: 'btn quiet', onclick: () => { if (rows.length < 8) { rows.push({ pos: '', text: '' }); renderRows(); } } }, '+ 添加一条词性'),
          h('p', { class: 'ed-hint' }, `按 ${MOD}+↵ 快速保存 · Esc 取消`))),
      h('div', { class: 'ed-foot' },
        resetBtn,
        h('div', { class: 'right' },
          h('button', { type: 'button', class: 'btn', onclick: () => editorDlg.close() }, '取消'),
          h('button', { type: 'button', class: 'btn primary', 'data-sfx': 'none', title: `保存（${MOD}+Enter）`, onclick: doSave }, '保存'))));
    editorDlg.showModal();
    editorDlg.querySelector('.ed-row input:nth-child(2)')?.focus();
  }

  function openNoteEditor(w, onSaved, edOpts = {}) {
    const maskWord = Boolean(edOpts?.maskWord);
    const doSave = async () => {
      try { await S.saveNote(w, box.value); editorDlg.close(); S.sfx('star'); toast('笔记已保存'); onSaved?.(); }
      catch (e) { S.sfx('error'); toast(e.message || '保存失败'); }
    };
    const box = h('textarea', { class: 'note-box', 'aria-label': '我的笔记', maxlength: '5000', placeholder: `写下联想、搭配、例句或易错点…（${MOD}+Enter 快捷保存）`,
      onkeydown: e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); doSave(); } } });
    box.value = S.noteOf(w);
    const clearBtn = twoStepDangerBtn('清空', '再点确认清空', async () => {
      try { await S.saveNote(w, ''); editorDlg.close(); S.sfx('tap'); toast('已清空笔记'); onSaved?.(); }
      catch (e) { S.sfx('error'); toast(e.message || '清空失败'); }
    });
    editorDlg.replaceChildren(
      h('div', { class: 'dlg-head' },
        h('div', null, h('p', { class: 'eyebrow' }, maskWord ? '当前词条（已遮挡英文）' : w.word), h('h2', { id: 'ed-title' }, '编辑笔记')),
        h('button', { type: 'button', class: 'icon-btn bare', 'aria-label': '关闭', onclick: () => editorDlg.close() }, icon('close'))),
      h('div', { class: 'ed-body' }, box, h('p', { class: 'ed-hint' }, `按 ${MOD}+↵ 快速保存 · Esc 取消`)),
      h('div', { class: 'ed-foot' },
        clearBtn,
        h('div', { class: 'right' },
          h('button', { type: 'button', class: 'btn', onclick: () => editorDlg.close() }, '取消'),
          h('button', { type: 'button', class: 'btn primary', 'data-sfx': 'none', title: `保存（${MOD}+Enter）`, onclick: doSave }, '保存'))));
    editorDlg.showModal();
    box.focus();
  }
  editorDlg.addEventListener('click', e => { if (e.target === editorDlg) editorDlg.close(); });

  // ================= SHORTCUTS CHEATSHEET (?) =================
  function openShortcuts() {
    if (shortcutsDlg.open) { shortcutsDlg.close(); return; }
    const groups = [
      ['全局导航', [
        ['全局搜索 / 命令', [MOD, 'K']],
        ['速查（词表页聚焦搜索）', ['/']],
        ['折叠左侧目录栏', ['[']],
        ['快捷键指南', ['?']]
      ]],
      ['学习词卡', [
        ['中英试听 / 停止', ['Space']],
        ['上一词 / 下一词', ['←', '→']],
        ['不认识 / 模糊 / 掌握', ['1', '2', '3']],
        ['切换遮挡自测', ['H']],
        ['收藏 / 笔记 / 随机', ['S', 'N', 'R']],
        ['展开 / 收起本章词列', [']']]
      ]],
      ['拼写与测验', [
        ['切换拼写模式（词卡下）', ['T']],
        ['拼写提示 / 看答案跳过', ['Tab', 'Enter']],
        ['四选一快速作答', ['1–4']],
        ['测验重听发音', ['Space']],
        ['答错复盘下一题', ['Enter']],
        ['编辑器快速保存', [MOD, '↵']]
      ]],
      ['沉浸连播剧场', [
        ['进入 / 退出剧场', ['F', 'Esc']],
        ['播放 / 暂停连播', ['Space']],
        ['切换上一词 / 下一词', ['←', '→']],
        ['标记熟悉度', ['1', '2', '3']],
        ['收藏当前词', ['S']]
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
        h('span', { class: 'ed-hint' }, '输入框聚焦时单键快捷键会自动暂停，避免干扰打字'),
        h('button', { type: 'button', class: 'btn primary', onclick: () => shortcutsDlg.close() }, '知道了')));
    shortcutsDlg.showModal();
  }
  shortcutsDlg.addEventListener('click', e => { if (e.target === shortcutsDlg) shortcutsDlg.close(); });
  document.getElementById('open-help')?.addEventListener('click', () => openShortcuts());

  // ================= CINEMA CONTINUOUS THEATER (MULTI-CHAPTER) =================
  function openTheater(initialChapterId, initialWordId, initialDeck = '') {
    S.stopAudio();
    const validDecks = ['due', 'hard', 'fav', 'note', 'custom'];
    const baseChapter = initialChapterId && S.byChapter.has(initialChapterId) ? initialChapterId : S.chapters[0].id;
    let selectedChs = new Set([baseChapter]);
    let specialDeck = validDecks.includes(initialDeck) ? initialDeck : '';
    let drawerOpen = false, blurW = false, blurM = false, playing = false, runId = 0, idx = 0;
    let anchorWordId = initialWordId || null, idleTimer = null;

    function queue() {
      if (specialDeck === 'due') return S.dueWords();
      if (specialDeck === 'hard') return S.hardWords();
      if (specialDeck === 'fav') { const f = S.favSet(); return S.words.filter(w => f.has(w.id)); }
      if (specialDeck === 'note') return S.words.filter(w => S.noteOf(w).trim());
      if (specialDeck === 'custom') { const cs = S.customMeaningIds(); return S.words.filter(w => cs.has(w.id)); }
      const out = [];
      for (const c of S.chapters) if (selectedChs.has(c.id)) out.push(...S.byChapter.get(c.id));
      return out;
    }

    const q0 = queue();
    if (anchorWordId) { const i = q0.findIndex(w => w.id === anchorWordId); if (i >= 0) idx = i; }

    function resetIdle() {
      theaterDlg.classList.remove('th-idle');
      clearTimeout(idleTimer);
      if (playing && !drawerOpen) {
        idleTimer = setTimeout(() => { if (playing && !drawerOpen) theaterDlg.classList.add('th-idle'); }, 3200);
      }
    }
    function speakTheaterOnce(w) {
      if (!w || playing) return;
      const pref = S.opts.autoSpeak ?? 'en';
      if (pref === 'en') S.playWord(w, false);
      else if (pref === 'both') S.playWord(w, true);
    }
    function stopPlay() { playing = false; runId++; S.stopAudio(); clearTimeout(idleTimer); theaterDlg.classList.remove('th-idle'); }
    async function startPlay() {
      const q = queue();
      if (!q.length) { S.sfx('error'); toast('当前范围没有可连播的单词'); return; }
      const run = ++runId;
      playing = true; render(); resetIdle();
      while (playing && run === runId) {
        const list = queue();
        if (!list.length) { stopPlay(); render(); return; }
        if (idx >= list.length) idx = 0;
        const w = list[idx];
        const playedId = w.id;
        anchorWordId = playedId;
        const reps = Math.max(1, S.opts.repeats || 1);
        let ok = false;
        for (let r = 0; r < reps; r++) {
          ok = await S.playWord(w);
          if (!playing || run !== runId) return;
          if (!ok && S.lastAudioError === 'NotAllowedError') {
            stopPlay(); render();
            toast('音频被浏览器拦截，请点击页面或用 Chrome / Edge 打开');
            return;
          }
          if (r < reps - 1) await sleep(350);
          if (!playing || run !== runId) return;
        }
        S.markSeenWord(w);
        const goalReached = S.bumpActivity(w.id);
        syncSidebar();
        if (goalReached) toast('今日学习目标已达成！');
        await sleep(ok ? S.opts.gap * 1000 : 1200);
        if (!playing || run !== runId) return;
        // Re-check queue in case user rated word 'good' and removed it from due/hard/fav mid-playback
        const nextList = queue();
        if (!nextList.length) { stopPlay(); render(); S.sfx('celebrate'); toast('沉浸连播已完成'); return; }
        const curPos = nextList.findIndex(x => x.id === playedId);
        if (curPos >= 0) {
          if (curPos >= nextList.length - 1) { stopPlay(); render(); S.sfx('celebrate'); toast('沉浸连播已完成'); return; }
          idx = curPos + 1;
        } else {
          // Word left the dynamic queue; the next word shifted into idx — do NOT skip it!
          if (idx >= nextList.length) { stopPlay(); render(); S.sfx('celebrate'); toast('沉浸连播已完成'); return; }
        }
        render();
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
      const { state, goalReached, intervalLabel } = S.rateWord(w.id, r, false);
      S.sfx(goalReached ? 'celebrate' : state);
      syncSidebar();
      toast(goalReached ? '今日学习目标已达成！' : state === 'again' ? '已标为不认识 · 10分钟后复习' : state === 'vague' ? '已标为模糊 · 12小时后复习' : '已掌握 · ' + intervalLabel);
      syncTheaterAfterDeckMutation(prevId);
    }
    function favInTheater() {
      const list = queue(), w = list[idx];
      if (!w) return;
      const prevId = w.id;
      const on = S.toggleFav(w.id);
      S.sfx(on ? 'star' : 'unstar');
      syncSidebar();
      toast(on ? (blurW ? '已收藏当前词' : '已收藏 ' + w.word) : '已取消收藏');
      syncTheaterAfterDeckMutation(prevId);
    }

    function render() {
      const list = queue();
      if (idx >= list.length) idx = Math.max(0, list.length - 1);
      const w = list[idx];
      if (w) { anchorWordId = w.id; S.markSeenWord(w); }
      const img = w ? S.mediaUrl(w.imageUrl) : '';
      const col = w ? S.collocationsOf(w)[0] : null;
      const mState = w ? (S.masteryMap()[w.id] || '') : '';
      const isFav = w ? S.favSet().has(w.id) : false;
      const deckNames = { due: '今日复习', hard: '生词本', fav: '我的收藏', note: '笔记词列', custom: '自编释义' };
      const scopeText = specialDeck ? (deckNames[specialDeck] || specialDeck) : selectedChs.size === 1 ? S.chapterName.get([...selectedChs][0]) : '已选 ' + selectedChs.size + ' 章';
      const pct = list.length ? ((idx + 1) / list.length * 100).toFixed(2) : '0';

      const keepCurrentAfterScope = () => {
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
            h('button', { type: 'button', class: 'th-pill', style: 'height:28px;font-size:.76rem', 'aria-pressed': String(specialDeck === 'hard'), onclick: () => { stopPlay(); specialDeck = specialDeck === 'hard' ? '' : 'hard'; keepCurrentAfterScope(); drawerOpen = false; render(); } }, '生词本'),
            h('button', { type: 'button', class: 'th-pill', style: 'height:28px;font-size:.76rem', 'aria-pressed': String(specialDeck === 'fav'), onclick: () => { stopPlay(); specialDeck = specialDeck === 'fav' ? '' : 'fav'; keepCurrentAfterScope(); drawerOpen = false; render(); } }, '收藏'),
            h('button', { type: 'button', class: 'th-pill', style: 'height:28px;font-size:.76rem', onclick: () => { stopPlay(); specialDeck = ''; S.chapters.forEach(c => selectedChs.add(c.id)); S.opts.theaterChapters = [...selectedChs]; S.saveOpts(); keepCurrentAfterScope(); render(); } }, '全选'),
            h('button', { type: 'button', class: 'th-pill', style: 'height:28px;padding:0 .5rem', 'aria-label': '收起范围面板', onclick: () => { drawerOpen = false; render(); } }, icon('close', 'xs')))),
        h('div', { class: 'th-drawer-grid' }, S.chapters.map((c, i) =>
          h('button', { type: 'button', class: 'th-ch-btn', 'aria-pressed': String(!specialDeck && selectedChs.has(c.id)), onclick: () => {
            stopPlay(); specialDeck = '';
            if (selectedChs.has(c.id)) { if (selectedChs.size > 1) selectedChs.delete(c.id); } else selectedChs.add(c.id);
            S.opts.theaterChapters = [...selectedChs]; S.saveOpts(); keepCurrentAfterScope(); render();
          } }, h('span', null, pad2(i + 1) + ' ' + c.name), h('small', { class: 'num', style: 'opacity:.65' }, String(S.byChapter.get(c.id).length)))))) : null;

      const thStage = w ? h('div', { class: 'th-stage' + (blurW ? ' th-blur-w' : '') + (blurM ? ' th-blur-m' : '') },
        h('figure', { class: 'th-art' }, img ? h('img', { src: img, alt: blurW ? '配图' : w.word }) : null),
        h('div', { class: 'th-copy' },
          h('p', { class: 'th-ch' }, 'Chapter ' + pad2(S.chapterNo.get(w.chapter)) + ' · ' + S.chapterName.get(w.chapter)),
          h('h2', { class: 'th-word', lang: 'en' }, w.word),
          h('div', { class: 'th-ipa-row' },
            ipaNodes(w, 'th-ipa', 'th-uk-ipa'),
            h('button', { type: 'button', class: 'th-spk', 'data-sfx': 'none', 'aria-label': blurW ? '朗读当前词' : '朗读 ' + w.word, title: '试听当前词发音',
              onclick: () => { if (playing) { stopPlay(); render(); } S.playWord(w); } }, icon('speaker', 'sm'))),
          h('p', { class: 'th-meaning' }, S.plainMeaning(w)),
          col ? h('div', { class: 'th-colloc' }, h('b', { lang: 'en' }, blurW ? blankWord(col.en, w.word) : col.en), col.zh ? h('span', null, col.zh) : null) : null))
        : h('div', { style: 'display:grid;place-items:center;gap:.8rem;color:rgba(244,243,239,.72);z-index:2;text-align:center' },
            h('div', null, '当前范围没有可连播的单词'),
            h('button', { type: 'button', class: 'th-pill', onclick: () => { specialDeck = ''; keepCurrentAfterScope(); render(); } }, '返回所选章节'));

      if (w && (blurW || blurM)) {
        thStage.addEventListener('click', e => {
          if (e.target.closest('button, a')) return;
          const target = e.target.closest('.th-word, .th-ipa, .th-uk-ipa, .th-meaning, .th-colloc');
          if (target) target.classList.toggle('is-peek');
        });
      }

      theaterDlg.replaceChildren(...[
        h('div', { class: 'th-progress', 'aria-hidden': 'true' }, h('span', { style: 'width:' + pct + '%' })),
        h('div', { class: 'th-bg', style: img ? `background-image:url("${img}")` : '' }),
        h('div', { class: 'th-scrim' }),
        h('header', { class: 'th-top' },
          h('div', { class: 'th-group' },
            h('div', { class: 'th-brand' }, h('b', null, '词间 · 沉浸连播剧场')),
            h('button', { type: 'button', class: 'th-pill th-scope-btn', 'aria-pressed': String(drawerOpen), onclick: () => { drawerOpen = !drawerOpen; render(); resetIdle(); } },
              scopeText + ' · ' + fmt(list.length) + ' 词', icon('down', 'sm'))),
          h('div', { class: 'th-group' },
            w ? h('button', { type: 'button', class: 'th-pill', 'data-sfx': 'none', 'aria-pressed': String(isFav), title: '收藏当前词（S）', onclick: favInTheater }, icon(isFav ? 'star-fill' : 'star', 'sm'), isFav ? '已收藏' : '收藏') : null,
            w ? h('button', { type: 'button', class: 'th-pill th-again', 'data-sfx': 'none', 'aria-pressed': String(mState === 'again'), title: '不认识（1）', onclick: () => rateInTheater('again') }, '不认识') : null,
            w ? h('button', { type: 'button', class: 'th-pill th-vague', 'data-sfx': 'none', 'aria-pressed': String(mState === 'vague'), title: '模糊（2）', onclick: () => rateInTheater('vague') }, '模糊') : null,
            w ? h('button', { type: 'button', class: 'th-pill', 'data-sfx': 'none', 'aria-pressed': String(mState === 'good'), title: '已掌握（3）', onclick: () => rateInTheater('good') }, '已掌握') : null,
            h('button', { type: 'button', class: 'th-pill', 'aria-pressed': String(blurW), onclick: () => { blurW = !blurW; render(); } }, icon('eye-off', 'sm'), '遮英文'),
            h('button', { type: 'button', class: 'th-pill', 'aria-pressed': String(blurM), onclick: () => { blurM = !blurM; render(); } }, icon('eye-off', 'sm'), '遮中文'),
            h('button', { type: 'button', class: 'th-pill', onclick: () => theaterDlg.close() }, icon('close', 'sm'), '退出'))),
        drawer,
        thStage,
        h('footer', { class: 'th-bar' },
          h('div', { class: 'th-group' },
            h('button', { type: 'button', class: 'th-pill', onclick: () => { const rs = [0.75, 1, 1.25, 1.5]; S.opts.rate = rs[(rs.indexOf(S.opts.rate) + 1) % rs.length]; S.saveOpts(); render(); } }, '语速 ' + fmtRate(S.opts.rate)),
            h('button', { type: 'button', class: 'th-pill', onclick: () => { S.opts.repeats = (S.opts.repeats % 3) + 1; S.saveOpts(); render(); } }, '每词 ' + S.opts.repeats + ' 遍'),
            h('button', { type: 'button', class: 'th-pill', onclick: () => { const gs = [0.2, 0.6, 1, 2]; S.opts.gap = gs[(gs.indexOf(S.opts.gap) + 1) % gs.length]; S.saveOpts(); render(); } }, '停顿 ' + S.opts.gap + 's'),
            S.opts.zh ? h('button', { type: 'button', class: 'th-pill', onclick: () => { S.opts.zhFirst = !S.opts.zhFirst; S.saveOpts(); render(); } }, S.opts.zhFirst ? '中 → 英' : '英 → 中') : null,
            h('button', { type: 'button', class: 'th-pill', 'aria-pressed': String(S.opts.zh), onclick: () => { S.opts.zh = !S.opts.zh; S.saveOpts(); render(); } }, S.opts.zh ? '中英双读' : '仅读英文')),
          h('div', { class: 'th-group' },
            h('button', { type: 'button', class: 'th-pill', 'data-sfx': 'none', disabled: idx <= 0 || !list.length, onclick: () => step(-1) }, icon('left', 'sm'), '上一词'),
            h('button', { type: 'button', class: 'th-play', 'data-sfx': 'none', disabled: !list.length, onclick: () => { if (playing) { stopPlay(); render(); } else startPlay(); } },
              icon(playing ? 'stop' : 'play', 'sm'), playing ? '暂停连播' : '开始连播', playing ? eqBars() : null),
            h('button', { type: 'button', class: 'th-pill', 'data-sfx': 'none', disabled: idx >= list.length - 1 || !list.length, onclick: () => step(1) }, '下一词', icon('right', 'sm'))),
          h('div', { class: 'th-pos num' }, list.length ? (idx + 1) + ' / ' + list.length : '0 / 0'))
      ].filter(Boolean));

      const next = list[idx + 1];
      if (next?.imageUrl) { const im = new Image(); im.src = S.mediaUrl(next.imageUrl); }
      S.zhAudio()?.warm?.(list, idx, S.spokenMeaning);
    }

    const onClickOutside = e => {
      if (drawerOpen && !e.target.closest('.th-drawer') && !e.target.closest('.th-scope-btn')) {
        drawerOpen = false; render(); resetIdle();
      }
    };
    const onMove = () => resetIdle();
    const onKey = e => {
      resetIdle();
      if (e.key === ' ') { e.preventDefault(); if (playing) { stopPlay(); render(); } else startPlay(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
      else if (e.key === '1') { e.preventDefault(); rateInTheater('again'); }
      else if (e.key === '2') { e.preventDefault(); rateInTheater('vague'); }
      else if (e.key === '3') { e.preventDefault(); rateInTheater('good'); }
      else if (e.key === 's' || e.key === 'S') { e.preventDefault(); favInTheater(); }
      else if (e.key === 'f' || e.key === 'F') { e.preventDefault(); e.stopPropagation(); theaterDlg.close(); }
    };
    theaterDlg.addEventListener('click', onClickOutside);
    theaterDlg.addEventListener('mousemove', onMove, { passive: true });
    theaterDlg.addEventListener('keydown', onKey);
    const onClose = () => {
      stopPlay();
      theaterDlg.removeEventListener('click', onClickOutside);
      theaterDlg.removeEventListener('mousemove', onMove);
      theaterDlg.removeEventListener('keydown', onKey);
      theaterDlg.removeEventListener('close', onClose);
      syncSidebar();
      onTheaterClosed?.();
    };
    theaterDlg.addEventListener('close', onClose);

    render();
    theaterDlg.setAttribute('tabindex', '-1');
    theaterDlg.showModal();
    theaterDlg.focus({ preventScroll: true });
    if (q0[idx]) speakTheaterOnce(q0[idx]);
  }

  // ================= ROUTING =================
  const routes = {};
  let cleanup = null;
  const titles = { study: '学习', lookup: '词表', mine: '我的' };

  function route(preserveScroll = false) {
    const keepY = preserveScroll ? window.scrollY : 0;
    cleanup?.(); cleanup = null;
    onSidebarChapterPick = null;
    onLookupSlash = null;
    onTheaterClosed = null;
    S.stopAudio();
    [detailDlg, editorDlg, spotlightDlg, lightboxDlg, theaterDlg, shortcutsDlg].forEach(d => { if (d?.open) d.close(); });
    const m = location.hash.match(/^#\/(\w+)(?:\?(.*))?$/);
    const name = m && routes[m[1]] ? m[1] : 'study';
    const params = Object.fromEntries(new URLSearchParams(m?.[2] || ''));
    const navKey = name === 'study' && params.deck === 'due' ? 'review'
      : name === 'study' && params.deck === 'hard' ? 'hard'
      : name === 'study' && params.deck === 'fav' ? 'fav'
      : name;
    document.querySelectorAll('[data-route]').forEach(a => {
      if (a.dataset.route === navKey) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    document.title = titles[name] + ' · 词间';
    view.dataset.route = name;
    view.replaceChildren();
    cleanup = routes[name](params) || null;
    window.scrollTo(0, preserveScroll ? keepY : 0);
  }

  // ================= STUDY (3 MODES: CARD / TYPING / QUIZ) =================
  routes.study = params => {
    let deck = ['due', 'hard', 'fav', 'note', 'custom'].includes(params.deck) ? params.deck : '';
    let mode = ['card', 'typing', 'quiz'].includes(params.mode) ? params.mode : 'card';
    let chapter = S.chapters[0].id, index = 0;
    const startWord = S.byId.get(params.w);
    const saved = S.ls.get(S.POS_KEY, null);
    if (!deck) {
      if (startWord) { chapter = startWord.chapter; index = S.byChapter.get(chapter).indexOf(startWord); }
      else if (params.c && S.byChapter.has(params.c)) {
        chapter = params.c;
        const chList = S.byChapter.get(chapter);
        const pi = Number.parseInt(params.i, 10);
        if (Number.isFinite(pi) && pi >= 0 && pi < chList.length) index = pi;
      }
      else if (saved && S.byChapter.has(saved.chapter)) {
        chapter = saved.chapter;
        const i = S.byChapter.get(chapter).findIndex(w => w.id === saved.id);
        index = i >= 0 ? i : 0;
      }
    }

    function snapshotDeck(d) {
      if (d === 'due') return [...S.dueWords()];
      if (d === 'hard') return [...S.hardWords()];
      if (d === 'fav') { const f = S.favSet(); return S.words.filter(w => f.has(w.id)); }
      if (d === 'note') return S.words.filter(w => S.noteOf(w).trim());
      if (d === 'custom') { const cs = S.customMeaningIds(); return S.words.filter(w => cs.has(w.id)); }
      return [];
    }
    let sessionQueue = deck ? snapshotDeck(deck) : null;
    let sessionCleared = 0;

    let auto = false, autoRun = 0, listening = false, showPlaySettings = false, typingRun = 0, rateAdvanceTimer = null, dwellTimer = null;
    let typed = '', showHint = false, usedHint = false, wordWrong = 0, sessionOk = 0, sessionWrong = 0, wordsDone = 0, streakOk = 0, typingFinished = false;
    let typingAdvancing = false, pendingTypingRemove = null;
    let justPassedSpaceAt = 0, justPassedHyphenAt = 0, lastImeWarnAt = 0;
    function resetTypingWord() {
      typed = ''; showHint = false; usedHint = false; wordWrong = 0; typingFinished = false;
      typingAdvancing = false; pendingTypingRemove = null; typingRun++;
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

    // Quiz state
    let quizType = 'en2zh', quizSize = 10, quizPool = [], quizIdx = 0, quizOpts = [], quizPicked = null, quizMisses = [], quizScore = 0, quizPeekZh = false, quizTimer = null;

    const list = () => (deck ? (sessionQueue || []) : S.byChapter.get(chapter));
    const current = () => list()[index];

    const crumbNo = h('span', { class: 'crumb-no num' });
    const crumbTitle = h('h1');
    const crumbEn = h('span', { class: 'crumb-en' });
    const modeBtns = {};
    const modeSeg = h('div', { class: 'seg', role: 'group', 'aria-label': '学习模式' },
      [['card', '词卡精读', 'book'], ['typing', '拼写听写', 'keyboard'], ['quiz', '四选一速测', 'quiz']].map(([k, lbl, ic]) =>
        (modeBtns[k] = h('button', { type: 'button', 'aria-pressed': String(mode === k), onclick: e => {
          e.currentTarget.blur(); switchMode(k);
        } }, icon(ic, 'sm'), lbl))));

    const blurWBtn = h('button', { type: 'button', class: 'btn quiet top-mask', 'data-sfx': 'none', 'aria-pressed': String(S.opts.hideWord), 'aria-label': '遮住英文单词', title: '遮住英文单词（快捷键 H 循环切换）',
      onclick: () => { S.opts.hideWord = !S.opts.hideWord; S.saveOpts(); S.sfx(S.opts.hideWord ? 'toggleOn' : 'toggleOff'); syncTopActions(); syncLayout(); persist(); renderStage(); } }, icon('eye-off', 'sm'), '遮英文');
    const blurMBtn = h('button', { type: 'button', class: 'btn quiet top-mask', 'data-sfx': 'none', 'aria-pressed': String(S.opts.hideMeaning), 'aria-label': '遮住中文释义', title: '遮住中文释义（快捷键 H 循环切换）',
      onclick: () => { S.opts.hideMeaning = !S.opts.hideMeaning; S.saveOpts(); S.sfx(S.opts.hideMeaning ? 'toggleOn' : 'toggleOff'); syncTopActions(); syncLayout(); renderStage(); } }, icon('eye-off', 'sm'), '遮中文');
    const theaterBtn = h('button', { type: 'button', class: 'btn', title: '沉浸连播剧场（F）', onclick: () => openTheater(chapter, current()?.id, deck) }, icon('cinema', 'sm'), '沉浸剧场');
    const shuffleBtn = h('button', { type: 'button', class: 'icon-btn bare', 'data-sfx': 'none', 'aria-label': '随机一词', title: '随机一词（R）', onclick: () => shuffle() }, icon('shuffle'));
    const toggleRailPanel = () => {
      if (narrowRailMQ.matches) {
        railDrawerOpen = !railDrawerOpen;
        S.sfx(railDrawerOpen ? 'toggleOn' : 'toggleOff');
      } else {
        S.opts.rail = !S.opts.rail;
        S.saveOpts();
        S.sfx(S.opts.rail ? 'toggleOn' : 'toggleOff');
      }
      syncLayout();
    };
    const railToggle = h('button', { type: 'button', class: 'icon-btn bare rail-toggle', 'data-sfx': 'none', 'aria-pressed': String(S.opts.rail), 'aria-label': '展开或收起词列', title: '展开/收起词列（]）',
      onclick: toggleRailPanel }, icon('sidebar'));

    const studyHomeBtn = makeHomeBtn();
    const topbar = h('header', { class: 'topbar' },
      h('div', { class: 'crumb' }, makeSidebarToggle(), studyHomeBtn, crumbNo, crumbTitle, crumbEn),
      modeSeg,
      h('div', { class: 'top-actions' }, blurWBtn, blurMBtn, h('span', { class: 'top-sep', 'aria-hidden': 'true' }), theaterBtn, shuffleBtn, railToggle));

    const stage = h('div', { class: 'study-stage' });
    const railList = h('ul', { class: 'rail-list' });
    const railTitle = h('b'), railCount = h('small', { class: 'num' });
    const railSearch = h('input', { class: 'rail-filter', type: 'search', placeholder: '筛选本列单词…', 'aria-label': '筛选本列单词',
      oninput: e => { railQuery = e.target.value.trim().toLowerCase(); renderRail(); } });
    const railTabBtns = {};
    const railTabs = h('div', { class: 'rail-tabs', role: 'group', 'aria-label': '词列筛选' },
      [['all', '全部'], ['hard', '生词'], ['fav', '收藏'], ['note', '笔记']].map(([k, lbl]) =>
        (railTabBtns[k] = h('button', { type: 'button', 'aria-pressed': String(railFilter === k), onclick: () => { railFilter = k; renderRail(); } }, lbl))));
    const railCloseBtn = h('button', { type: 'button', class: 'icon-btn bare rail-drawer-close', 'aria-label': '收起词列', title: '收起词列（]）',
      onclick: () => { railDrawerOpen = false; syncLayout(); } }, icon('close', 'sm'));
    const rail = h('aside', { class: 'word-rail', 'aria-label': '词列' },
      h('div', { class: 'rail-head' }, railTitle, h('span', { class: 'rail-head-right' }, railCount, railCloseBtn)),
      h('div', { class: 'rail-controls' }, railSearch, railTabs),
      railList);
    const railBackdrop = h('div', { class: 'rail-backdrop', hidden: true, onclick: () => { railDrawerOpen = false; syncLayout(); } });
    const split = h('div', { class: 'study-split' }, stage, railBackdrop, rail);
    view.append(topbar, split);

    function syncTopActions() {
      const empty = list().length === 0;
      for (const [k, b] of Object.entries(modeBtns)) { b.setAttribute('aria-pressed', String(mode === k)); b.disabled = empty; }
      blurWBtn.setAttribute('aria-pressed', String(S.opts.hideWord));
      blurMBtn.setAttribute('aria-pressed', String(S.opts.hideMeaning));
      blurWBtn.disabled = blurMBtn.disabled = theaterBtn.disabled = shuffleBtn.disabled = railToggle.disabled = empty;
      blurWBtn.hidden = blurMBtn.hidden = mode !== 'card' || empty;
      topbar.querySelector('.top-sep').hidden = mode !== 'card' || empty;
      railToggle.hidden = mode !== 'card' || empty;
      shuffleBtn.hidden = mode === 'quiz' || empty;
    }
    function syncLayout() {
      const empty = list().length === 0;
      const isNarrow = narrowRailMQ.matches;
      const railVisible = mode === 'card' && !empty && (isNarrow ? railDrawerOpen : S.opts.rail);
      split.classList.toggle('with-rail', !isNarrow && railVisible);
      split.classList.toggle('rail-drawer-open', isNarrow && railVisible);
      split.classList.toggle('blur-rail-w', mode === 'card' && S.opts.hideWord);
      rail.hidden = !railVisible;
      railBackdrop.hidden = !(isNarrow && railVisible);
      railToggle.setAttribute('aria-pressed', String(railVisible));
    }
    const onRailMQChange = () => { if (!narrowRailMQ.matches) railDrawerOpen = false; syncLayout(); };
    narrowRailMQ.addEventListener('change', onRailMQChange);

    function switchMode(next) {
      if (!list().length) return;
      stopAuto(); clearTimeout(quizTimer); clearTimeout(rateAdvanceTimer); clearTimeout(dwellTimer);
      finalizePendingTypingRemove();
      mode = next; resetTypingWord();
      syncTopActions(); syncLayout(); renderCrumb(); persist();
      if (mode === 'quiz') startQuiz();
      else { renderStage(); renderRail(); if (mode === 'typing' && current()) S.playWord(current(), false); }
    }

    function renderCrumb() {
      const n = list().length;
      if (deck === 'due') {
        crumbNo.textContent = 'SRS Review'; crumbTitle.textContent = '今日到期复习';
        crumbEn.textContent = sessionCleared ? `剩余 ${n} 词 · 本轮已清 ${sessionCleared} 词` : `${n} 词待复习`;
        activeChapterId = null;
      } else if (deck === 'hard') {
        crumbNo.textContent = 'Hard Words'; crumbTitle.textContent = '生词本复习'; crumbEn.textContent = `${n} 词`; activeChapterId = null;
      } else if (deck === 'fav') {
        crumbNo.textContent = 'Favorites'; crumbTitle.textContent = '收藏词汇复习'; crumbEn.textContent = `${n} 词`; activeChapterId = null;
      } else if (deck === 'note') {
        crumbNo.textContent = 'Notes'; crumbTitle.textContent = '笔记词汇复习'; crumbEn.textContent = `${n} 词`; activeChapterId = null;
      } else if (deck === 'custom') {
        crumbNo.textContent = 'Custom'; crumbTitle.textContent = '自编释义复习'; crumbEn.textContent = `${n} 词`; activeChapterId = null;
      } else {
        crumbNo.textContent = 'Chapter ' + pad2(S.chapterNo.get(chapter));
        crumbTitle.textContent = S.chapterName.get(chapter);
        crumbEn.textContent = S.chapterEn.get(chapter);
        activeChapterId = chapter;
      }
      syncSidebar();
    }

    function renderRail() {
      const items = list(), m = S.masteryMap(), favs = S.favSet();
      const maskRailEn = mode === 'card' && S.opts.hideWord;
      for (const [k, b] of Object.entries(railTabBtns)) b.setAttribute('aria-pressed', String(railFilter === k));
      railTitle.textContent = deck === 'due' ? '到期词列' : deck === 'hard' ? '生词列表' : deck === 'fav' ? '收藏列表' : deck === 'note' ? '笔记词列' : deck === 'custom' ? '自编词列' : '本章词列';
      railCount.textContent = items.length ? (Math.min(index + 1, items.length) + ' / ' + items.length) : '0';
      const nodes = [];
      items.forEach((w, i) => {
        const st = m[w.id] || '', hasNote = !!S.noteOf(w).trim(), isFav = favs.has(w.id);
        if (railFilter === 'hard' && st !== 'again' && st !== 'vague') return;
        if (railFilter === 'fav' && !isFav) return;
        if (railFilter === 'note' && !hasNote) return;
        if (railQuery && !w.word.toLowerCase().includes(railQuery) && !S.plainMeaning(w).toLowerCase().includes(railQuery)) return;
        nodes.push(h('li', { class: 'rail-item', 'aria-current': i === index ? 'true' : null },
          h('button', {
            type: 'button', class: 'rail-main', 'data-sfx': 'none',
            onclick: () => { go(i); if (narrowRailMQ.matches) { railDrawerOpen = false; syncLayout(); } }
          },
            h('span', { class: 'rn num' }, pad2(i + 1)),
            h('span', { class: 'rw', lang: 'en' }, w.word)),
          h('span', { class: 'rail-right' },
            h('button', { type: 'button', class: 'rail-spk', 'data-sfx': 'none', 'aria-label': maskRailEn ? '播放当前词发音' : '播放 ' + w.word, title: '听发音',
              onclick: e => { e.stopPropagation(); S.playWord(w, false); } }, icon('speaker', 'xs')),
            h('span', { class: 'rail-dots' },
              isFav ? h('span', { class: 'rail-fav', title: '已收藏', 'aria-label': '已收藏' }, '★') : null,
              hasNote ? h('span', { class: 'dot has-note', title: '有笔记' }) : null,
              st ? h('span', { class: 'dot ' + st }) : null))));
      });
      railList.replaceChildren(...(nodes.length ? nodes : [h('li', { style: 'padding:1.5rem .5rem;text-align:center;color:var(--faint);font-size:.82rem' }, '无匹配词条')]));
      railList.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'center' });
    }

    function persist() {
      const w = current();
      if (!w) return;
      S.markSeenWord(w);
      if (deck) return;
      S.ls.set(S.POS_KEY, { chapter, id: w.id });
      const hideSlug = mode === 'typing' || (mode === 'card' && S.opts.hideWord);
      const q = hideSlug
        ? 'c=' + encodeURIComponent(chapter) + '&i=' + index + (mode !== 'card' ? '&mode=' + mode : '')
        : 'w=' + encodeURIComponent(w.id) + (mode !== 'card' ? '&mode=' + mode : '');
      try { history.replaceState(null, '', '#/study?' + q); } catch (_) {}
    }
    function stopAuto() { auto = false; autoRun++; S.stopAudio(); setListening(false); syncAuto(); }
    function selectChapter(id) {
      stopAuto(); clearTimeout(quizTimer); clearTimeout(rateAdvanceTimer); clearTimeout(dwellTimer);
      deck = ''; sessionQueue = null; sessionCleared = 0;
      chapter = id; index = 0; resetTypingWord();
      syncTopActions(); syncLayout(); renderCrumb();
      if (mode === 'quiz') startQuiz();
      else { renderStage('next'); renderRail(); persist(); }
    }
    onSidebarChapterPick = selectChapter;
    onTheaterClosed = () => {
      if (deck) {
        const curId = current()?.id;
        sessionQueue = snapshotDeck(deck);
        const found = curId ? sessionQueue.findIndex(x => x.id === curId) : -1;
        index = found >= 0 ? found : Math.min(index, Math.max(0, sessionQueue.length - 1));
      }
      syncTopActions(); syncLayout(); renderCrumb();
      if (mode === 'quiz') renderQuiz(); else renderStage();
      renderRail();
    };

    function autoSpeakCurrent() {
      const w = current();
      if (!w || auto) return;
      if (mode === 'typing') { S.playWord(w, false); return; }
      if (mode !== 'card') return;
      const pref = S.opts.autoSpeak ?? 'en';
      if (pref === 'en') S.playWord(w, false);
      else if (pref === 'both') S.playWord(w, true);
    }

    function scheduleDwellActivity(w) {
      clearTimeout(dwellTimer);
      if (!w || mode !== 'card') return;
      dwellTimer = setTimeout(() => {
        if (current()?.id !== w.id || mode !== 'card') return;
        const goalReached = S.bumpActivity(w.id);
        syncSidebar();
        if (goalReached) toast('今日学习目标已达成！');
      }, 1500);
    }

    function go(i, keepAuto) {
      if (finalizePendingTypingRemove()) {
        clearTimeout(rateAdvanceTimer);
        clearTimeout(dwellTimer);
        if (!keepAuto) { stopAuto(); S.sfx('flip'); }
        resetTypingWord();
        if (i < index && i >= 0) index = i;
        syncTopActions(); syncLayout(); renderCrumb(); renderStage('next'); renderRail(); persist(); syncSidebar();
        if (!keepAuto) autoSpeakCurrent();
        return;
      }
      const items = list();
      if (i < 0 || i >= items.length || i === index) return;
      clearTimeout(rateAdvanceTimer);
      clearTimeout(dwellTimer);
      if (!keepAuto) { stopAuto(); S.sfx('flip'); }
      const dir = i > index ? 'next' : 'prev';
      index = i; resetTypingWord();
      renderStage(dir); renderRail(); persist(); syncSidebar();
      if (!keepAuto) autoSpeakCurrent();
    }
    function shuffle() {
      if (list().length < 2) return;
      let i; do { i = Math.floor(Math.random() * list().length); } while (i === index);
      go(i);
    }
    function clearCurrentRating() {
      const w = current();
      if (!w || typingAdvancing) return;
      if (!S.clearWordRating(w.id)) return;
      S.sfx('tap');
      if (deck === 'due' || deck === 'hard') {
        sessionQueue = snapshotDeck(deck);
        if (index >= sessionQueue.length) index = Math.max(0, sessionQueue.length - 1);
        resetTypingWord();
      }
      syncTopActions(); syncLayout(); renderCrumb();
      if (mode === 'quiz') renderQuiz(); else renderStage();
      renderRail();
      toast('已清除熟悉度标记');
    }
    function rateCurrent(r) {
      const w = current();
      if (!w || typingAdvancing) return;
      clearTimeout(rateAdvanceTimer);
      const isDue = deck === 'due';
      const isHard = deck === 'hard';
      const { state, goalReached, intervalLabel } = S.rateWord(w.id, r, false);
      S.sfx(goalReached ? 'celebrate' : state);

      if ((isDue || isHard) && sessionQueue) {
        if (r === 'good' || (isDue && r === 'vague')) {
          sessionCleared++;
          sessionQueue.splice(index, 1);
          if (index >= sessionQueue.length) index = Math.max(0, sessionQueue.length - 1);
          resetTypingWord();
          if (goalReached) toast('今日学习目标已达成！');
          else if (r === 'vague') toast('已标为模糊 · 12 小时后复习');
          syncTopActions(); syncLayout(); renderCrumb(); renderStage('next'); renderRail();
          if (sessionQueue.length) rateAdvanceTimer = setTimeout(autoSpeakCurrent, 180);
          return;
        }
        if (r === 'again') {
          sessionQueue.splice(index, 1);
          const reinsertAt = Math.min(sessionQueue.length, index + 3);
          sessionQueue.splice(reinsertAt, 0, w);
          if (index >= sessionQueue.length) index = 0;
          resetTypingWord();
          toast(goalReached ? '今日学习目标已达成！' : '已标为不认识，稍后本轮再复习');
          renderCrumb(); renderStage('next'); renderRail();
          if (sessionQueue.length > 1) rateAdvanceTimer = setTimeout(autoSpeakCurrent, 180);
          return;
        }
        // hard deck + vague: stays in hard words; advance smoothly or inform if last word
        toast(goalReached ? '今日学习目标已达成！' : index < sessionQueue.length - 1 ? '已标为模糊 · 12小时后复习' : '已标为模糊 · 仍保留在生词本');
        renderCrumb(); renderStage(); renderRail();
        if (index < sessionQueue.length - 1) rateAdvanceTimer = setTimeout(() => go(index + 1), 200);
        return;
      }

      toast(goalReached ? '今日学习目标已达成！' : r === 'again' ? '已标为不认识 · 10分钟后复习' : r === 'vague' ? '已标为模糊 · 12小时后复习' : '已掌握 · ' + intervalLabel);
      renderCrumb(); renderStage(); renderRail();
      if (state === 'good' && index < list().length - 1) rateAdvanceTimer = setTimeout(() => go(index + 1), 220);
    }

    let playBtn, autoBtn, prevBtn, nextBtn, typingSlots, typingInput, typingHintBtn, typingRevealBtn;
    function setListening(on) {
      listening = on;
      if (!playBtn) return;
      setIcon(playBtn, on ? 'stop' : 'play');
      playBtn.querySelector('.lbl').textContent = on ? '停止' : (S.opts.zh ? '中英试听' : '试听');
      playBtn.querySelector('.eq')?.remove();
      if (on) playBtn.append(eqBars());
      playBtn.setAttribute('aria-pressed', String(on));
    }
    const unsubPlayState = S.onPlayState(on => { if (!auto) setListening(on); });
    function syncAuto() {
      if (!autoBtn) return;
      autoBtn.setAttribute('aria-pressed', String(auto));
      autoBtn.title = auto ? '停止连播' : '连播当前列表';
    }
    async function listen() {
      if (auto) { stopAuto(); return; }
      if (listening || S.isPlaying) { S.stopAudio(); setListening(false); return; }
      const w = current();
      if (!w) return;
      setListening(true);
      const ok = await S.playWord(w);
      if (!auto) setListening(S.isPlaying);
      if (ok) {
        const goalReached = S.bumpActivity(w.id);
        syncSidebar();
        if (goalReached) toast('今日学习目标已达成！');
      } else if (!auto && !S.isPlaying && S.lastAudioError) {
        toast(S.lastAudioError === 'NotAllowedError' ? '音频被浏览器策略拦截，请用 Chrome / Edge 打开或点击重试' : '录音暂时无法播放');
      }
    }
    async function runAuto() {
      if (!current()) return;
      const run = ++autoRun;
      auto = true; syncAuto(); setListening(true);
      while (auto && run === autoRun) {
        const w = current();
        const reps = Math.max(1, S.opts.repeats || 1);
        let ok = false;
        for (let r = 0; r < reps; r++) {
          ok = await S.playWord(w);
          if (!auto || run !== autoRun) return;
          if (!ok && S.lastAudioError === 'NotAllowedError') {
            stopAuto();
            toast('音频被浏览器策略拦截，请点击页面或重试播放');
            return;
          }
          if (r < reps - 1) await sleep(350);
          if (!auto || run !== autoRun) return;
        }
        if (w) {
          S.markSeenWord(w);
          const goalReached = S.bumpActivity(w.id);
          syncSidebar();
          if (goalReached) toast('今日学习目标已达成！');
        }
        await sleep(ok ? S.opts.gap * 1000 : 1200);
        if (!auto || run !== autoRun) return;
        if (index >= list().length - 1) { stopAuto(); toast('本轮连播结束'); return; }
        go(index + 1, true);
        setListening(true);
      }
    }
    const toggleAuto = () => (auto ? stopAuto() : runAuto());

    // Typing mode helpers (word-chunk wrapping, explicit hyphen + hyphen guard, adaptive compact size, full audio before advance)
    function renderTypingSlots() {
      if (!typingSlots || !current()) return;
      const target = current().word;
      typingSlots.classList.toggle('compact', target.length >= 12);
      const frag = [];
      let chunk = [];
      const flush = () => { if (chunk.length) { frag.push(h('span', { class: 'word-chunk' }, chunk)); chunk = []; } };
      [...target].forEach((ch, i) => {
        if (ch === ' ') {
          flush();
          frag.push(h('span', { class: 'ch space', 'aria-hidden': 'true' }, ' '));
        } else if (ch === '-') {
          flush();
          frag.push(h('span', { class: 'ch hyphen', 'aria-hidden': 'true' }, '-'));
        } else {
          const cls = i < typed.length ? 'ch done' : i === typed.length ? 'ch cur' + (showHint ? ' hint' : '') : 'ch' + (showHint ? ' hint' : '');
          chunk.push(h('span', { class: cls }, i < typed.length || showHint ? ch : '_'));
        }
      });
      flush();
      typingSlots.replaceChildren(...frag);
      if (typingHintBtn) typingHintBtn.textContent = showHint ? '隐藏提示（Tab）' : '提示（Tab）';
      if (typingRevealBtn) typingRevealBtn.textContent = showHint ? (index < list().length - 1 ? '跳过（Enter）' : '完成本词（Enter）') : '看答案（Enter）';
    }
    function revealTypingAnswer() {
      const w = current();
      if (!w || typingAdvancing) return;
      if (!showHint) {
        showHint = true; usedHint = true; streakOk = 0;
        if (S.masteryMap()[w.id] !== 'again') {
          S.rateWord(w.id, 'again', false);
          renderRail(); syncSidebar();
        }
        S.sfx('tap');
        renderTypingSlots();
        toast(index < list().length - 1 ? '答案：' + w.word + '（已加入生词本，再按 Enter 跳过）' : '答案：' + w.word + '（已加入生词本）');
      } else if (index < list().length - 1) {
        go(index + 1);
      } else {
        typingFinished = true;
        renderStage();
      }
    }
    function handleTypeBackspace() {
      if (!typed.length || typingAdvancing) return;
      while (typed.length > 1 && (typed[typed.length - 1] === ' ' || typed[typed.length - 1] === '-')) {
        typed = typed.slice(0, -1);
      }
      typed = typed.slice(0, -1);
      S.sfx('back');
      renderTypingSlots();
    }
    function handleTypeChar(ch) {
      const w = current();
      if (!w || typingFinished || typingAdvancing) return;
      const target = w.word;
      // Ignore user instinctively typing '-' right after we auto-advanced past a hyphen
      if (ch === '-' && performance.now() - justPassedHyphenAt < 650) return;
      while (typed.length < target.length && (target[typed.length] === ' ' || target[typed.length] === '-')) {
        if (target[typed.length] === ' ') justPassedSpaceAt = performance.now();
        if (target[typed.length] === '-') justPassedHyphenAt = performance.now();
        typed += target[typed.length];
      }
      if (typed.length >= target.length) return;
      const expected = target[typed.length];
      if (ch.toLowerCase() === expected.toLowerCase()) {
        typed += expected; sessionOk++;
        while (typed.length < target.length && (target[typed.length] === ' ' || target[typed.length] === '-')) {
          if (target[typed.length] === ' ') justPassedSpaceAt = performance.now();
          if (target[typed.length] === '-') justPassedHyphenAt = performance.now();
          typed += target[typed.length];
        }
        renderTypingSlots();
        if (typed.length === target.length) {
          wordsDone++;
          const cleanRecall = !usedHint && wordWrong === 0;
          if (cleanRecall) streakOk++; else streakOk = 0;
          S.markSeenWord(w);
          const isReviewDeck = (deck === 'due' || deck === 'hard') && sessionQueue;
          let goalReached = false;
          const willRemoveFromDeck = Boolean(isReviewDeck && cleanRecall);
          if (willRemoveFromDeck) {
            const res = S.rateWord(w.id, 'good', false);
            goalReached = res.goalReached;
            pendingTypingRemove = () => {
              const qi = sessionQueue.findIndex(x => x.id === w.id);
              if (qi >= 0) {
                sessionCleared++;
                sessionQueue.splice(qi, 1);
                if (index >= sessionQueue.length) index = Math.max(0, sessionQueue.length - 1);
              }
            };
          } else {
            goalReached = S.bumpActivity(w.id);
          }
          const remainingAfter = willRemoveFromDeck ? Math.max(0, sessionQueue.length - 1) : list().length;
          const isLast = willRemoveFromDeck ? remainingAfter === 0 : index >= list().length - 1;
          S.sfx(goalReached || isLast ? 'celebrate' : 'good');
          const acc = sessionOk + sessionWrong > 0 ? Math.round(sessionOk / (sessionOk + sessionWrong) * 100) : 100;
          if (isLast) toast(`本列拼写已完成！共 ${wordsDone} 词 · 正确率 ${acc}%`);
          else if (goalReached) toast('今日学习目标已达成！');
          else toast(willRemoveFromDeck ? '拼写正确，已掌握' : cleanRecall ? '拼写正确' : '已完成拼写');
          syncSidebar();
          typingAdvancing = true;
          const run = ++typingRun;
          (async () => {
            await S.playWord(w, false);
            await sleep(280);
            if (run !== typingRun || mode !== 'typing') return;
            const removed = finalizePendingTypingRemove();
            typingAdvancing = false;
            if (removed) {
              typed = ''; showHint = false; usedHint = false; wordWrong = 0;
              syncTopActions(); syncLayout(); renderCrumb(); renderStage('next'); renderRail();
              if (current()) autoSpeakCurrent();
            } else if (index < list().length - 1) {
              go(index + 1);
            } else {
              typingFinished = true;
              renderStage();
            }
          })();
        } else {
          S.sfx('key');
        }
      } else {
        wordWrong++; sessionWrong++; streakOk = 0;
        S.sfx('error');
        if (wordWrong === 3 && S.masteryMap()[w.id] !== 'again') {
          S.rateWord(w.id, 'again', false);
          renderRail(); syncSidebar();
          toast('错 3 次，已自动加入生词本');
        }
        if (typingSlots) { typingSlots.classList.remove('shake'); void typingSlots.offsetWidth; typingSlots.classList.add('shake'); }
      }
    }

    // Quiz engine (4-choice IELTS recall: POS-matched distractors, preloaded art, deck sync, exact wrong count)
    function startQuiz(customPool) {
      clearTimeout(quizTimer);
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
      const normM = x => S.plainMeaning(x).replace(/[\s；;，,]/g, '');
      const posOf = x => (S.meaningGroups(x)[0]?.pos || '').trim().toLowerCase();
      const targetPos = posOf(w);
      const usedM = new Set([normM(w)]);
      const distractors = [];
      const pickFrom = (pool, requirePos) => {
        for (const x of shuffleArr(pool)) {
          if (distractors.length >= 3) break;
          if (x.id === w.id || x.word.toLowerCase() === w.word.toLowerCase()) continue;
          if (distractors.some(d => d.id === x.id)) continue;
          if (requirePos && targetPos && posOf(x) !== targetPos) continue;
          const mKey = normM(x);
          if (mKey && usedM.has(mKey)) continue;
          if (mKey) usedM.add(mKey);
          distractors.push(x);
        }
      };
      const chWords = S.byChapter.get(w.chapter) || [];
      if (targetPos) pickFrom(chWords, true);
      if (distractors.length < 3) pickFrom(chWords, false);
      if (distractors.length < 3 && targetPos) pickFrom(S.words, true);
      if (distractors.length < 3) pickFrom(S.words, false);
      quizOpts = shuffleArr([w, ...distractors]);
      quizPicked = null;
      quizPeekZh = false;
      // Preload next quiz question's illustration so img2en transitions have zero blank flash
      const nextQ = quizPool[quizIdx + 1];
      if (nextQ?.imageUrl) { const pre = new Image(); pre.decoding = 'async'; pre.src = S.mediaUrl(nextQ.imageUrl); }
      if (quizType === 'img2en') S.playWord(w, false);
    }
    function advanceQuiz() {
      clearTimeout(quizTimer);
      if (mode !== 'quiz') return;
      quizIdx++;
      if (quizIdx < quizPool.length) buildQuizQuestion();
      else { quizPicked = null; S.sfx('celebrate'); }
      renderQuiz();
    }
    function answerQuiz(optWord) {
      if (quizPicked !== null) return;
      const target = quizPool[quizIdx];
      quizPicked = optWord.id;
      const ok = optWord.id === target.id;
      S.markSeenWord(target);
      if (ok) {
        quizScore++;
        const prevSt = S.masteryMap()[target.id] || '';
        // Recognition quiz (en2zh) promotes stubborn 'again' words gently to 'vague' instead of wiping from hard words
        const nextRating = (quizType === 'en2zh' && prevSt === 'again') ? 'vague' : 'good';
        const { goalReached } = S.rateWord(target.id, nextRating, false);
        // Sync active review/hard sessionQueue so returning to Card mode never resurrects cleared words
        if (sessionQueue && (deck === 'due' || (deck === 'hard' && nextRating === 'good'))) {
          const qi = sessionQueue.findIndex(x => x.id === target.id);
          if (qi >= 0) {
            sessionQueue.splice(qi, 1);
            sessionCleared++;
            if (index >= sessionQueue.length) index = Math.max(0, sessionQueue.length - 1);
          }
        }
        S.sfx(goalReached ? 'celebrate' : 'good');
        if (goalReached) toast('今日学习目标已达成！');
      } else {
        S.sfx('error');
        quizMisses.push(target);
        S.rateWord(target.id, 'again', false);
      }
      S.playWord(target, false);
      syncTopActions(); renderCrumb(); renderRail();
      renderQuiz();
      if (ok) {
        quizTimer = setTimeout(advanceQuiz, 680);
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
          [['en2zh', '看英选义'], ['img2en', '看图听音选词']].map(([k, lbl]) =>
            h('button', { type: 'button', 'aria-pressed': String(quizType === k), onclick: () => { quizType = k; startQuiz(); } }, lbl))),
        h('div', { class: 'quiz-head-right' },
          (quizScore > 0 || wrongCount > 0) ? h('span', { class: 'quiz-score-pill num' },
            '答对 ', h('span', { class: 'ok-n' }, String(quizScore)), ' · 错 ', h('span', { class: 'bad-n' }, String(wrongCount))) : null,
          h('div', { class: 'seg compact', role: 'group', 'aria-label': '题量' },
            [[10, '10 题'], [20, '20 题'], [0, deck ? '全部' : '整章']].map(([n, lbl]) =>
              h('button', { type: 'button', 'aria-pressed': String(quizSize === n), onclick: () => { quizSize = n; startQuiz(); } }, lbl)))));

      if (quizIdx >= quizPool.length) {
        const pct = Math.round(quizScore / quizPool.length * 100);
        const hasMoreInDeck = list().length > 0;
        const subtitle = quizMisses.length
          ? `错题已自动收录进生词本（${quizMisses.length} 词）· 按 Enter 重测`
          : hasMoreInDeck
            ? '全部答对，继续保持！· 按 Enter 再来一轮'
            : '本列待复习词汇已全部清空！· 按 Enter 返回词卡';
        stage.replaceChildren(h('div', { class: 'quiz-wrap' }, head,
          h('div', { class: 'card quiz-summary' },
            progressRing(pct, 64),
            h('h2', null, `本轮完成 · 答对 ${quizScore} / ${quizPool.length}`),
            h('p', { class: 'crumb-sub' }, subtitle),
            quizMisses.length ? h('ul', { class: 'quiz-miss-list' }, quizMisses.map((w, mi) =>
              h('li', { class: 'quiz-miss-row' },
                h('button', { type: 'button', class: 'quiz-miss-main', title: '点击查看词条详情', onclick: () => openDetail(quizMisses, mi) },
                  h('b', { lang: 'en' }, w.word), h('span', null, S.plainMeaning(w))),
                speakerButton(w, '试听 ' + w.word)))) : null,
            h('div', { style: 'display:flex;gap:.6rem;margin-top:.5rem' },
              quizMisses.length ? h('button', { type: 'button', class: 'btn primary', onclick: () => startQuiz(quizMisses) }, '重测错词（' + quizMisses.length + '）') : null,
              hasMoreInDeck ? h('button', { type: 'button', class: 'btn' + (quizMisses.length ? '' : ' primary'), onclick: () => startQuiz() }, '再来一轮') : null,
              h('button', { type: 'button', class: 'btn' + (!quizMisses.length && !hasMoreInDeck ? ' primary' : ' quiet'), onclick: () => switchMode('card') }, '回到词卡')))));
        return;
      }

      const w = quizPool[quizIdx], img = S.mediaUrl(w.imageUrl);
      const isWrong = quizPicked !== null && quizPicked !== w.id;
      const maskQuizFav = quizType === 'img2en' && quizPicked === null;
      const optsEl = h('div', { class: 'quiz-opts' }, quizOpts.map((opt, idx) => {
        const isCorrect = opt.id === w.id, isPicked = quizPicked === opt.id;
        const cls = 'quiz-opt' + (quizPicked !== null ? (isCorrect ? ' ok' : isPicked ? ' bad' : '') : '');
        return h('button', { type: 'button', class: cls, 'data-sfx': 'none', disabled: quizPicked !== null, onclick: () => answerQuiz(opt) },
          h('span', { class: 'qk num' }, String(idx + 1)),
          h('span', { lang: quizType === 'img2en' ? 'en' : 'zh-CN', style: quizType === 'img2en' ? 'font-family:var(--display);font-size:1.12rem' : '' },
            quizType === 'en2zh' ? S.plainMeaning(opt) : opt.word));
      }));
      const showZhNow = quizPeekZh || quizPicked !== null;
      const wrongBar = isWrong ? h('div', { class: 'quiz-feedback' },
        h('div', null, h('b', { lang: 'en' }, w.word), h('small', null, (w.ipa ? w.ipa + ' · ' : '') + S.plainMeaning(w))),
        h('button', { type: 'button', class: 'btn primary', style: 'height:30px;padding:0 .78rem;font-size:.8rem', onclick: advanceQuiz }, '下一题（Enter）', icon('right', 'sm'))) : null;

      stage.replaceChildren(h('div', { class: 'quiz-wrap' }, head,
        h('article', { class: 'card' },
          h('div', { class: 'card-progress', 'aria-hidden': 'true' }, h('span', { style: 'width:' + ((quizIdx + 1) / quizPool.length * 100).toFixed(1) + '%' })),
          h('div', { class: 'quiz-body' },
            h('div', { class: 'quiz-left' },
              h('div', { class: 'entry-meta' },
                h('span', { class: 'plate num' }, `第 ${quizIdx + 1} / ${quizPool.length} 题`),
                h('span', { class: 'plate' }, '按键 1–4 速答'),
                favButton(w, '', () => renderRail(), { maskWord: maskQuizFav })),
              quizType === 'en2zh'
                ? [h('h2', { class: 'headword', lang: 'en' }, w.word), h('div', { class: 'pron' }, ipaNodes(w), speakerButton(w))]
                : [
                    h('div', { class: 'quiz-prompt-row' },
                      h('button', { type: 'button', class: 'btn', 'data-sfx': 'none', onclick: () => S.playWord(w, false) }, icon('speaker', 'sm'), '听发音（Space）'),
                      !showZhNow ? h('button', { type: 'button', class: 'btn quiet', onclick: () => { quizPeekZh = true; renderQuiz(); } }, icon('eye', 'sm'), '显示中文提示') : null),
                    showZhNow ? h('p', { class: 'quiz-zh-hint' }, S.plainMeaning(w)) : null
                  ],
              optsEl,
              wrongBar),
            h('div', { class: 'art-frame' },
              h('figure', { class: 'art', tabindex: '0', role: 'button', 'aria-label': '放大查看配图', title: '点击放大赏图',
                onclick: () => openLightbox(w, { pureImage: quizPicked === null }),
                onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); openLightbox(w, { pureImage: quizPicked === null }); } } },
                img ? h('img', { src: img, alt: '配图提示', decoding: 'async' }) : h('span', { class: 'noimg' }, '暂无配图')))))));
    }

    function playSettingsPanel() {
      const segOf = (items, cur, onPick, silent = false) => h('div', { class: 'seg compact' },
        items.map(([v, lbl, tip]) => h('button', { type: 'button', 'data-sfx': silent ? 'none' : null, title: tip || null, 'aria-pressed': String(cur === v), onclick: () => { onPick(v); S.saveOpts(); renderStage(); } }, lbl)));
      const zhToggle = h('input', { type: 'checkbox', checked: S.opts.zh, onchange: e => { S.opts.zh = e.target.checked; S.saveOpts(); S.sfx(S.opts.zh ? 'toggleOn' : 'toggleOff'); setListening(listening); renderStage(); } });
      const sfxOn = S.opts.sfx !== false;
      const sfxToggle = h('input', { type: 'checkbox', 'data-sfx-switch': '1', checked: sfxOn, onchange: e => { S.opts.sfx = e.target.checked; S.saveOpts(); syncSfxBtn(); if (S.opts.sfx) S.sfx('toggleOn', true); renderStage(); } });
      const curStyle = S.opts.sfxStyle || 'topre';
      const curVol = typeof S.opts.sfxVolume === 'number' ? S.opts.sfxVolume : 0.75;
      const curAutoSpeak = S.opts.autoSpeak ?? 'en';
      return h('div', { class: 'play-settings', role: 'region', 'aria-label': '播放与音效设置' },
        h('div', { class: 'ps-row' },
          h('div', { class: 'ps-group' }, h('span', null, '切词自动读'), segOf([['off', '关'], ['en', '读英文'], ['both', '读中英']], curAutoSpeak, v => { S.opts.autoSpeak = v; })),
          h('label', { class: 'switch', 'data-sfx': 'none' }, zhToggle, '试听中文'),
          h('div', { class: 'ps-group' }, h('span', null, '语速'), segOf([[0.75, '0.75×'], [1, '1.0×'], [1.25, '1.25×'], [1.5, '1.5×']], S.opts.rate, v => { S.opts.rate = v; }))),
        h('div', { class: 'ps-row' },
          h('div', { class: 'ps-group' }, h('span', null, '连播重复'), segOf([[1, '1遍'], [2, '2遍'], [3, '3遍']], S.opts.repeats, v => { S.opts.repeats = v; })),
          S.opts.zh ? h('div', { class: 'ps-group' }, h('span', null, '顺序'), segOf([[false, '英→中'], [true, '中→英']], S.opts.zhFirst, v => { S.opts.zhFirst = v; })) : null,
          h('div', { class: 'ps-group' }, h('span', null, '停顿'), segOf([[0.2, '0.2s'], [0.6, '0.6s'], [1, '1s'], [2, '2s']], S.opts.gap, v => { S.opts.gap = v; }))),
        h('div', { class: 'ps-row' },
          h('label', { class: 'switch', 'data-sfx': 'none' }, sfxToggle, '交互音效'),
          h('div', { class: 'ps-group' + (sfxOn ? '' : ' ps-dim') }, h('span', null, '音色'),
            segOf(S.SFX_STYLES.map(s => [s.id, s.name, s.desc]), curStyle, v => {
              S.opts.sfxStyle = v; S.opts.sfx = true; syncSfxBtn(); S.previewSfx(v);
            }, true)),
          h('div', { class: 'ps-group' + (sfxOn ? '' : ' ps-dim') }, h('span', null, '音量'),
            segOf([[0.25, '25%'], [0.5, '50%'], [0.75, '75%'], [1, '100%']], curVol, v => {
              S.opts.sfxVolume = v; S.opts.sfx = true; syncSfxBtn(); S.previewSfx(S.opts.sfxStyle);
            }, true))));
    }

    function renderStage(dir) {
      if (mode === 'quiz') { renderQuiz(); return; }
      const items = list(), total = items.length;
      if (!total) {
        clearTimeout(dwellTimer);
        const nextDue = deck === 'due' ? S.nextDueInfo() : null;
        const fmtSoon = ms => {
          const mins = Math.max(1, Math.ceil(ms / 60000));
          return mins >= 120 ? Math.round(mins / 60) + ' 小时' : mins + ' 分钟';
        };
        const dueDesc = sessionCleared
          ? `真棒！本轮已巩固完成 ${sessionCleared} 个单词，可以继续学习新章节。`
          : nextDue?.count
            ? `还有 ${nextDue.count} 个已标记词汇正在间隔冷却中，最近一词将在约 ${fmtSoon(nextDue.soonestMs)}后到期；也可以现在直接去刷生词本。`
            : '所有复习计划都已按时完成，去推进新章节或刷生词本吧。';
        const emptyMap = {
          due: ['spark', sessionCleared ? '本轮今日复习已全部清空！' : '今日暂无到期复习', dueDesc],
          hard: ['bookmark', '生词本已清空', '在学习词卡时将单词标记为「不认识」或「模糊」，会自动收录到这里。'],
          fav: ['star', '还没有收藏词汇', '学习词卡时点击单词旁的星标（或按快捷键 S），即可随时收藏重点词。'],
          note: ['edit', '还没有个人笔记', '学习时按 N 或点击卡片底部的笔记框，即可记录联想、例句与易错点。'],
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
            hardCount ? h('a', { class: 'btn primary', href: '#/study?deck=hard' }, `先刷生词本（${hardCount}）`, icon('arrow', 'sm'))
              : h('a', { class: 'btn primary', href: lastPos?.id ? '#/study?w=' + encodeURIComponent(lastPos.id) : '#/study?c=' + S.chapters[0].id }, lastPos?.id ? '继续上次学习' : '去学习第 1 章', icon('arrow', 'sm')),
            h('a', { class: 'btn', href: '#/lookup?scope=all' }, '浏览全书词表'))));
        return;
      }
      if (mode === 'typing' && typingFinished) {
        const acc = sessionOk + sessionWrong > 0 ? Math.round(sessionOk / (sessionOk + sessionWrong) * 100) : 100;
        stage.replaceChildren(h('div', { class: 'card quiz-summary', style: 'max-width:560px' },
          progressRing(acc, 64),
          h('h2', null, `本列拼写已完成 · 共 ${wordsDone} 词`),
          h('p', { class: 'crumb-sub' }, `字母拼写正确率 ${acc}% · 错词已自动收录进生词本`),
          h('div', { style: 'display:flex;gap:.6rem;margin-top:.5rem' },
            h('button', { type: 'button', class: 'btn primary', onclick: () => {
              index = 0; typed = ''; showHint = false; usedHint = false; wordWrong = 0;
              sessionOk = 0; sessionWrong = 0; wordsDone = 0; streakOk = 0; typingFinished = false;
              renderStage('next'); renderRail(); persist(); autoSpeakCurrent();
            } }, '重新拼写本列'),
            h('button', { type: 'button', class: 'btn quiet', onclick: () => switchMode('card') }, '回到词卡'))));
        return;
      }
      if (index >= total) index = total - 1;
      const w = current(), note = S.noteOf(w).trim(), mState = S.masteryMap()[w.id] || '';
      const img = S.mediaUrl(w.imageUrl);
      const collocs = S.collocationsOf(w);
      const maskEn = mode === 'typing' || (mode === 'card' && S.opts.hideWord);
      const maskZh = mode === 'card' && S.opts.hideMeaning;

      // Right Pure Museum-Framed 1:1 Gallery Plate
      const art = h('figure', { class: 'art', tabindex: '0', role: 'button', 'aria-label': maskEn ? '放大查看配图' : '放大查看 ' + w.word + ' 配图', title: '点击放大赏图',
        onclick: () => openLightbox(w, { maskWord: maskEn, maskMeaning: maskZh }),
        onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); openLightbox(w, { maskWord: maskEn, maskMeaning: maskZh }); } } });
      if (img) {
        const im = h('img', {
          alt: maskEn ? '配图' : w.word + ' 配图',
          onload: e => e.currentTarget.classList.remove('loading'),
          onerror: () => art.replaceChildren(h('span', { class: 'noimg' }, '配图暂时无法载入')),
          src: img
        });
        if (!im.complete || !im.naturalWidth) im.classList.add('loading');
        art.append(im, h('span', { class: 'art-zoom-badge' }, icon('zoom', 'xs'), '放大赏图'));
      } else art.append(h('span', { class: 'noimg' }, '暂无配图'));
      const plateCol = h('div', { class: 'plate-col' }, h('div', { class: 'art-frame' }, art));

      // Integrated IELTS Collocations inside Left Editorial Reading Column
      const collocEl = collocs.length ? h('div', { class: 'colloc-inline' },
        h('div', { class: 'colloc-head' },
          h('p', { class: 'label' }, '雅思高频搭配'),
          !maskEn ? h('button', { type: 'button', class: 'copy-mini', 'data-sfx': 'none', 'aria-label': '复制搭配', title: '复制搭配', onclick: () => copyText(collocs[0].en, '已复制搭配') }, icon('copy', 'xs')) : null),
        h('ul', { class: 'colloc-list' }, collocs.slice(0, 3).map(c =>
          h('li', null,
            h('b', { lang: 'en' }, maskEn ? blankWord(c.en, w.word) : c.en),
            c.zh ? h('span', { class: 'zh' }, c.zh) : null)))) : null;

      // Left Lexicon Copy
      let headBlock;
      if (mode === 'typing') {
        typingSlots = h('div', { class: 'typing-slots', lang: 'en', onclick: () => typingInput?.focus() });
        typingInput = h('input', { class: 'typing-input', type: 'text', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', 'aria-label': '拼写输入框',
          oncompositionstart: () => {
            if (performance.now() - lastImeWarnAt > 3000) { lastImeWarnAt = performance.now(); toast('检测到中文输入法，按 Shift 切回英文更跟手'); }
          },
          oninput: e => { if (e.isComposing) return; const v = e.target.value; e.target.value = ''; for (const c of v) if (/[a-zA-Z'\-]/.test(c)) handleTypeChar(c); } });
        typingHintBtn = h('button', { type: 'button', class: 'btn quiet', style: 'height:26px;padding:0 .55rem;font-size:.76rem', onclick: e => {
          e.currentTarget.blur();
          showHint = !showHint;
          if (showHint) { usedHint = true; streakOk = 0; }
          renderTypingSlots();
        } }, '');
        typingRevealBtn = h('button', { type: 'button', class: 'btn quiet', style: 'height:26px;padding:0 .55rem;font-size:.76rem', title: index < total - 1 ? '显示答案并跳过（Enter）' : '显示当前词答案（Enter）', onclick: e => {
          e.currentTarget.blur();
          revealTypingAnswer();
        } }, '');
        renderTypingSlots();
        const acc = sessionOk + sessionWrong > 0 ? Math.round(sessionOk / (sessionOk + sessionWrong) * 100) : null;
        headBlock = h('div', { class: 'typing-box' },
          h('h2', { class: 'sr-only', id: 'headword' }, '拼写听写'),
          typingSlots, typingInput,
          h('div', { class: 'typing-meta' },
            typingHintBtn,
            typingRevealBtn,
            wordsDone ? h('span', { class: 'acc-pill num' }, '已完成 ' + wordsDone + ' 词') : null,
            acc !== null ? h('span', { class: 'acc-pill num' }, '正确率 ' + acc + '%') : null,
            streakOk >= 3 ? h('span', { class: 'acc-pill num' }, '连对 ' + streakOk) : null));
      } else {
        typingSlots = typingInput = typingHintBtn = typingRevealBtn = null;
        headBlock = h('div', { class: 'headword-row' },
          h('h2', { class: 'headword', id: 'headword', lang: 'en' }, w.word),
          favButton(w, '', () => renderRail(), { maskWord: maskEn }));
      }

      const editMeaningBtn = h('button', { type: 'button', class: 'edit-inline', 'aria-label': '编辑中文释义', title: '编辑中文释义',
        onclick: () => openMeaningEditor(w, () => renderStage(), { maskWord: maskEn }) }, icon('edit'));
      const openNote = () => openNoteEditor(w, () => { renderStage(); renderRail(); }, { maskWord: maskEn });
      const noteEl = note
        ? h('div', { class: 'note-card' },
            h('div', { class: 'note-card-head' },
              h('p', { class: 'label' }, '我的笔记'),
              h('button', { type: 'button', class: 'edit-inline', 'aria-label': '编辑笔记', title: '编辑笔记（N）',
                onclick: e => { e.stopPropagation(); openNote(); } }, icon('edit'))),
            h('p', { class: 'note-text' }, maskEn ? blankWord(note, w.word) : note))
        : h('button', { type: 'button', class: 'note-card is-empty', title: '点击添加笔记（N）', onclick: openNote },
            h('span', { class: 'note-card-head' },
              h('span', { class: 'label' }, '我的笔记'),
              h('span', { class: 'edit-inline', 'aria-hidden': 'true' }, icon('edit'))),
            h('span', { class: 'note-text' }, '点击添加笔记（快捷键 N）…'));

      const def = S.definitionEn(w);
      const stateLabel = mState === 'again' ? '不认识' : mState === 'vague' ? '模糊' : mState === 'good' ? '已掌握' : '';
      const statePlate = stateLabel ? h('span', { class: 'plate st-' + mState + ' plate-with-clear' },
        stateLabel,
        h('button', { type: 'button', class: 'plate-clear', 'aria-label': '清除熟悉度标记', title: '清除熟悉度标记', onclick: e => { e.stopPropagation(); clearCurrentRating(); } }, icon('close', 'xs'))) : null;
      const plateJumpBtn = h('button', { type: 'button', class: 'plate num', title: '点击输入序号跳转', onclick: () => inlineJump(plateJumpBtn, index + 1, total, n => go(n - 1)) }, 'No. ' + pad3(index + 1) + ' / ' + total);
      let copyMain;
      const exampleJumpBtn = w.exampleEn ? h('button', { type: 'button', class: 'plate', title: '滚动查看双语例句', onclick: () => copyMain?.scrollTo({ top: copyMain.scrollHeight, behavior: 'smooth' }) }, '例句 ↓') : null;

      copyMain = h('div', { class: 'copy-main' },
        h('div', { class: 'entry-meta' },
          plateJumpBtn,
          deck ? h('span', { class: 'plate' }, S.chapterName.get(w.chapter)) : null,
          statePlate,
          exampleJumpBtn,
          mode === 'card' && !maskEn ? h('button', { type: 'button', class: 'copy-mini', 'data-sfx': 'none', 'aria-label': '复制单词', title: '复制单词', onclick: () => copyText(w.word, '已复制') }, icon('copy', 'xs')) : null),
        headBlock,
        h('div', { class: 'pron' }, ipaNodes(w), speakerButton(w, '只听英文发音', { maskWord: maskEn })),
        h('div', { class: 'meaning-row' }, meaningNode(w), editMeaningBtn),
        def ? h('p', { class: 'def', lang: 'en' }, maskEn ? blankWord(def, w.word) : def) : null,
        collocEl,
        w.exampleEn ? [h('hr', { class: 'rule' }), h('p', { class: 'label' }, '例句'),
          h('blockquote', { class: 'example' }, h('p', { class: 'en', lang: 'en' }, maskEn ? blankWord(w.exampleEn, w.word) : w.exampleEn), w.exampleZh ? h('p', { class: 'zh' }, w.exampleZh) : null)] : null);

      const scrollCueBtn = h('button', { type: 'button', class: 'scroll-cue', 'aria-label': '向下滚动查看更多内容',
        onclick: () => copyMain.scrollTo({ top: copyMain.scrollHeight, behavior: 'smooth' }) }, w.exampleEn ? '下滑查看例句 ↓' : '继续下滑 ↓');
      const copyScrollWrap = h('div', { class: 'copy-scroll-wrap' }, copyMain, scrollCueBtn);
      const syncScrollCue = () => {
        const hasMore = (copyMain.scrollHeight - copyMain.scrollTop - copyMain.clientHeight) > 12;
        copyScrollWrap.classList.toggle('has-more', hasMore);
      };
      copyMain.addEventListener('scroll', syncScrollCue, { passive: true });
      const copy = h('div', { class: 'copy' }, copyScrollWrap, noteEl);

      // Single Unified Card Footer (Audio Left + Tactile Keyboard-Badged SRS Right)
      playBtn = h('button', { type: 'button', class: 'btn primary play', 'data-sfx': 'none', onclick: e => { e.currentTarget.blur(); listen(); } }, icon('play', 'sm'), h('span', { class: 'lbl' }, ''));
      autoBtn = h('button', { type: 'button', class: 'btn auto', 'data-sfx': 'none', onclick: e => { e.currentTarget.blur(); toggleAuto(); } }, icon('loop', 'sm'), '连播');
      const zhQuickBtn = h('button', { type: 'button', class: 'btn quiet', 'data-sfx': 'none', 'aria-pressed': String(S.opts.zh), title: '切换试听时是否朗读中文释义',
        onclick: e => { e.currentTarget.blur(); S.opts.zh = !S.opts.zh; S.saveOpts(); S.sfx(S.opts.zh ? 'toggleOn' : 'toggleOff'); setListening(listening); renderStage(); } }, S.opts.zh ? '中英双读' : '仅英文');
      const psBtn = h('button', { type: 'button', class: 'icon-btn bare', 'aria-pressed': String(showPlaySettings), 'aria-label': '播放与音效设置', title: '语速、重复、停顿与点击音效',
        onclick: () => {
          showPlaySettings = !showPlaySettings;
          renderStage();
          if (showPlaySettings) requestAnimationFrame(() => stage.querySelector('.play-settings')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
        } }, icon('sliders'));
      setListening(auto || S.isPlaying); syncAuto();

      const srsGroup = h('div', { class: 'srs-group', role: 'group', 'aria-label': '标记熟悉度' },
        [['again', '不认识', '1'], ['vague', '模糊', '2'], ['good', '已掌握', '3']].map(([r, label, k]) =>
          h('button', { type: 'button', class: 'srs-chip', 'data-r': r, 'data-sfx': 'none', 'aria-pressed': String(mState === r), title: label + '（快捷键 ' + k + '）',
            onclick: () => rateCurrent(r) },
            h('span', { class: 's-dot', 'aria-hidden': 'true' }),
            label,
            h('small', null, S.nextIntervalLabel(w.id, r)),
            h('kbd', null, k))));

      const blurCls = mode === 'card' ? (S.opts.hideWord ? ' blur-w' : '') + (S.opts.hideMeaning ? ' blur-m' : '') : '';
      const card = h('article', { class: 'card' + blurCls, 'aria-labelledby': 'headword', 'data-dir': dir || null },
        h('div', { class: 'card-progress', 'aria-hidden': 'true' }, h('span', { style: 'width:' + ((index + 1) / total * 100).toFixed(2) + '%' })),
        h('div', { class: 'card-body' }, copy, plateCol),
        showPlaySettings ? playSettingsPanel() : null,
        h('div', { class: 'card-footer' },
          h('div', { class: 'foot-left' }, playBtn, mode === 'card' ? autoBtn : null, zhQuickBtn, psBtn),
          h('div', { class: 'foot-right' }, srsGroup)));
      if (blurCls) {
        card.addEventListener('click', e => {
          if (e.target.closest('button, a, input, textarea')) return;
          const target = e.target.closest('.headword, .pron, .meaning-row, .def, .colloc-list li, .example, .note-card:not(.is-empty)');
          if (target) target.classList.toggle('is-peek');
        });
      }

      // Contextual Prev / Next Flanking Bar Underneath Card (zero spoilers when masked!)
      const prevW = index > 0 ? items[index - 1] : null;
      const nextW = index < total - 1 ? items[index + 1] : null;
      const maskPeerEn = maskEn;
      const maskPeerZh = mode === 'typing' || maskZh;
      prevBtn = h('button', { type: 'button', class: 'peer-btn prev', 'data-sfx': 'none', disabled: !prevW, title: prevW ? (maskPeerEn ? '上一词（←）' : '上一词：' + prevW.word + '（←）') : '已是第 1 词', onclick: () => go(index - 1) },
        icon('left', 'sm'),
        h('span', { class: 'peer-copy' },
          h('b', { lang: 'en' }, prevW ? (maskPeerEn ? '••••••' : prevW.word) : '已是首词'),
          prevW ? h('small', null, maskPeerZh ? '上一词' : S.plainMeaning(prevW)) : null));
      nextBtn = h('button', { type: 'button', class: 'peer-btn next', 'data-sfx': 'none', disabled: !nextW, title: nextW ? (maskPeerEn ? '下一词（→）' : '下一词：' + nextW.word + '（→）') : '已是最后 1 词', onclick: () => go(index + 1) },
        h('span', { class: 'peer-copy' },
          h('b', { lang: 'en' }, nextW ? (maskPeerEn ? '••••••' : nextW.word) : '已是末词'),
          nextW ? h('small', null, maskPeerZh ? '下一词' : S.plainMeaning(nextW)) : null),
        icon('right', 'sm'));
      const posBtn = h('button', { type: 'button', class: 'pos-btn num', title: '点击输入序号跳转', onclick: () => inlineJump(posBtn, index + 1, total, n => go(n - 1)) }, h('b', null, String(index + 1)), ' / ' + total);
      const keysHint = mode === 'typing'
        ? h('span', { class: 'keys' },
            h('kbd', null, 'Tab'), ' 提示', h('span', { class: 'ksep' }, '·'),
            h('kbd', null, 'Space'), ' 发音', h('span', { class: 'ksep' }, '·'),
            h('kbd', { 'aria-label': '左方向键' }, icon('left')), h('kbd', { 'aria-label': '右方向键' }, icon('right')), ' 切换')
        : h('span', { class: 'keys' },
            h('kbd', null, 'Space'), ' 试听', h('span', { class: 'ksep' }, '·'),
            h('kbd', null, 'H'), ' 遮挡', h('span', { class: 'ksep' }, '·'),
            h('kbd', null, 'S'), ' 收藏', h('span', { class: 'ksep' }, '·'),
            h('kbd', null, 'N'), ' 笔记', h('span', { class: 'ksep' }, '·'),
            h('kbd', null, 'F'), ' 剧场');
      const peerNav = h('nav', { class: 'peer-nav', 'aria-label': '相邻词条导航' },
        prevBtn,
        h('div', { class: 'peer-center' }, posBtn, keysHint),
        nextBtn);
      stage.replaceChildren(card, peerNav);
      requestAnimationFrame(syncScrollCue);
      scheduleDwellActivity(w);

      const next = list()[index + 1];
      if (next?.imageUrl) { const pre = new Image(); pre.decoding = 'async'; pre.src = S.mediaUrl(next.imageUrl); }
      S.zhAudio()?.warm?.(list(), index, S.spokenMeaning);
    }

    const onKey = e => {
      if (e.metaKey || e.ctrlKey || e.altKey || detailDlg.open || editorDlg.open || spotlightDlg.open || lightboxDlg.open || theaterDlg.open || shortcutsDlg.open) return;
      if (e.target.closest?.('input:not(.typing-input), textarea, select')) return;
      if (mode === 'quiz') {
        if (quizIdx >= quizPool.length) {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (quizMisses.length) startQuiz(quizMisses);
            else if (list().length) startQuiz();
            else switchMode('card');
          }
          return;
        }
        if (quizPicked !== null && quizPicked !== quizPool[quizIdx]?.id && e.key === 'Enter') {
          e.preventDefault(); advanceQuiz(); return;
        }
        if (['1', '2', '3', '4'].includes(e.key) && quizOpts[Number(e.key) - 1]) { e.preventDefault(); answerQuiz(quizOpts[Number(e.key) - 1]); }
        else if (e.key === ' ' && quizPool[quizIdx]) { e.preventDefault(); S.playWord(quizPool[quizIdx], false); }
        return;
      }
      if (mode === 'typing') {
        if (typingFinished) {
          if (e.key === 'Enter') {
            e.preventDefault();
            index = 0; typed = ''; showHint = false; usedHint = false; wordWrong = 0;
            sessionOk = 0; sessionWrong = 0; wordsDone = 0; streakOk = 0; typingFinished = false;
            renderStage('next'); renderRail(); persist(); autoSpeakCurrent();
          }
          return;
        }
        if (e.key === 'Process' || e.isComposing) {
          if (performance.now() - lastImeWarnAt > 3000) { lastImeWarnAt = performance.now(); toast('检测到中文输入法，按 Shift 切回英文更跟手'); }
          return;
        }
        if (e.key === 'Tab') {
          e.preventDefault();
          showHint = !showHint;
          if (showHint) { usedHint = true; streakOk = 0; }
          S.sfx(showHint ? 'toggleOn' : 'toggleOff');
          renderTypingSlots();
          return;
        }
        if (e.key === 'Backspace') { e.preventDefault(); handleTypeBackspace(); return; }
        if (e.key === 'Enter') { e.preventDefault(); revealTypingAnswer(); return; }
        if (e.key.length === 1 && /[a-zA-Z'\-]/.test(e.key)) { e.preventDefault(); handleTypeChar(e.key); return; }
        if (e.key === ' ') {
          e.preventDefault();
          if (performance.now() - justPassedSpaceAt < 450) return;
          listen(); return;
        }
      }
      if (e.key === 'ArrowLeft') go(index - 1);
      else if (e.key === 'ArrowRight') go(index + 1);
      else if (e.key === 'r' || e.key === 'R') shuffle();
      else if (e.key === 't' || e.key === 'T') { S.sfx('tap'); switchMode(mode === 'typing' ? 'card' : 'typing'); }
      else if (e.key === 'f' || e.key === 'F') { S.sfx('tap'); openTheater(chapter, current()?.id, deck); }
      else if ((e.key === 's' || e.key === 'S') && mode === 'card' && current()) {
        e.preventDefault();
        const w = current(), on = S.toggleFav(w.id);
        S.sfx(on ? 'star' : 'unstar');
        syncSidebar();
        toast(on ? (S.opts.hideWord ? '已收藏当前词' : '已收藏 ' + w.word) : '已取消收藏');
        renderStage(); renderRail();
      }
      else if ((e.key === 'h' || e.key === 'H') && mode === 'card') {
        if (!S.opts.hideMeaning && !S.opts.hideWord) S.opts.hideMeaning = true;
        else if (S.opts.hideMeaning && !S.opts.hideWord) { S.opts.hideMeaning = false; S.opts.hideWord = true; }
        else { S.opts.hideMeaning = false; S.opts.hideWord = false; }
        S.saveOpts(); S.sfx((S.opts.hideMeaning || S.opts.hideWord) ? 'toggleOn' : 'toggleOff'); syncTopActions(); syncLayout(); persist(); renderStage();
      }
      else if ((e.key === 'n' || e.key === 'N') && current()) {
        e.preventDefault(); S.sfx('tap');
        const maskNow = mode === 'typing' || (mode === 'card' && S.opts.hideWord);
        openNoteEditor(current(), () => { renderStage(); renderRail(); }, { maskWord: maskNow });
      }
      else if (['1', '2', '3'].includes(e.key) && current()) {
        rateCurrent(e.key === '1' ? 'again' : e.key === '2' ? 'vague' : 'good');
      }
      else if (e.key === ']' && mode === 'card') { toggleRailPanel(); }
      else if (e.key === ' ' && !e.target.closest('button, a, [role="button"], summary')) { e.preventDefault(); listen(); }
    };
    document.addEventListener('keydown', onKey);

    syncTopActions(); syncLayout(); renderCrumb();
    if (mode === 'quiz') startQuiz();
    else { renderStage(); renderRail(); persist(); }
    return () => {
      document.removeEventListener('keydown', onKey);
      narrowRailMQ.removeEventListener('change', onRailMQChange);
      unsubPlayState();
      clearTimeout(quizTimer); clearTimeout(rateAdvanceTimer); clearTimeout(dwellTimer);
      typingRun++; autoRun++; auto = false;
    };
  };

  // ================= LOOKUP (FULL-WIDTH TABLE + INLINE EDIT + THUMBS) =================
  const lookup = { scope: 'chapter', chapter: null, query: '', sort: 'default', page: 1, hideWord: false, hideMeaning: false };
  let lookupRender = null;

  routes.lookup = params => {
    if (params.c && S.byChapter.has(params.c)) { lookup.chapter = params.c; lookup.scope = 'chapter'; }
    if (params.scope && ['chapter', 'all', 'hard', 'fav', 'note', 'custom'].includes(params.scope)) { lookup.scope = params.scope; }
    if (params.q !== undefined) lookup.query = params.q;
    if (params.sort && ['default', 'az', 'hard'].includes(params.sort)) lookup.sort = params.sort;
    if (params.page !== undefined) {
      const pn = Number.parseInt(params.page, 10);
      lookup.page = Number.isFinite(pn) && pn >= 1 ? pn : 1;
    } else if (params.c || params.scope) {
      lookup.page = 1;
    }
    if (!lookup.chapter) lookup.chapter = S.ls.get(S.POS_KEY, null)?.chapter || S.chapters[0].id;

    function syncLookupUrl() {
      const sp = new URLSearchParams();
      sp.set('scope', lookup.scope);
      if (lookup.scope === 'chapter' && lookup.chapter) sp.set('c', lookup.chapter);
      if (lookup.query.trim()) sp.set('q', lookup.query.trim());
      if (lookup.sort !== 'default') sp.set('sort', lookup.sort);
      if (lookup.page > 1) sp.set('page', String(lookup.page));
      try { history.replaceState(null, '', '#/lookup?' + sp.toString()); } catch (_) {}
    }

    const crumbTitle = h('h1');
    const countEl = h('span', { class: 'crumb-sub num', role: 'status' });
    const search = h('input', { type: 'search', placeholder: '搜索单词、释义、搭配或笔记…（/）', 'aria-label': '搜索单词', value: lookup.query, autocomplete: 'off', spellcheck: 'false' });
    onLookupSlash = () => requestAnimationFrame(() => { search.focus(); search.select(); });
    const scopeBtns = {};
    const scopeSeg = h('div', { class: 'seg', role: 'group', 'aria-label': '筛选范围' },
      [['chapter', '本章'], ['all', '全书'], ['hard', '生词'], ['fav', '收藏'], ['note', '有笔记'], ['custom', '自编释义']].map(([k, label]) =>
        (scopeBtns[k] = h('button', { type: 'button', onclick: () => { lookup.scope = k; lookup.page = 1; render(); } }, label))));
    const sortBtns = {};
    const sortSeg = h('div', { class: 'seg compact', role: 'group', 'aria-label': '排序方式' },
      [['default', '默认'], ['az', 'A–Z'], ['hard', '生词优先']].map(([k, label]) =>
        (sortBtns[k] = h('button', { type: 'button', onclick: () => { lookup.sort = k; lookup.page = 1; render(); } }, label))));

    const thumbBtn = h('button', { type: 'button', class: 'btn', 'aria-pressed': String(S.opts.thumbs), onclick: () => { S.opts.thumbs = !S.opts.thumbs; S.saveOpts(); render(); } }, icon('image', 'sm'), '缩略图');
    const hideW = h('button', { type: 'button', title: '遮住英文', onclick: () => { lookup.hideWord = !lookup.hideWord; render(); } }, icon('eye-off'), '英文');
    const hideM = h('button', { type: 'button', title: '遮住中文', onclick: () => { lookup.hideMeaning = !lookup.hideMeaning; render(); } }, icon('eye-off'), '中文');
    const reviewLink = h('a', { class: 'btn primary', hidden: true, href: '#/study?deck=hard' }, '刷生词本', icon('arrow', 'sm'));
    const topPager = h('div', { class: 'lookup-pager-top', hidden: true });
    const listHost = h('div'), pager = h('div', { class: 'pagination' });

    const topbar = h('header', { class: 'topbar two-col' },
      h('div', { class: 'crumb' }, makeSidebarToggle(), makeHomeBtn(), crumbTitle, countEl),
      h('div', { class: 'top-actions' }, reviewLink, thumbBtn, h('div', { class: 'seg', role: 'group', 'aria-label': '遮挡自测' }, hideW, hideM)));

    view.append(
      topbar,
      h('div', { class: 'page-pad' },
        h('div', { class: 'lookup-bar' },
          h('div', { class: 'searchbox' }, icon('search', 'sm'), search),
          scopeSeg,
          h('span', { class: 'spacer' }),
          topPager,
          sortSeg),
        listHost, pager));

    onSidebarChapterPick = id => { lookup.chapter = id; lookup.scope = 'chapter'; lookup.page = 1; render(); };
    let timer;
    search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { lookup.query = search.value; lookup.page = 1; render(); }, 140); });

    function filtered() {
      const q = lookup.query.trim().toLowerCase();
      let base;
      if (lookup.scope === 'all') base = S.words;
      else if (lookup.scope === 'fav') { const f = S.favSet(); base = S.words.filter(w => f.has(w.id)); }
      else if (lookup.scope === 'hard') base = S.hardWords();
      else if (lookup.scope === 'note') base = S.words.filter(w => S.noteOf(w).trim());
      else if (lookup.scope === 'custom') { const cs = S.customMeaningIds(); base = S.words.filter(w => cs.has(w.id)); }
      else base = S.byChapter.get(lookup.chapter);
      let rows = q ? base.filter(w => S.haystack(w).includes(q)) : [...base];
      if (lookup.sort === 'az') {
        rows.sort((a, b) => a.word.localeCompare(b.word));
      } else if (lookup.sort === 'hard') {
        const m = S.masteryMap(), score = w => m[w.id] === 'again' ? 0 : m[w.id] === 'vague' ? 1 : m[w.id] === 'good' ? 3 : 2;
        rows.sort((a, b) => score(a) - score(b));
      } else if (q) {
        const rank = w => { const x = w.word.toLowerCase(); return x === q ? 0 : x.startsWith(q) ? 1 : x.includes(q) ? 2 : 3; };
        rows.sort((a, b) => rank(a) - rank(b));
      }
      return rows;
    }

    function render() {
      for (const [k, b] of Object.entries(scopeBtns)) b.setAttribute('aria-pressed', String(lookup.scope === k));
      for (const [k, b] of Object.entries(sortBtns)) b.setAttribute('aria-pressed', String(lookup.sort === k));
      thumbBtn.setAttribute('aria-pressed', String(S.opts.thumbs));
      hideW.setAttribute('aria-pressed', String(lookup.hideWord));
      hideM.setAttribute('aria-pressed', String(lookup.hideMeaning));
      activeChapterId = lookup.scope === 'chapter' ? lookup.chapter : null;
      syncSidebar();

      const q = lookup.query.trim().toLowerCase();
      const rows = filtered();
      const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
      lookup.page = Math.min(lookup.page, pages);
      syncLookupUrl();
      const start = (lookup.page - 1) * PAGE_SIZE;
      const slice = rows.slice(start, start + PAGE_SIZE);
      const labels = { all: '全书词表', fav: '我的收藏', hard: '生词本', note: '带笔记词汇', custom: '自编释义词汇' };
      crumbTitle.textContent = labels[lookup.scope] || ('第 ' + pad2(S.chapterNo.get(lookup.chapter)) + ' 章 · ' + S.chapterName.get(lookup.chapter));
      countEl.textContent = '·  ' + fmt(rows.length) + ' 词' + (q ? ' 匹配「' + lookup.query.trim() + '」' : '');

      const reviewLabels = { hard: '刷生词本 ', fav: '刷收藏 ', note: '刷笔记词 ', custom: '刷自编词 ' };
      const canReview = Boolean(reviewLabels[lookup.scope]) && rows.length > 0;
      reviewLink.hidden = !canReview;
      if (canReview) {
        reviewLink.href = '#/study?deck=' + lookup.scope;
        reviewLink.firstChild.textContent = reviewLabels[lookup.scope];
      }

      if (!rows.length) {
        topPager.hidden = true;
        listHost.replaceChildren(h('div', { class: 'list empty' },
          h('b', null, q ? '没有找到匹配的单词' : '当前列表为空'),
          q && lookup.scope !== 'all' ? h('button', { type: 'button', class: 'btn', style: 'margin-top:.85rem', onclick: () => { lookup.scope = 'all'; render(); } }, '在全书中搜索') : '换个筛选范围试试。'));
        pager.replaceChildren();
        return;
      }

      const showChapterChip = lookup.scope !== 'chapter';
      const m = S.masteryMap();
      const maskRowEn = lookup.hideWord;
      const tbody = h('tbody');
      slice.forEach((w, i) => {
        const note = S.noteOf(w).trim(), groups = S.meaningGroups(w), st = m[w.id] || '';
        const editM = h('button', { type: 'button', class: 'edit-inline', 'aria-label': maskRowEn ? '编辑当前词释义' : '编辑 ' + w.word + ' 释义', title: '编辑释义',
          onclick: e => { e.stopPropagation(); openMeaningEditor(w, () => render(), { maskWord: maskRowEn }); } }, icon('edit'));
        const editN = h('button', { type: 'button', class: 'edit-inline', 'aria-label': maskRowEn ? '编辑当前词笔记' : '编辑 ' + w.word + ' 笔记', title: note ? '编辑笔记' : '添加笔记',
          onclick: e => { e.stopPropagation(); openNoteEditor(w, () => render(), { maskWord: maskRowEn }); } }, icon('edit'));
        const chChip = showChapterChip ? h('button', { type: 'button', class: 'ch-chip', title: '仅查看该章词表',
          onclick: e => { e.stopPropagation(); lookup.chapter = w.chapter; lookup.scope = 'chapter'; lookup.page = 1; render(); } },
          pad2(S.chapterNo.get(w.chapter)) + ' ' + S.chapterName.get(w.chapter)) : null;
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
          S.opts.thumbs ? h('td', { class: 'thumb' }, w.imageUrl ? h('img', { src: S.mediaUrl(w.imageUrl), alt: '', loading: 'lazy', decoding: 'async' }) : null) : null,
          h('td', { class: 'a' }, speakerButton(w, '', { maskWord: maskRowEn })),
          h('td', { class: 'w' },
            h('button', { type: 'button', class: 'sr-only', onclick: e => { e.stopPropagation(); openRowDetail(); } }, maskRowEn ? '查看词条详情' : '查看 ' + w.word + ' 详情'),
            h('div', { class: 'w-line' }, h('b', { lang: 'en' }, highlight(w.word, q)), st ? h('span', { class: 'dot ' + st }) : null),
            h('small', { lang: 'en' }, w.ipa || '', chChip)),
          h('td', { class: 'm' }, h('div', { class: 'cell-inline' },
            h('span', { class: 'txt' }, groups.length ? groups.map((g, k) => [k ? '　' : '', g.pos ? h('span', { class: 'pos' }, g.pos) : null, highlight(g.text, q)]) : '—'), editM)),
          h('td', { class: 'note' }, h('div', { class: 'cell-inline' },
            note ? h('span', { class: 'note-txt' }, highlight(note, q)) : h('span', { style: 'color:var(--faint);font-size:.8rem' }, '—'), editN)),
          h('td', { class: 'f' }, favButton(w, '', null, { maskWord: maskRowEn })),
          h('td', { class: 'go' }, icon('right', 'sm')));
        tbody.append(tr);
      });
      listHost.replaceChildren(h('div', { class: 'list' + (lookup.hideMeaning ? ' mask-m' : '') + (lookup.hideWord ? ' mask-w' : '') },
        h('table', null,
          h('caption', { class: 'sr-only' }, '词汇表'),
          h('thead', null, h('tr', null,
            h('th', null, '#'),
            S.opts.thumbs ? h('th', null, '配图') : null,
            h('th', null, h('span', { class: 'sr-only' }, '发音')),
            h('th', null, '单词'), h('th', null, '中文释义'), h('th', null, '个人笔记'),
            h('th', null, h('span', { class: 'sr-only' }, '收藏')), h('th', null, h('span', { class: 'sr-only' }, '详情')))),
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
    render();
    lookupRender = render;
    return () => { clearTimeout(timer); lookupRender = null; onLookupSlash = null; };
  };

  // ================= DETAIL DIALOG =================
  let ctx = { list: [], i: 0, maskWord: false, maskMeaning: false }, noteDirty = false, noteSavePromise = null, returnFocus = null, detailUnsubPlay = null;
  function openDetail(list, i, maskOpts = {}) {
    returnFocus = document.activeElement;
    ctx = { list, i, maskWord: Boolean(maskOpts.maskWord), maskMeaning: Boolean(maskOpts.maskMeaning) };
    renderDetail();
    if (!detailDlg.open) detailDlg.showModal();
  }
  async function saveNoteIfDirty() {
    if (noteSavePromise) return noteSavePromise;
    if (!noteDirty) return true;
    const box = detailDlg.querySelector('.note-box'), w = ctx.list[ctx.i];
    if (!box || !w) { noteDirty = false; return true; }
    noteDirty = false;
    noteSavePromise = (async () => {
      try { await S.saveNote(w, box.value); toast('笔记已保存'); return true; }
      catch (e) { noteDirty = true; toast(e.message || '笔记保存失败'); return false; }
      finally { noteSavePromise = null; }
    })();
    return noteSavePromise;
  }
  function renderDetail() {
    detailUnsubPlay?.(); detailUnsubPlay = null;
    noteDirty = false;
    const w = ctx.list[ctx.i], total = ctx.list.length, img = S.mediaUrl(w.imageUrl), def = S.definitionEn(w), collocs = S.collocationsOf(w);
    const mState = S.masteryMap()[w.id] || '';
    const noteBox = h('textarea', { class: 'note-box', 'aria-label': '我的笔记', maxlength: '5000', placeholder: `写下联想、搭配或易错点…（${MOD}+Enter 立刻保存，离开自动保存）` });
    noteBox.value = S.noteOf(w);
    const saved = h('span', null, noteBox.value.trim() ? '已保存' : '');
    noteBox.addEventListener('input', () => { noteDirty = true; saved.textContent = '未保存'; });
    noteBox.addEventListener('keydown', async e => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        if (await saveNoteIfDirty()) { S.sfx('star'); saved.textContent = noteBox.value.trim() ? '已保存' : ''; }
      }
    });
    noteBox.addEventListener('blur', async () => { if (await saveNoteIfDirty()) saved.textContent = noteBox.value.trim() ? '已保存' : ''; });
    const closeBtn = h('button', { type: 'button', class: 'icon-btn d-close' + (img ? '' : ' plain'), 'aria-label': '关闭', onclick: () => detailDlg.close() }, icon('close'));
    const editMeaningBtn = h('button', { type: 'button', class: 'edit-inline', 'aria-label': '编辑中文释义', title: '编辑中文释义', onclick: () => openMeaningEditor(w, () => renderDetail()) }, icon('edit'));
    const dSrs = h('div', { class: 'd-srs-bar' },
      h('span', { class: 'label', style: 'margin:0' }, '熟悉度标记'),
      h('div', { class: 'srs-group', role: 'group', 'aria-label': '标记熟悉度' },
        [['again', '不认识', '1'], ['vague', '模糊', '2'], ['good', '已掌握', '3']].map(([r, label, k]) =>
          h('button', { type: 'button', class: 'srs-chip', 'data-r': r, 'data-sfx': 'none', 'aria-pressed': String(mState === r), title: label + '（' + k + '）', onclick: () => rateDetailWord(w, r) },
            h('span', { class: 's-dot', 'aria-hidden': 'true' }), label, h('kbd', null, k))),
        mState ? h('button', { type: 'button', class: 'btn quiet', style: 'height:30px;padding:0 .5rem;font-size:.75rem', title: '清除熟悉度标记', onclick: () => { S.clearWordRating(w.id); S.sfx('tap'); toast('已清除熟悉度标记'); syncSidebar(); renderDetail(); } }, '清除') : null));

    const dPlayLbl = h('span', { class: 'lbl' }, '');
    const dPlayBtn = h('button', { type: 'button', class: 'btn primary', 'data-sfx': 'none', style: 'height:32px;padding:0 .85rem;margin-left:.3rem',
      onclick: () => { if (S.isPlaying) S.stopAudio(); else S.playWord(w); } }, icon('play', 'sm'), dPlayLbl);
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
        h('div', { class: 'entry-meta' }, h('span', { class: 'plate' }, 'Ch ' + pad2(S.chapterNo.get(w.chapter)) + ' · ' + S.chapterName.get(w.chapter))),
        h('div', { class: 'headword-row' }, h('h2', { class: 'headword', id: 'd-word', lang: 'en' }, w.word), favButton(w, '', null, { maskWord: ctx.maskWord })),
        h('div', { class: 'pron' }, ipaNodes(w), dPlayBtn),
        h('div', { class: 'meaning-row' }, meaningNode(w), editMeaningBtn),
        def ? h('p', { class: 'def', lang: 'en' }, ctx.maskWord ? blankWord(def, w.word) : def) : null,
        collocs.length ? h('div', { class: 'colloc-inline' },
          h('p', { class: 'label' }, '雅思高频搭配'),
          h('ul', { class: 'colloc-list' }, collocs.slice(0, 3).map(c => h('li', null, h('b', { lang: 'en' }, ctx.maskWord ? blankWord(c.en, w.word) : c.en), h('span', { class: 'zh' }, c.zh))))) : null,
        w.exampleEn ? [h('hr', { class: 'rule' }), h('p', { class: 'label' }, '例句'),
          h('blockquote', { class: 'example' }, h('p', { class: 'en', lang: 'en' }, ctx.maskWord ? blankWord(w.exampleEn, w.word) : w.exampleEn), w.exampleZh ? h('p', { class: 'zh' }, w.exampleZh) : null)] : null,
        dSrs,
        h('p', { class: 'label', style: 'margin-top:1.05rem' }, '我的笔记'), noteBox,
        h('div', { class: 'note-row' }, saved, h('a', { href: '#/study?w=' + encodeURIComponent(w.id), onclick: () => detailDlg.close() }, '在学习页打开 →')));
    if (dBlurCls) {
      dBody.addEventListener('click', e => {
        if (e.target.closest('button, a, input, textarea')) return;
        const target = e.target.closest('.headword, .pron, .meaning-row, .def, .colloc-list li, .example');
        if (target) target.classList.toggle('is-peek');
      });
    }
    const scroller = h('div', { class: 'd-scroll', tabindex: '-1', style: 'outline:none' },
      img ? h('div', { class: 'd-hero' }, h('div', { class: 'd-hero-bg', style: `background-image:url("${img}")` }), h('img', { src: img, alt: ctx.maskWord ? '配图' : w.word + ' 配图', decoding: 'async', onclick: () => openLightbox(w, { maskWord: ctx.maskWord, maskMeaning: ctx.maskMeaning }), style: 'cursor:zoom-in' }), closeBtn)
        : h('div', { class: 'd-topbar' }, h('p', { class: 'eyebrow' }, S.chapterName.get(w.chapter)), closeBtn),
      dBody);

    detailDlg.replaceChildren(
      scroller,
      h('div', { class: 'd-foot' },
        h('button', { type: 'button', class: 'btn quiet', 'data-sfx': 'none', disabled: ctx.i === 0, onclick: () => stepDetail(-1) }, icon('left', 'sm'), '上一词'),
        h('span', { class: 'pos-btn num', style: 'pointer-events:none' }, h('b', null, String(ctx.i + 1)), ' / ' + total),
        h('button', { type: 'button', class: 'btn quiet', 'data-sfx': 'none', disabled: ctx.i >= total - 1, onclick: () => stepDetail(1) }, '下一词', icon('right', 'sm'))));
    scroller.scrollTop = 0;
    requestAnimationFrame(() => scroller.focus({ preventScroll: true }));
  }
  function rateDetailWord(w, r) {
    const { state, goalReached, intervalLabel } = S.rateWord(w.id, r, false);
    S.sfx(goalReached ? 'celebrate' : state);
    toast(goalReached ? '今日学习目标已达成！' : r === 'again' ? '已标为不认识 · 10分钟后复习' : r === 'vague' ? '已标为模糊 · 12小时后复习' : '已掌握 · ' + intervalLabel);
    syncSidebar(); renderDetail();
  }
  async function stepDetail(d) {
    const next = ctx.i + d;
    if (next < 0 || next >= ctx.list.length) return;
    if (!(await saveNoteIfDirty())) return;
    S.stopAudio(); S.sfx('flip'); ctx.i = next; renderDetail();
  }
  detailDlg.addEventListener('keydown', e => {
    if (e.target.closest('textarea, input') || e.metaKey || e.ctrlKey || editorDlg.open) return;
    const w = ctx.list[ctx.i];
    if (e.key === 'ArrowLeft') stepDetail(-1);
    else if (e.key === 'ArrowRight') stepDetail(1);
    else if (e.key === ' ' && w) { e.preventDefault(); if (S.isPlaying) S.stopAudio(); else S.playWord(w); }
    else if (['1', '2', '3'].includes(e.key) && w) {
      e.preventDefault();
      rateDetailWord(w, e.key === '1' ? 'again' : e.key === '2' ? 'vague' : 'good');
    }
  });
  detailDlg.addEventListener('click', e => { if (e.target === detailDlg) detailDlg.close(); });
  detailDlg.addEventListener('close', () => {
    detailUnsubPlay?.(); detailUnsubPlay = null;
    S.stopAudio();
    saveNoteIfDirty().finally(() => { lookupRender?.(); });
    if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
    returnFocus = null;
  });

  // ================= MINE DASHBOARD =================
  function openBackupConfirm(parsed, onImported) {
    const { data, summary } = parsed;
    editorDlg.replaceChildren(
      h('div', { class: 'dlg-head' },
        h('div', null, h('p', { class: 'eyebrow' }, 'Backup Preview'), h('h2', { id: 'ed-title' }, '确认合并导入备份')),
        h('button', { type: 'button', class: 'icon-btn bare', 'aria-label': '关闭', onclick: () => editorDlg.close() }, icon('close'))),
      h('div', { class: 'ed-body' },
        h('p', { style: 'margin:0;font-size:.88rem;color:var(--ink-2);line-height:1.6' },
          (summary.exportedAt ? `备份导出日期：${summary.exportedAt}。` : '') + '导入将与当前本地数据安全合并，包含以下内容：'),
        h('div', { class: 'stats', style: 'grid-template-columns:repeat(4,1fr)' },
          h('div', { class: 'stat' }, h('b', { class: 'num' }, String(summary.notes)), h('span', null, '笔记')),
          h('div', { class: 'stat' }, h('b', { class: 'num' }, String(summary.meanings)), h('span', null, '自编释义')),
          h('div', { class: 'stat' }, h('b', { class: 'num' }, String(summary.favorites)), h('span', null, '收藏')),
          h('div', { class: 'stat' }, h('b', { class: 'num' }, String(summary.mastery)), h('span', null, '掌握记录')))),
      h('div', { class: 'ed-foot' },
        h('span', { class: 'ed-hint' }, '建议导入前先导出一份当前备份'),
        h('div', { class: 'right' },
          h('button', { type: 'button', class: 'btn', onclick: () => editorDlg.close() }, '取消'),
          h('button', { type: 'button', class: 'btn primary', 'data-sfx': 'none', onclick: async () => {
            try { await S.applyBackupData(data); editorDlg.close(); syncThemeBtn(); S.sfx('celebrate'); toast('备份已合并恢复'); onImported?.(); }
            catch (err) { S.sfx('error'); toast('导入失败：' + (err.message || '格式错误')); }
          } }, '确认导入'))));
    editorDlg.showModal();
  }

  routes.mine = () => {
    activeChapterId = null;
    syncSidebar();

    const saved = S.ls.get(S.POS_KEY, null), cur = saved && S.byId.get(saved.id);
    const favs = [...S.favSet()].map(id => S.byId.get(id)).filter(Boolean);
    const dueCount = S.dueWords().length, hardCount = S.hardWords().length;
    const p = S.progress(), seen = S.chapters.reduce((sum, c) => sum + S.seenCount(p, c.id), 0);
    const pct = S.words.length ? seen / S.words.length * 100 : 0;
    const noteCount = S.countAllNotes(), meaningCount = S.countCustomMeanings();
    const ms = S.masteryStats();

    // Standard 7-row (Mon–Sun) × 12-week calendar heatmap (84 days aligned to weekday)
    const act = S.ls.get(S.ACT_KEY, {}) || {};
    const todayDow = (new Date().getDay() + 6) % 7; // Mon=0..Sun=6
    const totalSlots = 11 * 7 + (todayDow + 1);
    const cells = [];
    let activeDays84 = 0, totalOps84 = 0;
    for (let d = totalSlots - 1; d >= 0; d--) {
      const k = S.todayKey(d), n = act[k] || 0;
      if (n > 0) { activeDays84++; totalOps84 += n; }
      const lvl = n >= 20 ? 4 : n >= 10 ? 3 : n >= 4 ? 2 : n >= 1 ? 1 : 0;
      const tip = `${k} · 已学 ${n} 词`;
      cells.push(h('span', { class: 'hm-cell', 'data-l': String(lvl), 'data-tip': tip, title: tip, 'aria-label': tip }));
    }

    const refreshMine = () => route(true);
    const segOf = (items, curVal, onPick, silent = false) => {
      const grp = h('div', { class: 'seg compact' });
      const btns = items.map(([v, lbl, tip]) => {
        const b = h('button', {
          type: 'button', 'data-sfx': silent ? 'none' : null, title: tip || null,
          'aria-pressed': String(curVal === v),
          onclick: () => {
            onPick(v);
            S.saveOpts();
            btns.forEach(([bv, el]) => el.setAttribute('aria-pressed', String(bv === v)));
            syncSidebar();
          }
        }, lbl);
        return [v, b];
      });
      grp.append(...btns.map(([, el]) => el));
      return grp;
    };

    const zhSwitch = h('input', { type: 'checkbox', checked: S.opts.zh, 'aria-label': '试听时朗读中文释义', onchange: e => { S.opts.zh = e.target.checked; S.saveOpts(); S.sfx(S.opts.zh ? 'toggleOn' : 'toggleOff'); toast(S.opts.zh ? '已开启中文朗读' : '已关闭中文朗读'); } });
    const sfxSwitch = h('input', { type: 'checkbox', 'data-sfx-switch': '1', checked: S.opts.sfx !== false, 'aria-label': '交互点击与按键音效', onchange: e => { S.opts.sfx = e.target.checked; S.saveOpts(); syncSfxBtn(); if (S.opts.sfx) S.sfx('toggleOn', true); toast(S.opts.sfx ? '已开启点击与按键音效' : '已关闭点击与按键音效'); } });

    const favStatVal = h('b', { class: 'num' }, String(favs.length));
    const pctOf = n => ms.total ? (n / ms.total * 100).toFixed(2) + '%' : '0%';
    const masteryBar = h('div', { class: 'mastery-bar-wrap' },
      h('div', { class: 'mastery-bar-head' },
        h('span', null, '全书掌握分布'),
        h('span', { class: 'num' }, '已览 ', h('b', null, fmt(seen)), ' / ' + fmt(S.words.length) + ' 词')),
      h('div', { class: 'mastery-track', 'aria-label': '全书掌握分布进度条' },
        h('span', { class: 'mb-good', style: 'width:' + pctOf(ms.good), title: '已掌握 ' + ms.good }),
        h('span', { class: 'mb-vague', style: 'width:' + pctOf(ms.vague), title: '模糊 ' + ms.vague }),
        h('span', { class: 'mb-again', style: 'width:' + pctOf(ms.again), title: '不认识 ' + ms.again })),
      h('div', { class: 'mastery-legend num' },
        h('span', null, h('i', { style: 'background:var(--accent)' }), '已掌握 ', h('b', null, String(ms.good))),
        h('span', null, h('i', { style: 'background:var(--gold)' }), '模糊 ', h('b', null, String(ms.vague))),
        h('span', null, h('i', { style: 'background:var(--coral)' }), '不认识 ', h('b', null, String(ms.again))),
        h('span', null, h('i', { style: 'background:var(--paper-3);border:1px solid var(--line-2)' }), '未标记 ', fmt(ms.fresh))));

    view.append(
      h('header', { class: 'topbar two-col' },
        h('div', { class: 'crumb' }, makeSidebarToggle(), makeHomeBtn(), h('h1', null, '我的学习数据'), h('span', { class: 'crumb-sub' }, `·  连续学习 ${S.streakDays()} 天 · 今日已学 ${S.todayCount()} 词`)),
        h('div', { class: 'top-actions' },
          h('button', { type: 'button', class: 'btn', onclick: () => openTheater(cur?.chapter || S.chapters[0].id, cur?.id) }, icon('cinema', 'sm'), '沉浸连播剧场'))),
      h('div', { class: 'page-pad' },
        h('div', { class: 'mine-grid' },
          h('section', { class: 'panel' },
            h('h2', null, '正在学习'),
            h('div', { class: 'book' },
              h('div', { class: 'cover', 'aria-hidden': 'true' }, h('b', null, 'IELTS'), h('small', null, '雅思词汇真经')),
              h('div', null,
                h('h3', null, '雅思词汇真经'),
                h('p', { class: 'sub num' }, `${S.chapters.length} 章 · ${fmt(S.words.length)} 词 · 图文双语 · 全词高频搭配`),
                h('div', { class: 'cont' },
                  cur ? h('a', { class: 'btn primary', href: '#/study?w=' + encodeURIComponent(cur.id) }, '继续学习', icon('arrow', 'sm'))
                    : h('a', { class: 'btn primary', href: '#/study?c=' + S.chapters[0].id }, '从第 1 章开始', icon('arrow', 'sm')),
                  dueCount ? h('a', { class: 'btn', href: '#/study?deck=due' }, `今日复习（${dueCount}）`) : null,
                  hardCount ? h('a', { class: 'btn', href: '#/study?deck=hard' }, `刷生词本（${hardCount}）`) : null,
                  cur ? h('small', null, '上次：', h('a', { href: '#/study?w=' + encodeURIComponent(cur.id), style: 'text-decoration:none;font-weight:600' }, h('b', { lang: 'en' }, cur.word), ' · ' + S.chapterName.get(cur.chapter))) : null))),
            h('div', { class: 'ring-row' },
              progressRing(pct, 64),
              h('div', { class: 'heat-wrap' },
                h('div', { class: 'heat-head' },
                  h('span', null, '近 12 周学习热力 · 活跃 ', h('b', { class: 'num' }, String(activeDays84)), ' 天 · 累计 ', h('b', { class: 'num' }, fmt(totalOps84)), ' 词'),
                  h('span', { class: 'hm-legend', 'aria-hidden': 'true' }, '少 ', [0, 1, 2, 3, 4].map(l => h('i', { class: 'hm-cell', 'data-l': String(l) })), ' 多')),
                h('div', { class: 'hm-cal-row' },
                  h('div', { class: 'hm-days', 'aria-hidden': 'true' }, h('span', null, '一'), h('span', null, ''), h('span', null, '三'), h('span', null, ''), h('span', null, '五'), h('span', null, ''), h('span', null, '日')),
                  h('div', { class: 'heatmap', 'aria-label': '近 12 周学习活跃热力图' }, cells)))),
            masteryBar),

          h('section', { class: 'panel' },
            h('h2', null, '数据概览'),
            h('div', { class: 'stats' },
              h('a', { class: 'stat', href: '#/study?deck=due' }, h('b', { class: 'num' }, String(dueCount)), h('span', null, '今日到期')),
              h('a', { class: 'stat', href: '#/lookup?scope=hard' }, h('b', { class: 'num' }, String(hardCount)), h('span', null, '生词本')),
              h('a', { class: 'stat', href: '#/lookup?scope=fav' }, favStatVal, h('span', null, '收藏')),
              h('a', { class: 'stat', href: '#/lookup?scope=note' }, h('b', { class: 'num' }, String(noteCount)), h('span', null, '笔记')),
              h('a', { class: 'stat', href: '#/lookup?scope=custom' }, h('b', { class: 'num' }, String(meaningCount)), h('span', null, '自编释义'))),
            h('h2', { style: 'margin-top:1.3rem' }, '学习与播放设置'),
            h('div', { class: 'settings' },
              h('div', { class: 'setting' }, h('span', null, '每日学习目标', h('small', null, '精读、听读、拼写、测验或标记均自动计入')), segOf([[15, '15 词'], [30, '30 词'], [50, '50 词'], [100, '100 词']], S.opts.dailyGoal, v => { S.opts.dailyGoal = v; })),
              h('div', { class: 'setting' }, h('span', null, '切词自动朗读', h('small', null, '切到下一词时自动播放发音')), segOf([['off', '关'], ['en', '读英文'], ['both', '读中英']], S.opts.autoSpeak ?? 'en', v => { S.opts.autoSpeak = v; })),
              h('label', { class: 'setting', 'data-sfx': 'none' }, h('span', null, '试听时朗读中文', h('small', null, '先读英文，再读中文释义')), h('span', { class: 'switch' }, zhSwitch)),
              h('label', { class: 'setting', 'data-sfx': 'none' }, h('span', null, '点击与按键音效', h('small', null, 'MIT 实录多采样与五声音阶混合引擎')), h('span', { class: 'switch' }, sfxSwitch)),
              h('div', { class: 'setting' }, h('span', null, '交互音色', h('small', null, '点击即试听')), segOf(S.SFX_STYLES.map(s => [s.id, s.name, s.desc]), S.opts.sfxStyle || 'topre', v => { S.opts.sfxStyle = v; S.opts.sfx = true; syncSfxBtn(); S.previewSfx(v); }, true)),
              h('div', { class: 'setting' }, h('span', null, '交互音效音量'), segOf([[0.25, '25%'], [0.5, '50%'], [0.75, '75%'], [1, '100%']], typeof S.opts.sfxVolume === 'number' ? S.opts.sfxVolume : 0.75, v => { S.opts.sfxVolume = v; S.opts.sfx = true; syncSfxBtn(); S.previewSfx(S.opts.sfxStyle); }, true)),
              h('div', { class: 'setting' }, h('span', null, '默认朗读语速'), segOf([[0.75, '0.75×'], [1, '1.0×'], [1.25, '1.25×'], [1.5, '1.5×']], S.opts.rate, v => { S.opts.rate = v; })),
              h('div', { class: 'setting' }, h('span', null, '发音与词表体例', h('small', null, '美式音标与 Jenny 发音 · 词头以《雅思词汇真经》英式拼写为主，雅思听力高频英美异读词已在词卡旁附注英音'))))),

          h('section', { class: 'panel span-2' },
            h('h2', null, '22 章浏览与掌握总览'),
            h('div', { class: 'ch-matrix' }, S.chapters.map((c, i) => {
              const tot = S.byChapter.get(c.id).length, sn = S.seenCount(p, c.id), mastered = S.masteredCountIn(c.id);
              return h('a', { class: 'cm-card', href: '#/study?c=' + encodeURIComponent(c.id) },
                h('div', { class: 'cm-top' }, h('b', null, pad2(i + 1) + ' ' + c.name), h('small', { class: 'num' }, mastered ? `${sn}/${tot} · ${mastered} 掌握` : `${sn}/${tot}`)),
                h('div', { class: 'cm-bar' }, h('span', { style: 'width:' + (sn / tot * 100).toFixed(1) + '%' })));
            }))),

          (() => {
            const FAV_INIT = 60;
            let favItems = [...favs];
            let favExpanded = false;
            const favTitle = h('h2', null, '收藏词汇 · ' + favItems.length);
            const favReviewLink = h('a', { class: 'btn', style: 'height:28px;font-size:.78rem;padding:0 .68rem', href: '#/study?deck=fav', hidden: !favItems.length }, '刷收藏词卡', icon('arrow', 'sm'));
            const favBody = h('div');
            const renderFavPanel = () => {
              favTitle.textContent = '收藏词汇 · ' + favItems.length;
              favReviewLink.hidden = !favItems.length;
              if (!favItems.length) {
                favBody.replaceChildren(h('p', { class: 'sub', style: 'margin:0' }, '还没有收藏。学习时点单词旁的星标（或按 S 键），就会出现在这里。'));
                return;
              }
              const shown = favExpanded ? favItems : favItems.slice(0, FAV_INIT);
              const ul = h('ul', { class: 'fav-list' }, shown.map(w =>
                h('li', { class: 'fav-item' },
                  h('a', { href: '#/study?w=' + encodeURIComponent(w.id) }, h('b', { lang: 'en' }, w.word), h('span', null, S.plainMeaning(w))),
                  h('span', { class: 'fav-acts' },
                    speakerButton(w, '试听 ' + w.word),
                    h('button', { type: 'button', class: 'icon-btn bare', 'data-sfx': 'none', 'aria-label': '取消收藏 ' + w.word, title: '取消收藏',
                      onclick: () => {
                        S.toggleFav(w.id); S.sfx('unstar'); toast('已取消收藏 ' + w.word);
                        favItems = favItems.filter(x => x.id !== w.id);
                        favStatVal.textContent = String(favItems.length);
                        syncSidebar();
                        renderFavPanel();
                      } }, icon('close', 'xs'))))));
              const moreBtn = !favExpanded && favItems.length > FAV_INIT
                ? h('button', { type: 'button', class: 'btn quiet', style: 'margin-top:.85rem', onclick: () => { favExpanded = true; renderFavPanel(); } }, `展开其余 ${favItems.length - FAV_INIT} 个收藏`)
                : null;
              favBody.replaceChildren(ul, moreBtn);
            };
            renderFavPanel();
            return h('section', { class: 'panel span-2' },
              h('div', { class: 'fav-head' }, favTitle, favReviewLink),
              favBody);
          })(),

          h('section', { class: 'panel span-2 legacy' },
            h('div', null,
              h('p', { style: 'color:var(--ink);font-weight:600;margin-bottom:.15rem' }, '数据主权与导出'),
              h('p', null, '支持全量 JSON 备份恢复（导入前展示摘要预览），以及一键导出 Markdown 笔记与 Anki 词表。')),
            h('div', { class: 'backup-actions' },
              h('button', { type: 'button', class: 'btn primary', onclick: () => { S.exportAllBackup(); toast('已导出全量 JSON 备份'); } }, icon('download', 'sm'), '导出全部备份'),
              h('label', { class: 'btn', style: 'cursor:pointer' },
                icon('upload', 'sm'), '导入备份',
                h('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: async e => {
                  const f = e.target.files?.[0]; e.target.value = '';
                  if (!f) return;
                  try { const parsed = await S.parseBackupFile(f); openBackupConfirm(parsed, () => refreshMine()); }
                  catch (err) { S.sfx('error'); toast('读取备份失败：' + (err.message || '格式错误')); }
                } })),
              h('button', { type: 'button', class: 'btn', onclick: () => { const n = S.exportNotesMarkdown(); toast(n ? `已导出 Markdown 笔记（${n} 词）` : '当前还没有笔记、生词或收藏，无需导出'); } }, '导出笔记 .md'),
              h('button', { type: 'button', class: 'btn', onclick: () => { const n = S.exportAnkiCsv(); toast(n ? `已导出 Anki 词表（${n} 词）` : '当前还没有笔记、生词或收藏，无需导出'); } }, '导出 Anki .csv'),
              h('a', { class: 'btn quiet', href: '../v30/?section=library', title: '前往旧版 v30 独立界面（离线缓存包仅作用于旧版）' }, '旧版 v30 入口', icon('external', 'sm')))))));
  };

  // ================= GLOBAL SHORTCUTS, SFX & THEME =================
  // Release sticky focus after pointer clicks (in capture phase so even buttons calling e.stopPropagation() blur cleanly!)
  document.addEventListener('click', e => {
    if (e.detail <= 0) return;
    const el = e.target.closest?.('button, a, [role="button"]');
    if (!el || el.disabled || el.closest('dialog')) return;
    queueMicrotask(() => { if (document.activeElement === el) el.blur(); });
  }, { capture: true, passive: true });

  document.addEventListener('click', e => {
    const el = e.target.closest?.('button, a, [role="button"], .sp-item');
    if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return;
    if (el.closest('[data-sfx="none"]')) return;
    S.sfx('tap');
  }, { passive: true });

  document.addEventListener('keydown', e => {
    const anyBlockingDlg = detailDlg.open || editorDlg.open || theaterDlg.open || lightboxDlg.open || shortcutsDlg.open;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      if (anyBlockingDlg) return;
      e.preventDefault(); S.sfx('tap');
      if (spotlightDlg.open) spotlightDlg.close();
      else openSpotlight();
    }
    else if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.target.closest?.('input, textarea, select') && !detailDlg.open && !editorDlg.open && !spotlightDlg.open && !theaterDlg.open && !lightboxDlg.open) {
      e.preventDefault(); S.sfx('tap'); openShortcuts();
    }
    else if (e.key === '[' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.target.closest?.('input, textarea, select') && !anyBlockingDlg && !spotlightDlg.open) {
      e.preventDefault(); S.opts.sidebar = S.opts.sidebar === false; S.saveOpts(); syncShellSidebar(); S.sfx(S.opts.sidebar ? 'toggleOn' : 'toggleOff');
    }
    else if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.target.closest?.('input, textarea, select') && !anyBlockingDlg && !spotlightDlg.open) {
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
    themeBtn.setAttribute('aria-pressed', String(dark));
    themeBtn.setAttribute('aria-label', dark ? '切换日间模式' : '切换夜间模式');
    themeBtn.title = dark ? '切换日间模式' : '切换夜间模式';
  }
  syncThemeBtn();
  themeBtn.addEventListener('click', () => {
    const root = document.documentElement;
    const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
    S.sfx(next === 'dark' ? 'toggleOff' : 'toggleOn');
    root.classList.add('theme-switching');
    root.dataset.theme = next;
    try { localStorage.setItem('cijian.theme.v1', next); } catch (_) {}
    document.querySelector('meta[name="theme-color"]').setAttribute('content', next === 'dark' ? '#0e0e0d' : '#f7f6f2');
    syncThemeBtn();
    void root.offsetWidth;
    requestAnimationFrame(() => root.classList.remove('theme-switching'));
  });
  window.addEventListener('hashchange', () => route());

  syncShellSidebar();
  S.loadData().then(() => {
    syncSidebar(); route();
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === '127.0.0.1' || location.hostname === 'localhost')) {
      navigator.serviceWorker.register('../sw.js').catch(() => {});
    }
  }).catch(err => {
    const bootEl = document.getElementById('boot');
    const extra = location.protocol === 'file:' ? h('a', { href: '../vocabulary.html', style: 'margin-left:.6rem' }, '打开离线单页词表 →') : null;
    bootEl.replaceWith(h('div', { class: 'boot', style: 'flex-wrap:wrap;max-width:40rem;margin:0 auto;padding:7rem 1.5rem;text-align:center' },
      (err.message || '载入失败') + '。', h('a', { href: location.href }, '重试'), extra));
  });
})();
