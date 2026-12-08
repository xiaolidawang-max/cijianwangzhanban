(() => {
  'use strict';

  const SVGNS = 'http://www.w3.org/2000/svg';
  const WELCOME_KEY = 'cijian.brief.welcomed.v1';
  const SNOOZE_KEY = 'cijian.brief.snooze.v1';
  const LAST_BACKUP_KEY = 'cijian.lastBackupAt.v1';

  let forecastSpan = 14;
  let chapterSort = 'order';
  let exportScope = 'hard';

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

  // ================= SAFE DATA ADAPTERS (Seamless with Wave 1 Store Extensions) =================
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
      const stage = rec?.stage ?? -1;
      if (st === 'again' || stage === 0) relearning++;
      else if (st === 'vague' || stage === 1) vague++;
      else if (st === 'good') {
        if (stage >= 4) longTerm++;
        else if (stage === 3) stable++;
        else consolidating++;
      }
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
      .filter(w => {
        const rec = srs[w.id];
        return Boolean(rec && (rec.leech || (rec.lapses || 0) >= 4));
      })
      .sort((a, b) => (srs[b.id]?.lapses || 0) - (srs[a.id]?.lapses || 0));
  }

  function getForecastDays(S, days = 14) {
    if (typeof S.forecastDays === 'function') {
      const arr = S.forecastDays(days);
      if (Array.isArray(arr) && arr.length) return arr;
    }
    const srs = getSrsMap(S);
    const m = S.masteryMap();
    const now = Date.now();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const t0 = startOfToday.getTime();
    const DAY = 86400000;

    const buckets = Array.from({ length: days }, (_, offset) => {
      const d = new Date(t0 + offset * DAY);
      const mm = S.pad2(d.getMonth() + 1);
      const dd = S.pad2(d.getDate());
      const dateKey = `${d.getFullYear()}-${mm}-${dd}`;
      const label = offset === 0 ? '今日' : offset === 1 ? '明天' : `${mm}/${dd}`;
      return { offset, dateKey, label, isToday: offset === 0, count: 0, overdueCount: 0 };
    });

    for (const w of S.words) {
      const rec = srs[w.id];
      const st = m[w.id];
      if (!rec) {
        if (st === 'again' || st === 'vague') {
          buckets[0].count++;
          buckets[0].overdueCount++;
        }
        continue;
      }
      if (!Number.isFinite(rec.dueAt)) continue;
      if (rec.dueAt <= now) {
        buckets[0].count++;
        buckets[0].overdueCount++;
      } else {
        const dayIdx = Math.floor((rec.dueAt - t0) / DAY);
        if (dayIdx >= 0 && dayIdx < days) {
          buckets[dayIdx].count++;
        }
      }
    }
    return buckets;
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

  function fallbackScopedExport(S, scope, format) {
    let picked = [];
    if (scope === 'all') picked = S.words;
    else if (scope === 'due') picked = S.dueWords();
    else if (scope === 'leech') picked = getLeechWords(S);
    else if (scope === 'hard') picked = S.hardWords();
    else if (scope === 'fav') { const f = S.favSet(); picked = S.words.filter(w => f.has(w.id)); }
    else if (scope === 'note') picked = S.words.filter(w => (S.noteOf(w) || '').trim());
    if (!picked.length) return 0;

    const dl = (filename, content, mime) => {
      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    if (format === 'anki') {
      const esc = s => '"' + String(s || '').replace(/"/g, '""') + '"';
      const rows = [
        '#separator:comma',
        '#html:false',
        '#columns:Word,IPA,Meaning,Definition,Collocation,Note,Chapter'
      ];
      for (const w of picked) {
        const cols = S.collocationsOf(w);
        rows.push([
          w.word,
          w.ipa || '',
          S.plainMeaning(w),
          S.definitionEn(w),
          cols.map(c => c.en + (c.zh ? ' — ' + c.zh : '')).join(' ; '),
          (S.noteOf(w) || '').trim().replace(/\n+/g, ' ; '),
          S.chapterName.get(w.chapter)
        ].map(esc).join(','));
      }
      dl(`cijian-anki-${scope}-${S.todayKey(0)}.csv`, '\uFEFF' + rows.join('\n'), 'text/csv;charset=utf-8');
      return picked.length;
    }

    const m = S.masteryMap();
    const favs = S.favSet();
    const lines = [`# 词间 · 词汇导出（${scope} · ${picked.length} 词）`, '', `导出日期：${S.todayKey(0)}`, ''];
    for (const w of picked) {
      const tags = [];
      if (m[w.id] === 'again') tags.push('不认识');
      if (m[w.id] === 'vague') tags.push('模糊');
      if (favs.has(w.id)) tags.push('★');
      lines.push(`- **${w.word}** ${w.ipa || ''} — ${S.plainMeaning(w)}${tags.length ? ' `[' + tags.join(' · ') + ']`' : ''}`);
      const cols = S.collocationsOf(w);
      if (cols.length) lines.push(`  - 搭配：${cols.map(c => `*${c.en}*` + (c.zh ? ' ' + c.zh : '')).join('；')}`);
      const n = (S.noteOf(w) || '').trim();
      if (n) lines.push(`  - 笔记：${n.replace(/\n+/g, ' / ')}`);
    }
    dl(`cijian-notes-${scope}-${S.todayKey(0)}.md`, lines.join('\n'), 'text/markdown;charset=utf-8');
    return picked.length;
  }

  // ================= 1. CONTEXTUAL BRIEF STRIP (#/study Top Non-Intrusive Guide) =================
  function renderBriefStrip(ctx = {}) {
    const S = store();
    if (!S || !S.words?.length) return null;
    if (ctx.deck) return null; // Never distract inside an active review/leech/hard deck

    const nav = hash => {
      if (typeof ctx.navigate === 'function') ctx.navigate(hash);
      else location.hash = hash;
    };

    const p = S.progress();
    const totalSeen = S.chapters.reduce((sum, c) => sum + S.seenCount(p, c.id), 0);
    const todayN = typeof ctx.todayCount === 'number' ? ctx.todayCount : S.todayCount();
    const dueN = typeof ctx.dueCount === 'number' ? ctx.dueCount : S.dueWords().length;
    const leechN = typeof ctx.leechCount === 'number' ? ctx.leechCount : getLeechWords(S).length;
    const curGoal = typeof ctx.dailyGoal === 'number' ? ctx.dailyGoal : (S.opts.dailyGoal || 30);

    // Case A: Brand-new user welcome & 1-click goal picker
    if (!S.ls.get(WELCOME_KEY, false) && totalSeen <= 1 && todayN === 0 && dueN === 0) {
      let stripEl;
      const goalBtns = [15, 30, 50].map(g =>
        h('button', {
          type: 'button',
          class: 'num',
          'aria-pressed': String(curGoal === g),
          onclick: e => {
            S.opts.dailyGoal = g;
            S.saveOpts();
            S.sfx('tap');
            stripEl.querySelectorAll('.ck-brief-goals button').forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget)));
            ctx.onSetGoal?.(g);
          }
        }, g + ' 词')
      );

      stripEl = h('aside', { class: 'ck-brief ck-brief-welcome', role: 'region', 'aria-label': '新用户学习向导' },
        h('div', { class: 'ck-brief-main' },
          h('span', { class: 'ck-brief-ico', 'aria-hidden': 'true' }, icon('book', 'sm')),
          h('div', { class: 'ck-brief-copy' },
            h('b', null, `欢迎来到词间 · ${S.chapters.length} 章 ${fmt(S.words.length)} 词图文双语工作台`),
            h('small', null, '按 Space 听双语发音 · H 开启遮挡自测（P 键窥视）· 1 / 2 / 3 标记熟悉度排期'))),
        h('div', { class: 'ck-brief-acts' },
          h('div', { class: 'ck-brief-goals', role: 'group', 'aria-label': '设定每日目标' },
            h('span', null, '每日目标'),
            goalBtns),
          h('button', {
            type: 'button',
            class: 'icon-btn bare',
            style: 'width:28px;height:28px',
            'aria-label': '关闭欢迎提示',
            title: '不再显示',
            onclick: () => {
              S.ls.set(WELCOME_KEY, true);
              stripEl.remove();
              ctx.onDismiss?.();
            }
          }, icon('close', 'xs')))
      );
      return stripEl;
    }

    // Case B: Returning learner daily due / stubborn leech reminder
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
          h('span', { class: 'ck-brief-ico', 'aria-hidden': 'true' }, icon('spark', 'sm')),
          h('div', { class: 'ck-brief-copy' },
            h('b', null, `今日有 ${dueN} 个到期词汇正处于最佳记忆巩固窗口`),
            h('small', null, leechN > 0 ? `其中包含 ${leechN} 个高频易忘顽固词，建议优先清空到期队列` : '趁遗忘临界点前完成复习，可将词汇稳步推入长期记忆'))),
        h('div', { class: 'ck-brief-acts' },
          h('button', { type: 'button', class: 'btn primary', style: 'height:30px;padding:0 .75rem;font-size:.79rem', onclick: () => nav('#/study?deck=due') },
            `立即复习（${dueN}）`, icon('arrow', 'xs')),
          leechN > 0 ? h('button', { type: 'button', class: 'btn', style: 'height:30px;padding:0 .65rem;font-size:.78rem', onclick: () => nav('#/study?deck=leech') },
            `攻克顽固词（${leechN}）`) : null,
          h('button', { type: 'button', class: 'btn quiet', style: 'height:30px;padding:0 .52rem;font-size:.76rem', onclick: snoozeToday }, '稍后'))
      );
      return stripEl;
    }

    stripEl = h('aside', { class: 'ck-brief ck-brief-due', role: 'region', 'aria-label': '顽固错词攻坚提醒' },
      h('div', { class: 'ck-brief-main' },
        h('span', { class: 'ck-brief-ico', 'aria-hidden': 'true' }, icon('flame', 'sm')),
        h('div', { class: 'ck-brief-copy' },
          h('b', null, `词库中累计了 ${leechN} 个多次遗忘的顽固高频错词`),
          h('small', null, '开启专项拼写或语境挖空冲刺，可精准扫除提分盲区'))),
      h('div', { class: 'ck-brief-acts' },
        h('button', { type: 'button', class: 'btn primary', style: 'height:30px;padding:0 .75rem;font-size:.79rem', onclick: () => nav('#/study?deck=leech') },
          `顽固词特训（${leechN}）`, icon('arrow', 'xs')),
        h('button', { type: 'button', class: 'btn quiet', style: 'height:30px;padding:0 .52rem;font-size:.76rem', onclick: snoozeToday }, '稍后'))
    );
    return stripEl;
  }

  // ================= 2. PERSONAL LEXICON MASTERY COCKPIT (#/mine) =================
  function renderMine(viewEl, hooks = {}) {
    const S = store();
    if (!S || !viewEl) return;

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
    const dueCount = S.dueWords().length;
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

    // ---- 1. Accessible 84-Day Calendar Heatmap & Streak Milestones ----
    const act = S.ls.get(S.ACT_KEY, {}) || {};
    const { best: bestStreak, totalDays: totalActiveDays } = bestStreakFromActivity(act);
    const curStreak = S.streakDays();
    const effectiveBest = Math.max(bestStreak, curStreak);

    const todayDow = (new Date().getDay() + 6) % 7; // Mon=0..Sun=6
    const totalSlots = 11 * 7 + (todayDow + 1);
    const hmDetailEl = h('div', { class: 'ck-hm-detail num', role: 'status', 'aria-live': 'polite' });
    const cells = [];
    let activeDays84 = 0, totalOps84 = 0;
    const todayDateKey = S.todayKey(0);

    function showHmDay(dateStr, count, cellEl) {
      cells.forEach(c => c.classList.toggle('is-selected', c === cellEl));
      const goal = S.opts.dailyGoal || 30;
      const badge = count >= goal ? ' · 已达成每日目标' : count > 0 ? ' · 有学习记录' : ' · 当日未打卡';
      replaceKids(hmDetailEl,
        h('span', null, '选中日期：'),
        h('b', null, dateStr),
        h('span', null, ` · 学习 ${count} 词${badge}`)
      );
    }

    for (let d = totalSlots - 1; d >= 0; d--) {
      const k = S.todayKey(d);
      const n = act[k] || 0;
      if (n > 0) { activeDays84++; totalOps84 += n; }
      const lvl = n >= 20 ? 4 : n >= 10 ? 3 : n >= 4 ? 2 : n >= 1 ? 1 : 0;
      const tip = `${k} · 已学 ${n} 词`;
      const cell = h('span', {
        class: 'hm-cell' + (k === todayDateKey ? ' is-selected' : ''),
        tabindex: '0',
        role: 'button',
        'data-l': String(lvl),
        'data-tip': tip,
        title: tip,
        'aria-label': tip,
        onclick: () => showHmDay(k, n, cell),
        onfocus: () => showHmDay(k, n, cell),
        onkeydown: e => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            showHmDay(k, n, cell);
          }
        }
      });
      cells.push(cell);
    }
    showHmDay(todayDateKey, act[todayDateKey] || 0, cells[cells.length - 1]);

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
            h('span', null, '近 12 周活跃 ', h('b', { class: 'num' }, String(activeDays84)), ' 天 · 累计 ', h('b', { class: 'num' }, fmt(totalOps84)), ' 词'),
            h('span', { class: 'hm-legend', 'aria-hidden': 'true' }, '少 ', [0, 1, 2, 3, 4].map(l => h('i', { class: 'hm-cell', 'data-l': String(l) })), ' 多')),
          h('div', { class: 'hm-cal-row' },
            h('div', { class: 'hm-days', 'aria-hidden': 'true' }, h('span', null, '一'), h('span', null, ''), h('span', null, '三'), h('span', null, ''), h('span', null, '五'), h('span', null, ''), h('span', null, '日')),
            h('div', { class: 'heatmap', role: 'group', 'aria-label': '近 12 周学习活跃热力图（可点击或按 Tab 查看每日明细）' }, cells)),
          hmDetailEl)),
      milestonesEl
    );

    // ---- 2. 5-Tier SRS Memory Pyramid & Retention Cockpit ----
    const unseenCount = Math.max(0, S.words.length - seen);
    const goalPerDay = Math.max(5, S.opts.dailyGoal || 30);
    const etaDays = unseenCount > 0 ? Math.ceil(unseenCount / goalPerDay) : 0;
    const pyrTotal = Math.max(1, pyr.total || S.words.length);
    const pyrTiers = [
      ['长期稳固', pyr.longTerm || 0, 'var(--ck-emerald)', '间隔 15–30 天以上'],
      ['稳定掌握', pyr.stable || 0, 'var(--ck-teal)', '间隔 7 天以上'],
      ['中期巩固', pyr.consolidating || 0, 'var(--ck-mint)', '间隔 3 天'],
      ['短期模糊', pyr.vague || 0, 'var(--ck-amber)', '12 小时内待复现'],
      ['重学 / 生词', pyr.relearning || 0, 'var(--ck-coral)', '10 分钟重学或高频遗忘']
    ];

    const favStatVal = h('b', { class: 'num' }, String(favs.length));
    const gradedTotal = (pyr.longTerm || 0) + (pyr.stable || 0) + (pyr.consolidating || 0) + (pyr.vague || 0) + (pyr.relearning || 0);

    const heroRightPanel = h('section', { class: 'panel' },
      h('h2', null, '五阶记忆金字塔与留存率'),
      h('div', { class: 'ck-pyr-hero' },
        h('div', { class: 'ck-pyr-kpi num' },
          h('b', null, gradedTotal > 0 ? (pyr.retentionPct || 0) + '%' : '—'),
          h('span', null, gradedTotal > 0 ? '已标词汇记忆稳固率' : '标记熟悉度后自动统计稳固率')),
        h('span', { class: 'ck-pyr-eta num' },
          etaDays > 0 ? `按每日 ${goalPerDay} 词 · 约 ${etaDays} 天学完全书` : '全书词汇已全部浏览！')),
      h('div', { class: 'ck-pyramid' },
        pyrTiers.map(([lbl, cnt, color, tip]) => {
          const wPct = cnt > 0 ? Math.max(2, (cnt / pyrTotal) * 100).toFixed(2) : '0';
          return h('div', { class: 'ck-pyr-row', title: `${lbl}：${cnt} 词（${tip}）` },
            h('span', { class: 'ck-pyr-lbl' }, h('i', { style: `background:${color}` }), lbl),
            h('div', { class: 'ck-pyr-track' }, h('span', { class: 'ck-pyr-fill', style: `width:${wPct}%;background:${color}` })),
            h('span', { class: 'ck-pyr-val num' }, fmt(cnt)));
        }),
        h('div', { style: 'display:flex;justify-content:space-between;font-size:.74rem;color:var(--faint);margin-top:.2rem', class: 'num' },
          h('span', null, `已浏览 ${fmt(seen)} / ${fmt(S.words.length)} 词`),
          h('span', null, `未标记新词 ${fmt(pyr.fresh ?? Math.max(0, S.words.length - seen))} 词`))),
      h('div', { class: 'ck-stats-6' },
        h('a', { class: 'stat', href: '#/study?deck=due' }, h('b', { class: 'num' }, String(dueCount)), h('span', null, '今日到期')),
        h('a', { class: 'stat', href: '#/study?deck=leech' }, h('b', { class: 'num' }, String(leechCount)), h('span', null, '顽固错词')),
        h('a', { class: 'stat', href: '#/lookup?scope=hard' }, h('b', { class: 'num' }, String(hardCount)), h('span', null, '生词本')),
        h('a', { class: 'stat', href: '#/lookup?scope=fav' }, favStatVal, h('span', null, '我的收藏')),
        h('a', { class: 'stat', href: '#/lookup?scope=note' }, h('b', { class: 'num' }, String(noteCount)), h('span', null, '个人笔记')),
        h('a', { class: 'stat', href: '#/lookup?scope=custom' }, h('b', { class: 'num' }, String(meaningCount)), h('span', null, '自编释义')))
    );

    // ---- 3. Upcoming 7 / 14-Day Review Forecast SVG Bar Chart ----
    const forecastHost = h('div');
    const fcSpanSeg = h('div', { class: 'seg compact', role: 'group', 'aria-label': '预测天数' });

    function renderForecastSection() {
      replaceKids(fcSpanSeg, ...[[7, '未来 7 天'], [14, '未来 14 天']].map(([d, lbl]) =>
        h('button', {
          type: 'button',
          'aria-pressed': String(forecastSpan === d),
          onclick: () => { forecastSpan = d; renderForecastSection(); }
        }, lbl)
      ));

      const buckets = getForecastDays(S, forecastSpan);
      const maxVal = Math.max(10, ...buckets.map(b => b.count || 0));
      const totalUpcoming = buckets.reduce((s, b) => s + (b.count || 0), 0);

      const W = 560, H = 176, padL = 22, padR = 22, topY = 24, baseY = 146, chartH = baseY - topY;
      const slotW = (W - padL - padR) / buckets.length;
      const barW = Math.min(28, Math.max(12, slotW * 0.58));

      const readoutEl = h('span', { class: 'num' },
        `未来 ${forecastSpan} 天预计待复习共 `, h('b', { style: 'color:var(--ink)' }, fmt(totalUpcoming)), ' 词'
      );

      const gridLines = [0, 0.5, 1].map(ratio => {
        const y = (baseY - chartH * ratio).toFixed(1);
        return svgEl('line', { class: 'ck-fc-grid', x1: padL, y1: y, x2: W - padR, y2: y });
      });

      const barGroups = buckets.map((b, i) => {
        const cx = padL + slotW * i + slotW / 2;
        const cnt = b.count || 0;
        const hPx = cnt > 0 ? Math.max(6, (cnt / maxVal) * chartH) : 3;
        const y = baseY - hPx;
        const showTick = forecastSpan <= 7
          ? true
          : (i === 0 || i === buckets.length - 1 || (i % 2 === 0 && i < buckets.length - 2));
        const tickLabel = forecastSpan <= 7
          ? b.label
          : (b.isToday ? '今日' : (b.dateKey ? b.dateKey.slice(5) : String(b.label || '').split(/\s+/)[0]));
        const barCls = 'ck-fc-bar' + (cnt === 0 ? ' is-empty' : b.isToday ? (b.overdueCount > 0 ? ' is-overdue' : ' is-today') : '');
        const desc = `${b.dateKey}（${b.label}）：待复习 ${cnt} 词` + (b.overdueCount ? `（含到期/逾期 ${b.overdueCount} 词）` : '');

        const selectBar = () => {
          replaceKids(readoutEl,
            h('b', { style: 'color:var(--ink)' }, `${b.label}（${b.dateKey}）`),
            ` · 待复习 ${cnt} 词`,
            b.overdueCount ? `（到期 ${b.overdueCount} 词）` : null
          );
        };

        const g = svgEl('g', {
          class: 'ck-fc-bar-group',
          tabindex: '0',
          role: 'button',
          'aria-label': desc
        },
          svgEl('title', {}, desc),
          svgEl('rect', { x: (cx - slotW / 2).toFixed(1), y: topY - 12, width: slotW.toFixed(1), height: chartH + 34, fill: 'transparent' }),
          svgEl('rect', { class: barCls, x: (cx - barW / 2).toFixed(1), y: y.toFixed(1), width: barW.toFixed(1), height: hPx.toFixed(1), rx: 4 }),
          cnt > 0 ? svgEl('text', { class: 'ck-fc-val', x: cx.toFixed(1), y: Math.max(13, y - 5).toFixed(1) }, String(cnt)) : null,
          showTick ? svgEl('text', { class: 'ck-fc-lbl' + (b.isToday ? ' is-today' : ''), x: cx.toFixed(1), y: baseY + 18 }, tickLabel) : null
        );
        g.addEventListener('mouseenter', selectBar);
        g.addEventListener('focus', selectBar);
        g.addEventListener('click', () => {
          selectBar();
          if (b.isToday && cnt > 0) nav('#/study?deck=due');
        });
        g.addEventListener('keydown', e => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            selectBar();
            if (b.isToday && cnt > 0) nav('#/study?deck=due');
          }
        });
        return g;
      });

      const svg = svgEl('svg', {
        class: 'ck-forecast-svg',
        viewBox: `0 0 ${W} ${H}`,
        role: 'img',
        'aria-label': `未来 ${forecastSpan} 天待复习词汇分布柱状图`
      }, gridLines, barGroups);

      replaceKids(forecastHost,
        h('div', { class: 'ck-forecast-svg-wrap' }, svg),
        h('div', { class: 'ck-fc-foot' },
          readoutEl,
          dueCount > 0
            ? h('a', { class: 'btn primary', style: 'height:28px;padding:0 .72rem;font-size:.77rem', href: '#/study?deck=due' }, `清空今日到期（${dueCount}）`, icon('arrow', 'xs'))
            : h('span', null, '今日到期任务已全部清零'))
      );
    }
    renderForecastSection();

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
            h('span', null, '在拼写、测验或复习中多次遗忘的词汇会自动汇聚于此，方便考前一键集中爆破。'))
    );

    // ---- 5. 22-Chapter Tri-Color Stacked Mastery Matrix ----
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
        return { c, no: idx + 1, tot: list.length, sn, goodN, hardN, seenOnlyN, masteryRatio: goodN / tot };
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
        const chHref = '#/study?c=' + encodeURIComponent(r.c.id);
        return h('div', {
          class: 'ck-ch-card',
          onclick: e => {
            if (!e.target.closest('a, button')) nav(chHref);
          }
        },
          h('div', { class: 'cm-top' },
            h('a', { href: chHref, style: 'color:inherit;text-decoration:none' },
              h('b', null, S.pad2(r.no) + ' ' + r.c.name)),
            h('small', { class: 'num' }, `${r.sn}/${r.tot} 已览`)),
          h('div', { class: 'ck-ch-bar', title: `已掌握 ${r.goodN} · 生词/模糊 ${r.hardN} · 已浏览 ${r.sn}/${r.tot}` },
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

    // ---- 6. Learning & Audio/SFX Settings Panel (100% Preserved) ----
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

    // ---- 7. Favorites Quick Manager (100% Preserved) ----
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

    // ---- 8. Scoped Data Sovereignty & Print Vocabulary Cabin (Replaces dead ../v30 link!) ----
    const backupStatusHost = h('div');
    function renderBackupBadge() {
      let raw = '';
      try { raw = localStorage.getItem(LAST_BACKUP_KEY) || ''; } catch (_) {}
      if (!raw) {
        replaceKids(backupStatusHost,
          h('span', { class: 'ck-backup-status is-stale' }, '尚未导出本地备份 · 建议定期导出 JSON 防浏览器缓存清理')
        );
        return;
      }
      const dt = Date.parse(raw);
      const daysAgo = Number.isFinite(dt) ? Math.floor((Date.now() - dt) / 86400000) : 0;
      const stale = daysAgo >= 7;
      const dateText = raw.slice(0, 10);
      replaceKids(backupStatusHost,
        h('span', { class: 'ck-backup-status' + (stale ? ' is-stale' : '') },
          stale ? `上次备份：${dateText}（已过 ${daysAgo} 天，建议更新备份）` : `上次本地备份：${dateText}`)
      );
    }
    renderBackupBadge();

    const EXPORT_SCOPES = [
      ['hard', '生词本'],
      ['leech', '顽固错词'],
      ['due', '今日到期'],
      ['fav', '我的收藏'],
      ['note', '带笔记词'],
      ['all', '全书 3,623 词']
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
              'aria-pressed': String(exportScope === k),
              onclick: () => { exportScope = k; renderScopedExportBar(); }
            }, `${lbl} (${countScopeWords(S, k)})`)
          ))),
        h('div', { style: 'display:flex;align-items:center;gap:.42rem;flex-wrap:wrap' },
          h('button', {
            type: 'button',
            class: 'btn',
            disabled: selCount === 0,
            onclick: () => {
              const n = typeof S.exportScopedAnkiCsv === 'function'
                ? S.exportScopedAnkiCsv(exportScope)
                : fallbackScopedExport(S, exportScope, 'anki');
              toast(n ? `已导出 Anki 词表（${n} 词）` : '所选范围暂无词条可导出');
            }
          }, icon('download', 'xs'), `导出 Anki .csv（${selCount}）`),
          h('button', {
            type: 'button',
            class: 'btn',
            disabled: selCount === 0,
            onclick: () => {
              const n = typeof S.exportScopedMarkdown === 'function'
                ? S.exportScopedMarkdown(exportScope)
                : fallbackScopedExport(S, exportScope, 'md');
              toast(n ? `已导出 Markdown 笔记词表（${n} 词）` : '所选范围暂无词条可导出');
            }
          }, icon('download', 'xs'), `导出 Markdown .md（${selCount}）`))
      );
    }
    renderScopedExportBar();

    const exportPanel = h('section', { class: 'panel span-2 ck-export-cabin' },
      h('div', { class: 'ck-export-top' },
        h('div', null,
          h('p', { style: 'margin:0;color:var(--ink);font-weight:650;font-size:.92rem' }, '数据主权、备份恢复与印刷词表'),
          h('p', { style: 'margin:.18rem 0 0;color:var(--muted);font-size:.83rem' }, '所有学习进度与笔记 100% 存储在本地浏览器，支持无损 JSON 合并恢复、分范围导出 Anki/Markdown 及极简打印背诵表。'),
          backupStatusHost),
        h('div', { class: 'backup-actions' },
          h('button', {
            type: 'button',
            class: 'btn primary',
            onclick: () => {
              S.exportAllBackup();
              try { localStorage.setItem(LAST_BACKUP_KEY, new Date().toISOString()); } catch (_) {}
              renderBackupBadge();
              toast('已导出全量 JSON 备份');
            }
          }, icon('download', 'sm'), '导出全部备份'),
          h('label', { class: 'btn', style: 'cursor:pointer' },
            icon('upload', 'sm'), '导入备份',
            h('input', {
              type: 'file',
              accept: 'application/json,.json',
              hidden: true,
              onchange: async e => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                try {
                  const parsed = await S.parseBackupFile(f);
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
            })),
          h('a', {
            class: 'btn',
            href: '../vocabulary.html',
            title: '打开单页极简印刷级离线词表（支持分列遮盖与纸质打印）'
          }, icon('print', 'sm'), '极简印刷词表'))),
      scopeBarHost
    );

    const sideToggleEl = typeof hooks.makeSidebarToggle === 'function' ? hooks.makeSidebarToggle() : null;
    const homeBtnEl = typeof hooks.makeHomeBtn === 'function' ? hooks.makeHomeBtn() : null;

    replaceKids(viewEl,
      h('header', { class: 'topbar two-col' },
        h('div', { class: 'crumb' },
          sideToggleEl,
          homeBtnEl,
          h('h1', null, '我的学习驾驶舱'),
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
