// Isolated study sessions. No microphone, audio device or network connection required.
'use strict';
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const url = pathToFileURL(resolve(__dirname, '../app/index.html')).href;

async function run() {
  const browser = await chromium.launch({ channel: process.env.CIJIAN_BROWSER || undefined });
  const errors = [];
  const newTab = async context => {
    const page = await context.newPage();
    page.on('pageerror', err => errors.push(err.message));
    page.setDefaultTimeout(8000);
    await page.goto(url);
    await page.locator('#headword').waitFor();
    await page.evaluate(() => {
      const s = window.CijianStore;
      Object.assign(s.opts, { sfx: false, autoSpeak: 'off', repeats: 1, gap: 0.2, zh: false });
      s.saveOpts();
    });
    return page;
  };
  const session = async test => {
    const context = await browser.newContext({ offline: true, reducedMotion: 'reduce' });
    try {
      const page = await newTab(context);
      await test({
        page, context, press: key => page.keyboard.press(key),
        snapshot: () => page.evaluate(() => JSON.parse(sessionStorage.getItem('cijian.sprint.v1'))),
        today: () => page.evaluate(() => window.CijianStore.todayCount()),
        word: text => page.waitForFunction(text => document.querySelector('#headword')?.textContent === text, text)
      });
    } finally {
      await context.close();
    }
  };

  try {
    await session(async ({ page, press, snapshot, word }) => {
      assert.equal(await page.locator('.note-card .label').textContent(), '内置笔记');
      await press('4');
      await press('ArrowLeft');
      assert.match(await page.locator('.rate-shortcut').textContent(), /熟词/);
      assert.equal(await page.locator('.card .srs-group, .card .srs-chip, .card .foot-right').count(), 0);
      assert.equal(await page.locator('.card-footer').isVisible(), false);
      await page.locator('.rate-shortcut').click();
      assert.equal(await page.locator('.rating-picker [data-r="easy"]').getAttribute('aria-pressed'), 'true');
      await press('Escape');
      await press('Control+z');
      const first = await snapshot();
      await press('3');
      await word('hydrosphere');
      await page.evaluate(() => { location.hash = '#/lookup'; });
      await page.locator('.lookup-bar input').waitFor();
      await press('Control+z');
      assert.deepEqual(await snapshot(), first);
      await page.evaluate(() => { location.hash = '#/study'; });
      await word('atmosphere');
      await press('3');
      await press('ArrowLeft');
      const graded = await snapshot();
      await page.locator('.rate-shortcut').click();
      await page.locator('.rating-clear').click();
      assert.deepEqual((await snapshot()).snap.cleared, []);
      await press('Control+z');
      assert.deepEqual(await snapshot(), graded);
      await press('Control+z');
      assert.deepEqual(await snapshot(), first);
      await press('1');
      await press('ArrowLeft');
      const pending = await snapshot();
      assert.ok(pending.snap.queue.some(q => q.isRetry));
      await page.locator('.rate-shortcut').click();
      await page.locator('.rating-clear').click();
      assert.ok(!(await snapshot()).snap.queue.some(q => q.isRetry));
      await press('Control+z');
      await page.reload();
      await word('atmosphere');
      assert.deepEqual(await snapshot(), pending);
      console.log('PASS  Undo across pages, clear a completed or retry card, undo clear, reload');
    });

    await session(async ({ page, context, press }) => {
      const other = await newTab(context);
      const grade = (tab, i, value) => tab.evaluate(([i, value]) => {
        const s = window.CijianStore;
        s.rateWord(s.words[i].id, value);
      }, [i, value]);
      const awaitRating = (tab, i, value) => tab.waitForFunction(([i, value]) => {
        const s = window.CijianStore;
        return s.masteryMap()[s.words[i].id] === value;
      }, [i, value]);
      await press('3');
      await awaitRating(other, 0, 'good');
      await grade(other, 0, 'again');
      await awaitRating(page, 0, 'again');
      const state = () => page.evaluate(() => {
        const s = window.CijianStore;
        const id = s.words[0].id;
        return [s.masteryMap()[id], s.srsMap()[id], s.todayCount()];
      });
      const incoming = await state();
      await press('Control+z');
      assert.deepEqual(await state(), incoming);
      await grade(page, 1, 'good');
      await grade(other, 2, 'easy');
      await awaitRating(page, 2, 'good');
      await press('Control+z');
      assert.equal(await page.evaluate(() => {
        const s = window.CijianStore;
        return s.masteryMap()[s.words[1].id] || s.srsMap()[s.words[1].id];
      }), undefined);
      await awaitRating(page, 2, 'good');
      await awaitRating(page, 0, 'again');
      assert.ok(await page.evaluate(() => {
        const s = window.CijianStore;
        return s.srsMap()[s.words[2].id]?.dueAt > 0;
      }));
      console.log('PASS  A stale undo preserves a newer grade, unrelated edits remain undoable');
    });

    await session(async ({ page, press, today, word }) => {
      const auto = page.locator('button.auto');
      const stopped = () => page.waitForFunction(() => !window.CijianStore.isPlaying &&
        document.querySelector('button.auto')?.getAttribute('aria-pressed') === 'false');
      await page.evaluate(() => {
        window.eventsToPlay = [];
        HTMLMediaElement.prototype.play = function () {
          const event = window.eventsToPlay.shift();
          if (event) queueMicrotask(() => this.dispatchEvent(new Event(event)));
          return Promise.resolve();
        };
      });
      for (const [zh, zhFirst, events] of [
        [false, false, ['pause']], [true, false, ['ended', 'pause']], [true, true, ['pause']]
      ]) {
        await page.evaluate(({ zh, zhFirst, events }) => {
          Object.assign(window.CijianStore.opts, { zh, zhFirst });
          window.eventsToPlay = events;
        }, { zh, zhFirst, events });
        await auto.click();
        await stopped();
        assert.equal(await page.evaluate(() => window.CijianStore.lastAudioError), 'PAUSED');
        assert.equal(await today(), 0);
        await word('atmosphere');
      }
      await page.evaluate(() => { window.CijianStore.opts.zh = false; });
      await auto.click();
      await page.waitForFunction(() => window.CijianStore.isPlaying);
      await press('f');
      await page.locator('#theater .th-word').waitFor();
      assert.equal(await auto.getAttribute('aria-pressed'), 'false');
      await press('Escape');
      await stopped();
      await word('atmosphere');
      assert.equal(await today(), 0);
      await page.evaluate(() => window.eventsToPlay.push('ended'));
      await page.locator('button.play').click();
      await page.waitForFunction(() => window.CijianStore.todayCount() === 1);
      assert.match(await page.locator('.sprint-today').textContent(), /今日 1 \//);
      await page.evaluate(() => window.eventsToPlay.push('ended', 'pause'));
      await auto.click();
      await word('hydrosphere');
      await stopped();
      assert.equal(await today(), 1);
      console.log('PASS  Paused English or bilingual audio, theater handoff and counting once');

      // A word can be heard without grading it. A pause stays on the same word.
      await page.evaluate(() => window.eventsToPlay.push('pause'));
      await page.locator('.reading-modes [data-kind=listen]').click();
      await stopped();
      assert.equal(await page.locator('.sprint-bar progress').getAttribute('value'), '2');
      assert.equal(await page.locator('a.entry[aria-current] b').textContent(), 'hydrosphere');
      await auto.click();
      assert.match(await auto.textContent(), /暂停连播/);
      assert.match(await page.locator('button.play').textContent(), /重听/);
      await auto.click();
      await stopped();
      assert.match(await auto.textContent(), /继续连播/);
      await word('hydrosphere');
      await auto.click();
      await page.locator('.sound-settings').click();
      await stopped();
      const sample = page.locator('.test-sound');
      await page.evaluate(() => window.eventsToPlay.push('ended'));
      await sample.click();
      await stopped();
      assert.equal(await today(), 1);
      await page.locator('.resume-sound').click();
      await page.waitForFunction(() => window.CijianStore.isPlaying);
      await auto.click();
      await stopped();
      await page.locator('.reading-modes [data-kind=card]').click();
      assert.equal(await page.locator('.sprint-bar progress').getAttribute('value'), '0');
      console.log('PASS  Listening position, pause, settings preview and ungraded progress');
    });
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
