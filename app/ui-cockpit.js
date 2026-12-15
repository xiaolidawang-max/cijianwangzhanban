(() => {
  'use strict';

  const SVGNS = 'http://www.w3.org/2000/svg';
  const SNOOZE_KEY = 'cijian.brief.snooze.v1';
  const LAST_BACKUP_KEY = 'cijian.lastBackupAt.v1';

  let forecastSpan = 14;
  let chapterSort = 'order';
  let exportScope = '';
  let activeForecastRO = null;
  const expandedSections = new Set();
  window.addEventListener('hashchange', () => {
    if (location.hash.split('?')[0] !== '#/mine') expandedSections.clear();
  });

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

  function svgEl(tag, attrs = {}, ...kids) {
    const el = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v != null && v !== false) el.setAttribute(k, String(v));
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid != null && kid !== false && kid !== true) {
        el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
      }
    }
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
    const s = svgEl('svg', { class: 'i' + (cls ? ' ' + cls : ''), 'aria-hidden': 'true' });
    const u = svgEl('use', { href: '#i-' + name });
    s.append(u);
    return s;
  }

  function fmt(n) {
    return Number(n || 0).toLocaleString('en-US');
  }

  // Reserve 0% and 100% for genuinely empty and complete collections.
  function shareLabel(pct, places = 0) {
    const step = 10 ** -places;
    if (pct > 0 && pct < step) return '<' + step + '%';
    if (pct < 100 && pct > 100 - step) return '>' + (100 - step) + '%';
    return pct.toFixed(places) + '%';
  }

  function speakerBtn(S, w, label) {
    return h('button', {
      type: 'button',
      class: 'icon-btn bare',
      'data-sfx': 'none',
      'aria-label': label || ('播放 ' + w.word + ' 的发音'),
      title: '听英文发音',
      onclick: e => { e.stopPropagation(); S.playWord(w, false); }
    }, icon('speaker'));
  }

  function weekdayMon0FromKey(dateKey) {
    const parts = String(dateKey || '').split('-').map(Number);
    if (parts.length === 3 && parts.every(Number.isFinite)) {
      const d = new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
      return (d.getDay() + 6) % 7;
    }
    return (new Date().getDay() + 6) % 7;
  }

  // ================= SAFE DATA ADAPTERS =================
  function getSrsMap(S) {
    if (typeof S.srsMap === 'function') return S.srsMap() || {};
    return S.ls.get('cijian.app.srs.v1', {}) || {};
  }

  function getSrsRecord(S, id) {
    if (typeof S.srsRecordOf === 'function') return S.srsRecordOf(id);
    return getSrsMap(S)[id] || null;
  }

  function getMemoryPyramid(S) {
    if (typeof S.memoryPyramid === 'function') {
      const p = S.memoryPyramid();
      if (p && typeof p === 'object') return p;
    }
    const m = S.masteryMap();
    const srs = getSrsMap(S);
    let longTerm = 0, stable = 0, consolidating = 0, vague = 0, relearning = 0;
    for (const w of S.words) {
      const st = m[w.id];
      const rec = srs[w.id];
      if (!st && !rec) continue;
      const stage = rec?.stage ?? (st === 'good' ? 2 : st === 'vague' ? 1 : 0);
      if (st === 'again' || stage === 0) relearning++;
      else if (st === 'vague' || stage === 1) vague++;
      else if (stage >= 6) longTerm++;
      else if (stage >= 4) stable++;
      else consolidating++;
    }
    const graded = longTerm + stable + consolidating + vague + relearning;
    const goodSum = longTerm + stable + consolidating;
    const fresh = Math.max(0, S.words.length - graded);
    const retentionPct = graded > 0 ? Math.round((goodSum / graded) * 100) : 0;
    return { longTerm, stable, consolidating, vague, relearning, fresh, total: S.words.length, retentionPct };
  }

  function getLeechWords(S) {
    if (typeof S.leechWords === 'function') {
      const list = S.leechWords();
      if (Array.isArray(list)) return list;
    }
    const srs = getSrsMap(S);
    return S.words
      .filter(w => Boolean(srs[w.id]?.leech))
      .sort((a, b) => (srs[b.id]?.lapses || 0) - (srs[a.id]?.lapses || 0));
  }

  function getForecastDays(S, days = 14) {
    if (typeof S.forecastDays === 'function') {
      const arr = S.forecastDays(days);
      if (Array.isArray(arr) && arr.length) return arr;
    }
    return Array.from({ length: days }, (_, offset) => {
      const dateKey = S.todayKey(-offset);
      const label = offset === 0 ? '今日' : offset === 1 ? '明日' : dateKey.slice(5);
      return { offset, dateKey, label, isToday: offset === 0, count: 0, overdueCount: 0 };
    });
  }

  function bestStreakFromActivity(actObj) {
    const keys = Object.keys(actObj || {}).filter(k => /^\d{4}-\d{2}-\d{2}$/.test(k) && (actObj[k] || 0) > 0).sort();
    if (!keys.length) return { best: 0, totalDays: 0 };
    let best = 1, cur = 1;
    for (let i = 1; i < keys.length; i++) {
      const prevT = Date.parse(keys[i - 1] + 'T00:00:00Z');
      const curT = Date.parse(keys[i] + 'T00:00:00Z');
      const diffDays = Math.round((curT - prevT) / 86400000);
      if (diffDays === 1) {
        cur++;
        if (cur > best) best = cur;
      } else if (diffDays > 1) {
        cur = 1;
      }
    }
    return { best, totalDays: keys.length };
  }

  function countScopeWords(S, scope) {
    if (scope === 'all') return S.words.length;
    if (scope === 'due') return S.dueWords().length;
    if (scope === 'leech') return getLeechWords(S).length;
    if (scope === 'hard') return S.hardWords().length;
    if (scope === 'fav') return [...S.favSet()].filter(id => S.byId.has(id)).length;
    if (scope === 'note') return S.countAllNotes();
    return 0;
  }

  // ================= 1. COMPACT 1-LINE CONTEXTUAL BRIEF STRIP (#/study Top) =================
  function renderBriefStrip(ctx = {}) {
    const S = store();
    if (!S || !S.words?.length) return null;
    if (ctx.deck) return null;

    const nav = hash => {
      if (typeof ctx.navigate === 'function') ctx.navigate(hash);
      else location.hash = hash;
    };

    const dueN = typeof ctx.dueCount === 'number' ? ctx.dueCount : S.dueWords().length;
    const leechN = typeof ctx.leechCount === 'number' ? ctx.leechCount : getLeechWords(S).length;
    const snoozedToday = S.ls.get(SNOOZE_KEY, '') === S.todayKey(0);
    if (snoozedToday || (dueN <= 0 && leechN < 3)) return null;

    let stripEl;
    const snoozeToday = () => {
      S.ls.set(SNOOZE_KEY, S.todayKey(0));
      stripEl?.remove();
      ctx.onDismiss?.();
    };

    if (dueN > 0) {
      stripEl = h('aside', { class: 'ck-brief ck-brief-due', role: 'region', 'aria-label': '今日到期复习提醒' },
        h('div', { class: 'ck-brief-main' },
          h('span', { class: 'ck-brief-ico', 'aria-hidden': 'true' }, icon('spark', 'xs')),
          h('div', { class: 'ck-brief-copy' },
            h('b', null, `今天有 ${dueN} 个词待复习`),
            h('small', null, '可随时返回当前词卡'))),
        h('div', { class: 'ck-brief-acts' },
          h('button', { type: 'button', class: 'btn primary', style: 'height:28px;padding:0 .7rem;font-size:.77rem', onclick: () => nav('#/study?deck=due') },
            `立即复习（${dueN}）`, icon('arrow', 'xs')),
          leechN > 0 ? h('button', { type: 'button', class: 'btn', style: 'height:28px;padding:0 .6rem;font-size:.76rem', onclick: () => nav('#/study?deck=leech') },
            `顽固词（${leechN}）`) : null,
          h('button', { type: 'button', class: 'btn quiet', style: 'height:28px;padding:0 .48rem;font-size:.74rem', onclick: snoozeToday }, '稍后'))
      );
      return stripEl;
    }

    stripEl = h('aside', { class: 'ck-brief ck-brief-due', role: 'region', 'aria-label': '顽固错词攻坚提醒' },
      h('div', { class: 'ck-brief-main' },
        h('span', { class: 'ck-brief-ico', 'aria-hidden': 'true' }, icon('flame', 'xs')),
        h('div', { class: 'ck-brief-copy' },
          h('b', null, `累计 ${leechN} 个顽固高频错词`),
          h('small', null, '试试听写或语境填空'))),
      h('div', { class: 'ck-brief-acts' },
        h('button', { type: 'button', class: 'btn primary', style: 'height:28px;padding:0 .7rem;font-size:.77rem', onclick: () => nav('#/study?deck=leech') },
          `顽固词特训（${leechN}）`, icon('arrow', 'xs')),
        h('button', { type: 'button', class: 'btn quiet', style: 'height:28px;padding:0 .48rem;font-size:.74rem', onclick: snoozeToday }, '稍后'))
    );
    return stripEl;
  }

  // ================= 2. PERSONAL LEXICON MASTERY COCKPIT (#/mine) =================
  function renderMine(viewEl, hooks = {}) {
    const S = store();
    if (!S || !viewEl) return;

    if (activeForecastRO) {
      activeForecastRO.disconnect();
      activeForecastRO = null;
    }

    const toast = msg => {
      if (typeof hooks.toast === 'function') hooks.toast(msg);
    };
    const syncSidebar = () => hooks.syncSidebar?.();
    const syncSfxBtn = () => hooks.syncSfxBtn?.();
    const syncThemeBtn = () => hooks.syncThemeBtn?.();
    const nav = hash => {
      if (typeof hooks.navigate === 'function') hooks.navigate(hash);
      else location.hash = hash;
    };
    const refreshMine = () => {
      if (typeof hooks.refreshMine === 'function') hooks.refreshMine();
      else renderMine(viewEl, hooks);
    };

    syncSidebar();

    const saved = S.ls.get(S.POS_KEY, null);
    const cur = saved && S.byId.get(saved.id);
    const favs = [...S.favSet()].map(id => S.byId.get(id)).filter(Boolean);
    const dueList = S.dueWords();
    const dueCount = dueList.length;
    const dueByChapter = new Map();
    for (const dw of dueList) dueByChapter.set(dw.chapter, (dueByChapter.get(dw.chapter) || 0) + 1);
    const hardCount = S.hardWords().length;
    const leeches = getLeechWords(S);
    const leechCount = leeches.length;
    const p = S.progress();
    const seen = S.chapters.reduce((sum, c) => sum + S.seenCount(p, c.id), 0);
    const seenPct = S.words.length ? (seen / S.words.length) * 100 : 0;
    const pyr = getMemoryPyramid(S);
    const mastery = S.masteryMap();
    const gradedTotal = (pyr.longTerm || 0) + (pyr.stable || 0) + (pyr.consolidating || 0) + (pyr.vague || 0) + (pyr.relearning || 0);

    // ---- 1. Accessible 16-Week Calendar Heatmap (04:00 Aligned + Roving Tabindex!) ----
    const act = S.ls.get(S.ACT_KEY, {}) || {};
    const { best: bestStreak, totalDays: totalActiveDays } = bestStreakFromActivity(act);
    const curStreak = S.streakDays();
    const effectiveBest = Math.max(bestStreak, curStreak);

    const todayDateKey = S.todayKey(0);
    const todayDow = weekdayMon0FromKey(todayDateKey); // Mon=0..Sun=6 synced to 04:00 AM study day!
    const HM_WEEKS = 16;
    const totalSlots = (HM_WEEKS - 1) * 7 + (todayDow + 1);
    const hmDetailEl = h('div', { class: 'ck-hm-detail num', role: 'status', 'aria-live': 'polite' });
    const cells = [];
    const cellMeta = [];
    let activeDaysSpan = 0, totalOpsSpan = 0;
    let selectedHmIdx = totalSlots - 1;

    function selectHmIndex(idx, moveFocus = false) {
      if (idx < 0 || idx >= cells.length) return;
      selectedHmIdx = idx;
      cells.forEach((c, i) => {
        const on = i === idx;
        c.classList.toggle('is-selected', on);
        c.setAttribute('tabindex', on ? '0' : '-1');
      });
      const { k, n } = cellMeta[idx];
      const goal = S.opts.dailyGoal || 30;
      // Past days only store a count, not the goal in effect on that day.
      const badge = k === todayDateKey && n >= goal ? ' · 已达成今日目标' : n > 0 ? '' : ' · 当日未打卡';
      replaceKids(hmDetailEl,
        h('b', null, k),
        h('span', null, `已学 ${n} 词${badge}`)
      );
      if (moveFocus) cells[idx]?.focus();
    }

    for (let d = totalSlots - 1, idx = 0; d >= 0; d--, idx++) {
      const k = S.todayKey(d);
      const n = act[k] || 0;
      if (n > 0) { activeDaysSpan++; totalOpsSpan += n; }
      const lvl = n >= 20 ? 4 : n >= 10 ? 3 : n >= 4 ? 2 : n >= 1 ? 1 : 0;
      const tip = `${k} · 已学 ${n} 词`;
      const myIdx = idx;
      cellMeta.push({ k, n });
      const cell = h('span', {
        class: 'hm-cell' + (k === todayDateKey ? ' is-selected' : ''),
        tabindex: k === todayDateKey ? '0' : '-1',
        role: 'gridcell',
        'data-l': String(lvl),
        title: tip,
        'aria-label': tip,
        onpointermove: e => {
          if (e.pointerType !== 'touch' && selectedHmIdx !== myIdx) selectHmIndex(myIdx, false);
        },
        onclick: () => selectHmIndex(myIdx, true),
        onfocus: () => selectHmIndex(myIdx, false),
        onkeydown: e => {
          let target = -1;
          if (e.key === 'ArrowUp') target = myIdx - 1;
          else if (e.key === 'ArrowDown') target = myIdx + 1;
          else if (e.key === 'ArrowLeft') target = myIdx - 7;
          else if (e.key === 'ArrowRight') target = myIdx + 7;
          else if (e.key === 'Home') target = 0;
          else if (e.key === 'End') target = cells.length - 1;
          else if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            selectHmIndex(myIdx, false);
            return;
          }
          if (target >= 0 && target < cells.length) {
            e.preventDefault();
            selectHmIndex(target, true);
          }
        }
      });
      cells.push(cell);
    }
    const milestoneNames = new Map([
      [3, '初识'], [7, '周度笃行'], [14, '双周坚韧'], [21, '习惯养成'],
      [30, '月度满贯'], [60, '词海行者'], [100, '真经大师']
    ]);
    const milestones = [...milestoneNames.keys()];
    const nextMs = milestones.find(days => days > effectiveBest);
    const milestonesEl = h('div', { class: 'ck-milestones' },
      h('div', null, '连续学习记录', h('span', null, nextMs ? '下一目标 ' + nextMs + ' 天' : '已完成全部目标')),
      h('div', { class: 'ck-ms-list' }, milestones.map(days => {
        const unlocked = effectiveBest >= days;
        const label = days + ' 天';
        const desc = milestoneNames.get(days) + ' · ' + (unlocked ? label + '已达成' : '连续学习 ' + label + '可达成');
        return h('span', { class: 'ck-medal' + (unlocked ? ' is-unlocked' : ''), title: desc, 'aria-label': desc },
          unlocked ? icon('check', 'xs') : null, label);
      })),
      h('small', null, '历史最佳 ' + effectiveBest + ' 天，累计学习 ' + totalActiveDays + ' 天。每天凌晨 4 点开始新的学习日。')
    );

    const todayN = S.todayCount();
    const chapterId = cur?.chapter || S.chapters[0].id;
    const chapterHref = '#/study?c=' + encodeURIComponent(chapterId);
    const pictures = window.CijianIllustrated;
    const resumePictures = !!(cur && cur.chapter === saved.chapter && (saved.mode === 'illustrated' || saved.pic)
      && pictures?.hasChapter(cur.chapter));
    const extra = resumePictures && pictures.supplementFor?.(cur, saved.pic);
    const guessing = resumePictures && saved.guess === true;
    const lastTitle = guessing ? '看图猜词' : extra?.w || cur?.word;
    const cardHref = cur ? '#/study?w=' + encodeURIComponent(cur.id) : chapterHref;
    const targetHref = guessing ? chapterHref + '&i=' + S.byChapter.get(chapterId).indexOf(cur) + '&guess=1' : cardHref;
    const resumeHref = resumePictures ? targetHref + '&mode=illustrated' + (extra ? '&pic=' + encodeURIComponent(extra.art) : '') : cardHref;
    const isNew = !cur && !dueCount && !gradedTotal && !totalActiveDays && seen <= 1;
    const leadText = () => dueCount ? '先复习 ' + fmt(dueCount) + ' 个词'
      : isNew ? (S.opts.sprintSize ? '从第一组开始' : '从第一词开始')
      : S.chapterName.get(chapterId);
    const headline = h('h2', null, leadText());
    const resumeLabel = isNew ? '开始学习' : guessing ? '继续猜词' : resumePictures ? '继续图解' : '继续学习';
    const startSprint = () => nav(resumeHref);
    // Keep disclosures independent, including after a refresh from another tab.
    const fold = (id, glyph, title, hint, ...content) => h('details', {
      class: 'ck-fold', id: 'ck-' + id, open: expandedSections.has(id),
      ontoggle: e => {
        if (!e.currentTarget.isConnected) return;
        if (e.currentTarget.open) {
          expandedSections.add(id);
          prepareSection(id);
        }
        else expandedSections.delete(id);
      }
    }, h('summary', null,
      icon(glyph), h('span', { class: 'ck-fold-title' }, title),
      h('span', { class: 'ck-fold-hint num' }, hint), icon('down', 'ck-chevron')),
    h('div', { class: 'ck-panels' }, content));
    // These two sections scan every word for legacy notes. Never make the
    // daily overview or a change in learning preferences pay for that scan.
    function prepareSection(id) {
      if (id === 'words' && !collections.hasChildNodes()) renderCollections();
      if (id === 'backup' && !scopeBarHost.hasChildNodes()) renderScopedExportBar();
    }
    const jumpTo = (el, focusGoal = false) => {
      const section = el.closest('.ck-fold');
      if (el === exportPanel) prepareSection('backup');
      section.open = true;
      const target = focusGoal && el.querySelector('.setting [aria-pressed="true"]');
      (target || section.querySelector('summary')).focus({ preventScroll: true });
      section.scrollIntoView({ block: 'start' });
    };

    const dailyProgress = svgEl('circle', { cx: 90, cy: 90, r: 74, pathLength: 100, class: 'ck-dial-fill' });
    const goalLabel = h('span', { class: 'ck-dial-label' });
    const dailyDial = h('button', {
      class: 'ck-dial num', type: 'button', title: '调整每日学习目标',
      'aria-controls': 'ck-settings', onclick: () => jumpTo(settingsPanel, true)
    },
      svgEl('svg', { viewBox: '0 0 180 180', 'aria-hidden': 'true' },
        Array.from({ length: 60 }, (_, i) => svgEl('line', {
          x1: 90, x2: 90, y1: 3, y2: i % 5 ? 6 : 10, transform: 'rotate(' + (i * 6) + ' 90 90)'
        })),
        svgEl('circle', { cx: 90, cy: 90, r: 74, class: 'ck-dial-track' }), dailyProgress),
      h('span', null, '今日已学'), h('b', null, fmt(todayN)), goalLabel
    );
    const unseenCount = Math.max(0, S.words.length - seen);
    const eta = h('span', { class: 'ck-eta' });
    const goalHint = h('span', { class: 'ck-goal-hint' });
    const goalSummary = h('span');
    let updateOverviewGoal = () => {};
    function updateGoal() {
      const goal = S.opts.dailyGoal || 30;
      updateOverviewGoal(goal);
      dailyProgress.setAttribute('stroke-dasharray', Math.min(100, todayN / goal * 100) + ' 100');
      dailyDial.setAttribute('aria-label', '今天已学 ' + todayN + ' 词，目标 ' + goal + ' 词，调整目标');
      goalLabel.textContent = '目标 ' + goal + ' 词';
      goalSummary.textContent = '每日 ' + goal + ' 词 · ' + (S.opts.sprintSize ? S.opts.sprintSize + ' 词一组' : '自由浏览');
      headline.textContent = leadText();
      goalHint.textContent = todayN >= goal ? '已完成今日目标' : '今天还差 ' + (goal - todayN) + ' 词';
      eta.textContent = unseenCount ? '每天看 ' + goal + ' 个新词，约 ' + Math.ceil(unseenCount / goal) + ' 天看完全书' : '已浏览全书';
      selectHmIndex(selectedHmIdx);
    }
    updateGoal();

    const hero = h('section', { class: 'ck-lead span-2', 'aria-label': '今日学习' },
      h('div', { class: 'ck-cover' },
        h('div', { class: 'ck-lead-copy' },
          h('div', { class: 'ck-edition' }, icon('book', 'sm'), '雅思词汇真经', h('span', null, S.chapters.length + ' 章 · ' + fmt(S.words.length) + ' 词')),
          headline,
          h('p', null, isNew
            ? '给学过的词做自评，词间会安排下次复习。'
            : [guessing ? h('span', null, '正在看图猜词') : cur ? h('span', null, '上次学到 ', h('b', { lang: 'en' }, lastTitle)) : null, goalHint]),
          h('div', { class: 'ck-lead-actions' },
            isNew ? h('button', { type: 'button', class: 'btn', onclick: startSprint }, '开始学习', icon('arrow', 'sm'))
              : h('a', { class: 'btn', href: dueCount ? '#/study?deck=due' : resumeHref }, dueCount ? '开始复习' : resumeLabel, icon('arrow', 'sm')),
            dueCount ? h('a', { class: 'btn', href: resumeHref }, resumeLabel)
              : h('a', { class: 'btn', href: chapterHref + '&mode=quiz' }, '做 10 题速测'))),
        dailyDial));

    const collectionSummary = h('span');
    const collections = h('nav', { class: 'ck-collections span-2', 'aria-label': '复习与个人词表' });
    function renderCollections() {
      const noteCount = S.countAllNotes();
      const personalCount = S.personalNotes ? Object.keys(S.personalNotes().notes).length : null;
      const meaningCount = S.countCustomMeanings();
      replaceKids(collections,
        [['#/study?deck=due', '当前到期', dueCount], ['#/study?deck=hard', '生词本', hardCount],
         ['#/study?deck=leech', '顽固错词', leechCount], ['#/lookup?scope=fav', '我的收藏', favs.length],
         ['#/lookup?scope=note', '带笔记词', noteCount, personalCount == null ? '' : `自写 ${fmt(personalCount)} · 内置 ${fmt(Math.max(0, noteCount - personalCount))}`],
         ['#/lookup?scope=custom', '自编释义', meaningCount]]
          .map(([href, label, value, detail]) => h('a', { href }, h('span', null, label), h('b', { class: 'num' }, fmt(value)),
            detail ? h('small', null, detail) : null)));
    }

    const heroLeftPanel = h('section', { class: 'panel ck-calendar' },
      h('div', { class: 'ck-head-row' }, h('h2', null, '学习日历'),
        h('span', { class: 'hm-legend', 'aria-hidden': 'true' }, '少 ', [0, 1, 2, 3, 4].map(l => h('i', { class: 'hm-legend-swatch', 'data-l': String(l) })), ' 多')),
      h('div', { class: 'ck-calendar-intro num' },
        h('span', null, '连续学习 ', h('b', null, curStreak), ' 天'),
        h('span', null, '近 16 周学习 ' + activeDaysSpan + ' 天，累计 ' + fmt(totalOpsSpan) + ' 词次')),
      h('div', { class: 'hm-cal-row' },
        h('div', { class: 'hm-days', 'aria-hidden': 'true' }, ['一', '', '三', '', '五', '', '日'].map(d => h('span', null, d))),
        h('div', { class: 'heatmap', style: '--hm-cols:' + HM_WEEKS, role: 'grid',
          'aria-label': '近 16 周学习记录，可用方向键查看每天的学习量' }, cells)),
      hmDetailEl, milestonesEl);

    // Each tier is a share of rated words. Book coverage includes unrated views.
    const pyrTiers = [
      ['长期稳固', pyr.longTerm || 0, 'var(--ck-emerald)', '进入长期复习阶段'],
      ['稳定掌握', pyr.stable || 0, 'var(--ck-teal)', '已进入较长的复习间隔'],
      ['正在巩固', pyr.consolidating || 0, 'var(--ck-mint)', '已掌握，仍需巩固'],
      ['模糊', pyr.vague || 0, 'var(--ck-amber)', '标记为模糊'],
      ['需重学', pyr.relearning || 0, 'var(--ck-coral)', '标记为不认识']
    ];
    const seenLabel = shareLabel(seenPct, 1);
    const heroRightPanel = h('section', { class: 'panel ck-memory' },
      h('div', { class: 'ck-head-row' }, h('h2', null, '记忆分布'),
        hardCount ? h('a', { class: 'ck-text-link', href: '#/lookup?scope=hard' }, '查看生词表', icon('arrow', 'xs')) : null),
      h('div', { class: 'ck-calendar-intro num' },
        h('span', null, '已标记 ', h('b', null, fmt(gradedTotal)), ' 词'),
        h('span', { title: '根据每个词的上次复习时间和复习间隔估算' },
          gradedTotal ? '预估记忆留存率 ' + pyr.retentionPct + '%' : '标记后可查看留存率')),
      h('div', { class: 'ck-pyramid' },
        pyrTiers.map(([lbl, cnt, color, tip]) => {
          const pct = gradedTotal ? cnt / gradedTotal * 100 : 0;
          const share = shareLabel(pct);
          return h('div', { class: 'ck-pyr-row', title: tip },
            h('span', { class: 'ck-pyr-lbl' }, h('i', { style: 'background:' + color }), lbl),
            h('div', { class: 'ck-pyr-track' }, h('span', { class: 'ck-pyr-fill', style: 'width:' + pct + '%;background:' + color })),
            h('span', { class: 'ck-pyr-val num' }, fmt(cnt), gradedTotal ? h('small', null, share) : null));
        })),
      h('div', { class: 'ck-cov-wrap' },
        h('div', { class: 'ck-cov-head num' },
          h('span', null, '已浏览 ', h('b', null, fmt(seen) + ' / ' + fmt(S.words.length)), '（' + seenLabel + '）'),
          h('span', null, '未标记 ' + fmt(S.words.length - gradedTotal) + ' 词')),
        h('div', { class: 'ck-cov-track', 'aria-hidden': 'true' }, h('span', { style: 'width:' + seenPct + '%' })),
        eta));
    // ---- 3. Responsive 7 / 14-Day Review Forecast SVG Chart + Floating Tooltip + Empty Onboarding ----
    const forecastHost = h('div');
    const fcSpanSeg = h('div', { class: 'seg compact', role: 'group', 'aria-label': '预测天数' });
    const outlook = getForecastDays(S, 14);
    const laterToday = Math.max(0, outlook[0].count - dueCount);
    const nextDay = outlook.slice(1).find(day => day.count);
    const reviewSummary = laterToday ? `今天稍后还有 ${fmt(laterToday)} 词到期`
      : nextDay ? `${nextDay.label}复习 ${fmt(nextDay.count)} 词`
      : dueCount ? `现在可复习 ${fmt(dueCount)} 词`
      : gradedTotal ? '近 14 天暂无到期词' : '标记词卡后自动安排';

    function renderForecastSection(hostWidth = 0) {
      replaceKids(fcSpanSeg, ...[[7, '7 天'], [14, '14 天']].map(([d, lbl]) =>
        h('button', {
          type: 'button',
          'aria-pressed': String(forecastSpan === d),
          onclick: () => {
            forecastSpan = d;
            renderForecastSection(forecastHost.clientWidth);
            fcSpanSeg.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
          }
        }, lbl)
      ));

      const buckets = outlook.slice(0, forecastSpan);
      const totalUpcoming = buckets.reduce((s, b) => s + (b.count || 0), 0);

      if (totalUpcoming === 0 && gradedTotal === 0) {
        replaceKids(forecastHost,
          h('div', { class: 'ck-fc-empty' },
            h('b', null, '还没有复习安排'),
            h('p', null, '在词卡上标记熟悉程度，这里就会显示每天需要复习多少词。'),
            h('a', { class: 'ck-text-link', href: cardHref }, '去标记词卡', icon('arrow', 'sm')))
        );
        return;
      }

      const effW = hostWidth || forecastHost.clientWidth || 540;
      const isCompact = effW < 420;
      const W = isCompact ? 320 : 520;
      const H = isCompact ? 158 : 182;
      const padL = 38, padR = 14, topY = 26, baseY = H - 28, chartH = baseY - topY;
      const rawMax = Math.max(4, ...buckets.map(b => b.count || 0));
      const maxVal = rawMax <= 10 ? Math.ceil(rawMax / 2) * 2 : Math.ceil(rawMax / 10) * 10;
      const slotW = (W - padL - padR) / buckets.length;
      const barW = Math.min(isCompact ? 18 : 28, Math.max(9, slotW * 0.58));

      const readoutEl = h('span', { class: 'num', role: 'status' });
      const showTotal = () => replaceKids(readoutEl,
        `含今天在内，${forecastSpan} 天预计复习 `, h('b', { style: 'color:var(--ink)' }, fmt(totalUpcoming)), ' 词');
      showTotal();
      const floatTip = h('div', { class: 'ck-fc-tip num', 'aria-hidden': 'true' });

      const ySteps = [0, 0.5, 1];
      const gridLines = ySteps.flatMap(ratio => {
        const y = (baseY - chartH * ratio).toFixed(1);
        const val = Math.round(maxVal * ratio);
        return [
          svgEl('line', { class: 'ck-fc-grid', x1: padL, y1: y, x2: W - padR, y2: y }),
          svgEl('text', { class: 'ck-fc-axis-lbl', x: padL - 6, y: (Number(y) + 3.5).toFixed(1) }, String(val))
        ];
      });

      const groupNodes = [];

      function activateBar(idx, showFloat = true, moveFocus = false) {
        if (idx < 0 || idx >= buckets.length) return;
        const b = buckets[idx];
        const cnt = b.count || 0;
        groupNodes.forEach((g, gi) => {
          g.classList.toggle('is-active', gi === idx);
          g.setAttribute('tabindex', gi === idx ? '0' : '-1');
        });
        replaceKids(readoutEl,
          h('b', { style: 'color:var(--ink)' }, b.dateKey),
          ` · ${b.isToday && laterToday ? '预计复习' : '待复习'} ${cnt} 词`,
          b.overdueCount ? `（含逾期 ${b.overdueCount} 词）` : null
        );
        if (showFloat) {
          const cxPct = ((padL + slotW * idx + slotW / 2) / W) * 100;
          const clampedPct = Math.min(78, Math.max(22, cxPct));
          floatTip.style.left = clampedPct.toFixed(1) + '%';
          floatTip.textContent = `${b.dateKey.slice(5)} · ${cnt} 词`;
          floatTip.classList.add('is-visible');
        }
        if (moveFocus) groupNodes[idx]?.focus();
      }

      const barGroups = buckets.map((b, i) => {
        const cx = padL + slotW * i + slotW / 2;
        const cnt = b.count || 0;
        const hPx = cnt > 0 ? (cnt / maxVal) * chartH : 0;
        const y = baseY - hPx;
        const showTick = forecastSpan <= 7
          ? true
          : (isCompact ? (i === 0 || i === 4 || i === 8 || i === 13) : (i === 0 || [3, 6, 9, 13].includes(i)));
        const tickLabel = b.isToday
          ? '今日'
          : (b.dateKey || '').slice(5).replace('-', '/');
        const barCls = 'ck-fc-bar' + (cnt === 0 ? ' is-empty' : b.isToday ? (b.overdueCount > 0 ? ' is-overdue' : ' is-today') : '');
        const desc = `${b.dateKey}（${b.label}）：预计复习 ${cnt} 词`
          + (b.isToday && laterToday ? `，当前到期 ${dueCount} 词，稍后到期 ${laterToday} 词` : '')
          + (b.overdueCount ? `（含逾期 ${b.overdueCount} 词）` : '');

        const g = svgEl('g', {
          class: 'ck-fc-bar-group',
          tabindex: i === 0 ? '0' : '-1',
          role: 'button',
          'aria-label': desc
        },
          svgEl('title', {}, desc),
          svgEl('rect', { class: 'ck-fc-hit', x: (cx - slotW / 2 + 1).toFixed(1), y: (topY - 12).toFixed(1), width: Math.max(8, slotW - 2).toFixed(1), height: (chartH + 34).toFixed(1) }),
          svgEl('rect', { class: barCls, x: (cx - barW / 2).toFixed(1), y: y.toFixed(1), width: barW.toFixed(1), height: hPx.toFixed(1), rx: 4 }),
          cnt > 0 && slotW > String(cnt).length * 7 + 2 ? svgEl('text', { class: 'ck-fc-val', x: cx.toFixed(1), y: Math.max(15, y - 5).toFixed(1) }, String(cnt)) : null,
          showTick ? svgEl('text', { class: 'ck-fc-lbl' + (b.isToday ? ' is-today' : ''), x: cx.toFixed(1), y: (baseY + 18).toFixed(1) }, tickLabel) : null
        );
        // Scrolling a focused chart into view can synthesize mouseenter on a different bar.
        g.addEventListener('pointermove', e => {
          if (e.pointerType !== 'touch' && !g.classList.contains('is-active')) activateBar(i);
        });
        g.addEventListener('focus', () => activateBar(i, true, false));
        g.addEventListener('click', () => {
          activateBar(i, true, false);
          if (b.isToday && dueCount > 0) nav('#/study?deck=due');
        });
        g.addEventListener('keydown', e => {
          if (e.key === 'ArrowRight') { e.preventDefault(); activateBar(Math.min(buckets.length - 1, i + 1), true, true); }
          else if (e.key === 'ArrowLeft') { e.preventDefault(); activateBar(Math.max(0, i - 1), true, true); }
          else if (e.key === 'Home') { e.preventDefault(); activateBar(0, true, true); }
          else if (e.key === 'End') { e.preventDefault(); activateBar(buckets.length - 1, true, true); }
          else if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            activateBar(i, true, false);
            if (b.isToday && dueCount > 0) nav('#/study?deck=due');
          }
        });
        groupNodes.push(g);
        return g;
      });

      const svg = svgEl('svg', {
        class: 'ck-forecast-svg',
        viewBox: `0 0 ${W} ${H}`,
        role: 'group',
        'aria-label': `未来 ${forecastSpan} 天待复习词汇分布柱状图（使用左右方向键查看每日详情）`
      }, gridLines, barGroups);

      const resetBar = () => {
        floatTip.classList.remove('is-visible');
        groupNodes.forEach(g => g.classList.remove('is-active'));
        showTotal();
      };
      const svgWrap = h('div', {
        class: 'ck-forecast-svg-wrap',
        onmouseleave: () => {
          const focused = groupNodes.indexOf(document.activeElement);
          if (focused >= 0) activateBar(focused);
          else resetBar();
        },
        onfocusout: e => { if (!svg.contains(e.relatedTarget)) resetBar(); }
      }, floatTip, svg);

      replaceKids(forecastHost,
        svgWrap,
        h('div', { class: 'ck-fc-foot' },
          h('div', null, readoutEl, laterToday ? h('div', null, `今天稍后还有 ${laterToday} 词到期`) : null),
          dueCount > 0
            ? h('a', { class: 'btn primary', style: 'height:28px;padding:0 .72rem;font-size:.77rem', href: '#/study?deck=due' }, `去复习 ${dueCount} 词`, icon('arrow', 'xs'))
            : h('span', null, '目前没有到期词'))
      );
    }
    renderForecastSection();

    if (typeof ResizeObserver === 'function') {
      let lastCompact = false;
      activeForecastRO = new ResizeObserver(entries => {
        if (!forecastHost.isConnected) {
          activeForecastRO?.disconnect();
          activeForecastRO = null;
          return;
        }
        const w = entries[0]?.contentRect?.width || 0;
        if (!w) return;
        const compact = w < 420;
        if (compact !== lastCompact) {
          renderForecastSection(w);
        }
        lastCompact = compact;
      });
      activeForecastRO.observe(forecastHost);
    }

    const forecastPanel = h('section', { class: 'panel' },
      h('div', { class: 'ck-head-row' },
        h('h2', null, '到期预测'),
        fcSpanSeg),
      forecastHost
    );

    // ---- 4. Top 10 Stubborn Leech Words Leaderboard ----
    function resolveConfusedWord(rec) {
      const cw = rec?.confusedWith;
      let key = '';
      if (Array.isArray(cw) && cw.length) {
        const first = cw[0];
        key = typeof first === 'string' ? first : (first?.id || first?.word || '');
      } else if (cw && typeof cw === 'object') {
        const top = Object.entries(cw).sort((a, b) => (Number(b[1]) || 0) - (Number(a[1]) || 0))[0];
        if (top?.[0]) key = top[0];
      }
      if (!key) return '';
      return S.byId?.get(key)?.word || key;
    }

    const topLeeches = leeches.slice(0, 10);
    const leechPanel = h('section', { class: 'panel' },
      h('div', { class: 'ck-head-row' },
        h('h2', null, `顽固错词 · ${leechCount}`),
        leechCount > 0 ? h('div', { style: 'display:flex;gap:.32rem;flex-wrap:wrap' },
          h('a', { class: 'btn primary', style: 'height:27px;padding:0 .62rem;font-size:.75rem', href: '#/study?deck=leech&mode=typing' }, icon('keyboard', 'xs'), '听写'),
          h('a', { class: 'btn', style: 'height:27px;padding:0 .58rem;font-size:.75rem', href: '#/study?deck=leech&mode=cloze' }, icon('cloze', 'xs'), '语境挖空'),
          h('a', { class: 'btn', style: 'height:27px;padding:0 .58rem;font-size:.75rem', href: '#/study?deck=leech&mode=quiz' }, icon('quiz', 'xs'), '速测')) : null),
      topLeeches.length
        ? h('ul', { class: 'ck-leech-list' }, topLeeches.map((w, idx) => {
            const rec = getSrsRecord(S, w.id);
            const lapses = rec?.lapses || 1;
            const confWord = resolveConfusedWord(rec);
            return h('li', { class: 'ck-leech-item' },
              h('button', {
                type: 'button',
                class: 'ck-leech-main',
                title: '点击查看词条详情与笔记',
                onclick: () => {
                  if (typeof hooks.openDetailWord === 'function') hooks.openDetailWord(w, topLeeches, idx);
                  else nav('#/study?w=' + encodeURIComponent(w.id));
                }
              },
                h('span', { class: 'ck-leech-rank num' }, '#' + S.pad2(idx + 1)),
                h('b', { lang: 'en' }, w.word),
                confWord ? h('span', { class: 'ck-leech-conf', lang: 'en', title: '曾与该词混淆误选' }, '易混 ' + confWord) : null,
                h('span', { class: 'ck-leech-meaning' }, S.plainMeaning(w))),
              h('span', { style: 'display:inline-flex;align-items:center;gap:.3rem;flex:none' },
                h('span', { class: 'ck-leech-badge num' }, `遗忘 ${lapses} 次`),
                speakerBtn(S, w))
            );
          }))
        : h('div', { class: 'ck-leech-empty' },
            h('b', { style: 'color:var(--ink);font-size:.92rem' }, '暂无顽固错词'),
            h('span', null, '反复遗忘 4 次的单词会出现在这里，方便集中复习。'))
    );

    // ---- 5. 22-Chapter Tri-Color Stacked Mastery Matrix (With Mastery % + Due Badge) ----
    const matrixHost = h('div', { class: 'ch-matrix' });
    const chSortSeg = h('div', { class: 'seg compact', role: 'group', 'aria-label': '章节排序' });

    function renderChapterMatrix() {
      replaceKids(chSortSeg, ...[
        ['order', '按章序'],
        ['lowMastery', '掌握率低'],
        ['mostHard', '生词较多']
      ].map(([k, lbl]) =>
        h('button', {
          type: 'button',
          'aria-pressed': String(chapterSort === k),
          onclick: () => {
            chapterSort = k;
            renderChapterMatrix();
            chSortSeg.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
          }
        }, lbl)
      ));

      const rows = S.chapters.map((c, idx) => {
        const list = S.byChapter.get(c.id) || [];
        const tot = list.length || 1;
        const sn = S.seenCount(p, c.id);
        let goodN = 0, hardN = 0;
        for (const w of list) {
          const st = mastery[w.id];
          if (st === 'good') goodN++;
          else if (st === 'again' || st === 'vague') hardN++;
        }
        const seenOnlyN = Math.max(0, sn - goodN - hardN);
        const chDue = dueByChapter.get(c.id) || 0;
        return { c, no: idx + 1, tot: list.length, sn, goodN, hardN, seenOnlyN, chDue, masteryRatio: goodN / tot };
      });

      if (chapterSort === 'lowMastery') {
        rows.sort((a, b) => a.masteryRatio - b.masteryRatio || b.hardN - a.hardN || a.no - b.no);
      } else if (chapterSort === 'mostHard') {
        rows.sort((a, b) => b.hardN - a.hardN || a.masteryRatio - b.masteryRatio || a.no - b.no);
      }

      replaceKids(matrixHost, ...rows.map(r => {
        const t = Math.max(1, r.tot);
        const goodW = (r.goodN / t * 100).toFixed(1) + '%';
        const hardW = (r.hardN / t * 100).toFixed(1) + '%';
        const seenW = (r.seenOnlyN / t * 100).toFixed(1) + '%';
        const pct = shareLabel(r.masteryRatio * 100);
        const chHref = '#/study?c=' + encodeURIComponent(r.c.id);
        return h('div', {
          class: 'ck-ch-card',
          onclick: e => {
            if (!e.target.closest('a, button')) nav(chHref);
          }
        },
          h('div', { class: 'cm-top' },
            h('a', { href: chHref, style: 'color:inherit;text-decoration:none;min-width:0;overflow:hidden;text-overflow:ellipsis' },
              h('b', null, S.pad2(r.no) + ' ' + r.c.name)),
            h('span', { style: 'display:inline-flex;align-items:center;gap:.35rem;flex:none' },
              r.chDue ? h('span', { class: 'ck-ch-due-pill num', title: `本章有 ${r.chDue} 词今日到期` }, `到期 ${r.chDue}`) : null,
              h('small', { class: 'num' }, `已看 ${r.sn}/${r.tot}`))),
          h('div', { class: 'ck-ch-bar', title: `已掌握 ${r.goodN} (${pct}) · 生词/模糊 ${r.hardN} · 已浏览 ${r.sn}/${r.tot}` },
            r.goodN ? h('span', { class: 'b-good', style: 'width:' + goodW }) : null,
            r.hardN ? h('span', { class: 'b-hard', style: 'width:' + hardW }) : null,
            r.seenOnlyN ? h('span', { class: 'b-seen', style: 'width:' + seenW }) : null),
          h('div', { class: 'ck-ch-meta num' },
            h('span', null, `掌握 ${r.goodN} 词（${pct}）` + (r.hardN ? ` · 生词 ${r.hardN}` : '')),
            h('span', { class: 'ck-ch-acts' },
              h('a', { class: 'ck-ch-mini', href: chHref }, '精读'),
              pictures?.hasChapter(r.c.id) ? h('a', { class: 'ck-ch-mini', href: chHref + '&mode=illustrated' }, '图解') : null,
              h('a', { class: 'ck-ch-mini', href: chHref + '&mode=quiz' }, '速测')))
        );
      }));
    }
    renderChapterMatrix();

    const matrixPanel = h('section', { class: 'panel span-2' },
      h('div', { class: 'ck-head-row' },
        h('div', { style: 'display:flex;align-items:center;gap:.85rem;flex-wrap:wrap' },
          h('div', { class: 'mastery-legend', style: 'font-size:.72rem' },
            h('span', null, h('i', { style: 'background:var(--accent)' }), '已掌握'),
            h('span', null, h('i', { style: 'background:var(--gold)' }), '生词/模糊'),
            h('span', null, h('i', { style: 'background:color-mix(in srgb, var(--faint) 42%, var(--paper-3))' }), '已览未标'))),
        chSortSeg),
      matrixHost
    );

    // ---- 6. Learning & Audio/SFX Settings Panel ----
    const segOf = (items, curVal, onPick, silent = false) => {
      const grp = h('div', { class: 'seg compact' });
      const btns = items.map(([v, lbl, tip]) => {
        const b = h('button', {
          type: 'button',
          'data-sfx': silent ? 'none' : null,
          title: tip || null,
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

    const sfxSwitch = h('input', {
      type: 'checkbox',
      'data-sfx-switch': '1',
      checked: S.opts.sfx !== false,
      'aria-label': '交互点击与按键音效',
      onchange: e => {
        S.opts.sfx = e.target.checked;
        S.saveOpts();
        syncSfxBtn();
        if (S.opts.sfx) S.sfx('toggleOn', true);
        toast(S.opts.sfx ? '已开启点击与按键音效' : '已关闭点击与按键音效');
      }
    });

    const goals = [...new Set([15, 30, 50, 100, S.opts.dailyGoal])].sort((a, b) => a - b);
    const settingsPanel = h('section', { class: 'panel span-2 ck-options', 'aria-label': '学习偏好' },
      h('div', { class: 'settings' },
        option('每日目标', '同词每天计一次，凌晨 4 点更新。', goals.map(n => [n, n + ' 词']), S.opts.dailyGoal, v => {
          S.opts.dailyGoal = v; updateGoal();
        }),
        option('每组词数', '用于精读和听读，保留已学进度。', [[15, '15 词'], [20, '20 词'], [30, '30 词'], [0, '自由浏览']], S.opts.sprintSize, v => {
          S.opts.sprintSize = v; updateGoal();
        }),
        option('朗读顺序', '与词卡的播放设置同步。', [['en', '仅英文'], ['en-zh', '英 → 中'], ['zh-en', '中 → 英']],
          !S.opts.zh ? 'en' : S.opts.zhFirst ? 'zh-en' : 'en-zh', v => {
            S.opts.zh = v !== 'en';
            if (S.opts.zh) S.opts.zhFirst = v === 'zh-en';
          }),
        option('精读换词时', '', [['off', '关闭'], ['en', '英文'], ['both', '双语']], S.opts.autoSpeak ?? 'en', v => { S.opts.autoSpeak = v; }),
        option('朗读语速', '', [[0.75, '0.75×'], [1, '1×'], [1.25, '1.25×'], [1.5, '1.5×']], S.opts.rate, v => { S.opts.rate = v; }),
        h('label', { class: 'setting', 'data-sfx': 'none' }, h('span', null, '点击与按键音效', h('small', null, '不影响单词发音。')), h('span', { class: 'switch' }, sfxSwitch)),
        option('按键音色', '点按试听', S.SFX_STYLES.map(s => [s.id, s.name, s.desc]), S.opts.sfxStyle || 'topre', v => {
          S.opts.sfxStyle = v; syncSfxBtn(); S.previewSfx(v);
        }, true),
        option('按键音量', '', [[0.25, '25%'], [0.5, '50%'], [0.75, '75%'], [1, '100%']], S.opts.sfxVolume ?? 0.75, v => {
          S.opts.sfxVolume = v; S.previewSfx(S.opts.sfxStyle);
        }, true),
        h('p', { class: 'ck-audio-note' }, '美式音标和发音，词头以英式拼写为主。'))
    );

    function option(label, help, items, value, change, sound = false) {
      const controls = segOf(items, value, change, sound);
      controls.setAttribute('role', 'group');
      controls.setAttribute('aria-label', label);
      return h('div', { class: 'setting' + (sound ? ' ck-sfx-more' : '') },
        h('span', null, label, help ? h('small', null, help) : null), controls);
    }

    // ---- 7. Favorites Quick Manager ----
    const favoritesPanel = (() => {
      const FAV_INIT = 60;
      let favItems = [...favs];
      let favExpanded = false;
      const favTitle = h('h2', null, '收藏词汇 · ' + favItems.length);
      const favReviewLink = h('a', { class: 'btn', style: 'height:28px;font-size:.78rem;padding:0 .68rem', href: '#/study?deck=fav', hidden: !favItems.length }, '复习收藏', icon('arrow', 'sm'));
      const favBody = h('div');

      const renderFavBody = () => {
        collectionSummary.textContent = hardCount || favItems.length
          ? `生词 ${fmt(hardCount)} · 收藏 ${fmt(favItems.length)}` : '收藏、笔记与释义';
        favTitle.textContent = '收藏词汇 · ' + favItems.length;
        favReviewLink.hidden = !favItems.length;
        if (!favItems.length) {
          replaceKids(favBody, h('p', { class: 'sub', style: 'margin:0' }, '还没有收藏。学习时点单词旁的星标（或按 S 键），就会出现在这里。'));
          return;
        }
        const shown = favExpanded ? favItems : favItems.slice(0, FAV_INIT);
        const ul = h('ul', { class: 'fav-list' }, shown.map(w =>
          h('li', { class: 'fav-item' },
            h('a', { href: '#/study?w=' + encodeURIComponent(w.id) }, h('b', { lang: 'en' }, w.word), h('span', null, S.plainMeaning(w))),
            h('span', { class: 'fav-acts' },
              speakerBtn(S, w, '试听 ' + w.word),
              h('button', {
                type: 'button',
                class: 'icon-btn bare',
                'data-sfx': 'none',
                'aria-label': '取消收藏 ' + w.word,
                title: '取消收藏',
                onclick: () => {
                  S.toggleFav(w.id);
                  S.sfx('unstar');
                  toast('已取消收藏 ' + w.word);
                  favItems = favItems.filter(x => x.id !== w.id);
                  collections.querySelector('a[href="#/lookup?scope=fav"] b').textContent = fmt(favItems.length);
                  if (scopeBarHost.hasChildNodes()) renderScopedExportBar();
                  syncSidebar();
                  renderFavBody();
                }
              }, icon('close', 'xs'))))));
        const moreBtn = !favExpanded && favItems.length > FAV_INIT
          ? h('button', { type: 'button', class: 'btn quiet', style: 'margin-top:.85rem', onclick: () => { favExpanded = true; renderFavBody(); } }, `展开其余 ${favItems.length - FAV_INIT} 个收藏`)
          : null;
        replaceKids(favBody, ul, moreBtn);
      };
      renderFavBody();
      return h('section', { class: 'panel span-2' },
        h('div', { class: 'fav-head' }, favTitle, favReviewLink),
        favBody);
    })();

    // ---- 8. Scoped Data Sovereignty, Accessible Import + Drag-Drop Restore Cabin ----
    const backupStatusHost = h('div');
    const backupSummary = h('span');
    function renderBackupBadge() {
      const raw = S.ls.get(LAST_BACKUP_KEY, '') || '';
      const dt = new Date(raw);
      if (!raw || !Number.isFinite(dt.getTime())) {
        backupSummary.textContent = '尚未备份';
        replaceKids(backupStatusHost,
          h('span', { class: 'ck-backup-status is-stale' }, '尚未备份')
        );
        return;
      }
      const daysAgo = Math.floor((Date.now() - dt.getTime()) / 86400000);
      const stale = daysAgo >= 7;
      const dateText = [dt.getFullYear(), S.pad2(dt.getMonth() + 1), S.pad2(dt.getDate())].join('-');
      backupSummary.textContent = '上次备份 ' + dateText;
      replaceKids(backupStatusHost,
        h('span', { class: 'ck-backup-status' + (stale ? ' is-stale' : '') },
          stale ? `上次备份：${dateText}（已过 ${daysAgo} 天，建议更新备份）` : `上次本地备份：${dateText}`)
      );
    }
    renderBackupBadge();

    async function handleBackupFile(file) {
      if (!file) return;
      try {
        const parsed = await S.parseBackupFile(file);
        if (typeof hooks.openBackupConfirm === 'function') {
          hooks.openBackupConfirm(parsed, () => refreshMine());
        } else {
          await S.applyBackupData(parsed.data);
          syncThemeBtn();
          toast('备份已合并恢复');
          refreshMine();
        }
      } catch (err) {
        S.sfx('error');
        toast('读取备份失败：' + (err.message || '格式错误'));
      }
    }

    const fileInput = h('input', {
      type: 'file',
      class: 'sr-only',
      tabindex: '-1',
      'aria-hidden': 'true',
      accept: 'application/json,.json',
      onchange: async e => {
        const f = e.target.files?.[0];
        e.target.value = '';
        await handleBackupFile(f);
      }
    });

    const dropzoneEl = h('div', {
      class: 'ck-dropzone',
      role: 'region',
      'aria-label': '拖放备份 JSON 文件恢复区',
      ondragenter: e => { e.preventDefault(); dropzoneEl.classList.add('is-dragover'); },
      ondragover: e => { e.preventDefault(); dropzoneEl.classList.add('is-dragover'); },
      ondragleave: e => { if (!dropzoneEl.contains(e.relatedTarget)) dropzoneEl.classList.remove('is-dragover'); },
      ondrop: async e => {
        e.preventDefault();
        dropzoneEl.classList.remove('is-dragover');
        const f = e.dataTransfer?.files?.[0];
        if (f) await handleBackupFile(f);
      }
    },
      h('span', null, '也可以拖入 JSON 备份文件，预览后确认导入。')
    );

    const EXPORT_SCOPES = [
      ['hard', '生词本'],
      ['leech', '顽固错词'],
      ['due', '今日到期'],
      ['fav', '我的收藏'],
      ['note', '带笔记词'],
      ['all', '全书']
    ];
    const scopeBarHost = h('div', { class: 'ck-scope-export-bar' });

    function renderScopedExportBar() {
      const counts = new Map(EXPORT_SCOPES.map(([key]) => [key, countScopeWords(S, key)]));
      if (!exportScope) exportScope = EXPORT_SCOPES.find(([key]) => counts.get(key))?.[0] || 'all';
      const selCount = counts.get(exportScope);
      replaceKids(scopeBarHost,
        h('div', { class: 'ck-scope-pills', role: 'group', 'aria-label': '选择 Anki 与 Markdown 导出范围' },
          h('span', { style: 'font-size:.78rem;font-weight:600;color:var(--ink-2);margin-right:.2rem' }, '导出词表'),
          h('div', { class: 'seg compact' }, EXPORT_SCOPES.map(([k, lbl]) =>
            h('button', {
              type: 'button',
              class: 'num',
              'aria-pressed': String(exportScope === k),
              onclick: () => {
                exportScope = k;
                renderScopedExportBar();
                scopeBarHost.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
              }
            }, `${lbl} (${fmt(counts.get(k))})`)
          ))),
        h('div', { style: 'display:flex;align-items:center;gap:.42rem;flex-wrap:wrap' },
          h('button', {
            type: 'button',
            class: 'btn',
            disabled: selCount === 0,
            onclick: () => {
              const n = typeof S.exportScopedAnkiCsv === 'function' ? S.exportScopedAnkiCsv(exportScope) : 0;
              toast(n ? `已导出 Anki 词表（${fmt(n)} 词）` : '所选范围暂无词条可导出');
            }
          }, icon('download', 'xs'), `导出 Anki .csv（${fmt(selCount)}）`),
          h('button', {
            type: 'button',
            class: 'btn',
            disabled: selCount === 0,
            onclick: () => {
              const n = typeof S.exportScopedMarkdown === 'function' ? S.exportScopedMarkdown(exportScope) : 0;
              toast(n ? `已导出 Markdown 笔记词表（${fmt(n)} 词）` : '所选范围暂无词条可导出');
            }
          }, icon('download', 'xs'), `导出 Markdown .md（${fmt(selCount)}）`))
      );
    }
    const exportPanel = h('section', { class: 'panel span-2 ck-export-cabin' },
      h('div', { class: 'ck-export-top' },
        h('div', null,
          h('p', { style: 'margin:.18rem 0 0;color:var(--muted);font-size:.83rem' }, '学习记录只存在当前浏览器。换设备或清理数据前，请先保存 JSON 备份。'),
          backupStatusHost),
        h('div', { class: 'backup-actions' },
          h('button', {
            type: 'button',
            class: 'btn primary',
            onclick: () => {
              S.exportAllBackup();
              S.ls.set(LAST_BACKUP_KEY, new Date().toISOString());
              renderBackupBadge();
              toast('已导出 JSON 备份');
            }
          }, icon('download', 'sm'), '导出备份'),
          h('button', {
            type: 'button',
            class: 'btn',
            onclick: () => fileInput.click()
          }, icon('upload', 'sm'), '导入备份'),
          fileInput,
          h('a', {
            class: 'btn',
            href: '../vocabulary.html',
            title: '打开可打印的 A4 词表'
          }, icon('print', 'sm'), '打印词表'))),
      dropzoneEl,
      h('p', { class: 'ck-import-note' }, '导入前可以预览，确认后才会合并记录。'),
      scopeBarHost
    );

    // Each activity count is already deduplicated within a study day (04:00 rollover).
    // Across days the same word may count again. Do not estimate minutes from word counts.
    const trend = h('div', { class: 'd-summary', 'aria-live': 'polite' });
    const rangePicker = h('div', { class: 'reading-modes', role: 'group', 'aria-label': '记录时间范围' },
      [[7, '近 7 天'], [30, '近 30 天'], [0, '全部']].map(([n, name]) =>
        h('button', { type: 'button', 'data-days': n, onclick: () => drawTrend(n) }, name)));

    function drawTrend(days) {
      for (const btn of rangePicker.children) btn.setAttribute('aria-pressed', String(Number(btn.dataset.days) === days));
      const keys = Object.keys(act).filter(k => /^\d{4}-\d\d-\d\d$/.test(k) && k <= todayDateKey && act[k] > 0).sort();
      const stamp = key => Date.parse(key + 'T00:00:00Z');
      const span = days || Math.max(7, Math.round((stamp(todayDateKey) - stamp(keys[0] || todayDateKey)) / 86400000) + 1);
      const start = days ? S.todayKey(days - 1) : (span <= 7 ? S.todayKey(6) : keys[0]);
      const active = keys.filter(k => k >= start);
      const n = span > 30 ? 7 : span;
      const buckets = Array(n).fill(0);
      for (const k of active) {
        const pos = Math.floor((stamp(k) - stamp(start)) / 86400000 * n / span);
        buckets[Math.min(n - 1, pos)] += Number(act[k]);
      }
      const total = buckets.reduce((sum, x) => sum + x, 0);
      const peak = Math.max(1, ...buckets);
      const points = buckets.map((count, i) => [36 + 528 * i / (n - 1), 174 - 128 * count / peak]);
      let path = 'M' + points[0].join(' ');
      points.slice(1).forEach(([x, y], i) => {
        const [prev, prevY] = points[i], mid = (prev + x) / 2;
        path += ' C' + [mid, prevY, mid, y, x, y].join(' ');
      });
      const format = key => key.slice(5).replace('-', '/');
      const chart = svgEl('svg', { class: 'chart', viewBox: '0 0 600 222', role: 'img',
        'aria-label': (span > 30 ? '分段学习词次' : '每日学习词数') + '：' + buckets.join('、') },
        svgEl('defs', {}, svgEl('linearGradient', { id: 'under', x1: 0, y1: 0, x2: 0, y2: 1 },
          [0.29, 0.02].map((alpha, i) => svgEl('stop', { offset: i, 'stop-color': '#5299ff', 'stop-opacity': alpha })))),
        [54, 94, 134, 174].map(y => svgEl('path', { d: 'M10 ' + y + 'h580', stroke: 'var(--line-2)', 'stroke-dasharray': y === 174 ? '0' : '4 5' })),
        svgEl('path', { d: path + ' L564 174H36Z', fill: 'url(#under)' }),
        svgEl('path', { d: path, fill: 'none', stroke: 'var(--accent)', 'stroke-width': 3 }),
        points.map(([x, y], i) => {
          const label = (dy, fill, value) => svgEl('text', { x, y: dy, fill, 'text-anchor': 'middle', 'font-size': 14, 'font-weight': 510 }, value);
          const keyAt = day => new Date(stamp(start) + day * 86400000).toISOString().slice(0, 10);
          const first = keyAt(Math.ceil(i * span / n)), last = keyAt(Math.ceil((i + 1) * span / n) - 1);
          return [svgEl('circle', { cx: x, cy: y, r: n > 7 ? 3 : 5, fill: 'var(--paper)', stroke: 'var(--accent)', 'stroke-width': 2.5 },
            svgEl('title', {}, first + (last === first ? '' : ' 至 ' + last) + ' · ' + buckets[i] + ' 词次')),
            (n <= 7 || i === buckets.indexOf(peak)) && label(y - 15, 'var(--ink-2)', fmt(buckets[i])),
            (n <= 7 || i % 6 === 0 || i === n - 1) && label(206, i === n - 1 ? 'var(--accent)' : 'var(--muted)',
              i === n - 1 ? '今天' : format(last))];
        }));
      const stat = (name, num, unit) => h('div', null, name, h('p', null, h('b', null, fmt(num)), ' ' + unit));
      const range = span > 30 ? start + ' 至 ' + todayDateKey : format(start) + ' – ' + format(todayDateKey);
      trend.replaceChildren(
        h('div', { class: 'd-title' }, h('h2', null, '学习记录'), h('span', { title: '每天凌晨 4 点起算新的学习日' }, range)),
        h('div', { class: 'd-stat' }, stat('累计学习', total, '词次'), stat('学习天数', active.length, '天'), stat('当前连续学习', curStreak, '天')),
        total ? chart : h('div', { class: 'ck-start-reading' },
          h('div', { class: 'ck-first-art', 'aria-hidden': 'true' },
            ['glacier', 'vegetation', 'mammal'].map(name => {
              const word = S.words.find(w => w.word === name);
              return word && h('img', { alt: '', loading: 'lazy', src: S.mediaUrl(pictures?.pictureFor(word) || word.imageUrl) });
            })),
          h('div', null, h('b', null, keys.length ? '这段时间还没有学习记录' : cur ? '听读或自评后，进度会显示在这里' : '选一章，开始看图记单词'),
            h('p', null, '同一个词每天只计一次，凌晨 4 点更新。'),
            h('a', { href: '#/study?mode=illustrated&directory=1' }, '打开全书目录', icon('arrow', 'sm')))));

    }

    drawTrend(7);
    const goalValue = h('span');
    const goalArc = svgEl('circle', { cx: 90, cy: 90, r: 79, pathLength: 100, stroke: 'var(--accent)', 'stroke-linecap': 'round', transform: 'rotate(-90 90 90)' });
    updateOverviewGoal = goal => {
      goalArc.setAttribute('stroke-dasharray', Math.min(100, 100 * todayN / goal) + ' 100');
      goalArc.style.visibility = todayN ? 'visible' : 'hidden';
      goalValue.textContent = '目标 ' + goal + ' 词';
    };
    updateOverviewGoal(S.opts.dailyGoal || 30);
    const today = h('div', { class: 'd-today' },
      h('div', { class: 'd-title' }, h('h2', null, '今日已学'),
        h('button', { type: 'button', class: 'icon-btn bare', title: '调整每日目标', 'aria-label': '调整每日目标',
          onclick: () => jumpTo(settingsPanel, true) }, icon('edit'))),
      h('div', { class: 'dial' },
        svgEl('svg', { viewBox: '0 0 180 180', 'aria-hidden': 'true', fill: 'none', 'stroke-width': 13 },
          svgEl('circle', { cx: 90, cy: 90, r: 79, stroke: 'var(--paper-3)' }), goalArc),
        h('div', null, h('b', null, fmt(todayN)), goalValue)),
      !isNew && lastTitle ? h('p', { class: 'ck-continue', title: lastTitle },
        h('span', null, S.chapterName.get(chapterId)), h('b', { lang: guessing ? 'zh' : 'en' }, lastTitle)) : null,
      h('a', { class: 'p-go', href: resumeHref }, resumeLabel, icon('arrow')));
    // Show the current chapter first. Other studied chapters are ordered by
    // coverage, not by an inferred time that isn't stored in progress data.
    const currentNo = S.chapters.findIndex(c => c.id === chapterId);
    const nearby = S.chapters.map((c, index) => ({
      c, index, n: S.seenCount(p, c.id), entries: S.byChapter.get(c.id)
    })).sort((a, b) => Number(b.c.id === chapterId) - Number(a.c.id === chapterId)
      || b.n / b.entries.length - a.n / a.entries.length
      || Math.abs(a.index - currentNo) - Math.abs(b.index - currentNo) || b.index - a.index);

    const overview = h('section', { class: 'study-overview' },
      h('div', { class: 'd-wrap' }, trend, today),
      h('div', { class: 'd-chapter' },
        h('div', { class: 'd-title' }, h('h2', null, '章节进度'),
          h('button', { type: 'button', class: 'btn quiet', onclick: () => jumpTo(matrixPanel) }, '全部 ' + S.chapters.length + ' 章', icon('right'))),
        nearby.slice(0, 3).map(({ c, index, n, entries }) => {
          const here = c.id === chapterId && !!cur;
          const featured = ['glacier', 'vegetation', 'mammal'][index];
          const picture = here ? cur : (featured && entries.find(w => w.word === featured)) || entries[0];
          const thumb = here && extra ? './illustrations/' + c.id + '/' + extra.art + '.webp' : pictures?.pictureFor(picture) || picture.imageUrl;
          const href = here ? resumeHref : '#/study?c=' + encodeURIComponent(c.id) + (resumePictures ? '&mode=illustrated' : '');
          return h('a', { class: 'track', href },
            h('img', { src: S.mediaUrl(thumb), loading: 'lazy', alt: '' }),
            h('small', null, S.pad2(index + 1)), h('b', null, c.name),
            h('div', { class: 'met' }, h('div', { style: 'width:' + 100 * n / entries.length + '%' })),
            h('strong', null, n, h('span', null, ' / ' + entries.length + ' 词')), icon('right'));
        })));

    const sideToggleEl = typeof hooks.makeSidebarToggle === 'function' ? hooks.makeSidebarToggle() : null;
    const homeBtnEl = typeof hooks.makeHomeBtn === 'function' ? hooks.makeHomeBtn() : null;
    for (const id of expandedSections) prepareSection(id);

    replaceKids(viewEl,
      h('header', { class: 'topbar two-col desk-top' },
        h('div', { class: 'crumb' },
          sideToggleEl,
          homeBtnEl,
          h('h1', null, '我的数据'),
          h('span', { class: 'crumb-sub num' }, '学习日 ' + todayDateKey.slice(5).replace('-', '/'))),
        rangePicker,
        h('div', { class: 'top-actions' },
          h('button', { type: 'button', class: 'btn quiet desk-only', onclick: () => jumpTo(exportPanel), 'aria-label': '备份与导出', 'aria-controls': 'ck-backup' },
            icon('download', 'sm'), h('span', null, '备份与导出')),
          h('button', {
            type: 'button',
            class: 'btn',
            'aria-label': '沉浸剧场', onclick: () => hooks.openTheater?.(chapterId, cur?.id)
          }, icon('cinema', 'sm'), h('span', null, '沉浸剧场')))),
      h('div', { class: 'page-pad' },
        overview,
        h('div', { class: 'ck-grid' },
          hero,
          fold('review', 'loop', '复习安排', reviewSummary, forecastPanel, leechPanel),
          fold('stats', 'spark', '学习记录', totalActiveDays ? `连续 ${curStreak} 天 · 已标记 ${fmt(gradedTotal)} 词` : '学习日历与记忆分布', heroLeftPanel, heroRightPanel),
          fold('words', 'bookmark', '我的词表', collectionSummary, collections, favoritesPanel),
          fold('chapters', 'list', '章节进度', seen ? `已浏览 ${fmt(seen)} / ${fmt(S.words.length)} 词` : `${S.chapters.length} 章 · ${fmt(S.words.length)} 词`, matrixPanel),
          fold('settings', 'sliders', '学习偏好', goalSummary, settingsPanel),
          fold('backup', 'download', '备份与导出', backupSummary, exportPanel)))
    );
  }

  window.CijianCockpit = Object.freeze({ renderMine, renderBriefStrip });
})();
