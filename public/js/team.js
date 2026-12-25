import { html, useState, useEffect, useStore, Field, Modal, ask, toast, download } from './ui.js';
import { Avatar, PersonCard } from './profile.js';
import { api, getFile, createShow, saveFile, forgetShow } from './store.js';

export const ROLE = { owner: 'Owner', editor: 'Editor', viewer: 'View only' };

export function LinkBox({ url, note }) {
  const copy = async () => { try { await navigator.clipboard.writeText(url); toast('Link copied.'); } catch { toast('Select the link and copy it.'); } };
  return html`<div class="linkbox"><input readonly aria-label="Link" value=${url} onFocus=${(e) => e.target.select()} /><button class="primary" onClick=${copy}>Copy link</button><p class="hint">${note}</p></div>`;
}

export function Team({ store, user, leave }) {
  useStore(store);
  const [people, setPeople] = useState(null), [err, setErr] = useState(''), [link, setLink] = useState(null), [who, setWho] = useState(null), [roles, setRoles] = useState([]), [giving, setGiving] = useState(null), owner = store.role === 'owner';
  const load = () => api('GET', `/shows/${store.id}/members`).then((r) => { setPeople(r.members); setRoles(r.roles || []); setErr(''); }).catch((e) => setErr(e.status === 0 ? 'The team list needs a connection. Everything else keeps working offline.' : e.message));
  useEffect(() => { load(); }, []);
  const act = async (f) => { try { await f(); await load(); } catch (e) { toast(e.message); } };
  const invite = (role) => act(async () => { const { token } = await api('POST', `/shows/${store.id}/invites`, { role }); setLink({ url: `${location.origin}/#/join/${token}`, note: `Anyone with this link can join as ${role === 'editor' ? 'an editor' : 'view only'}. It works for 14 days.` }); });
  const remove = (p) => act(async () => {
    const self = p.id === user.id;
    if (!await ask({ title: self ? 'Leave this show?' : `Remove ${p.name}?`, body: self ? "You'll need a new invite to come back." : 'They lose access to this show. Their past work stays.', action: self ? 'Leave show' : 'Remove' })) return;
    await api('DELETE', `/shows/${store.id}/members/${p.id}`); if (self) { await forgetShow(store.id); leave(); }
  });
  const named = (ids) => roles.filter((r) => ids.includes(r.id)), target = giving && people?.find((p) => p.id === giving);
  return html`<div class="settings">
    <section><h2>People</h2>
      ${err && html`<p class="hint">${err}</p>`}
      ${people && html`<ul class="people">${people.map((p) => html`<li key=${p.id}><button class="ghost who" onClick=${() => setWho(p.id)}><${Avatar} person=${p} size=${40} /><span><b>${p.name}${p.id === user.id ? ' (you)' : ''}</b><small>${p.email}</small>${p.roles.length > 0 && html`<span class="chips">${named(p.roles).map((r) => html`<i key=${r.id}>${r.name}</i>`)}</span>`}</span></button>
        ${owner && roles.length > 0 && html`<button aria-label=${'Roles for ' + p.name} onClick=${() => setGiving(p.id)}>Roles</button>`}
        ${owner ? html`<select aria-label=${'Access for ' + p.name} value=${p.role} onChange=${(e) => { const role = e.target.value; e.target.value = p.role; act(() => api('PUT', `/shows/${store.id}/members/${p.id}`, { role })); }}>${Object.entries(ROLE).map(([v, l]) => html`<option value=${v}>${l}</option>`)}</select>` : html`<span>${ROLE[p.access]}</span>`}${owner && p.access !== p.role && html`<small class="via">Can edit, as ${named(p.roles).filter((r) => r.access === 'editor').map((r) => r.name).join(', ')}</small>`}
        ${user.isAdmin && p.id !== user.id && html`<button class="ghost" onClick=${() => act(async () => { const { token } = await api('POST', `/users/${p.id}/reset-link`); setLink({ url: `${location.origin}/#/reset/${token}`, note: `Send this only to ${p.name}. It lets them choose a new password and works once, for 2 days.` }); })}>Reset password</button>`}
        ${(owner || p.id === user.id) && html`<button class="danger-text" onClick=${() => remove(p)}>${p.id === user.id ? 'Leave' : 'Remove'}</button>`}</li>`)}</ul>`}
      ${owner && html`<h3>Invite people</h3><div class="row"><button onClick=${() => invite('editor')}>Link for editors</button><button onClick=${() => invite('viewer')}>Link for cast and crew (view only)</button><button class="danger-text" onClick=${() => act(async () => { await api('DELETE', `/shows/${store.id}/invites`); setLink(null); toast('All invite links for this show have stopped working.'); })}>Cancel all links</button></div>`}
      ${link && html`<${LinkBox} ...${link} />`}
    </section>
    ${people && (owner || roles.length > 0) && html`<section><h2>Roles</h2>${owner && html`<p class="hint">Make a role such as Deputy Stage Manager, then give it to people with the Roles button beside their name. Anyone holding a role that can edit is an editor.</p>`}
      <ul class="role-list">${roles.map((r) => html`<li key=${r.id}>${owner ? html`<${RoleRow} role=${r} count=${people.filter((p) => p.roles.includes(r.id)).length} save=${(patch) => act(() => api('PUT', `/shows/${store.id}/roles/${r.id}`, { ...r, ...patch }))} remove=${() => act(async () => { if (await ask({ title: `Delete the role ${r.name}?`, body: 'People who hold it stay on the show, with their own access.', action: 'Delete role' })) await api('DELETE', `/shows/${store.id}/roles/${r.id}`); })} />` : html`<b>${r.name}</b><span>${ROLE[r.access]}</span>`}</li>`)}</ul>
      ${owner && html`<${AddRole} add=${(role) => act(() => api('POST', `/shows/${store.id}/roles`, role))} />`}</section>`}
    ${target && html`<${Modal} title=${`Roles for ${target.name}`} onClose=${() => setGiving(null)}>${roles.map((r) => html`<label class="check" key=${r.id}><input type="checkbox" checked=${target.roles.includes(r.id)} onChange=${(e) => { const next = e.target.checked ? [...target.roles, r.id] : target.roles.filter((x) => x !== r.id); act(() => api('PUT', `/shows/${store.id}/members/${target.id}/roles`, { roles: next })); }} />${r.name}${r.access === 'editor' ? ' (can edit)' : ''}</label>`)}<//>`}
    ${who && html`<${PersonCard} id=${who} me=${user.id} onClose=${() => setWho(null)} />`}</div>`;
}

const AccessSelect = ({ value, onPick, label }) => html`<select aria-label=${label} value=${value} onChange=${(e) => onPick(e.target.value)}><option value="viewer">View only</option><option value="editor">Can edit</option></select>`;
const RoleRow = ({ role, count, save, remove }) => html`<${Field} label=${`Name of ${role.name}`} maxlength="60" value=${role.name} onSave=${(v) => v.trim() && save({ name: v.trim() })} /><${AccessSelect} label=${`What ${role.name} can do`} value=${role.access} onPick=${(access) => save({ access })} /><small>${count} ${count === 1 ? 'person' : 'people'}</small><button class="ghost" aria-label=${`Delete ${role.name}`} onClick=${remove}>✕</button>`;
function AddRole({ add }) {
  const [name, setName] = useState(''), [access, setAccess] = useState('viewer');
  return html`<form class="add" onSubmit=${(e) => { e.preventDefault(); if (name.trim()) { add({ name: name.trim(), access }); setName(''); } }}><input aria-label="New role" placeholder="Add a role" maxlength="60" value=${name} onInput=${(e) => setName(e.target.value)} /><${AccessSelect} label="What the new role can do" value=${access} onPick=${setAccess} /><button disabled=${!name.trim()}>Add role</button></form>`;
}

const toB64 = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1] || ''); r.onerror = () => no(r.error); r.readAsDataURL(blob); });
/** Returns how many locked files had to be left out. */
export async function backup(store, drive = false) {
  const records = [...store.recs.values()].filter((r) => !r.deleted && r.type !== 'folder' && r.type !== 'file').map(({ id, type, data }) => ({ id, type, data })), files = [];
  for (const id of new Set([...store.list('script').map((s) => s.fileId), store.show.planFile, store.show.poster, ...store.list('chart').map((c) => c.plan?.file)].filter(Boolean))) { const b = await getFile(store.id, id); files.push({ id, type: b.type, data: await toB64(b) }); }
  let left = 0;
  if (drive) {
    if (store.list('file').reduce((n, f) => n + (f.size || 0), 0) > 250e6) throw new Error('The Files tab is over 250 MB. Download it from there in parts.');
    for (const { id, locked, ...data } of store.list('folder')) records.push({ id, type: 'folder', data });
    for (const { id, locked, ...data } of store.list('file')) {
      try { const b = await api('GET', `/shows/${store.id}/drive/${id}?download`, null, { raw: true }); files.push({ id: data.fileId, type: data.mime || b.type, data: await toB64(b) }); records.push({ id, type: 'file', data }); } catch (e) { if (e.status !== 403 && e.status !== 404) throw e; left++; }
    }
  }
  download(`${store.show.title} ${new Date().toISOString().slice(0, 10)}.promptcorner`, new Blob([JSON.stringify({ app: 'prompt-corner', version: 1, showId: store.id, records, files })], { type: 'application/json' }));
  return left;
}
export async function restore(file) {
  let b; try { b = JSON.parse(await file.text()); } catch { /* handled below */ }
  if (b?.app !== 'prompt-corner' || !Array.isArray(b.records) || !Array.isArray(b.files)) throw new Error("That isn't a Prompt Corner backup.");
  return copyShow(b.records, ' (restored)', b.files.map((f) => [f.id, async () => new Blob([Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0))], { type: f.type })]));
}
/** A copy of the example show the site admin chose, as this person's own. */
export async function copyExample() {
  const e = await api('GET', '/example/records');
  return copyShow(e.records, ' (example)', e.files.map((id) => [id, () => api('GET', '/example/files/' + id, null, { raw: true })]));
}
export async function copyShow(records, suffix, files) {
  const got = []; for (const [id, load] of files) got.push([id, await load()]); // everything first, so a failure leaves no half-made show
  const title = (records.find((r) => r.type === 'show')?.data.title || 'Show').replace(suffix, ''), store = await createShow(title + suffix), ids = new Map();
  for (const [id, blob] of got) ids.set(id, await saveFile(store.id, blob, blob.type));
  store.mutate(records.map((r) => {
    if (r.type === 'show') { const { title, ...rest } = r.data; return { id: store.id, type: 'show', patch: { ...rest, planFile: ids.get(rest.planFile) || null, poster: ids.get(rest.poster) || null } }; }
    if (r.type === 'chart' && r.data.plan) return { id: r.id, type: 'chart', patch: { ...r.data, plan: ids.has(r.data.plan.file) ? { ...r.data.plan, file: ids.get(r.data.plan.file) } : null } };
    return { id: r.id, type: r.type, patch: r.type === 'script' || r.type === 'file' ? { ...r.data, fileId: ids.get(r.data.fileId) } : r.data };
  }), { undo: false });
  await store.flush();
  return store;
}
