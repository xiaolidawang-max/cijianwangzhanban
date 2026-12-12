(() => {
  'use strict';

  const SVGNS = 'http://www.w3.org/2000/svg';
  const SNOOZE_KEY = 'cijian.brief.snooze.v1';
  const LAST_BACKUP_KEY = 'cijian.lastBackupAt.v1';

  let forecastSpan = 14;
  let chapterSort = 'order';
  let exportScope = 'hard';
  let activeForecastRO = null;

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

  function progressRing(pct, size = 64) {
    const r = size === 32 ? 12.5 : 26;
    const cx = size / 2;
    const c = 2 * Math.PI * r;
    const clamped = Math.min(100, Math.max(0, Number(pct) || 0));
    const off = c * (1 - clamped / 100);
    const svg = svgEl('svg', { viewBox: `0 0 ${size} ${size}` },
      svgEl('circle', { class: size === 32 ? 't' : 'track', cx, cy: cx, r }),
      svgEl('circle', { class: size === 32 ? 'f' : 'fill', cx, cy: cx, r, 'stroke-dasharray': c.toFixed(1), 'stroke-dashoffset': off.toFixed(1) })
    );
    if (size === 32) return h('div', { class: 'mini-ring', 'aria-hidden': 'true' }, svg);
    return h('div', { class: 'ring', 'aria-hidden': 'true' }, svg, h('span', { class: 'num' }, clamped.toFixed(0) + '%'));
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
    if (scope === 'fav') return S.favSet().size;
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
    const noteCount = S.countAllNotes();
    const meaningCount = S.countCustomMeanings();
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
      const badge = n >= goal ? ' · 已达成每日目标' : n > 0 ? ' · 有学习记录' : ' · 当日未打卡';
      replaceKids(hmDetailEl,
        h('span', null, '选中日期：'),
        h('b', null, k),
        h('span', null, ` · 学习 ${n} 词${badge}`)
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
        onmouseenter: () => selectHmIndex(myIdx, false),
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
    selectHmIndex(cells.length - 1, false);

    const MILESTONES = [
      [3, '3天 · 初识'],
      [7, '7天 · 周度笃行'],
      [14, '14天 · 双周坚韧'],
      [21, '21天 · 习惯养成'],
      [30, '30天 · 月度满贯'],
      [60, '60天 · 词海行者'],
      [100, '100天 · 真经大师']
    ];
    const nextMs = MILESTONES.find(([days]) => curStreak < days);

    const milestonesEl = h('div', { class: 'ck-milestones' },
      h('div', { class: 'ck-ms-head num' },
        h('span', null, '当前连续 ', h('b', null, curStreak + ' 天'), ' · 历史最佳 ', h('b', null, effectiveBest + ' 天'), ` · 累计打卡 ${totalActiveDays} 天`),
        nextMs ? h('span', null, `距「${nextMs[1]}」还差 ${nextMs[0] - curStreak} 天`) : h('b', null, '已点亮全部打卡勋章！')),
      h('div', { class: 'ck-ms-list' }, MILESTONES.map(([days, label]) =>
        h('span', {
          class: 'ck-medal' + (effectiveBest >= days ? ' is-unlocked' : ''),
          title: effectiveBest >= days ? `已解锁（历史最佳 ${effectiveBest} 天）` : `连续学习 ${days} 天解锁`
        }, h('i', { 'aria-hidden': 'true' }), label)
      ))
    );

    const startFiveMinSprint = () => {
      S.opts.sprintSize = 15;
      S.saveOpts();
      S.sfx('tap');
      nav('#/study?mode=card&c=' + encodeURIComponent(cur?.chapter || S.chapters[0].id));
    };

    const onboardCard = (gradedTotal === 0 && totalActiveDays === 0)
      ? h('section', { class: 'ck-onboard-card span-2', 'aria-label': '新手启航向导' },
          h('div', { class: 'ck-onboard-copy' },
            h('p', { class: 'eyebrow' }, '今日学习'),
            h('h3', null, '从 15 个单词开始'),
            h('p', null, `以 15 词为一组精读并标记「不认识 / 模糊 / 已掌握 / 熟词」，系统会自动点亮下方的记忆金字塔、未来 14 天复习曲线与顽固词雷达。`)),
          h('div', { class: 'ck-onboard-acts' },
            h('button', { type: 'button', class: 'btn primary', onclick: startFiveMinSprint }, icon('zap', 'sm'), '学习 15 词'),
            h('a', { class: 'btn', href: '#/study?mode=quiz&c=' + encodeURIComponent(S.chapters[0].id) }, icon('quiz', 'sm'), '先做 10 题摸底速测')))
      : null;

    const heroLeftPanel = h('section', { class: 'panel' },
      h('h2', null, '正在学习与打卡热力'),
      h('div', { class: 'book' },
        h('div', { class: 'cover', 'aria-hidden': 'true' }, h('b', null, 'IELTS'), h('small', null, '雅思词汇真经')),
        h('div', null,
          h('h3', null, '雅思词汇真经'),
          h('p', { class: 'sub num' }, `${S.chapters.length} 章 · ${fmt(S.words.length)} 词 · 图文双语 · 高频搭配与例句`),
          h('div', { class: 'cont' },
            cur
              ? h('a', { class: 'btn primary', href: '#/study?w=' + encodeURIComponent(cur.id) }, '继续学习', icon('arrow', 'sm'))
              : h('a', { class: 'btn primary', href: '#/study?c=' + S.chapters[0].id }, '从第 1 章开始', icon('arrow', 'sm')),
            dueCount ? h('a', { class: 'btn', href: '#/study?deck=due' }, `今日复习（${dueCount}）`) : null,
            leechCount ? h('a', { class: 'btn', href: '#/study?deck=leech' }, `顽固词攻坚（${leechCount}）`) : null,
            hardCount ? h('a', { class: 'btn', href: '#/study?deck=hard' }, `生词本（${hardCount}）`) : null,
            cur ? h('small', null, '上次：', h('a', { href: '#/study?w=' + encodeURIComponent(cur.id), style: 'text-decoration:none;font-weight:600' }, h('b', { lang: 'en' }, cur.word), ' · ' + S.chapterName.get(cur.chapter))) : null))),
      h('div', { class: 'ring-row' },
        progressRing(seenPct, 64),
        h('div', { class: 'heat-wrap' },
          h('div', { class: 'heat-head' },
            h('span', null, `近 ${HM_WEEKS} 周活跃 `, h('b', { class: 'num' }, String(activeDaysSpan)), ' 天 · 累计 ', h('b', { class: 'num' }, fmt(totalOpsSpan)), ' 词'),
            h('span', { class: 'hm-legend', 'aria-hidden': 'true' }, '少 ', [0, 1, 2, 3, 4].map(l => h('i', { class: 'hm-legend-swatch', 'data-l': String(l) })), ' 多')),
          h('div', { class: 'hm-cal-row' },
            h('div', { class: 'hm-days', 'aria-hidden': 'true' }, h('span', null, '一'), h('span', null, ''), h('span', null, '三'), h('span', null, ''), h('span', null, '五'), h('span', null, ''), h('span', null, '日')),
            h('div', {
              class: 'heatmap',
              style: `--hm-cols:${HM_WEEKS}`,
              role: 'grid',
              'aria-label': `近 ${HM_WEEKS} 周学习活跃热力图（使用方向键查看每日明细）`
            }, cells)),
          hmDetailEl)),
      milestonesEl
    );

    // ---- 2. 5-Tier SRS Memory Pyramid (Scaled to Graded Pool + Book Coverage Sub-Bar) ----
    const unseenCount = Math.max(0, S.words.length - seen);
    const goalPerDay = Math.max(5, S.opts.dailyGoal || 30);
    const etaDays = unseenCount > 0 ? Math.ceil(unseenCount / goalPerDay) : 0;
    const pyrBase = Math.max(1, gradedTotal);
    const pyrTiers = [
      ['长期稳固', pyr.longTerm || 0, 'var(--ck-emerald)', 'SRS 间隔 ≥ 60 天（已进入长时记忆）'],
      ['稳定掌握', pyr.stable || 0, 'var(--ck-teal)', 'SRS 间隔 15–30 天（稳步巩固中）'],
      ['中期巩固', pyr.consolidating || 0, 'var(--ck-mint)', 'SRS 间隔 3–7 天（短期向中期过渡）'],
      ['短期模糊', pyr.vague || 0, 'var(--ck-amber)', 'SRS 间隔 1 天（近期需复现辨析）'],
      ['重学 / 生词', pyr.relearning || 0, 'var(--ck-coral)', '10 分钟重学或高频遗忘词']
    ];

    const favStatVal = h('b', { class: 'num' }, String(favs.length));
    const bookTotal = Math.max(1, S.words.length);
    const covGoodW = (((pyr.longTerm || 0) + (pyr.stable || 0) + (pyr.consolidating || 0)) / bookTotal * 100).toFixed(2);
    const covHardW = (((pyr.vague || 0) + (pyr.relearning || 0)) / bookTotal * 100).toFixed(2);
    const covSeenOnlyW = (Math.max(0, seen - gradedTotal) / bookTotal * 100).toFixed(2);

    const heroRightPanel = h('section', { class: 'panel' },
      h('h2', null, '五阶记忆金字塔与留存率'),
      h('div', { class: 'ck-pyr-hero' },
        h('div', { class: 'ck-pyr-kpi num' },
          h('b', null, gradedTotal > 0 ? (pyr.retentionPct || 0) + '%' : '—'),
          h('span', null, gradedTotal > 0 ? `已标 ${fmt(gradedTotal)} 词综合记忆稳固率` : '标记熟悉度后自动统计稳固率')),
        h('span', { class: 'ck-pyr-eta num' },
          etaDays > 0 ? `按每日 ${goalPerDay} 词 · 约 ${etaDays} 天学完全书` : '全书词汇已全部浏览！')),
      h('div', { class: 'ck-pyramid' },
        pyrTiers.map(([lbl, cnt, color, tip]) => {
          const sharePct = gradedTotal > 0 ? Math.round((cnt / pyrBase) * 100) : 0;
          const wPct = cnt > 0 ? Math.max(4, (cnt / pyrBase) * 100).toFixed(1) : '0';
          return h('div', { class: 'ck-pyr-row', title: `${lbl}：${cnt} 词（占已标词 ${sharePct}% · ${tip}）` },
            h('span', { class: 'ck-pyr-lbl' }, h('i', { style: `background:${color}` }), lbl),
            h('div', { class: 'ck-pyr-track' }, h('span', { class: 'ck-pyr-fill', style: `width:${wPct}%;background:${color}` })),
            h('span', { class: 'ck-pyr-val num' }, fmt(cnt), gradedTotal > 0 ? h('small', null, sharePct + '%') : null));
        }),
        h('div', { class: 'ck-cov-wrap' },
          h('div', { class: 'ck-cov-head num' },
            h('span', null, '全书进度 ', h('b', null, `${fmt(seen)} / ${fmt(S.words.length)}`), ` (${seenPct.toFixed(1)}%)`),
            h('span', null, `未标记新词 ${fmt(pyr.fresh ?? Math.max(0, S.words.length - gradedTotal))} 词`)),
          h('div', { class: 'ck-cov-track', 'aria-hidden': 'true' },
            h('span', { style: `width:${covGoodW}%;background:var(--accent)` }),
            h('span', { style: `width:${covHardW}%;background:var(--gold)` }),
            h('span', { style: `width:${covSeenOnlyW}%;background:color-mix(in srgb, var(--faint) 40%, var(--paper-3))` })))),
      h('div', { class: 'ck-stats-6' },
        h('a', { class: 'stat', href: '#/study?deck=due' }, h('b', { class: 'num' }, String(dueCount)), h('span', null, '今日到期')),
        h('a', { class: 'stat', href: '#/study?deck=leech' }, h('b', { class: 'num' }, String(leechCount)), h('span', null, '顽固错词')),
        h('a', { class: 'stat', href: '#/lookup?scope=hard' }, h('b', { class: 'num' }, String(hardCount)), h('span', null, '生词本')),
        h('a', { class: 'stat', href: '#/lookup?scope=fav' }, favStatVal, h('span', null, '我的收藏')),
        h('a', { class: 'stat', href: '#/lookup?scope=note' }, h('b', { class: 'num' }, String(noteCount)), h('span', null, '个人笔记')),
        h('a', { class: 'stat', href: '#/lookup?scope=custom' }, h('b', { class: 'num' }, String(meaningCount)), h('span', null, '自编释义')))
    );

    // ---- 3. Responsive 7 / 14-Day Review Forecast SVG Chart + Floating Tooltip + Empty Onboarding ----
    const forecastHost = h('div');
    const fcSpanSeg = h('div', { class: 'seg compact', role: 'group', 'aria-label': '预测天数' });

    function renderForecastSection(hostWidth = 0) {
      replaceKids(fcSpanSeg, ...[[7, '未来 7 天'], [14, '未来 14 天']].map(([d, lbl]) =>
        h('button', {
          type: 'button',
          'aria-pressed': String(forecastSpan === d),
          onclick: () => { forecastSpan = d; renderForecastSection(forecastHost.clientWidth); }
        }, lbl)
      ));

      const buckets = getForecastDays(S, forecastSpan);
      const totalUpcoming = buckets.reduce((s, b) => s + (b.count || 0), 0);

      if (totalUpcoming === 0 && gradedTotal === 0) {
        replaceKids(forecastHost,
          h('div', { class: 'ck-fc-empty' },
            h('b', null, '暂无未来复习排期曲线'),
            h('p', null, '完成一组 15 词摸底微冲刺后，SRS v2 引擎将根据你的记忆稳定度自动规划未来 7 / 14 天复习负载。'),
            h('button', { type: 'button', class: 'btn primary', onclick: startFiveMinSprint }, icon('zap', 'sm'), '学习 15 词')),
          h('div', { class: 'ck-fc-foot' },
            h('span', null, '未来 14 天预计待复习 0 词'),
            h('span', null, '完成首批标记即刻生成曲线'))
        );
        return;
      }

      const effW = hostWidth || forecastHost.clientWidth || 540;
      const isCompact = effW < 420;
      const W = isCompact ? 340 : 560;
      const H = isCompact ? 158 : 182;
      const padL = 32, padR = 12, topY = 26, baseY = H - 28, chartH = baseY - topY;
      const rawMax = Math.max(4, ...buckets.map(b => b.count || 0));
      const maxVal = rawMax <= 10 ? Math.ceil(rawMax / 2) * 2 : Math.ceil(rawMax / 5) * 5;
      const slotW = (W - padL - padR) / buckets.length;
      const barW = Math.min(isCompact ? 18 : 28, Math.max(9, slotW * 0.58));

      const readoutEl = h('span', { class: 'num' },
        `未来 ${forecastSpan} 天预计待复习共 `, h('b', { style: 'color:var(--ink)' }, fmt(totalUpcoming)), ' 词'
      );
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
      let activeBarIdx = 0;

      function activateBar(idx, showFloat = true, moveFocus = false) {
        if (idx < 0 || idx >= buckets.length) return;
        activeBarIdx = idx;
        const b = buckets[idx];
        const cnt = b.count || 0;
        groupNodes.forEach((g, gi) => {
          g.classList.toggle('is-active', gi === idx);
          g.setAttribute('tabindex', gi === idx ? '0' : '-1');
        });
        replaceKids(readoutEl,
          h('b', { style: 'color:var(--ink)' }, `${b.label}（${b.dateKey}）`),
          ` · 待复习 ${cnt} 词`,
          b.overdueCount ? `（含到期 ${b.overdueCount} 词）` : null
        );
        if (showFloat) {
          const cxPct = ((padL + slotW * idx + slotW / 2) / W) * 100;
          const clampedPct = Math.min(84, Math.max(16, cxPct));
          floatTip.style.left = clampedPct.toFixed(1) + '%';
          floatTip.textContent = `${b.label} ${b.dateKey.slice(5)} · ${cnt} 词` + (b.overdueCount ? ` (到期 ${b.overdueCount})` : '');
          floatTip.classList.add('is-visible');
        }
        if (moveFocus) groupNodes[idx]?.focus();
      }

      const barGroups = buckets.map((b, i) => {
        const cx = padL + slotW * i + slotW / 2;
        const cnt = b.count || 0;
        const hPx = cnt > 0 ? Math.max(6, (cnt / maxVal) * chartH) : 3;
        const y = baseY - hPx;
        const showTick = forecastSpan <= 7
          ? true
          : (isCompact ? (i === 0 || i === 4 || i === 8 || i === 13) : (i === 0 || i % 3 === 0 || i === buckets.length - 1));
        const tickLabel = b.isToday
          ? '今日'
          : (forecastSpan <= 7 ? b.label : (b.dateKey ? b.dateKey.slice(5) : String(b.label || '').split(/\s+/)[0]));
        const barCls = 'ck-fc-bar' + (cnt === 0 ? ' is-empty' : b.isToday ? (b.overdueCount > 0 ? ' is-overdue' : ' is-today') : '');
        const desc = `${b.dateKey}（${b.label}）：待复习 ${cnt} 词` + (b.overdueCount ? `（含到期/逾期 ${b.overdueCount} 词）` : '');

        const g = svgEl('g', {
          class: 'ck-fc-bar-group',
          tabindex: i === 0 ? '0' : '-1',
          role: 'button',
          'aria-label': desc
        },
          svgEl('title', {}, desc),
          svgEl('rect', { class: 'ck-fc-hit', x: (cx - slotW / 2 + 1).toFixed(1), y: (topY - 12).toFixed(1), width: Math.max(8, slotW - 2).toFixed(1), height: (chartH + 34).toFixed(1) }),
          svgEl('rect', { class: barCls, x: (cx - barW / 2).toFixed(1), y: y.toFixed(1), width: barW.toFixed(1), height: hPx.toFixed(1), rx: 4 }),
          cnt > 0 ? svgEl('text', { class: 'ck-fc-val', x: cx.toFixed(1), y: Math.max(15, y - 5).toFixed(1) }, String(cnt)) : null,
          showTick ? svgEl('text', { class: 'ck-fc-lbl' + (b.isToday ? ' is-today' : ''), x: cx.toFixed(1), y: (baseY + 18).toFixed(1) }, tickLabel) : null
        );
        g.addEventListener('mouseenter', () => activateBar(i, true, false));
        g.addEventListener('focus', () => activateBar(i, true, false));
        g.addEventListener('click', () => {
          activateBar(i, true, false);
          if (b.isToday && cnt > 0) nav('#/study?deck=due');
        });
        g.addEventListener('keydown', e => {
          if (e.key === 'ArrowRight') { e.preventDefault(); activateBar(Math.min(buckets.length - 1, i + 1), true, true); }
          else if (e.key === 'ArrowLeft') { e.preventDefault(); activateBar(Math.max(0, i - 1), true, true); }
          else if (e.key === 'Home') { e.preventDefault(); activateBar(0, true, true); }
          else if (e.key === 'End') { e.preventDefault(); activateBar(buckets.length - 1, true, true); }
          else if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            activateBar(i, true, false);
            if (b.isToday && cnt > 0) nav('#/study?deck=due');
          }
        });
        groupNodes.push(g);
        return g;
      });

      const svg = svgEl('svg', {
        class: 'ck-forecast-svg',
        viewBox: `0 0 ${W} ${H}`,
        role: 'img',
        'aria-label': `未来 ${forecastSpan} 天待复习词汇分布柱状图（使用左右方向键查看每日详情）`
      }, gridLines, barGroups);

      const svgWrap = h('div', {
        class: 'ck-forecast-svg-wrap',
        onmouseleave: () => {
          floatTip.classList.remove('is-visible');
          groupNodes.forEach(g => g.classList.remove('is-active'));
        }
      }, floatTip, svg);

      replaceKids(forecastHost,
        svgWrap,
        h('div', { class: 'ck-fc-foot' },
          readoutEl,
          dueCount > 0
            ? h('a', { class: 'btn primary', style: 'height:28px;padding:0 .72rem;font-size:.77rem', href: '#/study?deck=due' }, `清空今日到期（${dueCount}）`, icon('arrow', 'xs'))
            : h('span', null, '今日到期任务已全部清零'))
      );
    }
    renderForecastSection();

    if (typeof ResizeObserver === 'function') {
      let lastCompact = null;
      activeForecastRO = new ResizeObserver(entries => {
        if (!forecastHost.isConnected) {
          activeForecastRO?.disconnect();
          activeForecastRO = null;
          return;
        }
        const w = entries[0]?.contentRect?.width || 0;
        if (!w) return;
        const compact = w < 420;
        if (lastCompact !== null && compact !== lastCompact) {
          renderForecastSection(w);
        }
        lastCompact = compact;
      });
      activeForecastRO.observe(forecastHost);
    }

    const forecastPanel = h('section', { class: 'panel' },
      h('div', { class: 'ck-head-row' },
        h('h2', null, '未来待复习曲线预测'),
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
        h('h2', null, `顽固高频错词榜 · ${leechCount}`),
        leechCount > 0 ? h('div', { style: 'display:flex;gap:.32rem;flex-wrap:wrap' },
          h('a', { class: 'btn primary', style: 'height:27px;padding:0 .62rem;font-size:.75rem', href: '#/study?deck=leech&mode=typing' }, icon('keyboard', 'xs'), '拼写爆破'),
          h('a', { class: 'btn', style: 'height:27px;padding:0 .58rem;font-size:.75rem', href: '#/study?deck=leech&mode=cloze' }, icon('cloze', 'xs'), '语境挖空'),
          h('a', { class: 'btn', style: 'height:27px;padding:0 .58rem;font-size:.75rem', href: '#/study?deck=leech&mode=quiz' }, icon('quiz', 'xs'), '四选一特训')) : null),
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
            h('b', { style: 'color:var(--ink);font-size:.92rem' }, '当前暂无顽固高频错词'),
            h('span', null, '在拼写、测验或复习中反复遗忘 4 次及以上的词汇会自动汇聚于此，方便考前集中爆破。'))
    );

    // ---- 5. 22-Chapter Tri-Color Stacked Mastery Matrix (With Mastery % + Due Badge) ----
    const matrixHost = h('div', { class: 'ch-matrix' });
    const chSortSeg = h('div', { class: 'seg compact', role: 'group', 'aria-label': '章节排序' });

    function renderChapterMatrix() {
      replaceKids(chSortSeg, ...[
        ['order', '默认章序'],
        ['lowMastery', '掌握率低优先'],
        ['mostHard', '生词多优先']
      ].map(([k, lbl]) =>
        h('button', {
          type: 'button',
          'aria-pressed': String(chapterSort === k),
          onclick: () => { chapterSort = k; renderChapterMatrix(); }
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
        const pct = Math.round(r.masteryRatio * 100);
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
              h('small', { class: 'num' }, `${pct}% · ${r.sn}/${r.tot}`))),
          h('div', { class: 'ck-ch-bar', title: `已掌握 ${r.goodN} (${pct}%) · 生词/模糊 ${r.hardN} · 已浏览 ${r.sn}/${r.tot}` },
            r.goodN ? h('span', { class: 'b-good', style: 'width:' + goodW }) : null,
            r.hardN ? h('span', { class: 'b-hard', style: 'width:' + hardW }) : null,
            r.seenOnlyN ? h('span', { class: 'b-seen', style: 'width:' + seenW }) : null),
          h('div', { class: 'ck-ch-meta num' },
            h('span', null, `掌握 ${r.goodN}` + (r.hardN ? ` · 生词 ${r.hardN}` : '')),
            h('span', { class: 'ck-ch-acts' },
              h('a', { class: 'ck-ch-mini', href: chHref }, '精读'),
              h('a', { class: 'ck-ch-mini', href: chHref + '&mode=quiz' }, '速测')))
        );
      }));
    }
    renderChapterMatrix();

    const matrixPanel = h('section', { class: 'panel span-2' },
      h('div', { class: 'ck-head-row' },
        h('div', { style: 'display:flex;align-items:center;gap:.85rem;flex-wrap:wrap' },
          h('h2', null, '22 章三色掌握度矩阵'),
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

    const zhSwitch = h('input', {
      type: 'checkbox',
      checked: S.opts.zh,
      'aria-label': '试听时朗读中文释义',
      onchange: e => {
        S.opts.zh = e.target.checked;
        S.saveOpts();
        S.sfx(S.opts.zh ? 'toggleOn' : 'toggleOff');
        toast(S.opts.zh ? '已开启中文朗读' : '已关闭中文朗读');
      }
    });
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

    const settingsPanel = h('section', { class: 'panel span-2' },
      h('h2', null, '学习与播放偏好设置'),
      h('div', { class: 'settings' },
        h('div', { class: 'setting' }, h('span', null, '每日学习目标', h('small', null, '精读、挖空、听读、拼写、测验或标记均自动计入')), segOf([[15, '15 词'], [30, '30 词'], [50, '50 词'], [100, '100 词']], S.opts.dailyGoal, v => { S.opts.dailyGoal = v; })),
        h('div', { class: 'setting' }, h('span', null, '切词自动朗读', h('small', null, '切到下一词时自动播放发音')), segOf([['off', '关'], ['en', '读英文'], ['both', '读中英']], S.opts.autoSpeak ?? 'en', v => { S.opts.autoSpeak = v; })),
        h('label', { class: 'setting', 'data-sfx': 'none' }, h('span', null, '试听时朗读中文', h('small', null, '先读英文，再读中文释义')), h('span', { class: 'switch' }, zhSwitch)),
        h('label', { class: 'setting', 'data-sfx': 'none' }, h('span', null, '点击与按键音效', h('small', null, 'MIT 实录多采样与五声音阶混合引擎')), h('span', { class: 'switch' }, sfxSwitch)),
        h('div', { class: 'setting' }, h('span', null, '交互音色', h('small', null, '点击即试听')), segOf(S.SFX_STYLES.map(s => [s.id, s.name, s.desc]), S.opts.sfxStyle || 'topre', v => { S.opts.sfxStyle = v; S.opts.sfx = true; syncSfxBtn(); S.previewSfx(v); }, true)),
        h('div', { class: 'setting' }, h('span', null, '交互音效音量'), segOf([[0.25, '25%'], [0.5, '50%'], [0.75, '75%'], [1, '100%']], typeof S.opts.sfxVolume === 'number' ? S.opts.sfxVolume : 0.75, v => { S.opts.sfxVolume = v; S.opts.sfx = true; syncSfxBtn(); S.previewSfx(S.opts.sfxStyle); }, true)),
        h('div', { class: 'setting' }, h('span', null, '默认朗读语速'), segOf([[0.75, '0.75×'], [1, '1.0×'], [1.25, '1.25×'], [1.5, '1.5×']], S.opts.rate, v => { S.opts.rate = v; })),
        h('div', { class: 'setting' }, h('span', null, '发音与词表体例', h('small', null, '美式音标与 Jenny 发音 · 词头以《雅思词汇真经》英式拼写为主，英美异体拼写与高频异读词均已在词卡内双向标注兼容'))))
    );

    // ---- 7. Favorites Quick Manager ----
    const favoritesPanel = (() => {
      const FAV_INIT = 60;
      let favItems = [...favs];
      let favExpanded = false;
      const favTitle = h('h2', null, '收藏词汇 · ' + favItems.length);
      const favReviewLink = h('a', { class: 'btn', style: 'height:28px;font-size:.78rem;padding:0 .68rem', href: '#/study?deck=fav', hidden: !favItems.length }, '刷收藏词卡', icon('arrow', 'sm'));
      const favBody = h('div');

      const renderFavBody = () => {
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
                  favStatVal.textContent = String(favItems.length);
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
    function renderBackupBadge() {
      const raw = S.ls.get(LAST_BACKUP_KEY, '') || '';
      if (!raw) {
        replaceKids(backupStatusHost,
          h('span', { class: 'ck-backup-status is-stale' }, '尚未导出本地备份 · 建议定期导出 JSON 防浏览器缓存清理')
        );
        return;
      }
      const dt = Date.parse(raw);
      const daysAgo = Number.isFinite(dt) ? Math.floor((Date.now() - dt) / 86400000) : 0;
      const stale = daysAgo >= 7;
      const dateText = String(raw).slice(0, 10);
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
      h('span', null, '将 ', h('b', null, 'cijian-backup-*.json'), ' 拖拽到此处，即可预览差异并无损合并恢复（不会覆盖更新的进度）。'),
      h('button', { type: 'button', class: 'btn quiet', style: 'height:28px;font-size:.76rem', onclick: () => fileInput.click() }, icon('upload', 'xs'), '选择备份文件…')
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
      const selCount = countScopeWords(S, exportScope);
      replaceKids(scopeBarHost,
        h('div', { class: 'ck-scope-pills', role: 'group', 'aria-label': '选择 Anki 与 Markdown 导出范围' },
          h('span', { style: 'font-size:.78rem;font-weight:600;color:var(--ink-2);margin-right:.2rem' }, '按范围导出：'),
          h('div', { class: 'seg compact' }, EXPORT_SCOPES.map(([k, lbl]) =>
            h('button', {
              type: 'button',
              class: 'num',
              'aria-pressed': String(exportScope === k),
              onclick: () => { exportScope = k; renderScopedExportBar(); }
            }, `${lbl} (${fmt(countScopeWords(S, k))})`)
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
    renderScopedExportBar();

    const exportPanel = h('section', { class: 'panel span-2 ck-export-cabin' },
      h('div', { class: 'ck-export-top' },
        h('div', null,
          h('p', { style: 'margin:0;color:var(--ink);font-weight:650;font-size:.92rem' }, '数据主权、备份恢复与印刷词表'),
          h('p', { style: 'margin:.18rem 0 0;color:var(--muted);font-size:.83rem' }, '所有学习进度与笔记 100% 存储在本地浏览器，支持无损 JSON 合并恢复、分范围导出 Anki/Markdown 及 A4 默写印刷词表。'),
          backupStatusHost),
        h('div', { class: 'backup-actions' },
          h('button', {
            type: 'button',
            class: 'btn primary',
            onclick: () => {
              S.exportAllBackup();
              S.ls.set(LAST_BACKUP_KEY, new Date().toISOString());
              renderBackupBadge();
              toast('已导出全量 JSON 备份');
            }
          }, icon('download', 'sm'), '导出全部备份'),
          h('button', {
            type: 'button',
            class: 'btn',
            onclick: () => fileInput.click()
          }, icon('upload', 'sm'), '导入备份'),
          fileInput,
          h('a', {
            class: 'btn',
            href: '../vocabulary.html',
            title: '打开单页极简印刷级离线词表（支持 A4 双栏默写印刷与双语跟读）'
          }, icon('print', 'sm'), '极简印刷词表'))),
      dropzoneEl,
      scopeBarHost
    );

    const sideToggleEl = typeof hooks.makeSidebarToggle === 'function' ? hooks.makeSidebarToggle() : null;
    const homeBtnEl = typeof hooks.makeHomeBtn === 'function' ? hooks.makeHomeBtn() : null;

    replaceKids(viewEl,
      h('header', { class: 'topbar two-col' },
        h('div', { class: 'crumb' },
          sideToggleEl,
          homeBtnEl,
          h('h1', null, '我的学习数据'),
          h('span', { class: 'crumb-sub num' }, `·  连续学习 ${curStreak} 天 · 今日已学 ${S.todayCount()} / ${S.opts.dailyGoal || 30} 词`)),
        h('div', { class: 'top-actions' },
          h('a', { class: 'btn quiet', href: '../vocabulary.html', title: '打开单页印刷级离线词表' }, icon('print', 'xs'), '印刷词表'),
          h('button', {
            type: 'button',
            class: 'btn',
            onclick: () => hooks.openTheater?.(cur?.chapter || S.chapters[0].id, cur?.id)
          }, icon('cinema', 'sm'), '沉浸剧场'))),
      h('div', { class: 'page-pad' },
        h('div', { class: 'ck-grid' },
          onboardCard,
          heroLeftPanel,
          heroRightPanel,
          forecastPanel,
          leechPanel,
          matrixPanel,
          settingsPanel,
          favoritesPanel,
          exportPanel))
    );
  }

  window.CijianCockpit = Object.freeze({ renderMine, renderBriefStrip });
})();
