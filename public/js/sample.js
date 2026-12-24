// A short original scene, so there is something to try before importing a real script.
import { saveFile } from './store.js';
import { uid } from './logic.js';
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
  const c2 = add('chart', { name: 'Ivy and Sam arrive', scene: '1.1', order: 2, ...set, ...pos({ [m]: [2, 10], [t]: [-10, 13], [i]: [9, 9], [s]: [12, 12] }) });
  const c3 = add('chart', { name: 'Around the lantern', scene: '1.2', order: 3, notes: 'Everyone inside the lantern special.', ...set, ...pos({ [m]: [0, 9], [t]: [-3, 8], [i]: [3, 8], [s]: [5, 11] }) });
  const row = (n) => 0.07 + (n + 0.4) * (0.86 / 46);
  [[1, 3, 'standby', 'LX', '1–2', 'and SND 1'], [1, 4, 'cue', 'LX', '1', 'Dusk state', c1], [1, 5, 'cue', 'SND', '1', 'Gulls', null, true], [1, 11, 'cue', 'SND', '2', 'Horn'], [1, 11.4, 'cue', 'LX', '2', 'Booth light, on the horn', null, true], [1, 22, 'note', null, '', 'Ivy leads, Sam two steps behind', c2], [1, 33, 'cue', 'SND', '3', 'Thunder'], [1, 33.5, 'cue', 'LX', '3', 'Flicker to black'],
    [2, 2, 'cue', 'LX', '4', 'Lantern special', c3], [2, 11, 'cue', 'LX', '5', 'Suitcase glow, as the lid lifts'], [2, 17, 'standby', 'LX', '6', 'and SND 4'], [2, 19, 'cue', 'SND', '4', 'Horn, close'], [2, 24, 'cue', 'LX', '6', 'Blackout on “There”']]
    .forEach(([page, r, kind, d, number, text, chartId, joined], n) => add('cue', { page, y: row(r), x: 0.94, kind, dept: d && D[d], number, text, order: n, ...(chartId ? { chartId } : {}), ...(joined ? { joined } : {}) }));
  return ops;
}
