import { html, useState, useRef, useEffect, useMemo, useStore, useKeys, ask, toast, Modal, Field, download } from './ui.js';
import { getClientId } from './store.js';
import { Stage, useFileUrl, planOf } from './stage.js';
import { Page, useDoc, usePageWidth, deptMap } from './script.js';
import { cueColor, margins, pageTotal } from './overlay.js';
import { run as print } from './print.js';
import { Scenes } from './scenes.js';
import { CompareRuns } from './compare.js';
import { QuickMessage } from './quick.js';
import { Together } from './together.js';
import { ControlPanel } from './panel.js';
import { BreakTime, NO_LENGTH } from './breaktime.js';
import { ListPeek } from './checklist.js';
import { PracticeSetup, PracticeResult, Recording } from './practice.js';
import { checkCues } from './checkcues.js';
import { uid, pageRef, pageRange, byOrder, between, buildSteps, scriptOrder, sceneLengths, deleteCueOps, nextStep, cueLabel, clock, csv, runEntries, pausedFor, mmss, currentDay, isPlace, numLook, chartName } from './logic.js';

const entries = runEntries;
const stepLabel = (s, depts) => s.cues.map((c, i) => (i && c.kind === 'standby' ? cueLabel(c, depts).replace('Stby ', '') : cueLabel(c, depts))).join(', ');
const day = (t) => `${new Date(t).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}, ${new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
const time = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });

const pref = (k, d) => { try { return localStorage.getItem('pc-' + k) ?? d; } catch { return d; } }, setPref = (k, v) => { try { localStorage.setItem('pc-' + k, v); } catch { /* only a preference */ } };
/** Notes for the report are typed on a computer. A phone only reads them. */
const PHONE = matchMedia('(max-width:760px),(max-height:480px)');
function usePhone() { const [on, set] = useState(PHONE.matches); useEffect(() => { const f = () => set(PHONE.matches); PHONE.addEventListener('change', f); return () => PHONE.removeEventListener('change', f); }, []); return on; }
export function Call({ store, user, team }) {
  useStore(store); const phone = usePhone();
  const [, tick] = useState(0), [showChart, setShowChart] = useState(() => !matchMedia('(max-width:760px)').matches), [report, setReport] = useState(null), [dim, setDim] = useState(true);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 500); return () => clearInterval(t); }, []);
  const depts = deptMap(store), cues = scriptOrder(store.list('cue')), scenes = store.list('scene').slice().sort(byOrder), steps = buildSteps(cues, scenes), acts = scenes.filter((s) => !s.break), written = store.as('script'), lists = store.as('todo');
  const runs = store.list('run').slice().sort((a, b) => b.startedAt - a.startedAt), live = runs.find((r) => !r.endedAt);
  // Practice keeps its run here and nowhere else. With a recording, its clock is the recording's.
  const [prac, setPrac] = useState(null), [prun, setPrun] = useState(null), [choosing, setChoosing] = useState(false), media = useRef();
  const run = prac ? (prun && !prun.endedAt ? prun : undefined) : live, T = () => (prun?.base && media.current ? Math.round(prun.base + media.current.currentTime * 1000) : Date.now());
  const leavePractice = () => { const u = prac?.url; if (u?.startsWith('blob:')) setTimeout(() => URL.revokeObjectURL(u), 1000); setPrac(null); setPrun(null); setReady(false); };
  const startPractice = () => { const now = Date.now(), m = prac.url && media.current; m?.play().catch(() => {}); setPrun({ id: 'practice' + now, startedAt: now, from: m?.currentTime || 0, base: m ? now - m.currentTime * 1000 : 0, at: null, ['t:' + now]: { kind: 'event', label: 'Practice started' }, ...(acts.length ? { ['t:' + (now + 1)]: { kind: 'scene', id: 'preshow', label: 'Pre-show' } } : {}) }); };
  useEffect(() => { if (prun?.endedAt) media.current?.pause(); }, [prun?.endedAt]);
  /** The recording was wound back: take back the calls made after that point. */
  function rewound() {
    if (!run?.base) return;
    const t = T(), gone = log.filter((e) => e.kind !== 'event' && e.id !== 'preshow' && e.at > t + 200), early = t < run.startedAt;
    if (early) save({ startedAt: t, ...Object.fromEntries(log.filter((e) => e.kind === 'event' || e.id === 'preshow').flatMap(({ key, at, ...e }, i) => [[key, null], ['t:' + (t + i), e]])) });
    if (!gone.length) return;
    let i = steps.findIndex((s) => s.cues[0].id === gone[0].id); while (i > 0 && steps[i].kind === 'timer') i--; const ids = new Set(gone.map((e) => e.id));
    save({ at: i > 0 ? place(i - 1) : null, ...(run.actAt > t ? { actAt: null } : {}), ...Object.fromEntries([...gone, ...counts.filter((c) => ids.has(c.from))].map((e) => [e.key, null])) });
  }
  const [sideOn, setSideRaw] = useState(() => pref('call-side') !== '0'), setSide = (v) => { setSideRaw(v); setPref('call-side', v ? '1' : '0'); };
  const [showScript, setShowRaw] = useState(() => pref('cues-only') !== '1'), setShowScript = (v) => { setShowRaw(v); setPref('cues-only', v ? '0' : '1'); };
  const [turn, setTurnRaw] = useState(() => pref('scene-turn') !== '0'), setTurn = (v) => { setTurnRaw(v); setPref('scene-turn', v ? '1' : '0'); };
  const [detail, setDetail] = useState(null), [ready, setReady] = useState(false), [early, setEarly] = useState(''), { doc, script, error } = useDoc(store, showScript || (!run && !ready)), first = script?.firstPage || 1;
  // A countdown is a step of its own. It belongs to the run, so everyone following sees it.
  const [comparing, setComparing] = useState(false);
  // Once a show is running, wherever it was started, this screen's own START page is over. Otherwise it would come back when the show ends.
  useEffect(() => { if (live && !prac) setReady(false); }, [live?.id]);
  const counts = Object.entries(run || {}).filter(([k, v]) => k.startsWith('c:') && v).map(([key, v]) => ({ key, ...v }));
  const mine = prac ? !!run : run && run.device === getClientId() && store.canEdit;
  const pos = run ? nextStep(steps, run.at) : 0, step = steps[pos], log = run ? entries(run) : [];
  const cnt = step?.kind === 'timer' && counts.find((c) => c.from === step.cues[0].id), left = cnt ? Math.max(0, cnt.ends - (run.breakAt || T())) : 0;
  const save = (patch) => prac ? setPrun((r) => ({ ...r, ...patch })) : store.mutate([{ id: run.id, type: 'run', patch }], { undo: false });

  // Keep the screen awake while a show is running.
  useEffect(() => {
    if (!run) return;
    let lock, live = true;
    const get = () => { if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').then((l) => (live ? (lock = l) : l.release())).catch(() => {}); };
    get(); document.addEventListener('visibilitychange', get);
    return () => { live = false; lock?.release(); document.removeEventListener('visibilitychange', get); };
  }, [run?.id]);

  // Opening the calling screen starts nothing. This does. It starts the pre-show: the first scene begins with its own press.
  const start = () => { const now = Date.now(); setReady(false); setEarly(''); store.mutate([{ id: uid(), type: 'run', patch: { startedAt: now, day: currentDay(store.list('day'))?.id || null, notes: early, by: user.name, device: getClientId(), at: null, ['t:' + now]: { kind: 'event', label: 'Show started' }, ...(acts.length ? { ['t:' + (now + 1)]: { kind: 'scene', id: 'preshow', label: 'Pre-show' } } : {}) } }], { undo: false }); };
  const place = (i) => { const c = steps[i].cues.at(-1); return { id: c.id, kind: c.kind, page: c.page, y: c.y, i }; };
  const ending = (at) => ({ endedAt: at, ['t:' + at]: { kind: 'event', event: 'end', label: 'Show ended' } });
  const [autoEnded, setAutoEnded] = useState(null); useEffect(() => { if (autoEnded) setReport(autoEnded); }, [autoEnded]);
  /** The last call was made by mistake, or the show went on: pick the run up where it was. */
  function keepGoing(id) { const r = store.get(id); store.mutate([{ id, type: 'run', patch: { endedAt: null, ...Object.fromEntries(entries(r).filter((e) => e.event === 'end').map((e) => [e.key, null])) } }], { undo: false }); setReport(null); setAutoEnded(null); setReady(false); }
  const noCounts = () => Object.fromEntries(counts.map((c) => [c.key, null]));
  const begin = (i, now) => { const c = steps[i].cues[0]; return { ['c:' + uid()]: { label: c.number || 'Wait', from: c.id, ends: now + (c.secs || 0) * 1000 }, ['t:' + now]: { kind: 'timer', id: c.id, label: stepLabel(steps[i], depts), text: c.text || '' } }; };
  /** What follows a step: the end of the show, a countdown that starts by itself, or a call that waits for its press. */
  const after = (i, now) => (i >= steps.length ? ending(now) : steps[i].kind === 'timer' && (steps[i].linked || steps[i].cues[0].auto !== false) ? begin(i, now) : {});
  function advance() {
    if (!mine || !step || run.breakAt) return;
    const now = Math.max(T(), (log.at(-1)?.at || 0) + 1), end = pos === steps.length - 1;
    if (step.kind === 'timer' && !cnt) return save(begin(pos, now));
    if (step.kind === 'break') { // intermission: the break starts here, and what follows waits for Resume. Practice goes straight on.
      if (prac) return save({ at: place(pos), ...after(pos + 1, now) });
      return save({ ...noCounts(), ...NO_LENGTH, at: place(pos), breakAt: now, ['t:' + now]: { kind: 'event', event: 'break', id: step.cues[0].id, label: `${step.cues[0].name} started (${clock(now - (run.actAt || run.startedAt))} since the last start)` } });
    }
    if (end && !prac) setAutoEnded(run.id);
    if (step.kind === 'timer') return save({ ...noCounts(), at: place(pos), ...after(pos + 1, now) }); // run out, or skipped
    save({ ...(step.kind === 'scene' && !sceneNow ? { actAt: now } : {}), at: place(pos), ['t:' + now]: { kind: step.kind, id: step.cues[0].id, label: stepLabel(step, depts), text: step.cues.map((c) => c.text).filter(Boolean).join(' / ') }, ...after(pos + 1, now + 1) });
  }
  const timeUp = mine && cnt && !run.breakAt && left <= 0; useEffect(() => { if (timeUp) advance(); }, [timeUp && cnt.key]);
  /** Take back the last call. A countdown in between goes with it. */
  function back() {
    if (!mine || !pos || run.breakAt) return;
    let to = pos - 1; while (to > 0 && steps[to].kind === 'timer') to--;
    const calls = log.filter((e) => e.kind !== 'event'), gone = [];
    for (let i = cnt ? pos : pos - 1; i >= to; i--) if (calls.at(-1)?.id === steps[i].cues[0].id) gone.push(calls.pop());
    save({ ...noCounts(), ...(gone.some((e) => e.at === run.actAt) ? { actAt: null } : {}), at: to ? place(to - 1) : null, ...Object.fromEntries(gone.map((e) => [e.key, null])) });
  }
  const jumpTo = (i) => save({ ...noCounts(), at: i ? place(i - 1) : null });
  function toggleBreak() {
    const now = Math.max(Date.now(), (log.at(-1)?.at || 0) + 1);
    if (!run.breakAt && step?.kind === 'break') return advance(); // the next call is intermission, so this is it
    const back = run.breakAt && steps[pos - 1]?.kind === 'break' && log.findLast((e) => e.event === 'break')?.id === steps[pos - 1].cues[0].id;
    if (back && pos >= steps.length) setAutoEnded(run.id);
    if (run.breakAt) save({ ...NO_LENGTH, breakAt: null, actAt: now, ...Object.fromEntries(counts.map(({ key, ...c }) => [key, { ...c, ends: c.ends + now - run.breakAt }])), ['t:' + now]: { kind: 'event', event: 'resume', label: `${back ? `${steps[pos - 1].cues[0].name} ended` : 'Resumed'} after ${clock(now - run.breakAt)}` }, ...(back ? after(pos, now + 1) : {}) });
    else save({ ...NO_LENGTH, breakAt: now, ['t:' + now]: { kind: 'event', event: 'break', label: `${breaks ? 'Break' : 'Intermission'} started (${clock(now - (run.actAt || run.startedAt))} since the last start)` } });
  }
  async function end() {
    if (prac) return save(ending(Math.max(T(), (log.at(-1)?.at || 0) + 1)));
    if (!await ask({ title: 'End this run?', body: 'The timers stop and the running times are saved to the report.', action: 'End run' })) return;
    save(ending(Date.now())); setReport(run.id);
  }
  async function takeOver() { if (await ask({ title: 'Take over calling?', body: `${run.by} is calling this run. Their screen will switch to following yours once both are online.`, action: 'Take over' })) save({ device: getClientId(), by: user.name }); }
  useKeys((e) => {
    if (!mine || e.ctrlKey || e.metaKey) return;
    // Blur first: a focused button (Back, Start break) must never also fire on the space bar.
    if (e.key === ' ') { e.preventDefault(); document.activeElement?.blur?.(); if (!e.repeat) advance(); }
    if (e.key === 'Enter' && e.target.tagName === 'BUTTON') e.preventDefault();
    if (e.key === 'Backspace' || e.key === 'ArrowLeft') { e.preventDefault(); if (!e.repeat) back(); }
  });

  const noSide = !sideOn && !phone && showScript && !!doc && !prac; // the script alone, on a screen with room for it
  const scroller = useRef(), width = usePageWidth(scroller, pageTotal(margins(store.show)), 1, [!!doc, !!run || ready, noSide]);
  const activeIds = useMemo(() => new Set((step?.cues || []).map((c) => c.id)), [step?.cues.map((c) => c.id).join()]);
  const doneIds = new Set(steps.slice(0, pos).flatMap((s) => s.cues.map((c) => c.id)));
  // Show the next cue on the script. When a scene is next, stay with what is running until it starts.
  const sceneStep = run && steps.slice(0, pos).findLast((s) => s.kind === 'scene'), sceneNow = sceneStep?.cues[0], preshow = run && !sceneNow && log.findLast((e) => e.kind === 'scene')?.id === 'preshow', done = run && steps[pos - 1]?.cues[0];
  const opened = done?.kind === 'scene', settled = useRef(false);
  // As a scene starts, turn to its page, or leave the script alone until the next call. Someone's choice, on this device.
  // On intermission, wait at its end marker, or at the end of the act if it has none. The next cue can be pages away.
  const breaks = scenes.some((s) => s.break), endOf = (s) => s?.page && s.endY != null && { id: s.id + ' end', page: s.endPage || s.page, y: s.endY }, rest = done?.kind === 'break' && (run.breakAt || !step || isPlace(step)) && scenes.find((s) => s.id === done.id), actEnd = endOf(sceneNow && scenes.find((s) => s.id === sceneNow.id));
  const pause = rest ? endOf(rest) || actEnd || (rest.page ? { id: rest.id, page: rest.page, y: rest.y || 0 } : null) : run?.breakAt && !breaks && actEnd;
  const see = opened && turn && done.goto ? done : step && !isPlace(step) ? step.cues[0] : done, target = rest || pause ? pause : opened && !turn && settled.current ? null : !see ? { id: 'first', page: first, y: 0, top: true } : !isPlace(see) ? see : see.goto && { id: see.id, page: see.goto, y: see.y, top: true };
  useEffect(() => {
    const el = target && width && scroller.current?.querySelector(`[data-page="${target.page}"]`);
    if (el) settled.current = true;
    if (el) scroller.current.scrollTo({ top: el.offsetTop + target.y * el.offsetHeight - (target.top ? (target.y ? 40 : 12) : scroller.current.clientHeight * 0.4), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [target?.id, target?.y, target?.page, width, showScript]);
  const nowRef = useRef(); useEffect(() => { const l = nowRef.current, now = l?.children[Math.min(pos, steps.length - 1)]; if (now) l.scrollTop = now.offsetTop; }, [pos, run?.id]);
  const nextCue = steps.slice(pos).find((s) => !isPlace(s))?.cues[0], upTo = nextCue ? cues.indexOf(nextCue) : cues.length;
  const chartCue = cues.slice(0, upTo).findLast((c) => c.chartId && store.get(c.chartId)), named = sceneNow && store.list('chart').slice().sort(byOrder).find((c) => c.scene && (c.scene === sceneNow.name || sceneNow.name.startsWith(c.scene + ' ')));
  const chart = prac?.url ? null : named && (!chartCue || chartCue.page < sceneNow.goto) ? named : chartCue && store.get(chartCue.chartId);
  const planUrl = useFileUrl(store.id, planOf(store.show, chart)?.file);

  const turnBox = script && html`<label class="check"><input type="checkbox" checked=${turn} onChange=${(e) => { setTurn(e.target.checked); e.target.blur(); }} />Turn to a scene's page when it starts</label>`;
  const stopped = prac && prun?.endedAt && prun;
  const details = detail && steps.find((x) => x.cues.some((c) => c.id === detail)), popups = html`
    ${choosing && html`<${PracticeSetup} store=${store} onClose=${() => setChoosing(false)} onPick=${(p) => { setChoosing(false); setPrun(null); setPrac(p); setReady(true); scrollTo(0, 0); }} />`}
    ${stopped && html`<${PracticeResult} store=${store} rec=${prac} run=${stopped} steps=${steps} label=${(s) => stepLabel(s, depts)} onClose=${() => { if (media.current) media.current.currentTime = stopped.from; setPrun(null); }} />`}
    ${details && html`<${StepDetails} ...${{ store: written, step: details, depts, cues, scenes, hasScript: !!script, first }} onNext=${mine && steps[pos] !== details ? () => { jumpTo(steps.indexOf(details)); setDetail(null); } : null} onClose=${() => setDetail(null)} />`}
    ${comparing && html`<${CompareRuns} runs=${runs.filter((r) => r.endedAt)} title=${store.show.title} onOpen=${(id) => { setComparing(false); setReport(id); }} onClose=${() => setComparing(false)} />`}
    ${report && store.get(report) && html`<${RunDetails} key=${report} store=${store} run=${store.get(report)} onResume=${report === autoEnded && !run && store.canEdit && (() => keepGoing(report))} onClose=${() => { setReport(null); setAutoEnded(null); }} />`}`;

  if (!run && !(ready && (store.canEdit || prac))) {
    const preEnd = acts.length ? steps.findIndex((s) => s.kind === 'scene') : steps.filter((s) => s.cues[0].pre).length;
    const problems = checkCues(cues, depts).filter((x) => !x.ignored).length;
    return html`<div class="call-idle"><section><h2>Call the show</h2>
      <p>${steps.length ? `${steps.length} calls, with cues and scenes together in script order. Nothing starts until you press START on the next screen.` : 'Place cues on the script, or add scenes below. You can call with either or both.'}</p>
      ${store.canEdit ? html`<div class="row starts"><button class="primary big" disabled=${!steps.length} onClick=${() => { setShowScript(true); setReady(true); scrollTo(0, 0); }}>Start show</button><button class="big" disabled=${!steps.length} onClick=${() => { setShowScript(false); setReady(true); scrollTo(0, 0); }}>Start with cues only</button></div><p class="hint">Cues only leaves out the script, which suits a phone. The timers and the report work the same.</p>${turnBox}` : html`<p class="hint">When someone starts calling, you can follow along here.</p>`}${steps.length > 0 && html`<p class="practice-row"><button onClick=${() => setChoosing(true)}>Practice calling</button></p>`}<${Together} store=${store} user=${user} />${store.canEdit && html`<p class="practice-row row"><${QuickMessage} store=${store} /><${ControlPanel} store=${store} run=${runs[0]} /></p>`}<${ListPeek} store=${lists} user=${user} team=${team} when="pre" /></section>
      ${problems > 0 && store.sees('script') && html`<p class="to-check">${problems} ${problems === 1 ? 'thing' : 'things'} to check in the cues. <a href=${`#/show/${store.id}/script`} onClick=${() => { try { sessionStorage.setItem('pc-side', 'check'); } catch { /* opens on the cue list */ } }}>Look at ${problems === 1 ? 'it' : 'them'}</a></p>`}
      <${PreShow} ...${{ store: written, steps, depts, cues, first, end: preEnd, hasScenes: acts.length > 0 }} onOpen=${setDetail} />
      ${steps.length > preEnd && html`<section><h3>Calls</h3>${written.canEdit && html`<p class="hint">To call cues together, hold Shift and click them on the Script page. The arrows set where a scene begins.</p>`}<${StepList} from=${preEnd} steps=${steps} depts=${depts} first=${first} store=${written.canEdit && written} onOpen=${setDetail} /></section>`}
      <${Scenes} store=${written} scenes=${scenes} script=${script} count=${doc?.count} />
      ${runs.length > 0 && html`<section><div class="runs-head"><h3>Past runs</h3>${runs.length > 1 && html`<button onClick=${() => setComparing(true)}>Compare runs</button>`}</div><ul class="runs">${runs.map((x) => html`<li key=${x.id}><button onClick=${() => setReport(x.id)}><b>${day(x.startedAt)}</b><span>Called by ${x.by}</span><em>${clock(x.endedAt - x.startedAt)}</em></button>${store.canEdit && html`<button class="ghost del" aria-label=${`Delete the run from ${day(x.startedAt)}`} onClick=${() => deleteRun(store, x)}>✕</button>`}</li>`)}</ul></section>`}${popups}</div>`;
  }
  const atBreak = run?.breakAt && steps[pos - 1]?.kind === 'break' && log.findLast((e) => e.event === 'break')?.id === steps[pos - 1].cues[0].id && steps[pos - 1].cues[0].name;
  const startBtn = !run && html`<button class="go show-start" disabled=${!steps.length} onClick=${prac ? startPractice : start}>START</button>`;
  // On a break the big button ends it. The space bar doesn't, so a stray press can't start the act.
  const goBtn = mine && (run.breakAt ? html`<button class="go end-break" onClick=${toggleBreak}>${atBreak || !breaks ? `End ${atBreak || 'Intermission'}` : 'Resume show'}</button>` : html`<button class=${`go ${step?.kind || ''}${step?.kind === 'break' ? ' end-break' : ''}${cnt ? ' running' : ''}`} disabled=${!step} onClick=${advance}>${step?.kind === 'standby' ? 'STANDBY' : step?.kind === 'scene' ? 'NEXT' : step?.kind === 'break' ? `Start ${stepLabel(step, depts)}` : step?.kind === 'timer' ? (cnt ? 'SKIP' : 'START') : 'GO'}</button>`);
  const breakTime = !prac && run?.breakAt && html`<${BreakTime} key=${run.breakAt} run=${run} name=${atBreak || (breaks ? null : 'Intermission')} edit=${store.canEdit} save=${save} />`;
  const together = !prac && html`<${Together} store=${store} user=${user} run=${run} mine=${mine} />`;
  const now = T(), last = run && steps[pos - 1], changed = new Map(log.filter((e) => e.kind === 'scene').map((e) => [e.id, e.at]));
  return html`<div class=${'call' + (dim ? ' dim' : '') + (showScript ? '' : ' no-script') + (noSide ? ' no-side' : '')}>
    <section class="call-script">${doc ? html`<div class="pages" ref=${scroller}>${width > 0 && doc.ratios.map((_, i) => html`<${Page} key=${script.fileId + i} doc=${doc} n=${i + 1} width=${width} mg=${margins(store.show)} depts=${depts} cues=${cues.filter((c) => c.page === i + 1)} marks=${store.list('mark').filter((m) => m.page === i + 1)} activeIds=${activeIds} doneIds=${doneIds} look=${numLook(store.show)} />`)}</div>`
    : html`<div class="empty"><p>${error || (script ? 'Opening the script…' : 'No script in this show. Call from the list.')}</p></div>`}</section>
    <aside class="caller">
      <div class="clocks"><div><span>Show</span><b>${clock(run ? now - run.startedAt : 0)}</b></div><div><span>${!run ? 'Act' : run.breakAt ? 'Break' : preshow ? 'Pre-show' : run.actAt ? 'This act' : 'Act'}</span><b class=${run?.breakAt ? 'brk' : ''}>${clock(run ? now - (run.breakAt || run.actAt || run.startedAt) : 0)}</b></div><div><span>Time</span><b>${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</b></div></div>
      ${together}${breakTime}
      ${prac && html`<div class="follow"><span>${live ? 'Practice. A show is being called now.' : 'Practice. No report is made.'}</span>${live && html`<button onClick=${leavePractice}>Go to it</button>`}</div>${prac.url && html`<${Recording} rec=${prac} innerRef=${media} onSeeked=${rewound} onFail=${leavePractice} />`}`}
      ${!prac && (!run || run.breakAt) && html`<${ListPeek} key=${run ? 'mid' : 'pre'} store=${lists} user=${user} team=${team} dayId=${run?.day} when=${run ? 'mid' : 'pre'} />`}
      ${run && !mine && html`<div class="follow"><span>Following ${run.by}</span>${script && html`<button onClick=${() => setShowScript(!showScript)}>${showScript ? 'Cues only' : 'Show script'}</button>`}${store.canEdit && html`<button onClick=${takeOver}>Take over</button>`}</div>`}
      ${sceneNow && html`<div class="last scene-now">Scene: ${sceneNow.name}${sceneNow.goto ? ` (${pageRange(sceneNow.goto, sceneNow.to, first)})` : ''}, since ${time(changed.get(sceneNow.id) || run.startedAt)}, ${clock(sceneLengths(log, now).get(log.findLast((e) => e.kind === 'scene')?.key) || 0)}</div>`}
      ${preshow && html`<div class="last scene-now">Scene: Pre-show, since ${time(run.startedAt)}, ${clock(sceneLengths(log, now).get(log.findLast((e) => e.kind === 'scene').key) || 0)}</div>`}
      ${(!sceneNow || !last || last.kind !== 'scene') && html`<div class="last">${!run ? 'Nothing is running yet' : last ? `Last: ${stepLabel(last, depts)}` : 'Nothing called yet'}</div>`}
      <div class=${'next ' + (step?.kind || 'over')} aria-live="polite">${step ? html`<div class="what">${stepLabel(step, depts)}</div><div class="desc">${step.kind === 'break' ? 'Starts intermission and its timer. The same button ends it.' : step.kind === 'scene' ? pageRange(step.cues[0].goto, step.cues[0].to, first) : step.cues.map((c) => c.text).filter(Boolean).join(' / ')}</div>${cnt && html`<div class="left" role="timer">${mmss(Math.ceil(left / 1000))}</div>`}${steps[pos + 1] && (cnt || steps[pos + 1].kind === 'timer') ? html`<div class="then">Then ${stepLabel(steps[pos + 1], depts)}</div>` : ''}` : html`<div class="what">End of the show</div>`}</div>
      ${startBtn}
      ${mine && html`<div class="go-row"><button class="undo" disabled=${!pos || !!run.breakAt} onClick=${back}>Back</button>${goBtn}</div>`}
      <${StepList} class="upcoming" listRef=${nowRef} steps=${steps} depts=${depts} pos=${pos} times=${changed} first=${first} onOpen=${setDetail} />
      ${!phone && !prac && (!run || store.canEdit || run.notes) && html`<${Notes} key=${run?.id || 'early'} value=${run ? run.notes : early} disabled=${!store.canEdit} onSave=${(notes) => (run ? save({ notes }) : setEarly(notes))} />`}
      ${chart && showChart && html`<div class="mini"><${Stage} store=${store} chart=${chart} planUrl=${planUrl} /><span>${store.list('chart').slice().sort(byOrder).findIndex((c) => c.id === chart.id) + 1}. ${chartName(chart, first)}</span></div>`}
      <div class="call-foot">${!run && html`<button onClick=${prac ? leavePractice : () => setReady(false)}>${prac ? 'Leave practice' : 'Go back'}</button>`}${mine && !prac && !run.breakAt && step?.kind !== 'break' && html`<button onClick=${toggleBreak}>${breaks ? 'Start break' : 'Start intermission'}</button>`}${!phone && !prac && showScript && doc && html`<button onClick=${() => setSide(false)}>Hide sidebar</button>`}${chart && html`<button onClick=${() => setShowChart(!showChart)}>${showChart ? 'Hide chart' : 'Show chart'}</button>`}${showScript && doc && html`<button onClick=${() => setDim(!dim)}>${dim ? 'White pages' : 'Dark pages'}</button>`}${script && (!run || mine) && html`<button onClick=${() => setShowScript(!showScript)}>${showScript ? 'Cues only' : 'Show script'}</button>`}${!prac && html`<${QuickMessage} store=${store} /><${ControlPanel} store=${store} run=${runs[0]} />`}${mine && html`<button class="danger-text" onClick=${end}>${prac ? 'End practice' : 'End run'}</button>`}</div>${showScript && html`<div class="turn">${turnBox}</div>`}
    </aside>${noSide && breakTime && html`<div class="bar-break">${breakTime}</div>`}${noSide && html`<div class="call-bar"><button onClick=${() => setSide(true)}>Show sidebar</button><b class="clock">${clock(run ? now - (run.breakAt || run.actAt || run.startedAt) : 0)}</b><div class="up"><small>${!run ? 'First' : run.breakAt ? 'On break. Next' : 'Next'}</small><b>${step ? stepLabel(step, depts) : 'End of the show'}</b>${cnt && html`<em>${mmss(Math.ceil(left / 1000))}</em>`}</div>${together}${startBtn}${goBtn}</div>`}${popups}</div>`;
}

