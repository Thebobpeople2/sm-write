import { html, useState, useEffect, useStore, ask, toast, download } from './ui.js';
import { Avatar, PersonCard } from './profile.js';
import { api, getFile, createShow, saveFile, forgetShow } from './store.js';

export const ROLE = { owner: 'Owner', editor: 'Editor', viewer: 'View only' };

export function LinkBox({ url, note }) {
  const copy = async () => { try { await navigator.clipboard.writeText(url); toast('Link copied.'); } catch { toast('Select the link and copy it.'); } };
  return html`<div class="linkbox"><input readonly aria-label="Link" value=${url} onFocus=${(e) => e.target.select()} /><button class="primary" onClick=${copy}>Copy link</button><p class="hint">${note}</p></div>`;
}

export function Team({ store, user, leave }) {
  useStore(store);
  const [people, setPeople] = useState(null), [err, setErr] = useState(''), [link, setLink] = useState(null), [who, setWho] = useState(null), owner = store.role === 'owner';
  const load = () => api('GET', `/shows/${store.id}/members`).then((r) => { setPeople(r.members); setErr(''); }).catch((e) => setErr(e.status === 0 ? 'The team list needs a connection. Everything else keeps working offline.' : e.message));
  useEffect(() => { load(); }, []);
  const act = async (f) => { try { await f(); await load(); } catch (e) { toast(e.message); } };
  const invite = (role) => act(async () => { const { token } = await api('POST', `/shows/${store.id}/invites`, { role }); setLink({ url: `${location.origin}/#/join/${token}`, note: `Anyone with this link can join as ${role === 'editor' ? 'an editor' : 'view only'}. It works for 14 days.` }); });
  const remove = (p) => act(async () => {
    const self = p.id === user.id;
    if (!await ask({ title: self ? 'Leave this show?' : `Remove ${p.name}?`, body: self ? "You'll need a new invite to come back." : 'They lose access to this show. Their past work stays.', action: self ? 'Leave show' : 'Remove' })) return;
    await api('DELETE', `/shows/${store.id}/members/${p.id}`); if (self) { await forgetShow(store.id); leave(); }
  });
  return html`<div class="settings">
    <section><h2>People</h2>
      ${err && html`<p class="hint">${err}</p>`}
      ${people && html`<ul class="people">${people.map((p) => html`<li key=${p.id}><button class="ghost who" onClick=${() => setWho(p.id)}><${Avatar} person=${p} size=${40} /><span><b>${p.name}${p.id === user.id ? ' (you)' : ''}</b><small>${[p.profile?.title, p.email].filter(Boolean).join(', ')}</small></span></button>
        ${owner ? html`<select aria-label=${'Role for ' + p.name} value=${p.role} onChange=${(e) => { const role = e.target.value; e.target.value = p.role; act(() => api('PUT', `/shows/${store.id}/members/${p.id}`, { role })); }}>${Object.entries(ROLE).map(([v, l]) => html`<option value=${v}>${l}</option>`)}</select>` : html`<span>${ROLE[p.role]}</span>`}
        ${user.isAdmin && p.id !== user.id && html`<button class="ghost" onClick=${() => act(async () => { const { token } = await api('POST', `/users/${p.id}/reset-link`); setLink({ url: `${location.origin}/#/reset/${token}`, note: `Send this only to ${p.name}. It lets them choose a new password and works once, for 2 days.` }); })}>Reset password</button>`}
        ${(owner || p.id === user.id) && html`<button class="danger-text" onClick=${() => remove(p)}>${p.id === user.id ? 'Leave' : 'Remove'}</button>`}</li>`)}</ul>`}
      ${owner && html`<h3>Invite people</h3><div class="row"><button onClick=${() => invite('editor')}>Link for editors</button><button onClick=${() => invite('viewer')}>Link for cast and crew (view only)</button><button class="danger-text" onClick=${() => act(async () => { await api('DELETE', `/shows/${store.id}/invites`); setLink(null); toast('All invite links for this show have stopped working.'); })}>Cancel all links</button></div>`}
      ${link && html`<${LinkBox} ...${link} />`}
    </section>
    ${who && html`<${PersonCard} id=${who} me=${user.id} onClose=${() => setWho(null)} />`}</div>`;
}

const toB64 = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1] || ''); r.onerror = () => no(r.error); r.readAsDataURL(blob); });
export async function backup(store) {
  const records = [...store.recs.values()].filter((r) => !r.deleted && r.type !== 'folder' && r.type !== 'file').map(({ id, type, data }) => ({ id, type, data })), files = [];
  for (const id of new Set([...store.list('script').map((s) => s.fileId), store.show.planFile, store.show.poster].filter(Boolean))) { const b = await getFile(store.id, id); files.push({ id, type: b.type, data: await toB64(b) }); }
  download(`${store.show.title} ${new Date().toISOString().slice(0, 10)}.promptcorner`, new Blob([JSON.stringify({ app: 'prompt-corner', version: 1, showId: store.id, records, files })], { type: 'application/json' }));
}
export async function restore(file) {
  let b; try { b = JSON.parse(await file.text()); } catch { /* handled below */ }
  if (b?.app !== 'prompt-corner' || !Array.isArray(b.records) || !Array.isArray(b.files)) throw new Error("That isn't a Prompt Corner backup.");
  const showRec = b.records.find((r) => r.type === 'show')?.data || {}, store = await createShow((showRec.title || 'Restored show') + ' (restored)'), ids = new Map();
  for (const f of b.files) ids.set(f.id, await saveFile(store.id, new Blob([Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0))]), f.type));
  store.mutate(b.records.map((r) => {
    if (r.type === 'show') { const { title, ...rest } = r.data; return { id: store.id, type: 'show', patch: { ...rest, planFile: ids.get(rest.planFile) || null, poster: ids.get(rest.poster) || null } }; }
    return { id: r.id, type: r.type, patch: r.type === 'script' ? { ...r.data, fileId: ids.get(r.data.fileId) } : r.data };
  }), { undo: false });
  await store.flush();
  return store;
}
