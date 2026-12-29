// One chart that can be worked on: dragging, picking, zooming and the keys. The Charts tab and the blocking view both use it.
import { html, useState, useRef, useEffect, useKeys } from './ui.js';
import { Stage, useFileUrl, occupants, planOf, chartBox, pointOf, ITEM } from './stage.js';
import { NoteBox, NumberBox, ActorBox, NumberSteps } from './look.js';
import { uid } from './logic.js';

export const shift = (p, dx, dy) => ({ ...p, x: Math.round((p.x + dx) * 100) / 100, y: Math.round((p.y + dy) * 100) / 100 });
export const gridOf = (show) => (show.unit === 'm' ? 0.25 : 0.5);
export const snapper = (show, on) => { const g = gridOf(show); return (v) => (on ? Math.round(v / g) * g : Math.round(v * 100) / 100); };

/** `both`: it zooms the script and the chart together. */
export const Zoomer = ({ k, least, by, all, both }) => html`<div class="zoomer" role="group" aria-label="Zoom"><button aria-label="Zoom out of the chart" title=${both ? 'Makes the script and the chart smaller ( - )' : 'Zoom out ( - )'} disabled=${k <= least} onClick=${() => by(1 / 1.3)}>−</button><button aria-label=${both ? 'Fit the width' : 'Show all of it'} title=${both ? 'Fit the width ( 0 )' : 'Show all of it ( 0 )'} onClick=${all}>${Math.round(k * 100)}%</button><button aria-label="Zoom in on the chart" title=${both ? 'Makes the script and the chart bigger ( + )' : 'Zoom in ( + ). Ctrl and scroll zooms too. Zoomed in, drag the background to move around, or Shift-drag to select.'} onClick=${() => by(1.3)}>+</button></div>`;

