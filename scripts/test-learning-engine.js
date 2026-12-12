#!/usr/bin/env node
/**
 * 词间 · 认知学习引擎 (app/learning-engine.js) 零依赖自动化回归与 3,623 词全量增强词库仿真校验
 * 运行方式: node scripts/test-learning-engine.js
 */
'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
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

  // 5. SRS-03 Fix: Mature stage 5 (30d) word rated 'vague' rolls back gently WITHOUT sticking in today's due queue or allowing 2m bypass!
  const w3 = words[2];
  sMap[w3.id] = srs.normalizeRecord({ stage: 5, reviewedAt: t0 - 30 * DAY, dueAt: t0, ef: 2.5, reps: 5, lapses: 0 }, 'good');
  mMap[w3.id] = 'good';
  const rVague = srs.evaluateRating(w3.id, 'vague', sMap, mMap, { nowMs: t0 });
  sMap[w3.id] = rVague.record;
  mMap[w3.id] = rVague.masteryState;
  assert.equal(rVague.record.relearnFrom, 5, 'relearnFrom must preserve mature stage 5');
  assert.ok(rVague.record.stage >= 3, `Mature 30d word rated vague should roll back gently (got stage ${rVague.record.stage})`);
  assert.equal(rVague.record.pendingStep, 0, 'Mature vague rollback must NOT stick permanently in today due queue');
  assert.equal(srs.isDue(rVague.record, rVague.masteryState, t0), false, 'Mature vague rolled back to future day must NOT be immediately due');
  assert.ok(srs.getRetrievability(rVague.record, t0) <= 0.55, 'Retrievability for vague word must be capped <= 0.55');
  const fcVague = srs.buildForecast([w3], sMap, mMap, 30, t0);
  assert.equal(fcVague[0].count, 0, 'Mature vague word must NOT be dumped into Today forecast bucket');
  assert.equal(fcVague.slice(1).reduce((a, b) => a + b.count, 0), 1, 'Mature vague word must land in its future forecast bucket');
  const rVagueGood2m = srs.evaluateRating(w3.id, 'good', sMap, mMap, { nowMs: t0 + 120000 });
  assert.equal(rVagueGood2m.isEarlyReview, true, 'Good 2m after mature vague must hit early-review guard');
  assert.equal(rVagueGood2m.record.stage, rVague.record.stage, 'Good 2m after mature vague must NOT inflate stage back up');

  // Immature/new word rated vague DOES require 1 intra-session verification and clears cleanly without jumping to 3d
  const wImmVague = words[20];
  const rImmVague = srs.evaluateRating(wImmVague.id, 'vague', {}, {}, { nowMs: t0 });
  assert.equal(rImmVague.record.stage, 1);
  assert.equal(rImmVague.record.pendingStep, 1);
  assert.equal(srs.isDue(rImmVague.record, rImmVague.masteryState, t0), true);
  assert.ok(srs.getRetrievability(rImmVague.record, t0) <= 0.55);
  const rImmGood2m = srs.evaluateRating(wImmVague.id, 'good', { [wImmVague.id]: rImmVague.record }, { [wImmVague.id]: 'vague' }, { nowMs: t0 + 120000 });
  assert.equal(rImmGood2m.record.pendingStep, 0);
  assert.equal(rImmGood2m.record.stage, 1, 'Same-day immature vague verification must clear pendingStep without jumping to 3d');

  // 5b. relearnFrom 3-second instant restoration exploit blocked; cross-day >= 8h restore works
  const wExploit = words[21];
  const exS = { [wExploit.id]: srs.normalizeRecord({ stage: 5, reviewedAt: t0 - 30 * DAY, dueAt: t0, ef: 2.5, reps: 5 }, 'good') };
  const exM = { [wExploit.id]: 'good' };
  let exR = srs.evaluateRating(wExploit.id, 'again', exS, exM, { nowMs: t0 }); exS[wExploit.id] = exR.record; exM[wExploit.id] = exR.masteryState;
  exR = srs.evaluateRating(wExploit.id, 'good', exS, exM, { nowMs: t0 + 1000 }); exS[wExploit.id] = exR.record; exM[wExploit.id] = exR.masteryState;
  exR = srs.evaluateRating(wExploit.id, 'vague', exS, exM, { nowMs: t0 + 2000 }); exS[wExploit.id] = exR.record; exM[wExploit.id] = exR.masteryState;
  exR = srs.evaluateRating(wExploit.id, 'good', exS, exM, { nowMs: t0 + 3000 });
  assert.equal(exR.record.stage, 1, '3-second again->good->vague->good must NOT restore stage 4');
  // Cross-day clean recall (>= 8h later on next study day) restores mature stability cleanly
  const exCross = srs.evaluateRating(wExploit.id, 'good', exS, exM, { nowMs: t0 + 2 * DAY });
  assert.equal(exCross.record.stage, 4, 'Cross-day >=8h clean recall must restore relearnFrom-1');
  assert.equal(exCross.record.relearnFrom, 0);

  // 5c. EF=1.30 Stage-2 8-review trap fixed (progresses to Stage 3 by recall #2)
  const wTrap = words[22];
  const trapS = { [wTrap.id]: srs.normalizeRecord({ stage: 2, reviewedAt: t0 - 3 * DAY, dueAt: t0, ef: 1.30, reps: 1, lapses: 5, lBase: 5, leech: false }, 'good') };
  const trapM = { [wTrap.id]: 'good' };
  const tStep1 = srs.evaluateRating(wTrap.id, 'good', trapS, trapM, { nowMs: t0 });
  trapS[wTrap.id] = tStep1.record; trapM[wTrap.id] = tStep1.masteryState;
  const tStep2 = srs.evaluateRating(wTrap.id, 'good', trapS, trapM, { nowMs: tStep1.record.dueAt + 60000 });
  assert.ok(tStep2.record.stage >= 3, `EF=1.30 word must progress to stage >= 3 by recall #2 (got stage ${tStep2.record.stage})`);

  // 5d. Early-review reviewedAt ratchet fixed (explicit s & original reviewedAt preserved)
  const wRatchet = words[23];
  const ratS = { [wRatchet.id]: srs.normalizeRecord({ stage: 5, reviewedAt: t0, dueAt: t0 + 30 * DAY, s: 30, ef: 2.5, reps: 5 }, 'good') };
  const ratM = { [wRatchet.id]: 'good' };
  const rRat1 = srs.evaluateRating(wRatchet.id, 'good', ratS, ratM, { nowMs: t0 + 5 * DAY });
  assert.equal(rRat1.isEarlyReview, true);
  assert.equal(rRat1.record.reviewedAt, t0, 'Early review must preserve original reviewedAt anchor (no ratchet)');
  assert.equal(rRat1.record.s, 30, 'Early review must preserve explicit stabilityDays s');
  // Clock skew backwards (nowMs < prev.reviewedAt) handled gracefully without corrupting s or reviewedAt
  const rSkew = srs.evaluateRating(wRatchet.id, 'good', ratS, ratM, { nowMs: t0 - 3600000 });
  assert.equal(rSkew.isEarlyReview, true);
  assert.equal(rSkew.record.reviewedAt, t0);
  assert.equal(rSkew.record.s, 30);

  // 6. 'easy' fast-track (Shortcut 4) -> 120d stage 7
  const w4 = words[3];
  const rEasy = srs.evaluateRating(w4.id, 'easy', sMap, mMap, { nowMs: t0 });
  assert.equal(rEasy.record.stage, 7);
  assert.equal(rEasy.masteryState, 'good');
  assert.ok(rEasy.record.ef >= 2.8);

  // 7. Leech detection at EXACT threshold 4 (NOT 3), cross-day 3-streak cure, AND ZERO zombie resurrection!
  const wLeech = words[4];
  let curTs = t0;
  for (let k = 1; k <= 4; k++) {
    const res = srs.evaluateRating(wLeech.id, 'again', sMap, mMap, { nowMs: curTs, confusedWithId: words[5].id });
    sMap[wLeech.id] = res.record;
    mMap[wLeech.id] = res.masteryState;
    if (k === 3) {
      assert.equal(res.record.leech, false, '3 lapses must NOT trigger leech (threshold is 4)');
      assert.equal(srs.getLeechWords(words, sMap).some(w => w.id === wLeech.id), false, 'getLeechWords must NOT include 3-lapse word');
    }
    if (k === 4) assert.equal(res.becameLeech, true, '4th lapse must trigger becameLeech');
    curTs += 15 * 60000;
  }
  assert.ok(srs.getLeechWords(words, sMap).some(w => w.id === wLeech.id), 'getLeechWords must surface 4-lapse leech');
  assert.deepEqual(sMap[wLeech.id].confusedWith, [words[5].id]);

  // Same-day repeated 'good' clicks must NOT fake-cure leech
  let rCure1 = srs.evaluateRating(wLeech.id, 'good', sMap, mMap, { nowMs: curTs });
  sMap[wLeech.id] = rCure1.record; mMap[wLeech.id] = rCure1.masteryState;
  assert.equal(rCure1.record.leech, true);
  let rSameDay = srs.evaluateRating(wLeech.id, 'good', sMap, mMap, { nowMs: curTs + 3600000 });
  assert.equal(rSameDay.record.leech, true, 'Same-day good click must not advance cross-day leech cure');

  // Cross-day recalls 2 and 3 cure the leech permanently (AND decay confusedWith after 2 clean recalls!)
  let day2 = curTs + 2 * DAY;
  let rCure2 = srs.evaluateRating(wLeech.id, 'good', sMap, mMap, { nowMs: day2 });
  sMap[wLeech.id] = rCure2.record; mMap[wLeech.id] = rCure2.masteryState;
  assert.equal(rCure2.record.leech, true);
  assert.deepEqual(rCure2.record.confusedWith, [], '2 clean recalls must decay oldest confusedWith entry');

  let day6 = day2 + 5 * DAY;
  let rCure3 = srs.evaluateRating(wLeech.id, 'good', sMap, mMap, { nowMs: day6 });
  sMap[wLeech.id] = rCure3.record; mMap[wLeech.id] = rCure3.masteryState;
  assert.equal(rCure3.curedLeech, true, '3 distinct cross-day clean recalls must cure leech');
  assert.equal(rCure3.record.leech, false);
  assert.equal(rCure3.record.lBase, 4, 'lBase must snapshot lapse count at cure');
  // CRITICAL ZOMBIE-LEECH REGRESSION ASSERTIONS:
  assert.equal(srs.normalizeRecord(sMap[wLeech.id], mMap[wLeech.id]).leech, false, 'normalizeRecord MUST NOT resurrect cured leech');
  assert.equal(srs.getLeechWords(words, sMap).some(w => w.id === wLeech.id), false, 'getLeechWords MUST NOT list cured leech');
  // 4 NEW lapses (total 8) legitimately re-triggers leech
  let reTs = day6 + DAY;
  for (let k = 1; k <= 4; k++) {
    const rr = srs.evaluateRating(wLeech.id, 'again', sMap, mMap, { nowMs: reTs });
    sMap[wLeech.id] = rr.record; mMap[wLeech.id] = rr.masteryState;
    if (k < 4) assert.equal(rr.record.leech, false);
    else assert.equal(rr.becameLeech, true, '4 NEW lapses after cure must re-trigger becameLeech');
    reTs += 15 * 60000;
  }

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
  assert.equal(merged.srs[w2.id].dueAt, (t0 - 1000) + 10 * 60000, 'Split-brain again repair must recalculate dueAt to +10m');

  // 10b. mergeBackupRecords must NOT re-infect cured leech & must recalculate split-brain good dueAt
  const mergedCure = srs.mergeBackupRecords(
    { [w1.id]: { stage: 5, reviewedAt: t0, dueAt: t0 + 30 * DAY, lapses: 4, lBase: 4, leech: false } },
    { [w1.id]: 'good' },
    {
      [w1.id]: { stage: 2, reviewedAt: t0 - 10 * DAY, dueAt: t0 - 7 * DAY, lapses: 4, leech: true },
      [w2.id]: { stage: 0, reviewedAt: t0, dueAt: t0 + 10 * 60000, pendingStep: 2 }
    },
    { [w1.id]: 'good', [w2.id]: 'good' }
  );
  assert.equal(mergedCure.srs[w1.id].leech, false, 'Newer cured leech must NOT be re-infected by older backup');
  assert.equal(mergedCure.srs[w2.id].stage, 2);
  assert.ok((mergedCure.srs[w2.id].dueAt - t0) >= 2 * DAY, 'Split-brain good repair must recalculate dueAt to ~3 days');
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
    // Directional UK -> US (plus corpus curb='路缘石（美式）' -> UK kerb)
    ['storey', 'story'],
    ['tyre', 'tire'],
    ['cheque', 'check'],
    ['draught', 'draft'],
    ['kerb', 'curb'],
    ['curb', 'kerb']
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