/** What is called after START and before the first scene. Announcements and house cues can be added here without being on the script. */
function PreShow({ store, steps, depts, cues, first, end, hasScenes, onOpen }) {
  const [what, setWhat] = useState('say'), [words, setWords] = useState(''), layers = [...depts.values()].sort(byOrder);
  function add(e) {
    e.preventDefault(); const number = words.trim(); if (!number) return;
    const [kind, dept] = what === 'say' ? ['cue', (layers.find((d) => !d.code) || layers[0])?.id] : what.split(':');
    store.mutate([{ id: uid(), type: 'cue', patch: { kind, dept, number, ...(what === 'say' ? { plain: true } : {}), pre: true, page: 0, x: 0.03, y: Math.max(0, ...cues.filter((c) => !c.page).map((c) => c.y || 0)) + 1, order: Date.now() } }]); setWords('');
  }
  if (!store.canEdit && end < 1) return null;
  return html`<section class="preshow"><h3>Pre-show</h3><p class="hint">${hasScenes ? 'Called after START, before the first scene.' : 'Called first, right after START.'}</p>
    ${end > 0 && html`<${StepList} to=${end} steps=${steps} depts=${depts} first=${first} store=${store.canEdit && store} onOpen=${onOpen} />`}
    ${store.canEdit && html`<form class="add pre-add" onSubmit=${add}><select aria-label="Kind of call" value=${what} onChange=${(e) => setWhat(e.target.value)}><option value="say">Announcement</option>${layers.filter((d) => d.code).map((d) => html`<option value=${'standby:' + d.id}>${d.code} standby</option><option value=${'cue:' + d.id}>${d.code} cue</option>`)}</select><input aria-label="Pre-show call" maxlength="80" placeholder=${what === 'say' ? 'Such as Welcome announcement' : 'Number, such as 1'} value=${words} onInput=${(e) => setWords(e.target.value)} /><button disabled=${!words.trim()}>Add</button></form>`}</section>`;
}

