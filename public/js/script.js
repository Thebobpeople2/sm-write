import { html, useState, useRef, useEffect, useLayoutEffect, useMemo, useStore, useKeys, Field, NumField, Modal, ask, pickFile, toast } from './ui.js';
import { saveFile } from './store.js';
import { loadScript, openPdf } from './doc.js';
import { uid, byOrder, byPlace, between, suggestNumber, cueLabel, isVisible, TEXT_LINE, HIGHLIGHTS, COLORS } from './logic.js';
import { Overlay, settle, marker, margins, pageTotal, homeX, cueColor, CUE_SIZE, NOTE } from './overlay.js';
import { useLayers } from './layers.js';

export const deptMap = (store) => new Map(store.list('dept').map((d) => [d.id, d]));
export const theScript = (store) => store.list('script').slice().sort(byOrder).at(-1);

export function useDoc(store) {
  const script = theScript(store), [st, set] = useState({});
  useEffect(() => {
    let live = true; set({});
    if (script) loadScript(store.id, script).then((doc) => live && set({ doc, id: script.fileId })).catch((e) => live && set({ error: e.message }));
    return () => { live = false; };
  }, [script?.fileId]);
  return { script, ...st };
}

/** One script page. The page image is drawn only when it is near the screen. */
export function Page({ doc, n, width, mg, cues, marks = [], depts, onDraw, ...rest }) {
  const ref = useRef(), canvas = useRef(), [near, setNear] = useState(false), ratio = doc.ratios[n - 1], h = width * ratio;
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
  return html`<div class=${'page' + (onDraw ? ' placing' : '')} ref=${ref} data-page=${n} style=${{ width: width * pageTotal(mg) + 'px', height: h + 'px' }} onPointerDown=${onDraw}>
    <div class="paper" ref=${canvas} style=${{ left: mg.l * width + 'px', width: width + 'px' }}></div>
    ${near && html`<${Overlay} ...${{ placed: settle(cues, depts, mg, ratio), marks, depts, W: width, h, mg, ...rest }} />`}</div>`;
}

export function usePageWidth(ref, total = 1, zoom = 1, deps = []) {
  const [w, set] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const f = () => set(el.clientWidth - 48);
    f(); const ro = new ResizeObserver(f); ro.observe(el); return () => ro.disconnect();
  }, deps);
  return w ? Math.floor(Math.max(300, Math.min(w, 1100) / total) * zoom) : 0;
}

const SHAPES = [['box', 'Box', 'Drag a box around the words'], ['end', 'End mark', 'Click where the line ends']];
const recall = (k, d) => { try { return JSON.parse(localStorage.getItem('pc-' + k)) ?? d; } catch { return d; } };
const keep = (k, v) => { try { localStorage.setItem('pc-' + k, JSON.stringify(v)); } catch { /* only a preference */ } };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const Eye = ({ on }) => html`<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" /><circle cx="12" cy="12" r="2.8" />${!on && html`<path d="M4 20 20 4" />`}</svg>`;

