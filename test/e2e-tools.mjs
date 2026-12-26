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
await a.locator('.countdown').filter({ hasText: 'WAIT 3 SECONDS, Curtain' }).waitFor(); assert.equal(await a.locator('.countdown path, .countdown .grip').count(), 0, 'just text'); const cd = () => a.locator('.countdown text').first().boundingBox(), c1 = await cd(); await a.mouse.move(c1.x + 10, c1.y + 8); await a.mouse.down(); await a.mouse.move(c1.x - 30, c1.y + 20, { steps: 4 }); await a.mouse.up(); const c2 = await cd(); assert.ok(Math.abs(c2.x - c1.x + 40) < 3 && Math.abs(c2.y - c1.y - 12) < 3, JSON.stringify([c1, c2])); await shot(a, 't1-script'); step('countdown is plain text on the script, and drags');

// Checker: make a problem, open it, ignore it, bring it back.
const check = a.getByRole('button', { name: /^Check, / }), count = async () => Number((await check.getAttribute('aria-label')).match(/\d+/)[0]); await check.click(); const n0 = await count(); console.log('   sample show problems:', n0, await a.locator('.check-panel').innerText());
await a.locator('.layers-side .layer').filter({ hasText: 'LxQ' }).click(); const pg = await a.locator('.page').first().boundingBox(); await a.mouse.click(pg.x + pg.width * 0.5, pg.y + pg.height * 0.6); await a.keyboard.press('Escape'); await a.waitForTimeout(200);
assert.ok(await count() > n0, 'new cue without a standby is found'); await shot(a, 't2-check'); const n1 = await count(), ig = a.locator('.check-panel').getByRole('button', { name: /^Ignore: / }).first(), name = (await ig.getAttribute('aria-label')).slice(8);
await ig.click(); await a.waitForTimeout(100); assert.equal(await count(), n1 - 1); await btn(a, 'Show 1 ignored').click(); await btn(a, `Check again: ${name}`).click(); await a.waitForTimeout(100); assert.equal(await count(), n1);
await a.locator('.check-panel .open').first().click(); step('checker finds a slip, ignores it and brings it back'); await saved(a);

// Calling: the countdown starts with its GO; Back takes it off; one by hand; then it runs out.
const run = async (ms) => {
  await link(a, 'Call').click(); await btn(a, 'Start show').click(); await btn(a, 'START').click(); await btn(a, 'NEXT').click(); assert.equal(await a.locator('.go.standby').evaluate((e) => getComputedStyle(e).backgroundColor), 'rgb(31, 138, 87)');
  for (let i = 0; !(await a.locator('.next .then').count()); i++) { assert.ok(i < 20); await a.keyboard.press('Space'); await a.waitForTimeout(40); }
  await a.waitForTimeout(ms); await a.keyboard.press('Space'); await a.locator('.counts li').getByText('Curtain').waitFor();
};
await run(100); assert.equal(await a.locator('.go-row .go').evaluate((e) => getComputedStyle(e).backgroundColor), 'rgb(31, 138, 87)'); await shot(a, 't3-call'); await a.keyboard.press('Backspace'); await a.waitForFunction(() => !document.querySelector('.counts')); await a.keyboard.press('Space');
assert.equal(await btn(a, 'Countdown').count(), 0); assert.equal(await a.locator('.counts li').count(), 1); await a.locator('.counts .over').getByText(/^Time/).waitFor(); const foot = await btn(a, 'End run').boundingBox(); assert.ok(foot.y + foot.height <= 768); await shot(a, 't4-counts'); await btn(a, 'Stop the countdown Curtain').click(); await a.waitForFunction(() => !document.querySelector('.counts')); step('countdowns while calling');
const end = async () => { for (let i = 0; i < 40 && !(await a.locator('.report table').count()); i++) { await a.keyboard.press('Space'); await a.waitForTimeout(60); } await a.getByText('That was the last call, so the run ended.').waitFor(); await a.locator('.report').getByText('Show ended').waitFor(); };
await end(); await shot(a, 't4b-ended'); await btn(a, 'Keep going').click(); await a.locator('.what').getByText('End of the show').waitFor(); await a.waitForTimeout(700); assert.equal(await a.locator('.report').count(), 0); await a.keyboard.press('Backspace'); await a.locator('.what').getByText('LxQ 6').waitFor(); await a.keyboard.press('Space'); await a.locator('.report table').first().waitFor(); assert.equal(await a.locator('.report').getByText('Show ended').count(), 1); await a.keyboard.press('Escape'); await a.waitForFunction(() => !document.querySelector('.call')); step('the last call ends the run, and Keep going picks it up again');
await run(1500); await end(); await a.keyboard.press('Escape');
await btn(a, 'Compare runs').click(); await a.locator('.compare .total').first().waitFor(); assert.equal(await a.locator('.compare th button').count(), 2); assert.match(await a.locator('.compare').innerText(), /1\.1/); await shot(a, 't5-compare');
const dl = a.waitForEvent('download'); await btn(a, 'Download spreadsheet').click(); assert.match(readFileSync(await (await dl).path(), 'utf8'), /Whole show/); await btn(a, 'Close').click(); step('runs compared');

