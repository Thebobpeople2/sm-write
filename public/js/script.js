import { html, useState, useRef, useEffect, useLayoutEffect, useMemo, useStore, useKeys, Field, NumField, Modal, ask, pickFile, toast } from './ui.js';
import { saveFile } from './store.js';
import { loadScript, openPdf, pdfLines, shrinkPdf } from './doc.js';
import { readCues } from './readcues.js';
import { Scenes } from './scenes.js';
import { CheckPanel } from './check.js';
import { checkCues } from './checkcues.js';
import { uid, byOrder, byPlace, between, suggestNumber, cueLabel, isVisible, TEXT_LINE, deleteCueOps, scriptOrder, buildSteps, pageRef, pageName, textTall, isPlace, breakName, scaleFmt, refit, HIGHLIGHTS, COLORS, textColors, pageRange, DEFAULT_DEPTS, parseTimer, sceneMarks, markScene, timeWords, waitWords, calledWith, numLook, chartName } from './logic.js';
import { Overlay, settle, marker, margins, pageTotal, homeX, cueColor, CUE_SIZE, NOTE } from './overlay.js';
import { RichText } from './richtext.js';
import { useLayers } from './layers.js';
import { BlockPane, Tray, Carried, useCarry } from './blocking.js';
import { NumberBox, NumberSteps, AnyColor } from './look.js';

export const deptMap = (store) => new Map(store.list('dept').map((d) => [d.id, d]));
export const theScript = (store) => store.list('script').slice().sort(byOrder).at(-1);

export function useDoc(store, on = true) {
  const script = theScript(store), [st, set] = useState({});
  useEffect(() => {
    let live = true; set({});
    if (script && on) loadScript(store.id, script).then((doc) => live && set({ doc, id: script.fileId })).catch((e) => live && set({ error: e.message }));
    return () => { live = false; };
  }, [script?.fileId, on]);
  return { script, ...st };
}

/** One script page. The page image is drawn only when it is near the screen. */
export function Page({ doc, n, width, mg, cues, marks = [], depts, onDraw, onOpen, naming, onNamed, ...rest }) {
  const ref = useRef(), canvas = useRef(), [near, setNear] = useState(false), ratio = doc.ratios[n - 1], h = width * ratio, placed = near ? settle(cues, depts, mg, ratio) : [];
  const nameAt = () => { const m = marks.find((x) => x.id === naming), p = placed.find((x) => x.c.id === naming); return m ? { mark: m, x: m.x, y: m.y } : p && { x: p.lx, y: p.ly - p.th, fs: p.fs, color: p.c.color || cueColor(p.c, depts), value: p.c.kind === 'note' ? p.c.text : p.c.kind === 'timer' ? cueLabel(p.c, depts) : p.c.number }; };
  const spot = near && naming && nameAt();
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
  return html`<div class=${'page' + (onDraw ? ' placing' : '')} ref=${ref} data-page=${n} style=${{ width: width * pageTotal(mg) + 'px', height: h + 'px' }} onPointerDown=${onDraw} onDblClick=${(e) => { const d = e.target.closest?.('[data-mark],[data-cue],[data-marker]')?.dataset; if (d) onOpen?.(d.mark || d.cue || d.marker); }}>
    <div class="paper" ref=${canvas} style=${{ left: mg.l * width + 'px', width: width + 'px' }}></div>
    ${near && html`<${Overlay} ...${{ placed, marks, depts, W: width, h, mg, ...rest }} />`}
    ${spot && spot.mark && html`<${RichText} key=${naming} mark=${spot.mark} left=${(mg.l + spot.x) * width} top=${spot.y * h} scale=${width / 612} pageWidth=${width * pageTotal(mg)} colors=${textColors([...depts.values()].sort(byOrder))} onDone=${(v) => onNamed(naming, v)} />`}
    ${spot && !spot.mark && html`<${InlineWords} key=${naming} ...${spot} left=${(mg.l + spot.x) * width} top=${spot.y * h} px=${spot.fs * width} onDone=${(v) => onNamed(naming, v)} />`}</div>`;
}

/** Type straight onto the page. Enter or clicking away keeps it, Escape leaves it as it was. */
function InlineWords({ value, area, left, top, px, color, onDone }) {
  const [v, setV] = useState(value || ''), ref = useRef(), state = useRef({}); state.current.v = v; state.current.onDone = onDone;
  const end = (keepIt) => { const s = state.current; if (s.done) return; s.done = true; s.onDone(keepIt ? s.v.trim() : null); };
  useLayoutEffect(() => { ref.current.focus({ preventScroll: true }); ref.current.select(); }, []);
  const lines = v.split('\n'), props = { ref, class: 'inline-words', value: v, 'aria-label': 'Words on the script', style: { left: left + 'px', top: top + 'px', fontSize: Math.max(px, 8) + 'px', color, width: Math.max(7, ...lines.map((l) => l.length + 2)) * 0.62 + 'em' }, onInput: (e) => setV(e.target.value), onBlur: () => end(true), onPointerDown: (e) => e.stopPropagation(), onDblClick: (e) => e.stopPropagation(),
    onKeyDown: (e) => { if (e.key === 'Enter' && !(area && e.shiftKey) && !e.isComposing) { e.preventDefault(); end(true); } if (e.key === 'Escape') { e.stopPropagation(); end(false); } } };
  return area ? html`<textarea rows=${lines.length} ...${props}></textarea>` : html`<input ...${props} />`;
}


export function usePageWidth(ref, total = 1, zoom = 1, deps = []) {
  const [w, set] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const f = () => { const s = getComputedStyle(el); set(el.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight)); };
    f(); const ro = new ResizeObserver(f); ro.observe(el); return () => ro.disconnect();
  }, deps);
  return w ? Math.floor(Math.max(300, Math.min(w, 1100) / total) * zoom) : 0;
}

const SHAPES = [['box', 'Box', 'Drag a box around the words'], ['end', 'End mark', 'Click where the line ends']];
const recall = (k, d) => { try { return JSON.parse(localStorage.getItem('pc-' + k)) ?? d; } catch { return d; } };
const keep = (k, v) => { try { localStorage.setItem('pc-' + k, JSON.stringify(v)); } catch { /* only a preference */ } };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const Eye = ({ on }) => html`<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" /><circle cx="12" cy="12" r="2.8" />${!on && html`<path d="M4 20 20 4" />`}</svg>`;

