// Run with Playwright. Set CIJIAN_BROWSER=msedge to use an installed Edge.
'use strict';
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

async function run() {
  const browser = await chromium.launch({ channel: process.env.CIJIAN_BROWSER || undefined });
  try {
    const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: 1280, height: 820 } });
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    page.setDefaultTimeout(7000);
    const press = key => page.keyboard.press(key);
    const input = page.locator('#sp2-combobox-input');
    const active = page.locator('#spotlight [aria-selected=true] b');
    const open = async query => {
      // Let the previous navigation finish mounting and restoring focus.
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await press('Control+k');
      await input.fill(query);
    };
    const checkWord = word => page.waitForFunction(word => document.querySelector('#headword')?.textContent === word, word);
    await page.goto(pathToFileURL(resolve(__dirname, '../index.html')).href);
    await checkWord('atmosphere');
    await page.evaluate(() => {
      Object.assign(window.CijianStore.opts, { sfx: false, autoSpeak: 'off' });
      window.CijianStore.saveOpts();
    });

    // Intentionally no delay between filling the query and acting on it.
    await open('oxygen');
    await press('Enter');
    await checkWord('oxygen');
    await open('jeopardize');
    await press('Control+s');
    await input.fill('@fav');
    await active.filter({ hasText: 'jeopardise' }).waitFor();
    await press('Control+s');
    await page.locator('#spotlight .sp2-empty').waitFor();
    await press('Enter');
    assert.ok(await input.isVisible());
    console.log('PASS  Immediate Enter and favorite shortcuts use the latest query');

    await input.fill('oxygen');
    await active.filter({ hasText: 'oxygen' }).waitFor();
    await page.locator('#spotlight .sp-item').nth(2).hover();
    await input.fill('food');
    await page.locator('#spotlight .sp-item').first().filter({ hasText: 'food' }).waitFor();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await active.textContent(), 'food');
    await press('ArrowDown');
    assert.notEqual(await active.textContent(), 'food');
    await press('ArrowUp');
    assert.equal(await active.textContent(), 'food');
    await input.fill('#2');
    await active.filter({ hasText: '植物研究' }).waitFor();
    assert.equal(await page.locator('#spotlight [role=option]').count(), 1);
    await input.dispatchEvent('compositionstart');
    await input.fill('氧气');
    await press('Enter');
    assert.ok(await input.isVisible());
    await input.dispatchEvent('compositionend');
    await active.filter({ hasText: 'oxygen' }).waitFor();
    await press('Escape');
    console.log('PASS  Exact words, chapter numbers, stationary mouse, arrows and IME confirmation');

    await open('＃６１５');
    await active.filter({ hasText: 'education' }).waitFor();
    await press('Shift+Enter');
    await page.locator('#d-word').filter({ hasText: 'education' }).waitFor();
    await page.locator('#detail .d-close').click();
    await input.waitFor();
    assert.equal(await input.inputValue(), '＃６１５');
    await input.fill('第十二章');
    await active.filter({ hasText: '饮食健康' }).waitFor();
    await input.fill('114附');
    await active.filter({ hasText: 'tropics' }).waitFor();
    await input.fill('114');
    await active.filter({ hasText: /^tropic$/ }).waitFor();
    await press('Enter');
    await page.locator('.is-current .pic-front .pic-name').filter({ hasText: /^tropic$/ }).waitFor();
    await open('color');
    await active.filter({ hasText: 'colour' }).waitFor();
    await press('Enter');
    await page.locator('.is-current .pic-front .pic-name').filter({ hasText: 'colour' }).waitFor();
    await page.evaluate(() => { location.hash = '#/study?w=oxygen&mode=card'; });
    await checkWord('oxygen');
    console.log('PASS  Printed numbers, chapter names, retained search preview and picture mode');

    await open('jeopardize');
    await active.filter({ hasText: 'jeopardise' }).click();
    await checkWord('jeopardise');
    await open('>typing');
    await press('Enter');
    await page.waitForURL(/mode=typing/);
    assert.equal(await page.evaluate(() => {
      const s = window.CijianStore;
      return s.byId.get(s.ls.get(s.POS_KEY).id).word;
    }), 'jeopardise');
    await open('>lookup');
    await press('Enter');
    await page.waitForURL(/#\/lookup/);
    await page.locator('.lookup-bar input').waitFor();
    await open('oxygen');
    await press('Enter');
    await page.locator('#d-word').waitFor();
    assert.equal(await page.textContent('#d-word'), 'oxygen');
    assert.match(page.url(), /#\/lookup/);
    await press('Escape');
    await page.locator('#detail').waitFor({ state: 'hidden' });
    await open('food');
    await press('Shift+Enter');
    await checkWord('food');
    await open('>print');
    await press('Enter');
    await page.waitForURL(/vocabulary\.html\?chapter=ch12/);
    assert.deepEqual(errors, []);
    console.log('PASS  Alternate spelling, study position, lookup detail, Shift+Enter and print command');
  } finally {
    await browser.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