/** With `store`, an editor can also move scenes. `from` and `to` show part of the list. */
function StepList({ steps, depts, pos = -1, from = 0, to = Infinity, times, first, onOpen, listRef, store, ...p }) {
  const cueAfter = (i) => steps.slice(i).find((s) => !isPlace(s) && !s.linked)?.cues[0].id || 'end', shift = (s, before) => store.mutate([{ id: s.cues[0].id, type: 'scene', patch: { before } }]);
  const tools = (s, i) => {
    let u = i - 1; while (steps[u]?.linked) u--; const up = steps[u], down = steps[i + 1], name = stepLabel(s, depts);
    if (isPlace(s)) return html`<button class="ghost" aria-label=${`Start ${name} earlier`} disabled=${!up || isPlace(up) || up.cues[0].pre} onClick=${() => shift(s, up.cues[0].id)}>↑</button><button class="ghost" aria-label=${`Start ${name} later`} disabled=${!down || isPlace(down)} onClick=${() => shift(s, cueAfter(i + 2))}>↓</button>`;
    if (!s.cues[0].page) { const swap = (o) => store.mutate([{ id: s.cues[0].id, type: 'cue', patch: { y: o.cues[0].y } }, { id: o.cues[0].id, type: 'cue', patch: { y: s.cues[0].y } }]), can = (o) => o && !isPlace(o) && !o.cues[0].page; return html`<button class="ghost" aria-label=${`Move ${name} up`} disabled=${!can(up)} onClick=${() => swap(up)}>↑</button><button class="ghost" aria-label=${`Move ${name} down`} disabled=${!can(down)} onClick=${() => swap(down)}>↓</button>`; }
    return null;
  };
  return html`<ol class=${p.class || 'upcoming still'} ref=${listRef}>${steps.map((s, i) => i >= from && i < to && html`<li key=${s.cues[0].id} class=${`${s.kind}${i === pos ? ' now' : ''}${i < pos ? ' past' : ''}`}><button class="call-item" title="See details" onClick=${() => onOpen(s.cues[0].id)}><i style=${{ background: isPlace(s) ? 'var(--focus)' : cueColor(s.cues[0], depts) }}></i><b>${stepLabel(s, depts)}</b><span>${isPlace(s) ? pageRange(s.cues[0].goto, s.cues[0].to, first) : s.cues.map((c) => c.text).filter(Boolean).join(' / ')}</span>${times && i < pos && times.has(s.cues[0].id) && html`<em>${time(times.get(s.cues[0].id))}</em>`}</button>${store && tools(s, i)}</li>`)}</ol>`;
}

