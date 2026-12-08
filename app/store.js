(() => {
  'use strict';

  const POS_KEY = 'cijian.app.pos.v1';
  const PROG_KEY = 'cijian.app.progress.v1';
  const SEEN_KEY = 'cijian.app.seen.v2';
  const MASTERY_KEY = 'cijian.app.mastery.v1';
  const SRS_KEY = 'cijian.app.srs.v1';
  const ACT_KEY = 'cijian.app.activity.v1';
  const ACT_WORDS_KEY = 'cijian.app.actwords.v1';
  const OPT_KEY = 'cijian.app.opts.v1';
  const FAV_KEY = 'wordspace.favorites.v1';
  const THEME_KEY = 'cijian.theme.v1';
  const RESET_SENSES_KEY = 'cijian.app.reset-senses.v1';
  const CLEARED_NOTES_KEY = 'cijian.app.cleared-notes.v1';
  const LEGACY_NOTE = id => 'cijian-vocabulary-note:' + id;
  const LEGACY_SENSES = id => 'cijian-vocabulary-senses:' + id;

  const CHAPTER_EN = {
    geography: 'The Natural World',
    plants: 'Plants & Ecology',
    ch03: 'Wildlife & Conservation',
    ch04: 'Space Exploration',
    ch05: 'School & Education',
    ch06: 'Science & Invention',
    ch07: 'Culture & History',
    ch08: 'Language & Linguistics',
    ch09: 'Sports & Leisure',
    ch10: 'Objects & Materials',
    ch11: 'Fashion & Trends',
    ch12: 'Food & Nutrition',
    ch13: 'Architecture & Places',
    ch14: 'Travel & Transport',
    ch15: 'State & Government',
    ch16: 'Society & Economy',
    ch17: 'Law & Justice',
    ch18: 'War & Conflict',
    ch19: 'Social Roles',
    ch20: 'Actions & Behaviour',
    ch21: 'Mind & Body',
    ch22: 'Time & Chronology'
  };

  // Intervals in ms for SRS v2 stages 0..8: 10m (again), 1d (vague/step1), 3d / 7d / 15d / 30d / 60d / 120d / 180d
  const DAY = 86400000;
  const SRS_INTERVALS = [10 * 60000, DAY, 3 * DAY, 7 * DAY, 15 * DAY, 30 * DAY, 60 * DAY, 120 * DAY, 180 * DAY];
  const SRS_LABELS = ['10分钟', '明天', '3天', '7天', '15天', '30天', '60天', '120天', '180天'];
  const eng = () => window.CijianEngine || null;

  const ls = {
    get(key, fallback) { try { const v = localStorage.getItem(key); return v == null ? fallback : JSON.parse(v); } catch (_) { return fallback; } },
    set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) {} }
  };

  const pad2 = n => String(n).padStart(2, '0');
  const todayKey = (offsetDays = 0) => {
    const d = new Date(); d.setDate(d.getDate() - offsetDays);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  };

  const opts = Object.assign({
    zh: true, autoSpeak: 'en', gap: 0.6, rate: 1, repeats: 1, zhFirst: false,
    sidebar: true, rail: true, thumbs: false, dailyGoal: 30,
    hideWord: false, hideMeaning: false, sfx: true, sfxStyle: 'topre', sfxVolume: 0.75,
    typingStyle: 'guided', clozeStyle: 'choice', sprintSize: 20,
    theaterChapters: []
  }, ls.get(OPT_KEY, {}));
  const saveOpts = () => ls.set(OPT_KEY, opts);

  let chapters = [], words = [], phrasesMap = {}, imgVersions = {};
  const byChapter = new Map(), byId = new Map(), chapterName = new Map(), chapterNo = new Map(), chapterEn = new Map();
  let searchCache = new Map();
  let relationsCache = new Map();
  let altCache = new Map();
  let inAltLookup = false;
  let seenCache = null;

  const isFileProtocol = location.protocol === 'file:';

  function loadScriptOnce(src, attrName) {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[${attrName}]`);
      if (existing) {
        if (existing.dataset.loaded === '1') return resolve(true);
        existing.addEventListener('load', () => resolve(true), { once: true });
        existing.addEventListener('error', () => reject(new Error('Script load failed: ' + src)), { once: true });
        return;
      }
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.setAttribute(attrName, '1');
      s.onload = () => { s.dataset.loaded = '1'; resolve(true); };
      s.onerror = () => { s.remove(); reject(new Error('Script load failed: ' + src)); };
      document.head.append(s);
    });
  }

  function unpackBundle(doc) {
    const c = doc?.course || doc;
    if (!c?.chapters?.length || !Array.isArray(c?.words)) return null;
    return {
      course: c,
      phrases: doc.phrases || {},
      imageVersions: doc.imageVersions || {}
    };
  }

  async function loadOfflineBundle() {
    if (!window.CIJIAN_OFFLINE_DATA) {
      await loadScriptOnce('./offline-data.js?v=35', 'data-cijian-offline-data');
    }
    const unpacked = unpackBundle(window.CIJIAN_OFFLINE_DATA);
    if (!unpacked) throw new Error('离线词库数据包格式异常');
    return unpacked;
  }

  async function loadData() {
    let course = null;
    if (isFileProtocol) {
      try {
        const bundle = await loadOfflineBundle();
        course = bundle.course;
        phrasesMap = bundle.phrases;
        imgVersions = bundle.imageVersions;
      } catch (_) {
        throw new Error('离线词库加载失败：请先将整个压缩包完整解压到文件夹中，再双击 index.html 打开（不要直接在压缩软件预览里双击）');
      }
    } else {
      try {
        const lexRes = await fetch('./lexicon-data.json?v=35');
        if (lexRes && lexRes.ok) {
          const unpacked = unpackBundle(await lexRes.json());
          if (unpacked) {
            course = unpacked.course;
            phrasesMap = unpacked.phrases;
            imgVersions = unpacked.imageVersions;
          }
        }
      } catch (_) {}
      if (!course) {
        let courseRes, phrasesRes, verRes;
        try {
          [courseRes, phrasesRes, verRes] = await Promise.all([
            fetch('../v30/course.json?v=35'),
            fetch('./phrases.json?v=35').catch(() => null),
            fetch('./image-versions.json?v=35').catch(() => null)
          ]);
        } catch (_) {}
        if (courseRes && courseRes.ok) {
          course = (await courseRes.json()).course;
          if (phrasesRes && phrasesRes.ok) {
            try { phrasesMap = await phrasesRes.json(); } catch (_) { phrasesMap = {}; }
          }
          if (verRes && verRes.ok) {
            try { imgVersions = await verRes.json(); } catch (_) { imgVersions = {}; }
          }
        } else {
          try {
            const bundle = await loadOfflineBundle();
            course = bundle.course;
            phrasesMap = bundle.phrases;
            imgVersions = bundle.imageVersions;
          } catch (__) {
            throw new Error('词库网络连接失败，请刷新重试');
          }
        }
      }
    }
    chapters = course.chapters;
    words = course.words;
    byChapter.clear(); byId.clear(); chapterName.clear(); chapterNo.clear(); chapterEn.clear();
    relationsCache = new Map();
    altCache = new Map();
    searchCache = new Map();
    chapters.forEach((c, i) => {
      byChapter.set(c.id, []);
      chapterName.set(c.id, c.name);
      chapterNo.set(c.id, i + 1);
      chapterEn.set(c.id, c.en || CHAPTER_EN[c.id] || '');
    });
    for (const w of words) {
      byId.set(w.id, w);
      byChapter.get(w.chapter)?.push(w);
    }
    // Migrate legacy max-index progress (PROG_KEY) once into accurate per-word SEEN_KEY
    initSeenCache();
    // Initialize CijianEngine if loaded
    try { eng()?.init?.(storeApi); } catch (_) {}
    // One-time non-destructive typo fix for returning profiles that already cached earlier seeded note typos
    try {
      const fixes = [
        ['ielts-00001', 'create a realxed atmosphere', 'create a relaxed atmosphere'],
        ['volcano', 'the volcano crator', 'the volcano crater'],
        ['ielts-00015', 'an economic disaster经济灾难', 'an economic disaster 经济灾难'],
        ['ielts-00031', 'a gust of  strong wind', 'a gust of strong wind'],
        ['ielts-00051', '突然大量的....', '突然大量的……']
      ];
      for (const [id, bad, good] of fixes) {
        const cur = noteOf({ id });
        if (cur && cur.includes(bad)) saveNote({ id }, cur.replace(bad, good));
      }
    } catch (_) {}
    const idleWarm = window.requestIdleCallback
      ? fn => window.requestIdleCallback(fn, { timeout: 2200 })
      : fn => setTimeout(fn, 1200);
    idleWarm(() => {
      ensureZhManifest();
      preloadSfx(opts.sfxStyle);
    });
  }

  // Gloss splitting rules aligned with bundled Chinese audio clips
  function splitGlosses(text) {
    const out = []; let depth = 0, start = 0;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if ('（([【'.includes(c)) depth++;
      else if ('）)]】'.includes(c)) depth = Math.max(0, depth - 1);
      else if (!depth && '；;'.includes(c)) { out.push(text.slice(start, i)); start = i + 1; }
    }
    out.push(text.slice(start));
    return out;
  }
  const coreGlosses = v => splitGlosses(typeof v === 'string' ? v.trim() : '').map(g => g.trim()).filter(Boolean);
  function selectCoreMeaning(groups, fallback = '') {
    for (const group of Array.isArray(groups) ? groups : []) {
      const meanings = [];
      for (const gloss of Array.isArray(group?.glosses) ? group.glosses : []) {
        meanings.push(...coreGlosses(typeof gloss === 'string' ? gloss : gloss?.text));
      }
      if (meanings.length) return { pos: typeof group.pos === 'string' ? group.pos.trim() : '', meaning: [...new Set(meanings)].join('；') };
    }
    return { pos: '', meaning: coreGlosses(fallback).slice(0, 2).join('；') };
  }

  const meaningStore = () => window.CijianSimpleMeaningsStore;
  const notesStore = () => window.CijianNotesStore;
  const personalEdits = () => window.CIJIAN_PERSONAL_EDITS || {};
  const resetSensesSet = () => new Set(ls.get(RESET_SENSES_KEY, []) || []);
  const saveResetSenses = set => ls.set(RESET_SENSES_KEY, [...set]);
  const clearedNotesSet = () => new Set(ls.get(CLEARED_NOTES_KEY, []) || []);
  const saveClearedNotes = set => ls.set(CLEARED_NOTES_KEY, [...set]);
  function reviewedOf(w) {
    const r = window.cijianChapterReview?.[w.id];
    return r && r.chapter === w.chapter && r.word === w.word ? r : null;
  }

  // Unified meaning resolution preserving 100% of user's custom meanings & backed-up edits,
  // while allowing true "reset to default" even for pre-seeded personal-edits entries.
  function meaningGroups(w) {
    const ms = meaningStore();
    const original = selectCoreMeaning(reviewedOf(w)?.groups || [], w.meaningZh);
    const fallback = ms?.courseDefault?.(w, original) || original;
    try {
      const unifiedGroups = ms?.getGroups?.(w);
      if (Array.isArray(unifiedGroups) && unifiedGroups.length) {
        return unifiedGroups.map(g => ({ pos: g.pos || '', text: (g.text || '').trim() })).filter(g => g.text);
      }
      const unifiedText = ms?.get?.(w);
      if (typeof unifiedText === 'string' && unifiedText.trim()) {
        return [{ pos: fallback.pos || '', text: unifiedText.trim() }];
      }
    } catch (_) {}
    try {
      const legacy = JSON.parse(localStorage.getItem(LEGACY_SENSES(w.id)));
      if (Array.isArray(legacy) && legacy.length) {
        const mapped = legacy.map(s => ({ pos: s?.pos || '', text: (s?.meaning || s?.text || '').trim() })).filter(g => g.text);
        if (mapped.length) return mapped;
      }
    } catch (_) {}
    if (!resetSensesSet().has(w.id)) {
      const backed = personalEdits()[w.id]?.senses;
      if (Array.isArray(backed) && backed.length) {
        const mapped = backed.map(s => ({ pos: s?.pos || '', text: (s?.meaning || s?.text || '').trim() })).filter(g => g.text);
        if (mapped.length) return mapped;
      }
    }
    return fallback.meaning ? [{ pos: fallback.pos || '', text: fallback.meaning }] : [];
  }

  // Extra POS/senses from chapter-review: exact-token deduplication + merged by identical POS
  function extraSenses(w) {
    const rev = reviewedOf(w);
    if (!rev || !Array.isArray(rev.groups) || rev.groups.length <= 1) return [];
    const primaryTokens = new Set();
    for (const g of meaningGroups(w)) {
      for (const tk of splitGlosses(g.text)) {
        const clean = tk.trim();
        if (clean) primaryTokens.add(clean);
      }
    }
    const byPos = new Map();
    for (const g of rev.groups) {
      const pos = (g?.pos || '').trim();
      const raw = Array.isArray(g?.glosses) ? g.glosses : [];
      for (const item of raw) {
        const str = typeof item === 'string' ? item : item?.text || '';
        for (const tk of splitGlosses(str)) {
          const clean = tk.trim();
          if (!clean || primaryTokens.has(clean)) continue;
          if (!byPos.has(pos)) byPos.set(pos, []);
          const bucket = byPos.get(pos);
          if (!bucket.includes(clean)) bucket.push(clean);
        }
      }
    }
    const extras = [];
    for (const [pos, glosses] of byPos.entries()) {
      if (glosses.length) extras.push({ pos, text: glosses.join('；') });
    }
    return extras;
  }

  function collocationsOf(w) {
    if (!w) return [];
    const out = [];
    const seenEn = new Set();
    const add = (en, zh) => {
      const k = (en || '').trim().toLowerCase();
      if (!k || seenEn.has(k)) return;
      seenEn.add(k);
      out.push({ en: en.trim(), zh: (zh || '').trim() });
    };
    if (Array.isArray(w.collocations)) {
      for (const item of w.collocations) {
        if (Array.isArray(item)) add(item[0], item[1] || '');
        else if (item && typeof item === 'object') add(item.en, item.zh || '');
      }
    }
    const p = phrasesMap[w.id];
    if (Array.isArray(p) && p[0]) add(p[0], p[1] || '');
    const coursePhr = Array.isArray(w.phrases) ? w.phrases : [];
    const courseZh = Array.isArray(w.phraseTranslations) ? w.phraseTranslations : [];
    coursePhr.forEach((ph, i) => add(ph, courseZh[i] || ''));
    return out;
  }

  function examplesOf(w) {
    if (!w) return [];
    const out = [];
    const seenEn = new Set();
    const add = (en, zh) => {
      const cleanEn = (en || '').trim();
      const k = cleanEn.toLowerCase();
      if (!k || seenEn.has(k)) return;
      seenEn.add(k);
      out.push({ en: cleanEn, zh: (zh || '').trim() });
    };
    if (Array.isArray(w.examples)) {
      for (const item of w.examples) {
        if (Array.isArray(item)) add(item[0], item[1] || '');
        else if (item && typeof item === 'object') add(item.en, item.zh || '');
      }
    }
    if (w.exampleEn) add(w.exampleEn, w.exampleZh || '');
    return out;
  }

  function altSpellingsOf(w) {
    if (!w || !w.word) return [];
    const cached = altCache.get(w.id);
    if (cached) return cached;
    const base = w.word.trim().toLowerCase();
    const set = new Set();
    const out = [];
    const push = v => {
      const s = (v || '').trim();
      const low = s.toLowerCase();
      if (!s || low === base || set.has(low)) return;
      set.add(low);
      out.push(s);
    };
    let handledByEngine = false;
    if (!inAltLookup && eng()?.spelling?.getAcceptedVariants) {
      inAltLookup = true;
      try {
        const extra = eng().spelling.getAcceptedVariants(w.word, w.alt || []);
        if (Array.isArray(extra)) {
          extra.forEach(push);
          handledByEngine = true;
        }
      } catch (_) {}
      inAltLookup = false;
    }
    if (!handledByEngine && Array.isArray(w.alt)) w.alt.forEach(push);
    altCache.set(w.id, out);
    return out;
  }

  function relationsOf(w) {
    const empty = { family: [], synonyms: [], antonyms: [], confusables: [] };
    if (!w || !w.rel || typeof w.rel !== 'object') return empty;
    let cached = relationsCache.get(w.id);
    if (cached) return cached;
    const resolveList = arr => {
      if (!Array.isArray(arr)) return [];
      const res = [];
      for (const item of arr) {
        const target = typeof item === 'number' ? words[item] : byId.get(String(item));
        if (target && target.id !== w.id && !res.some(x => x.id === target.id)) res.push(target);
      }
      return res;
    };
    cached = {
      family: resolveList(w.rel.f),
      synonyms: resolveList(w.rel.s),
      antonyms: resolveList(w.rel.a),
      confusables: resolveList(w.rel.c)
    };
    relationsCache.set(w.id, cached);
    return cached;
  }

  function noteOf(w) {
    try {
      const unified = notesStore()?.get(w.id);
      if (typeof unified === 'string' && unified.trim()) return unified;
    } catch (_) {}
    try {
      const legacy = localStorage.getItem(LEGACY_NOTE(w.id));
      if (legacy !== null) return legacy;
    } catch (_) {}
    if (clearedNotesSet().has(w.id)) return '';
    return personalEdits()[w.id]?.note || '';
  }

  async function saveNote(w, text) {
    const clean = typeof text === 'string' && text.trim() ? text.replace(/\r\n?/g, '\n') : '';
    const cleared = clearedNotesSet();
    if (!clean && personalEdits()[w.id]?.note) { cleared.add(w.id); saveClearedNotes(cleared); }
    else if (clean && cleared.has(w.id)) { cleared.delete(w.id); saveClearedNotes(cleared); }
    try { localStorage.setItem(LEGACY_NOTE(w.id), clean); } catch (_) {}
    if (notesStore()?.save) await notesStore().save(w.id, clean);
    searchCache.delete(w.id);
  }

  async function saveMeanings(w, groups) {
    const clean = groups.map(g => ({ pos: (g.pos || '').trim(), text: (g.text || '').trim() })).filter(g => g.text);
    if (!clean.length) throw new Error('请至少填写一条中文释义。');
    const rs = resetSensesSet();
    if (rs.has(w.id)) { rs.delete(w.id); saveResetSenses(rs); }
    try { localStorage.setItem(LEGACY_SENSES(w.id), JSON.stringify(clean.map(g => ({ pos: g.pos, meaning: g.text })))); } catch (_) {}
    if (meaningStore()?.saveGroups) await meaningStore().saveGroups(w, clean);
    searchCache.delete(w.id);
  }

  async function resetMeanings(w) {
    try { localStorage.removeItem(LEGACY_SENSES(w.id)); } catch (_) {}
    if (personalEdits()[w.id]?.senses) {
      const rs = resetSensesSet();
      rs.add(w.id);
      saveResetSenses(rs);
    }
    if (meaningStore()?.reset) await meaningStore().reset(w);
    searchCache.delete(w.id);
  }

  const spokenMeaning = w => meaningGroups(w).map(g => g.text.trim()).filter(Boolean).join('；');
  const plainMeaning = w => meaningGroups(w).map(g => (g.pos ? g.pos + ' ' : '') + g.text).join('  ');
  const plainExtras = w => extraSenses(w).map(g => (g.pos ? g.pos + ' ' : '') + g.text).join('  ');
  const definitionEn = w => reviewedOf(w)?.definitionEn || w.definitionEn || '';
  const mediaUrl = u => {
    if (!u) return '';
    const base = u.startsWith('/uploads/') ? '../v30' + u : u;
    const v = imgVersions[u];
    return v ? base + '?v=' + v : base;
  };

  function haystack(w) {
    let s = searchCache.get(w.id);
    if (s === undefined) {
      const col = collocationsOf(w).map(c => c.en + ' ' + c.zh).join(' ');
      const ex = examplesOf(w).map(e => e.en + ' ' + e.zh).join(' ');
      const alts = altSpellingsOf(w).join(' ');
      s = (w.word + ' ' + alts + '\n' + plainMeaning(w) + '\n' + plainExtras(w) + '\n' + definitionEn(w) + '\n' + noteOf(w) + '\n' + col + '\n' + ex).toLowerCase();
      searchCache.set(w.id, s);
    }
    return s;
  }
  ['wordspace-simple-meanings-change', 'wordspace-word-notes-change'].forEach(ev => window.addEventListener(ev, () => { searchCache = new Map(); }));
  window.addEventListener('storage', e => {
    if (!e || !e.key) { seenCache = null; searchCache = new Map(); return; }
    if (e.key === SEEN_KEY || e.key === PROG_KEY) seenCache = null;
    if (e.key.startsWith('cijian-vocabulary-') || e.key.startsWith('wordspace.')) searchCache = new Map();
  });

  // ================= favourites, progress, mastery, SRS, activity =================
  function favSet() {
    const raw = ls.get(FAV_KEY, []);
    return new Set(Array.isArray(raw) ? raw.filter(x => typeof x === 'string') : []);
  }
  function toggleFav(id) {
    const set = favSet(); const on = !set.has(id);
    if (on) set.add(id); else set.delete(id);
    ls.set(FAV_KEY, [...set]);
    return on;
  }

  function initSeenCache() {
    seenCache = new Map();
    const raw = ls.get(SEEN_KEY, null);
    if (raw && typeof raw === 'object') {
      for (const [ch, ids] of Object.entries(raw)) {
        if (Array.isArray(ids)) seenCache.set(ch, new Set(ids.filter(id => byId.has(id))));
      }
      return;
    }
    // One-time migration from legacy max-index PROG_KEY for returning profiles
    const legacy = ls.get(PROG_KEY, null);
    if (legacy && typeof legacy === 'object') {
      for (const [ch, maxIdx] of Object.entries(legacy)) {
        const list = byChapter.get(ch);
        if (list && typeof maxIdx === 'number' && maxIdx >= 0) {
          const cap = Math.min(maxIdx + 1, list.length);
          seenCache.set(ch, new Set(list.slice(0, cap).map(w => w.id)));
        }
      }
      saveSeenCache();
    }
  }
  function saveSeenCache() {
    if (!seenCache) return;
    const obj = {};
    for (const [ch, set] of seenCache.entries()) {
      if (set.size) obj[ch] = [...set];
    }
    ls.set(SEEN_KEY, obj);
  }
  const progress = () => {
    if (!seenCache) initSeenCache();
    const obj = {};
    for (const [ch, set] of seenCache.entries()) obj[ch] = set;
    return obj;
  };
  function markSeenWord(wOrId) {
    const w = typeof wOrId === 'string' ? byId.get(wOrId) : wOrId;
    if (!w || !w.chapter || !byChapter.has(w.chapter)) return;
    if (!seenCache) initSeenCache();
    let set = seenCache.get(w.chapter);
    if (!set) { set = new Set(); seenCache.set(w.chapter, set); }
    if (!set.has(w.id)) { set.add(w.id); saveSeenCache(); }
  }
  const seenCount = (p, id) => {
    const list = byChapter.get(id) || [];
    if (!list.length) return 0;
    const m = masteryMap();
    const set = (p && p[id] instanceof Set) ? p[id] : (seenCache?.get(id) || new Set());
    let n = 0;
    for (const w of list) {
      if (set.has(w.id) || m[w.id]) n++;
    }
    return n;
  };

  const masteryMap = () => ls.get(MASTERY_KEY, {}) || {};
  const srsMap = () => ls.get(SRS_KEY, {}) || {};

  function srsRecordOf(id) {
    const raw = srsMap()[id];
    const st = masteryMap()[id] || '';
    if (eng()?.srs?.normalizeRecord) return eng().srs.normalizeRecord(raw, st);
    const stage = Number.isFinite(raw?.stage) ? Math.max(0, Math.min(SRS_INTERVALS.length - 1, Math.floor(raw.stage))) : (st === 'good' ? 2 : st === 'vague' ? 1 : 0);
    const reviewedAt = Number.isFinite(raw?.reviewedAt) ? raw.reviewedAt : 0;
    const dueAt = Number.isFinite(raw?.dueAt) ? raw.dueAt : (reviewedAt ? reviewedAt + SRS_INTERVALS[stage] : 0);
    const lapses = Number.isFinite(raw?.lapses) && raw.lapses >= 0 ? Math.floor(raw.lapses) : 0;
    return {
      stage,
      reviewedAt,
      dueAt,
      ef: Number.isFinite(raw?.ef) ? raw.ef : 2.5,
      reps: Number.isFinite(raw?.reps) ? raw.reps : 0,
      lapses,
      leech: Boolean(raw?.leech || lapses >= 4),
      relearnFrom: Number.isFinite(raw?.relearnFrom) ? raw.relearnFrom : 0,
      pendingStep: Number.isFinite(raw?.pendingStep) ? raw.pendingStep : 0,
      lastMode: raw?.lastMode || 'card',
      confusedWith: Array.isArray(raw?.confusedWith) ? raw.confusedWith : []
    };
  }

  function computeGoodStage(id, now = Date.now()) {
    const m = masteryMap(), prev = srsMap()[id];
    if (m[id] === 'good' && prev?.reviewedAt && (now - prev.reviewedAt) < 10 * 60000 && prev.stage >= 2) {
      return Math.min(prev.stage, SRS_INTERVALS.length - 1);
    }
    return Math.min(Math.max(2, (prev?.stage || 0) + 1), SRS_INTERVALS.length - 1);
  }

  function nextIntervalLabel(id, rating) {
    if (eng()?.srs?.previewNextIntervals) {
      try {
        const map = eng().srs.previewNextIntervals(id, srsMap(), masteryMap(), Date.now());
        if (map && map[rating]) return map[rating];
      } catch (_) {}
    }
    if (rating === 'again') return SRS_LABELS[0] + '后';
    if (rating === 'vague') return SRS_LABELS[1];
    if (rating === 'easy') return SRS_LABELS[7] + '后';
    const next = computeGoodStage(id);
    return SRS_LABELS[next] + (SRS_LABELS[next].endsWith('天') || SRS_LABELS[next].endsWith('钟') ? '后' : '');
  }

  function clearWordRating(id) {
    const m = masteryMap(), s = srsMap();
    if (!m[id] && !s[id]) return false;
    delete m[id];
    delete s[id];
    ls.set(MASTERY_KEY, m);
    ls.set(SRS_KEY, s);
    return true;
  }

  function rateWord(id, rating, toggleOff = false, meta = {}) {
    const m = masteryMap(), s = srsMap(), now = meta.nowMs || Date.now();
    const mappedState = rating === 'easy' ? 'good' : rating;
    if (toggleOff && m[id] === mappedState) {
      delete m[id];
      delete s[id];
      ls.set(MASTERY_KEY, m);
      ls.set(SRS_KEY, s);
      return { state: '', rating: '', goalReached: false, intervalLabel: '', becameLeech: false, curedLeech: false };
    }
    let res = null;
    if (eng()?.srs?.evaluateRating) {
      try {
        res = eng().srs.evaluateRating(id, rating, s, m, Object.assign({ nowMs: now }, meta));
      } catch (_) { res = null; }
    }
    if (res && res.record) {
      s[id] = res.record;
      m[id] = res.masteryState || mappedState;
      ls.set(MASTERY_KEY, m);
      ls.set(SRS_KEY, s);
      markSeenWord(id);
      const goalReached = bumpActivity(id);
      return {
        state: m[id],
        rating,
        record: res.record,
        goalReached,
        intervalLabel: res.intervalLabel || nextIntervalLabel(id, rating),
        becameLeech: Boolean(res.becameLeech),
        curedLeech: Boolean(res.curedLeech),
        isEarlyReview: Boolean(res.isEarlyReview)
      };
    }
    const prev = srsRecordOf(id);
    let stage = 0;
    if (rating === 'again') {
      stage = 0;
      const lapses = (prev.lapses || 0) + 1;
      s[id] = Object.assign({}, prev, {
        stage: 0, reviewedAt: now, dueAt: now + SRS_INTERVALS[0],
        lapses, leech: lapses >= 4, pendingStep: 2,
        relearnFrom: Math.max(prev.stage || 0, prev.relearnFrom || 0)
      });
    } else if (rating === 'vague') {
      stage = prev.stage >= 3 ? Math.max(1, prev.stage - 1) : 1;
      s[id] = Object.assign({}, prev, {
        stage, reviewedAt: now, dueAt: now + SRS_INTERVALS[stage], pendingStep: 1
      });
    } else if (rating === 'easy') {
      stage = 7;
      s[id] = Object.assign({}, prev, {
        stage, reviewedAt: now, dueAt: now + SRS_INTERVALS[stage], ef: Math.max(prev.ef || 2.5, 2.8), reps: (prev.reps || 0) + 1, pendingStep: 0
      });
    } else {
      stage = computeGoodStage(id, now);
      s[id] = Object.assign({}, prev, {
        stage, reviewedAt: now, dueAt: now + SRS_INTERVALS[stage], reps: (prev.reps || 0) + 1, pendingStep: 0
      });
    }
    m[id] = mappedState;
    ls.set(MASTERY_KEY, m);
    ls.set(SRS_KEY, s);
    markSeenWord(id);
    const goalReached = bumpActivity(id);
    const lbl = SRS_LABELS[stage];
    return {
      state: mappedState,
      rating,
      record: s[id],
      goalReached,
      intervalLabel: lbl + (lbl === '明天' ? '' : '后'),
      becameLeech: Boolean(!prev.leech && s[id].leech),
      curedLeech: false,
      isEarlyReview: false
    };
  }

  function dueWords(rankOpts) {
    const m = masteryMap(), s = srsMap(), now = Date.now();
    if (eng()?.srs?.rankDueWords) {
      try { return eng().srs.rankDueWords(words, s, m, now, rankOpts); } catch (_) {}
    }
    return words.filter(w => {
      const rec = s[w.id], st = m[w.id];
      if (rec && (rec.dueAt <= now || (rec.pendingStep || 0) > 0)) return true;
      if ((st === 'again' || st === 'vague') && !rec) return true;
      return false;
    });
  }

  function leechWords() {
    const s = srsMap();
    if (eng()?.srs?.getLeechWords) {
      try { return eng().srs.getLeechWords(words, s); } catch (_) {}
    }
    return words
      .filter(w => { const r = s[w.id]; return r && (r.leech || (r.lapses || 0) >= 3); })
      .sort((a, b) => ((s[b.id]?.lapses || 0) - (s[a.id]?.lapses || 0)));
  }

  function forecastDays(days = 14) {
    const s = srsMap(), m = masteryMap(), now = Date.now();
    if (eng()?.srs?.buildForecast) {
      try { return eng().srs.buildForecast(words, s, m, days, now); } catch (_) {}
    }
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const baseMs = startOfToday.getTime();
    const buckets = Array.from({ length: days }, (_, i) => {
      const d = new Date(baseMs + i * DAY);
      const dateKey = d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
      const label = i === 0 ? '今日' : i === 1 ? '明日' : (d.getMonth() + 1) + '/' + d.getDate();
      return { offset: i, dateKey, label, isToday: i === 0, count: 0, overdueCount: 0 };
    });
    for (const w of words) {
      const rec = s[w.id], st = m[w.id];
      if (!rec && (st === 'again' || st === 'vague')) { buckets[0].count++; buckets[0].overdueCount++; continue; }
      if (!rec || !Number.isFinite(rec.dueAt)) continue;
      if (rec.dueAt <= now || (rec.pendingStep || 0) > 0) {
        buckets[0].count++;
        if (rec.dueAt <= now) buckets[0].overdueCount++;
      } else {
        const diffIdx = Math.floor((rec.dueAt - baseMs) / DAY);
        if (diffIdx >= 0 && diffIdx < days) buckets[diffIdx].count++;
      }
    }
    return buckets;
  }

  function memoryPyramid() {
    const s = srsMap(), m = masteryMap(), now = Date.now();
    if (eng()?.srs?.buildMemoryPyramid) {
      try { return eng().srs.buildMemoryPyramid(words, s, m, now); } catch (_) {}
    }
    let longTerm = 0, stable = 0, consolidating = 0, vague = 0, relearning = 0, fresh = 0;
    for (const w of words) {
      const st = m[w.id], rec = s[w.id];
      if (!st && !rec) { fresh++; continue; }
      const stage = rec?.stage ?? (st === 'good' ? 2 : st === 'vague' ? 1 : 0);
      if (st === 'again' || stage === 0) relearning++;
      else if (st === 'vague' || stage === 1) vague++;
      else if (stage >= 6) longTerm++;
      else if (stage >= 4) stable++;
      else consolidating++;
    }
    const learned = words.length - fresh;
    const retained = longTerm + stable + consolidating;
    const retentionPct = learned > 0 ? Math.round(retained / learned * 100) : 0;
    return { longTerm, stable, consolidating, vague, relearning, fresh, total: words.length, retentionPct };
  }

  function nextDueInfo() {
    const s = srsMap(), now = Date.now();
    let count = 0, soonestAt = Infinity;
    for (const w of words) {
      const rec = s[w.id];
      if (rec && rec.dueAt > now) {
        count++;
        if (rec.dueAt < soonestAt) soonestAt = rec.dueAt;
      }
    }
    return { count, soonestMs: count ? Math.max(0, soonestAt - now) : 0 };
  }

  function hardWords() {
    const m = masteryMap();
    return words.filter(w => m[w.id] === 'again' || m[w.id] === 'vague');
  }

  function masteredCountIn(chapterId) {
    const m = masteryMap();
    return (byChapter.get(chapterId) || []).reduce((acc, w) => acc + (m[w.id] === 'good' ? 1 : 0), 0);
  }
  function masteryStats() {
    const m = masteryMap();
    let good = 0, vague = 0, again = 0;
    for (const w of words) {
      const s = m[w.id];
      if (s === 'good') good++;
      else if (s === 'vague') vague++;
      else if (s === 'again') again++;
    }
    return { good, vague, again, fresh: Math.max(0, words.length - good - vague - again), total: words.length };
  }

  function bumpActivity(wordId) {
    const k = todayKey(0);
    if (wordId) {
      const seenMap = ls.get(ACT_WORDS_KEY, {}) || {};
      const todayArr = Array.isArray(seenMap[k]) ? seenMap[k] : [];
      if (todayArr.includes(wordId)) return false;
      todayArr.push(wordId);
      // Retain only recent 7 days to keep storage tiny
      const nextSeen = { [k]: todayArr };
      for (let d = 1; d < 7; d++) { const dk = todayKey(d); if (Array.isArray(seenMap[dk])) nextSeen[dk] = seenMap[dk]; }
      ls.set(ACT_WORDS_KEY, nextSeen);
    }
    const a = ls.get(ACT_KEY, {}) || {};
    const before = a[k] || 0;
    a[k] = before + 1;
    ls.set(ACT_KEY, a);
    return before < opts.dailyGoal && a[k] >= opts.dailyGoal;
  }

  function todayCount() { return (ls.get(ACT_KEY, {}) || {})[todayKey(0)] || 0; }

  function streakDays() {
    const a = ls.get(ACT_KEY, {}) || {};
    let streak = 0;
    let d = a[todayKey(0)] > 0 ? 0 : 1;
    while ((a[todayKey(d)] || 0) > 0) { streak++; d++; if (d > 3650) break; }
    return streak;
  }

  function countAllNotes() {
    let n = 0;
    for (const w of words) if (noteOf(w).trim()) n++;
    return n;
  }

  function customMeaningIds() {
    const set = new Set();
    try {
      const entries = meaningStore()?.exportData().entries || {};
      for (const [id, entry] of Object.entries(entries)) {
        // Only count actual user-edited meanings; untouched packaged defaults stay in the curated default layer
        if (window.CijianPackagedMeanings?.matches?.(id, entry)) continue;
        set.add(id);
      }
    } catch (_) {}
    return set;
  }
  function countCustomMeanings() { return customMeaningIds().size; }

  // ================= audio engine =================
  const audio = new Audio();
  audio.preload = 'auto';
  let playToken = 0, pendingDone = null, isPlaying = false, lastAudioError = '';
  const playListeners = new Set();
  let zhManifestPromise = null;
  function ensureZhManifest() {
    if (window.CijianChineseAudioManifest) return Promise.resolve(true);
    if (!zhManifestPromise) {
      zhManifestPromise = loadScriptOnce('./zh-audio-manifest.js?v=35', 'data-cijian-zh-manifest')
        .catch(() => loadScriptOnce('../v30/assets/chinese-audio-manifest.js?v=35', 'data-cijian-zh-manifest-legacy'))
        .then(() => { zhAudio.inst = null; zhAudio.hasManifest = false; return Boolean(window.CijianChineseAudioManifest); })
        .catch(() => false);
    }
    return zhManifestPromise;
  }
  const zhAudio = () => {
    if (!window.CijianChineseAudio) return null;
    if (zhAudio.inst && zhAudio.hasManifest) return zhAudio.inst;
    if (window.CijianChineseAudioManifest) {
      zhAudio.inst?.destroy?.();
      zhAudio.inst = window.CijianChineseAudio.create({ endpoint: '' });
      zhAudio.hasManifest = true;
      return zhAudio.inst;
    }
    return null;
  };

  function emitPlayState(on) {
    if (isPlaying === on) return;
    isPlaying = on;
    playListeners.forEach(fn => { try { fn(on); } catch (_) {} });
  }
  function onPlayState(fn) { playListeners.add(fn); return () => playListeners.delete(fn); }

  function stopAudio() {
    playToken++;
    audio.pause();
    audio.onended = audio.onerror = null;
    try { window.speechSynthesis?.cancel(); } catch (_) {}
    if (pendingDone) { const d = pendingDone; pendingDone = null; d(false); }
    emitPlayState(false);
  }
  function pauseAudio(ms, token) {
    return new Promise(resolve => {
      if (token !== playToken) return resolve(false);
      let timer;
      const done = ok => { clearTimeout(timer); if (pendingDone === done) pendingDone = null; resolve(ok); };
      pendingDone = done;
      timer = setTimeout(() => done(token === playToken), ms);
    });
  }
  function playUrl(url, token) {
    return new Promise(resolve => {
      if (!url || token !== playToken) return resolve(false);
      const done = ok => { if (pendingDone === done) pendingDone = null; audio.onended = audio.onerror = null; resolve(ok); };
      pendingDone = done;
      audio.onended = () => { lastAudioError = ''; done(true); };
      audio.onerror = () => { lastAudioError = 'MEDIA_ERROR'; done(false); };
      audio.muted = false;
      audio.volume = 1;
      audio.src = url;
      audio.playbackRate = opts.rate || 1;
      audio.play().catch(err => {
        lastAudioError = err?.name || 'PLAY_FAILED';
        done(false);
      });
    });
  }
  async function playEnglishSegment(w, token) {
    const candidates = [...new Set([
      zhAudio()?.englishUrl(w),
      mediaUrl(w.audioUrl),
      (!isFileProtocol && w?.id) ? '../audio/' + encodeURIComponent(w.id) + '.mp3' : ''
    ].filter(Boolean))];
    for (const url of candidates) {
      if (token !== playToken) return false;
      if (await playUrl(url, token)) return true;
      if (lastAudioError === 'NotAllowedError') return false;
    }
    return false;
  }
  function speakZhFallback(text, token) {
    return new Promise(resolve => {
      const clean = (text || '').trim();
      if (!clean || token !== playToken || typeof window.speechSynthesis === 'undefined' || typeof SpeechSynthesisUtterance === 'undefined') {
        return resolve(false);
      }
      let timer;
      const done = ok => { clearTimeout(timer); if (pendingDone === done) pendingDone = null; resolve(ok); };
      pendingDone = done;
      try {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(clean);
        u.lang = 'zh-CN';
        u.rate = Math.min(1.5, Math.max(0.75, opts.rate || 1));
        u.onend = () => done(true);
        u.onerror = () => done(false);
        const maxMs = Math.max(6000, Math.round(clean.length * 480 / u.rate));
        timer = setTimeout(() => {
          try { window.speechSynthesis?.cancel(); } catch (_) {}
          done(true);
        }, maxMs);
        window.speechSynthesis.speak(u);
      } catch (_) { done(false); }
    });
  }
  async function playZhSegment(w, zhP, token) {
    const zhUrl = await zhP;
    if (token !== playToken) return false;
    if (zhUrl && await playUrl(zhUrl, token)) return true;
    if (token !== playToken || lastAudioError === 'NotAllowedError') return false;
    // Smooth browser zh-CN TTS fallback for brand-new custom meanings not in bundled clips
    const ttsOk = await speakZhFallback(spokenMeaning(w), token);
    return token === playToken && ttsOk;
  }
  async function playWord(w, withZh = opts.zh) {
    stopAudio();
    lastAudioError = '';
    const token = playToken;
    emitPlayState(true);
    let ok = false;
    try {
      if (withZh) {
        await ensureZhManifest();
        if (token !== playToken) return false;
      } else if (!window.CijianChineseAudioManifest) {
        ensureZhManifest();
      }
      const zhP = withZh ? zhAudio()?.prepare(w, spokenMeaning(w)).catch(() => null) : null;
      if (opts.zhFirst && zhP) {
        const zhOk = await playZhSegment(w, zhP, token);
        if (token !== playToken) return false;
        if (zhOk && !(await pauseAudio(200, token))) return false;
        const enOk = await playEnglishSegment(w, token);
        ok = token === playToken && (zhOk || enOk);
      } else {
        const enOk = await playEnglishSegment(w, token);
        if (token !== playToken) return false;
        let zhOk = false;
        if (zhP && lastAudioError !== 'NotAllowedError') {
          if (enOk && !(await pauseAudio(200, token))) return false;
          zhOk = await playZhSegment(w, zhP, token);
        }
        ok = token === playToken && (enOk || zhOk);
      }
    } finally {
      if (token === playToken) emitPlayState(false);
    }
    return ok;
  }

  // ================= backup & exports =================
  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportAllBackup() {
    const notes = {};
    for (const w of words) { const n = noteOf(w).trim(); if (n) notes[w.id] = n; }
    let simpleMeanings = null;
    try { simpleMeanings = meaningStore()?.exportData() || null; } catch (_) {}
    if (!seenCache) initSeenCache();
    const seen = {};
    for (const [ch, set] of seenCache.entries()) if (set.size) seen[ch] = [...set];
    let theme = '';
    try { theme = localStorage.getItem(THEME_KEY) || ''; } catch (_) {}
    const payload = {
      format: 'cijian-unified-backup', version: 3, exportedAt: new Date().toISOString(),
      favorites: [...favSet()],
      notes,
      clearedNotes: [...clearedNotesSet()],
      resetSenses: [...resetSensesSet()],
      simpleMeanings,
      mastery: masteryMap(),
      srs: srsMap(),
      seen,
      pos: ls.get(POS_KEY, null),
      theme,
      activity: ls.get(ACT_KEY, {}),
      actWords: ls.get(ACT_WORDS_KEY, {}),
      opts
    };
    downloadFile('cijian-backup-' + todayKey(0) + '.json', JSON.stringify(payload, null, 2), 'application/json');
  }

  async function parseBackupFile(file) {
    const data = JSON.parse(await file.text());
    if (!data || typeof data !== 'object') throw new Error('无效的 JSON 备份文件');
    let customCount = 0;
    if (data.simpleMeanings?.entries && typeof data.simpleMeanings.entries === 'object') {
      for (const [id, entry] of Object.entries(data.simpleMeanings.entries)) {
        if (!window.CijianPackagedMeanings?.matches?.(id, entry)) customCount++;
      }
    }
    const summary = {
      notes: data.notes && typeof data.notes === 'object' ? Object.values(data.notes).filter(t => typeof t === 'string' && t.trim()).length : 0,
      meanings: customCount,
      favorites: Array.isArray(data.favorites) ? data.favorites.filter(x => typeof x === 'string').length : 0,
      mastery: data.mastery && typeof data.mastery === 'object' ? Object.keys(data.mastery).length : 0,
      exportedAt: typeof data.exportedAt === 'string' ? data.exportedAt.slice(0, 10) : ''
    };
    return { data, summary };
  }

  async function applyBackupData(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('无效的 JSON 文件');
    if (Array.isArray(data.favorites)) {
      ls.set(FAV_KEY, [...new Set([...favSet(), ...data.favorites.filter(x => typeof x === 'string' && byId.has(x))])]);
    }
    if (Array.isArray(data.clearedNotes)) {
      const cleared = clearedNotesSet();
      const clearIds = data.clearedNotes.filter(id => typeof id === 'string');
      clearIds.forEach(id => cleared.add(id));
      saveClearedNotes(cleared);
      for (const id of clearIds) {
        try { localStorage.setItem(LEGACY_NOTE(id), ''); } catch (_) {}
        if (notesStore()?.save) {
          try { await notesStore().save(id, ''); } catch (_) {}
        }
      }
    }
    if (Array.isArray(data.resetSenses)) {
      const rs = resetSensesSet();
      const resetIds = data.resetSenses.filter(id => typeof id === 'string');
      resetIds.forEach(id => rs.add(id));
      saveResetSenses(rs);
      for (const id of resetIds) {
        try { localStorage.removeItem(LEGACY_SENSES(id)); } catch (_) {}
        const w = byId.get(id);
        if (w && meaningStore()?.reset) {
          try { await meaningStore().reset(w); } catch (_) {}
        }
      }
    }
    if (data.notes && typeof data.notes === 'object') {
      const cleared = clearedNotesSet();
      const batch = [];
      for (const [id, text] of Object.entries(data.notes)) {
        const w = byId.get(id);
        if (!w || typeof text !== 'string' || !text.trim()) continue;
        const clean = text.replace(/\r\n?/g, '\n');
        cleared.delete(id);
        try { localStorage.setItem(LEGACY_NOTE(id), clean); } catch (_) {}
        batch.push({ id, text: clean });
      }
      saveClearedNotes(cleared);
      if (batch.length) {
        if (notesStore()?.saveBatch) await notesStore().saveBatch(batch);
        else for (const it of batch) await notesStore()?.save?.(it.id, it.text);
      }
    }
    if (data.simpleMeanings?.entries && typeof data.simpleMeanings.entries === 'object') {
      const rs = resetSensesSet();
      const batch = [];
      for (const [id, entry] of Object.entries(data.simpleMeanings.entries)) {
        const w = byId.get(id);
        if (!w) continue;
        if (window.CijianPackagedMeanings?.matches?.(id, entry)) continue;
        if (Array.isArray(entry?.groups) && entry.groups.length) {
          const clean = entry.groups.map(g => ({ pos: (g?.pos || '').trim(), text: (g?.text || '').trim() })).filter(g => g.text);
          if (!clean.length) continue;
          rs.delete(id);
          try { localStorage.setItem(LEGACY_SENSES(id), JSON.stringify(clean.map(g => ({ pos: g.pos, meaning: g.text })))); } catch (_) {}
          batch.push({ word: w, groups: clean, updatedAt: entry.updatedAt });
        } else if (typeof entry?.text === 'string' && entry.text.trim()) {
          rs.delete(id);
          try { localStorage.setItem(LEGACY_SENSES(id), JSON.stringify([{ pos: '', meaning: entry.text.trim() }])); } catch (_) {}
          batch.push({ word: w, text: entry.text.trim(), updatedAt: entry.updatedAt });
        }
      }
      saveResetSenses(rs);
      if (batch.length) {
        if (meaningStore()?.saveBatch) await meaningStore().saveBatch(batch);
        else for (const it of batch) await saveMeanings(it.word, it.groups || [{ pos: '', text: it.text }]);
      }
    }
    searchCache = new Map();
    const inM = (data.mastery && typeof data.mastery === 'object' && !Array.isArray(data.mastery)) ? data.mastery : null;
    const inS = (data.srs && typeof data.srs === 'object' && !Array.isArray(data.srs)) ? data.srs : null;
    if (inM || inS) {
      if (eng()?.srs?.mergeBackupRecords) {
        try {
          const merged = eng().srs.mergeBackupRecords(srsMap(), masteryMap(), inS || {}, inM || {});
          if (merged?.mastery && merged?.srs) {
            const cleanM = {}, cleanS = {};
            for (const [id, st] of Object.entries(merged.mastery)) if (byId.has(id) && (st === 'again' || st === 'vague' || st === 'good')) cleanM[id] = st;
            for (const [id, rec] of Object.entries(merged.srs)) if (byId.has(id) && rec && typeof rec === 'object') cleanS[id] = rec;
            ls.set(MASTERY_KEY, cleanM);
            ls.set(SRS_KEY, cleanS);
          }
        } catch (_) {}
      } else {
        const curM = masteryMap(), curS = srsMap();
        if (inS) {
          for (const [id, rec] of Object.entries(inS)) {
            if (!byId.has(id) || !rec || typeof rec !== 'object' || Array.isArray(rec)) continue;
            const localRec = curS[id];
            const inAt = Number.isFinite(rec.reviewedAt) ? rec.reviewedAt : 0;
            const locAt = Number.isFinite(localRec?.reviewedAt) ? localRec.reviewedAt : 0;
            if (localRec && locAt > inAt) continue;
            const stage = Number.isFinite(rec.stage) ? Math.max(0, Math.min(SRS_INTERVALS.length - 1, Math.floor(rec.stage))) : 0;
            const reviewedAt = inAt > 0 ? Math.floor(inAt) : Date.now();
            const dueAt = Number.isFinite(rec.dueAt) && rec.dueAt > 0 ? Math.floor(rec.dueAt) : reviewedAt + SRS_INTERVALS[stage];
            const lapses = Number.isFinite(rec.lapses) && rec.lapses >= 0 ? Math.floor(rec.lapses) : 0;
            curS[id] = Object.assign({}, rec, { stage, reviewedAt, dueAt, lapses });
            if (inM && (inM[id] === 'again' || inM[id] === 'vague' || inM[id] === 'good')) curM[id] = inM[id];
          }
        }
        if (inM) {
          for (const [id, st] of Object.entries(inM)) {
            if (!byId.has(id) || !(st === 'again' || st === 'vague' || st === 'good')) continue;
            if (!curM[id] || (!inS?.[id] && !curS[id])) curM[id] = st;
          }
        }
        ls.set(MASTERY_KEY, curM);
        ls.set(SRS_KEY, curS);
      }
    }
    if (!seenCache) initSeenCache();
    let seenChanged = false;
    if (data.seen && typeof data.seen === 'object' && !Array.isArray(data.seen)) {
      for (const [ch, ids] of Object.entries(data.seen)) {
        if (!byChapter.has(ch) || !Array.isArray(ids)) continue;
        let set = seenCache.get(ch);
        if (!set) { set = new Set(); seenCache.set(ch, set); }
        for (const id of ids) {
          if (byId.has(id) && !set.has(id)) { set.add(id); seenChanged = true; }
        }
      }
    }
    if (data.progress && typeof data.progress === 'object' && !Array.isArray(data.progress)) {
      for (const [ch, idx] of Object.entries(data.progress)) {
        const list = byChapter.get(ch);
        if (!list || typeof idx !== 'number' || !Number.isFinite(idx) || idx < 0) continue;
        let set = seenCache.get(ch);
        if (!set) { set = new Set(); seenCache.set(ch, set); }
        const cap = Math.min(Math.floor(idx) + 1, list.length);
        for (let i = 0; i < cap; i++) {
          if (!set.has(list[i].id)) { set.add(list[i].id); seenChanged = true; }
        }
      }
    }
    if (seenChanged) saveSeenCache();
    if (data.pos && typeof data.pos === 'object' && !Array.isArray(data.pos) && data.pos.chapter && byChapter.has(data.pos.chapter)) {
      const cleanPos = { chapter: data.pos.chapter };
      if (typeof data.pos.id === 'string' && byId.has(data.pos.id)) cleanPos.id = data.pos.id;
      ls.set(POS_KEY, cleanPos);
    }
    if (data.theme === 'dark' || data.theme === 'light') {
      try { localStorage.setItem(THEME_KEY, data.theme); } catch (_) {}
      document.documentElement.dataset.theme = data.theme;
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', data.theme === 'dark' ? '#0e0e0d' : '#f7f6f2');
    }
    if (data.activity && typeof data.activity === 'object' && !Array.isArray(data.activity)) {
      const a = ls.get(ACT_KEY, {}) || {};
      for (const [day, cnt] of Object.entries(data.activity)) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(day) && typeof cnt === 'number' && Number.isFinite(cnt) && cnt >= 0) {
          a[day] = Math.max(a[day] || 0, Math.floor(cnt));
        }
      }
      ls.set(ACT_KEY, a);
    }
    if (data.actWords && typeof data.actWords === 'object' && !Array.isArray(data.actWords)) {
      const curAw = ls.get(ACT_WORDS_KEY, {}) || {};
      const nextAw = {};
      for (let d = 0; d < 7; d++) {
        const dk = todayKey(d);
        const merged = new Set([
          ...(Array.isArray(curAw[dk]) ? curAw[dk] : []),
          ...(Array.isArray(data.actWords[dk]) ? data.actWords[dk] : [])
        ].filter(id => typeof id === 'string' && byId.has(id)));
        if (merged.size) nextAw[dk] = [...merged];
      }
      ls.set(ACT_WORDS_KEY, nextAw);
    }
    if (data.opts && typeof data.opts === 'object' && !Array.isArray(data.opts)) {
      const o = data.opts;
      const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
      for (const k of ['zh', 'zhFirst', 'rail', 'thumbs', 'hideWord', 'hideMeaning', 'sidebar', 'sfx']) {
        if (typeof o[k] === 'boolean') opts[k] = o[k];
      }
      if (typeof o.dailyGoal === 'number' && Number.isFinite(o.dailyGoal) && o.dailyGoal >= 1) {
        opts.dailyGoal = Math.round(clamp(o.dailyGoal, 5, 500));
      }
      if (typeof o.rate === 'number' && Number.isFinite(o.rate) && o.rate > 0) {
        opts.rate = +clamp(o.rate, 0.5, 2).toFixed(2);
      }
      if (typeof o.repeats === 'number' && Number.isFinite(o.repeats) && o.repeats >= 1) {
        opts.repeats = Math.round(clamp(o.repeats, 1, 5));
      }
      if (typeof o.gap === 'number' && Number.isFinite(o.gap) && o.gap >= 0) {
        opts.gap = +clamp(o.gap, 0, 10).toFixed(2);
      }
      if (typeof o.sfxVolume === 'number' && Number.isFinite(o.sfxVolume) && o.sfxVolume >= 0) {
        opts.sfxVolume = +clamp(o.sfxVolume, 0, 1).toFixed(2);
      }
      if (o.autoSpeak === 'off' || o.autoSpeak === 'en' || o.autoSpeak === 'both') {
        opts.autoSpeak = o.autoSpeak;
      }
      if (o.typingStyle === 'guided' || o.typingStyle === 'exam') {
        opts.typingStyle = o.typingStyle;
      }
      if (o.clozeStyle === 'choice' || o.clozeStyle === 'fill') {
        opts.clozeStyle = o.clozeStyle;
      }
      if ([0, 15, 20, 30].includes(o.sprintSize)) {
        opts.sprintSize = o.sprintSize;
      }
      if (typeof o.sfxStyle === 'string' && SFX_STYLES.some(s => s.id === o.sfxStyle)) {
        opts.sfxStyle = o.sfxStyle;
      }
      saveOpts();
    }
  }

  function pickExportWords(scope = 'default') {
    const m = masteryMap(), s = srsMap(), favs = favSet();
    if (scope === 'all') return [...words];
    if (scope === 'due') { const d = new Set(dueWords().map(w => w.id)); return words.filter(w => d.has(w.id)); }
    if (scope === 'hard') return words.filter(w => m[w.id] === 'again' || m[w.id] === 'vague');
    if (scope === 'leech') { const l = new Set(leechWords().map(w => w.id)); return words.filter(w => l.has(w.id)); }
    if (scope === 'fav') return words.filter(w => favs.has(w.id));
    if (scope === 'note') return words.filter(w => noteOf(w).trim());
    if (scope === 'custom') { const cs = customMeaningIds(); return words.filter(w => cs.has(w.id)); }
    return words.filter(w => noteOf(w).trim() || m[w.id] === 'again' || m[w.id] === 'vague' || s[w.id]?.leech || favs.has(w.id));
  }

  function exportScopedMarkdown(scope = 'default') {
    const m = masteryMap(), s = srsMap(), favs = favSet();
    const allowSet = new Set(pickExportWords(scope).map(w => w.id));
    if (!allowSet.size) return 0;
    const scopeTitles = { all: '全书词汇精要', due: '今日到期复习清单', hard: '生词本', leech: '顽固高频错词本', fav: '收藏词汇', note: '个人笔记汇编', custom: '自编释义词汇', default: '个人笔记与生词本' };
    let total = 0;
    const lines = [`# 词间 · ${scopeTitles[scope] || scopeTitles.default}`, '', `导出日期：${todayKey(0)}`, ''];
    for (const c of chapters) {
      const picked = byChapter.get(c.id).filter(w => allowSet.has(w.id));
      if (!picked.length) continue;
      total += picked.length;
      lines.push(`## ${pad2(chapterNo.get(c.id))} ${c.name}（${picked.length} 词）`, '');
      for (const w of picked) {
        const tags = [];
        if (s[w.id]?.leech || (s[w.id]?.lapses || 0) >= 4) tags.push('顽固×' + (s[w.id]?.lapses || 4));
        else if (m[w.id] === 'again') tags.push('不认识');
        else if (m[w.id] === 'vague') tags.push('模糊');
        if (favs.has(w.id)) tags.push('★');
        const alts = altSpellingsOf(w);
        const cols = collocationsOf(w);
        const ex = examplesOf(w)[0];
        lines.push(`- **${w.word}**${alts.length ? ' *(美/异: ' + alts.join(', ') + ')*' : ''} ${w.ipa || ''} — ${plainMeaning(w)}${tags.length ? ' `[' + tags.join(' · ') + ']`' : ''}`);
        if (cols.length) lines.push(`  - 搭配：${cols.slice(0, 3).map(col => `*${col.en}*` + (col.zh ? ' ' + col.zh : '')).join('；')}`);
        if (ex) lines.push(`  - 例句：${ex.en}${ex.zh ? '（' + ex.zh + '）' : ''}`);
        const n = noteOf(w).trim();
        if (n) lines.push(`  - 笔记：${n.replace(/\n+/g, ' / ')}`);
      }
      lines.push('');
    }
    if (!total) return 0;
    const suffix = scope && scope !== 'default' ? '-' + scope : '';
    downloadFile('cijian-notes' + suffix + '-' + todayKey(0) + '.md', lines.join('\n'), 'text/markdown;charset=utf-8');
    return total;
  }
  function exportNotesMarkdown() { return exportScopedMarkdown('default'); }

  function exportScopedAnkiCsv(scope = 'default') {
    const picked = pickExportWords(scope);
    if (!picked.length) return 0;
    const esc = s => '"' + String(s || '').replace(/"/g, '""') + '"';
    const rows = [
      '#separator:comma',
      '#html:false',
      '#columns:Word,AltSpelling,IPA,Meaning,Definition,Collocation,ExampleEn,ExampleZh,Note,Chapter'
    ];
    for (const w of picked) {
      const cols = collocationsOf(w);
      const ex = examplesOf(w)[0];
      rows.push([
        w.word,
        altSpellingsOf(w).join(' / '),
        w.ipa || '',
        plainMeaning(w),
        definitionEn(w),
        cols.slice(0, 3).map(col => col.en + (col.zh ? ' — ' + col.zh : '')).join(' ; '),
        ex?.en || '',
        ex?.zh || '',
        noteOf(w).trim().replace(/\n+/g, ' ; '),
        chapterName.get(w.chapter)
      ].map(esc).join(','));
    }
    const suffix = scope && scope !== 'default' ? '-' + scope : '';
    downloadFile('cijian-anki' + suffix + '-' + todayKey(0) + '.csv', '\uFEFF' + rows.join('\n'), 'text/csv;charset=utf-8');
    return picked.length;
  }
  function exportAnkiCsv() { return exportScopedAnkiCsv('default'); }

  // ================= hybrid Web Audio SFX engine (MIT real multi-sample WAV sprites + Pentatonic + Minimal) =================
  const SFX_STYLES = [
    { id: 'topre', name: '静电容', desc: 'Topre 实录多采样' },
    { id: 'cherry', name: '机械茶轴', desc: 'Cherry MX 实录多采样' },
    { id: 'pentatonic', name: '五声音阶', desc: 'Monkeytype 音阶漫步' },
    { id: 'minimal', name: '极简触感', desc: '纯净微音合成' }
  ];
  const PENTA_NOTES = [
    [261.63, 293.66, 329.63, 392.00, 440.00], // Octave 4: C D E G A
    [523.25, 587.33, 659.25, 783.99, 880.00], // Octave 5
    [1046.50, 1174.66, 1318.51, 1567.98, 1760.00] // Octave 6
  ];
  const pentaState = { oct: 0, dir: 1, last: -1 };

  let sfxCtx = null, sfxOut = null, sfxMaster = null, sfxNoiseBuf = null;
  let sfxManifest = null, sfxManifestPromise = null, sfxBundlePromise = null;
  const sfxRawCache = new Map();
  const sfxRawPending = new Map();
  const sfxBufCache = new Map();
  const sfxBufPending = new Map();
  let lastKeySampleIdx = -1, lastKeyAt = 0;

  function base64ToArrayBuffer(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }

  function loadSfxBundle() {
    if (window.CIJIAN_SFX_BUNDLE) return Promise.resolve(window.CIJIAN_SFX_BUNDLE);
    if (!sfxBundlePromise) {
      sfxBundlePromise = loadScriptOnce('./sounds/sfx-bundle.js?v=35', 'data-cijian-sfx-bundle')
        .then(() => window.CIJIAN_SFX_BUNDLE || null)
        .catch(() => null);
    }
    return sfxBundlePromise;
  }

  function fetchSfxManifest() {
    if (sfxManifest) return Promise.resolve(sfxManifest);
    if (window.CIJIAN_SFX_BUNDLE?.manifest) {
      sfxManifest = window.CIJIAN_SFX_BUNDLE.manifest;
      return Promise.resolve(sfxManifest);
    }
    if (!sfxManifestPromise) {
      if (isFileProtocol) {
        sfxManifestPromise = loadSfxBundle()
          .then(b => { sfxManifest = b?.manifest || null; return sfxManifest; });
      } else {
        sfxManifestPromise = fetch('./sounds/manifest.json')
          .then(r => r.ok ? r.json() : null)
          .catch(() => loadSfxBundle().then(b => b?.manifest || null))
          .then(m => { sfxManifest = m; return m; });
      }
    }
    return sfxManifestPromise;
  }
  function fetchRawAudio(relUrl) {
    if (sfxRawCache.has(relUrl)) return Promise.resolve(sfxRawCache.get(relUrl));
    const inlineB64 = window.CIJIAN_SFX_BUNDLE?.files?.[relUrl];
    if (inlineB64) {
      try {
        const buf = base64ToArrayBuffer(inlineB64);
        sfxRawCache.set(relUrl, buf);
        return Promise.resolve(buf);
      } catch (_) {}
    }
    if (!sfxRawPending.has(relUrl)) {
      const p = (isFileProtocol
        ? loadSfxBundle().then(b => {
            const b64 = b?.files?.[relUrl];
            return b64 ? base64ToArrayBuffer(b64) : null;
          })
        : fetch('./' + relUrl)
            .then(r => r.ok ? r.arrayBuffer() : null)
            .catch(() => loadSfxBundle().then(b => {
              const b64 = b?.files?.[relUrl];
              return b64 ? base64ToArrayBuffer(b64) : null;
            })))
        .then(buf => { if (buf) sfxRawCache.set(relUrl, buf); sfxRawPending.delete(relUrl); return buf; })
        .catch(() => { sfxRawPending.delete(relUrl); return null; });
      sfxRawPending.set(relUrl, p);
    }
    return sfxRawPending.get(relUrl);
  }
  function decodeSprite(relUrl) {
    if (!sfxCtx) return Promise.resolve(null);
    if (sfxBufCache.has(relUrl)) return Promise.resolve(sfxBufCache.get(relUrl));
    if (!sfxBufPending.has(relUrl)) {
      const p = fetchRawAudio(relUrl)
        .then(raw => raw ? sfxCtx.decodeAudioData(raw.slice(0)) : null)
        .then(decoded => { if (decoded) sfxBufCache.set(relUrl, decoded); sfxBufPending.delete(relUrl); return decoded; })
        .catch(() => { sfxBufPending.delete(relUrl); return null; });
      sfxBufPending.set(relUrl, p);
    }
    return sfxBufPending.get(relUrl);
  }
  function preloadSfx(style = opts.sfxStyle) {
    return fetchSfxManifest().then(m => {
      if (!m) return;
      const tasks = [];
      if (m.ui?.file) tasks.push(sfxCtx ? decodeSprite(m.ui.file) : fetchRawAudio(m.ui.file));
      const pack = m.packs?.[style];
      if (pack?.file) tasks.push(sfxCtx ? decodeSprite(pack.file) : fetchRawAudio(pack.file));
      return Promise.all(tasks);
    }).catch(() => {});
  }

  function syncMasterVol() {
    if (!sfxMaster || !sfxCtx) return;
    const v = typeof opts.sfxVolume === 'number' ? Math.max(0.05, Math.min(1.2, opts.sfxVolume)) : 0.75;
    sfxMaster.gain.setTargetAtTime(0.88 * v, sfxCtx.currentTime, 0.015);
  }
  function ensureSfx() {
    if (!sfxCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      sfxCtx = new AC();
      const comp = sfxCtx.createDynamicsCompressor();
      comp.threshold.value = -12; comp.knee.value = 18; comp.ratio.value = 4;
      comp.attack.value = 0.002; comp.release.value = 0.06;
      sfxMaster = sfxCtx.createGain();
      const v = typeof opts.sfxVolume === 'number' ? Math.max(0.05, Math.min(1.2, opts.sfxVolume)) : 0.75;
      sfxMaster.gain.value = 0.88 * v;
      comp.connect(sfxMaster); sfxMaster.connect(sfxCtx.destination);
      sfxOut = comp;
      const len = Math.floor(sfxCtx.sampleRate * 0.045);
      sfxNoiseBuf = sfxCtx.createBuffer(1, len, sfxCtx.sampleRate);
      const data = sfxNoiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      preloadSfx(opts.sfxStyle);
    } else {
      syncMasterVol();
    }
    if (sfxCtx.state === 'suspended') sfxCtx.resume().catch(() => {});
    return sfxCtx;
  }

  function playSprite(ctx, buf, slice, t, gain = 0.65, rate = 1.0) {
    if (!buf || !slice) return false;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.setValueAtTime(rate, t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    src.connect(g); g.connect(sfxOut);
    src.start(t, slice[0], slice[1]);
    src.onended = () => { try { src.disconnect(); g.disconnect(); } catch (_) {} };
    return true;
  }
  function sfxNoise(ctx, t, dur, freq, q, gain) {
    const src = ctx.createBufferSource();
    src.buffer = sfxNoiseBuf;
    const flt = ctx.createBiquadFilter();
    flt.type = 'bandpass'; flt.frequency.setValueAtTime(freq, t); flt.Q.setValueAtTime(q, t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.0015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(flt); flt.connect(g); g.connect(sfxOut);
    src.start(t); src.stop(t + dur + 0.004);
  }
  function sfxTone(ctx, t, dur, f0, f1, gain, type = 'sine', lpFreq = 0) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) osc.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    if (lpFreq > 0) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.setValueAtTime(lpFreq, t);
      osc.connect(lp); lp.connect(g);
    } else {
      osc.connect(g);
    }
    g.connect(sfxOut);
    osc.start(t); osc.stop(t + dur + 0.008);
  }

  function playPentaStep(ctx, t, gain = 0.14) {
    if (Math.random() < 0.42) pentaState.oct += pentaState.dir;
    if (pentaState.oct >= PENTA_NOTES.length - 1) { pentaState.oct = PENTA_NOTES.length - 1; pentaState.dir = -1; }
    if (pentaState.oct <= 0) { pentaState.oct = 0; pentaState.dir = 1; }
    const row = PENTA_NOTES[pentaState.oct];
    let ni = Math.floor(Math.random() * row.length);
    if (ni === pentaState.last) ni = (ni + 1 + Math.floor(Math.random() * (row.length - 1))) % row.length;
    pentaState.last = ni;
    const f = row[ni];
    sfxTone(ctx, t, 0.24, f, f, gain, 'sine');
    sfxTone(ctx, t, 0.12, f * 2, f * 2, gain * 0.16, 'sine');
  }

  function pickRealKeySlice(pack) {
    const keys = pack?.keys;
    if (!Array.isArray(keys) || !keys.length) return null;
    let idx = Math.floor(Math.random() * keys.length);
    if (keys.length > 1 && idx === lastKeySampleIdx) {
      idx = (idx + 1 + Math.floor(Math.random() * (keys.length - 1))) % keys.length;
    }
    lastKeySampleIdx = idx;
    return keys[idx];
  }

  function sfx(kind = 'tap', force = false, styleOverride = null) {
    if (!force && opts.sfx === false) return;
    try {
      const ctx = ensureSfx();
      if (!ctx) return;
      const fire = () => {
        const style = styleOverride || opts.sfxStyle || 'topre';
        const t = ctx.currentTime + 0.001;
        const uiBuf = sfxManifest?.ui?.file ? sfxBufCache.get(sfxManifest.ui.file) : null;
        const uiSp = sfxManifest?.ui?.sprites;
        const pack = sfxManifest?.packs?.[style];
        const packBuf = pack?.file ? sfxBufCache.get(pack.file) : null;
        if (pack?.file && !packBuf) decodeSprite(pack.file);
        if (sfxManifest?.ui?.file && !uiBuf) decodeSprite(sfxManifest.ui.file);

        switch (kind) {
          case 'tap':
            if (style !== 'minimal' && uiBuf && uiSp?.woodDown) {
              playSprite(ctx, uiBuf, uiSp.woodDown, t, 0.42, 0.98 + Math.random() * 0.05);
            } else {
              sfxNoise(ctx, t, 0.011, 2400, 1.9, 0.11);
              sfxTone(ctx, t, 0.022, 290, 145, 0.12, 'sine');
            }
            break;
          case 'toggleOn':
            if (style !== 'minimal' && uiBuf && uiSp?.woodDown) {
              playSprite(ctx, uiBuf, uiSp.woodDown, t, 0.38, 1.14);
            } else {
              sfxNoise(ctx, t, 0.009, 2600, 2.0, 0.09);
              sfxTone(ctx, t, 0.036, 350, 540, 0.11, 'sine');
            }
            break;
          case 'toggleOff':
            if (style !== 'minimal' && uiBuf && uiSp?.woodUp) {
              playSprite(ctx, uiBuf, uiSp.woodUp, t, 0.36, 0.92);
            } else {
              sfxNoise(ctx, t, 0.009, 1850, 1.6, 0.08);
              sfxTone(ctx, t, 0.036, 470, 290, 0.105, 'sine');
            }
            break;
          case 'flip':
            if (style !== 'minimal' && uiBuf && uiSp?.woodUp) {
              playSprite(ctx, uiBuf, uiSp.woodUp, t, 0.34, 1.03);
              sfxNoise(ctx, t, 0.022, 1600, 1.1, 0.045);
            } else {
              sfxNoise(ctx, t, 0.024, 1550, 1.1, 0.07);
              sfxTone(ctx, t, 0.028, 220, 138, 0.105, 'triangle', 920);
            }
            break;
          case 'key': {
            const nowMs = performance.now();
            if (!force && nowMs - lastKeyAt < 22) return;
            lastKeyAt = nowMs;
            if (style === 'pentatonic') {
              playPentaStep(ctx, t, 0.17);
            } else if (packBuf && pack) {
              const sl = pickRealKeySlice(pack);
              const rate = 0.985 + Math.random() * 0.03;
              playSprite(ctx, packBuf, sl, t, style === 'cherry' ? 0.64 : 0.72, rate);
            } else {
              const j = 0.96 + Math.random() * 0.08;
              sfxNoise(ctx, t, 0.008, 3200 * j, 1.8, 0.15);
              sfxTone(ctx, t, 0.028, 175 * j, 74 * j, 0.19, 'triangle', 760);
            }
            break;
          }
          case 'back':
            if (style === 'pentatonic') {
              sfxTone(ctx, t, 0.09, 329.63, 261.63, 0.10, 'sine');
            } else if (packBuf && pack?.back) {
              playSprite(ctx, packBuf, pack.back, t, style === 'cherry' ? 0.58 : 0.66, 0.97);
            } else {
              sfxNoise(ctx, t, 0.009, 1900, 1.5, 0.10);
              sfxTone(ctx, t, 0.026, 145, 82, 0.13, 'sine');
            }
            break;
          case 'again':
            sfxTone(ctx, t, 0.095, 246.94, 196.0, 0.13, 'triangle', 820);
            break;
          case 'vague':
            sfxTone(ctx, t, 0.115, 392.0, 392.0, 0.12, 'sine');
            sfxTone(ctx, t, 0.075, 784.0, 784.0, 0.032, 'sine');
            break;
          case 'good':
            sfxTone(ctx, t, 0.15, 523.25, 523.25, 0.13, 'sine');
            sfxTone(ctx, t + 0.055, 0.19, 659.25, 659.25, 0.13, 'sine');
            sfxTone(ctx, t + 0.055, 0.12, 1318.5, 1318.5, 0.028, 'sine');
            break;
          case 'error':
            sfxTone(ctx, t, 0.055, 155, 110, 0.16, 'triangle', 420);
            sfxTone(ctx, t + 0.06, 0.075, 130, 88, 0.15, 'triangle', 380);
            break;
          case 'star':
            if (style !== 'minimal' && uiBuf && uiSp?.ping) {
              playSprite(ctx, uiBuf, uiSp.ping, t, 0.30, 1.08);
            }
            sfxTone(ctx, t, 0.095, 659.25, 659.25, 0.10, 'sine');
            sfxTone(ctx, t + 0.045, 0.14, 987.77, 987.77, 0.10, 'sine');
            break;
          case 'unstar':
            sfxTone(ctx, t, 0.065, 523.25, 392.0, 0.09, 'sine');
            break;
          case 'celebrate':
            [523.25, 659.25, 783.99, 1174.66].forEach((f, idx) => {
              sfxTone(ctx, t + idx * 0.06, 0.34, f, f, idx === 3 ? 0.10 : 0.115, 'sine');
            });
            break;
        }
      };
      if (ctx.state === 'suspended') {
        ctx.resume().then(fire).catch(() => {});
      } else {
        fire();
      }
    } catch (_) {}
  }

  // Warm & unlock Web Audio on first pointer/key interaction so even the very first click uses decoded real samples
  const unlockSfxOnce = () => { try { ensureSfx(); } catch (_) {} };
  window.addEventListener('pointerdown', unlockSfxOnce, { once: true, passive: true, capture: true });
  window.addEventListener('keydown', unlockSfxOnce, { once: true, passive: true, capture: true });

  async function previewSfx(style = opts.sfxStyle) {
    try {
      const ctx = ensureSfx();
      if (!ctx) return;
      await preloadSfx(style);
      const t = ctx.currentTime + 0.005;
      if (style === 'pentatonic') {
        [523.25, 587.33, 659.25].forEach((f, idx) => {
          sfxTone(ctx, t + idx * 0.08, 0.24, f, f, 0.13, 'sine');
          sfxTone(ctx, t + idx * 0.08, 0.11, f * 2, f * 2, 0.022, 'sine');
        });
      } else if (style === 'minimal') {
        sfx('tap', true, 'minimal');
        setTimeout(() => sfx('key', true, 'minimal'), 95);
      } else {
        sfx('key', true, style);
        setTimeout(() => sfx('key', true, style), 105);
      }
    } catch (_) {}
  }

  const storeApi = Object.freeze({
    POS_KEY, ACT_KEY, SRS_KEY, MASTERY_KEY, SFX_STYLES,
    ls, opts, saveOpts, loadData, pad2, todayKey,
    get chapters() { return chapters; },
    get words() { return words; },
    byChapter, byId, chapterName, chapterNo, chapterEn,
    splitGlosses, meaningGroups, extraSenses, collocationsOf, examplesOf, altSpellingsOf, relationsOf,
    noteOf, saveNote, saveMeanings, resetMeanings,
    spokenMeaning, plainMeaning, plainExtras, definitionEn, mediaUrl, haystack,
    favSet, toggleFav, progress, markSeenWord, seenCount,
    masteryMap, srsMap, srsRecordOf, rateWord, clearWordRating, nextIntervalLabel,
    dueWords, nextDueInfo, hardWords, leechWords, forecastDays, memoryPyramid, masteredCountIn, masteryStats,
    bumpActivity, todayCount, streakDays, countAllNotes, countCustomMeanings, customMeaningIds,
    zhAudio, ensureZhManifest, stopAudio, playWord, onPlayState, get isPlaying() { return isPlaying; }, get lastAudioError() { return lastAudioError; }, sfx, previewSfx,
    exportAllBackup, parseBackupFile, applyBackupData, exportNotesMarkdown, exportAnkiCsv, exportScopedMarkdown, exportScopedAnkiCsv
  });
  window.CijianStore = storeApi;
})();
