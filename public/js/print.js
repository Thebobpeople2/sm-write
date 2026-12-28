import { html, render, useState, useEffect, Modal, toast } from './ui.js';
import { getFile } from './store.js';
import { loadScript } from './doc.js';
import { planOf, Stage } from './stage.js';
import { theScript, deptMap } from './script.js';
import { downloadScript, downloadMarked } from './scriptpdf.js';
import { Overlay, settle, margins, pageTotal } from './overlay.js';
import { Layers, useLayers } from './layers.js';
import { byOrder, scriptOrder, pageRef, cueLabel, isVisible, sceneMarks, numLook, chartName } from './logic.js';

const root = () => document.getElementById('print');
export async function run(content, landscape, urls = []) {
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
  const charts = store.list('chart').slice().sort(byOrder), cues = scriptOrder(store.list('cue')), script = theScript(store);
  const [dept, setDept] = useState(''), [hidden, setHidden] = useLayers(store), mg = margins(store.show), total = pageTotal(mg);
  async function go(f) { try { await f(); onClose(); } catch (e) { console.error(e); toast('That could not be printed. ' + (e.message || '')); setBusy(''); } }

  const printCharts = () => go(async () => {
    setBusy('Preparing charts…');
    const urls = new Map(), file = (c) => planOf(store.show, c)?.file;
    for (const f of new Set(charts.map(file).filter(Boolean))) urls.set(f, URL.createObjectURL(await getFile(store.id, f)));
    await run(html`${charts.map((c, i) => html`<section class="sheet chart-sheet"><header><b>${i + 1}. ${chartName(c, script?.firstPage)}</b><span>${c.scene || ''}</span><em>${title}</em></header><${Stage} store=${store} chart=${c} prev=${charts[i - 1]} planUrl=${urls.get(file(c))} names=${true} />${c.notes && html`<p>${c.notes}</p>`}</section>`)}`, true, [...urls.values()]);
  });
  const printCues = () => go(async () => {
    const rows = cues.filter((c) => (dept ? c.dept === dept && c.kind !== 'note' : isVisible(c, hidden)));
    await run(html`<h1>${title}: ${dept ? depts.get(dept).name + ' cues' : 'cue sheet'}</h1><table class="cue-sheet"><thead><tr><th>Cue</th><th>Page</th><th>Description</th></tr></thead><tbody>${rows.map((c) => html`<tr class=${c.kind}><td><b>${c.joined ? '+ ' : ''}${cueLabel(c, depts)}</b></td><td>${script ? pageRef(c.page, script.firstPage) : ''}</td><td>${c.text}</td></tr>`)}</tbody></table>`, false);
  });
  const printBook = () => go(async () => {
    const doc = await loadScript(store.id, script), pages = [], urls = [];
    for (let n = 1; n <= doc.count; n++) {
      setBusy(`Preparing page ${n} of ${doc.count}…`);
      const c = document.createElement('canvas'); await doc.draw(n, c, 1200);
      const u = URL.createObjectURL(await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.85))); urls.push(u);
      const W = 1000, h = W * doc.ratios[n - 1];
      const placed = settle(cues.filter((q) => q.page === n && isVisible(q, hidden)), depts, mg, doc.ratios[n - 1]), marks = store.list('mark').filter((m) => m.page === n && isVisible(m, hidden)).sort(byOrder);
      pages.push(html`<section class="sheet book-sheet"><div class="book-page" style=${{ aspectRatio: `${total} / ${doc.ratios[n - 1]}` }}><img src=${u} style=${{ left: 100 * mg.l / total + '%', width: 100 / total + '%' }} />
        <${Overlay} ...${{ placed, marks, depts, W, h, mg, look: numLook(store.show), scenes: sceneMarks(store.list('scene')).filter((m) => m.page === n) }} /></div></section>`);
    }
    await run(html`${pages}`, false, urls);
  });
  return html`<${Modal} title="Print or download" onClose=${onClose}><p class="hint">The first two download straight away. For the rest, your browser's print window opens. Choose “Save as PDF” there for a file.</p>
    ${busy ? html`<p role="status">${busy}</p>` : html`<div class="choices">
      <button disabled=${!script} onClick=${() => go(() => downloadMarked(store, script, depts, hidden, (n, all) => setBusy(`Preparing page ${n} of ${all}…`)))}><b>Script with cues (PDF)</b><span>${script ? 'Every page, with the layers you choose' : 'Add a script first'}</span></button>
      <button disabled=${!script} onClick=${() => go(() => downloadScript(store, script))}><b>Script file</b><span>${script ? 'Download the script as it was added, without cues' : 'Add a script first'}</span></button>
      <button disabled=${!script} onClick=${printBook}><b>Print the script with cues</b><span>${script ? 'Every script page, with the layers you choose' : 'Add a script first'}</span></button>
      <button disabled=${!charts.length} onClick=${printCharts}><b>Print stage charts</b><span>${charts.length ? `${charts.length} ${charts.length === 1 ? 'page' : 'pages'}, one chart on each` : 'Add a chart first'}</span></button>
      <button disabled=${!cues.length} onClick=${printCues}><b>Print a cue sheet</b><span>${cues.length ? 'A table of cues in order' : 'Add cues first'}</span></button></div>
      <label class="field"><span>Cue sheet for</span><select value=${dept} onChange=${(e) => setDept(e.target.value)}><option value="">Every layer ticked below</option>${[...depts.values()].sort(byOrder).map((d) => html`<option value=${d.id}>${d.name}</option>`)}</select></label><details class="print-layers" open=${hidden.size > 0}><summary><b>Layers to include</b> <small>${hidden.size ? `${hidden.size} hidden` : 'All'}</small></summary><${Layers} store=${store} hidden=${hidden} setHidden=${setHidden} /></details>`}<//>`;
}
