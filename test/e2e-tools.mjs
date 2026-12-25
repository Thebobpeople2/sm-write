// Countdowns, the cue checker, comparing runs and backups: run like e2e.mjs, on its own fresh database.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE || 'http://localhost:3000', OUT = process.env.OUT, errs = [], b = await chromium.launch();
const mk = async (n, o) => { const c = await b.newContext({ ...o, acceptDownloads: true }); c.setDefaultTimeout(8000); const p = await c.newPage(); p.on('pageerror', (e) => errs.push(n + ': ' + e.message)); p.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errs.push(n + ': ' + m.text())); return p; };
const shot = (p, n) => OUT && p.screenshot({ path: `${OUT}/${n}.png` }), step = (s) => console.log('ok', s), btn = (p, name) => p.getByRole('button', { name, exact: true }), link = (p, name) => p.getByRole('link', { name, exact: true });
const saved = (p) => p.waitForFunction(() => document.querySelector('.status')?.textContent === 'Saved', null, { timeout: 15000 });
const a = await mk('owner', { viewport: { width: 1366, height: 768 } }); await a.goto(BASE); await a.getByLabel('Your name').fill('Olive'); await a.getByLabel('Email').fill('o@example.com'); await a.getByLabel(/Password/).fill('correct horse'); await btn(a, 'Create admin account').click(); await btn(a, 'Open the example').click(); await a.waitForSelector('.paper canvas'); await saved(a);

// Countdown on the script, just under LxQ 1's mark.
const mark = await a.locator('.lead').filter({ hasText: /^LxQ 1$/ }).locator('[data-marker]').first().boundingBox().catch(() => null) || await a.locator('.label').filter({ hasText: /^LxQ 1$/ }).first().boundingBox();
assert.ok((await a.locator('.toolbar').first().boundingBox()).height < 60, 'the script tools fit on one row'); await btn(a, 'Countdown').click(); await a.mouse.click(mark.x + mark.width / 2, mark.y + mark.height + 12); await a.locator('.inline-words').waitFor(); await a.keyboard.press('Control+a'); await a.keyboard.type('3 Curtain'); await a.keyboard.press('Enter'); await a.keyboard.press('Escape');
await a.locator('.label').filter({ hasText: 'Curtain 0:03' }).waitFor(); await shot(a, 't1-script'); step('countdown added on the script');

// Checker: make a problem, open it, ignore it, bring it back.
const check = a.getByRole('button', { name: /^Check, / }), count = async () => Number((await check.getAttribute('aria-label')).match(/\d+/)[0]); await check.click(); const n0 = await count(); console.log('   sample show problems:', n0, await a.locator('.check-panel').innerText());
await a.locator('.layers-side .layer').filter({ hasText: 'LxQ' }).click(); const pg = await a.locator('.page').first().boundingBox(); await a.mouse.click(pg.x + pg.width * 0.5, pg.y + pg.height * 0.6); await a.keyboard.press('Escape'); await a.waitForTimeout(200);
assert.ok(await count() > n0, 'new cue without a standby is found'); await shot(a, 't2-check'); const n1 = await count(), ig = a.locator('.check-panel').getByRole('button', { name: /^Ignore: / }).first(), name = (await ig.getAttribute('aria-label')).slice(8);
await ig.click(); await a.waitForTimeout(100); assert.equal(await count(), n1 - 1); await btn(a, 'Show 1 ignored').click(); await btn(a, `Check again: ${name}`).click(); await a.waitForTimeout(100); assert.equal(await count(), n1);
await a.locator('.check-panel .open').first().click(); step('checker finds a slip, ignores it and brings it back'); await saved(a);

