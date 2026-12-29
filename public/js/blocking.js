// The blocking view beside the script: the chart for the page on screen, and the numbers to drag onto both.
import { html, useState, useRef, useEffect, useLayoutEffect, useStore } from './ui.js';
import { Board, Zoomer, useNotes } from './board.js';
import { ChartPdf } from './chartpdf.js';
import { Stage, useFileUrl, chartBox, occupants, planOf, freeSpot } from './stage.js';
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

const PHONE = matchMedia('(max-width:760px)');
/** Puts the charts level with their script pages and scrolls the two together. Gives the place of this page's chart, then its neighbours'. */
function useAligned(on, scroller, pane, page, width) {
  const [geo, setGeo] = useState(null), sent = useRef({}); // `sent`: where each side was last put by the other, so its scroll event isn't sent back
  useLayoutEffect(() => {
    const S = scroller.current, P = pane.current; if (!on || !S || !P) return setGeo(null);
    const measure = () => {
      const shift = Math.round(S.getBoundingClientRect().top - P.getBoundingClientRect().top), slots = [page, page - 1, page + 1].map((n) => { const el = S.querySelector(`[data-page="${n}"]`); return el && { n, top: el.offsetTop + shift, h: el.offsetHeight }; }).filter(Boolean);
      const g = { slots, shift, height: S.scrollHeight - S.clientHeight + P.clientHeight }; setGeo((was) => (JSON.stringify(was) === JSON.stringify(g) ? was : g));
    };
    const ro = new ResizeObserver(measure);
    measure(); ro.observe(S); ro.observe(P); for (const el of S.children) ro.observe(el);
    return () => ro.disconnect();
  }, [on, page, width]);
  // On their own, as turning the page in the middle of a scroll event must not take these away.
  useLayoutEffect(() => {
    const S = scroller.current, P = pane.current; if (!on || !S || !P) return;
    const pass = (from, to, a, b) => () => { if (Math.abs(from.scrollTop - sent.current[a]) < 1) return; sent.current[a] = undefined; to.scrollTop = from.scrollTop; sent.current[b] = to.scrollTop; };
    const toPane = pass(S, P, 's', 'p'), back = pass(P, S, 'p', 's');
    // When a box above opens or closes, the chart's side is pushed about before it is measured again. The script stays put.
    const toScript = () => { if (Math.abs(P.scrollHeight - (S.scrollHeight - S.clientHeight + P.clientHeight)) < 2) back(); }; S.addEventListener('scroll', toPane); P.addEventListener('scroll', toScript);
    return () => { S.removeEventListener('scroll', toPane); P.removeEventListener('scroll', toScript); };
  }, [on]);
  useLayoutEffect(() => { const S = scroller.current, P = pane.current; if (geo && S && P) { P.scrollTop = S.scrollTop; sent.current.p = P.scrollTop; } }, [geo?.height, geo?.shift]);
  return geo;
}
/** The chart of the page above or below, to look at. */
function Beside({ store, chart, page, first, glow, onGo }) {
  const url = useFileUrl(store.id, planOf(store.show, chart)?.file);
  return html`<div class="stage-box beside" data-beside=${page} title=${`Go to ${pageName(page, first)}`} onClick=${onGo}><${Stage} store=${store} chart=${chart} planUrl=${url} glow=${glow} /></div>`;
}
/** The chart for one script page. Until something is put on it there is no record of it, only the show's own page. */
export function BlockPane({ store, page, first, sel, setSel, glow, onGlow, start, hold, arm, disarm, locked, solo, setSolo, pager, scroller, width, zoom, goPage, onClose }) {
  useStore(store); // the charts' own view of the show, which says whether this person may change them
  const edit = store.canEdit && !locked, show = store.show, charts = store.list('chart').slice().sort(byOrder), here = chartsOn(charts, page), [which, setWhich] = useState(null), chart = here.find((c) => c.id === which) || here[0] || blankPage(charts, page, show);
  const people = store.list('performer').slice().sort(byOrder), pieces = store.list('piece').slice().sort(byOrder), [dialog, setDialog] = useState(null), board = useRef(), latest = useRef(); latest.current = chart;
  const [small, setSmall] = useState(PHONE.matches), sheet = useRef(); useEffect(() => { const f = () => setSmall(PHONE.matches); PHONE.addEventListener('change', f); return () => PHONE.removeEventListener('change', f); }, []);
  const level = !solo && !small, geo = useAligned(level, scroller, sheet, page, width), chartOf = (n) => (n === page ? chart : chartsOn(charts, n)[0] || blankPage(charts, n, show));
  // The same width as the script page, starting level with the top of it.
  const slotAt = ({ n, top, h }) => { const [, , w, t] = chartBox(show, chartOf(n)); return { top: top + 'px', width: width + 'px', height: Math.min(h, width * t / w) + 'px' }; };
  const patch = (p) => patchOn(latest.current, page, p);
  function patchOn(now, page, p) {
    if (now.id) return store.mutate([{ id: now.id, type: 'chart', patch: p }]);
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
  hold.current = edit ? { drop: (item, e) => {
    const el = document.elementsFromPoint(e.clientX, e.clientY).find((x) => x.dataset?.beside);
    if (el) { // let go on the chart above or below
      const n = Number(el.dataset.beside), c = chartOf(n), q = new DOMPoint(e.clientX, e.clientY).matrixTransform(el.querySelector('svg').getScreenCTM().inverse()), pos = round({ x: q.x, y: -q.y });
      return patchOn(c, n, item.n ? { ['n:' + uid()]: { ...pos, n: String(item.n) } } : { [item.key]: item.key[0] === 's' ? { r: 0, ...c[item.key], ...pos } : pos });
    }
    const pos = round(board.current.at(e)); item.n ? notes.putNumber(item.n, pos) : put(item.key, pos); },
    tap: (key) => (chart[key] ? setSel(new Set([key])) : put(key, key[0] === 'p' ? freeSpot(show, occupants(chart, 'p:').map(([, p]) => p)) : { x: 0, y: Math.round(show.depth / 2) })) } : null;
  const active = [...sel].filter((k) => chart[k]), one = active.length === 1 && /^[ps]:/.test(active[0]) ? active[0] : null, who = one && store.get(one.slice(2));
  const chip = (x, key) => html`<button key=${key} class=${'actor-chip' + (chart[key] ? ' on' : '')} title=${chart[key] ? `${x.name} is on this page` : `Drag ${x.name} onto the page`} onPointerDown=${(e) => start(e, { key })} onKeyDown=${keyTap(() => hold.current?.tap(key))}><i style=${{ background: x.color }}></i>${x.name}</button>`;
  const main = html`<${Board} key=${page + '/' + (which || '')} ...${{ store, chart, edit, sel, setSel, patch, clear, zoom: level ? zoom : null }} hold=${board} glow=${notes.n ?? glow} onPlace=${arm != null ? (pos) => { notes.putNumber(arm, round(pos)); disarm(); } : notes.place} onOpen=${notes.open} />`;
  return html`<section class="block-pane" aria-label="Blocking">
    <div class="toolbar"><strong class="grow">Blocking, ${pageName(page, first)}</strong>${here.length > 1 && html`<select aria-label="Chart for this page" value=${chart.id} onChange=${(e) => { setWhich(e.target.value); setSel(new Set()); }}>${here.map((c, i) => html`<option value=${c.id}>${i + 1}. ${chartName(c, first)}</option>`)}</select>`}
      ${solo && pager}<div class="seg" role="group" aria-label="What to show"><button aria-pressed=${!solo} onClick=${() => setSolo(false)}>Script and chart</button><button aria-pressed=${solo} onClick=${() => setSolo(true)}>Just the chart</button></div>
      ${edit && html`<button class="tool" aria-pressed=${notes.tool === 'text'} onClick=${() => { disarm(); notes.setTool(notes.tool ? null : 'text'); }}>Add text</button><button class="tool" onClick=${notes.look}>Bubble style</button><button class="tool" onClick=${() => setDialog('size')}>Sizes</button><button class="tool" onClick=${() => setDialog('pdf')}>${planOf(show, chart) ? 'Change PDF' : 'Add PDF'}</button>`}
      <button class="tool" onClick=${onClose}>Close</button></div>
    ${dialog === 'size' && html`<div class="size-row"><${NumberScale} store=${store} /><${ActorScale} store=${store} /><button onClick=${() => setDialog(null)}>Done</button></div>`}
    <div class="stage-wrap">${level ? html`<div class="level" ref=${sheet} key="level"><div class="level-in" style=${{ height: (geo?.height || 0) + 'px', minWidth: width + 48 + 'px' }}>${geo?.slots.map((s) => html`<div class="level-page" key=${s.n} style=${slotAt(s)}>${s.n === page ? main : html`<${Beside} store=${store} chart=${chartOf(s.n)} page=${s.n} first=${first} glow=${null} onGo=${() => goPage(s.n)} />`}</div>`)}</div></div><${Zoomer} k=${zoom.k} least=${0.5} by=${zoom.by} all=${() => zoom.by(0)} both=${true} />` : main}
      ${notes.tool ? html`<div class="floating add-bar"><span role="status">Click where the text starts.</span><button onClick=${() => notes.setTool(null)}>Cancel</button></div>` : notes.bar || (who && html`<div class="floating sel-bar"><span>${who.name}</span>${edit && html`${one[0] === 'p' && html`<button onClick=${() => notes.open(one)}>Edit</button>`}<button onClick=${() => clear([one])}>Take off</button>`}<button aria-label="Deselect" onClick=${() => setSel(new Set())}>✕</button></div>`)}</div>
    ${edit && html`<div class="actor-chips" role="group" aria-label="Cast and set">${people.map((p) => chip(p, 'p:' + p.id))}${pieces.map((p) => chip(p, 's:' + p.id))}${!people.length && html`<span class="hint">Add your cast on the Charts tab, then drag them here.</span>`}</div>`}
    ${notes.dialog}${dialog === 'pdf' && html`<${ChartPdf} store=${store} chart=${chart.id ? chart : null} onClose=${() => setDialog(null)} />`}</section>`;
}
