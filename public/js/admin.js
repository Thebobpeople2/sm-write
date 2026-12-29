// The site admin's page: everyone who has signed up, every show, and the site itself.
import { html, useState, useEffect, Modal, Field, ask, toast, download } from './ui.js';
import { api, openAsAdmin, forgetShow } from './store.js';
import { Avatar, dmWith } from './profile.js';
import { LinkBox, RoleBox, roleChoices } from './team.js';
import { canWords } from './access.js';
import { csv } from './logic.js';

export const DEFAULT_HOLD = 'Your account has been suspended. If you think this is a mistake, you can appeal below.';
const date = (t) => (t ? new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : ''), num = (n, w) => `${n} ${n === 1 ? w : w === 'person' ? 'people' : w + 's'}`;
const ago = (t) => { if (!t) return 'Not seen yet'; const m = (Date.now() - new Date(t)) / 60000; return m < 10 ? 'Here now' : m < 60 ? `${Math.round(m)} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `Last here ${date(t)}`; };
const mb = (b) => (b < 1e5 ? 'under 0.1 MB' : `${(b / 1e6).toFixed(b < 1e7 ? 1 : 0)} MB`);

const TABS = [['people', 'People'], ['shows', 'Shows'], ['roles', 'Role templates'], ['site', 'Site settings']];
const standing = (u) => (u.isOwner ? 'Site owner' : u.isAdmin ? 'Site admin' : '');

export function AdminPage({ user, go, at }) {
  const tab = TABS.some(([k]) => k === at) ? at : 'people', [d, setD] = useState(null), [err, setErr] = useState(''), [q, setQ] = useState(''), [who, setWho] = useState(null), [show, setShow] = useState(null);
  const load = () => api('GET', '/admin').then((r) => { setD(r); setErr(''); }).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []); useEffect(() => { setQ(''); setWho(null); setShow(null); }, [tab]);
  const act = async (f, done) => { try { await f(); await load(); if (done) toast(done); return true; } catch (e) { toast(e.message); return false; } };
  const top = html`<h1>Admin panel</h1><nav class="tabs" aria-label="Admin panel">${TABS.map(([k, l]) => html`<a href=${'#/admin/' + k} aria-current=${tab === k ? 'page' : undefined}>${l}</a>`)}</nav>`;
  if (!d) return html`<main class="page-body admin">${top}${tab === 'roles' ? html`<${Templates} />` : html`<p class="hint">${err || 'Opening…'}</p>`}</main>`;
  const has = (...t) => t.join(' ').toLowerCase().includes(q.trim().toLowerCase()), name = (id) => d.users.find((u) => u.id === id)?.name, on = (id) => d.members.filter((m) => m.showId === id), of = (id) => d.members.filter((m) => m.userId === id);
  const people = d.users.filter((u) => has(u.name, u.email)), shows = d.shows.filter((s) => has(s.title, ...on(s.id).map((m) => name(m.userId))));
  const open = async (s, tab = 'script') => { try { await openAsAdmin(s); go(`/show/${s.id}/${tab}`); } catch (e) { toast(e.message); } };
  const kill = async (s) => { if (await ask({ title: `Delete ${s.title}?`, body: 'This deletes the script, cues, charts, files, chat, reports and backups for everyone. It cannot be undone.', action: 'Delete show' }) && await act(() => api('DELETE', `/shows/${s.id}`), `${s.title} deleted.`)) { setShow(null); await forgetShow(s.id).catch(() => {}); } };
  const list = () => download('People.csv', new Blob([csv([['Name', 'Email', 'Joined', 'Last here', 'Admin', 'Suspended', 'Shows'], ...d.users.map((u) => [u.name, u.email, date(u.joined), date(u.seen), standing(u), u.suspended ? 'Yes' : '', of(u.id).map((m) => d.shows.find((s) => s.id === m.showId)?.title).join('; ')])])], { type: 'text/csv' }));
  const person = who && d.users.find((u) => u.id === who), one = show && d.shows.find((s) => s.id === show), listing = tab === 'people' ? people : shows;
  return html`<main class="page-body admin">${top}
    ${(tab === 'people' || tab === 'shows') && html`<div class="admin-head"><input type="search" aria-label=${`Search ${tab}`} placeholder=${tab === 'people' ? `Search ${num(d.users.length, 'person')}` : `Search ${num(d.shows.length, 'show')}`} value=${q} onInput=${(e) => setQ(e.target.value)} />${tab === 'people' && html`<button onClick=${list}>Download list</button>`}</div>`}
    ${tab === 'people' && html`<ul class="people">${people.map((u) => html`<li key=${u.id}><button class="ghost who" aria-label=${`Manage ${u.name}`} onClick=${() => setWho(u.id)}><${Avatar} person=${u} size=${40} /><span class="grow"><b>${u.name}${u.id === user.id ? ' (you)' : ''}</b><small>${u.email}</small></span><span class="state">${standing(u) && html`<b>${standing(u)}</b>`}${u.suspended ? html`<em>${u.appeal === 'pending' ? 'Suspended, appealing' : 'Suspended'}</em>` : html`<small>${ago(u.seen)}</small>`}</span><span class="more" aria-hidden="true">›</span></button></li>`)}</ul>`}
    ${tab === 'shows' && html`<ul class="people">${shows.map((s) => { const m = on(s.id), owners = m.filter((x) => x.owner).map((x) => name(x.userId)); return html`<li key=${s.id}><button class="ghost who" aria-label=${`Manage ${s.title}`} onClick=${() => setShow(s.id)}><${Avatar} person=${{ name: s.title }} size=${40} /><span class="grow"><b>${s.title}</b><small>${owners.length ? `Owned by ${owners.join(', ')}` : 'No owner'}</small></span><span class="state"><small>${num(m.length, 'person')}, ${num(s.cues, 'cue')}</small></span><span class="more" aria-hidden="true">›</span></button></li>`; })}</ul>`}
    ${(tab === 'people' || tab === 'shows') && !listing.length && html`<p class="hint">Nothing matches.</p>`}
    ${tab === 'roles' && html`<${Templates} />`}
    ${tab === 'site' && html`<section><h2>Notice</h2><${Field} label="Shown to everyone above their shows. Leave it empty to show nothing." area maxlength="400" value=${d.notice} onSave=${(v) => act(() => api('PUT', '/admin/notice', { text: v }), v.trim() ? 'Notice posted.' : 'Notice taken down.')} /></section>
      <${Ping} users=${d.users} me=${user.id} load=${load} />
      <section><h2>New accounts</h2><label class="check"><input type="checkbox" checked=${d.signup} onChange=${(e) => act(() => api('PUT', '/admin/signup', { on: e.target.checked }), e.target.checked ? 'Anyone can create an account.' : 'New accounts now need an invite link.')} />Let anyone create an account without an invite link</label></section>
      <section><h2>Storage</h2><p>${mb(d.size)} used, of which ${mb(d.shows.reduce((n, s) => n + s.bytes, 0))} is scripts and files. Your database plan sets the limit.</p></section>
      <section><h2>History</h2>${d.log.length ? html`<ul class="log">${d.log.map((l) => html`<li key=${l.seq}><span>${l.what}</span><small>${l.who}, ${new Date(l.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</small></li>`)}</ul>` : html`<p class="hint">What admins change is listed here.</p>`}</section>`}
    ${person && html`<${Person} key=${person.id} ...${{ person, me: user.id, d, act }} close=${() => setWho(null)} />`}
    ${one && html`<${Modal} wide title=${one.title} onClose=${() => setShow(null)}><p class="hint">Made ${date(one.made)}. ${num(one.cues, 'cue')}, ${mb(one.bytes)} of files.</p>
      <div class="row"><button class="primary" onClick=${() => open(one)}>Open show</button><button onClick=${() => open(one, 'settings')}>Edit details</button></div>
      <h3>People on this show</h3>
      <${Members} me=${user.id} roles=${d.roles} rows=${on(one.id).map((m) => { const u = d.users.find((x) => x.id === m.userId); return { ...m, label: u?.name, small: u?.email, fixed: u?.isOwner }; })} act=${act} />
      <${Add} label="Add a person" rolesFor=${() => d.roles.filter((r) => r.showId === one.id)} options=${d.users.filter((u) => (!u.isOwner || u.id === user.id) && !on(one.id).some((m) => m.userId === u.id)).map((u) => [u.id, `${u.name} (${u.email})`])} add=${(uid, role) => act(() => api('PUT', `/admin/shows/${one.id}/people/${uid}`, { role }))} />
      <h3>Delete</h3><${Line} title="Delete this show" text="Removes it for everyone. It can't be undone."><button class="danger-text" onClick=${() => kill(one)}>Delete show</button><//><//>`}</main>`;
}

/** One setting: what it is on the left, its button on the right. */
const Line = ({ title, text, children }) => html`<div class="line"><span><b>${title}</b>${text && html`<small>${text}</small>`}</span>${children}</div>`;
const Levels = ({ roles }) => [['owner', 'Owner'], ...roleChoices(roles)].map(([v, l]) => html`<option value=${v}>${l}</option>`);
const holds = (m) => (m.owner ? 'owner' : m.roles.length > 1 ? 'several' : m.roles[0] || 'none');
const Members = ({ rows, act, me, roles }) => (rows.length ? html`<div class="lines">${rows.map((m) => html`<${Line} key=${m.showId + m.userId} title=${m.label} text=${m.small}>${m.fixed && m.userId !== me ? html`<small>${m.owner ? 'Owner' : roles.filter((r) => m.roles.includes(r.id)).map((r) => r.name).join(', ') || 'No role yet'}</small>` : html`<select aria-label=${`Role for ${m.label}`} value=${holds(m)} onChange=${(e) => { const role = e.target.value; e.target.value = holds(m); act(() => api('PUT', `/admin/shows/${m.showId}/people/${m.userId}`, { role })); }}>${holds(m) === 'several' && html`<option value="several" disabled>Several roles</option>`}<${Levels} roles=${roles.filter((r) => r.showId === m.showId)} /></select><button class="ghost" aria-label=${`Remove ${m.label}`} onClick=${async () => { if (await ask({ title: 'Remove from the show?', body: 'They lose access. Their past work stays.', action: 'Remove' })) act(() => api('DELETE', `/shows/${m.showId}/members/${m.userId}`)); }}>✕</button>`}<//>`)}</div>` : html`<p class="hint">None yet.</p>`);
function Add({ label, options, add, rolesFor }) {
  const [id, setId] = useState(''), [role, setRole] = useState('none'), roles = rolesFor(id), known = role === 'owner' || roleChoices(roles).some(([v]) => v === role) ? role : 'none';
  return options.length > 0 && html`<form class="give" onSubmit=${async (e) => { e.preventDefault(); if (id && await add(id, known)) setId(''); }}><select aria-label=${label} value=${id} onChange=${(e) => setId(e.target.value)}><option value="">${label}…</option>${options.map(([v, l]) => html`<option value=${v}>${l}</option>`)}</select><select aria-label="Role to give" value=${known} onChange=${(e) => setRole(e.target.value)}><${Levels} roles=${roles} /></select><button disabled=${!id}>Add</button></form>`;
}

/** A test notification, and what became of it. */
function Ping({ users, me, load }) {
  const ready = users.filter((u) => u.devices), off = users.filter((u) => !u.devices && !u.suspended), [to, setTo] = useState(me), [body, setBody] = useState(''), [busy, setBusy] = useState(false), [said, setSaid] = useState('');
  const who = users.find((u) => u.id === to), none = to !== 'all' && !who?.devices, label = (u) => (u.id === me ? 'Me' : u.name) + (u.devices ? ` (${num(u.devices, 'device')})` : ' (notifications off)');
  async function send(e) {
    e.preventDefault(); setBusy(true); setSaid('');
    try {
      const r = await api('POST', '/admin/ping', { to, body });
      setSaid([r.sent && `Sent to ${num(r.sent, 'device')}. It should pop up in a few seconds.`, r.off && `${num(r.off, 'device')} had turned notifications off.`, r.failed && `${num(r.failed, 'device')} couldn't be reached. Try again in a minute.`].filter(Boolean).join(' ') || 'Nobody got it: notifications are off.'); await load();
    } catch (x) { setSaid(x.message); }
    setBusy(false);
  }
  return html`<section class="ping"><h2>Test ping</h2><p class="hint">Sends a notification to phones and computers, to check that they get them.</p><form onSubmit=${send}>
    <label class="field"><span>Send to</span><select value=${to} onChange=${(e) => { setTo(e.target.value); setSaid(''); }}>${users.filter((u) => u.id === me).concat(users.filter((u) => u.id !== me && !u.suspended)).map((u) => html`<option value=${u.id}>${label(u)}</option>`)}<option value="all">Everyone with notifications on (${num(ready.length, 'person')})</option></select></label>
    <label class="field"><span>Message, if you want your own</span><input maxlength="180" placeholder="This is a test. Notifications are working." value=${body} onInput=${(e) => setBody(e.target.value)} /></label>
    ${none && html`<p class="hint">${to === me ? html`Notifications are off for you. <a href="#/me/notifications">Turn them on</a> on the phone or computer you want to test.` : `${who?.name} hasn't turned notifications on. They do that on their own device, from their profile.`}</p>`}
    <button class="primary" disabled=${busy || none || (to === 'all' && !ready.length)}>Send test ping</button>${said && html`<p role="status">${said}</p>`}</form>
    ${off.length > 0 && html`<details><summary>${num(off.length, 'person')} without notifications</summary><p class="hint">${off.map((u) => u.name).join(', ')}</p></details>`}</section>`;
}

