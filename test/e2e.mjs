// End-to-end check in a real browser: npm start on a fresh database, then BASE=http://localhost:3000 node test/e2e.mjs
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE || 'http://localhost:3000', OUT = process.env.OUT;
const b = await chromium.launch(), errs = [];
const mk = async (n) => { const c = await b.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true }); c.setDefaultTimeout(8000); const p = await c.newPage(); p.on('pageerror', (e) => errs.push(n + ': ' + e.message)); p.on('console', (m) => m.type() === 'error' && !/ERR_INTERNET|Failed to load resource/.test(m.text()) && errs.push(n + ': ' + m.text())); return [c, p]; };
const shot = (p, n) => OUT && p.screenshot({ path: `${OUT}/${n}.png` });
const step = (s) => console.log('ok', s);
const saved = (p) => p.waitForFunction(() => document.querySelector('.status')?.textContent === 'Saved', null, { timeout: 15000 });
const btn = (p, name, exact = true) => p.getByRole('button', { name, exact });

const [ca, a] = await mk('owner');
await a.goto(BASE); await a.getByLabel('Your name').fill('Olive'); await a.getByLabel('Email').fill('o@example.com'); await a.getByLabel(/Password/).fill('correct horse'); await shot(a, '0-setup');
await btn(a, 'Create admin account').click(); await btn(a, 'Open the example').click();
await a.waitForSelector('.paper canvas'); await saved(a); await a.waitForTimeout(600); await shot(a, '1-script'); step('example show opens and syncs');

