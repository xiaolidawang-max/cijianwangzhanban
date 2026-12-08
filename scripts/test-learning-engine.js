#!/usr/bin/env node
/**
 * 词间 · 认知学习引擎 (app/learning-engine.js) 零依赖自动化回归与 3,623 词全量增强词库仿真校验
 * 运行方式: node scripts/test-learning-engine.js
 */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');

function loadCorpusAndEngine() {
  const enginePath = path.join(ROOT, 'app', 'learning-engine.js');
  const engineCode = fs.readFileSync(enginePath, 'utf8');

  // 1. Verify zero ES-module syntax so file:// double-click never hits CORS origin:null failure
  assert.equal(
    /^\s*(?:import|export)\b/m.test(engineCode),
    false,
    'learning-engine.js must remain a pure classic IIFE without ES module import/export'
  );

  const lexiconPath = path.join(ROOT, 'app', 'lexicon-data.json');
  assert.equal(fs.existsSync(lexiconPath), true, 'app/lexicon-data.json (3,623-word v2 enriched corpus) must exist');
  const lexiconRaw = JSON.parse(fs.readFileSync(lexiconPath, 'utf8'));
  const course = lexiconRaw.course || lexiconRaw;
  const phrasesMap = lexiconRaw.phrases || JSON.parse(fs.readFileSync(path.join(ROOT, 'app', 'phrases.json'), 'utf8'));
  const crCode = fs.readFileSync(path.join(ROOT, 'v30', 'assets', 'chapter-review.js'), 'utf8');

  globalThis.window = globalThis;
  vm.runInThisContext(crCode, { filename: 'chapter-review.js' });
  vm.runInThisContext(engineCode, { filename: 'learning-engine.js' });

  const chapterReview = globalThis.cijianChapterReview;
  const Engine = globalThis.CijianEngine;
  assert.ok(Engine && Engine.version === '2.0.0', 'window.CijianEngine v2.0.0 should mount cleanly');

  const chapters = course.chapters;
  const words = course.words;
  assert.equal(chapters.length, 22, 'Expected 22 IELTS vocabulary chapters');
  assert.equal(words.length, 3623, 'Expected 3,623 IELTS words in lexicon-data.json');

  const byId = new Map(words.map(w => [w.id, w]));
  const byChapter = new Map(chapters.map(c => [c.id, []]));
  for (const w of words) byChapter.get(w.chapter)?.push(w);

  function splitGlosses(text) {
    const out = [];
    let depth = 0, start = 0;
    const s = String(text || '');
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if ('（([【'.includes(c)) depth++;
      else if ('）)]】'.includes(c)) depth = Math.max(0, depth - 1);
      else if (!depth && '；;'.includes(c)) {
        out.push(s.slice(start, i));
        start = i + 1;
      }
    }
    out.push(s.slice(start));
    return out;
  }

  // Mock Store mirroring window.CijianStore v2 contract (including bi-directional altSpellingsOf)
  const relationsOverride = new Map();
  const examplesOverride = new Map();
  let srsState = {};
  let masteryState = {};

  const mockStore = {
    chapters,
    words,
    byId,
    byChapter,
    chapterReview,
    splitGlosses,
    meaningGroups(w) {
      const rev = chapterReview?.[w.id];
      if (rev && Array.isArray(rev.groups) && rev.groups.length) {
        const g0 = rev.groups[0];
        const glosses = (g0.glosses || []).map(x => (typeof x === 'string' ? x : x?.text || '').trim()).filter(Boolean);
        if (glosses.length) return [{ pos: (g0.pos || '').trim(), text: [...new Set(glosses)].join('；') }];
      }
      return [{ pos: '', text: (w.meaningZh || '').trim() }];
    },
    plainMeaning(w) {
      return this.meaningGroups(w).map(g => (g.pos ? g.pos + ' ' : '') + g.text).join('  ');
    },
    definitionEn(w) {
      return chapterReview?.[w.id]?.definitionEn || w.definitionEn || '';
    },
    collocationsOf(w) {
      const out = [];
      const seen = new Set();
      const add = (en, zh) => {
        const k = String(en || '').trim().toLowerCase();
        if (!k || seen.has(k)) return;
        seen.add(k);
        out.push({ en: String(en).trim(), zh: String(zh || '').trim() });
      };
      if (Array.isArray(w.collocations)) {
        for (const c of w.collocations) {
          if (Array.isArray(c)) add(c[0], c[1]);
          else if (c && typeof c === 'object') add(c.en, c.zh);
        }
      }
      (w.phrases || []).forEach((p, i) => add(p, w.phraseTranslations?.[i] || ''));
      const p = phrasesMap[w.id];
      if (Array.isArray(p) && p[0]) add(p[0], p[1] || '');
      return out;
    },
    examplesOf(w) {
      if (examplesOverride.has(w.id)) return examplesOverride.get(w.id);
      if (Array.isArray(w.examples) && w.examples.length) {
        return w.examples
          .map(ex => Array.isArray(ex) ? { en: String(ex[0] || '').trim(), zh: String(ex[1] || '').trim() } : ex)
          .filter(ex => ex && ex.en);
      }
      if (w.exampleEn) return [{ en: w.exampleEn, zh: w.exampleZh || '' }];
      return [];
    },
    // Exact bi-directional contract from app/store.js (WITHOUT try/catch or cache so any recursion bug fails loudly!)
    altSpellingsOf(w) {
      if (!w) return [];
      const out = [];
      const seen = new Set([String(w.word || '').trim().toLowerCase()]);
      const add = s => {
        const v = String(s || '').trim();
        if (!v || seen.has(v.toLowerCase())) return;
        seen.add(v.toLowerCase());
        out.push(v);
      };
      if (Array.isArray(w.alt)) w.alt.forEach(add);
      if (Array.isArray(w.altSpellings)) w.altSpellings.forEach(add);
      const variants = Engine.spelling.getAcceptedVariants(w.word, w.alt || []);
      if (Array.isArray(variants)) variants.forEach(add);
      return out;
    },
    relationsOf(w) {
      if (relationsOverride.has(w.id)) return relationsOverride.get(w.id);
      const raw = w.rel || w.relations;
      if (!raw || typeof raw !== 'object') return { family: [], synonyms: [], antonyms: [], confusables: [] };
      const resolve = arr => (Array.isArray(arr) ? arr : [])
        .map(x => typeof x === 'number' ? words[x] : typeof x === 'string' ? byId.get(x) : x)
        .filter(Boolean);
      return {
        family: resolve(raw.family || raw.f),
        synonyms: resolve(raw.synonyms || raw.s),
        antonyms: resolve(raw.antonyms || raw.a),
        confusables: resolve(raw.confusables || raw.c)
      };
    },
    srsMap() { return srsState; },
    masteryMap() { return masteryState; }
  };

  // Verify idempotent repeated init(S) calls
  Engine.init(mockStore);
  Engine.init(mockStore);

  return {
    Engine,
    mockStore,
    words,
    chapters,
    byId,
    relationsOverride,
    examplesOverride,
    setMaps(s, m) { srsState = s; masteryState = m; }
  };
}

