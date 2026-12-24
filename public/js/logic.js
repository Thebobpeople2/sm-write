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
  if (cue.kind === 'scene') return cue.name;
  const d = depts.get(cue.dept), words = [d ? d.code : '?', cue.number].filter(Boolean).join(' ') || d?.name || 'Cue';
  return cue.kind === 'standby' ? `Stby ${words}` : words;
}

export const HIGHLIGHTS = [['Yellow', '#ffe14d'], ['Green', '#8fe36b'], ['Blue', '#7fd0ff'], ['Pink', '#ff9ecb'], ['Orange', '#ffb866'], ['Purple', '#c9a6ff']];
export const TEXT_LINE = 1.25; // line height of added text, in font sizes
/** Added text is sized in points on a page 612 points wide, so it scales with zoom and print. */
export const textHeight = (m, ratio) => ((m.size || 14) / 612) * TEXT_LINE * String(m.text || ' ').split('\n').length / ratio;

/** Layers a person has hidden: layer ids, plus 'note' for Blocking and 'none' for old marks on no layer. Standbys, text and highlights follow their layer. */
export function isVisible(rec, hidden) {
  return !hidden.has(rec.kind === 'note' ? 'note' : rec.dept || 'none');
}

/** Things the caller says, in order. A cue marked `joined` goes on the same GO as the one above it. */
export function buildSteps(cues) {
  const steps = [];
  for (const c of cues.filter((x) => x.kind !== 'note').sort(byPlace)) {
    const last = steps[steps.length - 1];
    if (c.joined && last && last.kind === c.kind) last.cues.push(c);
    else steps.push({ kind: c.kind, cues: [c] });
  }
  return steps;
}

/** Deleting the first cue of a joined call must not hand the rest of it to the call before. */
export function deleteCueOps(cues, id) {
  const next = buildSteps(cues).find((s) => s.cues[0].id === id)?.cues[1];
  return [{ id, type: 'cue', deleted: true }, ...(next ? [{ id: next.id, type: 'cue', patch: { joined: false } }] : [])];
}

/** Calling by scene uses the same machinery: each scene is one step, in list order. */
export const sceneSteps = (scenes) => scenes.slice().sort(byOrder).map((s) => ({ kind: 'scene', cues: [{ id: s.id, kind: 'scene', name: s.name, page: 0, y: s.order, order: 0, goto: s.page }] }));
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

/** Index of the next step to call. `at` is the last cue called, kept with its place so the answer
    survives cues being added, moved or deleted during a run. */
export function nextStep(steps, at) {
  if (!at) return 0;
  const i = steps.findIndex((s) => s.cues.some((c) => c.id === at.id));
  if (i >= 0) return i + 1;
  const j = steps.findIndex((s) => byPlace(s.cues[0], { ...at, order: Infinity }) > 0);
  return j < 0 ? steps.length : j;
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