function testDstRolloverAndForecast() {
  const enginePath = path.join(ROOT, 'app', 'learning-engine.js');
  const script = `
    const assert = require('node:assert/strict');
    const fs = require('node:fs');
    const vm = require('node:vm');
    globalThis.window = globalThis;
    vm.runInThisContext(fs.readFileSync(${JSON.stringify(enginePath)}, 'utf8'));
    const E = globalThis.CijianEngine;
    const DAY = 86400000;
    const fakeWords = [
      { id: 'w1', word: 'one', chapter: 'c1' },
      { id: 'w2', word: 'two', chapter: 'c1' },
      { id: 'w3', word: 'three', chapter: 'c1' }
    ];
    // 1. US Spring-Forward DST: 2026-03-08 02:00 -> 03:00 (23-hour day in America/New_York)
    const mar7_2200 = new Date(2026, 2, 7, 22, 0, 0, 0).getTime();
    const mar8_0330 = new Date(2026, 2, 8, 3, 30, 0, 0).getTime();
    const mar8_0430 = new Date(2026, 2, 8, 4, 30, 0, 0).getTime();
    assert.equal(E.srs.studyDayKey(mar7_2200), '2026-03-07');
    assert.equal(E.srs.studyDayKey(mar8_0330), '2026-03-07', '03:30 AM before 04:00 rollover belongs to previous study day');
    assert.equal(E.srs.studyDayKey(mar8_0430), '2026-03-08', '04:30 AM on DST spring-forward MUST be 2026-03-08');
    const r1 = E.srs.evaluateRating('w1', 'vague', {}, {}, { nowMs: mar7_2200 });
    const r2 = E.srs.evaluateRating('w2', 'good', {}, {}, { nowMs: mar7_2200 });
    const r3 = E.srs.evaluateRating('w3', 'good', { w3: { stage: 2, reviewedAt: mar7_2200 - 3 * DAY, dueAt: mar7_2200, ef: 2.5, reps: 1 } }, { w3: 'good' }, { nowMs: mar7_2200 });
    const sMap = { w1: { ...r1.record, pendingStep: 0 }, w2: r2.record, w3: r3.record };
    const mMap = { w1: 'good', w2: 'good', w3: 'good' };
    const fc = E.srs.buildForecast(fakeWords, sMap, mMap, 10, mar7_2200);
    assert.equal(fc[0].count, 0, 'Tomorrow DST review must NOT dump into Today');
    assert.equal(fc[1].count, 1, '1d review across spring-forward DST must land on offset 1 (2026-03-08)');
    assert.equal(fc[1].dateKey, '2026-03-08');
    assert.equal(fc[3].count, 1, '3d review across spring-forward DST must land on offset 3 (2026-03-10)');
    assert.equal(fc[3].dateKey, '2026-03-10');
    assert.equal(fc[r3.intervalDays].count, 1, '7d review across spring-forward DST must land on exact offset');

    // 2. US Fall-Back DST: 2026-11-01 02:00 -> 01:00 (25-hour day in America/New_York)
    const oct31_2200 = new Date(2026, 9, 31, 22, 0, 0, 0).getTime();
    const nov1_0430 = new Date(2026, 10, 1, 4, 30, 0, 0).getTime();
    assert.equal(E.srs.studyDayKey(nov1_0430), '2026-11-01');
    const rf = E.srs.evaluateRating('w2', 'good', {}, {}, { nowMs: oct31_2200 });
    const fcFall = E.srs.buildForecast([fakeWords[1]], { w2: rf.record }, { w2: 'good' }, 7, oct31_2200);
    assert.equal(fcFall[3].count, 1, '3d review across fall-back DST must land on offset 3 (2026-11-03)');
    assert.equal(fcFall[3].dateKey, '2026-11-03');
  `;
  execFileSync(process.execPath, ['-e', script], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', TZ: 'America/New_York' },
    stdio: 'pipe'
  });
}

