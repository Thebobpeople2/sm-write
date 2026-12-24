// Shared files: folders the team fills, and a page the cast can open with a link and no account.
import { html, useState, useEffect, useRef, useStore, Field, Modal, ask, toast, download, pickFile } from './ui.js';
import { api, ApiError } from './store.js';
import { LinkBox } from './team.js';
import { openPdf, drawPdfPage } from './doc.js';
import { zip } from './zip.js';
import { uid } from './logic.js';

const MAX = 40e6;
const sizeText = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round((n || 0) / 1000))} KB`);
const byName = (a, b) => (a.type === b.type ? (a.name || '').localeCompare(b.name || '', undefined, { numeric: true }) : a.type === 'folder' ? -1 : 1);
const kind = (f) => { const e = /\.([a-z0-9]{1,5})$/i.exec(f.name || '')?.[1]; return e ? e.toUpperCase() : 'FILE'; };
function trail(items, id) { const out = [], by = new Map(items.map((i) => [i.id, i])); for (let x = by.get(id); x && !out.includes(x); x = by.get(x.parent)) out.unshift(x); return out; }

const SORTS = { name: ['Name', () => 0], new: ['Newest first', (a, b) => (b.addedAt || 0) - (a.addedAt || 0)], size: ['Largest first', (a, b) => (b.size || 0) - (a.size || 0)], kind: ['Kind', (a, b) => (a.type === 'folder' ? '' : kind(a)).localeCompare(b.type === 'folder' ? '' : kind(b))] };
const recall = (k, d) => { try { return localStorage.getItem('pc-drive-' + k) || d; } catch { return d; } };
const keep = (k, v) => { try { localStorage.setItem('pc-drive-' + k, v); } catch { /* only a preference */ } };
const date = (t) => t && new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
const Padlock = ({ open }) => html`<svg class="padlock" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" role="img" aria-label=${open ? 'Unlocked for you' : 'Locked'}><rect x="4.5" y="10.5" width="15" height="10" rx="2" /><path d=${open ? 'M8 10.5V7a4 4 0 0 1 7.6-1.7' : 'M8 10.5V7a4 4 0 0 1 8 0v3.5'} /></svg>`;
const under = (items, id) => items.filter((x) => x.parent === id).flatMap((x) => [x, ...(x.type === 'folder' ? under(items, x.id) : [])]);

/** The first locked thing on the way to an item that this person hasn't opened. */
const lockOn = (items, open, id) => trail(items, id).find((x) => x.locked && !open.has(x.id));

