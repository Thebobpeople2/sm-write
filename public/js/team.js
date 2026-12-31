import { html, useState, useEffect, useRef, useStore, Modal, ask, toast, download } from './ui.js';
import { Avatar, PersonCard } from './profile.js';
import { AREAS, EVERYTHING, LOOK, NOTHING, canWords } from './access.js';
import { api, getFile, createShow, saveFile, forgetShow } from './store.js';


export function LinkBox({ url, note }) {
  const copy = async () => { try { await navigator.clipboard.writeText(url); toast('Link copied.'); } catch { toast('Select the link and copy it.'); } };
  return html`<div class="linkbox"><input readonly aria-label="Link" value=${url} onFocus=${(e) => e.target.select()} /><button class="primary" onClick=${copy}>Copy link</button>${note && html`<p class="hint">${note}</p>`}</div>`;
}

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export function Team({ store, user, leave }) {
  useStore(store);
  const [people, setPeople] = useState(null), [err, setErr] = useState(''), [who, setWho] = useState(null), [roles, setRoles] = useState([]), [open, setOpen] = useState(null), owner = store.role === 'owner';
  const line = useRef(Promise.resolve()), waiting = useRef(0), turn = useRef(0);
  const load = () => { const mine = turn.current; return api('GET', `/shows/${store.id}/members`).then((r) => { if (mine !== turn.current) return; setPeople(r.members); setRoles(r.roles || []); setErr(''); }).catch((e) => setErr(e.status === 0 ? 'The team list needs a connection. Everything else keeps working offline.' : e.message)); };
  useEffect(() => { load(); }, []);
  const act = async (f) => { try { await f(); await load(); return true; } catch (e) { toast(e.message); return false; } }, close = () => setOpen(null);
  // Shown at once and sent in order, so ticking several boxes quickly keeps them all.
  const give = (p, ids) => {
    setPeople((all) => all.map((x) => (x.id === p.id ? { ...x, roles: ids } : x))); waiting.current++; turn.current++;
    line.current = line.current.then(async () => { try { await api('PUT', `/shows/${store.id}/members/${p.id}/roles`, { roles: ids }); } catch (e) { toast(e.message); } if (!--waiting.current) await load(); });
  };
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
        <small class="access">${p.owner ? 'Owner' : p.roles.length ? '' : 'No role yet, so they see nothing'}</small>${owner && html`<button aria-label=${'Manage ' + p.name} onClick=${() => setOpen({ person: p.id })}>Manage</button>`}</li>`; })}</ul>`}</section>
    ${people && (owner || roles.length > 0) && html`<section class="team-roles"><div class="team-head"><h2>Roles</h2>${owner && html`<button onClick=${() => setOpen({ templates: true })}>Add from templates</button><button onClick=${() => setOpen({ role: {} })}>Add a role</button>`}</div>
      ${roles.length ? html`<ul class="role-rows">${roles.map((r) => html`<li key=${r.id}><span><b>${r.name}</b><small>${canWords(r.can)}. ${count(people.filter((p) => p.roles.includes(r.id)).length, 'person', 'people')}</small></span>${owner && html`<button aria-label=${`Edit ${r.name}`} onClick=${() => setOpen({ role: r })}>Edit</button>`}</li>`)}</ul>` : html`<p class="hint">No roles yet. Add one, such as Assistant Stage Manager, choose what it can see and change, then give it to people with Manage.</p>`}</section>`}
    <${ViewerLinks} store=${store} />
    ${target && html`<${Modal} title=${target.name} onClose=${close}><p class="hint">${target.email}</p>${fixed && html`<p class="hint">This is the site owner. Only they can change their access or leave.</p>`}
      <label class="check"><input type="checkbox" disabled=${fixed} checked=${target.owner} onChange=${(e) => { const on = e.target.checked; e.target.checked = target.owner; act(() => api('PUT', `/shows/${store.id}/members/${target.id}`, { role: on ? 'owner' : 'member' })); }} /><span>Owner<small>Can do everything, including managing the team and deleting the show.</small></span></label>
      ${!target.owner && !target.roles.length && html`<p class="hint">${target.name} has no role, so they can't see anything on this show. Choose one or more below.</p>`}
      <h3>Roles</h3>${roles.length ? roles.map((r) => html`<label class="check" key=${r.id}><input type="checkbox" checked=${target.roles.includes(r.id)} onChange=${(e) => { give(target, e.target.checked ? [...target.roles, r.id] : target.roles.filter((x) => x !== r.id)); }} /><span>${r.name}<small>${canWords(r.can)}</small></span></label>`) : html`<p class="hint">This show has no roles yet. Close this and choose Add a role.</p>`}
      ${!fixed && html`<${PinBox} key=${target.id} person=${target} store=${store} onDone=${load} />`}
      <footer>${!fixed && html`<button class="danger-text" onClick=${() => remove(target)}>${target.id === user.id ? 'Leave show' : 'Remove from show'}</button>`}<button class="primary" onClick=${close}>Done</button></footer><//>`}
    ${open?.invite && html`<${Invite} store=${store} roles=${roles} onClose=${close} />`}
    ${open?.role && html`<${RoleBox} role=${open.role} onClose=${close} onSave=${async (v) => { if (await act(() => (open.role.id ? api('PUT', `/shows/${store.id}/roles/${open.role.id}`, v) : api('POST', `/shows/${store.id}/roles`, v)))) close(); }}
      onDelete=${open.role.id && (async () => { if (await ask({ title: `Delete the role ${open.role.name}?`, body: 'People who hold it stay on the show, but lose what this role let them see.', action: 'Delete role' }) && await act(() => api('DELETE', `/shows/${store.id}/roles/${open.role.id}`))) close(); })} />`}
    ${open?.templates && html`<${FromTemplates} have=${roles} admin=${user.isAdmin} onClose=${close} add=${async (ids) => { if (await act(() => api('POST', `/shows/${store.id}/roles/import`, { ids }))) { close(); toast(`${count(ids.length, 'role', 'roles')} added.`); } }} />`}
    ${who && html`<${PersonCard} id=${who} me=${user.id} onClose=${() => setWho(null)} />`}</div>`;
}

/** A number for the lock on the greenroom screen. It is kept scrambled, so it can be changed but not looked up. */
function PinBox({ person, store, onDone }) {
  const [pin, setPin] = useState(''), [said, setSaid] = useState(''), [busy, setBusy] = useState(false);
  const send = async (v) => { if (busy) return; setBusy(true); try { await api('PUT', `/shows/${store.id}/members/${person.id}/pin`, { pin: v }); await onDone(); setSaid(v ? `Saved. ${person.name}'s number is ${v}. Tell them now, as it can't be shown again.` : 'Removed.'); setPin(''); } catch (e) { setSaid(e.status === 0 ? 'Not saved. This needs a connection.' : e.message); } setBusy(false); };
  const any = () => { let n; do { n = crypto.getRandomValues(new Uint32Array(1))[0]; } while (n >= 4294000000); setPin(String(n % 1e6).padStart(6, '0')); };
  return html`<h3>Greenroom screen password</h3><p class="hint">${person.pin ? 'They have one. Type a new number to change it.' : 'A number that opens the lock on the greenroom screen, with the Control Panel. It works there whatever their role. Six numbers or more is safest.'}</p>
    <form class="add pin" onSubmit=${(e) => { e.preventDefault(); send(pin); }}><input aria-label="Number password" inputmode="numeric" autocomplete="off" pattern="[0-9]{4,8}" maxlength="8" placeholder="4 to 8 numbers" value=${pin} onInput=${(e) => { setPin(e.target.value.replace(/\D/g, '')); e.target.value = e.target.value.replace(/\D/g, ''); }} /><button type="button" onClick=${any}>Make one up</button><button class="primary" disabled=${busy || pin.length < 4}>Save number</button></form>
    <p role="status">${said}</p>${person.pin && html`<button class="danger-text" disabled=${busy} onClick=${() => send(null)}>Remove number</button>`}`;
}

/** The two roles any show can use without making them first. */
const USUAL = [['editor', 'Editor', 'Can change everything'], ['viewer', 'Viewer', 'Can see everything']];
export const roleChoices = (roles) => [...roles.map((r) => [r.id, r.name]), ...USUAL.filter(([, n]) => !roles.some((r) => r.name === n)).map(([v, n, about]) => [v, `${n} (${about.toLowerCase()})`]), ['none', 'No role yet']];
function Invite({ store, roles, onClose }) {
  const choices = roleChoices(roles), [role, setRole] = useState(''), [link, setLink] = useState(null), run = async (f) => { try { await f(); } catch (e) { toast(e.message); } }, r = roles.find((x) => x.id === role);
  const make = (e) => { e.preventDefault(); run(async () => { const { token } = await api('POST', `/shows/${store.id}/invites`, { role }); setLink({ url: `${location.origin}/#/join/${token}`, note: role === 'none' ? "Anyone with this link can join. They see nothing until you give them a role. It works for 14 days." : `Anyone with this link joins as ${choices.find(([v]) => v === role)[1].split(' (')[0]}. It works for 14 days.` }); }); };
  return html`<${Modal} title="Invite people" onClose=${onClose}><form onSubmit=${make}><p>They make an account, and join this show with the role you choose.</p><label class="field"><span>Role</span><select required value=${role} onChange=${(e) => { setRole(e.target.value); setLink(null); }}><option value="" disabled>Choose a role</option>${choices.map(([v, l]) => html`<option value=${v}>${l}</option>`)}</select></label>${r && html`<p class="hint">${canWords(r.can)}.</p>`}
    ${link ? html`<${LinkBox} ...${link} />` : html`<button class="primary" disabled=${!role}>Make a link</button>`}</form><footer><button class="danger-text" onClick=${() => run(async () => { await api('DELETE', `/shows/${store.id}/invites`); setLink(null); toast('All invite links for this show have stopped working.'); })}>Cancel all invite links</button></footer><//>`;
}

