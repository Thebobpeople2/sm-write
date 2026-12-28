import { html, useState, useEffect, useStore, Modal, ask, toast, download } from './ui.js';
import { Avatar, PersonCard } from './profile.js';
import { api, getFile, createShow, saveFile, forgetShow } from './store.js';

export const ROLE = { owner: 'Owner', editor: 'Editor', viewer: 'View only' };

export function LinkBox({ url, note }) {
  const copy = async () => { try { await navigator.clipboard.writeText(url); toast('Link copied.'); } catch { toast('Select the link and copy it.'); } };
  return html`<div class="linkbox"><input readonly aria-label="Link" value=${url} onFocus=${(e) => e.target.select()} /><button class="primary" onClick=${copy}>Copy link</button>${note && html`<p class="hint">${note}</p>`}</div>`;
}

const CAN = { viewer: 'View only', editor: 'Can edit' };
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export function Team({ store, user, leave }) {
  useStore(store);
  const [people, setPeople] = useState(null), [err, setErr] = useState(''), [who, setWho] = useState(null), [roles, setRoles] = useState([]), [open, setOpen] = useState(null), owner = store.role === 'owner';
  const load = () => api('GET', `/shows/${store.id}/members`).then((r) => { setPeople(r.members); setRoles(r.roles || []); setErr(''); }).catch((e) => setErr(e.status === 0 ? 'The team list needs a connection. Everything else keeps working offline.' : e.message));
  useEffect(() => { load(); }, []);
  const act = async (f) => { try { await f(); await load(); return true; } catch (e) { toast(e.message); return false; } }, close = () => setOpen(null);
  const named = (ids) => roles.filter((r) => ids.includes(r.id)), target = open?.person && people?.find((p) => p.id === open.person), fixed = target?.site.length > 0 && target.id !== user.id;
  const remove = async (p) => {
    const self = p.id === user.id;
    if (!await ask({ title: self ? 'Leave this show?' : `Remove ${p.name}?`, body: self ? "You'll need a new invite to come back." : 'They lose access to this show. Their past work stays.', action: self ? 'Leave show' : 'Remove' })) return;
    if (!await act(() => api('DELETE', `/shows/${store.id}/members/${p.id}`))) return;
    close(); if (self) { await forgetShow(store.id); leave(); }
  };
  return html`<div class="settings team">
    <section><div class="team-head"><h2>People${people ? html` <small>${people.length}</small>` : ''}</h2>${owner && html`<button class="primary" onClick=${() => setOpen({ invite: true })}>Invite people</button>`}</div>
      ${err && html`<p class="hint">${err}</p>`}
      ${people && html`<ul class="people">${people.map((p) => { const tags = [...new Set([...p.site, ...named(p.roles).map((r) => r.name)])]; return html`<li key=${p.id}><button class="ghost who" onClick=${() => setWho(p.id)}><${Avatar} person=${p} size=${40} /><span><b>${p.name}${p.id === user.id ? ' (you)' : ''}</b>${tags.length > 0 && html`<span class="chips">${tags.map((t) => html`<i key=${t}>${t}</i>`)}</span>`}</span></button>
        <small class="access">${ROLE[p.access]}</small>${owner && html`<button aria-label=${'Manage ' + p.name} onClick=${() => setOpen({ person: p.id })}>Manage</button>`}</li>`; })}</ul>`}</section>
    ${people && (owner || roles.length > 0) && html`<section><div class="team-head"><h2>Roles</h2>${owner && html`<button onClick=${() => setOpen({ templates: true })}>Add from templates</button><button onClick=${() => setOpen({ role: {} })}>Add a role</button>`}</div>
      ${roles.length ? html`<ul class="role-rows">${roles.map((r) => html`<li key=${r.id}><span><b>${r.name}</b><small>${CAN[r.access]}, ${count(people.filter((p) => p.roles.includes(r.id)).length, 'person', 'people')}</small></span>${owner && html`<button aria-label=${`Edit ${r.name}`} onClick=${() => setOpen({ role: r })}>Edit</button>`}</li>`)}</ul>` : html`<p class="hint">No roles yet. Add one, such as Deputy Stage Manager, then give it to people with Manage.</p>`}</section>`}
    <${ViewerLinks} store=${store} />
    ${target && html`<${Modal} title=${target.name} onClose=${close}><p class="hint">${target.email}</p>${fixed && html`<p class="hint">This is the site owner. Only they can change their access or leave.</p>`}
      <label class="field"><span>Access</span><select disabled=${fixed} aria-label=${'Access for ' + target.name} value=${target.role} onChange=${(e) => { const role = e.target.value; e.target.value = target.role; act(() => api('PUT', `/shows/${store.id}/members/${target.id}`, { role })); }}>${Object.entries(ROLE).map(([v, l]) => html`<option value=${v}>${l}</option>`)}</select></label>
      ${target.access !== target.role && html`<p class="hint">Can edit, as ${named(target.roles).filter((r) => r.access === 'editor').map((r) => r.name).join(', ')}.</p>`}
      <h3>Roles</h3>${roles.length ? roles.map((r) => html`<label class="check" key=${r.id}><input type="checkbox" checked=${target.roles.includes(r.id)} onChange=${(e) => { const next = e.target.checked ? [...target.roles, r.id] : target.roles.filter((x) => x !== r.id); act(() => api('PUT', `/shows/${store.id}/members/${target.id}/roles`, { roles: next })); }} />${r.name}${r.access === 'editor' ? ' (can edit)' : ''}</label>`) : html`<p class="hint">This show has no roles yet.</p>`}
      <footer>${!fixed && html`<button class="danger-text" onClick=${() => remove(target)}>${target.id === user.id ? 'Leave show' : 'Remove from show'}</button>`}<button class="primary" onClick=${close}>Done</button></footer><//>`}
    ${open?.invite && html`<${Invite} store=${store} onClose=${close} />`}
    ${open?.role && html`<${RoleBox} role=${open.role} onClose=${close} onSave=${async (v) => { if (await act(() => (open.role.id ? api('PUT', `/shows/${store.id}/roles/${open.role.id}`, v) : api('POST', `/shows/${store.id}/roles`, v)))) close(); }}
      onDelete=${open.role.id && (async () => { if (await ask({ title: `Delete the role ${open.role.name}?`, body: 'People who hold it stay on the show, with their own access.', action: 'Delete role' }) && await act(() => api('DELETE', `/shows/${store.id}/roles/${open.role.id}`))) close(); })} />`}
    ${open?.templates && html`<${FromTemplates} have=${roles} admin=${user.isAdmin} onClose=${close} add=${async (ids) => { if (await act(() => api('POST', `/shows/${store.id}/roles/import`, { ids }))) { close(); toast(`${count(ids.length, 'role', 'roles')} added.`); } }} />`}
    ${who && html`<${PersonCard} id=${who} me=${user.id} onClose=${() => setWho(null)} />`}</div>`;
}

function Invite({ store, onClose }) {
  const [link, setLink] = useState(null), run = async (f) => { try { await f(); } catch (e) { toast(e.message); } };
  const make = (role) => run(async () => { const { token } = await api('POST', `/shows/${store.id}/invites`, { role }); setLink({ url: `${location.origin}/#/join/${token}`, note: `Anyone with this link can join as ${role === 'editor' ? 'an editor' : 'view only'}. It works for 14 days.` }); });
  return html`<${Modal} title="Invite people" onClose=${onClose}><p>They make an account, and join this show.</p><div class="choices"><button onClick=${() => make('editor')}><b>Link for editors</b><small>They can change the script, cues, charts and files.</small></button><button onClick=${() => make('viewer')}><b>Link for view only</b><small>They can see the whole show and tick off their checklist jobs, but change nothing else.</small></button></div>
    ${link && html`<${LinkBox} ...${link} />`}<footer><button class="danger-text" onClick=${() => run(async () => { await api('DELETE', `/shows/${store.id}/invites`); setLink(null); toast('All invite links for this show have stopped working.'); })}>Cancel all invite links</button></footer><//>`;
}

