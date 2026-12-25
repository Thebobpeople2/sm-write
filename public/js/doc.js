// Opens a script (PDF or text) and draws its pages onto canvases.
import { getFile } from './store.js';
import { paginate } from './logic.js';
import { imagePdf } from './imagepdf.js';

let pdfjs;
async function lib() {
  if (!pdfjs) {
    pdfjs = await import('/vendor/pdfjs/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs';
  }
  return pdfjs;
}
export async function openPdf(blob) {
  const p = await lib(), abs = (d) => `${location.origin}/vendor/pdfjs/${d}/`;
  const task = p.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), cMapUrl: abs('cmaps'), standardFontDataUrl: abs('standard_fonts'), wasmUrl: abs('wasm'), iccUrl: abs('iccs') });
  try { return await task.promise; } catch (e) {
    throw new Error(e?.name === 'PasswordException' ? 'This PDF is password-protected. Save a copy without the password and import that.' : "This file couldn't be read as a PDF.");
  }
}
export async function drawPdfPage(page, canvas, pxWidth) {
  const v = page.getViewport({ scale: pxWidth / page.getViewport({ scale: 1 }).width });
  canvas.width = Math.floor(v.width); canvas.height = Math.floor(v.height);
  const task = page.render({ canvas, viewport: v });
  await task.promise;
}

const docs = new Map();
export function loadScript(showId, script) {
  const key = script.fileId;
  if (!docs.has(key)) {
    docs.clear(); // one script open at a time; PDFs are large
    docs.set(key, build(showId, script).catch((e) => { docs.delete(key); throw e; }));
  }
  return docs.get(key);
}
const build = async (showId, script) => readDoc(await getFile(showId, script.fileId), script.format);
/** Pages of a script from its bytes. */
export async function readDoc(blob, format) {
  if (format === 'text') {
    const pages = paginate(await blob.text());
    return {
      count: pages.length, ratios: pages.map(() => 11 / 8.5),
      draw: async (n, canvas, w) => {
        const h = w * 11 / 8.5, c = canvas.getContext('2d');
        canvas.width = w; canvas.height = h;
        c.fillStyle = '#fff'; c.fillRect(0, 0, w, h);
        c.fillStyle = '#1a1a1a'; c.textBaseline = 'top';
        const left = w * 0.11, size = (w * 0.8) / (72 * 0.6);
        c.font = `${size}px "Courier New", Courier, monospace`;
        pages[n - 1].forEach((l, i) => c.fillText(l, left, h * 0.07 + i * (h * 0.86 / 46)));
        c.fillStyle = '#777'; c.textAlign = 'right';
        c.fillText(String(n), w * 0.92, h * 0.035); c.textAlign = 'left';
      },
    };
  }
  const pdf = await openPdf(blob);
  const ratios = [];
  for (let i = 1; i <= pdf.numPages; i++) { const v = (await pdf.getPage(i)).getViewport({ scale: 1 }); ratios.push(v.height / v.width); }
  return { count: pdf.numPages, ratios, draw: async (n, canvas, w) => drawPdfPage(await pdf.getPage(n), canvas, w) };
}

/** Every line of text on a PDF page, typed notes included, as shares of the page. */
async function linesOf(page) {
  const { Util } = await lib(), v = page.getViewport({ scale: 1 }), out = [];
  const bits = (await page.getTextContent()).items.filter((i) => i.str?.trim()).map((i) => { const [, , c, d, x, y] = Util.transform(v.transform, i.transform); return { t: i.str, x, y, w: i.width, h: Math.hypot(c, d) || i.height }; });
  for (const b of bits.sort((a, c) => a.y - c.y || a.x - c.x)) {
    const l = out.findLast((o) => Math.abs(o.y - b.y) < b.h * 0.35 && b.x >= o.x + o.w - b.h * 0.5 && b.x - o.x - o.w < b.h * 1.2);
    if (l) { l.t += (b.x - l.x - l.w > b.h * 0.12 && !/\s$/.test(l.t) ? ' ' : '') + b.t; l.w = b.x + b.w - l.x; l.h = Math.max(l.h, b.h); } else out.push({ ...b });
  }
  for (const a of await page.getAnnotations()) {
    if (a.subtype !== 'FreeText' || a.hidden) continue;
    const rows = String(a.contentsObj?.str || a.textContent?.join('\n') || '').split(/\r\n?|\n/).filter((r) => r.trim()), [p, q] = [v.convertToViewportPoint(a.rect[0], a.rect[1]), v.convertToViewportPoint(a.rect[2], a.rect[3])];
    const x = Math.min(p[0], q[0]), y = Math.min(p[1], q[1]), h = Math.abs(p[1] - q[1]) / (rows.length || 1);
    rows.forEach((t, i) => out.push({ t, x, y: y + h * (i + 1), w: Math.abs(p[0] - q[0]), h }));
  }
  return out.map((l) => ({ t: l.t, x: l.x / v.width, y: Math.min(1, l.y / v.height), w: l.w / v.width, h: l.h / v.height }));
}
export async function pdfLines(pdf) { const all = []; for (let i = 1; i <= pdf.numPages; i++) all.push(await linesOf(await pdf.getPage(i))); return all; }

/** Redraw a very large PDF as page images, so it can be stored and opened on phones. */
export async function shrinkPdf(pdf, onPage) {
  const out = [], c = document.createElement('canvas');
  for (let n = 1; n <= pdf.numPages; n++) {
    onPage?.(n, pdf.numPages);
    const page = await pdf.getPage(n), v = page.getViewport({ scale: 1 }); await drawPdfPage(page, c, 1500);
    const jpeg = new Uint8Array(await (await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.8))).arrayBuffer());
    out.push({ jpeg, px: c.width, py: c.height, w: v.width, h: v.height }); page.cleanup();
  }
  c.width = c.height = 0;
  return imagePdf(out);
}
