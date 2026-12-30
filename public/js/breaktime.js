// How long this break is. Picked by whoever is calling once it has started. The time counts from when the break began.
import { html, useState, toast } from './ui.js';
import { clock, mmss } from './logic.js';

const hm = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
/** What is kept on the run while it is on a break of a set length, and what clears it. The time is kept in words too, for reminders: the server doesn't know the theatre's time zone. */
export const NO_LENGTH = { breakMins: null, breakEnds: null, breakBack: null, breakName: null };
const lengthOf = (run, mins, name) => { const ends = run.breakAt + mins * 60e3; return { breakMins: mins, breakEnds: ends, breakBack: hm(ends), breakName: name }; };

export function BreakTime({ run, name, edit, save }) {
  const [open, setOpen] = useState(false), [own, setOwn] = useState(''), called = name || 'Break', left = run.breakEnds - Date.now();
  function pick(mins) {
    if (!(mins > 0 && mins <= 240)) return toast('Type a number of minutes, up to 240.');
    if (run.breakAt + mins * 60e3 <= Date.now()) return toast(`${called} has already gone on for ${clock(Date.now() - run.breakAt)}. Pick a longer time.`);
    save(lengthOf(run, mins, called)); setOpen(false); setOwn('');
  }
  if (run.breakEnds && !open) return html`<div class="break-time set" role="group" aria-label="Break length"><div><span>${left > 0 ? `${called} ends in` : `${called} time is up`}</span><b role="timer">${mmss(Math.max(0, Math.ceil(left / 1000)))}</b></div><div><span>Places at</span><b>${hm(run.breakEnds)}</b></div>${edit && html`<button onClick=${() => setOpen(true)}>Change</button>`}</div>`;
  if (!edit) return null;
  return html`<div class="break-time" role="group" aria-label="Break length"><p>How long is ${name ? name.toLowerCase() : 'this break'}? It counts from ${hm(run.breakAt)}, when it started.</p><div class="row">${[10, 15, 20, 30].map((m) => html`<button key=${m} aria-pressed=${run.breakMins === m} onClick=${() => pick(m)}>${m} min</button>`)}</div>
    <form class="row" onSubmit=${(e) => { e.preventDefault(); pick(Math.round(Number(own))); }}><input type="number" min="1" max="240" inputmode="numeric" aria-label="Custom minutes" placeholder="Custom" value=${own} onInput=${(e) => setOwn(e.target.value)} /><button disabled=${!own}>Set minutes</button>${open && html`<button type="button" class="ghost" onClick=${() => setOpen(false)}>Cancel</button>`}</form></div>`;
}
