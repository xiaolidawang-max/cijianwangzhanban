// Exercise the desktop routes in an isolated offline browser profile.
'use strict';
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

async function run() {
  const browser = await chromium.launch({ channel: process.env.CIJIAN_BROWSER || undefined });
  const errors = [];
  try {
    const context = await browser.newContext({ offline: true, reducedMotion: 'reduce', viewport: { width: 1366, height: 768 } });
    const page = await context.newPage();
    page.setDefaultTimeout(7000);
    page.on('pageerror', e => errors.push(e.message));
    const find = s => page.locator(s);
    const pick = mode => find('.reading-modes [data-kind=' + mode + ']').click();
    const checkWord = target => page.waitForFunction(w => document.getElementById('headword')?.textContent === w, target);
    await page.goto(pathToFileURL(process.argv[2] || resolve(__dirname, '../index.html')).href);
    await checkWord('atmosphere');
    await page.evaluate(() => {
      const S = window.CijianStore;
      Object.assign(S.opts, { autoSpeak: 'off', sfx: false });
      S.saveOpts();
      S.stopAudio();
      window.playCount = 0;
      S.onPlayState(on => { if (on) window.playCount++; });
    });
    assert.ok(await find('.note-card .note-text').evaluate(el => el.clientWidth > 150 && el.clientHeight >= 18));
    const chapters = find('.desk-tree .ch-label');
    const words = find('.ch-words .entry');
    assert.equal(await chapters.count(), 22);
    await chapters.first().click();
    assert.equal(await words.count(), 0);
    await chapters.nth(1).click();
    const target = await words.nth(2).locator('b').textContent();
    await words.nth(2).click();
    await checkWord(target);
    assert.equal(await page.evaluate(() => {
      const S = window.CijianStore;
      return S.seenCount(S.progress(), S.chapters[1].id);
    }), 1, 'Choosing a word should not mark the chapter opener as seen');
    await chapters.first().click();
    await words.nth(31).click();
    await checkWord('breeze');
    await pick('listen');
    await page.waitForFunction(() => window.playCount > 0);
    await find('.peer-btn.next').click();
    await checkWord('monsoon');
    await page.waitForFunction(() => window.playCount > 1);
    assert.equal(await find('.ch-words [aria-current] b').textContent(), 'monsoon');
    await pick('card');
    await find('.peer-btn.prev').click();
    await checkWord('breeze');
    await find('.eye-mask').click();
    assert.ok(await page.evaluate(() => window.CijianStore.opts.hideMeaning));
    await find('.eye-mask').click();
    assert.equal(await words.count(), 0);
    await find('.eye-mask').click();
    assert.equal(await words.count(), 240);
    await find('.headword-row .fav').click();
    await pick('cloze');
    assert.equal(await find('.reading-modes [data-kind=cloze]').getAttribute('aria-pressed'), 'true');
    await find('[data-mode=cloze] .quiz-wrap').waitFor();
    await pick('quiz');
    await find('.question .quiz-opt').first().waitFor();
    const correct = await page.evaluate(() => {
      const S = window.CijianStore;
      const word = document.querySelector('.question .headword').textContent;
      const meaning = S.plainMeaning(S.words.find(w => w.word === word));
      return [...document.querySelectorAll('.quiz-opt')].findIndex(el => el.lastElementChild.textContent === meaning);
    });
    assert.ok(correct >= 0);
    await find('.question .quiz-opt').nth(correct).click();
    await find('.question .ok-mark').waitFor();
    assert.ok(await find('.quiz-foot .primary').isVisible());
    await page.keyboard.press('Enter');
    await find('.q-head progress[value="2"]').waitFor();
    await find('.sources a').nth(2).click();
    await find('.smart [data-key=fav]').click();
    await find('.list-title h2').filter({ hasText: '我的收藏' }).waitFor();
    assert.equal(await find('.list tbody tr').count(), 1);
    await pick('typing');
    await find('.list-title .primary').click();
    await find('[data-mode=typing] .study-stage').waitFor();
    assert.ok(page.url().includes('deck=fav'));
    await pick('card');
    await checkWord('breeze');
    await find('.sources a').nth(2).click();
    await find('.lookup-bar input[type=search]').fill('breeze');
    await find('.list-title .primary[href*="q=breeze"]').waitFor();
    const matches = await find('.list td.w .w-line b').allTextContents();
    assert.ok(matches.length);
    await pick('quiz');
    await find('.list-title .primary').click();
    assert.ok(matches.includes(await find('.question .headword').textContent()));
    assert.equal(await find('.q-head progress').evaluate(el => el.max), Math.min(10, matches.length));
    await pick('card');
    await checkWord('breeze');
    assert.ok(page.url().includes('q=breeze'));
    await page.reload();
    await checkWord('breeze');
    await find('.desk-foot .mine').click();
    await find('.study-overview').waitFor();
    for (const days of [30, 0, 7]) {
      const range = find('[data-days="' + days + '"]');
      await range.click();
      assert.equal(await range.getAttribute('aria-pressed'), 'true');
      assert.ok(await find('.d-summary svg').count());
    }
    await find('.desk-foot .prefs').click();
    await find('#ck-settings[open]').waitFor();
    await page.reload();
    await find('#ck-settings[open]').waitFor();
    assert.equal(await page.evaluate(() => window.CijianStore.favSet().size), 1);
    assert.deepEqual(errors, []);
    console.log('PASS desktop offline navigation, notes, audio, masks, quiz, word lists, statistics and settings');
  } finally {
    await browser.close();
  }
}

run().catch(e => { console.error(e); process.exitCode = 1; });
