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

const lay = (p, n) => p.locator('.layers-side .layer').filter({ hasText: n }), cueText = (p, t) => p.locator('.label').filter({ hasText: t });
const boxOf = (l) => l.boundingBox(), near = (x, y, d = 2) => Math.abs(x - y) <= d;
const pull = async (l, dx, dy) => { const q = await boxOf(l); await a.mouse.move(q.x + q.width / 2, q.y + q.height / 2); await a.mouse.down(); await a.mouse.move(q.x + q.width / 2 + dx, q.y + q.height / 2 + dy, { steps: 5 }); await a.mouse.up(); await a.waitForTimeout(60); };
const pb = async () => a.locator('.page').first().boundingBox(), dragOn = async (x0, y0, x1, y1) => { const q = await pb(); await a.mouse.move(q.x + q.width * x0, q.y + q.height * y0); await a.mouse.down(); await a.mouse.move(q.x + q.width * x1, q.y + q.height * y1, { steps: 5 }); await a.mouse.up(); };
const setLeft = async (label) => { await btn(a, 'Page setup').click(); await a.getByLabel(/^Left/).selectOption({ label }); await btn(a, 'Close').click(); await a.waitForTimeout(150); }; await setLeft('None');
const pg = await pb(), pp = await a.locator('.paper').first().boundingBox(); assert.ok(near(pg.width, pp.width) && near(pg.x, pp.x)); step('no margin unless asked for');
assert.equal(await a.getByRole('button', { name: 'Dot' }).count(), 0);
const [sc, qc] = await Promise.all(['Stby LxQ 1', 'LxQ 1'].map((t) => cueText(a, t).first().locator('text').getAttribute('fill'))); assert.equal(sc, qc); step('standby matches its layer colour');

