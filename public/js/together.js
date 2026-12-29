// Which other devices have the same show's Call page open, so two of them can be trusted to move together.
import { html } from './ui.js';

const who = (d, user) => (d.user === user.id ? `your ${d.device}` : `${d.name.split(' ')[0]}'s ${d.device}`);
const listed = (ds, user) => { const mine = ds.slice().sort((a, b) => (b.user === user.id) - (a.user === user.id)), shown = mine.slice(0, 3).map((d) => who(d, user)); return shown.join(', ') + (mine.length > 3 ? ` and ${mine.length - 3} more` : ''); };

/** In one line: connected to whom, or not. `run` is the show being called, `mine` whether this device calls it. */
export function Together({ store, user, run, mine }) {
  const others = store.others || [], on = others.filter((d) => !d.lost), lost = others.filter((d) => d.lost), off = store.status.state === 'offline' || store.status.state === 'signedout';
  const caller = run && !mine && on.find((d) => d.id === run.device);
  const [good, words] = off ? [false, mine ? 'Not connected. Keep calling: other devices catch up when this one is back.' : 'Not connected. This screen may be behind.']
    : run && !mine ? (caller ? [true, `Connected to ${who(caller, user)}`] : [false, `Waiting for ${run.by}'s device. This screen may be behind.`])
    : on.length ? [true, `Connected: ${listed(on, user)}`] : [null, 'No other device connected'];
  if (good === null && !run && !lost.length) return html`<p class="hint">To see the script on another device, open this show's Call page there. It follows this one, and this line says when they're connected.</p>`;
  const gone = !off && !(run && !mine) && lost.length > 0;
  return html`<div class="together" role="status">${!(good === null && gone) && html`<span class=${good ? 'on' : good === false ? 'bad' : ''}><i aria-hidden="true"></i>${words}</span>`}${gone && html`<span class="bad"><i aria-hidden="true"></i>Lost: ${listed(lost, user)}</span>`}</div>`;
}
