// Checklists for before the show, intermission and after it. Jobs go to people or roles, and each performance starts clean.
import { html, useState, useEffect, useStore, Modal, ask, toast } from './ui.js';
import { api } from './store.js';
import { uid, byOrder, between, jobDone, jobFor } from './logic.js';

export const WHEN = { pre: 'Before the show', mid: 'Intermission', post: 'After the show' };
const at = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const key = (w) => w.t + ':' + w.id;

/** The show's people and roles. The last list seen is kept on this device, so jobs are still sorted into "Mine" offline. */
export function useTeam(store) {
  const [team, setTeam] = useState(() => { try { return JSON.parse(localStorage.getItem('pc-team-' + store.id)) || { people: [], roles: [] }; } catch { return { people: [], roles: [] }; } });
  useEffect(() => { api('GET', `/shows/${store.id}/members`).then((r) => {
    const t = { people: r.members.map(({ id, name, roles }) => ({ id, name, roles })), roles: (r.roles || []).map(({ id, name }) => ({ id, name })) };
    setTeam(t); try { localStorage.setItem('pc-team-' + store.id, JSON.stringify(t)); } catch { /* it only helps offline */ }
  }).catch(() => {}); }, [store.id]);
  return team;
}
const options = (team) => [...team.people.map((p) => ({ t: 'u', id: p.id, name: p.name })), ...team.roles.map((r) => ({ t: 'r', id: r.id, name: r.name }))];
const jobsOf = (store, when) => store.list('task').filter((j) => j.when === when).sort(byOrder);

function Job({ store, user, job, mine, onEdit }) {
  const done = jobDone(job, store.show.listReset), may = store.canEdit || mine || !job.who?.length;
  const tick = (on) => store.mutate([{ id: job.id, type: 'task', patch: { done: on ? { at: Date.now(), by: user.name } : null } }], { undo: false, tick: true });
  return html`<li class=${done ? 'done' : ''}><label><input type="checkbox" checked=${done} disabled=${!may} onChange=${(e) => { tick(e.target.checked); e.target.blur(); }} /><span><b>${job.text}</b><small>${[job.who?.map((w) => w.name).join(', ') || 'Anyone', done && `Done by ${job.done.by}, ${at(job.done.at)}`].filter(Boolean).join('. ')}</small></span></label>
    ${onEdit && html`<button class="ghost" aria-label=${`Edit ${job.text}`} onClick=${() => onEdit(job.id)}>Edit</button>`}</li>`;
}

/** How many are done, and the list itself in a box, so whoever is calling needn't leave the Call page. */
export function ListPeek({ store, user, when }) {
  const [open, setOpen] = useState(false), jobs = jobsOf(store, when), left = jobs.filter((j) => !jobDone(j, store.show.listReset)).length, team = useTeam(store);
  if (!jobs.length) return null;
  return html`<div class="peek"><span>${WHEN[when]}: ${left ? `${left} of ${jobs.length} still to do` : 'all done'}</span><button onClick=${() => setOpen(true)}>Open checklist</button>
    ${open && html`<${Modal} title=${WHEN[when]} onClose=${() => setOpen(false)}><ul class="jobs">${jobs.map((j) => html`<${Job} key=${j.id} store=${store} user=${user} job=${j} mine=${jobFor(j, user.id, team.people)} />`)}</ul><footer><button class="primary" onClick=${() => setOpen(false)}>Done</button></footer><//>`}</div>`;
}