/** Roles that every show can bring in from its Team page. */
function Templates() {
  const [list, setList] = useState(null), [err, setErr] = useState(''), [box, setBox] = useState(null);
  const load = () => api('GET', '/role-templates').then((r) => { setList(r.roles); setErr(''); }).catch((e) => setErr(e.message)); useEffect(() => { load(); }, []);
  const act = async (f) => { try { await f(); await load(); setBox(null); } catch (e) { toast(e.message); } };
  return html`<section><div class="team-head"><p class="hint">Roles any show's owner can bring in from the show's Team page. Changing one here doesn't change shows that already have it.</p><button class="primary" onClick=${() => setBox({})}>Add roles</button></div>
    ${err && html`<p class="hint">${err}</p>`}${list && (list.length ? html`<ul class="role-rows">${list.map((r) => html`<li key=${r.id}><span><b>${r.name}</b><small>${canWords(r.can)}</small></span><button aria-label=${`Edit ${r.name}`} onClick=${() => setBox(r)}>Edit</button></li>`)}</ul>` : html`<p>No templates yet.</p>`)}
    ${box && html`<${RoleBox} role=${box} many onSave=${(v) => act(() => (box.id ? api('PUT', '/admin/role-templates/' + box.id, v) : api('POST', '/admin/role-templates', v)))} onDelete=${box.id && (() => act(() => api('DELETE', '/admin/role-templates/' + box.id)))} onClose=${() => setBox(null)} />`}</section>`;
}

