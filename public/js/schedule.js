// Rehearsal and performance days. Checklists and reminders follow them.
import { html, useState, Modal, ask, toast } from './ui.js';
import { copyJobs, jobsOf, KIND, span } from './checklist.js';
import { uid, dateKey, dayAt, dayName, sortDays, nextDate, listTimes } from './logic.js';

const Fields = ({ v, set }) => { const on = (k) => (e) => set({ ...v, [k]: e.target.value }); return html`<label class="field"><span>Kind</span><select value=${v.kind} onChange=${on('kind')}>${Object.entries(KIND).map(([k, l]) => html`<option value=${k}>${l}</option>`)}</select></label>
  <label class="field"><span>Date</span><input type="date" required value=${v.date} onInput=${on('date')} /></label><label class="field"><span>To-Do list starts</span><input type="time" required value=${v.from} onInput=${on('from')} /></label><label class="field"><span>To-Do list ends</span><input type="time" required value=${v.to} onInput=${on('to')} /></label><label class="field note"><span>Note, if any</span><input maxlength="120" placeholder="Such as Act 2 only" value=${v.note} onInput=${on('note')} /></label>`; };
/** An end at or before the start is on the next day. */
const clean = (v) => { const startAt = dayAt(v.date, v.from), endAt = dayAt(v.date, v.to); return { kind: v.kind, date: v.date, from: v.from, to: v.to, note: v.note.trim(), startAt, endAt: endAt > startAt ? endAt : dayAt(nextDate(v.date), v.to) }; };
const hm = (t) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }, ok = (v) => v.date && v.from && v.to;

export function Schedule({ store }) {
  const edit = store.canEdit, today = dateKey(), days = sortDays(store.list('day')), coming = days.filter((d) => d.date >= today), past = days.filter((d) => d.date < today).reverse(), [v, set] = useState({ kind: 'perf', date: today, from: '18:30', to: '23:00', note: '' }), [editing, setEditing] = useState(null), open = editing && store.get(editing);
  function add(e) {
    e.preventDefault(); if (!ok(v)) return; const id = uid(), jobs = copyJobs(store, v.kind, id);
    store.mutate([{ id, type: 'day', patch: clean(v) }, ...jobs]); toast(`${KIND[v.kind]} on ${dayName(v.date)} added${jobs.length ? `, with ${jobs.length} ${jobs.length === 1 ? 'job' : 'jobs'} from the usual list` : ''}.`); set({ ...v, date: nextDate(v.date), note: '' });
  }
  const row = (d) => { const jobs = jobsOf(store, d.id), n = jobs.filter((j) => j.done).length; return html`<li class="line" key=${d.id}><span><b>${dayName(d.date)}</b><small>${KIND[d.kind]}, ${span(d)}${d.note ? `. ${d.note}` : ''}</small></span>${edit && html`<a class="button" href=${`#/show/${store.id}/settings/checklists/${d.id}`} aria-label=${`Checklist for ${dayName(d.date)}`}>${jobs.length ? `Checklist, ${n} of ${jobs.length}` : 'Add a checklist'}</a><button class="ghost" aria-label=${`Edit ${dayName(d.date)}`} onClick=${() => setEditing(d.id)}>Edit</button>`}</li>`; };
  return html`<section class="schedule"><h2>Rehearsals and performances</h2>${edit && html`<p class="hint">People get a reminder when the list starts, and see the time left until it ends.</p>`}${edit && html`<form class="day-add" onSubmit=${add}><${Fields} v=${v} set=${set} /><button class="primary">Add day</button></form>`}
    ${coming.length ? html`<ul class="days">${coming.map(row)}</ul>` : html`<p class="hint">No days coming up.</p>`}
    ${past.length > 0 && html`<details><summary>Past days (${past.length})</summary><ul class="days">${past.map(row)}</ul></details>`}
    ${open && html`<${EditDay} key=${open.id} store=${store} day=${open} onClose=${() => setEditing(null)} />`}</section>`;
}
function EditDay({ store, day, onClose }) {
  const [v, set] = useState(() => { const { start, end } = listTimes(day); return { note: '', from: hm(start), to: hm(end), ...day }; }), jobs = jobsOf(store, day.id);
  async function remove() {
    if (jobs.length && !await ask({ title: `Delete ${dayName(day.date)}?`, body: `Its checklist of ${jobs.length} ${jobs.length === 1 ? 'job' : 'jobs'} goes too.`, action: 'Delete day' })) return;
    onClose(); store.mutate([{ id: day.id, type: 'day', deleted: true }, ...jobs.map((j) => ({ id: j.id, type: 'task', deleted: true }))]); toast('Day deleted. Undo brings it back.');
  }
  return html`<${Modal} title="Edit day" onClose=${onClose}><form onSubmit=${(e) => { e.preventDefault(); if (!ok(v)) return; store.mutate([{ id: day.id, type: 'day', patch: clean(v) }]); onClose(); }}><${Fields} v=${v} set=${set} /><footer><button type="button" class="danger-text" onClick=${remove}>Delete day</button><button class="primary">Save</button></footer></form><//>`;
}
