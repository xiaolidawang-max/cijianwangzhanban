// Run with Node and Playwright. The printed order must stay independent of topic groups and dictionary IDs.
'use strict';
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { resolve } = require('node:path');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ channel: process.env.CIJIAN_BROWSER || undefined, args: ['--mute-audio'] });
  try {
    const page = await browser.newPage({ offline: true, viewport: { width: 1366, height: 768 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const find = s => page.locator(s);
    const click = s => find(s).first().click();
    const active = () => find('.is-current .pic-front .pic-name').textContent();
    const names = () => find('.pic-front .pic-name').allTextContents();
    const order = (scope, value) => click(scope + ' .pic-order button[data-order="' + value + '"]');
    const lookup = async number => {
      await click('.pic-progress');
      await find('.pic-search input').fill(number);
      await page.keyboard.press('Enter');
      await find('.pic-dialog[open]').waitFor({ state: 'hidden' });
    };
    const url = pathToFileURL(process.argv[2] || resolve(__dirname, '../app/index.html')).href;
    await page.goto(url + '#/study?c=ch04&mode=illustrated');
    await find('.pic-page[data-order=group]').waitFor();
    const numbers = await page.evaluate(() => {
      const S = window.CijianStore;
      S.stopAudio();
      Object.assign(S.opts, { sfx: false, autoSpeak: 'off' });
      S.saveOpts();
      return [CijianIllustratedData, CijianIllustratedPlants, CijianIllustratedAnimals, CijianIllustratedSpace, ...CijianIllustratedBook]
        .flatMap(d => d.groups.flatMap(g => g.cards.map(c => c.bookNo ?? c.afterNo + 0.5))).sort((a, b) => a - b);
    });
    const expected = Array.from({ length: 3673 }, (_, i) => i + 1);
    expected.splice(114, 0, 114.5);
    assert.deepEqual(numbers, expected);
    assert.equal(await active(), 'observatory');
    await order('.pic-header', 'book');
    assert.equal(await active(), 'observatory');
    await click('.pic-directory');
    const chapters = [
      ['atmosphere', 242, 81], ['photosynthesis', 130, 44], ['biologist', 168, 56], ['galaxy', 75, 25]
    ];
    for (const [i, [first, size, pages]] of chapters.entries()) {
      await find('.pic-chapter').nth(i).click();
      assert.equal(await find('.pic-book-row').count(), size);
      await click('.pic-chapter-start');
      assert.equal(await active(), first);
      assert.equal(await find('.pic-progress progress').getAttribute('max'), String(pages));
      if (i < chapters.length - 1) await click('.pic-directory');
    }
    assert.deepEqual(await names(), ['galaxy', 'cosmos', 'universe']);
    await find('.pic-fav').nth(1).click();
    await click('.pic-directory');
    await order('.pic-index', 'group');
    await click('.pic-close');
    assert.deepEqual(await names(), ['galaxy', 'universe', 'cosmos']);
    assert.equal(await active(), 'cosmos');
    await order('.pic-header', 'book');
    await page.reload();
    await find('.pic-page[data-order=book]').waitFor();
    assert.equal(await active(), 'cosmos');
    assert.equal(await find('.is-current .pic-fav').getAttribute('aria-pressed'), 'true');
    await lookup('第10页');
    assert.equal(await find('.pic-page').getAttribute('data-group'), '10');
    await lookup('2');
    assert.equal(await find('.pic-page').getAttribute('data-group'), '2');
    await lookup('第10组');
    assert.equal(await find('.pic-page').getAttribute('data-order'), 'group');
    assert.equal(await find('.pic-page').getAttribute('data-group'), '10');
    await lookup('第2页');
    await page.reload();
    await find('.pic-page[data-order=book][data-group="2"]').waitFor();
    await lookup('405');
    assert.equal(await active(), 'interbreed');
    assert.equal(await find('.is-current .pic-fav').count(), 0);
    await page.reload();
    assert.equal(await active(), 'interbreed');
    await lookup('114附');
    assert.equal(await active(), 'tropics');
    await lookup('614');
    assert.equal(await active(), 'hopeless');
    await click('.pic-next');
    assert.equal(await active(), 'education');
    await click('.pic-prev');
    assert.equal(await active(), 'hopeless');
    await order('.pic-header', 'group');
    await lookup('第3组');
    assert.equal(await find('.pic-page').getAttribute('data-group'), '3');
    await lookup('1924');
    assert.equal(await active(), 'flat');
    assert.ok((await names()).includes('apartment'));
    await lookup('résumé');
    assert.equal(await active(), 'résumé');
    await lookup('resume');
    assert.equal(await active(), 'resume');
    await order('.pic-header', 'book');
    await lookup('3673');
    assert.equal(await active(), 'incidentally');
    assert.ok(await find('.pic-next').isDisabled());
    await click('.book-index-trigger');
    assert.equal(await find('.pic-chapter').count(), 22);
    assert.equal(await find('.pic-chapter small').first().textContent(), '242 张');
    const query = async q => {
      await find('.pic-search input').fill(q);
      return find('.pic-link b').allTextContents();
    };
    for (const layout of ['book', 'group']) {
      await query('');
      await order('.pic-index', layout);
      for (const [q, expected] of [['color', 'colour'], ['labor', 'labour'], ['short day', 'short-day'],
          ['005', 'oxide'], ['＃６１５', 'education'], ['No. 615', 'education'], ['114.5', 'tropics']]) {
        assert.equal((await query(q))[0].split(' · ')[0], expected);
      }
      const both = (await query('check')).map(t => t.split(' · ')[0]);
      assert.deepEqual(both.slice(0, 2), ['check', 'cheque']);
      await query('imaginary');
      assert.equal(await find('.pic-link .pic-index-no').first().textContent(), '3525');
    }
    assert.ok((await find('.pic-tile').first().getAttribute('data-src')).includes('/ch21/3525.webp'));
    await query('xyznotaword');
    await click('.pic-clear-query');
    assert.equal(await find('.pic-search input').inputValue(), '');
    await click('.pic-close');
    assert.equal(await active(), 'incidentally');
    await click('.pic-guess');
    await lookup('3525');
    await find('.pic-page.is-guessing .pic-card.is-current[data-art="3525"]').waitFor();
    assert.equal(await find('.desk-tree .entry').count(), 0);
    assert.match(page.url(), /guess=1/);
    await page.reload();
    await find('.pic-page.is-guessing .pic-card.is-current[data-art="3525"]').waitFor();
    assert.equal(await find('.desk-tree .entry').count(), 0);
    await click('.desk-foot .mine');
    await find('.p-go').waitFor();
    assert.equal(await find('.p-go').textContent(), '继续猜词');
    assert.doesNotMatch(await find('.study-overview').innerText(), /imaginary/i);
    await click('.p-go');
    await find('.pic-page.is-guessing .pic-card.is-current[data-art="3525"]').waitFor();
    await click('.pic-guess');
    assert.doesNotMatch(page.url(), /guess=1/);
    assert.equal(await find('.desk-tree .entry[aria-current] b').textContent(), 'imaginary');
    assert.deepEqual(errors, []);
    console.log('PASS group and printed order, chapter starts, numbering, bookmarks and practice cards');
  } finally {
    await browser.close();
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
