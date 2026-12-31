// Pure functions: no DOM, no storage. Tested in test/logic.test.js.
export const uid = () => (globalThis.crypto.randomUUID ? crypto.randomUUID()
  : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(''));

export const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.id < b.id ? -1 : 1);
export const byPlace = (a, b) => (a.page - b.page) || (a.y - b.y) || byOrder(a, b);
export const between = (a, b) => (a == null && b == null ? 1 : a == null ? b - 1 : b == null ? a + 1 : (a + b) / 2);

/** `code` is what the script shows before the number. The Other layer has none, so its cues are plain words. */
export const DEFAULT_DEPTS = [
  { code: 'LxQ', name: 'LxQ', color: '#9b00f0' }, { code: 'SQ', name: 'SQ', color: '#e87400' },
  { code: 'Props', name: 'Props', color: '#c02d7a' }, { code: 'Rigging', name: 'Rigging', color: '#0f7f86' },
  { code: '', name: 'Other', color: '#00a800' }, { code: 'Mics', name: 'Mics', color: '#1414d2' },
];
/** Colours to offer for text: black, then the show's own layers, then the rest. */
export const textColors = (depts) => [...new Set(['#1f2529', ...depts.map((d) => d.color).filter(Boolean), ...COLORS].map((c) => c.toLowerCase()))];
export const COLORS = ['#c9372c', '#d9730d', '#b7791f', '#3f8f3a', '#0f7f86', '#2563c9', '#7a45c4', '#c02d7a', '#5b6770'];

export function initials(name) {
  const w = name.replace(/[^\p{L}\p{N}\s]/gu, '').trim().split(/\s+/).filter(Boolean);
  return (w.length > 1 ? w[0][0] + w[w.length - 1][0] : (w[0] || '?').slice(0, 2)).toUpperCase();
}

/** Next cue number for a department at a place in the script: 7 after 6, or 6.5 between 6 and 7. */
export function suggestNumber(cues, deptId, at) {
  // A department called by name or mic number ("3, 4 & 11") has no sequence to continue.
  if (cues.some((c) => c.kind === 'cue' && c.dept === deptId && c.id !== at.id && c.number && !/^\d+(\.\d+)?$/.test(c.number))) return '';
  const mine = cues.filter((c) => c.kind === 'cue' && c.dept === deptId && c.id !== at.id && /^\d+(\.\d+)?$/.test(c.number || '')).sort(byPlace);
  const prev = mine.filter((c) => byPlace(c, at) <= 0).pop(), next = mine.find((c) => byPlace(c, at) > 0);
  const p = prev ? Number(prev.number) : 0;
  if (!next || Number(next.number) > Math.floor(p) + 1) return String(Math.floor(p) + 1);
  const n = Number(next.number);
  if (n <= p) return '';
  const mid = Math.round(((p + n) / 2) * 100) / 100;
  return mid > p && mid < n ? String(mid) : '';
}

export function cueLabel(cue, depts) {
  if (cue.kind === 'note') return 'Blocking';
  if (isPlace(cue)) return cue.name;
  if (cue.kind === 'timer') return waitWords(cue.secs || 0) + (cue.number ? `, ${cue.number}` : '');
  const d = depts.get(cue.dept), words = [cue.plain ? '' : d ? d.code : '?', cue.number].filter(Boolean).join(' ') || d?.name || 'Cue';
  return cue.kind === 'standby' ? `Stby ${words}` : words;
}

export const HIGHLIGHTS = [['Yellow', '#ffe14d'], ['Green', '#8fe36b'], ['Blue', '#7fd0ff'], ['Pink', '#ff9ecb'], ['Orange', '#ffb866'], ['Purple', '#c9a6ff'],
  ['Red', '#ff8f86'], ['Coral', '#ffa98f'], ['Gold', '#ffcf3d'], ['Lime', '#c8f04b'], ['Mint', '#8ff0c4'], ['Teal', '#63d8cf'], ['Sky', '#b5e6ff'], ['Indigo', '#a3b1ff'], ['Magenta', '#f58bf0'], ['Rose', '#ffc7d6'], ['Tan', '#e0c49a'], ['Grey', '#cdd3d8']];
export const TEXT_LINE = 1.25; // line height of added text, in font sizes

/** Layers a person has hidden: layer ids, plus 'note' for Blocking and 'none' for old marks on no layer. Standbys, text and highlights follow their layer. */
export function isVisible(rec, hidden) {
  return !hidden.has(rec.kind === 'note' ? 'note' : rec.dept || 'none');
}

/** Cues in reading order. Marks on the same line go left to right, however unevenly they were drawn. Marks on the
    same words (one box drawn over another) follow their text, top to bottom, and share a `spot`. */
