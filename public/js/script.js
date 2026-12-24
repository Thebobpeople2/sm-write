import { html, useState, useRef, useEffect, useLayoutEffect, useMemo, useStore, useKeys, Field, NumField, Modal, pickFile, toast } from './ui.js';
import { saveFile } from './store.js';
import { loadScript, openPdf } from './doc.js';
import { uid, byOrder, byPlace, suggestNumber, cueLabel, layoutMargin } from './logic.js';

export const NOTE = '#5b6770', STANDBY = '#c9372c';
export const deptMap = (store) => new Map(store.list('dept').map((d) => [d.id, d]));
export const cueColor = (c, depts) => (c.kind === 'note' ? NOTE : depts.get(c.dept)?.color || NOTE);
export const theScript = (store) => store.list('script').slice().sort(byOrder).at(-1);
export const MARGIN = 0.36; // cue margin, as a share of page width

export function useDoc(store) {
  const script = theScript(store), [st, set] = useState({});
  useEffect(() => {
    let live = true; set({});
    if (script) loadScript(store.id, script).then((doc) => live && set({ doc, id: script.fileId })).catch((e) => live && set({ error: e.message }));
    return () => { live = false; };
  }, [script?.fileId]);
  return { script, ...st };
}

/** One script page with its cue margin. Draws the page only when it is near the screen. */
export function Page({ doc, n, width, cues, depts, activeIds, doneIds, selected, onPlace, onPick, onDrag }) {
  const ref = useRef(), canvas = useRef(), [near, setNear] = useState(false), h = width * doc.ratios[n - 1];
  useEffect(() => { const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { rootMargin: '900px' }); io.observe(ref.current); return () => io.disconnect(); }, []);
  useEffect(() => {
    if (!near) return;
    let live = true;
    const t = setTimeout(async () => {
      const c = document.createElement('canvas');
      try { await doc.draw(n, c, Math.round(width * Math.min(2, devicePixelRatio || 1))); } catch (e) { return console.error(e); }
      if (live && canvas.current) { canvas.current.replaceChildren(c); }
    }, 60);
    return () => { live = false; clearTimeout(t); };
  }, [near, width, doc]);
  useEffect(() => { if (!near) canvas.current?.replaceChildren(); }, [near]);
  const items = layoutMargin(cues.map((c) => ({ c, want: c.y * h - 11, h: 24 + Math.min(2, Math.ceil((c.text || '').length / Math.max(8, width * MARGIN / 6.6))) * 15 })), h);
  return html`<div class="page" ref=${ref} data-page=${n} style=${{ width: width * (1 + MARGIN) + 'px', height: h + 'px' }}>
    <div class=${'paper' + (onPlace ? ' placing' : '')} ref=${canvas} style=${{ width: width + 'px' }} onClick=${(e) => { if (!onPlace) return; const r = ref.current.getBoundingClientRect(); onPlace({ page: n, x: (e.clientX - r.left) / width, y: (e.clientY - r.top) / h }); }}></div>
    <svg class="leaders" width=${width * (1 + MARGIN)} height=${h}>${items.map(({ c, top }) => html`<path key=${c.id} class=${(activeIds?.has(c.id) ? 'active' : '') + (doneIds?.has(c.id) ? ' done' : '')} stroke=${c.kind === 'standby' ? STANDBY : cueColor(c, depts)} d=${`M${(c.x ?? 0.9) * width} ${c.y * h} H${width * 0.985} L${width * 1.012} ${top + 11}`} />`)}</svg>
    ${items.map(({ c }) => html`<button key=${'h' + c.id} class=${'handle' + (onDrag ? ' can' : '')} tabindex="-1" aria-hidden="true" style=${{ left: (c.x ?? 0.9) * width + 'px', top: c.y * h + 'px', background: cueColor(c, depts) }} onPointerDown=${(e) => onDrag?.(e, c)}></button>`)}
    ${items.map(({ c, top, h: bh }) => html`<button key=${c.id} data-cue=${c.id} class=${`mark ${c.kind}${selected === c.id ? ' sel' : ''}${activeIds?.has(c.id) ? ' active' : ''}${doneIds?.has(c.id) ? ' done' : ''}`} style=${{ left: width * 1.012 + 'px', width: width * (MARGIN - 0.02) + 'px', top: top + 'px', height: bh + 'px', '--c': cueColor(c, depts) }} onClick=${() => onPick?.(c)}>
      <b>${c.joined ? '+ ' : ''}${cueLabel(c, depts)}</b>${c.text && html`<span>${c.text}</span>`}</button>`)}
  </div>`;
}