/** `can` holds what an editor may do; without it this is a read-only list, as on the cast page. */
function Browser({ root, items, open, unlock, forgot, at: atRaw, setAt, href, tools, can, ready }) {
  const [view, setView] = useState(null), [q, setQ] = useState(''), [sort, setSortRaw] = useState(() => (SORTS[recall('sort')] ? recall('sort') : 'name')), [grid, setGridRaw] = useState(() => recall('view') === 'grid'), [picking, setPicking] = useState(false), [picked, setPicked] = useState(new Set()), [asking, setAsking] = useState(null), [moving, setMoving] = useState(null), [busy, setBusy] = useState(''), [target, setTarget] = useState(null);
  const at = atRaw && !lockOn(items, open, atRaw) ? atRaw : null, shut = (f) => lockOn(items, open, f.id);
  const setSort = (v) => { setSortRaw(v); keep('sort', v); }, setGrid = (v) => { setGridRaw(v); keep('view', v ? 'grid' : 'list'); };
  const words = q.trim().toLowerCase(), found = (f) => { const l = shut(f); return (!l || l.id === f.id) && `${f.name} ${f.note || ''}`.toLowerCase().includes(words); };
  const here = items.filter((i) => (words ? found(i) : (i.parent || null) === at)).sort((a, b) => !!b.star - !!a.star || (a.type === b.type ? 0 : a.type === 'folder' ? -1 : 1) || SORTS[sort][1](a, b) || byName(a, b));
  const chosen = items.filter((i) => picked.has(i.id)), go = (id) => { setAt(id); setQ(''); setPicked(new Set()); };
  /** Do something with an item, asking for its password first if need be. */
  const withItem = (f, then) => { const l = shut(f); l ? setAsking({ item: l, then: () => then(f) }) : then(f); };
  const openIt = (f) => withItem(f, async () => { if (f.type === 'folder') return go(f.id); await ready?.(); setView(f); });
  const pick = (id) => { const n = new Set(picked); n.has(id) ? n.delete(id) : n.add(id); setPicked(n); };
  /** Everything chosen must be open before it is moved or deleted, including locked things inside it. */
  function clear(list) { const l = list.flatMap((f) => [f, ...(f.type === 'folder' ? under(items, f.id) : [])]).map(shut).find(Boolean); if (l) toast(`${l.name} is locked. Open it with its password first.`); return !l; }
  function move(ids, to) {
    const list = items.filter((i) => ids.includes(i.id) && (i.parent || null) !== to); if (!list.length || !clear(list)) return;
    if (to && lockOn(items, open, to)) return toast('That folder is locked. Open it with its password first.');
    if (to && list.some((f) => trail(items, to).some((x) => x.id === f.id))) return toast("A folder can't go inside itself.");
    can.move(list, to); setPicked(new Set()); setMoving(null); toast(`Moved ${list.length === 1 ? list[0].name : list.length + ' items'} to ${to ? items.find((x) => x.id === to).name : root}.`);
  }
  async function remove(list) { if (clear(list) && await can.remove(list)) setPicked(new Set()); }
  async function save(list) {
    const files = [], seen = new Set(); let skipped = 0;
    const add = (f, dir) => { if (seen.has(f.id)) return; if (shut(f)) { skipped++; return; } if (f.type === 'folder') { for (const x of items.filter((i) => i.parent === f.id)) add(x, `${dir}${clean(f.name)}/`); } else { seen.add(f.id); files.push({ f, path: dir + clean(f.name) }); } };
    list.forEach((f) => add(f, ''));
    const note = skipped ? ` ${skipped} locked ${skipped === 1 ? 'item was' : 'items were'} left out.` : '';
    if (!files.length) return toast('Nothing to download.' + note);
    if (files.reduce((n, x) => n + (x.f.size || 0), 0) > 300e6) return toast('That is over 300 MB. Download it in smaller parts.');
    try {
      await ready?.(); const got = [];
      for (const [i, x] of files.entries()) { setBusy(`Downloading ${i + 1} of ${files.length}: ${x.f.name}`); got.push({ path: x.path, at: x.f.addedAt, bytes: new Uint8Array(await (await api('GET', href(x.f).replace(/^\/api/, '') + '?download', null, { raw: true })).arrayBuffer()) }); }
      download(`${list.length === 1 ? list[0].name : root}.zip`, zip(got)); if (note) toast('Downloaded.' + note);
    } catch (e) { toast(e.message); }
    setBusy('');
  }
  const dragged = (e) => { try { return JSON.parse(e.dataTransfer.getData('text/x-pc-items')); } catch { return null; } };
  const dropOn = (id) => (can ? { onDragOver: (e) => { if (e.dataTransfer.types.includes('text/x-pc-items')) { e.preventDefault(); e.stopPropagation(); setTarget(id || 'root'); } }, onDragLeave: () => setTarget(null), onDrop: (e) => { const ids = dragged(e); setTarget(null); if (ids) { e.preventDefault(); e.stopPropagation(); move(ids, id); } } } : {});
  const row = (f) => {
    const l = shut(f), folder = f.type === 'folder', n = folder && !l ? items.filter((x) => x.parent === f.id).length : 0, pictured = grid && !l && !folder && /^image\/(png|jpeg|gif|webp)$/.test(f.mime || '') && f.size < 8e6;
    const where = words && trail(items, f.id).slice(0, -1).map((x) => x.name).join(' / ');
    const about = [where && `in ${where}`, folder ? (l ? 'Locked' : `${n} ${n === 1 ? 'item' : 'items'}`) : sizeText(f.size), !folder && date(f.addedAt), f.addedBy && `by ${f.addedBy}`].filter(Boolean).join(', ');
    return html`<li key=${f.id} class=${`${picked.has(f.id) ? 'picked' : ''}${target === f.id ? ' target' : ''}`} draggable=${!!can} onDragStart=${(e) => { e.dataTransfer.setData('text/x-pc-items', JSON.stringify(picked.has(f.id) ? [...picked] : [f.id])); e.dataTransfer.effectAllowed = 'move'; }} ...${folder ? dropOn(f.id) : {}}>
      ${picking && html`<input type="checkbox" aria-label=${'Select ' + f.name} checked=${picked.has(f.id)} onChange=${() => pick(f.id)} />`}
      <button class="open" onClick=${() => (picking && !folder ? pick(f.id) : openIt(f))}>${pictured ? html`<img class="thumb" loading="lazy" src=${href(f)} alt="" onError=${(e) => { e.target.hidden = true; }} />` : html`<b class=${'kind' + (folder ? ' folder' : '')}>${folder ? 'Folder' : kind(f)}</b>`}<span><b>${f.star ? '★ ' : ''}${f.name}</b><small>${about}</small>${f.note && html`<small class="note">${f.note}</small>`}</span></button>
      ${f.locked && html`<${Padlock} open=${!l} />`}${can?.hiddenBy(f) && html`<span class="tag">Team only</span>`}
      ${folder ? html`<button class="ghost act" aria-label=${'Download ' + f.name} onClick=${() => withItem(f, () => save([f]))}>Download</button>` : l ? html`<button class="ghost act" onClick=${() => openIt(f)}>Unlock</button>` : html`<a class="act" href=${href(f) + '?download'} aria-label=${'Download ' + f.name}>Download</a>`}
      ${can && html`<button class="ghost act" aria-label=${'Edit ' + f.name} onClick=${() => withItem(f, () => can.edit(f.id))}>Edit</button>`}</li>`;
  };
  return html`<div class="drive-head"><nav class="crumbs" aria-label="Folder"><button class=${target === 'root' ? 'target' : ''} onClick=${() => go(null)} ...${dropOn(null)}>${root}</button>${trail(items, at).map((f) => html`<span>/</span><button class=${target === f.id ? 'target' : ''} onClick=${() => go(f.id)} ...${dropOn(f.id)}>${f.name}</button>`)}</nav>${tools}</div>
    <div class="drive-tools"><input type="search" aria-label="Search files" placeholder="Search all files" value=${q} onInput=${(e) => setQ(e.target.value)} /><select aria-label="Sort by" value=${sort} onChange=${(e) => setSort(e.target.value)}>${Object.entries(SORTS).map(([k, [l]]) => html`<option value=${k}>${l}</option>`)}</select>
      <div class="seg" role="group" aria-label="Layout"><button aria-pressed=${!grid} onClick=${() => setGrid(false)}>List</button><button aria-pressed=${grid} onClick=${() => setGrid(true)}>Grid</button></div>${here.length > 0 && html`<button aria-pressed=${picking} onClick=${() => { setPicking(!picking); setPicked(new Set()); }}>${picking ? 'Stop selecting' : 'Select'}</button>`}</div>
    ${picking && html`<div class="picked-bar"><b>${chosen.length} selected</b><button onClick=${() => setPicked(new Set(here.map((f) => f.id)))}>Select all</button><button disabled=${!chosen.length || !!busy} onClick=${() => save(chosen)}>Download zip</button>${can && html`<button disabled=${!chosen.length} onClick=${() => clear(chosen) && setMoving(chosen)}>Move</button><button class="danger-text" disabled=${!chosen.length} onClick=${() => remove(chosen)}>Delete</button>`}</div>`}
    ${busy && html`<p class="hint" role="status">${busy}</p>`}
    ${here.length ? html`<ul class=${'files' + (grid ? ' grid' : '')}>${here.map(row)}</ul>` : html`<div class="empty"><p>${words ? 'Nothing matches that search.' : at ? 'This folder is empty.' : 'No files here yet.'}</p></div>`}
    ${view && html`<${Preview} file=${view} url=${href(view)} onClose=${() => setView(null)} />`}
    ${moving && html`<${Modal} title=${`Move ${moving.length === 1 ? moving[0].name : moving.length + ' items'}`} onClose=${() => setMoving(null)}><div class="choices"><button onClick=${() => move(moving.map((f) => f.id), null)}>${root} (top level)</button>${items.filter((x) => x.type === 'folder' && !lockOn(items, open, x.id) && !trail(items, x.id).some((t) => moving.some((m) => m.id === t.id))).sort(byName).map((x) => html`<button onClick=${() => move(moving.map((f) => f.id), x.id)}>${trail(items, x.id).map((t) => t.name).join(' / ')}</button>`)}</div><//>`}
    ${asking && html`<${Unlock} key=${asking.item.id} item=${asking.item} unlock=${unlock} forgot=${forgot} onOpen=${() => { const { then } = asking; setAsking(null); then(); }} onClose=${() => setAsking(null)} />`}`;
}
const clean = (n) => String(n || 'file').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/^\.+$/, '-');

function Unlock({ item, unlock, forgot, onOpen, onClose }) {
  const [pw, setPw] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  async function submit(e) { e.preventDefault(); setBusy(true); setErr(''); try { await unlock(item, pw); onOpen(); } catch (x) { setErr(x.status === 0 ? 'You need a connection to open locked files.' : x.message); setBusy(false); } }
  return html`<${Modal} title=${`${item.name} is locked`} onClose=${onClose}><form onSubmit=${submit}><label class="field"><span>Password</span><input autofocus required type="password" autocomplete="off" value=${pw} onInput=${(e) => setPw(e.target.value)} /></label>${err && html`<p class="error" role="alert">${err}</p>`}
    <footer>${forgot && html`<button type="button" class="danger-text" onClick=${async () => { if (await forgot(item)) onClose(); }}>Remove the lock</button>`}<button class="primary" disabled=${busy}>Open</button></footer></form><//>`;
}
function LockBox({ item, onLock }) {
  const [pw, setPw] = useState(''), [busy, setBusy] = useState(false), run = async (v) => { setBusy(true); await onLock(item, v); setPw(''); setBusy(false); };
  return html`<form class="lockbox" onSubmit=${(e) => { e.preventDefault(); run(pw); }}><h3>Password</h3><p class="hint">${item.locked ? 'Locked. A new password locks it again for everyone who had opened it.' : `Everyone will need the password to open this ${item.type}, on the team and on the cast link. It must be typed again after 12 hours.`}</p>
    <div class="add"><input type="password" autocomplete="new-password" minlength="4" required aria-label=${item.locked ? 'New password' : 'Set a password'} placeholder=${item.locked ? 'New password' : 'At least 4 characters'} value=${pw} onInput=${(e) => setPw(e.target.value)} /><button disabled=${busy || pw.length < 4}>${item.locked ? 'Change' : 'Lock'}</button></div>${item.locked && html`<button type="button" class="danger-text" disabled=${busy} onClick=${() => run(null)}>Remove the password</button>`}</form>`;
}

