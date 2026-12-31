import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../public/js/logic.js';
import { readCues } from '../public/js/readcues.js';
import { checkCues } from '../public/js/checkcues.js';

const cue = (id, page, y, x = {}) => ({ id, page, y, kind: 'cue', dept: 'lx', ...x });

test('cue numbers follow on, or split the gap', () => {
  const cues = [cue('a', 1, 0.1, { number: '5' }), cue('b', 1, 0.5, { number: '6' }), cue('c', 2, 0.1, { number: '20' })];
  assert.equal(L.suggestNumber(cues, 'lx', { page: 3, y: 0 }), '21');
  assert.equal(L.suggestNumber(cues, 'lx', { page: 1, y: 0.3 }), '5.5');
  assert.equal(L.suggestNumber(cues, 'lx', { page: 1, y: 0.7 }), '7');
  assert.equal(L.suggestNumber(cues, 'snd', { page: 1, y: 0.7 }), '1');
});
test('steps group joined cues and skip notes', () => {
  const s = L.buildSteps([cue('c', 1, 0.3, { joined: true }), cue('a', 1, 0.1, { kind: 'standby' }), cue('b', 1, 0.2, { joined: true }), cue('n', 1, 0.25, { kind: 'note' })]);
  assert.deepEqual(s.map((x) => x.cues.map((c) => c.id)), [['a'], ['b', 'c']]);
});
test('the next cue survives edits during a run', () => {
  const cues = [cue('a', 1, 0.1), cue('b', 1, 0.5), cue('c', 2, 0.1)], at = cues[1];
  assert.equal(L.nextStep(L.buildSteps(cues), null), 0);
  assert.equal(L.nextStep(L.buildSteps(cues), at), 2);
  assert.equal(L.nextStep(L.buildSteps([cues[0], cues[2]]), at), 1);
  assert.equal(L.nextStep(L.buildSteps([cues[0]]), at), 1);
});
test('cues run in script order, and marks on the same words go together', () => {
  const box = (id, x, y, ly, o = {}) => cue(id, 1, y, { shape: 'box', w: 0.15, x, ly, ...o });
  // Three boxes drawn unevenly round one heading, as in a real script: their text decides the order.
  const three = [box('lx', 0.6, 0.3035, 0.30), box('mic', 0.601, 0.302, 0.33), box('fairy', 0.599, 0.3005, 0.36)], ids = (s) => s.map((x) => x.cues.map((c) => c.id).join('+'));
  assert.deepEqual(ids(L.buildSteps(three)), ['lx+mic+fairy']);
  assert.deepEqual(ids(L.buildSteps([...three.slice(0, 2), { ...three[2], joined: false }])), ['lx+mic', 'fairy']);
  assert.deepEqual(ids(L.buildSteps([box('right', 0.7, 0.500, 0.1), box('left', 0.2, 0.504, 0.9), box('below', 0.1, 0.52, 0.2)])), ['left', 'right', 'below']);
  const rest = [cue('p1', 1, 0.5), cue('p3a', 3, 0.1), cue('p3b', 3, 0.6), cue('p4', 4, 0.1)], sc = [{ id: 'S1', name: '1', order: 1, page: 1 }, { id: 'S2', name: '2', order: 2, page: 3 }, { id: 'S3', name: '3', order: 3, page: 9 }];
  assert.deepEqual(ids(L.buildSteps(rest, sc)), ['S1', 'p1', 'S2', 'p3a', 'p3b', 'p4', 'S3']);
  const moved = L.buildSteps(rest, [sc[0], { ...sc[1], before: 'p3b' }, sc[2]]); assert.deepEqual(ids(moved), ['S1', 'p1', 'p3a', 'S2', 'p3b', 'p4', 'S3']);
  const at = { ...rest[1], i: 2 }; assert.equal(L.nextStep(L.buildSteps(rest.filter((c) => c.id !== 'p3a'), [sc[0], { ...sc[1], before: 'p3b' }]), at), 2); // the waiting scene is not skipped
});
test('text pages keep every word', () => {
  const text = Array.from({ length: 300 }, (_, i) => `word${i}`).join(' ') + '\n' + 'x'.repeat(200) + '\nlast\fnew page';
  const pages = L.paginate(text, 40, 10);
  assert.ok(pages.every((p) => p.length <= 10 && p.every((l) => l.length <= 40)));
  assert.equal(pages.flat().join('').replace(/\s/g, ''), text.replace(/\s/g, ''));
  assert.deepEqual(pages.at(-1), ['new page']);
});
test('cue labels use the layer code, and plain words without one', () => {
  const d = new Map([['lx', { code: 'LxQ', name: 'Lights' }], ['o', { code: '', name: 'Other' }]]);
  assert.equal(L.cueLabel(cue('a', 1, 0, { number: '5 ↑' }), d), 'LxQ 5 ↑');
  assert.equal(L.cueLabel(cue('a', 1, 0, { number: '5', kind: 'standby' }), d), 'Stby LxQ 5');
  assert.equal(L.cueLabel(cue('a', 1, 0, { dept: 'o', number: 'Fairy Lx ↑' }), d), 'Fairy Lx ↑');
  assert.equal(L.cueLabel(cue('a', 1, 0, { dept: 'o' }), d), 'Other');
});
test('csv escapes quotes and formulas; positions read correctly', () => {
  assert.equal(L.csv([['a"b', '=1+1', 'x,y']]), `"a""b",'=1+1,"x,y"`);
  assert.equal(L.describePos({ x: -4, y: 6.04 }, 'ft'), '4 SR, 6 ft up');
  assert.equal(L.clock(3725000), '1:02:05');
});
test('hiding a layer hides its cues, standbys and tagged marks', () => {
  const v = (rec, ...h) => L.isVisible(rec, new Set(h));
  assert.equal(v({ kind: 'cue', dept: 'lx' }, 'snd'), true);
  assert.equal(v({ kind: 'standby', dept: 'lx' }, 'lx'), false);
  assert.equal(v({ kind: 'text', dept: 'note' }, 'note'), false);
  assert.equal(v({ kind: 'highlight', dept: 'lx' }, 'lx'), false);
  assert.equal(v({ kind: 'text' }, 'lx'), true);
  assert.equal(L.suggestNumber([cue('m', 1, 0.1, { number: '3, 4 & 11' })], 'lx', { page: 2, y: 0 }), '');
});
test('page numbers follow the chosen first page', () => {
  assert.deepEqual([L.pageRef(5, 5), L.pageRef(4, 5), L.pageName(7, 5), L.pageRange(5, 8, 5), L.pageRange(6, null, 5), L.pageRange(null, 3)], ['p. 1', 'front 4', 'Page 3', 'pp. 1–4', 'p. 2', '']);
});
test('part of a text box can have its own colour and size', () => {
  let f = L.restyle(11, [], 6, 11, () => ({ color: 'red' })); assert.deepEqual(f, [{ s: 6, e: 11, color: 'red' }]);
  f = L.restyle(11, f, 8, 11, () => ({ size: 30 })); assert.deepEqual(f, [{ s: 6, e: 8, color: 'red' }, { s: 8, e: 11, color: 'red', size: 30 }]);
  const m = { text: 'Hello\nthere', size: 10, color: 'black', fmt: L.restyle(11, [], 6, 9, () => ({ size: 20 })) }, l = L.textLines(m);
  assert.deepEqual(l.map((x) => [x.max, x.parts.map((p) => p.t)]), [[10, ['Hello']], [20, ['the', 're']]]); assert.equal(L.textTall(m), 37.5);
  assert.deepEqual(L.refit('Hello there', 'Hello, there', [{ s: 6, e: 11, color: 'red' }]), [{ s: 7, e: 12, color: 'red' }]);
  assert.deepEqual(L.refit('ab', '', [{ s: 0, e: 1, color: 'red' }]), []); assert.deepEqual(L.scaleFmt(m.fmt, 0.5), [{ s: 6, e: 9, size: 10 }]);
});
test('scenes step in order, and their lengths leave out breaks', () => {
  const steps = L.buildSteps([], [{ id: 'b', name: '1.2', order: 2 }, { id: 'a', name: '1.1', order: 1 }, { id: 'c', name: '2.1', order: 3, page: 9 }]);
  assert.deepEqual(steps.map((s) => L.cueLabel(s.cues[0], new Map())), ['1.1', '1.2', '2.1']);
  assert.equal(L.nextStep(steps, { id: 'a', page: 0, y: 1 }), 1);
  assert.equal(L.nextStep([steps[0], steps[2]], { id: 'b', kind: 'scene', i: 1 }), 1);
  const len = L.sceneLengths([{ key: 'x', at: 0, kind: 'scene' }, { key: 'b', at: 60, kind: 'event', event: 'break' }, { key: 'r', at: 90, kind: 'event', event: 'resume' }, { key: 'y', at: 100, kind: 'scene' }], 150);
  assert.deepEqual([...len], [['x', 70], ['y', 50]]);
});
test('cues grouped by hand are called together, whatever their layer or place', () => {
  const ids = (s) => s.map((x) => x.cues.map((c) => c.id).join('+')), cs = [cue('a', 1, 0.1, { group: 'g' }), cue('b', 1, 0.3), cue('c', 1, 0.5, { group: 'g', dept: 'snd' }), cue('d', 1, 0.7, { joined: true }), cue('s', 2, 0.1, { kind: 'standby', group: 'g' })];
  assert.deepEqual(ids(L.buildSteps(cs)), ['a+c+d', 'b', 's']);
  assert.deepEqual(ids(L.buildSteps(cs.filter((c) => c.id !== 'a'))), ['b', 'c+d', 's']); // losing the first keeps the rest together
  assert.equal(L.nextStep(L.buildSteps(cs), { ...cs[2], i: 0 }), 1);
  assert.deepEqual(L.textColors([{ color: '#9B00F0' }, { color: '#c9372c' }]).slice(0, 3), ['#1f2529', '#9b00f0', '#c9372c']);
});
test('cues typed on a script are read, with wrapped labels and scenes', () => {
  const at = (...rows) => rows.map((t, i) => (Array.isArray(t) ? { t: t[0], x: 0.03, y: 0.05 + i * 0.05 - 0.03, w: 0.2, h: 0.014 } : { t, x: 0.03, y: 0.05 + i * 0.05, w: 0.2, h: 0.014 }));
  const r = readCues([at('A cover'), at('LxQ 5 ↑', 'Stby Mics 8, 9, 12 &', ['13 ↑'], 'LxQ33 = House Down', 'The Mic is on the sq table.'), at('SQ Phone', 'Mics 8 & 12 ↓', ['& 3, 4 ↑'], 'Scene Change', '1. LxQ 10 ↓'), at('Fairy Lx↓', 'Scene Change', 'INTERMISSION', 'LxQ 32 = House Half', 'Lx Up ↑'), at('Stby 11 ↓'), at('An advert')]);
  assert.deepEqual(r.cues.map((c) => [c.page, c.kind, c.code, c.number, c.text]), [[2, 'cue', 'LxQ', '5 ↑', ''], [2, 'standby', 'Mics', 'Mics 8, 9, 12 & 13 ↑', ''], [2, 'cue', 'LxQ', '33', 'House Down'], [3, 'cue', 'SQ', 'Phone', ''], [3, 'cue', 'Mics', 'Mics 8 & 12 ↓ & 3, 4 ↑', ''], [4, 'cue', '', 'Fairy Lx ↓', ''], [4, 'cue', 'LxQ', '32', 'House Half'], [4, 'cue', 'LxQ', 'Lx Up ↑', ''], [5, 'standby', 'Mics', '11 ↓', '']]);
  assert.equal(r.first, 2); assert.deepEqual(r.scenes, [{ page: 2, endPage: 3 }, { page: 4, endPage: 4 }, { page: 4, before: 7, endPage: 5 }]);
  assert.deepEqual(readCues([at('MARGUERITE', 'House lights were low.', 'Spot the dog!')]).cues, []);
});
test('countdown times are read, and one starts with the GO above it', () => {
  assert.deepEqual([20, 1, 60, 80, 120, 121, 3600, 3661, 5400].map(L.timeWords), ['20 seconds', '1 second', '1 minute', '1 minute and 20 seconds', '2 minutes', '2 minutes and 1 second', '1 hour', '1 hour, 1 minute and 1 second', '1 hour and 30 minutes']);
  for (const s of [1, 20, 60, 80, 121, 3661, 5400]) assert.deepEqual(L.parseTimer(`Fog ${L.timeWords(s)}`), { secs: s, label: 'Fog' });
  assert.deepEqual(['1 minutes and 20 seconds', '1 min 20 sec', '1m20s', 'Act 2 go 20 seconds', '5th 3', '2 minutes to places'].map(L.parseTimer), [{ secs: 80, label: '' }, { secs: 80, label: '' }, { secs: 80, label: '' }, { secs: 20, label: 'Act 2 go' }, { secs: 3, label: '5th' }, { secs: 120, label: 'to places' }]);
  assert.deepEqual(['25', '1:30', 'WAIT 25 SECONDS', '2 min Curtain', 'x', '0'].map(L.parseTimer), [{ secs: 25, label: '' }, { secs: 90, label: '' }, { secs: 25, label: '' }, { secs: 120, label: 'Curtain' }, null, null]);
  for (const [c, want] of [[{ secs: 20 }, 'WAIT 20 SECONDS'], [{ secs: 80 }, 'WAIT 1 MINUTE AND 20 SECONDS'], [{ secs: 3, number: 'Curtain' }, 'WAIT 3 SECONDS, Curtain']]) { const said = L.cueLabel({ kind: 'timer', ...c }, new Map()); assert.equal(said, want); assert.deepEqual(L.parseTimer(said), { secs: c.secs, label: c.number || '' }); }
  const t = { kind: 'timer', secs: 25 }, cs = [cue('t0', 1, 0.05, t), cue('a', 1, 0.1), cue('t', 1, 0.2, t), cue('m', 1, 0.3, { ...t, auto: false }), cue('b', 1, 0.4)];
  assert.deepEqual(L.buildSteps(cs).map((s) => [s.kind, s.cues[0].id, (s.timers || []).map((x) => x.id).join()]), [['timer', 't0', ''], ['cue', 'a', ''], ['timer', 't', ''], ['timer', 'm', ''], ['cue', 'b', '']]);
  // Grouped with a cue, a countdown starts as that cue is called, wherever it is written.
  const g = [cue('w', 1, 0.05, { ...t, group: 'g', auto: false }), cue('a', 1, 0.1), cue('b', 1, 0.4, { group: 'g' }), cue('c', 2, 0.4, { group: 'g' }), cue('d', 2, 0.6), cue('lone', 2, 0.7, { ...t, group: 'gone' })], sc = [{ id: 's', name: 'Two', page: 2, y: 0, order: 1 }];
  assert.deepEqual(L.buildSteps(g, sc).map((s) => s.cues.map((c) => c.id).join('+') + (s.linked ? ' with ' + s.linked.id : '')), ['a', 'b+c', 'w with b', 's', 'd', 'lone']);
  assert.deepEqual(['w', 'c'].map((id) => L.calledWith(g, id).cues.map((c) => c.id).join()), ['b,c,w', 'b,c,w']); assert.equal(L.calledWith(g, 'a'), null); assert.equal(L.calledWith(g, 'lone'), null);
  const r = readCues([[{ t: 'LxQ 5', x: 0, y: 0.1, w: 0.1, h: 0.01 }, { t: 'WAIT 25 SECONDS', x: 0, y: 0.3, w: 0.1, h: 0.01 }]]); assert.deepEqual(r.cues.map((c) => [c.kind, c.secs]), [['cue', undefined], ['timer', 25]]);
});
test('the cue checker finds slips, and forgets the ones ignored', () => {
  const D = new Map([['lx', { id: 'lx', code: 'LxQ', name: 'Lights' }], ['mic', { id: 'mic', code: '', name: 'Mics' }], ['sq', { id: 'sq', code: 'SQ', name: 'Sound' }]]);
  const c = (id, kind, dept, number, o) => ({ id, kind, dept, number, page: 1, ...o }), run = (l) => checkCues(l, D).filter((x) => !x.ignored).map((x) => `${x.id} ${x.rule}`);
  assert.deepEqual(run([c('s', 'standby', 'mic', 'Mics 8, 9, 12 & 13 ↑'), c('q', 'cue', 'mic', 'Mics 8, 9, 13 & 13 ↑')]), ['s leftover', 'q twice']);
  assert.deepEqual(run([c('s', 'standby', 'lx', '5-7'), c('a', 'cue', 'lx', '5'), c('b', 'cue', 'lx', '6'), c('d', 'cue', 'lx', '7')]), []);
  const l = [c('s', 'standby', 'lx', '1, 2, 3 & 4'), c('a', 'cue', 'lx', '1'), c('b', 'cue', 'lx', '2'), c('d', 'cue', 'lx', '4'), c('e', 'cue', 'lx', '3'), c('f', 'cue', 'lx', '9'), c('g', 'cue', 'sq', '1')], out = checkCues(l, D);
  assert.deepEqual(out.map((x) => `${x.id} ${x.rule}`), ['e order', 'f nostby']); // sound never uses standbys
  assert.deepEqual(run([c('q', 'cue', 'mic', 'Mic 3 ↑', { page: 1 }), c('s', 'standby', 'mic', 'Mic 3 ↑', { page: 1 }), c('t', 'standby', 'mic', 'Mic 4 ↑', { page: 1 }), c('u', 'cue', 'mic', 'Mic 4 ↓', { page: 1 })]), ['q late', 'u differs']);
  l[5]['ok:nostby'] = out[1].msg; assert.deepEqual(run(l), ['e order']);
});
test('runs compare by scene, and a backup puts a show back', () => {
  const r = (id, a, b, brk) => ({ id, startedAt: 0, endedAt: a + b + brk, 't:0': { kind: 'scene', id: 'x', label: '1.1' }, ['t:' + a]: { kind: 'scene', id: 'y', label: '1.2' }, ...(brk ? { ['t:' + (a + 1)]: { kind: 'event', event: 'break' }, ['t:' + (a + 1 + brk)]: { kind: 'event', event: 'resume' } } : {}) });
  const { rows } = L.compareRuns([r('p', 100, 200, 0), r('q', 130, 200, 50)]);
  assert.deepEqual(rows.map((x) => [x.key, x.cells, x.diff]), [['x', [100, 130], 30], ['y', [200, 200], 0], ['=net', [300, 330], 30], ['=breaks', [0, 50], 50], ['=all', [300, 380], 80]]);
  const recs = new Map([['a', { id: 'a', type: 'cue', data: { y: 2, z: 1, m: { p: 1, q: 2 } } }], ['b', { id: 'b', type: 'cue', data: {}, deleted: true }], ['n', { id: 'n', type: 'cue', data: {} }], ['r', { id: 'r', type: 'run', data: {} }]]);
  assert.deepEqual(L.putBack(recs, [{ id: 'a', type: 'cue', data: { y: 1, m: { q: 2, p: 1 } } }, { id: 'b', type: 'cue', data: {} }]), [{ id: 'a', type: 'cue', patch: { y: 1, z: null } }, { id: 'b', type: 'cue', patch: {}, deleted: false }, { id: 'n', type: 'cue', patch: {}, deleted: true }]);
});

