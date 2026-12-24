import { html, useState, useRef, useEffect, useMemo, useStore, useKeys, ask, download } from './ui.js';
import { getClientId } from './store.js';
import { Stage, useFileUrl } from './stage.js';
import { Page, useDoc, usePageWidth, deptMap } from './script.js';
import { cueColor, margins, pageTotal } from './overlay.js';
import { uid, byPlace, byOrder, buildSteps, nextStep, cueLabel, clock, csv } from './logic.js';

const entries = (run) => Object.keys(run).filter((k) => k.startsWith('t:') && run[k]).map((k) => ({ key: k, at: Number(k.slice(2)), ...run[k] })).sort((a, b) => a.at - b.at);
const stepLabel = (s, depts) => s.cues.map((c, i) => (i && c.kind === 'standby' ? cueLabel(c, depts).replace('Stby ', '') : cueLabel(c, depts))).join(', ');
const time = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });

export function Call({ store, user }) {
  useStore(store);
  const [, tick] = useState(0), [showChart, setShowChart] = useState(true), [report, setReport] = useState(null), [dim, setDim] = useState(true);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 500); return () => clearInterval(t); }, []);
  const depts = deptMap(store), { doc, script, error } = useDoc(store), cues = store.list('cue').slice().sort(byPlace), steps = buildSteps(cues);
  const runs = store.list('run').slice().sort((a, b) => b.startedAt - a.startedAt), run = runs.find((r) => !r.endedAt);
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

  const start = () => { const now = Date.now(); store.mutate([{ id: uid(), type: 'run', patch: { startedAt: now, by: user.name, device: getClientId(), at: null, ['t:' + now]: { kind: 'event', label: 'Show started' } } }], { undo: false }); };
  const place = (c) => ({ id: c.id, page: c.page, y: c.y });
  function advance() {
    if (!mine || !step || run.breakAt) return;
    const now = Math.max(Date.now(), (log.at(-1)?.at || 0) + 1);
    save({ at: place(step.cues.at(-1)), ['t:' + now]: { kind: step.kind, label: stepLabel(step, depts), text: step.cues.map((c) => c.text).filter(Boolean).join(' / ') } });
  }
  function back() {
    if (!mine || !pos || run.breakAt) return;
    const lastCall = log.filter((e) => e.kind !== 'event').at(-1), before = steps[pos - 2];
    save({ at: before ? place(before.cues.at(-1)) : null, ...(lastCall?.label === stepLabel(steps[pos - 1], depts) ? { [lastCall.key]: null } : {}) });
  }
  const jumpTo = (i) => save({ at: i ? place(steps[i - 1].cues.at(-1)) : null });
  function toggleBreak() {
    const now = Date.now();
    if (run.breakAt) save({ breakAt: null, actAt: now, ['t:' + now]: { kind: 'event', label: `Resumed after ${clock(now - run.breakAt)}` } });
    else save({ breakAt: now, ['t:' + now]: { kind: 'event', label: `Break started (${clock(now - (run.actAt || run.startedAt))} since the last start)` } });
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

  const scroller = useRef(), width = usePageWidth(scroller, pageTotal(margins(store.show)), 1, [!!doc, !!run]);
  const activeIds = useMemo(() => new Set(step?.cues.map((c) => c.id)), [step?.cues.map((c) => c.id).join()]);
  const doneIds = new Set(steps.slice(0, pos).flatMap((s) => s.cues.map((c) => c.id)));
  const target = step?.cues[0];
  useEffect(() => {
    const el = target && width && scroller.current?.querySelector(`[data-page="${target.page}"]`);
    if (el) scroller.current.scrollTo({ top: el.offsetTop + target.y * el.offsetHeight - scroller.current.clientHeight * 0.4, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [target?.id, target?.y, target?.page, width]);
  const nowRef = useRef(); useEffect(() => { const l = nowRef.current, now = l?.children[Math.min(pos, steps.length - 1)]; if (now) l.scrollTop = now.offsetTop; }, [pos, run?.id]);
  const chartCue = cues.filter((c) => c.chartId && store.get(c.chartId) && (!target || byPlace(c, target) < 0)).at(-1), chart = chartCue && store.get(chartCue.chartId);
  const planUrl = useFileUrl(store.id, store.show.planFile);

  if (!run) {
    const r = report && store.get(report);
    return html`<div class="call-idle"><section><h2>${steps.length ? 'Ready to call' : 'No cues to call yet'}</h2>
      <p>${steps.length ? `${steps.length} calls in the show. Space bar takes the next one, and Backspace steps back.` : 'Place cues on the script first. They show up here in order.'}</p>
      ${store.canEdit ? html`<button class="primary big" disabled=${!steps.length} onClick=${start}>Start the show clock</button>` : html`<p class="hint">When someone starts calling, you can follow along here.</p>`}</section>
      ${runs.length > 0 && html`<section><h3>Past runs</h3><ul class="runs">${runs.map((x) => html`<li key=${x.id}><button aria-expanded=${report === x.id} onClick=${() => setReport(report === x.id ? null : x.id)}><b>${new Date(x.startedAt).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}, ${new Date(x.startedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</b><span>Called by ${x.by}</span><em>${clock(x.endedAt - x.startedAt)}</em></button></li>`)}</ul></section>`}
      ${r && r.endedAt && html`<section class="report"><div class="side-head"><h3>Run report</h3><button onClick=${() => download(`${store.show.title} run ${new Date(r.startedAt).toISOString().slice(0, 10)}.csv`, new Blob([csv([['Clock time', 'Show time', 'Call', 'Description'], ...entries(r).map((e) => [time(e.at), clock(e.at - r.startedAt), e.label, e.text])])], { type: 'text/csv' }))}>Download spreadsheet</button></div>
        <table><thead><tr><th>Clock</th><th>Show time</th><th>Call</th><th></th></tr></thead><tbody>${entries(r).map((e) => html`<tr class=${e.kind}><td>${time(e.at)}</td><td>${clock(e.at - r.startedAt)}</td><td>${e.label}</td><td>${e.text}</td></tr>`)}</tbody></table></section>`}</div>`;
  }
  const now = Date.now(), last = steps[pos - 1];
  return html`<div class=${'call' + (dim ? ' dim' : '')}>
    <section class="call-script">${doc ? html`<div class="pages" ref=${scroller}>${width > 0 && doc.ratios.map((_, i) => html`<${Page} key=${script.fileId + i} doc=${doc} n=${i + 1} width=${width} mg=${margins(store.show)} depts=${depts} cues=${cues.filter((c) => c.page === i + 1)} marks=${store.list('mark').filter((m) => m.page === i + 1)} activeIds=${activeIds} doneIds=${doneIds} />`)}</div>`
    : html`<div class="empty"><p>${error || (script ? 'Opening the script…' : 'No script in this show. Call from the list.')}</p></div>`}</section>
    <aside class="caller">
      <div class="clocks"><div><span>Show</span><b>${clock(now - run.startedAt)}</b></div><div><span>${run.breakAt ? 'Break' : run.actAt ? 'This act' : 'Act'}</span><b class=${run.breakAt ? 'brk' : ''}>${clock(now - (run.breakAt || run.actAt || run.startedAt))}</b></div><div><span>Time</span><b>${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</b></div></div>
      ${!mine && html`<div class="follow"><span>Following ${run.by}</span>${store.canEdit && html`<button onClick=${takeOver}>Take over</button>`}</div>`}
      <div class="last">${last ? html`Last: ${stepLabel(last, depts)}` : 'Nothing called yet'}</div>
      <div class=${'next ' + (step?.kind || 'over')} aria-live="polite">${step ? html`<div class="what">${stepLabel(step, depts)}</div><div class="desc">${step.cues.map((c) => c.text).filter(Boolean).join(' / ')}</div>` : html`<div class="what">End of cues</div>`}</div>
      ${mine && html`<div class="go-row"><button class="undo" disabled=${!pos || !!run.breakAt} onClick=${back}>Back</button><button class=${'go ' + (step?.kind || '')} disabled=${!step || !!run.breakAt} onClick=${advance}>${run.breakAt ? 'On break' : step?.kind === 'standby' ? 'STANDBY' : 'GO'}</button></div>`}
      <ol class="upcoming" ref=${nowRef}>${steps.map((s, i) => html`<li key=${s.cues[0].id} class=${`${s.kind}${i === pos ? ' now' : ''}${i < pos ? ' past' : ''}`}><button disabled=${!mine} title="Make this the next call" onClick=${() => jumpTo(i)} style=${{ '--c': cueColor(s.cues[0], depts) }}><i style=${{ background: 'var(--c)' }}></i><b>${stepLabel(s, depts)}</b><span>${s.cues.map((c) => c.text).filter(Boolean).join(' / ')}</span></button></li>`)}</ol>
      ${chart && showChart && html`<div class="mini"><${Stage} store=${store} chart=${chart} planUrl=${planUrl} /><span>${store.list('chart').slice().sort(byOrder).findIndex((c) => c.id === chart.id) + 1}. ${chart.name}</span></div>`}
      <div class="call-foot">${mine && html`<button onClick=${toggleBreak}>${run.breakAt ? 'Resume show' : 'Start break'}</button>`}${chart && html`<button onClick=${() => setShowChart(!showChart)}>${showChart ? 'Hide chart' : 'Show chart'}</button>`}${doc && html`<button onClick=${() => setDim(!dim)}>${dim ? 'White pages' : 'Dark pages'}</button>`}${mine && html`<button class="danger-text" onClick=${end}>End run</button>`}</div>
    </aside></div>`;
}
