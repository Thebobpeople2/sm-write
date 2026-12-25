// Countdowns while calling: started by a GO, or by hand from the Countdown button.
import { html, useState, Modal } from './ui.js';
import { mmss, parseTimer } from './logic.js';

/** list: [{ key, label, ends }]. One that has run out stays for a minute, counting up. */
export function Counts({ list, now, onStop }) {
  const live = list.filter((c) => now - c.ends < 60000).sort((a, b) => a.ends - b.ends);
  return live.length > 0 && html`<ul class="counts">${live.map((c) => { const left = Math.ceil((c.ends - now) / 1000), over = left <= 0; return html`<li key=${c.key} class=${over ? 'over' : left <= 5 ? 'soon' : ''}><span>${c.label}</span><b role="timer">${over ? `Time  +${mmss(-left)}` : mmss(left)}</b>${onStop && html`<button aria-label=${`Stop the countdown ${c.label}`} onClick=${() => onStop(c.key)}>✕</button>`}</li>`; })}</ul>`;
}
const QUICK = [['Half hour', 1800], ['Fifteen', 900], ['Five', 300]], SHORT = [10, 20, 30, 60, 120];
export function CountdownBox({ onStart, onClose }) {
  const [t, setT] = useState(''), [label, setLabel] = useState(''), secs = parseTimer(t)?.secs, go = (s, l) => { onStart(s, l); onClose(); };
  return html`<${Modal} title="Start a countdown" onClose=${onClose}><div class="row">${SHORT.map((s) => html`<button onClick=${() => go(s, label.trim() || 'Countdown')}>${mmss(s)}</button>`)}</div><div class="row">${QUICK.map(([l, s]) => html`<button onClick=${() => go(s, l)}>${l} ${mmss(s)}</button>`)}</div>
    <form onSubmit=${(e) => { e.preventDefault(); if (secs) go(secs, label.trim() || 'Countdown'); }}><div class="row2"><label class="field"><span>Time, such as 25 or 1:30</span><input inputmode="text" value=${t} onInput=${(e) => setT(e.target.value)} /></label><label class="field"><span>What for (optional)</span><input maxlength="60" value=${label} onInput=${(e) => setLabel(e.target.value)} /></label></div><footer><button class="primary" disabled=${!secs}>Start</button></footer></form><//>`;
}