/** `patch` changes the chart. `onPlace`, when set, takes the next press on the stage. `onOpen` is a double click. `zoom` is someone else's zoom to use: the chart then keeps its place and the page around it scrolls. `hold` gives others the way from the screen to the stage. */
export function Board({ store, chart, prev, edit, sel, setSel, patch, clear, flip, snapOn, focus, glow, onPlace, onOpen, hold, onDrop, zoom }) {
  const show = store.show, grid = gridOf(show), snap = snapper(show, snapOn), active = [...sel].filter((k) => chart[k]);
  const [drag, setDrag] = useState(null), [box, setBox] = useState(null), last = useRef({}), plan = planOf(show, chart), svg = useRef(), planUrl = useFileUrl(store.id, plan?.file);
  // Zoom: how far in, and which point is in the middle. Null shows everything.
  const [view, setViewRaw] = useState(null), [pan, setPan] = useState(null), touches = useRef(new Map()), pinch = useRef(null), base = chartBox(show, chart, flip), latest = useRef(); latest.current = { view, base, zoom };
  function setView(v) { const [x, y, w, h] = latest.current.base, c = (n, a, b) => Math.min(b, Math.max(a, n)); setViewRaw(latest.current.view = !v || v.k <= 1.01 ? null : { k: Math.min(12, v.k), x: c(v.x, x, x + w), y: c(v.y, y, y + h) }); }
  const mid = () => latest.current.view || { k: 1, x: base[0] + base[2] / 2, y: base[1] + base[3] / 2 };
  const under = (cx, cy) => new DOMPoint(cx, cy).matrixTransform(svg.current.getScreenCTM().inverse());
  function zoomBy(f, at) { if (latest.current.zoom) return latest.current.zoom.by(f); const { base: [x, y, w, h], view: now } = latest.current, v = now || { k: 1, x: x + w / 2, y: y + h / 2 }, k = Math.min(12, Math.max(1, v.k * f)), p = at || v; setView({ k, x: p.x + (v.x - p.x) * v.k / k, y: p.y + (v.y - p.y) * v.k / k }); }
  useEffect(() => { setView(null); }, [plan?.file, plan?.page, flip]);
  useEffect(() => {
    const el = svg.current; if (!el) return;
    const wheel = (e) => {
      if (e.ctrlKey || e.metaKey) { e.preventDefault(); return zoomBy(Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.008), under(e.clientX, e.clientY)); }
      const v = latest.current.view; if (!v) return;
      e.preventDefault(); const s = el.getScreenCTM().a, d = e.deltaMode ? 20 : 1; setView({ ...v, x: v.x + (e.shiftKey ? e.deltaY : e.deltaX) * d / s, y: v.y + (e.shiftKey ? 0 : e.deltaY) * d / s });
    };
    el.addEventListener('wheel', wheel, { passive: false }); return () => el.removeEventListener('wheel', wheel);
  }, []);
  const toStage = (e) => {
    const m = svg.current.getScreenCTM().inverse(), p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m), f = flip ? -1 : 1;
    return { x: p.x * f, y: -p.y * f };
  };
  function down(e) {
    if (e.button) return;
    if (e.pointerType === 'touch') {
      touches.current.set(e.pointerId, e); svg.current.setPointerCapture(e.pointerId);
      if (touches.current.size === 2 && !zoom) { const [a, b] = touches.current.values(); setDrag(null); setBox(null); setPan(null); pinch.current = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), v: mid(), at: under((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2) }; }
      if (touches.current.size > 1) return;
    }
    const grip = edit && e.target.dataset.grip, key = e.target.closest('[data-key]')?.dataset.key, start = toStage(e);
    svg.current.focus({ preventScroll: true });
    if (edit && onPlace) return onPlace(start);
    if (grip) { svg.current.setPointerCapture(e.pointerId); return setDrag({ grip, moved: null }); }
    // The stage holds the pointer while dragging, so a double click is counted here.
    const twice = key && last.current.key === key && e.timeStamp - last.current.at < 450; last.current = { key, at: twice ? 0 : e.timeStamp };
    if (twice && onOpen) return onOpen(key);
    let now = sel;
    if (key) {
      if (e.shiftKey) { now = new Set(sel); now.has(key) ? now.delete(key) : now.add(key); } else if (!sel.has(key)) now = new Set([key]);
      setSel(now);
      if (!edit || !now.has(key)) return;
      setDrag({ start, lead: key, keys: [...now].filter((k) => chart[k]), moved: null });
    } else if (view && !e.shiftKey) { setSel(new Set()); setPan({ x: e.clientX, y: e.clientY, v: view }); } // zoomed in, dragging the background moves the page
    else { if (!e.shiftKey) setSel(new Set()); setBox({ a: start, b: start, base: e.shiftKey ? sel : new Set() }); }
    svg.current.setPointerCapture(e.pointerId);
  }
  function move(e) {
    if (touches.current.has(e.pointerId)) touches.current.set(e.pointerId, e);
    if (pinch.current) {
      if (touches.current.size < 2) return;
      const [a, b] = touches.current.values(), { d, v, at } = pinch.current, k = Math.min(12, Math.max(1, v.k * Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / d)), r = svg.current.getBoundingClientRect(), s = Math.min(r.width / base[2], r.height / base[3]) * k;
      // Keep the spot that was between the fingers between them.
      return setView({ k, x: at.x - ((a.clientX + b.clientX) / 2 - r.left - r.width / 2) / s, y: at.y - ((a.clientY + b.clientY) / 2 - r.top - r.height / 2) / s });
    }
    if (pan) { const s = svg.current.getScreenCTM().a; return setView({ ...pan.v, x: pan.v.x - (e.clientX - pan.x) / s, y: pan.v.y - (e.clientY - pan.y) / s }); }
    if (!drag && !box) return;
    const p = toStage(e);
    if (box) return setBox({ ...box, b: p });
    if (drag.grip) { const t = chart[drag.grip], pt = pointOf(show, chart); return t ? setDrag({ ...drag, moved: { [drag.grip]: { ...t, w: Math.round(Math.min(900, Math.max(30, (p.x - t.x) / pt))) } } }) : setDrag(null); }
    const lead = chart[drag.lead]; if (!lead) return setDrag(null);
    const fine = /^[nt]:/.test(drag.lead), snapTo = fine ? (v) => Math.round(v * 100) / 100 : snap;
    // Snap the item under the pointer and carry the rest along, so a formation keeps its shape.
    if (!drag.moved && Math.hypot(p.x - drag.start.x, p.y - drag.start.y) < (fine ? pointOf(show, chart) * 3 : grid / 2)) return;
    const dx = snapTo(lead.x + p.x - drag.start.x) - lead.x, dy = snapTo(lead.y + p.y - drag.start.y) - lead.y;
    setDrag({ ...drag, moved: Object.fromEntries(drag.keys.filter((k) => chart[k]).map((k) => [k, shift(chart[k], dx, dy)])) });
  }
  function up(e) {
    touches.current.delete(e.pointerId);
    if (pinch.current) { if (!touches.current.size) pinch.current = null; return; }
    setPan(null);
    if (drag?.moved) patch(drag.moved);
    if (box) {
      const [x0, x1] = [box.a.x, box.b.x].sort((a, b) => a - b), [y0, y1] = [box.a.y, box.b.y].sort((a, b) => a - b);
      if (x1 - x0 > grid) setSel(new Set([...box.base, ...Object.keys(chart).filter((k) => ITEM.test(k) && chart[k]).map((k) => [k, chart[k]]).filter(([, p]) => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1).map(([k]) => k)]));
    }
    setDrag(null); setBox(null);
  }
  if (hold) hold.current = { at: toStage };
  useKeys((e) => {
    if (e.ctrlKey || e.metaKey) {
      if (e.key.toLowerCase() === 'a') { e.preventDefault(); setSel(new Set(occupants(chart, 'p:').map(([k]) => k))); }
      return;
    }
    if (e.key === '+' || e.key === '=') return zoomBy(1.3);
    if (e.key === '-') return zoomBy(1 / 1.3);
    if (e.key === '0') return zoom ? zoom.by(0) : setView(null);
    if (e.key === 'Escape') return setSel(new Set());
    if (!edit || !active.length) return;
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key], fine = active.every((k) => /^[nt]:/.test(k)), f = (fine ? pointOf(show, chart) * 2 : grid) * (flip ? -1 : 1);
    if (d) { e.preventDefault(); patch(Object.fromEntries(active.map((k) => [k, shift(chart[k], d[0] * f, d[1] * f)]))); }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); clear(active); }
  });
  return html`<div class="stage-box" onDragOver=${(e) => edit && onDrop && e.preventDefault()} onDrop=${(e) => { e.preventDefault(); const k = e.dataTransfer.getData('text/pc-key'); if (k && edit) onDrop?.(k, toStage(e)); }}>
      <${Stage} store=${store} chart=${chart} prev=${prev} planUrl=${planUrl} flip=${flip} selected=${sel} focus=${focus} moved=${drag?.moved} svgRef=${svg} view=${view} glow=${glow} live=${edit}
        tabindex="0" style=${onPlace && edit ? { cursor: 'crosshair' } : {}} onPointerDown=${down} onPointerMove=${move} onPointerUp=${up} onPointerCancel=${(e) => { touches.current.delete(e.pointerId); if (!touches.current.size) pinch.current = null; setDrag(null); setBox(null); setPan(null); }}>
        ${({ X, Y, unit }) => box && html`<rect class="marquee" stroke-width=${0.08 * unit} x=${Math.min(X(box.a.x), X(box.b.x))} y=${Math.min(Y(box.a.y), Y(box.b.y))} width=${Math.abs(box.a.x - box.b.x)} height=${Math.abs(box.a.y - box.b.y)} />`}
      <//></div>
    ${!zoom && html`<${Zoomer} k=${view?.k || 1} least=${1} by=${zoomBy} all=${() => setView(null)} />`}`;
}