function testBidirectionalAltSpellingsPerf(ctx) {
  const { Engine, mockStore, words } = ctx;
  const bogusSet = new Set(['sunrize', 'advertize', 'downsise', 'promizing', 'enterprizing']);
  const validRawAltCount = words.reduce(
    (acc, w) => acc + (Array.isArray(w.alt) ? w.alt.filter(a => !bogusSet.has(String(a).toLowerCase())).length : 0),
    0
  );
  const t0 = performance.now();
  let totalAlts = 0;
  for (const w of words) {
    const alts = mockStore.altSpellingsOf(w);
    totalAlts += alts.length;
    if (Array.isArray(w.alt)) {
      for (const a of w.alt) {
        if (bogusSet.has(String(a).toLowerCase())) {
          assert.equal(
            Engine.spelling.grade(w.word, a).ok,
            false,
            `Engine must guard against bogus auto-generated w.alt "${a}" on "${w.word}"`
          );
        } else {
          assert.ok(
            alts.some(x => x.toLowerCase() === a.toLowerCase()),
            `altSpellingsOf("${w.word}") must preserve valid w.alt "${a}"`
          );
        }
      }
    }
  }
  const elapsedMs = performance.now() - t0;

  assert.ok(
    elapsedMs < 100,
    `Bi-directional S.altSpellingsOf <-> getAcceptedVariants across 3,623 words took ${elapsedMs.toFixed(2)} ms (must be < 100 ms)`
  );
  assert.ok(
    totalAlts >= validRawAltCount && totalAlts >= 55,
    `Expected altSpellingsOf total (${totalAlts}) >= valid raw lexicon w.alt count (${validRawAltCount})`
  );

  const wVapour = words.find(w => w.word === 'vapour');
  if (wVapour) assert.ok(mockStore.altSpellingsOf(wVapour).includes('vapor'));

  return { elapsedMs, totalAlts, validRawAltCount };
}

function testStandaloneSchemaFallbacks(ctx) {
  const { Engine, mockStore, words } = ctx;

  // Mount bare standalone adapter WITHOUT collocationsOf / examplesOf / altSpellingsOf / relationsOf / byId
  const syntheticZeroRelWord = {
    ...words[50],
    id: 'ielts-synth-rel',
    rel: {
      f: [],
      s: [0],               // numeric index 0 -> words[0] ('atmosphere'), must NOT be dropped by !0 check!
      a: [],
      c: [words[1].id]      // string word ID -> words[1], resolved without S.byId
    }
  };
  Engine.init({ words: [...words, syntheticZeroRelWord] });

  try {
    // 1. Standalone [[en, zh]] examples parsing
    const wSample = words.find(w => w.word === 'parallel') || words[0];
    const qEx = Engine.cloze.buildQuestion(wSample, { preferExample: true, deterministic: true });
    assert.equal(qEx.sourceType, 'example');
    assert.equal(qEx.promptEn, wSample.examples[0][0]);
    assert.equal(qEx.promptZh, wSample.examples[0][1]);
    assert.ok(qEx.collocationHint && qEx.collocationHint.en === wSample.collocations[0][0]);

    // 2. Standalone [[en, zh]] collocations parsing
    const qCol = Engine.cloze.buildQuestion(wSample, { preferExample: false, deterministic: true });
    assert.equal(qCol.sourceType, 'collocation');
    assert.equal(qCol.promptEn, wSample.collocations[0][0]);

    // 3. Standalone w.alt direct reading
    const wWithAlt = words.find(w => Array.isArray(w.alt) && w.alt.length > 0);
    assert.ok(wWithAlt, 'Expected at least one word with raw w.alt in lexicon-data.json');
    const variants = Engine.spelling.getAcceptedVariants(wWithAlt.word);
    for (const rawAlt of wWithAlt.alt) {
      assert.ok(
        variants.some(v => v.toLowerCase() === rawAlt.toLowerCase()),
        `Standalone getAcceptedVariants("${wWithAlt.word}") must include w.alt "${rawAlt}"`
      );
    }

    // 4. Standalone w.rel.{f, s, a, c} resolution (both numeric index 0 and string ID without S.byId)
    const picks = Engine.distractors.pick(syntheticZeroRelWord, 3, {
      pool: [words[0], words[1], words[2], words[3], words[4], syntheticZeroRelWord],
      deterministic: true
    });
    assert.equal(picks.some(p => p.id === words[0].id), false, 'Numeric index 0 synonym in w.rel.s must be excluded');
    assert.equal(picks.some(p => p.id === words[1].id), true, 'String ID confusable in w.rel.c must be prioritized');
  } finally {
    // Restore full mockStore for subsequent suites
    Engine.init(mockStore);
  }
}