/** Saves as you type, a moment after each pause, so nothing is lost if the page closes mid-show. */
function Notes({ value, disabled, onSave }) {
  const [text, setText] = useState(null), t = useRef(), live = useRef(); live.current = { text, onSave };
  const flush = () => { clearTimeout(t.current); const { text: v, onSave: save } = live.current; if (v != null) save(v); };
  useEffect(() => flush, []);
  return html`<label class="field run-notes"><span>Notes for the performance report</span><textarea rows="2" disabled=${disabled} value=${text ?? value ?? ''} onInput=${(e) => { setText(e.target.value); clearTimeout(t.current); t.current = setTimeout(flush, 700); }} onBlur=${() => { flush(); live.current.text = null; setText(null); }} onKeyDown=${(e) => { if (e.key === 'Escape') { e.preventDefault(); e.target.blur(); } }}></textarea></label>`;
}

function StepDetails({ store, step, depts, cues, scenes, hasScript, first, onNext, onClose }) {
  const scene = isPlace(step), what = step.kind === 'break' ? 'intermission' : scene ? 'scene' : 'cue', line = (l, v) => v && html`<dt>${l}</dt><dd>${v}</dd>`;
  async function remove(c) {
    const name = cueLabel(c, depts);
    if (!await ask({ title: `Delete ${name}?`, body: scene ? 'It comes off the scene list for everyone. Past run reports keep it.' : 'It comes off the script and the call list for everyone.', action: 'Delete' })) return;
    if (step.cues.length < 2) onClose();
    store.mutate(scene ? [{ id: c.id, type: 'scene', deleted: true }] : deleteCueOps(cues, c.id)); toast(`${name} deleted. Undo brings it back.`);
  }
  return html`<${Modal} title=${stepLabel(step, depts)} onClose=${onClose}>${step.cues.map((c) => { const s = scene ? scenes.find((x) => x.id === c.id) : c, chart = !scene && c.chartId && store.get(c.chartId);
    return html`<section class="detail" key=${c.id}>${step.cues.length > 1 && html`<h3>${cueLabel(c, depts)}</h3>`}<dl>
      ${line('Type', { cue: 'Cue', standby: 'Standby', scene: 'Scene', break: 'Intermission', timer: 'Countdown' }[c.kind])}${!scene && line('Layer', depts.get(c.dept)?.name)}${hasScript && line('Page', s?.page && (scene ? pageRange(s.page, s.endPage, first) : pageRef(s.page, first)))}${!scene && line('Description', c.text)}${chart && line('Stage chart', chartName(chart, first))}</dl>
      ${store.canEdit && !scene && !c.page && html`<${Field} label=${c.plain ? 'Announcement' : 'Number'} maxlength="80" value=${c.number} onSave=${(v) => v.trim() && store.mutate([{ id: c.id, type: 'cue', patch: { number: v.trim() } }])} />`}
      ${store.canEdit && html`<div class="row"><button class="danger-text" onClick=${() => remove(c)}>Delete ${step.cues.length > 1 ? cueLabel(c, depts) : what}</button></div>`}</section>`; })}
    ${store.canEdit && !scene && scenes.some((s) => !s.break) && step.cues[0].page > 0 && html`<label class="check"><input type="checkbox" checked=${!!step.cues[0].pre} onChange=${(e) => { const pre = e.target.checked || null; store.mutate(step.cues.map((c) => ({ id: c.id, type: 'cue', patch: { pre } }))); }} />Pre-show: call it before the first scene</label>`}
    ${onNext && html`<footer><button class="primary" onClick=${onNext}>Make this the next call</button></footer>`}<//>`;
}

