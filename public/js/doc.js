// Opens a script (PDF or text) and draws its pages onto canvases.
import { getFile } from './store.js';
import { paginate } from './logic.js';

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
async function build(showId, script) {
  const blob = await getFile(showId, script.fileId);
  if (script.format === 'text') {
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