const START = [['Everything', EVERYTHING], ['See everything', LOOK], ['To-Do only', { ...NOTHING, todo: 1 }], ['Nothing', NOTHING]];
/** Make or change a role. With `many`, several new ones can be typed at once. */
export function RoleBox({ role, many, onSave, onDelete, onClose }) {
  const [name, setName] = useState(role.name || ''), [can, setCan] = useState(role.can || NOTHING);
  return html`<${Modal} title=${role.id ? role.name : many ? 'Add roles' : 'Add a role'} onClose=${onClose}><form onSubmit=${(e) => { e.preventDefault(); if (name.trim()) onSave({ name: name.trim(), can }); }}>
    <label class="field"><span>${many && !role.id ? 'Names. Put commas between several.' : 'Name'}</span><input autofocus required maxlength=${many && !role.id ? 1000 : 60} placeholder=${role.id ? '' : 'Assistant Stage Manager'} value=${name} onInput=${(e) => setName(e.target.value)} /></label>
    <fieldset class="can"><legend>What it can do</legend><div class="row starts-from"><span>Set all to</span>${START.map(([l, c]) => html`<button type="button" aria-pressed=${AREAS.every(([k]) => can[k] === c[k])} onClick=${() => setCan(c)}>${l}</button>`)}</div>
    ${AREAS.map(([k, label, levels]) => html`<label key=${k}><span>${label}</span><select value=${can[k]} onChange=${(e) => setCan({ ...can, [k]: Number(e.target.value) })}>${levels.map((l, i) => html`<option value=${i}>${l}</option>`)}</select></label>`)}</fieldset>
    ${can.call > 0 && !can.script && html`<p class="hint">The Call page shows the script and its cues to whoever can open it.</p>`}${can.settings > 0 && ['script', 'charts', 'call', 'todo'].some((k) => can[k] < 2) && html`<p class="hint">Backups hold the whole show, so only roles that can change everything can open them.</p>`}
    <footer>${onDelete && html`<button type="button" class="danger-text" onClick=${onDelete}>Delete</button>`}<button class="primary">${role.id ? 'Save' : 'Add'}</button></footer></form><//>`;
}

