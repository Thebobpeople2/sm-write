// The blocking view beside the script: the chart for the page on screen, and the numbers to drag onto both.
import { html, useState, useRef, useEffect, useStore } from './ui.js';
import { Board, useNotes } from './board.js';
import { ChartPdf } from './chartpdf.js';
import { occupants, planOf, freeSpot } from './stage.js';
import { uid, byOrder, TRAY, chartsOn, blankPage, pageOrder, pageName, chartName, initials, numLook } from './logic.js';
import { actorLook, ActorScale, NumberScale } from './look.js';
import { Bubble } from './overlay.js';

/** Carry something from a list to wherever it is let go. A press that doesn't move counts as a tap. */
export function useCarry(onDrop, onTap) {
  const [carry, setCarry] = useState(null), cb = useRef(); cb.current = { onDrop, onTap };
  function start(e, item) {
    if (e.button) return; e.preventDefault(); const id = e.pointerId, x0 = e.clientX, y0 = e.clientY; let moved = false;
    const move = (ev) => { if (ev.pointerId !== id) return; if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return; moved = true; setCarry({ ...item, x: ev.clientX, y: ev.clientY }); };
    const end = (ev) => { if (ev.pointerId !== id) return; removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); setCarry(null); if (ev.type !== 'pointerup') return; moved ? cb.current.onDrop(item, ev) : cb.current.onTap(item); };
    addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end);
  }
  return [carry, start];
}
const keyTap = (f) => (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); f(); } };

/** The numbers under the script. Every 5 is coloured here so it is quick to find. On the page they all look the same. */
export function Tray({ start, tap, arm, used }) {
  const [other, setOther] = useState(''), chip = (n, more = '') => html`<button key=${n} class=${`num-chip${n % 5 ? '' : ' five'}${used.has(String(n)) ? ' used' : ''}${more}`} aria-pressed=${String(arm) === String(n)} aria-label=${`Number ${n}${used.has(String(n)) ? ', on this page' : ''}`} onPointerDown=${(e) => start(e, { n: String(n) })} onKeyDown=${keyTap(() => tap({ n: String(n) }))}>${n}</button>`;
  return html`<div class="tray" role="group" aria-label="Blocking numbers">${TRAY.map((n) => chip(n))}<span class="other"><input aria-label="Another number" placeholder="Other" inputmode="numeric" maxlength="4" value=${other} onInput=${(e) => setOther(e.target.value.trim())} />${other && chip(other)}</span></div>`;
}
export const Carried = ({ carry, show, people }) => { if (!carry) return null; const l = numLook(show), p = carry.key && people.find((x) => 'p:' + x.id === carry.key), a = p && actorLook(p); return html`<svg class="carried" style=${{ left: carry.x + 'px', top: carry.y + 'px' }} viewBox="-20 -20 40 40" width="40" height="40">${carry.n ? html`<${Bubble} x=${0} y=${0} n=${carry.n} look=${l} k=${1} size=${14} />` : p ? html`<circle r="15" fill=${p.color} stroke=${a.border} stroke-width="2.5" /><text text-anchor="middle" dy=".36em" font-size="14" font-weight="600" fill=${a.ink}>${p.short || initials(p.name)}</text>` : html`<rect x="-15" y="-9" width="30" height="18" fill="#8b7355" />`}</svg>`; };