test('scene markers', () => {
  const s = { id: 's', name: 'One', page: 1, endPage: 3 };
  assert.deepEqual(L.markScene(s, false, { page: 2, y: 0.4 }), { page: 2, y: 0.4, before: null, endPage: 3 });
  assert.deepEqual(L.markScene({ ...s, endPage: null, endY: 0.3 }, false, { page: 1, y: 0.4 }), { page: 1, y: 0.4, before: null, endPage: null, endY: null }, 'a start past the end clears the end');
  assert.equal(L.markScene({ ...s, y: 0.5 }, true, { page: 1, y: 0.4 }), null);
  assert.deepEqual(L.markScene({ ...s, y: 0.5 }, true, { page: 2, y: 0.1 }), { page: 1, endPage: 2, endY: 0.1 });
  assert.deepEqual(L.sceneMarks([{ ...s, y: 0.5, endY: 0.2 }, { id: 't', name: 'Two', page: 4 }]).map((m) => [m.page, m.end]), [[1, false], [3, true]]);
  const cues = [{ id: 'a', kind: 'cue', page: 1, y: 0.2, order: 1, type: 'cue' }, { id: 'b', kind: 'cue', page: 1, y: 0.6, order: 2, type: 'cue' }];
  assert.deepEqual(L.buildSteps(cues, [{ ...s, y: 0.4, order: 1 }]).map((x) => x.cues[0].id), ['a', 's', 'b']);
  assert.deepEqual(L.buildSteps(cues, [{ ...s, order: 1 }]).map((x) => x.cues[0].id), ['s', 'a', 'b']);
});