await lay(a, 'LxQ').click(); await dragOn(0.3, 0.36, 0.5, 0.378); assert.equal(await a.locator('.cue-name').count(), 0); await btn(a, 'Edit').waitFor(); await a.locator('.lead.sel [data-marker]').click(); assert.equal(await a.locator('.cue-name').count(), 0); step('no editor on adding or clicking a cue'); await btn(a, 'Edit').click(); await a.locator('.cue-name input').fill('2.5'); await a.keyboard.press('Tab'); await a.locator('aside textarea').fill('Extra fade'); await a.keyboard.press('Tab');
const lab = cueText(a, 'LxQ 2.5'), mk1 = a.locator('.lead').filter({ hasText: 'LxQ 2.5' }).locator('[data-marker]'); assert.equal(await lab.count(), 1); step('cue added by clicking a layer');
let l0 = await boxOf(lab), m0 = await boxOf(mk1); await pull(lab, 40, 55); let l1 = await boxOf(lab), m1 = await boxOf(mk1); assert.ok(near(l1.x - l0.x, 40, 3) && near(l1.y - l0.y, 55, 3), JSON.stringify([l0, l1])); assert.ok(near(m1.x, m0.x) && near(m1.y, m0.y)); step('text moves without its marker');
await pull(mk1, 70, -30); let l2 = await boxOf(lab), m2 = await boxOf(mk1); assert.ok(near(m2.x - m1.x, 70, 3) && near(m2.y - m1.y, -30, 3)); assert.ok(near(l2.x, l1.x) && near(l2.y, l1.y)); step('marker moves without its text');
await a.keyboard.press('Escape'); await a.keyboard.press('Shift+Digit2'); await dragOn(0.4, 0.62, 0.6, 0.64); await btn(a, 'Edit').click(); await a.locator('.cue-name input').fill('3, 4, 5, 6 & 11'); await a.keyboard.press('Tab'); await btn(a, 'Down arrow').click(); await cueText(a, 'Stby SQ 3, 4, 5, 6 & 11 ↓').waitFor();
await a.keyboard.press('Escape'); await lay(a, 'Other').click(); await btn(a, 'End mark').click(); await dragOn(0.7, 0.57, 0.7, 0.57); await a.locator('.inline-words').waitFor(); await a.keyboard.type('Fairy Lx ↑'); await a.keyboard.press('Enter'); assert.equal(await a.locator('.cue-name').count(), 0); await btn(a, 'Edit').click(); assert.equal(await a.getByLabel(/^Marker/).inputValue(), 'end'); assert.equal((await cueText(a, 'Fairy').locator('text').textContent()), 'Fairy Lx ↑'); step('plain-word cue with an end mark'); await a.keyboard.press('Escape');
await a.locator('.hl-tool').click(); await a.locator('.add-bar .pens').getByRole('button', { name: 'Pink' }).click(); const h0 = await a.locator('.hl').count(); await dragOn(0.3, 0.5, 0.6, 0.52); assert.equal(await a.locator('.hl').count(), h0 + 1); await a.keyboard.press('Escape');
await a.locator('.hl').last().click(); await btn(a, 'Edit').waitFor(); assert.equal(await a.locator('aside.right').getByText('Layer').count(), 0); await btn(a, 'Hide Other').click(); assert.equal(await a.locator('.hl').count(), h0); assert.equal(await cueText(a, 'Fairy').count(), 0); await btn(a, 'Show Other').click(); await btn(a, 'Hide SQ').click(); assert.equal(await cueText(a, 'Stby SQ').count(), 0); await btn(a, 'Show SQ').click(); step('highlights and standbys belong to their layer'); await a.keyboard.press('Escape');
await btn(a, 'Text').click(); await dragOn(0.6, 0.1, 0.6, 0.1); await a.locator('.inline-words').waitFor(); await a.keyboard.type('Big note'); await a.keyboard.press('Enter'); await btn(a, 'Edit').click(); await a.getByLabel('Size (points)').fill('40'); await a.keyboard.press('Enter'); await a.waitForTimeout(100);
const tx = a.locator('.txt').filter({ hasText: 'Big note' }), fs = async () => Number(await tx.locator('text').getAttribute('font-size')), f0 = await fs(); assert.ok(Math.abs(f0 - pp.width * 40 / 612) < 0.5);
const sz = await a.locator('.txt .sizer').boundingBox(); await a.mouse.move(sz.x + 5, sz.y + 5); await a.mouse.down(); await a.mouse.move(sz.x + 5, sz.y - 20, { steps: 4 }); await a.mouse.up(); assert.ok(await fs() < f0 - 5); step('text, sized by number and by dragging');
await tx.locator('text').dblclick(); const box = a.locator('.rich'); await box.waitFor(); await a.keyboard.press('Home'); for (let i = 0; i < 3; i++) await a.keyboard.press('Shift+ArrowRight'); await a.getByText('Changes the selected words').waitFor(); await btn(a, 'Text colour #2563c9').click(); for (let i = 0; i < 3; i++) await btn(a, 'Larger text').click(); assert.equal(await box.locator('span').textContent(), 'Big'); await shot(a, '1e-rich');
await a.keyboard.press('End'); await a.keyboard.press('Shift+Enter'); await a.keyboard.type('two'); await btn(a, 'Done').click(); const bits = await a.locator('.txt').filter({ hasText: 'Big' }).locator('tspan').evaluateAll((l) => l.map((t) => [t.textContent, t.getAttribute('fill'), Number(t.getAttribute('font-size'))])); assert.deepEqual(bits.map((x) => x[0]), ['Big', ' note', 'two'], JSON.stringify(bits)); assert.equal(bits[0][1], '#2563c9'); assert.notEqual(bits[1][1], '#2563c9'); assert.ok(bits[0][2] > bits[1][2] && bits[1][2] === bits[2][2]); step('part of a text box coloured and resized'); await a.keyboard.press('Escape'); await shot(a, '1b-marks');
await setLeft('Medium'); const wide = await pb(), pap = await a.locator('.paper').first().boundingBox(); assert.ok(near(wide.width / pap.width, 1.25, 0.01)); assert.ok((await boxOf(cueText(a, 'Stby LxQ 1'))).x < pap.x); await shot(a, '1d-margin'); await btn(a, 'Undo').click(); await a.waitForTimeout(100); assert.ok(near((await pb()).width, pp.width)); step('margins are optional');
const c0 = await a.locator('.label').count(); await btn(a, 'Options for SQ').click(); await btn(a, 'Show only this layer').click(); assert.ok(await a.locator('.label').count() < c0); assert.equal(await cueText(a, 'LxQ').count(), 0); await shot(a, '1c-layers');
await a.evaluate(() => { window.print = () => { window.__p = true; }; }); await btn(a, 'Print').click(); await a.locator('.choices button').filter({ hasText: 'Print the script' }).click(); await a.waitForFunction(() => window.__p); assert.equal(await a.locator('#print .label').filter({ hasText: 'LxQ' }).count(), 0); assert.ok(await a.locator('#print .label').count() > 3); await a.evaluate(() => dispatchEvent(new Event('afterprint')));
await btn(a, 'Show all layers').click(); assert.equal(await a.locator('.label').count(), c0); step('layers filter the view and the print');
await btn(a, 'Lock').click(); l0 = await boxOf(lab); await pull(lab, 50, 50); assert.ok(near((await boxOf(lab)).x, l0.x)); assert.ok(await lay(a, 'LxQ').isDisabled()); await btn(a, 'Unlock').click(); await a.keyboard.press('Escape'); step('lock');
await a.getByLabel('Go to page').selectOption('2'); await a.waitForTimeout(250); assert.equal(await a.getByLabel('Go to page').inputValue(), '2'); await btn(a, 'Page setup').click(); await a.getByLabel(/^Script page 1 is/).selectOption('2'); await btn(a, 'Close').click(); assert.deepEqual(await a.getByLabel('Go to page').locator('option').allTextContents(), ['Front 1', 'Page 1']); assert.match(await a.locator('.cue-list li').last().innerText(), /p\. 1/); await btn(a, 'Undo').click(); await btn(a, 'Previous page').click(); step('page picker and first page');