/** Adding and changing text, numbers and people's looks on one chart: the tool in hand, the bar for what is picked, and the boxes that open. */
export function useNotes({ store, chart, patch, clear, sel, setSel }) {
  const [tool, setTool] = useState(null), [box, setBox] = useState(null), edit = store.canEdit, active = [...sel].filter((k) => chart?.[k]), one = active.length === 1 ? active[0] : null;
  const here = Object.keys(chart || {}).filter((k) => /^[nt]:/.test(k) && chart[k]?.n), script = chart?.page ? store.list('mark').filter((m) => m.kind === 'num' && m.page === chart.page) : [];
  const numbers = [...new Set([...script.map((m) => String(m.n)), ...here.map((k) => String(chart[k].n))])].sort((a, b) => parseFloat(a) - parseFloat(b) || (a < b ? -1 : 1));
  const written = new Set(here.filter((k) => k[0] === 't').map((k) => String(chart[k].n))), next = numbers.find((n) => !written.has(n));
  const putNumber = (n, pos) => { const k = 'n:' + uid(); patch({ [k]: { ...pos, n: String(n) } }); setSel(new Set([k])); };
  function place(pos) {
    const t = tool; setTool(null); if (t !== 'text') return;
    const [x, , w] = chartBox(store.show, chart), pt = pointOf(store.show, chart);
    setBox({ key: 't:' + uid(), note: { x: Math.round(pos.x * 100) / 100, y: Math.round(pos.y * 100) / 100, w: Math.round(Math.max(60, Math.min(260, (x + w - pos.x) / pt - 8))) } });
  }
  const open = (k) => (edit && /^[tnp]:/.test(k) ? setBox({ key: k }) : null), was = box && (box.note || chart?.[box.key]), kind = box?.key[0];
  const people = one?.[0] === 'p' && store.get(one.slice(2));
  const dialog = !box ? null : kind === 'p' ? html`<${ActorBox} store=${store} id=${box.key.slice(2)} onClose=${() => setBox(null)} />`
    : box.key !== 'look' && !was ? null
    : kind === 't' ? html`<${NoteBox} ...${{ store, note: was, numbers, next: was.text ? undefined : next }} onDelete=${was.text && (() => clear([box.key]))} onClose=${() => setBox(null)}
      onSave=${(note, look) => { patch({ [box.key]: note }); const l = store.show.noteLook; if (['color', 'size', 'font'].some((k) => l?.[k] !== look[k])) store.mutate([{ id: store.id, type: 'show', patch: { noteLook: look } }], { undo: false }); setSel(new Set([box.key])); }} />`
    : html`<${NumberBox} store=${store} n=${box.key === 'look' ? null : was.n} canLook=${true} onNumber=${(n) => patch({ [box.key]: { ...chart[box.key], n } })} onDelete=${box.key === 'look' ? null : () => clear([box.key])} onClose=${() => setBox(null)} />`;
  const bar = one && /^[tn]:/.test(one) ? html`<div class="floating sel-bar"><span>${one[0] === 't' ? `Text${chart[one].n ? ` for ${chart[one].n}` : ''}` : `Number ${chart[one].n}`}</span>${edit && html`${chart[one].n && html`<${NumberSteps} store=${store} />`}<button onClick=${() => open(one)}>Edit</button><button onClick=${() => clear([one])}>Delete</button>`}<button aria-label="Deselect" onClick=${() => setSel(new Set())}>✕</button></div>` : null;
  return { tool, setTool, place: tool ? place : null, open, look: () => setBox({ key: 'look' }), dialog, bar, putNumber, numbers, people, n: one && /^[tn]:/.test(one) ? chart[one].n : null };
}