test('the pre-show is called before the first scene', () => {
  const pre = cue('w', 0, 1, { pre: true, plain: true, number: 'Welcome' }), house = cue('h', 0, 2, { pre: true }), late = cue('x', 1, 0.5, { pre: true }), cs = [cue('a', 1, 0.1), late, cue('b', 2, 0.1), house, pre], sc = [{ id: 's1', name: 'S1', page: 1, order: 1 }, { id: 's2', name: 'S2', page: 2, order: 2 }];
  const ids = (c, s) => L.buildSteps(c, s).map((x) => x.cues[0].id); assert.deepEqual(ids(cs, sc), ['w', 'h', 'x', 's1', 'a', 's2', 'b']);
  assert.deepEqual(ids([pre, house], sc), ['w', 'h', 's1', 's2']); assert.deepEqual(ids(cs, [{ ...sc[0], before: 'h' }]), ['w', 'h', 'x', 's1', 'a', 'b']); assert.deepEqual(ids([cue('a', 1, 0.1)], sc), ['s1', 'a', 's2']); assert.equal(L.pageRef(0), 'Pre-show');
  const steps = L.buildSteps(cs, sc); assert.equal(L.nextStep(steps, { id: 'h', page: 0, y: 2, i: 1 }), 2);
});

test('an intermission is a step of its own, with a start and an end', () => {
  const c = (id, page) => ({ id, kind: 'cue', page, y: 0.5, dept: 'd', number: id }), scenes = [{ id: 's1', name: 'One', page: 1, y: 0, order: 1 }, { id: 'i', name: 'Intermission', break: true, page: 2, y: 0.2, endY: 0.9, order: 2 }, { id: 's2', name: 'Two', page: 2, y: 0.3, order: 3 }], steps = L.buildSteps([c('a', 1), c('b', 2)], scenes);
  assert.deepEqual(steps.map((s) => s.kind), ['scene', 'cue', 'break', 'scene', 'cue']); assert.equal(L.nextStep(steps, { id: 'gone', kind: 'break', i: 2 }), 2); assert.equal(L.cueLabel(steps[2].cues[0], new Map()), 'Intermission');
  assert.deepEqual(L.sceneMarks(scenes).filter((m) => m.id === 'i').map((m) => m.end), [false, true], 'a start and an end, like any scene'); assert.equal(L.breakName(scenes), 'Intermission 2'); assert.equal(L.breakName([]), 'Intermission');
  assert.ok(!L.practiceRows({ startedAt: 0 }, steps, { i: 4 }).length);
});

