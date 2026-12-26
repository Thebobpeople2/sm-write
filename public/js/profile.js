import { html, useState, useEffect, Modal, toast } from './ui.js';
import { api } from './store.js';
import { pickImage } from './image.js';
import { Notifications } from './notify.js';
import { initials, COLORS } from './logic.js';

export const dmWith = (me, other) => '#/chat/' + encodeURIComponent('dm:' + [me, other].sort().join(':'));
export function Avatar({ person, size = 34 }) {
  const p = person?.profile || {}, [bad, setBad] = useState(false);
  useEffect(() => setBad(false), [p.avatar]);
  return html`<span class="avatar" style=${{ width: size + 'px', height: size + 'px', fontSize: size * 0.4 + 'px', background: p.color || '#5b6770' }} aria-hidden="true">${p.avatar && person.id && !bad ? html`<img src=${`/api/users/${person.id}/avatar?v=${p.avatar}`} alt="" onError=${() => setBad(true)} />` : initials(person?.name || '?')}</span>`;
}
/** The accent colour of the whole app follows the colour someone picks for themselves. */
export const applyColor = (user) => { const c = user?.profile?.color; c ? document.documentElement.style.setProperty('--accent', c) : document.documentElement.style.removeProperty('--accent'); };

export function PersonCard({ id, me, onClose }) {
  const [p, setP] = useState(null), [err, setErr] = useState('');
  useEffect(() => { api('GET', '/users/' + id).then((r) => setP(r.user)).catch((e) => setErr(e.message)); }, [id]);
  const i = p?.profile || {};
  return html`<${Modal} title="Profile" onClose=${onClose}>${err ? html`<p>${err}</p>` : p && html`<div class="card-top"><${Avatar} person=${p} size=${84} /><div><h3>${p.name}</h3>${p.site?.length > 0 && html`<p>${p.site.join(' and ')} <small>of SM Write</small></p>`}${p.roles?.map((r) => html`<p key=${r.show}>${r.role} <small>on ${r.show}</small></p>`)}${i.pronouns && html`<p class="hint">${i.pronouns}</p>`}</div></div>
    ${i.bio && html`<p class="bio">${i.bio}</p>`}<p><a href=${'mailto:' + p.email}>${p.email}</a></p>${i.phone && html`<p><a href=${'tel:' + i.phone.replace(/[^\d+]/g, '')}>${i.phone}</a></p>`}
    ${me !== p.id && p.canMessage && html`<footer><a class="button primary" href=${dmWith(me, p.id)} onClick=${onClose}>Message</a></footer>`}`}<//>`;
}

export function ProfilePage({ user, onUser, signOut, at }) {
  const [{ roles, site }, setRoles] = useState({ roles: [], site: [] }); useEffect(() => { api('GET', '/me/roles').then(setRoles).catch(() => {}); }, []);
  const start = () => ({ name: user.name, pronouns: '', phone: '', bio: '', ...user.profile }), [f, setF] = useState(start), [busy, setBusy] = useState(false), [pw, setPw] = useState({ current: '', password: '' });
  const input = (k, label, props = {}) => html`<label class="field"><span>${label}</span><input value=${f[k] || ''} onInput=${(e) => setF({ ...f, [k]: e.target.value })} ...${props} /></label>`;
  async function run(work, done) { setBusy(true); try { const r = await work(); if (r?.user) onUser(r.user); toast(done); return true; } catch (e) { toast(e.message); return false; } finally { setBusy(false); } }
  const save = (e) => { e.preventDefault(); run(() => api('PUT', '/me', f), 'Profile saved.'); };
  async function picture() { const b = await pickImage(320, 1, true); if (b) run(() => api('PUT', '/me/avatar', b, { type: 'image/jpeg' }), 'Picture updated.'); }
  async function password(e) { e.preventDefault(); if (await run(() => api('PUT', '/me/password', pw), 'Password changed. Other devices were signed out.')) setPw({ current: '', password: '' }); }
  return html`<main class="page-body narrow"><h1>Your profile</h1><p class="hint">People who share a show with you can see this.</p>
    <div class="card-top"><${Avatar} person=${{ ...user, profile: { ...user.profile, color: f.color } }} size=${96} /><div class="row"><button disabled=${busy} onClick=${picture}>${user.profile?.avatar ? 'Change picture' : 'Add a picture'}</button>${user.profile?.avatar && html`<button class="danger-text" disabled=${busy} onClick=${() => run(() => api('DELETE', '/me/avatar'), 'Picture removed.')}>Remove</button>`}</div></div>
    <form onSubmit=${save}>${input('name', 'Name', { required: true, maxlength: 80 })}
      <div class="row2">${input('pronouns', 'Pronouns', { maxlength: 40 })}${input('phone', 'Phone Number', { type: 'tel', maxlength: 40 })}</div>
      ${(site.length > 0 || roles.length > 0) && html`<div class="field my-roles"><span>Your roles. Each show's owner sets the ones for that show.</span><ul>${site.length > 0 && html`<li><b>${site.join(' and ')}</b> of SM Write</li>`}${roles.map((r) => html`<li key=${r.show}><b>${r.role}</b> on ${r.show}</li>`)}</ul></div>`}
      <label class="field"><span>About you</span><textarea rows="3" maxlength="600" value=${f.bio || ''} onInput=${(e) => setF({ ...f, bio: e.target.value })}></textarea></label>
      <div class="field"><span>Your colour, used for your picture and the app's buttons</span><div class="swatches">${COLORS.map((c) => html`<button type="button" aria-label=${'Colour ' + c} aria-pressed=${f.color === c} style=${{ background: c }} onClick=${() => setF({ ...f, color: c })}></button>`)}<button type="button" class="reset" aria-pressed=${!f.color} onClick=${() => setF({ ...f, color: null })}>Default</button></div></div>
      <button class="primary" disabled=${busy}>Save profile</button></form>
    <${Notifications} focus=${at === 'notifications'} />
    <section><h2>Sign-in</h2><p class="hint">You sign in as ${user.email}.</p>
      <form onSubmit=${password}><div class="row2"><label class="field"><span>Current password</span><input type="password" required autocomplete="current-password" value=${pw.current} onInput=${(e) => setPw({ ...pw, current: e.target.value })} /></label><label class="field"><span>New password (at least 8 characters)</span><input type="password" required minlength="8" autocomplete="new-password" value=${pw.password} onInput=${(e) => setPw({ ...pw, password: e.target.value })} /></label></div>
      <div class="row"><button disabled=${busy}>Change password</button><button type="button" class="danger-text" onClick=${signOut}>Sign out</button></div></form></section></main>`;
}