function testSessionEdgeCasesAndPersistence(ctx) {
  const { Engine, words } = ctx;
  const mini = words.slice(0, 3);

  // 1. Empty pool
  const emptyS = Engine.session.create({ pool: [], batchSize: 15, mode: 'card' });
  assert.equal(emptyS.current(), null);
  assert.equal(emptyS.isBatchComplete(), true);
  assert.equal(emptyS.summary().totalUnique, 0);

  // 2. 1-word pool retry cap & exhaustedUnique vs clearedUnique separation
  const oneS = Engine.session.create({ pool: [mini[0]], batchSize: 15, mode: 'card', maxRetriesPerWord: 3 });
  oneS.recordResult({ wordId: mini[0].id, outcome: 'again' });
  oneS.recordResult({ wordId: mini[0].id, outcome: 'again' });
  assert.equal(oneS.isBatchComplete(), true, '1-word pool caps retries at 1 to avoid endless 0-gap echo');
  assert.equal(oneS.summary().clearedUnique, 0, 'Never-mastered word must NOT count in clearedUnique');
  assert.equal(oneS.summary().doneUnique, 0);
  assert.equal(oneS.summary().exhaustedUnique, 1, 'Retry-exhausted word must be tracked in exhaustedUnique');

  // 3. Tail-of-batch zero-gap echo guard (multi-word batch)
  const tailS = Engine.session.create({ pool: mini, batchSize: 15, mode: 'card' });
  tailS.recordResult({ wordId: mini[0].id, outcome: 'good' });
  tailS.recordResult({ wordId: mini[1].id, outcome: 'good' });
  // Failing last word mini[2] must insert a spacing buffer card before mini[2] retry!
  tailS.recordResult({ wordId: mini[2].id, outcome: 'again' });
  assert.notEqual(tailS.current().word.id, mini[2].id, 'Tail failure in multi-word batch must interleave spacing buffer (no 0-gap echo)');
  assert.equal(tailS.current().isSpacingBuffer, true);
  assert.equal(tailS.peek(1).word.id, mini[2].id);
  assert.equal(tailS.peek(1).isRetry, true);

  // 4. Back-navigation step(-1) re-rate + highWaterCursor jump
  const backS = Engine.session.create({ pool: mini, batchSize: 15, mode: 'card' });
  backS.recordResult({ wordId: mini[0].id, outcome: 'good' });
  backS.recordResult({ wordId: mini[1].id, outcome: 'good' });
  backS.step(-2); // back to mini[0]
  backS.recordResult({ wordId: mini[0].id, outcome: 'again' });
  assert.equal(backS.getProgress().clearedUnique, 1, 'Re-rating cleared word as again must remove it from clearedSet');
  assert.equal(backS.summary().promotedCount, 1, 'Back-nav re-rating must NOT double-count promotedCount');
  assert.equal(backS.current().index, 2, 'Auto-advance after back-nav re-rate must jump to highWaterCursor (mini[2])');

  // 5. serialize() + restore(snap, pool) round-trip + invalid snapshot guard
  const snap = backS.serialize();
  const restored = Engine.session.restore(JSON.parse(JSON.stringify(snap)), mini);
  assert.ok(restored, 'restore() must reconstruct session from JSON snapshot');
  assert.equal(restored.current().word.id, backS.current().word.id);
  assert.equal(restored.getProgress().clearedUnique, backS.getProgress().clearedUnique);
  assert.equal(restored.getProgress().pendingRetries, backS.getProgress().pendingRetries);
  assert.equal(restored.summary().missedItems.length, 1);
  assert.equal(Engine.session.restore(null, mini), null);
  assert.equal(Engine.session.restore({ v: 99, queue: [] }, mini), null);
}

function testForgetResult({ Engine, words }) {
  const pool = words.slice(0, 8);
  const [a, b, c] = pool;
  const start = (size = 3) => Engine.session.create({ pool, batchSize: size });
  const restore = snap => Engine.session.restore(JSON.parse(JSON.stringify(snap)), pool);
  const counts = s => ({ ...s.summary().counts });
  const empty = { good: 0, easy: 0, vague: 0, again: 0 };

  // Grade, go back one card and clear the mark. A delayed click must never
  // clear some other card, even if both words have results in the same batch.
  const back = start();
  back.recordResult({ outcome: 'good' });
  assert.equal(back.forgetResult(a.id), false);
  back.browse(-1, pool);
  assert.equal(back.forgetResult(a.id), true);
  assert.equal(back.current().word.id, a.id);
  assert.equal(back.summary().clearedUnique, 0);
  assert.equal(back.summary().firstTryOk, 0);
  assert.equal(back.summary().promotedCount, 0);
  assert.equal(back.serialize().lastRatedId, null);
  assert.deepEqual(counts(back), empty);
  const cleared = back.serialize();
  assert.equal(back.forgetResult(a.id), false);
  assert.deepEqual(back.serialize(), cleared);
  const resumed = restore(cleared);
  assert.equal(resumed.current().word.id, a.id);
  resumed.recordResult({ outcome: 'easy' });
  resumed.recordResult({ outcome: 'good' });
  resumed.browse(-1, pool);
  assert.equal(resumed.forgetResult(a.id), false);
  assert.equal(resumed.summary().firstTryOk, 2);
  resumed.browse(-1, pool);
  assert.equal(resumed.forgetResult(a.id), true);
  assert.equal(resumed.serialize().lastRatedId, b.id);
  assert.deepEqual(counts(resumed), { ...empty, good: 1 });
  resumed.recordResult({ outcome: 'good' });
  assert.equal(resumed.current().word.id, c.id);

  // Remove one of two pending retries after an incorrect retry. Both the
  // cumulative counters and the missed drill must keep the other word intact.
  const pending = start(6);
  pending.recordResult({ outcome: 'again', wrongInput: 'oops' });
  pending.recordResult({ outcome: 'again', pickedWrongId: c.id });
  pending.jumpToWord(a.id);
  pending.recordResult({ outcome: 'vague' });
  pending.jumpToWord(a.id);
  const snap = pending.serialize();
  for (const legacy of [false, true]) {
    if (legacy) delete snap.priorOutcomes;
    const s = restore(snap);
    assert.ok(s.current().isRetry);
    assert.ok(s.forgetResult(a.id));
    assert.equal(s.current().word.id, a.id);
    assert.equal(s.current().isRetry, false);
    assert.equal(s.getProgress().pendingRetries, 1);
    assert.deepEqual(counts(s), { ...empty, again: 1 });
    assert.equal(s.summary().missedItems.length, 1);
    assert.equal(s.createMissedDrill().current().word.id, b.id);
    assert.equal(s.serialize().queue.filter(q => q.id === a.id).length, 1);
    s.jumpToWord(pool[6].id);
    const reloaded = restore(s.serialize());
    reloaded.jumpToWord(a.id);
    assert.equal(reloaded.current().isRetry, false);
    reloaded.recordResult({ outcome: 'good' });
    assert.equal(reloaded.summary().firstTryOk, 1);
    assert.equal(reloaded.summary().accuracyPct, 50);
    assert.ok(reloaded.jumpToWord(b.id).isRetry);
  }

  // A replaced back-navigation rating must not be subtracted a second time.
  const rerated = start();
  rerated.recordResult({ outcome: 'again' });
  rerated.recordResult({ outcome: 'again' });
  rerated.jumpTo(0);
  rerated.recordResult({ outcome: 'good', autoAdvance: false });
  assert.ok(rerated.forgetResult(a.id));
  assert.deepEqual(counts(rerated), { ...empty, again: 1 });

  const tail = start();
  tail.recordResult({ outcome: 'good' });
  tail.recordResult({ outcome: 'good' });
  tail.recordResult({ outcome: 'again' });
  assert.ok(tail.current().isSpacingBuffer);
  const buffer = restore(tail.serialize());
  assert.ok(buffer.forgetResult(a.id));
  assert.equal(buffer.current().word.id, a.id);
  assert.equal(buffer.getProgress().pendingRetries, 1);
  assert.ok(buffer.jumpToWord(c.id).isRetry);
  tail.jumpToWord(c.id);
  assert.ok(tail.forgetResult(c.id));
  assert.equal(tail.getProgress().queueLength, 3);
  assert.equal(tail.getProgress().pendingRetries, 0);
  assert.equal(tail.summary().clearedUnique, 2);
  tail.recordResult({ outcome: 'good' });
  assert.ok(tail.isBatchComplete());
  assert.equal(tail.forgetResult(c.id), false);

  const capped = start(1);
  capped.recordResult({ outcome: 'again' });
  capped.recordResult({ outcome: 'again', autoAdvance: false });
  assert.equal(capped.getProgress().exhaustedUnique, 1);
  assert.ok(capped.forgetResult(a.id));
  assert.equal(capped.getProgress().exhaustedUnique, 0);
  assert.deepEqual(counts(capped), empty);
  capped.recordResult({ outcome: 'again' });
  assert.equal(capped.current().retryCount, 1);
}