test('when each part of a list is open', () => {
  const H = 3600e3, d = { startAt: 10 * H, endAt: 15 * H }, on = (x, when, h) => L.partOpen({ ...d, ...x }, when, h * H);
  assert.deepEqual([9, 10, 15, 16].map((h) => on({}, 'pre', h)), [false, true, true, false]); assert.equal(on({}, 'mid', 12), false); assert.equal(on({}, 'post', 12), false);
  assert.equal(on({ went: { on: 11 * H } }, 'pre', 17), true, 'a show that runs late keeps its list open'); assert.equal(on({ went: { on: 9 * H } }, 'pre', 9.5), true);
  const over = { went: { on: 11 * H, mid: 12 * H, post: 16 * H } }; assert.deepEqual([11, 12, 16.4, 16.6].map((h) => on(over, 'mid', h)), [false, true, true, false]); assert.deepEqual([15, 16.4, 16.6].map((h) => on(over, 'post', h)), [false, true, false]);
  assert.equal(on({ went: { on: 11 * H, post: 14 * H } }, 'mid', 14.5), true, 'without an intermission its jobs open at the end'); assert.equal(on({ open: { post: 15.5 * H } }, 'post', 17), true); assert.equal(on({ open: { post: 15.5 * H } }, 'pre', 17), false);
});