/** Make or change a role. With `many`, several new ones can be typed at once. */
export function RoleBox({ role, many, onSave, onDelete, onClose }) {
  const [name, setName] = useState(role.name || ''), [access, setAccess] = useState(role.access || 'viewer');
  return html`<${Modal} title=${role.id ? role.name : many ? 'Add roles' : 'Add a role'} onClose=${onClose}><form onSubmit=${(e) => { e.preventDefault(); if (name.trim()) onSave({ name: name.trim(), access }); }}>
    <label class="field"><span>${many && !role.id ? 'Names. Put commas between several.' : 'Name'}</span><input autofocus required maxlength=${many && !role.id ? 1000 : 60} placeholder=${role.id ? '' : 'Deputy Stage Manager'} value=${name} onInput=${(e) => setName(e.target.value)} /></label>
    <label class="field"><span>What it can do</span><select value=${access} onChange=${(e) => setAccess(e.target.value)}><option value="viewer">View only</option><option value="editor">Can edit</option></select></label>
    <footer>${onDelete && html`<button type="button" class="danger-text" onClick=${onDelete}>Delete</button>`}<button class="primary">${role.id ? 'Save' : 'Add'}</button></footer></form><//>`;
}

function FromTemplates({ have, admin, add, onClose }) {
  const [list, setList] = useState(null), [err, setErr] = useState(''), [picked, setPicked] = useState(new Set()), held = new Set(have.map((r) => r.name.toLowerCase()));
  useEffect(() => { api('GET', '/role-templates').then((r) => setList(r.roles)).catch((e) => setErr(e.message)); }, []);
  const free = (list || []).filter((r) => !held.has(r.name.toLowerCase())), toggle = (id) => { const n = new Set(picked); n.has(id) ? n.delete(id) : n.add(id); setPicked(n); };
  return html`<${Modal} title="Add from templates" onClose=${onClose}>${err ? html`<p>${err}</p>` : list && (!list.length ? html`<p>There are no role templates yet.${admin ? html` <a href="#/admin/roles">Add some in the admin panel</a>.` : ' The site admin can add some.'}</p>` : !free.length ? html`<p>This show already has all of them.</p>`
    : html`${free.length > 1 && html`<button class="ghost" onClick=${() => setPicked(new Set(picked.size === free.length ? [] : free.map((r) => r.id)))}>${picked.size === free.length ? 'Clear' : 'Select all'}</button>`}<div class="picks">${free.map((r) => html`<label class="check" key=${r.id}><input type="checkbox" checked=${picked.has(r.id)} onChange=${() => toggle(r.id)} />${r.name}${r.access === 'editor' ? ' (can edit)' : ''}</label>`)}</div>
      <footer><button class="primary" disabled=${!picked.size} onClick=${() => add([...picked])}>${picked.size ? `Add ${count(picked.size, 'role', 'roles')}` : 'Add'}</button></footer>`)}<//>`;
}

