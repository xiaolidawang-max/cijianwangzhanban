// Run with Node 20+ via node scripts/test-sw.js
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const scope = 'https://example.test/cijianwangzhanban/';
const url = rel => new URL(rel, scope).href;

// Cache hits carry their URL so a wrong navigation fallback cannot pass as a working page.
function worker({ failInstall = false } = {}) {
  const handlers = {};
  const files = new Set();
  const cache = {
    async addAll(requests) {
      if (failInstall) throw new Error('interrupted');
      for (const request of requests) files.add(request.url);
    },
    async match(key) {
      if (files.has(key)) return new Response(key);
    }
  };
  const self = {
    location: new URL(url('sw.js')),
    addEventListener(type, listener) { handlers[type] = listener; },
    skipWaiting() { self.ready = true; }
  };
  const caches = { open: async () => cache };
  const ctx = vm.createContext({ self, caches, URL, Request, Response, Headers });
  vm.runInContext(read('sw.js'), ctx);
  function get(rel, mode = 'navigate') {
    const request = { url: url(rel), mode, method: 'GET', headers: new Headers() };
    let result;
    handlers.fetch({ request, respondWith(value) { result = value; } });
    return result;
  }
  function install() {
    let pending;
    handlers.install({ waitUntil(p) { pending = p; } });
    return pending;
  }
  return { files, install, get, self, range: ctx.respondRangeFromFull };
}

test('interrupted install keeps the active worker', async () => {
  const sw = worker({ failInstall: true });
  await assert.rejects(sw.install(), /interrupted/);
  assert.ok(!sw.self.ready);
});

test('both pages can start offline from the GitHub Pages subdirectory', async () => {
  const sw = worker();
  await sw.install();
  assert.ok(sw.self.ready);
  for (const [request, file] of [
    ['?source=home#/study', 'index.html'],
    ['index.html#/lookup', 'index.html'],
    ['app/?foo=1#/mine', 'app/index.html'],
    ['app/index.html#/study?deck=due', 'app/index.html'],
    ['vocabulary.html?chapter=plants', 'vocabulary.html'],
    ['gallery.html?source=directory#view=all&page=2', 'gallery.html']
  ]) {
    assert.equal(await (await sw.get(request)).text(), url(file));
  }
  assert.equal((await sw.get('app?from=link#/mine')).headers.get('location'), url('app/?from=link#/mine'));
  assert.equal(sw.get('../other/index.html'), undefined);
  assert.equal(sw.get('legacy/index.html'), undefined);

  for (const key of sw.files) {
    assert.ok(fs.existsSync(path.join(root, key.slice(scope.length).split('?')[0])), key);
  }
  for (const page of ['index.html', 'app/index.html', 'vocabulary.html', 'gallery.html']) {
    const refs = read(page).matchAll(/['"]([^'"\s]+\.(?:js|css|json|woff2|webmanifest)(?:\?v=\d+)?)['"]/g);
    for (const [, ref] of refs) {
      if (ref.includes('fonts-inline.css')) continue; // file:// only
      assert.ok(sw.files.has(new URL(ref, url(page)).href), page + ' missing ' + ref);
    }
  }
  const script = [...sw.files].find(key => key.includes('/app/app.js?v='));
  assert.equal(await (await sw.get(script + '&t=123', 'cors')).text(), script);
  assert.equal(sw.get('app/app.js?v=other', 'cors'), undefined);
});

test('cached audio supports closed, open, suffix and unsatisfiable ranges', async () => {
  const sw = worker();
  for (const [range, code, body, contentRange] of [
    ['1-3', 206, 'bcd', 'bytes 1-3/6'],
    ['3-', 206, 'def', 'bytes 3-5/6'],
    ['-2', 206, 'ef', 'bytes 4-5/6'],
    ['6-', 416, '', 'bytes */6']
  ]) {
    const req = new Request(url('audio/test.mp3'), { headers: { Range: 'bytes=' + range } });
    const response = await sw.range(req, new Response('abcdef'));
    assert.equal(response.status, code);
    assert.equal(response.headers.get('Content-Range'), contentRange);
    assert.equal(await response.text(), body);
  }
});

