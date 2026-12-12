// Optional Playwright regression test. Set CIJIAN_BROWSER=msedge to use Edge.
'use strict';
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

async function run() {
  const browser = await chromium.launch({ channel: process.env.CIJIAN_BROWSER || undefined });
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', timezoneId: 'Asia/Shanghai'
    });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(8000);
    await page.clock.setFixedTime(new Date('2026-02-04T05:00:00+08:00'));
    await page.goto(pathToFileURL(resolve(__dirname, '../app/index.html')).href + '#/mine');
    const text = selector => page.locator(selector).textContent();
    const notes = '.ck-collections a[href="#/lookup?scope=note"]';
    assert.match(await text(notes), /自写 0 · 内置 14/);
    assert.equal(await text('.ck-dial b'), '0');
    await page.evaluate(async () => {
      const S = window.CijianStore, now = Date.now(), day = 86400000;
      const [a, b] = S.words;
      await S.saveNote(a, S.noteOf(a));
      await S.saveNote(b, '一条自写笔记');
      S.ls.set('cijian.lastBackupAt.v1', new Date().toISOString());
      await S.applyBackupData({
        opts: { dailyGoal: 20, autoSpeak: 'off', sfx: false },
        activity: { [S.todayKey(0)]: 20, [S.todayKey(1)]: 21 },
        mastery: { [a.id]: 'good', [b.id]: 'good' },
        srs: {
          [a.id]: { stage: 2, reviewedAt: now - 4 * day, dueAt: now - day },
          [b.id]: { stage: 2, reviewedAt: now - 3 * day, dueAt: now + 3600000 }
        },
        seen: Object.fromEntries(S.chapters.map(c => [
          c.id, S.byChapter.get(c.id).filter(w => w !== S.words.at(-1)).map(w => w.id)
        ]))
      });
    });
    await page.reload();
    assert.match(await text(notes), /自写 2 · 内置 13/);
    assert.equal(await text(notes + ' b'), '15');
    assert.match(await text('.ck-backup-status'), /2026-02-04/);
    assert.match(await text('.ck-cov-head'), />99\.9%/);
    assert.equal(await text('.ck-memory .ck-calendar-intro b'), '2');
    const goals = page.locator('.ck-options .setting').first();
    assert.equal(await goals.locator('[aria-pressed=true]').textContent(), '20 词');
    assert.match(await text('.ck-hm-detail'), /已达成今日目标/);
    await page.locator('.hm-cell').last().press('ArrowUp');
    assert.match(await text('.ck-hm-detail'), /2026-02-03.*已学 21 词/);
    assert.doesNotMatch(await text('.ck-hm-detail'), /达成/);
    await goals.getByRole('button', { name: '30 词', exact: true }).click();
    assert.match(await text('.ck-dial'), /目标 30 词/);
    await page.locator('.hm-cell').first().press('End');
    assert.doesNotMatch(await text('.ck-hm-detail'), /达成/);
    assert.equal(await text('.ck-collections a[href="#/study?deck=due"] b'), '1');
    const bars = page.locator('.ck-fc-bar-group');
    await bars.first().focus();
    await bars.nth(3).dispatchEvent('mouseenter');
    assert.match(await text('.ck-fc-foot'), /预计复习 2 词.*逾期 1 词.*稍后还有 1 词到期/);
    assert.match(await text('.ck-fc-foot a'), /去复习 1 词/);
    await bars.first().press('ArrowRight');
    assert.match(await text('.ck-fc-foot'), /2026-02-05/);
    await bars.nth(1).press('Home');
    assert.match(await text('.ck-fc-foot'), /2026-02-04/);
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      assert.ok(await page.locator('.ck-grid').evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'layout ' + width);
    }
    assert.match(await text('.side-goal-copy'), /今日 20 \/ 30 词/);
    await page.evaluate(() => { location.hash = '#/study'; });
    assert.equal(await text('.sprint-today'), '今日 20 / 30');
    assert.deepEqual(errors, []);
    console.log('PASS  Personal notes, local backup date, coverage, calendar, goals, due forecast and study totals');
  } finally {
    await browser.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