export function usePageWidth(ref, zoom = 1, deps = []) {
  const [w, set] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const f = () => set(Math.max(320, Math.floor((el.clientWidth - 48) / (1 + MARGIN))));
    f(); const ro = new ResizeObserver(f); ro.observe(el); return () => ro.disconnect();
  }, deps);
  return Math.min(w, 860) * zoom;
}

export function Script({ store, openChart }) {
  useStore(store);
  const { script, doc, error } = useDoc(store), edit = store.canEdit, depts = deptMap(store), deptList = store.list('dept').slice().sort(byOrder);
  const cues = store.list('cue').slice().sort(byPlace);
  const [tool, setTool] = useState(null), [sel, setSel] = useState(null), [filter, setFilter] = useState(''), [dialog, setDialog] = useState(null), [zoom, setZoom] = useState(1), [ghost, setGhost] = useState(null);
  const scroller = useRef(), width = usePageWidth(scroller, zoom, [!!doc]);
  const byPage = useMemo(() => { const m = new Map(); for (const c of cues.map((c) => (ghost?.id === c.id ? { ...c, ...ghost } : c)).sort(byPlace)) { if (!m.has(c.page)) m.set(c.page, []); m.get(c.page).push(c); } return m; }, [store.version, ghost]);
  const cue = sel && store.get(sel);

  function add(pos, t = tool) {
    const id = uid(), at = { id, ...pos }, c = { ...pos, kind: t.kind, dept: t.dept || null, order: Date.now() };
    if (t.kind === 'cue') c.number = suggestNumber(cues, t.dept, at);
    store.mutate([{ id, type: 'cue', patch: c }]); setSel(id);
  }
  function addAtEnd(t) { const l = cues.at(-1); add({ page: l?.page || 1, y: l ? (doc ? Math.min(0.98, l.y + 0.03) : l.y + 1) : doc ? 0.1 : 1, x: 0.9 }, t); }
  function jump(c) {
    setSel(c.id);
    const el = scroller.current?.querySelector(`[data-page="${c.page}"]`);
    if (el) scroller.current.scrollTo({ top: el.offsetTop + c.y * el.offsetHeight - scroller.current.clientHeight / 3 });
  }
  function drag(e, c) {
    if (!edit || e.button) return;
    e.preventDefault(); e.stopPropagation(); setSel(c.id);
    let last = null;
    const mv = (ev) => {
      const pg = document.elementsFromPoint(ev.clientX, ev.clientY).find((x) => x.classList.contains('page')); if (!pg) return;
      const r = pg.getBoundingClientRect(), clamp = (v) => Math.min(0.99, Math.max(0.005, v));
      setGhost(last = { id: c.id, page: Number(pg.dataset.page), x: Math.min(0.97, clamp((ev.clientX - r.left) / width)), y: clamp((ev.clientY - r.top) / r.height) });
    };
    const end = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); if (last) { const { id, ...p } = last; store.mutate([{ id, type: 'cue', patch: p }]); } setGhost(null); };
    addEventListener('pointermove', mv); addEventListener('pointerup', end); addEventListener('pointercancel', end);
  }
  useKeys((e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') { setTool(null); setSel(null); }
    if (!edit) return;
    const n = Number(e.key);
    if (n >= 1 && deptList[n - 1]) setTool({ kind: e.shiftKey ? 'standby' : 'cue', dept: deptList[n - 1].id });
    if (e.key.toLowerCase() === 'b') setTool({ kind: 'note' });
    if (e.key.toLowerCase() === 's' && tool?.dept) setTool({ ...tool, kind: tool.kind === 'cue' ? 'standby' : 'cue' });
    if ((e.key === 'Delete' || e.key === 'Backspace') && cue) { e.preventDefault(); remove(cue); }
  });
  const remove = (c) => { store.mutate([{ id: c.id, type: 'cue', deleted: true }]); setSel(null); toast(`${cueLabel(c, depts)} deleted. Press Ctrl+Z to bring it back.`); };
  function swap(c, d) { const o = cues[cues.indexOf(c) + d]; if (o) store.mutate([{ id: c.id, type: 'cue', patch: { page: o.page, y: o.y, order: o.order } }, { id: o.id, type: 'cue', patch: { page: c.page, y: c.y, order: c.order } }]); }
  const picked = (kind, dept) => tool?.kind === kind && (tool.dept || null) === (dept || null);
  const shown = cues.filter((c) => !filter || (filter === 'note' ? c.kind === 'note' : c.dept === filter && c.kind !== 'note'));

  return html`<div class="script">
    <section class="script-main">
      ${edit && html`<div class="toolbar"><div class="depts" role="group" aria-label="Choose what to place">
        ${deptList.map((d, i) => html`<button key=${d.id} style=${{ '--c': d.color }} class="dept" aria-pressed=${!!tool && tool.dept === d.id} title=${`${d.name}${i < 9 ? ` (press ${i + 1})` : ''}`} onClick=${() => setTool(picked(tool?.kind || 'cue', d.id) ? null : { kind: tool?.kind === 'standby' ? 'standby' : 'cue', dept: d.id })}>${d.code}</button>`)}
        <button class="dept" style=${{ '--c': NOTE }} aria-pressed=${tool?.kind === 'note'} title="Blocking note (press B)" onClick=${() => setTool(tool?.kind === 'note' ? null : { kind: 'note' })}>Blocking</button></div>
        ${tool?.dept && html`<div class="seg" role="group" aria-label="Cue or standby"><button aria-pressed=${tool.kind === 'cue'} onClick=${() => setTool({ ...tool, kind: 'cue' })}>Cue</button><button aria-pressed=${tool.kind === 'standby'} onClick=${() => setTool({ ...tool, kind: 'standby' })}>Standby</button></div>`}
        <span class="grow hint">${tool ? (doc ? 'Click the script where it happens. Esc to stop.' : '') : doc ? 'Pick a department, then click the script.' : ''}</span>
        ${tool && !doc && html`<button class="primary" onClick=${() => addAtEnd(tool)}>Add to the list</button>`}
        <button onClick=${() => setDialog('depts')}>Departments</button><button onClick=${() => setDialog('import')}>${script ? 'Replace script' : 'Add script'}</button>
        ${doc && html`<span class="seg"><button aria-label="Zoom out" onClick=${() => setZoom(Math.max(0.5, zoom - 0.1))}>−</button><button aria-label="Zoom in" onClick=${() => setZoom(Math.min(2, zoom + 0.1))}>+</button></span>`}</div>`}
      ${doc ? html`<div class="pages" ref=${scroller}>${width > 0 && doc.ratios.map((_, i) => html`<${Page} key=${script.fileId + i} doc=${doc} n=${i + 1} width=${width} depts=${depts} cues=${byPage.get(i + 1) || []} selected=${sel} onPlace=${edit && tool ? add : null} onPick=${(c) => setSel(c.id)} onDrag=${edit ? drag : null} />`)}</div>`
      : error ? html`<div class="empty"><h2>The script didn't open</h2><p>${error}</p></div>`
      : script ? html`<div class="empty"><p>Opening the script…</p></div>`
      : html`<div class="empty"><h2>No script yet</h2><p>Add your script as a PDF, or paste the text. Then click any line to place a cue on it.</p>${edit && html`<button class="primary" onClick=${() => setDialog('import')}>Add script</button><p class="hint">No script to hand? You can still build the cue list. Pick a department above.</p>`}</div>`}
    </section>
    <aside class="side right">
      ${cue ? html`<${CueEditor} key=${cue.id} ...${{ store, cue, depts, deptList, doc, openChart, remove, swap, cues }} back=${() => setSel(null)} />` : html`
      <div class="side-head"><h2>Cue list</h2><select aria-label="Show" value=${filter} onChange=${(e) => setFilter(e.target.value)}><option value="">Everything</option>${deptList.map((d) => html`<option value=${d.id}>${d.name}</option>`)}<option value="note">Blocking</option></select></div>
      ${shown.length ? html`<ul class="cue-list">${shown.map((c) => html`<li key=${c.id}><button onClick=${() => jump(c)} style=${{ '--c': cueColor(c, depts) }} class=${c.kind}><b>${cueLabel(c, depts)}</b><span>${c.text || ''}</span><em>${doc ? 'p. ' + c.page : ''}</em></button></li>`)}</ul>` : html`<p class="hint pad">${cues.length ? 'Nothing for this department yet.' : 'Cues appear here in script order.'}</p>`}`}
    </aside>
    ${dialog === 'import' && html`<${ImportScript} store=${store} replacing=${!!script} onClose=${() => setDialog(null)} />`}
    ${dialog === 'depts' && html`<${Departments} store=${store} onClose=${() => setDialog(null)} />`}
  </div>`;
}

function CueEditor({ store, cue, depts, deptList, doc, openChart, remove, swap, cues, back }) {
  const edit = store.canEdit, save = (patch) => store.mutate([{ id: cue.id, type: 'cue', patch }]), charts = store.list('chart').slice().sort(byOrder), box = useRef();
  const fresh = Date.now() - cue.order < 1500 && !cue.text;
  useEffect(() => { if (fresh && edit) box.current?.querySelector('textarea')?.focus({ preventScroll: true }); }, []);
  const i = cues.findIndex((c) => c.id === cue.id);
  return html`<section class="group" ref=${box}><button class="ghost back" onClick=${back}>← Cue list</button><h3><i style=${{ background: cueColor(cue, depts) }}></i>${cueLabel(cue, depts)}</h3>
    <label class="field"><span>Type</span><select disabled=${!edit} value=${cue.kind} onChange=${(e) => save({ kind: e.target.value, ...(e.target.value !== 'note' && !cue.dept ? { dept: deptList[0]?.id } : {}) })}><option value="cue">Cue (called with GO)</option><option value="standby">Standby</option><option value="note">Blocking note</option></select></label>
    ${cue.kind !== 'note' && html`<div class="row2"><label class="field"><span>Department</span><select disabled=${!edit} value=${cue.dept} onChange=${(e) => save({ dept: e.target.value })}>${deptList.map((d) => html`<option value=${d.id}>${d.name}</option>`)}</select></label><${Field} label=${cue.kind === 'standby' ? 'Numbers, such as 5–8' : 'Number'} value=${cue.number} disabled=${!edit} onSave=${(v) => save({ number: v.trim() })} /></div>`}
    <${Field} area label=${cue.kind === 'note' ? 'Blocking' : 'What happens, or the word to call it on'} value=${cue.text} disabled=${!edit} onSave=${(text) => save({ text })} />
    ${cue.kind !== 'note' && html`<label class="check"><input type="checkbox" disabled=${!edit} checked=${!!cue.joined} onChange=${(e) => save({ joined: e.target.checked })} />Call together with the ${cue.kind} above</label>`}
    <label class="field"><span>Stage chart from here</span><select disabled=${!edit} value=${cue.chartId || ''} onChange=${(e) => save({ chartId: e.target.value || null })}><option value="">None</option>${charts.map((c, n) => html`<option value=${c.id}>${n + 1}. ${c.name}</option>`)}</select></label>
    ${cue.chartId && store.get(cue.chartId) && html`<button class="block" onClick=${() => openChart(cue.chartId)}>Open this chart</button>`}
    ${doc && html`<${NumField} label=${`Page (1 to ${doc.count})`} min=${1} max=${doc.count} value=${cue.page} disabled=${!edit} onSave=${(p) => save({ page: Math.round(p) })} />`}
    ${edit && html`<div class="row">${!doc && html`<button disabled=${i <= 0} onClick=${() => swap(cue, -1)}>Move up</button><button disabled=${i >= cues.length - 1} onClick=${() => swap(cue, 1)}>Move down</button>`}<button class="danger-text" onClick=${() => remove(cue)}>Delete</button></div>`}</section>`;
}

function ImportScript({ store, replacing, onClose }) {
  const [text, setText] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  async function save(blob, format, name) {
    setBusy(true); setErr('');
    try {
      if (blob.size > 40e6) throw new Error('That file is over 40 MB. Export a smaller PDF and try again.');
      if (format === 'pdf') await openPdf(blob); // fail here, not after everyone has synced a broken file
      const fileId = await saveFile(store.id, blob, format === 'pdf' ? 'application/pdf' : 'text/plain'), id = uid();
      store.mutate([{ id, type: 'script', patch: { fileId, format, name, order: Date.now() } }, ...(replacing ? [] : store.list('cue').filter((c) => c.y > 0.98).map((c, i) => ({ id: c.id, type: 'cue', patch: { page: 1, y: Math.min(0.97, 0.05 + i * 0.03) } })))]);
      onClose();
    } catch (e) { setErr(e.message); setBusy(false); }
  }
  async function choose() {
    const f = await pickFile('.pdf,.txt,application/pdf,text/plain'); if (!f) return;
    /pdf/i.test(f.type) || /\.pdf$/i.test(f.name) ? save(f, 'pdf', f.name) : save(f, 'text', f.name);
  }
  return html`<${Modal} title=${replacing ? 'Replace the script' : 'Add your script'} onClose=${onClose}>
    ${replacing && html`<p class="hint">Cues keep their page and position. If the new pages differ, drag the cues that moved. Press Ctrl+Z to go back to the old script.</p>`}
    <button class="primary block" disabled=${busy} onClick=${choose}>${busy ? 'Reading the script…' : 'Choose a PDF or text file'}</button>
    <p class="hint">Word or Google Docs: save the script as a PDF first.</p>
    <label class="field"><span>Or paste the text</span><textarea rows="8" value=${text} onInput=${(e) => setText(e.target.value)}></textarea></label>
    ${err && html`<p class="error" role="alert">${err}</p>`}
    <footer><button disabled=${busy || !text.trim()} onClick=${() => save(new Blob([text]), 'text', 'Pasted script')}>Use this text</button></footer><//>`;
}

