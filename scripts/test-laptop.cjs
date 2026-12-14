// Desktop browser checks for short windows, large picture groups and keyboard navigation.
'use strict';
const { chromium } = require('playwright');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const assert = require('node:assert/strict');
const url = pathToFileURL(resolve(__dirname, '../app/index.html')).href;
async function checkDesktop(browser, width, height) {
  const page = await browser.newPage({ viewport: { width, height }, offline: true, reducedMotion: 'reduce' });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const at = s => page.locator(s).first();
  const click = s => at(s).click();
  const mode = k => click('.reading-modes [data-kind=' + k + ']');
  const onScreen = async s => {
    const r = await at(s).boundingBox();
    assert.ok(r && r.x >= -1 && r.y >= -1 && r.y + r.height <= height + 1 && r.x + r.width <= width + 1,
      s + ' outside ' + width + 'x' + height + ': ' + JSON.stringify(r));
  };
  const search = async q => {
    await page.keyboard.press('Control+k');
    await at('#sp2-combobox-input').fill(q);
    await page.keyboard.press('Enter');
  };
  await page.goto(url + '#/study?w=ielts-00001');
  await at('#headword').waitFor();
  await page.evaluate(async () => {
    const S = window.CijianStore;
    S.stopAudio(); Object.assign(S.opts, { sfx: false, autoSpeak: 'off' }); S.saveOpts();
    await document.fonts.ready;
  });
  await onScreen('.peer-btn.next');
  await search('图解词卡');
  await at('.pic-page').waitFor();
  await onScreen('.pic-next');
  await click('.pic-art');
  await at('.pic-card.is-back').waitFor();
  await page.mouse.click(width * .6, height - 4);
  assert.equal(await page.locator('.pic-card.is-back').count(), 0);
  await click('.pic-progress');
  assert.ok(await at('.pic-search input').evaluate(n => n === document.activeElement));
  await page.keyboard.type('axis');
  await page.keyboard.press('ArrowDown');
  assert.ok(await at('.pic-link').evaluate(n => n === document.activeElement));
  await page.keyboard.press('Enter');
  await at('.pic-page[data-group="10"]').waitFor();
  await onScreen('.pic-row-jump');
  await click('.pic-row-jump');
  await onScreen('.pic-card.is-current');
  assert.equal(await at('.pic-card.is-current').getAttribute('aria-label'), 'hemisphere');
  await page.keyboard.press('ArrowUp');
  assert.equal(await at('.pic-card.is-current').getAttribute('aria-label'), 'axis');
  await at('.pic-card').hover();
  await page.mouse.wheel(0, 600);
  await at('.pic-card.is-current[aria-label=hemisphere]').waitFor();
  await mode('card');
  assert.equal(await at('#headword').textContent(), 'hemisphere');
  await mode('illustrated');
  await search('latitude');
  await at('.pic-card.is-current[aria-label=latitude]').waitFor();
  await onScreen('.pic-card.is-current');
  await click('.desk-foot .mine');
  await at('.study-overview').waitFor();
  await click('.sources a');
  await at('.pic-card.is-current[aria-label=latitude]').waitFor();
  await onScreen('.pic-card.is-current');
  await onScreen('.pic-next');
  await page.goto(url + '#/study?w=ielts-00001&mode=typing');
  await click('.typing-slots');
  await page.keyboard.type('at');
  await click('.typing-examples');
  await onScreen('.typing-return');
  assert.ok(await at('.copy-main').evaluate(n => {
    const lines = [...n.children].filter(c => c.offsetHeight).map(c => c.getBoundingClientRect());
    return lines.every((r, i) => !i || r.top >= lines[i - 1].bottom - 1);
  }), 'Typing content must not overlap');
  await click('.typing-return');
  await page.keyboard.type('m');
  assert.deepEqual(await page.locator('.typing-slots .ch.done').allTextContents(), ['a', 't', 'm']);
  await onScreen('.typing-slots');
  await onScreen('.peer-btn.next');
  await mode('quiz');
  const wrong = await page.evaluate(() => {
    const S = window.CijianStore;
    const word = document.querySelector('.question .headword').textContent;
    const meanings = S.words.filter(w => w.word === word).map(w => S.plainMeaning(w));
    return [...document.querySelectorAll('.quiz-opt')].findIndex(o => !meanings.includes(o.lastElementChild.textContent));
  });
  assert.ok(wrong >= 0);
  await page.locator('.quiz-opt').nth(wrong).click();
  await onScreen('.question .contrast-card');
  await onScreen('.quiz-foot .primary');
  assert.equal(await page.locator('.question .primary:visible').count(), 1);
  const left = await at('.question .quiz-opts').boundingBox();
  const right = await at('.question .contrast-card').boundingBox();
  assert.ok(right.x > left.x + left.width);
  await click('.quiz-foot .primary');
  await at('.q-head progress[value="2"]').waitFor();
  assert.deepEqual(errors, []);
  await page.close();
  console.log('PASS ' + width + 'x' + height + ' reading, picture search, two rows, restore, spelling, quiz corrections');
}
(async () => {
  const browser = await chromium.launch({ channel: process.env.CIJIAN_BROWSER || undefined });
  try {
    for (const [w, h] of [[1024, 600], [1366, 768], [1536, 864]]) await checkDesktop(browser, w, h);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
