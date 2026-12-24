import { html, useState, useStore, Field, ask, toast } from './ui.js';
import { api, saveFile, forgetShow } from './store.js';
import { useFileUrl } from './stage.js';
import { pickImage } from './image.js';
import { backup } from './team.js';
import { initials } from './logic.js';

const date = (d, y) => new Date(d + 'T12:00').toLocaleDateString([], { month: 'short', day: 'numeric', ...(y ? { year: 'numeric' } : {}) });
export function runDates({ opens, closes }) {
  if (opens && closes && opens !== closes) return `${date(opens, opens.slice(0, 4) !== closes.slice(0, 4))} – ${date(closes, true)}`;
  return opens || closes ? date(opens || closes, true) : '';
}
export function Poster({ showId, show }) {
  const url = useFileUrl(showId, show.poster);
  return html`<div class="poster">${url ? html`<img src=${url} alt="" />` : html`<b aria-hidden="true">${initials(show.title || '?')}</b>`}</div>`;
}

export function ShowSettings({ store, user, leave }) {
  useStore(store);
  const s = store.show, edit = store.canEdit, owner = store.role === 'owner', save = (patch) => store.mutate([{ id: store.id, type: 'show', patch }]), [busy, setBusy] = useState(false);
  async function picture() { const b = await pickImage(1200); if (b) save({ poster: await saveFile(store.id, b, 'image/jpeg') }); }
  async function destroy() {
    if (!await ask({ title: `Delete ${s.title}?`, body: 'This deletes the script, cues, charts, files, chat and runs for everyone. It cannot be undone. Download a backup first if you might want it.', action: 'Delete show' })) return;
    try { await store.sync(); await api('DELETE', `/shows/${store.id}`); await forgetShow(store.id); leave(); } catch (e) { toast(e.message); }
  }
  async function quit() {
    if (!await ask({ title: 'Leave this show?', body: "You'll need a new invite to come back.", action: 'Leave show' })) return;
    try { await api('DELETE', `/shows/${store.id}/members/${user.id}`); await forgetShow(store.id); leave(); } catch (e) { toast(e.message); }
  }
  const f = (k, label, props = {}) => html`<${Field} label=${label} maxlength="120" disabled=${!edit} value=${s[k]} onSave=${(v) => save({ [k]: v.trim() })} ...${props} />`;
  return html`<div class="settings"><section class="about"><div><${Poster} showId=${store.id} show=${s} />${edit && html`<div class="row"><button onClick=${picture}>${s.poster ? 'Change image' : 'Add an image'}</button>${s.poster && html`<button class="danger-text" onClick=${() => save({ poster: null })}>Remove</button>`}</div>`}</div>
      <div><h2>About the show</h2>${f('title', 'Title', { onSave: (v) => v.trim() && save({ title: v.trim() }) })}${f('theatre', 'Theatre')}${f('director', 'Director')}
        <div class="row2">${f('opens', 'First performance', { type: 'date' })}${f('closes', 'Last performance', { type: 'date' })}</div></div></section>
    <section><h2>Backup</h2><p class="hint">One file with the script, cues, charts and scenes. It doesn't include the Files tab or chat. Restore it from the show list.</p>
      <div class="row"><button disabled=${busy} onClick=${async () => { setBusy(true); await backup(store).catch((e) => toast('The backup failed. ' + e.message)); setBusy(false); }}>Download backup</button></div></section>
    <section><h2>${owner ? 'Delete this show' : 'Leave this show'}</h2>${owner ? html`<p class="hint">Removes it for everyone on the team.</p><div class="row"><button class="danger" onClick=${destroy}>Delete show</button></div>` : html`<p class="hint">Only an owner can delete a show.</p><div class="row"><button onClick=${quit}>Leave show</button></div>`}</section></div>`;
}