const phone = () => matchMedia('(max-width:760px)').matches;
export function Script({ store, openChart, onDownload }) {
  useStore(store);
  const [locked, setLocked] = useState(phone), edit = store.canEdit && !locked;
  const { script, doc, error } = useDoc(store), depts = deptMap(store), layers = store.list('dept').slice().sort(byOrder), mg = margins(store.show);
  const cues = scriptOrder(store.list('cue')), [hidden, setHidden] = useLayers(store);
  // What the next click on the script does: select, or add a cue, text or highlight on the active layer.
  const [mode, setMode] = useState('select'), [layer, setLayer] = useState(null), [stby, setStby] = useState(false);
  const [sel, setSel] = useState(null), [editing, setEditing] = useState(false), [naming, setNaming] = useState(null), [sheet, setSheet] = useState(null), [filter, setFilter] = useState(''), [dialog, setDialog] = useState(null), [zoom, setZoom] = useState(1), [open, setOpenRaw] = useState(() => recall('panel', true)), [pageNow, setPageNow] = useState(1);
  const [ghost, setGhost] = useState(null), [draft, setDraft] = useState(null), [shape, setShapeRaw] = useState(() => (recall('shape') === 'end' ? 'end' : 'box')), [hue, setHueRaw] = useState(() => recall('hue', HIGHLIGHTS[0][1]));
  const setShape = (v) => { setShapeRaw(v); keep('shape', v); }, setHue = (v) => { setHueRaw(v); keep('hue', v); }, setOpen = (v) => { setOpenRaw(v); keep('panel', v); };
  const openEditor = (id) => { if (store.recs.get(id)?.data?.kind === 'num') { setSel(id); return edit && setDialog({ num: id }); } setBlocking(false); setSel(id); setEditing(true); setOpenRaw(true); setSheet('list'); }, closeEditor = () => setEditing(false);
  const [multi, setMulti] = useState(new Set()), [picking, setPicking] = useState(false), [tab, setTab] = useState(() => { try { const t = sessionStorage.getItem('pc-side'); sessionStorage.removeItem('pc-side'); return t || 'cues'; } catch { return 'cues'; } });
  // Blocking: the script with the chart for the page on screen beside it. `arm` is a number tapped in the tray, waiting for its place.
  const [blocking, setBlockingRaw] = useState(false), [arm, setArm] = useState(null), [chartSel, setChartSel] = useState(new Set()), [glow, setGlow] = useState(null), pane = useRef(null), here = useRef(null);
  // `solo` is the chart alone. The script stays behind it, so its page still says which chart to show.
  const [solo, setSolo] = useState(false), wanted = useRef(null); useState(() => { try { wanted.current = Number(sessionStorage.getItem('pc-block')) || null; sessionStorage.removeItem('pc-block'); } catch { /* opens at the top */ } });
  const setBlocking = (on) => { setBlockingRaw(on); setArm(null); setChartSel(new Set()); setGlow(null); };
  const scroller = useRef(), width = usePageWidth(scroller, pageTotal(mg), zoom, [!!doc]);
  const pages = useMemo(() => {
    const m = new Map(), at = (p) => { if (!m.has(p)) m.set(p, { cues: [], marks: [] }); return m.get(p); }, live = (r) => (ghost?.id === r.id ? { ...r, ...ghost } : r);
    for (const c of cues.map(live).sort(byPlace)) if (isVisible(c, hidden)) at(c.page).cues.push(c);
    for (const k of store.list('mark').map(live).sort(byOrder)) if (isVisible(k, hidden)) at(k.page).marks.push(k);
    return m;
  }, [store.version, ghost, hidden]);
  const rec = sel && store.recs.get(sel), item = sel && store.get(sel), cue = rec?.type === 'cue' ? item : null, mark = rec?.type === 'mark' ? item : null;
  const xMin = -mg.l, xMax = 1 + mg.r, active = layer === 'note' || depts.has(layer) ? layer : layers[0]?.id || 'note', dept = active === 'note' ? (mode === 'timer' ? layers[0]?.id || null : null) : active;
  const kind = mode === 'cue' ? (active === 'note' ? 'note' : stby ? 'standby' : 'cue') : mode, adding = edit && mode !== 'select';

  /** Choosing what to add also shows its layer, so nothing vanishes as you place it. */
  function start(m, l = active, s = false) {
    unpick(); setArm(null); setSolo(false); if (m === 'cue' && l !== 'note') setBlocking(false); setMode(m); setLayer(l); setStby(s); setSel(null); setEditing(false);
    if (hidden.has(l)) { const n = new Set(hidden); n.delete(l); setHidden(n); }
  }
  /** Several cues can be picked with Shift, or one tap at a time after Group with…, to be called together. */
  const unpick = () => { setMulti(new Set()); setPicking(false); };
  function pick(id) { const c = store.get(id); if (!c || c.kind === 'note') return toast('Blocking is not called, so it can\'t be grouped.'); const n = new Set(multi.size || !cue || cue.kind === 'note' || cue.id === id ? multi : [cue.id]); n.has(id) ? n.delete(id) : n.add(id); setMulti(n); setSel(null); setEditing(false); if (!n.size) setPicking(false); }
  const together = (id) => calledWith(cues, id);
  function group() {
    const list = cues.filter((c) => multi.has(c.id)); if (list.length < 2) return;
    const waits = list.filter((c) => c.kind === 'timer'), called = list.filter((c) => c.kind !== 'timer');
    if (!called.length) return toast('Pick the cue that starts the countdown too.');
    if (called.some((c) => c.kind !== called[0].kind)) return toast('Group standbys with standbys, and cues with cues. They are called at different times.');
    if (waits.length) { // what the cue was already called with stays with it
      const all = new Map([...list, ...called.flatMap((c) => together(c.id)?.cues || [])].map((c) => [c.id, c])), g = uid();
      store.mutate([...all.values()].map((c) => ({ id: c.id, type: 'cue', patch: { group: g, joined: null } }))); unpick(); return toast(`The countdown will start with ${called.map((c) => cueLabel(c, depts)).join(', ')}.`);
    }
    const g = uid(); store.mutate(list.map((c) => ({ id: c.id, type: 'cue', patch: { group: g, joined: null } }))); unpick(); toast(`${list.length} ${list[0].kind === 'standby' ? 'standbys' : 'cues'} will be called together, at the first one.`);
  }
  const ungroup = (s) => { store.mutate(s.cues.map((c) => ({ id: c.id, type: 'cue', patch: { group: null, joined: false } }))); unpick(); toast('They will be called separately.'); };
  const stop = () => { setMode('select'); setStby(false); };
  /** Scene markers: a line across the page where a scene starts, and one where it ends. */
  const [sceneTool, setSceneTool] = useState({ id: '', end: false }), [sceneSel, setSceneSel] = useState(null), [sceneGhost, setSceneGhost] = useState(null);
  const sceneList = store.list('scene').slice().sort(byOrder), unmarked = (list = sceneList) => list.find((s) => s.y == null && !s.break)?.id || '';
  function startScenes() { start('scene'); setSceneSel(null); setSceneTool({ id: unmarked(), end: false }); }
  function putScene(a) {
    const { id, end } = sceneTool, s = sceneList.find((x) => x.id === id), y = Math.round(a.y * 1e4) / 1e4;
    if (s) {
      const patch = markScene(s, end, { page: a.page, y }); if (!patch) return toast('The end has to come after the start.');
      store.mutate([{ id, type: 'scene', patch }]); return setSceneTool(end ? { id: unmarked(sceneList.filter((x) => x.id !== id)), end: false } : { id, end: true });
    }
    const i = sceneList.findIndex((x) => x.page > a.page || (x.page === a.page && (x.y ?? 0) > y)), at = i < 0 ? sceneList.length : i, nid = uid(), brk = id === 'break';
    store.mutate([{ id: nid, type: 'scene', patch: { ...(brk ? { name: breakName(sceneList), break: true } : { name: `Scene ${sceneList.filter((x) => !x.break).length + 1}` }), page: a.page, y, order: between(sceneList[at - 1]?.order, sceneList[at]?.order) } }]);
    setSceneTool({ id: nid, end: true }); setTab('scenes'); toast(brk ? 'Intermission added. Now click where it ends.' : 'Scene added. Change its name in the Scenes list.');
  }
  function dropSceneMark() { const { id, end } = sceneSel; store.mutate([{ id, type: 'scene', patch: end ? { endY: null } : { y: null } }]); setSceneSel(null); toast(store.get(id)?.break ? 'Marker removed. Intermission stays in the Scenes list.' : 'Marker removed. The scene keeps its pages.'); }
  function grabScene(e, m) {
    if (e.button) return; e.preventDefault(); e.stopPropagation(); document.activeElement?.blur?.(); unpick(); setSel(null); closeEditor(); setSceneSel({ id: m.id, end: m.end }); const from = spot(e.target.closest('.page'), e); let last = null;
    follow(e, (ev) => { if (!last && Math.abs(ev.clientY - e.clientY) < 3) return; const pg = document.elementsFromPoint(ev.clientX, ev.clientY).find((x) => x.classList.contains('page')); if (!pg) return; const p = spot(pg, ev); last = { page: p.page, y: clamp(m.y + p.y - from.y, 0, 1) }; setSceneGhost({ ...m, ...last }); },
      (ok) => { setSceneGhost(null); const s = store.get(m.id); if (!ok || !last || !s) return; const patch = markScene(s, m.end, last); patch ? store.mutate([{ id: m.id, type: 'scene', patch }]) : toast('The end has to come after the start.'); });
  }
  const lines = sceneMarks(sceneList).map((m) => (sceneGhost?.id === m.id && sceneGhost.end === m.end ? sceneGhost : m));
  function openBlocking() {
    if (blocking) return setBlocking(false); if (!doc) return toast('Add the script first. Blocking sits beside its pages.');
    stop(); setLayer('note'); closeEditor(); unpick(); setSel(null); setSheet(null); setBlocking(true);
    if (hidden.has('note')) { const n = new Set(hidden); n.delete('note'); setHidden(n); }
  }
  /** Put a number from the tray on the script. */
  function putNumber(n, at) { const id = uid(); store.mutate([{ id, type: 'mark', patch: { kind: 'num', n, dept: 'note', page: at.page, x: clamp(at.x, xMin, xMax), y: at.y, order: Date.now() } }]); pickMark(id); }
  const pickMark = (id) => { setSel(id); setSceneSel(null); setChartSel(new Set()); };
  const [carry, startCarry] = useCarry((item, e) => {
    const at = document.elementsFromPoint(e.clientX, e.clientY), pg = at.find((x) => x.classList.contains('page')), stage = at.some((x) => x.classList.contains('stage')), box = scroller.current?.getBoundingClientRect(), inside = box && e.clientX < box.right && e.clientY < box.bottom && e.clientY > box.top;
    if (stage) return pane.current ? (setSel(null), pane.current.drop(item, e)) : toast("Your role can't change the charts.");
    if (pg && inside && item.n) edit ? putNumber(item.n, spot(pg, e)) : toast("Your role can't change the script.");
  }, (item) => { stop(); if (item.key) return setSel(null), pane.current?.tap(item.key); setArm(arm === item.n ? null : item.n); });
  const clickLayer = (id) => (id === 'note' ? openBlocking() : !edit ? null : mode === 'cue' && active === id ? stop() : start('cue', id, stby));

  function addCue(pos) {
    const id = uid(), c = { ...pos, kind, dept, order: Date.now(), size: kind === 'timer' ? recall('size', 14) : recall('cueSize', CUE_SIZE) };
    if (kind === 'cue' && depts.get(dept)?.code) c.number = suggestNumber(cues, dept, { id, ...pos });
    if (kind === 'timer') c.secs = recall('secs', 30);
    if (doc && kind !== 'timer') { // fix the text's place now, so later cues never push it around
      const p = settle([...cues.filter((x) => x.page === pos.page), { ...c, id }], depts, mg, doc.ratios[pos.page - 1]);
      Object.assign(c, { lx: p.at(-1).lx, ly: p.at(-1).ly });
    }
    store.mutate([{ id, type: 'cue', patch: c }]); setSel(id); if (doc) stop();
    if (!c.number && (kind === 'note' || kind === 'timer' || !depts.get(dept)?.code)) doc ? setNaming(id) : openEditor(id); // only plain words need typing
  }
  function addMark(patch) {
    const id = uid();
    store.mutate([{ id, type: 'mark', patch: { kind, dept: active, order: Date.now(), ...patch } }]);
    if (kind === 'text') { setSel(id); stop(); setNaming(id); } // highlighting usually comes in runs, so that tool stays on
  }
  function named(id, words) {
    setNaming(null); if (words == null) return;
    const r = store.recs.get(id), it = store.get(id); if (!it) return;
    if (r.type === 'mark') { if (!words.text.trim()) return remove(it); if (words.text !== it.text || JSON.stringify(words.fmt) !== JSON.stringify(it.fmt || [])) store.mutate([{ id, type: 'mark', patch: words }]); return; }
    if (it.kind === 'timer') { const t = parseTimer(words); if (!t) return toast('Type a time, such as 20 seconds or 1:30.'); keep('secs', t.secs); if (t.secs !== it.secs || t.label !== (it.number || '')) store.mutate([{ id, type: 'cue', patch: { secs: t.secs, number: t.label } }]); return; }
    const key = it.kind === 'note' ? 'text' : 'number';
    if (words !== (it[key] || '')) store.mutate([{ id, type: r.type, patch: { [key]: words } }]);
  }
  const openItem = (id) => (edit && store.recs.get(id)?.data?.kind === 'text' ? (setSel(id), setNaming(id)) : openEditor(id));
  function addAtEnd() { const l = cues.at(-1); addCue({ page: l?.page || 1, y: l ? l.y + 1 : 1, x: 0.9, shape: 'end', h: 0.022 }); }
  function goPage(n, y = 0) {
    const el = scroller.current?.querySelector(`[data-page="${n}"]`);
    if (el) scroller.current.scrollTo({ top: y ? el.offsetTop + y * el.offsetHeight - scroller.current.clientHeight / 3 : el.offsetTop - 12 });
  }
  // Open at the script's own page 1, past any cover pages.
  useEffect(() => { if (!doc || !width) return; const to = wanted.current; wanted.current = null; if (to) openBlocking(); goPage(to || script.firstPage || 1); }, [doc, !!width]);
  // When the pages change size, stay at the same place in the script.
  useLayoutEffect(() => { const s = scroller.current, at = here.current, el = at && s?.querySelector(`[data-page="${at.n}"]`); if (el) s.scrollTop = el.offsetTop + at.f * el.offsetHeight - s.clientHeight / 3; }, [width]);
  const jump = (c, e) => { if (edit && (e?.shiftKey || picking)) return pick(c.id); unpick(); setSel(c.id); if (c.page) goPage(c.page, c.y); };
  function onScroll() {
    const s = scroller.current, mid = s.scrollTop + s.clientHeight / 3;
    let n = 1; for (const el of s.children) if (el.offsetTop <= mid) n = Number(el.dataset.page); else break;
    const at = s.querySelector(`[data-page="${n}"]`); if (at) here.current = { n, f: (mid - at.offsetTop) / at.offsetHeight };
    if (n !== pageNow) { setPageNow(n); setChartSel(new Set()); }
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
    if (arm != null) { setArm(null); return putNumber(arm, spot(e.currentTarget, e)); }
    if (mode === 'scene') return putScene(spot(e.currentTarget, e));
    const el = e.currentTarget, a = spot(el, e), isHl = kind === 'highlight', isText = kind === 'text', mk = kind === 'timer' ? 'end' : shape, boxed = isHl || (!isText && mk === 'box');
    const color = isHl ? hue : kind === 'note' ? NOTE : depts.get(dept)?.color;
    let b = null;
    const rect = () => { const x0 = clamp(Math.min(a.x, b.x), xMin, xMax), x1 = clamp(Math.max(a.x, b.x), xMin, xMax); return { x: x0, y: Math.min(a.y, b.y), w: x1 - x0, h: Math.abs(a.y - b.y) }; };
    follow(e, (ev) => { if (boxed) { b = spot(el, ev); setDraft({ page: a.page, color, solid: isHl, ...rect() }); } }, (ok) => {
      setDraft(null); if (!ok) return;
      const r = b && rect(), real = r && r.w > 0.012 && r.h > 0.004;
      if (isText) return addMark({ page: a.page, x: clamp(a.x, xMin, xMax - 0.02), y: a.y, text: 'Text', size: recall('size', 14), color: depts.get(dept)?.color || NOTE });
      if (isHl) return real ? addMark({ page: a.page, ...r, color: hue }) : toast('Drag across the words to highlight them.');
      if (mk === 'box') return addCue(real ? { page: a.page, x: r.x, y: r.y + r.h, w: r.w, h: r.h, shape: mk } : { page: a.page, x: clamp(a.x - 0.1, xMin, xMax - 0.2), y: Math.min(1, a.y + 0.011), w: 0.2, h: 0.022, shape: mk });
      if (kind === 'timer') return addCue({ page: a.page, x: clamp(a.x, xMin, xMax - 0.02), y: Math.min(1, a.y + recall('size', 14) * TEXT_LINE / 2 / 612 / a.ratio) });
      addCue({ page: a.page, x: clamp(a.x, xMin, xMax - 0.01), y: Math.min(1, a.y + 0.009), shape: mk, h: 0.022 });
    });
  }
  /** Drag something on the page. A cue's text ('label') and its marker ('move') go separately. */
  function grab(e, r, how) {
    if (e.button) return;
    e.preventDefault(); e.stopPropagation(); document.activeElement?.blur?.();
    const el = e.target.closest('.page'), a = spot(el, e), isCue = !['text', 'highlight', 'num'].includes(r.kind);
    if (isCue && (e.shiftKey || picking)) return pick(r.id);
    unpick(); setSceneSel(null); setChartSel(new Set()); setSel(r.id); if (how === 'printed') return;
    const home = isCue && settle(pages.get(r.page).cues, depts, mg, a.ratio).find((p) => p.c.id === r.id); let last = null;
    follow(e, (ev) => {
      if (!last && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 3) return;
      const own = spot(el, ev);
      if (r.kind === 'timer' && how === 'size') { const top = home.ly - home.th, size = clamp(Math.round((own.y - top) * own.ratio * 612 / TEXT_LINE), 4, 300); last = { size, y: Math.min(1, top + size * TEXT_LINE / 612 / own.ratio) }; }
      else if (how === 'label') last = { lx: clamp(home.lx + own.x - a.x, xMin, xMax - home.tw), ly: clamp(home.ly + own.y - a.y, home.th, 0.998) };
      else if (how === 'size') {
        if (r.kind === 'text') { const size = clamp(Math.round(r.size * (own.y - r.y) * own.ratio * 612 / textTall(r)), 4, 300); last = { size, ...(r.fmt?.length ? { fmt: scaleFmt(r.fmt, size / r.size) } : {}) }; }
        else if (r.kind === 'highlight') last = { w: clamp(own.x - r.x, 0.01, xMax - r.x), h: Math.max(0.005, own.y - r.y) };
        else { const top = r.y - r.h; last = { w: clamp(own.x - r.x, 0.01, xMax - r.x), h: Math.max(0.005, own.y - top), y: Math.max(top + 0.005, own.y), lx: home.lx, ly: home.ly }; }
      } else {
        const pg = document.elementsFromPoint(ev.clientX, ev.clientY).find((x) => x.classList.contains('page')); if (!pg) return;
        const p = spot(pg, ev), w = r.w || 0, x = r.x + p.x - a.x, y = r.y + p.y - a.y;
        last = r.kind === 'timer' ? { page: p.page, x: clamp(home.lx + p.x - a.x, xMin, xMax - home.tw), y: clamp(home.ly + p.y - a.y, home.th, 1) } : isCue ? { page: p.page, x: clamp(x, xMin, xMax - w), y: clamp(y, r.h, 1), shape: r.shape, h: r.h, lx: home.lx, ly: home.ly }
          : { page: p.page, x: clamp(x, xMin, xMax - (w || 0.02)), y: clamp(y, 0, 1 - (r.h || 0.01)) };
      }
      setGhost({ id: r.id, ...last });
    }, (ok) => { if (ok && last) { store.mutate([{ id: r.id, type: isCue ? 'cue' : 'mark', patch: last }]); if (last.size) keep('size', last.size); } setGhost(null); });
  }
  useKeys((e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') { setArm(null); unpick(); stop(); setSel(null); setSceneSel(null); closeEditor(); }
    if (e.key === 'Enter' && item && e.target.tagName !== 'BUTTON') { e.preventDefault(); openEditor(sel); }
    if (!edit) return;
    const n = Number(e.code.replace('Digit', '')), k = e.key.toLowerCase();
    if (!blocking && n >= 1 && layers[n - 1]) start('cue', layers[n - 1].id, e.shiftKey);
    if (k === 'b') openBlocking();
    if (doc && k === 't') { e.preventDefault(); start('text'); }
    if (doc && k === 'h') start('highlight');
    if (doc && k === 'c') start('timer');
    if (doc && k === 'm') startScenes();
    if ((e.key === 'Delete' || e.key === 'Backspace') && sceneSel && !item) { e.preventDefault(); dropSceneMark(); }
    if (k === 'v') stop();
    if (k === 's' && mode === 'cue' && dept) start('cue', active, !stby);
    if ((e.key === 'Delete' || e.key === 'Backspace') && item) { e.preventDefault(); remove(item); }
  });
  const remove = (c) => { const isCue = store.recs.get(c.id).type === 'cue'; store.mutate(isCue ? deleteCueOps(cues, c.id) : [{ id: c.id, type: 'mark', deleted: true }]); setSel(null); closeEditor(); toast(`${isCue ? cueLabel(c, depts) : c.kind === 'text' ? 'Text' : c.kind === 'num' ? `Number ${c.n}` : 'Highlight'} deleted. Undo brings it back.`); };
  function swap(c, d) { const o = cues[cues.indexOf(c) + d]; if (o) store.mutate([{ id: c.id, type: 'cue', patch: { page: o.page, y: o.y, order: o.order } }, { id: o.id, type: 'cue', patch: { page: c.page, y: c.y, order: c.order } }]); }
  const toggle = (k) => { const n = new Set(hidden); n.has(k) ? n.delete(k) : n.add(k); setHidden(n); };
  const allKeys = [...layers.map((l) => l.id), 'note', 'none'], loose = store.list('mark').some((m) => !m.dept);
  function addLayer() { const id = uid(); store.mutate([{ id, type: 'dept', patch: { code: '', name: 'New layer', color: COLORS[layers.length % COLORS.length], order: (layers.at(-1)?.order || 0) + 1 } }]); setDialog({ layer: id }); }
  const shown = cues.filter((c) => isVisible(c, hidden) && (!filter || (filter === 'note' ? c.kind === 'note' : c.dept === filter && c.kind !== 'note')));
  // For the list: which cues are called with an earlier one, and where each scene begins.
  const scenes = store.list('scene').slice().sort(byOrder), steps = buildSteps(cues, scenes), follows = new Map(), heads = new Map(); let waiting = [];
  for (const s of steps) { if (s.linked) { follows.set(s.cues[0].id, cueLabel(s.linked, depts)); continue; } if (isPlace(s)) { waiting.push(s.cues[0]); continue; } if (waiting.length) heads.set(s.cues[0].id, waiting); waiting = []; for (const c of s.cues.slice(1)) follows.set(c.id, cueLabel(s.cues[0], depts)); }
  const problems = useMemo(() => checkCues(cues, depts).filter((x) => !x.ignored).length, [store.version]);
  const first = script?.firstPage || 1, onto = active === 'note' ? 'Blocking' : depts.get(active)?.name, hint = !doc ? '' : !adding ? '' : kind === 'text' ? `Click where the text goes. It will be on ${onto}.` : kind === 'scene' ? sceneTool.id === 'break' || store.get(sceneTool.id)?.break ? `Click where intermission ${sceneTool.end ? 'ends' : 'starts'}.` : `Click where it ${sceneTool.end ? 'ends' : 'starts'}.` : kind === 'timer' ? 'Click where the countdown goes, then type its time.' : kind === 'highlight' ? `Drag across the words. They go on ${onto}.` : SHAPES.find(([k]) => k === shape)[2];
  const row = (id, name, color, menu) => html`<li key=${id} class=${`${active === id && edit ? (adding ? 'on' : 'cur') : ''}${hidden.has(id) ? ' off' : ''}`}>
    <button class="layer" aria-pressed=${id === 'note' ? blocking : mode === 'cue' && active === id} disabled=${!edit && id !== 'note'} title=${id === 'note' ? 'Show the script and its chart side by side' : edit ? `Add a cue on ${name}` : name} onClick=${() => clickLayer(id)}><i style=${{ background: color }}></i><span>${name}</span></button>
    <button class="eye" aria-label=${`${hidden.has(id) ? 'Show' : 'Hide'} ${name}`} aria-pressed=${!hidden.has(id)} onClick=${() => toggle(id)}><${Eye} on=${!hidden.has(id)} /></button>
    ${menu ? html`<button class="more" aria-label=${`Options for ${name}`} onClick=${menu}>⋮</button>` : html`<span class="more"></span>`}</li>`;

  const picked = mark?.kind === 'num' ? mark.n : null, shine = picked ?? glow, onPage = new Set(store.list('mark').filter((m) => m.kind === 'num' && m.page === pageNow).map((m) => String(m.n)));
  const pager = doc && html`<div class="pager"><button class="tool" aria-label="Previous page" disabled=${pageNow <= 1} onClick=${() => goPage(pageNow - 1)}>‹</button><select aria-label="Go to page" value=${pageNow} onChange=${(e) => goPage(Number(e.target.value))}>${doc.ratios.map((_, i) => html`<option value=${i + 1}>${pageName(i + 1, first)}</option>`)}</select><button class="tool" aria-label="Next page" disabled=${pageNow >= doc.count} onClick=${() => goPage(pageNow + 1)}>›</button></div>`;
  return html`<div class=${'script' + (open ? '' : ' closed') + (blocking ? ' blocking' + (solo && doc && store.sees('charts') ? ' solo' : '') : '') + (sheet ? ' sheet-' + sheet : '')}>
    <aside class="side layers-side">
      <div class="layers-head"><h2>Layers</h2><button class="eye" aria-label=${hidden.size ? 'Show all layers' : 'Hide all layers'} aria-pressed=${!hidden.size} onClick=${() => setHidden(new Set(hidden.size ? [] : allKeys))}><${Eye} on=${!hidden.size} /></button>
        ${edit ? html`<button class="more" aria-label="Add a layer" title="Add a layer" onClick=${addLayer}>+</button>` : html`<span class="more"></span>`}</div>
      <ul class="layer-list">${layers.map((l) => row(l.id, l.name, l.color, () => setDialog({ layer: l.id })))}${row('note', 'Blocking', NOTE)}${loose && html`<li key="none" class=${hidden.has('none') ? 'off' : ''}><span class="layer" title="Text and highlights from before layers held them. Pick a layer for each one with Edit."><i></i>No layer</span><button class="eye" aria-label=${`${hidden.has('none') ? 'Show' : 'Hide'} items on no layer`} aria-pressed=${!hidden.has('none')} onClick=${() => toggle('none')}><${Eye} on=${!hidden.has('none')} /></button><span class="more"></span></li>`}</ul>
      ${edit && mode === 'cue' && html`<div class="place"><p>Adding to <b>${onto}</b></p>
        ${dept && html`<div class="seg" role="group" aria-label="Cue or standby"><button aria-pressed=${!stby} onClick=${() => setStby(false)}>Cue</button><button aria-pressed=${stby} onClick=${() => start('cue', active, true)}>Standby</button></div>`}
        ${doc ? html`<div class="seg" role="group" aria-label="Marker">${SHAPES.map(([k, l, t]) => html`<button aria-pressed=${shape === k} title=${t} onClick=${() => setShape(k)}>${l}</button>`)}</div>` : html`<button class="primary block" onClick=${addAtEnd}>Add to the list</button>`}</div>`}
    </aside>
    <section class="script-main">
      <div class="toolbar">
        <button class="tool phone-only" aria-pressed=${sheet === 'layers'} onClick=${() => setSheet(sheet === 'layers' ? null : 'layers')}>Layers</button><button class="tool phone-only" aria-pressed=${sheet === 'list'} onClick=${() => { setOpenRaw(true); setSheet(sheet === 'list' ? null : 'list'); }}>Cue list</button><button class="tool phone-only" disabled=${!script} onClick=${onDownload}>Download</button>
        ${store.canEdit && doc && html`<button class="tool" aria-pressed=${locked} title="Stop anything being moved or changed" onClick=${() => { setLocked(!locked); stop(); }}>${locked ? 'Unlock' : 'Lock'}</button>`}
        ${doc && html`<div class=${'tools' + (edit ? '' : ' idle')} role="group" aria-label="Tool"><button class="tool" disabled=${!edit} aria-pressed=${edit && mode === 'select'} title="Select and move (V)" onClick=${stop}>Select</button><button class="tool" disabled=${!edit} aria-pressed=${mode === 'text'} title="Add text (T)" onClick=${() => (mode === 'text' ? stop() : start('text'))}>Text</button><button class="tool hl-tool" style=${{ '--h': hue, ...(mode === 'highlight' && parseInt(hue.slice(1, 3), 16) * 0.3 + parseInt(hue.slice(3, 5), 16) * 0.59 + parseInt(hue.slice(5, 7), 16) * 0.11 < 120 ? { color: '#fff' } : {}) }} disabled=${!edit} aria-pressed=${mode === 'highlight'} title="Highlight (H)" onClick=${() => (mode === 'highlight' ? stop() : start('highlight'))}>Highlight</button><button class="tool" disabled=${!edit || !doc} aria-pressed=${mode === 'timer'} title="Add a countdown (C)" onClick=${() => (mode === 'timer' ? stop() : start('timer'))}>Countdown</button><button class="tool" disabled=${!edit || !doc} aria-pressed=${mode === 'scene'} title="Mark where a scene starts or ends (M)" onClick=${() => (mode === 'scene' ? stop() : startScenes())}>Scene</button></div>`}
        <span class="grow"></span>
        ${doc && html`${pager}
        <button class="tool" aria-label="Zoom out" onClick=${() => setZoom(Math.max(0.5, zoom - 0.1))}>−</button><button class="tool" aria-label="Zoom in" onClick=${() => setZoom(Math.min(2.5, zoom + 0.1))}>+</button>`}
        ${edit && !blocking && html`${doc && html`<button class="tool" onClick=${() => setDialog('margins')}>Page setup</button>`}<button class="tool" onClick=${() => setDialog('import')}>${script ? 'Replace script' : 'Add script'}</button>`}</div>
      ${doc ? html`<div class="pages" ref=${scroller} onScroll=${onScroll}>${width > 0 && doc.ratios.map((_, i) => html`<${Page} key=${script.fileId + i} doc=${doc} n=${i + 1} width=${width} mg=${mg} depts=${depts} cues=${pages.get(i + 1)?.cues || []} marks=${pages.get(i + 1)?.marks} selected=${sel} onDraw=${adding || (edit && arm != null) ? draw : null} picked=${multi} onPick=${(c) => { if (!edit) setSel(c.id); }} onOpen=${openItem} naming=${naming} onNamed=${named} look=${numLook(store.show)} glow=${blocking && i + 1 === pageNow ? shine : null} grab=${edit && !adding && arm == null ? grab : null} scenes=${lines.filter((m) => m.page === i + 1)} grabScene=${edit && !adding ? grabScene : null} pickedScene=${sceneSel && sceneSel.id + sceneSel.end} draft=${draft?.page === i + 1 ? draft : null} />`)}</div>`
      : error ? html`<div class="empty"><h2>The script didn't open</h2><p>${error}</p></div>`
      : script ? html`<div class="empty"><p>Opening the script…</p></div>`
      : html`<div class="empty"><h2>No script yet</h2><p>Add your script as a PDF, or paste the text. Then click a layer and mark the words to place a cue.</p>${edit && html`<button class="primary" onClick=${() => setDialog('import')}>Add script</button><p class="hint">No script to hand? You can still build the cue list. Click a layer to add to it.</p>`}</div>`}
      ${adding && doc && html`<div class="floating add-bar"><span role="status">${hint}</span>${mode === 'highlight' && html`<${Pens} value=${hue} onPick=${setHue} />`}${mode === 'scene' && html`<select aria-label="Scene to mark" value=${sceneTool.id} onChange=${(e) => { const s = sceneList.find((x) => x.id === e.target.value); setSceneTool({ id: e.target.value, end: !!s && s.y != null && s.endY == null }); }}>${sceneList.map((s) => html`<option value=${s.id}>${s.name}</option>`)}<option value="">New scene</option><option value="break">Add intermission</option></select>${html`<div class="seg" role="group" aria-label="Start or end"><button aria-pressed=${!sceneTool.end} onClick=${() => setSceneTool({ ...sceneTool, end: false })}>Start</button><button disabled=${!sceneTool.id || sceneTool.id === 'break'} aria-pressed=${sceneTool.end} onClick=${() => setSceneTool({ ...sceneTool, end: true })}>End</button></div>`}`}<button onClick=${stop}>Done</button></div>`}
      ${(multi.size > 0 || picking) && html`<div class="floating sel-bar"><span role="status">${multi.size < 2 ? `${multi.size} selected. ${picking ? 'Tap' : 'Shift-click'} another cue` : `${multi.size} selected`}</span><button disabled=${multi.size < 2} onClick=${group}>Group</button>${[...multi].some(together) && html`<button onClick=${() => { for (const s of new Set([...multi].map((id) => together(id)?.cues[0].id).filter(Boolean))) ungroup(together(s)); }}>Ungroup</button>`}<button onClick=${unpick}>Cancel</button></div>`}
      ${sceneSel && !item && !adding && !multi.size && sceneList.some((s) => s.id === sceneSel.id) && html`<div class="floating sel-bar"><span>${sceneSel.end ? 'End of ' : 'Start of '}${store.get(sceneSel.id).name}</span><button onClick=${dropSceneMark}>Remove marker</button><button aria-label="Deselect" onClick=${() => setSceneSel(null)}>✕</button></div>`}
      ${item && !multi.size && !picking && !editing && !naming && !adding && html`<div class="floating sel-bar"><span>${cue ? (together(sel) ? `${cueLabel(cue, depts)}, called with ${together(sel).cues.filter((c) => c.id !== sel).map((c) => cueLabel(c, depts)).join(', ')}` : cueLabel(cue, depts)) : mark.kind === 'text' ? 'Text' : mark.kind === 'num' ? `Number ${mark.n}` : 'Highlight'}</span>${edit && mark?.kind === 'highlight' && html`<${Pens} value=${mark.color} onPick=${(c) => { setHue(c); store.mutate([{ id: mark.id, type: 'mark', patch: { color: c } }]); }} />`}${edit && mark?.kind === 'text' && html`<button onClick=${() => setNaming(sel)}>Edit words</button>`}<button onClick=${() => openEditor(sel)} hidden=${!edit && mark?.kind === 'num'}>${edit ? 'Edit' : 'Details'}</button>${edit && mark?.kind === 'num' && html`<${NumberSteps} store=${store} />`}${edit && cue && cue.kind !== 'note' && html`<button onClick=${() => { setMulti(new Set([sel])); setPicking(true); setSel(null); }}>Group with…</button>${together(sel) && html`<button onClick=${() => ungroup(together(sel))}>Ungroup</button>`}`}${edit && html`<button onClick=${() => remove(item)}>Delete</button>`}<button aria-label="Deselect" onClick=${() => setSel(null)}>✕</button></div>`}
    </section>
    ${blocking && doc ? html`${store.sees('charts') ? html`<${BlockPane} store=${store.as('charts')} page=${pageNow} ...${{ first, arm, locked, glow: picked, solo, setSolo, pager, scroller, width, goPage, zoom: { k: zoom, by: (f) => setZoom((z) => (f ? clamp(Math.round(z * f * 100) / 100, 0.5, 2.5) : 1)) } }} sel=${chartSel} setSel=${(s) => { setChartSel(s); if (s.size) setSel(null); }} onGlow=${setGlow} start=${startCarry} hold=${pane} disarm=${() => setArm(null)} onClose=${() => setBlocking(false)} />` : html`<section class="block-pane"><div class="empty"><h2>No chart to show</h2><p>Your role can't see the charts. Ask the Stage Manager to let you.</p><button onClick=${() => setBlocking(false)}>Close</button></div></section>`}
      ${(edit || (store.as('charts').canEdit && !locked)) && html`<div class="tray-wrap"><p class="hint" role="status">${arm != null ? `Click the script or the chart to place ${arm}. Press Esc to stop.` : solo ? 'Drag a number onto the chart.' : 'Drag a number onto the script and onto the chart. The same number on both sides goes together.'}</p><${Tray} start=${startCarry} tap=${(item) => { stop(); setArm(arm === item.n ? null : item.n); }} arm=${arm} used=${onPage} /></div>`}
      <${Carried} carry=${carry} show=${store.show} people=${store.list('performer')} />` : ''}
    ${!blocking && html`<aside class="side right"><button class="drawer" aria-expanded=${open} aria-label=${open ? 'Hide the cue list' : 'Show the cue list'} onClick=${() => setOpen(!open)}>${open ? '›' : '‹'}</button>${open && html`
      ${editing && cue ? html`<${CueEditor} key=${cue.id} ...${{ store, edit, cue, depts, layers, doc, openChart, remove, swap, cues, first }} back=${closeEditor} />`
      : editing && mark ? html`<${MarkEditor} key=${mark.id} ...${{ store, edit, mark: ghost?.id === mark.id ? { ...mark, ...ghost } : mark, deptList: layers, remove, setGhost, setHue }} back=${closeEditor} />` : html`
      <div class="side-head"><div class="seg" role="group" aria-label="Side panel"><button aria-pressed=${tab === 'cues'} onClick=${() => setTab('cues')}>Cues</button><button aria-pressed=${tab === 'scenes'} onClick=${() => setTab('scenes')}>Scenes</button><button aria-pressed=${tab === 'check'} aria-label=${`Check, ${problems} to look at`} onClick=${() => setTab('check')}>Check${problems ? html` <small class="count">${problems}</small>` : ''}</button></div>${tab === 'cues' && html`<select aria-label="Show" value=${filter} onChange=${(e) => setFilter(e.target.value)}><option value="">Everything</option>${layers.map((d) => html`<option value=${d.id}>${d.name}</option>`)}${cues.some((c) => c.kind === 'note') && html`<option value="note">Blocking</option>`}</select>`}</div>
      ${tab === 'check' ? html`<${CheckPanel} ...${{ store, cues, depts, first, edit }} hasDoc=${!!doc} onOpen=${(c) => jump(c)} />` : tab === 'scenes' ? html`<div class="scene-panel"><${Scenes} store=${edit ? store : { ...store, canEdit: false, list: (t) => store.list(t) }} scenes=${scenes} script=${script} count=${doc?.count} pageNow=${doc && pageNow} onGo=${doc && goPage} /></div>` : shown.length ? html`<ul class="cue-list">${shown.map((c) => html`${heads.get(c.id)?.map((s) => html`<li key=${s.id} class="scene-head"><button onClick=${() => s.goto && goPage(s.goto)}><b>${s.name}</b><em>${doc ? pageRange(s.goto, s.to, first) : ''}</em></button></li>`)}<li key=${c.id} class=${`${c.id === sel ? 'on' : ''}${multi.has(c.id) ? ' picked' : ''}${follows.has(c.id) ? ' with' : ''}`}><button title=${edit ? 'Shift-click to select several' : ''} onClick=${(e) => jump(c, e)} onDblClick=${() => openEditor(c.id)}><i style=${{ background: cueColor(c, depts) }}></i><b>${cueLabel(c, depts)}</b><span>${c.text || ''}${follows.has(c.id) ? html`<small>with ${follows.get(c.id)}</small>` : ''}</span><em>${c.pre ? 'Pre-show' : doc ? pageRef(c.page, first) : ''}</em></button></li>`)}</ul>` : html`<p class="hint pad">${!cues.length ? 'Cues appear here in script order.' : hidden.size ? 'Nothing to show. Some layers are hidden.' : 'Nothing on this layer yet.'}</p>`}`}`}
    </aside>`}
    ${dialog?.num && store.get(dialog.num) && html`<${NumberBox} store=${store} n=${store.get(dialog.num).n} canLook=${true} onNumber=${(n) => store.mutate([{ id: dialog.num, type: 'mark', patch: { n } }])} onDelete=${() => remove(store.get(dialog.num))} onClose=${() => setDialog(null)} />`}
    ${dialog === 'import' && html`<${ImportScript} store=${store} replacing=${!!script} onTaken=${(n) => setTimeout(() => goPage(n), 60)} onClose=${() => setDialog(null)} />`}
    ${dialog === 'margins' && html`<${PageSetup} store=${store} script=${script} count=${doc?.count || 0} pageNow=${pageNow} onClose=${() => setDialog(null)} />`}
    ${dialog?.layer && html`<${LayerEditor} store=${store} edit=${edit} id=${dialog.layer} layers=${layers} only=${() => { setHidden(new Set([...layers.filter((l) => l.id !== dialog.layer).map((l) => l.id), 'note', 'none'])); setDialog(null); }} onClose=${() => setDialog(null)} />`}
  </div>`;
}

