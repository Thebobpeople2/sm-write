// Builds a PDF of the script with its cues drawn on, on this device. Works on phones, where printing is awkward.
import { html, render, download } from './ui.js';
import { getFile } from './store.js';
import { loadScript } from './doc.js';
import { Overlay, settle, margins, pageTotal } from './overlay.js';
import { byOrder, byPlace, isVisible } from './logic.js';

const CSS = '.lead>path,.lead>.grip{fill:none;stroke-width:1.6;stroke-opacity:.7}.lead>.clear{stroke:none}.lead text{stroke:none}.label-hit,.txt-hit{fill:none;stroke:none}.hl{fill-opacity:.55;mix-blend-mode:multiply}text{white-space:pre}';

/** pages: [{ jpeg: Uint8Array, px, py, w, h }], w and h in points. */
export function imagePdf(pages) {
  const enc = new TextEncoder(), parts = [], at = []; let size = 0;
  const put = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); size += b.length; };
  const obj = (n, body, stream) => { at[n] = size; put(`${n} 0 obj\n${body}\n`); if (stream) { put('stream\n'); put(stream); put('\nendstream\n'); } put('endobj\n'); };
  put('%PDF-1.4\n');
  obj(1, '<</Type/Catalog/Pages 2 0 R>>');
  obj(2, `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`);
  pages.forEach((p, i) => {
    const n = 3 + i * 3, w = p.w.toFixed(2), h = p.h.toFixed(2), draw = enc.encode(`q ${w} 0 0 ${h} 0 0 cm /I Do Q`);
    obj(n, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${w} ${h}]/Resources<</XObject<</I ${n + 2} 0 R>>>>/Contents ${n + 1} 0 R>>`);
    obj(n + 1, `<</Length ${draw.length}>>`, draw);
    obj(n + 2, `<</Type/XObject/Subtype/Image/Width ${p.px}/Height ${p.py}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${p.jpeg.length}>>`, p.jpeg);
  });
  const xref = size, count = 3 + pages.length * 3;
  put(`xref\n0 ${count}\n0000000000 65535 f \n${at.slice(1).map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size ${count}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}

export async function downloadMarked(store, script, depts, hidden, onPage) {
  const doc = await loadScript(store.id, script), mg = margins(store.show), total = pageTotal(mg), W = 1300, out = [];
  const cues = store.list('cue').slice().sort(byPlace).filter((c) => isVisible(c, hidden)), marks = store.list('mark').slice().sort(byOrder).filter((m) => isVisible(m, hidden));
  for (let n = 1; n <= doc.count; n++) {
    onPage?.(n, doc.count);
    const ratio = doc.ratios[n - 1], page = document.createElement('canvas'); await doc.draw(n, page, W);
    const c = document.createElement('canvas'); c.width = Math.round(W * total); c.height = Math.round(W * ratio);
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(page, mg.l * W, 0, W, c.height);
    const on = cues.filter((q) => q.page === n), mk = marks.filter((m) => m.page === n);
    if (on.length || mk.length) {
      const box = document.createElement('div');
      // Drawn at 612 wide so the line weights match the screen, then scaled up.
      render(html`<${Overlay} placed=${settle(on, depts, mg, ratio)} marks=${mk} depts=${depts} W=${612} h=${612 * ratio} mg=${mg} />`, box);
      const svg = box.querySelector('svg'); svg.setAttribute('width', c.width); svg.setAttribute('height', c.height);
      const st = document.createElementNS('http://www.w3.org/2000/svg', 'style'); st.textContent = CSS; svg.prepend(st);
      const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg)); await img.decode();
      x.globalCompositeOperation = 'multiply'; x.drawImage(img, 0, 0, c.width, c.height); render(null, box);
    }
    const jpeg = new Uint8Array(await (await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.82))).arrayBuffer());
    out.push({ jpeg, px: c.width, py: c.height, w: 612 * total, h: 612 * ratio });
    page.width = c.width = 0; // phones run out of canvas memory otherwise
  }
  download(`${store.show.title} script with cues.pdf`, imagePdf(out));
}
export async function downloadScript(store, script) {
  const b = await getFile(store.id, script.fileId);
  download(`${store.show.title} script.${script.format === 'pdf' ? 'pdf' : 'txt'}`, b);
}
