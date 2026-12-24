// Shared files: folders the team fills, and a page the cast can open with a link and no account.
import { html, useState, useEffect, useRef, useStore, Field, Modal, ask, toast } from './ui.js';
import { api, ApiError } from './store.js';
import { LinkBox } from './team.js';
import { openPdf, drawPdfPage } from './doc.js';
import { uid } from './logic.js';

const MAX = 40e6;
const sizeText = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round((n || 0) / 1000))} KB`);
const byName = (a, b) => (a.type === b.type ? (a.name || '').localeCompare(b.name || '', undefined, { numeric: true }) : a.type === 'folder' ? -1 : 1);
const kind = (f) => { const e = /\.([a-z0-9]{1,5})$/i.exec(f.name || '')?.[1]; return e ? e.toUpperCase() : 'FILE'; };
function trail(items, id) { const out = [], by = new Map(items.map((i) => [i.id, i])); for (let x = by.get(id); x && !out.includes(x); x = by.get(x.parent)) out.unshift(x); return out; }

function Browser({ root, items, at, setAt, href, extra, tools, ready }) {
  const [view, setView] = useState(null);
  const here = items.filter((i) => (i.parent || null) === (at || null)).sort(byName);
  return html`<div class="drive-head"><nav class="crumbs" aria-label="Folder"><button onClick=${() => setAt(null)}>${root}</button>${trail(items, at).map((f) => html`<span>/</span><button onClick=${() => setAt(f.id)}>${f.name}</button>`)}</nav>${tools}</div>
    ${here.length ? html`<ul class="files">${here.map((f) => html`<li key=${f.id}>${f.type === 'folder' ? html`<button class="open" onClick=${() => setAt(f.id)}><b class="kind folder">Folder</b><span>${f.name}</span></button>`
      : html`<button class="open" onClick=${async () => { await ready?.(); setView(f); }}><b class="kind">${kind(f)}</b><span>${f.name}</span></button><small>${sizeText(f.size)}</small><a href=${href(f) + '?download'} aria-label=${'Download ' + f.name}>Download</a>`}${extra?.(f)}</li>`)}</ul>`
    : html`<div class="empty"><p>${at ? 'This folder is empty.' : 'No files here yet.'}</p></div>`}
    ${view && html`<${Preview} file=${view} url=${href(view)} onClose=${() => setView(null)} />`}`;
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
  const load = () => api('GET', '/public/' + encodeURIComponent(token)).then((d) => { setData(d); document.title = `${d.title} files`; }).catch((e) => setData((d) => (d?.items ? d : { error: e.message })));
  useEffect(() => { load(); const f = () => document.visibilityState === 'visible' && load(); document.addEventListener('visibilitychange', f); return () => document.removeEventListener('visibilitychange', f); }, [token]);
  if (!data) return null;
  if (data.error) return html`<main class="door"><div><h1>These files didn't open</h1><p>${data.error}</p><button onClick=${load}>Try again</button></div></main>`;
  return html`<div class="public"><header class="bar"><img src="/icon.svg" alt="" width="26" height="26" /><b class="grow">${data.title}</b><span>Cast and crew files</span></header>
    <main class="drive"><${Browser} root="Files" items=${data.items} at=${at} setAt=${setAt} href=${(f) => `/api/public/${encodeURIComponent(token)}/${f.id}`} /></main></div>`;
}

