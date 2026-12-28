// Blocking beside the script, numbers on both, text on charts, and how actors look. Starts its own server: node test/e2e-blocking.mjs
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { createApp } from '../server/app.js';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const db = await openDb({ dir: 'memory://', url: '' }), app = createApp(db, {}), srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
const BASE = 'http://localhost:' + srv.address().port, OUT = process.env.OUT, errs = [], b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const mk = async (n, o = { viewport: { width: 1366, height: 768 } }) => { const c = await b.newContext(o); c.setDefaultTimeout(8000); const p = await c.newPage(); p.on('pageerror', (e) => errs.push(n + ': ' + e.message)); p.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errs.push(n + ': ' + m.text())); return p; };
const shot = (p, n) => OUT && p.screenshot({ path: `${OUT}/${n}.png` }), step = (s) => console.log('ok', s), btn = (p, name) => p.getByRole('button', { name, exact: true }), link = (p, name) => p.getByRole('link', { name, exact: true });
const saved = (p) => p.waitForFunction(() => document.querySelector('.status')?.textContent === 'Saved', null, { timeout: 15000 }), noSpill = async (p, w) => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sideways scroll: ' + w);
const fill = async (p, name, email) => { await p.getByLabel('Your name').fill(name); await p.getByLabel('Email').fill(email); await p.getByLabel(/Password/).fill('correct horse'); };
const a = await mk('owner'); await a.goto(BASE); await fill(a, 'Olive', 'o@example.com'); await btn(a, 'Create admin account').click(); await btn(a, 'Open the example').click(); await a.waitForSelector('.paper canvas'); await saved(a); const show = a.url().match(/show\/([^/]+)/)[1];

const drag = async (p, from, to) => { const f = await from.boundingBox(); await p.mouse.move(f.x + f.width / 2, f.y + f.height / 2); await p.mouse.down(); await p.mouse.move(to.x - 20, to.y - 10, { steps: 5 }); await p.mouse.move(to.x, to.y, { steps: 3 }); await p.mouse.up(); };
const at = async (p, sel, fx, fy) => { const r = await p.locator(sel).first().boundingBox(); return { x: r.x + r.width * fx, y: r.y + r.height * fy }; }, stage = (fx, fy) => at(a, '.block-pane .stage', fx, fy), sheet = (fx, fy) => at(a, '.block-pane .sheet-white', fx, fy), chip = (n) => a.locator('.num-chip').filter({ hasText: new RegExp(`^${n}$`) });
const place = async (n, fx, fy) => { const r = await a.locator(`.page[data-page="${n}"]`).boundingBox(), q = await a.locator('.pages').boundingBox(); return { x: r.x + r.width * fx, y: Math.max(r.y, q.y) + fy }; };

// A blocking page of my own: lines on the left, four stages on the right.
const pw = await mk('pdf'); await pw.setContent(`<body style="margin:0"><div style="position:relative;width:816px;height:1050px">${Array.from({ length: 36 }, (_, i) => `<i style="position:absolute;left:30px;width:370px;top:${90 + i * 23}px;border-top:1px solid #999"></i>`).join('')}${[0, 1, 2, 3].map((i) => `<i style="position:absolute;left:440px;width:330px;height:160px;top:${90 + i * 215}px;border:2px solid #000"></i>`).join('')}</div>`); const pdf = await pw.pdf({ width: '8.5in', height: '11in', printBackground: true }); await pw.close();

// The layer opens the script and its chart side by side, with the tray under them.
await btn(a, 'Blocking').click(); await a.getByRole('region', { name: 'Blocking' }).waitFor(); assert.deepEqual((await a.locator('.tray .num-chip').allTextContents()).map(Number), [2, 5, 7, 10, 12, 15, 17, 20, 22, 25, 27, 30, 32, 35, 37, 40]); assert.equal(await a.locator('.num-chip.five').count(), 8);
await a.getByText('Blocking, Page 1').waitFor(); await a.locator('.block-pane .note').getByText(/Ivy leads/).waitFor(); await shot(a, 't1-open');
await btn(a, 'Add PDF').click(); const fc = a.waitForEvent('filechooser'); await btn(a, 'Choose a PDF or picture').click(); await (await fc).setFiles({ name: 'blocking.pdf', mimeType: 'application/pdf', buffer: pdf }); await btn(a, 'Use this page').click(); await a.locator('.block-pane .stage image').waitFor(); step('clicking Blocking shows the script and chart together');

