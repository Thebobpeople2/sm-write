// A page of someone's own, such as a portrait PDF, to put people and set on.
import { html, useState, useRef, useEffect, Modal, pickFile, toast } from './ui.js';
import { saveFile } from './store.js';
import { openPdf, drawPdfPage } from './doc.js';

const jpeg = (c) => new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("That page couldn't be drawn."))), 'image/jpeg', 0.88));
export function ChartPdf({ store, chart, onClose }) {
  const s = store.show, own = !!chart?.plan?.file, [src, setSrc] = useState(null), [page, setPage] = useState(1), [scope, setScope] = useState(own ? 'one' : 'all'), [how, setHow] = useState('page'), [busy, setBusy] = useState(''), look = useRef();
  useEffect(() => () => src?.pdf?.loadingTask?.destroy?.(), [src]);
  async function pick() {
    const f = await pickFile('application/pdf,image/png,image/jpeg,image/webp'); if (!f) return; setBusy('Reading the file…');
    try { if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) { const pdf = await openPdf(f); setSrc({ pdf, name: f.name, count: pdf.numPages }); } else setSrc({ image: await createImageBitmap(f), name: f.name, count: 1 }); setPage(1); } catch (e) { toast(e.message || "That file couldn't be read."); }
    setBusy('');
  }
  async function draw(canvas, max) { // `max` is the longer side; large enough to stay sharp when zoomed
    if (src.pdf) { const p = await src.pdf.getPage(page), v = p.getViewport({ scale: 1 }); return drawPdfPage(p, canvas, Math.round(v.height > v.width ? max * v.width / v.height : max)); }
    const b = src.image, k = Math.min(1, max / Math.max(b.width, b.height)), c = canvas.getContext('2d'); canvas.width = b.width * k; canvas.height = b.height * k; c.fillStyle = '#fff'; c.fillRect(0, 0, canvas.width, canvas.height); c.drawImage(b, 0, 0, canvas.width, canvas.height);
  }
  useEffect(() => { let live = true; if (src) (async () => { const c = document.createElement('canvas'); await draw(c, 700); if (live) look.current?.replaceChildren(c); })().catch((e) => toast(e.message)); return () => { live = false; }; }, [src, page]);
  async function use() {
    setBusy('Adding it…');
    try {
      const c = document.createElement('canvas'); await draw(c, 3800); const file = await saveFile(store.id, await jpeg(c), 'image/jpeg'), ratio = c.height / c.width, whole = how === 'page', opacity = whole ? 1 : 0.6;
      if (scope === 'one') store.mutate([{ id: chart.id, type: 'chart', patch: { plan: { file, ratio, w: s.width, x: 0, y: 0, opacity, page: whole } } }]);
      else store.mutate([{ id: store.id, type: 'show', patch: { planFile: file, planRatio: ratio, planW: s.width, planX: 0, planY: 0, planOpacity: opacity, planPage: whole } }, ...(own ? [{ id: chart.id, type: 'chart', patch: { plan: null } }] : [])]);
      onClose();
    } catch (e) { toast(e.message); setBusy(''); }
  }
  const drop = () => { store.mutate(own ? [{ id: chart.id, type: 'chart', patch: { plan: null } }] : [{ id: store.id, type: 'show', patch: { planFile: null } }]); toast('Taken off. Undo brings it back.'); onClose(); };
  const radio = (name, value, set, k, l) => html`<label class="check"><input type="radio" name=${name} checked=${value === k} onChange=${() => set(k)} />${l}</label>`;
  return html`<${Modal} title="Your own page" onClose=${onClose}>${!src ? html`<p class="hint">Use a PDF or picture as the chart, upright or sideways. You can place people and set on it, and zoom in.</p>
      <div class="row"><button class="primary" disabled=${!!busy} onClick=${pick}>${busy || 'Choose a PDF or picture'}</button>${(own || s.planFile) && html`<button class="danger-text" onClick=${drop}>${own ? 'Take it off this chart' : 'Take it off every chart'}</button>`}</div>`
    : html`<div class="page-look" ref=${look}></div>${src.count > 1 && html`<label class="field"><span>Page, 1 to ${src.count}</span><input type="number" min="1" max=${src.count} value=${page} onChange=${(e) => setPage(Math.min(src.count, Math.max(1, Math.round(Number(e.target.value)) || 1)))} /></label>`}
      <div class="picks" role="group" aria-label="How to show it">${radio('how', how, setHow, 'page', 'Show the whole page')}${radio('how', how, setHow, 'under', 'Put it under the stage drawing')}</div>
      ${chart && html`<div class="picks" role="group" aria-label="Where to use it">${radio('scope', scope, setScope, 'all', 'Every chart')}${radio('scope', scope, setScope, 'one', 'This chart only')}</div>`}
      <footer><button disabled=${!!busy} onClick=${pick}>Choose another</button><button class="primary" disabled=${!!busy} onClick=${use}>${busy || 'Use this page'}</button></footer>`}<//>`;
}