export function Script({ store, openChart }) {
  useStore(store);
  const [locked, setLocked] = useState(false), edit = store.canEdit && !locked;
  const { script, doc, error } = useDoc(store), depts = deptMap(store), layers = store.list('dept').slice().sort(byOrder), mg = margins(store.show);
  const cues = store.list('cue').slice().sort(byPlace), [hidden, setHidden] = useLayers(store);
  // What the next click on the script does: select, or add a cue, text or highlight on the active layer.
  const [mode, setMode] = useState('select'), [layer, setLayer] = useState(null), [stby, setStby] = useState(false);
  const [sel, setSelRaw] = useState(null), [filter, setFilter] = useState(''), [dialog, setDialog] = useState(null), [zoom, setZoom] = useState(1), [open, setOpenRaw] = useState(() => recall('panel', true)), [pageNow, setPageNow] = useState(1);
  const [ghost, setGhost] = useState(null), [draft, setDraft] = useState(null), [shape, setShapeRaw] = useState(() => (recall('shape') === 'end' ? 'end' : 'box')), [hue, setHueRaw] = useState(() => recall('hue', HIGHLIGHTS[0][1]));
  const setShape = (v) => { setShapeRaw(v); keep('shape', v); }, setHue = (v) => { setHueRaw(v); keep('hue', v); }, setOpen = (v) => { setOpenRaw(v); keep('panel', v); };
  const setSel = (id) => { setSelRaw(id); if (id) setOpenRaw(true); };
  const scroller = useRef(), width = usePageWidth(scroller, pageTotal(mg), zoom, [!!doc]);
  const pages = useMemo(() => {
    const m = new Map(), at = (p) => { if (!m.has(p)) m.set(p, { cues: [], marks: [] }); return m.get(p); }, live = (r) => (ghost?.id === r.id ? { ...r, ...ghost } : r);
    for (const c of cues.map(live).sort(byPlace)) if (isVisible(c, hidden)) at(c.page).cues.push(c);
    for (const k of store.list('mark').map(live).sort(byOrder)) if (isVisible(k, hidden)) at(k.page).marks.push(k);
    return m;
  }, [store.version, ghost, hidden]);
  const rec = sel && store.recs.get(sel), item = sel && store.get(sel), cue = rec?.type === 'cue' ? item : null, mark = rec?.type === 'mark' ? item : null;
  const xMin = -mg.l, xMax = 1 + mg.r, dept = layer && layer !== 'note' ? layer : null;
  const kind = mode === 'cue' ? (layer === 'note' ? 'note' : stby ? 'standby' : 'cue') : mode, adding = edit && mode !== 'select';

  /** Choosing what to add also shows its layer, so nothing vanishes as you place it. */
  function start(m, l = layer, s = false) {
    setMode(m); setLayer(l); setStby(s); setSelRaw(null);
    const need = [l, m === 'cue' ? (s ? 'standby' : null) : m].filter((k) => k && hidden.has(k));
    if (need.length) { const n = new Set(hidden); need.forEach((k) => n.delete(k)); setHidden(n); }
  }
  const stop = () => { setMode('select'); setLayer(null); setStby(false); };
  const clickLayer = (id) => (!edit ? null : mode === 'cue' && layer === id ? stop() : start('cue', id, stby && id !== 'note'));

  function addCue(pos) {
    const id = uid(), c = { ...pos, kind, dept, order: Date.now(), size: recall('cueSize', CUE_SIZE) };
    if (kind === 'cue' && depts.get(dept)?.code) c.number = suggestNumber(cues, dept, { id, ...pos });
    if (doc) { // fix the text's place now, so later cues never push it around
      const p = settle([...cues.filter((x) => x.page === pos.page), { ...c, id }], depts, mg, doc.ratios[pos.page - 1]);
      Object.assign(c, { lx: p.at(-1).lx, ly: p.at(-1).ly });
    }
    store.mutate([{ id, type: 'cue', patch: c }]); setSel(id); if (doc) stop();
  }
  function addMark(patch) {
    const id = uid();
    store.mutate([{ id, type: 'mark', patch: { kind, dept, order: Date.now(), ...patch } }]);
    if (kind === 'text') { setSel(id); stop(); } // highlighting usually comes in runs, so that tool stays on
  }
  function addAtEnd() { const l = cues.at(-1); addCue({ page: l?.page || 1, y: l ? l.y + 1 : 1, x: 0.9, shape: 'end', h: 0.022 }); }
  function goPage(n, y = 0) {
    const el = scroller.current?.querySelector(`[data-page="${n}"]`);
    if (el) scroller.current.scrollTo({ top: y ? el.offsetTop + y * el.offsetHeight - scroller.current.clientHeight / 3 : el.offsetTop - 12 });
  }
  const jump = (c) => { setSel(c.id); goPage(c.page, c.y); };
  function onScroll() {
    const s = scroller.current, mid = s.scrollTop + s.clientHeight / 3;
    let n = 1; for (const el of s.children) if (el.offsetTop <= mid) n = Number(el.dataset.page); else break;
    if (n !== pageNow) setPageNow(n);
  }
  const spot = (el, e) => { const r = el.getBoundingClientRect(); return { page: Number(el.dataset.page), x: (e.clientX - r.left) / width - mg.l, y: clamp((e.clientY - r.top) / r.height, 0, 1), ratio: r.height / width }; };
  function follow(e, move, end) {
    const id = e.pointerId, mv = (ev) => { if (ev.pointerId === id) move(ev); };
    const done = (ev) => { if (ev.pointerId !== id) return; removeEventListener('pointermove', mv); removeEventListener('pointerup', done); removeEventListener('pointercancel', done); end(ev.type === 'pointerup'); };
    addEventListener('pointermove', mv); addEventListener('pointerup', done); addEventListener('pointercancel', done);
  }

  /** Draw something new. Boxes follow the drag; everything else is one click. */
  function draw(e) {
    if (e.button) return;
    e.preventDefault(); document.activeElement?.blur?.();
    const el = e.currentTarget, a = spot(el, e), isHl = kind === 'highlight', isText = kind === 'text', boxed = isHl || (!isText && shape === 'box');
    const color = isHl ? hue : kind === 'note' ? NOTE : depts.get(dept)?.color;
    let b = null;
    const rect = () => { const x0 = clamp(Math.min(a.x, b.x), xMin, xMax), x1 = clamp(Math.max(a.x, b.x), xMin, xMax); return { x: x0, y: Math.min(a.y, b.y), w: x1 - x0, h: Math.abs(a.y - b.y) }; };
    follow(e, (ev) => { if (boxed) { b = spot(el, ev); setDraft({ page: a.page, color, solid: isHl, ...rect() }); } }, (ok) => {
      setDraft(null); if (!ok) return;
      const r = b && rect(), real = r && r.w > 0.012 && r.h > 0.004;
      if (isText) return addMark({ page: a.page, x: clamp(a.x, xMin, xMax - 0.02), y: a.y, text: 'Text', size: recall('size', 14), color: depts.get(dept)?.color || recall('ink', '#1f2529') });
      if (isHl) return real ? addMark({ page: a.page, ...r, color: hue }) : toast('Drag across the words to highlight them.');
      if (shape === 'box') return addCue(real ? { page: a.page, x: r.x, y: r.y + r.h, w: r.w, h: r.h, shape } : { page: a.page, x: clamp(a.x - 0.1, xMin, xMax - 0.2), y: Math.min(1, a.y + 0.011), w: 0.2, h: 0.022, shape });
      addCue({ page: a.page, x: clamp(a.x, xMin, xMax - 0.01), y: Math.min(1, a.y + 0.009), shape, h: 0.022 });
    });
  }
  /** Drag something on the page. A cue's text ('label') and its marker ('move') go separately. */
  function grab(e, r, how) {
    if (e.button) return;
    e.preventDefault(); e.stopPropagation(); document.activeElement?.blur?.(); setSel(r.id);
    const el = e.target.closest('.page'), a = spot(el, e), isCue = r.kind !== 'text' && r.kind !== 'highlight';
    const home = isCue && settle(pages.get(r.page).cues, depts, mg, a.ratio).find((p) => p.c.id === r.id); let last = null;
    follow(e, (ev) => {
      if (!last && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 3) return;
      const own = spot(el, ev);
      if (how === 'label') last = { lx: clamp(home.lx + own.x - a.x, xMin, xMax - home.tw), ly: clamp(home.ly + own.y - a.y, home.th, 0.998) };
      else if (how === 'size') {
        if (r.kind === 'text') last = { size: clamp(Math.round((own.y - r.y) * own.ratio * 612 / (TEXT_LINE * r.text.split('\n').length)), 4, 300) };
        else if (r.kind === 'highlight') last = { w: clamp(own.x - r.x, 0.01, xMax - r.x), h: Math.max(0.005, own.y - r.y) };
        else { const top = r.y - r.h; last = { w: clamp(own.x - r.x, 0.01, xMax - r.x), h: Math.max(0.005, own.y - top), y: Math.max(top + 0.005, own.y), lx: home.lx, ly: home.ly }; }
      } else {
        const pg = document.elementsFromPoint(ev.clientX, ev.clientY).find((x) => x.classList.contains('page')); if (!pg) return;
        const p = spot(pg, ev), w = r.w || 0, x = r.x + p.x - a.x, y = r.y + p.y - a.y;
        last = isCue ? { page: p.page, x: clamp(x, xMin, xMax - w), y: clamp(y, r.h, 1), shape: r.shape, h: r.h, lx: home.lx, ly: home.ly }
          : { page: p.page, x: clamp(x, xMin, xMax - (w || 0.02)), y: clamp(y, 0, 1 - (r.h || 0.01)) };
      }
      setGhost({ id: r.id, ...last });
    }, (ok) => { if (ok && last) { store.mutate([{ id: r.id, type: isCue ? 'cue' : 'mark', patch: last }]); if (last.size) keep('size', last.size); } setGhost(null); });
  }
  useKeys((e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') { stop(); setSel(null); }
    if (!edit) return;
    const n = Number(e.code.replace('Digit', '')), k = e.key.toLowerCase();
    if (n >= 1 && layers[n - 1]) start('cue', layers[n - 1].id, e.shiftKey);
    if (k === 'b') start('cue', 'note');
    if (doc && k === 't') { e.preventDefault(); start('text'); }
    if (doc && k === 'h') start('highlight');
    if (k === 'v') stop();
    if (k === 's' && mode === 'cue' && dept) start('cue', layer, !stby);
    if ((e.key === 'Delete' || e.key === 'Backspace') && item) { e.preventDefault(); remove(item); }
  });
  const remove = (c) => { const isCue = store.recs.get(c.id).type === 'cue'; store.mutate([{ id: c.id, type: isCue ? 'cue' : 'mark', deleted: true }]); setSel(null); toast(`${isCue ? cueLabel(c, depts) : c.kind === 'text' ? 'Text' : 'Highlight'} deleted. Press Ctrl+Z to bring it back.`); };
  function swap(c, d) { const o = cues[cues.indexOf(c) + d]; if (o) store.mutate([{ id: c.id, type: 'cue', patch: { page: o.page, y: o.y, order: o.order } }, { id: o.id, type: 'cue', patch: { page: c.page, y: c.y, order: c.order } }]); }
  const toggle = (k) => { const n = new Set(hidden); n.has(k) ? n.delete(k) : n.add(k); setHidden(n); };
  const allKeys = [...layers.map((l) => l.id), 'note', 'standby', 'text', 'highlight'];
  function addLayer() { const id = uid(); store.mutate([{ id, type: 'dept', patch: { code: '', name: 'New layer', color: COLORS[layers.length % COLORS.length], order: (layers.at(-1)?.order || 0) + 1 } }]); setDialog({ layer: id }); }
  const shown = cues.filter((c) => isVisible(c, hidden) && (!filter || (filter === 'note' ? c.kind === 'note' : c.dept === filter && c.kind !== 'note')));
  const hint = !doc ? '' : locked ? 'Locked, so nothing can be moved by accident.' : !adding ? '' : kind === 'text' ? 'Click where the text goes' : kind === 'highlight' ? 'Drag across the words' : SHAPES.find(([k]) => k === shape)[2];
  const row = (id, name, color, menu) => html`<li key=${id} class=${`${mode === 'cue' && layer === id ? 'on' : ''}${hidden.has(id) ? ' off' : ''}`}>
    <button class="layer" aria-pressed=${mode === 'cue' && layer === id} disabled=${!edit} title=${edit ? `Add a cue on ${name}` : name} onClick=${() => clickLayer(id)}><i style=${{ background: color }}></i><span>${name}</span></button>
    <button class="eye" aria-label=${`${hidden.has(id) ? 'Show' : 'Hide'} ${name}`} aria-pressed=${!hidden.has(id)} onClick=${() => toggle(id)}><${Eye} on=${!hidden.has(id)} /></button>
    ${menu ? html`<button class="more" aria-label=${`Options for ${name}`} onClick=${menu}>⋮</button>` : html`<span class="more"></span>`}</li>`;

  return html`<div class=${'script' + (open ? '' : ' closed')}>
    <aside class="side layers-side">
      <div class="layers-head"><h2>Layers</h2><button class="eye" aria-label=${hidden.size ? 'Show all layers' : 'Hide all layers'} aria-pressed=${!hidden.size} onClick=${() => setHidden(new Set(hidden.size ? [] : allKeys))}><${Eye} on=${!hidden.size} /></button>
        ${edit ? html`<button class="more" aria-label="Add a layer" title="Add a layer" onClick=${addLayer}>+</button>` : html`<span class="more"></span>`}</div>
      <ul class="layer-list">${layers.map((l) => row(l.id, l.name, l.color, () => setDialog({ layer: l.id })))}${row('note', 'Blocking', NOTE)}</ul>
      ${edit && mode === 'cue' && html`<div class="place"><p>Adding to <b>${layer === 'note' ? 'Blocking' : depts.get(layer)?.name}</b></p>
        ${dept && html`<div class="seg" role="group" aria-label="Cue or standby"><button aria-pressed=${!stby} onClick=${() => setStby(false)}>Cue</button><button aria-pressed=${stby} onClick=${() => start('cue', layer, true)}>Standby</button></div>`}
        ${doc ? html`<div class="seg" role="group" aria-label="Marker">${SHAPES.map(([k, l, t]) => html`<button aria-pressed=${shape === k} title=${t} onClick=${() => setShape(k)}>${l}</button>`)}</div>` : html`<button class="primary block" onClick=${addAtEnd}>Add to the list</button>`}</div>`}
      <h3 class="also">Also show</h3>
      <ul class="layer-list small">${[['standby', 'Standbys'], ['text', 'Text'], ['highlight', 'Highlights']].map(([k, l]) => html`<li key=${k} class=${hidden.has(k) ? 'off' : ''}><span class="layer">${l}</span><button class="eye" aria-label=${`${hidden.has(k) ? 'Show' : 'Hide'} ${l}`} aria-pressed=${!hidden.has(k)} onClick=${() => toggle(k)}><${Eye} on=${!hidden.has(k)} /></button><span class="more"></span></li>`)}</ul>
    </aside>
    <section class="script-main">
      <div class="toolbar">
        ${store.canEdit && doc && html`<button class="tool" aria-pressed=${locked} title="Stop anything being moved or changed" onClick=${() => { setLocked(!locked); stop(); }}>${locked ? 'Unlock' : 'Lock'}</button>`}
        ${doc && html`<div class="tools" role="group" aria-label="Tool"><button class="tool" disabled=${!edit} aria-pressed=${edit && mode === 'select'} title="Select and move (V)" onClick=${stop}>Select</button><button class="tool" disabled=${!edit} aria-pressed=${mode === 'text'} title="Add text (T)" onClick=${() => (mode === 'text' ? stop() : start('text'))}>Text</button><button class="tool hl-tool" style=${{ '--h': hue }} disabled=${!edit} aria-pressed=${mode === 'highlight'} title="Highlight (H)" onClick=${() => (mode === 'highlight' ? stop() : start('highlight'))}>Highlight</button></div>`}
        ${mode === 'highlight' && html`<${Pens} value=${hue} onPick=${setHue} />`}
        <span class="hint grow">${hint}</span>
        ${doc && html`<div class="pager"><button class="tool" aria-label="Previous page" disabled=${pageNow <= 1} onClick=${() => goPage(pageNow - 1)}>‹</button><select aria-label="Go to page" value=${pageNow} onChange=${(e) => goPage(Number(e.target.value))}>${doc.ratios.map((_, i) => html`<option value=${i + 1}>Page ${i + 1}</option>`)}</select><button class="tool" aria-label="Next page" disabled=${pageNow >= doc.count} onClick=${() => goPage(pageNow + 1)}>›</button></div>
        <button class="tool" aria-label="Zoom out" onClick=${() => setZoom(Math.max(0.5, zoom - 0.1))}>−</button><button class="tool" aria-label="Zoom in" onClick=${() => setZoom(Math.min(2.5, zoom + 0.1))}>+</button>`}
        ${edit && html`${doc && html`<button class="tool" onClick=${() => setDialog('margins')}>Margins</button>`}<button class="tool" onClick=${() => setDialog('import')}>${script ? 'Replace script' : 'Add script'}</button>`}</div>
      ${doc ? html`<div class="pages" ref=${scroller} onScroll=${onScroll}>${width > 0 && doc.ratios.map((_, i) => html`<${Page} key=${script.fileId + i} doc=${doc} n=${i + 1} width=${width} mg=${mg} depts=${depts} cues=${pages.get(i + 1)?.cues || []} marks=${pages.get(i + 1)?.marks} selected=${sel} onDraw=${adding ? draw : null} onPick=${(c) => setSel(c.id)} grab=${edit && !adding ? grab : null} draft=${draft?.page === i + 1 ? draft : null} />`)}</div>`
      : error ? html`<div class="empty"><h2>The script didn't open</h2><p>${error}</p></div>`
      : script ? html`<div class="empty"><p>Opening the script…</p></div>`
      : html`<div class="empty"><h2>No script yet</h2><p>Add your script as a PDF, or paste the text. Then click a layer and mark the words to place a cue.</p>${edit && html`<button class="primary" onClick=${() => setDialog('import')}>Add script</button><p class="hint">No script to hand? You can still build the cue list. Click a layer on the left.</p>`}</div>`}
    </section>
    <aside class="side right"><button class="drawer" aria-expanded=${open} aria-label=${open ? 'Hide the cue list' : 'Show the cue list'} onClick=${() => setOpen(!open)}>${open ? '›' : '‹'}</button>${open && html`
      ${cue ? html`<${CueEditor} key=${cue.id} ...${{ store, edit, cue, depts, layers, doc, openChart, remove, swap, cues }} back=${() => setSel(null)} />`
      : mark ? html`<${MarkEditor} key=${mark.id} ...${{ store, edit, mark: ghost?.id === mark.id ? { ...mark, ...ghost } : mark, deptList: layers, remove, setGhost, setHue }} back=${() => setSel(null)} />` : html`
      <div class="side-head"><h2>Cue list</h2><select aria-label="Show" value=${filter} onChange=${(e) => setFilter(e.target.value)}><option value="">Everything</option>${layers.map((d) => html`<option value=${d.id}>${d.name}</option>`)}<option value="note">Blocking</option></select></div>
      ${shown.length ? html`<ul class="cue-list">${shown.map((c) => html`<li key=${c.id}><button onClick=${() => jump(c)}><i style=${{ background: cueColor(c, depts) }}></i><b>${cueLabel(c, depts)}</b><span>${c.text || ''}</span><em>${doc ? 'p. ' + c.page : ''}</em></button></li>`)}</ul>` : html`<p class="hint pad">${!cues.length ? 'Cues appear here in script order.' : hidden.size ? 'Nothing to show. Some layers are hidden.' : 'Nothing on this layer yet.'}</p>`}`}`}
    </aside>
    ${dialog === 'import' && html`<${ImportScript} store=${store} replacing=${!!script} onClose=${() => setDialog(null)} />`}
    ${dialog === 'margins' && html`<${Margins} store=${store} onClose=${() => setDialog(null)} />`}
    ${dialog?.layer && html`<${LayerEditor} store=${store} edit=${edit} id=${dialog.layer} layers=${layers} only=${() => { setHidden(new Set([...layers.filter((l) => l.id !== dialog.layer).map((l) => l.id), 'note'])); setDialog(null); }} onClose=${() => setDialog(null)} />`}
  </div>`;
}

const Pens = ({ value, onPick }) => html`<div class="swatches pens" role="group" aria-label="Highlighter colour">${HIGHLIGHTS.map(([n, c]) => html`<button type="button" aria-label=${n} title=${n} aria-pressed=${c === value} style=${{ background: c }} onClick=${() => onPick(c)}></button>`)}</div>`;

function MarkEditor({ store, edit, mark, deptList, remove, setGhost, setHue, back }) {
  const isText = mark.kind === 'text', box = useRef();
  const save = (patch) => { setGhost(null); store.mutate([{ id: mark.id, type: 'mark', patch }]); };
  useLayoutEffect(() => { if (isText && edit && Date.now() - mark.order < 1500) { const t = box.current?.querySelector('textarea'); t?.focus({ preventScroll: true }); t?.select(); } }, []);
  const size = (n) => { n = Math.min(300, Math.max(4, Math.round(n * 10) / 10)); keep('size', n); save({ size: n }); };
  return html`<section class="group" ref=${box}><button class="ghost back" onClick=${back}>← Cue list</button><h3>${isText ? 'Text' : 'Highlight'}</h3>
    ${isText ? html`<${Field} area label="Words" value=${store.get(mark.id)?.text} disabled=${!edit} onDraft=${(text) => setGhost(text == null ? null : { id: mark.id, text })} onSave=${(text) => (text.trim() ? save({ text }) : remove(mark))} />
      ${edit && html`<div class="size"><${NumField} label="Size (points)" value=${mark.size} min=${4} max=${300} onSave=${size} /><button aria-label="Smaller" onClick=${() => size(mark.size - (mark.size > 24 ? 4 : 1))}>A−</button><button aria-label="Larger" onClick=${() => size(mark.size + (mark.size >= 24 ? 4 : 1))}>A+</button></div>
      <div class="field"><span>Colour</span><div class="swatches">${['#1f2529', ...COLORS].map((c) => html`<button type="button" aria-label=${'Colour ' + c} aria-pressed=${c === mark.color} style=${{ background: c }} onClick=${() => { keep('ink', c); save({ color: c }); }}></button>`)}</div></div>`}`
    : edit && html`<div class="field"><span>Colour</span><${Pens} value=${mark.color} onPick=${(c) => { setHue(c); save({ color: c }); }} /></div>`}
    <label class="field"><span>Layer</span><select disabled=${!edit} value=${mark.dept || ''} onChange=${(e) => save({ dept: e.target.value || null })}><option value="">General</option>${deptList.map((d) => html`<option value=${d.id}>${d.name}</option>`)}</select></label>
    <p class="hint">${edit ? `Drag to move it, or drag its corner to resize. ` : ''}It hides and prints with its layer.</p>
    ${edit && html`<div class="row"><button class="danger-text" onClick=${() => remove(mark)}>Delete</button></div>`}</section>`;
}

function CueEditor({ store, edit, cue, depts, layers, doc, openChart, remove, swap, cues, back }) {
  const save = (patch) => store.mutate([{ id: cue.id, type: 'cue', patch }]), charts = store.list('chart').slice().sort(byOrder), box = useRef();
  const note = cue.kind === 'note', plain = !note && !depts.get(cue.dept)?.code, size = cue.size || CUE_SIZE;
  useLayoutEffect(() => { if (edit && Date.now() - cue.order < 1500 && !cue.text) { const t = box.current?.querySelector(note ? 'textarea' : '.cue-name input'); t?.focus({ preventScroll: true }); t?.select(); } }, []);
  const resize = (n) => { n = Math.min(300, Math.max(4, Math.round(n * 10) / 10)); keep('cueSize', n); save({ size: n }); };
  const i = cues.findIndex((c) => c.id === cue.id);
  return html`<section class="group" ref=${box}><button class="ghost back" onClick=${back}>← Cue list</button><h3><i style=${{ background: cueColor(cue, depts) }}></i>${cueLabel(cue, depts)}</h3>
    ${!note && html`<div class="cue-name"><${Field} label=${plain ? 'Words on the script' : `After “${depts.get(cue.dept)?.code}”, such as 5 or 3, 4 & 11`} value=${cue.number} disabled=${!edit} onSave=${(v) => save({ number: v.trim() })} /></div>
    ${edit && html`<div class="row tight"><span class="hint">Add</span>${['↑', '↓'].map((a) => html`<button aria-label=${a === '↑' ? 'Up arrow' : 'Down arrow'} onClick=${() => { const n = (store.get(cue.id).number || '').replace(/\s*[↑↓]$/, ''); save({ number: `${n} ${a}`.trim() }); }}>${a}</button>`)}</div>`}`}
    <div class="row2"><label class="field"><span>Type</span><select disabled=${!edit} value=${cue.kind} onChange=${(e) => save({ kind: e.target.value, ...(e.target.value !== 'note' && !cue.dept ? { dept: layers[0]?.id } : {}) })}><option value="cue">Cue</option><option value="standby">Standby</option><option value="note">Blocking</option></select></label>
      ${!note && html`<label class="field"><span>Layer</span><select disabled=${!edit} value=${cue.dept} onChange=${(e) => save({ dept: e.target.value })}>${layers.map((d) => html`<option value=${d.id}>${d.name}</option>`)}</select></label>`}</div>
    <${Field} area label=${note ? 'Blocking' : 'Description, or the word to call it on'} value=${cue.text} disabled=${!edit} onSave=${(text) => save({ text })} />
    ${!note && doc && html`<label class="check"><input type="checkbox" disabled=${!edit} checked=${!!cue.showText} onChange=${(e) => save({ showText: e.target.checked })} />Show the description on the script</label>`}
    ${!note && html`<label class="check"><input type="checkbox" disabled=${!edit} checked=${!!cue.joined} onChange=${(e) => save({ joined: e.target.checked })} />Call together with the ${cue.kind} above</label>`}
    ${doc && html`${edit && html`<div class="size"><${NumField} label="Text size (points)" value=${size} min=${4} max=${300} onSave=${resize} /><button aria-label="Smaller" onClick=${() => resize(size - 1)}>A−</button><button aria-label="Larger" onClick=${() => resize(size + 1)}>A+</button></div>`}
    <div class="row2"><label class="field"><span>Marker</span><select disabled=${!edit} value=${marker(cue).shape} onChange=${(e) => { const m = marker(cue), w = cue.w || 0.2; save({ shape: e.target.value, y: m.y, h: m.h, ...(e.target.value === 'box' ? { w, x: Math.min(cue.x ?? 0.7, 1 - w) } : {}) }); }}>${SHAPES.map(([k, l]) => html`<option value=${k}>${l}</option>`)}</select></label>
      <${NumField} label=${`Page (1 to ${doc.count})`} min=${1} max=${doc.count} value=${cue.page} disabled=${!edit} onSave=${(p) => save({ page: Math.round(p) })} /></div>
    ${edit && html`<p class="hint">Drag the text or the marker on the script. Each moves on its own.</p>`}`}
    <label class="field"><span>Stage chart from here</span><select disabled=${!edit} value=${cue.chartId || ''} onChange=${(e) => save({ chartId: e.target.value || null })}><option value="">None</option>${charts.map((c, n) => html`<option value=${c.id}>${n + 1}. ${c.name}</option>`)}</select></label>
    ${cue.chartId && store.get(cue.chartId) && html`<button class="block" onClick=${() => openChart(cue.chartId)}>Open this chart</button>`}
    ${edit && html`<div class="row">${!doc && html`<button disabled=${i <= 0} onClick=${() => swap(cue, -1)}>Move up</button><button disabled=${i >= cues.length - 1} onClick=${() => swap(cue, 1)}>Move down</button>`}<button class="danger-text" onClick=${() => remove(cue)}>Delete</button></div>`}</section>`;
}

const WIDTHS = [[0, 'None'], [0.15, 'Narrow'], [0.25, 'Medium'], [0.4, 'Wide']];
function Margins({ store, onClose }) {
  useStore(store);
  const mg = margins(store.show);
  function set(k, v) {
    const next = { ...mg, [k]: v }, was = homeX(mg), now = homeX(next);
    // Text still sitting where new cues start moves with that spot. Text someone placed elsewhere stays.
    const ops = store.list('cue').filter((c) => c.lx != null && Math.abs(c.lx - was) < 0.004).map((c) => ({ id: c.id, type: 'cue', patch: { lx: now } }));
    store.mutate([{ id: store.id, type: 'show', patch: { marginL: next.l, marginR: next.r } }, ...ops]);
  }
  return html`<${Modal} title="Margins" onClose=${onClose}><p class="hint">Adds blank space beside every page for your cues and notes. This changes the page for the whole team and in print.</p>
    <div class="row2">${[['l', 'Left'], ['r', 'Right']].map(([k, l]) => html`<label class="field"><span>${l}</span><select value=${mg[k]} onChange=${(e) => set(k, Number(e.target.value))}>${WIDTHS.map(([v, n]) => html`<option value=${v}>${n}</option>`)}</select></label>`)}</div><//>`;
}

