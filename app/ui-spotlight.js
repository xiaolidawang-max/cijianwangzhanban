(() => {
  'use strict';

  const SVGNS = 'http://www.w3.org/2000/svg';
  const isMac = /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);
  const MOD = isMac ? '⌘' : 'Ctrl';

  let hooks = {};
  let dlgBound = false;
  let unsubPlay = null;
  let playingWordId = null;
  let richCache = new Map();
  let richCacheWordsLen = 0;

  function store() {
    return window.CijianStore;
  }

  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'value') el.value = String(v);
      else if (k === 'checked') el.checked = Boolean(v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : String(v));
    }
    append(el, kids);
    return el;
  }

  function append(el, kids) {
    for (const kid of kids.flat(Infinity)) {
      if (kid == null || kid === false || kid === true) continue;
      el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
  }

  function replaceKids(el, ...kids) {
    el.replaceChildren();
    append(el, kids);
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

  function eqBars() {
    return h('span', { class: 'eq', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'));
  }

  function fmt(n) {
    return Number(n || 0).toLocaleString('en-US');
  }

  function escRe(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function highlightTokens(text, tokens) {
    const src = String(text || '');
    if (!src || !tokens || !tokens.length) return src;
    const uniq = [...new Set(tokens.filter(Boolean))].sort((a, b) => b.length - a.length);
    if (!uniq.length) return src;
    const re = new RegExp('(' + uniq.map(escRe).join('|') + ')', 'ig');
    const out = [];
    let last = 0;
    let m;
    while ((m = re.exec(src)) !== null) {
      if (m.index > last) out.push(src.slice(last, m.index));
      out.push(h('mark', null, m[0]));
      last = m.index + m[0].length;
      if (!m[0].length) re.lastIndex++;
    }
    if (!out.length) return src;
    if (last < src.length) out.push(src.slice(last));
    return out;
  }

  function altsOf(S, w) {
    if (typeof S.altSpellingsOf === 'function') {
      const a = S.altSpellingsOf(w);
      return Array.isArray(a) ? a.filter(Boolean) : [];
    }
    return [];
  }

  function examplesOf(S, w) {
    if (typeof S.examplesOf === 'function') {
      const ex = S.examplesOf(w);
      if (Array.isArray(ex) && ex.length) return ex;
    }
    if (w.exampleEn) return [{ en: w.exampleEn, zh: w.exampleZh || '' }];
    return [];
  }

  function leechSetOf(S) {
    if (typeof S.leechWords === 'function') {
      return new Set((S.leechWords() || []).map(w => w.id));
    }
    const srs = typeof S.srsMap === 'function' ? S.srsMap() : {};
    const out = new Set();
    for (const [id, rec] of Object.entries(srs || {})) {
      if (rec && (rec.leech || (rec.lapses || 0) >= 4)) out.add(id);
    }
    return out;
  }

  function richBlob(S, w) {
    if (richCacheWordsLen !== S.words.length) {
      richCache = new Map();
      richCacheWordsLen = S.words.length;
    }
    let rec = richCache.get(w.id);
    if (!rec) {
      const alts = altsOf(S, w);
      const pm = S.plainMeaning(w) || '';
      const exSenses = S.plainExtras(w) || '';
      const def = S.definitionEn(w) || '';
      const cols = S.collocationsOf(w) || [];
      const exs = examplesOf(S, w);
      const note = (S.noteOf(w) || '').trim();
      const chNo = S.pad2(S.chapterNo.get(w.chapter) || 0);
      const chName = S.chapterName.get(w.chapter) || '';
      const chEn = S.chapterEn.get(w.chapter) || '';
      const full = [
        w.word,
        alts.join(' '),
        pm,
        exSenses,
        def,
        cols.map(c => c.en + ' ' + c.zh).join(' '),
        exs.map(e => (e.en || '') + ' ' + (e.zh || '')).join(' '),
        note,
        'ch' + chNo + ' ' + chName + ' ' + chEn
      ].join('\n').toLowerCase();
      rec = { alts, pm, exSenses, def, cols, exs, note, full };
      richCache.set(w.id, rec);
    }
    return rec;
  }

  ['wordspace-simple-meanings-change', 'wordspace-word-notes-change'].forEach(ev => {
    window.addEventListener(ev, () => { richCache = new Map(); });
  });

  // Bounded Damerau-Levenshtein distance for typo tolerance
  function editDistance(a, b, maxDist) {
    const la = a.length, lb = b.length;
    if (Math.abs(la - lb) > maxDist) return maxDist + 1;
    const prev2 = new Array(lb + 1).fill(0);
    const prev = new Array(lb + 1).fill(0);
    const curr = new Array(lb + 1).fill(0);
    for (let j = 0; j <= lb; j++) prev[j] = j;
    for (let i = 1; i <= la; i++) {
      curr[0] = i;
      let rowMin = curr[0];
      const ca = a.charCodeAt(i - 1);
      for (let j = 1; j <= lb; j++) {
        const cb = b.charCodeAt(j - 1);
        const cost = ca === cb ? 0 : 1;
        let val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
        if (i > 1 && j > 1 && ca === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === cb) {
          val = Math.min(val, prev2[j - 2] + 1);
        }
        curr[j] = val;
        if (val < rowMin) rowMin = val;
      }
      if (rowMin > maxDist) return maxDist + 1;
      for (let j = 0; j <= lb; j++) {
        prev2[j] = prev[j];
        prev[j] = curr[j];
      }
    }
    return prev[lb];
  }

  function fuzzySuggest(S, pool, token) {
    if (!/^[a-zA-Z\-']{3,24}$/.test(token)) return [];
    const q = token.toLowerCase();
    const maxDist = q.length <= 4 ? 1 : q.length <= 7 ? 2 : 3;
    const scored = [];
    for (const w of pool) {
      const wl = w.word.toLowerCase();
      let d = editDistance(q, wl, maxDist);
      for (const alt of altsOf(S, w)) {
        const da = editDistance(q, alt.toLowerCase(), maxDist);
        if (da < d) d = da;
      }
      if (d <= maxDist) {
        const prefixBonus = wl[0] === q[0] ? -0.25 : 0;
        scored.push({ w, score: d + prefixBonus + Math.abs(wl.length - q.length) * 0.08 });
      }
    }
    scored.sort((a, b) => a.score - b.score);
    return scored.slice(0, 5).map(x => x.w);
  }

  function navigateTo(hash) {
    if (typeof hooks.navigate === 'function') {
      hooks.navigate(hash);
      return;
    }
    if (location.hash === hash) window.dispatchEvent(new HashChangeEvent('hashchange'));
    else location.hash = hash;
  }

  function buildCommands(S) {
    const dueN = S.dueWords().length;
    const leechN = typeof S.leechWords === 'function' ? S.leechWords().length : leechSetOf(S).size;
    const hardN = S.hardWords().length;
    const favN = S.favSet().size;
    const isDark = document.documentElement.dataset.theme === 'dark';
    const sfxOn = S.opts.sfx !== false;
    const savedPos = S.ls.get(S.POS_KEY, null);
    const chParam = savedPos?.chapter ? '&c=' + encodeURIComponent(savedPos.chapter) : '';

    return [
      { id: 'mode-card', name: '词卡精读模式', sub: '一词一画、高频搭配、双语例句与熟悉度标记', keys: 'card study 词卡 精读 学习 首页 home', ic: 'book', run: () => navigateTo('#/study?mode=card' + chParam) },
      { id: 'mode-cloze', name: '语境挖空训练（Cloze）', sub: '结合真题搭配与双语例句进行语境填空回忆', keys: 'cloze blank 挖空 语境 填空 例句 c', ic: 'cloze', run: () => navigateTo('#/study?mode=cloze' + chParam) },
      { id: 'mode-typing', name: '拼写听写训练', sub: '支持跟打导学、机考盲打与字符级拼写病因诊断', keys: 'typing dictation 拼写 听写 打字 盲打 t', ic: 'keyboard', run: () => navigateTo('#/study?mode=typing' + chParam) },
      { id: 'mode-quiz', name: '四选一词汇速测', sub: '同章同词性智能干扰项与错题对比辨析', keys: 'quiz test 四选一 测验 速测 选择题 q', ic: 'quiz', run: () => navigateTo('#/study?mode=quiz' + chParam) },
      { id: 'mode-audio2zh', name: '纯听音辨义速测', sub: '隐藏词头与插画剧透，锤炼雅思听力瞬时反应', keys: 'audio listening 听音 听力 辨义 纯听', ic: 'headphones', run: () => navigateTo('#/study?mode=quiz&qtype=audio2zh' + chParam) },
      { id: 'deck-due', name: '开始今日到期复习', sub: dueN ? `当前有 ${dueN} 词到达最佳复习间隔` : 'SRS 间隔复习队列（当前已清空）', keys: 'due review srs 今日 复习 到期', ic: 'spark', badge: dueN ? `${dueN} 词` : '', run: () => navigateTo('#/study?deck=due') },
      { id: 'deck-leech', name: '顽固高频错词攻坚', sub: leechN ? `集中爆破 ${leechN} 个多次遗忘的顽固词` : '高频易忘词专项攻坚队列', keys: 'leech stubborn 顽固 错词 易错 高频 攻坚', ic: 'flame', badge: leechN ? `${leechN} 词` : '', run: () => navigateTo('#/study?deck=leech') },
      { id: 'deck-hard', name: '刷生词本队列', sub: hardN ? `共 ${hardN} 个「不认识 / 模糊」待巩固词` : '生词本队列', keys: 'hard difficult 生词 不认识 模糊', ic: 'bookmark', badge: hardN ? `${hardN} 词` : '', run: () => navigateTo('#/study?deck=hard') },
      { id: 'deck-fav', name: '刷我的收藏词汇', sub: favN ? `共收藏 ${favN} 个重点词汇` : '星标收藏词汇队列', keys: 'fav favorite star 收藏 星标', ic: 'star', badge: favN ? `${favN} 词` : '', run: () => navigateTo('#/study?deck=fav') },
      { id: 'theater', name: '进入沉浸连播剧场', sub: '全屏暗调舞台自动听读（快捷键 F）', keys: 'theater cinema autoplay 剧场 连播 沉浸 全屏 f', ic: 'cinema', run: () => {
        const hashQ = location.hash.includes('?') ? new URLSearchParams(location.hash.split('?')[1]) : null;
        const activeDeck = location.hash.startsWith('#/study') ? (hashQ?.get('deck') || '') : '';
        if (typeof hooks.openTheater === 'function') hooks.openTheater(savedPos?.chapter || S.chapters[0]?.id, savedPos?.id, activeDeck);
      } },
      { id: 'route-lookup', name: '打开全书词表检索', sub: `按范围、词性、掌握度浏览与批量自测 ${fmt(S.words.length)} 词`, keys: 'lookup table list 词表 检索 列表 全书', ic: 'list', run: () => navigateTo('#/lookup?scope=all') },
      { id: 'route-mine', name: '打开个人词汇掌握度驾驶舱', sub: '记忆金字塔、未来 14 天复习预测、顽固错词榜与设置', keys: 'mine dashboard stats cockpit 我的 数据 统计 驾驶舱 设置', ic: 'user', run: () => navigateTo('#/mine') },
      { id: 'toggle-theme', name: isDark ? '切换到日间纸韵模式' : '切换到夜间墨韵模式', sub: '当前外观：' + (isDark ? '夜间墨韵（Obsidian）' : '日间纸韵（Gallery Stone）'), keys: 'theme dark light 夜间 日间 暗黑 主题 模式 外观', ic: isDark ? 'sun' : 'moon', run: () => {
        if (typeof hooks.toggleTheme === 'function') hooks.toggleTheme();
        else document.getElementById('theme')?.click();
      } },
      { id: 'toggle-mask-en', name: S.opts.hideWord ? '关闭「遮挡英文词头」' : '开启「遮挡英文词头」自测', sub: '看中文释义与插画回忆英文拼写与发音', keys: 'mask hide english 遮英文 遮挡 自测 隐藏英文 h', ic: 'eye-off', run: () => {
        S.opts.hideWord = !S.opts.hideWord;
        S.saveOpts();
        if (location.hash.startsWith('#/study') || !location.hash) navigateTo(location.hash || '#/study');
      } },
      { id: 'toggle-mask-zh', name: S.opts.hideMeaning ? '关闭「遮挡中文释义」' : '开启「遮挡中文释义」自测', sub: '看英文词头与搭配检验瞬时词义理解', keys: 'mask hide chinese 遮中文 遮挡 自测 隐藏中文 h', ic: 'eye-off', run: () => {
        S.opts.hideMeaning = !S.opts.hideMeaning;
        S.saveOpts();
        if (location.hash.startsWith('#/study') || !location.hash) navigateTo(location.hash || '#/study');
      } },
      { id: 'toggle-sfx', name: sfxOn ? '静音点击与按键音效' : '开启点击与按键音效', sub: '实录静电容 / 机械茶轴 / 五声音阶触感反馈', keys: 'sfx sound mute 音效 静音 按键音 声音', ic: sfxOn ? 'sfx-off' : 'sfx-on', run: () => {
        if (typeof hooks.toggleSfx === 'function') hooks.toggleSfx();
        else document.getElementById('sfx-toggle')?.click();
      } },
      { id: 'export-backup', name: '一键导出全量 JSON 学习备份', sub: '包含掌握度、SRS 排期、收藏、个人笔记与自编释义', keys: 'backup export json 导出 备份 保存 数据', ic: 'download', run: () => {
        S.exportAllBackup();
        try { localStorage.setItem('cijian.lastBackupAt.v1', new Date().toISOString()); } catch (_) {}
      } },
      { id: 'open-print-vocab', name: '打开打印级极简离线词表', sub: '独立单页速览与纸质打印背诵视图（vocabulary.html）', keys: 'print sheet offline vocabulary 打印 印刷 极简 离线词表 单页', ic: 'print', run: () => {
        location.href = '../vocabulary.html';
      } },
      { id: 'open-shortcuts', name: '查看全站快捷键指南', sub: '键盘流全套操作速查表（快捷键 ?）', keys: 'shortcuts help keyboard 快捷键 帮助 键位 ?', ic: 'help', run: () => {
        if (typeof hooks.openShortcuts === 'function') hooks.openShortcuts();
        else document.getElementById('open-help')?.click();
      } }
    ];
  }

  const SCOPES = [
    { id: 'all', label: '全部', prefix: '' },
    { id: 'cmd', label: '命令', code: '>', prefix: '>' },
    { id: 'chapter', label: '章节', code: '#', prefix: '#' },
    { id: 'due', label: '到期', code: '@due', prefix: '@due ' },
    { id: 'leech', label: '顽固词', code: '@leech', prefix: '@leech ' },
    { id: 'hard', label: '生词', code: '@hard', prefix: '@hard ' },
    { id: 'fav', label: '收藏', code: '@fav', prefix: '@fav ' },
    { id: 'note', label: '笔记', code: '@note', prefix: '@note ' }
  ];

  function parseQuery(raw, pillScope) {
    const src = String(raw || '');
    const trimmed = src.trimStart();
    if (trimmed.startsWith('>')) {
      return { scope: 'cmd', query: trimmed.slice(1).trim(), explicitPrefix: true };
    }
    if (trimmed.startsWith('#')) {
      return { scope: 'chapter', query: trimmed.slice(1).trim(), explicitPrefix: true };
    }
    const atMatch = trimmed.match(/^@(due|leech|hard|fav|note)(?:\s+|$)(.*)$/i);
    if (atMatch) {
      return { scope: atMatch[1].toLowerCase(), query: (atMatch[2] || '').trim(), explicitPrefix: true };
    }
    return { scope: pillScope || 'all', query: src.trim(), explicitPrefix: false };
  }

  function getDlg() {
    return hooks.spotlightDlg || document.getElementById('spotlight');
  }

  function init(nextHooks = {}) {
    hooks = Object.assign({}, hooks, nextHooks);
    const dlg = getDlg();
    if (dlg && !dlgBound) {
      dlgBound = true;
      dlg.addEventListener('click', e => {
        if (e.target === dlg) close();
      });
      dlg.addEventListener('close', () => {
        richCacheWordsLen = store()?.words?.length || 0;
        if (unsubPlay) { unsubPlay(); unsubPlay = null; }
        playingWordId = null;
      });
    }
  }

  function close() {
    const dlg = getDlg();
    if (dlg?.open) dlg.close();
  }

  function open(initialQuery = '') {
    const S = store();
    const dlg = getDlg();
    if (!S || !dlg) return;

    let pillScope = 'all';
    let activeIdx = -1;
    let items = [];
    let currentWordPool = [];

    const input = h('input', {
      type: 'text',
      id: 'sp2-combobox-input',
      role: 'combobox',
      'aria-autocomplete': 'list',
      'aria-expanded': 'true',
      'aria-controls': 'sp2-listbox',
      'aria-label': '全局搜索单词、搭配、例句、笔记、章节或命令',
      placeholder: '搜中英词义、美式拼写、搭配、例句，或输入 > 命令 / # 章节…',
      autocomplete: 'off',
      autocapitalize: 'off',
      spellcheck: 'false',
      value: typeof initialQuery === 'string' ? initialQuery : ''
    });

    const clearBtn = h('button', {
      type: 'button',
      class: 'sp-clear',
      hidden: !input.value,
      'aria-label': '清空搜索输入',
      title: '清空',
      onclick: () => {
        input.value = '';
        pillScope = 'all';
        compute();
        input.focus();
      }
    }, icon('close', 'xs'));

    const escBtn = h('button', {
      type: 'button',
      class: 'sp-esc',
      'aria-label': '关闭搜索面板（Esc）',
      title: '关闭（Esc）',
      onclick: () => close()
    }, h('kbd', null, 'Esc'));

    const scopeBtns = new Map();
    const scopeBar = h('div', { class: 'sp2-scopes', role: 'toolbar', 'aria-label': '检索范围筛选' },
      SCOPES.map(sc => {
        const b = h('button', {
          type: 'button',
          class: 'sp2-scope-pill',
          tabindex: '-1',
          'aria-pressed': 'false',
          onclick: () => {
            const parsed = parseQuery(input.value, pillScope);
            if (parsed.explicitPrefix) {
              input.value = parsed.query;
            }
            pillScope = (pillScope === sc.id && sc.id !== 'all') ? 'all' : sc.id;
            compute();
            input.focus();
          }
        }, sc.code ? h('code', null, sc.code) : null, sc.label);
        scopeBtns.set(sc.id, b);
        return b;
      })
    );

    const listEl = h('ul', {
      id: 'sp2-listbox',
      class: 'sp-list',
      role: 'listbox',
      'aria-label': '搜索结果与命令'
    });

    const inContextPage = () => /^#\/(lookup|mine)\b/.test(location.hash);
    const footHint = h('span', null, '');
    const footCount = h('span', { class: 'num' }, '');

    function syncFooterHint() {
      footHint.textContent = inContextPage()
        ? `↑↓ 选择 · Tab 试听 · Enter 详情 · ⇧Enter 精读 · ${MOD}+S 收藏`
        : `↑↓ 选择 · Tab 试听 · Enter 直达 · > 命令 · ${MOD}+S 收藏`;
    }

    function wordsForScope(scope) {
      if (scope === 'due') return S.dueWords();
      if (scope === 'leech') {
        if (typeof S.leechWords === 'function') return S.leechWords();
        const lsSet = leechSetOf(S);
        return S.words.filter(w => lsSet.has(w.id));
      }
      if (scope === 'hard') return S.hardWords();
      if (scope === 'fav') {
        const f = S.favSet();
        return S.words.filter(w => f.has(w.id));
      }
      if (scope === 'note') return S.words.filter(w => (S.noteOf(w) || '').trim());
      return S.words;
    }

    function matchSnippet(w, rec, tokens) {
      if (!tokens.length) return null;
      const wl = w.word.toLowerCase();
      const pmLow = rec.pm.toLowerCase();
      // Check if every token already appeared in headword or primary Chinese meaning
      const allInPrimary = tokens.every(t => wl.includes(t) || pmLow.includes(t) || rec.alts.some(a => a.toLowerCase().includes(t)));
      if (allInPrimary) return null;

      for (const col of rec.cols) {
        const txt = col.en + (col.zh ? ' · ' + col.zh : '');
        const low = txt.toLowerCase();
        if (tokens.some(t => low.includes(t))) return { badge: '搭配', text: txt };
      }
      for (const ex of rec.exs) {
        const txt = (ex.en || '') + (ex.zh ? ' — ' + ex.zh : '');
        const low = txt.toLowerCase();
        if (tokens.some(t => low.includes(t))) return { badge: '例句', text: txt };
      }
      if (rec.note && tokens.some(t => rec.note.toLowerCase().includes(t))) {
        return { badge: '笔记', text: rec.note.replace(/\n+/g, ' / ') };
      }
      if (rec.exSenses && tokens.some(t => rec.exSenses.toLowerCase().includes(t))) {
        return { badge: '扩展', text: rec.exSenses };
      }
      if (rec.def && tokens.some(t => rec.def.toLowerCase().includes(t))) {
        return { badge: '英释', text: rec.def };
      }
      return null;
    }

    function matchedAlt(w, rec, tokens) {
      if (!rec.alts.length || !tokens.length) return '';
      const wl = w.word.toLowerCase();
      for (const alt of rec.alts) {
        const al = alt.toLowerCase();
        if (al !== wl && tokens.some(t => al.includes(t) && !wl.includes(t))) return alt;
      }
      return '';
    }

    function rankWord(w, rec, joined, tokens) {
      const wl = w.word.toLowerCase();
      if (wl === joined) return 0;
      if (rec.alts.some(a => a.toLowerCase() === joined)) return 1;
      if (wl.startsWith(joined)) return 2;
      if (rec.alts.some(a => a.toLowerCase().startsWith(joined))) return 3;
      if (tokens.every(t => wl.includes(t))) return 4;
      const pmLow = rec.pm.toLowerCase();
      if (tokens.every(t => pmLow.includes(t))) return 5;
      if (tokens.some(t => wl.startsWith(t))) return 6;
      return 7;
    }

    function compute() {
      const parsed = parseQuery(input.value, pillScope);
      const effScope = parsed.scope;
      const qStr = parsed.query;
      const qLow = qStr.toLowerCase();
      const tokens = qLow.split(/\s+/).filter(Boolean);

      clearBtn.hidden = !input.value && pillScope === 'all';
      for (const [id, btn] of scopeBtns.entries()) {
        btn.setAttribute('aria-pressed', String(id === effScope));
      }
      syncFooterHint();

      const cmds = buildCommands(S);
      items = [];
      currentWordPool = [];

      if (effScope === 'cmd') {
        const matchedCmds = tokens.length
          ? cmds.filter(c => {
              const hay = (c.name + ' ' + c.sub + ' ' + c.keys).toLowerCase();
              return tokens.every(t => hay.includes(t));
            })
          : cmds;
        footCount.textContent = `共 ${matchedCmds.length} 条快捷命令`;
        if (matchedCmds.length) {
          items.push({ kind: 'sec', label: '工作台命令面板' });
          matchedCmds.forEach(cmd => items.push({ kind: 'cmd', cmd, tokens }));
        }
      } else if (effScope === 'chapter') {
        const chNumMatch = qLow.match(/^(?:第\s*|ch\s*)?0?(\d{1,2})\s*章?$/i);
        const targetNo = chNumMatch ? Number(chNumMatch[1]) : 0;
        const matchedChs = S.chapters.filter(c => {
          if (!tokens.length) return true;
          const no = S.chapterNo.get(c.id);
          if (targetNo && no === targetNo) return true;
          const hay = (S.pad2(no) + ' ' + c.name + ' ' + (S.chapterEn.get(c.id) || '')).toLowerCase();
          return tokens.every(t => hay.includes(t));
        });
        footCount.textContent = `共 ${matchedChs.length} / ${S.chapters.length} 章`;
        if (matchedChs.length) {
          items.push({ kind: 'sec', label: '章节速跳目录' });
          matchedChs.forEach(c => items.push({ kind: 'chapter', c, tokens }));
        }
      } else {
        const pool = wordsForScope(effScope);
        if (!tokens.length && effScope === 'all') {
          footCount.textContent = `全书 ${fmt(S.words.length)} 词`;
          const duePicks = S.dueWords().slice(0, 3);
          const leechPicks = !duePicks.length && typeof S.leechWords === 'function' ? S.leechWords().slice(0, 3) : [];
          const hardPicks = (!duePicks.length && !leechPicks.length) ? S.hardWords().slice(0, 4) : [];
          const wordPicks = duePicks.length ? duePicks : leechPicks.length ? leechPicks : hardPicks.length ? hardPicks : S.words.slice(0, 4);
          const pickTitle = duePicks.length ? '今日待复习词汇' : leechPicks.length ? '顽固高频错词' : hardPicks.length ? '近期待巩固生词' : '精选词条预览';
          currentWordPool = wordPicks;
          items.push({ kind: 'sec', label: pickTitle });
          wordPicks.forEach((w, wi) => items.push({ kind: 'word', w, wi, tokens: [] }));
          items.push({ kind: 'sec', label: '常用快捷命令（输入 > 查看全部）' });
          cmds.slice(0, 6).forEach(cmd => items.push({ kind: 'cmd', cmd, tokens: [] }));
        } else {
          // Optional command & chapter hits when searching in 'all'
          const cmdHits = effScope === 'all' && tokens.length
            ? cmds.filter(c => {
                const hay = (c.name + ' ' + c.keys).toLowerCase();
                return tokens.every(t => hay.includes(t));
              }).slice(0, 3)
            : [];

          const chNumMatch = qLow.match(/^(?:第\s*|ch\s*)?0?(\d{1,2})\s*章?$/i);
          const targetNo = chNumMatch ? Number(chNumMatch[1]) : 0;
          const chHits = effScope === 'all' && tokens.length
            ? S.chapters.filter(c => {
                const no = S.chapterNo.get(c.id);
                if (targetNo && no === targetNo) return true;
                const hay = (S.pad2(no) + ' ' + c.name + ' ' + (S.chapterEn.get(c.id) || '')).toLowerCase();
                return tokens.every(t => hay.includes(t));
              }).slice(0, 3)
            : [];

          const wordHits = tokens.length
            ? pool.filter(w => {
                const rec = richBlob(S, w);
                return tokens.every(t => rec.full.includes(t));
              })
            : [...pool];

          if (tokens.length) {
            wordHits.sort((a, b) => rankWord(a, richBlob(S, a), qLow, tokens) - rankWord(b, richBlob(S, b), qLow, tokens));
          }

          const totalHits = wordHits.length;
          const shownWords = wordHits.slice(0, 20);
          currentWordPool = shownWords;

          if (chHits.length) {
            items.push({ kind: 'sec', label: '匹配章节' });
            chHits.forEach(c => items.push({ kind: 'chapter', c, tokens }));
          }

          if (shownWords.length) {
            const scopeNameMap = { due: '今日到期', leech: '顽固错词', hard: '生词本', fav: '我的收藏', note: '带笔记词汇' };
            items.push({ kind: 'sec', label: scopeNameMap[effScope] ? `${scopeNameMap[effScope]}（${fmt(totalHits)}）` : `匹配词条（${fmt(totalHits)}）` });
            shownWords.forEach((w, wi) => items.push({ kind: 'word', w, wi, tokens }));
            footCount.textContent = totalHits > 20 ? `命中 ${fmt(totalHits)} 词 · 显示前 20 条` : `命中 ${fmt(totalHits)} 词`;
          } else if (tokens.length === 1) {
            const fuzzy = fuzzySuggest(S, pool, tokens[0]);
            if (fuzzy.length) {
              currentWordPool = fuzzy;
              items.push({ kind: 'sec', label: '未找到精确匹配 · 拼写相近推荐' });
              fuzzy.forEach((w, wi) => items.push({ kind: 'word', w, wi, tokens: [] }));
              footCount.textContent = `相近推荐 ${fuzzy.length} 词`;
            } else {
              footCount.textContent = '无匹配结果';
            }
          } else {
            footCount.textContent = '无匹配结果';
          }

          if (cmdHits.length) {
            items.push({ kind: 'sec', label: '相关命令' });
            cmdHits.forEach(cmd => items.push({ kind: 'cmd', cmd, tokens }));
          }
        }
      }

      activeIdx = items.findIndex(it => it.kind !== 'sec');
      renderList();
    }

    function playPreview(w) {
      if (!w) return;
      playingWordId = w.id;
      syncPlayingUI();
      S.playWord(w, false).finally(() => {
        if (playingWordId === w.id && !S.isPlaying) {
          playingWordId = null;
          syncPlayingUI();
        }
      });
    }

    function syncPlayingUI() {
      listEl.querySelectorAll('[data-sp-word-id]').forEach(row => {
        const spk = row.querySelector('.sp2-spk');
        if (!spk) return;
        const on = S.isPlaying && playingWordId && row.dataset.spWordId === playingWordId;
        spk.classList.toggle('is-playing', Boolean(on));
        replaceKids(spk, on ? eqBars() : icon('speaker', 'sm'));
      });
    }

    function pick(item, shiftKey = false) {
      if (!item || item.kind === 'sec') return;
      if (item.kind === 'cmd') {
        close();
        item.cmd.run();
        return;
      }
      if (item.kind === 'chapter') {
        close();
        navigateTo('#/study?c=' + encodeURIComponent(item.c.id));
        return;
      }
      if (item.kind === 'word') {
        const w = item.w;
        const openInPlace = !shiftKey && inContextPage() && typeof hooks.openDetailWord === 'function';
        close();
        if (openInPlace) {
          const list = currentWordPool.length ? currentWordPool : [w];
          const idx = Math.max(0, list.findIndex(x => x.id === w.id));
          hooks.openDetailWord(w, list, idx);
        } else if (shiftKey && !inContextPage() && typeof hooks.openDetailWord === 'function') {
          const list = currentWordPool.length ? currentWordPool : [w];
          const idx = Math.max(0, list.findIndex(x => x.id === w.id));
          hooks.openDetailWord(w, list, idx);
        } else {
          navigateTo('#/study?w=' + encodeURIComponent(w.id));
        }
      }
    }

    function toggleFavActive() {
      const it = items[activeIdx];
      if (!it || it.kind !== 'word') return;
      const now = S.toggleFav(it.w.id);
      S.sfx(now ? 'star' : 'unstar');
      window.CijianTouchA11y?.announce?.((now ? '已收藏 ' : '已取消收藏 ') + it.w.word);
      renderList();
    }

    function stepActive(delta) {
      if (!items.length) return;
      let next = activeIdx;
      for (let tries = 0; tries < items.length; tries++) {
        next = next + delta;
        if (next < 0 || next >= items.length) return;
        if (items[next]?.kind !== 'sec') {
          activeIdx = next;
          syncActive();
          return;
        }
      }
    }

    function syncActive() {
      let activeId = '';
      [...listEl.children].forEach((li, i) => {
        if (li.getAttribute('role') !== 'option') return;
        const on = i === activeIdx;
        li.classList.toggle('active', on);
        li.setAttribute('aria-selected', String(on));
        if (on) activeId = li.id;
      });
      if (activeId) input.setAttribute('aria-activedescendant', activeId);
      else input.removeAttribute('aria-activedescendant');
      listEl.children[activeIdx]?.scrollIntoView({ block: 'nearest' });
    }

    function renderList() {
      if (!items.length) {
        input.removeAttribute('aria-activedescendant');
        replaceKids(listEl,
          h('li', { class: 'sp2-empty', role: 'presentation' }, '没有找到匹配的单词、搭配、例句或命令')
        );
        return;
      }

      const mastery = S.masteryMap();
      const favs = S.favSet();
      const p = S.progress();

      replaceKids(listEl, ...items.map((it, idx) => {
        if (it.kind === 'sec') {
          return h('li', { class: 'sp-sec', role: 'presentation', 'aria-hidden': 'true' }, it.label);
        }

        const optId = 'sp2-opt-' + idx;
        const isSel = idx === activeIdx;

        if (it.kind === 'cmd') {
          const c = it.cmd;
          return h('li', {
            id: optId,
            class: 'sp-item' + (isSel ? ' active' : ''),
            role: 'option',
            'aria-selected': String(isSel),
            onmouseenter: () => { activeIdx = idx; syncActive(); },
            onclick: e => pick(it, e.shiftKey)
          },
            h('span', { class: 'sp-cmd-ico', 'aria-hidden': 'true' }, icon(c.ic, 'sm')),
            h('div', { class: 'sp-copy' },
              h('b', { style: 'font-family:var(--sans);font-size:.88rem' }, highlightTokens(c.name, it.tokens)),
              h('p', { class: 'sp-hit-sub' }, highlightTokens(c.sub, it.tokens))),
            c.badge ? h('span', { class: 'sp-tag num' }, c.badge) : null,
            h('span', { class: 'sp-tag' }, '命令')
          );
        }

        if (it.kind === 'chapter') {
          const c = it.c;
          const total = S.byChapter.get(c.id)?.length || 0;
          const seen = S.seenCount(p, c.id);
          const mastered = S.masteredCountIn(c.id);
          return h('li', {
            id: optId,
            class: 'sp-item' + (isSel ? ' active' : ''),
            role: 'option',
            'aria-selected': String(isSel),
            onmouseenter: () => { activeIdx = idx; syncActive(); },
            onclick: e => pick(it, e.shiftKey)
          },
            h('span', { class: 'crumb-no num' }, 'Ch ' + S.pad2(S.chapterNo.get(c.id))),
            h('div', { class: 'sp-copy' },
              h('b', null, highlightTokens(c.name, it.tokens)),
              h('small', { style: 'font-family:var(--sans)' }, highlightTokens(S.chapterEn.get(c.id) || '', it.tokens)),
              h('p', { class: 'sp-hit-sub num' }, `已浏览 ${seen}/${total} · 已掌握 ${mastered}`)),
            h('span', { class: 'sp-tag num' }, total + ' 词')
          );
        }

        const w = it.w;
        const rec = richBlob(S, w);
        const img = S.mediaUrl(w.imageUrl);
        const snip = matchSnippet(w, rec, it.tokens);
        const altHit = matchedAlt(w, rec, it.tokens);
        const st = mastery[w.id] || '';
        const isFav = favs.has(w.id);
        const isPlayingRow = S.isPlaying && playingWordId === w.id;

        // Pure ARIA option without nested <button>; pointer clicks on .sp2-spk trigger audio preview cleanly
        return h('li', {
          id: optId,
          class: 'sp-item' + (isSel ? ' active' : ''),
          role: 'option',
          'aria-selected': String(isSel),
          'data-sp-word-id': w.id,
          onmouseenter: () => { activeIdx = idx; syncActive(); },
          onclick: e => {
            if (e.target.closest('[data-sp-speak]')) {
              e.stopPropagation();
              activeIdx = idx;
              syncActive();
              playPreview(w);
              return;
            }
            pick(it, e.shiftKey);
          }
        },
          img ? h('img', { class: 'sp-thumb', src: img, alt: '', loading: 'lazy', decoding: 'async' }) : null,
          h('div', { class: 'sp-copy' },
            h('div', { class: 'sp2-word-head' },
              h('b', { lang: 'en' }, highlightTokens(w.word, it.tokens)),
              altHit ? h('span', { class: 'sp2-alt-hit', lang: 'en' }, '美/异: ', highlightTokens(altHit, it.tokens)) : null,
              w.ipa ? h('small', { lang: 'en' }, w.ipa) : null,
              st ? h('span', { class: 'dot ' + st, 'aria-hidden': 'true' }) : null,
              isFav ? h('span', { class: 'sp2-fav-ind', 'aria-label': '已收藏' }, '★') : null),
            h('p', null, highlightTokens(rec.pm, it.tokens)),
            snip ? h('p', { class: 'sp-hit-sub' },
              h('span', { class: 'sp2-snip-badge' }, snip.badge),
              highlightTokens(snip.text, it.tokens)) : null),
          h('span', { class: 'sp2-right' },
            h('span', {
              class: 'sp2-spk' + (isPlayingRow ? ' is-playing' : ''),
              'data-sp-speak': '1',
              'aria-hidden': 'true',
              title: '试听英文发音（Tab）'
            }, isPlayingRow ? eqBars() : icon('speaker', 'sm')),
            h('span', { class: 'sp-tag' }, S.chapterName.get(w.chapter)))
        );
      }));

      syncActive();
    }

    input.addEventListener('input', () => compute());
    input.addEventListener('keydown', e => {
      if (e.isComposing) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        stepActive(1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        stepActive(-1);
      } else if (e.key === 'Tab') {
        const it = items[activeIdx];
        if (it?.kind === 'word') {
          e.preventDefault();
          playPreview(it.w);
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        const it = items[activeIdx];
        if (it?.kind === 'word') {
          e.preventDefault();
          toggleFavActive();
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        close();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        pick(items[activeIdx], e.shiftKey);
      }
    });

    if (unsubPlay) unsubPlay();
    unsubPlay = S.onPlayState(() => syncPlayingUI());

    replaceKids(dlg,
      h('div', { class: 'sp-head' }, icon('search'), input, clearBtn, escBtn),
      scopeBar,
      listEl,
      h('div', { class: 'sp-foot' }, footHint, footCount)
    );

    compute();
    if (!dlg.open) dlg.showModal();
    input.focus();
    if (initialQuery) input.setSelectionRange(input.value.length, input.value.length);
  }

  window.CijianSpotlight = Object.freeze({ init, open, close });
})();
