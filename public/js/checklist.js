// Checklists. Each day in the schedule has its own, and there is a usual list for performances and one for rehearsals to start new days from.
import { html, useState, useEffect, useStore, Modal, ask, toast } from './ui.js';
import { api } from './store.js';
import { dmWith } from './profile.js';
import { uid, byOrder, between, jobFor, jobDay, dateKey, dayName, sortDays, currentDay, todayDays, listTimes, partTimes, partOpen, mmss, clock } from './logic.js';

export const WHEN = { perf: { pre: 'Before the show', mid: 'Intermission', post: 'After the show' }, rehearsal: { pre: 'Before rehearsal', mid: 'Break', post: 'After rehearsal' } };
export const KIND = { perf: 'Performance', rehearsal: 'Rehearsal' };
/** The hours of a day's list, such as 6:30 PM to 11:00 PM. */
export const span = (d) => { const { start, end } = listTimes(d); return `${at(start)} to ${at(end)}`; };
const USUAL = { perf: 'Usual list for performances', rehearsal: 'Usual list for rehearsals' };
export const NO_LIST = 'There is no To-Do List today. If you believe this is wrong, please notify the Stage Manager.';
export const at = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), key = (w) => w.t + ':' + w.id, names = (who) => who.map((w) => w.name).join(', ');

/** The show's people, roles and Stage Manager. The last list seen is kept on this device, so jobs still find their people offline. */
export function useTeam(store, again) {
  const [team, setTeam] = useState(() => { try { return JSON.parse(localStorage.getItem('pc-team-' + store.id)) || { people: [], roles: [] }; } catch { return { people: [], roles: [] }; } });
  useEffect(() => { let live = true; api('GET', `/shows/${store.id}/members`).then((r) => {
    const t = { people: r.members.map(({ id, name, roles, todo }) => ({ id, name, roles, todo })), roles: (r.roles || []).map(({ id, name, can }) => ({ id, name, todo: can?.todo > 0 })), sm: r.sm };
    if (live) setTeam(t); try { localStorage.setItem('pc-team-' + store.id, JSON.stringify(t)); } catch { /* it only helps offline */ }
  }).catch(() => {}); return () => { live = false; }; }, [store.id, again]);
  return team;
}
const options = (team) => [...team.people.map((p) => ({ t: 'u', id: p.id, name: p.name, blind: p.todo === false })), ...team.roles.map((r) => ({ t: 'r', id: r.id, name: r.name, blind: r.todo === false }))];
export const jobsOf = (store, day, when) => store.list('task').filter((j) => jobDay(j) === day && (!when || j.when === when)).sort(byOrder);
/** Fresh copies of one list's jobs for another day, with no ticks or comments. */
export const copyJobs = (store, from, to) => { let base = jobsOf(store, to).at(-1)?.order || 0; return jobsOf(store, from).map(({ when, text, who }) => ({ id: uid(), type: 'task', patch: { day: to, when, text, who: who || [], done: null, order: ++base } })); };

export function Progress({ jobs, label }) {
  const n = jobs.filter((j) => j.done).length;
  return html`<div class="progress"><span>${n === jobs.length ? 'All done' : `${n} of ${jobs.length} done`}</span><div role="progressbar" aria-label=${label || 'Jobs done'} aria-valuemin="0" aria-valuemax=${jobs.length} aria-valuenow=${n}><i style=${{ width: `${jobs.length ? (n / jobs.length) * 100 : 0}%` }}></i></div></div>`;
}
/** People and roles to tick, folded behind their names. */
export function WhoPicker({ team, who, onChange, label = 'Who does it', none = 'Anyone' }) {
  const known = options(team), list = [...known, ...who.filter((w) => !known.some((x) => key(x) === key(w)))], has = (w) => who.some((x) => key(x) === key(w));
  return html`<details class="who-pick" onKeyDown=${(e) => { if (e.key === 'Escape' && e.currentTarget.open) { e.preventDefault(); e.stopPropagation(); e.currentTarget.open = false; } }} onFocusOut=${(e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false; }}><summary aria-label=${label}>${who.length ? names(who) : none}</summary><div>${list.map((w) => html`<label class="check" key=${key(w)}><input type="checkbox" checked=${has(w)} onChange=${() => onChange(has(w) ? who.filter((x) => key(x) !== key(w)) : [...who, { t: w.t, id: w.id, name: w.name }])} /><span>${w.name}${w.t === 'r' ? ' (role)' : ''}${w.blind && html`<small>Can't see To-Do</small>`}</span></label>`)}${!list.length && html`<p class="hint">Connect to see the team.</p>`}</div></details>`;
}