export function Checklists({ store, user }) {
  useStore(store); const team = useTeam(store), edit = store.canEdit, [editing, setEditing] = useState(null), [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 60000); return () => clearInterval(t); }, []);
  const all = store.list('task'), isMine = (j) => jobFor(j, user.id, team.people), [pick, setPick] = useState(null), only = pick ?? (!edit && all.some(isMine));
  const any = all.some((j) => jobDone(j, store.show.listReset)), job = editing && store.get(editing);
  async function startOver() { if (await ask({ title: 'Start the checklists over?', body: 'Every tick is cleared for everyone, ready for the next performance. The jobs stay.', action: 'Start over' })) { store.mutate([{ id: store.id, type: 'show', patch: { listReset: Date.now() } }]); toast('Checklists cleared for the next performance.'); } }
  return html`<div class="settings lists"><div class="team-head"><h2>Checklists</h2>${all.length > 0 && html`<div class="seg" role="group" aria-label="Which jobs"><button aria-pressed=${!only} onClick=${() => setPick(false)}>Everyone's</button><button aria-pressed=${only} onClick=${() => setPick(true)}>Mine</button></div>`}${edit && any && html`<button onClick=${startOver}>Start over</button>`}</div>
    <p class="hint">${edit ? 'Give jobs to people or roles. They tick them off here on their own phones. Ticks clear by themselves each day at 4 AM. For a second show the same day, press Start over.' : 'Tick each job when it is done. Everyone sees it.'}</p>
    ${Object.keys(WHEN).map((when) => { const jobs = jobsOf(store, when), shown = only ? jobs.filter(isMine) : jobs, n = shown.filter((j) => jobDone(j, store.show.listReset)).length;
      return html`<section key=${when} aria-label=${WHEN[when]}><div class="team-head"><h3>${WHEN[when]}</h3>${shown.length > 0 && html`<span class="count">${n === shown.length ? 'All done' : `${n} of ${shown.length} done`}</span>`}</div>
        ${shown.length > 0 ? html`<ul class="jobs">${shown.map((j) => html`<${Job} key=${j.id} store=${store} user=${user} job=${j} mine=${isMine(j)} onEdit=${edit && setEditing} />`)}</ul>` : html`<p class="hint">${only ? 'Nothing for you here.' : 'No jobs yet.'}</p>`}
        ${edit && !only && html`<${AddJob} store=${store} team=${team} when=${when} last=${jobs.at(-1)} />`}</section>`; })}
    ${job && html`<${EditJob} key=${job.id} store=${store} job=${job} team=${team} onClose=${() => setEditing(null)} />`}</div>`;
}

function AddJob({ store, team, when, last }) {
  const [text, setText] = useState(''), [who, setWho] = useState(''), list = options(team);
  const add = (e) => { e.preventDefault(); if (!text.trim()) return; const w = list.find((x) => key(x) === who); store.mutate([{ id: uid(), type: 'task', patch: { when, text: text.trim(), who: w ? [w] : [], done: null, order: between(last?.order, null) } }]); setText(''); };
  return html`<form class="add pre-add" onSubmit=${add}><input aria-label=${`New job, ${WHEN[when].toLowerCase()}`} maxlength="200" placeholder=${{ pre: 'Such as Sweep the stage', mid: 'Such as Set the table for Act 2', post: 'Such as Lock up props' }[when]} value=${text} onInput=${(e) => setText(e.target.value)} />
    <select aria-label="Who does it" value=${who} onChange=${(e) => setWho(e.target.value)}><option value="">Anyone</option>${team.people.length > 0 && html`<optgroup label="People">${list.filter((x) => x.t === 'u').map((x) => html`<option value=${key(x)}>${x.name}</option>`)}</optgroup>`}${team.roles.length > 0 && html`<optgroup label="Roles">${list.filter((x) => x.t === 'r').map((x) => html`<option value=${key(x)}>${x.name}</option>`)}</optgroup>`}</select><button disabled=${!text.trim()}>Add</button></form>`;
}

function EditJob({ store, job, team, onClose }) {
  const [text, setText] = useState(job.text), [who, setWho] = useState(job.who || []), [when, setWhen] = useState(job.when);
  const known = options(team), list = [...known, ...(job.who || []).filter((w) => !known.some((x) => key(x) === key(w)))], has = (w) => who.some((x) => key(x) === key(w));
  const jobs = jobsOf(store, job.when), i = jobs.findIndex((j) => j.id === job.id);
  const shift = (d) => { const [a, b] = d < 0 ? [jobs[i - 2], jobs[i - 1]] : [jobs[i + 1], jobs[i + 2]]; store.mutate([{ id: job.id, type: 'task', patch: { order: between(a?.order, b?.order) } }]); };
  const save = (e) => { e.preventDefault(); if (!text.trim()) return; store.mutate([{ id: job.id, type: 'task', patch: { text: text.trim(), who, when, ...(when !== job.when ? { order: between(jobsOf(store, when).at(-1)?.order, null) } : {}) } }]); onClose(); };
  return html`<${Modal} title="Edit job" onClose=${onClose}><form onSubmit=${save}><label class="field"><span>Job</span><input required maxlength="200" value=${text} onInput=${(e) => setText(e.target.value)} /></label>
    <label class="field"><span>When</span><select value=${when} onChange=${(e) => setWhen(e.target.value)}>${Object.entries(WHEN).map(([v, l]) => html`<option value=${v}>${l}</option>`)}</select></label>
    <h3>Who does it</h3><p class="hint">Leave everyone unticked and anyone can do it. If several people have it, the first to finish ticks it off.</p><div class="picks">${list.map((w) => html`<label class="check" key=${key(w)}><input type="checkbox" checked=${has(w)} onChange=${() => setWho(has(w) ? who.filter((x) => key(x) !== key(w)) : [...who, w])} />${w.name}${w.t === 'r' ? ' (role)' : ''}</label>`)}</div>
    <div class="row"><button type="button" disabled=${i < 1} onClick=${() => shift(-1)}>Move up</button><button type="button" disabled=${i < 0 || i > jobs.length - 2} onClick=${() => shift(1)}>Move down</button></div>
    <footer><button type="button" class="danger-text" onClick=${() => { store.mutate([{ id: job.id, type: 'task', deleted: true }]); onClose(); toast('Job deleted. Undo brings it back.'); }}>Delete</button><button class="primary">Save</button></footer></form><//>`;
}