test('web study transfers reproduce all words and chapter metadata without a second full download', async () => {
  const sw = worker();
  await sw.install();
  const parts = [1,2,3].map(n => {
    const ref = 'app/web-lexicon-' + n + '.json';
    assert.ok([...sw.files].some(key => key.startsWith(url(ref + '?v='))));
    return JSON.parse(read(ref));
  });
  const words = [];
  for (const [i, part] of parts.entries()) {
    assert.equal(part.part, i + 1);
    const { columns } = part;
    for (let j = 0; j < columns.id.length; j++) {
      const w = {};
      for (const k of Object.keys(columns)) if (columns[k][j] !== null) w[k] = columns[k][j];
      if (!columns.exampleEn) [w.exampleEn, w.exampleZh] = w.examples[0];
      words.push(w);
    }
  }
  const original = JSON.parse(read('app/lexicon-data.json'));
  assert.deepEqual({ chapters: parts[0].chapters, words }, original.course);
  assert.deepEqual(parts[0].imageVersions, original.imageVersions);
  assert.ok(![...sw.files].some(k => k.includes('/lexicon-data.json')));
});

test('every picture group ships a compact strip and retains the original zoom files', () => {
  const context = { window: {} };
  vm.runInNewContext(read('app/illustrated-data.js'), context);
  const { groups } = context.window.CijianIllustratedData;
  let bytes = 0, originals = 0;
  for (const [i, group] of groups.entries()) {
    const folder = path.join(root, 'app/illustrations');
    const data = fs.readFileSync(path.join(folder, 'cards', String(i + 1).padStart(2, '0') + '.webp'));
    assert.equal(data.toString('ascii', 8, 16), 'WEBPVP8 ');
    assert.equal(data.readUInt16LE(26) & 0x3fff, group.cards.length * 448);
    assert.equal(data.readUInt16LE(28) & 0x3fff, 448);
    bytes += data.length;
    for (const c of group.cards) originals += fs.statSync(path.join(folder, 'geography', c.art + '.webp')).size;
  }
  assert.ok(bytes < originals / 4, 'card images must be substantially smaller than full resolution artwork');
});

test('chapter two links all dictionary words and ships the three supplementary cards', async () => {
  const sw = worker();
  await sw.install();
  assert.ok([...sw.files].some(k => k.startsWith(url('app/illustrated-plants.js?v='))));
  const context = { window: {} };
  vm.runInNewContext(read('app/illustrated-plants.js'), context);
  const { chapter, topics, groups } = context.window.CijianIllustratedPlants;
  assert.equal(chapter, 'plants');
  assert.equal(topics.length, 8);
  assert.equal(groups.length, 45);
  const dictionary = JSON.parse(read('app/lexicon-data.json')).course.words.filter(w => w.chapter === chapter);
  const words = new Map(dictionary.map(w => [w.id, w.word]));
  assert.equal(words.size, 127);
  const folder = path.join(root, 'app/illustrations');
  const artwork = new Set(), extra = [];
  let stripBytes = 0, originalBytes = 0;
  for (const [i, g] of groups.entries()) {
    const strip = fs.readFileSync(path.join(folder, 'cards', chapter, String(i + 1).padStart(2, '0') + '.webp'));
    assert.equal(strip.toString('ascii', 8, 16), 'WEBPVP8 ');
    assert.equal(strip.readUInt16LE(26) & 0x3fff, g.cards.length * 448);
    assert.equal(strip.readUInt16LE(28) & 0x3fff, 448);
    stripBytes += strip.length;
    assert.ok(g.cards.some(c => c.id), 'every group needs a dictionary entry for resume');
    for (const c of g.cards) {
      assert.ok(!artwork.has(c.art));
      artwork.add(c.art);
      originalBytes += fs.statSync(path.join(folder, chapter, c.art + '.webp')).size;
      assert.ok(fs.statSync(path.join(folder, 'plants-audio', c.art + 's.mp3')).size > 0);
      if (c.id) {
        assert.equal(words.get(c.id), c.w);
        words.delete(c.id);
      } else {
        extra.push(c.w);
        assert.ok(fs.statSync(path.join(folder, 'plants-audio', c.art + 'w.mp3')).size > 0);
      }
    }
  }
  assert.equal(artwork.size, 130);
  assert.equal(words.size, 0);
  assert.deepEqual(extra.sort(), ['bushfire', 'shade-tolerant', 'short-day']);
  assert.ok(stripBytes < originalBytes / 4);
});