const LINKS = { files: ['Files only', '#/files/', 'Opens the Files tab, to view and download. Items marked Team only stay hidden.'], script: ['Script only', '#/read/', 'Opens the script to read.'] };
/** Links for people without an account. Each shows its one thing and nothing else of the show. */
export function ViewerLinks({ store, only }) {
  const [d, setD] = useState(null), [err, setErr] = useState(''), owner = store.role === 'owner';
  const load = () => api('GET', `/shows/${store.id}/share`).then((r) => { setD({ files: r.token, script: r.script, cues: r.scriptCues }); setErr(''); }).catch((e) => setErr(e.status === 0 ? 'Connect to see the viewer links.' : e.message)); useEffect(() => { load(); }, []);
  async function set(kind, on) {
    if (d[kind] && !await ask(on ? { title: 'Replace this link?', body: 'The current link stops working for everyone who has it.', action: 'Replace link' } : { title: 'Turn off this link?', body: 'It stops working for everyone who has it.', action: 'Turn off' })) return;
    try { await api('POST', `/shows/${store.id}/share`, { on, kind }); await load(); } catch (e) { toast(e.message); }
  }
  const card = (k) => { const [name, path, about] = LINKS[k], on = d[k]; return html`<div class="viewer-link" key=${k}><div class="team-head"><h3>${name}</h3><span class="tag">${on ? 'On' : 'Off'}</span>${owner && !on && html`<button aria-label=${`Turn on the ${k} link`} onClick=${() => set(k, true)}>Turn on</button>`}</div><p class="hint">${about}</p>
      ${on && html`<${LinkBox} url=${location.origin + '/' + path + on} />`}
      ${on && k === 'script' && html`<label class="check"><input type="checkbox" disabled=${!owner} checked=${d.cues} onChange=${async (e) => { try { await api('PUT', `/shows/${store.id}/share`, { cues: e.target.checked }); } catch (x) { toast(x.message); } load(); }} />Show the cues and markings on it</label>`}
      ${on && owner && html`<div class="row"><button class="ghost" onClick=${() => set(k, true)}>Replace link</button><button class="danger-text" aria-label=${`Turn off the ${k} link`} onClick=${() => set(k, false)}>Turn off</button></div>`}</div>`; };
  return html`<section class="viewer-links"><h2>Viewer links</h2><p class="hint">${err || (only ? 'Anyone with this link can see these files without an account, and nothing else of the show.' : 'Anyone with one of these can look without an account. They see that one thing, and nothing else of the show.')}</p>${d && (only ? [only] : ['script', 'files']).map(card)}</section>`;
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
  download(`${store.show.title} ${new Date().toISOString().slice(0, 10)}.smwrite`, new Blob([JSON.stringify({ app: 'prompt-corner', version: 1, showId: store.id, records, files })], { type: 'application/json' }));
  return left;
}
export async function restore(file) {
  let b; try { b = JSON.parse(await file.text()); } catch { /* handled below */ }
  if (b?.app !== 'prompt-corner' || !Array.isArray(b.records) || !Array.isArray(b.files)) throw new Error("That isn't an SM Write backup.");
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
    if (r.type === 'show') { const { title, sm, todo, ...rest } = r.data; return { id: store.id, type: 'show', patch: { ...rest, planFile: ids.get(rest.planFile) || null, poster: ids.get(rest.poster) || null } }; }
    if (r.type === 'chart' && r.data.plan) return { id: r.id, type: 'chart', patch: { ...r.data, plan: ids.has(r.data.plan.file) ? { ...r.data.plan, file: ids.get(r.data.plan.file) } : null } };
    return { id: r.id, type: r.type, patch: r.type === 'script' || r.type === 'file' ? { ...r.data, fileId: ids.get(r.data.fileId) } : r.data };
  }), { undo: false });
  await store.flush();
  return store;
}