test('days in the schedule', () => {
  const at = (d, h) => new Date(2027, 0, d, h).getTime(), day = (id, date, time, kind = 'perf') => ({ id, date, time, kind, at: L.dayAt(date, time) });
  assert.equal(L.dateKey(at(3, 19)), '2027-01-03'); assert.equal(L.dateKey(at(4, 1)), '2027-01-03'); assert.equal(L.dateKey(at(4, 5)), '2027-01-04'); assert.equal(L.nextDate('2026-12-31'), '2027-01-01');
  const days = [day('eve', '2027-01-03', '19:30'), day('mat', '2027-01-03', '14:00'), day('next', '2027-01-04', '19:30')], now = (h, d = 3) => L.currentDay(days, at(d, h))?.id;
  assert.deepEqual([now(9), now(15), now(19), now(1, 4), now(12, 4), now(12, 5)], ['mat', 'mat', 'eve', 'eve', 'next', undefined]);
  const people = [{ id: 'a', roles: ['props'] }]; assert.equal(L.jobFor({ who: [{ t: 'r', id: 'props' }] }, 'a', people), true); assert.equal(L.jobFor({ who: [{ t: 'u', id: 'b' }] }, 'a', people), false); assert.equal(L.jobDay({}), 'perf');
  const recs = new Map([['t', { id: 't', type: 'task', data: { done: { at: 1 } } }]]); assert.deepEqual(L.putBack(recs, [{ id: 't', type: 'task', data: {} }]), []);
});
test('practice calls are timed against the right times', () => {
  const steps = ['a', 'b', 'c'].map((id) => ({ kind: 'cue', cues: [{ id }] })), run = { startedAt: 1000, base: 1000, 't:1000': { kind: 'event' }, 't:3000': { kind: 'cue', id: 'a' }, 't:9500': { kind: 'cue', id: 'b' } };
  const rows = L.practiceRows(run, steps, { a: 2, b: 6, c: 9 }); assert.deepEqual(rows.map((r) => [r.id, r.secs, r.diff]), [['a', 2, 0], ['b', 8.5, 2.5], ['c', null, null]]);
});

