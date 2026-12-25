// Backups: the ones the site makes by itself, and copies saved on this computer.
import { html, useState, useEffect, ask, toast } from './ui.js';
import { api } from './store.js';
import { backup, copyShow } from './team.js';
import { putBack } from './logic.js';

const when = (t) => new Date(t).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const DAY = 20 * 3600e3, name = (id) => 'pc-autosave-' + id, look = (id) => { try { return JSON.parse(localStorage.getItem(name(id))); } catch { return null; } };
const remember = (id, v) => { try { v ? localStorage.setItem(name(id), JSON.stringify(v)) : localStorage.removeItem(name(id)); } catch { /* no storage */ } };
const mark = (store) => { let h = 0; for (const r of [...store.recs.values()].sort((a, b) => (a.id < b.id ? -1 : 1))) { const s = r.id + r.deleted + JSON.stringify(r.data); for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; } return h; };

/** Once a day, if this computer was asked to and the show has changed since, save a backup file. */
export async function autoSave(store) {
  const a = look(store.id); if (!a || Date.now() - (a.at || 0) < DAY) return;
  await store.sync(); const now = mark(store); if (store.gone || now === a.mark || !store.show.title) return;
  try { await backup(store); remember(store.id, { at: Date.now(), mark: now }); toast('A backup of this show was saved to your downloads.'); } catch (e) { console.error(e); }
}

export function Backups({ store, go }) {
  const [list, setList] = useState(null), [err, setErr] = useState(''), [busy, setBusy] = useState(''), [files, setFiles] = useState(false), [daily, setDaily] = useState(!!look(store.id)), edit = store.canEdit, base = `/shows/${store.id}/backups`;
  const load = () => api('GET', base).then((r) => { setList(r.backups); setErr(''); }).catch((e) => setErr(e.status === 0 ? 'Automatic backups need a connection to open.' : e.message));
  useEffect(() => { if (edit) load(); }, []);
  const act = async (what, f) => { setBusy(what); try { await f(); } catch (e) { toast(e.message); } setBusy(''); };
  const now = () => act('now', async () => { await store.sync(); await api('POST', base); await load(); toast('Backed up.'); });
  const back = async (b) => {
    if (!await ask({ title: `Go back to ${when(b.at)}?`, body: 'The script, cues, scenes, charts and layers go back to how they were, for everyone. Reports, files and chat stay as they are. A backup of how it is now is made first.', action: 'Go back' })) return;
    act('back', async () => { await store.sync(); if (store.status.state !== 'saved') throw new Error('This needs a connection.'); await api('POST', base); const { records } = await api('GET', `${base}/${b.id}`), ops = putBack(store.recs, records); store.mutate(ops); await store.sync(); await load(); toast(ops.length ? 'The show is back to that point. Undo reverses it.' : 'Nothing has changed since then.'); });
  };
  const copy = (b) => act('copy', async () => { const { records, files: ids } = await api('GET', `${base}/${b.id}`), s = await copyShow(records, ` (${new Date(b.at).toLocaleDateString([], { month: 'short', day: 'numeric' })})`, ids.map((id) => [id, () => api('GET', `/shows/${store.id}/files/${id}`, null, { raw: true })])); s.sync(); go(s.id); });
  const size = store.list('file').reduce((n, f) => n + (f.size || 0), 0);
  return html`<section class="backups"><h2>Backups</h2>${edit && html`<p class="hint">The site backs this show up by itself, up to twice a day while people are changing it, and keeps the last 30. Each one is the show as it was just before that change. To keep how it is this minute, use Back up now.</p>
      ${err && html`<p class="hint">${err}</p>`}${list && (list.length ? html`<ul>${list.map((b) => html`<li key=${b.id}><b>${when(b.at)}</b><small>${b.cues} ${b.cues === 1 ? 'cue' : 'cues'}${b.by ? `, made by ${b.by}` : ''}</small><button disabled=${!!busy} aria-label=${`Go back to ${when(b.at)}`} onClick=${() => back(b)}>Go back to this</button><button class="ghost" disabled=${!!busy} aria-label=${`Open a copy from ${when(b.at)}`} onClick=${() => copy(b)}>Open a copy</button></li>`)}</ul>` : html`<p>None yet. The first is made the next time something changes.</p>`)}
      <div class="row"><button disabled=${!!busy} onClick=${now}>${busy === 'now' ? 'Backing up…' : 'Back up now'}</button></div>`}
    <h3>On this computer</h3><p class="hint">A file you keep, in case something happens to the site itself. Restore it from the show list. It doesn't include chat.</p>
    <label class="check"><input type="checkbox" checked=${daily} onChange=${(e) => { const on = e.target.checked; setDaily(on); remember(store.id, on ? { at: 0 } : null); if (on) autoSave(store); }} />Save one to my downloads each day I open this show and it has changed</label>
    ${size > 0 && html`<label class="check"><input type="checkbox" checked=${files} onChange=${(e) => setFiles(e.target.checked)} />Include the Files tab when I download (${Math.max(1, Math.round(size / 1e6))} MB). Locked files are left out unless you have opened them.</label>`}
    <div class="row"><button disabled=${!!busy} onClick=${() => act('file', async () => { const left = await backup(store, files); if (left) toast(`${left} locked ${left === 1 ? 'file was' : 'files were'} left out.`); })}>${busy === 'file' ? 'Preparing…' : 'Download backup'}</button></div></section>`;
}