function testSrsV2(ctx) {
  const { Engine, words, setMaps } = ctx;
  const { srs } = Engine;
  const DAY = 86400000;
  // Base local timestamp: 2026-12-07 21:00:00
  const t0 = new Date(2026, 11, 7, 21, 0, 0, 0).getTime();

  // 1. Legacy v1 record migration
  const legacyV1 = { stage: 4, reviewedAt: t0 - 15 * DAY, dueAt: t0 - 1000, lapses: 2 };
  const norm = srs.normalizeRecord(legacyV1, 'good');
  assert.equal(norm.v, 2);
  assert.equal(norm.stage, 4);
  assert.equal(norm.ef, 2.5);
  assert.equal(norm.lapses, 2);
  assert.equal(norm.leech, false);
  assert.equal(srs.isDue(norm, 'good', t0), true);

  // 2. SRS-01 Fix: 'again' keeps word due via pendingStep > 0 even while dueAt is +10m in future!
  const sMap = {};
  const mMap = {};
  setMaps(sMap, mMap);
  const w1 = words[0];
  const rAgain = srs.evaluateRating(w1.id, 'again', sMap, mMap, { nowMs: t0 });
  sMap[w1.id] = rAgain.record;
  mMap[w1.id] = rAgain.masteryState;
  assert.equal(rAgain.masteryState, 'again');
  assert.equal(rAgain.record.pendingStep, 2);
  assert.equal(rAgain.intervalLabel, '10分钟后');
  assert.equal(
    srs.isDue(rAgain.record, rAgain.masteryState, t0 + 60 * 1000),
    true,
    'SRS-01 Fix: Word rated "again" 1m ago MUST remain due in Today Review until pendingStep clears'
  );

  // 3. SRS-02 Fix: Early-review anti-inflation guard (<20% of scheduled interval)
  const w2 = words[1];
  const rFirstGood = srs.evaluateRating(w2.id, 'good', sMap, mMap, { nowMs: t0 });
  sMap[w2.id] = rFirstGood.record;
  mMap[w2.id] = rFirstGood.masteryState;
  assert.equal(rFirstGood.record.stage, 2); // 3 days
  const rSpamGood = srs.evaluateRating(w2.id, 'good', sMap, mMap, { nowMs: t0 + 20 * 60000 });
  assert.equal(rSpamGood.isEarlyReview, true, 'Reviewing 20m into a 3-day interval must trigger early-review guard');
  assert.equal(rSpamGood.record.stage, 2, 'Stage must NOT inflate from 2 to 3 after 20 minutes');

  // 4. 04:00 AM circadian study-day alignment & preview consistency
  const dueDate = new Date(rFirstGood.record.dueAt);
  assert.equal(dueDate.getHours(), 4, 'Multi-day intervals must align to 04:00 AM local study-day boundary');
  assert.equal(dueDate.getMinutes(), 0);
  const preview = srs.previewNextIntervals(words[10].id, sMap, mMap, t0);
  const actualGood = srs.evaluateRating(words[10].id, 'good', sMap, mMap, { nowMs: t0 });
  assert.equal(preview.good, actualGood.intervalLabel, 'previewNextIntervals must match deterministic fuzzed intervalLabel');

  // 5. SRS-03 Fix: Mature stage 5 (30d) word rated 'vague' does NOT wipe history to 12h
  const w3 = words[2];
  sMap[w3.id] = srs.normalizeRecord({ stage: 5, reviewedAt: t0 - 30 * DAY, dueAt: t0, ef: 2.5, reps: 5, lapses: 0 }, 'good');
  mMap[w3.id] = 'good';
  const rVague = srs.evaluateRating(w3.id, 'vague', sMap, mMap, { nowMs: t0 });
  assert.equal(rVague.record.relearnFrom, 5, 'relearnFrom must preserve mature stage 5');
  assert.ok(rVague.record.stage >= 3, `Mature 30d word rated vague should roll back gently (got stage ${rVague.record.stage})`);
  assert.equal(rVague.record.pendingStep, 1, 'Vague word still requires 1 intra-session verification today');

  // 6. 'easy' fast-track (Shortcut 4) -> 120d stage 7
  const w4 = words[3];
  const rEasy = srs.evaluateRating(w4.id, 'easy', sMap, mMap, { nowMs: t0 });
  assert.equal(rEasy.record.stage, 7);
  assert.equal(rEasy.masteryState, 'good');
  assert.ok(rEasy.record.ef >= 2.8);

  // 7. Leech detection at 4 lapses & cross-day 3-streak cure
  const wLeech = words[4];
  let curTs = t0;
  for (let k = 1; k <= 4; k++) {
    const res = srs.evaluateRating(wLeech.id, 'again', sMap, mMap, { nowMs: curTs, confusedWithId: words[5].id });
    sMap[wLeech.id] = res.record;
    mMap[wLeech.id] = res.masteryState;
    if (k === 4) assert.equal(res.becameLeech, true, '4th lapse must trigger becameLeech');
    curTs += 15 * 60000;
  }
  assert.ok(srs.getLeechWords(words, sMap).some(w => w.id === wLeech.id), 'getLeechWords must surface leech');
  assert.deepEqual(sMap[wLeech.id].confusedWith, [words[5].id]);

  // Same-day repeated 'good' clicks must NOT fake-cure leech
  let rCure1 = srs.evaluateRating(wLeech.id, 'good', sMap, mMap, { nowMs: curTs });
  sMap[wLeech.id] = rCure1.record; mMap[wLeech.id] = rCure1.masteryState;
  assert.equal(rCure1.record.leech, true);
  let rSameDay = srs.evaluateRating(wLeech.id, 'good', sMap, mMap, { nowMs: curTs + 3600000 });
  assert.equal(rSameDay.record.leech, true, 'Same-day good click must not advance cross-day leech cure');

  // Cross-day recalls 2 and 3 cure the leech
  let day2 = curTs + 2 * DAY;
  let rCure2 = srs.evaluateRating(wLeech.id, 'good', sMap, mMap, { nowMs: day2 });
  sMap[wLeech.id] = rCure2.record; mMap[wLeech.id] = rCure2.masteryState;
  assert.equal(rCure2.record.leech, true);

  let day6 = day2 + 5 * DAY;
  let rCure3 = srs.evaluateRating(wLeech.id, 'good', sMap, mMap, { nowMs: day6 });
  sMap[wLeech.id] = rCure3.record; mMap[wLeech.id] = rCure3.masteryState;
  assert.equal(rCure3.curedLeech, true, '3 distinct cross-day clean recalls must cure leech');
  assert.equal(rCure3.record.leech, false);

  // 8. rankDueWords interleaving & priority
  const rankSrs = {};
  const rankMst = {};
  for (let i = 0; i < 6; i++) {
    rankSrs[words[i].id] = srs.normalizeRecord({ stage: 2, reviewedAt: t0 - 4 * DAY, dueAt: t0 - DAY }, 'good');
    rankMst[words[i].id] = 'good';
    rankSrs[words[1500 + i].id] = srs.normalizeRecord({ stage: 2, reviewedAt: t0 - 4 * DAY, dueAt: t0 - DAY }, 'good');
    rankMst[words[1500 + i].id] = 'good';
  }
  const urgentW = words[3100];
  rankSrs[urgentW.id] = srs.normalizeRecord({ stage: 0, reviewedAt: t0 - 60000, dueAt: t0 + 9 * 60000, pendingStep: 2, lapses: 4, leech: true }, 'again');
  rankMst[urgentW.id] = 'again';

  const ranked = srs.rankDueWords(words, rankSrs, rankMst, t0);
  assert.equal(ranked.length, 13);
  assert.equal(ranked[0].id, urgentW.id, 'Urgent pendingStep+leech word in Ch20 must rank #1 ahead of Ch1');
  let chSwitches = 0;
  for (let i = 2; i < ranked.length; i++) {
    if (ranked[i].chapter !== ranked[i - 1].chapter) chSwitches++;
  }
  assert.ok(chSwitches >= 4, `Expected chapter interleaving across due queue, got ${chSwitches} switches`);

  // 9. Forecast & Memory Pyramid invariants
  const forecast = srs.buildForecast(words, rankSrs, rankMst, 14, t0);
  assert.equal(forecast.length, 14);
  assert.equal(forecast[0].isToday, true);
  assert.equal(forecast[0].count, 13);
  assert.equal(forecast[0].overdueCount, 12);

  const pyramid = srs.buildMemoryPyramid(words, sMap, mMap, day6);
  assert.equal(
    pyramid.longTerm + pyramid.stable + pyramid.consolidating + pyramid.vague + pyramid.relearning + pyramid.fresh,
    words.length,
    'Memory pyramid buckets must partition all 3,623 words exactly'
  );

  // 10. SRS-07 Fix: mergeBackupRecords timestamp resolution & split-brain prevention
  const merged = srs.mergeBackupRecords(
    { [w1.id]: { stage: 2, reviewedAt: t0 - 5000, dueAt: t0 + 3 * DAY, lapses: 3, confusedWith: [words[6].id] } },
    { [w1.id]: 'good' },
    { [w1.id]: { stage: 4, reviewedAt: t0, dueAt: t0 + 15 * DAY, lapses: 1, confusedWith: [words[7].id] }, [w2.id]: { stage: 5, reviewedAt: t0 - 1000, dueAt: t0 + 30 * DAY } },
    { [w1.id]: 'good', [w2.id]: 'again' }
  );
  assert.equal(merged.srs[w1.id].stage, 4, 'Newer reviewedAt timestamp must win');
  assert.equal(merged.srs[w1.id].lapses, 3, 'Cumulative max lapses must be preserved');
  assert.deepEqual(merged.srs[w1.id].confusedWith, [words[7].id, words[6].id]);
  assert.equal(merged.mastery[w2.id], 'again');
  assert.equal(merged.srs[w2.id].stage, 0, 'Split-brain mastery=again with stage=5 must repair stage to 0 and save relearnFrom');
  assert.equal(merged.srs[w2.id].relearnFrom, 5);
}

