// Sounds for the greenroom screen, made here so there is nothing to download. Browsers keep a page silent until someone presses something on it.
let ctx = null;
const make = () => { const A = window.AudioContext || window.webkitAudioContext; if (!ctx && A) try { ctx = new A(); } catch { /* no sound here */ } return ctx; };
/** Whether a sound would be heard now. */
export const audible = () => make()?.state === 'running';
export const unlock = () => make()?.resume().catch(() => {});
const TUNES = { note: [[659, 0], [523, 0.35]], time: [[523, 0], [659, 0.22], [784, 0.44], [1047, 0.66]] };
/** `note` for something new on the screen, `time` for minutes left. */
export function chime(kind) {
  if (!audible()) return;
  for (const [hz, at] of TUNES[kind]) {
    const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + 0.05 + at;
    o.type = 'triangle'; o.frequency.value = hz; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
    o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 1.5);
  }
}
