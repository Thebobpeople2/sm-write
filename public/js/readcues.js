// Finds the cues someone has already typed onto a script PDF. Pure functions: tested in test/logic.test.js.
// A line is { t, x, y, w, h }: its words, left edge, bottom edge and size, as shares of the page.
const LAYER = [
  ['LxQ', /^(?:LxQ|LXQ|LQ)\s?(?=[\d.])/, true], ['SQ', /^SQ\s*(?=\S)/, true],
  ['Mics', /^Mics?\.?\s*\d/i], ['', /^Fairy L[xX]\b/], ['LxQ', /^L[xX]Q?\s+\S/],
  ['LxQ', /^(?:House (?:Up|Half|Down|Out|Lights?)|Spot(?: Zoom)?|Blackout)(?:\s*[↑↓]+)?$/i],
  ['Props', /^Props?Q?\s*\d/], ['Rigging', /^(?:Rig(?:ging)?|Fly|Rail|RQ|FQ)Q?\s*\d/],
];
const STBY = /^(?:stby|standby|stand by)\b\.?\s*/i;

/** What one label says, or null if it isn't a cue. `words` keeps the wording as it was typed. */
export function readLabel(raw) {
  const t = raw.replace(/\s+/g, ' ').trim(), standby = STBY.test(t), rest = t.replace(STBY, '');
  if (!rest || rest.length > 90) return null;
  const wait = !standby && /^(?:wait\s+|hold\s+)?(\d+)\s*(sec|min)(?:ond|ute)?s?\.?$/i.exec(rest);
  if (wait) return { kind: 'timer', code: '', number: '', text: '', secs: wait[1] * (/min/i.test(wait[2]) ? 60 : 1) };
  const hit = LAYER.find(([, re]) => re.test(rest)) || (standby && /^\d/.test(rest) && ['Mics']);
  if (!hit) return null;
  const [code, re, coded] = hit, kind = standby ? 'standby' : 'cue';
  if (!coded) return { kind, code, number: rest.replace(/\s*([↑↓]+)$/, ' $1'), plain: true, text: '' };
  const [number, ...text] = rest.replace(re, '').split(/\s*=\s*/);
  return { kind, code, number: number.replace(/\s*([↑↓]+)$/, ' $1').trim(), text: text.join(' = ') };
}

/** Labels that run over more than one line are put back together: "Stby Mics 8, 9, 12 &" then "13 ↑". */
function blocks(lines) {
  const out = [];
  for (const l of lines.slice().sort((a, b) => a.y - b.y || a.x - b.x)) {
    const above = out.filter((b) => { const gap = l.y - b.y; return gap > l.h * 0.4 && gap < l.h * 2.6 && l.x < b.x + b.w && b.x < l.x + l.w; }).sort((a, b) => b.y - a.y)[0];
    const goesOn = above && (/[&,]$/.test(above.t) ? !readLabel(l.t) || /^\d/.test(l.t) : /^&/.test(l.t));
    if (!goesOn) { out.push({ ...l, t: l.t.trim() }); continue; }
    const top = above.y - above.h, right = Math.max(above.x + above.w, l.x + l.w);
    above.t += ' ' + l.t.trim(); above.x = Math.min(above.x, l.x); above.w = right - above.x; above.y = l.y; above.h = l.y - top;
  }
  return out;
}

/** pages: one array of lines per page. Gives the cues in place, and the scenes that "Scene Change" notes divide the show into. */
export function readCues(pages) {
  const cues = [], turns = [];
  pages.forEach((lines, i) => {
    const page = i + 1, here = blocks(lines);
    for (const b of here) { const c = readLabel(b.t); if (c) cues.push({ ...c, page, x: b.x, y: b.y, w: b.w, h: b.h }); }
    if (here.some((b) => /^scene change\b/i.test(b.t))) turns.push({ page, rest: here.find((b) => /^(?:act \w+ )?intermission$/i.test(b.t)) });
  });
  const first = cues.find((c) => c.kind !== 'timer')?.page, scenes = [];
  if (first && turns.length) {
    scenes.push({ page: first });
    for (const t of turns) if (t.page > first && t.page < pages.length) {
      // After an intermission the next scene starts on the same page, at the first cue below that word.
      const after = t.rest && cues.findIndex((c) => c.page === t.page && c.y > t.rest.y && c.kind === 'cue' && !/house/i.test(c.number + c.text));
      scenes.at(-1).endPage = t.page;
      scenes.push(after >= 0 && t.rest ? { page: t.page, before: after } : { page: t.page + 1 });
    }
    scenes.at(-1).endPage = Math.max(scenes.at(-1).page, cues.at(-1).page);
  }
  return { cues, scenes, first };
}