export function Drive({ store }) {
  useStore(store);
  const edit = store.canEdit, owner = store.role === 'owner', items = [...store.list('folder').map((f) => ({ ...f, type: 'folder' })), ...store.list('file').map((f) => ({ ...f, type: 'file' }))];
  const [atRaw, setAt] = useState(null), [busy, setBusy] = useState(''), [editing, setEditing] = useState(null), [naming, setNaming] = useState(false), [name, setName] = useState(''), [over, setOver] = useState(false), [share, setShare] = useState(undefined);
  const at = atRaw && store.get(atRaw) ? atRaw : null, total = store.list('file').reduce((n, f) => n + (f.size || 0), 0);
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
        save(uid(), 'file', { name: f.name, parent: at, fileId, size: f.size, mime: f.type, addedAt: Date.now() });
      } catch (e) { failed++; toast(`${f.name} was not uploaded: ${e.status === 0 ? 'uploads need a connection' : e.message}`); }
    }
    setBusy(''); if (!failed) toast(files.length === 1 ? 'File uploaded.' : `${files.length} files uploaded.`);
  }
  const choose = () => { const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.onchange = () => upload([...i.files]); i.click(); };
  const inside = (id) => items.filter((x) => x.parent === id).flatMap((x) => [x, ...(x.type === 'folder' ? inside(x.id) : [])]);
  async function remove(f) {
    const gone = [...(f.type === 'folder' ? inside(f.id) : []), f];
    if (!await ask({ title: `Delete ${f.name}?`, body: gone.length > 1 ? `This also deletes the ${gone.length - 1} items inside. It cannot be undone.` : 'It cannot be undone.', action: 'Delete' })) return;
    try {
      for (const x of gone) { if (x.type === 'file') await api('DELETE', `/shows/${store.id}/drive/${x.id}`); save(x.id, x.type, {}, { deleted: true }); }
      setEditing(null);
    } catch (e) { toast(e.message); }
  }
  const setLink = async (on) => {
    if (share && !await ask(on ? { title: 'Replace the cast link?', body: 'The current link stops working for everyone who has it.', action: 'Replace link' } : { title: 'Turn off the cast link?', body: 'People without an account can no longer open these files.', action: 'Turn off' })) return;
    try { setShare((await api('POST', `/shows/${store.id}/share`, { on })).token); } catch (e) { toast(e.message); }
  };
  const hiddenBy = (f) => trail(items, f.id).find((x) => x.teamOnly);
  const cur = editing && items.find((x) => x.id === editing), banned = cur?.type === 'folder' ? new Set([cur.id, ...inside(cur.id).map((x) => x.id)]) : new Set();
  return html`<div class=${'drive' + (over ? ' over' : '')} onDragOver=${(e) => { if (edit) { e.preventDefault(); setOver(true); } }} onDragLeave=${(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false); }} onDrop=${(e) => { e.preventDefault(); setOver(false); if (edit && e.dataTransfer.files.length) upload([...e.dataTransfer.files]); }}>
    <${Browser} root="Files" ready=${() => (store.status.state === 'saved' ? null : store.sync())} items=${items} at=${at} setAt=${setAt} href=${(f) => `/api/shows/${store.id}/drive/${f.id}`}
      extra=${(f) => html`${hiddenBy(f) && html`<span class="tag">Team only</span>`}${edit && html`<button class="ghost" aria-label=${'Edit ' + f.name} onClick=${() => setEditing(f.id)}>Edit</button>`}`}
      tools=${edit && html`<button onClick=${() => { setName(''); setNaming(true); }}>New folder</button><button class="primary" disabled=${!!busy} onClick=${choose}>Upload files</button>`} />
    ${busy ? html`<p class="hint" role="status">${busy}</p>` : edit && html`<p class="hint">Drop files here to upload them. Up to 40 MB each. ${total ? `This show uses ${sizeText(total)}.` : ''}</p>`}
    <section class="share"><h3>Cast and crew link</h3>
      ${share === undefined ? html`<p class="hint">Connect to see the link.</p>` : share ? html`<${LinkBox} url=${`${location.origin}/#/files/${share}`} note="Anyone with this link can view and download these files without an account. They can't change anything, and they don't see items marked Team only." />
        ${owner && html`<div class="row"><button onClick=${() => setLink(true)}>Replace link</button><button class="danger-text" onClick=${() => setLink(false)}>Turn off</button></div>`}`
      : html`<p class="hint">Off. Only people with an account on this show can see these files.</p>${owner ? html`<div class="row"><button onClick=${() => setLink(true)}>Turn on the link</button></div>` : html`<p class="hint">An owner can turn it on.</p>`}`}</section>
    ${naming && html`<${Modal} title="New folder" onClose=${() => setNaming(false)}><form onSubmit=${(e) => { e.preventDefault(); if (!name.trim()) return; save(uid(), 'folder', { name: name.trim(), parent: at }); setNaming(false); }}><label class="field"><span>Name</span><input autofocus required maxlength="120" value=${name} onInput=${(e) => setName(e.target.value)} /></label><footer><button class="primary">Create folder</button></footer></form><//>`}
    ${cur && html`<${Modal} title=${cur.name} onClose=${() => setEditing(null)}>
      <${Field} label="Name" maxlength="200" value=${cur.name} onSave=${(v) => v.trim() && save(cur.id, cur.type, { name: v.trim() })} />
      <label class="field"><span>In folder</span><select value=${cur.parent || ''} onChange=${(e) => save(cur.id, cur.type, { parent: e.target.value || null })}><option value="">Files (top level)</option>${items.filter((x) => x.type === 'folder' && !banned.has(x.id)).sort(byName).map((x) => html`<option value=${x.id}>${trail(items, x.id).map((t) => t.name).join(' / ')}</option>`)}</select></label>
      <label class="check"><input type="checkbox" checked=${!!cur.teamOnly} onChange=${(e) => save(cur.id, cur.type, { teamOnly: e.target.checked })} />Team only: hide from the cast and crew link</label>
      ${!cur.teamOnly && hiddenBy(cur) && html`<p class="hint">Already hidden, because it's inside ${hiddenBy(cur).name}.</p>`}
      <footer><button class="danger-text" onClick=${() => remove(cur)}>Delete</button></footer><//>`}</div>`;
}
