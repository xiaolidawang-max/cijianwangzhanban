// Touch-only regression checks. Use the real offline dictionary and audio files.
'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');

const url = pathToFileURL(resolve(__dirname, '../app/index.html')).href;
async function phone(browser, width, height) {
  const page = await browser.newPage({
    viewport: { width, height }, isMobile: true, hasTouch: true, offline: true, reducedMotion: 'reduce'
  });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  const at = selector => page.locator(selector).first();
  const tap = selector => at(selector).tap();
  const open = (mode, id = 'ielts-00001') => page.goto(url + '#/study?w=' + id + '&mode=' + mode);
  const betweenBars = async selector => {
    const r = await at(selector).boundingBox();
    const top = await at('.study-top').boundingBox();
    const bottom = await at('.mobile-tabbar').boundingBox();
    assert.ok(r && r.y >= top.y + top.height - 1 && r.y + r.height <= bottom.y + 1,
      selector + ' hidden behind a bar on ' + width + 'px: ' + JSON.stringify(r));
  };
  await open('illustrated');
  await at('.pic-card').waitFor();
  await page.evaluate(() => {
    const S = window.CijianStore;
    S.stopAudio(); Object.assign(S.opts, { autoSpeak: 'off', sfx: false }); S.saveOpts();
  });
  await betweenBars('.pic-card');
  await tap('.mode-trigger');
  const box = await at('.mode-menu').boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= width + 1);
  await page.keyboard.press('Escape');
  await tap('.pic-listen');
  await betweenBars('.pic-stop-group');
  await tap('.pic-stop-group');
  assert.equal(await at('.pic-stop-group').isVisible(), false);
  assert.equal(await page.evaluate(() => CijianStore.isPlaying), false);
  await tap('.pic-listen');
  await tap('.is-playing .pic-front .pic-sound');
  assert.equal(await at('.pic-listen').getAttribute('aria-pressed'), 'false');
  assert.equal(await page.evaluate(() => CijianStore.isPlaying), false);
  await page.locator('.pic-card').nth(1).evaluate(n => n.scrollIntoView({ block: 'center' }));
  await page.waitForFunction(() => location.hash.includes('ielts-00002'));
  await tap('.reading-modes [data-kind=card]');
  await at('#headword').waitFor();
  assert.equal(await at('#headword').textContent(), 'hydrosphere');
  await tap('.reading-modes [data-kind=illustrated]');
  await at('.pic-page').waitFor();
  await tap('.pic-next');
  await at('.pic-page[data-group="2"]').waitFor();
  const groupUrl = page.url();
  await tap('[data-mnav=mine]');
  await at('.pic-page').waitFor({ state: 'detached' });
  await tap('[data-mnav=study]');
  await at('.pic-page[data-group="2"]').waitFor();
  assert.equal(page.url(), groupUrl);

  await open('listen');
  await tap('.mode-trigger');
  assert.equal(await at('.mode-menu [aria-pressed=true]').getAttribute('data-pick'), 'listen');
  assert.equal(await page.locator('.mode-menu .i-check:visible').count(), 1);
  await page.keyboard.press('Escape');
  await tap('.reading-modes [data-kind=card]');
  assert.ok(!page.url().includes('mode=listen'));
  assert.equal(await at('.reading-modes [data-kind=card]').getAttribute('aria-pressed'), 'true');

  // Reopening the home page must restore the comparison, not its dictionary anchor.
  await page.goto(url + '#/study?w=ielts-00023&mode=illustrated&pic=241');
  await at('.pic-card.is-current[data-art="241"]').waitFor();
  await page.goto(url);
  await at('.pic-card.is-current[data-art="241"]').waitFor();
  await tap('.pic-header [data-order=book]');
  await page.goto(url + '#/study?w=seasonal&mode=illustrated&pic=368');
  await at('.pic-card.is-current[data-art="368"]').waitFor();
  await page.goto(url);
  await at('.pic-card.is-current[data-art="368"]').waitFor();
  await open('typing');
  await tap('.typing-slots');
  await page.keyboard.type('at');
  assert.equal(await page.locator('.ch.done').count(), 2);
  await tap('.typing-examples');
  await betweenBars('.typing-return');
  await betweenBars('.usage-examples blockquote');
  await tap('.typing-return');
  await betweenBars('.typing-slots');
  await page.keyboard.type('m');
  assert.deepEqual(await page.locator('.ch.done').allTextContents(), ['a', 't', 'm']);
  await tap('.typing-mode-bar button:last-child');
  await at('.exam-input').fill('atmo');
  await tap('.typing-examples');
  await betweenBars('.typing-return');
  await tap('.typing-return');
  await betweenBars('.exam-input');
  await page.keyboard.type('s');
  assert.equal(await at('.exam-input').inputValue(), 'atmos');
  const state = () => page.evaluate(() => JSON.stringify([CijianStore.masteryMap(), CijianStore.todayCount()]));
  const beforeEmpty = await state();
  await at('.exam-input').fill('');
  await page.keyboard.press('Enter');
  assert.equal(await state(), beforeEmpty, 'empty answer must not count as a mistake');
  await at('.exam-input').fill('atmo');
  await page.keyboard.press('F2');
  await at('.typing-clue').waitFor();
  assert.equal(await at('.exam-input').inputValue(), 'atmo');
  assert.equal(await at('.typing-clue b').innerText(), 'a');
  assert.equal(await state(), beforeEmpty);
  await tap('.typing-mode-bar button:first-child');
  const id = await page.evaluate(() => CijianStore.words.find(w => w.word === 'photosynthesis').id);
  await open('typing', id);
  await page.locator('.typing-slots .ch').nth(13).waitFor();
  await tap('.typing-meta .btn');
  assert.equal(await page.locator('.typing-slots .ch.hint').count(), 1, 'a hint must not reveal the complete word');
  assert.match(await at('.typing-meta').innerText(), /看答案/);
  assert.ok(await at('.typing-slots').evaluate(n => n.scrollWidth <= n.clientWidth + 1));

  await open('quiz');
  await at('.quiz-opt').waitFor();
  const types = page.locator('.quiz-head > .seg button');
  for (const i of [1, 2, 3, 0]) {
    await types.nth(i).tap();
    const fit = await page.locator('.quiz-head button, .quiz-opt').evaluateAll(items =>
      items.every(el => {
        const r = el.getBoundingClientRect();
        return r.x >= 0 && r.right <= innerWidth + 1 && el.scrollWidth <= el.clientWidth + 1;
      }));
    assert.ok(fit, 'Question type ' + i + ' overflows at ' + width);
    if (i === 1) {
      assert.match(await at('.quiz-body .art-frame img').getAttribute('src'), /illustrations\//);
      const picture = await at('.quiz-body .art-frame').boundingBox();
      const choices = await at('.quiz-opts').boundingBox();
      assert.ok(picture.y + picture.height <= choices.y);
    }
  }
  const wrong = await page.evaluate(() => {
    const S = window.CijianStore;
    const word = document.querySelector('.question .headword').textContent;
    const correct = S.words.filter(w => w.word === word).map(w => S.plainMeaning(w));
    return [...document.querySelectorAll('.quiz-opt')].findIndex(b => !correct.includes(b.lastElementChild.textContent));
  });
  assert.ok(wrong >= 0);
  await page.locator('.quiz-opt').nth(wrong).tap();
  await betweenBars('.contrast-card .btn.primary');
  await tap('.contrast-card .btn.primary');
  await betweenBars('.quiz-head');
  assert.deepEqual(errors, []);
  await page.close();
  console.log('PASS ' + width + 'px picture position, playback, spelling drafts, long words and four quiz types');
}

(async () => {
  const browser = await chromium.launch({ channel: process.env.CIJIAN_BROWSER || undefined });
  try {
    await phone(browser, 320, 568);
    await phone(browser, 390, 844);
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
