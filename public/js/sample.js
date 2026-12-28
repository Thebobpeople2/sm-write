// A short original scene, so there is something to try before importing a real script.
import { saveFile } from './store.js';
import { uid, paginate, HIGHLIGHTS, FONTS } from './logic.js';
const TEXT = `THE LAST FERRY

ACT ONE, SCENE ONE

A ferry terminal at dusk. A long bench, centre. A ticket booth, stage
right, with its shutter down. Gulls, distant. MARGUERITE sits on the
bench with a suitcase.

                         MARGUERITE
          Six forty. It was always six forty.

(A ship's horn. The booth light snaps on. TOBIAS raises the shutter.)

                         TOBIAS
          We're closed.

                         MARGUERITE
          Your light's on.

                         TOBIAS
          The light is for me.

(IVY and SAM run on from stage left, soaked through.)

                         IVY
          Tell me it hasn't gone!

                         SAM
          She means the boat.

                         TOBIAS
          I know what she means.

(Thunder. The terminal lights flicker and go out.)

                         MARGUERITE
          Well. Now nobody's closed.
\fACT ONE, SCENE TWO

(Moments later. TOBIAS lights a storm lantern and carries it to the
bench. The others gather around it.)

                         SAM
          How long do we wait?

                         TOBIAS
          Until it's morning, or until it's a boat.

(MARGUERITE opens the suitcase. Warm light spills out of it.)

                         IVY
          What have you got in there?

                         MARGUERITE
          Six forty.

(The horn again, very close. They all stand and look out front.)

                         ALL
          There.

(Blackout.)`;
export async function sampleOps(showId, depts) {
  const fileId = await saveFile(showId, new Blob([TEXT]), 'text/plain'), D = Object.fromEntries(depts.map((d) => [d.code, d.id])), ops = [], add = (type, patch) => { const id = uid(); ops.push({ id, type, patch }); return id; };
  add('script', { fileId, format: 'text', name: 'The Last Ferry', order: 1 });
  const [m, t, i, s] = [['Marguerite', '#7a45c4'], ['Tobias', '#0f7f86'], ['Ivy', '#d9730d'], ['Sam', '#2563c9']].map(([name, color], n) => add('performer', { name, color, order: n + 1 }));
  const bench = add('piece', { name: 'Bench', w: 8, d: 2, shape: 'box', color: '#8b7355', order: 1 }), booth = add('piece', { name: 'Booth', w: 6, d: 5, shape: 'box', color: '#5b6770', order: 2 });
  const set = { ['s:' + bench]: { x: 0, y: 12, r: 0 }, ['s:' + booth]: { x: -13, y: 17, r: -20 } }, pos = (o) => Object.fromEntries(Object.entries(o).map(([k, [x, y]]) => ['p:' + k, { x, y }]));
  const c1 = add('chart', { name: 'Top of show', scene: '1.1', order: 1, ...set, ...pos({ [m]: [2, 10], [t]: [-13, 17] }) });
  const c2 = add('chart', { name: 'Ivy and Sam arrive', scene: '1.1', page: 1, order: 2, 't:a': { x: -19, y: 27, w: 190, n: '5', text: 'Ivy leads, Sam two steps behind', size: 13, color: '#1f2529', font: FONTS[0][0] }, ...set, ...pos({ [m]: [2, 10], [t]: [-10, 13], [i]: [9, 9], [s]: [12, 12] }) });
  const c3 = add('chart', { name: 'Around the lantern', scene: '1.2', order: 3, notes: 'Everyone inside the lantern special.', ...set, ...pos({ [m]: [0, 9], [t]: [-3, 8], [i]: [3, 8], [s]: [5, 11] }) });
  // Find words on the laid-out page, using the same measurements the text renderer draws with.
  const pages = paginate(TEXT), lh = 0.86 / 46, cw = 0.8 / 72;
  const find = (words) => { for (const [p, lines] of pages.entries()) { const n = lines.findIndex((l) => l.includes(words)); if (n >= 0) return { page: p + 1, x: 0.11 + lines[n].indexOf(words) * cw, y: 0.07 + (n + 0.86) * lh, w: words.length * cw, h: lh * 0.98 }; } };
  [['THE LAST FERRY', 'end', 'standby', 'LxQ', '1–2', 'and SQ 1'], ['A ferry terminal at dusk.', 'box', 'cue', 'LxQ', '1', 'Dusk state', c1], ['Gulls, distant.', 'box', 'cue', 'SQ', '1', 'Gulls', null, true],
    ["A ship's horn.", 'box', 'cue', 'SQ', '2', 'Horn'], ['The booth light snaps on.', 'box', 'cue', 'LxQ', '2', 'On the horn', null, true],
    ['Thunder.', 'box', 'cue', 'SQ', '3', 'Thunder', c2], ['lights flicker and go out.', 'box', 'cue', 'LxQ', '3', 'Flicker to black'], ['TOBIAS lights a storm lantern', 'box', 'cue', 'LxQ', '4', 'Lantern special', c3],
    ['opens the suitcase.', 'box', 'cue', 'LxQ', '5', 'Suitcase glow, as the lid lifts'], ['Six forty.', 'end', 'standby', 'LxQ', '6', 'and SQ 4'], ['The horn again, very close.', 'box', 'cue', 'SQ', '4', 'Horn, close'], ['There.', 'end', 'cue', 'LxQ', '6', 'Blackout on “There”']]
    .forEach(([words, shape, kind, d, number, text, chartId, joined], n) => {
      // Search page 2 only for lines that belong there.
      const at = n === 9 ? { ...find('Six forty.'), page: 2, y: 0.07 + (pages[1].findIndex((l) => l.includes('Six forty.')) + 0.86) * lh } : find(words);
      add('cue', { ...at, ...(shape === 'end' ? { x: at.x + at.w, w: null } : {}), shape, kind, dept: d && D[d], number, text, order: n, ...(chartId ? { chartId } : {}), ...(joined ? { joined } : {}) });
    });
  const hl = find('The light is for me.');
  add('mark', { ...hl, y: hl.y - hl.h, kind: 'highlight', dept: D.LxQ, color: HIGHLIGHTS[0][1], order: 1 });
  add('mark', { kind: 'text', dept: D[''], page: 1, x: 0.6, y: hl.y - 0.03, text: 'Pause for the laugh', size: 18, color: '#c9372c', order: 2 });
  const cross = find('(IVY and SAM run on from stage left, soaked through.)'); add('mark', { kind: 'num', n: '5', dept: 'note', page: 1, x: cross.x + cross.w + 0.03, y: cross.y - cross.h / 2, order: 3 });
  [['1.1 The terminal', 1], ['1.2 The lantern', 2]].forEach(([name, page], n) => add('scene', { name, page, order: n + 1 }));
  ops.push({ id: showId, type: 'show', patch: { marginL: 0.25 } }); // this script's text starts too far left to leave room for cues
  return ops;
}
