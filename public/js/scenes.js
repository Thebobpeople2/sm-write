// The scenes and the pages each one covers. Shown on the script page and on the calling page.
import { html, useState, useRef, Field, toast } from './ui.js';
import { uid, byOrder, between, pageRange } from './logic.js';

export function Scenes({ store, scenes, script, count, pageNow, onGo }) {
  const blank = { name: '', from: '', to: '' }, [f, setF] = useState(blank), nameBox = useRef(), first = script?.firstPage || 1, top = count ? count - first + 1 : undefined;
  const edit = store.canEdit, save = (id, patch) => store.mutate([{ id, type: 'scene', patch }]);
  const fromCharts = [...new Set(store.list('chart').slice().sort(byOrder).map((c) => (c.scene || '').trim()).filter(Boolean))];
  // People type the script's own page numbers. They are kept as PDF pages, like everything else.
  const page = (v) => { const n = Math.round(Number(v)); return v === '' || !Number.isFinite(n) ? null : Math.min(count || Infinity, Math.max(1, n + first - 1)); }, shown = (p) => (p ? p - first + 1 : '');
  const range = (a, b) => (a && b && b < a ? [b, a] : [a || b, a && b !== a ? b : null]);
  const setRange = (s, a, b) => { const [page, endPage] = range(a, b); save(s.id, { page, endPage, before: null, ...(page !== s.page ? { y: null } : {}), ...((endPage || page) !== (s.endPage || s.page) ? { endY: null } : {}) }); };
  function add(list) { const base = scenes.at(-1)?.order || 0; store.mutate(list.map((x, i) => ({ id: uid(), type: 'scene', patch: { ...x, order: base + i + 1 } }))); }
  function submit(e) { e.preventDefault(); if (!f.name.trim()) return; const [p, q] = range(page(f.from), page(f.to)); add([{ name: f.name.trim(), page: p, endPage: q }]); setF(blank); nameBox.current.focus(); }
  const move = (i, d) => { const a = scenes[i + d], b = scenes[i + 2 * d]; save(scenes[i].id, { order: d < 0 ? between(b?.order, a.order) : between(a.order, b?.order) }); };
  const num = (k, label) => html`<input type="number" aria-label=${label} placeholder=${k === 'from' ? 'From' : 'To'} min=${2 - first} max=${top} value=${f[k]} onInput=${(e) => setF({ ...f, [k]: e.target.value })} />`;
  return html`<section><h3>Scenes</h3>${edit ? html`${script && html`<p class="hint">Give each scene the pages it covers${top ? `, from 1 to ${top}` : ''}. The script turns to them as you call.</p>`}<ul class="scenes">${scenes.map((s, i) => html`<li key=${s.id}><${Field} label="Scene name" maxlength="120" value=${s.name} onSave=${(v) => v.trim() && save(s.id, { name: v.trim() })} />
      ${script && html`<${Field} label=${`${s.name}: from page`} type="number" min=${2 - first} max=${top} placeholder="From" value=${shown(s.page)} onSave=${(v) => setRange(s, page(v), s.endPage)} /><span class="dash">–</span><${Field} label=${`${s.name}: to page`} type="number" min=${2 - first} max=${top} placeholder="To" value=${shown(s.endPage || s.page)} onSave=${(v) => setRange(s, s.page, page(v))} />`}
      <span class="acts">${onGo && s.page && html`<button class="ghost" aria-label=${`Go to ${s.name}`} title="Go to its first page" onClick=${() => onGo(s.page)}>Go</button>`}<button class="ghost" aria-label=${`Move ${s.name} up`} disabled=${!i} onClick=${() => move(i, -1)}>↑</button><button class="ghost" aria-label=${`Move ${s.name} down`} disabled=${i === scenes.length - 1} onClick=${() => move(i, 1)}>↓</button><button class="ghost" aria-label=${`Delete ${s.name}`} onClick=${() => { store.mutate([{ id: s.id, type: 'scene', deleted: true }]); toast(`${s.name} deleted. Undo brings it back.`); }}>✕</button></span></li>`)}</ul>
    <form class="add scene-add" onSubmit=${submit}><input ref=${nameBox} aria-label="New scene name" placeholder="Add a scene" maxlength="120" value=${f.name} onInput=${(e) => setF({ ...f, name: e.target.value })} />${script && html`${num('from', 'New scene from page')}<span class="dash">–</span>${num('to', 'New scene to page')}`}<button disabled=${!f.name.trim()}>Add</button></form>
    ${pageNow && html`<p class="hint">You are on page ${shown(pageNow)}. <button type="button" class="ghost link" onClick=${() => { setF({ ...f, from: String(shown(pageNow)) }); nameBox.current.focus(); }}>Start a scene here</button></p>`}
    ${!scenes.length && fromCharts.length > 0 && html`<div class="row"><button onClick=${() => add(fromCharts.map((name) => ({ name })))}>Use the ${fromCharts.length} scenes named on your charts</button></div>`}`
  : scenes.length ? html`<ul class="scenes plain">${scenes.map((s) => html`<li key=${s.id}><b>${s.name}</b><span>${pageRange(s.page, s.endPage, first)}</span></li>`)}</ul>` : html`<p class="hint">No scenes yet.</p>`}</section>`;
}