// Page 2 has never been touched: my PDF is already there, and nothing else.
await a.getByLabel('Go to page').selectOption('2'); await a.getByText('Blocking, Page 2').waitFor(); await a.locator('.block-pane .stage image').waitFor(); assert.equal(await a.locator('.block-pane .stage [data-key]').count(), 0);
await drag(a, chip(5), await place(2, 0.93, 150)); await a.locator('.page[data-page="2"] .num[data-n="5"]').waitFor(); await drag(a, chip(5), await sheet(0.06, 0.12)); await a.locator('.block-pane .num').waitFor(); await a.locator('.page .num .ring').waitFor(); // picked on the chart, lit on the script
await chip(10).click(); const p10 = await place(2, 0.93, 230); await a.mouse.click(p10.x, p10.y); await a.locator('.page[data-page="2"] .num[data-n="10"]').waitFor(); assert.equal(await a.locator('.num-chip.used').count(), 2); step('numbers drag, or tap and click, onto both sides');

// Text asks for its number first, and offers the next one without words.
await btn(a, 'Add text').click(); const s1 = await sheet(0.05, 0.2); await a.mouse.click(s1.x, s1.y); const d = a.locator('dialog'); assert.equal(await d.getByLabel(/^Which number/).inputValue(), '5'); await d.getByRole('group', { name: 'Numbers on this page' }).getByRole('button', { name: '10' }).click();
await d.getByLabel('Text', { exact: true }).fill('Jo, Au cross to the step, then yank the phone and smash it on the lower chair'); await d.getByLabel('Font').selectOption({ label: 'Comic Sans' }); await d.getByRole('group', { name: 'Colour' }).getByLabel('Colour #2563c9').click(); await d.locator('.slide input').fill('13'); await shot(a, 't2-text'); await btn(d, 'Add').click();
const note = a.locator('.block-pane .note'); await note.waitFor(); assert.match(await note.locator('text').first().textContent(), /10/); assert.ok(await note.locator('tspan').count() > 1, 'long text wraps'); assert.equal(await note.locator('text').last().getAttribute('fill'), '#2563c9');
const n0 = await note.boundingBox(); await drag(a, note.locator('tspan').first(), { x: n0.x + 60, y: n0.y + 90 }); assert.ok((await note.boundingBox()).y > n0.y + 30); await btn(a, 'Add text').click(); const s2 = await sheet(0.05, 0.6); await a.mouse.click(s2.x, s2.y); assert.deepEqual([await d.getByLabel(/^Which number/).inputValue(), await d.locator('.slide input').inputValue()], ['5', '13']); await d.getByLabel('Text', { exact: true }).fill('Da shifts chairs'); await btn(d, 'Add').click(); step('text goes with a number, and keeps its style for the next one');

