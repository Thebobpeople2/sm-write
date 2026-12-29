import { html, useState, useRef, useEffect, useStore, useKeys, Field, NumField, Modal, toast } from './ui.js';
import { occupants, planOf, freeSpot, ITEM } from './stage.js';
import { Board, useNotes, snapper } from './board.js';
import { ActorBox, ActorLook, ActorScale, NumberScale, ColorRow } from './look.js';
import { ChartPdf } from './chartpdf.js';
import { uid, byOrder, between, COLORS, describePos, chartName, typedPage, shownPage, pageRef } from './logic.js';

export function Charts({ store, chartId, setChartId }) {
  useStore(store);
  const show = store.show, edit = store.canEdit;
  const charts = store.list('chart').slice().sort(byOrder);
  const chart = charts.find((c) => c.id === chartId) || charts[0], idx = charts.indexOf(chart), prev = charts[idx - 1];
  const people = store.list('performer').slice().sort(byOrder), pieces = store.list('piece').slice().sort(byOrder);
  const [sel, setSel] = useState(new Set());
  const [opt, setOpt] = useState({ snap: true, trails: true, flip: false }), [dialog, setDialog] = useState(null);
  const plan = planOf(show, chart), listRef = useRef(), snap = snapper(show, opt.snap);
  // Pages go by the numbers set for the script. Someone who can't see the script isn't told them.
  const script = store.list('script').slice().sort(byOrder).at(-1), first = script?.firstPage || 1, paged = store.sees('script') || store.sees('call'), title = (c) => chartName(c, first);
  const active = [...sel].filter((k) => chart?.[k]);
  const focus = active.length === 1 && active[0].startsWith('p:') && !edit ? active[0] : null;
  useEffect(() => { listRef.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' }); }, [chart?.id]);

  const go = (d) => { const c = charts[idx + d]; if (c) setChartId(c.id); };
  const patch = (p) => store.mutate([{ id: chart.id, type: 'chart', patch: p }]);
  function addChart(copy) {
    const id = uid(), page = chart?.page ? chart.page + 1 : null, p = { ...(page ? { page } : { name: `Chart ${charts.length + 1}` }), order: between(chart?.order, charts[idx + 1]?.order) };
    if (copy && chart) for (const k of Object.keys(chart)) if ((/^[ps]:/.test(k) || k === 'plan') && chart[k]) p[k] = chart[k];
    store.mutate([{ id, type: 'chart', patch: p }]); setChartId(id);
  }
  function setPage(v) {
    if (!v.trim()) return patch({ page: null, ...(chart.name ? {} : { name: title(chart) }) });
    const page = typedPage(v, first); if (page == null) return toast('Type the page number, such as 12.');
    patch({ page, ...(/^Chart \d+$/.test(chart.name || '') ? { name: null } : {}) });
  }
  /** The same chart beside its script page. */
  function besideScript() {
    if (!chart.page) return toast('Type the script page for this chart first, on the right.');
    try { sessionStorage.setItem('pc-block', chart.page); } catch { /* opens at the top */ } location.hash = `/show/${store.id}/script`;
  }
  function reorder(d) {
    const a = charts[idx + d], b = charts[idx + 2 * d];
    if (a) patch({ order: d < 0 ? between(b?.order, a.order) : between(a.order, b?.order) });
  }
  function removeChart() {
    store.mutate([{ id: chart.id, type: 'chart', deleted: true }]);
    setChartId((charts[idx + 1] || charts[idx - 1])?.id); toast('Chart deleted. Press Ctrl+Z to bring it back.');
  }
  const place = (key, pos) => { patch({ [key]: pos || (key.startsWith('p:') ? freeSpot(show, occupants(chart, 'p:').map(([, p]) => p)) : { x: 0, y: snap(show.depth / 2), r: 0 }) }); setSel(new Set([key])); };
  const clear = (keys) => { if (keys.length) patch(Object.fromEntries(keys.map((k) => [k, null]))); setSel(new Set()); };
  function placeAll() {
    const p = {}, taken = occupants(chart, 'p:').map(([, q]) => q);
    for (const x of people) if (!chart['p:' + x.id]) taken.push(p['p:' + x.id] = freeSpot(show, taken));
    patch(p); setSel(new Set(Object.keys(p)));
  }

  const notes = useNotes({ store, chart, patch, clear, sel, setSel });
  useKeys((e) => {
    if (e.ctrlKey || e.metaKey) return;
    if (e.key === 'Escape') notes.setTool(null);
    if (e.key === '[' || e.key === 'PageUp') { e.preventDefault(); go(-1); }
    if (e.key === ']' || e.key === 'PageDown') { e.preventDefault(); go(1); }
  });

  function arrange(how) {
    const ks = active.slice(), pts = ks.map((k) => chart[k]), out = {};
    if (how === 'row') { const y = snap(pts.reduce((s, p) => s + p.y, 0) / pts.length); ks.forEach((k) => (out[k] = { ...chart[k], y })); }
    if (how === 'column') { const x = snap(pts.reduce((s, p) => s + p.x, 0) / pts.length); ks.forEach((k) => (out[k] = { ...chart[k], x })); }
    if (how === 'mirror') ks.forEach((k) => (out[k] = { ...chart[k], x: -chart[k].x, ...(chart[k].r ? { r: -chart[k].r } : {}) }));
    if (how === 'space') {
      const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y), wide = Math.max(...xs) - Math.min(...xs) >= Math.max(...ys) - Math.min(...ys);
      ks.sort((a, b) => (wide ? chart[a].x - chart[b].x : chart[a].y - chart[b].y));
      const a = chart[ks[0]], b = chart[ks[ks.length - 1]];
      ks.forEach((k, i) => { const t = i / (ks.length - 1); out[k] = { ...chart[k], x: Math.round((a.x + (b.x - a.x) * t) * 100) / 100, y: Math.round((a.y + (b.y - a.y) * t) * 100) / 100 }; });
    }
    patch(out);
  }

  const one = active.length === 1 && /^[ps]:/.test(active[0]) ? active[0] : null;
  const Toggle = (k, label, title) => html`<label class="check" title=${title}><input type="checkbox" checked=${opt[k]} onChange=${(e) => setOpt({ ...opt, [k]: e.target.checked })} />${label}</label>`;
  return html`<div class="charts">
    <aside class="side left">
      <div class="side-head"><h2>Charts</h2>${edit && html`<button onClick=${() => addChart(true)} title="Copy the current positions into a new chart">New from this</button>`}</div>
      <ol class="chart-list" ref=${listRef}>${charts.map((c, i) => html`<li key=${c.id}><button class=${c === chart ? 'on' : ''} onClick=${() => setChartId(c.id)}><b>${i + 1}</b><span>${title(c)}${(c.scene || (paged && c.page && c.name)) && html`<small>${[c.scene, paged && c.page && c.name && pageRef(c.page, first)].filter(Boolean).join(', ')}</small>`}</span></button></li>`)}</ol>
      ${edit && html`<div class="side-foot"><button class="ghost" onClick=${() => addChart(false)}>Add blank chart</button></div>`}
    </aside>
    <section class="stage-wrap">
      <div class="toolbar">
        <button aria-label="Previous chart" title="Previous chart ( [ )" disabled=${idx <= 0} onClick=${() => go(-1)}>←</button>
        <button aria-label="Next chart" title="Next chart ( ] )" disabled=${idx < 0 || idx >= charts.length - 1} onClick=${() => go(1)}>→</button>
        <strong class="grow">${chart ? `${idx + 1}. ${title(chart)}` : ''}</strong>
        ${chart && script && store.sees('script') && html`<button onClick=${besideScript}>Show script too</button>`}
        ${Toggle('trails', 'Moves', 'Show where each person came from')}${edit && Toggle('snap', 'Snap', 'Snap to the grid while dragging')}${Toggle('flip', 'From stage', 'See it as the performers do, facing the audience')}
        ${edit && html`<button disabled=${!chart} aria-pressed=${notes.tool === 'text'} class="text-tool" onClick=${() => notes.setTool(notes.tool ? null : 'text')}>Add text</button><button disabled=${!chart} onClick=${() => setDialog('pdf')}>${plan ? 'Change PDF' : 'Add PDF'}</button><button onClick=${() => setDialog('stage')}>Stage setup</button>`}
      </div>
      ${chart ? html`<${Board} ...${{ store, chart, edit, sel, setSel, patch, clear, focus }} prev=${opt.trails ? prev : null} flip=${opt.flip} snapOn=${opt.snap} glow=${notes.n} onPlace=${notes.place} onOpen=${notes.open}
          onDrop=${(k, p) => place(k, { x: snap(p.x), y: snap(p.y), ...(k[0] === 's' ? { r: chart[k]?.r || 0 } : {}) })} />
        ${notes.tool ? html`<div class="floating add-bar"><span role="status">Click where the text starts.</span><button onClick=${() => notes.setTool(null)}>Cancel</button></div>` : notes.bar}
        ${edit && active.length > 1 && html`<div class="floating"><span>${active.length} selected</span><button onClick=${() => arrange('row')}>Line up across</button><button onClick=${() => arrange('column')}>Line up in depth</button><button disabled=${active.length < 3} onClick=${() => arrange('space')}>Space evenly</button><button onClick=${() => arrange('mirror')}>Mirror</button><button onClick=${() => clear(active)}>Take off stage</button></div>`}`
      : html`<div class="empty"><h2>No charts yet</h2><p>A chart is one picture of the stage: who stands where at one moment in the show.</p>${edit && html`<button class="primary" onClick=${() => addChart(false)}>Add the first chart</button>`}</div>`}
    </section>
    <aside class="side right">
      ${one ? html`<${Selected} key=${one} store=${store} chart=${chart} charts=${charts} title=${title} k=${one} patch=${patch} clear=${clear} back=${() => setSel(new Set())} setChartId=${setChartId} />` : html`
        ${chart && html`<section class="group"><h3>This chart</h3>
          <${Field} key=${'n' + chart.id} label="Name" value=${chart.name} placeholder=${title(chart)} disabled=${!edit} onSave=${(v) => (v.trim() || chart.page) && patch({ name: v.trim() || null })} />
          ${paged && html`<${Field} key=${'g' + chart.id} label="Script page (your page number)" type="number" step="1" value=${shownPage(chart.page, first)} disabled=${!edit} onSave=${setPage} />`}
          <${Field} key=${'s' + chart.id} label="Scene or song" value=${chart.scene} disabled=${!edit} onSave=${(scene) => patch({ scene })} />
          <${Field} key=${'o' + chart.id} label="Notes" area value=${chart.notes} disabled=${!edit} onSave=${(notes) => patch({ notes })} />
          ${edit && html`<div class="row"><button disabled=${idx <= 0} onClick=${() => reorder(-1)}>Move earlier</button><button disabled=${idx >= charts.length - 1} onClick=${() => reorder(1)}>Move later</button><button class="danger-text" onClick=${removeChart}>Delete</button></div>`}</section>`}
        ${edit && html`<section class="group scale"><${ActorScale} store=${store} /><${NumberScale} store=${store} /></section>`}
        <${Roster} title="Cast" prefix="p:" items=${people} ...${{ chart, edit, place, setSel, sel }} onEdit=${(p) => setDialog({ performer: p })}
          add=${(name) => store.mutate(name.split(/[,\n]/).map((n) => n.trim()).filter(Boolean).map((n, i) => ({ id: uid(), type: 'performer', patch: { name: n, order: (people.at(-1)?.order || 0) + 1 + i, color: COLORS[(people.length + i) % COLORS.length] } })))} hint="Add a name, or several with commas" />
        ${edit && chart && people.some((p) => !chart['p:' + p.id]) && html`<button class="block" onClick=${placeAll}>Put everyone else on stage</button>`}
        <${Roster} title="Set and props" prefix="s:" items=${pieces} ...${{ chart, edit, place, setSel, sel }} onEdit=${(p) => setDialog({ piece: p })}
          add=${(name) => { const u = show.unit === 'm' ? 0.3 : 1; store.mutate([{ id: uid(), type: 'piece', patch: { name: name.trim(), w: 6 * u, d: 3 * u, shape: 'box', color: '#8b7355', order: (pieces.at(-1)?.order || 0) + 1 } }]); }} hint="Add a piece, such as Sofa" />`}
    </aside>
    ${notes.dialog}
    ${dialog === 'pdf' && html`<${ChartPdf} store=${store} chart=${chart} onClose=${() => setDialog(null)} />`}
    ${dialog === 'stage' && html`<${StageSetup} store=${store} pickPlan=${() => setDialog('pdf')} onClose=${() => setDialog(null)} />`}
    ${dialog?.performer && html`<${ActorBox} store=${store} id=${dialog.performer.id} onClose=${() => setDialog(null)} />`}
    ${dialog?.piece && html`<${EditPiece} store=${store} id=${dialog.piece.id} onClose=${() => setDialog(null)} />`}
  </div>`;
}

function Roster({ title, prefix, items, chart, edit, place, setSel, sel, onEdit, add, hint }) {
  const [text, setText] = useState('');
  return html`<section class="group"><h3>${title}<small>${chart ? `${items.filter((i) => chart[prefix + i.id]).length} of ${items.length} on stage` : ''}</small></h3>
    <ul class="roster">${items.map((i) => { const k = prefix + i.id, on = !!chart?.[k]; return html`<li key=${i.id} class=${(on ? 'on' : '') + (sel.has(k) ? ' sel' : '')} draggable=${edit && !!chart} onDragStart=${(e) => e.dataTransfer.setData('text/pc-key', k)}>
      <button class="who" disabled=${!chart || (!on && !edit)} onClick=${() => (on ? setSel(new Set([k])) : place(k))} title=${on ? 'Select' : 'Put on stage'}><i style=${{ background: i.color }}></i><span>${i.name}${i.role && html`<small>${i.role}</small>`}</span></button>
      ${edit && html`<button class="ghost" aria-label=${'Edit ' + i.name} onClick=${() => onEdit(i)}>Edit</button>`}</li>`; })}</ul>
    ${edit && html`<form class="add" onSubmit=${(e) => { e.preventDefault(); if (text.trim()) add(text); setText(''); }}><input aria-label=${hint} placeholder=${hint} value=${text} onInput=${(e) => setText(e.target.value)} /><button>Add</button></form>`}</section>`;
}

function Selected({ store, chart, charts, title, k, patch, clear, back, setChartId }) {
  const item = store.get(k.slice(2)), pos = chart[k], u = store.show.unit, edit = store.canEdit;
  if (!item) return null;
  const set = (p) => patch({ [k]: { ...pos, ...p } });
  return html`<section class="group"><button class="ghost back" onClick=${back}>← Cast and set</button><h3><i style=${{ background: item.color }}></i>${item.name}</h3>
    <p class="pos">${describePos(pos, u)}</p>
    ${edit && html`<div class="row2"><${NumField} label="From centre (SL +)" value=${pos.x} onSave=${(x) => set({ x })} /><${NumField} label="Upstage from edge" value=${pos.y} onSave=${(y) => set({ y })} /></div>
      ${k[0] === 's' && html`<${NumField} label="Rotation (degrees)" value=${pos.r || 0} onSave=${(r) => set({ r })} />`}
      <button class="block" onClick=${() => clear([k])}>Take off stage</button>`}</section>
    ${edit && k[0] === 'p' && html`<section class="group"><h3>Look<small>On every chart</small></h3><${ActorLook} store=${store} p=${item} /></section>`}
    <section class="group"><h3>Track through the show</h3><ol class="track">${charts.map((c, i) => html`<li key=${c.id}><button class=${c.id === chart.id ? 'on' : ''} onClick=${() => setChartId(c.id)}><b>${i + 1}</b><span>${title(c)}</span><em>${c[k] ? describePos(c[k], u) : 'Offstage'}</em></button></li>`)}</ol></section>`;
}

function EditPiece({ store, id, onClose }) {
  useStore(store);
  const p = store.get(id); if (!p) return null;
  const save = (x) => store.mutate([{ id, type: 'piece', patch: x }]), u = store.show.unit;
  return html`<${Modal} title=${p.name} onClose=${onClose}>
    <${Field} label="Name" value=${p.name} onSave=${(v) => v.trim() && save({ name: v.trim() })} />
    <div class="row2"><${NumField} label=${`Width (${u})`} min=${0.1} max=${200} value=${p.w} onSave=${(w) => save({ w })} /><${NumField} label=${`Depth (${u})`} min=${0.1} max=${200} value=${p.d} onSave=${(d) => save({ d })} /></div>
    <label class="field"><span>Shape</span><select value=${p.shape} onChange=${(e) => save({ shape: e.target.value })}><option value="box">Rectangle</option><option value="round">Round</option></select></label><${ColorRow} label="Colour" value=${p.color} colors=${[...COLORS, '#8b7355']} onPick=${(color) => save({ color })} />
    <footer><button class="danger-text" onClick=${() => { store.mutate([{ id, type: 'piece', deleted: true }]); toast(`${p.name} removed from every chart. Press Ctrl+Z to undo.`); onClose(); }}>Remove from show</button></footer><//>`;
}

function StageSetup({ store, onClose, pickPlan }) {
  useStore(store);
  const s = store.show, save = (patch) => store.mutate([{ id: store.id, type: 'show', patch }]);
  function units(unit) {
    if (unit === s.unit) return;
    // Convert everything, so a chart drawn in feet still matches the floor in metres.
    const f = unit === 'm' ? 0.3048 : 1 / 0.3048, c = (n) => Math.round(n * f * 100) / 100;
    const ops = [{ id: store.id, type: 'show', patch: { unit, width: c(s.width), depth: c(s.depth), wing: c(s.wing), ...(s.planFile ? { planW: c(s.planW), planX: c(s.planX), planY: c(s.planY) } : {}) } }];
    for (const p of store.list('piece')) ops.push({ id: p.id, type: 'piece', patch: { w: c(p.w), d: c(p.d) } });
    for (const ch of store.list('chart')) ops.push({ id: ch.id, type: 'chart', patch: Object.fromEntries(Object.keys(ch).filter((k) => (ITEM.test(k) || k === 'plan') && ch[k]).map((k) => [k, { ...ch[k], x: c(ch[k].x), y: c(ch[k].y), ...(k === 'plan' ? { w: c(ch[k].w) } : {}) }])) });
    store.mutate(ops);
  }
  return html`<${Modal} title="Stage setup" onClose=${onClose}>
    <label class="field"><span>Units</span><select value=${s.unit} onChange=${(e) => units(e.target.value)}><option value="ft">Feet</option><option value="m">Metres</option></select></label>
    <div class="row2"><${NumField} label="Playing width" min=${2} max=${400} value=${s.width} onSave=${(width) => save({ width })} /><${NumField} label="Playing depth" min=${2} max=${400} value=${s.depth} onSave=${(depth) => save({ depth })} /></div>
    <div class="row2"><${NumField} label="Wing space each side" min=${0} max=${200} value=${s.wing} onSave=${(wing) => save({ wing })} /><${NumField} label="Actor size (1 = normal)" min=${0.2} max=${3} value=${s.token} onSave=${(token) => save({ token })} /></div>
    <h3>Ground plan</h3>
    ${s.planFile ? html`<label class="check"><input type="checkbox" checked=${!!s.planPage} onChange=${(e) => save({ planPage: e.target.checked })} />Show the whole page in place of the stage drawing</label><p class="hint">Adjust the width until the plan lines up with the stage outline, then nudge it into place.</p>
      <div class="row2"><${NumField} label="Image width" min=${1} value=${s.planW} onSave=${(planW) => save({ planW })} /><${NumField} label="Darkness, 0 to 1" min=${0} max=${1} value=${s.planOpacity} onSave=${(planOpacity) => save({ planOpacity })} /></div>
      <div class="row2"><${NumField} label="Shift toward SL" value=${s.planX} onSave=${(planX) => save({ planX })} /><${NumField} label="Shift upstage" value=${s.planY} onSave=${(planY) => save({ planY })} /></div>
      <div class="row"><button onClick=${pickPlan}>Replace</button><button class="danger-text" onClick=${() => save({ planFile: null })}>Remove</button></div>`
    : html`<p class="hint">Put your designer's ground plan under the charts. Use a PDF, PNG or JPEG.</p><button onClick=${pickPlan}>Choose a file</button>`}<//>`;
}