const Pens = ({ value, onPick }) => html`<div class="swatches pens" role="group" aria-label="Highlighter colour">${HIGHLIGHTS.map(([n, c]) => html`<button type="button" aria-label=${n} title=${n} aria-pressed=${c === value} style=${{ background: c }} onClick=${() => onPick(c)}></button>`)}<${AnyColor} value=${value} known=${HIGHLIGHTS.some(([, c]) => c === value)} onPick=${onPick} /></div>`;

function MarkEditor({ store, edit, mark, deptList, remove, setGhost, setHue, back }) {
  const isText = mark.kind === 'text';
  const save = (patch) => { setGhost(null); store.mutate([{ id: mark.id, type: 'mark', patch }]); };
  const size = (n) => { n = Math.min(300, Math.max(4, Math.round(n * 10) / 10)); keep('size', n); save({ size: n, ...(mark.fmt?.length ? { fmt: scaleFmt(mark.fmt, n / mark.size) } : {}) }); };
  const was = store.get(mark.id), words = (text) => ({ text, ...(was?.fmt?.length ? { fmt: refit(was.text, text, was.fmt) } : {}) });
  return html`<section class="group"><button class="ghost back" onClick=${back}>← Cue list</button><h3>${isText ? 'Text' : 'Highlight'}</h3>
    ${isText ? html`<${Field} area label="Words" value=${store.get(mark.id)?.text} disabled=${!edit} onDraft=${(text) => setGhost(text == null ? null : { id: mark.id, ...words(text) })} onSave=${(text) => (text.trim() ? save(words(text)) : remove(mark))} />
      ${edit && html`<div class="size"><${NumField} label="Size (points)" value=${mark.size} min=${4} max=${300} onSave=${size} /><button aria-label="Smaller" onClick=${() => size(mark.size - (mark.size > 24 ? 4 : 1))}>A−</button><button aria-label="Larger" onClick=${() => size(mark.size + (mark.size >= 24 ? 4 : 1))}>A+</button></div>
      <div class="field"><span>Colour</span><div class="swatches">${textColors(deptList).map((c) => html`<button type="button" aria-label=${'Colour ' + c} aria-pressed=${c === mark.color?.toLowerCase()} style=${{ background: c }} onClick=${() => save({ color: c, ...(mark.fmt?.length ? { fmt: mark.fmt.filter((f) => f.size).map(({ s, e, size }) => ({ s, e, size })) } : {}) })}></button>`)}</div></div>`}`
    : edit && html`<div class="field"><span>Colour</span><${Pens} value=${mark.color} onPick=${(c) => { setHue(c); save({ color: c }); }} /></div>`}
    <label class="field"><span>Layer</span><select disabled=${!edit} value=${mark.dept || ''} onChange=${(e) => save({ dept: e.target.value || null })}>${!mark.dept && html`<option value="">No layer</option>`}${deptList.map((d) => html`<option value=${d.id}>${d.name}</option>`)}<option value="note">Blocking</option></select></label>
    <p class="hint">${edit ? `Drag to move it, or drag its corner to resize. ${isText ? 'To style part of it, double-click it on the script and select the words. ' : ''}` : ''}It hides and prints with its layer.</p>
    ${edit && html`<div class="row"><button class="danger-text" onClick=${() => remove(mark)}>Delete</button></div>`}</section>`;
}

