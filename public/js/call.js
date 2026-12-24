import { html, useState, useRef, useEffect, useMemo, useStore, useKeys, ask, toast, Modal, Field, download } from './ui.js';
import { getClientId } from './store.js';
import { Stage, useFileUrl } from './stage.js';
import { Page, useDoc, usePageWidth, deptMap } from './script.js';
import { cueColor, margins, pageTotal } from './overlay.js';
import { uid, pageRef, pageRange, byPlace, byOrder, between, buildSteps, sceneSteps, sceneLengths, deleteCueOps, nextStep, cueLabel, clock, csv } from './logic.js';

const entries = (run) => Object.keys(run).filter((k) => k.startsWith('t:') && run[k]).map((k) => ({ key: k, at: Number(k.slice(2)), ...run[k] })).sort((a, b) => a.at - b.at);
const stepLabel = (s, depts) => s.cues.map((c, i) => (i && c.kind === 'standby' ? cueLabel(c, depts).replace('Stby ', '') : cueLabel(c, depts))).join(', ');
const day = (t) => `${new Date(t).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}, ${new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
const time = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });

export function Call({ store, user }) {
  useStore(store);
  const [, tick] = useState(0), [showChart, setShowChart] = useState(() => !matchMedia('(max-width:760px)').matches), [report, setReport] = useState(null), [dim, setDim] = useState(true);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 500); return () => clearInterval(t); }, []);
  const depts = deptMap(store), { doc, script, error } = useDoc(store), cues = store.list('cue').slice().sort(byPlace), scenes = store.list('scene').slice().sort(byOrder);
  const runs = store.list('run').slice().sort((a, b) => b.startedAt - a.startedAt), run = runs.find((r) => !r.endedAt);
  // A run is called by cue or by scene. The choice is made before it starts.
  const [want, setWantRaw] = useState(() => localStorage.getItem('pc-call-by')), setWant = (v) => { setWantRaw(v); try { localStorage.setItem('pc-call-by', v); } catch { /* only a preference */ } };
  const byScene = run ? run.mode === 'scenes' : want ? want === 'scenes' : !cues.length && scenes.length > 0, steps = byScene ? sceneSteps(scenes) : buildSteps(cues);
  const [showScript, setShowScript] = useState(true), [detail, setDetail] = useState(null), [ready, setReady] = useState(false), first = script?.firstPage || 1;
  const mine = run && run.device === getClientId() && store.canEdit;
  const pos = run ? nextStep(steps, run.at) : 0, step = steps[pos], log = run ? entries(run) : [];
  const save = (patch) => store.mutate([{ id: run.id, type: 'run', patch }], { undo: false });

  // Keep the screen awake while a show is running.
  useEffect(() => {
    if (!run) return;
    let lock, live = true;
    const get = () => { if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').then((l) => (live ? (lock = l) : l.release())).catch(() => {}); };
    get(); document.addEventListener('visibilitychange', get);
    return () => { live = false; lock?.release(); document.removeEventListener('visibilitychange', get); };
  }, [run?.id]);

  // Opening the calling screen starts nothing. This does. The first scene begins with the show.
  const start = () => { const now = Date.now(), open = byScene && steps[0]; setReady(false); store.mutate([{ id: uid(), type: 'run', patch: { startedAt: now, mode: byScene ? 'scenes' : 'cues', by: user.name, device: getClientId(), at: open ? place(open.cues[0]) : null, ['t:' + now]: { kind: 'event', label: 'Show started' }, ...(open ? { ['t:' + (now + 1)]: { kind: 'scene', id: open.cues[0].id, label: stepLabel(open, depts) } } : {}) } }], { undo: false }); };
  const place = (c) => ({ id: c.id, page: c.page, y: c.y });
  function advance() {
    if (!mine || !step || run.breakAt) return;
    const now = Math.max(Date.now(), (log.at(-1)?.at || 0) + 1);
    save({ at: place(step.cues.at(-1)), ['t:' + now]: { kind: step.kind, id: step.cues[0].id, label: stepLabel(step, depts), text: step.cues.map((c) => c.text).filter(Boolean).join(' / ') } });
  }
  function back() {
    if (!mine || !pos || run.breakAt) return;
    const lastCall = log.filter((e) => e.kind !== 'event').at(-1), before = steps[pos - 2];
    save({ at: before ? place(before.cues.at(-1)) : null, ...(lastCall?.label === stepLabel(steps[pos - 1], depts) ? { [lastCall.key]: null } : {}) });
  }
  const jumpTo = (i) => save({ at: i ? place(steps[i - 1].cues.at(-1)) : null });
  function toggleBreak() {
    const now = Date.now();
    if (run.breakAt) save({ breakAt: null, actAt: now, ['t:' + now]: { kind: 'event', event: 'resume', label: `Resumed after ${clock(now - run.breakAt)}` } });
    else save({ breakAt: now, ['t:' + now]: { kind: 'event', event: 'break', label: `Break started (${clock(now - (run.actAt || run.startedAt))} since the last start)` } });
  }
  async function end() {
    if (!await ask({ title: 'End this run?', body: 'The timers stop and the running times are saved to the report.', action: 'End run' })) return;
    const now = Date.now(); save({ endedAt: now, ['t:' + now]: { kind: 'event', label: 'Show ended' } }); setReport(run.id);
  }
  async function takeOver() { if (await ask({ title: 'Take over calling?', body: `${run.by} is calling this run. Their screen will switch to following yours once both are online.`, action: 'Take over' })) save({ device: getClientId(), by: user.name }); }
  useKeys((e) => {
    if (!mine || e.ctrlKey || e.metaKey) return;
    // Blur first: a focused button (Back, Start break) must never also fire on the space bar.
    if (e.key === ' ') { e.preventDefault(); document.activeElement?.blur?.(); if (!e.repeat) advance(); }
    if (e.key === 'Enter' && e.target.tagName === 'BUTTON') e.preventDefault();
    if (e.key === 'Backspace' || e.key === 'ArrowLeft') { e.preventDefault(); if (!e.repeat) back(); }
  });

  const scroller = useRef(), width = usePageWidth(scroller, pageTotal(margins(store.show)), 1, [!!doc, !!run || ready]);
  const activeIds = useMemo(() => new Set(step?.cues.map((c) => c.id)), [step?.cues.map((c) => c.id).join()]);
  const doneIds = new Set(steps.slice(0, pos).flatMap((s) => s.cues.map((c) => c.id)));
  // Scenes show the page of the scene that is running, cues the one about to be called.
  const sceneNow = byScene && steps[pos - 1]?.cues[0], target = byScene ? sceneNow && sceneNow.goto && { id: sceneNow.id, page: sceneNow.goto, y: 0, top: true } || (!sceneNow && { id: 'first', page: first, y: 0, top: true }) : step?.cues[0];
  useEffect(() => {
    const el = target && width && scroller.current?.querySelector(`[data-page="${target.page}"]`);
    if (el) scroller.current.scrollTo({ top: el.offsetTop + target.y * el.offsetHeight - (target.top ? 12 : scroller.current.clientHeight * 0.4), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [target?.id, target?.y, target?.page, width, showScript]);
  const nowRef = useRef(); useEffect(() => { const l = nowRef.current, now = l?.children[Math.min(pos, steps.length - 1)]; if (now) l.scrollTop = now.offsetTop; }, [pos, run?.id]);
  const chartCue = cues.filter((c) => c.chartId && store.get(c.chartId) && (!target || byPlace(c, target) < 0)).at(-1), chart = byScene ? sceneNow && store.list('chart').slice().sort(byOrder).find((c) => c.scene && (c.scene === sceneNow.name || sceneNow.name.startsWith(c.scene + ' '))) : chartCue && store.get(chartCue.chartId);
  const planUrl = useFileUrl(store.id, store.show.planFile);

  const details = detail && steps.find((x) => x.cues.some((c) => c.id === detail)), popups = html`
    ${details && html`<${StepDetails} ...${{ store, step: details, depts, cues, scenes, hasScript: !!script, first }} onNext=${mine && steps[pos] !== details ? () => { jumpTo(steps.indexOf(details)); setDetail(null); } : null} onClose=${() => setDetail(null)} />`}
    ${report && store.get(report) && html`<${RunDetails} key=${report} store=${store} run=${store.get(report)} onClose=${() => setReport(null)} />`}`;

  if (!run && !(ready && store.canEdit)) {
    return html`<div class="call-idle"><section><h2>Call the show</h2>
      <div class="seg" role="group" aria-label="Call by"><button aria-pressed=${!byScene} onClick=${() => setWant('cues')}>Cues</button><button aria-pressed=${byScene} onClick=${() => setWant('scenes')}>Scenes only</button></div>
      <p>${byScene ? (steps.length ? 'Press NEXT as each scene changes. The report has the time of day each one started and ended, and how long it ran.' : 'Add your scenes below. You need no cues or script.') : steps.length ? `${steps.length} calls in the show. Space bar takes the next one, and Backspace steps back.` : 'Place cues on the script first, or call by scene.'}</p>
      ${store.canEdit ? html`<button class="primary big" disabled=${!steps.length} onClick=${() => { setReady(true); scrollTo(0, 0); }}>Open the calling screen</button>` : html`<p class="hint">When someone starts calling, you can follow along here.</p>`}</section>
      ${byScene ? html`<${Scenes} store=${store} scenes=${scenes} script=${script} count=${doc?.count} />` : steps.length > 0 && html`<section><h3>Calls</h3><${StepList} steps=${steps} depts=${depts} onOpen=${setDetail} /></section>`}
      ${runs.length > 0 && html`<section><h3>Past runs</h3><ul class="runs">${runs.map((x) => html`<li key=${x.id}><button onClick=${() => setReport(x.id)}><b>${day(x.startedAt)}</b><span>Called by ${x.by}</span><em>${clock(x.endedAt - x.startedAt)}</em></button>${store.canEdit && html`<button class="ghost del" aria-label=${`Delete the run from ${day(x.startedAt)}`} onClick=${() => deleteRun(store, x)}>✕</button>`}</li>`)}</ul></section>`}${popups}</div>`;
  }
  const now = Date.now(), last = run && steps[pos - 1], changed = new Map(log.filter((e) => e.kind === 'scene').map((e) => [e.id, e.at]));
  return html`<div class=${'call' + (dim ? ' dim' : '') + (showScript ? '' : ' no-script')}>
    <section class="call-script">${doc ? html`<div class="pages" ref=${scroller}>${width > 0 && doc.ratios.map((_, i) => html`<${Page} key=${script.fileId + i} doc=${doc} n=${i + 1} width=${width} mg=${margins(store.show)} depts=${depts} cues=${cues.filter((c) => c.page === i + 1)} marks=${store.list('mark').filter((m) => m.page === i + 1)} activeIds=${activeIds} doneIds=${doneIds} />`)}</div>`
    : html`<div class="empty"><p>${error || (script ? 'Opening the script…' : 'No script in this show. Call from the list.')}</p></div>`}</section>
    <aside class="caller">
      <div class="clocks"><div><span>Show</span><b>${clock(run ? now - run.startedAt : 0)}</b></div><div><span>${!run ? 'Act' : run.breakAt ? 'Break' : run.actAt ? 'This act' : 'Act'}</span><b class=${run?.breakAt ? 'brk' : ''}>${clock(run ? now - (run.breakAt || run.actAt || run.startedAt) : 0)}</b></div><div><span>Time</span><b>${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</b></div></div>
      ${run && !mine && html`<div class="follow"><span>Following ${run.by}</span>${store.canEdit && html`<button onClick=${takeOver}>Take over</button>`}</div>`}
      <div class="last">${!run ? 'Nothing is running yet' : last ? (byScene ? html`Now: ${stepLabel(last, depts)}${last.cues[0].goto ? ` (${pageRange(last.cues[0].goto, last.cues[0].to, first)})` : ''}, since ${time(changed.get(last.cues[0].id) || run.startedAt)}, ${clock(sceneLengths(log, now).get(log.filter((e) => e.kind === 'scene').at(-1)?.key) || 0)}` : html`Last: ${stepLabel(last, depts)}`) : byScene ? 'First scene' : 'Nothing called yet'}</div>
      <div class=${'next ' + (step?.kind || 'over')} aria-live="polite">${step ? html`<div class="what">${stepLabel(step, depts)}</div><div class="desc">${byScene ? pageRange(step.cues[0].goto, step.cues[0].to, first) : step.cues.map((c) => c.text).filter(Boolean).join(' / ')}</div>` : html`<div class="what">${byScene ? 'Last scene' : 'End of cues'}</div>`}</div>
      ${!run && html`<button class="go show-start" disabled=${!steps.length} onClick=${start}>START SHOW</button>`}
      ${mine && html`<div class="go-row"><button class="undo" disabled=${!pos || !!run.breakAt} onClick=${back}>Back</button><button class=${'go ' + (step?.kind || '')} disabled=${!step || !!run.breakAt} onClick=${advance}>${run.breakAt ? 'On break' : step?.kind === 'standby' ? 'STANDBY' : byScene ? 'NEXT' : 'GO'}</button></div>`}
      <${StepList} class="upcoming" listRef=${nowRef} steps=${steps} depts=${depts} pos=${pos} times=${byScene && changed} first=${first} onOpen=${setDetail} />
      ${chart && showChart && html`<div class="mini"><${Stage} store=${store} chart=${chart} planUrl=${planUrl} /><span>${store.list('chart').slice().sort(byOrder).findIndex((c) => c.id === chart.id) + 1}. ${chart.name}</span></div>`}
      <div class="call-foot">${!run && html`<button onClick=${() => setReady(false)}>Go back</button>`}${mine && html`<button onClick=${toggleBreak}>${run?.breakAt ? 'Resume show' : 'Start break'}</button>`}${chart && html`<button onClick=${() => setShowChart(!showChart)}>${showChart ? 'Hide chart' : 'Show chart'}</button>`}${doc && html`<button onClick=${() => setDim(!dim)}>${dim ? 'White pages' : 'Dark pages'}</button><button class="phone-only" onClick=${() => setShowScript(!showScript)}>${showScript ? 'Hide script' : 'Show script'}</button>`}${mine && html`<button class="danger-text" onClick=${end}>End run</button>`}</div>
    </aside>${popups}</div>`;
}

function StepList({ steps, depts, pos = -1, times, first, onOpen, listRef, ...p }) {
  return html`<ol class=${p.class || 'upcoming still'} ref=${listRef}>${steps.map((s, i) => html`<li key=${s.cues[0].id} class=${`${s.kind}${i === pos ? ' now' : ''}${i < pos ? ' past' : ''}`}><button title="See details" onClick=${() => onOpen(s.cues[0].id)} style=${{ '--c': s.kind === 'scene' ? 'var(--focus)' : cueColor(s.cues[0], depts) }}><i style=${{ background: 'var(--c)' }}></i><b>${stepLabel(s, depts)}</b><span>${s.kind === 'scene' ? pageRange(s.cues[0].goto, s.cues[0].to, first) : s.cues.map((c) => c.text).filter(Boolean).join(' / ')}</span>${times && i < pos && times.has(s.cues[0].id) && html`<em>${time(times.get(s.cues[0].id))}</em>`}</button></li>`)}</ol>`;
}

function StepDetails({ store, step, depts, cues, scenes, hasScript, first, onNext, onClose }) {
  const scene = step.kind === 'scene', line = (l, v) => v && html`<dt>${l}</dt><dd>${v}</dd>`;
  async function remove(c) {
    const name = cueLabel(c, depts);
    if (!await ask({ title: `Delete ${name}?`, body: scene ? 'It comes off the scene list for everyone. Past run reports keep it.' : 'It comes off the script and the call list for everyone.', action: 'Delete' })) return;
    if (step.cues.length < 2) onClose();
    store.mutate(scene ? [{ id: c.id, type: 'scene', deleted: true }] : deleteCueOps(cues, c.id)); toast(`${name} deleted. Undo brings it back.`);
  }
  return html`<${Modal} title=${stepLabel(step, depts)} onClose=${onClose}>${step.cues.map((c) => { const s = scene ? scenes.find((x) => x.id === c.id) : c, chart = !scene && c.chartId && store.get(c.chartId);
    return html`<section class="detail" key=${c.id}>${step.cues.length > 1 && html`<h3>${cueLabel(c, depts)}</h3>`}<dl>
      ${line('Type', { cue: 'Cue', standby: 'Standby', scene: 'Scene' }[c.kind])}${!scene && line('Layer', depts.get(c.dept)?.name)}${hasScript && line('Page', s?.page && (scene ? pageRange(s.page, s.endPage, first) : pageRef(s.page, first)))}${!scene && line('Description', c.text)}${chart && line('Stage chart', chart.name)}</dl>
      ${store.canEdit && html`<div class="row"><button class="danger-text" onClick=${() => remove(c)}>Delete ${step.cues.length > 1 ? cueLabel(c, depts) : scene ? 'scene' : 'cue'}</button></div>`}</section>`; })}
    ${onNext && html`<footer><button class="primary" onClick=${onNext}>Make this the next call</button></footer>`}<//>`;
}

