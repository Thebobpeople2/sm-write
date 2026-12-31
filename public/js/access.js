// What a role may see and change on a show. Used by the site and by the server, which has the last word.
export const AREAS = [
  ['script', 'Script, cues and scenes', ['Hidden', 'Can see', 'Can change']],
  ['charts', 'Stage charts', ['Hidden', 'Can see', 'Can change']],
  ['call', 'Calling the show', ['Hidden', 'Can follow along', 'Can call']],
  ['todo', 'To-Do lists', ['Hidden', 'Can do their jobs', 'Can also write the lists']],
  ['files', 'Files', ['Hidden', 'Can see', 'Can change']],
  ['team', 'Team list', ['Hidden', 'Can see']],
  ['chat', 'Show chat', ['Hidden', 'Can use']],
  ['settings', 'Show settings', ['Hidden', 'Can change']],
];
const make = (f) => Object.fromEntries(AREAS.map(([k, , levels]) => [k, f(k, levels.length - 1)]));
export const NOTHING = make(() => 0), EVERYTHING = make((k, top) => top), LOOK = make((k) => (k === 'settings' ? 0 : 1));
/** Only known areas, each at a level it has. */
export const readCan = (v) => make((k, top) => (Number.isInteger(v?.[k]) ? Math.min(top, Math.max(0, v[k])) : 0));
/** Someone with several roles gets the most that any of them gives. */
export const merge = (list) => make((k) => Math.max(0, ...list.map((c) => c[k] || 0)));
const same = (a, b) => AREAS.every(([k]) => a[k] === b[k]);
export const changes = (can) => ['script', 'charts', 'call', 'todo', 'files'].some((k) => can[k] > 1) || can.settings > 0;
export const full = (can) => ['script', 'charts', 'call', 'todo'].every((k) => can[k] > 1) && can.settings > 0;
/** A short name for a set of permissions, to notice when they change. */
export const scopeOf = (can) => AREAS.map(([k]) => can[k]).join('');
export const canWords = (can) => {
  if (same(can, EVERYTHING)) return 'Can change everything'; if (same(can, LOOK)) return 'Can see everything'; if (same(can, NOTHING)) return "Can't see anything yet";
  const at = (n) => AREAS.filter(([k, , l]) => (l.length > 2 ? can[k] === n : n === 1 && can[k])).map(([, name]) => name.split(',')[0]), see = at(1), change = at(2);
  return [change.length && `Can change: ${change.join(', ')}`, see.length && `Can use: ${see.join(', ')}`].filter(Boolean).join('. ');
};

const DRAWN = ['script', 'dept', 'cue', 'mark', 'scene'], STAGED = ['chart', 'piece', 'performer'];
/** The kinds of record someone is sent. Calling needs the script and its cues. */
export const readable = (can) => (Math.max(...Object.values(can)) < 1 ? [] : ['show', ...(can.script || can.call ? DRAWN : []), ...(can.charts ? STAGED : []), ...(can.call ? ['run'] : []), ...(can.call || can.todo ? ['day'] : []), ...(can.todo ? ['task'] : []), ...(can.files ? ['folder', 'file'] : [])]);
export const writable = (can, type) => (DRAWN.includes(type) ? can.script > 1 : STAGED.includes(type) ? can.charts > 1 : type === 'run' ? can.call > 1 : type === 'day' || type === 'task' ? can.todo > 1 : type === 'folder' || type === 'file' ? can.files > 1 : false);
/** What the Control Panel changes on the show's own record. */
export const screenKey = (k) => /^(board|boardLook|screen|(bp|snd):[\w-]{1,40})$/.test(k);
/** The show's own record holds settings of several kinds. */
export function showKey(can, k) {
  if (k === 'strict') return false; // the owner's alone
  if (/^(plan[A-Z]\w*|unit|width|depth|wing|token)$/.test(k)) return can.charts > 1;
  if (k === 'numLook') return can.charts > 1 || can.script > 1;
  if (k === 'quick' || screenKey(k)) return can.call > 1;
  if (k === 'noteLook') return can.charts > 1;
  if (k === 'marginL' || k === 'marginR') return can.script > 1;
  return k === 'guide' ? can.call > 1 : can.settings > 0;
}
