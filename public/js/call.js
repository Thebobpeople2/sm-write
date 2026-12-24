import { html, useState, useRef, useEffect, useMemo, useStore, useKeys, ask, toast, Modal, Field, download } from './ui.js';
import { getClientId } from './store.js';
import { Stage, useFileUrl } from './stage.js';
import { Page, useDoc, usePageWidth, deptMap } from './script.js';
import { cueColor, margins, pageTotal } from './overlay.js';
import { run as print } from './print.js';
import { uid, pageRef, pageRange, byOrder, between, buildSteps, scriptOrder, sceneLengths, deleteCueOps, nextStep, cueLabel, clock, csv } from './logic.js';

const entries = (run) => Object.keys(run).filter((k) => k.startsWith('t:') && run[k]).map((k) => ({ key: k, at: Number(k.slice(2)), ...run[k] })).sort((a, b) => a.at - b.at);
const stepLabel = (s, depts) => s.cues.map((c, i) => (i && c.kind === 'standby' ? cueLabel(c, depts).replace('Stby ', '') : cueLabel(c, depts))).join(', ');
const day = (t) => `${new Date(t).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}, ${new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
const time = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });

export function Call({ store, user }) {
  useStore(store);
  const [, tick] = useState(0), [showChart, setShowChart] = useState(() => !matchMedia('(max-width:760px)').matches), [report, setReport] = useState(null), [dim, setDim] = useState(true);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 500); return () => clearInterval(t); }, []);
  const depts = deptMap(store), { doc, script, error } = useDoc(store), cues = scriptOrder(store.list('cue')), scenes = store.list('scene').slice().sort(byOrder), steps = buildSteps(cues, scenes);
  const runs = store.list('run').slice().sort((a, b) => b.startedAt - a.startedAt), run = runs.find((r) => !r.endedAt);
  const [showScript, setShowScript] = useState(true), [detail, setDetail] = useState(null), [ready, setReady] = useState(false), [early, setEarly] = useState(''), first = script?.firstPage || 1;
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

  // Opening the calling screen starts nothing. This does. If the show opens on a scene, that begins with it.
  const start = () => { const now = Date.now(), open = steps[0]?.kind === 'scene' && steps[0]; setReady(false); setEarly(''); store.mutate([{ id: uid(), type: 'run', patch: { startedAt: now, notes: early, by: user.name, device: getClientId(), at: open ? place(0) : null, ['t:' + now]: { kind: 'event', label: 'Show started' }, ...(open ? { ['t:' + (now + 1)]: { kind: 'scene', id: open.cues[0].id, label: stepLabel(open, depts) } } : {}) } }], { undo: false }); };
  const place = (i) => { const c = steps[i].cues.at(-1); return { id: c.id, kind: c.kind, page: c.page, y: c.y, i }; };
  function advance() {
    if (!mine || !step || run.breakAt) return;
    const now = Math.max(Date.now(), (log.at(-1)?.at || 0) + 1);
    save({ at: place(pos), ['t:' + now]: { kind: step.kind, id: step.cues[0].id, label: stepLabel(step, depts), text: step.cues.map((c) => c.text).filter(Boolean).join(' / ') } });
  }
  function back() {
    if (!mine || !pos || run.breakAt) return;
    const lastCall = log.filter((e) => e.kind !== 'event').at(-1), before = pos > 1;
    save({ at: before ? place(pos - 2) : null, ...(lastCall?.label === stepLabel(steps[pos - 1], depts) ? { [lastCall.key]: null } : {}) });
  }
  const jumpTo = (i) => save({ at: i ? place(i - 1) : null });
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
  // Show the next cue on the script. When a scene is next, stay with what is running until it starts.
  const sceneStep = run && steps.slice(0, pos).findLast((s) => s.kind === 'scene'), sceneNow = sceneStep?.cues[0], done = run && steps[pos - 1]?.cues[0];
  const see = step && step.kind !== 'scene' ? step.cues[0] : done, target = !see ? { id: 'first', page: first, y: 0, top: true } : see.kind !== 'scene' ? see : see.goto && { id: see.id, page: see.goto, y: 0, top: true };
  useEffect(() => {
    const el = target && width && scroller.current?.querySelector(`[data-page="${target.page}"]`);
    if (el) scroller.current.scrollTo({ top: el.offsetTop + target.y * el.offsetHeight - (target.top ? 12 : scroller.current.clientHeight * 0.4), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [target?.id, target?.y, target?.page, width, showScript]);
  const nowRef = useRef(); useEffect(() => { const l = nowRef.current, now = l?.children[Math.min(pos, steps.length - 1)]; if (now) l.scrollTop = now.offsetTop; }, [pos, run?.id]);
  const nextCue = steps.slice(pos).find((s) => s.kind !== 'scene')?.cues[0], upTo = nextCue ? cues.indexOf(nextCue) : cues.length;
  const chartCue = cues.slice(0, upTo).findLast((c) => c.chartId && store.get(c.chartId)), named = sceneNow && store.list('chart').slice().sort(byOrder).find((c) => c.scene && (c.scene === sceneNow.name || sceneNow.name.startsWith(c.scene + ' ')));
  const chart = named && (!chartCue || chartCue.page < sceneNow.goto) ? named : chartCue && store.get(chartCue.chartId);
  const planUrl = useFileUrl(store.id, store.show.planFile);

  const details = detail && steps.find((x) => x.cues.some((c) => c.id === detail)), popups = html`
    ${details && html`<${StepDetails} ...${{ store, step: details, depts, cues, scenes, hasScript: !!script, first }} onNext=${mine && steps[pos] !== details ? () => { jumpTo(steps.indexOf(details)); setDetail(null); } : null} onClose=${() => setDetail(null)} />`}
    ${report && store.get(report) && html`<${RunDetails} key=${report} store=${store} run=${store.get(report)} onClose=${() => setReport(null)} />`}`;

  if (!run && !(ready && store.canEdit)) {
    return html`<div class="call-idle"><section><h2>Call the show</h2>
      <p>${steps.length ? `${steps.length} calls, with cues and scenes together in script order. Nothing starts until you press START on the next screen.` : 'Place cues on the script, or add scenes below. You can call with either or both.'}</p>
      ${store.canEdit ? html`<button class="primary big" disabled=${!steps.length} onClick=${() => { setReady(true); scrollTo(0, 0); }}>Start show</button>` : html`<p class="hint">When someone starts calling, you can follow along here.</p>`}</section>
      ${steps.length > 0 && html`<section><h3>Calls</h3>${store.canEdit && html`<p class="hint">Cues marked on the same words are called together. Use Group and Split to change that, and the arrows to set where a scene begins.</p>`}<${StepList} steps=${steps} depts=${depts} first=${first} store=${store.canEdit && store} onOpen=${setDetail} /></section>`}
      <${Scenes} store=${store} scenes=${scenes} script=${script} count=${doc?.count} />
      ${runs.length > 0 && html`<section><h3>Past runs</h3><ul class="runs">${runs.map((x) => html`<li key=${x.id}><button onClick=${() => setReport(x.id)}><b>${day(x.startedAt)}</b><span>Called by ${x.by}</span><em>${clock(x.endedAt - x.startedAt)}</em></button>${store.canEdit && html`<button class="ghost del" aria-label=${`Delete the run from ${day(x.startedAt)}`} onClick=${() => deleteRun(store, x)}>✕</button>`}</li>`)}</ul></section>`}${popups}</div>`;
  }
  const now = Date.now(), last = run && steps[pos - 1], changed = new Map(log.filter((e) => e.kind === 'scene').map((e) => [e.id, e.at]));
  return html`<div class=${'call' + (dim ? ' dim' : '') + (showScript ? '' : ' no-script')}>
    <section class="call-script">${doc ? html`<div class="pages" ref=${scroller}>${width > 0 && doc.ratios.map((_, i) => html`<${Page} key=${script.fileId + i} doc=${doc} n=${i + 1} width=${width} mg=${margins(store.show)} depts=${depts} cues=${cues.filter((c) => c.page === i + 1)} marks=${store.list('mark').filter((m) => m.page === i + 1)} activeIds=${activeIds} doneIds=${doneIds} />`)}</div>`
    : html`<div class="empty"><p>${error || (script ? 'Opening the script…' : 'No script in this show. Call from the list.')}</p></div>`}</section>
    <aside class="caller">
      <div class="clocks"><div><span>Show</span><b>${clock(run ? now - run.startedAt : 0)}</b></div><div><span>${!run ? 'Act' : run.breakAt ? 'Break' : run.actAt ? 'This act' : 'Act'}</span><b class=${run?.breakAt ? 'brk' : ''}>${clock(run ? now - (run.breakAt || run.actAt || run.startedAt) : 0)}</b></div><div><span>Time</span><b>${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</b></div></div>
      ${run && !mine && html`<div class="follow"><span>Following ${run.by}</span>${store.canEdit && html`<button onClick=${takeOver}>Take over</button>`}</div>`}
      ${sceneNow && html`<div class="last scene-now">Scene: ${sceneNow.name}${sceneNow.goto ? ` (${pageRange(sceneNow.goto, sceneNow.to, first)})` : ''}, since ${time(changed.get(sceneNow.id) || run.startedAt)}, ${clock(sceneLengths(log, now).get(log.findLast((e) => e.kind === 'scene')?.key) || 0)}</div>`}
      ${(!sceneNow || last.kind !== 'scene') && html`<div class="last">${!run ? 'Nothing is running yet' : last ? `Last: ${stepLabel(last, depts)}` : 'Nothing called yet'}</div>`}
      <div class=${'next ' + (step?.kind || 'over')} aria-live="polite">${step ? html`<div class="what">${stepLabel(step, depts)}</div><div class="desc">${step.kind === 'scene' ? pageRange(step.cues[0].goto, step.cues[0].to, first) : step.cues.map((c) => c.text).filter(Boolean).join(' / ')}</div>` : html`<div class="what">End of the show</div>`}</div>
      ${!run && html`<button class="go show-start" disabled=${!steps.length} onClick=${start}>START</button>`}
      ${mine && html`<div class="go-row"><button class="undo" disabled=${!pos || !!run.breakAt} onClick=${back}>Back</button><button class=${'go ' + (step?.kind || '')} disabled=${!step || !!run.breakAt} onClick=${advance}>${run.breakAt ? 'On break' : step?.kind === 'standby' ? 'STANDBY' : step?.kind === 'scene' ? 'NEXT' : 'GO'}</button></div>`}
      <${StepList} class="upcoming" listRef=${nowRef} steps=${steps} depts=${depts} pos=${pos} times=${changed} first=${first} onOpen=${setDetail} />
      ${(!run || store.canEdit || run.notes) && html`<${Notes} key=${run?.id || 'early'} value=${run ? run.notes : early} disabled=${!store.canEdit} onSave=${(notes) => (run ? save({ notes }) : setEarly(notes))} />`}
      ${chart && showChart && html`<div class="mini"><${Stage} store=${store} chart=${chart} planUrl=${planUrl} /><span>${store.list('chart').slice().sort(byOrder).findIndex((c) => c.id === chart.id) + 1}. ${chart.name}</span></div>`}
      <div class="call-foot">${!run && html`<button onClick=${() => setReady(false)}>Go back</button>`}${mine && html`<button onClick=${toggleBreak}>${run?.breakAt ? 'Resume show' : 'Start break'}</button>`}${chart && html`<button onClick=${() => setShowChart(!showChart)}>${showChart ? 'Hide chart' : 'Show chart'}</button>`}${doc && html`<button onClick=${() => setDim(!dim)}>${dim ? 'White pages' : 'Dark pages'}</button><button class="phone-only" onClick=${() => setShowScript(!showScript)}>${showScript ? 'Hide script' : 'Show script'}</button>`}${mine && html`<button class="danger-text" onClick=${end}>End run</button>`}</div>
    </aside>${popups}</div>`;
}

/** With `store`, an editor can also group calls and move scenes. */
function StepList({ steps, depts, pos = -1, times, first, onOpen, listRef, store, ...p }) {
  const group = (s) => store.mutate([{ id: s.cues[0].id, type: 'cue', patch: { joined: true } }]), split = (s) => store.mutate(s.cues.slice(1).map((c) => ({ id: c.id, type: 'cue', patch: { joined: false } })));
  const cueAfter = (i) => steps.slice(i).find((s) => s.kind !== 'scene')?.cues[0].id || 'end', shift = (s, before) => store.mutate([{ id: s.cues[0].id, type: 'scene', patch: { before } }]);
  const tools = (s, i) => {
    const up = steps[i - 1], down = steps[i + 1], name = stepLabel(s, depts);
    if (s.kind === 'scene') return html`<button class="ghost" aria-label=${`Start ${name} earlier`} disabled=${!up || up.kind === 'scene'} onClick=${() => shift(s, up.cues[0].id)}>↑</button><button class="ghost" aria-label=${`Start ${name} later`} disabled=${!down || down.kind === 'scene'} onClick=${() => shift(s, cueAfter(i + 2))}>↓</button>`;
    return html`${s.cues.length > 1 && html`<button class="ghost" aria-label=${`Split ${name}`} onClick=${() => split(s)}>Split</button>`}${up?.kind === s.kind && html`<button class="ghost" aria-label=${`Group ${name} with the call above`} title="Call it together with the one above" onClick=${() => group(s)}>Group ↑</button>`}`;
  };
  return html`<ol class=${p.class || 'upcoming still'} ref=${listRef}>${steps.map((s, i) => html`<li key=${s.cues[0].id} class=${`${s.kind}${i === pos ? ' now' : ''}${i < pos ? ' past' : ''}`}><button class="call-item" title="See details" onClick=${() => onOpen(s.cues[0].id)}><i style=${{ background: s.kind === 'scene' ? 'var(--focus)' : cueColor(s.cues[0], depts) }}></i><b>${stepLabel(s, depts)}</b><span>${s.kind === 'scene' ? pageRange(s.cues[0].goto, s.cues[0].to, first) : s.cues.map((c) => c.text).filter(Boolean).join(' / ')}</span>${times && i < pos && times.has(s.cues[0].id) && html`<em>${time(times.get(s.cues[0].id))}</em>`}</button>${store && tools(s, i)}</li>`)}</ol>`;
}

/** Saves as you type, a moment after each pause, so nothing is lost if the page closes mid-show. */
function Notes({ value, disabled, onSave }) {
  const [text, setText] = useState(null), t = useRef(), live = useRef(); live.current = { text, onSave };
  const flush = () => { clearTimeout(t.current); const { text: v, onSave: save } = live.current; if (v != null) save(v); };
  useEffect(() => flush, []);
  return html`<label class="field run-notes"><span>Notes for the performance report</span><textarea rows="2" disabled=${disabled} value=${text ?? value ?? ''} onInput=${(e) => { setText(e.target.value); clearTimeout(t.current); t.current = setTimeout(flush, 700); }} onBlur=${() => { flush(); live.current.text = null; setText(null); }} onKeyDown=${(e) => { if (e.key === 'Escape') { e.preventDefault(); e.target.blur(); } }}></textarea></label>`;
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
  const setRange = (s, a, b) => { const [page, endPage] = range(a, b); save(s.id, { page, endPage, before: null }); };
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
  const log = entries(r), scenes = log.filter((e) => e.kind === 'scene'), calls = log.filter((e) => e.kind === 'cue' || e.kind === 'standby'), len = sceneLengths(log, r.endedAt), s = store.show;
  const ends = (e) => scenes[scenes.indexOf(e) + 1]?.at || r.endedAt, breaks = log.filter((e) => e.event === 'break').length;
  let pause = 0, since = null; for (const e of log) { if (e.event === 'break') since = e.at; if (e.event === 'resume' && since) { pause += e.at - since; since = null; } } if (since) pause += r.endedAt - since;
  const facts = [['Started', time(r.startedAt)], ['Ended', time(r.endedAt)], ['Total time', clock(r.endedAt - r.startedAt)], ...(breaks ? [['Breaks', `${breaks}, ${clock(pause)} in all`], ['Without breaks', clock(r.endedAt - r.startedAt - pause)]] : []), ['Called by', r.by]];
  const drop = (e) => store.canEdit && html`<td>${e.kind !== 'event' && html`<button class="ghost del" aria-label=${`Remove ${e.label} from this report`} onClick=${() => { store.mutate([{ id: r.id, type: 'run', patch: { [e.key]: null } }]); toast(`${e.label} removed from the report. Undo brings it back.`); }}>✕</button>`}</td>`;
  const table = (heads, list, cells, tool) => html`<table><thead><tr>${heads.map((h) => html`<th>${h}</th>`)}${tool && store.canEdit && html`<th></th>`}</tr></thead><tbody>${list.map((e) => html`<tr key=${e.key} class=${e.kind}>${cells(e).map((c) => html`<td>${c}</td>`)}${tool?.(e)}</tr>`)}</tbody></table>`;
  const body = (tool) => html`${scenes.length > 0 && html`<h3>Scenes</h3>${table(['Scene', 'Started', 'Ended', 'Length'], scenes, (e) => [e.label, time(e.at), time(ends(e)), clock(len.get(e.key))], tool)}`}
    ${(calls.length > 0 || breaks > 0) && html`<h3>${calls.length ? 'Calls' : 'Breaks'}</h3>${table(['Time', 'Show time', calls.length ? 'Call' : '', ''], log.filter((e) => e.kind !== 'scene'), (e) => [time(e.at), clock(e.at - r.startedAt), e.label, e.text], tool)}`}`;
  const file = () => csv([[s.title, 'Performance report'], ['Date', day(r.startedAt)], ...facts, ['Notes', r.notes], [], ['Clock time', 'Show time', 'Type', 'Call', 'Description', 'Scene length'], ...log.map((e) => [time(e.at), clock(e.at - r.startedAt), { cue: 'Cue', standby: 'Standby', scene: 'Scene', event: '' }[e.kind], e.label, e.text, len.has(e.key) ? clock(len.get(e.key)) : ''])]);
  const paper = () => print(html`<h1>${s.title}: performance report</h1><p>${[day(r.startedAt), s.theatre, s.director && `Directed by ${s.director}`].filter(Boolean).join('. ')}</p><table class="cue-sheet facts"><tbody>${facts.map(([k, v]) => html`<tr><td><b>${k}</b></td><td>${v}</td></tr>`)}</tbody></table><h3>Notes</h3><p class="paper-notes">${store.get(r.id)?.notes || 'None.'}</p><div class="paper-tables">${body()}</div>`, false);
  return html`<${Modal} wide title=${`Performance report, ${day(r.startedAt)}`} onClose=${onClose}><dl class="facts">${facts.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>
    <${Notes} value=${r.notes} disabled=${!store.canEdit} onSave=${(notes) => store.mutate([{ id: r.id, type: 'run', patch: { notes } }], { undo: false })} />
    <div class="report">${body(drop)}</div>
    <footer>${store.canEdit && html`<button class="danger-text" onClick=${async () => { if (await deleteRun(store, r)) onClose(); }}>Delete run</button>`}<button onClick=${() => download(`${s.title} report ${new Date(r.startedAt).toISOString().slice(0, 10)}.csv`, new Blob([file()], { type: 'text/csv' }))}>Download spreadsheet</button><button class="primary" onClick=${paper}>Print or save as PDF</button></footer><//>`;
}