function testSessionEngine(ctx) {
  const { Engine, words } = ctx;
  const pool = words.slice(0, 35);
  const sess = Engine.session.create({ pool, batchSize: 15, mode: 'typing', deck: 'due' });

  assert.equal(sess.getProgress().batchTotal, 15);
  assert.equal(sess.isBatchComplete(), false);

  // Verify initial peek(-1), peek(0), peek(1) read-only invariants
  assert.equal(sess.peek(-1), null, 'peek(-1) at cursor 0 must return null');
  assert.equal(sess.peek(0).word.id, pool[0].id);
  assert.equal(sess.peek(0).isRetry, false);
  assert.equal(sess.peek(0).queueIndex, 0);
  assert.equal(sess.peek(1).word.id, pool[1].id);
  assert.equal(sess.peek(1).queueIndex, 1);
  assert.equal(sess.current().index, 0, 'peek() must never mutate cursor');

  // Fail word 0 ('again' -> inserted at cursor + 1 + 3 = index 4)
  // Hesitate on word 1 ('vague' -> inserted at cursor + 1 + 6 = index 8)
  const w0 = sess.current().word;
  sess.recordResult({ wordId: w0.id, outcome: 'again', wrongInput: 'atmsphere' });
  const w1 = sess.current().word;
  sess.recordResult({ wordId: w1.id, outcome: 'vague', pickedWrongId: words[99].id });

  assert.equal(sess.getProgress().pendingRetries, 2, 'Both again and vague items must be queued for intra-session verification');

  // Cursor is now at 2 (pool[2]). Answer good on cursor 2 -> moves to cursor 3 (pool[3]).
  assert.equal(sess.current().word.id, pool[2].id);
  sess.recordResult({ wordId: pool[2].id, outcome: 'good' });
  assert.equal(sess.current().index, 3);
  assert.equal(sess.current().word.id, pool[3].id);

  // At cursor 3 (pool[3]), index 4 is w0's retry card! Verify peek(1) sees the retry card accurately!
  const nextRetryPeek = sess.peek(1);
  assert.ok(nextRetryPeek, 'peek(1) before retry slot must return retry preview');
  assert.equal(nextRetryPeek.word.id, w0.id, 'peek(1) must preview queued retry word w0 rather than chapter list neighbor');
  assert.equal(nextRetryPeek.isRetry, true);
  assert.equal(nextRetryPeek.retryCount, 1);
  assert.equal(nextRetryPeek.queueIndex, 4);
  assert.equal(sess.current().index, 3, 'peek(1) must not advance cursor');

  // Step onto the retry card at cursor 4 and verify peek(-1) and peek(1) around the retry card!
  sess.recordResult({ wordId: pool[3].id, outcome: 'good' });
  assert.equal(sess.current().index, 4);
  assert.equal(sess.current().word.id, w0.id);
  assert.equal(sess.current().isRetry, true);

  const prevAroundRetry = sess.peek(-1);
  const nextAroundRetry = sess.peek(1);
  assert.equal(prevAroundRetry.word.id, pool[3].id, 'peek(-1) on retry card must point to queue[3] (pool[3])');
  assert.equal(prevAroundRetry.isRetry, false);
  assert.equal(prevAroundRetry.queueIndex, 3);
  assert.equal(nextAroundRetry.word.id, pool[4].id, 'peek(1) on retry card must point to queue[5] (pool[4])');
  assert.equal(nextAroundRetry.isRetry, false);
  assert.equal(nextAroundRetry.queueIndex, 5);

  // Drain the entire batch (answering 'good' on remaining items including retries)
  let safety = 0;
  while (!sess.isBatchComplete() && safety++ < 40) {
    const cur = sess.current();
    sess.recordResult({ wordId: cur.word.id, outcome: 'good' });
  }
  assert.equal(sess.isBatchComplete(), true);
  assert.equal(sess.peek(0), null, 'peek(0) when batch complete (cursor === queue.length) must return null');
  assert.ok(sess.peek(-1)?.word, 'peek(-1) at end-of-batch cursor must inspect final card');

  const summary = sess.getSummary();
  assert.equal(summary.totalUnique, 15);
  assert.equal(summary.doneUnique, 15);
  assert.equal(summary.firstTryOk, 13);
  assert.equal(summary.accuracyPct, Math.round(13 / 15 * 100));
  assert.equal(summary.missedItems.length, 2);
  assert.equal(summary.missedItems[0].wrongInputs[0], 'atmsphere');
  assert.equal(summary.hasNextBatch, true);

  // Create 1-click missed drill
  const drill = sess.createMissedDrill('cloze');
  assert.equal(drill.getProgress().batchTotal, 2);
  assert.equal(drill.mode, 'cloze');

  // Advance through batches 2 (15 words) and 3 (5 words)
  assert.equal(sess.nextBatch(), true);
  assert.equal(sess.getProgress().batchTotal, 15);
  assert.equal(sess.nextBatch(), true);
  assert.equal(sess.getProgress().batchTotal, 5);
  assert.equal(sess.nextBatch(), false);
}