export function placeCues(cues) {
  const lines = [], out = []; let spot = 0;
  for (const c of cues.slice().sort(byPlace)) {
    const l = lines.at(-1);
    if (l && l.page === c.page && c.y - l.y < 0.01) l.cues.push(c); else lines.push({ page: c.page, y: c.y, cues: [c] });
  }
  const isBox = (c) => c.shape === 'box' && c.w > 0;
  const same = (a, b) => {
    if (a.printed || b.printed || a.x == null || b.x == null || isBox(a) !== isBox(b)) return false;
    if (!isBox(a)) return Math.abs(a.x - b.x) < 0.02;
    return Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > Math.max(a.w, b.w) / 2;
  };
  for (const l of lines) {
    const spots = [];
    for (const c of l.cues.sort((a, b) => (a.x ?? 0) - (b.x ?? 0) || byPlace(a, b))) { const s = spots.find((g) => same(g[0], c)); s ? s.push(c) : spots.push([c]); }
    for (const s of spots) { spot++; s.sort((a, b) => (a.ly ?? a.y) - (b.ly ?? b.y) || byOrder(a, b)); for (const c of s) out.push({ c, spot }); }
  }
  return out;
}
export const scriptOrder = (cues) => placeCues(cues).map((x) => x.c);

/** Things the caller says, in order. These go together on one GO, at the place of the first: cues grouped by hand
    (the same `group`), cues marked on the same words, and a cue joined to the one above it (`joined`).
    `joined: false` keeps a cue on its own. A countdown in a group is a step right after the group's call, and starts with it.
    Cues marked `pre` are the pre-show: they come first, before any scene. Those not written on the script are on page 0.
    Scenes come in their own order, each before the cue it was moved to, or else at the top of its first page. */
export function buildSteps(cues, scenes = []) {
  const calls = [], groups = new Map(), live = cues.filter((x) => x.kind !== 'note'), called = new Set(live.filter((x) => x.kind !== 'timer' && x.group).map((x) => x.group)), linked = []; let was, prev, early = null;
  for (const { c, spot } of [...placeCues(live.filter((x) => x.pre)), ...placeCues(live.filter((x) => !x.pre))]) {
    if (c.kind === 'timer' && called.has(c.group)) { linked.push(c); continue; }
    if (!c.pre && early == null) { early = calls.length; was = prev = undefined; }
    if (c.kind === 'timer') { calls.push({ kind: 'timer', cues: [c] }); continue; } // a step of its own: it runs, then the next one is up
    const key = c.group && c.kind + c.group;
    let call = key ? groups.get(key) : prev && prev.kind === c.kind && (c.joined ?? was === spot) && prev;
    if (call) call.cues.push(c); else calls.push(call = { kind: c.kind, cues: [c] });
    if (key) groups.set(key, call);
    was = spot; prev = call;
  }
  const out = []; let at = 0;
  for (const s of scenes.slice().sort(byOrder)) {
    let i = s.before === 'end' ? calls.length : s.before ? calls.findIndex((x) => x.cues.some((c) => c.id === s.before)) : -1;
    if (i < 0) { i = s.page ? calls.findIndex(({ cues: [c] }) => c.page > s.page || (c.page === s.page && (s.y == null || c.y >= s.y))) : at; if (i < 0) i = calls.length; }
    i = Math.max(i, early ?? calls.length);
    while (at < i) out.push(calls[at++]);
    out.push({ kind: s.break ? 'break' : 'scene', cues: [{ id: s.id, kind: s.break ? 'break' : 'scene', name: s.name, page: s.page || 0, y: s.y || 0, order: s.order, goto: s.page, to: s.endPage }] });
  }
  out.push(...calls.slice(at)); if (!linked.length) return out;
  // A countdown grouped with cues starts as they are called, wherever it is written.
  const after = new Map(); for (const c of linked) { const s = groups.get('cue' + c.group) || groups.get('standby' + c.group); after.set(s, [...(after.get(s) || []), { kind: 'timer', cues: [c], linked: s.cues[0] }]); }
  return out.flatMap((s) => [s, ...(after.get(s) || [])]);
}

/** Everything that goes with one cue on the same press, countdowns included, or null if it is on its own. */
export function calledWith(cues, id) {
  const steps = buildSteps(cues); let i = steps.findIndex((s) => s.cues.some((c) => c.id === id)); if (i < 0) return null;
  while (steps[i].linked) i--;
  const all = [...steps[i].cues]; while (steps[++i]?.linked) all.push(...steps[i].cues);
  return all.length > 1 ? { cues: all } : null;
}
/** Scenes and intermissions: steps that mark a place in the show, not cues. */
export const isPlace = (s) => s.kind === 'scene' || s.kind === 'break';
/** What the next intermission is called. */
export const breakName = (scenes) => { const n = scenes.filter((s) => s.break).length; return n ? `Intermission ${n + 1}` : 'Intermission'; };

