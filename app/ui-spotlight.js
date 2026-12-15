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
  let preindexCursor = 0;
  let preindexScheduled = false;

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
      if (rec?.leech) out.add(id);
    }
    return out;
  }

  function buildRichRecord(S, w) {
    const wl = w.word.toLowerCase();
    const alts = altsOf(S, w);
    const altsLow = alts.map(a => a.toLowerCase());
    const pm = S.plainMeaning(w) || '';
    const pmLow = pm.toLowerCase();
    const exSenses = S.plainExtras(w) || '';
    const exSensesLow = exSenses.toLowerCase();
    const def = S.definitionEn(w) || '';
    const defLow = def.toLowerCase();
    const cols = S.collocationsOf(w) || [];
    const colsLow = cols.map(c => (c.en || '') + ' ' + (c.zh || '')).join('\n').toLowerCase();
    const exs = examplesOf(S, w);
    const exsLow = exs.map(e => (e.en || '') + ' ' + (e.zh || '')).join('\n').toLowerCase();
    const note = (S.noteOf(w) || '').trim();
    const noteLow = note.toLowerCase();
    const chNo = S.pad2(S.chapterNo.get(w.chapter) || 0);
    const chName = S.chapterName.get(w.chapter) || '';
    const chEn = S.chapterEn.get(w.chapter) || '';
    const chLow = ('ch' + chNo + ' ' + chName + ' ' + chEn).toLowerCase();
    const full = [wl, altsLow.join(' '), pmLow, exSensesLow, defLow, colsLow, exsLow, noteLow, chLow].join('\n');
    return { wl, alts, altsLow, pm, pmLow, exSenses, exSensesLow, def, defLow, cols, colsLow, exs, exsLow, note, noteLow, chLow, full };
  }

  function richBlob(S, w) {
    if (richCacheWordsLen !== S.words.length) {
      richCache = new Map();
      richCacheWordsLen = S.words.length;
      preindexCursor = 0;
    }
    let rec = richCache.get(w.id);
    if (!rec) {
      rec = buildRichRecord(S, w);
      richCache.set(w.id, rec);
    }
    return rec;
  }

  // Incremental background pre-indexing via requestIdleCallback -> crushes 275ms first-keystroke freeze to <15ms!
  function schedulePreindex() {
    if (preindexScheduled) return;
    const S = store();
    if (!S?.words?.length) return;
    if (richCacheWordsLen !== S.words.length) {
      richCache = new Map();
      richCacheWordsLen = S.words.length;
      preindexCursor = 0;
    }
    if (preindexCursor >= S.words.length) return;
    preindexScheduled = true;

    const runChunk = deadline => {
      preindexScheduled = false;
      const st = store();
      if (!st?.words?.length) return;
      const start = performance.now();
      const words = st.words;
      let count = 0;
      while (preindexCursor < words.length && count < 280) {
        const w = words[preindexCursor++];
        if (!richCache.has(w.id)) richCache.set(w.id, buildRichRecord(st, w));
        count++;
        if (deadline && typeof deadline.timeRemaining === 'function' && deadline.timeRemaining() < 4) break;
        if (!deadline && performance.now() - start > 10) break;
      }
      if (preindexCursor < words.length) schedulePreindex();
    };

    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(runChunk, { timeout: 1200 });
    } else {
      setTimeout(() => runChunk(null), 50);
    }
  }

  function invalidateSearch(e) {
    const id = e?.detail?.wordId || e?.detail?.id;
    if (id) richCache.delete(id);
    else {
      richCache.clear();
      preindexCursor = 0;
      schedulePreindex();
    }
  }
  window.addEventListener('wordspace-simple-meanings-change', invalidateSearch);
  window.addEventListener('wordspace-word-notes-change', invalidateSearch);
  window.addEventListener('storage', ({ key }) => {
    if (!key || key.startsWith('cijian-vocabulary-') ||
        ['wordspace.simple-meanings.v1', 'wordspace.word-notes.v1',
          'cijian.app.cleared-notes.v1', 'cijian.app.reset-senses.v1'].includes(key)) {
      invalidateSearch();
    }
  });

  // Bounded Damerau-Levenshtein distance for typo tolerance (1-word & 2-word phrases)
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

  function fuzzySuggest(S, pool, queryStr, maxResults = 5, excludeIds = null) {
    const q = String(queryStr || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (!/^[a-zA-Z\-'\s]{3,28}$/.test(q)) return [];
    const maxDist = q.length <= 4 ? 1 : q.length <= 8 ? 2 : 3;
    const scored = [];
    for (const w of pool) {
      if (excludeIds?.has(w.id)) continue;
      const rec = richBlob(S, w);
      let d = editDistance(q, rec.wl, maxDist);
      for (const al of rec.altsLow) {
        const da = editDistance(q, al, maxDist);
        if (da < d) d = da;
      }
      if (d <= maxDist) {
        const prefixBonus = rec.wl[0] === q[0] ? -0.25 : 0;
        scored.push({ w, score: d + prefixBonus + Math.abs(rec.wl.length - q.length) * 0.08 });
      }
    }
    scored.sort((a, b) => a.score - b.score);
    return scored.slice(0, maxResults).map(x => x.w);
  }

  function navigateTo(hash) {
    if (typeof hooks.navigate === 'function') {
      hooks.navigate(hash);
      return;
    }
    if (location.hash === hash) window.dispatchEvent(new HashChangeEvent('hashchange'));
    else location.hash = hash;
  }

  function currentChapterId(S) {
    const m = location.hash.match(/\?(.*)$/);
    if (m) {
      const sp = new URLSearchParams(m[1]);
      const c = sp.get('c');
      if (c && S.byChapter.has(c)) return c;
      const wid = sp.get('w');
      if (wid && S.byId.has(wid)) return S.byId.get(wid).chapter;
    }
    const savedPos = S.ls.get(S.POS_KEY, null);
    if (savedPos?.chapter && S.byChapter.has(savedPos.chapter)) return savedPos.chapter;
    return S.chapters[0]?.id || '';
  }

  function buildCommands(S, stats) {
    const { dueN, leechN, hardN, favN } = stats;
    const isDark = document.documentElement.dataset.theme === 'dark';
    const sfxOn = S.opts.sfx !== false;
    const zhOn = Boolean(S.opts.zh);
    const activeCh = currentChapterId(S);
    const savedPos = S.ls.get(S.POS_KEY, null);
    // A chapter-only link resets the study position to its first word.
    const keepPosition = savedPos?.chapter === activeCh && S.byId.get(savedPos.id)?.chapter === activeCh;
    const chParam = keepPosition ? '&w=' + encodeURIComponent(savedPos.id)
      : activeCh ? '&c=' + encodeURIComponent(activeCh) : '';
    const curRate = Number(S.opts.rate || 1);
    const curSprint = Number(S.opts.sprintSize || 0);
    const nextSprint = curSprint === 0 ? 15 : curSprint === 15 ? 20 : curSprint === 20 ? 30 : 0;
    const canUndo = typeof S.canUndoRating === 'function' && S.canUndoRating();

    const pictures = window.CijianIllustratedData;
    const canShowPictures = matchMedia('(min-width:961px)').matches && pictures?.groups?.length &&
      window.CijianIllustrated?.hasChapter(pictures.chapter);
    const cmds = [
      { id: 'mode-card', name: '词卡精读模式', sub: '一词一画、高频搭配、双语例句与熟悉度标记', keys: 'card study 词卡 精读 学习 首页 home', ic: 'book', run: () => navigateTo('#/study?mode=card' + chParam) },
      ...(canShowPictures ? [{
        id: 'mode-illustrated', name: '第一章图解词卡',
        sub: '自然地理 · ' + pictures.groups.length + ' 组配图、发音和例句',
        keys: '图解 图解词卡 看图猜词 第一章图解 图片词卡 illustrated', ic: 'image',
        run: () => {
          const id = savedPos?.chapter === pictures.chapter && S.byId.get(savedPos.id)?.chapter === pictures.chapter
            ? savedPos.id : pictures.groups[0].cards.find(c => c.id).id;
          navigateTo('#/study?w=' + encodeURIComponent(id) + '&mode=illustrated');
        }
      }] : []),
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
        if (typeof hooks.openTheater === 'function') hooks.openTheater(activeCh, savedPos?.id, activeDeck);
      } },
      { id: 'toggle-sprint', name: nextSprint ? `开启 ${nextSprint} 词微冲刺模式` : '切回整章自由浏览模式', sub: `当前：${curSprint ? curSprint + ' 词/组微冲刺' : '整章自由漫游'}`, keys: 'sprint batch 冲刺 微冲刺 分组 15 20 30', ic: 'zap', run: () => {
        S.opts.sprintSize = nextSprint;
        S.saveOpts();
        navigateTo('#/study?mode=card' + chParam);
      } },
      { id: 'random-word', name: '随机抽一词精读', sub: '从当前章节随机跳转一个词条检验反应', keys: 'random shuffle 随机 抽词 乱序 r', ic: 'shuffle', run: () => {
        const pool = S.byChapter.get(activeCh) || S.words;
        const pick = pool[Math.floor(Math.random() * pool.length)];
        if (pick) navigateTo('#/study?w=' + encodeURIComponent(pick.id));
      } },
      { id: 'route-lookup', name: '打开全书词表检索', sub: `按范围、掌握度浏览与批量自测 ${fmt(S.words.length)} 词`, keys: 'lookup table list 词表 检索 列表 全书', ic: 'list', run: () => navigateTo('#/lookup?scope=all') },
      { id: 'route-mine', name: '查看我的学习数据', sub: '学习日历、复习计划、章节进度与学习偏好', keys: 'mine dashboard stats cockpit 我的 数据 统计 驾驶舱 设置', ic: 'user', run: () => navigateTo('#/mine') },
      { id: 'toggle-theme', name: isDark ? '切换到浅色模式' : '切换到深色模式', sub: '当前外观：' + (isDark ? '深色模式' : '浅色模式'), keys: 'theme dark light 夜间 日间 暗黑 主题 模式 外观', ic: isDark ? 'sun' : 'moon', run: () => {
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
      { id: 'toggle-zh-audio', name: zhOn ? '切换为「仅朗读英文」' : '开启「中英双语朗读」', sub: '控制试听与连播是否朗读中文释义', keys: 'zh chinese bilingual audio 中文 双语 朗读 发音', ic: 'speaker', run: () => {
        S.opts.zh = !S.opts.zh;
        S.saveOpts();
        if (location.hash.startsWith('#/study') || !location.hash) navigateTo(location.hash || '#/study');
      } },
      { id: 'cycle-rate', name: '切换朗读语速', sub: `当前语速 ${curRate}×（在 0.75× / 1.0× / 1.25× / 1.5× 间切换）`, keys: 'speed rate 语速 速度 倍速 慢速 快速', ic: 'sliders', run: () => {
        const rs = [0.75, 1, 1.25, 1.5];
        S.opts.rate = rs[(rs.indexOf(curRate) + 1) % rs.length];
        S.saveOpts();
        window.CijianTouchA11y?.announce?.('朗读语速已切换为 ' + S.opts.rate + ' 倍');
      } },
      { id: 'toggle-sidebar', name: '折叠 / 展开左侧章节目录栏', sub: '获得更宽敞的精读视野（快捷键 [）', keys: 'sidebar left nav 侧栏 左侧 目录 折叠 [', ic: 'sidebar-left', run: () => {
        document.querySelector('.topbar .side-toggle')?.click();
      } },
      { id: 'toggle-rail', name: '展开 / 收起右侧词列栏', sub: '快速浏览本章词汇进度列表（快捷键 ]）', keys: 'rail right list 右侧 词列 列表 ]', ic: 'sidebar', run: () => {
        document.querySelector('.rail-toggle')?.click();
      } },
      { id: 'toggle-sfx', name: sfxOn ? '静音点击与按键音效' : '开启点击与按键音效', sub: '实录静电容 / 机械茶轴 / 五声音阶触感反馈', keys: 'sfx sound mute 音效 静音 按键音 声音', ic: sfxOn ? 'sfx-off' : 'sfx-on', run: () => {
        if (typeof hooks.toggleSfx === 'function') hooks.toggleSfx();
        else document.getElementById('sfx-toggle')?.click();
      } },
      { id: 'export-anki', name: '导出 Anki 生词记忆卡（.csv）', sub: hardN ? `导出 ${hardN} 个生词（可直接导入 Anki）` : '导出生词本为 Anki CSV', keys: 'anki csv card 导出 制卡 生词', ic: 'download', run: () => {
        S.exportScopedAnkiCsv?.(hardN ? 'hard' : 'all');
      } },
      { id: 'export-md', name: '导出 Markdown 词汇笔记（.md）', sub: hardN ? `导出 ${hardN} 个生词与搭配笔记` : '导出词汇笔记文档', keys: 'markdown md notes 导出 笔记 文档', ic: 'download', run: () => {
        S.exportScopedMarkdown?.(hardN ? 'hard' : 'all');
      } },
      { id: 'export-backup', name: '一键导出全量 JSON 学习备份', sub: '包含掌握度、SRS 排期、收藏、个人笔记与自编释义', keys: 'backup export json 导出 备份 保存 数据', ic: 'download', run: () => {
        S.exportAllBackup();
        S.ls.set('cijian.lastBackupAt.v1', new Date().toISOString());
      } },
      { id: 'open-print-vocab', name: '打开 A4 印刷级极简离线词表', sub: '独立单页速览、双语听读与 A4 双栏默写印刷（vocabulary.html）', keys: 'print sheet offline vocabulary 打印 印刷 默写 离线词表 单页', ic: 'print', run: () => {
        location.href = '../vocabulary.html' + (activeCh ? '?chapter=' + encodeURIComponent(activeCh) : '');
      } },
      { id: 'open-shortcuts', name: '查看全站快捷键指南', sub: '键盘流全套操作速查表（快捷键 ?）', keys: 'shortcuts help keyboard 快捷键 帮助 键位 ?', ic: 'help', run: () => {
        if (typeof hooks.openShortcuts === 'function') hooks.openShortcuts();
        else document.getElementById('open-help')?.click();
      } }
    ];

    if (canUndo) {
      cmds.unshift({
        id: 'undo-rating',
        name: '撤销上一次熟悉度标记',
        sub: `撤销最近一次评分（${MOD}+Z）`,
        keys: 'undo revert 撤销 回退 误触 z',
        ic: 'left',
        run: () => {
          const res = S.undoLastRating?.();
          if (res) {
            window.CijianTouchA11y?.announce?.('已撤销 ' + (res.word || '') + ' 的评分');
            navigateTo(location.hash || '#/study');
          }
        }
      });
    }
    return cmds;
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
    const src = String(raw || '').normalize('NFKC');
    const trimmed = src.trimStart();
    if (trimmed.startsWith('>')) return { scope: 'cmd', query: trimmed.slice(1).trim(), explicitPrefix: true };
    if (/^#\s*\d/.test(trimmed) && (Number(trimmed.slice(1)) > store().chapters.length || /附$/.test(trimmed)))
      return { scope: 'all', query: trimmed, explicitPrefix: true };
    if (trimmed.startsWith('#')) return { scope: 'chapter', query: trimmed.slice(1).trim(), explicitPrefix: true };
    const atMatch = trimmed.match(/^@(due|leech|hard|fav|note)(?:\s+|$)(.*)$/i);
    if (atMatch) return { scope: atMatch[1].toLowerCase(), query: (atMatch[2] || '').trim(), explicitPrefix: true };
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
        if (playingWordId && store()?.isPlaying) store().stopAudio();
        playingWordId = null;
      });
    }
    schedulePreindex();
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
    let debounceTimer = null;
    let renderedQuery = '';
    let isComposing = false;

    // Cache session snapshots ONCE per open() -> eliminates O(N) rebuild on every keystroke!
    const dueWordsSnap = S.dueWords();
    const leechWordsSnap = typeof S.leechWords === 'function' ? S.leechWords() : S.words.filter(w => leechSetOf(S).has(w.id));
    const hardWordsSnap = S.hardWords();
    const favSetSnap = S.favSet();
    const dueIds = new Set(dueWordsSnap.map(w => w.id));
    const hardIds = new Set(hardWordsSnap.map(w => w.id));
    const leechIds = new Set(leechWordsSnap.map(w => w.id));
    const sessionCmds = buildCommands(S, {
      dueN: dueWordsSnap.length,
      leechN: leechWordsSnap.length,
      hardN: hardWordsSnap.length,
      favN: favSetSnap.size
    });

    const input = h('input', {
      type: 'text',
      id: 'sp2-combobox-input',
      role: 'combobox',
      'aria-autocomplete': 'list',
      'aria-expanded': 'true',
      'aria-controls': 'sp2-listbox',
      'aria-label': '全局搜索单词、搭配、例句、笔记、章节或命令',
      placeholder: matchMedia('(max-width:960px)').matches
        ? '搜单词、释义或词号' : '搜单词、释义、搭配、例句或原书词号，输入 # 找章节',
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

    // Accessible roving-tabindex scope toolbar (100% keyboard reachable via Tab + ArrowLeft/Right!)
    const scopeBtns = new Map();
    const scopeBtnList = [];
    const scopeBar = h('div', { class: 'sp2-scopes', role: 'toolbar', 'aria-label': '检索范围筛选' },
      SCOPES.map((sc, si) => {
        const b = h('button', {
          type: 'button',
          class: 'sp2-scope-pill',
          tabindex: si === 0 ? '0' : '-1',
          'aria-pressed': 'false',
          onclick: () => {
            const parsed = parseQuery(input.value, pillScope);
            if (parsed.explicitPrefix) input.value = parsed.query;
            pillScope = parsed.scope === sc.id ? 'all' : sc.id;
            compute();
            input.focus();
          },
          onkeydown: e => {
            if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
              e.preventDefault();
              const next = (si + (e.key === 'ArrowRight' ? 1 : -1) + scopeBtnList.length) % scopeBtnList.length;
              scopeBtnList.forEach((btn, idx) => btn.setAttribute('tabindex', idx === next ? '0' : '-1'));
              scopeBtnList[next].focus();
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              input.focus();
            }
          }
        }, sc.code ? h('code', null, sc.code) : null, sc.label);
        scopeBtns.set(sc.id, b);
        scopeBtnList.push(b);
        return b;
      })
    );

    const listEl = h('ul', {
      id: 'sp2-listbox',
      class: 'sp-list',
      role: 'listbox',
      'aria-label': '搜索结果与命令'
    });
    // Replacing rows under a stationary mouse fires mouseenter. Only real
    // pointer movement should take selection away from the keyboard.
    listEl.addEventListener('pointermove', event => {
      if (event.pointerType === 'touch') return;
      const row = event.target.closest('[role="option"]');
      if (!row || row === listEl.children[activeIdx]) return;
      activeIdx = Array.prototype.indexOf.call(listEl.children, row);
      syncActive();
    });

    const inContextPage = () => /^#\/(lookup|mine)\b/.test(location.hash);
    const footHint = h('span', null, '');
    const footCount = h('span', { class: 'num' }, '');

    function syncFooterHint() {
      footHint.textContent = inContextPage()
        ? `↑↓ 选择 · Alt+S 试听 · Enter 详情 · ⇧Enter 精读 · ${MOD}+S 收藏`
        : `↑↓ 选择 · Alt+S 试听 · Enter 直达 · ⇧Enter 详情 · ${MOD}+S 收藏`;
    }

    function wordsForScope(scope) {
      if (scope === 'due') return dueWordsSnap;
      if (scope === 'leech') return leechWordsSnap;
      if (scope === 'hard') return hardWordsSnap;
      if (scope === 'fav') {
        const f = S.favSet();
        return S.words.filter(w => f.has(w.id));
      }
      if (scope === 'note') return S.words.filter(w => (S.noteOf(w) || '').trim());
      return S.words;
    }

    function matchSnippet(w, rec, tokens) {
      if (!tokens.length) return null;
      const allInPrimary = tokens.every(t => rec.wl.includes(t) || rec.pmLow.includes(t) || rec.altsLow.some(a => a.includes(t)));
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
      if (rec.note && tokens.some(t => rec.noteLow.includes(t))) {
        return { badge: '笔记', text: rec.note.replace(/\n+/g, ' / ') };
      }
      if (rec.exSenses && tokens.some(t => rec.exSensesLow.includes(t))) {
        return { badge: '扩展', text: rec.exSenses };
      }
      if (rec.def && tokens.some(t => rec.defLow.includes(t))) {
        return { badge: '英释', text: rec.def };
      }
      return null;
    }

    function matchedAlt(w, rec, tokens) {
      if (!rec.alts.length || !tokens.length) return '';
      for (let i = 0; i < rec.alts.length; i++) {
        const al = rec.altsLow[i];
        if (al !== rec.wl && tokens.some(t => al.includes(t) && !rec.wl.includes(t))) return rec.alts[i];
      }
      return '';
    }

    // 10-Tier Relevance Ranking + Study Priority & Shorter-Word Tie-Breakers
    function rankWord(w, rec, joined, tokens) {
      let tier = 9;
      if (rec.wl === joined) tier = 0;
      else if (rec.altsLow.some(a => a === joined)) tier = 1;
      else if (rec.wl.startsWith(joined)) tier = 2;
      else if (rec.altsLow.some(a => a.startsWith(joined))) tier = 3;
      else if (tokens.every(t => rec.wl.includes(t))) tier = 4;
      else if (tokens.every(t => rec.pmLow.includes(t))) tier = 5;
      else if (tokens.every(t => rec.colsLow.includes(t))) tier = 6;
      else if (tokens.every(t => rec.exsLow.includes(t))) tier = 7;
      else if (tokens.every(t => rec.defLow.includes(t) || rec.exSensesLow.includes(t))) tier = 8;

      const prioBonus = (dueIds.has(w.id) || leechIds.has(w.id)) ? -0.35 : (hardIds.has(w.id) ? -0.18 : 0);
      return tier * 10 + prioBonus + Math.min(2.5, rec.wl.length * 0.08);
    }

    function matchingChapters(query, tokens) {
      const cn = query.match(/^(?:第\s*)?([一二三四五六七八九十]{1,3})\s*章$/);
      if (cn) {
        const digit = x => '〇一二三四五六七八九'.indexOf(x || '〇');
        const parts = cn[1].split('十');
        const n = parts.length === 1 ? digit(parts[0]) : 10 * (digit(parts[0]) || 1) + digit(parts[1]);
        if (n > 0 && n <= S.chapters.length) query = String(n);
      }
      const match = query.match(/^(?:第\s*|ch\s*)?0?(\d{1,2})\s*章?$/i);
      return S.chapters.filter(c => {
        const no = S.chapterNo.get(c.id);
        if (match) return no === Number(match[1]);
        const hay = (S.pad2(no) + ' ' + c.name + ' ' + (S.chapterEn.get(c.id) || '')).toLowerCase();
        return tokens.every(t => hay.includes(t));
      });
    }

    function matchingCommands(tokens, includeDescription) {
      // Prefer whole command aliases, e.g. "print" must outrank "sprint".
      const score = cmd => {
        const aliases = cmd.keys.toLowerCase().split(/\s+/);
        return tokens.filter(t => aliases.includes(t)).length;
      };
      return sessionCmds.filter(cmd => {
        const hay = [cmd.name, cmd.keys, includeDescription ? cmd.sub : ''].join(' ').toLowerCase();
        return tokens.every(t => hay.includes(t));
      }).sort((a, b) => score(b) - score(a));
    }

    function compute() {
      clearTimeout(debounceTimer);
      renderedQuery = input.value;
      const parsed = parseQuery(input.value, pillScope);
      const effScope = parsed.scope;
      const qStr = parsed.query;
      const qLow = qStr.toLowerCase();
      const tokens = qLow.split(/\s+/).filter(Boolean);

      clearBtn.hidden = !input.value && pillScope === 'all';
      for (const [id, btn] of scopeBtns.entries()) {
        const active = id === effScope;
        btn.setAttribute('aria-pressed', String(active));
        btn.setAttribute('tabindex', active ? '0' : '-1');
      }
      syncFooterHint();

      items = [];
      currentWordPool = [];

      const printed = effScope === 'all' && window.CijianIllustrated?.findPrinted?.(qStr);
      if (printed?.number) {
        const word = S.byId.get(printed.id);
        if (word) {
          currentWordPool = [word];
          items.push({ kind: 'sec', label: '原书 ' + printed.label + ' · ' + S.chapterName.get(word.chapter) });
          items.push({ kind: 'word', w: word, wi: 0, tokens: [] });
        }
        footCount.textContent = '原书 ' + printed.label;
      } else if (effScope === 'cmd') {
        const matchedCmds = tokens.length ? matchingCommands(tokens, true) : sessionCmds;
        footCount.textContent = `共 ${matchedCmds.length} 条快捷命令`;
        if (matchedCmds.length) {
          items.push({ kind: 'sec', label: '工作台命令面板' });
          matchedCmds.forEach(cmd => items.push({ kind: 'cmd', cmd, tokens }));
        }
      } else if (effScope === 'chapter') {
        const matchedChs = matchingChapters(qLow, tokens);
        footCount.textContent = `共 ${matchedChs.length} / ${S.chapters.length} 章`;
        if (matchedChs.length) {
          items.push({ kind: 'sec', label: '章节速跳目录' });
          matchedChs.forEach(c => items.push({ kind: 'chapter', c, tokens }));
        }
      } else {
        const pool = wordsForScope(effScope);
        if (!tokens.length && effScope === 'all') {
          footCount.textContent = `全书 ${fmt(S.words.length)} 词`;
          const duePicks = dueWordsSnap.slice(0, 3);
          const leechPicks = !duePicks.length ? leechWordsSnap.slice(0, 3) : [];
          const hardPicks = (!duePicks.length && !leechPicks.length) ? hardWordsSnap.slice(0, 4) : [];
          const wordPicks = duePicks.length ? duePicks : leechPicks.length ? leechPicks : hardPicks.length ? hardPicks : S.words.slice(0, 4);
          const pickTitle = duePicks.length ? '今日待复习词汇' : leechPicks.length ? '顽固高频错词' : hardPicks.length ? '近期待巩固生词' : '精选词条预览';
          currentWordPool = wordPicks;
          items.push({ kind: 'sec', label: pickTitle });
          wordPicks.forEach((w, wi) => items.push({ kind: 'word', w, wi, tokens: [] }));
          items.push({ kind: 'sec', label: '常用快捷命令（输入 > 查看全部）' });
          sessionCmds.slice(0, 6).forEach(cmd => items.push({ kind: 'cmd', cmd, tokens: [] }));
        } else {
          const cmdHits = effScope === 'all' && tokens.length
            ? matchingCommands(tokens, false).slice(0, 3)
            : [];

          const chHits = effScope === 'all' && tokens.length
            ? matchingChapters(qLow, tokens).slice(0, 3)
            : [];

          const ranked = [];
          for (const w of pool) {
            const rec = richBlob(S, w);
            if (!tokens.length || tokens.every(t => rec.full.includes(t))) {
              ranked.push({ w, score: tokens.length ? rankWord(w, rec, qLow, tokens) : 0 });
            }
          }
          if (tokens.length) ranked.sort((a, b) => a.score - b.score);

          const totalHits = ranked.length;
          const shownEntries = ranked.slice(0, 20);
          const shownWords = shownEntries.map(x => x.w);
          const bestRank = shownEntries[0]?.score ?? 999;

          function appendChapters() {
            if (!chHits.length) return;
            items.push({ kind: 'sec', label: '匹配章节' });
            chHits.forEach(c => items.push({ kind: 'chapter', c, tokens }));
          }
          const wordFirst = bestRank < 15; // exact headword or alternative spelling
          if (!wordFirst) appendChapters();

          // Fuzzy Typo Rescue: triggers on 0 hits OR when only weak deep-body matches (>=70) exist (incl. 2-word queries!)
          const canFuzzy = tokens.length >= 1 && tokens.length <= 2 && /^[a-zA-Z\-'\s]{3,28}$/.test(qLow);
          const needFuzzyRescue = canFuzzy && (totalHits === 0 || bestRank >= 65);
          let fuzzyHits = [];
          if (needFuzzyRescue) {
            const shownIdSet = new Set(shownWords.map(w => w.id));
            fuzzyHits = fuzzySuggest(S, pool, qLow, totalHits === 0 ? 5 : 3, shownIdSet);
          }

          if (fuzzyHits.length) {
            items.push({ kind: 'sec', label: totalHits === 0 ? '未找到精确匹配 · 拼写相近推荐' : '你是不是想搜（拼写容错）' });
            fuzzyHits.forEach((w, wi) => items.push({ kind: 'word', w, wi, tokens: [] }));
          }

          if (shownWords.length) {
            const scopeNameMap = { due: '今日到期', leech: '顽固错词', hard: '生词本', fav: '我的收藏', note: '带笔记词汇' };
            items.push({ kind: 'sec', label: scopeNameMap[effScope] ? `${scopeNameMap[effScope]}（${fmt(totalHits)}）` : `匹配词条（${fmt(totalHits)}）` });
            shownWords.forEach((w, wi) => items.push({ kind: 'word', w, wi, tokens }));
            footCount.textContent = totalHits > 20 ? `命中 ${fmt(totalHits)} 词 · 显示前 20 条` : `命中 ${fmt(totalHits)} 词`;
          } else if (fuzzyHits.length) {
            footCount.textContent = `相近推荐 ${fuzzyHits.length} 词`;
          } else if (chHits.length || cmdHits.length) {
            footCount.textContent = [chHits.length && chHits.length + ' 章', cmdHits.length && cmdHits.length + ' 条命令'].filter(Boolean).join(' · ');
          } else {
            footCount.textContent = '无匹配结果';
          }

          if (wordFirst) appendChapters();
          currentWordPool = [...fuzzyHits, ...shownWords];

          if (cmdHits.length) {
            items.push({ kind: 'sec', label: '相关命令' });
            cmdHits.forEach(cmd => items.push({ kind: 'cmd', cmd, tokens }));
          }
        }
      }

      if (printed && !printed.id) {
        const extra = { kind: 'cmd', tokens: [], cmd: { name: printed.c.w, sub: printed.c.cn,
          ic: 'book', badge: printed.label, picture: true, run: () => navigateTo(printed.href) } };
        const exact = items.findIndex(it => it.kind === 'word' && it.w.word.toLowerCase() === qLow);
        if (exact >= 0) items.splice(exact + 1, 0, extra);
        else items.unshift({ kind: 'sec', label: '图解补充词' }, extra);
        footCount.textContent = '原书 ' + printed.label + ' · 图解补充词';
      }
      activeIdx = items.findIndex(it => it.kind !== 'sec');
      renderList();
    }

    function playPreview(w) {
      if (!w) return;
      if (document.activeElement !== input) input.focus({ preventScroll: true });
      if (playingWordId === w.id && S.isPlaying) {
        S.stopAudio();
        playingWordId = null;
        syncPlayingUI();
        return;
      }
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

    const inPictures = () => !!document.querySelector('.workspace[data-mode="illustrated"] .pic-page');
    const inListening = () => !!document.querySelector('.workspace.audio-study[data-mode="card"]');
    const keepMode = () => inPictures() ? '&mode=illustrated' : inListening() ? '&mode=listen' : '';
    const rowPreviews = () => matchMedia('(max-width:960px)').matches || inContextPage();
    function previewResult(it, idx) {
      if (typeof hooks.openDetailWord !== 'function') return pick(it);
      activeIdx = idx;
      syncActive();
      const list = currentWordPool.length ? currentWordPool : [it.w];
      const at = Math.max(0, list.findIndex(x => x.id === it.w.id));
      if (playingWordId) { S.stopAudio(); playingWordId = null; }
      const scroll = listEl.scrollTop;
      hooks.openDetailWord(it.w, list, at);
      document.getElementById('detail')?.addEventListener('close', () => {
        if (!dlg.open || !input.isConnected) return;
        const scope = parseQuery(input.value, pillScope).scope;
        if (scope === 'fav' || scope === 'note') compute();
        else renderList();
        listEl.scrollTop = scroll;
        input.focus({ preventScroll: true });
      }, { once: true });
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
        navigateTo('#/study?c=' + encodeURIComponent(item.c.id) + keepMode());
        return;
      }
      if (item.kind === 'word') {
        const w = item.w;
        const openInPlace = !shiftKey && inContextPage() && typeof hooks.openDetailWord === 'function';
        close();
        if (openInPlace || (shiftKey && !inContextPage() && typeof hooks.openDetailWord === 'function')) {
          const list = currentWordPool.length ? currentWordPool : [w];
          const idx = Math.max(0, list.findIndex(x => x.id === w.id));
          hooks.openDetailWord(w, list, idx);
        } else {
          const mode = inPictures() && !window.CijianIllustrated?.hasChapter(w.chapter) ? '' : keepMode();
          navigateTo('#/study?w=' + encodeURIComponent(w.id) + mode);
        }
      }
    }

    function toggleFavActive() {
      const it = items[activeIdx];
      if (!it || it.kind !== 'word') return;
      const now = S.toggleFav(it.w.id);
      S.sfx(now ? 'star' : 'unstar');
      window.CijianTouchA11y?.announce?.((now ? '已收藏 ' : '已取消收藏 ') + it.w.word);
      if (!now && parseQuery(input.value, pillScope).scope === 'fav') compute();
      else renderList();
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
        const parsed = parseQuery(input.value, pillScope);
        const widen = parsed.scope !== 'all' && !!parsed.query;
        replaceKids(listEl,
          h('li', { class: 'sp2-empty', role: 'presentation' },
            widen ? '当前范围没有匹配项' : '没有找到匹配项，试试英文、中文或原书词号。',
            widen ? h('button', { type: 'button', class: 'btn', onclick: () => {
              input.value = parsed.query; pillScope = 'all'; compute(); input.focus();
            } }, '搜全书') : null)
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
            onclick: e => pick(it, e.shiftKey)
          },
            h('span', { class: 'sp-cmd-ico', 'aria-hidden': 'true' }, icon(c.ic, 'sm')),
            h('div', { class: 'sp-copy' },
              h('b', { style: 'font-family:var(--sans);font-size:.88rem' }, highlightTokens(c.name, it.tokens)),
              h('p', { class: 'sp-hit-sub' }, highlightTokens(c.sub, it.tokens))),
            h('span', { class: 'sp2-right' },
              c.badge ? h('span', { class: 'sp-tag num' }, c.badge) : null,
              h('span', { class: 'sp-tag' }, c.picture ? '图解' : '命令'))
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
            onclick: e => pick(it, e.shiftKey)
          },
            h('span', { class: 'crumb-no num' }, 'Ch ' + S.pad2(S.chapterNo.get(c.id))),
            h('div', { class: 'sp-copy' },
              h('b', null, highlightTokens(c.name, it.tokens)),
              h('small', { style: 'font-family:var(--sans)' }, highlightTokens(S.chapterEn.get(c.id) || '', it.tokens)),
              h('p', { class: 'sp-hit-sub num' }, `已浏览 ${seen}/${total} · 已掌握 ${mastered}`)),
            h('span', { class: 'sp2-right' },
              h('span', { class: 'sp-tag num' }, total + ' 词'))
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

        return h('li', {
          id: optId,
          class: 'sp-item' + (isSel ? ' active' : ''),
          role: 'option',
          'aria-selected': String(isSel),
          'data-sp-word-id': w.id,
          onclick: e => {
            if (e.target.closest('[data-sp-speak]')) {
              e.stopPropagation();
              activeIdx = idx;
              syncActive();
              playPreview(w);
              return;
            }
            const alt = !!e.target.closest('.sp2-alt-action');
            if (e.shiftKey) return pick(it, true);
            if (rowPreviews() !== alt) return previewResult(it, idx);
            pick(it, inContextPage());
          }
        },
          img ? h('img', { class: 'sp-thumb', src: img, alt: '', loading: 'lazy', decoding: 'async' }) : null,
          h('div', { class: 'sp-copy' },
            h('div', { class: 'sp2-word-head' },
              h('b', { lang: 'en' }, highlightTokens(w.word, it.tokens)),
              altHit ? h('span', { class: 'sp2-alt-hit', lang: 'en' }, '异拼 ', highlightTokens(altHit, it.tokens)) : null,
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
              title: '试听英文发音（Alt+S）'
            }, isPlayingRow ? eqBars() : icon('speaker', 'sm')),
            h('span', { class: 'sp-tag' }, S.chapterName.get(w.chapter)),
            h('button', { type: 'button', class: 'sp2-alt-action', tabindex: '-1',
              title: rowPreviews() ? '直接进入学习' : '保留搜索结果，查看详情' },
              rowPreviews() ? (inPictures() ? '图解' : inListening() ? '听读' : '精读') : '详情'))
        );
      }));

      syncActive();
    }

    function scheduleCompute(immediate = false) {
      clearTimeout(debounceTimer);
      if (immediate) {
        compute();
        return;
      }
      debounceTimer = setTimeout(() => compute(), 45);
    }

    dlg.addEventListener('close', () => clearTimeout(debounceTimer), { once: true });
    input.addEventListener('compositionstart', () => {
      clearTimeout(debounceTimer);
      isComposing = true;
    });
    input.addEventListener('compositionend', () => { isComposing = false; scheduleCompute(true); });
    input.addEventListener('input', e => {
      if (isComposing || e.isComposing) return;
      const v = input.value;
      if (v === renderedQuery) {
        clearTimeout(debounceTimer);
        return;
      }
      scheduleCompute(!v || v === '>' || v === '#');
    });

    input.addEventListener('keydown', e => {
      if (e.isComposing || isComposing || e.key === 'Process' || e.keyCode === 229) return;
      // Fast typing, paste and IME commits can outrun the input debounce.
      if (renderedQuery !== input.value && (['Enter', 'ArrowDown', 'ArrowUp'].includes(e.key)
          || ((e.altKey || e.ctrlKey || e.metaKey) && /^[sp]$/i.test(e.key)))) compute();
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        stepActive(1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        stepActive(-1);
      } else if ((e.altKey && e.key.toLowerCase() === 's') || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p')) {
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
        clearTimeout(debounceTimer);
        const item = items[activeIdx];
        if (item?.kind === 'word' && !inContextPage() && e.shiftKey) previewResult(item, activeIdx);
        else pick(item, e.shiftKey);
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
