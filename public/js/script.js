import { html, useState, useRef, useEffect, useLayoutEffect, useMemo, useStore, useKeys, Field, NumField, Modal, pickFile, toast } from './ui.js';
import { saveFile } from './store.js';
import { loadScript, openPdf } from './doc.js';
import { uid, byOrder, byPlace, suggestNumber, cueLabel, isVisible, textHeight, TEXT_LINE, HIGHLIGHTS, COLORS } from './logic.js';
import { Overlay, placeLabels, labelBox, paperLeft, cueColor, MARGIN, NOTE, STANDBY } from './overlay.js';
import { Layers, useLayers } from './layers.js';

export const deptMap = (store) => new Map(store.list('dept').map((d) => [d.id, d]));
export const theScript = (store) => store.list('script').slice().sort(byOrder).at(-1);
export const marginSide = (store) => store.show.cueSide || 'left';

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
export function Page({ doc, n, width, side, cues, marks = [], depts, activeIds, doneIds, selected, onDraw, onPick, grab, draft }) {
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
  const labels = placeLabels(cues, width, h, depts), at = labelBox(width, side);
  return html`<div class=${'page' + (onDraw ? ' placing' : '')} ref=${ref} data-page=${n} style=${{ width: width * (1 + MARGIN) + 'px', height: h + 'px' }} onPointerDown=${onDraw}>
    <div class="paper" ref=${canvas} style=${{ left: paperLeft(width, side) + 'px', width: width + 'px' }}></div>
    <${Overlay} ...${{ labels, marks, depts, W: width, h, side, activeIds, doneIds, selected, grab, ghosted: draft }} />
    ${labels.map(({ c, top, h: bh }) => html`<button key=${c.id} data-cue=${c.id} class=${`mark ${c.kind}${selected === c.id ? ' sel' : ''}${activeIds?.has(c.id) ? ' active' : ''}${doneIds?.has(c.id) ? ' done' : ''}`} style=${{ left: at.left + 'px', width: at.width + 'px', top: top + 'px', height: bh + 'px', '--c': cueColor(c, depts) }} onClick=${() => onPick?.(c)}>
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

const SHAPES = [['box', 'Box', 'Drag a box around the words'], ['end', 'End mark', 'Click where the line ends'], ['', 'Dot', 'Click the exact spot']];
const recall = (k, d) => { try { return JSON.parse(localStorage.getItem('pc-' + k)) ?? d; } catch { return d; } };
const keep = (k, v) => { try { localStorage.setItem('pc-' + k, JSON.stringify(v)); } catch { /* only a preference */ } };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function Script({ store, openChart }) {
  useStore(store);
  const { script, doc, error } = useDoc(store), edit = store.canEdit, depts = deptMap(store), deptList = store.list('dept').slice().sort(byOrder), side = marginSide(store);
  const cues = store.list('cue').slice().sort(byPlace), [hidden, setHidden] = useLayers(store);
  const [tool, setTool] = useState(null), [sel, setSel] = useState(null), [filter, setFilter] = useState(''), [dialog, setDialog] = useState(null), [zoom, setZoom] = useState(1);
  const [ghost, setGhost] = useState(null), [draft, setDraft] = useState(null), [shape, setShapeRaw] = useState(() => recall('shape', 'box')), [hue, setHueRaw] = useState(() => recall('hue', HIGHLIGHTS[0][1]));
  const setShape = (v) => { setShapeRaw(v); keep('shape', v); }, setHue = (v) => { setHueRaw(v); keep('hue', v); };
  const scroller = useRef(), width = usePageWidth(scroller, zoom, [!!doc]);
  const pages = useMemo(() => {
    const m = new Map(), at = (p) => { if (!m.has(p)) m.set(p, { cues: [], marks: [] }); return m.get(p); }, live = (r) => (ghost?.id === r.id ? { ...r, ...ghost } : r);
    for (const c of cues.map(live).sort(byPlace)) if (isVisible(c, hidden)) at(c.page).cues.push(c);
    for (const k of store.list('mark').map(live).sort(byOrder)) if (isVisible(k, hidden)) at(k.page).marks.push(k);
    return m;
  }, [store.version, ghost, hidden]);
  const rec = sel && store.recs.get(sel), item = sel && store.get(sel), cue = rec?.type === 'cue' ? item : null, mark = rec?.type === 'mark' ? item : null;
  const xMin = side === 'left' ? -MARGIN : 0, xMax = side === 'left' ? 1 : 1 + MARGIN;

  /** Choosing a tool also shows its layer, so nothing you add vanishes as you place it. */
  function pickTool(t) {
    setTool(t); setSel(null);
    const need = t && [t.dept, t.kind].filter((k) => hidden.has(k));
    if (need?.length) { const n = new Set(hidden); need.forEach((k) => n.delete(k)); setHidden(n); }
  }
  function addCue(pos, t = tool) {
    const id = uid(), c = { ...pos, kind: t.kind, dept: t.dept || null, order: Date.now() };
    if (t.kind === 'cue') c.number = suggestNumber(cues, t.dept, { id, ...pos });
    store.mutate([{ id, type: 'cue', patch: c }]); setSel(id);
  }
  function addMark(patch) {
    const id = uid();
    store.mutate([{ id, type: 'mark', patch: { kind: tool.kind, dept: null, order: Date.now(), ...patch } }]); setSel(id);
  }
  function addAtEnd(t) { const l = cues.at(-1); addCue({ page: l?.page || 1, y: l ? (doc ? Math.min(0.98, l.y + 0.03) : l.y + 1) : doc ? 0.1 : 1, x: 0.9 }, t); }
  function jump(c) {
    setSel(c.id);
    const el = scroller.current?.querySelector(`[data-page="${c.page}"]`);
    if (el) scroller.current.scrollTo({ top: el.offsetTop + c.y * el.offsetHeight - scroller.current.clientHeight / 3 });
  }
  const spot = (el, e) => { const r = el.getBoundingClientRect(); return { page: Number(el.dataset.page), x: (e.clientX - r.left - paperLeft(width, side)) / width, y: clamp((e.clientY - r.top) / r.height, 0, 1), ratio: r.height / width }; };
  function follow(e, move, end) {
    const id = e.pointerId, mv = (ev) => { if (ev.pointerId === id) move(ev); };
    const stop = (ev) => { if (ev.pointerId !== id) return; removeEventListener('pointermove', mv); removeEventListener('pointerup', stop); removeEventListener('pointercancel', stop); end(ev.type === 'pointerup'); };
    addEventListener('pointermove', mv); addEventListener('pointerup', stop); addEventListener('pointercancel', stop);
  }

  /** Draw a new cue, highlight or piece of text. Boxes follow the drag; everything else is one click. */
  function draw(e) {
    if (e.button || e.target.closest('.mark')) return;
    e.preventDefault(); document.activeElement?.blur?.();
    const el = e.currentTarget, a = spot(el, e), isHl = tool.kind === 'highlight', isText = tool.kind === 'text', boxed = isHl || (!isText && shape === 'box');
    const lo = isHl ? xMin : 0, hi = isHl ? xMax : 1, color = isHl ? hue : tool.kind === 'note' ? NOTE : depts.get(tool.dept)?.color;
    let b = null;
    const rect = () => { const x0 = clamp(Math.min(a.x, b.x), lo, hi), x1 = clamp(Math.max(a.x, b.x), lo, hi); return { x: x0, y: Math.min(a.y, b.y), w: x1 - x0, h: Math.abs(a.y - b.y) }; };
    follow(e, (ev) => { if (boxed) { b = spot(el, ev); setDraft({ page: a.page, color, ...rect() }); } }, (ok) => {
      setDraft(null); if (!ok) return;
      const r = b && rect(), real = r && r.w > 0.012 && r.h > 0.004;
      if (isText) return addMark({ page: a.page, x: clamp(a.x, xMin, xMax - 0.02), y: a.y, text: 'Text', size: recall('size', 14), color: recall('ink', '#1f2529') });
      if (isHl) return real ? addMark({ page: a.page, ...r, color: hue }) : toast('Drag across the words to highlight them.');
      if (shape === 'box') return addCue(real ? { page: a.page, x: r.x, y: r.y + r.h, w: r.w, h: r.h, shape } : { page: a.page, x: clamp(a.x - 0.1, 0, 0.8), y: Math.min(1, a.y + 0.011), w: 0.2, h: 0.022, shape });
      addCue({ page: a.page, x: clamp(a.x, 0, 0.99), y: shape ? Math.min(1, a.y + 0.009) : a.y, ...(shape ? { shape, h: 0.022 } : {}) });
    });
  }
  /** Move or resize something already on the page, across pages if need be. */
  function grab(e, r, mode) {
    if (!edit || tool || e.button) return;
    e.preventDefault(); e.stopPropagation(); document.activeElement?.blur?.(); setSel(r.id);
    const el = e.target.closest('.page'), a = spot(el, e), isCue = r.kind !== 'text' && r.kind !== 'highlight'; let last = null;
    follow(e, (ev) => {
      if (!last && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 3) return;
      if (mode === 'size') {
        const p = spot(el, ev);
        if (r.kind === 'text') last = { size: clamp(Math.round((p.y - r.y) * p.ratio * 612 / (TEXT_LINE * r.text.split('\n').length)), 4, 300) };
        else if (r.kind === 'highlight') last = { w: clamp(p.x - r.x, 0.01, xMax - r.x), h: Math.max(0.005, p.y - r.y) };
        else { const top = r.y - r.h; last = { w: clamp(p.x - r.x, 0.01, 1 - r.x), h: Math.max(0.005, p.y - top), y: Math.max(top + 0.005, p.y) }; }
      } else {
        const pg = document.elementsFromPoint(ev.clientX, ev.clientY).find((x) => x.classList.contains('page')); if (!pg) return;
        const p = spot(pg, ev), w = r.w || 0, x = r.x + p.x - a.x, y = r.y + p.y - a.y;
        last = isCue ? { page: p.page, x: clamp(x, 0, 1 - w), y: clamp(y, r.shape ? r.h || 0.022 : 0, 1) }
          : { page: p.page, x: clamp(x, xMin, xMax - (w || 0.02)), y: clamp(y, 0, 1 - (r.h || 0.01)) };
      }
      setGhost({ id: r.id, ...last });
    }, (ok) => { if (ok && last) { store.mutate([{ id: r.id, type: isCue ? 'cue' : 'mark', patch: last }]); if (last.size) keep('size', last.size); } setGhost(null); });
  }
  useKeys((e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') { setTool(null); setSel(null); }
    if (!edit) return;
    const n = Number(e.code.replace('Digit', '')), k = e.key.toLowerCase();
    if (n >= 1 && deptList[n - 1]) pickTool({ kind: e.shiftKey ? 'standby' : 'cue', dept: deptList[n - 1].id });
    if (k === 'b') pickTool({ kind: 'note' });
    if (k === 't') { e.preventDefault(); pickTool({ kind: 'text' }); }
    if (k === 'h') pickTool({ kind: 'highlight' });
    if (k === 's' && tool?.dept) pickTool({ ...tool, kind: tool.kind === 'cue' ? 'standby' : 'cue' });
    if ((e.key === 'Delete' || e.key === 'Backspace') && item) { e.preventDefault(); remove(item); }
  });
  const remove = (c) => { const isCue = store.recs.get(c.id).type === 'cue'; store.mutate([{ id: c.id, type: isCue ? 'cue' : 'mark', deleted: true }]); setSel(null); toast(`${isCue ? cueLabel(c, depts) : c.kind === 'text' ? 'Text' : 'Highlight'} deleted. Press Ctrl+Z to bring it back.`); };
  function swap(c, d) { const o = cues[cues.indexOf(c) + d]; if (o) store.mutate([{ id: c.id, type: 'cue', patch: { page: o.page, y: o.y, order: o.order } }, { id: o.id, type: 'cue', patch: { page: c.page, y: c.y, order: c.order } }]); }
  function setSide(v) {
    if (v === side) return;
    // Text and highlights sitting in the old margin move across with it.
    const shift = v === 'left' ? -(1 + MARGIN) : 1 + MARGIN, inMargin = (m) => (side === 'left' ? m.x < 0 : m.x >= 1);
    store.mutate([{ id: store.id, type: 'show', patch: { cueSide: v } }, ...store.list('mark').filter(inMargin).map((m) => ({ id: m.id, type: 'mark', patch: { x: m.x + shift } }))]);
  }
  const shown = cues.filter((c) => isVisible(c, hidden) && (!filter || (filter === 'note' ? c.kind === 'note' : c.dept === filter && c.kind !== 'note')));
  const isCueTool = tool && tool.kind !== 'text' && tool.kind !== 'highlight';
  const hint = !tool ? (doc ? 'Pick what to add, then use it on the script.' : '') : !doc ? '' : tool.kind === 'text' ? 'Click where the text goes. Esc to stop.' : tool.kind === 'highlight' ? 'Drag across the words. Esc to stop.' : SHAPES.find(([k]) => k === shape)[2] + '. Esc to stop.';

  return html`<div class="script">
    <section class="script-main">
      ${edit && html`<div class="toolbar"><div class="depts" role="group" aria-label="Choose what to add">
        ${deptList.map((d, i) => html`<button key=${d.id} style=${{ '--c': d.color }} class="dept" aria-pressed=${!!tool && tool.dept === d.id} title=${`${d.name}${i < 9 ? ` (press ${i + 1})` : ''}`} onClick=${() => pickTool(tool?.dept === d.id ? null : { kind: tool?.kind === 'standby' ? 'standby' : 'cue', dept: d.id })}>${d.code}</button>`)}
        <button class="dept" style=${{ '--c': NOTE }} aria-pressed=${tool?.kind === 'note'} title="Blocking note (press B)" onClick=${() => pickTool(tool?.kind === 'note' ? null : { kind: 'note' })}>Blocking</button>
        ${doc && html`<button class="dept" style=${{ '--c': '#1f2529' }} aria-pressed=${tool?.kind === 'text'} title="Add text (press T)" onClick=${() => pickTool(tool?.kind === 'text' ? null : { kind: 'text' })}>Text</button>
        <button class="dept hl-tool" style=${{ '--h': hue }} aria-pressed=${tool?.kind === 'highlight'} title="Highlight (press H)" onClick=${() => pickTool(tool?.kind === 'highlight' ? null : { kind: 'highlight' })}>Highlight</button>`}</div>
        <span class="grow"></span>
        ${tool && !doc && html`<button class="primary" onClick=${() => addAtEnd(tool)}>Add to the list</button>`}
        <button onClick=${() => setDialog('depts')}>Departments</button><button onClick=${() => setDialog('import')}>${script ? 'Replace script' : 'Add script'}</button>
        ${doc && html`<span class="seg"><button aria-label="Zoom out" onClick=${() => setZoom(Math.max(0.5, zoom - 0.1))}>−</button><button aria-label="Zoom in" onClick=${() => setZoom(Math.min(2, zoom + 0.1))}>+</button></span>`}</div>
      ${doc && html`<div class="toolbar sub">
        ${tool?.dept && html`<div class="seg" role="group" aria-label="Cue or standby"><button aria-pressed=${tool.kind === 'cue'} onClick=${() => setTool({ ...tool, kind: 'cue' })}>Cue</button><button aria-pressed=${tool.kind === 'standby'} onClick=${() => pickTool({ ...tool, kind: 'standby' })}>Standby</button></div>`}
        ${isCueTool && html`<div class="seg" role="group" aria-label="Marker">${SHAPES.map(([k, l, t]) => html`<button aria-pressed=${shape === k} title=${t} onClick=${() => setShape(k)}>${l}</button>`)}</div>`}
        ${tool?.kind === 'highlight' && html`<${Pens} value=${hue} onPick=${setHue} />`}
        <span class="hint grow">${hint}</span>
        <label class="check">Cue margin <select value=${side} onChange=${(e) => setSide(e.target.value)}><option value="left">Left</option><option value="right">Right</option></select></label></div>`}`}
      ${doc ? html`<div class="pages" ref=${scroller}>${width > 0 && doc.ratios.map((_, i) => html`<${Page} key=${script.fileId + i} doc=${doc} n=${i + 1} width=${width} side=${side} depts=${depts} cues=${pages.get(i + 1)?.cues || []} marks=${pages.get(i + 1)?.marks} selected=${sel} onDraw=${edit && tool ? draw : null} onPick=${(c) => setSel(c.id)} grab=${edit && !tool ? grab : null} draft=${draft?.page === i + 1 ? draft : null} />`)}</div>`
      : error ? html`<div class="empty"><h2>The script didn't open</h2><p>${error}</p></div>`
      : script ? html`<div class="empty"><p>Opening the script…</p></div>`
      : html`<div class="empty"><h2>No script yet</h2><p>Add your script as a PDF, or paste the text. Then mark any line to place a cue on it.</p>${edit && html`<button class="primary" onClick=${() => setDialog('import')}>Add script</button><p class="hint">No script to hand? You can still build the cue list. Pick a department above.</p>`}</div>`}
    </section>
    <aside class="side right">
      ${cue ? html`<${CueEditor} key=${cue.id} ...${{ store, cue, depts, deptList, doc, openChart, remove, swap, cues }} back=${() => setSel(null)} />`
      : mark ? html`<${MarkEditor} key=${mark.id} ...${{ store, mark: ghost?.id === mark.id ? { ...mark, ...ghost } : mark, deptList, remove, setGhost, setHue }} back=${() => setSel(null)} />` : html`
      <details class="group"><summary><b>Layers</b><small>${hidden.size ? `${hidden.size} hidden` : 'All showing'}</small></summary><${Layers} store=${store} hidden=${hidden} setHidden=${setHidden} /><p class="hint">Only changes what you see. The Call screen always shows everything.</p></details>
      <div class="side-head"><h2>Cue list</h2><select aria-label="Show" value=${filter} onChange=${(e) => setFilter(e.target.value)}><option value="">Everything</option>${deptList.map((d) => html`<option value=${d.id}>${d.name}</option>`)}<option value="note">Blocking</option></select></div>
      ${shown.length ? html`<ul class="cue-list">${shown.map((c) => html`<li key=${c.id}><button onClick=${() => jump(c)} style=${{ '--c': cueColor(c, depts) }} class=${c.kind}><b>${cueLabel(c, depts)}</b><span>${c.text || ''}</span><em>${doc ? 'p. ' + c.page : ''}</em></button></li>`)}</ul>` : html`<p class="hint pad">${!cues.length ? 'Cues appear here in script order.' : hidden.size ? 'Nothing to show. Some layers are hidden.' : 'Nothing for this department yet.'}</p>`}`}
    </aside>
    ${dialog === 'import' && html`<${ImportScript} store=${store} replacing=${!!script} onClose=${() => setDialog(null)} />`}
    ${dialog === 'depts' && html`<${Departments} store=${store} onClose=${() => setDialog(null)} />`}
  </div>`;
}

const Pens = ({ value, onPick }) => html`<div class="swatches pens" role="group" aria-label="Highlighter colour">${HIGHLIGHTS.map(([n, c]) => html`<button type="button" aria-label=${n} title=${n} aria-pressed=${c === value} style=${{ background: c }} onClick=${() => onPick(c)}></button>`)}</div>`;

function MarkEditor({ store, mark, deptList, remove, setGhost, setHue, back }) {
  const edit = store.canEdit, isText = mark.kind === 'text', box = useRef();
  const save = (patch) => { setGhost(null); store.mutate([{ id: mark.id, type: 'mark', patch }]); };
  useLayoutEffect(() => { if (isText && edit && Date.now() - mark.order < 1500) { const t = box.current?.querySelector('textarea'); t?.focus({ preventScroll: true }); t?.select(); } }, []);
  const size = (n) => { n = Math.min(300, Math.max(4, Math.round(n * 10) / 10)); keep('size', n); save({ size: n }); };
  return html`<section class="group" ref=${box}><button class="ghost back" onClick=${back}>← Cue list</button><h3>${isText ? 'Text' : 'Highlight'}</h3>
    ${isText ? html`<${Field} area label="Words" value=${store.get(mark.id)?.text} disabled=${!edit} onDraft=${(text) => setGhost(text == null ? null : { id: mark.id, text })} onSave=${(text) => (text.trim() ? save({ text }) : remove(mark))} />
      ${edit && html`<div class="size"><${NumField} label="Size (points)" value=${mark.size} min=${4} max=${300} onSave=${size} /><button aria-label="Smaller" onClick=${() => size(mark.size - (mark.size > 24 ? 4 : 1))}>A−</button><button aria-label="Larger" onClick=${() => size(mark.size + (mark.size >= 24 ? 4 : 1))}>A+</button></div>
      <div class="field"><span>Colour</span><div class="swatches">${['#1f2529', ...COLORS].map((c) => html`<button type="button" aria-label=${'Colour ' + c} aria-pressed=${c === mark.color} style=${{ background: c }} onClick=${() => { keep('ink', c); save({ color: c }); }}></button>`)}</div></div>`}`
    : edit && html`<div class="field"><span>Colour</span><${Pens} value=${mark.color} onPick=${(c) => { setHue(c); save({ color: c }); }} /></div>`}
    <label class="field"><span>Layer</span><select disabled=${!edit} value=${mark.dept || ''} onChange=${(e) => save({ dept: e.target.value || null })}><option value="">General</option>${deptList.map((d) => html`<option value=${d.id}>${d.name}</option>`)}</select></label>
    <p class="hint">${edit ? `Drag to move it, or drag its corner to resize. ` : ''}On a department's layer, it hides and prints with that department.</p>
    ${edit && html`<div class="row"><button class="danger-text" onClick=${() => remove(mark)}>Delete</button></div>`}</section>`;
}

function CueEditor({ store, cue, depts, deptList, doc, openChart, remove, swap, cues, back }) {
  const edit = store.canEdit, save = (patch) => store.mutate([{ id: cue.id, type: 'cue', patch }]), charts = store.list('chart').slice().sort(byOrder), box = useRef();
  const fresh = Date.now() - cue.order < 1500 && !cue.text;
  useLayoutEffect(() => { if (fresh && edit) box.current?.querySelector('textarea')?.focus({ preventScroll: true }); }, []);
  const i = cues.findIndex((c) => c.id === cue.id);
  return html`<section class="group" ref=${box}><button class="ghost back" onClick=${back}>← Cue list</button><h3><i style=${{ background: cueColor(cue, depts) }}></i>${cueLabel(cue, depts)}</h3>
    <label class="field"><span>Type</span><select disabled=${!edit} value=${cue.kind} onChange=${(e) => save({ kind: e.target.value, ...(e.target.value !== 'note' && !cue.dept ? { dept: deptList[0]?.id } : {}) })}><option value="cue">Cue (called with GO)</option><option value="standby">Standby</option><option value="note">Blocking note</option></select></label>
    ${cue.kind !== 'note' && html`<div class="row2"><label class="field"><span>Department</span><select disabled=${!edit} value=${cue.dept} onChange=${(e) => save({ dept: e.target.value })}>${deptList.map((d) => html`<option value=${d.id}>${d.name}</option>`)}</select></label><${Field} label=${cue.kind === 'standby' ? 'Numbers, such as 5–8' : 'Number'} value=${cue.number} disabled=${!edit} onSave=${(v) => save({ number: v.trim() })} /></div>
    ${edit && html`<div class="row tight"><span class="hint">Add to number</span>${['↑', '↓'].map((a) => html`<button aria-label=${a === '↑' ? 'Up arrow' : 'Down arrow'} onClick=${() => { const n = (store.get(cue.id).number || '').replace(/\s*[↑↓]$/, ''); save({ number: `${n} ${a}`.trim() }); }}>${a}</button>`)}</div>`}`}
    <${Field} area label=${cue.kind === 'note' ? 'Blocking' : 'What happens, or the word to call it on'} value=${cue.text} disabled=${!edit} onSave=${(text) => save({ text })} />
    ${cue.kind !== 'note' && html`<label class="check"><input type="checkbox" disabled=${!edit} checked=${!!cue.joined} onChange=${(e) => save({ joined: e.target.checked })} />Call together with the ${cue.kind} above</label>`}
    ${doc && html`<label class="field"><span>Marker on the script</span><select disabled=${!edit} value=${cue.shape || ''} onChange=${(e) => save(e.target.value ? { shape: e.target.value, h: cue.h || 0.022, w: cue.w || 0.2, x: Math.min(cue.x ?? 0.7, e.target.value === 'box' ? 1 - (cue.w || 0.2) : 1) } : { shape: null })}>${SHAPES.map(([k, l]) => html`<option value=${k}>${l}</option>`)}</select></label>`}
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