await btn(a, 'LX').click(); await a.locator('.paper').first().click({ position: { x: 300, y: 330 } });
await a.waitForSelector('textarea'); await a.keyboard.type('Extra fade'); await a.keyboard.press('Tab');
const n = await a.getByLabel('Number', { exact: true }).inputValue(); assert.ok(Number(n) > 2 && Number(n) < 3, 'between 2 and 3: ' + n); step('cue placed, numbered ' + n);
await a.keyboard.press('Escape'); await a.keyboard.press('Escape');
const h = a.locator('.page').first().locator('[data-handle]').nth(1), hb = await h.boundingBox();
await a.mouse.move(hb.x + 6, hb.y + 6); await a.mouse.down(); await a.mouse.move(hb.x - 60, hb.y + 60, { steps: 5 }); await a.mouse.up();
const hb2 = await a.locator('.page').first().locator('[data-handle]').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().x)); assert.ok(hb2.some((x) => Math.abs(x - (hb.x - 66)) < 8)); step('cue dragged');
await btn(a, 'Undo').click(); await a.keyboard.press('Escape');
const pb = async () => a.locator('.page').first().boundingBox();
const dragOn = async (x0, y0, x1, y1) => { const q = await pb(); await a.mouse.move(q.x + x0, q.y + y0); await a.mouse.down(); await a.mouse.move(q.x + x1, q.y + y1, { steps: 5 }); await a.mouse.up(); };
await a.keyboard.press('Shift+Digit2'); await dragOn(400, 480, 620, 500); assert.equal(await a.getByLabel('Marker on the script').inputValue(), 'box');
await a.getByLabel('Numbers, such as 5–8').fill('3, 4, 5, 6 & 11'); await a.keyboard.press('Tab'); await btn(a, 'Down arrow').click(); assert.ok(await a.locator('.mark').filter({ hasText: 'Standby SND 3, 4, 5, 6 & 11 ↓' }).count()); step('standby with a drawn box and arrow');
await a.keyboard.press('Escape'); await a.locator('.toolbar .dept').first().click(); await btn(a, 'End mark').click(); await a.locator('.page').first().click({ position: { x: 700, y: 540 } }); assert.equal(await a.getByLabel('Marker on the script').inputValue(), 'end'); step('end mark'); await btn(a, 'Undo').click(); await a.keyboard.press('Escape');
await a.locator('.hl-tool').click(); await a.locator('.toolbar .pens').getByRole('button', { name: 'Pink' }).click(); const h0 = await a.locator('.hl').count(); await dragOn(400, 420, 640, 440); assert.equal(await a.locator('.hl').count(), h0 + 1); assert.equal(await a.locator('.hl.sel').getAttribute('fill'), '#ff9ecb'); step('highlight');
await btn(a, 'Text').click(); await a.locator('.page').first().click({ position: { x: 60, y: 420 } }); await a.keyboard.type('Big note'); await a.keyboard.press('Tab'); await a.getByLabel('Size (points)').fill('40'); await a.keyboard.press('Enter'); await a.keyboard.press('Escape'); await a.waitForTimeout(150);
const tx = a.locator('.txt').filter({ hasText: 'Big note' }), fs = async () => Number(await tx.locator('text').getAttribute('font-size')), f0 = await fs(), pw = (await a.locator('.paper').first().boundingBox()).width; assert.ok(Math.abs(f0 - pw * 40 / 612) < 0.5);
await tx.locator('text').click(); await a.waitForSelector('.sizer'); await shot(a, '1b-marks'); const sz = await a.locator('.txt .sizer').boundingBox(); await a.mouse.move(sz.x + 5, sz.y + 5); await a.mouse.down(); await a.mouse.move(sz.x + 5, sz.y - 20, { steps: 4 }); await a.mouse.up(); assert.ok(await fs() < f0 - 5); step('text, sized by number and by dragging');
await a.keyboard.press('Escape'); await a.locator('summary').click(); const c0 = await a.locator('.mark').count(); await btn(a, 'Show only Sound').click(); assert.ok(await a.locator('.mark').count() < c0); assert.equal(await a.locator('.mark').filter({ hasText: 'LX' }).count(), 0); await shot(a, '1c-layers');
await a.evaluate(() => { window.print = () => { window.__p = true; }; }); await btn(a, 'Print').click(); await a.locator('.choices button').first().click(); await a.waitForFunction(() => window.__p); assert.equal(await a.locator('#print .book-cue').filter({ hasText: 'LX' }).count(), 0); assert.ok(await a.locator('#print .book-cue').count() > 3); if (OUT) writeFileSync(`${OUT}/sound.pdf`, await a.pdf({ preferCSSPageSize: true, printBackground: true })); await a.evaluate(() => dispatchEvent(new Event('afterprint')));
await btn(a, 'Show all').click(); assert.equal(await a.locator('.mark').count(), c0); step('layers filter the view and the print');
await btn(a, 'LX').click(); await a.locator('.page').first().click({ position: { x: 600, y: 335 } }); await a.getByLabel('Number', { exact: true }).fill('2.5'); await a.keyboard.press('Tab'); await a.keyboard.press('Escape');

await a.getByRole('link', { name: 'Files' }).click(); const mkdir = async (nm) => { await btn(a, 'New folder').click(); await a.locator('dialog input').fill(nm); await btn(a, 'Create folder').click(); await a.locator('.files .open').filter({ hasText: nm }).waitFor(); };
await mkdir('Contacts'); await btn(a, 'Edit Contacts').click(); await a.getByLabel(/Team only/).check(); await btn(a, 'Close').click(); await mkdir('Rehearsal'); await a.locator('.files .open').filter({ hasText: 'Rehearsal' }).click();
const up = a.waitForEvent('filechooser'); await btn(a, 'Upload files').click(); await (await up).setFiles([{ name: 'Calls.txt', mimeType: 'text/plain', buffer: Buffer.from('Call at six') }]); await a.locator('.files').getByText('Calls.txt').waitFor(); await btn(a, 'Files').click();
await btn(a, 'Turn on the link').click(); const pubUrl = await a.locator('.linkbox input').inputValue(); await saved(a); await shot(a, '4b-files');
const [cc, cast] = await mk('cast'); await cast.goto(pubUrl); await cast.locator('.files .open').filter({ hasText: 'Rehearsal' }).click(); assert.equal(await cast.getByText('Contacts').count(), 0); await cast.waitForTimeout(100); await shot(cast, '4c-cast');
const pop = cast.waitForEvent('popup'); await cast.locator('a.open').click(); const seen = await pop; await seen.waitForLoadState(); assert.match(await seen.textContent('body'), /Call at six/); assert.equal(await cast.getByRole('button', { name: /Upload|Edit/ }).count(), 0); await cc.close(); step('cast opens files with no account, team-only stays hidden');
await a.getByRole('link', { name: 'Script' }).click(); await a.waitForSelector('.paper canvas');