function testSprintNavigation({ Engine, words }) {
  const chapter = words.slice(0, 13);
  const restore = session => Engine.session.restore(JSON.parse(JSON.stringify(session.serialize())), chapter);
  const jump = (session, i) => assert.equal(session.jumpToWord(chapter[i].id, chapter).word.id, chapter[i].id);
  const finish = session => {
    let guard = 40;
    while (!session.isBatchComplete() && guard--) {
      assert.ok(session.current(), 'An incomplete group must always have an actionable card');
      session.recordResult({ outcome: 'good' });
    }
    assert.ok(session.isBatchComplete());
    assert.equal(session.summary().visitedUnique, session.summary().totalUnique);
  };

  // A late start and a backward jump used to leave a false end at longitude.
  const geography = words.slice(0, 42);
  const longitude = Engine.session.create({ pool: geography.slice(11), batchSize: 20 });
  const pristine = longitude.serialize();
  assert.equal(longitude.neighbor(-1, geography).word.id, geography[10].id);
  assert.deepEqual(longitude.serialize(), pristine, 'Previewing adjacent groups must be read-only');
  assert.equal(longitude.browse(-1, geography).word.id, geography[10].id);
  assert.equal(longitude.getProgress().batchTotal, 11);
  const renewed = Engine.session.restore(longitude.serialize(), geography);
  assert.equal(renewed.neighbor(1, geography).crossesBatch, true);
  assert.equal(renewed.browse(1, geography).word.id, geography[11].id);
  assert.equal(renewed.getProgress().visitedUnique, 0);
  renewed.recordResult({ outcome: 'again' });
  renewed.browse(-1, geography);
  renewed.browse(-1, geography);
  assert.equal(renewed.browse(1, geography).word.id, geography[11].id);
  assert.equal(renewed.getProgress().pendingRetries, 1);
  assert.equal(renewed.browse(1, geography).word.id, geography[12].id);

  // The tail of a batch can be a retry of an earlier word, or a stale copy.
  const edge = Engine.session.create({ pool: chapter, batchSize: 6 });
  jump(edge, 4);
  edge.recordResult({ outcome: 'again' });
  assert.equal(edge.browse(1, chapter).word.id, chapter[4].id);
  assert.ok(edge.current().isRetry);
  assert.equal(edge.browse(1, chapter).word.id, chapter[6].id);
  assert.equal(edge.browse(-1, chapter).word.id, chapter[5].id);
  edge.browse(1, chapter);
  edge.recordResult({ outcome: 'good' });
  jump(edge, 5);
  assert.equal(edge.browse(1, chapter).word.id, chapter[6].id, 'Skip a resolved retry');
  assert.equal(edge.browse(-1, chapter).word.id, chapter[5].id);
  assert.equal(edge.getProgress().visitedUnique, 1);

  // Walk every chapter in both directions for all supported batch sizes.
  const chapters = new Map();
  for (const word of words) {
    if (!chapters.has(word.chapter)) chapters.set(word.chapter, []);
    chapters.get(word.chapter).push(word);
  }
  for (const items of chapters.values()) {
    for (const batchSize of [15, 20, 30]) {
      const walk = Engine.session.create({ pool: items, batchSize });
      assert.equal(walk.neighbor(-1, items), null);
      for (let i = 1; i < items.length; i++) assert.equal(walk.browse(1, items).word.id, items[i].id);
      assert.equal(walk.browse(1, items), null);
      for (let i = items.length - 2; i >= 0; i--) assert.equal(walk.browse(-1, items).word.id, items[i].id);
      assert.equal(walk.browse(-1, items), null);
      assert.equal(walk.getProgress().visitedUnique, 0);
      assert.equal(walk.serialize().savedBatches.length, 0);
    }
  }

  // Jumping to the end must wrap to skipped cards, even past pending retries.
  const session = Engine.session.create({ pool: chapter, batchSize: 6 });
  session.recordResult({ outcome: 'again' });
  jump(session, 5);
  assert.equal(session.current().index, 6, 'A retry slot shifts chapter positions');
  assert.equal(session.getProgress().pendingRetries, 1);
  session.recordResult({ outcome: 'good' });
  assert.equal(session.current().word.id, chapter[1].id);
  session.step(5);
  session.advance();
  assert.equal(session.current().word.id, chapter[1].id, 'Browsing cannot complete the group');
  finish(session);
  assert.equal(session.summary().firstTryOk, 5);
  assert.equal(session.summary().counts.again, 1);
  assert.equal(session.summary().counts.good, 6);
  assert.equal(session.serialize().lastRatedId, chapter[4].id);

  // Older snapshots lack group history and can have a false end cursor.
  const legacy = Engine.session.create({ pool: chapter, batchSize: 6 });
  legacy.recordResult({ outcome: 'good' });
  const old = legacy.serialize();
  delete old.savedBatches;
  delete old.firstBatchSize;
  delete old.lastRatedId;
  old.cursor = old.queue.length;
  const recovered = Engine.session.restore(old, chapter);
  assert.equal(recovered.current().word.id, chapter[1].id);
  assert.equal(recovered.getProgress().visitedUnique, 1);

  // Restore both directions after starting partway through a chapter.
  const partial = Engine.session.create({ pool: chapter.slice(4), batchSize: 3 });
  partial.recordResult({ outcome: 'again' });
  partial.recordResult({ outcome: 'good' });
  jump(partial, 12);
  partial.recordResult({ outcome: 'again' });
  assert.equal(partial.current().word.id, chapter[10].id, 'Skipped cards should space the last retry');
  jump(partial, 7);
  partial.recordResult({ outcome: 'easy' });
  jump(partial, 0);
  assert.equal(partial.getProgress().batchTotal, 1);
  const fresh = restore(partial);
  assert.equal(fresh.serialize().savedBatches.length, 3);
  assert.ok(fresh.serialize().savedBatches.every(([, b]) => !b.poolIds && !b.savedBatches));
  jump(fresh, 4);
  assert.ok(fresh.current().isRetry);
  assert.equal(fresh.getProgress().visitedUnique, 1);
  assert.equal(fresh.summary().missedItems.length, 1);
  finish(fresh);
  assert.equal(fresh.summary().remainingPoolCount, 9);
  for (const [number, left, retries] of [[4, 2, 0], [5, 3, 1], [1, 1, 0], [2, 3, 0]]) {
    assert.ok(fresh.nextBatch());
    const progress = fresh.getProgress();
    assert.equal(progress.batchNumber, number);
    assert.equal(progress.batchTotal - progress.visitedUnique, left);
    assert.equal(progress.pendingRetries, retries);
    finish(fresh);
  }
  assert.equal(fresh.summary().remainingPoolCount, 0);
  assert.equal(fresh.nextBatch(), false);
}