// Actors: put on, then their look, on every page.
await drag(a, btn(a, 'Ivy'), await sheet(0.7, 0.15)); await a.locator('.block-pane .person').waitFor(); await btn(a, 'Edit').click(); await d.getByLabel(/^Initials \(/).fill('IV'); await d.getByLabel(/^Initials \(/).press('Enter'); for (const [g, c] of [['Circle', '#3f8f3a'], ['Border', '#1f2529'], ['Initials', '#1f2529']]) await d.getByRole('group', { name: g, exact: true }).getByLabel('Colour ' + c).click();
await d.getByLabel(/^Size of this actor/).fill('0.6'); await shot(a, 't3-actor'); await btn(d, 'Close').click(); const disc = a.locator('.block-pane .person .disc'); assert.deepEqual([await disc.getAttribute('fill'), await disc.getAttribute('stroke'), await a.locator('.block-pane .ini').textContent()], ['#3f8f3a', '#1f2529', 'IV']);
const r0 = Number(await disc.getAttribute('r')); await btn(a, 'Actor size').click(); await a.getByLabel(/^Size of all actors/).fill('0.5'); await a.waitForFunction((r) => Number(document.querySelector('.block-pane .disc').getAttribute('r')) < r * 0.6, r0); await btn(a, 'Done').click();
await btn(a, 'Bubble style').click(); await d.getByRole('group', { name: 'Circle', exact: true }).getByLabel('Colour #b7791f').click(); await btn(d, 'Close').click(); assert.equal(await a.locator('.page .num circle').first().getAttribute('fill'), '#b7791f'); await a.keyboard.press('Escape'); await a.waitForTimeout(300); await shot(a, 't4-page'); step('actors and bubbles have their own look, for the whole show');
await a.getByLabel('Go to page').selectOption('1'); await a.locator('.block-pane .note').getByText(/Ivy leads/).waitFor(); assert.equal(await a.locator('.block-pane .ini').filter({ hasText: 'IV' }).count(), 1);

// Undo, delete, saved for others and after a reload.
await a.getByLabel('Go to page').selectOption('2'); await a.locator('.page[data-page="2"] .num[data-n="10"]').click(); await a.keyboard.press('Delete'); assert.equal(await a.locator('.page[data-page="2"] .num').count(), 1); await btn(a, 'Undo').click(); assert.equal(await a.locator('.page[data-page="2"] .num').count(), 2);
await a.getByLabel('Go to page').selectOption('1'); await btn(a, 'Blocking').click(); await a.locator('.cue-list').waitFor(); await saved(a); await a.reload(); await link(a, 'Charts').click(); await a.locator('.chart-list').getByText('Page 2').click(); assert.equal(await a.locator('.stage .note').count(), 2); assert.equal(await a.locator('.stage .num').count(), 1); step('saved, with undo');

// On the Charts tab a page number can be typed, using the numbers set for the script.
assert.equal(await a.getByLabel(/^Script page/).inputValue(), '2'); await btn(a, 'New from this').click(); assert.equal(await a.getByLabel(/^Script page/).inputValue(), '3'); await a.getByLabel(/^Script page/).fill('7'); await a.getByLabel(/^Script page/).press('Enter'); await a.locator('.chart-list .on').getByText('Page 7').waitFor(); await shot(a, 't5-charts');
await a.locator('.stage .person').first().click(); await a.getByRole('heading', { name: /^Look/ }).waitFor(); await shot(a, 't6-look'); await link(a, 'Script').click(); await a.waitForSelector('.paper canvas'); await btn(a, 'Page setup').click(); await a.getByLabel('Script page 1 is').selectOption('2'); await btn(a, 'Close').click(); await link(a, 'Charts').click(); await a.locator('.chart-list').getByText('Page 1', { exact: true }).waitFor(); await a.locator('.chart-list').getByText('Page 6').waitFor(); step('charts go by the page numbers set for the script');

// Calling: numbers are on the page and never called.
await link(a, 'Call').click(); await a.getByText(/^12 calls/).waitFor(); await btn(a, 'Start show').click(); await a.locator('.call-script .num').first().waitFor(); await btn(a, 'Go back').click(); await saved(a); step('blocking is on the page when calling, and is not a call');

// Phone.
const m = await mk('phone', { ...devices['iPhone 13'], storageState: await a.context().storageState() }); await m.goto(`${BASE}/#/show/${show}/script`); await m.waitForSelector('.paper canvas'); await btn(m, 'Layers').click(); await btn(m, 'Blocking').click(); await m.locator('.block-pane .stage').waitFor(); await noSpill(m, 'blocking'); assert.equal(await m.locator('.tray').count(), 0); await shot(m, 't7-phone'); await btn(m, 'Unlock').click(); await m.locator('.tray').waitFor(); await noSpill(m, 'blocking tray'); await m.waitForTimeout(400); await shot(m, 't8-phone-edit'); step('phone: both parts fit');
assert.deepEqual(errs, []); console.log('BLOCKING ALL GOOD'); await b.close(); srv.close(); process.exit(0);