/** Where scenes start and end on the script, for those that were marked there. */
export const sceneMarks = (scenes) => scenes.flatMap((s) => [s.page && s.y != null && { id: s.id, name: s.name, end: false, page: s.page, y: s.y }, s.page && s.endY != null && { id: s.id, name: s.name, end: true, page: s.endPage || s.page, y: s.endY }].filter(Boolean));
/** The change that puts a scene's start or end at a place on the script, or null if the end would come before the start. */
export function markScene(s, end, { page, y }) {
  const last = s.endPage || s.page;
  if (end) { const from = s.page || page; return page < from || (page === from && s.page && y <= (s.y ?? -1)) ? null : { page: from, endPage: page === from ? null : page, endY: y }; }
  const keep = last > page || (last === page && s.endY > y);
  return { page, y, before: null, endPage: last > page ? last : null, ...(keep ? {} : { endY: null }) };
}

/** Deleting the first cue of a joined call must not hand the rest of it to the call before. */
export function deleteCueOps(cues, id) {
  const next = buildSteps(cues).find((s) => s.cues[0].id === id)?.cues[1];
  return [{ id, type: 'cue', deleted: true }, ...(next?.joined ? [{ id: next.id, type: 'cue', patch: { joined: false } }] : [])];
}

/** Countdown times: 25 is seconds, 1:30 is minutes and seconds, and words such as 1 minute and 20 seconds work too. Anything else typed is what it is for. */
export const mmss = (s) => (s >= 3600 ? clock(s * 1000) : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`);
const UNIT = '(?:h(?:(?:ou)?rs?)?|m(?:in(?:ute)?s?)?|s(?:ec(?:ond)?s?)?)(?![a-z])', SPOKEN = new RegExp(`\\d+\\s*${UNIT}(?:[\\s,]*(?:and\\s+)?\\d+\\s*${UNIT})*`, 'i');
export function parseTimer(text) {
  text ||= ''; const colon = /(\d+):(\d\d)(?::(\d\d))?/.exec(text), m = colon || SPOKEN.exec(text) || /\d+(?!\w)/.exec(text); if (!m) return null;
  const secs = colon ? (m[3] != null ? m[1] * 3600 + m[2] * 60 + Number(m[3]) : m[1] * 60 + Number(m[2]))
    : [...m[0].matchAll(/(\d+)\s*([hms]?)/gi)].reduce((n, [, x, u]) => n + x * ({ h: 3600, m: 60 }[u.toLowerCase()] || 1), 0);
  const label = (text.slice(0, m.index).replace(/\bwait\s*$/i, '') + ' ' + text.slice(m.index + m[0].length)).replace(/\s+/g, ' ').replace(/^[\s,:]+|[\s,:]+$/g, '');
  return secs > 0 && secs <= 6 * 3600 ? { secs, label } : null;
}
/** 80 is "1 minute and 20 seconds". */
export function timeWords(secs) {
  const n = Math.round(secs), parts = [[Math.floor(n / 3600), 'hour'], [Math.floor(n / 60) % 60, 'minute'], [n % 60, 'second']].filter(([x]) => x).map(([x, w]) => `${x} ${w}${x === 1 ? '' : 's'}`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0] || '0 seconds';
}
/** How a countdown is written on the script: WAIT 20 SECONDS. */
export const waitWords = (secs) => `WAIT ${timeWords(secs).toUpperCase()}`;

/** What a run recorded, in time order. */
export const runEntries = (run) => Object.keys(run).filter((k) => k.startsWith('t:') && run[k]).map((k) => ({ key: k, at: Number(k.slice(2)), ...run[k] })).sort((a, b) => a.at - b.at);
export function pausedFor(log, endAt) { let sum = 0, since = null; for (const e of log) { if (e.event === 'break') since = e.at; if (e.event === 'resume' && since) { sum += e.at - since; since = null; } } return sum + (since ? endAt - since : 0); }
/** Finished runs, oldest first, as rows of times. `diff` is the last run against the average of the others. */
export function compareRuns(runs) {
  const rows = new Map(), put = (key, label, kind, i, ms) => { if (!rows.has(key)) rows.set(key, { key, label, kind, cells: runs.map(() => null) }); const r = rows.get(key); r.label = label; r.cells[i] = (r.cells[i] || 0) + ms; };
  runs.forEach((r, i) => { const log = runEntries(r), len = sceneLengths(log, r.endedAt); for (const e of log) if (e.kind === 'scene') put(e.id || e.label, e.label, 'scene', i, len.get(e.key)); });
  const paused = runs.map((r) => pausedFor(runEntries(r), r.endedAt));
  runs.forEach((r, i) => { put('=net', paused.some(Boolean) ? 'Show, without breaks' : 'Whole show', 'total', i, r.endedAt - r.startedAt - paused[i]); });
  if (paused.some(Boolean)) runs.forEach((r, i) => { put('=breaks', 'Breaks', 'total', i, paused[i]); put('=all', 'Whole show', 'total', i, r.endedAt - r.startedAt); });
  return { rows: [...rows.values()].map((r) => { const last = r.cells.at(-1), rest = r.cells.slice(0, -1).filter((x) => x != null); return { ...r, diff: last == null || !rest.length ? null : last - rest.reduce((a, b) => a + b, 0) / rest.length }; }) };
}

const alike = (a, b) => a === b || (a == null && b == null) || (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b) && [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => alike(a[k], b[k])));
/** The changes that take a show back to a backup. Reports and files are left as they are. */
export function putBack(recs, backup) {
  const skip = new Set(['run', 'file', 'folder', 'day', 'task']), then = new Map(backup.filter((r) => !skip.has(r.type)).map((r) => [r.id, r])), ops = [];
  for (const r of then.values()) {
    const now = recs.get(r.id), patch = {};
    for (const k of new Set([...Object.keys(r.data), ...Object.keys(now?.data || {})])) if (!(r.type === 'show' && (k === 'strict' || k === 'board')) && !alike(now?.data[k], r.data[k])) patch[k] = r.data[k] ?? null;
    if (!now || now.deleted || Object.keys(patch).length) ops.push({ id: r.id, type: r.type, patch, ...(now?.deleted ? { deleted: false } : {}) });
  }
  for (const r of recs.values()) if (!r.deleted && !skip.has(r.type) && !then.has(r.id)) ops.push({ id: r.id, type: r.type, patch: {}, deleted: true });
  return ops;
}

/** How long each called scene ran, leaving out breaks. Entries are in time order. */
export function sceneLengths(entries, endAt) {
  const out = new Map(); let open = null, paused = 0, since = null;
  const close = (t) => { if (open) out.set(open.key, t - open.at - paused - (since ? t - since : 0)); };
  for (const e of entries) {
    if (e.kind === 'scene') { close(e.at); open = e; paused = 0; since = null; }
    if (e.event === 'break') since = e.at;
    if (e.event === 'resume' && since) { paused += e.at - since; since = null; }
  }
  close(endAt);
  return out;
}

/** The parts of a run, each from its start to the next: the pre-show, scenes and marked intermissions. Other breaks are left out of the part they fell in.
    `whole` is false for the one cut off by the end of the run. `open` is the part still going, if any. */
export function runParts(run) {
  const list = []; let open = null, since = null;
  const close = (t, whole) => { if (open) list.push({ id: open.id, ms: t - open.from - (since ? t - since : 0), whole }); open = since = null; };
  for (const e of runEntries(run)) {
    if (e.kind === 'scene') { close(e.at, true); open = { id: e.id || e.label, from: e.at }; }
    else if (e.event === 'break') { if (e.id) { close(e.at, true); open = { id: e.id, from: e.at, brk: true }; } else since = e.at; }
    else if (e.event === 'resume') { if (open?.brk) close(e.at, true); else if (since) { if (open) open.from += e.at - since; since = null; } }
  }
  if (run.endedAt) close(run.endedAt, false);
  return { list, open };
}
/** Each scene as people backstage say it, "Act 1, Scene 2", with its name apart. Numbers in the name itself, such as "1.2 The lantern" or "Scene 2: The lantern", are used.
    Otherwise scenes are counted, starting again after each intermission. Without an intermission, or an act in the name, there is no act to say. */
export function sceneTitles(marks) {
  const out = new Map(), acts = marks.some((s) => s.break); let act = 1, n = 0;
  for (const s of marks) {
    const name = (s.name || '').trim(); if (s.break) { out.set(s.id, { title: name || 'Intermission', name: '' }); act++; n = 0; continue; }
    n++; const m = /^(?:act\s+(\w+)[\s,:.–-]*)?(?:scene\s+(\w+)|(\d+)\.(\d+\w*))(?![\w])[\s:.,–-]*(.*)$/i.exec(name), a = m?.[1] || m?.[3] || (acts ? act : null);
    out.set(s.id, { title: `${a ? `Act ${a}, ` : ''}Scene ${m?.[2] || m?.[4] || n}`, name: m ? m[5] : name });
  }
  return out;
}
/** What the show details screen says about a run: the act, the scene, what is next, and how long this part usually lasts.
    `past` is finished runs. The usual length is the middle one of them, so one odd run doesn't throw it off. */
export function showNow(run, past, steps) {
  const pos = nextStep(steps, run.at), marks = steps.filter(isPlace), been = steps.slice(0, pos).filter(isPlace), cur = been.at(-1), next = steps.slice(pos).find(isPlace)?.cues[0], { open } = runParts(run);
  const act = 1 + been.filter((s) => s.kind === 'break').length, planned = !!run.breakAt && cur?.kind === 'break' && runEntries(run).findLast((e) => e.event === 'break')?.id === cur.cues[0].id, loose = !!run.breakAt && !marks.some((s) => s.kind === 'break'), timed = !!run.breakAt && Number.isFinite(run.breakEnds);
  const titles = sceneTitles(marks.map((s) => ({ ...s.cues[0], break: s.kind === 'break' }))), state = planned || timed || loose ? 'break' : !marks.length ? 'show' : !cur ? 'preshow' : cur.kind === 'break' ? 'between' : 'scene', id = !cur ? 'preshow' : cur.cues[0].id;
  const lengths = past.map((r) => runParts(r).list.findLast((p) => p.id === id && (p.whole || !next))?.ms).filter((x) => x != null).sort((a, b) => a - b), m = lengths.length >> 1;
  const says = { show: { title: 'Show running' }, preshow: { title: 'Pre-Show Announcements' }, between: { title: `Act ${act}` }, break: planned ? titles.get(id) : { title: loose ? 'Intermission' : 'Break' }, scene: titles.get(id) }[state];
  return { startedAt: run.startedAt, by: run.by || null, state, title: says.title, name: says.name || '', from: state === 'break' ? run.breakAt : state !== 'between' && state !== 'show' && open?.id === id ? open.from : null,
    held: run.breakAt && state !== 'break' ? run.breakAt : null, back: timed ? run.breakEnds : null, mins: timed ? run.breakMins || null : null, next: next ? { ...titles.get(next.id), kind: next.kind } : null,
    usual: lengths.length ? Math.round(lengths.length % 2 ? lengths[m] : (lengths[m - 1] + lengths[m]) / 2) : null };
}

/** When the show began: START was pressed. */
export const runBegan = (run) => run?.startedAt || null;
const HEX = /^#[0-9a-f]{6}$/i, hex = (c, d) => (typeof c === 'string' && HEX.test(c) ? c : d);
/** Lines of text for the greenroom screen, with anything odd left out. */
export const cleanLines = (list) => (Array.isArray(list) ? list : []).filter((l) => typeof l?.text === 'string' && l.text.trim()).slice(0, 8).map((l) => ({ h: [1, 2, 3].includes(l.h) ? l.h : 1, text: l.text.trim().slice(0, 200), color: hex(l.color, '#ffffff') }));
/** The text on the greenroom screen, if any. It goes when the show starts: `run` is the latest one. */
export function boardNow(show, run, now = 0) {
  const b = show?.board, lines = cleanLines(b?.lines), began = runBegan(run), time = (v) => (Number.isFinite(v) ? v : null); if (!lines.length || (began && began >= (b.at || 0)) || (now && time(b.until) && now >= b.until)) return null;
  return { id: String(b.id || ''), lines, at: time(b.at), until: time(b.until), timer: time(b.timer) };
}
/** Sounds made by the site, and what on the screen can have one. */
export const SCREEN_SOUNDS = [['bell', 'Bell'], ['doorbell', 'Doorbell'], ['chime', 'Chime'], ['gong', 'Gong'], ['fanfare', 'Fanfare'], ['beeps', 'Beeps'], ['buzzer', 'Buzzer']];
export const SCREEN_EVENTS = [['text', 'New text on the screen', 'doorbell'], ['start', 'The show starts', 'none'], ['rest', 'Intermission starts', 'none'], ['m15', '15 minutes left', 'chime'], ['m10', '10 minutes left', 'chime'], ['m5', '5 minutes left', 'chime'], ['m2', '2 minutes left', 'none'], ['places', 'Intermission time is up', 'none'], ['timer', 'A countdown under your text ends', 'chime'], ['end', 'The show ends', 'none']];
/** How the greenroom screen is set up, with anything odd left out. */
export function screenLook(show) {
  const s = show?.screen || {}, words = (v, d) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 60) : d);
  return { start: hex(show?.boardLook?.start, '#1f8a57'), end: hex(show?.boardLook?.end, '#7a45c4'), startText: words(s.startText, 'The Show Has Started'), endText: words(s.endText, 'The Show Has Ended'), secs: [3, 5, 10, 15].includes(s.secs) ? s.secs : 3,
    mute: s.mute === true, by: s.by !== false, run: s.run !== false, next: s.next !== false, volume: Number.isFinite(s.volume) ? Math.min(100, Math.max(0, Math.round(s.volume))) : 100,
    sounds: Object.fromEntries(SCREEN_EVENTS.map(([k, , usual]) => [k, /^[\w-]{1,40}$/.test(s.sounds?.[k] || '') ? s.sounds[k] : usual])) };
}
/** Black or white, whichever is easier to read on a colour. */
export const inkOn = (c) => { const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(c.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18 ? '#101216' : '#ffffff'; };

/** Index of the next step to call. `at` is the last cue called, kept with its place so the answer
    survives cues being added, moved or deleted during a run. */
export function nextStep(steps, at) {
  if (!at) return 0;
  const i = steps.findIndex((s) => s.cues.some((c) => c.id === at.id));
  if (i >= 0) return i + 1;
  if (isPlace(at)) return Math.min(at.i ?? 0, steps.length);
  let j = steps.findIndex((s) => !isPlace(s) && byPlace(s.cues[0], { ...at, order: Infinity }) > 0);
  if (j < 0) j = steps.length;
  while (at.i != null && j > at.i && isPlace(steps[j - 1])) j--; // a scene waiting in between comes first
  return j;
}

const num = (n) => String(Math.round(n * 10) / 10);
export function describePos(p, unit) {
  const x = Math.abs(p.x) < 0.05 ? 'Centre' : `${num(Math.abs(p.x))} ${p.x > 0 ? 'SL' : 'SR'}`;
  return `${x}, ${num(p.y)} ${unit} up`;
}

export function clock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000)), p = (n) => String(n).padStart(2, '0');
  return `${Math.floor(s / 3600)}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`;
}

/** Pasted text to fixed pages, so a cue placed on page 3 stays on page 3. */
export function paginate(text, cols = 72, rows = 46) {
  const lines = [], pages = [[]];
  for (const raw of text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n')) {
    if (raw.includes('\f')) { lines.push(...raw.split('\f').flatMap((s, i) => (i ? ['\f', s] : [s]))); continue; }
    let rest = raw.trimEnd();
    while (rest.length > cols) {
      let cut = rest.lastIndexOf(' ', cols);
      if (cut <= rest.search(/\S/)) cut = cols;
      lines.push(rest.slice(0, cut));
      rest = rest.slice(cut).trimStart();
    }
    lines.push(rest);
  }
  for (const l of lines) {
    if (l === '\f' || pages[pages.length - 1].length >= rows) pages.push([]);
    if (l !== '\f') pages[pages.length - 1].push(l);
  }
  return pages;
}

export const csv = (rows) => rows.map((r) => r.map((v) => {
  let s = String(v ?? '');
  if (/^[=+@-]/.test(s)) s = "'" + s; // spreadsheets run cells that start like formulas
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}).join(',')).join('\r\n');

/* ----- page numbers -----
   Pages are stored by their place in the PDF. `first` is the PDF page people call page 1. */
export const pageRef = (n, first = 1) => (!n ? 'Pre-show' : n >= first ? `p. ${n - first + 1}` : `front ${n}`);
export const pageName = (n, first = 1) => (n >= first ? `Page ${n - first + 1}` : `Front ${n}`);
export function pageRange(a, b, first = 1) {
  if (!a) return '';
  return b && b > a ? (a >= first ? `pp. ${a - first + 1}–${b - first + 1}` : `${pageRef(a, first)} to ${pageRef(b, first)}`) : pageRef(a, first);
}

/* ----- styled text -----
   Added text is plain, plus `fmt`: stretches [{ s, e, color?, size? }] that differ from the box's own colour and size. */
const spread = (len, fmt) => { const a = Array.from({ length: len }, () => ({})); for (const f of fmt || []) for (let i = Math.max(0, f.s); i < Math.min(len, f.e); i++) a[i] = { color: f.color, size: f.size }; return a; };
export function gather(styles) {
  const out = [];
  styles.forEach(({ color, size }, i) => {
    if (!color && !size) return;
    const l = out.at(-1);
    if (l && l.e === i && l.color === color && l.size === size) l.e++;
    else out.push({ s: i, e: i + 1, ...(color ? { color } : {}), ...(size ? { size } : {}) });
  });
  return out;
}
/** Style part of the text. `change` gets each character's own style and returns what to change. */
export const restyle = (len, fmt, s, e, change) => gather(spread(len, fmt).map((x, i) => (i >= s && i < e ? { ...x, ...change(x) } : x)));
export const scaleFmt = (fmt, k) => (fmt || []).map((f) => (f.size ? { ...f, size: Math.max(4, Math.round(f.size * k * 10) / 10) } : f));
/** Keep styles on their words when the plain text is edited elsewhere. */
export function refit(was, now, fmt) {
  if (!fmt?.length) return [];
  let a = 0; while (a < was.length && a < now.length && was[a] === now[a]) a++;
  let b = 0; while (b < was.length - a && b < now.length - a && was[was.length - 1 - b] === now[now.length - 1 - b]) b++;
  const old = spread(was.length, fmt), fill = old[a - 1] || old[a] || {};
  return gather([...old.slice(0, a), ...Array.from({ length: now.length - a - b }, () => fill), ...old.slice(was.length - b)]);
}
/** Lines of { t, color, size } pieces, each line with its tallest size. */
export function textLines(m) {
  const text = String(m.text || ''), base = m.size || 14, st = spread(text.length, m.fmt), lines = [{ parts: [], max: 0 }];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\n') { lines.push({ parts: [], max: 0 }); continue; }
    const l = lines.at(-1), color = st[i].color || m.color, size = st[i].size || base, p = l.parts.at(-1);
    if (p && p.color === color && p.size === size) p.t += text[i]; else l.parts.push({ t: text[i], color, size });
    l.max = Math.max(l.max, size);
  }
  for (const l of lines) l.max ||= base;
  return lines;
}
/** Height of a text box in points. */
export const textTall = (m) => textLines(m).reduce((n, l) => n + l.max * TEXT_LINE, 0);

/** Today's date, such as 2027-01-03. A day turns over at 4 in the morning, so a late show stays on its own day. */
export function dateKey(now = Date.now()) { const d = new Date(now); if (d.getHours() < 4) d.setDate(d.getDate() - 1); return ymd(d); }
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const dayAt = (date, time) => new Date(`${date}T${time}`).getTime();
export function nextDate(date) { const d = new Date(date + 'T12:00'); d.setDate(d.getDate() + 1); return ymd(d); }
export const dayName = (date) => new Date(date + 'T12:00').toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
/** When a day's To-Do list starts and ends. Days made before lists had times of their own only have the time of the show. */
export const listTimes = (d) => (Number.isFinite(d.endAt) ? { start: d.startAt, end: d.endAt } : { start: (d.at || 0) - 3600e3, end: (d.at || 0) + 4 * 3600e3 });
export const sortDays = (days) => days.slice().sort((a, b) => a.date.localeCompare(b.date) || listTimes(a).start - listTimes(b).start || (a.id < b.id ? -1 : 1));
/** Days whose list belongs to today: dated today, or still running past midnight. */
export const todayDays = (days, now = Date.now()) => sortDays(days).filter((d) => { const { start, end } = listTimes(d); return d.date === dateKey(now) || (start <= now && now <= end); });
/** The day being worked now: the list that is on, or else the next one today, or else the last. */
export function currentDay(days, now = Date.now()) { const today = todayDays(days, now); return today.findLast((d) => listTimes(d).start <= now && now <= listTimes(d).end) || today.find((d) => listTimes(d).start > now) || today.at(-1) || null; }
const HOUR = 3600e3;
/** When a part of the list opens and closes, for shows that only let jobs be ticked while they are happening.
    `went` is what the run did, kept on the day by the server, and `open` is what someone opened by hand. */
export function partTimes(day, when) {
  const { start, end } = listTimes(day), w = day.went || {}, hand = day.open?.[when], ran = when === 'pre' ? Math.min(start, w.on || Infinity) : when === 'mid' ? w.mid || w.post : w.post;
  const opens = Math.min(...[ran, hand].filter((t) => t > 0)); // Infinity when it hasn't happened
  return { opens, closes: Math.max(end, w.post ? w.post + HOUR / 2 : w.on ? w.on + 12 * HOUR : 0, hand >= end ? hand + 2 * HOUR : 0) };
}
export const partOpen = (day, when, now = Date.now()) => { const { opens, closes } = partTimes(day, when); return opens <= now && now <= closes; };
/** What a run did, to keep on its day. With an intermission on the script, only that break counts as intermission. */
export function wentOf(runId, run, had, marked) {
  if (!run?.startedAt) return had?.run === runId ? null : had || null;
  if (had && had.run !== runId && had.on > run.startedAt) return had;
  const breaks = runEntries(run).filter((e) => e.event === 'break' && (!marked || e.id)), mid = breaks[0]?.at || (!marked && run.breakAt) || (had?.run !== runId && had?.mid) || null;
  return { run: runId, on: run.startedAt, mid, post: run.endedAt || null };
}
/** The list a job is on: a day's, or a usual list. Jobs from before there were days are the usual list for performances. */
export const jobDay = (job) => job.day || 'perf';
export const jobFor = (job, userId, people = []) => { const roles = people.find((p) => p.id === userId)?.roles || []; return (job.who || []).some((w) => (w.t === 'u' ? w.id === userId : roles.includes(w.id))); };

/** Each call of a practice run, in seconds from the start of the recording, beside the right time if there is one. */
export function practiceRows(run, steps, right = {}) {
  const at = new Map(runEntries(run).filter((e) => e.kind !== 'event').map((e) => [e.id, (e.at - (run.base || run.startedAt)) / 1000]));
  return steps.filter((s) => s.kind !== 'timer' && s.kind !== 'break').map((step) => { const id = step.cues[0].id, secs = at.get(id) ?? null, r = right[id] ?? null; return { id, step, kind: step.kind, secs, right: r, diff: secs == null || r == null ? null : secs - r }; }).filter((r) => r.secs != null || r.right != null);
}

/* ---------- blocking: charts that belong to script pages, numbers and text ---------- */
/** The numbers offered under the script: every 5, and the 2s and 7s between. They start again on each page. */
export const TRAY = Array.from({ length: 41 }, (_, i) => i).filter((n) => n && (n % 5 === 0 || n % 5 === 2));
export const FONTS = [['Arial, Helvetica, sans-serif', 'Arial'], ['Verdana, Geneva, sans-serif', 'Verdana'], ['"Trebuchet MS", Tahoma, sans-serif', 'Trebuchet'], ['"Arial Narrow", "Barlow Condensed", sans-serif', 'Narrow'], ['Impact, "Arial Black", sans-serif', 'Impact'], ['Georgia, serif', 'Georgia'], ['"Times New Roman", Times, serif', 'Times'], ['"Courier New", Courier, monospace', 'Typewriter'], ['"Comic Sans MS", "Comic Neue", cursive', 'Comic Sans'], ['"Bradley Hand", "Segoe Print", "Brush Script MT", cursive', 'Handwriting']];
export const numLook = (show) => ({ color: '#ffffff', border: '#1f2529', ink: '#1f2529', size: 11, line: 1.2, font: FONTS[0][0], ...show?.numLook });
export const noteLook = (show) => ({ color: '#1f2529', size: 11, font: FONTS[0][0], ...show?.noteLook });
/** A chart without a name of its own goes by its script page. */
export const chartName = (c, first = 1) => c?.name || (c?.page ? pageName(c.page, first) : 'Chart');
/** What a person types for a script page, as a page of the PDF, and back. */
export const typedPage = (v, first = 1) => { const n = Math.round(Number(v)); return String(v).trim() && Number.isFinite(n) && n + first - 1 >= 1 ? n + first - 1 : null; };
export const shownPage = (page, first = 1) => (page ? page - first + 1 : '');
export const chartsOn = (charts, page) => charts.filter((c) => c.page === page);
/** Where a new chart for this page goes among the others: after the last one for this page or before it. */
export function pageOrder(charts, page) {
  const at = charts.findLastIndex((c) => c.page && c.page <= page), next = at < 0 ? charts.findIndex((c) => c.page > page) : at + 1;
  return at < 0 && next < 0 ? between(charts.at(-1)?.order, null) : between(charts[at < 0 ? next - 1 : at]?.order, charts[next]?.order);
}
/** The chart a script page starts with: empty, on the show's own PDF. With no PDF for the whole show, it uses the nearest earlier page's. */
export function blankPage(charts, page, show) {
  const own = show.planFile ? null : (charts.findLast((c) => c.page && c.page < page && c.plan?.file) || charts.find((c) => c.page && c.plan?.file))?.plan;
  return { id: null, page, ...(own ? { plan: own } : {}) };
}
/** Words broken into lines no wider than `max`. `wide` measures text. */
export function wrapWords(text, max, wide) {
  const out = [];
  for (const row of String(text || '').split('\n')) {
    let line = '';
    for (const word of row.split(/(?<=\s)/)) {
      if (line && wide((line + word).trimEnd()) > max) { out.push(line.trimEnd()); line = ''; }
      line += word;
      while (line.length > 1 && wide(line.trimEnd()) > max) { let n = line.length - 1; while (n > 1 && wide(line.slice(0, n)) > max) n--; out.push(line.slice(0, n)); line = line.slice(n); }
    }
    out.push(line.trimEnd());
  }
  return out;
}
