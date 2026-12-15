// Run with Node and Playwright. Accepts an app HTML file, a local launcher or an HTTP app URL.
'use strict';
const { chromium } = require('playwright');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const assert = require('node:assert/strict');

(async () => {
  const path = process.env.BASEURL || process.argv[2] || resolve(__dirname, '../app/index.html');
  const url = /^https?:/.test(path) ? path : pathToFileURL(resolve(path)).href;
  const browser = await chromium.launch({ channel: process.env.CIJIAN_BROWSER || undefined });
  try {
    const page = await browser.newPage({ offline: url.startsWith('file:'), viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(5300);
    const find = selector => page.locator(selector);
    const click = selector => find(selector).first().click();
    const group = i => find('.pic-page[data-group="' + i + '"]').waitFor();
    const choice = word => click('.entry[data-word="' + word + '"]');
    const lookup = async (q, i) => {
      await click('.pic-directory');
      await find('.pic-search input').fill(q);
      await click('.pic-link');
      await group(i);
      await find('.pic-dialog[open]').waitFor({ state: 'hidden' });
    };
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('response', r => { if (r.status() >= 400) errors.push(r.status() + ' ' + r.url()); });
    await page.addInitScript(() => {
      const play = HTMLMediaElement.prototype.play;
      window.played = [];
      HTMLMediaElement.prototype.play = function (...args) {
        if (this.src.includes('.mp3')) this.addEventListener('playing', () => {
          window.played.push(this.src);
          this.playbackRate = 3;
        }, { once: true });
        return play.apply(this, args);
      };
    });
    await page.goto(url + '#/study?c=plants&mode=illustrated');
    await group(1);
    const total = await page.evaluate(async () => {
      const S = window.CijianStore, d = window.CijianIllustratedPlants;
      S.stopAudio(); Object.assign(S.opts, { sfx: false, autoSpeak: 'off' }); S.saveOpts();
      const cards = d.groups.flatMap(g => g.cards), official = cards.filter(c => c.id);
      const bad = official.filter(c => S.byId.get(c.id)?.word !== c.w || S.byId.get(c.id)?.chapter !== 'plants');
      await document.fonts.ready;
      window.played = [];
      return [d.topics.length, d.groups.length, cards.length, new Set(cards.map(c => c.art)).size,
        new Set(official.map(c => c.id)).size, bad.length, cards.filter(c => !c.id).map(c => c.w)];
    });
    assert.deepEqual(total, [8, 45, 130, 130, 127, 0, ['short-day', 'shade-tolerant', 'bushfire']]);
    const size = () => find('.pic-card').first().evaluate(el => [el.offsetWidth, el.offsetHeight]);
    const standard = await size();
    assert.deepEqual(await find('.pic-front .pic-name').allTextContents(), ['seed', 'germinate', 'burgeon']);
    await click('.pic-fav');
    assert.ok(await page.evaluate(() => CijianStore.favSet().has('seed')));
    await click('.pic-zoom');
    await find('#lightbox[open]').waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll('#lightbox img')].some(e => e.naturalWidth === 920));
    await page.keyboard.press('Escape');
    await click('.pic-guess');
    assert.equal(await find('.pic-front .pic-name').count(), 0);
    await click('.pic-reveal');
    assert.equal(await find('.pic-front .pic-name').count(), 1);
    await click('.pic-guess');
    await lookup('bushfire', 36);
    assert.equal(await find('.pic-card.is-current').getAttribute('data-art'), '370');
    assert.equal(await find('.is-current .pic-fav').count(), 0);
    await click('.is-current .pic-front .pic-sound');
    await page.waitForFunction(() => window.played.some(x => x.includes('370w.mp3')) && !CijianStore.isPlaying);
    await click('.is-current .pic-art');
    await click('.is-current .pic-example-audio');
    await page.waitForFunction(() => window.played.some(x => x.includes('370s.mp3')) && !CijianStore.isPlaying);
    await page.reload();
    await group(36);
    await lookup('shade-tolerant', 5);
    assert.equal(await find('.pic-card.is-current').getAttribute('data-art'), '369');
    assert.equal(await find('.pic-front .pic-extra').count(), 2);
    await page.evaluate(() => { window.played = []; });
    await click('.pic-listen');
    await page.waitForFunction(() => document.querySelector('.pic-listen').getAttribute('aria-pressed') === 'false', null, { timeout: 15000 });
    assert.deepEqual(await page.evaluate(() => window.played.map(s => s.split('/').at(-1).split('?')[0])),
      ['seasonal.mp3', 'perennial.mp3', '368w.mp3', '369w.mp3']);
    assert.ok(await page.evaluate(() => window.played[0].includes('pronunciation-jenny')));
    await lookup('光合作用', 12);
    assert.equal(await find('.is-current .pic-front .pic-name').textContent(), 'photosynthesis');
    assert.deepEqual(await size(), standard);
    await click('.reading-modes [data-kind=card]');
    await find('#headword').waitFor();
    assert.equal(await find('#headword').textContent(), 'photosynthesis');
    await click('.reading-modes [data-kind=illustrated]');
    await group(12);
    await find('.ch-label').nth(0).click();
    await choice('ielts-00001');
    await group(1);
    assert.equal(await find('.pic-front .pic-name').first().textContent(), 'atmosphere');
    await find('.ch-label').nth(1).click();
    await choice('seed');
    await group(1);
    assert.equal(await find('.pic-front .pic-name').first().textContent(), 'seed');
    assert.ok(await page.evaluate(() => CijianStore.favSet().has('seed')));
    await lookup('第45组', 45);
    assert.equal(await find('.pic-next').isDisabled(), true);
    await click('.pic-listen');
    await page.waitForFunction(() => CijianStore.isPlaying);
    await click('.pic-prev');
    await group(44);
    await page.waitForTimeout(520);
    assert.equal(await page.evaluate(() => CijianStore.isPlaying), false);
    assert.deepEqual(await size(), standard);
    assert.deepEqual(errors, []);
    console.log('PASS plants, card geometry, zoom, reveal, supplement audio, chapter switching, search, favorites, reload and interruption');
  } finally {
    await browser.close();
  }
})().catch(err => { console.error(err.stack?.slice(0, 1300)); process.exitCode = 1; });