function testSpellingAndAntiSpoiler(ctx) {
  const { Engine, words, mockStore } = ctx;
  const { spelling } = Engine;

  // 1. Positive UK <-> US IELTS official equivalence pairs
  const validUkUsPairs = [
    ['vapour', 'vapor'],
    ['behaviour', 'behavior'],
    ['favourable', 'favorable'],
    ['colour', 'color'],
    ['flavour', 'flavor'],
    ['harbour', 'harbor'],
    ['labour', 'labor'],
    ['honour', 'honor'],
    ['rumour', 'rumor'],
    ['parlour', 'parlor'],
    ['jeopardise', 'jeopardize'],
    ['fertilise', 'fertilize'],
    ['hybridisation', 'hybridization'],
    ['synthesise', 'synthesize'],
    ['emphasise', 'emphasize'],
    ['recognise', 'recognize'],
    ['civilisation', 'civilization'],
    ['organisation', 'organization'],
    ['apologise', 'apologize'],
    ['analyse', 'analyze'],
    ['paralyse', 'paralyze'],
    ['plough', 'plow'],
    ['mould', 'mold'],
    ['artefact', 'artifact'],
    ['catalogue', 'catalog'],
    ['programme', 'program'],
    ['aluminium', 'aluminum'],
    ['grey', 'gray'],
    ['sulphur', 'sulfur'],
    ['manoeuvre', 'maneuver'],
    ['enrol', 'enroll'],
    ['fulfil', 'fulfill'],
    ['instalment', 'installment'],
    ['sceptical', 'skeptical'],
    ['jewellery', 'jewelry'],
    ['counsellor', 'counselor'],
    ['travelling', 'traveling'],
    ['fibre', 'fiber'],
    ['archaeology', 'archeology'],
    ['aesthetic', 'esthetic'],
    ['defence', 'defense'],
    ['licence', 'license'],
    // Directional UK -> US
    ['storey', 'story'],
    ['tyre', 'tire'],
    ['cheque', 'check'],
    ['draught', 'draft'],
    ['kerb', 'curb']
  ];

  for (const [head, user] of validUkUsPairs) {
    const res = spelling.grade(head, user);
    assert.equal(res.ok, true, `IELTS UK/US pair should pass: headword="${head}", typed="${user}"`);
    assert.equal(res.isUsUkVariant, true);
    assert.ok(res.variantBanner.includes(head));
  }

  // 2. Strict False-Friend & Asymmetric Blocklist (MUST NEVER cross-accept!)
  const forbiddenPairs = [
    ['desert', 'dessert'],
    ['advise', 'advice'],
    ['devise', 'device'],
    ['story', 'storey'],
    ['tire', 'tyre'],
    ['check', 'cheque'],
    ['curb', 'kerb'],
    ['draft', 'draught'],
    ['pour', 'por'],
    ['downpour', 'downpor'],
    ['sour', 'sor'],
    ['flour', 'flor'],
    ['devour', 'devor'],
    ['exercise', 'exercize'],
    ['advertise', 'advertize'],
    ['compromise', 'compromize'],
    ['supervise', 'supervize'],
    ['enterprise', 'enterprize'],
    ['promise', 'promize'],
    ['massacre', 'massacer'],
    ['vogue', 'vog'],
    ['sunrise', 'sunrize'],
    ['downsize', 'downsise'],
    ['promising', 'promizing'],
    ['enterprising', 'enterprizing']
  ];

  for (const [head, wrong] of forbiddenPairs) {
    const res = spelling.grade(head, wrong);
    assert.equal(res.ok, false, `False-friend "${wrong}" MUST NOT be accepted for "${head}"`);
  }

  // 3. Damerau-Levenshtein character-level diff & diagnostic error classification
  const dDouble = spelling.grade('accommodation', 'accomodation');
  assert.equal(dDouble.ok, false);
  assert.equal(dDouble.errorCategory, 'double-consonant');
  assert.ok(dDouble.diffOps.some(o => o.op === 'missing' && o.expected === 'm'));

  const dSwap = spelling.grade('receive', 'recieve');
  assert.equal(dSwap.errorCategory, 'transposition');
  assert.ok(dSwap.diffOps.some(o => o.op === 'swap' && o.expected === 'ei' && o.actual === 'ie'));

  const dVowel = spelling.grade('definitely', 'definately');
  assert.equal(dVowel.errorCategory, 'vowel-swap');

  const dSilent = spelling.grade('knight', 'night');
  assert.equal(dSilent.errorCategory, 'silent-letter');

  const dUsNear = spelling.grade('hybridisation', 'hybridizaton');
  assert.equal(dUsNear.ok, false);
  const nonOk = dUsNear.diffOps.filter(o => o.op !== 'ok');
  assert.equal(nonOk.length, 1, 'Diff against closest US variant should isolate the single missing "i"');
  assert.equal(nonOk[0].op, 'missing');
  assert.equal(nonOk[0].expected, 'i');

  // 4. Root-stem anti-spoiler cloze tokenizer verification on real corpus leaks (maskRootStems: true)
  const mustMaskRootCases = [
    ['destructive', 'Causing great damage or destruction.', 'destruction'],
    ['dividend', 'a number to be divided by another number in division', 'divided'],
    ['dividend', 'a number to be divided by another number in division', 'division'],
    ['sandy', 'Covered with sand or containing a lot of sand.', 'sand'],
    ['stony', 'Covered with or containing many stones.', 'stones'],
    ['snowy', 'Marked by snowfall or by snow lying on the ground.', 'snow'],
    ['wooden', 'made of wood', 'wood'],
    ['spicy', 'containing spices, often with a strong, hot flavour', 'spices'],
    ['musical', 'Relating to music, or showing skill and interest in it.', 'music'],
    ['forestry', 'The science and practice of planting, managing, and caring for forests.', 'forests'],
    ['electronics', 'the study and use of electronic circuits and devices', 'electronic'],
    ['African', 'relating to Africa or its people', 'Africa'],
    ['European', 'Relating to Europe or its people.', 'Europe'],
    ['painter', 'Someone who creates pictures using paint.', 'paint'],
    ['steamer', 'A boat or ship powered by steam.', 'steam'],
    ['inappropriate', 'Not suitable or appropriate for a particular situation.', 'appropriate'],
    ['reproduce', 'To produce new living organisms of the same kind.', 'produce'],
    ['overcoat', 'a long warm coat worn over other clothes', 'coat'],
    ['transplant', 'To move an organ or plant into a new location.', 'plant'],
    ['overnight', 'during the night or for one night', 'night']
  ];

  for (const [head, sentence, leakWord] of mustMaskRootCases) {
    const toks = spelling.tokenizeCloze(sentence, head, { maskRootStems: true });
    assert.equal(toks.map(t => t.text).join(''), sentence, 'Non-destructive join invariant failed');
    assert.ok(
      toks.some(t => t.mask && t.text.toLowerCase() === leakWord.toLowerCase()),
      `Root leak "${leakWord}" in "${sentence}" MUST be masked for headword "${head}" when maskRootStems=true`
    );
  }

  // Ensure zero false-positive masking on unrelated prefix-lookalikes
  const noFalseMaskCases = [
    ['microbe', 'A living organism too small to see without a microscope', 'microscope'],
    ['throw', 'To send something through the air using your hand', 'through'],
    ['quantum', 'A discrete unit in which a physical quantity is measured.', 'quantity']
  ];
  for (const [head, sentence, safeWord] of noFalseMaskCases) {
    const toks = spelling.tokenizeCloze(sentence, head, { maskRootStems: true });
    assert.equal(toks.map(t => t.text).join(''), sentence);
    assert.equal(
      toks.some(t => t.mask && t.text.toLowerCase() === safeWord.toLowerCase()),
      false,
      `Unrelated word "${safeWord}" must NOT be falsely masked for "${head}"`
    );
  }

  // Verify non-destructive invariant across ALL 3,623 definitions
  for (const w of words) {
    const def = mockStore.definitionEn(w);
    const toks = spelling.tokenizeCloze(def, w.word, { maskRootStems: true, wordObj: w });
    assert.equal(toks.map(t => t.text).join(''), def);
  }
}

