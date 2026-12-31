// Sounds for the greenroom screen. The built-in ones are made here, so there is nothing to download; people can also record their own. Browsers keep a page silent until someone presses something on it.
let ctx = null;
const make = () => { const A = window.AudioContext || window.webkitAudioContext; if (!ctx && A) try { ctx = new A(); } catch { /* no sound here */ } return ctx; };
/** Whether a sound would be heard now. */
export const audible = () => make()?.state === 'running';
export const unlock = () => Promise.resolve(make()?.resume()).catch(() => {});
// Each note: how high, when, how long it rings, and its shape.
const TUNES = {
  bell: [[880, 0, 1.8]], doorbell: [[659, 0], [523, 0.35]], chime: [[523, 0], [659, 0.22], [784, 0.44], [1047, 0.66]], gong: [[110, 0, 3.5], [165, 0, 3], [277, 0, 2]],
  fanfare: [[523, 0, 0.3, 'sawtooth'], [523, 0.18, 0.3, 'sawtooth'], [523, 0.36, 0.3, 'sawtooth'], [784, 0.54, 1.2, 'sawtooth']], beeps: [[988, 0, 0.18, 'square'], [988, 0.3, 0.18, 'square'], [988, 0.6, 0.18, 'square']], buzzer: [[150, 0, 0.9, 'sawtooth'], [153, 0, 0.9, 'sawtooth']],
};
const kept = new Map();
/** Fetch and keep one of the show's own sounds. `get` gives its bytes. */
export function ready(id, get) {
  if (!make()) return null; if (!kept.has(id)) { const p = get(id).then((b) => b.arrayBuffer()).then((b) => ctx.decodeAudioData(b)); kept.set(id, p); p.catch(() => kept.delete(id)); }
  return kept.get(id);
}
/** Play a sound, from 0 to 100 loud. One that can't be found is a bell instead, so a reminder is never lost. */
export async function play(id, volume = 100, get) {
  if (!id || id === 'none' || !volume || !audible()) return;
  const out = ctx.createGain(); out.gain.value = volume / 100; out.connect(ctx.destination);
  if (!Object.hasOwn(TUNES, id)) try { const s = ctx.createBufferSource(); s.buffer = await ready(id, get); s.connect(out); s.start(); return; } catch { id = 'bell'; }
  for (const [hz, at, long = 1.4, shape = 'triangle'] of TUNES[id]) {
    const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + 0.05 + at, loud = shape === 'triangle' ? 0.6 : 0.25;
    o.type = shape; o.frequency.value = hz; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(loud, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + long);
    o.connect(g).connect(out); o.start(t); o.stop(t + long + 0.1);
  }
}
export const LONGEST = 15; // seconds
/** Any recording as a small plain one that every browser can play, no longer than LONGEST. */
export async function toWav(blob) {
  if (!make()) throw new Error("This browser can't make sounds.");
  let a; try { a = await ctx.decodeAudioData(await blob.arrayBuffer()); } catch { throw new Error("That sound can't be opened. Try an MP3 or WAV file."); }
  const rate = 22050, n = Math.max(1, Math.floor(Math.min(a.duration, LONGEST) * rate)), off = new OfflineAudioContext(1, n, rate), s = off.createBufferSource(); s.buffer = a; s.connect(off.destination); s.start();
  const d = (await off.startRendering()).getChannelData(0), v = new DataView(new ArrayBuffer(44 + n * 2)), word = (at, t) => [...t].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  let top = 0; for (const x of d) top = Math.max(top, Math.abs(x)); const up = top > 0.001 ? 0.95 / top : 1; // quiet recordings are brought up
  word(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); word(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); word(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, d[i] * up)) * 32767, true);
  return new Blob([v.buffer], { type: 'audio/wav' });
}
