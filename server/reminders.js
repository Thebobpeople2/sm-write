// Checklist reminders: when a day's list starts, when intermission starts, and when the show ends.
// They go out as direct messages from the Stage Manager, with a notification in their name. To send them another way too, add it in `deliver`.
import { createHash } from 'node:crypto';
import { everyone } from './access.js';
import { listTimes, dayName } from '../public/js/logic.js';

const HOUR = 3600e3;
const clock12 = (t) => { const [h, m] = String(t).split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };

/** The person jobs are reported to: whoever was chosen in the show's settings, or else its first owner. */
export async function stageManager(q, showId) {
  const chosen = (await q("select data->>'sm' sm from records where show_id=$1 and id=$1", [showId]))[0]?.sm;
  const rows = await q('select m.user_id id, m.role, u.name from members m join users u on u.id=m.user_id where m.show_id=$1 order by u.created_at, u.id', [showId]);
  return rows.find((r) => r.id === chosen) || rows.find((r) => r.role === 'owner') || null;
}

export function reminders({ db, newId, push, site, isWatching }) {
  async function deliver(showId, from, to, body, title = from.name) {
    const channel = 'dm:' + [from.id, to].sort().join(':');
    if (to !== from.id) await db.q('insert into messages (id,channel,user_id,body,todo) values ($1,$2,$3,$4,$5)', [newId(), channel, from.id, body, showId]);
    if (to === from.id || !isWatching(to, channel)) await push.tell(site(), [to], { title, body: body.length > 180 ? body.slice(0, 179) + '…' : body, url: `/#/show/${showId}/todo`, tag: 'todo:' + showId }, { direct: true });
  }
  /** Tell everyone who still has something to do on one of a day's lists. Each reminder goes out once, whatever happens. */
  async function send(showId, day, when, key) {
    const jobs = (await db.q("select data from records where show_id=$1 and type='task' and not deleted and data->>'day'=$2 and data->>'when'=$3", [showId, day.id, when])).map((r) => r.data).filter((j) => !j.done).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    if (!(await db.q('insert into reminded values ($1,$2,$3) on conflict do nothing returning day_id', [showId, day.id, key])).length || !jobs.length) return;
    const from = await stageManager(db.q, showId); if (!from) return;
    const [show] = await db.q('select title from shows where id=$1', [showId]), people = (await everyone(db.q, showId)).filter((p) => p.can.todo); // nobody is sent to a list they can't open
    const named = (who, p) => who.some((w) => (w?.t === 'u' ? w.id === p.id : p.roles.includes(w?.id)));
    const kind = day.kind === 'rehearsal' ? 'rehearsal' : 'show', lead = { pre: Number.isFinite(day.endAt) ? `Today's To-Do List has started, and ends at ${clock12(day.to)}. Please do this before the ${kind}:` : `${kind === 'show' ? 'The show' : 'Rehearsal'} starts at ${clock12(day.time)}. Please do this first:`, mid: `${kind === 'show' ? 'Intermission' : 'The break'} has started. Please do this now:`, post: `${kind === 'show' ? 'The show' : 'Rehearsal'} is over. Please do this before you go:` }[when];
    for (const p of people) {
      const mine = jobs.filter((j) => !Array.isArray(j.who) || !j.who.length || named(j.who, p));
      if (mine.length) await deliver(showId, from, p.id, `${show.title}: ${lead}\n${mine.map((j) => '• ' + j.text).join('\n')}`).catch((e) => console.error('Reminder not sent:', e.message));
    }
  }

  // The schedule is kept in memory, so waiting for the next reminder never touches the database.
  let due = 0, busy = false;
  async function check(now = Date.now()) {
    if (busy || now < due) return;
    busy = true; due = Infinity;
    try {
      const from = new Date(now - 48 * HOUR).toISOString().slice(0, 10);
      for (const r of await db.q("select show_id, id, data from records where type='day' and not deleted and data->>'date' >= $1", [from])) {
        const { start, end } = listTimes(r.data), old = !Number.isFinite(r.data.endAt), last = old ? r.data.at : end; if (!Number.isFinite(start) || !(last > now)) continue;
        if (start > now) due = Math.min(due, start); else if (!r.data.went) await send(r.show_id, { ...r.data, id: r.id }, 'pre', 'pre:' + (old ? r.data.at : start));
      }
    } catch (e) { due = now + 60000; console.error('Reminders failed:', e.message); }
    busy = false;
  }
  /** A run changed: its intermission has started, or it has ended. Old news, from a computer that was offline, is left alone. */
  async function run(showId, runId, now = Date.now()) {
    const [r] = await db.q("select data from records where show_id=$1 and id=$2 and type='run' and not deleted", [showId, runId]); if (!r?.data.day) return;
    const [d] = await db.q("select data from records where show_id=$1 and id=$2 and type='day' and not deleted", [showId, String(r.data.day)]); if (!d) return;
    const day = { ...d.data, id: String(r.data.day) };
    const mid = day.went?.run === runId && day.went.mid;
    if (mid && r.data.breakAt && !r.data.endedAt && now - mid < HOUR / 2) await send(showId, day, 'mid', 'mid');
    if (r.data.endedAt && now - r.data.endedAt < 3 * HOUR) await send(showId, day, 'post', 'post');
  }
  /** Someone opened a part of the list by hand, such as at a rehearsal that isn't being called. */
  async function opened(showId, dayId, now = Date.now()) {
    const [d] = await db.q("select data from records where show_id=$1 and id=$2 and type='day' and not deleted", [showId, dayId]); if (!d) return;
    for (const when of ['mid', 'post']) if (now - d.data.open?.[when] < HOUR / 2) await send(showId, { ...d.data, id: dayId }, when, when);
  }
  /** Someone ticked jobs: tell the Stage Manager about each list that is now all done. Once for the same jobs, however often one is unticked and ticked again. */
  async function ticked(showId, ids, by, now = Date.now()) {
    const lists = await db.q("select distinct data->>'day' as day, data->>'when' as \"when\" from records where show_id=$1 and type='task' and not deleted and id = any($2::text[])", [showId, ids]);
    for (const { day: dayId, when } of lists) {
      const name = { perf: { pre: 'Before the show', mid: 'Intermission', post: 'After the show' }, rehearsal: { pre: 'Before rehearsal', mid: 'Break', post: 'After rehearsal' } };
      const [d] = await db.q("select data from records where show_id=$1 and id=$2 and type='day' and not deleted", [showId, dayId]); if (!d || now - listTimes(d.data).end > 12 * HOUR) continue; // a usual list, or old news from a device that was offline
      const jobs = await db.q("select id, data->'done' done from records where show_id=$1 and type='task' and not deleted and data->>'day'=$2 and data->>'when'=$3 order by id", [showId, dayId, when]); if (!jobs.length || jobs.some((j) => !j.done)) continue;
      const sm = await stageManager(db.q, showId); if (!sm || sm.id === by.id) continue; // they ticked the last one themselves
      const key = `done:${when}:${createHash('sha256').update(jobs.map((j) => j.id).join()).digest('hex').slice(0, 16)}`;
      if (!(await db.q('insert into reminded values ($1,$2,$3) on conflict do nothing returning day_id', [showId, dayId, key])).length) continue;
      const [show] = await db.q('select title from shows where id=$1', [showId]);
      await deliver(showId, by, sm.id, `${show.title}: ${name[d.data.kind === 'rehearsal' ? 'rehearsal' : 'perf'][when]} is all done, ${jobs.length} of ${jobs.length} (${dayName(d.data.date)}). ${by.name} ticked the last job.`, sm.name);
    }
  }
  /* The end of a break of a set length: the Stage Manager hears 15, 10, 5 and 2 minutes before, leaving out any as long as the break itself.
     Kept in memory with a timer for each. After a restart, `check` finds the breaks that are on. */
  const breaks = new Map(), LATE = 90e3; let found = false;
  async function onBreak(showId, runId, now = Date.now()) {
    const key = `${showId}/${runId}`, was = breaks.get(key); if (was) { was.timers.forEach(clearTimeout); breaks.delete(key); }
    const [r] = await db.q("select data from records where show_id=$1 and id=$2 and type='run' and not deleted", [showId, runId]), d = r?.data;
    if (!d?.breakAt || d.endedAt || !Number.isFinite(d.breakEnds) || !Number.isFinite(d.breakMins) || d.breakEnds <= now || d.breakEnds - now > 5 * HOUR) return;
    const marks = [15, 10, 5, 2].filter((m) => m < d.breakMins && d.breakEnds - m * 60e3 > now);
    breaks.set(key, { showId, runId, ends: d.breakEnds, marks, timers: marks.map((m) => { const t = setTimeout(() => sweep(), d.breakEnds - m * 60e3 - Date.now() + 50); t.unref?.(); return t; }) });
  }
  async function sweep(now = Date.now()) {
    for (const [key, b] of breaks) {
      const due = b.marks.filter((m) => b.ends - m * 60e3 <= now); b.marks = b.marks.filter((m) => !due.includes(m)); if (!b.marks.length) breaks.delete(key);
      const m = due.at(-1); if (!m || now - (b.ends - m * 60e3) > LATE) continue;
      try {
        const [r] = await db.q("select data from records where show_id=$1 and id=$2 and type='run' and not deleted", [b.showId, b.runId]), d = r?.data; if (!d?.breakAt || d.endedAt || d.breakEnds !== b.ends) continue;
        if (!(await db.q('insert into reminded values ($1,$2,$3) on conflict do nothing returning day_id', [b.showId, b.runId, `back:${m}:${b.ends}`])).length) continue;
        const sm = await stageManager(db.q, b.showId), [show] = await db.q('select title from shows where id=$1', [b.showId]); if (!sm) continue;
        const name = String(d.breakName || 'Break').slice(0, 80), at = typeof d.breakBack === 'string' ? ` Places at ${d.breakBack.slice(0, 20)}.` : '';
        await push.tell(site(), [sm.id], { title: sm.name, body: `${name} ends in ${m} minutes.${at}\n${show.title}`, url: `/#/show/${b.showId}/call`, tag: 'break:' + b.showId }, { direct: true, ttl: 90 });
      } catch (e) { console.error('Reminders failed:', e.message); }
    }
  }
  async function findBreaks(now) {
    if (found) return; found = true;
    try { for (const r of await db.q("select show_id, id from records where type='run' and not deleted and data->>'breakEnds' is not null and data->>'endedAt' is null")) if (!breaks.has(`${r.show_id}/${r.id}`)) await onBreak(r.show_id, r.id, now); } catch (e) { found = false; console.error('Reminders failed:', e.message); }
  }
  return { check: async (now = Date.now()) => { await findBreaks(now); await sweep(now); await check(now); }, run, opened, ticked, onBreak, sweep, changed: () => { due = 0; } };
}