function testSpellingClassifierAndNormalization(ctx) {
  const { Engine, words } = ctx;
  const { spelling } = Engine;

  // 1. Newly added IELTS UK/US & compound pairs
  const newPairs = [
    ['inquire', 'enquire'], ['despatch', 'dispatch'], ['barbecue', 'barbeque'],
    ['disc', 'disk'], ['whisky', 'whiskey'], ['axe', 'ax'],
    ['cooperate', 'co-operate'], ['coordinate', 'co-ordinate'],
    ['well-being', 'wellbeing'], ['make-up', 'makeup'], ['lay-off', 'layoff'], ['health care', 'healthcare'],
    ['unfavorable', 'unfavourable'], ['behavioral', 'behavioural']
  ];
  for (const [h, u] of newPairs) {
    const r = spelling.grade(h, u);
    assert.equal(r.ok, true, `Expected valid IELTS pair "${h}" <-> "${u}" to pass`);
    assert.equal(r.isUsUkVariant, true);
  }

  // 2. Prefixed NON_IZE_BASES must NEVER falsely accept -ize!
  assert.equal(spelling.grade('unsurprising', 'unsurprizing').ok, false, 'unsurprising must reject unsurprizing');
  assert.equal(spelling.grade('uncompromising', 'uncompromizing').ok, false, 'uncompromising must reject uncompromizing');
  assert.equal(spelling.grade('unsupervised', 'unsupervized').ok, false, 'unsupervised must reject unsupervized');

  // 3. NFKC full-width ASCII, zero-width chars, hyphen-space normalization, polymorphic (input, wordObj) & lengthHint
  assert.equal(spelling.grade('atmosphere', 'ａｔｍｏｓｐｈｅｒｅ').ok, true, 'Full-width ASCII must normalize cleanly');
  assert.equal(spelling.grade('atmosphere', '\u200Batmosphere').ok, true, 'Zero-width space must strip cleanly');
  assert.equal(spelling.grade('eco-friendly', 'eco - friendly').ok, true, 'Spaces around hyphen must normalize cleanly');
  assert.equal(spelling.grade('student', "student's", { allowInflections: true }).ok, true, "'s possessive in allowInflections");
  const wVapour = words.find(w => w.word === 'vapour');
  assert.equal(spelling.getLengthHint('vapour'), '5–6');
  assert.equal(spelling.getLengthHint('atmosphere'), '10');
  const polyRes = spelling.grade('vapor', wVapour);
  assert.equal(polyRes.ok, true, 'Polymorphic grade(input, wordObj) must work');
  assert.equal(polyRes.isUsUkVariant, true);
  assert.equal(polyRes.lengthHint, '5–6');

  // 4. extraAccepted diff alignment (flee + extraAccepted:['fled'] typed 'fledd' diffs against 'fled')
  const fledDiff = spelling.grade('flee', 'fledd', { extraAccepted: ['fled'] });
  assert.equal(fledDiff.ok, false);
  const nonOkFled = fledDiff.diffOps.filter(o => o.op !== 'ok');
  assert.equal(nonOkFled.length, 1, 'Diff must align against closest extraAccepted form "fled"');
  assert.equal(nonOkFled[0].op, 'extra');
  assert.equal(nonOkFled[0].actual, 'd');

  // 5. Accurate classifySpellingError (no digraph/position/garbage misdiagnoses!)
  assert.notEqual(spelling.grade('brother', 'broter').errorCategory, 'silent-letter', 'th digraph is NOT silent letter');
  assert.notEqual(spelling.grade('church', 'churc').errorCategory, 'silent-letter', 'ch digraph is NOT silent letter');
  assert.notEqual(spelling.grade('bomb', 'omb').errorCategory, 'silent-letter', 'initial b in bomb is NOT silent');
  assert.equal(spelling.grade('bomb', 'bom').errorCategory, 'silent-letter', 'final b in bomb IS silent');
  assert.equal(spelling.grade('debt', 'det').errorCategory, 'silent-letter', 'b before t in debt IS silent');
  assert.equal(spelling.grade('mortgage', 'morgage').errorCategory, 'silent-letter', 't in mortgage IS silent');
  assert.equal(spelling.grade('accommodation', 'xxxxxx').errorCategory, 'other', 'Gross mismatch must be "other", not double-consonant');
  assert.equal(spelling.grade('accommodation', 'zz').errorCategory, 'other', 'Gross mismatch must be "other", not double-consonant');

  // 6. Cloze regex boundaries: s' possessive, multi-word first-token inflection, short-stem non-over-masking
  const possToks = spelling.tokenizeCloze("The students' books were lost.", 'student', { maskRootStems: false });
  assert.deepEqual(possToks.filter(t => t.mask).map(t => t.text), ["students'"], "Possessive s' must stay inside blank");
  const phrToks = spelling.tokenizeCloze('The bus broke down on the highway.', 'break down', { maskRootStems: false });
  assert.deepEqual(phrToks.filter(t => t.mask).map(t => t.text), ['broke down'], 'Multi-word first-token irregular inflection must mask');
  const filToks = spelling.tokenizeCloze('Both fathers-in-law attended.', 'father-in-law', { maskRootStems: false });
  assert.deepEqual(filToks.filter(t => t.mask).map(t => t.text), ['fathers-in-law'], 'Hyphenated head-initial plural must mask');
  for (const [hw, sent, expectedMask] of [
    ['flow', 'The flower grew near the river flow.', ['flow']],
    ['corn', 'In the corner stood a sack of corn.', ['corn']],
    ['ban', 'They carried a banner against the ban.', ['ban']],
    ['cent', 'In the center it cost one cent.', ['cent']]
  ]) {
    const ts = spelling.tokenizeCloze(sent, hw, { maskRootStems: false });
    assert.deepEqual(ts.filter(t => t.mask).map(t => t.text.toLowerCase()), expectedMask, `Short-stem over-masking on ${hw}`);
  }
}

function testClozeAndDistractorQualitySweep(ctx) {
  const { Engine, words, mockStore, relationsOverride } = ctx;

  // 1. ZERO exact-IPA homophone collisions in audio2zh & audio2en across ALL 33 homophone groups!
  const normIpa = ipa => String(ipa || '').split('·')[0].replace(/[\/\[\]()ˈˌː.\-\s]/g, '').replace(/ɑr/g, 'ɑ').replace(/ɔr/g, 'ɔ').replace(/ɜr|ɝ|ɚ/g, 'ɜ').toLowerCase();
  const ipaGroups = new Map();
  for (const w of words) {
    const sk = normIpa(w.ipa);
    if (!sk) continue;
    if (!ipaGroups.has(sk)) ipaGroups.set(sk, []);
    ipaGroups.get(sk).push(w);
  }
  let homophoneGroupCount = 0;
  for (const [sk, arr] of ipaGroups.entries()) {
    if (arr.length < 2) continue;
    homophoneGroupCount++;
    for (const w of arr) {
      for (const qType of ['audio2zh', 'audio2en']) {
        const dists = Engine.distractors.pick(w, 3, { quizType: qType, deterministic: true });
        for (const d of dists) {
          assert.notEqual(normIpa(d.ipa), sk, `Unsolvable ${qType} homophone collision: ${w.word} vs ${d.word} (${w.ipa})`);
        }
      }
    }
  }
  assert.ok(homophoneGroupCount >= 30, `Expected >=30 homophone groups checked, got ${homophoneGroupCount}`);

  // 2. ZERO >=2-char Chinese gloss token overlaps (target-vs-distractor AND distractor-vs-distractor) across all 3,623 words!
  const zhCore = w => {
    const txt = mockStore.meaningGroups(w).map(g => g.text).join('；').replace(/（[^）]*）|\([^)]*\)|【[^】]*】/g, '');
    return new Set(txt.split(/[；;，,、/\s]+/).map(s => { const t = s.trim(); return t.length >= 3 ? t.replace(/[的地着]$/, '') : t; }).filter(s => s.length >= 2));
  };
  let clozePosMatches = 0, clozePosTotal = 0;
  for (const w of words) {
    const dEn = Engine.distractors.pick(w, 3, { quizType: 'en2zh', deterministic: true });
    const tSet = zhCore(w);
    const dSets = dEn.map(zhCore);
    for (let i = 0; i < dEn.length; i++) {
      for (const tk of tSet) {
        assert.equal(dSets[i].has(tk), false, `en2zh gloss overlap "${tk}": ${w.word} vs ${dEn[i].word}`);
      }
      for (let j = i + 1; j < dEn.length; j++) {
        for (const tk of dSets[i]) {
          assert.equal(dSets[j].has(tk), false, `en2zh distractor-vs-distractor overlap "${tk}" on ${w.word}: ${dEn[i].word} vs ${dEn[j].word}`);
        }
      }
    }
    const q = Engine.cloze.buildQuestion(w, { preferExample: true, distractorCount: 3, deterministic: true });
    const tPos = mockStore.meaningGroups(w)[0]?.pos || '';
    if (tPos) {
      for (const c of q.choices) {
        if (c.id === w.id) continue;
        clozePosTotal++;
        const rev = mockStore.chapterReview?.[c.id];
        const allPos = new Set([mockStore.meaningGroups(c)[0]?.pos, ...(rev?.groups || []).map(g => g.pos)].filter(Boolean));
        if (allPos.has(tPos)) clozePosMatches++;
      }
    }
  }
  const clozePosPct = (clozePosMatches / clozePosTotal) * 100;
  assert.ok(clozePosPct >= 98.0, `Expected Cloze POS match rate >= 98%, got ${clozePosPct.toFixed(2)}%`);

  // 3. Reverse synonym exclusion, bidirectional confusedWith boost, invalidateFeatures, polymorphic Cloze & exampleIndex rotation
  const wA = words[10], wB = words[11], wC = words[12];
  relationsOverride.set(wB.id, { family: [], synonyms: [wA], antonyms: [], confusables: [] });
  Engine.invalidateFeatures();
  const revPicks = Engine.distractors.pick(wA, 3, { pool: [wA, wB, wC, words[13], words[14], words[15]], deterministic: true });
  assert.equal(revPicks.some(p => p.id === wB.id), false, 'Reverse-linked synonym must be excluded');
  relationsOverride.delete(wB.id);
  Engine.invalidateFeatures();

  const bidirPicks = Engine.distractors.pick(wA, 3, {
    pool: [wA, wB, wC, words[13], words[14], words[15]],
    srsMap: { [wC.id]: { confusedWith: [wA.id] } },
    deterministic: true
  });
  assert.equal(bidirPicks.some(p => p.id === wC.id), true, 'Bidirectional confusedWith must boost reverse-confused word');

  const multiExWord = words.find(w => Array.isArray(w.examples) && w.examples.length >= 2);
  assert.ok(multiExWord, 'Expected a multi-example word for exampleIndex rotation test');
  const qRot0 = Engine.cloze.buildQuestion(multiExWord, words, { exampleIndex: 0, deterministic: true });
  const qRot1 = Engine.cloze.buildQuestion(multiExWord, words, { exampleIndex: 1, deterministic: true });
  assert.notEqual(qRot0.promptEn, qRot1.promptEn, 'opts.exampleIndex rotation must cycle through word examples');

  // 4. ZERO genuine unmasked root/compound stem leaks across ALL 3,623 definitionEn entries!
  const ALLOWED_FALSE_FRIENDS = new Set([
    'microbe:microscope', 'quantum:quantity', 'throw:through',
    'expertise:experience', 'proponent:proposal', 'increment:increases', 'publish:public'
  ]);
  const genuineDefLeaks = [];
  for (const w of words) {
    const def = mockStore.definitionEn(w);
    const toks = Engine.spelling.tokenizeCloze(def, w.word, { maskRootStems: true, wordObj: w });
    const unmasked = toks.filter(t => !t.mask).map(t => t.text).join(' ');
    const wl = w.word.toLowerCase();
    if (wl.includes(' ') || wl.includes('-') || wl.length < 5) continue;
    const stemLen = Math.min(wl.length, Math.max(4, Math.floor(wl.length * 0.65)));
    const pref = wl.slice(0, stemLen);
    for (const dw of (unmasked.match(/[A-Za-z]{4,}/g) || [])) {
      const dwl = dw.toLowerCase();
      let cp = 0; while (cp < wl.length && cp < dwl.length && wl[cp] === dwl[cp]) cp++;
      const minL = Math.min(wl.length, dwl.length);
      if ((dwl.startsWith(pref) || (dwl.length >= 5 && wl.startsWith(dwl.slice(0, Math.max(4, dwl.length - 2))))) && (cp >= 5 || (cp >= 4 && cp / minL >= 0.8))) {
        if (!ALLOWED_FALSE_FRIENDS.has(wl + ':' + dwl)) {
          genuineDefLeaks.push(`${w.word}->${dw}`);
        }
        break;
      }
    }
  }
  assert.deepEqual(genuineDefLeaks, [], `Found unmasked definitionEn stem leaks: ${genuineDefLeaks.join(', ')}`);

  return { homophoneGroupCount, clozePosPct };
}