await a.getByRole('link', { name: 'Charts' }).click(); await a.locator('.chart-list button').nth(1).click(); await a.waitForTimeout(200); await shot(a, '2-charts');
const tok = a.locator('.person').filter({ hasText: 'Ivy' }), tb = await tok.locator('circle').boundingBox();
await a.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2); await a.mouse.down(); await a.mouse.move(tb.x - 80, tb.y - 40, { steps: 6 }); await a.mouse.up();
const p1 = await a.locator('.pos').textContent(); assert.notEqual(p1, '9 SL, 9 ft up'); step('performer dragged to ' + p1);
await a.keyboard.press('ArrowLeft'); const p2 = await a.locator('.pos').textContent(); assert.notEqual(p1, p2);
await a.keyboard.press('Control+z'); assert.equal(await a.locator('.pos').textContent(), p1); step('nudge and undo');
await a.keyboard.press('Control+a'); await a.waitForSelector('.floating'); await btn(a, 'Line up across').click(); await shot(a, '3-multi'); await a.keyboard.press('Control+z'); await a.keyboard.press('Escape');
await btn(a, 'New from this').click(); assert.equal(await a.locator('.chart-list li').count(), 4); assert.equal(await a.locator('.stage .person').count(), 4); step('chart copied');
await a.getByPlaceholder(/Add a name/).fill('Una, Kit Marlow'); await a.keyboard.press('Enter'); await btn(a, 'Put everyone else on stage').click(); assert.equal(await a.locator('.stage .person').count(), 6);
await saved(a);

await a.getByRole('link', { name: 'Team' }).click(); const links = [];
for (const l of ['Link for editors', 'Link for cast and crew (view only)']) { const old = links.at(-1); await btn(a, l).click(); await a.waitForFunction((o) => { const v = document.querySelector('.linkbox input')?.value; return v && v !== o; }, old); links.push(await a.locator('.linkbox input').inputValue()); }
await shot(a, '4-team');
const people = [];
for (const [i, l] of links.entries()) { const [c, p] = await mk('p' + i); await p.goto(l); await p.getByLabel('Your name').fill(['Ed', 'Vi'][i]); await p.getByLabel('Email').fill(['e', 'v'][i] + '@example.com'); await p.getByLabel(/Password/).fill('correct horse'); await btn(p, 'Create account and join').click(); await p.waitForSelector('.paper canvas'); people.push([c, p]); }
const [[ce, e], [cv, v]] = people; assert.ok(await v.locator('.tag').isVisible()); assert.equal(await v.locator('.depts').count(), 0); step('invites: editor and view-only join');

// Both edit while the owner is offline; both edits survive.
await e.evaluate(() => navigator.serviceWorker.ready); await a.evaluate(() => navigator.serviceWorker.ready);
await ca.setOffline(true); await a.getByRole('link', { name: 'Script' }).click(); await a.reload(); await a.waitForSelector('.paper canvas'); step('reloads offline, script included');
await a.locator('.cue-list button').filter({ hasText: 'Thunder' }).click(); await a.locator('aside textarea').fill('Thunder, long roll'); await a.keyboard.press('Tab');
await a.waitForFunction(() => /Offline/.test(document.querySelector('.status').textContent), null, { timeout: 15000 });
await e.locator('.cue-list button').filter({ hasText: 'Thunder' }).click(); await e.getByLabel('Number', { exact: true }).fill('3.5'); await e.keyboard.press('Tab'); await saved(e);
await a.reload(); await a.waitForSelector('.paper canvas'); assert.equal(await a.locator('.cue-list button').filter({ hasText: 'long roll' }).count(), 1); step('offline edit survives a reload');
await ca.setOffline(false); await a.waitForFunction(() => /SND 3\.5\s*Thunder, long roll/.test(document.querySelector('.cue-list')?.innerText.replace(/\n/g, ' ')), null, { timeout: 20000 });
await v.waitForFunction(() => /SND 3\.5\s*Thunder, long roll/.test(document.querySelector('.cue-list')?.innerText.replace(/\n/g, ' ')), null, { timeout: 20000 }); step('offline and online edits merge for everyone');

