// Run with node scripts/test-backup-merge.js (Node 20+). All storage is in memory.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const file = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const lexicon = JSON.parse(file('app/lexicon-data.json'));
const scripts = [
  'v30/assets/chapter-review.js', 'v30/assets/export-personal-meanings.js', 'v30/assets/word-notes-store.js',
  'v30/assets/simple-meanings-store.js', 'app/personal-edits.js', 'app/store.js'
].map(name => new vm.Script(file(name), { filename: name }));
const earlier = '2024-05-01T10:00:00.000Z';
const later = '2024-06-01T10:00:00.000Z';

async function device() {
  const data = new Map();
  let download;
  const env = vm.createContext({
    CIJIAN_OFFLINE_DATA: lexicon, location: { protocol: 'file:' },
    localStorage: {
      getItem: key => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, String(value)),
      removeItem: key => data.delete(key)
    },
    Audio: class {}, Event, Blob, URL: { createObjectURL(blob) { download = blob; } },
    document: { body: { append() {} }, createElement: () => ({ click() {}, remove() {} }) },
    addEventListener() {}, dispatchEvent() {}, setTimeout() {}
  });
  env.window = env;
  scripts.forEach(script => script.runInContext(env));
  const store = env.CijianStore;
  await store.loadData();
  const backup = async () => {
    store.exportAllBackup();
    return JSON.parse(await download.text());
  };
  return { store, backup, notes: env.CijianNotesStore, meanings: env.CijianSimpleMeaningsStore, storage: env.localStorage };
}

test('a v38 backup containing untouched examples cannot replace personal notes', async () => {
  const { store, backup } = await device();
  const word = store.words[0];
  const sample = store.noteOf(word);
  assert.ok(sample);
  const clean = await backup();
  assert.equal(clean.notes[word.id], undefined);
  await store.saveNote(word, '我的笔记');
  await store.applyBackupData({ ...clean, notes: { [word.id]: sample }, exportedAt: '2090-01-01T00:00:00Z' });
  assert.equal(store.noteOf(word), '我的笔记');
  await store.saveNote(word, sample);
  const saved = await backup();
  assert.equal(saved.notes[word.id], sample);
  assert.ok(saved.notesAt[word.id]);
});

test('imported notes keep their edit times across incremental restores, including legacy backups', async () => {
  const { store, backup, notes } = await device();
  const word = store.words[1], id = word.id;
  await store.applyBackupData({ notes: { [id]: '旧笔记' }, exportedAt: earlier });
  assert.equal((await backup()).notesAt[id], earlier);
  await store.applyBackupData({ format: 'cijian-unified-backup', version: 3, notes: { [id]: '新笔记' }, notesAt: { [id]: later } });
  assert.equal(store.noteOf(word), '新笔记');
  await store.applyBackupData({ notes: { [id]: '过期笔记' }, exportedAt: earlier });
  assert.equal(store.noteOf(word), '新笔记');
  await notes.saveBatch([{ id, text: '旧接口批量保存' }]);
  assert.ok(Number.isFinite(Date.parse(notes.exportData().entries[id].updatedAt)));
  await notes.save(id, '词表单条编辑');
  assert.equal((await backup()).notesAt[id], notes.exportData().entries[id].updatedAt);
  await store.applyBackupData({ notes: { [id]: '晚于旧应用，早于词表' }, exportedAt: '2024-07-01T10:00:00.000Z' });
  assert.equal(store.noteOf(word), '词表单条编辑');
});

test('clear and reset markers survive a round trip and reject older edits', async () => {
  const { store, backup } = await device();
  const word = store.words[1], id = word.id;
  const original = store.plainMeaning(word);
  const old = {
    exportedAt: earlier, notes: { [id]: '旧笔记' },
    simpleMeanings: { entries: { [id]: { text: '旧释义', updatedAt: earlier } } }
  };
  await store.applyBackupData(old);
  assert.equal(store.noteOf(word), '旧笔记');
  assert.match(store.plainMeaning(word), /旧释义/);
  await store.saveNote(word, '');
  await store.resetMeanings(word);
  const cleared = await backup();
  const next = (await device()).store;
  await next.applyBackupData(old);
  await next.applyBackupData(cleared);
  await next.applyBackupData(old);
  assert.equal(next.noteOf(word), '');
  assert.equal(next.plainMeaning(word), original);
});

