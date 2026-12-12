/*
 * 词间 · 雅思词汇真经 — 认知学习与雅思核心训练引擎 (v2.0.0)
 * Pure IIFE · Zero Backend · Zero ES-Module CORS Hazard (100% file:// & PWA compatible)
 * Mounts frozen API onto window.CijianEngine (and globalThis.CijianEngine for Node tests).
 */
(function (host) {
  'use strict';

  const MINUTE = 60000;
  const HOUR = 3600000;
  const DAY = 86400000;
  const STUDY_DAY_ROLLOVER_HOUR = 4; // 04:00 AM local study-day boundary

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const pad2 = n => String(n).padStart(2, '0');

  function fnv1a(str) {
    let h = 0x811c9dc5;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }

  function shuffleWithRng(arr, rng = Math.random) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // ================= STORE ADAPTER =================
  let S = null;
  let featureWordsRef = null;
  let featureWordsLen = -1;
  let featureMap = null; // Map<wordId, WordFeature>
  let reverseSynMap = null; // Map<wordId, Set<wordId>>
  let lookupWordsRef = null;
  let lookupWordsLen = -1;
  let wordByLowerMap = null; // Map<wordLower, Word>
  let wordByIdMap = null;    // Map<wordId, Word>

  function invalidateFeatures(wordId) {
    if (wordId && featureMap) {
      featureMap.delete(wordId);
      return;
    }
    featureMap = null;
    featureWordsRef = null;
    featureWordsLen = -1;
    reverseSynMap = null;
  }

  function ensureLookupMaps() {
    if (!Array.isArray(S?.words)) return false;
    if (!wordByLowerMap || !wordByIdMap || S.words !== lookupWordsRef || S.words.length !== lookupWordsLen) {
      wordByLowerMap = new Map();
      wordByIdMap = new Map();
      for (const w of S.words) {
        if (w?.word) wordByLowerMap.set(w.word.toLowerCase(), w);
        if (w?.id) wordByIdMap.set(w.id, w);
      }
      lookupWordsRef = S.words;
      lookupWordsLen = S.words.length;
    }
    return true;
  }

  function findWordByLower(low) {
    if (!low || !ensureLookupMaps()) return null;
    return wordByLowerMap.get(low) || null;
  }

  function findWordById(id) {
    if (!id) return null;
    const direct = S?.byId?.get?.(id);
    if (direct) return direct;
    if (!ensureLookupMaps()) return null;
    return wordByIdMap.get(id) || null;
  }

  function getChapterReview(w) {
    if (!w?.id) return null;
    const rev = host.cijianChapterReview?.[w.id] || S?.chapterReview?.[w.id];
    return rev && (!rev.word || rev.word.toLowerCase() === w.word.toLowerCase()) ? rev : null;
  }

  function splitGlossesFallback(text) {
    const s = typeof text === 'string' ? text.trim() : '';
    if (!s) return [];
    if (S?.splitGlosses) return S.splitGlosses(s).map(x => x.trim()).filter(Boolean);
    const out = [];
    let depth = 0, start = 0;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if ('（([【'.includes(c)) depth++;
      else if ('）)]】'.includes(c)) depth = Math.max(0, depth - 1);
      else if (!depth && '；;'.includes(c)) {
        out.push(s.slice(start, i).trim());
        start = i + 1;
      }
    }
    out.push(s.slice(start).trim());
    return out.filter(Boolean);
  }

  function getMeaningGroups(w) {
    if (!w) return [];
    if (S?.meaningGroups) {
      const g = S.meaningGroups(w);
      if (Array.isArray(g) && g.length) return g;
    }
    const rev = getChapterReview(w);
    if (Array.isArray(rev?.groups) && rev.groups.length) {
      const first = rev.groups[0];
      const glosses = (first.glosses || []).map(x => (typeof x === 'string' ? x : x?.text || '').trim()).filter(Boolean);
      if (glosses.length) return [{ pos: (first.pos || '').trim(), text: glosses.join('；') }];
    }
    return w.meaningZh ? [{ pos: '', text: String(w.meaningZh).trim() }] : [];
  }

  function getPlainMeaning(w) {
    if (!w) return '';
    if (S?.plainMeaning) return S.plainMeaning(w);
    return getMeaningGroups(w).map(g => (g.pos ? g.pos + ' ' : '') + g.text).join('  ');
  }

  function getDefinitionEn(w) {
    if (!w) return '';
    if (S?.definitionEn) return S.definitionEn(w) || '';
    return getChapterReview(w)?.definitionEn || w.definitionEn || '';
  }

  function normalizeTupleOrObjPairs(list) {
    if (!Array.isArray(list) || !list.length) return [];
    const out = [];
    const seen = new Set();
    for (const item of list) {
      let en = '';
      let zh = '';
      if (Array.isArray(item)) {
        en = String(item[0] || '').trim();
        zh = String(item[1] || '').trim();
      } else if (item && typeof item === 'object') {
        en = String(item.en || '').trim();
        zh = String(item.zh || '').trim();
      } else if (typeof item === 'string') {
        en = item.trim();
      }
      const key = en.toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push({ en, zh });
    }
    return out;
  }

  function getCollocations(w) {
    if (!w) return [];
    if (S?.collocationsOf) {
      const fromStore = normalizeTupleOrObjPairs(S.collocationsOf(w));
      if (fromStore.length || (!Array.isArray(w.collocations) && !Array.isArray(w.phrases))) {
        return fromStore;
      }
    }
    const out = normalizeTupleOrObjPairs(w.collocations);
    const seen = new Set(out.map(x => x.en.toLowerCase()));
    (w.phrases || []).forEach((p, i) => {
      const cleanEn = String(p || '').trim();
      const k = cleanEn.toLowerCase();
      if (!k || seen.has(k)) return;
      seen.add(k);
      out.push({ en: cleanEn, zh: String(w.phraseTranslations?.[i] || '').trim() });
    });
    return out;
  }

  function getExamples(w) {
    if (!w) return [];
    if (S?.examplesOf) {
      const exs = normalizeTupleOrObjPairs(S.examplesOf(w));
      if (exs.length) return exs;
    }
    const direct = normalizeTupleOrObjPairs(w.examples);
    if (direct.length) return direct;
    if (typeof w.exampleEn === 'string' && w.exampleEn.trim()) {
      return [{ en: w.exampleEn.trim(), zh: String(w.exampleZh || '').trim() }];
    }
    return [];
  }

  function getAltSpellings(w) {
    if (!w) return [];
    // Read raw lexicon fields directly — NEVER call S.altSpellingsOf(w) to prevent mutual recursion with getAcceptedVariants
    const raw = Array.isArray(w.alt) ? w.alt : (Array.isArray(w.altSpellings) ? w.altSpellings : []);
    return raw
      .filter(x => typeof x === 'string' && x.trim() && !isBogusIseIzeVariant(w.word, x))
      .map(x => x.trim());
  }

  function resolveWordList(items) {
    if (!Array.isArray(items) || !items.length) return [];
    const out = [];
    const seen = new Set();
    const pushWord = wObj => {
      if (!wObj || typeof wObj.word !== 'string') return;
      const key = wObj.id || wObj.word.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      out.push(wObj);
    };
    for (const it of items) {
      if (it === null || it === undefined || it === '') continue;
      if (typeof it === 'number') {
        if (Number.isInteger(it) && it >= 0 && Array.isArray(S?.words) && S.words[it]) {
          pushWord(S.words[it]);
        }
      } else if (typeof it === 'object' && typeof it.word === 'string') {
        pushWord(it);
      } else if (typeof it === 'string') {
        const trimmed = it.trim();
        if (!trimmed) continue;
        const byIdHit = findWordById(trimmed);
        if (byIdHit) {
          pushWord(byIdHit);
        } else if (/^\d+$/.test(trimmed) && Array.isArray(S?.words) && S.words[Number(trimmed)]) {
          pushWord(S.words[Number(trimmed)]);
        } else {
          const byWord = findWordByLower(trimmed.toLowerCase());
          if (byWord) pushWord(byWord);
        }
      }
    }
    return out;
  }

  function getRelations(w) {
    const empty = { family: [], synonyms: [], antonyms: [], confusables: [] };
    if (!w) return empty;
    const raw = S?.relationsOf ? S.relationsOf(w) : (w.rel || w.relations);
    if (!raw || typeof raw !== 'object') return empty;
    return {
      family: resolveWordList(raw.family || raw.f),
      synonyms: resolveWordList(raw.synonyms || raw.s),
      antonyms: resolveWordList(raw.antonyms || raw.a),
      confusables: resolveWordList(raw.confusables || raw.c)
    };
  }

  function init(storeAdapter) {
    if (storeAdapter && typeof storeAdapter === 'object') {
      S = storeAdapter;
      if (S.words !== featureWordsRef || (Array.isArray(S.words) && S.words.length !== featureWordsLen)) {
        invalidateFeatures();
      }
      if (S.words !== lookupWordsRef || (Array.isArray(S.words) && S.words.length !== lookupWordsLen)) {
        wordByLowerMap = null;
        wordByIdMap = null;
        lookupWordsRef = null;
        lookupWordsLen = -1;
      }
    }
    return api;
  }

  // ================= 1. SRS v2 MEMORY ENGINE =================
  const STAGES = Object.freeze([
    Object.freeze({ stage: 0, ms: 10 * MINUTE, days: 0, label: '10分钟', tier: 'relearning' }),
    Object.freeze({ stage: 1, ms: 1 * DAY, days: 1, label: '1天', tier: 'vague' }),
    Object.freeze({ stage: 2, ms: 3 * DAY, days: 3, label: '3天', tier: 'consolidating' }),
    Object.freeze({ stage: 3, ms: 7 * DAY, days: 7, label: '7天', tier: 'consolidating' }),
    Object.freeze({ stage: 4, ms: 15 * DAY, days: 15, label: '15天', tier: 'stable' }),
    Object.freeze({ stage: 5, ms: 30 * DAY, days: 30, label: '30天', tier: 'stable' }),
    Object.freeze({ stage: 6, ms: 60 * DAY, days: 60, label: '60天', tier: 'longTerm' }),
    Object.freeze({ stage: 7, ms: 120 * DAY, days: 120, label: '120天', tier: 'longTerm' }),
    Object.freeze({ stage: 8, ms: 180 * DAY, days: 180, label: '180天', tier: 'longTerm' })
  ]);

  const LEECH_THRESHOLD = 4;

  // DST-safe wall-clock study-day rollover (04:00 AM local time, immune to 23h/25h DST shifts)
  function studyDayParts(ms = Date.now()) {
    const d = new Date(Number.isFinite(ms) ? ms : Date.now());
    if (d.getHours() < STUDY_DAY_ROLLOVER_HOUR) {
      d.setDate(d.getDate() - 1);
    }
    return { y: d.getFullYear(), m: d.getMonth(), day: d.getDate() };
  }

  function formatYMD(y, m, day) {
    return y + '-' + pad2(m + 1) + '-' + pad2(day);
  }

  function studyDayKey(ms = Date.now(), offsetDays = 0) {
    const p = studyDayParts(ms);
    const off = Number.isFinite(offsetDays) ? Math.trunc(offsetDays) : 0;
    if (!off) return formatYMD(p.y, p.m, p.day);
    const d = new Date(p.y, p.m, p.day - off, 12, 0, 0, 0);
    return formatYMD(d.getFullYear(), d.getMonth(), d.getDate());
  }

  function startOfStudyDayMs(y, m, day) {
    return new Date(y, m, day, STUDY_DAY_ROLLOVER_HOUR, 0, 0, 0).getTime();
  }

  function startOfCurrentStudyDayMs(nowMs = Date.now()) {
    const p = studyDayParts(nowMs);
    return startOfStudyDayMs(p.y, p.m, p.day);
  }

  function alignDueToStudyDay(nowMs, targetDays) {
    const days = Math.max(1, Math.round(targetDays));
    const p = studyDayParts(nowMs);
    const aligned = new Date(p.y, p.m, p.day + days, STUDY_DAY_ROLLOVER_HOUR, 0, 0, 0).getTime();
    // Guard late-night edge (e.g. 03:50 AM): ensure >= 4h rest even for "tomorrow"
    return Math.max(nowMs + 4 * HOUR, aligned);
  }

  function computeFuzzDays(wordId, reps, rawDays) {
    if (rawDays < 5) return 0;
    const h = fnv1a(String(wordId || '') + '#' + String(reps || 0));
    let span = 1;
    if (rawDays >= 50) span = Math.min(8, Math.round(rawDays * 0.07));
    else if (rawDays >= 25) span = 3;
    else if (rawDays >= 12) span = 2;
    return (h % (span * 2 + 1)) - span;
  }

  function formatIntervalLabel(days, ms) {
    if (days <= 0) {
      const mins = Math.max(1, Math.round((ms || 10 * MINUTE) / MINUTE));
      return mins >= 60 ? Math.round(mins / 60) + '小时后' : mins + '分钟后';
    }
    if (days === 1) return '明天';
    return days + '天后';
  }

  function stageForDays(days) {
    if (days <= 0) return 0;
    let best = 1;
    for (let s = 1; s < STAGES.length; s++) {
      if (days >= STAGES[s].days * 0.82) best = s;
    }
    return best;
  }

  function normalizeRecord(rawRec, masteryState = '') {
    const hasObj = rawRec !== null && typeof rawRec === 'object' && !Array.isArray(rawRec);
    const m = (masteryState === 'again' || masteryState === 'vague' || masteryState === 'good') ? masteryState : '';
    const defaultStage = m === 'good' ? 2 : m === 'vague' ? 1 : 0;
    const stage = hasObj && Number.isFinite(rawRec.stage)
      ? clamp(Math.floor(rawRec.stage), 0, STAGES.length - 1)
      : defaultStage;
    const reviewedAt = hasObj && Number.isFinite(rawRec.reviewedAt) && rawRec.reviewedAt > 0
      ? Math.floor(rawRec.reviewedAt)
      : 0;
    const lastTouchAt = hasObj && Number.isFinite(rawRec.lastTouchAt) && rawRec.lastTouchAt > 0
      ? Math.floor(rawRec.lastTouchAt)
      : reviewedAt;
    const dueAt = hasObj && Number.isFinite(rawRec.dueAt) && rawRec.dueAt > 0
      ? Math.floor(rawRec.dueAt)
      : (reviewedAt > 0 ? reviewedAt + STAGES[stage].ms : 0);
    const lapses = hasObj && Number.isFinite(rawRec.lapses) && rawRec.lapses >= 0
      ? Math.floor(rawRec.lapses)
      : 0;
    const ef = hasObj && Number.isFinite(rawRec.ef)
      ? +clamp(rawRec.ef, 1.30, 3.00).toFixed(2)
      : 2.50;
    const d = hasObj && Number.isFinite(rawRec.d)
      ? +clamp(rawRec.d, 1.0, 10.0).toFixed(2)
      : +clamp(5.0 - (ef - 2.5) * 3.0, 1.0, 10.0).toFixed(2);
    const derivedS = stage === 0
      ? 0.01
      : (dueAt > reviewedAt && reviewedAt > 0
        ? clamp((dueAt - reviewedAt) / DAY, 0.5, 365)
        : (STAGES[stage].days || 1));
    const s = hasObj && Number.isFinite(rawRec.s) && rawRec.s > 0
      ? +clamp(rawRec.s, 0.01, 365).toFixed(2)
      : +derivedS.toFixed(2);
    const reps = hasObj && Number.isFinite(rawRec.reps) && rawRec.reps >= 0
      ? Math.floor(rawRec.reps)
      : (stage >= 2 ? stage - 1 : 0);
    const relearnFrom = hasObj && Number.isFinite(rawRec.relearnFrom) && rawRec.relearnFrom >= 0
      ? clamp(Math.floor(rawRec.relearnFrom), 0, STAGES.length - 1)
      : 0;
    const pendingStep = hasObj && Number.isFinite(rawRec.pendingStep) && rawRec.pendingStep >= 0
      ? clamp(Math.floor(rawRec.pendingStep), 0, 3)
      : (!hasObj && (m === 'again' || m === 'vague') ? 1 : 0);
    // Track baseline lapse count at last cure so cured leeches NEVER resurrect on normalizeRecord()
    let lBase = 0;
    if (hasObj && Number.isFinite(rawRec.lBase) && rawRec.lBase >= 0) {
      lBase = Math.min(lapses, Math.floor(rawRec.lBase));
    } else if (hasObj && rawRec.leech === false && lapses >= LEECH_THRESHOLD) {
      lBase = lapses;
    }
    const leech = hasObj && typeof rawRec.leech === 'boolean'
      ? rawRec.leech
      : ((lapses - lBase) >= LEECH_THRESHOLD);
    const cureStreak = hasObj && Number.isFinite(rawRec.cureStreak) && rawRec.cureStreak >= 0
      ? Math.floor(rawRec.cureStreak)
      : 0;
    const lastGoodDay = hasObj && typeof rawRec.lastGoodDay === 'string' ? rawRec.lastGoodDay : '';
    const lastMode = hasObj && typeof rawRec.lastMode === 'string' && rawRec.lastMode ? rawRec.lastMode : 'card';
    const rawLR = hasObj && typeof rawRec.lastRating === 'string' ? rawRec.lastRating : '';
    const lastRating = (rawLR === 'again' || rawLR === 'vague' || rawLR === 'good' || rawLR === 'easy')
      ? rawLR
      : (m || (stage === 0 && pendingStep > 0 ? 'again' : ''));
    const confusedWith = hasObj && Array.isArray(rawRec.confusedWith)
      ? [...new Set(rawRec.confusedWith.filter(x => typeof x === 'string' && x))].slice(0, 3)
      : [];
    const confusedClean = hasObj && Number.isFinite(rawRec.confusedClean) && rawRec.confusedClean >= 0
      ? Math.floor(rawRec.confusedClean)
      : 0;
    return {
      v: 2,
      stage,
      reviewedAt,
      lastTouchAt,
      dueAt,
      ef,
      s,
      d,
      reps,
      lapses,
      lBase,
      leech,
      relearnFrom,
      pendingStep,
      cureStreak,
      lastGoodDay,
      lastMode,
      lastRating,
      confusedWith,
      confusedClean
    };
  }

  function isDue(rec, masteryState = '', nowMs = Date.now()) {
    const m = (masteryState === 'again' || masteryState === 'vague' || masteryState === 'good') ? masteryState : '';
    const hasRec = rec && typeof rec === 'object' && (rec.reviewedAt > 0 || rec.dueAt > 0 || rec.pendingStep > 0);
    if (!hasRec) return m === 'again' || m === 'vague';
    if (rec.pendingStep > 0) return true;
    if (rec.dueAt > 0 && rec.dueAt <= nowMs) return true;
    if ((m === 'again' || m === 'vague') && !rec.dueAt) return true;
    return false;
  }

  function getRetrievability(rec, nowMs = Date.now()) {
    if (!rec || typeof rec !== 'object') return 0;
    if (!rec.reviewedAt && !rec.dueAt) return 0;
    if (rec.pendingStep >= 2 || (rec.stage === 0 && rec.pendingStep > 0) || rec.lastRating === 'again') return 0.25;
    const explicitSMs = (Number.isFinite(rec.s) && rec.s > 0) ? rec.s * DAY : 0;
    const stabilityMs = Math.max(
      10 * MINUTE,
      explicitSMs || (rec.dueAt > rec.reviewedAt ? (rec.dueAt - rec.reviewedAt) : STAGES[clamp(rec.stage || 0, 0, 8)].ms)
    );
    const elapsedMs = Math.max(0, nowMs - (rec.reviewedAt || nowMs));
    // FSRS v4 power-law forgetting curve: R(t=S) = 0.90
    const r = Math.pow(1 + (19 / 81) * (elapsedMs / stabilityMs), -0.5);
    if (rec.pendingStep === 1 || rec.lastRating === 'vague') {
      return +clamp(Math.min(0.55, r), 0, 0.55).toFixed(4);
    }
    return +clamp(r, 0, 1).toFixed(4);
  }

  function evaluateRating(wordId, rating, srsMap, masteryMap, meta = {}) {
    const sMap = srsMap || S?.srsMap?.() || {};
    const mMap = masteryMap || S?.masteryMap?.() || {};
    const nowMs = Number.isFinite(meta?.nowMs) ? Math.floor(meta.nowMs) : Date.now();
    const mode = typeof meta?.mode === 'string' && meta.mode ? meta.mode : 'card';
    const rawPrev = sMap[wordId];
    const prevMastery = mMap[wordId] || '';
    const hasHistory = Boolean(rawPrev && typeof rawPrev === 'object' && rawPrev.reviewedAt > 0);
    const prev = normalizeRecord(rawPrev, prevMastery);
    const todayStudy = studyDayKey(nowMs);

    const confusedInput = (typeof meta?.confusedWordId === 'string' && meta.confusedWordId)
      ? meta.confusedWordId
      : (typeof meta?.confusedWithId === 'string' && meta.confusedWithId ? meta.confusedWithId : '');
    const confusedWith = [...prev.confusedWith];
    let confusedClean = prev.confusedClean;
    if (confusedInput && confusedInput !== wordId) {
      const idx = confusedWith.indexOf(confusedInput);
      if (idx >= 0) confusedWith.splice(idx, 1);
      confusedWith.unshift(confusedInput);
      if (confusedWith.length > 3) confusedWith.length = 3;
      confusedClean = 0;
    }

    let stage = prev.stage;
    let ef = prev.ef;
    let s = prev.s;
    let d = prev.d;
    let reps = prev.reps;
    let lapses = prev.lapses;
    let lBase = prev.lBase;
    let leech = prev.leech;
    let relearnFrom = prev.relearnFrom;
    let pendingStep = 0;
    let cureStreak = prev.cureStreak;
    let lastGoodDay = prev.lastGoodDay;
    let reviewedAt = nowMs;
    const lastTouchAt = nowMs;
    let masteryState = 'good';
    let lastRating = 'good';
    let dueAt = nowMs;
    let intervalMs = 0;
    let intervalDays = 0;
    let isEarlyReview = false;
    let becameLeech = false;
    let curedLeech = false;

    if (rating === 'again') {
      lapses = prev.lapses + 1;
      ef = +clamp(prev.ef - 0.25, 1.30, 3.00).toFixed(2);
      d = +clamp(prev.d + 1.2, 1.0, 10.0).toFixed(2);
      s = 0.01;
      if (hasHistory && prev.stage >= 2) {
        relearnFrom = Math.max(prev.stage, prev.relearnFrom || 0);
      }
      stage = 0;
      reps = 0;
      cureStreak = 0;
      confusedClean = 0;
      pendingStep = 2;
      if (!prev.leech && (lapses - lBase) >= LEECH_THRESHOLD) {
        leech = true;
        becameLeech = true;
      }
      intervalDays = 0;
      intervalMs = STAGES[0].ms;
      dueAt = nowMs + intervalMs;
      masteryState = 'again';
      lastRating = 'again';
    } else if (rating === 'vague') {
      ef = +clamp(prev.ef - 0.15, 1.30, 3.00).toFixed(2);
      d = +clamp(prev.d + 0.65, 1.0, 10.0).toFixed(2);
      reps = 0;
      cureStreak = 0;
      confusedClean = 0;
      masteryState = 'vague';
      lastRating = 'vague';
      if (hasHistory && prev.stage >= 3) {
        // Gentle rollback for mature words: reschedule to ~45% stability without sticking in today's due queue
        relearnFrom = Math.max(prev.stage, prev.relearnFrom || 0);
        const prevSchedDays = Math.max(STAGES[prev.stage].days, prev.s || Math.round((prev.dueAt - prev.reviewedAt) / DAY));
        const rolledDays = Math.max(2, Math.round(prevSchedDays * 0.45));
        stage = clamp(stageForDays(rolledDays), 1, Math.max(1, prev.stage - 1));
        const fuzzed = Math.max(2, rolledDays + computeFuzzDays(wordId, prev.reps + 1, rolledDays));
        s = +clamp(fuzzed, 2, 180).toFixed(2);
        pendingStep = 0;
        intervalDays = fuzzed;
        dueAt = alignDueToStudyDay(nowMs, fuzzed);
        intervalMs = Math.max(4 * HOUR, dueAt - nowMs);
      } else {
        stage = 1;
        s = 1;
        pendingStep = 1;
        intervalDays = 1;
        dueAt = alignDueToStudyDay(nowMs, 1);
        intervalMs = Math.max(4 * HOUR, dueAt - nowMs);
      }
    } else if (rating === 'easy') {
      stage = Math.max(7, hasHistory ? prev.stage : 7);
      if (hasHistory && prev.stage >= 7) stage = 8;
      ef = +clamp(Math.max(prev.ef, 2.80), 1.30, 3.00).toFixed(2);
      d = +clamp(Math.min(prev.d - 1.2, 2.5), 1.0, 10.0).toFixed(2);
      reps = (hasHistory ? prev.reps : 0) + 1;
      relearnFrom = 0;
      pendingStep = 0;
      masteryState = 'good';
      lastRating = 'easy';
      lastGoodDay = todayStudy;
      if (leech) {
        leech = false;
        curedLeech = true;
        cureStreak = 0;
        lBase = lapses;
      }
      if (confusedWith.length > 0 && !confusedInput) {
        confusedClean = prev.confusedClean + 1;
        if (confusedClean >= 2) {
          confusedWith.pop();
          confusedClean = 0;
        }
      }
      const baseDays = STAGES[stage].days;
      const fuzzed = clamp(baseDays + computeFuzzDays(wordId, reps, baseDays), 30, 200);
      s = fuzzed;
      intervalDays = fuzzed;
      dueAt = alignDueToStudyDay(nowMs, fuzzed);
      intervalMs = Math.max(4 * HOUR, dueAt - nowMs);
    } else {
      // 'good'
      masteryState = 'good';
      lastRating = 'good';
      pendingStep = 0;
      const prevStabilityDays = hasHistory
        ? Math.max(STAGES[0].ms / DAY, prev.s || (prev.dueAt > prev.reviewedAt ? (prev.dueAt - prev.reviewedAt) / DAY : STAGES[prev.stage].days))
        : 0;
      const elapsedMs = hasHistory ? Math.max(0, nowMs - prev.reviewedAt) : 0;
      const elapsedDays = elapsedMs / DAY;
      const elapsedRatio = hasHistory && prevStabilityDays > 0 ? (elapsedDays / prevStabilityDays) : 1;

      const isMatureEarly = hasHistory && prev.stage >= 2 && prev.pendingStep === 0 && (
        elapsedRatio < 0.20 ||
        (prevMastery === 'vague' && elapsedMs < 8 * HOUR)
      );
      const isImmatureVagueReverify = hasHistory && prev.stage === 1 && prev.pendingStep === 1 && elapsedMs < 8 * HOUR;

      if (isMatureEarly) {
        // Early-review anti-inflation guard: preserve stage, stability & reviewedAt anchor (no reviewedAt ratchet!)
        isEarlyReview = true;
        stage = prev.stage;
        ef = prev.ef;
        d = prev.d;
        s = prev.s;
        reps = prev.reps;
        reviewedAt = prev.reviewedAt;
        dueAt = Math.max(prev.dueAt, alignDueToStudyDay(nowMs, 1));
        intervalMs = Math.max(4 * HOUR, dueAt - nowMs);
        intervalDays = Math.max(1, Math.round(intervalMs / DAY));
      } else if (isImmatureVagueReverify) {
        // Same-day intra-session verification of an immature 'vague' word: clear pendingStep without jumping to 3d
        isEarlyReview = true;
        stage = 1;
        ef = prev.ef;
        d = prev.d;
        s = 1;
        reps = prev.reps;
        reviewedAt = prev.reviewedAt;
        dueAt = Math.max(prev.dueAt, alignDueToStudyDay(nowMs, 1));
        intervalMs = Math.max(4 * HOUR, dueAt - nowMs);
        intervalDays = Math.max(1, Math.round(intervalMs / DAY));
      } else {
        reps = (hasHistory ? prev.reps : 0) + 1;
        let rawDays = 3;

        if (!hasHistory) {
          stage = 2;
          rawDays = STAGES[2].days; // Initial mastery -> 3 days
        } else if (prev.stage === 0) {
          // Graduating from relearning ('again')
          if (prev.relearnFrom >= 4) {
            stage = 2;
            rawDays = 3; // Fast bridge before restoring mature stability on next cross-day pass
          } else if ((lapses - lBase) >= 2) {
            stage = 1;
            rawDays = 1; // Stubborn word verifies tomorrow first
          } else {
            stage = 2;
            rawDays = 3;
          }
        } else if (elapsedRatio < 0.70 && prevMastery === 'good') {
          // Partial fractional interval growth for mid-cycle review (0.20 <= r < 0.70)
          const prevDays = Math.max(1, Math.round(prevStabilityDays));
          const fracMult = 1 + (prev.ef - 1) * 0.5 * elapsedRatio;
          rawDays = clamp(Math.round(prevDays * fracMult), prevDays, 180);
          stage = clamp(stageForDays(rawDays), prev.stage, Math.min(8, prev.stage + 1));
        } else {
          // On-time or overdue clean recall
          if (prev.relearnFrom >= 4 && prev.stage <= 2 && todayStudy !== prev.lastGoodDay && elapsedMs >= 8 * HOUR) {
            stage = clamp(prev.relearnFrom - 1, 3, 7);
            rawDays = STAGES[stage].days;
            relearnFrom = 0;
          } else {
            const nextStage = clamp(prev.stage + 1, 2, 8);
            const prevDays = Math.max(STAGES[prev.stage].days || 1, prevStabilityDays);
            const overdueDays = Math.max(0, elapsedDays - prevStabilityDays);
            const effectiveBase = prevDays + Math.min(prevDays, overdueDays * 0.5);
            const efScale = prev.ef / 2.5;
            // FSRS-Lite difficulty-aware floor guarantees clean recalls always progress even at EF=1.30
            const growthMult = Math.max(1.42, 1.85 * efScale);
            const floorDays = Math.min(180, Math.max(STAGES[Math.max(1, nextStage - 1)].days + 1, Math.ceil(prevDays * 1.30)));
            rawDays = clamp(
              Math.round(Math.max(STAGES[nextStage].days * efScale, effectiveBase * growthMult)),
              floorDays,
              195
            );
            stage = clamp(stageForDays(rawDays), 2, 8);
            if (stage >= relearnFrom) relearnFrom = 0;
          }
          ef = +clamp(prev.ef + (reps >= 2 ? 0.08 : 0.05), 1.30, 3.00).toFixed(2);
          d = +clamp(prev.d - 0.35, 1.0, 10.0).toFixed(2);
        }

        // Cross-day 3-streak leech cure (updates lBase so normalizeRecord never resurrects cured leech)
        if (todayStudy !== prev.lastGoodDay) {
          lastGoodDay = todayStudy;
          if (leech) {
            cureStreak = prev.cureStreak + 1;
            if (cureStreak >= 3) {
              leech = false;
              curedLeech = true;
              cureStreak = 0;
              lBase = lapses;
            }
          }
        }

        // Decay historical confusables after 2 consecutive clean recalls
        if (confusedWith.length > 0 && !confusedInput) {
          confusedClean = prev.confusedClean + 1;
          if (confusedClean >= 2) {
            confusedWith.pop();
            confusedClean = 0;
          }
        }

        const fuzzed = clamp(rawDays + computeFuzzDays(wordId, reps, rawDays), 1, 200);
        s = +clamp(fuzzed, 1, 365).toFixed(2);
        intervalDays = fuzzed;
        dueAt = alignDueToStudyDay(nowMs, fuzzed);
        intervalMs = Math.max(4 * HOUR, dueAt - nowMs);
      }
    }

    const intervalLabel = formatIntervalLabel(intervalDays, intervalMs);
    const record = {
      v: 2,
      stage,
      reviewedAt,
      lastTouchAt,
      dueAt,
      ef,
      s,
      d,
      reps,
      lapses,
      lBase,
      leech,
      relearnFrom,
      pendingStep,
      cureStreak,
      lastGoodDay,
      lastMode: mode,
      lastRating,
      confusedWith,
      confusedClean
    };

    return {
      record,
      masteryState,
      intervalMs,
      intervalDays,
      intervalLabel,
      becameLeech,
      curedLeech,
      isEarlyReview
    };
  }

  function previewNextIntervals(wordId, srsMap, masteryMap, nowMs = Date.now()) {
    const sMap = srsMap || S?.srsMap?.() || {};
    const mMap = masteryMap || S?.masteryMap?.() || {};
    const meta = { nowMs };
    return {
      again: evaluateRating(wordId, 'again', sMap, mMap, meta).intervalLabel,
      vague: evaluateRating(wordId, 'vague', sMap, mMap, meta).intervalLabel,
      good: evaluateRating(wordId, 'good', sMap, mMap, meta).intervalLabel,
      easy: evaluateRating(wordId, 'easy', sMap, mMap, meta).intervalLabel
    };
  }

  function rankDueWords(words, srsMap, masteryMap, nowMs = Date.now(), opts = {}) {
    const list = Array.isArray(words) ? words : (S?.words || []);
    const sMap = srsMap || S?.srsMap?.() || {};
    const mMap = masteryMap || S?.masteryMap?.() || {};
    const candidates = [];

    for (let idx = 0; idx < list.length; idx++) {
      const w = list[idx];
      const raw = sMap[w.id];
      const mst = mMap[w.id] || '';
      if (!raw && !mst) continue;
      const rec = normalizeRecord(raw, mst);
      if (!isDue(rec, mst, nowMs)) continue;
      const r = getRetrievability(rec, nowMs);
      let urgency = (1 - r) * 300;
      if (rec.pendingStep >= 2) urgency += 1000;
      else if (rec.pendingStep === 1) urgency += 700;
      if (rec.leech) urgency += 400 + Math.min(120, Math.max(0, rec.lapses - rec.lBase) * 15);
      if (mst === 'again') urgency += 180;
      else if (mst === 'vague') urgency += 90;
      candidates.push({ w, rec, urgency, bookIdx: idx });
    }

    candidates.sort((a, b) => (b.urgency - a.urgency) || ((a.rec.dueAt || 0) - (b.rec.dueAt || 0)));

    if (opts?.interleave === false || candidates.length <= 2) {
      return candidates.map(c => c.w);
    }

    // Greedy sliding-window chapter & adjacency interleaving to break positional cueing illusion
    const pool = [...candidates];
    const ordered = [];
    const WINDOW = 10;
    while (pool.length) {
      if (!ordered.length) {
        ordered.push(pool.shift());
        continue;
      }
      const prev = ordered[ordered.length - 1];
      const topUrgency = pool[0].urgency;
      let pickIdx = 0;
      const limit = Math.min(pool.length, WINDOW);
      for (let i = 0; i < limit; i++) {
        const cand = pool[i];
        // Keep strict tier boundaries intact while interleaving within similar urgency
        if (topUrgency - cand.urgency > 260) break;
        const diffChapter = cand.w.chapter !== prev.w.chapter;
        const nonAdjacent = Math.abs(cand.bookIdx - prev.bookIdx) > 2;
        if (diffChapter && nonAdjacent) {
          pickIdx = i;
          break;
        }
        if (nonAdjacent && pickIdx === 0) {
          pickIdx = i;
        }
      }
      ordered.push(pool.splice(pickIdx, 1)[0]);
    }
    return ordered.map(c => c.w);
  }

  function getLeechWords(words, srsMap) {
    const list = Array.isArray(words) ? words : (S?.words || []);
    const sMap = srsMap || S?.srsMap?.() || {};
    const out = [];
    for (const w of list) {
      const raw = sMap[w.id];
      if (!raw) continue;
      const rec = normalizeRecord(raw, '');
      if (rec.leech) out.push({ w, rec });
    }
    out.sort((a, b) => (b.rec.lapses - a.rec.lapses) || (a.rec.ef - b.rec.ef) || ((a.rec.dueAt || 0) - (b.rec.dueAt || 0)));
    return out.map(x => x.w);
  }

  function buildForecast(words, srsMap, masteryMap, days = 14, nowMs = Date.now()) {
    const list = Array.isArray(words) ? words : (S?.words || []);
    const sMap = srsMap || S?.srsMap?.() || {};
    const mMap = masteryMap || S?.masteryMap?.() || {};
    const horizon = clamp(Math.floor(days || 14), 1, 90);
    const base = studyDayParts(nowMs);
    const baseUtc = Date.UTC(base.y, base.m, base.day);
    const todayStart = startOfStudyDayMs(base.y, base.m, base.day);
    const tomorrowStart = startOfStudyDayMs(base.y, base.m, base.day + 1);
    const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

    const buckets = [];
    for (let d = 0; d < horizon; d++) {
      const dt = new Date(base.y, base.m, base.day + d, STUDY_DAY_ROLLOVER_HOUR, 0, 0, 0);
      const dateKey = formatYMD(dt.getFullYear(), dt.getMonth(), dt.getDate());
      const label = d === 0 ? '今天' : d === 1 ? '明天' : (pad2(dt.getMonth() + 1) + '-' + pad2(dt.getDate()) + ' ' + WEEKDAYS[dt.getDay()]);
      buckets.push({ offset: d, dateKey, label, isToday: d === 0, count: 0, overdueCount: 0 });
    }

    for (const w of list) {
      const raw = sMap[w.id];
      const mst = mMap[w.id] || '';
      if (!raw && !mst) continue;
      const rec = normalizeRecord(raw, mst);
      if (isDue(rec, mst, nowMs) || (rec.dueAt > nowMs && rec.dueAt < tomorrowStart)) {
        buckets[0].count++;
        if (rec.dueAt > 0 && rec.dueAt < todayStart) buckets[0].overdueCount++;
        continue;
      }
      if (rec.dueAt >= tomorrowStart) {
        // Calendar-tuple UTC difference is 100% immune to 23h/25h DST transitions
        const dp = studyDayParts(rec.dueAt);
        const offset = Math.round((Date.UTC(dp.y, dp.m, dp.day) - baseUtc) / DAY);
        if (offset >= 1 && offset < horizon) {
          buckets[offset].count++;
        }
      }
    }

    return buckets;
  }

  function buildMemoryPyramid(words, srsMap, masteryMap, nowMs = Date.now()) {
    const list = Array.isArray(words) ? words : (S?.words || []);
    const sMap = srsMap || S?.srsMap?.() || {};
    const mMap = masteryMap || S?.masteryMap?.() || {};
    let longTerm = 0, stable = 0, consolidating = 0, vague = 0, relearning = 0, fresh = 0;
    let retSum = 0, studiedCount = 0;

    for (const w of list) {
      const raw = sMap[w.id];
      const mst = mMap[w.id] || '';
      if (!raw && !mst) {
        fresh++;
        continue;
      }
      const rec = normalizeRecord(raw, mst);
      studiedCount++;
      retSum += getRetrievability(rec, nowMs);

      if (mst === 'again' || (rec.stage === 0 && mst !== 'vague' && mst !== 'good')) {
        relearning++;
      } else if (mst === 'vague') {
        vague++;
      } else if (rec.stage >= 6) {
        longTerm++;
      } else if (rec.stage >= 4) {
        stable++;
      } else {
        consolidating++;
      }
    }

    const total = list.length;
    const retentionPct = studiedCount > 0 ? +(retSum / studiedCount * 100).toFixed(1) : 0;
    return { longTerm, stable, consolidating, vague, relearning, fresh, total, retentionPct };
  }

  function inferMasteryFromRecord(rec) {
    if (!rec) return '';
    if (rec.stage === 0) return 'again';
    if (rec.lastRating === 'vague' || (rec.stage === 1 && rec.pendingStep > 0)) return 'vague';
    return 'good';
  }

  function mergeBackupRecords(localSrs = {}, localMastery = {}, incomingSrs = {}, incomingMastery = {}) {
    const lSrs = (localSrs && typeof localSrs === 'object') ? localSrs : {};
    const lMst = (localMastery && typeof localMastery === 'object') ? localMastery : {};
    const iSrs = (incomingSrs && typeof incomingSrs === 'object') ? incomingSrs : {};
    const iMst = (incomingMastery && typeof incomingMastery === 'object') ? incomingMastery : {};

    const allIds = new Set([
      ...Object.keys(lSrs),
      ...Object.keys(lMst),
      ...Object.keys(iSrs),
      ...Object.keys(iMst)
    ]);

    const validSt = st => (st === 'again' || st === 'vague' || st === 'good') ? st : '';
    const mergedSrs = {};
    const mergedMastery = {};

    for (const id of allIds) {
      if (!id || (S?.byId?.size && !S.byId.has(id))) continue;
      const hasLS = lSrs[id] && typeof lSrs[id] === 'object';
      const hasIS = iSrs[id] && typeof iSrs[id] === 'object';
      const lm = validSt(lMst[id]);
      const im = validSt(iMst[id]);
      if (!hasLS && !hasIS && !lm && !im) continue;

      const lRec = normalizeRecord(hasLS ? lSrs[id] : null, lm);
      const iRec = normalizeRecord(hasIS ? iSrs[id] : null, im);
      const lTs = hasLS ? Math.max(lRec.reviewedAt, lRec.lastTouchAt) : 0;
      const iTs = hasIS ? Math.max(iRec.reviewedAt, iRec.lastTouchAt) : 0;

      const incomingWins = iTs > lTs || (iTs === lTs && (hasIS || (!hasLS && Boolean(im))));
      const winSrc = incomingWins ? iRec : lRec;
      const winner = { ...winSrc };
      let winMastery = incomingWins ? (im || inferMasteryFromRecord(iRec)) : (lm || inferMasteryFromRecord(lRec));
      if (!winMastery) winMastery = lm || im || 'good';

      // Preserve cumulative forgetting history & confused pairs while honoring newer leech cures
      winner.lapses = Math.max(lRec.lapses, iRec.lapses);
      winner.relearnFrom = Math.max(lRec.relearnFrom, iRec.relearnFrom);
      winner.confusedWith = [...new Set([...winner.confusedWith, ...lRec.confusedWith, ...iRec.confusedWith])].slice(0, 3);
      if (winSrc.leech === false && (winSrc.lBase > 0 || iTs !== lTs)) {
        // Newer side explicitly cured the leech (or stayed healthy) — never re-infect from older snapshot
        winner.leech = false;
        winner.lBase = Math.max(winSrc.lBase, winner.lapses);
      } else {
        winner.lBase = Math.max(lRec.lBase, iRec.lBase);
        winner.leech = Boolean(winSrc.leech || (winner.lapses - winner.lBase) >= LEECH_THRESHOLD);
      }

      // Keep mastery, SRS stage, stability and dueAt coherent (prevent split-brain stage=5 + mastery='again')
      if (winMastery === 'again' && winner.stage > 0) {
        winner.relearnFrom = Math.max(winner.relearnFrom, winner.stage);
        winner.stage = 0;
        winner.s = 0.01;
        winner.pendingStep = 2;
        winner.lastRating = 'again';
        if (winner.reviewedAt > 0) winner.dueAt = winner.reviewedAt + STAGES[0].ms;
      } else if (winMastery === 'good' && winner.stage === 0 && winner.reviewedAt > 0) {
        winner.stage = 2;
        winner.s = STAGES[2].days;
        winner.pendingStep = 0;
        winner.lastRating = 'good';
        winner.dueAt = alignDueToStudyDay(winner.reviewedAt, STAGES[2].days);
      }

      mergedMastery[id] = winMastery;
      if (hasLS || hasIS || winner.reviewedAt > 0 || winner.pendingStep > 0) {
        mergedSrs[id] = winner;
      }
    }

    return { srs: mergedSrs, mastery: mergedMastery };
  }

  // ================= 2. QUANTITATIVE MICRO-SPRINT SESSION ENGINE =================
  function createSession(config = {}) {
    let fullPool = Array.isArray(config.pool) ? config.pool.filter(Boolean) : [];
    const batchSize = Number.isFinite(config.batchSize) && config.batchSize >= 0 ? Math.floor(config.batchSize) : 20;
    const mode = typeof config.mode === 'string' && config.mode ? config.mode : 'card';
    const deck = typeof config.deck === 'string' ? config.deck : '';
    const maxRetries = Number.isFinite(config.maxRetriesPerWord) ? clamp(Math.floor(config.maxRetriesPerWord), 1, 5) : 3;
    const enableRetries = config.enableRetries !== undefined ? Boolean(config.enableRetries) : (batchSize > 0 || deck === 'due' || deck === 'hard' || deck === 'leech');

    // Keep only graded batches. Their snapshots share the one chapter pool.
    const savedBatches = new Map(config._savedBatches || []);
    let firstBatchSize = config._firstBatchSize || batchSize;
    let poolCursor = 0;
    let batchNumber = 0;
    let lastRatedId = null;
    let batchStartedAt = Date.now();
    let queue = [];
    let cursor = 0;
    let highWaterCursor = 0;
    let batchUniqueWords = [];
    let firstTryMap = new Map();  // wordId -> boolean (clean first try)
    let clearedSet = new Set();   // wordIds cleanly graduated in this batch
    let exhaustedSet = new Set(); // wordIds that hit maxRetries without clean recall
    let retryCountMap = new Map();// wordId -> retries scheduled
    let lastOutcomeMap = new Map();// wordId -> latest outcome (prevents back-nav double-count)
    let priorOutcomes = new Map(); // Counted attempts before a retry, excluding replaced ratings
    let missedMap = new Map();    // wordId -> { word, outcomes: [], wrongInputs: [], confusedWith: [] }
    let outcomeCounts = { good: 0, easy: 0, vague: 0, again: 0 };

    function loadBatchSlice() {
      const slice = batchSize === 0
        ? fullPool.slice(poolCursor)
        : fullPool.slice(poolCursor, poolCursor + (batchNumber ? batchSize : firstBatchSize));
      if (!slice.length && batchNumber > 0) return false;
      poolCursor += slice.length;
      batchNumber++;
      lastRatedId = null;
      batchStartedAt = Date.now();
      batchUniqueWords = slice;
      queue = slice.map(word => ({ word, isRetry: false, retryCount: 0, isSpacingBuffer: false }));
      cursor = 0;
      highWaterCursor = 0;
      firstTryMap = new Map();
      clearedSet = new Set();
      exhaustedSet = new Set();
      retryCountMap = new Map();
      lastOutcomeMap = new Map();
      priorOutcomes = new Map();
      missedMap = new Map();
      outcomeCounts = { good: 0, easy: 0, vague: 0, again: 0 };
      return true;
    }

    function useBatch(st) {
      poolCursor = st.poolCursor;
      batchNumber = st.batchNumber;
      lastRatedId = st.lastRatedId;
      batchStartedAt = st.batchStartedAt;
      batchUniqueWords = st.batchUniqueWords;
      queue = st.queue;
      cursor = st.cursor;
      highWaterCursor = st.highWaterCursor;
      firstTryMap = st.firstTryMap;
      clearedSet = st.clearedSet;
      exhaustedSet = st.exhaustedSet;
      retryCountMap = st.retryCountMap;
      lastOutcomeMap = st.lastOutcomeMap;
      priorOutcomes = st.priorOutcomes;
      missedMap = st.missedMap;
      outcomeCounts = st.outcomeCounts;
      // A v1 snapshot may have reached the tail after skipping unrated cards.
      if (cursor >= queue.length) cursor = nextPending(0);
    }

    if (config._restoredState) useBatch(config._restoredState);
    else loadBatchSlice();

    function settled(id) {
      return clearedSet.has(id) || exhaustedSet.has(id);
    }

    function outstanding(item) {
      return item && !item.isSpacingBuffer && !settled(item.word.id)
        && item.retryCount === (retryCountMap.get(item.word.id) || 0);
    }

    // Navigation changes the viewing position, never the set of graded cards.
    function nextPending(start) {
      for (let offset = 0; offset < queue.length; offset++) {
        const i = (start + offset) % queue.length;
        if (outstanding(queue[i])) return i;
      }
      return queue.length;
    }

    function countPendingRetries() {
      let n = 0;
      for (const id of retryCountMap.keys()) if (!settled(id)) n++;
      return n;
    }

    function current() {
      if (!queue.length || cursor >= queue.length) return null;
      const item = queue[cursor];
      return {
        word: item.word,
        index: cursor,
        total: queue.length,
        isRetry: Boolean(item.isRetry),
        isSpacingBuffer: Boolean(item.isSpacingBuffer),
        retryCount: item.retryCount || 0,
        batchTotal: batchUniqueWords.length,
        doneUnique: clearedSet.size,
        clearedUnique: clearedSet.size,
        exhaustedUnique: exhaustedSet.size,
        pendingRetries: countPendingRetries()
      };
    }

    function peek(delta = 0) {
      if (!queue.length) return null;
      const offset = Number.isFinite(delta) ? Math.trunc(delta) : 0;
      const targetIdx = cursor + offset;
      if (targetIdx < 0 || targetIdx >= queue.length) return null;
      const item = queue[targetIdx];
      return item
        ? {
            word: item.word,
            isRetry: Boolean(item.isRetry),
            isSpacingBuffer: Boolean(item.isSpacingBuffer),
            retryCount: item.retryCount || 0,
            queueIndex: targetIdx,
            index: targetIdx
          }
        : null;
    }

    // Manual browsing follows the live review queue inside a batch. At either
    // edge, use the original chapter order, even if the last card is a retry.
    // Previewing must not open a batch, mutate its cursor or mark a word learned.
    function neighbor(direction, chapterWords) {
      if ((direction !== -1 && direction !== 1) || !current()) return null;
      for (let i = cursor + direction; i >= 0 && i < queue.length; i += direction) {
        const item = queue[i];
        if (!item.isRetry || outstanding(item) || (item.isSpacingBuffer && outstanding(queue[i + 1]))) {
          return { word: item.word, queueIndex: i, crossesBatch: false };
        }
      }
      if (!Array.isArray(chapterWords) || !batchUniqueWords.length) return null;
      const edge = direction < 0 ? batchUniqueWords[0] : batchUniqueWords.at(-1);
      const pos = chapterWords.findIndex(w => w.id === edge.id);
      const word = pos >= 0 ? chapterWords[pos + direction] : null;
      return word ? { word, crossesBatch: true } : null;
    }

    function browse(direction, chapterWords) {
      const target = neighbor(direction, chapterWords);
      if (!target) return null;
      // Land on the original entry, not a pending copy further along in the queue.
      return target.crossesBatch ? jumpToWord(target.word.id, chapterWords, true) : jumpTo(target.queueIndex);
    }

    function isBatchComplete() {
      return cursor >= queue.length && clearedSet.size + exhaustedSet.size === batchUniqueWords.length;
    }

    function step(delta) {
      if (!queue.length) return null;
      const base = cursor >= queue.length ? queue.length - 1 : cursor;
      cursor = clamp(base + (delta || 0), 0, queue.length - 1);
      if (cursor > highWaterCursor) highWaterCursor = cursor;
      return current();
    }

    function advance() {
      if (!queue.length) return null;
      cursor = cursor + 1 < queue.length ? cursor + 1 : nextPending(0);
      if (cursor > highWaterCursor) highWaterCursor = cursor;
      return current();
    }

    function jumpTo(idx) {
      if (!queue.length) return null;
      cursor = clamp(Math.floor(idx || 0), 0, queue.length - 1);
      if (cursor > highWaterCursor) highWaterCursor = cursor;
      return current();
    }

    function openBatch(number) {
      if (number === batchNumber) return;
      if (firstTryMap.size) savedBatches.set(batchNumber, serializeBatch());
      const saved = savedBatches.get(number);
      const state = saved && decodeBatch(saved, fullPool);
      savedBatches.delete(number);
      if (state) {
        useBatch(state);
        if (!outstanding(queue[cursor])) cursor = nextPending(cursor);
      } else {
        poolCursor = number === 1 ? 0 : firstBatchSize + (number - 2) * batchSize;
        batchNumber = number - 1;
        loadBatchSlice();
      }
    }

    function jumpToWord(id, chapterWords, original = false) {
      let pos = fullPool.findIndex(w => w.id === id);
      if (pos < 0 && batchSize && Array.isArray(chapterWords)) {
        // A session started mid-chapter has a suffix pool. Extend only on a backward
        // jump, keeping the original group boundaries and the current retry queue.
        const prefix = chapterWords.length - fullPool.length;
        pos = chapterWords.findIndex(w => w.id === id);
        if (pos < 0 || pos >= prefix || !fullPool.every((w, i) => chapterWords[prefix + i]?.id === w.id)) return null;
        fullPool = chapterWords.slice();
        const added = Math.ceil(prefix / batchSize);
        firstBatchSize = prefix % batchSize || batchSize;
        const prior = [...savedBatches];
        savedBatches.clear();
        for (const [n, saved] of prior) {
          savedBatches.set(n + added, { ...saved, batchNumber: n + added, poolCursor: saved.poolCursor + prefix });
        }
        poolCursor += prefix;
        batchNumber += added;
      }
      if (pos < 0) return null;
      const number = !batchSize || pos < firstBatchSize ? 1 : 2 + Math.floor((pos - firstBatchSize) / batchSize);
      openBatch(number);
      const pending = original ? -1 : queue.findIndex(item => item.word.id === id && outstanding(item));
      const target = pending >= 0 ? pending : queue.findIndex(item => item.word.id === id && !item.isRetry);
      return target >= 0 ? jumpTo(target) : null;
    }

    function recordResult(payload = {}) {
      const curItem = queue[cursor];
      const wordId = payload.wordId || curItem?.word?.id;
      const wordObj = (curItem?.word?.id === wordId ? curItem.word : null)
        || batchUniqueWords.find(w => w.id === wordId)
        || S?.byId?.get?.(wordId);
      if (!wordId || !wordObj) return current();

      const outcome = ['again', 'vague', 'good', 'easy'].includes(payload.outcome) ? payload.outcome : 'good';
      const isClean = outcome === 'good' || outcome === 'easy';
      lastRatedId = wordId;
      const isBackNavRerate = lastOutcomeMap.has(wordId) && !outstanding(curItem);
      const isBufferItem = Boolean(curItem?.isSpacingBuffer && curItem.word.id === wordId);

      if (!isBufferItem) {
        if (isBackNavRerate) {
          const prevOut = lastOutcomeMap.get(wordId);
          if (outcomeCounts[prevOut] > 0) outcomeCounts[prevOut]--;
        } else if (lastOutcomeMap.has(wordId)) {
          priorOutcomes.set(wordId, [...(priorOutcomes.get(wordId) || []), lastOutcomeMap.get(wordId)]);
        }
        outcomeCounts[outcome] = (outcomeCounts[outcome] || 0) + 1;
        lastOutcomeMap.set(wordId, outcome);
      }

      if (!firstTryMap.has(wordId)) {
        firstTryMap.set(wordId, isClean && !payload.wrongInput && !payload.pickedWrongId);
      }

      if (!isClean || payload.wrongInput || payload.pickedWrongId) {
        let entry = missedMap.get(wordId);
        if (!entry) {
          entry = { word: wordObj, outcomes: [], wrongInputs: [], confusedWith: [] };
          missedMap.set(wordId, entry);
        }
        entry.outcomes.push(outcome);
        if (typeof payload.wrongInput === 'string' && payload.wrongInput.trim()) {
          const cleanWrong = payload.wrongInput.trim();
          if (!entry.wrongInputs.includes(cleanWrong)) entry.wrongInputs.push(cleanWrong);
        }
        if (typeof payload.pickedWrongId === 'string' && payload.pickedWrongId) {
          if (!entry.confusedWith.includes(payload.pickedWrongId)) entry.confusedWith.push(payload.pickedWrongId);
        }
      }

      // A revisited spacing card must not cancel its word's actual retry.
      if (!isBufferItem || !isClean) {
        for (let i = queue.length - 1; i > cursor; i--) {
          if (queue[i].word.id === wordId && queue[i].isRetry && !queue[i].isSpacingBuffer) {
            queue.splice(i, 1);
            if (i < highWaterCursor) highWaterCursor = Math.max(cursor, highWaterCursor - 1);
          }
        }
      }
      if (isClean) {
        if (!isBufferItem) {
          clearedSet.add(wordId);
          exhaustedSet.delete(wordId);
        }
      } else if (enableRetries) {
        // Re-rating a previously cleared word as again/vague removes it from clearedSet
        clearedSet.delete(wordId);
        exhaustedSet.delete(wordId);
        const usedRetries = retryCountMap.get(wordId) || 0;
        const effectiveMaxRetries = batchUniqueWords.length <= 1 ? 1 : maxRetries;
        if (usedRetries < effectiveMaxRetries) {
          const nextRetry = usedRetries + 1;
          retryCountMap.set(wordId, nextRetry);
          const gap = outcome === 'again' ? 3 : 6;
          const anchor = isBackNavRerate ? Math.min(queue.length - 1, Math.max(cursor, highWaterCursor - 1)) : cursor;
          let insertAt = Math.min(queue.length, anchor + 1 + gap);
          // Zero-gap echo guard: if failing the tail card of a >=2-word batch, interleave 1 spacing card before retry
          if (insertAt === cursor + 1 && queue.length === cursor + 1 && batchUniqueWords.length >= 2 && !isBufferItem
            && clearedSet.size + exhaustedSet.size === batchUniqueWords.length - 1) {
            const spacer = batchUniqueWords.find(w => w.id !== wordId && missedMap.has(w.id))
              || batchUniqueWords.find(w => w.id !== wordId);
            if (spacer) {
              queue.splice(insertAt, 0, { word: spacer, isRetry: true, isSpacingBuffer: true, retryCount: 0 });
              insertAt++;
            }
          }
          queue.splice(insertAt, 0, { word: wordObj, isRetry: true, isSpacingBuffer: false, retryCount: nextRetry });
        } else {
          // Reached retry cap: mark exhausted separately (never falsely inflate clearedSet!)
          exhaustedSet.add(wordId);
        }
      } else {
        clearedSet.delete(wordId);
        exhaustedSet.add(wordId);
      }

      if (payload.autoAdvance !== false) {
        const next = isBackNavRerate && outstanding(queue[highWaterCursor]) ? highWaterCursor : cursor + 1;
        const buffer = !isClean && queue[next]?.isSpacingBuffer && outstanding(queue[next + 1]);
        // When a jump leaves ungraded cards behind, use them before an immediate retry.
        const wrap = !isClean && queue[next]?.word.id === wordId && next === queue.length - 1;
        cursor = buffer ? next : nextPending(wrap ? 0 : next);
        if (cursor > highWaterCursor) highWaterCursor = cursor;
      }
      return current();
    }

    function forgetResult(wordId) {
      // Ignore stale events after the user has moved to a different word.
      if (!wordId || queue[cursor]?.word.id !== wordId || !firstTryMap.has(wordId)) return false;
      const original = queue.find(item => !item.isRetry && item.word.id === wordId);
      if (!original) return false;

      for (const outcome of [...(priorOutcomes.get(wordId) || []), lastOutcomeMap.get(wordId)]) {
        if (outcomeCounts[outcome] > 0) outcomeCounts[outcome]--;
      }
      if (lastRatedId === wordId) lastRatedId = null;
      for (const records of [clearedSet, exhaustedSet, retryCountMap, firstTryMap, lastOutcomeMap, priorOutcomes, missedMap]) {
        records.delete(wordId);
      }

      // Remove this word's copies and the spacer paired with each tail retry.
      // Preserve all other originals and retries, including the next due card.
      const oldHighWater = highWaterCursor;
      queue = queue.filter((item, i) => {
        const next = queue[i + 1];
        const remove = (item.isRetry && item.word.id === wordId)
          || (item.isSpacingBuffer && next?.isRetry && next.word.id === wordId);
        if (remove && i < oldHighWater) highWaterCursor--;
        return !remove;
      });
      cursor = queue.indexOf(original);
      return true;
    }

    function getProgress() {
      return {
        batchNumber,
        doneUnique: clearedSet.size,
        clearedUnique: clearedSet.size,
        exhaustedUnique: exhaustedSet.size,
        visitedUnique: clearedSet.size + exhaustedSet.size,
        batchTotal: batchUniqueWords.length,
        pendingRetries: countPendingRetries(),
        currentIndex: queue.length ? Math.min(cursor, queue.length - 1) : 0,
        queueLength: queue.length,
        isRetry: Boolean(queue[cursor]?.isRetry),
        isSpacingBuffer: Boolean(queue[cursor]?.isSpacingBuffer),
        isComplete: isBatchComplete()
      };
    }

    function remainingBatches() {
      let count = 0, next = 0, previous = 0;
      if (batchSize) {
        for (let start = 0, n = 1; start < fullPool.length; n++) {
          const size = Math.min(n === 1 ? firstBatchSize : batchSize, fullPool.length - start);
          start += size;
          if (n === batchNumber) continue;
          const saved = savedBatches.get(n);
          const left = saved ? size - saved.cleared.length - saved.exhausted.length : size;
          if (left <= 0) continue;
          count += left;
          if (n > batchNumber) next ||= n;
          else previous ||= n;
        }
      }
      return { count, next: next || (isBatchComplete() && previous) };
    }

    function getSummary() {
      const totalUnique = batchUniqueWords.length;
      const remaining = remainingBatches();
      let firstTryOk = 0;
      for (const ok of firstTryMap.values()) if (ok) firstTryOk++;
      const evaluatedCount = firstTryMap.size || totalUnique;
      const accuracyPct = evaluatedCount > 0 ? Math.round(firstTryOk / evaluatedCount * 100) : 100;
      const durationSec = Math.max(1, Math.round((Date.now() - batchStartedAt) / 1000));
      let promotedUnique = 0;
      for (const out of lastOutcomeMap.values()) {
        if (out === 'good' || out === 'easy') promotedUnique++;
      }
      return {
        batchNumber,
        mode,
        deck,
        totalUnique,
        doneUnique: clearedSet.size,
        clearedUnique: clearedSet.size,
        exhaustedUnique: exhaustedSet.size,
        visitedUnique: clearedSet.size + exhaustedSet.size,
        firstTryOk,
        accuracyPct,
        durationSec,
        counts: { ...outcomeCounts },
        promotedCount: promotedUnique,
        missedItems: [...missedMap.values()],
        hasNextBatch: Boolean(remaining.next),
        remainingPoolCount: remaining.count
      };
    }

    function nextBatch() {
      const { next } = remainingBatches();
      if (!next) return false;
      openBatch(next);
      return true;
    }

    function createMissedDrill(targetMode) {
      const missedWords = [...missedMap.values()].map(m => m.word);
      return createSession({
        pool: missedWords,
        batchSize: missedWords.length || 15,
        mode: targetMode || mode,
        deck: deck || 'missed-drill',
        maxRetriesPerWord: 2,
        enableRetries: true
      });
    }

    function serialize() {
      return {
        v: 1,
        mode,
        deck,
        batchSize,
        maxRetries,
        enableRetries,
        firstBatchSize,
        poolIds: fullPool.map(w => w.id),
        savedBatches: [...savedBatches],
        ...serializeBatch()
      };
    }

    function serializeBatch() {
      return {
        lastRatedId,
        poolCursor,
        batchNumber,
        batchStartedAt,
        cursor,
        highWaterCursor,
        batchWordIds: batchUniqueWords.map(w => w.id),
        queue: queue.map(q => ({
          id: q.word.id,
          isRetry: Boolean(q.isRetry),
          isSpacingBuffer: Boolean(q.isSpacingBuffer),
          retryCount: q.retryCount || 0
        })),
        firstTry: [...firstTryMap.entries()],
        cleared: [...clearedSet],
        exhausted: [...exhaustedSet],
        retryCounts: [...retryCountMap.entries()],
        lastOutcome: [...lastOutcomeMap.entries()],
        priorOutcomes: [...priorOutcomes].map(([id, outcomes]) => [id, [...outcomes]]),
        missed: [...missedMap.values()].map(m => ({
          id: m.word.id,
          outcomes: [...m.outcomes],
          wrongInputs: [...m.wrongInputs],
          confusedWith: [...m.confusedWith]
        })),
        outcomeCounts: { ...outcomeCounts }
      };
    }

    return Object.freeze({
      get mode() { return mode; },
      get deck() { return deck; },
      get batchSize() { return batchSize; },
      current,
      peek,
      neighbor,
      browse,
      step,
      advance,
      jumpTo,
      jumpToWord,
      recordResult,
      forgetResult,
      isBatchComplete,
      getProgress,
      getSummary,
      summary: getSummary,
      nextBatch,
      createMissedDrill,
      serialize
    });
  }

  function restoreSession(snap, poolWords) {
    if (!snap || typeof snap !== 'object' || snap.v !== 1 || !Array.isArray(snap.queue)) return null;
    const poolList = Array.isArray(poolWords) ? poolWords.filter(Boolean) : [];
    const lookup = new Map();
    for (const w of poolList) if (w?.id) lookup.set(w.id, w);
    const resolve = id => lookup.get(id) || findWordById(id) || null;

    const fullPool = Array.isArray(snap.poolIds) && snap.poolIds.length
      ? snap.poolIds.map(resolve).filter(Boolean)
      : poolList;
    if (!fullPool.length) return null;
    const state = decodeBatch(snap, fullPool, resolve);
    if (!state) return null;
    return createSession({
      pool: fullPool,
      batchSize: Number.isFinite(snap.batchSize) ? snap.batchSize : 20,
      mode: snap.mode,
      deck: snap.deck,
      maxRetriesPerWord: snap.maxRetries,
      enableRetries: snap.enableRetries,
      _firstBatchSize: Number.isInteger(snap.firstBatchSize) && snap.firstBatchSize > 0 && snap.firstBatchSize <= snap.batchSize
        ? snap.firstBatchSize : undefined,
      _savedBatches: Array.isArray(snap.savedBatches) ? snap.savedBatches.filter(pair =>
        Array.isArray(pair) && Number.isInteger(pair[0]) && pair[0] !== state.batchNumber && pair[1]?.batchNumber === pair[0]
        && ['queue', 'batchWordIds', 'cleared', 'exhausted'].every(k => Array.isArray(pair[1][k]))) : [],
      _restoredState: state
    });
  }

  function decodeBatch(snap, fullPool, resolve = id => fullPool.find(w => w.id === id)) {
    const batchUniqueWords = Array.isArray(snap.batchWordIds)
      ? snap.batchWordIds.map(resolve).filter(Boolean)
      : [];
    const queue = snap.queue
      .map(q => {
        const w = resolve(q?.id);
        return w ? { word: w, isRetry: Boolean(q.isRetry), isSpacingBuffer: Boolean(q.isSpacingBuffer), retryCount: Math.max(0, Math.floor(q.retryCount || 0)) } : null;
      })
      .filter(Boolean);
    if (!queue.length || !batchUniqueWords.length) return null;

    const cursor = clamp(Math.floor(snap.cursor || 0), 0, queue.length);
    const highWaterCursor = clamp(Math.floor(snap.highWaterCursor ?? cursor), cursor, queue.length);
    const missedMap = new Map();
    if (Array.isArray(snap.missed)) {
      for (const m of snap.missed) {
        const w = resolve(m?.id);
        if (!w) continue;
        missedMap.set(w.id, {
          word: w,
          outcomes: Array.isArray(m.outcomes) ? m.outcomes.filter(x => typeof x === 'string') : [],
          wrongInputs: Array.isArray(m.wrongInputs) ? m.wrongInputs.filter(x => typeof x === 'string') : [],
          confusedWith: Array.isArray(m.confusedWith) ? m.confusedWith.filter(x => typeof x === 'string') : []
        });
      }
    }

    const lastOutcomeMap = new Map(Array.isArray(snap.lastOutcome) ? snap.lastOutcome.filter(p => Array.isArray(p) && typeof p[0] === 'string') : []);
    const outcomeCounts = Object.assign({ good: 0, easy: 0, vague: 0, again: 0 }, snap.outcomeCounts && typeof snap.outcomeCounts === 'object' ? snap.outcomeCounts : {});
    const priorOutcomes = new Map();
    if (Array.isArray(snap.priorOutcomes)) {
      for (const pair of snap.priorOutcomes) {
        if (Array.isArray(pair) && lastOutcomeMap.has(pair[0]) && Array.isArray(pair[1])) {
          priorOutcomes.set(pair[0], pair[1].filter(x => typeof x === 'string'));
        }
      }
    } else {
      // Older v1 snapshots combined retries and replaced ratings in missed[].
      // Recover prior attempts only when the totals corroborate the attribution.
      const extra = { ...outcomeCounts };
      for (const outcome of lastOutcomeMap.values()) extra[outcome]--;
      const candidates = new Map();
      for (const [id, miss] of missedMap) {
        const history = [...miss.outcomes];
        if (history.at(-1) === lastOutcomeMap.get(id)) history.pop();
        for (const outcome of history) {
          if (!candidates.has(outcome)) candidates.set(outcome, []);
          candidates.get(outcome).push(id);
        }
      }
      for (const [outcome, ids] of candidates) {
        if (ids.length !== extra[outcome]) continue;
        for (const id of ids) priorOutcomes.set(id, [...(priorOutcomes.get(id) || []), outcome]);
      }
    }
    return {
      lastRatedId: snap.lastRatedId || null,
      poolCursor: clamp(Math.floor(snap.poolCursor || batchUniqueWords.length), 0, fullPool.length),
      batchNumber: Math.max(1, Math.floor(snap.batchNumber || 1)),
      batchStartedAt: Number.isFinite(snap.batchStartedAt) ? snap.batchStartedAt : Date.now(),
      batchUniqueWords,
      queue,
      cursor,
      highWaterCursor,
      firstTryMap: new Map(Array.isArray(snap.firstTry) ? snap.firstTry.filter(p => Array.isArray(p) && typeof p[0] === 'string') : []),
      clearedSet: new Set(Array.isArray(snap.cleared) ? snap.cleared.filter(x => typeof x === 'string') : []),
      exhaustedSet: new Set(Array.isArray(snap.exhausted) ? snap.exhausted.filter(x => typeof x === 'string') : []),
      retryCountMap: new Map(Array.isArray(snap.retryCounts) ? snap.retryCounts.filter(p => Array.isArray(p) && typeof p[0] === 'string') : []),
      lastOutcomeMap,
      priorOutcomes,
      missedMap,
      outcomeCounts
    };
  }

  // ================= 3. SPELLING EQUIVALENCE, DIFF & ROOT-SAFE CLOZE TOKENIZER =================
  // Symmetric IELTS British <-> American word dictionary
  const SYMMETRIC_UK_US_PAIRS = [
    ['plough', 'plow'], ['ploughs', 'plows'], ['ploughed', 'plowed'], ['ploughing', 'plowing'],
    ['mould', 'mold'], ['moulds', 'molds'], ['moulded', 'molded'], ['moulding', 'molding'], ['mouldy', 'moldy'],
    ['smoulder', 'smolder'], ['smouldering', 'smoldering'], ['moult', 'molt'], ['moulting', 'molting'],
    ['artefact', 'artifact'], ['artefacts', 'artifacts'],
    ['grey', 'gray'], ['greyish', 'grayish'],
    ['sulphur', 'sulfur'], ['sulphuric', 'sulfuric'], ['sulphate', 'sulfate'],
    ['aluminium', 'aluminum'],
    ['sceptic', 'skeptic'], ['sceptics', 'skeptics'], ['sceptical', 'skeptical'], ['scepticism', 'skepticism'],
    ['manoeuvre', 'maneuver'], ['manoeuvres', 'maneuvers'], ['manoeuvred', 'maneuvered'], ['manoeuvring', 'maneuvering'],
    ['jewellery', 'jewelry'],
    ['programme', 'program'], ['programmes', 'programs'],
    ['catalogue', 'catalog'], ['catalogues', 'catalogs'], ['catalogued', 'cataloged'], ['cataloguing', 'cataloging'],
    ['dialogue', 'dialog'], ['dialogues', 'dialogs'], ['monologue', 'monolog'], ['prologue', 'prolog'], ['epilogue', 'epilog'], ['analogue', 'analog'],
    ['archaeology', 'archeology'], ['archaeological', 'archeological'], ['archaeologist', 'archeologist'],
    ['aesthetic', 'esthetic'], ['aesthetics', 'esthetics'], ['anaesthetic', 'anesthetic'], ['anaesthesia', 'anesthesia'],
    ['encyclopaedia', 'encyclopedia'], ['paediatric', 'pediatric'], ['orthopaedic', 'orthopedic'],
    ['diarrhoea', 'diarrhea'], ['foetus', 'fetus'], ['oestrogen', 'estrogen'], ['amoeba', 'ameba'], ['medieval', 'mediaeval'],
    ['enrol', 'enroll'], ['enrols', 'enrolls'], ['enrolment', 'enrollment'], ['enrolments', 'enrollments'],
    ['fulfil', 'fulfill'], ['fulfils', 'fulfills'], ['fulfilment', 'fulfillment'],
    ['instal', 'install'], ['instalment', 'installment'], ['instalments', 'installments'],
    ['distil', 'distill'], ['instil', 'instill'], ['appal', 'appall'],
    ['skilful', 'skillful'], ['skilfully', 'skillfully'], ['wilful', 'willful'], ['wilfully', 'willfully'],
    ['counsellor', 'counselor'], ['counsellors', 'counselors'], ['counselling', 'counseling'], ['counselled', 'counseled'],
    ['traveller', 'traveler'], ['travellers', 'travelers'], ['travelling', 'traveling'], ['travelled', 'traveled'],
    ['marvellous', 'marvelous'], ['marvellously', 'marvelously'], ['woollen', 'woolen'],
    ['defence', 'defense'], ['offence', 'offense'], ['pretence', 'pretense'],
    ['licence', 'license'], ['licences', 'licenses'], ['practise', 'practice'],
    ['analyse', 'analyze'], ['analyses', 'analyzes'], ['analysed', 'analyzed'], ['analysing', 'analyzing'],
    ['paralyse', 'paralyze'], ['paralysed', 'paralyzed'], ['paralysing', 'paralyzing'], ['catalyse', 'catalyze'],
    ['fibre', 'fiber'], ['fibres', 'fibers'],
    ['centre', 'center'], ['centres', 'centers'], ['centred', 'centered'],
    ['theatre', 'theater'], ['theatres', 'theaters'],
    ['metre', 'meter'], ['metres', 'meters'], ['kilometre', 'kilometer'], ['centimetre', 'centimeter'], ['millimetre', 'millimeter'],
    ['litre', 'liter'], ['litres', 'liters'],
    ['calibre', 'caliber'], ['spectre', 'specter'], ['sombre', 'somber'], ['lustre', 'luster'], ['meagre', 'meager'], ['sabre', 'saber'],
    ['pyjamas', 'pajamas'], ['moustache', 'mustache'], ['omelette', 'omelet'], ['aeroplane', 'airplane'], ['aeroplanes', 'airplanes'],
    ['yoghurt', 'yogurt'], ['yoghurts', 'yogurts'],
    ['acknowledgement', 'acknowledgment'], ['judgement', 'judgment'], ['ageing', 'aging'],
    ['inquire', 'enquire'], ['inquires', 'enquires'], ['inquired', 'enquired'], ['inquiring', 'enquiring'],
    ['inquiry', 'enquiry'], ['inquiries', 'enquiries'],
    ['despatch', 'dispatch'], ['despatches', 'dispatches'], ['despatched', 'dispatched'], ['despatching', 'dispatching'],
    ['barbecue', 'barbeque'], ['barbecues', 'barbeques'], ['barbecuing', 'barbequing'],
    ['disc', 'disk'], ['discs', 'disks'],
    ['whisky', 'whiskey'], ['whiskies', 'whiskeys'],
    ['axe', 'ax'],
    ['cosy', 'cozy'], ['speciality', 'specialty'], ['mollusc', 'mollusk'], ['doughnut', 'donut'],
    ['cypher', 'cipher'], ['furore', 'furor'], ['leukaemia', 'leukemia'], ['anaemia', 'anemia'],
    ['haemoglobin', 'hemoglobin'], ['haemorrhage', 'hemorrhage'], ['palaeontology', 'paleontology'],
    ['oedema', 'edema'], ['oesophagus', 'esophagus'], ['councillor', 'councilor'],
    // Standard IELTS closed / hyphenated / spaced compound spelling equivalents
    ['cooperate', 'co-operate'], ['cooperates', 'co-operates'], ['cooperated', 'co-operated'], ['cooperating', 'co-operating'],
    ['coordinate', 'co-ordinate'], ['coordinates', 'co-ordinates'], ['coordinated', 'co-ordinated'], ['coordinating', 'co-ordinating'],
    ['well-being', 'wellbeing'], ['make-up', 'makeup'], ['lay-off', 'layoff'], ['lay-offs', 'layoffs'],
    ['health care', 'healthcare'], ['e-mail', 'email'], ['on-line', 'online'], ['carry-on', 'carryon']
  ];

  // Directional UK -> US only (prevents polluting US/shared words like 'story', 'tire', 'check', 'draft', 'curb' with unrelated UK meanings!)
  const DIRECTIONAL_UK_TO_US = new Map([
    ['storey', ['story']], ['storeys', ['stories']],
    ['tyre', ['tire']], ['tyres', ['tires']],
    ['cheque', ['check']], ['cheques', ['checks']],
    ['draught', ['draft']], ['draughts', ['drafts']], ['draughty', ['drafty']],
    ['kerb', ['curb']], ['kerbs', ['curbs']]
  ]);

  const SYM_VARIANT_MAP = new Map();
  for (const [uk, us] of SYMMETRIC_UK_US_PAIRS) {
    if (!SYM_VARIANT_MAP.has(uk)) SYM_VARIANT_MAP.set(uk, new Set());
    if (!SYM_VARIANT_MAP.has(us)) SYM_VARIANT_MAP.set(us, new Set());
    SYM_VARIANT_MAP.get(uk).add(us);
    SYM_VARIANT_MAP.get(us).add(uk);
  }

  // Words ending in -our that must NEVER become -or
  const NON_OUR_OR = new Set([
    'our', 'ours', 'your', 'yours', 'hour', 'hours', 'four', 'fours', 'pour', 'pours', 'poured', 'pouring',
    'downpour', 'downpours', 'outpour', 'tour', 'tours', 'toured', 'touring', 'detour', 'detours', 'contour', 'contours',
    'sour', 'sours', 'soured', 'souring', 'devour', 'devours', 'devoured', 'devouring', 'flour', 'flours', 'velour', 'dinosaur', 'dinosaurs', 'paramour'
  ]);

  // Words ending in -ise/-ising/-ised that are invariant in BOTH UK & US English (never -ize!)
  const NON_IZE_BASES = new Set([
    'advise', 'advertise', 'arise', 'bruise', 'chastise', 'circumcise', 'clockwise', 'compromise', 'comprise',
    'cruise', 'demise', 'despise', 'devise', 'disguise', 'enterprise', 'excise', 'exercise', 'expertise',
    'franchise', 'guise', 'improvise', 'incise', 'likewise', 'merchandise', 'otherwise', 'paradise', 'poise',
    'praise', 'precise', 'premise', 'promise', 'raise', 'revise', 'rise', 'sunrise', 'supervise', 'surmise',
    'surprise', 'televise', 'tortoise', 'turquoise', 'wise', 'unwise'
  ]);

  // Words ending in -ize/-izing/-ized that are invariant in BOTH UK & US English (never -ise!)
  const NON_ISE_FROM_IZE_BASES = new Set([
    'size', 'downsize', 'oversize', 'resize', 'undersize', 'outsize', 'midsize', 'capsize', 'prize', 'seize'
  ]);

  const NON_IZE_PREFIXES = ['counter', 'under', 'super', 'inter', 'anti', 'over', 'self', 'non', 'dis', 'mis', 'pre', 'sub', 'out', 'un', 'in', 'im', 're', 'de', 'co'];

  function hasNonIzeBase(baseIse) {
    if (NON_IZE_BASES.has(baseIse)) return true;
    for (const pre of NON_IZE_PREFIXES) {
      if (baseIse.startsWith(pre) && baseIse.length - pre.length >= 4) {
        if (NON_IZE_BASES.has(baseIse.slice(pre.length))) return true;
      }
    }
    return false;
  }

  function hasNonIseBase(baseIze) {
    if (NON_ISE_FROM_IZE_BASES.has(baseIze)) return true;
    for (const pre of NON_IZE_PREFIXES) {
      if (baseIze.startsWith(pre) && baseIze.length - pre.length >= 4) {
        if (NON_ISE_FROM_IZE_BASES.has(baseIze.slice(pre.length))) return true;
      }
    }
    return false;
  }

  function isBogusIseIzeVariant(canonWord, candidateAlt) {
    const cLow = String(canonWord || '').trim().toLowerCase();
    const aLow = String(candidateAlt || '').trim().toLowerCase();
    if (!cLow || !aLow || cLow === aLow) return false;
    const iseM = cLow.match(/^([a-z]{2,})is(e|es|ed|ing|er|ers)$/);
    if (iseM && aLow === iseM[1] + 'iz' + iseM[2]) {
      const baseIse = iseM[1] + 'ise';
      if (hasNonIzeBase(baseIse) || hasNonIzeBase(cLow)) return true;
    }
    const izeM = cLow.match(/^([a-z]{2,})iz(e|es|ed|ing|er|ers)$/);
    if (izeM && aLow === izeM[1] + 'is' + izeM[2]) {
      const baseIze = izeM[1] + 'ize';
      if (hasNonIseBase(baseIze) || hasNonIseBase(cLow)) return true;
    }
    return false;
  }

  // Multi-syllable unstressed -l stems that double 'l' in UK vs single 'l' in US
  const UK_US_DOUBLE_L_STEMS = new Set([
    'travel', 'cancel', 'model', 'label', 'signal', 'counsel', 'marvel', 'quarrel',
    'tunnel', 'pedal', 'fuel', 'dial', 'equal', 'rival', 'channel', 'funnel', 'level', 'parcel', 'patrol'
  ]);

  function matchCasePattern(source, target) {
    if (!source || !target) return target;
    if (source === source.toUpperCase() && /[A-Z]/.test(source)) return target.toUpperCase();
    if (source[0] === source[0].toUpperCase() && source.slice(1) === source.slice(1).toLowerCase()) {
      return target[0].toUpperCase() + target.slice(1);
    }
    return target;
  }

  function tokenUkUsVariants(token) {
    const clean = String(token || '').trim();
    if (!clean) return [];
    const low = clean.toLowerCase();
    const out = new Set([clean]);
    const push = v => { if (v) out.add(matchCasePattern(clean, v)); };

    if (SYM_VARIANT_MAP.has(low)) {
      for (const alt of SYM_VARIANT_MAP.get(low)) push(alt);
    }
    if (DIRECTIONAL_UK_TO_US.has(low)) {
      for (const alt of DIRECTIONAL_UK_TO_US.get(low)) push(alt);
    }

    // 1. -our <-> -or (+ prefixes & suffixes: unfavourable/unfavorable, behavioural/behavioral, etc.)
    if (!NON_OUR_OR.has(low) && low.length >= 5) {
      const ourMatch = low.match(/^([a-z]{2,})our(s|ed|ing|able|ably|al|ally|er|ers|ite|ites|ful|less|hood|ism|ist|ists)?$/);
      if (ourMatch && !NON_OUR_OR.has(ourMatch[1] + 'our')) {
        push(ourMatch[1] + 'or' + (ourMatch[2] || ''));
      }
      const orMatch = low.match(/^((?:un|dis|mis|re|multi|water|off|bi|tri|inter|non|over|under|de)?(?:vap|col|behavi|fav|flav|harb|lab|hon|hum|rum|od|tum|vig|rig|val|cand|clam|demean|ferv|ranc|sav|neighb|parl|arm|endeav|savi|splend|glam|arb|ard))or(s|ed|ing|able|ably|al|ally|er|ers|ite|ites|ful|less|hood|ism|ist|ists)?$/);
      if (orMatch) {
        push(orMatch[1] + 'our' + (orMatch[2] || ''));
      }
    }

    // 2. -ise/-isation/-ising/-ised/-iser <-> -ize/-ization/-izing/-ized/-izer (prefix-safe blocklist)
    if (low.length >= 5) {
      const iseMatch = low.match(/^([a-z]{3,})is(e|es|ed|ing|er|ers|ation|ations|able)$/);
      if (iseMatch) {
        const baseIse = iseMatch[1] + 'ise';
        if (!hasNonIzeBase(baseIse) && !hasNonIzeBase(low)) {
          push(iseMatch[1] + 'iz' + iseMatch[2]);
        }
      }
      const izeMatch = low.match(/^([a-z]{3,})iz(e|es|ed|ing|er|ers|ation|ations|able)$/);
      if (izeMatch) {
        const baseIse = izeMatch[1] + 'ise';
        const baseIze = izeMatch[1] + 'ize';
        if (!hasNonIzeBase(baseIse) && !hasNonIseBase(baseIze) && !hasNonIseBase(low)) {
          push(izeMatch[1] + 'is' + izeMatch[2]);
        }
      }
    }

    // 3. Multi-syllable unstressed -ll- <-> -l- (travelling <-> traveling)
    const llMatch = low.match(/^([a-z]{3,}l)l(ed|ing|er|ers|ous)$/);
    if (llMatch && UK_US_DOUBLE_L_STEMS.has(llMatch[1])) {
      push(llMatch[1] + llMatch[2]);
    }
    const singleLMatch = low.match(/^([a-z]{3,}l)(ed|ing|er|ers|ous)$/);
    if (singleLMatch && UK_US_DOUBLE_L_STEMS.has(singleLMatch[1])) {
      push(singleLMatch[1] + 'l' + singleLMatch[2]);
    }

    return [...out];
  }

  const activeVariantLookups = new Set();

  function getAcceptedVariants(headword, extraAlts = []) {
    const canon = String(headword || '').trim();
    if (!canon) return [];
    const seen = new Set();
    const out = [];
    const add = s => {
      const v = String(s || '').trim().replace(/\s+/g, ' ');
      const k = v.toLowerCase();
      if (!v || seen.has(k)) return;
      seen.add(k);
      out.push(v);
    };
    add(canon);

    // Check whole-headword symmetric/directional compound equivalents first (e.g. well-being <-> wellbeing, health care <-> healthcare)
    const wholeLow = canon.toLowerCase();
    if (SYM_VARIANT_MAP.has(wholeLow)) {
      for (const alt of SYM_VARIANT_MAP.get(wholeLow)) add(matchCasePattern(canon, alt));
    }
    if (DIRECTIONAL_UK_TO_US.has(wholeLow)) {
      for (const alt of DIRECTIONAL_UK_TO_US.get(wholeLow)) add(matchCasePattern(canon, alt));
    }

    // Support compound words separated by space or hyphen (e.g. high-definition, well-known, eco-friendly)
    const parts = canon.split(/([\s\-]+)/);
    if (parts.length === 1) {
      for (const v of tokenUkUsVariants(canon)) add(v);
    } else {
      let combos = [''];
      for (const part of parts) {
        if (/^[\s\-]+$/.test(part)) {
          combos = combos.map(c => c + part);
        } else {
          const alts = tokenUkUsVariants(part);
          const next = [];
          for (const c of combos) {
            for (const a of alts) {
              if (next.length < 16) next.push(c + a);
            }
          }
          combos = next;
        }
      }
      for (const c of combos) add(c);
    }

    // Pull raw lexicon alt spellings directly with re-entrancy guard (never calling S.altSpellingsOf)
    const lookupKey = canon.toLowerCase();
    if (!activeVariantLookups.has(lookupKey)) {
      activeVariantLookups.add(lookupKey);
      try {
        const wObj = findWordByLower(lookupKey);
        if (wObj) {
          for (const a of getAltSpellings(wObj)) add(a);
        }
      } finally {
        activeVariantLookups.delete(lookupKey);
      }
    }
    if (Array.isArray(extraAlts)) {
      for (const a of extraAlts) {
        if (!isBogusIseIzeVariant(canon, a)) add(a);
      }
    }
    return out;
  }

  // Pure grammatical inflections for exact Cloze target blanking (maskRootStems: false) & inflection grading
  const IRREGULAR_INFLECTIONS = {
    goose: ['geese'], foot: ['feet'], tooth: ['teeth'], mouse: ['mice'], louse: ['lice'],
    man: ['men'], woman: ['women'], child: ['children'], ox: ['oxen'], person: ['people', 'persons'],
    datum: ['data'], medium: ['media'], criterion: ['criteria'], criteria: ['criterion'], phenomenon: ['phenomena'],
    fungus: ['fungi'], alga: ['algae'], cactus: ['cacti'], radius: ['radii'],
    nucleus: ['nuclei'], syllabus: ['syllabi'], focus: ['foci'], stimulus: ['stimuli'], alumnus: ['alumni'],
    analysis: ['analyses'], basis: ['bases'], crisis: ['crises'], thesis: ['theses'],
    hypothesis: ['hypotheses'], axis: ['axes'], oasis: ['oases'],
    die: ['dying'], lie: ['lying', 'lain', 'lay'], tie: ['tying'], vie: ['vying'],
    volcano: ['volcanic'], tribe: ['tribal'],
    // Irregular stem-changing English verbs frequently inflected in IELTS example sentences
    arise: ['arose', 'arisen'], awake: ['awoke', 'awoken'],
    bear: ['bore', 'borne', 'born'], beat: ['beaten'], become: ['became'],
    begin: ['began', 'begun'], bend: ['bent'], bind: ['bound'], bite: ['bit', 'bitten'],
    bleed: ['bled'], blow: ['blew', 'blown'], break: ['broke', 'broken'], breed: ['bred'],
    bring: ['brought'], build: ['built'], rebuild: ['rebuilt'], burn: ['burnt'],
    buy: ['bought'], catch: ['caught'], choose: ['chose', 'chosen'], cling: ['clung'],
    come: ['came'], overcome: ['overcame'], creep: ['crept'], deal: ['dealt'],
    dig: ['dug'], draw: ['drew', 'drawn'], withdraw: ['withdrew', 'withdrawn'],
    dream: ['dreamt'], drink: ['drank', 'drunk'], drive: ['drove', 'driven'],
    eat: ['ate', 'eaten'], fall: ['fell', 'fallen'], feed: ['fed'], feel: ['felt'],
    fight: ['fought'], find: ['found'], flee: ['fled'], fling: ['flung'],
    fly: ['flew', 'flown'], forbid: ['forbade', 'forbad', 'forbidden'],
    forget: ['forgot', 'forgotten'], forgive: ['forgave', 'forgiven'],
    forsake: ['forsook', 'forsaken'], freeze: ['froze', 'frozen'],
    get: ['got', 'gotten'],
    give: ['gave', 'given'], go: ['went', 'gone'], undergo: ['underwent', 'undergone'],
    grind: ['ground'], grow: ['grew', 'grown'], hang: ['hung'], hear: ['heard'],
    hide: ['hid', 'hidden'], hold: ['held'], uphold: ['upheld'], withhold: ['withheld'],
    keep: ['kept'], kneel: ['knelt'], know: ['knew', 'known'],
    lay: ['laid'], lead: ['led'], mislead: ['misled'], leap: ['leapt'],
    learn: ['learnt'], leave: ['left'], lend: ['lent'], light: ['lit'],
    lose: ['lost'], make: ['made'], mean: ['meant'], meet: ['met'],
    mistake: ['mistook', 'mistaken'], overtake: ['overtook', 'overtaken'],
    pay: ['paid'], repay: ['repaid'], ride: ['rode', 'ridden'], ring: ['rang', 'rung'],
    rise: ['rose', 'risen'], run: ['ran'], say: ['said'], see: ['saw', 'seen'],
    foresee: ['foresaw', 'foreseen'], seek: ['sought'], sell: ['sold'], send: ['sent'],
    shake: ['shook', 'shaken'], shine: ['shone'], shoot: ['shot'], show: ['shown'],
    shrink: ['shrank', 'shrunk', 'shrunken'], sing: ['sang', 'sung'],
    sink: ['sank', 'sunk', 'sunken'], sit: ['sat'], sleep: ['slept'],
    slide: ['slid'], sling: ['slung'], smell: ['smelt'], sow: ['sown'],
    speak: ['spoke', 'spoken'], speed: ['sped'], spell: ['spelt'],
    spend: ['spent'], spill: ['spilt'], spin: ['spun'], spit: ['spat'],
    spoil: ['spoilt'], spring: ['sprang', 'sprung'],
    stand: ['stood'], understand: ['understood'], misunderstand: ['misunderstood'], withstand: ['withstood'],
    steal: ['stole', 'stolen'], stick: ['stuck'], sting: ['stung'], stink: ['stank', 'stunk'],
    stride: ['strode', 'stridden'], strike: ['struck', 'stricken'], string: ['strung'],
    strive: ['strove', 'striven'], swear: ['swore', 'sworn'], sweep: ['swept'],
    swell: ['swollen'], swim: ['swam', 'swum'], swing: ['swung'],
    take: ['took', 'taken'], undertake: ['undertook', 'undertaken'],
    teach: ['taught'], tear: ['tore', 'torn'], tell: ['told'], retell: ['retold'],
    think: ['thought'], thrive: ['throve', 'thriven'], throw: ['threw', 'thrown'],
    tread: ['trod', 'trodden'], wake: ['woke', 'woken'], wear: ['wore', 'worn'],
    weave: ['wove', 'woven'], weep: ['wept'], win: ['won'],
    wind: ['wound'], unwind: ['unwound'], wring: ['wrung'], write: ['wrote', 'written'], rewrite: ['rewrote', 'rewritten']
  };

  // Same-root derivational families strictly for anti-spoiler masking (maskRootStems: true on definitionEn & notes)
  const ROOT_SPOILER_FAMILIES = {
    nucleus: ['nuclear'], nuclear: ['nucleus', 'nuclei'],
    die: ['dead', 'death'], death: ['die', 'dead', 'dying'],
    destroy: ['destruction', 'destructive'], destructive: ['destroy', 'destroyed', 'destroying', 'destruction', 'destruct'],
    destruct: ['destroy', 'destruction', 'destructive'],
    divide: ['divided', 'dividing', 'division', 'divisor', 'dividend'],
    dividend: ['divide', 'divided', 'division', 'divisor'],
    African: ['Africa'], European: ['Europe'], Arabian: ['Arabia'], Russian: ['Russia'],
    Greek: ['Greece'], Indian: ['India'], Asian: ['Asia'], Australian: ['Australia'],
    Canadian: ['Canada'], Italian: ['Italy'], Roman: ['Rome'], British: ['Britain'],
    wooden: ['wood', 'woods'], woollen: ['wool'], woolen: ['wool'], golden: ['gold'],
    natural: ['nature'], seasonal: ['season', 'seasons'], musical: ['music'],
    forestry: ['forest', 'forests'], electronics: ['electronic', 'electron'], electron: ['electronic', 'electronics'],
    sandy: ['sand', 'sands'], stony: ['stone', 'stones'], snowy: ['snow', 'snowfall', 'snows'],
    muddy: ['mud'], stormy: ['storm', 'storms'], spicy: ['spice', 'spices'],
    foggy: ['fog'], sunny: ['sun'], windy: ['wind', 'winds'], cloudy: ['cloud', 'clouds'], rainy: ['rain', 'rains'],
    salty: ['salt'], noisy: ['noise', 'noises'], risky: ['risk', 'risks'], dirty: ['dirt'],
    healthy: ['health'], wealthy: ['wealth'], guilty: ['guilt'], greedy: ['greed'],
    angry: ['anger'], hungry: ['hunger'], thirsty: ['thirst'],
    furnish: ['furniture'], speech: ['speak', 'spoke', 'spoken'],
    high: ['height'], long: ['length'], strong: ['strength'], wide: ['width'], deep: ['depth'],
    magnet: ['magnetic', 'magnetism'], magnetic: ['magnet', 'magnets'],
    doctor: ['doctorate'], office: ['official', 'officials'],
    stair: ['staircase', 'staircases', 'stairs', 'stairway'], staircase: ['stair', 'stairs'],
    bombard: ['bomb', 'bombs', 'bombing'],
    kneel: ['knee', 'knees'], movie: ['moving', 'move'],
    equation: ['equal', 'equate', 'equates'],
    medical: ['medicine', 'medicines'], vaccinate: ['vaccine', 'vaccines'],
    differentiate: ['different', 'difference', 'differences'],
    Portuguese: ['Portugal'], Chinese: ['China'], Japanese: ['Japan'], Vietnamese: ['Vietnam'],
    Marxism: ['Marx'], energetic: ['energy'], spacious: ['space'],
    commentator: ['comment', 'comments', 'commenting'],
    questionnaire: ['question', 'questions'],
    productive: ['produce', 'produces', 'producing', 'produced', 'product', 'products'],
    descendant: ['descend', 'descended', 'descending', 'descends'],
    hybridisation: ['hybrid', 'hybrids'], hybridization: ['hybrid', 'hybrids'],
    laughter: ['laugh', 'laughing', 'laughed', 'laughs'],
    youngster: ['young', 'younger', 'youngest'],
    housewife: ['house', 'household', 'wife'],
    workaholic: ['work', 'works', 'working'],
    trustworthy: ['trust', 'trusted', 'trusting', 'worthy'],
    electron: ['electric', 'electrical', 'electricity', 'electronic', 'electronics'],
    fireman: ['fire', 'fires'], haircut: ['hair', 'cut', 'cutting', 'hairstyle'],
    overall: ['over']
  };

  function generateRegularInflections(word) {
    const w = String(word || '').trim();
    const wl = w.toLowerCase();
    const out = new Set([wl]);
    if (!wl || wl.includes(' ') || wl.length < 2) return [...out];
    out.add(wl + 's');
    out.add(wl + "'s");
    out.add(wl + 'es');
    out.add(wl + 'd');
    out.add(wl + 'ed');
    out.add(wl + 'ing');
    out.add(wl + 'ly');
    out.add(wl + 'er');
    out.add(wl + 'ers');
    out.add(wl + 'est');
    if (/[^aeiou]y$/.test(wl) && wl.length >= 3) {
      const stem = wl.slice(0, -1);
      ['ies', 'ied', 'ier', 'iers', 'iest', 'ily'].forEach(suf => out.add(stem + suf));
    }
    if (wl.endsWith('e') && wl.length >= 4) {
      const stem = wl.slice(0, -1);
      ['ing', 'ed', 'er', 'ers', 'est', 'or', 'ors', 'able', 'ation', 'ations'].forEach(suf => out.add(stem + suf));
    }
    if (/^[a-z]*[aeiou][bdfgklmnprstvz]$/.test(wl) && wl.length >= 3 && wl.length <= 7) {
      const last = wl[wl.length - 1];
      ['ed', 'ing', 'er', 'est'].forEach(suf => out.add(wl + last + suf));
    }
    if (wl.endsWith('f') && wl.length >= 3) out.add(wl.slice(0, -1) + 'ves');
    if (wl.endsWith('fe') && wl.length >= 3) out.add(wl.slice(0, -2) + 'ves');
    const irreg = IRREGULAR_INFLECTIONS[w] || IRREGULAR_INFLECTIONS[wl];
    if (irreg) irreg.forEach(x => out.add(x.toLowerCase()));
    return [...out];
  }

  // Optimal String Alignment (Damerau-Levenshtein) with full operation backtrace
  const VOWELS = new Set(['a', 'e', 'i', 'o', 'u', 'y']);

  function computeDiffOps(expectedStr, actualStr) {
    const exp = String(expectedStr || '');
    const act = String(actualStr || '');
    const el = exp.toLowerCase();
    const al = act.toLowerCase();
    const m = el.length;
    const n = al.length;

    const dp = Array.from({ length: m + 1 }, () => new Float64Array(n + 1));
    const bt = Array.from({ length: m + 1 }, () => new Uint8Array(n + 1));
    // bt codes: 1=ok, 2=sub, 3=missing(del from exp), 4=extra(ins in act), 5=swap

    for (let i = 1; i <= m; i++) { dp[i][0] = i; bt[i][0] = 3; }
    for (let j = 1; j <= n; j++) { dp[0][j] = j; bt[0][j] = 4; }

    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        if (el[i - 1] === al[j - 1]) {
          dp[i][j] = dp[i - 1][j - 1];
          bt[i][j] = 1;
        } else {
          // Slightly favor aligning vowels with vowels so backtrace produces human-intuitive diagnostics
          const bothVowels = VOWELS.has(el[i - 1]) && VOWELS.has(al[j - 1]);
          const subCost = dp[i - 1][j - 1] + (bothVowels ? 0.92 : 1.0);
          const delCost = dp[i - 1][j] + 1.0; // missing in actual
          const insCost = dp[i][j - 1] + 1.0; // extra in actual

          let best = subCost;
          let code = 2;
          if (delCost < best) { best = delCost; code = 3; }
          if (insCost < best) { best = insCost; code = 4; }

          if (i > 1 && j > 1 && el[i - 1] === al[j - 2] && el[i - 2] === al[j - 1]) {
            const swapCost = dp[i - 2][j - 2] + 0.88;
            if (swapCost <= best) {
              best = swapCost;
              code = 5;
            }
          }
          dp[i][j] = best;
          bt[i][j] = code;
        }
      }
    }

    const ops = [];
    let i = m, j = n;
    while (i > 0 || j > 0) {
      const code = bt[i][j];
      if (code === 1) {
        ops.push({ op: 'ok', expected: exp[i - 1], actual: act[j - 1] });
        i--; j--;
      } else if (code === 5) {
        ops.push({ op: 'swap', expected: exp.slice(i - 2, i), actual: act.slice(j - 2, j) });
        i -= 2; j -= 2;
      } else if (code === 2) {
        ops.push({ op: 'sub', expected: exp[i - 1], actual: act[j - 1] });
        i--; j--;
      } else if (code === 3) {
        ops.push({ op: 'missing', expected: exp[i - 1] });
        i--;
      } else {
        ops.push({ op: 'extra', actual: act[j - 1] });
        j--;
      }
    }
    ops.reverse();
    return { distance: dp[m][n], ops };
  }

  function classifySpellingError(expected, actual, ops) {
    if (!actual) return { errorCategory: 'empty', errorLabel: '未输入拼写' };
    const errs = ops.filter(o => o.op !== 'ok');
    if (!errs.length) return { errorCategory: '', errorLabel: '' };

    // Prevent gross mismatches (e.g. "zz" or "xxxxxx" vs "accommodation") from receiving narrow micro-diagnostics
    if (errs.length > Math.max(2, Math.floor(expected.length * 0.45))) {
      return { errorCategory: 'other', errorLabel: '拼写字母偏差' };
    }

    if (errs.length <= 2 && errs.some(o => o.op === 'swap')) {
      return { errorCategory: 'transposition', errorLabel: '相邻字母颠倒' };
    }

    // Check doubled consonant omission or over-doubling (gated on errs.length <= 2)
    if (errs.length <= 2) {
      for (let idx = 0; idx < ops.length; idx++) {
        const o = ops[idx];
        if (o.op === 'missing' && o.expected && !VOWELS.has(o.expected.toLowerCase())) {
          const ch = o.expected.toLowerCase();
          const prevCh = (ops[idx - 1]?.expected || '').toLowerCase();
          const nextCh = (ops[idx + 1]?.expected || '').toLowerCase();
          if (ch === prevCh || ch === nextCh) {
            return { errorCategory: 'double-consonant', errorLabel: '双写辅音漏写' };
          }
        }
        if (o.op === 'extra' && o.actual && !VOWELS.has(o.actual.toLowerCase())) {
          const ch = o.actual.toLowerCase();
          const prevCh = (ops[idx - 1]?.actual || '').toLowerCase();
          const nextCh = (ops[idx + 1]?.actual || '').toLowerCase();
          if (ch === prevCh || ch === nextCh) {
            return { errorCategory: 'double-consonant', errorLabel: '辅音误作双写' };
          }
        }
      }
    }

    // Position-aware silent-letter omission heuristics (excludes pronounced digraphs ch/th & checks exact missing index)
    if (errs.length === 1 && errs[0].op === 'missing') {
      const miss = (errs[0].expected || '').toLowerCase();
      const lowExp = expected.toLowerCase();
      let pos = 0;
      for (const o of ops) {
        if (o === errs[0]) break;
        if (o.expected) pos += o.expected.length;
      }
      const prevChar = pos > 0 ? lowExp[pos - 1] : '';
      const nextChar = pos + 1 < lowExp.length ? lowExp[pos + 1] : '';
      const isSilentPattern =
        (miss === 'e' && pos === lowExp.length - 1) ||
        (miss === 'k' && pos === 0 && lowExp.startsWith('kn')) ||
        (miss === 'w' && pos === 0 && (lowExp.startsWith('wr') || lowExp.startsWith('who'))) ||
        (miss === 'p' && pos === 0 && /^p[sn]/.test(lowExp)) ||
        (miss === 'b' && ((prevChar === 'm' && pos === lowExp.length - 1) || nextChar === 't')) ||
        (miss === 'h' && (
          (pos === 0 && /^h(?:our|onest|onour|onor|eir|erb)/.test(lowExp)) ||
          (pos > 0 && (prevChar === 'g' || prevChar === 'r' || prevChar === 'x' || (prevChar === 'w' && pos === 1)))
        )) ||
        (miss === 't' && pos >= 1 && (
          /(?:sten|stle|tch|tgage)/.test(lowExp.slice(Math.max(0, pos - 1), pos + 5)) &&
          (lowExp.slice(Math.max(0, pos - 1), pos + 3) === 'sten' ||
           lowExp.slice(Math.max(0, pos - 1), pos + 3) === 'stle' ||
           lowExp.slice(pos, pos + 3) === 'tch' ||
           lowExp.slice(pos, pos + 5) === 'tgage')
        )) ||
        (miss === 'n' && pos === lowExp.length - 1 && prevChar === 'm') ||
        (miss === 'u' && prevChar === 'g' && /[eia]/.test(nextChar)) ||
        (miss === 'g' && ((pos === 0 && lowExp.startsWith('gn')) || (nextChar === 'n' && pos + 2 >= lowExp.length - 1))) ||
        (miss === 'l' && pos > 0 && /[aou]/.test(prevChar) && /[kmdf]/.test(nextChar));
      if (isSilentPattern) {
        return { errorCategory: 'silent-letter', errorLabel: '静音字母漏写' };
      }
    }

    if (errs.every(o => o.op === 'sub' && VOWELS.has((o.expected || '').toLowerCase()) && VOWELS.has((o.actual || '').toLowerCase()))) {
      return { errorCategory: 'vowel-swap', errorLabel: '元音拼写混淆' };
    }

    // Suffix error check (errors strictly in last 4 chars of >=6-letter word)
    if (expected.length >= 6) {
      const firstErrIdx = ops.findIndex(o => o.op !== 'ok');
      if (firstErrIdx >= ops.length - 4 && /(?:tion|sion|ance|ence|able|ible|ous|ious|eous|ive|ment|ture|cial|tial)$/i.test(expected)) {
        return { errorCategory: 'suffix', errorLabel: '词尾后缀拼错' };
      }
    }

    if (errs.every(o => o.op === 'missing')) {
      return { errorCategory: 'missing-letter', errorLabel: '漏打字母' };
    }
    if (errs.every(o => o.op === 'extra')) {
      return { errorCategory: 'extra-letter', errorLabel: '多打字母' };
    }
    return { errorCategory: 'other', errorLabel: '拼写字母偏差' };
  }

  function normalizeUserSpelling(s) {
    return String(s || '')
      .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
      .replace(/[\uFF01-\uFF5E]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
      .replace(/\u3000/g, ' ')
      .replace(/[\u2018\u2019\u02BC]/g, "'")
      .replace(/[\u2010-\u2015\u2212]/g, '-')
      .trim()
      .replace(/\s*-\s*/g, '-')
      .replace(/\s+/g, ' ');
  }

  function getLengthHint(headword, extraAlts = []) {
    const variants = getAcceptedVariants(headword, extraAlts);
    if (!variants.length) return '';
    let minLen = Infinity, maxLen = 0;
    for (const v of variants) {
      if (v.length < minLen) minLen = v.length;
      if (v.length > maxLen) maxLen = v.length;
    }
    return minLen === maxLen ? String(minLen) : `${minLen}–${maxLen}`;
  }

  function gradeSpelling(headwordOrInput, userInputOrWord, opts = {}) {
    let headword = headwordOrInput;
    let userInput = userInputOrWord;
    let extraAlts = Array.isArray(opts.extraAlts) ? [...opts.extraAlts] : [];
    // Support polymorphic (input, wordObj, opts) as well as canonical (headword, userInput, opts)
    if (userInputOrWord && typeof userInputOrWord === 'object' && typeof userInputOrWord.word === 'string') {
      headword = userInputOrWord.word;
      userInput = headwordOrInput;
      extraAlts = [...extraAlts, ...getAltSpellings(userInputOrWord)];
    }

    const canonicalHeadword = String(headword || '').trim();
    const cleanInput = normalizeUserSpelling(userInput);
    const variants = getAcceptedVariants(canonicalHeadword, extraAlts);
    const lengthHint = getLengthHint(canonicalHeadword, extraAlts);
    const variantLowSet = new Set(variants.map(v => v.toLowerCase()));

    const allAccepted = [...variants];
    const diffCandidates = [...variants];
    const extraSet = new Set();
    if (Array.isArray(opts.extraAccepted)) {
      for (const ex of opts.extraAccepted) {
        const cleanEx = normalizeUserSpelling(ex);
        if (cleanEx && !variantLowSet.has(cleanEx.toLowerCase()) && !extraSet.has(cleanEx.toLowerCase())) {
          allAccepted.push(cleanEx);
          diffCandidates.push(cleanEx);
          extraSet.add(cleanEx.toLowerCase());
        }
      }
    }
    if (opts.allowInflections) {
      for (const v of variants) {
        for (const inf of generateRegularInflections(v)) {
          if (!variantLowSet.has(inf) && !extraSet.has(inf)) {
            allAccepted.push(inf);
            extraSet.add(inf);
          }
        }
      }
    }

    const inputLow = cleanInput.toLowerCase();
    const matched = allAccepted.find(a => a.toLowerCase() === inputLow);
    if (matched) {
      const exact = matched.toLowerCase() === canonicalHeadword.toLowerCase();
      const isUsUkVariant = !exact && variantLowSet.has(inputLow);
      const okOps = [...matched].map((ch, idx) => ({ op: 'ok', expected: ch, actual: cleanInput[idx] || ch }));
      const variantBanner = exact
        ? ''
        : isUsUkVariant
          ? `英美拼写均正确（词书词头：${canonicalHeadword}）`
          : `词形变形匹配正确（词头原形：${canonicalHeadword}）`;
      return {
        ok: true,
        exact,
        isUsUkVariant,
        matchedForm: matched,
        canonicalHeadword,
        variantBanner,
        diffOps: okOps,
        errorCategory: '',
        errorLabel: '',
        lengthHint
      };
    }

    // Diff against closest accepted form (UK/US variants AND opts.extraAccepted inflections!)
    let bestTarget = canonicalHeadword;
    let bestDiff = computeDiffOps(canonicalHeadword, cleanInput);
    for (let i = 1; i < diffCandidates.length; i++) {
      const candDiff = computeDiffOps(diffCandidates[i], cleanInput);
      if (candDiff.distance < bestDiff.distance) {
        bestDiff = candDiff;
        bestTarget = diffCandidates[i];
      }
    }

    const { errorCategory, errorLabel } = classifySpellingError(bestTarget, cleanInput, bestDiff.ops);
    return {
      ok: false,
      exact: false,
      isUsUkVariant: false,
      matchedForm: '',
      canonicalHeadword,
      variantBanner: '',
      diffOps: bestDiff.ops,
      errorCategory,
      errorLabel,
      lengthHint
    };
  }

  // Root-stem extractor for anti-spoiler masking in definitionEn & notes
  const PRODUCTIVE_PREFIXES = [
    'counter', 'inter', 'under', 'super', 'trans', 'multi', 'over', 'anti', 'auto', 'semi', 'post',
    'non', 'dis', 'mis', 'sub', 'pre', 'out', 'un', 'in', 'im', 'ir', 'il', 're', 'de'
  ];

  // Block false-positive root pairs where stripping produces an unrelated common English word
  const ROOT_MASK_STOPWORDS = new Set([
    'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'any', 'can', 'had', 'her', 'was', 'one', 'our', 'out',
    'has', 'his', 'how', 'man', 'new', 'now', 'old', 'see', 'two', 'way', 'who', 'did', 'get', 'let', 'put', 'say',
    'she', 'too', 'use', 'with', 'from', 'that', 'this', 'have', 'more', 'into', 'than', 'some', 'very', 'when'
  ]);

  // Productive compound components for anti-spoiler masking of closed compounds (e.g. earthquake -> earth, waterfall -> water/falling)
  const COMPOUND_HALVES = new Set([
    'earth', 'rain', 'water', 'snow', 'wind', 'sun', 'moon', 'star', 'sea', 'air', 'fire', 'wood', 'stone',
    'brick', 'paper', 'hand', 'foot', 'head', 'hair', 'heart', 'eye', 'ear', 'arm', 'back', 'side', 'top',
    'way', 'road', 'line', 'land', 'world', 'home', 'house', 'room', 'book', 'work', 'time', 'day', 'night',
    'year', 'month', 'week', 'north', 'south', 'east', 'west', 'space', 'check', 'list', 'stair', 'case',
    'craft', 'ship', 'bow', 'fall', 'quake', 'wide', 'cut', 'wife', 'trust', 'worthy', 'coat', 'wear',
    'shop', 'mark', 'board', 'light', 'box', 'ball', 'pool', 'ground', 'field', 'port', 'mate', 'proof',
    'free', 'born', 'made', 'sick', 'worn', 'break', 'turn', 'flow', 'grow', 'hold', 'keep', 'make', 'walk', 'watch', 'write'
  ]);

  // Short-stem over-masking blocklist for direct Cloze matching (prevents flow->flower, corn->corner, ban->banner, cent->center, etc.)
  const DIRECT_MASK_EXCLUSIONS = new Map([
    ['flow', new Set(['flower', 'flowers', 'flowery'])],
    ['corn', new Set(['corner', 'corners', 'cornered', 'cornering'])],
    ['ban', new Set(['banner', 'banners'])],
    ['cent', new Set(['center', 'centers', 'centered', 'centering', 'centre', 'centres'])],
    ['form', new Set(['former', 'formerly'])],
    ['port', new Set(['porter', 'porters'])],
    ['numb', new Set(['number', 'numbers', 'numbered', 'numbering'])],
    ['count', new Set(['counter', 'counters', 'countered', 'countering'])],
    ['show', new Set(['shower', 'showers', 'showered', 'showering'])],
    ['tow', new Set(['tower', 'towers', 'towered', 'towering'])],
    ['man', new Set(['manner', 'manners', 'manly'])],
    ['mat', new Set(['matter', 'matters', 'mattered'])],
    ['let', new Set(['letter', 'letters'])],
    ['sum', new Set(['summer', 'summers'])],
    ['bit', new Set(['bitter', 'bitterly'])],
    ['cop', new Set(['copper'])],
    ['rub', new Set(['rubber'])],
    ['din', new Set(['dinner', 'dinners'])],
    ['but', new Set(['butter'])],
    ['sup', new Set(['supper'])],
    ['lad', new Set(['ladder', 'ladders'])],
    ['severe', new Set(['several', 'severally'])],
    ['deter', new Set(['determine', 'determined', 'determining', 'determines'])],
    ['parallel', new Set(['parallelogram', 'parallelograms'])]
  ]);

  const SHARED_PREFIX_ONLY = [
    'electro', 'thermo', 'counter', 'hydro', 'micro', 'macro', 'photo', 'inter', 'super', 'trans',
    'multi', 'under', 'over', 'anti', 'auto', 'semi', 'tele', 'post', 'mono', 'poly', 'mega', 'mini',
    'bio', 'geo', 'eco', 'sub', 'pre', 'non', 'dis', 'mis', 'out'
  ];

  function isPrefixOnlyCousin(a, b) {
    for (const pre of SHARED_PREFIX_ONLY) {
      if (a.startsWith(pre) && b.startsWith(pre) && a.length > pre.length && b.length > pre.length) {
        const ra = a.slice(pre.length);
        const rb = b.slice(pre.length);
        let cp = 0;
        while (cp < ra.length && cp < rb.length && ra[cp] === rb[cp]) cp++;
        if (cp < 3) return true;
      }
    }
    return false;
  }

  function deriveRootStems(headword, wordObj) {
    const w = String(headword || '').trim();
    const wl = w.toLowerCase();
    const roots = new Set();
    if (!wl || wl.includes(' ')) return roots;

    const addRoot = r => {
      const cl = String(r || '').toLowerCase();
      if (cl.length >= 3 && !ROOT_MASK_STOPWORDS.has(cl)) roots.add(cl);
    };

    // 1. Irregular inflections & derivational/demonym spoiler families
    const irreg = IRREGULAR_INFLECTIONS[w] || IRREGULAR_INFLECTIONS[wl];
    if (irreg) irreg.forEach(addRoot);
    const spoilerFam = ROOT_SPOILER_FAMILIES[w] || ROOT_SPOILER_FAMILIES[wl];
    if (spoilerFam) spoilerFam.forEach(addRoot);

    // 2. Store word-family relations if present (skip prefix-only cousins like microbe <-> microscope)
    if (wordObj) {
      const rel = getRelations(wordObj);
      for (const fam of rel.family) {
        const fl = String(fam?.word || '').trim().toLowerCase();
        if (fl && !isPrefixOnlyCousin(wl, fl)) addRoot(fl);
      }
    }

    // 3. Productive suffix stripping -> base root (e.g. sandy->sand, forestry->forest, southern->south, monthly->month, painting->paint)
    const suffixRules = [
      [/^([a-z]{3,})ry$/, r => [r, r + 's']],                    // forestry -> forest
      [/^([a-z]{3,})ery$/, r => [r, r + 'e', r + 's']],          // scenery -> scene, bakery -> bake
      [/^([a-z]{4,})ics$/, r => [r + 'ic', r]],                  // electronics -> electronic
      [/^([a-z]{3,})y$/, r => [r, r + 'e', r + 's', r + 'es', r + 'fall']], // sandy->sand, stony->stones, snowy->snowfall, spicy->spices
      [/^([a-z]{3,})en$/, r => [r, r + 's']],                    // wooden -> wood, golden -> gold
      [/^([a-z]{3,})ern$/, r => [r, r + 's']],                   // southern -> south, eastern -> east
      [/^([a-z]{4,})ly$/, r => [r, r + 's']],                    // seriously -> serious, monthly -> month, yearly -> year, secondly -> second
      [/^([a-z]{4,})ing$/, r => [r, r + 's', r + 'ed', r + 'e']], // painting -> paint
      [/^([a-z]{4,})age$/, r => [r, r + 's', r + 'ed', r + 'ing', r + 'e']], // passage -> pass, postage -> post
      [/^([a-z]{3,})(?:ism|ist)$/, r => [r, r + 's', r + 'e']],  // Marxism -> Marx
      [/^([a-z]{3,})(?:er|or|ar)$/, r => [r, r + 'e', r + 's', r + 'ing', r + 'ed']], // painter->paint, sailor->sails, steamer->steam
      [/^([a-z]{4,})(?:ator|itor)$/, r => [r, r + 's', r + 'ed', r + 'ing', r + 'e']], // commentator -> comment/comments
      [/^([a-z]{4,})(?:ant|ent)$/, r => [r, r + 's', r + 'ed', r + 'ing', r + 'e']],   // descendant -> descend/descended
      [/^([a-z]{4,})aire$/, r => [r, r + 's']],                  // questionnaire -> question/questions
      [/^([a-z]{4,})ster$/, r => [r, r + 's']],                  // youngster -> young
      [/^([a-z]{3,})al$/, r => [r, r + 'e', r + 's']],           // musical -> music, natural -> nature, seasonal -> season
      [/^([a-z]{4,})ive$/, r => [r, r + 'e', r + 'ion', r + 'ions']], // destructive -> destruct / destruction
      [/^([a-z]{4,})(?:isation|ization)$/, r => [r, r + 's', r + 'e']], // hybridisation -> hybrid/hybrids
      [/^([a-z]{4,})ation$/, r => [r, r + 'e', r + 'ed', r + 'ing']],
      [/^([a-z]{4,})ment$/, r => [r, r + 'e', r + 'ed', r + 'ing']],
      [/^([a-z]{4,})ness$/, r => [r]],
      [/^([a-z]{4,})ful$/, r => [r, r + 's']],
      [/^([a-z]{4,})less$/, r => [r, r + 's']],
      [/^([a-z]{4,})(?:ious|eous)$/, r => [r, r + 'e', r + 'y']], // spacious -> space
      [/^([a-z]{4,})ous$/, r => [r, r + 'e']],
      [/^([a-z]{4,})(?:etic|ic|ical)$/, r => [r, r + 'y', r + 'e']], // energetic -> energy, magnetic -> magnet
      [/^([a-z]{4,})(?:ian|an)$/, r => [r, r + 'a', r + 'ia']]   // African -> Africa, European -> Europe, Russian -> Russia
    ];
    for (const [reRule, expand] of suffixRules) {
      const m = wl.match(reRule);
      if (m) {
        for (const cand of expand(m[1])) {
          if (cand.length >= 3) addRoot(cand);
        }
      }
    }
    // Doubled consonant + y/er/en (e.g. muddy -> mud, sunny -> sun, foggy -> fog)
    const dbl = wl.match(/^([a-z]{2,}[bdfgklmnprstvz])\1(?:y|er|est|en|ish)$/);
    if (dbl) addRoot(dbl[1]);

    // 4. Productive prefix stripping -> base stem (e.g. inappropriate -> appropriate, deforest -> forest, reproduce -> produce)
    for (const pre of PRODUCTIVE_PREFIXES) {
      if (wl.startsWith(pre) && wl.length - pre.length >= 4) {
        const base = wl.slice(pre.length);
        addRoot(base);
        addRoot(base + 's');
        addRoot(base + 'ed');
        addRoot(base + 'ing');
        addRoot(base + 'ly');
      }
    }

    // 5. Closed compound splitter (e.g. earthquake -> earth, waterfall -> water/falling, southeast -> south/east, brickwork -> bricks/work)
    if (wl.length >= 6 && /^[a-z]+$/.test(wl)) {
      for (let split = 3; split <= wl.length - 3; split++) {
        const left = wl.slice(0, split);
        const right = wl.slice(split);
        if (COMPOUND_HALVES.has(left) && COMPOUND_HALVES.has(right)) {
          for (const part of [left, right]) {
            if (part.length >= 4) {
              addRoot(part);
              addRoot(part + 's');
              addRoot(part + 'ed');
              addRoot(part + 'ing');
            }
          }
          break;
        }
      }
    }

    return roots;
  }

  function buildDirectMatchRegexes(headword, extraAlts = []) {
    const variants = getAcceptedVariants(headword, extraAlts);
    const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const patterns = [];

    for (const v of variants) {
      const vl = v.toLowerCase();
      if (vl.includes(' ') || vl.includes('-')) {
        const parts = vl.split(/[\s\-]+/).filter(Boolean);
        // 1. Standard flexible multi-word + last-token inflection
        const flexLast = parts.map(esc).join('[\\s\\-]+') + "(?:s'|'s|es|ed|ing|s|d)?";
        patterns.push(flexLast);
        // 2. First-token inflection for phrasal verbs & hyphenated head-initial compounds (break down -> broke down, father-in-law -> fathers-in-law)
        if (parts.length >= 2 && parts[0].length >= 2) {
          const restEsc = parts.slice(1).map(esc).join('[\\s\\-]+');
          const headInfs = generateRegularInflections(parts[0]).filter(inf => inf !== parts[0]);
          if (headInfs.length) {
            headInfs.sort((a, b) => b.length - a.length);
            patterns.push('(?:' + headInfs.map(esc).join('|') + ')[\\s\\-]+' + restEsc);
          }
        }
      } else {
        // Bounded English inflectional suffixes (longer suffixes first; handles s' possessive via lookahead boundary)
        patterns.push(esc(vl) + "(?:s'|'s|ing|ers|est|es|ed|er|ly|s|d)?");
        if (vl.length >= 2) {
          const irreg = IRREGULAR_INFLECTIONS[v] || IRREGULAR_INFLECTIONS[vl];
          if (irreg) {
            for (const alt of irreg) patterns.push(esc(alt.toLowerCase()) + "(?:s'|'s|s)?");
          }
        }
        if (vl.length >= 3) {
          // Final consonant doubling (e.g. dripped, committed, inferred, wrapped, patrolled)
          if (/[bdfgklmnprstvz]$/i.test(vl)) {
            patterns.push(esc(vl + vl.slice(-1)) + '(?:ing|ers|est|ed|er|y)');
          }
          // Consonant + y -> ied/ies/ier/iest/ily (length >= 3 covers spy->spied/spies, try->tried, fly->flies)
          if (/[^aeiou]y$/i.test(vl)) {
            patterns.push(esc(vl.slice(0, -1)) + 'i(?:ers|est|es|ed|er|ly)');
          }
          // -c -> -cked / -cking (e.g. panic -> panicked, mimic -> mimicking)
          if (vl.endsWith('c')) {
            patterns.push(esc(vl) + 'k(?:ing|ers|ed|er)');
          }
          // Silent -e dropping (excludes 'al' so 'severe' never matches 'several')
          if (vl.length >= 4 && vl.endsWith('e') && !/(?:ee|oe|ye)$/i.test(vl)) {
            patterns.push(esc(vl.slice(0, -1)) + '(?:able|ible|ing|ers|est|ors|ed|es|er|or|ly)');
          }
          if (vl.endsWith('f')) patterns.push(esc(vl.slice(0, -1)) + 'ves');
          if (vl.endsWith('fe')) patterns.push(esc(vl.slice(0, -2)) + 'ves');
          if (vl.length >= 4 && vl.endsWith('man')) patterns.push(esc(vl.slice(0, -3)) + 'men');
        }
      }
    }
    patterns.sort((a, b) => b.length - a.length);
    // Negative lookbehind/lookahead handles trailing possessive s' cleanly (unlike \b which fails between ' and space)
    return new RegExp('(?<![A-Za-z0-9_])(?:' + patterns.join('|') + ')(?![A-Za-z0-9_])', 'ig');
  }

  function tokenizeCloze(text, headword, opts = {}) {
    const src = String(text ?? '');
    if (!src) return [];
    const canon = String(headword || '').trim();
    if (!canon) return [{ text: src, mask: false }];

    const maskRootStems = opts.maskRootStems !== false;
    const extraAlts = opts.extraAlts || [];
    const directRe = buildDirectMatchRegexes(canon, extraAlts);
    const exclSet = DIRECT_MASK_EXCLUSIONS.get(canon.toLowerCase()) || null;

    // Collect intervals [start, end, isRootLeak]
    const spans = [];
    let m;
    while ((m = directRe.exec(src)) !== null) {
      const matchedLow = m[0].toLowerCase().replace(/(?:'s|s')$/, '');
      if (exclSet && exclSet.has(matchedLow)) {
        if (m[0].length === 0) directRe.lastIndex++;
        continue;
      }
      spans.push({ start: m.index, end: m.index + m[0].length, isRootLeak: false });
      if (m[0].length === 0) directRe.lastIndex++;
    }

    if (maskRootStems) {
      const wordObj = opts.wordObj || findWordByLower(canon.toLowerCase());
      const roots = deriveRootStems(canon, wordObj);
      if (roots.size) {
        const wordTokRe = /(?<![A-Za-z0-9_])[A-Za-z]{3,}(?:'s|s')?(?![A-Za-z0-9_])/g;
        let wm;
        while ((wm = wordTokRe.exec(src)) !== null) {
          const s0 = wm.index;
          const e0 = s0 + wm[0].length;
          if (spans.some(sp => s0 < sp.end && e0 > sp.start)) continue;
          const tokLow = wm[0].toLowerCase().replace(/(?:'s|s')$/, '');
          if (roots.has(tokLow)) {
            spans.push({ start: s0, end: e0, isRootLeak: true });
          }
        }
      }
    }

    if (!spans.length) return [{ text: src, mask: false }];
    spans.sort((a, b) => (a.start - b.start) || (b.end - a.end));

    // Merge overlapping spans cleanly
    const merged = [];
    for (const sp of spans) {
      const prev = merged[merged.length - 1];
      if (prev && sp.start < prev.end) {
        if (sp.end > prev.end) prev.end = sp.end;
        prev.isRootLeak = prev.isRootLeak && sp.isRootLeak;
      } else {
        merged.push({ ...sp });
      }
    }

    const tokens = [];
    let pos = 0;
    for (const sp of merged) {
      if (sp.start > pos) {
        tokens.push({ text: src.slice(pos, sp.start), mask: false });
      }
      const tok = { text: src.slice(sp.start, sp.end), mask: true };
      if (sp.isRootLeak) tok.isRootLeak = true;
      tokens.push(tok);
      pos = sp.end;
    }
    if (pos < src.length) {
      tokens.push({ text: src.slice(pos), mask: false });
    }
    return tokens;
  }

  // ================= 4. MULTI-DIMENSIONAL SMART DISTRACTOR & CONTRAST ENGINE =================
  function bigramsOf(str) {
    const s = String(str || '');
    const set = new Set();
    if (s.length < 2) {
      if (s) set.add(s);
      return set;
    }
    for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2));
    return set;
  }

  function diceSim(setA, setB) {
    if (!setA.size || !setB.size) return 0;
    let inter = 0;
    const [small, big] = setA.size <= setB.size ? [setA, setB] : [setB, setA];
    for (const x of small) if (big.has(x)) inter++;
    return (2 * inter) / (setA.size + setB.size);
  }

  function normalizeIpaSkeleton(ipa) {
    if (!ipa) return '';
    // Use first pronunciation if dual ('·'), strip stress/length/slashes/spaces
    const first = String(ipa).split('·')[0];
    return first
      .replace(/[\/\[\]()ˈˌː.\-\s]/g, '')
      .replace(/ɑr/g, 'ɑ')
      .replace(/ɔr/g, 'ɔ')
      .replace(/ɜr|ɝ|ɚ/g, 'ɜ')
      .toLowerCase();
  }

  function normalizePosTag(pos) {
    const p = String(pos || '').trim().toLowerCase();
    if (!p) return '';
    if (p.startsWith('n')) return 'n.';
    if (p.startsWith('v') || p === 'vt.' || p === 'vi.') return 'v.';
    if (p.startsWith('adj') || p === 'a.') return 'adj.';
    if (p.startsWith('adv') || p === 'ad.') return 'adv.';
    if (p.startsWith('prep')) return 'prep.';
    if (p.startsWith('conj')) return 'conj.';
    if (p.startsWith('pron')) return 'pron.';
    return p;
  }

  function extractFeature(w) {
    const wordLower = String(w.word || '').trim().toLowerCase();
    const groups = getMeaningGroups(w);
    const rev = getChapterReview(w);
    const allPos = new Set();
    let primaryPos = '';
    for (const g of groups) {
      const np = normalizePosTag(g.pos);
      if (np) {
        if (!primaryPos) primaryPos = np;
        allPos.add(np);
      }
    }
    if (Array.isArray(rev?.groups)) {
      for (const g of rev.groups) {
        const np = normalizePosTag(g.pos);
        if (np) {
          if (!primaryPos) primaryPos = np;
          allPos.add(np);
        }
      }
    }

    const glossTokens = new Set();
    for (const g of groups) {
      const stripped = String(g.text || '').replace(/（[^）]*）|\([^)]*\)|【[^】]*】/g, '');
      for (const rawTok of stripped.split(/[；;，,、/\s]+/)) {
        const trimmed = rawTok.trim();
        if (!trimmed) continue;
        const clean = trimmed.length >= 3 ? trimmed.replace(/[的地着]$/, '') : trimmed;
        if (clean) glossTokens.add(clean);
      }
    }
    const normMeaning = [...glossTokens].sort().join('|') || getPlainMeaning(w).replace(/[\s；;，,]/g, '');
    const ipaSkel = normalizeIpaSkeleton(w.ipa);
    const shape = wordLower.includes(' ') ? 'space' : wordLower.includes('-') ? 'hyphen' : 'single';

    return {
      w,
      wordLower,
      primaryPos,
      allPos,
      glossTokens,
      normMeaning,
      orthBigrams: bigramsOf(wordLower),
      ipaSkel,
      ipaBigrams: bigramsOf(ipaSkel),
      shape,
      len: wordLower.length,
      prefix2: wordLower.slice(0, 2),
      suffix2: wordLower.slice(-2)
    };
  }

  function ensureFeatureIndex(customWords) {
    const storeWords = S?.words;
    if (Array.isArray(storeWords) && storeWords.length) {
      if (!featureMap || storeWords !== featureWordsRef || storeWords.length !== featureWordsLen) {
        featureMap = new Map();
        reverseSynMap = new Map();
        for (const w of storeWords) {
          featureMap.set(w.id, extractFeature(w));
          const rel = getRelations(w);
          for (const syn of rel.synonyms) {
            if (!syn?.id) continue;
            let set = reverseSynMap.get(syn.id);
            if (!set) { set = new Set(); reverseSynMap.set(syn.id, set); }
            set.add(w.id);
          }
        }
        featureWordsRef = storeWords;
        featureWordsLen = storeWords.length;
      }
    }
    if (Array.isArray(customWords)) {
      if (!featureMap) featureMap = new Map();
      if (!reverseSynMap) reverseSynMap = new Map();
      for (const w of customWords) {
        if (w?.id && !featureMap.has(w.id)) {
          featureMap.set(w.id, extractFeature(w));
          const rel = getRelations(w);
          for (const syn of rel.synonyms) {
            if (!syn?.id) continue;
            let set = reverseSynMap.get(syn.id);
            if (!set) { set = new Set(); reverseSynMap.set(syn.id, set); }
            set.add(w.id);
          }
        }
      }
    }
    return featureMap;
  }

  function getFeature(w) {
    if (!w) return null;
    const map = ensureFeatureIndex();
    if (map?.has(w.id)) return map.get(w.id);
    const f = extractFeature(w);
    map?.set(w.id, f);
    return f;
  }

  function hasOverlappingMeaning(featA, featB) {
    if (!featA || !featB) return false;
    if (featA.normMeaning && featA.normMeaning === featB.normMeaning) return true;
    if (!featA.glossTokens.size || !featB.glossTokens.size) return false;
    let shared = 0;
    for (const tk of featA.glossTokens) {
      if (featB.glossTokens.has(tk)) {
        // Any shared >=2-char core Chinese gloss token makes 4-choice options ambiguous
        if (tk.length >= 2) return true;
        shared++;
      }
    }
    if (shared === 0) return false;
    const minSize = Math.min(featA.glossTokens.size, featB.glossTokens.size);
    return (shared / minSize) >= 0.50;
  }

  function pickDistractors(targetWord, count = 3, strategy = {}) {
    if (!targetWord || count <= 0) return [];
    const pool = Array.isArray(strategy.pool) && strategy.pool.length
      ? strategy.pool
      : (Array.isArray(S?.words) ? S.words : []);
    if (!pool.length) return [];

    ensureFeatureIndex(pool);
    const tf = getFeature(targetWord);
    const quizType = strategy.quizType || 'en2zh';
    const isAudioHeavy = quizType === 'audio2zh' || quizType === 'audio2en' || quizType === 'listen';
    const isFormHeavy = quizType === 'img2en' || quizType === 'cloze' || quizType === 'audio2en';
    const isCloze = quizType === 'cloze';

    const targetVariants = new Set(
      getAcceptedVariants(targetWord.word, getAltSpellings(targetWord)).map(v => v.toLowerCase())
    );
    const rel = getRelations(targetWord);
    const synonymIds = new Set(rel.synonyms.map(x => x.id));
    const revSyns = reverseSynMap?.get(targetWord.id);
    if (revSyns) for (const sid of revSyns) synonymIds.add(sid);
    const synonymWords = new Set(rel.synonyms.map(x => x.word.toLowerCase()));
    const confusableIds = new Set(rel.confusables.map(x => x.id));
    const antonymIds = new Set(rel.antonyms.map(x => x.id));
    const familyIds = new Set(rel.family.map(x => x.id));
    const historyConfused = new Set(
      Array.isArray(strategy.srsRecord?.confusedWith) ? strategy.srsRecord.confusedWith : []
    );
    const srsMap = strategy.srsMap || S?.srsMap?.() || null;

    const deterministic = Boolean(strategy.deterministic);
    const TOP_K = Math.max(24, count * 6);
    const topScored = [];
    let minTopScore = -Infinity;

    for (const cand of pool) {
      if (!cand || cand.id === targetWord.id) continue;
      const cf = getFeature(cand);
      if (targetVariants.has(cf.wordLower)) continue;
      if (synonymIds.has(cand.id) || synonymWords.has(cf.wordLower)) continue;
      // Never pick exact IPA homophones in blind audio-only modes (unsolvable 50/50 coin flip!)
      if (isAudioHeavy && tf.ipaSkel && cf.ipaSkel && cf.ipaSkel === tf.ipaSkel) continue;

      let score = 0;
      if (historyConfused.has(cand.id)) score += 6.5;
      // Bidirectional weak confusion boost (if cand was previously confused with target)
      if (srsMap && Array.isArray(srsMap[cand.id]?.confusedWith) && srsMap[cand.id].confusedWith.includes(targetWord.id)) {
        score += 2.8;
      }
      if (confusableIds.has(cand.id)) score += 5.2;
      if (antonymIds.has(cand.id)) score += 1.6;
      if (familyIds.has(cand.id)) score += (tf.primaryPos && cf.primaryPos === tf.primaryPos) ? 1.8 : -0.8;

      if (isCloze && tf.primaryPos) {
        // Hard POS preference in Cloze so distractors remain grammatically plausible in the sentence blank
        if (cf.primaryPos === tf.primaryPos) score += 12.0;
        else if (cf.allPos.has(tf.primaryPos)) score += 7.0;
        else score -= 4.0;
      } else {
        if (tf.primaryPos && cf.primaryPos === tf.primaryPos) score += 4.5;
        else if (tf.primaryPos && cf.allPos.has(tf.primaryPos)) score += 2.2;
      }

      const orthDice = diceSim(tf.orthBigrams, cf.orthBigrams);
      const prefixBonus = tf.prefix2 && tf.prefix2 === cf.prefix2 ? 0.18 : (tf.wordLower[0] === cf.wordLower[0] ? 0.08 : 0);
      const suffixBonus = tf.suffix2 && tf.suffix2 === cf.suffix2 ? 0.14 : 0;
      const orthSim = Math.min(1, orthDice + prefixBonus + suffixBonus);

      const ipaDice = diceSim(tf.ipaBigrams, cf.ipaBigrams);
      const ipaOnset = (tf.ipaSkel && cf.ipaSkel && tf.ipaSkel[0] === cf.ipaSkel[0]) ? 0.12 : 0;
      const ipaSim = Math.min(1, ipaDice + ipaOnset);

      const maxLen = Math.max(tf.len, cf.len, 1);
      const lenSim = 1 - Math.min(1, Math.abs(tf.len - cf.len) / maxLen);
      const shapeBonus = tf.shape === cf.shape ? (tf.shape !== 'single' ? 1.2 : 0.3) : -0.4;

      score += orthSim * (isFormHeavy ? 4.0 : 2.8);
      score += ipaSim * (isAudioHeavy ? 5.4 : 2.5);
      score += lenSim * 1.3 + shapeBonus;
      if (cand.chapter === targetWord.chapter) score += 1.1;

      const jitter = deterministic
        ? ((fnv1a(targetWord.id + ':' + cand.id) % 1000) / 1000) * 0.18
        : Math.random() * 0.32;
      const totalScore = score + jitter;
      if (topScored.length >= TOP_K && totalScore <= minTopScore) continue;
      if (hasOverlappingMeaning(tf, cf)) continue;

      topScored.push({ cand, cf, score: totalScore });
      topScored.sort((a, b) => b.score - a.score);
      if (topScored.length > TOP_K) topScored.length = TOP_K;
      if (topScored.length >= TOP_K) minTopScore = topScored[TOP_K - 1].score;
    }

    // Pick top distractors while ensuring distractors themselves do not have duplicate Chinese meanings!
    const picked = [];
    const pickedFeatures = [];
    for (const item of topScored) {
      if (picked.length >= count) break;
      if (pickedFeatures.some(pf => hasOverlappingMeaning(pf, item.cf))) continue;
      picked.push(item.cand);
      pickedFeatures.push(item.cf);
    }

    // Fallback relaxation only if custom tiny pool had < count non-synonym words
    if (picked.length < count) {
      for (const cand of pool) {
        if (picked.length >= count) break;
        if (!cand || cand.id === targetWord.id || picked.some(p => p.id === cand.id)) continue;
        if (cand.word.toLowerCase() === targetWord.word.toLowerCase()) continue;
        const cf = getFeature(cand);
        if (isAudioHeavy && tf.ipaSkel && cf.ipaSkel && cf.ipaSkel === tf.ipaSkel) continue;
        picked.push(cand);
      }
    }

    return picked;
  }

  function buildWordDiffSegments(wordA, wordB) {
    const { ops } = computeDiffOps(wordA, wordB);
    const segA = [];
    const segB = [];
    const pushSeg = (arr, text, diff) => {
      if (!text) return;
      const last = arr[arr.length - 1];
      if (last && last.diff === diff) last.text += text;
      else arr.push({ text, diff });
    };
    for (const o of ops) {
      if (o.op === 'ok') {
        pushSeg(segA, o.expected, false);
        pushSeg(segB, o.actual, false);
      } else {
        if (o.expected) pushSeg(segA, o.expected, true);
        if (o.actual) pushSeg(segB, o.actual, true);
      }
    }
    return { targetDiff: segA, pickedDiff: segB };
  }

  function buildContrast(targetWord, pickedWrongWord) {
    if (!targetWord || !pickedWrongWord) return null;
    const tf = getFeature(targetWord);
    const pf = getFeature(pickedWrongWord);
    const { targetDiff, pickedDiff } = buildWordDiffSegments(targetWord.word, pickedWrongWord.word);
    const orthSim = diceSim(tf.orthBigrams, pf.orthBigrams);
    const ipaSim = diceSim(tf.ipaBigrams, pf.ipaBigrams);
    const ipaSimilarityPct = Math.round(ipaSim * 100);
    const sharedPos = (tf.primaryPos && tf.primaryPos === pf.primaryPos) ? tf.primaryPos : '';
    const rel = getRelations(targetWord);

    let reasonTag = '词义辨析';
    let diagnosticHint = `注意区分「${targetWord.word}」与「${pickedWrongWord.word}」的核心释义及搭配语境。`;

    if (rel.family.some(x => x.id === pickedWrongWord.id)) {
      reasonTag = '同根派生';
      diagnosticHint = `两词同词根派生，重点区分词缀与词性（${tf.primaryPos || '目标词'} vs ${pf.primaryPos || '干扰项'}）。`;
    } else if (rel.antonyms.some(x => x.id === pickedWrongWord.id)) {
      reasonTag = '反义对照';
      diagnosticHint = '两词构成反义/相对概念，谨防在雅思阅读判断（TRUE/FALSE）中方向记反。';
    } else if (rel.confusables.some(x => x.id === pickedWrongWord.id) || orthSim >= 0.50) {
      reasonTag = '形近易混';
      diagnosticHint = '两词拼写高度形似，请对照高亮差异字母分段记忆。';
    } else if (ipaSimilarityPct >= 58) {
      reasonTag = '音近易混';
      diagnosticHint = `两词发音相似度 ${ipaSimilarityPct}%，请反复对比点击喇叭辨析元音/辅音差异。`;
    } else if (targetWord.chapter === pickedWrongWord.chapter && sharedPos) {
      reasonTag = '同章近义场景';
      diagnosticHint = '同属一个雅思话题场景且词性相同，建议结合高频搭配锚定语境。';
    }

    return {
      target: targetWord,
      picked: pickedWrongWord,
      targetDiff,
      pickedDiff,
      ipaSimilarityPct,
      sharedPos,
      reasonTag,
      diagnosticHint
    };
  }

  // ================= 5. IELTS CONTEXT & COLLOCATION CLOZE GENERATOR =================
  function buildClozeQuestion(word, allWordsOrOpts = {}, maybeOpts = {}) {
    if (!word) return null;
    const opts = Array.isArray(allWordsOrOpts)
      ? Object.assign({ pool: allWordsOrOpts }, maybeOpts || {})
      : (allWordsOrOpts || {});
    const preferExample = opts.preferExample !== false;
    const distractorCount = Number.isFinite(opts.distractorCount) ? Math.max(0, Math.floor(opts.distractorCount)) : 3;
    const extraAlts = getAltSpellings(word);
    const collocs = getCollocations(word);
    const examples = getExamples(word);
    const firstColloc = collocs[0] || null;

    let sourceType = 'collocation';
    let promptEn = '';
    let promptZh = '';
    let promptTokens = [];

    if (preferExample && examples.length) {
      const startIdx = Number.isFinite(opts.exampleIndex) && examples.length > 1
        ? (((Math.floor(opts.exampleIndex) % examples.length) + examples.length) % examples.length)
        : 0;
      for (let step = 0; step < examples.length; step++) {
        const ex = examples[(startIdx + step) % examples.length];
        const toks = tokenizeCloze(ex.en, word.word, { maskRootStems: false, extraAlts, wordObj: word });
        if (toks.some(t => t.mask)) {
          sourceType = 'example';
          promptEn = ex.en;
          promptZh = ex.zh || getPlainMeaning(word);
          promptTokens = toks;
          break;
        }
      }
    }

    if (!promptTokens.length && collocs.length) {
      for (const col of collocs) {
        let toks = tokenizeCloze(col.en, word.word, { maskRootStems: false, extraAlts, wordObj: word });
        if (!toks.some(t => t.mask)) {
          toks = tokenizeCloze(col.en, word.word, { maskRootStems: true, extraAlts, wordObj: word });
        }
        if (toks.some(t => t.mask)) {
          sourceType = 'collocation';
          promptEn = col.en;
          promptZh = col.zh || getPlainMeaning(word);
          promptTokens = toks;
          break;
        }
      }
    }

    // Ultimate zero-failure guarantee even for hypothetical malformed user entries
    if (!promptTokens.length) {
      sourceType = 'definition';
      promptEn = word.word;
      promptZh = getPlainMeaning(word);
      promptTokens = [{ text: word.word, mask: true }];
    }

    const firstMasked = promptTokens.find(t => t.mask)?.text || word.word;
    const targetAnswer = firstMasked.replace(/^['"]+|['"]+$/g, '');

    const acceptedSet = new Set();
    const acceptedAnswers = [];
    const addAcc = s => {
      const clean = normalizeUserSpelling(s);
      const k = clean.toLowerCase();
      if (!clean || acceptedSet.has(k)) return;
      acceptedSet.add(k);
      acceptedAnswers.push(clean);
    };

    // Accept both exact surface inflection in context AND canonical headword + UK/US variants
    for (const v of getAcceptedVariants(targetAnswer)) addAcc(v);
    for (const v of getAcceptedVariants(word.word, extraAlts)) addAcc(v);
    for (const t of promptTokens) {
      if (t.mask) {
        for (const v of getAcceptedVariants(t.text)) addAcc(v);
      }
    }

    const defEn = getDefinitionEn(word);
    const maskedDefTokens = defEn
      ? tokenizeCloze(defEn, word.word, { maskRootStems: true, extraAlts, wordObj: word })
      : [];

    const distractors = distractorCount > 0
      ? pickDistractors(word, distractorCount, {
          quizType: 'cloze',
          srsRecord: opts.srsRecord,
          pool: opts.pool,
          deterministic: opts.deterministic
        })
      : [];

    const rng = opts.deterministic
      ? (() => {
          let seed = fnv1a(word.id + ':cloze') || 1;
          return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
        })()
      : Math.random;
    const choices = shuffleWithRng([word, ...distractors], rng);

    const collocationHint = firstColloc
      ? {
          en: firstColloc.en,
          zh: firstColloc.zh,
          tokens: tokenizeCloze(firstColloc.en, word.word, { maskRootStems: true, extraAlts, wordObj: word })
        }
      : null;

    return {
      word,
      sourceType,
      promptEn,
      promptTokens,
      promptZh,
      collocationHint,
      maskedDefTokens,
      targetAnswer,
      acceptedAnswers,
      choices
    };
  }

  // ================= EXPORT FROZEN PUBLIC NAMESPACE =================
  const api = Object.freeze({
    version: '2.0.0',
    init,
    invalidateFeatures,
    srs: Object.freeze({
      STAGES,
      LEECH_THRESHOLD,
      studyDayParts,
      studyDayKey,
      startOfCurrentStudyDayMs,
      alignDueToStudyDay,
      normalizeRecord,
      isDue,
      previewNextIntervals,
      evaluateRating,
      rankDueWords,
      getLeechWords,
      getRetrievability,
      buildForecast,
      buildMemoryPyramid,
      mergeBackupRecords
    }),
    session: Object.freeze({
      create: createSession,
      restore: restoreSession
    }),
    distractors: Object.freeze({
      pick: pickDistractors,
      buildContrast
    }),
    spelling: Object.freeze({
      getAcceptedVariants,
      getLengthHint,
      grade: gradeSpelling,
      tokenizeCloze
    }),
    cloze: Object.freeze({
      buildQuestion: buildClozeQuestion
    })
  });

  host.CijianEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