async function testStoreResilienceUndoBackupExportsAndAudio() {
  const storePath = path.join(ROOT, 'app', 'store.js');
  const storeCode = fs.readFileSync(storePath, 'utf8');
  const engineCode = fs.readFileSync(path.join(ROOT, 'app', 'learning-engine.js'), 'utf8');
  const crCode = fs.readFileSync(path.join(ROOT, 'v30', 'assets', 'chapter-review.js'), 'utf8');
  const lexiconRaw = JSON.parse(fs.readFileSync(path.join(ROOT, 'app', 'lexicon-data.json'), 'utf8'));

  assert.equal(/^\s*(?:import|export)\b/m.test(storeCode), false, 'store.js must remain pure IIFE');

  function createStoreSandbox({ throwOnSet = false, throwOnGet = false, quotaOnSet = false, initialLS = {}, audioBehavior = 'end', protocol = 'file:', fetchImpl = null, onScriptLoad = null, includeOfflineGlobal = true } = {}) {
    const map = new Map(Object.entries(initialLS));
    const listeners = new Map();
    const audioInstances = [];
    const localStorage = {
      getItem(k) { if (throwOnGet) throw new Error('SecurityError'); return map.has(k) ? map.get(k) : null; },
      setItem(k, v) {
        if (quotaOnSet) { const e = new Error('QuotaExceededError'); e.name = 'QuotaExceededError'; throw e; }
        if (throwOnSet) throw new Error('SecurityError');
        map.set(k, String(v));
      },
      removeItem(k) { map.delete(k); },
      _map: map
    };
    function MockAudio() {
      this.src = '';
      this.playbackRate = 1;
      this.defaultPlaybackRate = 1;
      this.ended = false;
      this.pause = () => {};
      this.play = () => {
        if (audioBehavior === 'pause') {
          setTimeout(() => { this.ended = false; this.onpause?.(); }, 5);
        } else {
          setTimeout(() => { this.onloadedmetadata?.(); this.ended = true; this.onended?.(); }, 5);
        }
        return Promise.resolve();
      };
      audioInstances.push(this);
    }
    const decodedAudioBuffers = [];
    function MockAudioContext() {
      this.state = 'running';
      this.currentTime = 0;
      this.sampleRate = 44100;
      this.destination = {};
      this.resume = () => Promise.resolve();
      const mkNode = () => ({
        connect: () => {},
        disconnect: () => {},
        gain: { value: 1, setValueAtTime: () => {}, linearRampToValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} },
        threshold: { value: -6 }, knee: { value: 12 }, ratio: { value: 3 }, attack: { value: 0.002 }, release: { value: 0.08 }
      });
      this.createGain = mkNode;
      this.createDynamicsCompressor = mkNode;
      this.createBufferSource = () => ({
        buffer: null,
        playbackRate: { value: 1 },
        connect: () => {},
        disconnect: () => {},
        start: () => {},
        stop: () => {},
        onended: null
      });
      this.createBuffer = () => ({ getChannelData: () => new Float32Array(128) });
      this.decodeAudioData = async ab => {
        const txt = Buffer.from(ab).toString('utf8');
        decodedAudioBuffers.push(txt);
        return { duration: 1, rawTag: txt };
      };
    }
    const sandbox = {
      console, Date, Math, Set, Map, RegExp, Object, Array, Number, String, Boolean, JSON, Promise, Symbol, Float32Array, Float64Array, Uint8Array, Error, parseInt, parseFloat, isNaN, isFinite,
      atob: b64 => Buffer.from(b64, 'base64').toString('binary'),
      setTimeout, clearTimeout,
      performance: { now: () => Date.now() },
      location: { protocol },
      localStorage,
      Audio: MockAudio,
      AudioContext: MockAudioContext,
      Blob: function(parts, opts) { this.parts = parts; this.opts = opts; },
      URL: { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} },
      document: {
        documentElement: { dataset: {} },
        head: {
          append: el => {
            if (onScriptLoad && el && el.src) {
              setTimeout(() => {
                const ok = onScriptLoad(el.src, sandbox);
                if (ok === false) el.onerror?.();
                else el.onload?.();
              }, 0);
            }
          }
        },
        body: { append: () => {} },
        querySelector: () => null,
        createElement: () => ({ dataset: {}, setAttribute: () => {}, click: () => {}, remove: () => {} })
      },
      addEventListener: (ev, fn) => { if (!listeners.has(ev)) listeners.set(ev, []); listeners.get(ev).push(fn); },
      removeEventListener: () => {},
      CijianChineseAudioManifest: { version: 'test' }
    };
    if (fetchImpl) sandbox.fetch = fetchImpl;
    if (includeOfflineGlobal) sandbox.CIJIAN_OFFLINE_DATA = lexiconRaw;
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    vm.runInNewContext(crCode, sandbox);
    vm.runInNewContext(storeCode, sandbox);
    vm.runInNewContext(engineCode, sandbox);
    return { sandbox, localStorage, listeners, audioInstances, decodedAudioBuffers };
  }

  // 1. Blocked localStorage (incognito) degrades cleanly to in-memory session storage
  const envBlocked = createStoreSandbox({ throwOnGet: true, throwOnSet: true });
  await envBlocked.sandbox.CijianStore.loadData();
  const Sb = envBlocked.sandbox.CijianStore;
  const blockedErrors = [];
  const unsubErr = Sb.onStorageError(e => blockedErrors.push(e));
  assert.equal(Sb.storageStatus().persistent, false);
  const br = Sb.rateWord(Sb.words[0].id, 'again', { confusedWordId: Sb.words[1].id });
  assert.equal(br.state, 'again');
  assert.equal(Sb.masteryMap()[Sb.words[0].id], 'again', 'Blocked storage must retain ratings in memory');
  assert.equal(Sb.toggleFav(Sb.words[0].id), true);
  assert.equal(Sb.favSet().has(Sb.words[0].id), true, 'Blocked storage must retain favorites in memory');
  assert.equal(Sb.todayCount(), 1);
  assert.ok(blockedErrors.length > 0);
  unsubErr();

  // 2. QuotaExceededError reporting & corrupt JSON quarantine
  const envQuota = createStoreSandbox({ initialLS: { 'cijian.app.srs.v1': '{broken_json' } });
  await envQuota.sandbox.CijianStore.loadData();
  const Sq = envQuota.sandbox.CijianStore;
  const qErrs = [];
  Sq.onStorageError(e => qErrs.push(e));
  Sq.srsMap(); // triggers quarantine
  assert.equal(Sq.storageStatus().quarantined.length, 1, 'Corrupt JSON key must be quarantined');
  const qKey = Sq.storageStatus().quarantined[0];
  assert.equal(envQuota.localStorage.getItem(qKey), '{broken_json', 'Raw corrupt payload must be preserved verbatim');
  assert.equal(qErrs[0].type, 'corrupt');

  // Simulate quota exceeded on write
  const origSet = envQuota.localStorage.setItem;
  envQuota.localStorage.setItem = () => { const e = new Error('QuotaExceededError'); e.name = 'QuotaExceededError'; throw e; };
  Sq.rateWord(Sq.words[0].id, 'good');
  assert.equal(Sq.storageStatus().quotaExceeded, true);
  assert.ok(qErrs.some(e => e.type === 'quota'));
  envQuota.localStorage.setItem = origSet;

  // 3. Cache performance (0 extra localStorage.getItem calls after initial warm), opts boot clamping & multi-tab sync
  const envMain = createStoreSandbox({
    initialLS: { 'cijian.app.opts.v1': JSON.stringify({ dailyGoal: 0, rate: 0, sprintSize: -5, sfxStyle: 'invalid' }) }
  });
  await envMain.sandbox.CijianStore.loadData();
  const S = envMain.sandbox.CijianStore;
  assert.equal(S.opts.dailyGoal, 30, 'Corrupt dailyGoal=0 must clamp to safe default');
  assert.equal(S.opts.rate, 1, 'Corrupt rate=0 must clamp to safe default');
  assert.equal(S.opts.sprintSize, 20, 'Corrupt sprintSize=-5 must clamp to safe default');

  // Warm cache, then verify 0 localStorage.getItem calls during full syncSidebar sweep!
  const prog = S.progress();
  S.dueWords(); S.hardWords(); S.leechWords(); S.favSet(); S.todayCount(); S.streakDays();
  for (const c of S.chapters) S.seenCount(prog, c.id);
  let getItemCount = 0;
  const origGetItem = envMain.localStorage.getItem;
  envMain.localStorage.getItem = k => { getItemCount++; return origGetItem(k); };
  S.dueWords(); S.hardWords(); S.leechWords(); S.favSet(); S.todayCount(); S.streakDays();
  for (const c of S.chapters) S.seenCount(prog, c.id);
  envMain.localStorage.getItem = origGetItem;
  assert.equal(getItemCount, 0, `Expected 0 localStorage reads on cached syncSidebar sweep, got ${getItemCount}`);

  // Multi-tab storage sync preserves Tab A's dailyGoal when Tab B saves hideWord
  const syncEvents = [];
  const unsubSync = S.onSync(ev => syncEvents.push(ev));
  envMain.localStorage.setItem('cijian.app.opts.v1', JSON.stringify({ ...S.opts, dailyGoal: 80 }));
  for (const fn of (envMain.listeners.get('storage') || [])) fn({ key: 'cijian.app.opts.v1' });
  S.opts.hideWord = true;
  S.saveOpts();
  assert.equal(JSON.parse(envMain.localStorage.getItem('cijian.app.opts.v1')).dailyGoal, 80, 'Multi-tab opts sync must NOT clobber Tab A changes');
  assert.equal(syncEvents.length, 1);
  unsubSync();

  // 4. 10-step ratingUndoStack, polymorphic rateWord, repeated again lapses, nextDueInfo vs pendingStep
  const w0 = S.words[0], w1 = S.words[1];
  const r1 = S.rateWord(w0.id, 'again', { mode: 'typing', confusedWordId: w1.id });
  assert.equal(r1.canUndo, true);
  assert.equal(r1.rec.lapses, 1);
  assert.deepEqual([...r1.rec.confusedWith], [w1.id]);
  assert.equal(S.nextDueInfo().count, 0, 'nextDueInfo must exclude pendingStep>0 words already due now');
  const r2 = S.rateWord(w0.id, 'again', { mode: 'typing' });
  assert.equal(r2.rec.lapses, 2, 'Repeated again on already-again word must increment lapses');
  const undone = S.undoLastRating();
  assert.equal(undone.id, w0.id);
  assert.equal(undone.restoredMastery, 'again');
  assert.equal(S.srsRecordOf(w0.id).lapses, 1);
  const undone0 = S.undoLastRating();
  assert.equal(undone0.restoredMastery, '');
  assert.equal(S.masteryMap()[w0.id], undefined);
  assert.equal(S.todayCount(), 0, 'Undoing first rating of the day must decrement todayCount');
  assert.equal(S.canUndoRating(), false);
  // 12 ratings cap undo stack at 10
  for (let i = 0; i < 12; i++) S.rateWord(S.words[i].id, 'good');
  let undoCount = 0;
  while (S.undoLastRating()) undoCount++;
  assert.equal(undoCount, 10, 'ratingUndoStack must cap at 10 steps');

  // 5. Hardened backup schema validation, LWW merge, same-day activity alignment & theaterChapters restore
  await assert.rejects(() => S.parseBackupFile({ size: 25 * 1024 * 1024, text: async () => '{}' }), /20 MB/);
  await assert.rejects(() => S.parseBackupFile({ size: 10, text: async () => '[1,2,3]' }));
  await assert.rejects(() => S.parseBackupFile({ size: 20, text: async () => '{"random":123}' }));
  await assert.rejects(() => S.parseBackupFile({ size: 50, text: async () => '{"format":"bad","version":1}' }));

  await S.saveNote(w0, 'Brand new Day-5 study note');
  const tk = S.todayKey(0);
  S.bumpActivity(S.words[0].id);
  S.bumpActivity(S.words[1].id);
  S.bumpActivity(S.words[2].id);
  await S.applyBackupData({
    format: 'cijian-unified-backup', version: 3, exportedAt: '2026-01-01T00:00:00Z',
    clearedNotes: [w0.id, 'nonexistent-junk-id'],
    activity: { [tk]: 3 },
    actWords: { [tk]: [S.words[3].id, S.words[4].id, S.words[5].id] },
    opts: { theaterChapters: ['geography', 'plants', 'bogus-ch'] }
  });
  assert.equal(S.noteOf(w0), 'Brand new Day-5 study note', 'Older clearedNotes must NOT wipe newer local user note');
  assert.equal(envMain.localStorage.getItem('cijian-vocabulary-note:nonexistent-junk-id'), null, 'Non-lexicon IDs must be rejected');
  assert.equal(S.todayCount(), 6, 'Same-day multi-device merge must align activity >= merged actWords union (3+3=6)');
  assert.deepEqual([...S.opts.theaterChapters], ['geography', 'plants'], 'theaterChapters must restore & filter valid chapters');

  // 6. Upgraded Anki CSV & Markdown export formatting + unified 4-lapse leech threshold
  await S.saveNote(w0, 'Line1 *bold*\nLine2 `code`');
  await S.saveMeanings(w0, [{ pos: 'n.', text: '大气\n氛围' }]);
  for (let i = 0; i < 3; i++) S.rateWord(w0.id, 'again');
  assert.equal(S.exportScopedAnkiCsv('leech', { returnContent: true }), 0, '3-lapse word must NOT export in leech scope');
  S.rateWord(w0.id, 'again'); // 4th lapse -> leech!
  const csvOut = S.exportScopedAnkiCsv('leech', { returnContent: true });
  assert.equal(csvOut.count, 1);
  assert.ok(csvOut.content.includes('\r\n'), 'Anki CSV must use RFC 4180 CRLF');
  assert.ok(csvOut.content.includes('#tags column:11'), 'Anki CSV must include #tags column:11');
  const dataLines = csvOut.content.replace(/^\uFEFF/, '').split('\r\n').slice(4);
  assert.equal(dataLines.length, 1, 'Embedded newlines in meanings & notes must be sanitized to single-line rows');
  assert.ok(dataLines[0].includes('leech'), 'Tags column must tag leech words');

  const mdOut = S.exportScopedMarkdown('leech', { returnContent: true });
  assert.equal(mdOut.count, 1);
  assert.ok(mdOut.content.includes('顽固×4'), 'Markdown export must show unified 顽固×4 leech tag');
  assert.ok(mdOut.content.includes('\\*bold\\*') && mdOut.content.includes('\\`code\\`'), 'Markdown inline chars must be escaped');
  assert.ok(mdOut.content.includes('    - Line1'), 'Multi-line note must render as indented sub-bullets');

  // 7. Audio engine: polymorphic playWord({ withZh, delayMs, rate }), defaultPlaybackRate, onpause abort & no false flicker
  const playEvents = [];
  const unsubPlay = S.onPlayState(on => playEvents.push(on));
  const okPlay = await S.playWord(w0, { withZh: false, delayMs: 10, rate: 1.25 });
  assert.equal(okPlay, true);
  assert.equal(envMain.audioInstances[0].defaultPlaybackRate, 1.25, 'Safari defaultPlaybackRate must be set');
  assert.deepEqual(playEvents, [true, false]);
  unsubPlay();

  const envPause = createStoreSandbox({ audioBehavior: 'pause' });
  await envPause.sandbox.CijianStore.loadData();
  const okPause = await envPause.sandbox.CijianStore.playWord(envPause.sandbox.CijianStore.words[0], { withZh: false });
  assert.equal(okPause, false, 'External OS pause must abort playUrl cleanly without hanging');
  assert.equal(envPause.sandbox.CijianStore.lastAudioError, 'PAUSED');

  // 8. Unzipped Offline ZIP served over http://localhost: HTTP 404 on lexicon-data.json & WAV/manifest must fall back cleanly to offline-data.js & sfx-bundle.js
  const fetchedUrls = [];
  const loadedScripts = [];
  const envHttpZip = createStoreSandbox({
    protocol: 'http:',
    includeOfflineGlobal: false,
    fetchImpl: async url => {
      fetchedUrls.push(url);
      return { ok: false, status: 404, headers: { get: () => 'text/plain' } };
    },
    onScriptLoad: (src, sb) => {
      loadedScripts.push(src);
      if (src.includes('offline-data.js')) {
        sb.CIJIAN_OFFLINE_DATA = lexiconRaw;
        return true;
      }
      if (src.includes('sfx-bundle.js')) {
        sb.CIJIAN_SFX_BUNDLE = {
          manifest: {
            ui: { file: 'sounds/ui.wav', sprites: { ok: [0, 0.1] } },
            packs: { topre: { file: 'sounds/topre.wav', keys: [[0, 0.05]] } }
          },
          files: {
            'sounds/ui.wav': Buffer.from('RIFF_MOCK_UI').toString('base64'),
            'sounds/topre.wav': Buffer.from('RIFF_MOCK_TOPRE').toString('base64')
          }
        };
        return true;
      }
      return false;
    }
  });
  await envHttpZip.sandbox.CijianStore.loadData();
  assert.equal(envHttpZip.sandbox.CijianStore.words.length, lexiconRaw.course.words.length, 'HTTP 404 on lexicon-data.json must fall back to offline-data.js');
  assert.ok(loadedScripts.some(s => s.includes('offline-data.js')), 'offline-data.js must be loaded on lexicon 404');
  assert.equal(fetchedUrls.some(u => u.includes('v30/course.json')), false, 'Must try offline-data.js BEFORE legacy v30/course.json to avoid 3 noisy 404s');
  await envHttpZip.sandbox.CijianStore.previewSfx('topre');
  assert.ok(loadedScripts.some(s => s.includes('sfx-bundle.js')), 'HTTP 404 on sounds/manifest.json & WAV must fall through to sfx-bundle.js');
  assert.ok(fetchedUrls.some(u => u.includes('sounds/manifest.json')), 'HTTP mode attempts sounds/manifest.json first');
  assert.equal(fetchedUrls.some(u => u.includes('sounds/ui.wav')), false, 'Once sfx-bundle.js loads on manifest 404, WAV sprites must decode inline with 0 extra 404 fetches');
  assert.ok(envHttpZip.decodedAudioBuffers.includes('RIFF_MOCK_UI') && envHttpZip.decodedAudioBuffers.includes('RIFF_MOCK_TOPRE'), 'Both UI & Topre WAV sprites must decode from sfx-bundle.js fallback');

  // Also verify the exact offline-ZIP scenario where sounds/manifest.json is 200 OK but sounds/*.wav are 404
  const wavOnlyFetches = [];
  const wavOnlyScripts = [];
  const envHttpWav404 = createStoreSandbox({
    protocol: 'http:',
    includeOfflineGlobal: true,
    fetchImpl: async url => {
      wavOnlyFetches.push(url);
      if (url.includes('sounds/manifest.json')) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => ({
            ui: { file: 'sounds/ui.wav', sprites: { ok: [0, 0.1] } },
            packs: { topre: { file: 'sounds/topre.wav', keys: [[0, 0.05]] } }
          })
        };
      }
      return { ok: false, status: 404, headers: { get: () => 'text/plain' } };
    },
    onScriptLoad: (src, sb) => {
      wavOnlyScripts.push(src);
      if (src.includes('sfx-bundle.js')) {
        sb.CIJIAN_SFX_BUNDLE = {
          manifest: {
            ui: { file: 'sounds/ui.wav', sprites: { ok: [0, 0.1] } },
            packs: { topre: { file: 'sounds/topre.wav', keys: [[0, 0.05]] } }
          },
          files: {
            'sounds/ui.wav': Buffer.from('RIFF_MOCK_UI').toString('base64'),
            'sounds/topre.wav': Buffer.from('RIFF_MOCK_TOPRE').toString('base64')
          }
        };
        return true;
      }
      return false;
    }
  });
  await envHttpWav404.sandbox.CijianStore.previewSfx('topre');
  assert.ok(wavOnlyFetches.some(u => u.includes('sounds/ui.wav')), 'Attempts WAV fetch when manifest returns 200');
  assert.ok(wavOnlyScripts.some(s => s.includes('sfx-bundle.js')), 'HTTP 404 on sounds/ui.wav MUST reject into loadSfxBundle() fallback');
  assert.ok(envHttpWav404.decodedAudioBuffers.includes('RIFF_MOCK_UI') && envHttpWav404.decodedAudioBuffers.includes('RIFF_MOCK_TOPRE'), 'Both WAV sprites must decode from sfx-bundle.js after HTTP 404');
}

