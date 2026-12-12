// Offline Playwright regression. Set CIJIAN_BROWSER=msedge to use installed Edge.
'use strict';
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

async function run() {
  const browser = await chromium.launch({ channel: process.env.CIJIAN_BROWSER || undefined });
  try {
    const context = await browser.newContext({ offline: true, reducedMotion: 'reduce', viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(6000);
    const press = key => page.keyboard.press(key);
    const word = page.locator('#theater .th-word');
    const count = () => page.evaluate(() => window.CijianStore.todayCount());
    const stopped = () => page.waitForFunction(() => !window.CijianStore.isPlaying &&
      document.querySelector('#theater .th-play')?.textContent.includes('开始连播'));
    const closed = () => page.waitForFunction(() => !document.querySelector('#theater').open &&
      !window.CijianStore.isPlaying && !navigator.mediaSession?.metadata);
    await page.goto(pathToFileURL(resolve(__dirname, '../index.html')).href);
    await page.locator('#headword').waitFor();
    await page.evaluate(() => {
      const store = window.CijianStore;
      store.stopAudio();
      Object.assign(store.opts, { autoSpeak: 'off', zh: false, sfx: false, repeats: 1, gap: 0.2 });
      store.saveOpts();
      // Drive native media callbacks deterministically without an audio device.
      window.mediaEvents = [];
      HTMLMediaElement.prototype.play = function () {
        const event = window.mediaEvents.shift();
        if (event) queueMicrotask(() => this.dispatchEvent(new Event(event)));
        return Promise.resolve();
      };
    });
    await press('f');
    await word.waitFor();
    const before = await count();
    await page.evaluate(() => window.mediaEvents.push('pause'));
    await press('Space');
    await stopped();
    assert.equal(await page.evaluate(() => window.CijianStore.lastAudioError), 'PAUSED');
    assert.equal(await count(), before, 'OS pause must not earn a learning credit');
    assert.equal(await word.innerText(), 'atmosphere');
    await page.locator('#theater .th-fav').focus();
    await press('Space');
    assert.equal(await page.locator('#theater .th-fav').getAttribute('aria-pressed'), 'true');
    await stopped();
    await page.locator('#theater').getByRole('button', { name: '遮英文' }).click();
    assert.doesNotMatch(await page.evaluate(() => navigator.mediaSession?.metadata?.title || ''), /atmosphere/);
    await page.evaluate(() => window.mediaEvents.push('ended', 'pause'));
    await page.locator('#theater .th-play').click();
    await page.waitForFunction(() => document.querySelector('.th-word')?.textContent === 'hydrosphere');
    await stopped();
    assert.equal(await count(), before + 1, 'Only one full pronunciation completed');
    await press('f');
    await closed();

    await page.evaluate(() => {
      const store = window.CijianStore;
      store.rateWord(store.words[0].id, 'again');
      location.hash = '#/study?deck=hard';
    });
    await page.waitForFunction(() => document.querySelector('.side-nav [data-route="hard"]')?.getAttribute('aria-current') === 'page');
    await press('f');
    await press('3');
    assert.equal(await page.locator('.th-pos').innerText(), '0 / 0');
    await press('Control+z');
    assert.equal(await page.locator('.th-pos').innerText(), '1 / 1');
    assert.equal(await word.innerText(), 'atmosphere');
    await press('Space');
    await page.waitForFunction(() => window.CijianStore.isPlaying);
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
    await stopped();
    await press('Escape');
    await closed();
    assert.deepEqual(errors, []);
    console.log('PASS  Theater pause, activity, keyboard, masking, media cleanup, review undo and pagehide');
  } finally {
    await browser.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