function testBoundaryWordsZeroOverMasking(ctx) {
  const { Engine, byId } = ctx;

  // 1. ielts-00100 parallel -> must mask ONLY 'parallel', NEVER 'parallelogram'
  const wParallel = byId.get('ielts-00100');
  assert.equal(wParallel?.word, 'parallel');
  const qParallel = Engine.cloze.buildQuestion(wParallel, { preferExample: true, deterministic: true });
  assert.equal(qParallel.sourceType, 'example');
  assert.equal(qParallel.promptEn, wParallel.examples[0][0]);
  const parallelMasks = qParallel.promptTokens.filter(t => t.mask).map(t => t.text);
  assert.deepEqual(parallelMasks.map(s => s.toLowerCase()), ['parallel']);
  assert.ok(
    qParallel.promptTokens.some(t => !t.mask && t.text.includes('parallelogram')),
    'parallelogram MUST remain unmasked in parallel example sentence'
  );

  // 2. ielts-02644 deter -> must mask ONLY 'deter', NEVER 'determined'
  const wDeter = byId.get('ielts-02644');
  assert.equal(wDeter?.word, 'deter');
  const qDeter = Engine.cloze.buildQuestion(wDeter, { preferExample: true, deterministic: true });
  assert.equal(qDeter.sourceType, 'example');
  assert.equal(qDeter.promptEn, wDeter.examples[0][0]);
  const deterMasks = qDeter.promptTokens.filter(t => t.mask).map(t => t.text);
  assert.deepEqual(deterMasks.map(s => s.toLowerCase()), ['deter']);
  assert.ok(
    qDeter.promptTokens.some(t => !t.mask && t.text.includes('determined')),
    'determined MUST remain unmasked in deter example sentence'
  );

  // 3. ielts-03464 severe -> must mask ONLY 'Severe', NEVER 'several'
  const wSevere = byId.get('ielts-03464');
  assert.equal(wSevere?.word, 'severe');
  const qSevere = Engine.cloze.buildQuestion(wSevere, { preferExample: true, deterministic: true });
  assert.equal(qSevere.sourceType, 'example');
  assert.equal(qSevere.promptEn, wSevere.examples[0][0]);
  const severeMasks = qSevere.promptTokens.filter(t => t.mask).map(t => t.text);
  assert.deepEqual(severeMasks.map(s => s.toLowerCase()), ['severe']);
  assert.ok(
    qSevere.promptTokens.some(t => !t.mask && t.text.includes('several')),
    'several MUST remain unmasked in severe example sentence'
  );

  // 4. ielts-00794 dividend -> Cloze sentence masks ONLY 'dividend' (leaving 'division' & 'divided' unmasked),
  //    while maskedDefTokens (maskRootStems: true) DOES mask root spoiler 'divided'
  const wDividend = byId.get('ielts-00794');
  assert.equal(wDividend?.word, 'dividend');
  const qDividend = Engine.cloze.buildQuestion(wDividend, { preferExample: true, deterministic: true });
  assert.equal(qDividend.sourceType, 'example');
  assert.equal(qDividend.promptEn, wDividend.examples[0][0]);
  const dividendMasks = qDividend.promptTokens.filter(t => t.mask).map(t => t.text);
  assert.deepEqual(dividendMasks.map(s => s.toLowerCase()), ['dividend']);
  const unmaskedDividendText = qDividend.promptTokens.filter(t => !t.mask).map(t => t.text).join('');
  assert.ok(unmaskedDividendText.includes('division') && unmaskedDividendText.includes('divided'),
    'division and divided MUST remain unmasked in dividend Cloze sentence');
  assert.ok(
    qDividend.maskedDefTokens.some(t => t.mask && t.text.toLowerCase() === 'divided'),
    'dividend definitionEn root spoiler "divided" MUST remain masked in maskedDefTokens'
  );

  // 5. ielts-02774 spy -> 3-letter consonant+y verb must match examples[0] ('spied' / 'spies') cleanly
  const wSpy = byId.get('ielts-02774');
  assert.equal(wSpy?.word, 'spy');
  const qSpy = Engine.cloze.buildQuestion(wSpy, { preferExample: true, deterministic: true });
  assert.equal(qSpy.sourceType, 'example');
  assert.equal(qSpy.promptEn, wSpy.examples[0][0], 'spy must hit first example sentence examples[0] (spied/spies)');
  const spyMasks = qSpy.promptTokens.filter(t => t.mask).map(t => t.text);
  assert.equal(spyMasks.length, 1, 'spy example[0] must have exactly 1 clean blank');
  assert.equal(Engine.spelling.grade('spy', qSpy.targetAnswer, { extraAccepted: qSpy.acceptedAnswers }).ok, true);
  assert.equal(Engine.spelling.grade('spy', 'spy', { extraAccepted: qSpy.acceptedAnswers }).ok, true);
}