// Calling: the countdown starts with its GO; Back takes it off; one by hand; then it runs out.
const run = async (ms) => {
  await link(a, 'Call').click(); await btn(a, 'Start show').click(); await btn(a, 'START').click();
  for (let i = 0; !(await a.locator('.next .then').count()); i++) { assert.ok(i < 20); await a.keyboard.press('Space'); await a.waitForTimeout(40); }
  await a.waitForTimeout(ms); await a.keyboard.press('Space'); await a.locator('.counts li').getByText('Curtain').waitFor();
};
await run(100); await shot(a, 't3-call'); await a.keyboard.press('Backspace'); await a.waitForFunction(() => !document.querySelector('.counts')); await a.keyboard.press('Space');
await btn(a, 'Countdown').click(); await a.getByLabel(/^Time, such as/).fill('1:30'); await a.getByLabel(/^What for/).fill('Fog'); await btn(a, 'Start').click(); await a.locator('.counts li').filter({ hasText: /Fog1:(30|29)/ }).waitFor(); assert.equal(await a.locator('.counts li').count(), 2);
await a.locator('.counts .over').getByText(/^Time/).waitFor(); const foot = await btn(a, 'End run').boundingBox(); assert.ok(foot.y + foot.height <= 768); await shot(a, 't4-counts'); await btn(a, 'Stop the countdown Fog').click(); await a.waitForFunction(() => !/Fog/.test(document.querySelector('.counts')?.textContent || '')); step('countdowns while calling');
const end = async () => { for (let i = 0; i < 40 && await a.locator('.go-row .go').isEnabled(); i++) { await a.keyboard.press('Space'); await a.waitForTimeout(30); } await btn(a, 'End run').click(); await a.locator('dialog').getByRole('button', { name: 'End run' }).click(); await a.waitForSelector('.report table'); await a.keyboard.press('Escape'); };
await end(); await run(1500); await end();
await btn(a, 'Compare runs').click(); await a.locator('.compare .total').first().waitFor(); assert.equal(await a.locator('.compare th button').count(), 2); assert.match(await a.locator('.compare').innerText(), /1\.1/); await shot(a, 't5-compare');
const dl = a.waitForEvent('download'); await btn(a, 'Download spreadsheet').click(); assert.match(readFileSync(await (await dl).path(), 'utf8'), /Whole show/); await btn(a, 'Close').click(); step('runs compared');

// Before the show: a countdown started on the ready screen carries into the run.
await btn(a, 'Start show').click(); await btn(a, 'Countdown').click(); await a.getByRole('button', { name: /^Five/ }).click(); await a.locator('.counts').getByText('Five').waitFor(); await a.reload(); await btn(a, 'Start show').click(); await a.locator('.counts').getByText('Five').waitFor(); await btn(a, 'START').click(); await a.locator('.counts').getByText('Five').waitFor(); await end(); step('five-minute call carries into the show');

// Backups: go back, and nothing but the show itself changes.
await link(a, 'Script').click(); await a.waitForSelector('.paper canvas'); await a.locator('.label').filter({ hasText: 'Curtain' }).waitFor(); await a.waitForTimeout(500); const cues = () => a.locator('.label').count(), c0 = await cues(); await saved(a);
await link(a, 'Settings').click(); await btn(a, 'Back up now').click(); await a.getByText('Backed up.').waitFor(); await shot(a, 't6-backups');
await link(a, 'Script').click(); await a.locator('.label').filter({ hasText: 'Curtain' }).locator('text').first().click(); await a.keyboard.press('Delete'); await a.waitForFunction((n) => document.querySelectorAll('.label').length === n - 1, c0); await saved(a);
await link(a, 'Settings').click(); await a.getByRole('button', { name: /^Go back to/ }).first().click(); await btn(a, 'Go back').click(); await a.getByText(/The show is back/).waitFor(); await link(a, 'Script').click(); await a.locator('.label').filter({ hasText: 'Curtain 0:03' }).waitFor(); assert.equal(await cues(), c0);
await link(a, 'Call').click(); await a.locator('.runs li').nth(2).waitFor(); assert.equal(await a.locator('.runs li').count(), 3); step('went back to a backup, reports kept');
await link(a, 'Settings').click(); const d2 = a.waitForEvent('download'); await a.getByLabel(/^Save one to my downloads/).check(); assert.match((await d2).suggestedFilename(), /\.promptcorner$/); step('daily file saved');
await a.getByRole('button', { name: /^Open a copy from/ }).nth(1).click(); await a.waitForFunction(() => /\(\w+ \d+\)/.test(document.title)); await a.waitForSelector('.paper canvas'); await a.locator('.label').filter({ hasText: 'Curtain' }).waitFor(); step('a backup opens as a copy');

const st = await a.context().storageState(), p = await mk('phone', { ...devices['iPhone 13'], storageState: st }); await p.goto(a.url().replace(/script$/, 'call')); await btn(p, 'Compare runs').click(); await p.locator('.compare .total').first().waitFor(); await shot(p, 't7-phone-compare'); await btn(p, 'Close').click(); await btn(p, 'Start show').click(); await btn(p, 'Countdown').click(); await p.getByRole('button', { name: /^Half hour/ }).click(); await p.locator('.counts').getByText('Half hour').waitFor(); await shot(p, 't8-phone-count');
const cb = await p.locator('.counts').boundingBox(), pane = await p.locator('.caller').boundingBox(); assert.ok(cb.y >= pane.y - 1, 'the countdown stays in view'); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); step('phone');
await b.close(); assert.deepEqual(errs, []); console.log('ALL GOOD');
