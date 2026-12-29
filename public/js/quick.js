// Quick messages: one press tells the whole team, such as Half hour or Places.
import { html, useState, Modal, toast } from './ui.js';
import { api } from './store.js';
import { uid } from './logic.js';

const USUAL = ['Half hour', 'Fifteen minutes', 'Five minutes', 'Places', 'Hold, please', 'Back in five minutes', 'Intermission is over. Places for the next act.'];
const people = (n) => `${n} ${n === 1 ? 'person' : 'people'}`;

/** The button, for whoever may call the show. */
export function QuickMessage({ store, ...props }) {
  const [open, setOpen] = useState(false);
  return store.canEdit && html`<button ...${props} onClick=${() => setOpen(true)}>Quick message</button>${open && html`<${Box} store=${store} onClose=${() => setOpen(false)} />`}`;
}

function Box({ store, onClose }) {
  const list = Array.isArray(store.show.quick) ? store.show.quick : USUAL, [own, setOwn] = useState(''), [busy, setBusy] = useState(false), [said, setSaid] = useState(null), [editing, setEditing] = useState(null);
  async function send(body, typed) {
    if (busy || !body.trim()) return;
    setBusy(true); setSaid(null);
    try { const r = await api('POST', `/shows/${store.id}/quick`, { id: uid(), body }); setSaid({ body, ...r }); if (typed) setOwn(''); } catch (e) { setSaid({ error: e.status === 0 ? 'Not sent. This needs a connection.' : e.message }); }
    setBusy(false);
  }
  const save = (e) => { e.preventDefault(); store.mutate([{ id: store.id, type: 'show', patch: { quick: [...new Set(editing.split('\n').map((l) => l.trim().slice(0, 180)).filter(Boolean))].slice(0, 20) } }], { undo: false }); setEditing(null); toast('Quick messages saved.'); };
  if (editing !== null) return html`<${Modal} title="Edit quick messages" onClose=${onClose}><form onSubmit=${save}><label class="field"><span>One message on each line, for everyone who calls this show</span><textarea autofocus rows="9" value=${editing} onInput=${(e) => setEditing(e.target.value)}></textarea></label>
    <footer><button type="button" onClick=${() => setEditing(USUAL.join('\n'))}>Use the usual ones</button><button type="button" onClick=${() => setEditing(null)}>Cancel</button><button class="primary">Save</button></footer></form><//>`;
  return html`<${Modal} title="Quick message" onClose=${onClose}><p class="hint">One press sends it to everyone on the show, as a notification and in the show's chat.</p>
    <div class="quick-msgs">${list.map((m) => html`<button key=${m} disabled=${busy} onClick=${() => send(m)}>${m}</button>`)}</div>
    <form class="add" onSubmit=${(e) => { e.preventDefault(); send(own, true); }}><input aria-label="Your own message" placeholder="Or type your own" maxlength="180" value=${own} onInput=${(e) => setOwn(e.target.value)} /><button class="primary" disabled=${busy || !own.trim()}>Send</button></form>
    <div role="status">${busy ? html`<p>Sending…</p>` : said && (said.error ? html`<p class="error">${said.error}</p>` : html`<p><b>“${said.body}” sent.</b> ${said.reached ? `It went to the phones or computers of ${people(said.reached)}.` : 'Nobody could be sent a notification, so it is only in the chat.'}</p>${said.missed.length > 0 && html`<p class="hint">No notification for ${said.missed.join(', ')}. They need to turn notifications on in their profile.</p>`}`)}</div>
    <footer><button onClick=${() => setEditing(list.join('\n'))}>Edit messages</button></footer><//>`;
}