// Backups: go back, and nothing but the show itself changes.
await link(a, 'Script').click(); await a.waitForSelector('.paper canvas'); await a.locator('.label').filter({ hasText: 'Curtain' }).waitFor(); await a.waitForTimeout(500); const cues = () => a.locator('.label').count(), c0 = await cues(); await saved(a);
await link(a, 'Settings').click(); await btn(a, 'Back up now').click(); await a.getByText('Backed up.').waitFor(); await shot(a, 't6-backups');
await link(a, 'Script').click(); await a.locator('.label').filter({ hasText: 'Curtain' }).locator('text').first().click(); await a.keyboard.press('Delete'); await a.waitForFunction((n) => document.querySelectorAll('.label').length === n - 1, c0); await saved(a);
await link(a, 'Settings').click(); await a.getByRole('button', { name: /^Go back to/ }).first().click(); await btn(a, 'Go back').click(); await a.getByText(/The show is back/).waitFor(); await link(a, 'Script').click(); await a.locator('.label').filter({ hasText: 'WAIT 3 SECONDS, Curtain' }).waitFor(); assert.equal(await cues(), c0);
await link(a, 'Call').click(); await a.locator('.runs li').nth(1).waitFor(); assert.equal(await a.locator('.runs li').count(), 2); step('went back to a backup, reports kept');
await link(a, 'Settings').click(); const d2 = a.waitForEvent('download'); await a.getByLabel(/^Save one to my downloads/).check(); assert.match((await d2).suggestedFilename(), /\.smwrite$/); step('daily file saved');
await a.getByRole('button', { name: /^Open a copy from/ }).nth(1).click(); await a.waitForFunction(() => /\(\w+ \d+\)/.test(document.title)); await a.waitForSelector('.paper canvas'); await a.locator('.label').filter({ hasText: 'Curtain' }).waitFor(); step('a backup opens as a copy');

const st = await a.context().storageState(), p = await mk('phone', { ...devices['iPhone 13'], storageState: st }); await p.goto(a.url().replace(/script$/, 'call')); await btn(p, 'Compare runs').click(); await p.locator('.compare .total').first().waitFor(); await shot(p, 't7-phone-compare'); await btn(p, 'Close').click(); await btn(p, 'Start show').click(); assert.equal(await p.getByLabel(/^Notes for/).count(), 0); await btn(p, 'START').click(); await p.waitForSelector('.go-row'); assert.equal(await p.getByLabel(/^Notes for/).count(), 0); await shot(p, 't8-phone-call'); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); step('phone');
await b.close(); assert.deepEqual(errs, []); console.log('ALL GOOD');