function Departments({ store, onClose }) {
  useStore(store);
  const list = store.list('dept').slice().sort(byOrder), save = (id, patch) => store.mutate([{ id, type: 'dept', patch }]);
  function remove(d) { if (store.list('cue').some((c) => c.dept === d.id)) return toast(`${d.name} still has cues. Move or delete them first.`); store.mutate([{ id: d.id, type: 'dept', deleted: true }]); }
  return html`<${Modal} title="Departments" wide onClose=${onClose}><p class="hint">The short code is what you see on the script and what you call.</p>
    <div class="dept-rows">${list.map((d) => html`<div key=${d.id}><input type="color" aria-label=${'Colour for ' + d.name} value=${d.color} onChange=${(e) => save(d.id, { color: e.target.value })} /><${Field} label="Code" maxlength="8" value=${d.code} onSave=${(v) => v.trim() && save(d.id, { code: v.trim() })} /><${Field} label="Name" value=${d.name} onSave=${(v) => v.trim() && save(d.id, { name: v.trim() })} /><button class="danger-text" onClick=${() => remove(d)}>Remove</button></div>`)}</div>
    <footer><button onClick=${() => store.mutate([{ id: uid(), type: 'dept', patch: { code: 'NEW', name: 'New department', color: '#3f8f3a', order: (list.at(-1)?.order || 0) + 1 } }])}>Add department</button></footer><//>`;
}