/** The chart for one script page. Until something is put on it there is no record of it, only the show's own page. */
export function BlockPane({ store, page, first, sel, setSel, glow, onGlow, start, hold, arm, disarm, locked, solo, setSolo, pager, onClose }) {
  useStore(store); // the charts' own view of the show, which says whether this person may change them
  const edit = store.canEdit && !locked, show = store.show, charts = store.list('chart').slice().sort(byOrder), here = chartsOn(charts, page), [which, setWhich] = useState(null), chart = here.find((c) => c.id === which) || here[0] || blankPage(charts, page, show);
  const people = store.list('performer').slice().sort(byOrder), pieces = store.list('piece').slice().sort(byOrder), [dialog, setDialog] = useState(null), board = useRef(), latest = useRef(); latest.current = chart;
  function patch(p) {
    const now = latest.current; if (now.id) return store.mutate([{ id: now.id, type: 'chart', patch: p }]);
    // Named after its page, so two people starting the same page offline end up with one chart.
    const named = `page-${page}`, id = store.recs.has(named) ? uid() : named, { id: _, ...blank } = now;
    store.mutate([{ id, type: 'chart', patch: { ...blank, order: pageOrder(charts, page), ...p } }]);
  }
  const clear = (keys) => { if (keys.length) patch(Object.fromEntries(keys.map((k) => [k, null]))); setSel(new Set()); };
  const as = locked ? new Proxy(store, { get: (t, k) => (k === 'canEdit' ? false : t[k]) }) : store, notes = useNotes({ store: as, chart, patch, clear, sel, setSel });
  useEffect(() => { onGlow(notes.n); }, [notes.n]);
  useEffect(() => { notes.setTool(null); }, [page, arm]);
  const put = (key, pos) => { patch({ [key]: key[0] === 's' ? { r: 0, ...chart[key], ...pos } : pos }); setSel(new Set([key])); };
  const round = (p) => ({ x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 });
  hold.current = edit ? { drop: (item, e) => { const pos = round(board.current.at(e)); item.n ? notes.putNumber(item.n, pos) : put(item.key, pos); },
    tap: (key) => (chart[key] ? setSel(new Set([key])) : put(key, key[0] === 'p' ? freeSpot(show, occupants(chart, 'p:').map(([, p]) => p)) : { x: 0, y: Math.round(show.depth / 2) })) } : null;
  const active = [...sel].filter((k) => chart[k]), one = active.length === 1 && /^[ps]:/.test(active[0]) ? active[0] : null, who = one && store.get(one.slice(2));
  const chip = (x, key) => html`<button key=${key} class=${'actor-chip' + (chart[key] ? ' on' : '')} title=${chart[key] ? `${x.name} is on this page` : `Drag ${x.name} onto the page`} onPointerDown=${(e) => start(e, { key })} onKeyDown=${keyTap(() => hold.current?.tap(key))}><i style=${{ background: x.color }}></i>${x.name}</button>`;
  return html`<section class="block-pane" aria-label="Blocking">
    <div class="toolbar"><strong class="grow">Blocking, ${pageName(page, first)}</strong>${here.length > 1 && html`<select aria-label="Chart for this page" value=${chart.id} onChange=${(e) => { setWhich(e.target.value); setSel(new Set()); }}>${here.map((c, i) => html`<option value=${c.id}>${i + 1}. ${chartName(c, first)}</option>`)}</select>`}
      ${solo && pager}<div class="seg" role="group" aria-label="What to show"><button aria-pressed=${!solo} onClick=${() => setSolo(false)}>Script and chart</button><button aria-pressed=${solo} onClick=${() => setSolo(true)}>Just the chart</button></div>
      ${edit && html`<button class="tool" aria-pressed=${notes.tool === 'text'} onClick=${() => { disarm(); notes.setTool(notes.tool ? null : 'text'); }}>Add text</button><button class="tool" onClick=${notes.look}>Bubble style</button><button class="tool" onClick=${() => setDialog('size')}>Sizes</button><button class="tool" onClick=${() => setDialog('pdf')}>${planOf(show, chart) ? 'Change PDF' : 'Add PDF'}</button>`}
      <button class="tool" onClick=${onClose}>Close</button></div>
    ${dialog === 'size' && html`<div class="size-row"><${NumberScale} store=${store} /><${ActorScale} store=${store} /><button onClick=${() => setDialog(null)}>Done</button></div>`}
    <div class="stage-wrap"><${Board} key=${page + '/' + (which || '')} ...${{ store, chart, edit, sel, setSel, patch, clear }} hold=${board} glow=${notes.n ?? glow} onPlace=${arm != null ? (pos) => { notes.putNumber(arm, round(pos)); disarm(); } : notes.place} onOpen=${notes.open} />
      ${notes.tool ? html`<div class="floating add-bar"><span role="status">Click where the text starts.</span><button onClick=${() => notes.setTool(null)}>Cancel</button></div>` : notes.bar || (who && html`<div class="floating sel-bar"><span>${who.name}</span>${edit && html`${one[0] === 'p' && html`<button onClick=${() => notes.open(one)}>Edit</button>`}<button onClick=${() => clear([one])}>Take off</button>`}<button aria-label="Deselect" onClick=${() => setSel(new Set())}>✕</button></div>`)}</div>
    ${edit && html`<div class="actor-chips" role="group" aria-label="Cast and set">${people.map((p) => chip(p, 'p:' + p.id))}${pieces.map((p) => chip(p, 's:' + p.id))}${!people.length && html`<span class="hint">Add your cast on the Charts tab, then drag them here.</span>`}</div>`}
    ${notes.dialog}${dialog === 'pdf' && html`<${ChartPdf} store=${store} chart=${chart.id ? chart : null} onClose=${() => setDialog(null)} />`}</section>`;
}
