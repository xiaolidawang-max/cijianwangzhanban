// Offline smoke test for chapter navigation, card geometry, playback and the shared dictionary.
'use strict';
const { chromium } = require('playwright');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({ channel: process.env.CIJIAN_BROWSER || undefined, args: ['--mute-audio'] });
  try {
    const page = await browser.newPage({ offline:true, viewport:{width:1366,height:768}, reducedMotion:'reduce' });
    const errors = [];
    page.on('pageerror', err => { console.log(err.stack); errors.push(err.message); });
    page.setDefaultTimeout(3600);
    const find = s => page.locator(s);
    const click = s => find(s).first().click();
    const mode = k => click('.reading-modes [data-kind=' + k + ']');
    const group = n => find('.pic-page[data-group="' + n + '"]').waitFor();
    await page.addInitScript(() => {
      window.clips = [];
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function (...args) {
        if (this.src.includes('.mp3')) this.addEventListener('playing', () => { if (clips.at(-1) !== this.src) clips.push(this.src); }, { once:true });
        return play.apply(this,args);
      };
    });
    await page.goto(pathToFileURL(process.argv[2] || resolve(__dirname,'../app/index.html')).href);
    await find('#headword').waitFor();
    await page.evaluate(() => {
      const S = window.CijianStore;
      S.stopAudio(); Object.assign(S.opts,{sfx:false,autoSpeak:'off'}); S.saveOpts();
      const cards = window.CijianIllustratedData.groups.flatMap(g=>g.cards);
      if (new Set(cards.map(c=>c.art)).size!==242 || new Set(cards.filter(c=>c.id).map(c=>c.id)).size!==240 ||
        cards.some(c=>c.id && S.byId.get(c.id).word.toLowerCase()!==c.w.toLowerCase())) throw Error('Dictionary mismatch');
    });
    await mode('illustrated');
    await group(1);
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
      window.clips.length = 0;
    });
    const size = () => find('.pic-card').first().evaluate(el=>[el.offsetWidth,el.offsetHeight]);
    const standard = await size();
    await click('.pic-listen');
    await page.waitForFunction(()=>document.querySelector('.pic-listen').getAttribute('aria-pressed')==='false',null,{timeout:10000});
    const clips = await page.evaluate(() => window.clips.map(url => url.match(/ielts-\d{5}/)?.[0]));
    assert.deepEqual(clips, ['ielts-00001', 'ielts-00002', 'ielts-00003']);
    assert.ok(await page.evaluate(()=>window.clips.some(s=>s.includes('pronunciation-jenny'))));
    console.log('First group audio', clips);
    assert.deepEqual(await find('.pic-front .pic-name').allTextContents(),['atmosphere','hydrosphere','lithosphere']);
    await click('.pic-art');
    await find('.pic-card.is-back').waitFor();
    assert.deepEqual(await size(),standard);
    assert.equal(await find('.pic-return').count(), 0);
    await click('.is-back .pic-usage');
    assert.equal(await find('.pic-card.is-back').count(), 0);
    await click('.pic-fav');
    assert.ok(await page.evaluate(()=>CijianStore.favSet().has('ielts-00001')));
    await click('.pic-guess');
    assert.equal(await find('.pic-front .pic-name').count(),0);
    await click('.pic-art');
    assert.equal(await find('.pic-front .pic-name').count(),1);
    await click('.pic-guess');
    await click('.pic-directory');
    await find('.pic-topic').nth(1).click();
    await find('.pic-link').nth(3).click();
    await group(12);
    assert.deepEqual(await size(),standard);
    assert.equal(await find('.pic-front .pic-sound').count(),await find('.pic-card').count());
    assert.equal(await find('.pic-example-audio').count(),await find('.pic-card').count());
    assert.equal(await find('.pic-extra').first().textContent(),'补充');
    await page.keyboard.press('ArrowLeft');
    await group(11);
    await click('.entry[data-word="ielts-00032"]');
    await group(42);
    await mode('card');
    assert.equal(await find('#headword').textContent(),'breeze');
    await mode('illustrated');
    await group(42);
    await page.reload();
    await group(42);
    await click('.pic-next');
    await group(43);
    await click('.pic-listen');
    await page.waitForFunction(()=>clips.length>0);
    await click('.pic-next');
    await group(44);
    assert.deepEqual(await size(),standard);
    await page.waitForTimeout(550);
    assert.equal(await page.evaluate(()=>CijianStore.isPlaying),false);
    await find('.ch-label').nth(4).click();
    await click('.entry');
    await find('.pic-page').waitFor();
    assert.ok(await find('.reading-modes [data-kind=illustrated]').count());
    assert.ok((await find('.pic-front .pic-name').allTextContents()).includes('education'));
    await mode('card');
    await find('#headword').waitFor();
    assert.equal(await find('#headword').textContent(),'education');
    assert.deepEqual(errors,[]);
    console.log('PASS illustrated and regular chapter navigation, real MP3, interruption, equal cards, flip, reveal, bookmarks, restore');
  } finally { await browser.close(); }
})().catch(err=>{ console.error(err);process.exitCode=1; });