function CueEditor({ store, edit, cue, depts, layers, doc, openChart, remove, swap, cues, first, back }) {
  const save = (patch) => store.mutate([{ id: cue.id, type: 'cue', patch }]), charts = store.list('chart').slice().sort(byOrder);
  const note = cue.kind === 'note', timer = cue.kind === 'timer', plain = !note && !depts.get(cue.dept)?.code, size = cue.size || CUE_SIZE, mates = timer && calledWith(cues, cue.id)?.cues.filter((c) => c.kind !== 'timer'), asText = timer && !cue.printed;
  const resize = (n) => { n = Math.min(300, Math.max(4, Math.round(n * 10) / 10)); keep(timer ? 'size' : 'cueSize', n); save({ size: n }); };
  const i = cues.findIndex((c) => c.id === cue.id);
  return html`<section class="group"><button class="ghost back" onClick=${back}>← Cue list</button><h3><i style=${{ background: cueColor(cue, depts) }}></i>${cueLabel(cue, depts)}</h3>
    ${timer && html`<div class="row2"><${Field} label="Time, such as 25 or 1:30" value=${timeWords(cue.secs || 0)} disabled=${!edit} onSave=${(v) => { const t = parseTimer(v); t ? save({ secs: t.secs }) : toast('Type a time, such as 25 or 1:30.'); }} /><${Field} label="What it is for" maxlength="60" value=${cue.number} disabled=${!edit} onSave=${(v) => save({ number: v.trim() })} /></div>
    ${mates ? html`<p class="hint">Starts by itself with ${mates.map((c) => cueLabel(c, depts)).join(', ')}. Click it on the script and choose Ungroup to change that.</p>` : html`<label class="check"><input type="checkbox" disabled=${!edit} checked=${cue.auto !== false} onChange=${(e) => save({ auto: e.target.checked })} />Start by itself when it is reached. Untick to start it with its own press.</label>`}`}
    ${!note && !timer && html`<div class="cue-name"><${Field} label=${plain ? 'Words on the script' : `After “${depts.get(cue.dept)?.code}”, such as 5 or 3, 4 & 11`} value=${cue.number} disabled=${!edit} onSave=${(v) => save({ number: v.trim() })} /></div>
    ${edit && html`<div class="row tight"><span class="hint">Add</span>${['↑', '↓'].map((a) => html`<button aria-label=${a === '↑' ? 'Up arrow' : 'Down arrow'} onClick=${() => { const n = (store.get(cue.id).number || '').replace(/\s*[↑↓]$/, ''); save({ number: `${n} ${a}`.trim() }); }}>${a}</button>`)}</div>`}`}
    <div class="row2"><label class="field"><span>Type</span><select disabled=${!edit} value=${cue.kind} onChange=${(e) => save({ kind: e.target.value, ...(e.target.value === 'timer' ? { secs: cue.secs || 30, number: '', group: null, joined: null } : {}), ...(e.target.value !== 'note' && !cue.dept ? { dept: layers[0]?.id } : {}) })}><option value="cue">Cue</option><option value="standby">Standby</option>${note && html`<option value="note">Blocking</option>`}<option value="timer">Countdown</option></select></label>
      ${!note && html`<label class="field"><span>Layer</span><select disabled=${!edit} value=${cue.dept} onChange=${(e) => save({ dept: e.target.value })}>${layers.map((d) => html`<option value=${d.id}>${d.name}</option>`)}</select></label>`}</div>
    <${Field} area label=${note ? 'Blocking' : 'Description, or the word to call it on'} value=${cue.text} disabled=${!edit} onSave=${(text) => save({ text })} />
    ${!note && !timer && doc && html`<label class="check"><input type="checkbox" disabled=${!edit} checked=${!!cue.showText} onChange=${(e) => save({ showText: e.target.checked })} />Show the description on the script</label>`}
    ${!note && !timer && html`<label class="check"><input type="checkbox" disabled=${!edit} checked=${buildSteps(cues).some((s) => s.cues.includes(cue) && s.cues[0] !== cue)} onChange=${(e) => save({ joined: e.target.checked, group: null })} />Call together with the ${cue.kind} above</label>`}
    ${cue.plain && !note && !timer && html`<label class="check"><input type="checkbox" disabled=${!edit} checked=${false} onChange=${() => save({ plain: false })} />Write ${depts.get(cue.dept)?.code || 'the layer code'} before it</label>`}
    ${!note && store.list('scene').some((s) => !s.break) && cue.page > 0 && html`<label class="check"><input type="checkbox" disabled=${!edit} checked=${!!cue.pre} onChange=${(e) => save({ pre: e.target.checked || null })} />Pre-show: call it before the first scene</label>`}
    ${doc && cue.page > 0 && html`${(cue.printed || cue.printed === false) && html`<label class="check"><input type="checkbox" disabled=${!edit} checked=${!!cue.printed} onChange=${(e) => save({ printed: e.target.checked })} />Already written on the script page. Untick to draw it as a movable cue.</label>`}${edit && !cue.printed && html`<div class="size"><${NumField} label="Text size (points)" value=${size} min=${4} max=${300} onSave=${resize} /><button aria-label="Smaller" onClick=${() => resize(size - 1)}>A−</button><button aria-label="Larger" onClick=${() => resize(size + 1)}>A+</button></div>${timer && html`<div class="field"><span>Colour</span><div class="swatches">${textColors(layers).map((c) => html`<button type="button" aria-label=${'Colour ' + c} aria-pressed=${c === (cue.color || cueColor(cue, depts)).toLowerCase()} style=${{ background: c }} onClick=${() => save({ color: c })}></button>`)}</div></div>`}`}
    <div class="row2">${!asText && html`<label class="field"><span>Marker</span><select disabled=${!edit} value=${marker(cue).shape} onChange=${(e) => { const m = marker(cue), w = cue.w || 0.2; save({ shape: e.target.value, y: m.y, h: m.h, ...(e.target.value === 'box' ? { w, x: Math.min(cue.x ?? 0.7, 1 - w) } : {}) }); }}>${SHAPES.map(([k, l]) => html`<option value=${k}>${l}</option>`)}</select></label>`}
      <${NumField} label=${`Page (1 to ${doc.count - first + 1})`} min=${2 - first} max=${doc.count - first + 1} value=${cue.page - first + 1} disabled=${!edit} onSave=${(p) => save({ page: Math.round(p) + first - 1 })} /></div>
    ${edit && !cue.printed && html`<p class="hint">${timer ? 'Drag it on the script to move it, or drag its corner to resize.' : 'Drag the text or the marker on the script. Each moves on its own.'}</p>`}`}
    <label class="field"><span>Stage chart from here</span><select disabled=${!edit} value=${cue.chartId || ''} onChange=${(e) => save({ chartId: e.target.value || null })}><option value="">None</option>${charts.map((c, n) => html`<option value=${c.id}>${n + 1}. ${chartName(c, first)}</option>`)}</select></label>
    ${cue.chartId && store.get(cue.chartId) && html`<button class="block" onClick=${() => openChart(cue.chartId)}>Open this chart</button>`}
    ${edit && html`<div class="row">${!doc && html`<button disabled=${i <= 0} onClick=${() => swap(cue, -1)}>Move up</button><button disabled=${i >= cues.length - 1} onClick=${() => swap(cue, 1)}>Move down</button>`}<button class="danger-text" onClick=${() => remove(cue)}>Delete</button></div>`}</section>`;
}