test('blocking: page charts, typed page numbers and wrapped text', () => {
  assert.deepEqual(L.TRAY, [2, 5, 7, 10, 12, 15, 17, 20, 22, 25, 27, 30, 32, 35, 37, 40]);
  assert.deepEqual([L.typedPage('12', 5), L.typedPage('', 5), L.typedPage('x', 1), L.typedPage('-9', 5), L.shownPage(16, 5)], [16, null, null, null, 12]);
  assert.deepEqual([L.chartName({ page: 6 }, 5), L.chartName({ page: 6, name: 'Bed' }, 5)], ['Page 2', 'Bed']);
  const cs = [{ id: 'x', order: 1 }, { id: 'a', page: 2, order: 2, plan: { file: 'f' } }, { id: 'b', page: 5, order: 3 }], ord = (p) => L.pageOrder(cs, p);
  assert.ok(ord(3) > 2 && ord(3) < 3 && ord(9) > 3 && ord(1) > 1 && ord(1) < 2); assert.equal(L.pageOrder([], 1), 1);
  assert.deepEqual(L.blankPage(cs, 7, { planFile: 'own' }), { id: null, page: 7 }); assert.deepEqual(L.blankPage(cs, 7, {}).plan, { file: 'f' });
  assert.deepEqual(L.wrapWords('one two three\n\nabcdefghij', 7, (s) => s.length), ['one two', 'three', '', 'abcdefg', 'hij']);
  assert.deepEqual(L.buildSteps([]), []); assert.equal(L.isVisible({ kind: 'num', dept: 'note' }, new Set(['note'])), false);
});
test('looks for numbers and text follow what a role may change', async () => {
  const { showKey, LOOK } = await import('../public/js/access.js'), can = (x) => ({ ...LOOK, ...x });
  assert.deepEqual(['numLook', 'noteLook', 'token'].map((k) => [LOOK, can({ script: 2 }), can({ charts: 2 })].map((c) => showKey(c, k))), [[false, true, true], [false, false, true], [false, false, true]]);
});