async function main() {
  const tStart = performance.now();
  const ctx = loadCorpusAndEngine();
  const altPerf = testBidirectionalAltSpellingsPerf(ctx);
  testStandaloneSchemaFallbacks(ctx);
  testSrsV2(ctx);
  testDstRolloverAndForecast();
  testSessionEngine(ctx);
  testSessionEdgeCasesAndPersistence(ctx);
  testForgetResult(ctx);
  testSprintNavigation(ctx);
  testSpellingAndAntiSpoiler(ctx);
  testSpellingClassifierAndNormalization(ctx);
  testBoundaryWordsZeroOverMasking(ctx);
  const stats = testFullCorpusClozeAndDistractors(ctx);
  const qual = testClozeAndDistractorQualitySweep(ctx);
  await testStoreResilienceUndoBackupExportsAndAudio();
  const elapsedMs = (performance.now() - tStart).toFixed(1);

  console.log(`[PASS] CijianEngine v2.0.0 + CijianStore verified on real lexicon-data.json (${ctx.words.length} words) in ${elapsedMs} ms`);
  console.log(`       - Bi-directional S.altSpellingsOf <-> getAcceptedVariants: 0 recursion errors, 3,623 words in ${altPerf.elapsedMs.toFixed(2)} ms (< 100 ms, ${altPerf.totalAlts} variants)`);
  console.log(`       - Standalone v2 Schema Fallbacks ([[en, zh]] tuples, w.alt, w.rel.{f,s,a,c} ID & index-0): OK`);
  console.log(`       - SRS v2.1 (FSRS-Lite s/d, zombie-leech fix, mature vague fix, relearnFrom guard, EF=1.30 curve, early-review anchor, backup merge): OK`);
  console.log(`       - DST Wall-Clock Rollover & Forecast (America/New_York spring-forward & fall-back): OK`);
  console.log(`       - Quantitative Session + Edge Cases (empty/1-word, tail buffer, back-nav highWaterCursor, forgetResult, exhaustedUnique, serialize/restore): OK`);
  console.log(`       - Spelling Normalization, UK/US + Compounds, Classifier Accuracy & Cloze Regex Boundaries: OK`);
  console.log(`       - Quality Sweep: 0 homophone collisions (${qual.homophoneGroupCount} groups), 0 gloss overlaps, ${qual.clozePosPct.toFixed(1)}% Cloze POS match, 0 definitionEn stem leaks`);
  console.log(`       - Full-Corpus Cloze & Smart Distractors: 100.00% (${stats.exampleBacked}/${ctx.words.length} example, ${stats.firstExampleBacked}/${ctx.words.length} examples[0] hit, ${stats.collocationModeBacked}/${ctx.words.length} collocation, 0 failures)`);
  console.log(`       - CijianStore VM Suite (blocked/quota/corrupt storage, 0-parse cache, multi-tab sync, 10-step undo, LWW backup, Anki CSV/MD export, audio watchdog/pause): OK`);
}

main().catch(err => { console.error(err); process.exit(1); });