/** What the browser can show, going by the type the server will send, then the file's ending. */
function viewer(f) {
  const t = f.mime || '', e = kind(f);
  if (t === 'application/pdf') return 'pdf';
  if (/^image\/(png|jpeg|gif|webp)$/.test(t)) return 'image';
  if (/^audio\//.test(t)) return 'audio';
  if (/^video\//.test(t)) return 'video';
  if (/^text\//.test(t) || ['TXT', 'MD', 'CSV'].includes(e)) return f.size < 2e6 ? 'text' : null;
  return null;
}
function Preview({ file, url, onClose }) {
  const how = viewer(file), [text, setText] = useState(null), [err, setErr] = useState(''), [loading, setLoading] = useState(how === 'pdf' || how === 'text'), pages = useRef();
  useEffect(() => {
    if (how !== 'pdf' && how !== 'text') return;
    let live = true, pdf, io;
    (async () => {
      try {
        const blob = await api('GET', url.replace(/^\/api/, ''), null, { raw: true });
        if (how === 'text') { const t = await blob.text(); if (live) setText(t); } else {
          pdf = await openPdf(blob);
          // Lay out every page, but draw each one only as it is scrolled to.
          io = new IntersectionObserver((es) => es.filter((x) => x.isIntersecting).forEach(async ({ target }) => { io.unobserve(target); try { await drawPdfPage(await pdf.getPage(Number(target.dataset.n)), target, Math.round(target.clientWidth * Math.min(2, devicePixelRatio || 1))); } catch (e) { if (live) console.error(e); } }), { root: pages.current, rootMargin: '600px' });
          for (let n = 1; n <= pdf.numPages && live; n++) { const v = (await pdf.getPage(n)).getViewport({ scale: 1 }), c = document.createElement('canvas'); c.dataset.n = n; c.style.aspectRatio = `${v.width} / ${v.height}`; pages.current?.append(c); io.observe(c); }
        }
      } catch (e) { if (live) setErr(e.message); }
      if (live) setLoading(false);
    })();
    return () => { live = false; io?.disconnect(); pdf?.loadingTask?.destroy(); };
  }, [file.id]);
  const failed = () => setErr("This file couldn't be shown here.");
  return html`<${Modal} title=${file.name} preview onClose=${onClose}>
    <div class=${'preview ' + (err ? 'none' : how || 'none')} ref=${pages}>${err ? html`<p>${err}</p>` : how === 'image' ? html`<img src=${url} alt=${file.name} onError=${failed} />` : how === 'audio' ? html`<audio controls src=${url} onError=${failed}></audio>` : how === 'video' ? html`<video controls src=${url} onError=${failed}></video>` : how === 'text' ? html`<pre>${text}</pre>` : !how && html`<p>There's no preview for this kind of file. Download it to open it.</p>`}${loading && !err && html`<p>Loading…</p>`}</div>
    <footer>${how && html`<a class="button" href=${url} target="_blank" rel="noopener">Open in a new tab</a>`}<a class="button primary" href=${url + '?download'}>Download</a></footer><//>`;
}

export function PublicFiles({ token }) {
  const [data, setData] = useState(null), [at, setAt] = useState(null);
  const base = '/public/' + encodeURIComponent(token), load = () => api('GET', base).then((d) => { setData(d); document.title = `${d.title} files`; }).catch((e) => setData((d) => (d?.items ? d : { error: e.message })));
  useEffect(() => { load(); const f = () => document.visibilityState === 'visible' && load(); document.addEventListener('visibilitychange', f); return () => document.removeEventListener('visibilitychange', f); }, [token]);
  if (!data) return null;
  if (data.error) return html`<main class="door"><div><h1>These files didn't open</h1><p>${data.error}</p><button onClick=${load}>Try again</button></div></main>`;
  return html`<div class="public"><header class="bar"><img src="/icon.svg" alt="" width="26" height="26" /><b class="grow">${data.title}</b><span>Cast and crew files</span></header>
    <main class="drive"><${Browser} root="Files" items=${data.items} open=${new Set(data.open)} unlock=${async (f, password) => { await api('POST', `${base}/${f.id}/unlock`, { password }); await load(); }} at=${at} setAt=${setAt} href=${(f) => `/api${base}/${f.id}`} /></main></div>`;
}

export function Drive({ store, user }) {
  useStore(store);
  const edit = store.canEdit, owner = store.role === 'owner', items = [...store.list('folder').map((f) => ({ ...f, type: 'folder' })), ...store.list('file').map((f) => ({ ...f, type: 'file' }))];
  const [atRaw, setAt] = useState(null), [busy, setBusy] = useState(''), [editing, setEditing] = useState(null), [naming, setNaming] = useState(false), [name, setName] = useState(''), [over, setOver] = useState(false), [share, setShare] = useState(undefined), [open, setOpen] = useState(new Set());
  const refresh = () => api('GET', `/shows/${store.id}/unlocked`).then((r) => setOpen(new Set(r.open))).catch(() => {}), ready = () => (store.status.state === 'saved' ? null : store.sync());
  // Locks change on the server, so check again whenever one does.
  const lockKey = items.filter((i) => i.locked).map((i) => i.id).sort().join(); useEffect(() => { refresh(); }, [lockKey]);
  const at = atRaw && store.get(atRaw) && !lockOn(items, open, atRaw) ? atRaw : null, total = store.list('file').reduce((n, f) => n + (f.size || 0), 0);
  useEffect(() => { api('GET', `/shows/${store.id}/share`).then((r) => setShare(r.token)).catch(() => {}); }, []);
  const save = (id, type, patch, more) => store.mutate([{ id, type, patch, ...more }], { undo: false });

  async function upload(files) {
    let failed = 0;
    for (const [i, f] of files.entries()) {
      setBusy(`Uploading ${i + 1} of ${files.length}: ${f.name}`);
      try {
        if (f.size > MAX) throw new ApiError(413, 'it is over 40 MB');
        if (!f.size) throw new ApiError(400, 'it is empty');
        const fileId = uid();
        await api('PUT', `/shows/${store.id}/files/${fileId}`, f, { type: f.type || 'application/octet-stream' });
        save(uid(), 'file', { name: f.name, parent: at, fileId, size: f.size, mime: f.type, addedAt: Date.now(), addedBy: user.name });
      } catch (e) { failed++; toast(`${f.name} was not uploaded: ${e.status === 0 ? 'uploads need a connection' : e.message}`); }
    }
    setBusy(''); if (!failed) toast(files.length === 1 ? 'File uploaded.' : `${files.length} files uploaded.`);
  }
  const choose = () => { const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.onchange = () => upload([...i.files]); i.click(); };
  async function remove(list) {
    const gone = [...new Map(list.flatMap((f) => [...(f.type === 'folder' ? under(items, f.id) : []), f]).map((x) => [x.id, x])).values()], extra = gone.length - list.length;
    if (!await ask({ title: `Delete ${list.length === 1 ? list[0].name : list.length + ' items'}?`, body: extra ? `This also deletes the ${extra} ${extra === 1 ? 'item' : 'items'} inside. It cannot be undone.` : 'It cannot be undone.', action: 'Delete' })) return false;
    try {
      await ready();
      for (const x of gone.sort((a, b) => (a.type === b.type ? 0 : a.type === 'file' ? -1 : 1))) { if (x.type === 'file') await api('DELETE', `/shows/${store.id}/drive/${x.id}`); save(x.id, x.type, {}, { deleted: true }); }
      setEditing(null); return true;
    } catch (e) { toast(e.message); return false; }
  }
  async function lock(f, password) {
    try {
      await ready(); await api('PUT', `/shows/${store.id}/drive/${f.id}/lock`, { password });
      if (password) await api('POST', `/shows/${store.id}/drive/${f.id}/unlock`, { password }); // whoever sets it stays in
      await store.sync(); await refresh(); toast(password ? `${f.name} is locked.` : `${f.name} is no longer locked.`); return true;
    } catch (e) { toast(e.status === 0 ? 'Changing a password needs a connection.' : e.message); return false; }
  }
  const forgot = async (f) => (await ask({ title: `Remove the lock on ${f.name}?`, body: 'Anyone on the show can open it afterwards, and so can anyone with the cast link unless it is Team only. As an owner you can do this without the password.', action: 'Remove the lock' })) && lock(f, null);
  async function newVersion(f) {
    const pick = await pickFile(''); if (!pick) return;
    if (!pick.size || pick.size > MAX) return toast('Choose a file up to 40 MB.');
    try { await ready(); setBusy(`Uploading ${pick.name}`); const fileId = uid(); await api('PUT', `/shows/${store.id}/files/${fileId}`, pick, { type: pick.type || 'application/octet-stream' }); save(f.id, 'file', { fileId, size: pick.size, mime: pick.type, addedAt: Date.now(), addedBy: user.name }); toast(`${f.name} now has the new version.`); } catch (e) { toast(e.message); }
    setBusy('');
  }
  const setLink = async (on) => {
    if (share && !await ask(on ? { title: 'Replace the cast link?', body: 'The current link stops working for everyone who has it.', action: 'Replace link' } : { title: 'Turn off the cast link?', body: 'People without an account can no longer open these files.', action: 'Turn off' })) return;
    try { setShare((await api('POST', `/shows/${store.id}/share`, { on })).token); } catch (e) { toast(e.message); }
  };
  const hiddenBy = (f) => trail(items, f.id).find((x) => x.teamOnly);
  const cur = editing && items.find((x) => x.id === editing), banned = cur?.type === 'folder' ? new Set([cur.id, ...under(items, cur.id).map((x) => x.id)]) : new Set();
  return html`<div class=${'drive' + (over ? ' over' : '')} onDragOver=${(e) => { if (edit && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }} onDragLeave=${(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false); }} onDrop=${(e) => { e.preventDefault(); setOver(false); if (edit && e.dataTransfer.files.length) upload([...e.dataTransfer.files]); }}>
    <${Browser} root="Files" ready=${ready} items=${items} open=${open} at=${at} setAt=${setAt} href=${(f) => `/api/shows/${store.id}/drive/${f.id}`}
      unlock=${async (f, password) => { await ready(); await api('POST', `/shows/${store.id}/drive/${f.id}/unlock`, { password }); await refresh(); }} forgot=${owner && forgot}
      can=${edit && { hiddenBy, edit: setEditing, remove, move: (list, to) => store.mutate(list.map((f) => ({ id: f.id, type: f.type, patch: { parent: to } })), { undo: false }) }}
      tools=${edit && html`<button onClick=${() => { setName(''); setNaming(true); }}>New folder</button><button class="primary" disabled=${!!busy} onClick=${choose}>Upload files</button>`} />
    ${busy ? html`<p class="hint" role="status">${busy}</p>` : edit && html`<p class="hint">Drop files here to upload them, up to 40 MB each. Drag an item onto a folder to move it. ${total ? `This show uses ${sizeText(total)}.` : ''}</p>`}
    <section class="share"><h3>Cast and crew link</h3>
      ${share === undefined ? html`<p class="hint">Connect to see the link.</p>` : share ? html`<${LinkBox} url=${`${location.origin}/#/files/${share}`} note="Anyone with this link can view and download these files without an account. They can't change anything, and they don't see items marked Team only." />
        ${owner && html`<div class="row"><button onClick=${() => setLink(true)}>Replace link</button><button class="danger-text" onClick=${() => setLink(false)}>Turn off</button></div>`}`
      : html`<p class="hint">Off. Only people with an account on this show can see these files.</p>${owner ? html`<div class="row"><button onClick=${() => setLink(true)}>Turn on the link</button></div>` : html`<p class="hint">An owner can turn it on.</p>`}`}</section>
    ${naming && html`<${Modal} title="New folder" onClose=${() => setNaming(false)}><form onSubmit=${(e) => { e.preventDefault(); if (!name.trim()) return; save(uid(), 'folder', { name: name.trim(), parent: at }); setNaming(false); }}><label class="field"><span>Name</span><input autofocus required maxlength="120" value=${name} onInput=${(e) => setName(e.target.value)} /></label><footer><button class="primary">Create folder</button></footer></form><//>`}
    ${cur && html`<${Modal} title=${cur.name} onClose=${() => setEditing(null)}>
      <${Field} label="Name" maxlength="200" value=${cur.name} onSave=${(v) => v.trim() && save(cur.id, cur.type, { name: v.trim() })} />
      <${Field} area label="Description" maxlength="500" value=${cur.note} onSave=${(v) => save(cur.id, cur.type, { note: v.trim() })} />
      <label class="field"><span>In folder</span><select value=${cur.parent || ''} onChange=${(e) => save(cur.id, cur.type, { parent: e.target.value || null })}><option value="">Files (top level)</option>${items.filter((x) => x.type === 'folder' && !banned.has(x.id) && !lockOn(items, open, x.id)).sort(byName).map((x) => html`<option value=${x.id}>${trail(items, x.id).map((t) => t.name).join(' / ')}</option>`)}</select></label>
      <label class="check"><input type="checkbox" checked=${!!cur.star} onChange=${(e) => save(cur.id, cur.type, { star: e.target.checked })} />Star it, to keep it at the top</label>
      <label class="check"><input type="checkbox" checked=${!!cur.teamOnly} onChange=${(e) => save(cur.id, cur.type, { teamOnly: e.target.checked })} />Team only: hide from the cast and crew link</label>
      ${!cur.teamOnly && hiddenBy(cur) && html`<p class="hint">Already hidden, because it's inside ${hiddenBy(cur).name}.</p>`}
      <${LockBox} key=${cur.id} item=${cur} onLock=${lock} />
      <footer>${cur.type === 'file' && html`<button disabled=${!!busy} onClick=${() => newVersion(cur)}>Upload a new version</button>`}<button class="danger-text" onClick=${() => remove([cur])}>Delete</button></footer><//>`}</div>`;
}