test('show details: act, scene, next and the usual length', () => {
  const sc = [['a', 'One'], ['b', 'Two'], ['i', 'Intermission', true], ['c', 'Three']].map(([id, name, brk], i) => ({ id, name, order: i, ...(brk ? { break: true } : {}) })), steps = L.buildSteps([], sc);
  const run = (parts, x) => ({ startedAt: 0, ...Object.fromEntries(parts.map(([at, e]) => ['t:' + at, e])), ...x }), s = (id) => ({ kind: 'scene', id }), brk = (id) => ({ kind: 'event', event: 'break', ...(id ? { id } : {}) }), res = { kind: 'event', event: 'resume' };
  // Pre-show 10, One 100 with a stop of 50 in it, Two 200, the intermission 900, Three 300.
  const full = run([[1, s('preshow')], [10, s('a')], [30, brk()], [80, res], [160, s('b')], [360, brk('i')], [1260, res], [1265, s('c')]], { endedAt: 1565 });
  assert.deepEqual(L.runParts(full).list, [['preshow', 9, true], ['a', 100, true], ['b', 200, true], ['i', 900, true], ['c', 300, false]].map(([id, ms, whole]) => ({ id, ms, whole })));
  const short = run([[1, s('preshow')], [20, s('a')], [25, { kind: 'event', event: 'end' }]], { endedAt: 25 }), past = [full, short], at = (id, i, kind = 'scene') => ({ at: { id, kind, i } });
  const see = (r, p = past) => { const { state, title, name, from, held, next, usual } = L.showNow(r, p, steps); return [state, title, name, from, held, next && [next.title, next.name].filter(Boolean).join(': '), usual]; };
  assert.deepEqual(see(run([[1, s('preshow')]])), ['preshow', 'Pre-Show Announcements', '', 1, null, 'Act 1, Scene 1: One', 14], 'the middle of two');
  assert.deepEqual(see(run([[1, s('preshow')], [5, s('a')]], at('a', 0))), ['scene', 'Act 1, Scene 1', 'One', 5, null, 'Act 1, Scene 2: Two', 100], 'a run that stopped in a scene says nothing about its length');
  assert.deepEqual(see(run([[5, s('a')], [20, brk()]], { ...at('a', 0), breakAt: 20 })), ['scene', 'Act 1, Scene 1', 'One', 5, 20, 'Act 1, Scene 2: Two', 100]);
  assert.deepEqual(see(run([[5, s('a')], [20, brk()], [50, res]], at('a', 0))), ['scene', 'Act 1, Scene 1', 'One', 35, null, 'Act 1, Scene 2: Two', 100]);
  assert.deepEqual(see(run([[5, s('b')], [20, brk('i')]], { ...at('i', 2, 'break'), breakAt: 20 })), ['break', 'Intermission', '', 20, null, 'Act 2, Scene 1: Three', 900]);
  assert.deepEqual(see(run([[5, s('b')], [20, brk('i')], [40, res]], at('i', 2, 'break'))).slice(0, 6), ['between', 'Act 2', '', null, null, 'Act 2, Scene 1: Three']);
  assert.deepEqual(see(run([[50, s('c')]], at('c', 3))), ['scene', 'Act 2, Scene 1', 'Three', 50, null, null, 300], 'the last scene runs to the end');
  assert.deepEqual(see(run([[50, s('c')]], at('c', 3)), []).at(-1), null); assert.equal(L.showNow(run([]), [], []).state, 'show');
  // A break of a set length counts down, marked in the scenes or not.
  const b = L.showNow(run([[5, s('a')], [20, brk()]], { ...at('a', 0), breakAt: 20, breakEnds: 900, by: 'Olive' }), past, steps); assert.deepEqual([b.state, b.title, b.from, b.held, b.back, b.by], ['break', 'Break', 20, null, 900, 'Olive']);
  const loose = L.showNow(run([[5, s('a')], [20, brk()]], { ...at('a', 0), breakAt: 20 }), [], L.buildSteps([], sc.filter((x) => !x.break))); assert.deepEqual([loose.state, loose.title, loose.from], ['break', 'Intermission', 20], 'a show with no intermission marked');
  assert.deepEqual([run([[1, s('preshow')]]), run([[1, s('preshow')], [9, s('a')]]), { startedAt: 7 }, undefined].map(L.runBegan), [null, null, 7, null]);
  assert.deepEqual(['#ffffff', '#ffe14d', '#1f2529', '#7a45c4'].map(L.inkOn), ['#101216', '#101216', '#ffffff', '#ffffff']);
  const says = (...names) => [...L.sceneTitles(names.map((name, i) => ({ id: i, name, break: name === 'Intermission' }))).values()].map((x) => [x.title, x.name].join('|'));
  assert.deepEqual(says('River Bank', "A Boy's Bedroom", 'Intermission', 'Campus'), ['Act 1, Scene 1|River Bank', "Act 1, Scene 2|A Boy's Bedroom", 'Intermission|', 'Act 2, Scene 1|Campus']);
  assert.deepEqual(says('1.1 The terminal', '2.3b The lantern', 'Act II, Scene 4: Docks', 'Scene 5 - Home', 'Scenery', '12 Angry Men'), ['Act 1, Scene 1|The terminal', 'Act 2, Scene 3b|The lantern', 'Act II, Scene 4|Docks', 'Scene 5|Home', 'Scene 5|Scenery', 'Scene 6|12 Angry Men']);
});