test('a packaged meaning never blocks an older user edit', async () => {
  const { store } = await device();
  const word = store.words[3]; // oxygen has a packaged meaning
  await store.applyBackupData({
    exportedAt: earlier, simpleMeanings: { entries: { [word.id]: { text: '我的旧词义' } } }
  });
  assert.match(store.plainMeaning(word), /我的旧词义/);
});

test('direct vocabulary edits supersede older deletion markers on export', async () => {
  const { store, backup, notes, meanings } = await device();
  const word = store.words[1], id = word.id;
  await store.saveNote(word, '');
  await store.resetMeanings(word);
  await notes.save(id, '  词表笔记\n');
  await meanings.saveGroups(word, [{ pos: 'n.', text: '词表释义' }]);
  const saved = await backup();
  assert.equal(saved.notes[id], '  词表笔记\n');
  assert.equal(saved.simpleMeanings.entries[id].text, '词表释义');
  assert.equal(saved.clearedNotes.includes(id), false);
  assert.equal(saved.clearedNotesAt[id], undefined);
  assert.equal(saved.resetSenses.includes(id), false);
  assert.equal(saved.resetSensesAt[id], undefined);
});

test('a failed batch preserves the older local note and its metadata', async () => {
  const { store, storage } = await device();
  const id = store.words[1].id;
  const legacy = 'cijian-vocabulary-note:' + id;
  storage.setItem(legacy, '旧设备笔记');
  const write = storage.setItem;
  storage.setItem = (key, value) => {
    if (key === 'wordspace.word-notes.v1') throw new Error('full');
    write(key, value);
  };
  await assert.rejects(store.applyBackupData({ notes: { [id]: '导入' }, exportedAt: later }));
  assert.equal(storage.getItem(legacy), '旧设备笔记');
  assert.equal(storage.getItem('cijian.app.note-meta.v1'), null);
});

test('undo cannot erase a newer imported rating', async () => {
  const { store } = await device();
  const id = store.words[0].id;
  store.rateWord(id, 'again', { nowMs: Date.parse(earlier) });
  await store.applyBackupData({
    mastery: { [id]: 'good' }, srs: { [id]: { stage: 2, reviewedAt: Date.parse(later) } }
  });
  assert.equal(store.masteryMap()[id], 'good');
  assert.equal(store.undoLastRating(), null);
  assert.equal(store.masteryMap()[id], 'good');
});

test('successful smaller writes do not hide an unsaved review schedule', async () => {
  const { store, storage } = await device();
  const write = storage.setItem;
  storage.setItem = (key, value) => {
    if (key === store.SRS_KEY) throw new DOMException('full', 'QuotaExceededError');
    write(key, value);
  };
  store.rateWord(store.words[0].id, 'good');
  assert.equal(store.storageStatus().quotaExceeded, true);
  storage.setItem = write;
  store.rateWord(store.words[1].id, 'good');
  assert.equal(store.storageStatus().quotaExceeded, false);
});

test('a second tab can grade between the mastery and schedule storage events', async () => {
  const a = await device(), b = await device();
  const [first, second] = a.store.words;
  const write = a.storage.setItem;
  let arrived = false;
  a.storage.setItem = (key, value) => {
    write(key, value);
    if (!arrived) b.storage.setItem(key, value);
    if (key === 'cijian.app.mastery.v1') arrived = true;
  };
  a.store.rateWord(first.id, 'good');
  b.store.rateWord(second.id, 'vague');
  assert.equal(b.store.masteryMap()[first.id], 'good');
  assert.equal(b.store.srsMap()[first.id].dueAt, a.store.srsMap()[first.id].dueAt);
  assert.equal(b.store.todayCount(), 2);
  assert.equal(b.store.undoLastRating().id, second.id);
  assert.equal(b.store.todayCount(), 1);
  assert.equal(b.storage.getItem('cijian.app.pending-grade.v1'), null);
  assert.equal(a.storage.getItem('cijian.app.pending-grade.v1'), null);
});
