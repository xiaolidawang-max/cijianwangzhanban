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
    const toggle = async (id, key = 'Enter') => {
      const summary = page.locator('#ck-' + id + ' > summary');
      const wasOpen = await summary.evaluate(el => el.parentElement.open);
      await summary.press(key);
      assert.equal(await summary.evaluate(el => el.parentElement.open), !wasOpen, id + ' keyboard toggle');
    };
    await page.locator('.ck-lead').waitFor();
    assert.equal(await page.locator('.ck-fold').count(), 6);
    assert.equal(await page.locator('.ck-fold[open], .ck-fold details').count(), 0);
    assert.equal(await page.locator('.ck-scope-pills, .ck-collections a').count(), 0);
    assert.equal(await page.locator('.ck-lead-actions').getByText('开始学习').isVisible(), true);
    await toggle('words', 'Space');
    assert.match(await text(notes), /自写 0 · 内置 14/);
    assert.equal(await page.locator(notes).isVisible(), true);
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
    await page.locator('.ck-lead').waitFor();
    assert.match(await text('.ck-cover h2'), /先复习 1 个词/);
    assert.equal(await page.locator('.ck-lead-actions a').first().getAttribute('href'), '#/study?deck=due');
    assert.match(await text('.ck-lead-actions'), /继续学习/);
    assert.match(await text('#ck-review summary'), /稍后还有 1 词到期/);
    assert.equal(await page.locator('.ck-fold[open]').count(), 0);
    assert.equal(await page.locator('.top-actions .btn:visible').count(), 1);
    await toggle('backup');
    assert.equal(await page.locator('#ck-backup[open] > summary:focus').count(), 1);
    assert.equal(await page.locator('.ck-export-cabin').isVisible(), true);
    assert.match(await text('.ck-scope-pills'), /带笔记词 \(15\)/);
    assert.equal(await page.locator('#ck-backup button:visible').filter({ hasText: /导入备份|选择备份文件/ }).count(), 1);
    await toggle('settings');
    assert.equal(await page.locator('#ck-settings[open] > summary:focus').count(), 1);
    await toggle('settings');
    await page.locator('.ck-dial').click();
    assert.equal(await text('.ck-options [aria-pressed="true"]:focus'), '20 词');
    await toggle('words');
    await toggle('stats');
    assert.equal(await page.locator('.ck-milestones .ck-ms-list').isVisible(), true);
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
    assert.match(await text('#ck-settings summary'), /每日 30 词/);
    const group = page.getByRole('group', { name: '每组词数' });
    await group.getByText('15 词').click();
    assert.match(await text('#ck-settings summary'), /15 词一组/);
    await page.getByRole('group', { name: '朗读顺序' }).getByText('中 → 英').click();
    assert.equal(await page.evaluate(() => CijianStore.opts.zh && CijianStore.opts.zhFirst), true);
    assert.equal(await page.locator('.ck-sfx-more:visible').count(), 0);
    await page.locator('.hm-cell').first().press('End');
    assert.doesNotMatch(await text('.ck-hm-detail'), /达成/);
    assert.equal(await text('.ck-collections a[href="#/study?deck=due"] b'), '1');
    await toggle('review');
    const bars = page.locator('.ck-fc-bar-group');
    await bars.first().waitFor();
    await bars.first().focus();
    await bars.nth(3).dispatchEvent('mouseenter');
    assert.match(await text('.ck-fc-foot'), /预计复习 2 词.*逾期 1 词.*稍后还有 1 词到期/);
    assert.match(await text('.ck-fc-foot a'), /去复习 1 词/);
    await bars.first().press('ArrowRight');
    assert.match(await text('.ck-fc-foot'), /2026-02-05/);
    await bars.nth(1).press('Home');
    assert.match(await text('.ck-fc-foot'), /2026-02-04/);
    await toggle('chapters');
    assert.equal(await page.locator('.ck-ch-card:visible').count(), 22);
    assert.equal(await page.locator('.ck-ch-card a[href*="mode=illustrated"]').count(), 22);
    assert.equal(await page.locator('.ck-fold[open]').count(), 6);
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await page.evaluate(dark => { document.documentElement.dataset.theme = dark ? 'dark' : 'light'; }, width === 390);
      assert.ok(await page.locator('.ck-grid').evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'layout ' + width);
    }
    await page.locator('.top-actions [aria-controls="ck-backup"]').click();
    assert.equal(await page.locator('#ck-backup[open] > summary:focus').count(), 1);
    assert.match(await text('.side-goal-copy'), /今日 20 \/ 30 词/);
    await page.evaluate(() => { location.hash = '#/study'; });
    assert.equal(await text('.sprint-today'), '今日 20 / 30');
    assert.equal(await page.evaluate(() => CijianStore.opts.sprintSize), 15);
    await page.evaluate(() => { location.hash = '#/study?w=seasonal&mode=illustrated&pic=368'; });
    const supplement = page.locator('.pic-card.is-current[data-art="368"]');
    await supplement.waitFor();
    await page.locator('.desk-foot .mine').click();
    await page.locator('.p-go[href*="pic=368"]').waitFor();
    assert.match(await text('.ck-continue'), /short-day/);
    await page.locator('.p-go').click();
    await supplement.waitFor();
    assert.deepEqual(errors, []);
    console.log('PASS  Folded summaries, shortcuts, keyboard, personal notes, backup, coverage, calendar, goals, forecast and study totals');
  } finally {
    await browser.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
