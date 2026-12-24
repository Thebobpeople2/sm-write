import { toast, pickFile } from './ui.js';
/** Let someone pick a picture and get a JPEG blob no larger than it needs to be. `square` crops to the middle. */
export async function pickImage(max, square) {
  const f = await pickFile('image/*'); if (!f) return null;
  try {
    const b = await createImageBitmap(f, { imageOrientation: 'from-image' }), side = Math.min(b.width, b.height), w = square ? side : b.width, h = square ? side : b.height, k = Math.min(1, max / Math.max(w, h));
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    x.drawImage(b, (b.width - w) / 2, (b.height - h) / 2, w, h, 0, 0, c.width, c.height);
    return await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.86));
  } catch { toast("That picture couldn't be read. Try a JPEG or PNG."); return null; }
}