function Scenes({ store, scenes, script, count }) {
  const blank = { name: '', from: '', to: '' }, [f, setF] = useState(blank), nameBox = useRef(), first = script?.firstPage || 1, top = count ? count - first + 1 : undefined;
  const edit = store.canEdit, save = (id, patch) => store.mutate([{ id, type: 'scene', patch }]);
  const fromCharts = [...new Set(store.list('chart').slice().sort(byOrder).map((c) => (c.scene || '').trim()).filter(Boolean))];
  // People type the script's own page numbers. They are kept as PDF pages, like everything else.
  const page = (v) => { const n = Math.round(Number(v)); return v === '' || !Number.isFinite(n) ? null : Math.min(count || Infinity, Math.max(1, n + first - 1)); }, shown = (p) => (p ? p - first + 1 : '');
  const range = (a, b) => (a && b && b < a ? [b, a] : [a || b, a && b !== a ? b : null]);
  const setRange = (s, a, b) => { const [page, endPage] = range(a, b); save(s.id, { page, endPage }); };
  function add(list) { const base = scenes.at(-1)?.order || 0; store.mutate(list.map((x, i) => ({ id: uid(), type: 'scene', patch: { ...x, order: base + i + 1 } }))); }
  function submit(e) { e.preventDefault(); if (!f.name.trim()) return; const [p, q] = range(page(f.from), page(f.to)); add([{ name: f.name.trim(), page: p, endPage: q }]); setF(blank); nameBox.current.focus(); }
  const move = (i, d) => { const a = scenes[i + d], b = scenes[i + 2 * d]; save(scenes[i].id, { order: d < 0 ? between(b?.order, a.order) : between(a.order, b?.order) }); };
  const num = (k, label) => html`<input type="number" aria-label=${label} placeholder=${k === 'from' ? 'From' : 'To'} min=${2 - first} max=${top} value=${f[k]} onInput=${(e) => setF({ ...f, [k]: e.target.value })} />`;
  return html`<section><h3>Scenes</h3>${edit ? html`${script && html`<p class="hint">Give each scene the pages it covers${top ? `, from 1 to ${top}` : ''}. The script turns to them as you call.</p>`}<ul class="scenes">${scenes.map((s, i) => html`<li key=${s.id}><${Field} label="Scene name" maxlength="120" value=${s.name} onSave=${(v) => v.trim() && save(s.id, { name: v.trim() })} />
      ${script && html`<${Field} label=${`${s.name}: from page`} type="number" min=${2 - first} max=${top} placeholder="From" value=${shown(s.page)} onSave=${(v) => setRange(s, page(v), s.endPage)} /><span class="dash">–</span><${Field} label=${`${s.name}: to page`} type="number" min=${2 - first} max=${top} placeholder="To" value=${shown(s.endPage || s.page)} onSave=${(v) => setRange(s, s.page, page(v))} />`}
      <span class="acts"><button class="ghost" aria-label=${`Move ${s.name} up`} disabled=${!i} onClick=${() => move(i, -1)}>↑</button><button class="ghost" aria-label=${`Move ${s.name} down`} disabled=${i === scenes.length - 1} onClick=${() => move(i, 1)}>↓</button><button class="ghost" aria-label=${`Delete ${s.name}`} onClick=${() => { store.mutate([{ id: s.id, type: 'scene', deleted: true }]); toast(`${s.name} deleted. Undo brings it back.`); }}>✕</button></span></li>`)}</ul>
    <form class="add scene-add" onSubmit=${submit}><input ref=${nameBox} aria-label="New scene name" placeholder="Add a scene" maxlength="120" value=${f.name} onInput=${(e) => setF({ ...f, name: e.target.value })} />${script && html`${num('from', 'New scene from page')}<span class="dash">–</span>${num('to', 'New scene to page')}`}<button disabled=${!f.name.trim()}>Add</button></form>
    ${!scenes.length && fromCharts.length > 0 && html`<div class="row"><button onClick=${() => add(fromCharts.map((name) => ({ name })))}>Use the ${fromCharts.length} scenes named on your charts</button></div>`}`
  : scenes.length ? html`<ul class="scenes plain">${scenes.map((s) => html`<li key=${s.id}><b>${s.name}</b><span>${pageRange(s.page, s.endPage, first)}</span></li>`)}</ul>` : html`<p class="hint">No scenes yet.</p>`}</section>`;
}