/** The owner can choose that jobs are only ticked while they are happening. This says when a part of the list is not. */
function shutNow(store, day, when) {
  if (!store.show.strict || partOpen(day, when)) return '';
  const { opens, closes } = partTimes(day, when); if (closes < Date.now()) return `This list closed at ${at(closes)}.`;
  if (when === 'pre') return `Opens at ${at(opens)}.`; const show = day.kind !== 'rehearsal';
  return when === 'mid' ? `Opens when ${show ? 'intermission' : 'the break'} starts.` : `Opens when ${show ? 'the show' : 'rehearsal'} ends.`;
}
export function Job({ store, user, job, day, team, onEdit, plain }) {
  const [saying, setSaying] = useState(false), [words, setWords] = useState(''), who = job.who || [], done = job.done;
  const may = store.canEdit || !who.length || jobFor(job, user.id, team.people), change = (patch) => store.mutate([{ id: job.id, type: 'task', patch }], { undo: false, tick: true });
  const shut = !plain && !done && !!shutNow(store, day, job.when), notes = Object.entries(job).filter(([k, v]) => k.startsWith('n:') && v).map(([k, v]) => ({ k, ...v })).sort((a, b) => a.at - b.at);
  const comment = (e) => { e.preventDefault(); const text = words.trim(); if (!text) return; change({ ['n:' + uid()]: { at: Date.now(), text, by: user.name, byId: user.id } }); setWords(''); setSaying(false); };
  async function tell() {
    const mine = notes.filter((n) => n.byId === user.id).map((n) => n.text), where = `${WHEN[day.kind][job.when]}, ${dayName(day.date)}`;
    try { await api('POST', '/chat/messages', { id: `told${done.at}${job.id}`.slice(0, 40), channel: 'dm:' + [user.id, team.sm].sort().join(':'), body: `${store.show.title}: “${job.text}” is done. (${where})${mine.length ? `\nComment: ${mine.join(' / ')}` : ''}` }); change({ done: { ...done, told: true } }); toast('The Stage Manager has been told.'); } catch (e) { toast(e.status === 0 ? 'Connect to message the Stage Manager.' : e.message); }
  }
  const mineDone = !plain && done?.byId === user.id && team.sm && team.sm !== user.id;
  return html`<li class=${done ? 'done' : ''}><div class="job"><label>${!plain && html`<input type="checkbox" checked=${!!done} disabled=${!may || shut} onChange=${(e) => { change({ done: e.target.checked ? { at: Date.now(), by: user.name, byId: user.id } : null }); e.target.blur(); }} />`}<span><b>${job.text}</b><small>${who.length ? names(who) : 'Anyone'}</small>${done && !plain && html`<small class="by">Done by ${done.by} at ${at(done.at)}</small>`}</span></label>
      ${!plain && may && html`<button class="ghost" aria-label=${`Comment on ${job.text}`} aria-expanded=${saying} onClick=${() => setSaying(!saying)}>Comment</button>`}${onEdit && html`<button class="ghost" aria-label=${`Edit ${job.text}`} onClick=${() => onEdit(job.id)}>Edit</button>`}</div>
    ${!plain && notes.length > 0 && html`<ul class="notes">${notes.map((n) => html`<li key=${n.k}><span><b>${n.by}</b> ${n.text}</span>${(n.byId === user.id || store.canEdit) && html`<button class="ghost del" aria-label="Delete comment" onClick=${() => change({ [n.k]: null })}>✕</button>`}</li>`)}</ul>`}
    ${saying && html`<form class="add" onSubmit=${comment}><input autofocus aria-label="Comment" maxlength="500" placeholder="Such as The left lamp is out" value=${words} onInput=${(e) => setWords(e.target.value)} /><button disabled=${!words.trim()}>Add</button></form>`}
    ${mineDone && (done.told ? html`<p class="hint">You told the Stage Manager.</p>` : html`<button class="tell" onClick=${tell}>Tell the Stage Manager it's done</button>`)}</li>`;
}
/** Why a part of the list can't be ticked yet, and a way to open it for whoever writes the lists. */
function Shut({ store, day, when }) {
  const why = shutNow(store, day, when); if (!why) return null;
  return html`<p class="shut"><span>${why}</span>${store.canEdit && html`<button onClick=${() => { store.mutate([{ id: day.id, type: 'day', patch: { open: { ...day.open, [when]: Date.now() } } }]); toast('Open now for everyone.'); }}>Open it now</button>`}</p>`;
}
/** Counts down to the end of the list. */
function TimeLeft({ day }) {
  const { start, end } = listTimes(day), now = Date.now(), late = !!day.went?.on && !day.went.post, left = end - now;
  if (now < start) return html`<div class="time-left"><span>Starts at ${at(start)}</span></div>`;
  if (left <= 0) return html`<div class="time-left over"><b>Time's up</b><span>${late ? `The list was due to end at ${at(end)}. The show is still running.` : `This list ended at ${at(end)}`}</span></div>`;
  return html`<div class=${'time-left' + (left < 15 * 60e3 ? ' soon' : '')}><b role="timer">${left >= 3600e3 ? clock(left) : mmss(Math.ceil(left / 1000))}</b><span>left, until ${at(end)}</span></div>`;
}
export function Section({ title, jobs, children, count }) {
  const n = jobs.filter((j) => j.done).length;
  return html`<section aria-label=${title}><div class="team-head"><h3>${title}</h3>${count && jobs.length > 0 && html`<span class="count">${n === jobs.length ? 'All done' : `${n} of ${jobs.length}`}</span>`}</div>${children}</section>`;
}