await a.getByRole('link', { name: 'Call' }).click(); await btn(a, 'Start the show clock').click(); await a.waitForSelector('.go');
const what = () => a.locator('.what').textContent(), w0 = await what(); await a.keyboard.press('Space'); const w1 = await what(); assert.notEqual(w0, w1); await a.keyboard.press('Space'); await a.keyboard.press('Space'); const w3 = await what(); await a.keyboard.press('Space'); await a.keyboard.press('Backspace'); assert.equal(await what(), w3); step(`calling: ${w0} | ${w1} | ${w3}`);
await v.getByRole('link', { name: 'Call' }).click(); await v.waitForFunction((w) => document.querySelector('.what')?.textContent === w, w3, { timeout: 15000 }); assert.equal(await v.locator('.go').count(), 0); step('viewer follows live');
await btn(a, 'GO').click(); await a.waitForTimeout(700); await shot(a, '5-call'); await shot(v, '6-follow');
await btn(a, 'Start break').click(); await a.keyboard.press('Space'); await btn(a, 'Resume show').click(); await btn(a, 'End run').click(); await a.locator('dialog').getByRole('button', { name: 'End run' }).click(); await a.waitForSelector('.report table'); assert.equal(await a.locator('.report tbody tr:not(.event)').count(), 4); await shot(a, '7-report'); step('run report');

await a.getByRole('link', { name: 'Team' }).click(); const dl = a.waitForEvent('download'); await btn(a, 'Download backup').click(); const file = await (await dl).path();
await a.goto(BASE + '/#/'); const fc = a.waitForEvent('filechooser'); await btn(a, 'Restore a backup').click(); await (await fc).setFiles({ name: 'x.promptcorner', mimeType: 'application/json', buffer: (await import('node:fs')).readFileSync(file) });
await a.waitForSelector('.paper canvas'); assert.ok(await a.locator('.cue-list li').count() >= 14); await saved(a); step('backup restores');

// Real PDF, made by the browser itself.
const pdfPage = await ca.newPage(); await pdfPage.setContent('<h1>PDF script</h1><p>Line one</p><div style="break-before:page">Page two</div>'); const pdf = await pdfPage.pdf({ format: 'Letter' }); await pdfPage.close();
await btn(a, 'Replace script').click(); const f2 = a.waitForEvent('filechooser'); await btn(a, 'Choose a PDF or text file').click(); await (await f2).setFiles({ name: 's.pdf', mimeType: 'application/pdf', buffer: pdf });
await a.waitForFunction(() => !document.querySelector('dialog') && document.querySelectorAll('.page').length === 2 && document.querySelector('.paper canvas'), null, { timeout: 15000 });
const ink = await a.locator('.paper canvas').first().evaluate((c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let k = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 100) k++; return k; }); assert.ok(ink > 200); await shot(a, '8-pdf'); step('PDF script imports');
await btn(a, 'Undo').click(); await a.waitForTimeout(500);

for (const [name, out] of [[/Prompt book/, 'book'], [/Stage charts/, 'charts'], [/Cue sheet/, 'cues']]) {
  await a.evaluate(() => { window.print = () => { window.__printed = true; }; window.__printed = false; });
  await btn(a, 'Print').click(); await a.locator('.choices button').filter({ hasText: name }).click(); await a.waitForFunction(() => window.__printed, null, { timeout: 20000 });
  const buf = await a.pdf({ preferCSSPageSize: true, printBackground: true }); if (OUT) writeFileSync(`${OUT}/${out}.pdf`, buf); await a.evaluate(() => dispatchEvent(new Event('afterprint'))); assert.ok(buf.length > 5000);
}
step('print views');
assert.deepEqual(errs, []); await b.close(); console.log('ALL GOOD');
