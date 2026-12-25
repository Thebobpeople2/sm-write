// The site admin's page: everyone who has signed up, every show, and the site itself.
import { html, useState, useEffect, Modal, Field, ask, toast, download } from './ui.js';
import { api, openAsAdmin, forgetShow } from './store.js';
import { Avatar } from './profile.js';
import { ROLE, LinkBox, RoleBox } from './team.js';
import { csv } from './logic.js';

export const DEFAULT_HOLD = 'Your account has been suspended. Contact the site admin if you think this is a mistake.';
const date = (t) => (t ? new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : ''), num = (n, w) => `${n} ${n === 1 ? w : w === 'person' ? 'people' : w + 's'}`;
const ROLE_CAN = { viewer: 'View only', editor: 'Can edit' };
const ago = (t) => { if (!t) return 'Not seen yet'; const m = (Date.now() - new Date(t)) / 60000; return m < 10 ? 'Here now' : m < 60 ? `${Math.round(m)} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `Last here ${date(t)}`; };
const mb = (b) => (b < 1e5 ? 'under 0.1 MB' : `${(b / 1e6).toFixed(b < 1e7 ? 1 : 0)} MB`);

export function AdminPage({ user, go, start }) {
  const [d, setD] = useState(null), [err, setErr] = useState(''), [tab, setTab] = useState(start === 'roles' ? 'roles' : 'people'), [q, setQ] = useState(''), [who, setWho] = useState(null), [show, setShow] = useState(null);
  const load = () => api('GET', '/admin').then((r) => { setD(r); setErr(''); }).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  const act = async (f, done) => { try { await f(); await load(); if (done) toast(done); return true; } catch (e) { toast(e.message); return false; } };
  if (!d) return html`<main class="page-body"><h1>Admin</h1><p>${err || 'Opening…'}</p></main>`;
  const has = (...t) => t.join(' ').toLowerCase().includes(q.trim().toLowerCase()), name = (id) => d.users.find((u) => u.id === id)?.name, on = (id) => d.members.filter((m) => m.showId === id), of = (id) => d.members.filter((m) => m.userId === id);
  const people = d.users.filter((u) => has(u.name, u.email)), shows = d.shows.filter((s) => has(s.title, ...on(s.id).map((m) => name(m.userId))));
  const open = async (s, tab = 'script') => { try { await openAsAdmin(s); go(`/show/${s.id}/${tab}`); } catch (e) { toast(e.message); } };
  const kill = async (s) => { if (await ask({ title: `Delete ${s.title}?`, body: 'This deletes the script, cues, charts, files, chat, reports and backups for everyone. It cannot be undone.', action: 'Delete show' }) && await act(() => api('DELETE', `/shows/${s.id}`), `${s.title} deleted.`)) { setShow(null); await forgetShow(s.id).catch(() => {}); } };
  const list = () => download('People.csv', new Blob([csv([['Name', 'Email', 'Joined', 'Last here', 'Admin', 'Suspended', 'Shows'], ...d.users.map((u) => [u.name, u.email, date(u.joined), date(u.seen), u.isAdmin ? 'Yes' : '', u.suspended ? 'Yes' : '', of(u.id).map((m) => d.shows.find((s) => s.id === m.showId)?.title).join('; ')])])], { type: 'text/csv' }));
  const person = who && d.users.find((u) => u.id === who), one = show && d.shows.find((s) => s.id === show);
  return html`<main class="page-body admin"><h1>Admin</h1><p class="hint">Only site admins see this page. ${num(d.users.length, 'person')}, ${num(d.shows.length, 'show')}.</p>
    <div class="admin-head"><div class="seg" role="group" aria-label="Admin pages">${[['people', 'People'], ['shows', 'Shows'], ['roles', 'Roles'], ['site', 'Site']].map(([k, l]) => html`<button aria-pressed=${tab === k} onClick=${() => { setTab(k); setQ(''); }}>${l}</button>`)}</div>
      ${(tab === 'people' || tab === 'shows') && html`<input type="search" aria-label=${`Search ${tab}`} placeholder=${`Search ${tab}`} value=${q} onInput=${(e) => setQ(e.target.value)} />`}${tab === 'people' && html`<button onClick=${list}>Download list</button>`}</div>
    ${tab === 'people' && html`<ul class="people">${people.map((u) => html`<li key=${u.id}><button class="ghost who" onClick=${() => setWho(u.id)}><${Avatar} person=${u} size=${40} /><span><b>${u.name}${u.id === user.id ? ' (you)' : ''}</b><small>${u.email}</small><small>Joined ${date(u.joined)}, ${num(of(u.id).length, 'show')}</small></span></button>${u.site.length ? u.site.map((x) => html`<span class="tag">${x}</span>`) : u.isAdmin && html`<span class="tag">Admin</span>`}${u.suspended ? html`<span class="tag warn">Suspended</span>` : html`<small class="seen">${ago(u.seen)}</small>`}<button onClick=${() => setWho(u.id)} aria-label=${`Manage ${u.name}`}>Manage</button></li>`)}</ul>`}
    ${tab === 'shows' && html`<ul class="people">${shows.map((s) => { const m = on(s.id), owners = m.filter((x) => x.role === 'owner').map((x) => name(x.userId)); return html`<li key=${s.id}><span class="who"><span><b>${s.title}</b><small>${owners.length ? `Owned by ${owners.join(', ')}` : 'No owner'}</small><small>${num(m.length, 'person')}, ${num(s.cues, 'cue')}, ${mb(s.bytes)} of files, made ${date(s.made)}</small></span></span><button aria-label=${`Open ${s.title}`} onClick=${() => open(s)}>Open</button><button aria-label=${`Manage ${s.title}`} onClick=${() => setShow(s.id)}>Manage</button></li>`; })}</ul>`}
    ${tab === 'roles' && html`<${Templates} />`}
    ${(tab === 'people' || tab === 'shows') && !(tab === 'people' ? people : shows).length && html`<p class="hint">Nothing matches.</p>`}
    ${tab === 'site' && html`<section><h2>Notice</h2><p class="hint">Shown to everyone at the top of their show list. Leave it empty to show nothing.</p><${Field} label="Notice" area maxlength="400" value=${d.notice} onSave=${(v) => act(() => api('PUT', '/admin/notice', { text: v }), v.trim() ? 'Notice posted.' : 'Notice taken down.')} /></section>
      <section><h2>New accounts</h2><label class="check"><input type="checkbox" checked=${d.signup} onChange=${(e) => act(() => api('PUT', '/admin/signup', { on: e.target.checked }), e.target.checked ? 'Anyone can create an account.' : 'New accounts now need an invite link.')} />Let anyone create an account without an invite link</label></section>
      <section><h2>Two-step sign-in codes</h2><p class="hint">Security keys always work. Email and text codes need a sending service, which you connect with settings on your host. The README lists them.</p><ul class="log"><li>Email codes: <b>${d.codes.email ? 'connected' : 'not connected'}</b></li><li>Text codes: <b>${d.codes.sms ? 'connected' : 'not connected'}</b></li></ul></section>
      <section><h2>Storage</h2><p>The database holds ${mb(d.size)} in all, and ${mb(d.shows.reduce((n, s) => n + s.bytes, 0))} of that is scripts and files. Check your database plan for its limit.</p></section>
      <section><h2>What admins have done</h2>${d.log.length ? html`<ul class="log">${d.log.map((l) => html`<li key=${l.seq}><small>${new Date(l.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}, ${l.who}</small><span>${l.what}</span></li>`)}</ul>` : html`<p class="hint">Nothing yet.</p>`}</section>`}
    ${person && html`<${Person} key=${person.id} ...${{ person, me: user.id, d, act }} close=${() => setWho(null)} />`}
    ${one && html`<${Modal} title=${one.title} onClose=${() => setShow(null)}><p class="hint">You can do anything here that its owner can. Its chat stays private to its team.</p>
      <${Members} rows=${on(one.id).map((m) => ({ ...m, label: name(m.userId) }))} act=${act} />
      <${Add} label="Add someone" options=${d.users.filter((u) => !on(one.id).some((m) => m.userId === u.id)).map((u) => [u.id, `${u.name} (${u.email})`])} add=${(uid, role) => act(() => api('PUT', `/admin/shows/${one.id}/people/${uid}`, { role }))} />
      <footer><button class="danger-text" onClick=${() => kill(one)}>Delete show</button><button onClick=${() => open(one, 'settings')}>Rename or change details</button><button class="primary" onClick=${() => open(one)}>Open</button></footer><//>`}</main>`;
}

const Roles = ({ value, label, onPick }) => html`<select aria-label=${label} value=${value} onChange=${(e) => { const v = e.target.value; e.target.value = value; onPick(v); }}>${Object.entries(ROLE).map(([v, l]) => html`<option value=${v}>${l}</option>`)}</select>`;
const Members = ({ rows, act }) => (rows.length ? html`<ul class="admin-members">${rows.map((m) => html`<li key=${m.showId + m.userId}><span>${m.label}</span><${Roles} value=${m.role} label=${`Access for ${m.label}`} onPick=${(role) => act(() => api('PUT', `/admin/shows/${m.showId}/people/${m.userId}`, { role }))} /><button class="ghost" aria-label=${`Remove ${m.label}`} onClick=${async () => { if (await ask({ title: 'Remove from the show?', body: 'They lose access. Their past work stays.', action: 'Remove' })) act(() => api('DELETE', `/shows/${m.showId}/members/${m.userId}`)); }}>✕</button></li>`)}</ul>` : html`<p class="hint">None.</p>`);
function Add({ label, options, add }) {
  const [id, setId] = useState(''), [role, setRole] = useState('viewer');
  return options.length > 0 && html`<form class="add" onSubmit=${async (e) => { e.preventDefault(); if (id && await add(id, role)) setId(''); }}><select aria-label=${label} value=${id} onChange=${(e) => setId(e.target.value)}><option value="">${label}…</option>${options.map(([v, l]) => html`<option value=${v}>${l}</option>`)}</select><select aria-label="Access to give" value=${role} onChange=${(e) => setRole(e.target.value)}>${Object.entries(ROLE).map(([v, l]) => html`<option value=${v}>${l}</option>`)}</select><button disabled=${!id}>Add</button></form>`;
}

/** Roles that every show can bring in from its Team page. */
function Templates() {
  const [list, setList] = useState(null), [err, setErr] = useState(''), [box, setBox] = useState(null);
  const load = () => api('GET', '/role-templates').then((r) => { setList(r.roles); setErr(''); }).catch((e) => setErr(e.message)); useEffect(() => { load(); }, []);
  const act = async (f) => { try { await f(); await load(); setBox(null); } catch (e) { toast(e.message); } };
  return html`<section><div class="team-head"><h2>Role templates</h2><button class="primary" onClick=${() => setBox({})}>Add roles</button></div><p class="hint">Any show's owner can bring these in from the show's Team page instead of typing them again. Changing one here doesn't change shows that already have it.</p>
    ${err && html`<p class="hint">${err}</p>`}${list && (list.length ? html`<ul class="role-rows">${list.map((r) => html`<li key=${r.id}><span><b>${r.name}</b><small>${ROLE_CAN[r.access]}</small></span><button aria-label=${`Edit ${r.name}`} onClick=${() => setBox(r)}>Edit</button></li>`)}</ul>` : html`<p>No templates yet.</p>`)}
    ${box && html`<${RoleBox} role=${box} many onSave=${(v) => act(() => (box.id ? api('PUT', '/admin/role-templates/' + box.id, v) : api('POST', '/admin/role-templates', v)))} onDelete=${box.id && (() => act(() => api('DELETE', '/admin/role-templates/' + box.id)))} onClose=${() => setBox(null)} />`}</section>`;
}

/** Suspending someone, with the words they will see. */
function Suspend({ person: u, onSave, onClose }) {
  const [t, setT] = useState(u.suspendNote || DEFAULT_HOLD);
  return html`<${Modal} title=${u.suspended ? `Message to ${u.name}` : `Suspend ${u.name}?`} onClose=${onClose}><form onSubmit=${(e) => { e.preventDefault(); onSave(t.trim()); }}><p>${u.suspended ? 'They see this when they sign in.' : 'They can still sign in, but all they see is this message. Their shows and work stay.'}</p>
    <label class="field"><span>Message they see</span><textarea autofocus rows="5" maxlength="1000" value=${t} onInput=${(e) => setT(e.target.value)}></textarea></label><footer><button type="button" onClick=${onClose}>Cancel</button><button class=${u.suspended ? 'primary' : 'danger'}>${u.suspended ? 'Save message' : 'Suspend'}</button></footer></form><//>`;
}

