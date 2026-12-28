// Checklist reminders: an hour before a day in the schedule starts, when intermission starts, and when the show ends.
// They go out as direct messages from the Stage Manager, with a notification. To send them another way too, add it in `deliver`.
const HOUR = 3600e3;
const clock12 = (t) => { const [h, m] = String(t).split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };

/** The person jobs are reported to: whoever was chosen in the show's settings, or else its first owner. */
export async function stageManager(q, showId) {
  const chosen = (await q("select data->>'sm' sm from records where show_id=$1 and id=$1", [showId]))[0]?.sm;
  const rows = await q('select m.user_id id, m.role, u.name from members m join users u on u.id=m.user_id where m.show_id=$1 order by u.created_at, u.id', [showId]);
  return rows.find((r) => r.id === chosen) || rows.find((r) => r.role === 'owner') || null;
}

export function reminders({ db, newId, push, site, isWatching }) {
  async function deliver(showId, from, to, body, title) {
    const channel = 'dm:' + [from.id, to].sort().join(':');
    if (to !== from.id) await db.q('insert into messages (id,channel,user_id,body,todo) values ($1,$2,$3,$4,$5)', [newId(), channel, from.id, body, showId]);
    if (to === from.id || !isWatching(to, channel)) await push.tell(site(), [to], { title, body: body.length > 180 ? body.slice(0, 179) + '…' : body, url: `/#/show/${showId}/todo`, tag: 'todo:' + showId }, { direct: true });
  }
  /** Tell everyone who still has something to do on one of a day's lists. Each reminder goes out once, whatever happens. */
  async function send(showId, day, when, key) {
    const jobs = (await db.q("select data from records where show_id=$1 and type='task' and not deleted and data->>'day'=$2 and data->>'when'=$3", [showId, day.id, when])).map((r) => r.data).filter((j) => !j.done).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    if (!(await db.q('insert into reminded values ($1,$2,$3) on conflict do nothing returning day_id', [showId, day.id, key])).length || !jobs.length) return;
    const from = await stageManager(db.q, showId); if (!from) return;
    const [show] = await db.q("select s.title, r.data->'todo' todo from shows s left join records r on r.show_id=s.id and r.id=s.id where s.id=$1", [showId]);
    const people = (await db.q("select m.user_id id, coalesce(array_agg(r.role_id) filter (where r.role_id is not null), '{}') roles from members m left join member_roles r on r.show_id=m.show_id and r.user_id=m.user_id where m.show_id=$1 group by m.user_id", [showId]));
    const named = (who, p) => who.some((w) => (w?.t === 'u' ? w.id === p.id : p.roles.includes(w?.id)));
    const kind = day.kind === 'rehearsal' ? 'rehearsal' : 'show', lead = { pre: `${kind === 'show' ? 'The show' : 'Rehearsal'} starts at ${clock12(day.time)}. Please do this first:`, mid: `${kind === 'show' ? 'Intermission' : 'The break'} has started. Please do this now:`, post: `${kind === 'show' ? 'The show' : 'Rehearsal'} is over. Please do this before you go:` }[when];
    for (const p of people) {
      // A job for anyone goes to the people who have the To-Do tab.
      const mine = jobs.filter((j) => (Array.isArray(j.who) && j.who.length ? named(j.who, p) : !Array.isArray(show.todo) || named(show.todo, p)));
      if (mine.length) await deliver(showId, from, p.id, `${show.title}: ${lead}\n${mine.map((j) => '• ' + j.text).join('\n')}`, show.title).catch((e) => console.error('Reminder not sent:', e.message));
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
        const at = r.data.at; if (!Number.isFinite(at) || at <= now) continue;
        if (at - HOUR > now) due = Math.min(due, at - HOUR); else await send(r.show_id, { ...r.data, id: r.id }, 'pre', 'pre:' + at);
      }
    } catch (e) { due = now + 60000; console.error('Reminders failed:', e.message); }
    busy = false;
  }
  /** A run changed: its first break is intermission, and its end is the end of the show. Old news, from a computer that was offline, is left alone. */
  async function run(showId, runId, now = Date.now()) {
    const [r] = await db.q("select data from records where show_id=$1 and id=$2 and type='run' and not deleted", [showId, runId]); if (!r?.data.day) return;
    const [d] = await db.q("select data from records where show_id=$1 and id=$2 and type='day' and not deleted", [showId, String(r.data.day)]); if (!d) return;
    const day = { ...d.data, id: String(r.data.day) };
    if (r.data.breakAt && !r.data.endedAt && now - r.data.breakAt < HOUR / 2) await send(showId, day, 'mid', 'mid');
    if (r.data.endedAt && now - r.data.endedAt < 3 * HOUR) await send(showId, day, 'post', 'post');
  }
  return { check, run, changed: () => { due = 0; } };
}
