// Picking a picture and cropping it.
import { html, render, useState, useEffect, useRef, Modal, toast, pickFile } from './ui.js';

/** Let someone pick a picture, crop it, and get a JPEG. `max` is the longer side in pixels, `ratio` is width over height. */
export async function pickImage(max, ratio, round) { const f = await pickFile('image/*'); return f && cropImage(f, { max, ratio, round }); }

/** Crop a picture already at hand. Gives a JPEG blob, or null if they close it. */
export async function cropImage(blob, opts) {
  let bitmap; try { bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch { toast("That picture couldn't be read. Try a JPEG or PNG."); return null; }
  return new Promise((ok) => { const el = document.createElement('div'); document.body.append(el); render(html`<${Cropper} bitmap=${bitmap} ...${opts} onDone=${(v) => { render(null, el); el.remove(); ok(v); }} />`, el); });
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
function Cropper({ bitmap: b, max, ratio, round, onDone }) {
  // The frame is `ratio` wide and 1 high. `z` is the picture's scale against just filling it, and x, y is the middle of the frame on the picture, 0 to 1.
  const fill = Math.max(ratio / b.width, 1 / b.height), fit = Math.min(ratio / b.width, 1 / b.height), least = round ? 1 : fit / fill;
  const [v, setRaw] = useState({ z: 1, x: 0.5, y: 0.5 }), canvas = useRef(), touches = useRef(new Map()), now = useRef(v); now.current = v;
  const set = (n) => { const z = clamp(n.z, least, 6), hold = (p, size, room) => { const half = room / (size * fill * z) / 2; return half >= 0.5 ? 0.5 : clamp(p, half, 1 - half); }; const next = { z, x: hold(n.x, b.width, ratio), y: hold(n.y, b.height, 1) }; now.current = next; setRaw(next); };
  const paint = (c, W, back) => {
    const H = Math.round(W / ratio), x = c.getContext('2d'), k = fill * now.current.z * H, w = b.width * k, h = b.height * k; c.width = W; c.height = H;
    x.fillStyle = back; x.fillRect(0, 0, W, H); x.imageSmoothingQuality = 'high'; x.drawImage(b, W / 2 - now.current.x * w, H / 2 - now.current.y * h, w, h);
  };
  useEffect(() => { paint(canvas.current, 800, '#343745'); }, [v]);
  const move = (dx, dy) => { const h = canvas.current.clientHeight, k = fill * now.current.z * h; set({ ...now.current, x: now.current.x - dx / (b.width * k), y: now.current.y - dy / (b.height * k) }); };
  const spread = () => { const [p, q] = touches.current.values(); return Math.hypot(p.clientX - q.clientX, p.clientY - q.clientY); };
  const drag = {
    onPointerDown: (e) => { e.preventDefault(); canvas.current.setPointerCapture(e.pointerId); touches.current.set(e.pointerId, e); },
    onPointerMove: (e) => { const was = touches.current.get(e.pointerId); if (!was) return; const two = touches.current.size === 2, d = two && spread(); touches.current.set(e.pointerId, e); if (two) set({ ...now.current, z: now.current.z * spread() / d }); move((e.clientX - was.clientX) / touches.current.size, (e.clientY - was.clientY) / touches.current.size); },
    onPointerUp: (e) => touches.current.delete(e.pointerId), onPointerCancel: (e) => touches.current.delete(e.pointerId),
    onWheel: (e) => { e.preventDefault(); set({ ...now.current, z: now.current.z * Math.exp(-clamp(e.deltaY, -60, 60) * 0.004) }); },
    onKeyDown: (e) => { const d = { ArrowLeft: [12, 0], ArrowRight: [-12, 0], ArrowUp: [0, 12], ArrowDown: [0, -12] }[e.key]; if (d) { e.preventDefault(); move(...d); } },
  };
  function save() { const c = document.createElement('canvas'), need = 1 / (fill * v.z); paint(c, Math.round(clamp(need * ratio, 160, ratio >= 1 ? max : max * ratio)), '#343745'); c.toBlob((r) => onDone(r), 'image/jpeg', 0.88); }
  return html`<${Modal} title="Crop the picture" onClose=${() => onDone(null)}><canvas ref=${canvas} class=${'cropper' + (round ? ' round' : '')} tabindex="0" role="img" aria-label="Picture. Drag it, or use the arrow keys, to choose what shows." ...${drag}></canvas>
    <label class="field crop-zoom"><span>Zoom</span><input type="range" min=${Math.log(least)} max=${Math.log(6)} step="0.01" value=${Math.log(v.z)} onInput=${(e) => set({ ...now.current, z: Math.exp(Number(e.target.value)) })} /></label><p class="hint">Drag the picture to move it.</p>
    <footer><button onClick=${() => set({ z: 1, x: 0.5, y: 0.5 })}>Reset</button><button class="primary" onClick=${save}>Use picture</button></footer><//>`;
}