for (const [slug, library, numTopics, numGroups, count, supplements] of [
  ['ch03', 'Animals', 9, 58, 166, ['interbreed', 'trunk']],
  ['ch04', 'Space', 7, 28, 75, []]
]) {
  test('dictionary, group imagery and audio for ' + slug, async () => {
    const sw = worker();
    await sw.install();
    assert.ok([...sw.files].some(k => k.startsWith(url('app/illustrated-' + slug + '.js?v='))));
    const context = { window: {} };
    vm.runInNewContext(read('app/illustrated-' + slug + '.js'), context);
    const { chapter, topics, groups } = context.window['CijianIllustrated' + library];
    assert.equal(chapter, slug);
    assert.equal(topics.length, numTopics);
    assert.equal(groups.length, numGroups);
    const dictionary = JSON.parse(read('app/lexicon-data.json')).course.words.filter(w => w.chapter === chapter);
    const words = new Map(dictionary.map(w => [w.id, w.word]));
    assert.equal(words.size, count);
    const folder = path.join(root, 'app/illustrations');
    const artwork = new Set(), extra = [];
    let stripBytes = 0, originalBytes = 0;
    for (const [i, g] of groups.entries()) {
      const strip = fs.readFileSync(path.join(folder, 'cards', chapter, String(i + 1).padStart(2, '0') + '.webp'));
      assert.equal(strip.toString('ascii', 8, 16), 'WEBPVP8 ');
      assert.equal(strip.readUInt16LE(26) & 0x3fff, g.cards.length * 448);
      assert.equal(strip.readUInt16LE(28) & 0x3fff, 448);
      stripBytes += strip.length;
      assert.ok(g.cards.some(c => c.id), 'every group needs a dictionary entry for resume');
      for (const c of g.cards) {
        assert.ok(!artwork.has(c.art));
        artwork.add(c.art);
        originalBytes += fs.statSync(path.join(folder, chapter, c.art + '.webp')).size;
        assert.ok(fs.statSync(path.join(folder, slug + '-audio', c.art + 's.mp3')).size > 0);
        if (c.id) {
          assert.equal(words.get(c.id), c.w);
          words.delete(c.id);
        } else {
          extra.push(c.w);
          assert.ok(fs.statSync(path.join(folder, slug + '-audio', c.art + 'w.mp3')).size > 0);
        }
      }
    }
    assert.equal(artwork.size, count + supplements.length);
    assert.equal(words.size, 0);
    assert.deepEqual(extra.sort(), supplements);
    assert.ok(stripBytes < originalBytes / 4);
  });
}


test('the illustrated book covers every dictionary word, all printed numbers and local media', async () => {
  const context = { window: {} };
  const crypto = require('node:crypto');
  for (const name of ['data', 'plants', 'ch03', 'ch04', 'book']) {
    vm.runInNewContext(read('app/illustrated-' + name + '.js'), context);
  }
  const w = context.window;
  const books = [w.CijianIllustratedData, w.CijianIllustratedPlants,
    w.CijianIllustratedAnimals, w.CijianIllustratedSpace, ...w.CijianIllustratedBook];
  const course = JSON.parse(read('app/lexicon-data.json')).course;
  assert.deepEqual(books.map(d => d.chapter), course.chapters.map(d => d.id));
  assert.ok(read('app/index.html').includes('illustrated-book.js?v='));
  assert.ok(read('sw.js').includes('illustrated-book.js?v='));
  const byId = new Map(course.words.map(word => [word.id, word]));
  const numbers = [], ids = new Set(), art = new Set();
  for (const d of books) {
    const base = path.join(root, 'app/illustrations');
    assert.ok(fs.existsSync(path.join(base, d.chapter + '-index.webp')));
    for (const group of d.groups) {
      assert.ok(group.cards.some(c => c.id));
      if (d.bookCards) assert.ok(group.name.length >= 2 && group.name.length <= 4);
      for (const c of group.cards) {
        numbers.push(c.bookNo ?? c.afterNo + 0.5);
        const key = path.join(base, d.chapter, c.art + '.webp');
        const image = fs.readFileSync(key);
        assert.equal(image.toString('ascii', 8, 12), 'WEBP');
        if (d.bookCards) {
          const sha = crypto.createHash('sha256').update(image).digest('hex');
          assert.ok(!art.has(sha), key);
          art.add(sha);
          assert.equal(String(c.bookNo), c.art);
        }
        const clip = k => path.join(base, d.chapter + '-audio', c.art + k + '.mp3');
        assert.ok(fs.statSync(clip('s')).size > 1000, key);
        if (c.localVoice) assert.ok(c.id && fs.statSync(clip('w')).size > 1000, key);
        if (!c.id) {
          assert.ok(fs.statSync(clip('w')).size > 1000, key);
        } else {
          assert.ok(!ids.has(c.id));
          const record = byId.get(c.id);
          assert.equal(record.chapter, d.chapter);
          assert.equal(record.word.toLowerCase(), c.w.toLowerCase());
          ids.add(c.id);
        }
      }
    }
  }
  assert.equal(ids.size, course.words.length);
  assert.equal(art.size, 3059);
  const seq = Array.from({ length: 3673 }, (_, i) => i + 1);
  seq.splice(114, 0, 114.5);
  assert.deepEqual(numbers.sort((a, b) => a - b), seq);
});