const WIDTHS = [[0, 'None'], [0.15, 'Narrow'], [0.25, 'Medium'], [0.4, 'Wide']];
function PageSetup({ store, script, count, pageNow, onClose }) {
  useStore(store);
  const mg = margins(store.show);
  function set(k, v) {
    const next = { ...mg, [k]: v }, was = homeX(mg), now = homeX(next);
    // Text still sitting where new cues start moves with that spot. Text someone placed elsewhere stays.
    const ops = store.list('cue').filter((c) => c.lx != null && Math.abs(c.lx - was) < 0.004).map((c) => ({ id: c.id, type: 'cue', patch: { lx: now } }));
    store.mutate([{ id: store.id, type: 'show', patch: { marginL: next.l, marginR: next.r } }, ...ops]);
  }
  return html`<${Modal} title="Page setup" onClose=${onClose}><h3>Page numbers</h3><p class="hint">If the PDF starts with a cover or cast list, choose where the script's page 1 really is. The pages before it are called Front 1, Front 2 and so on.</p>
    <label class="field"><span>Script page 1 is</span><select value=${script.firstPage || 1} onChange=${(e) => store.mutate([{ id: script.id, type: 'script', patch: { firstPage: Number(e.target.value) } }])}>${Array.from({ length: count }, (_, i) => html`<option value=${i + 1}>PDF page ${i + 1}${i + 1 === pageNow ? ' (the one on screen)' : ''}</option>`)}</select></label>
    <h3>Margins</h3><p class="hint">Adds blank space beside every page for your cues and notes. This changes the page for the whole team and in print.</p>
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

function ImportScript({ store, replacing, onTaken, onClose }) {
  const [text, setText] = useState(''), [busy, setBusy] = useState(''), [err, setErr] = useState(''), [found, setFound] = useState(null);
  async function save(blob, format, name) {
    setBusy('Reading the script…'); setErr('');
    try {
      let read = null;
      if (format === 'pdf') {
        const pdf = await openPdf(blob); // fail here, not after everyone has synced a broken file
        read = readCues(await pdfLines(pdf));
        if (blob.size > 30e6) { blob = await shrinkPdf(pdf, (n, of) => setBusy(`Making a smaller copy: page ${n} of ${of}`)); setBusy('Saving…'); }
        pdf.loadingTask?.destroy?.();
      }
      if (blob.size > 40e6) throw new Error('That file is over 40 MB. Export a smaller PDF and try again.');
      const fileId = await saveFile(store.id, blob, format === 'pdf' ? 'application/pdf' : 'text/plain'), id = uid();
      store.mutate([{ id, type: 'script', patch: { fileId, format, name, order: Date.now() } }, ...(replacing ? [] : store.list('cue').filter((c) => c.y > 0.98).map((c, i) => ({ id: c.id, type: 'cue', patch: { page: 1, y: Math.min(0.97, 0.05 + i * 0.03) } })))]);
      if (read?.cues.length > 2) { setFound({ ...read, script: id }); setBusy(''); } else onClose();
    } catch (e) { setErr(e.message); setBusy(''); }
  }
  async function choose() {
    const f = await pickFile('.pdf,.txt,application/pdf,text/plain'); if (!f) return;
    /pdf/i.test(f.type) || /\.pdf$/i.test(f.name) ? save(f, 'pdf', f.name) : save(f, 'text', f.name);
  }
  function take() {
    const layers = store.list('dept').slice().sort(byOrder), ops = [], ids = new Map(), at = Date.now();
    const layer = (code) => { // use the show's own layer, or add the one that is missing
      if (!ids.has(code)) {
        const d = DEFAULT_DEPTS.find((x) => x.code === code), have = layers.find((l) => (l.code || '') === code && (code || l.name === d.name)) || layers.find((l) => l.name.toLowerCase() === d.name.toLowerCase()), id = have?.id || uid();
        if (!have) ops.push({ id, type: 'dept', patch: { ...d, order: (layers.at(-1)?.order || 0) + 1 + ids.size } });
        ids.set(code, id);
      }
      return ids.get(code);
    };
    const made = found.cues.map(({ code, ...c }, i) => { const id = uid(); ops.push({ id, type: 'cue', patch: { ...c, dept: layer(c.kind === 'timer' ? found.cues.slice(0, i).findLast((x) => x.kind !== 'timer')?.code ?? 'LxQ' : code), shape: 'box', lx: c.x, ly: c.y, order: at + i, printed: true } }); return id; });
    if (!store.list('scene').length) found.scenes.forEach((s, i) => ops.push({ id: uid(), type: 'scene', patch: { name: `Scene ${i + 1}`, page: s.page, endPage: s.endPage > s.page ? s.endPage : null, ...(s.before != null ? { before: made[s.before] } : {}), order: i + 1 } }));
    if (found.first > 1) ops.push({ id: found.script, type: 'script', patch: { firstPage: found.first } });
    store.mutate(ops); onClose(); onTaken(found.first); toast(`${made.length} cues added. Undo takes them off again.`);
  }
  if (found) {
    const n = (k) => found.cues.filter((c) => c.kind === k).length, newScenes = !store.list('scene').length && found.scenes.length, had = store.list('cue').length;
    return html`<${Modal} title="This script already has cues" onClose=${onClose}><p>Found <b>${n('cue')} cues</b> and <b>${n('standby')} standbys</b>${n('timer') ? html`, <b>${n('timer')} ${n('timer') === 1 ? 'countdown' : 'countdowns'}</b>` : ''} written on it${newScenes ? html`, and <b>${newScenes} scenes</b>` : ''}.</p>
      <ul class="found">${found.cues.slice(0, 6).map((c) => html`<li>${c.kind === 'timer' ? waitWords(c.secs) + (c.number ? ', ' : '') : c.kind === 'standby' ? 'Stby ' : ''}${c.plain || c.kind === 'timer' ? '' : c.code + ' '}${c.number}<em>PDF page ${c.page}</em></li>`)}${found.cues.length > 6 && html`<li>and ${found.cues.length - 6} more</li>`}</ul>
      <p class="hint">Adding them puts each one on its layer and in the call list. The page keeps its own writing, so nothing is drawn twice. Check the order before you call from it.</p>
      ${had > 0 && html`<p class="hint">This show already has ${had} ${had === 1 ? 'cue' : 'cues'}. They stay, so skip this if they are the same ones.</p>`}
      <footer><button onClick=${onClose}>Skip</button><button class="primary" onClick=${take}>Add the cues</button></footer><//>`;
  }
  return html`<${Modal} title=${replacing ? 'Replace the script' : 'Add your script'} onClose=${onClose}>
    ${replacing && html`<p class="hint">Cues keep their page and position. If the new pages differ, drag the cues that moved. Press Ctrl+Z to go back to the old script.</p>`}
    <button class="primary block" disabled=${!!busy} onClick=${choose}>${busy || 'Choose a PDF or text file'}</button>
    <p class="hint">Word or Google Docs: save the script as a PDF first. If cues such as “LxQ 5” or “Stby Mic 3” are already typed on the PDF, they can be added for you.</p>
    <label class="field"><span>Or paste the text</span><textarea rows="8" value=${text} onInput=${(e) => setText(e.target.value)}></textarea></label>
    ${err && html`<p class="error" role="alert">${err}</p>`}
    <footer><button disabled=${!!busy || !text.trim()} onClick=${() => save(new Blob([text]), 'text', 'Pasted script')}>Use this text</button></footer><//>`;
}