/** Suspending someone, with the words they will see. */
function Suspend({ person: u, onSave, onClose }) {
  const [t, setT] = useState(u.suspendNote || DEFAULT_HOLD);
  return html`<${Modal} title=${u.suspended ? `Message to ${u.name}` : `Suspend ${u.name}?`} onClose=${onClose}><form onSubmit=${(e) => { e.preventDefault(); onSave(t.trim()); }}><p>${u.suspended ? 'They see this when they sign in.' : 'They can still sign in, but all they see is this message and a box to appeal to the site owner. Their shows and work stay.'}</p>
    <label class="field"><span>Message they see</span><textarea autofocus rows="5" maxlength="1000" value=${t} onInput=${(e) => setT(e.target.value)}></textarea></label><footer><button type="button" onClick=${onClose}>Cancel</button><button class=${u.suspended ? 'primary' : 'danger'}>${u.suspended ? 'Save message' : 'Suspend'}</button></footer></form><//>`;
}

function Person({ person: u, me, d, act, close }) {
  const [link, setLink] = useState(''), [holding, setHolding] = useState(false), self = u.id === me, locked = u.isOwner && !self, asOwner = d.users.some((x) => x.isOwner && x.id === me), title = (id) => d.shows.find((s) => s.id === id)?.title || 'Show', mine = d.members.filter((m) => m.userId === u.id), put = (b, done) => act(() => api('PUT', `/admin/users/${u.id}`, b), done);
  const reset = () => act(async () => { const { token } = await api('POST', `/users/${u.id}/reset-link`); setLink(`${location.origin}/#/reset/${token}`); });
  const suspend = (suspendNote) => put({ suspended: true, suspendNote }, u.suspended ? 'Message saved.' : `${u.name} is suspended.`).then((ok) => ok && setHolding(false));
  async function makeAdmin() { if (await ask(u.isAdmin ? { title: `Stop ${u.name} being an admin?`, body: 'They keep their account and shows.', action: 'Remove admin' } : { title: `Make ${u.name} a site admin?`, body: "They can use the whole admin panel: open, change and delete any show or account. They can't change, suspend or remove the site owner.", action: 'Make admin', danger: false })) put({ isAdmin: !u.isAdmin }, u.isAdmin ? `${u.name} is no longer an admin.` : `${u.name} is now an admin.`); }
  async function kill() {
    if (!await ask({ title: `Delete the account of ${u.name}?`, body: 'It cannot be undone. Their work on shared shows stays, and shows only they owned pass to you. Shows already saved on their device can still be read there.', action: 'Delete account' })) return;
    let kept = 0; if (await act(async () => { ({ kept } = await api('DELETE', `/admin/users/${u.id}`)); })) { close(); toast(`${u.name} deleted.${kept ? ` You now own ${num(kept, 'show')} of theirs.` : ''}`); }
  }
  return html`<${Modal} wide title=${u.name} onClose=${close}>
    <div class="card-top"><${Avatar} person=${u} size=${56} /><div><b>${standing(u) || 'Member'}</b><p class="hint">Joined ${date(u.joined)}. ${ago(u.seen)}.</p></div></div>
    ${u.suspended && html`<div class="held-note"><b>Suspended</b><p>${u.suspendNote || DEFAULT_HOLD}</p>${u.appeal && html`<p class="hint">${{ pending: asOwner ? 'They have appealed.' : 'They have appealed to the site owner.', rejected: 'Their appeal was rejected.', approved: 'Their appeal was approved.' }[u.appeal]}</p>`}<div class="row"><button onClick=${() => put({ suspended: false }, `${u.name} can use the site again.`)}>Let back in</button><button onClick=${() => setHolding(true)}>Edit message</button>${u.appeal && asOwner && html`<a class="button" href=${dmWith(me, u.id)}>Read the appeal</a>`}</div></div>`}
    ${locked ? html`<p class="hint">${u.email}</p><p>This is the site owner. Nobody else can change, suspend or remove this account.</p>` : html`<div class="row2"><${Field} label="Name" maxlength="80" value=${u.name} onSave=${(v) => put({ name: v }, 'Saved.')} /><${Field} label="Email, used to sign in" type="email" maxlength="200" value=${u.email} onSave=${(v) => put({ email: v }, 'Saved.')} /></div>`}
    <h3>Shows</h3><${Members} me=${me} roles=${d.roles} rows=${mine.map((m) => ({ ...m, label: title(m.showId), fixed: u.isOwner }))} act=${act} />
    ${!locked && html`<${Add} label="Add to a show" rolesFor=${(id) => d.roles.filter((r) => r.showId === id)} options=${d.shows.filter((s) => !mine.some((m) => m.showId === s.id)).map((s) => [s.id, s.title])} add=${(sid, role) => act(() => api('PUT', `/admin/shows/${sid}/people/${u.id}`, { role }))} />
      <h3>Account</h3><div class="lines">
      ${!self && html`<${Line} title="Site admin" text=${u.isAdmin ? 'Can use this admin panel.' : 'Would let them use this admin panel.'}><button onClick=${makeAdmin}>${u.isAdmin ? 'Remove admin' : 'Make admin'}</button><//>`}
      <${Line} title="Password" text="Make a link that lets them choose a new one."><button onClick=${reset}>Password reset link</button><//>
      ${link && html`<${LinkBox} url=${link} note=${`Send this only to ${u.name}. It works once, for 2 days.`} />`}
      <${Line} title="Devices" text=${self ? 'Keeps you signed in here.' : 'They have to sign in again.'}><button onClick=${() => act(() => api('POST', `/admin/users/${u.id}/sign-out`), self ? 'Your other devices were signed out.' : `${u.name} was signed out everywhere.`)}>${self ? 'Sign out my other devices' : 'Sign out everywhere'}</button><//>
      ${!self && !u.suspended && html`<${Line} title="Suspend" text="They only see your message, and can appeal."><button class="danger-text" onClick=${() => setHolding(true)}>Suspend</button><//>`}
      ${!self && html`<${Line} title="Delete" text="Removes the account for good."><button class="danger-text" onClick=${kill}>Delete account</button><//>`}</div>`}
    ${holding && html`<${Suspend} person=${u} onSave=${suspend} onClose=${() => setHolding(false)} />`}<//>`;
}