async function deleteRun(store, r) {
  if (!await ask({ title: 'Delete this run?', body: `The report from ${day(r.startedAt)} is removed for everyone.`, action: 'Delete run' })) return false;
  store.mutate([{ id: r.id, type: 'run', deleted: true }]); toast('Run deleted. Undo brings it back.'); return true;
}
function RunDetails({ store, run: r, onResume, onClose }) {
  const phone = usePhone();
  const log = entries(r), scenes = log.filter((e) => e.kind === 'scene'), calls = log.filter((e) => e.kind === 'cue' || e.kind === 'standby'), len = sceneLengths(log, r.endedAt), s = store.show;
  const ends = (e) => scenes[scenes.indexOf(e) + 1]?.at || r.endedAt, breaks = log.filter((e) => e.event === 'break').length;
  const pause = pausedFor(log, r.endedAt);
  const facts = [['Started', time(r.startedAt)], ['Ended', time(r.endedAt)], ['Total time', clock(r.endedAt - r.startedAt)], ...(breaks ? [['Breaks', `${breaks}, ${clock(pause)} in all`], ['Without breaks', clock(r.endedAt - r.startedAt - pause)]] : []), ['Called by', r.by]];
  const drop = (e) => store.canEdit && html`<td>${e.kind !== 'event' && html`<button class="ghost del" aria-label=${`Remove ${e.label} from this report`} onClick=${() => { store.mutate([{ id: r.id, type: 'run', patch: { [e.key]: null } }]); toast(`${e.label} removed from the report. Undo brings it back.`); }}>✕</button>`}</td>`;
  const table = (heads, list, cells, tool) => html`<table><thead><tr>${heads.map((h) => html`<th>${h}</th>`)}${tool && store.canEdit && html`<th></th>`}</tr></thead><tbody>${list.map((e) => html`<tr key=${e.key} class=${e.kind}>${cells(e).map((c) => html`<td>${c}</td>`)}${tool?.(e)}</tr>`)}</tbody></table>`;
  const body = (tool) => html`${scenes.length > 0 && html`<h3>Scenes</h3>${table(['Scene', 'Started', 'Ended', 'Length'], scenes, (e) => [e.label, time(e.at), time(ends(e)), clock(len.get(e.key))], tool)}`}
    ${(calls.length > 0 || breaks > 0) && html`<h3>${calls.length ? 'Calls' : 'Breaks'}</h3>${table(['Time', 'Show time', calls.length ? 'Call' : '', ''], log.filter((e) => e.kind !== 'scene'), (e) => [time(e.at), clock(e.at - r.startedAt), e.label, e.text], tool)}`}`;
  const file = () => csv([[s.title, 'Performance report'], ['Date', day(r.startedAt)], ...facts, ['Notes', r.notes], [], ['Clock time', 'Show time', 'Type', 'Call', 'Description', 'Scene length'], ...log.map((e) => [time(e.at), clock(e.at - r.startedAt), { cue: 'Cue', standby: 'Standby', scene: 'Scene', timer: 'Countdown', event: '' }[e.kind], e.label, e.text, len.has(e.key) ? clock(len.get(e.key)) : ''])]);
  const paper = () => print(html`<h1>${s.title}: performance report</h1><p>${[day(r.startedAt), s.theatre, s.director && `Directed by ${s.director}`].filter(Boolean).join('. ')}</p><table class="cue-sheet facts"><tbody>${facts.map(([k, v]) => html`<tr><td><b>${k}</b></td><td>${v}</td></tr>`)}</tbody></table><h3>Notes</h3><p class="paper-notes">${store.get(r.id)?.notes || 'None.'}</p><div class="paper-tables">${body()}</div>`, false);
  return html`<${Modal} wide title=${`Performance report, ${day(r.startedAt)}`} onClose=${onClose}>${onResume && html`<div class="auto-end" role="status"><span>That was the last call, so the run ended.</span><button onClick=${onResume}>Keep going</button></div>`}<dl class="facts">${facts.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>
    ${phone ? r.notes && html`<h3>Notes</h3><p class="bio">${r.notes}</p>` : html`<${Notes} value=${r.notes} disabled=${!store.canEdit} onSave=${(notes) => store.mutate([{ id: r.id, type: 'run', patch: { notes } }], { undo: false })} />`}
    <div class="report">${body(drop)}</div>
    <footer>${store.canEdit && html`<button class="danger-text" onClick=${async () => { if (await deleteRun(store, r)) onClose(); }}>Delete run</button>`}<button onClick=${() => download(`${s.title} report ${new Date(r.startedAt).toISOString().slice(0, 10)}.csv`, new Blob([file()], { type: 'text/csv' }))}>Download spreadsheet</button><button class="primary" onClick=${paper}>Print or save as PDF</button></footer><//>`;
}