function Person({ person: u, me, d, act, close }) {
  const [link, setLink] = useState(''), [holding, setHolding] = useState(false), locked = u.site.length > 0 && u.id !== me, self = u.id === me, title = (id) => d.shows.find((s) => s.id === id)?.title || 'Show', mine = d.members.filter((m) => m.userId === u.id), put = (b, done) => act(() => api('PUT', `/admin/users/${u.id}`, b), done);
  const reset = () => act(async () => { const { token } = await api('POST', `/users/${u.id}/reset-link`); setLink(`${location.origin}/#/reset/${token}`); });
  const suspend = (suspendNote) => put({ suspended: true, suspendNote }, u.suspended ? 'Message saved.' : `${u.name} is suspended.`).then((ok) => ok && setHolding(false));
  async function noTwoStep() { if (await ask({ title: `Turn off two-step sign-in for ${u.name}?`, body: 'Do this if they lost their key or phone. Check that it is really them first. Their password alone will sign them in.', action: 'Turn it off' })) act(() => api('POST', `/admin/users/${u.id}/two-step-off`), 'Two-step sign-in is off for them.'); }
  async function makeAdmin() { if (await ask(u.isAdmin ? { title: `Stop ${u.name} being an admin?`, body: 'They keep their account and shows.', action: 'Remove admin' } : { title: `Make ${u.name} a site admin?`, body: 'They could open, change and delete every show and every account, including yours.', action: 'Make admin' })) put({ isAdmin: !u.isAdmin }); }
  async function kill() {
    if (!await ask({ title: `Delete the account of ${u.name}?`, body: 'It cannot be undone. Their work on shared shows stays, and shows only they owned pass to you. Shows already saved on their device can still be read there.', action: 'Delete account' })) return;
    let kept = 0; if (await act(async () => { ({ kept } = await api('DELETE', `/admin/users/${u.id}`)); })) { close(); toast(`${u.name} deleted.${kept ? ` You now own ${num(kept, 'show')} of theirs.` : ''}`); }
  }
  return html`<${Modal} title=${u.name} onClose=${close}>${u.site.length > 0 && html`<p class="chips">${u.site.map((x) => html`<i>${x}</i>`)}</p>`}${u.suspended && html`<div class="held-note"><b>Suspended</b><p>${u.suspendNote || DEFAULT_HOLD}</p><div class="row"><button onClick=${() => setHolding(true)}>Edit message</button><button onClick=${() => put({ suspended: false }, `${u.name} can use the site again.`)}>Let back in</button></div></div>`}<${Field} disabled=${locked} label="Name" maxlength="80" value=${u.name} onSave=${(v) => put({ name: v }, 'Saved.')} /><${Field} disabled=${locked} label="Email, used to sign in" type="email" maxlength="200" value=${u.email} onSave=${(v) => put({ email: v }, 'Saved.')} />
    <p class="hint">Joined ${date(u.joined)}. ${ago(u.seen)}.</p><h3>Shows</h3><${Members} rows=${mine.map((m) => ({ ...m, label: title(m.showId) }))} act=${act} />
    <${Add} label="Add to a show" options=${d.shows.filter((s) => !mine.some((m) => m.showId === s.id)).map((s) => [s.id, s.title])} add=${(sid, role) => act(() => api('PUT', `/admin/shows/${sid}/people/${u.id}`, { role }))} />
    <h3>Account</h3>${locked ? html`<p class="hint">Only the site's owner can change this account.</p>` : html`<div class="row"><button onClick=${reset}>Password reset link</button><button onClick=${() => act(() => api('POST', `/admin/users/${u.id}/sign-out`), self ? 'Your other devices were signed out.' : `${u.name} was signed out everywhere.`)}>${self ? 'Sign out my other devices' : 'Sign out everywhere'}</button>
      ${!self && html`${u.twoStep && html`<button onClick=${noTwoStep}>Turn off two-step sign-in</button>`}<button onClick=${makeAdmin}>${u.isAdmin ? 'Remove admin' : 'Make admin'}</button>${!u.suspended && html`<button class="danger-text" onClick=${() => setHolding(true)}>Suspend</button>`}<button class="danger-text" onClick=${kill}>Delete account</button>`}</div>`}
    ${holding && html`<${Suspend} person=${u} onSave=${suspend} onClose=${() => setHolding(false)} />`}
    ${link && html`<${LinkBox} url=${link} note=${`Send this only to ${u.name}. It works once, for 2 days.`} />`}<//>`;
}
