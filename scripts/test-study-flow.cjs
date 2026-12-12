// Optional browser integration tests. Run with Playwright and a Chromium browser.
'use strict';
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

async function run() {
  const browser = await chromium.launch({ channel: process.env.CIJIAN_BROWSER || undefined });
  const errors = [];
  try {
    const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: 1280, height: 720 } });
    page.setDefaultTimeout(8000);
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(pathToFileURL(resolve(__dirname, '../index.html')).href);
    const head = page.locator('#headword');
    const press = key => page.keyboard.press(key);
    const snapshot = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('cijian.sprint.v1')));
    const checkTarget = async word => {
      await page.waitForFunction(word => document.getElementById('headword')?.textContent === word, word);
    };
    await checkTarget('atmosphere');
    await page.evaluate(() => {
      Object.assign(window.CijianStore.opts, { sfx: false, autoSpeak: 'off' });
      window.CijianStore.saveOpts();
    });
    const rail = page.locator('.word-rail');
    assert.equal(await rail.isVisible(), false);
    await press(']');
    await rail.waitFor();
    const prefs = () => page.evaluate(() => {
      const { sidebar, rail } = window.CijianStore.opts;
      return { sidebar, rail };
    });
    const beforeFocus = await prefs();
    await press('z');
    assert.ok(await page.locator('.reading-focus.side-collapsed').count());
    assert.equal(await rail.isVisible(), false);
    await press('[');
    await press(']');
    await press('Escape');
    assert.deepEqual(await prefs(), beforeFocus);
    assert.equal(await rail.isVisible(), true);
    assert.equal(await page.locator('.sidebar').isVisible(), true);
    await press(']');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('.focus-btn').click();
    assert.equal(await page.locator('.mobile-tabbar').isVisible(), false);
    await page.locator('.focus-btn').click();
    assert.ok(await page.locator('.mobile-tabbar').isVisible());
    await page.locator('.rail-toggle').click();
    await page.waitForFunction(() => document.activeElement.matches('.rail-drawer-close'));
    const beforeDrawer = await snapshot();
    await press('3');
    await press('ArrowRight');
    assert.deepEqual(await snapshot(), beforeDrawer);
    await press('Escape');
    await page.waitForFunction(() => document.activeElement.matches('.rail-toggle'));
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.locator('.plate-col .foot-left').waitFor();
    console.log('PASS  Reading focus preserves pane settings, drawer isolates shortcuts and returns focus');

    const choose = label => page.locator('.reference-tabs').getByText(label, { exact: true }).click();
    await choose('例句');
    assert.ok(await page.locator('.reference-panel .example').count());
    await choose('关联词');
    assert.ok(await page.locator('.reference-panel .rel-chip').count());
    await choose('搭配');
    await press('1');
    await press('3');
    const previous = await snapshot();
    await press('3');
    await checkTarget('oxygen');
    const expected = await snapshot();
    assert.equal(expected.snap.cleared.length, 2);
    assert.ok(expected.snap.queue.some(q => q.isRetry));
    await press('Control+z');
    await checkTarget('lithosphere');
    assert.deepEqual(await snapshot(), previous);
    assert.ok(page.url().endsWith('w=' + previous.wordId));
    await press('3');
    await page.reload();
    await checkTarget('oxygen');
    assert.deepEqual(await snapshot(), expected);
    await page.locator('.plan-trigger').click();
    await page.locator('[name="goal"][value="50"]').check();
    await page.locator('.study-plan [type="submit"]').click();
    assert.match(await page.locator('.sprint-today').textContent(), /\/ 50$/);
    assert.deepEqual(await snapshot(), expected);
    console.log('PASS  References, undo, refresh and changing only the daily goal');
    await press('h');
    await press('h');
    assert.ok(page.url().includes('&i=3'));
    await page.reload();
    await checkTarget('oxygen');
    assert.deepEqual(await snapshot(), expected);
    await page.evaluate(() => { location.hash = location.hash.replace('&i=3', '&i=8'); });
    await checkTarget('crust');
    assert.equal((await snapshot()).snap.cleared.length, 0);
    await press('h');
    await page.locator('.plan-trigger').click();
    await page.locator('[name="size"][value="15"]').check();
    await page.locator('.study-plan [type="submit"]').click();
    for (let i = 0; i < 15; i++) await press('3');
    await page.locator('.sprint-summary').waitFor();
    const completed = await snapshot();
    assert.equal(completed.snap.cleared.length, 15);
    await page.reload();
    await page.locator('.sprint-summary').waitFor();
    assert.deepEqual(await snapshot(), completed);
    await page.getByRole('button', { name: /继续下一组/ }).click();
    await head.waitFor();
    assert.equal((await snapshot()).snap.batchNumber, 2);
    console.log('PASS  Masked URL, explicit target, saved summary and next batch');
    await press('t');
    await page.waitForFunction(() => document.activeElement?.matches('.typing-input'));
    await press('F2');
    assert.match(await page.locator('.typing-box').innerText(), /隐藏提示/);
    await press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.matches('.typing-input')), false);
    await press('Shift+Tab');
    await page.getByRole('button', { name: '盲打听写', exact: true }).click();
    await page.waitForFunction(() => document.activeElement?.matches('.exam-input'));
    await press('Shift+Tab');
    assert.equal(await page.evaluate(() => document.activeElement.matches('.exam-input')), false);
    await page.locator('.exam-input').fill('draft');
    await page.getByRole('button', { name: '拼写听写', exact: true }).click();
    await page.getByRole('button', { name: '盲打听写', exact: true }).click();
    assert.equal(await page.locator('.exam-input').inputValue(), 'draft');
    console.log('PASS  Keyboard navigation and preserved draft in guided and exam typing');
    await page.getByRole('button', { name: '词卡精读', exact: true }).click();
    await head.waitFor();
    for (const width of [320, 390, 768, 769, 960, 961, 1024, 1201, 1366, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.equal(overflow, 0, 'Page overflow at ' + width);
    }
    console.log('PASS  Layout at 320–1440px');
    await press('s');
    await page.locator('#nav-fav-link').click();
    await page.waitForSelector('.card .fav[aria-pressed="true"]');
    await press('s');
    await page.locator('.empty-card').waitFor();
    assert.equal(await page.locator('#nav-fav').textContent(), '');
    await page.locator('.sch-item').first().click();
    await checkTarget('atmosphere');
    assert.equal(await page.locator('.side-nav [aria-current="page"]').getAttribute('data-route'), 'study');
    for (const width of [320, 390, 769, 961, 1366]) {
      await page.setViewportSize({ width, height: 800 });
      await page.waitForSelector(width > 960 ? '.plate-col .foot-left' : '.card-footer .foot-left');
      // The image, favorite, and audio controls move at a media-query boundary.
      await page.waitForFunction(expectedWidth => {
        const el = document.getElementById('headword');
        return innerWidth === expectedWidth && el?.clientHeight > 0 &&
          el.clientHeight <= Math.ceil(parseFloat(getComputedStyle(el).lineHeight)) + 1;
      }, width);
    }
    console.log('PASS  Favorite removal, chapter switch, headword sizing');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
