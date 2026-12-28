// Builds a PDF of the script with its cues drawn on, on this device. Works on phones, where printing is awkward.
import { html, render, download } from './ui.js';
import { getFile } from './store.js';
import { loadScript } from './doc.js';
import { imagePdf } from './imagepdf.js';
import { Overlay, settle, margins, pageTotal } from './overlay.js';
import { byOrder, byPlace, isVisible, numLook } from './logic.js';

const CSS = '.lead>path,.lead>.grip{fill:none;stroke-width:1.6;stroke-opacity:.7}.lead>.clear{stroke:none}.lead text{stroke:none}.label-hit,.txt-hit{fill:none;stroke:none}.hl{fill-opacity:.55;mix-blend-mode:multiply}text{white-space:pre}';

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
      render(html`<${Overlay} placed=${settle(on, depts, mg, ratio)} marks=${mk} depts=${depts} W=${612} h=${612 * ratio} mg=${mg} look=${numLook(store.show)} />`, box);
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