function FromTemplates({ have, admin, add, onClose }) {
  const [list, setList] = useState(null), [err, setErr] = useState(''), [picked, setPicked] = useState(new Set()), held = new Set(have.map((r) => r.name.toLowerCase()));
  useEffect(() => { api('GET', '/role-templates').then((r) => setList(r.roles)).catch((e) => setErr(e.message)); }, []);
  const free = (list || []).filter((r) => !held.has(r.name.toLowerCase())), toggle = (id) => { const n = new Set(picked); n.has(id) ? n.delete(id) : n.add(id); setPicked(n); };
  return html`<${Modal} title="Add from templates" onClose=${onClose}>${err ? html`<p>${err}</p>` : list && (!list.length ? html`<p>There are no role templates yet.${admin ? html` <a href="#/admin/roles">Add some in the admin panel</a>.` : ' The site admin can add some.'}</p>` : !free.length ? html`<p>This show already has all of them.</p>`
    : html`${free.length > 1 && html`<button class="ghost" onClick=${() => setPicked(new Set(picked.size === free.length ? [] : free.map((r) => r.id)))}>${picked.size === free.length ? 'Clear' : 'Select all'}</button>`}<div class="picks">${free.map((r) => html`<label class="check" key=${r.id}><input type="checkbox" checked=${picked.has(r.id)} onChange=${() => toggle(r.id)} /><span>${r.name}<small>${canWords(r.can)}</small></span></label>`)}</div>
      <footer><button class="primary" disabled=${!picked.size} onClick=${() => add([...picked])}>${picked.size ? `Add ${count(picked.size, 'role', 'roles')}` : 'Add'}</button></footer>`)}<//>`;
}

