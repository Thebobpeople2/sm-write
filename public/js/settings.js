import { html, useState, useEffect, useStore, Field, ask, toast } from './ui.js';
import { api, saveFile, getFile, forgetShow } from './store.js';
import { useFileUrl } from './stage.js';
import { pickImage, cropImage } from './image.js';
import { Backups } from './backups.js';
import { ListEditor } from './checklist.js';
import { full } from './access.js';
import { Schedule } from './schedule.js';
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

export function ShowSettings({ store, user, team, at, item, leave }) {
  useStore(store);
  const s = store.show, edit = store.as('settings').canEdit, lists = store.as('todo'), owner = store.role === 'owner', save = (patch) => store.mutate([{ id: store.id, type: 'show', patch }]);
  const POSTER = { max: 1200, ratio: 4 / 3 }, keepPicture = async (b) => { if (b) save({ poster: await saveFile(store.id, b, 'image/jpeg') }); };
  const picture = async () => keepPicture(await pickImage(POSTER.max, POSTER.ratio));
  async function crop() { try { await keepPicture(await cropImage(await getFile(store.id, s.poster), POSTER)); } catch (e) { toast(e.message); } }
  const f = (k, label, props = {}) => html`<${Field} label=${label} maxlength="120" disabled=${!edit} value=${s[k]} onSave=${(v) => save({ [k]: v.trim() })} ...${props} />`;
  const tabs = [...(edit ? [['', 'Details']] : []), ...(lists.canEdit ? [['schedule', 'Schedule'], ['checklists', 'Checklists']] : []), ...(full(store.can) ? [['backups', 'Backups']] : []), ['more', 'More']], on = tabs.some(([k]) => k === (at || '')) ? at || '' : tabs[0][0], sm = team.people.find((p) => p.id === (team.people.some((x) => x.id === s.sm) ? s.sm : team.sm));
  return html`<div class="settings show-settings"><h1>Show settings</h1><nav class="tabs" aria-label="Show settings">${tabs.map(([k, l]) => html`<a href=${`#/show/${store.id}/settings${k && '/' + k}`} aria-current=${k === on ? 'page' : undefined}>${l}</a>`)}</nav>
    ${on === '' && html`<section class="about"><div><${Poster} showId=${store.id} show=${s} />${edit && html`<div class="row"><button onClick=${picture}>${s.poster ? 'Change image' : 'Add an image'}</button>${s.poster && html`<button onClick=${crop}>Crop</button><button class="danger-text" onClick=${() => save({ poster: null })}>Remove</button>`}</div>`}</div>
      <div><h2>About the show</h2>${f('title', 'Title', { onSave: (v) => v.trim() && save({ title: v.trim() }) })}${f('theatre', 'Theatre')}${f('director', 'Director')}
        <div class="row2">${f('opens', 'First performance', { type: 'date' })}${f('closes', 'Last performance', { type: 'date' })}</div></div></section>
      ${edit && html`<section><h2>To-Do lists</h2><label class="field"><span>Stage Manager</span><select value=${sm?.id || ''} onChange=${(e) => save({ sm: e.target.value })}>${!sm && html`<option value="">Connect to choose</option>`}${team.people.map((p) => html`<option value=${p.id}>${p.name}</option>`)}</select></label><p class="hint">Reminders come from them, and people message them when a job is done.</p>
        <label class="check"><input type="checkbox" checked=${!!s.strict} disabled=${!owner} onChange=${(e) => save({ strict: e.target.checked })} />Only let people tick jobs while they are happening</label><p class="hint">Jobs for before the show open when the list starts, intermission jobs when intermission starts, and jobs for after the show when it ends. They close when the list ends, or half an hour after a show that runs late.${owner ? '' : ' Only an owner can change this.'}</p></section>`}`}
    ${on === 'schedule' && html`<${Schedule} store=${lists} />`}
    ${on === 'checklists' && html`<${ListEditor} key=${item} store=${lists} user=${user} team=${team} dayId=${item} />`}
    ${on === 'backups' && html`<${Backups} store=${store} go=${(id) => { location.hash = `/show/${id}/script`; }} />`}
    ${on === 'more' && html`${user.isAdmin && owner && html`<${ExampleBox} store=${store} />`}
    <${LeaveShow} ...${{ store, user, leave }} />`}</div>`;
}

export function LeaveShow({ store, user, leave }) {
  const owner = store.role === 'owner';
  async function destroy() {
    if (!await ask({ title: `Delete ${store.show.title}?`, body: 'This deletes the script, cues, charts, files, chat and runs for everyone. It cannot be undone. Download a backup first if you might want it.', action: 'Delete show' })) return;
    try { await store.sync(); await api('DELETE', `/shows/${store.id}`); await forgetShow(store.id); leave(); } catch (e) { toast(e.message); }
  }
  async function quit() {
    if (!await ask({ title: 'Leave this show?', body: "You'll need a new invite to come back.", action: 'Leave show' })) return;
    try { await api('DELETE', `/shows/${store.id}/members/${user.id}`); await forgetShow(store.id); leave(); } catch (e) { toast(e.message); }
  }
  return html`<section><h2>${owner ? 'Delete this show' : 'Leave this show'}</h2>${owner ? html`<p class="hint">Removes it for everyone on the team.</p><div class="row"><button class="danger" onClick=${destroy}>Delete show</button></div>` : html`<p class="hint">Only an owner can delete a show.</p><div class="row"><button onClick=${quit}>Leave show</button></div>`}</section>`;
}

/** The site admin can offer one show as the example on everyone's show list. */
function ExampleBox({ store }) {
  const [on, setOn] = useState(null), [err, setErr] = useState('');
  useEffect(() => { api('GET', '/example').then((r) => setOn(r.id === store.id)).catch((e) => setErr(e.status === 0 ? 'This needs a connection.' : e.message)); }, []);
  async function set(v) {
    if (v && !await ask({ title: 'Make this the example show?', body: 'Everyone with an account on this site can add their own copy, with the script, cues, scenes and charts. Files, chat, reports and people are not copied. Check that you may share the script with them.', action: 'Make it the example' })) return;
    try { await store.sync(); await api('PUT', `/shows/${store.id}/example`, { on: v }); setOn(v); } catch (e) { toast(e.message); }
  }
  return html`<section><h2>Example show</h2><p class="hint">${err || (on ? 'This is the example on the show list. People get their own copy, so nothing they do changes this one.' : 'Offer this show as the example that anyone on this site can copy from the show list.')}</p>${on != null && html`<div class="row"><button onClick=${() => set(!on)}>${on ? 'Stop using it as the example' : 'Use as the example show'}</button></div>`}</section>`;
}