function testFullCorpusClozeAndDistractors(ctx) {
  const { Engine, words, byId, relationsOverride, examplesOverride } = ctx;

  // Test relations override integration: inject a synonym & a confusable on word 0 ('atmosphere')
  const wAtm = words[0];
  const wSyn = words.find(w => w.word === 'surroundings');
  const wConf = words.find(w => w.word === 'hemisphere');
  relationsOverride.set(wAtm.id, { family: [], synonyms: [wSyn], antonyms: [], confusables: [wConf] });

  const atmPicks = Engine.distractors.pick(wAtm, 3, { quizType: 'en2zh', deterministic: true });
  assert.equal(atmPicks.length, 3);
  assert.equal(atmPicks.some(d => d.id === wSyn.id), false, 'Curated synonyms must NEVER appear as distractors');
  assert.equal(atmPicks.some(d => d.id === wConf.id), true, 'Curated confusable should be prioritized');

  const contrast = Engine.distractors.buildContrast(wAtm, wConf);
  assert.ok(contrast && Array.isArray(contrast.targetDiff) && Array.isArray(contrast.pickedDiff));
  assert.equal(contrast.targetDiff.map(s => s.text).join(''), wAtm.word);
  assert.equal(contrast.pickedDiff.map(s => s.text).join(''), wConf.word);
  assert.ok(contrast.reasonTag && contrast.diagnosticHint);

  relationsOverride.delete(wAtm.id);

  // Test irregular past inflection grading ('flee' -> 'fled')
  const wFlee = words.find(w => w.word === 'flee');
  if (wFlee) {
    examplesOverride.set(wFlee.id, [{ en: 'Thousands of villagers fled the valley before dawn.', zh: '数千名村民在黎明前逃离了山谷。' }]);
    const fleeQ = Engine.cloze.buildQuestion(wFlee, { preferExample: true, deterministic: true });
    assert.equal(fleeQ.sourceType, 'example');
    assert.equal(fleeQ.targetAnswer, 'fled');
    assert.equal(Engine.spelling.grade(wFlee.word, 'fled', { extraAccepted: fleeQ.acceptedAnswers }).ok, true);
    assert.equal(Engine.spelling.grade(wFlee.word, 'flee', { extraAccepted: fleeQ.acceptedAnswers }).ok, true);
    examplesOverride.delete(wFlee.id);
  }

  // EXHAUSTIVE 3,623-WORD REAL ENRICHED CORPUS SWEEP (app/lexicon-data.json)
  let exampleBacked = 0;
  let firstExampleBacked = 0;
  let collocationModeBacked = 0;

  for (const w of words) {
    const q = Engine.cloze.buildQuestion(w, { preferExample: true, distractorCount: 3, deterministic: true });
    assert.ok(q, `Cloze question returned null for ${w.id} (${w.word})`);
    assert.equal(
      q.sourceType,
      'example',
      `Word ${w.id} (${w.word}) did not hit sourceType === "example" on lexicon-data.json (got ${q.sourceType})`
    );
    exampleBacked++;
    if (q.promptEn === w.examples[0][0]) firstExampleBacked++;

    // 1. Non-destructive prompt reconstruction & guaranteed blank hit
    assert.equal(q.promptTokens.map(t => t.text).join(''), q.promptEn);
    const maskedTokens = q.promptTokens.filter(t => t.mask);
    assert.ok(maskedTokens.length >= 1, `No masked blank token for ${w.id} (${w.word}) in "${q.promptEn}"`);
    assert.ok(q.promptZh && q.promptZh.length > 0, `Missing Chinese cue for ${w.id}`);

    // 2. Both surface targetAnswer and canonical headword must grade OK
    assert.equal(
      Engine.spelling.grade(w.word, q.targetAnswer, { extraAccepted: q.acceptedAnswers }).ok,
      true,
      `targetAnswer "${q.targetAnswer}" failed grading for ${w.word}`
    );
    assert.equal(
      Engine.spelling.grade(w.word, w.word, { extraAccepted: q.acceptedAnswers }).ok,
      true,
      `canonical headword "${w.word}" failed grading`
    );

    // 3. 4 distinct choices, contains target, zero duplicate headwords
    assert.equal(q.choices.length, 4, `Expected 4 choices for ${w.id}`);
    const choiceIds = new Set(q.choices.map(c => c.id));
    const choiceWords = new Set(q.choices.map(c => c.word.toLowerCase()));
    assert.equal(choiceIds.size, 4, `Duplicate choice IDs for ${w.id}`);
    assert.equal(choiceWords.size, 4, `Duplicate choice headwords for ${w.id}`);
    assert.equal(choiceIds.has(w.id), true);

    // 4. Verify collocation-first mode (preferExample: false) also hits 100% collocation across all 3,623 words
    const qCol = Engine.cloze.buildQuestion(w, { preferExample: false, distractorCount: 0, deterministic: true });
    assert.equal(qCol.sourceType, 'collocation', `Collocation mode missed for ${w.id} (${w.word})`);
    collocationModeBacked++;

    // 5. Audio-mode distractor check on subset
    if (byId.get(w.id) && w.id.endsWith('00')) {
      const audioDist = Engine.distractors.pick(w, 3, { quizType: 'audio2en', deterministic: true });
      assert.equal(audioDist.length, 3);
    }
  }

  assert.equal(exampleBacked, words.length, '100% of 3,623 words must hit sourceType === "example"');
  assert.equal(firstExampleBacked, words.length, '100% of 3,623 words must hit first example examples[0]');
  assert.equal(collocationModeBacked, words.length, '100% of 3,623 words must hit collocation when preferExample=false');

  return { exampleBacked, firstExampleBacked, collocationModeBacked };
}

