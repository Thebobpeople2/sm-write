// Looks for slips in the cues: missing standbys, numbers that don't match, numbers out of order. Pure: tested in test/logic.test.js.
import { cueLabel } from './logic.js';

export const RULES = {
  nostby: 'No standby', late: 'Standby comes after the cue', differs: "Doesn't match its standby", nocue: 'Standby with no cue', leftover: 'On standby but never called',
  twice: 'Number repeated in one cue', dup: 'Number used twice', order: 'Number out of order', empty: 'No number or name',
};
const SKIP = new Set(['and', 'stby', 'standby', 'to', 'the', 'q']), SAME = { bo: 'blackout' };

/** What a label calls: numbers and names, each with its layer and arrow. "8, 9 ↑ & SQ Phone" is three things. */
export function tokens(text, dept, names, needName = false) {
  const out = []; let cur = dept, known = !needName, fresh = true, words = [], numbered = false, since = 0;
  const endWords = () => { if (words.length && !numbered && known) out.push({ d: cur, w: words.join(' ') }); words = []; };
  for (const [, word, from, to, arrow, sep] of String(text || '').matchAll(/([A-Za-z]+)|(\d+(?:\.\d+)?)(?:\s*[–-]\s*(\d+(?:\.\d+)?))?|([↑↓]+)|([&,])/g)) {
    if (sep) { endWords(); numbered = false; fresh = true; continue; }
    if (arrow) { endWords(); for (const t of out.slice(since)) t.a = arrow[0]; since = out.length; continue; }
    if (from) { if (known) { const a = Number(from), b = to && Number(to) > a && Number(to) - a < 40 ? Number(to) : a; for (let n = a; n <= b; n++) out.push({ d: cur, n: String(n) }); } numbered = true; words = []; fresh = false; continue; }
    const w = word.toLowerCase();
    if (fresh && names.has(w)) { endWords(); cur = names.get(w); known = true; numbered = false; fresh = false; continue; }
    if (SKIP.has(w)) { if (w === 'and') { endWords(); numbered = false; fresh = true; } continue; }
    words.push(SAME[w] || w); fresh = false;
  }
  endWords();
  return out;
}
const key = (t) => `${t.d}:${t.n ?? 'w:' + t.w}`, say = (list) => [...new Set(list.map((t) => t.n ?? t.w))].join(', ');

/** cues in script order. Gives [{ id, rule, msg, ignored }]. A cue remembers what was ignored as `ok:<rule>`, by its wording, so a new problem shows up again. */
export function checkCues(cues, depts) {
  const names = new Map(), issues = [], add = (c, rule, msg) => { const had = issues.find((x) => x.id === c.id && x.rule === rule); if (had) had.msg += ' ' + msg; else issues.push({ id: c.id, rule, msg }); }, byId = new Map(cues.map((c) => [c.id, c]));
  for (const d of depts.values()) for (const n of [d.name, d.code]) if (n && /^[A-Za-z]+$/.test(n)) { const l = n.toLowerCase(); for (const v of [l, l.replace(/s$/, ''), l.replace(/^(lx|sq|rail|fly)q$/, '$1')]) names.set(v, d.id); }
  const called = cues.filter((c) => (c.kind === 'cue' || c.kind === 'standby') && !(c.plain && !c.page)), has = new Map();
  for (const c of called) has.set(c.id, [...tokens(c.number, c.dept, names), ...(c.kind === 'standby' ? tokens(c.text, c.dept, names, true) : [])]);
  // A layer that never uses standbys isn't told off for it.
  const standsBy = new Set(called.filter((c) => c.kind === 'standby').flatMap((c) => has.get(c.id).map((t) => t.d)));
  // Pair each thing called with its standby: first one above it, then one just below it, then one above with the other arrow.
  const at = new Map(called.map((c, i) => [c.id, i])), stby = [], go = [];
  for (const c of called) {
    const ts = has.get(c.id);
    if (!ts.length) { if (!String(c.number || '').trim()) add(c, 'empty', depts.get(c.dept)?.code ? 'It has no number.' : 'It has no name.'); continue; }
    const seen = new Set(), again = ts.filter((t) => seen.has(key(t)) || !seen.add(key(t))), once = ts.filter((t) => !again.includes(t));
    if (again.some((t) => t.n)) add(c, 'twice', `${say(again.filter((t) => t.n))} is in it twice.`);
    if (c.kind === 'standby') stby.push(...once.map((t) => ({ c, t, i: at.get(c.id) }))); else if (standsBy.has(c.dept)) go.push(...once.map((t) => ({ c, t, i: at.get(c.id) })));
  }
  const same = (a, b) => a.d === b.d && (a.n ? a.n === b.n : !!b.w && (a.w.includes(b.w) || b.w.includes(a.w))), agree = (a, b) => !a.a || !b.a || a.a === b.a, near = (g, s) => Math.abs(g.c.page - s.c.page) <= 3;
  const pair = (how, ok) => { for (const g of go) if (!g.how) { const list = stby.filter((s) => !s.used && same(g.t, s.t) && ok(g, s)), s = how === 'late' ? list[0] : list.at(-1); if (s) { s.used = true; g.how = how; } } };
  pair('ok', (g, s) => s.i < g.i && near(g, s) && agree(g.t, s.t));
  pair('late', (g, s) => s.i > g.i && s.c.page === g.c.page && agree(g.t, s.t));
  pair('turned', (g, s) => s.i < g.i && near(g, s));
  const by = (list) => { const m = new Map(); for (const x of list) m.set(x.c, [...(m.get(x.c) || []), x]); return m; };
  for (const [c, list] of by(go)) {
    const of = (how) => list.filter((g) => g.how === how).map((g) => g.t), missing = of(undefined), late = of('late'), turned = of('turned');
    if (missing.length === list.length) add(c, 'nostby', 'Nothing puts it on standby first.');
    else if (missing.length) add(c, 'differs', `${say(missing)} ${missing.length > 1 ? 'were' : 'was'} not on standby.`);
    if (turned.length) add(c, 'differs', `The standby has the arrow the other way for ${say(turned)}.`);
    if (late.length) add(c, 'late', 'Its standby is below it on the page.');
  }
  for (const [c, list] of by(stby)) { const left = list.filter((s) => !s.used).map((s) => s.t); if (left.length === list.length) add(c, 'nocue', 'No cue follows it.'); else if (left.length) add(c, 'leftover', `${say(left)} ${left.length > 1 ? 'are' : 'is'} on standby but not called.`); }
  for (const d of depts.values()) {
    if (!d.code) continue;
    const list = called.filter((c) => c.kind === 'cue' && c.dept === d.id && !c.plain && /^\d+(\.\d+)?\s*[↑↓]*$/.test(c.number || '')).map((c) => ({ c, n: parseFloat(c.number) }));
    let ups = 0; list.forEach((x, i) => { if (i && x.n > list[i - 1].n) ups++; });
    if (list.length < 3 || ups < (list.length - 1) * 0.6) continue; // called by name or by mic, not in number order
    let was = null; const used = new Map();
    for (const x of list) {
      if (used.has(x.n)) add(x.c, 'dup', `${d.code} ${x.n} is used twice.`);
      else if (was && x.n < was.n) add(x.c, 'order', `It comes after ${cueLabel(was.c, depts)}.`);
      used.set(x.n, x.c); was = x;
    }
  }
  for (const x of issues) x.ignored = byId.get(x.id)['ok:' + x.rule] === x.msg;
  return issues.sort((a, b) => at.get(a.id) - at.get(b.id));
}