async function deleteRun(store, r) {
  if (!await ask({ title: 'Delete this run?', body: `The report from ${day(r.startedAt)} is removed for everyone.`, action: 'Delete run' })) return false;
  store.mutate([{ id: r.id, type: 'run', deleted: true }]); toast('Run deleted. Undo brings it back.'); return true;
}
function RunDetails({ store, run: r, onClose }) {
  const log = entries(r), scenes = r.mode === 'scenes', len = scenes && sceneLengths(log, r.endedAt), n = log.filter((e) => e.kind !== 'event').length;
  const ends = (i) => log.slice(i + 1).find((e) => e.kind === 'scene')?.at || r.endedAt;
  const rows = scenes ? [['Scene', 'Started at', 'Ended at', 'Length', 'Show time'], ...log.map((e, i) => [e.label, time(e.at), ...(e.kind === 'scene' ? [time(ends(i)), clock(len.get(e.key))] : ['', '']), clock(e.at - r.startedAt)])]
    : [['Clock time', 'Show time', 'Call', 'Description'], ...log.map((e) => [time(e.at), clock(e.at - r.startedAt), e.label, e.text])];
  const cells = (e, i) => (scenes ? [e.label, time(e.at), e.kind === 'scene' ? time(ends(i)) : '', e.kind === 'scene' ? clock(len.get(e.key)) : ''] : [time(e.at), clock(e.at - r.startedAt), e.label, e.text]);
  return html`<${Modal} wide title=${`Run on ${day(r.startedAt)}`} onClose=${onClose}><p>Called by ${r.by}. Ran ${clock(r.endedAt - r.startedAt)}, with ${n} ${scenes ? (n === 1 ? 'scene' : 'scenes') : n === 1 ? 'call' : 'calls'}.</p>
    <${Field} area label="Notes" value=${r.notes} disabled=${!store.canEdit} onSave=${(notes) => store.mutate([{ id: r.id, type: 'run', patch: { notes } }])} />
    <div class="report"><table><thead><tr>${(scenes ? ['Scene', 'Started', 'Ended', 'Length'] : ['Clock', 'Show time', 'Call', '']).map((h) => html`<th>${h}</th>`)}${store.canEdit && html`<th></th>`}</tr></thead><tbody>${log.map((e, i) => html`<tr key=${e.key} class=${e.kind}>${cells(e, i).map((c) => html`<td>${c}</td>`)}${store.canEdit && html`<td>${e.kind !== 'event' && html`<button class="ghost del" aria-label=${`Remove ${e.label} from this report`} onClick=${() => { store.mutate([{ id: r.id, type: 'run', patch: { [e.key]: null } }]); toast(`${e.label} removed from the report. Undo brings it back.`); }}>✕</button>`}</td>`}</tr>`)}</tbody></table></div>
    <footer>${store.canEdit && html`<button class="danger-text" onClick=${async () => { if (await deleteRun(store, r)) onClose(); }}>Delete run</button>`}<button onClick=${() => download(`${store.show.title} run ${new Date(r.startedAt).toISOString().slice(0, 10)}.csv`, new Blob([csv(rows)], { type: 'text/csv' }))}>Download spreadsheet</button></footer><//>`;
}