function main() {
  const tStart = performance.now();
  const ctx = loadCorpusAndEngine();
  const altPerf = testBidirectionalAltSpellingsPerf(ctx);
  testStandaloneSchemaFallbacks(ctx);
  testSrsV2(ctx);
  testSessionEngine(ctx);
  testSpellingAndAntiSpoiler(ctx);
  testBoundaryWordsZeroOverMasking(ctx);
  const stats = testFullCorpusClozeAndDistractors(ctx);
  const elapsedMs = (performance.now() - tStart).toFixed(1);

  console.log(`[PASS] CijianEngine v2.0.0 verified on real lexicon-data.json (${ctx.words.length} words) in ${elapsedMs} ms`);
  console.log(`       - Bi-directional S.altSpellingsOf <-> getAcceptedVariants: 0 recursion errors, 3,623 words in ${altPerf.elapsedMs.toFixed(2)} ms (< 100 ms, ${altPerf.totalAlts} variants)`);
  console.log(`       - Standalone v2 Schema Fallbacks ([[en, zh]] tuples, w.alt, w.rel.{f,s,a,c} ID & index-0): OK`);
  console.log(`       - SRS v2 (9 stages, 4 ratings, pendingStep fix, early-review guard, 04:00 rollover, leech detect/cure, forecast, pyramid, backup merge): OK`);
  console.log(`       - Quantitative Session + peek(-1/+1) around isRetry cards: OK`);
  console.log(`       - Boundary Words Zero Over-Masking (parallel/parallelogram, deter/determined, severe/several, dividend/division, spy->spied): OK`);
  console.log(`       - Full-Corpus Cloze & Smart Distractors: 100.00% (${stats.exampleBacked}/${ctx.words.length} example, ${stats.firstExampleBacked}/${ctx.words.length} examples[0] hit, ${stats.collocationModeBacked}/${ctx.words.length} collocation, 0 failures)`);
}

main();