/** The To-Do tab: today's jobs for whoever is looking. */
export function Todo({ store, user, team }) {
  useStore(store); const [, tick] = useState(0), [pick, setPick] = useState(false); useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, []);
  const today = dateKey(), mine = (j) => !j.who?.length || jobFor(j, user.id, team.people), everyone = store.canEdit && pick;
  const days = todayDays(store.list('day')).map((d) => ({ d, all: jobsOf(store, d.id) })).map(({ d, all }) => ({ d, all, jobs: everyone ? all : all.filter(mine) }));
  const shown = days.filter((x) => x.jobs.length), any = days.some((x) => x.all.length), coming = sortDays(store.list('day')).filter((d) => d.date > today).slice(0, 8);
  return html`<div class="settings lists todo"><div class="team-head"><h2>To-Do<small>${dayName(today)}</small></h2>${store.canEdit && any && html`<div class="seg" role="group" aria-label="Which jobs"><button aria-pressed=${!everyone} onClick=${() => setPick(false)}>Mine</button><button aria-pressed=${everyone} onClick=${() => setPick(true)}>Everyone's</button></div>`}</div>
    ${shown.map(({ d, jobs }) => html`<article key=${d.id}><p class="which">${KIND[d.kind]}, ${span(d)}${d.note ? `. ${d.note}` : ''}</p><${TimeLeft} day=${d} /><${Progress} jobs=${jobs} />
      ${Object.entries(WHEN[d.kind]).map(([when, title]) => { const list = jobs.filter((j) => j.when === when); return list.length > 0 && html`<${Section} key=${when} title=${title} jobs=${list}><${Shut} store=${store} day=${d} when=${when} /><ul class="jobs">${list.map((j) => html`<${Job} key=${j.id} ...${{ store, user, team, day: d }} job=${j} />`)}</ul><//>`; })}</article>`)}
    ${!shown.length && html`<div class="empty"><p>${NO_LIST}</p>${team.sm && team.sm !== user.id && html`<a class="button" href=${dmWith(user.id, team.sm)}>Message the Stage Manager</a>`}${store.canEdit && html`<a class="button" href=${`#/show/${store.id}/settings/schedule`}>Open the schedule</a>`}</div>`}
    ${coming.length > 0 && html`<details class="coming"><summary>Coming up</summary><ul class="days">${coming.map((d) => html`<li class="line" key=${d.id}><span><b>${dayName(d.date)}</b><small>${KIND[d.kind]}, ${span(d)}${d.note ? `. ${d.note}` : ''}</small></span></li>`)}</ul></details>`}</div>`;
}

/** On the Call page: how many are left, and the list in a box, so whoever is calling needn't leave. */
export function ListPeek({ store, user, team, when, dayId }) {
  const [open, setOpen] = useState(false), day = dayId ? store.get(dayId) : currentDay(store.list('day')), jobs = day ? jobsOf(store, day.id, when) : [], left = jobs.filter((j) => !j.done).length;
  if (!day && store.canEdit && store.list('task').length > 0) return html`<p class="hint peek">Today isn't in the schedule, so there is no checklist and no reminders go out. <a href=${`#/show/${store.id}/settings/schedule`}>Add today</a></p>`;
  if (!jobs.length) return null; const title = WHEN[day.kind][when];
  return html`<div class="peek"><span>${title}: ${left ? `${left} of ${jobs.length} still to do` : 'all done'}</span><button onClick=${() => setOpen(true)}>Open checklist</button>
    ${open && html`<${Modal} title=${title} onClose=${() => setOpen(false)}><${Progress} jobs=${jobs} /><${Shut} ...${{ store, day, when }} /><ul class="jobs">${jobs.map((j) => html`<${Job} key=${j.id} ...${{ store, user, team, day }} job=${j} />`)}</ul><footer><button class="primary" onClick=${() => setOpen(false)}>Done</button></footer><//>`}</div>`;
}

/** In the show's settings: write the lists. */
export function ListEditor({ store, user, team, dayId }) {
  const days = sortDays(store.list('day')), today = dateKey(), coming = days.filter((d) => d.date >= today), past = days.filter((d) => d.date < today).reverse();
  const [chosen, setChosen] = useState(dayId || coming[0]?.id || 'perf'), [editing, setEditing] = useState(null), [copying, setCopying] = useState(false), [busy, setBusy] = useState(0);
  const day = store.get(chosen), id = day || USUAL[chosen] ? chosen : 'perf', usual = !!USUAL[id], kind = usual ? id : day.kind, jobs = jobsOf(store, id), job = editing && store.get(editing);
  const bare = coming.filter((d) => d.kind === kind && !jobsOf(store, d.id).length), name = (d) => `${KIND[d.kind]}, ${dayName(d.date)}, ${at(listTimes(d).start)}`;
  const fill = () => { store.mutate(bare.flatMap((d) => copyJobs(store, id, d.id))); toast(`Added to ${bare.length} ${bare.length === 1 ? 'day' : 'days'}.`); };
  return html`<section class="lists"><h2>Checklists</h2><label class="field"><span>List</span><select value=${id} onChange=${(e) => { setChosen(e.target.value); setBusy(busy + 1); }}><optgroup label="Usual lists">${Object.entries(USUAL).map(([v, l]) => html`<option value=${v}>${l}</option>`)}</optgroup>${coming.length > 0 && html`<optgroup label="Coming up">${coming.map((d) => html`<option value=${d.id}>${name(d)}</option>`)}</optgroup>`}${past.length > 0 && html`<optgroup label="Past">${past.map((d) => html`<option value=${d.id}>${name(d)}</option>`)}</optgroup>`}</select></label>
    <p class="hint">${usual ? `Each new ${KIND[id].toLowerCase()} day starts with a copy of this list. Changing it here doesn't change days that already have jobs.` : 'Changes here are for this day only. People tick their jobs in the To-Do tab. Reminders go out when the list starts, when intermission starts, and when the show ends.'}</p>
    <div class="row">${usual ? bare.length > 0 && jobs.length > 0 && html`<button onClick=${fill}>Add to ${bare.length} coming ${bare.length === 1 ? 'day' : 'days'} without jobs</button>` : !jobs.length && jobsOf(store, kind).length > 0 && html`<button class="primary" onClick=${() => store.mutate(copyJobs(store, kind, id))}>Start with the usual list</button>`}<button onClick=${() => setCopying(true)}>Copy from another list</button></div>
    ${!usual && jobs.length > 0 && html`<${Progress} jobs=${jobs} />`}
    ${Object.entries(WHEN[kind]).map(([when, title]) => { const list = jobs.filter((j) => j.when === when); return html`<${Section} key=${id + when} title=${title} jobs=${list} count=${!usual}>
      ${list.length > 0 ? html`<ul class="jobs">${list.map((j) => html`<${Job} key=${j.id} ...${{ store, user, team, day }} job=${j} plain=${usual} onEdit=${setEditing} />`)}</ul>` : html`<p class="hint">No jobs yet.</p>`}<${AddJob} ...${{ store, team, when, title, day: id }} last=${list.at(-1)} /><//>`; })}
    ${job && html`<${EditJob} key=${job.id} ...${{ store, job, team, kind }} onClose=${() => setEditing(null)} />`}
    ${copying && html`<${CopyBox} ...${{ store, id, name, jobs }} lists=${[...Object.entries(USUAL).map(([v, l]) => [v, l]), ...[...coming, ...past].map((d) => [d.id, name(d)])].filter(([v]) => v !== id && jobsOf(store, v).length)} onClose=${() => setCopying(false)} />`}</section>`;
}

function CopyBox({ store, id, jobs, lists, onClose }) {
  const [from, setFrom] = useState(lists[0]?.[0]), n = from ? jobsOf(store, from).length : 0;
  async function copy(replace) {
    if (replace && !await ask({ title: 'Replace this list?', body: `The ${jobs.length} ${jobs.length === 1 ? 'job' : 'jobs'} on it now, with their ticks and comments, are removed first.`, action: 'Replace' })) return;
    store.mutate([...(replace ? jobs.map((j) => ({ id: j.id, type: 'task', deleted: true })) : []), ...copyJobs(store, from, id)]); onClose(); toast(`${n} ${n === 1 ? 'job' : 'jobs'} copied. Undo reverses it.`);
  }
  return html`<${Modal} title="Copy from another list" onClose=${onClose}>${lists.length ? html`<label class="field"><span>Copy from</span><select value=${from} onChange=${(e) => setFrom(e.target.value)}>${lists.map(([v, l]) => html`<option value=${v}>${l} (${jobsOf(store, v).length})</option>`)}</select></label><p class="hint">The jobs come over with their people, and without ticks or comments.</p>
    <footer>${jobs.length > 0 && html`<button onClick=${() => copy(true)}>Replace this list</button>`}<button class="primary" onClick=${() => copy(false)}>${jobs.length ? 'Add to this list' : 'Copy'}</button></footer>` : html`<p>No other list has any jobs yet.</p>`}<//>`;
}

function AddJob({ store, team, when, title, day, last }) {
  const [text, setText] = useState(''), [who, setWho] = useState([]);
  const add = (e) => { e.preventDefault(); if (!text.trim()) return; store.mutate([{ id: uid(), type: 'task', patch: { day, when, text: text.trim(), who, done: null, order: between(last?.order, null) } }]); setText(''); };
  return html`<form class="add job-add" onSubmit=${add}><input aria-label=${`New job, ${title.toLowerCase()}`} maxlength="200" placeholder=${{ pre: 'Such as Sweep the stage', mid: 'Such as Set the table for Act 2', post: 'Such as Lock up props' }[when]} value=${text} onInput=${(e) => setText(e.target.value)} /><${WhoPicker} team=${team} who=${who} onChange=${setWho} /><button disabled=${!text.trim()}>Add</button></form>`;
}

function EditJob({ store, job, team, kind, onClose }) {
  const [text, setText] = useState(job.text), [who, setWho] = useState(job.who || []), [when, setWhen] = useState(job.when), jobs = jobsOf(store, jobDay(job), job.when), i = jobs.findIndex((j) => j.id === job.id);
  const shift = (d) => { const [a, b] = d < 0 ? [jobs[i - 2], jobs[i - 1]] : [jobs[i + 1], jobs[i + 2]]; store.mutate([{ id: job.id, type: 'task', patch: { order: between(a?.order, b?.order) } }]); };
  const save = (e) => { e.preventDefault(); if (!text.trim()) return; store.mutate([{ id: job.id, type: 'task', patch: { text: text.trim(), who, when, ...(when !== job.when ? { order: between(jobsOf(store, jobDay(job), when).at(-1)?.order, null) } : {}) } }]); onClose(); };
  return html`<${Modal} title="Edit job" onClose=${onClose}><form onSubmit=${save}><label class="field"><span>Job</span><input required maxlength="200" value=${text} onInput=${(e) => setText(e.target.value)} /></label>
    <label class="field"><span>When</span><select value=${when} onChange=${(e) => setWhen(e.target.value)}>${Object.entries(WHEN[kind]).map(([v, l]) => html`<option value=${v}>${l}</option>`)}</select></label>
    <div class="field"><span>Who does it</span><${WhoPicker} team=${team} who=${who} onChange=${setWho} /></div><p class="hint">Pick several people and it shows for all of them. Any one of them can finish it.</p>
    <div class="row"><button type="button" disabled=${i < 1} onClick=${() => shift(-1)}>Move up</button><button type="button" disabled=${i < 0 || i > jobs.length - 2} onClick=${() => shift(1)}>Move down</button></div>
    <footer><button type="button" class="danger-text" onClick=${() => { store.mutate([{ id: job.id, type: 'task', deleted: true }]); onClose(); toast('Job deleted. Undo brings it back.'); }}>Delete</button><button class="primary">Save</button></footer></form><//>`;
}
