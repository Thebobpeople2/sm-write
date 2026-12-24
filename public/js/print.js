import { html, render, useState, useEffect, Modal, toast } from './ui.js';
import { getFile } from './store.js';
import { loadScript } from './doc.js';
import { Stage } from './stage.js';
import { theScript, deptMap, cueColor, MARGIN, STANDBY } from './script.js';
import { byOrder, byPlace, cueLabel, layoutMargin } from './logic.js';

const root = () => document.getElementById('print');
async function run(content, landscape, urls = []) {
  const style = document.createElement('style');
  style.textContent = `@page{size:${landscape ? 'landscape' : 'portrait'};margin:10mm}`;
  document.head.append(style);
  render(content, root());
  await Promise.all([...root().querySelectorAll('img')].map((i) => i.decode().catch(() => {})));
  await new Promise((r) => setTimeout(r, 150));
  const clean = () => { render(null, root()); style.remove(); urls.forEach((u) => URL.revokeObjectURL(u)); removeEventListener('afterprint', clean); };
  addEventListener('afterprint', clean);
  window.print();
}

export function PrintDialog({ store, onClose }) {
  const [busy, setBusy] = useState(''), depts = deptMap(store), title = store.show.title;
  const charts = store.list('chart').slice().sort(byOrder), cues = store.list('cue').slice().sort(byPlace), script = theScript(store);
  const [dept, setDept] = useState('');
  async function go(f) { try { await f(); onClose(); } catch (e) { console.error(e); toast('That could not be printed. ' + (e.message || '')); setBusy(''); } }

  const printCharts = () => go(async () => {
    setBusy('Preparing charts…');
    const url = store.show.planFile ? URL.createObjectURL(await getFile(store.id, store.show.planFile)) : null;
    await run(html`${charts.map((c, i) => html`<section class="sheet chart-sheet"><header><b>${i + 1}. ${c.name}</b><span>${c.scene || ''}</span><em>${title}</em></header><${Stage} store=${store} chart=${c} prev=${charts[i - 1]} planUrl=${url} names=${true} />${c.notes && html`<p>${c.notes}</p>`}</section>`)}`, true, url ? [url] : []);
  });
  const printCues = () => go(async () => {
    const rows = cues.filter((c) => !dept || (c.dept === dept && c.kind !== 'note'));
    await run(html`<h1>${title}: ${dept ? depts.get(dept).name + ' cues' : 'cue sheet'}</h1><table class="cue-sheet"><thead><tr><th>Cue</th><th>Page</th><th>Description</th></tr></thead><tbody>${rows.map((c) => html`<tr class=${c.kind}><td><b>${c.joined ? '+ ' : ''}${cueLabel(c, depts)}</b></td><td>${script ? c.page : ''}</td><td>${c.text}</td></tr>`)}</tbody></table>`, false);
  });
  const printBook = () => go(async () => {
    const doc = await loadScript(store.id, script), pages = [], urls = [];
    for (let n = 1; n <= doc.count; n++) {
      setBusy(`Preparing page ${n} of ${doc.count}…`);
      const c = document.createElement('canvas'); await doc.draw(n, c, 1200);
      const u = URL.createObjectURL(await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.85))); urls.push(u);
      const W = 1000, h = W * doc.ratios[n - 1];
      const items = layoutMargin(cues.filter((q) => q.page === n).map((q) => ({ q, want: q.y * h - 14, h: 26 + (q.text ? Math.min(3, Math.ceil(q.text.length / 38)) * 17 : 0) })), h);
      pages.push(html`<section class="sheet book-sheet"><div class="book-page" style=${{ aspectRatio: `${1 + MARGIN} / ${doc.ratios[n - 1]}` }}><img src=${u} style=${{ width: 100 / (1 + MARGIN) + '%' }} />
        <svg viewBox=${`0 0 ${W * (1 + MARGIN)} ${h}`}>${items.map(({ q, top, h: bh }) => { const col = q.kind === 'standby' ? STANDBY : cueColor(q, depts); return html`<g><path d=${`M${(q.x ?? 0.9) * W} ${q.y * h} H${W * 0.985} L${W * 1.012} ${top + 13}`} stroke=${col} stroke-width="1.5" fill="none" /><circle cx=${(q.x ?? 0.9) * W} cy=${q.y * h} r="4" fill=${col} /><foreignObject x=${W * 1.012} y=${top} width=${W * (MARGIN - 0.015)} height=${bh}><div class="book-cue" style=${{ borderColor: col }}><b>${q.joined ? '+ ' : ''}${cueLabel(q, depts)}</b>${q.text && html`<div>${q.text}</div>`}</div></foreignObject></g>`; })}</svg></div></section>`);
    }
    await run(html`${pages}`, false, urls);
  });
  return html`<${Modal} title="Print or save as PDF" onClose=${onClose}><p class="hint">Your browser's print window opens. Choose “Save as PDF” there for a file.</p>
    ${busy ? html`<p role="status">${busy}</p>` : html`<div class="choices">
      <button disabled=${!script} onClick=${printBook}><b>Prompt book</b><span>${script ? 'Every script page with its cues in the margin' : 'Add a script first'}</span></button>
      <button disabled=${!charts.length} onClick=${printCharts}><b>Stage charts</b><span>${charts.length ? `${charts.length} ${charts.length === 1 ? 'page' : 'pages'}, one chart on each` : 'Add a chart first'}</span></button>
      <button disabled=${!cues.length} onClick=${printCues}><b>Cue sheet</b><span>${cues.length ? 'A table of cues in order' : 'Add cues first'}</span></button></div>
      <label class="field"><span>Cue sheet for</span><select value=${dept} onChange=${(e) => setDept(e.target.value)}><option value="">Everyone</option>${[...depts.values()].sort(byOrder).map((d) => html`<option value=${d.id}>${d.name}</option>`)}</select></label>`}<//>`;
}