await a.getByRole('link', { name: 'Files' }).click(); const mkdir = async (nm) => { await btn(a, 'New folder').click(); await a.locator('dialog input').fill(nm); await btn(a, 'Create folder').click(); await a.locator('.files .open').filter({ hasText: nm }).waitFor(); };
await mkdir('Contacts'); await btn(a, 'Edit Contacts').click(); await a.getByLabel(/Team only/).check(); await btn(a, 'Close').click(); await mkdir('Rehearsal'); await a.locator('.files .open').filter({ hasText: 'Rehearsal' }).click();
const pdfTab = await ca.newPage(); await pdfTab.setContent('<h1>Plan one</h1><div style="break-before:page">two</div>'); const planPdf = await pdfTab.pdf(); await pdfTab.close();
const up = a.waitForEvent('filechooser'); await btn(a, 'Upload files').click(); await (await up).setFiles([{ name: 'Calls.txt', mimeType: 'text/plain', buffer: Buffer.from('Call at six') }, { name: 'Plan.pdf', mimeType: 'application/pdf', buffer: planPdf }, { name: 'Notes.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from('zip') }]); await a.locator('.files').getByText('Notes.docx').waitFor(); await btn(a, 'Edit Calls.txt').click(); await a.getByLabel('Description').fill('Tech week'); await a.keyboard.press('Tab'); await btn(a, 'Close').click(); await a.locator('.files .open').filter({ hasText: 'Plan.pdf' }).click(); await a.waitForFunction(() => { const c = document.querySelectorAll('.preview canvas'); return c.length === 2 && c[0].width > 400; }); await a.waitForTimeout(300); await shot(a, '4d-preview'); await btn(a, 'Close').click(); await btn(a, 'Files').click();
await btn(a, 'Turn on the link').click(); const pubUrl = await a.locator('.linkbox input').inputValue(); await saved(a); await shot(a, '4b-files');
const [cc, cast] = await mk('cast'); await cast.goto(pubUrl); await cast.locator('.files .open').filter({ hasText: 'Rehearsal' }).click(); assert.equal(await cast.getByText('Contacts').count(), 0); await cast.waitForTimeout(100); await shot(cast, '4c-cast');
await cast.locator('.files .open').filter({ hasText: 'Calls' }).click(); await cast.locator('.preview pre').getByText('Call at six').waitFor(); await btn(cast, 'Close').click(); await cast.locator('.files .open').filter({ hasText: 'Notes' }).click(); await cast.getByText(/no preview/).waitFor(); await btn(cast, 'Close').click(); assert.equal(await cast.getByRole('button', { name: /Upload|Edit/ }).count(), 0); await cc.close(); step('cast previews files with no account, team-only stays hidden');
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
const [[ce, e], [cv, v]] = people; assert.ok(await v.locator('.tag').isVisible()); assert.ok(await lay(v, 'LxQ').isDisabled()); assert.equal(await v.locator('.hl-tool:enabled').count(), 0); step('invites: editor and view-only join');

// Both edit while the owner is offline; both edits survive.
await e.evaluate(() => navigator.serviceWorker.ready); await a.evaluate(() => navigator.serviceWorker.ready);
await ca.setOffline(true); await a.getByRole('link', { name: 'Script' }).click(); await a.reload(); await a.waitForSelector('.paper canvas'); step('reloads offline, script included');
await a.locator('.cue-list button').filter({ hasText: 'Thunder' }).dblclick(); await a.locator('aside textarea').fill('Thunder, long roll'); await a.keyboard.press('Tab');
await a.waitForFunction(() => /Offline/.test(document.querySelector('.status').textContent), null, { timeout: 15000 });
await e.locator('.cue-list button').filter({ hasText: 'Thunder' }).dblclick(); await e.locator('.cue-name input').fill('3.5'); await e.keyboard.press('Tab'); await saved(e);
await a.reload(); await a.waitForSelector('.paper canvas'); assert.equal(await a.locator('.cue-list button').filter({ hasText: 'long roll' }).count(), 1); step('offline edit survives a reload');
await ca.setOffline(false); await a.waitForFunction(() => /SQ 3\.5\s*Thunder, long roll/.test(document.querySelector('.cue-list')?.innerText.replace(/\n/g, ' ')), null, { timeout: 20000 });
await v.waitForFunction(() => /SQ 3\.5\s*Thunder, long roll/.test(document.querySelector('.cue-list')?.innerText.replace(/\n/g, ' ')), null, { timeout: 20000 }); step('offline and online edits merge for everyone');

await a.getByRole('link', { name: 'Call' }).click(); await btn(a, 'Open the calling screen').click(); await a.waitForTimeout(1100); assert.equal(await a.locator('.clocks b').first().textContent(), '0:00:00'); assert.equal(await a.locator('.go-row').count(), 0); await shot(a, '5a-ready'); await btn(a, 'START SHOW').click(); await a.waitForSelector('.go-row');
const what = () => a.locator('.what').textContent(), w0 = await what(); await a.keyboard.press('Space'); const w1 = await what(); assert.notEqual(w0, w1); await a.keyboard.press('Space'); await a.keyboard.press('Space'); const w3 = await what(); await a.keyboard.press('Space'); await a.keyboard.press('Backspace'); assert.equal(await what(), w3); step(`calling: ${w0} | ${w1} | ${w3}`);
await v.getByRole('link', { name: 'Call' }).click(); await v.waitForFunction((w) => document.querySelector('.what')?.textContent === w, w3, { timeout: 15000 }); assert.equal(await v.locator('.go').count(), 0); step('viewer follows live');
await btn(a, 'GO').click(); await a.waitForTimeout(700); await shot(a, '5-call'); await shot(v, '6-follow');
await a.locator('.upcoming button').last().click(); await a.locator('.detail').getByText('Blackout').waitFor(); await btn(a, 'Make this the next call').waitFor(); await shot(a, '5b-detail'); await btn(a, 'Close').click(); await btn(a, 'Start break').click(); await a.keyboard.press('Space'); await btn(a, 'Resume show').click(); await btn(a, 'End run').click(); await a.locator('dialog').getByRole('button', { name: 'End run' }).click(); await a.waitForSelector('.report table'); assert.equal(await a.locator('.report tbody tr:not(.event)').count(), 4); await shot(a, '7-report'); await btn(a, 'Close').click(); step('run report');

await a.getByRole('link', { name: 'Settings' }).click(); const dl = a.waitForEvent('download'); await btn(a, 'Download backup').click(); const file = await (await dl).path();
await a.goto(BASE + '/#/'); const fc = a.waitForEvent('filechooser'); await btn(a, 'Restore a backup').click(); await (await fc).setFiles({ name: 'x.promptcorner', mimeType: 'application/json', buffer: (await import('node:fs')).readFileSync(file) });
await a.waitForSelector('.paper canvas'); assert.ok(await a.locator('.cue-list li').count() >= 14); await saved(a); step('backup restores');

// Real PDF, made by the browser itself.
const pdfPage = await ca.newPage(); await pdfPage.setContent('<h1>PDF script</h1><p>Line one</p><div style="break-before:page">Page two</div>'); const pdf = await pdfPage.pdf({ format: 'Letter' }); await pdfPage.close();
await btn(a, 'Replace script').click(); const f2 = a.waitForEvent('filechooser'); await btn(a, 'Choose a PDF or text file').click(); await (await f2).setFiles({ name: 's.pdf', mimeType: 'application/pdf', buffer: pdf });
await a.waitForFunction(() => !document.querySelector('dialog') && document.querySelectorAll('.page').length === 2 && document.querySelector('.paper canvas'), null, { timeout: 15000 });
const ink = await a.locator('.paper canvas').first().evaluate((c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let k = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 100) k++; return k; }); assert.ok(ink > 200); await shot(a, '8-pdf'); step('PDF script imports');
await btn(a, 'Undo').click(); await a.waitForTimeout(500);

for (const [name, out] of [[/Print the script/, 'book'], [/Print stage charts/, 'charts'], [/Print a cue sheet/, 'cues']]) {
  await a.evaluate(() => { window.print = () => { window.__printed = true; }; window.__printed = false; });
  await btn(a, 'Print').click(); await a.locator('.choices button').filter({ hasText: name }).click(); await a.waitForFunction(() => window.__printed, null, { timeout: 20000 });
  const buf = await a.pdf({ preferCSSPageSize: true, printBackground: true }); if (OUT) writeFileSync(`${OUT}/${out}.pdf`, buf); await a.evaluate(() => dispatchEvent(new Event('afterprint'))); assert.ok(buf.length > 5000);
}
step('print views');
assert.deepEqual(errs, []); await b.close(); console.log('ALL GOOD');