const LINKS = { details: ['Show details', '#/details/', 'A screen for the greenroom. It shows the time, and while you are calling, the run time, act, scene and about how long until the next one. Put your own text and sounds on it from the Control Panel, on the Call tab. The lock in its corner opens the Control Panel there, for people with a number password. Set those with Manage, above.'], files: ['Files only', '#/files/', 'Opens the Files tab, to view and download. Items marked Team only stay hidden.'], script: ['Script only', '#/read/', 'Opens the script to read.'] };
/** Links for people without an account. Each shows its one thing and nothing else of the show. */
export function ViewerLinks({ store, only }) {
  const [d, setD] = useState(null), [err, setErr] = useState(''), owner = store.role === 'owner';
  const load = () => api('GET', `/shows/${store.id}/share`).then((r) => { setD({ files: r.token, script: r.script, details: r.details, cues: r.scriptCues }); setErr(''); }).catch((e) => setErr(e.status === 0 ? 'Connect to see the viewer links.' : e.message)); useEffect(() => { load(); }, []);
  async function set(kind, on) {
    if (d[kind] && !await ask(on ? { title: 'Replace this link?', body: 'The current link stops working for everyone who has it.', action: 'Replace link' } : { title: 'Turn off this link?', body: 'It stops working for everyone who has it.', action: 'Turn off' })) return;
    try { await api('POST', `/shows/${store.id}/share`, { on, kind }); await load(); } catch (e) { toast(e.message); }
  }
  const card = (k) => { const [name, path, about] = LINKS[k], on = d[k]; return html`<div class="viewer-link" key=${k}><div class="team-head"><h3>${name}</h3><span class="tag">${on ? 'On' : 'Off'}</span>${owner && !on && html`<button aria-label=${`Turn on the ${k} link`} onClick=${() => set(k, true)}>Turn on</button>`}</div><p class="hint">${about}</p>
      ${on && html`<${LinkBox} url=${location.origin + '/' + path + on} />`}
      ${on && k === 'details' && html`<h4>Control Panel for your phone</h4><${LinkBox} url=${`${location.origin}/#/control/${on}`} note="It opens with a number password." />`}
      ${on && k === 'script' && html`<label class="check"><input type="checkbox" disabled=${!owner} checked=${d.cues} onChange=${async (e) => { try { await api('PUT', `/shows/${store.id}/share`, { cues: e.target.checked }); } catch (x) { toast(x.message); } load(); }} />Show the cues and markings on it</label>`}
      ${on && owner && html`<div class="row"><button class="ghost" onClick=${() => set(k, true)}>Replace link</button><button class="danger-text" aria-label=${`Turn off the ${k} link`} onClick=${() => set(k, false)}>Turn off</button></div>`}</div>`; };
  return html`<section class="viewer-links"><h2>Viewer links</h2><p class="hint">${err || (only ? 'Anyone with this link can see these files without an account, and nothing else of the show.' : 'Anyone with one of these can look without an account. They see that one thing, and nothing else of the show.')}</p>${d && (only ? [only] : ['details', 'script', 'files']).map(card)}</section>`;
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
    if (r.type === 'day') { const { went, open, ...data } = r.data; return { id: r.id, type: 'day', patch: data }; }
    if (r.type === 'show') { const { title, sm, todo, board, ...all } = r.data, rest = Object.fromEntries(Object.entries(all).filter(([k]) => !k.startsWith('snd:'))); // recorded sounds stay with the show they were made for
      return { id: store.id, type: 'show', patch: { ...rest, planFile: ids.get(rest.planFile) || null, poster: ids.get(rest.poster) || null } }; }
    if (r.type === 'chart' && r.data.plan) return { id: r.id, type: 'chart', patch: { ...r.data, plan: ids.has(r.data.plan.file) ? { ...r.data.plan, file: ids.get(r.data.plan.file) } : null } };
    return { id: r.id, type: r.type, patch: r.type === 'script' || r.type === 'file' ? { ...r.data, fileId: ids.get(r.data.fileId) } : r.data };
  }), { undo: false });
  await store.flush();
  return store;
}