function LayerEditor({ store, edit, id, layers, only, onClose }) {
  const l = store.get(id); if (!l) return null;
  const save = (patch) => store.mutate([{ id, type: 'dept', patch }]), i = layers.findIndex((x) => x.id === id);
  const move = (d) => { const a = layers[i + d], b = layers[i + 2 * d]; save({ order: d < 0 ? between(b?.order, a.order) : between(a.order, b?.order) }); };
  async function remove() {
    const on = [...store.list('cue').map((c) => ({ ...c, t: 'cue' })), ...store.list('mark').map((m) => ({ ...m, t: 'mark' }))].filter((c) => c.dept === id);
    if (on.length && !await ask({ title: `Delete ${l.name}?`, body: `This also deletes the ${on.length} ${on.length === 1 ? 'item' : 'items'} on this layer. You can undo it with Ctrl+Z.`, action: 'Delete layer' })) return;
    store.mutate([...on.map((c) => ({ id: c.id, type: c.t, deleted: true })), { id, type: 'dept', deleted: true }]); onClose();
  }
  return html`<${Modal} title=${l.name} onClose=${onClose}><button class="block" onClick=${only}>Show only this layer</button>
    ${edit && html`<${Field} label="Layer name" maxlength="40" value=${l.name} onSave=${(v) => v.trim() && save({ name: v.trim() })} />
    <${Field} label="Written before each cue, such as LxQ (leave empty for plain words)" maxlength="16" value=${l.code} onSave=${(v) => save({ code: v.trim() })} />
    <label class="field"><span>Colour</span><input type="color" value=${l.color} onChange=${(e) => save({ color: e.target.value })} /></label>
    <footer><button disabled=${i <= 0} onClick=${() => move(-1)}>Move up</button><button disabled=${i >= layers.length - 1} onClick=${() => move(1)}>Move down</button><button class="danger-text" onClick=${remove}>Delete</button></footer>`}<//>`;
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
