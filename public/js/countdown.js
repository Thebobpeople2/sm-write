// Countdowns while calling: each is put on the script, and starts with its GO.
import { html, } from './ui.js';
import { mmss } from './logic.js';

/** list: [{ key, label, ends }]. One that has run out stays for a minute, counting up. */
export function Counts({ list, now, onStop }) {
  const live = list.filter((c) => now - c.ends < 60000).sort((a, b) => a.ends - b.ends);
  return live.length > 0 && html`<ul class="counts">${live.map((c) => { const left = Math.ceil((c.ends - now) / 1000), over = left <= 0; return html`<li key=${c.key} class=${over ? 'over' : left <= 5 ? 'soon' : ''}><span>${c.label}</span><b role="timer">${over ? `Time  +${mmss(-left)}` : mmss(left)}</b>${onStop && html`<button aria-label=${`Stop the countdown ${c.label}`} onClick=${() => onStop(c.key)}>✕</button>`}</li>`; })}</ul>`;
}
