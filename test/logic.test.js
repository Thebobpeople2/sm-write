import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../public/js/logic.js';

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
  const steps = L.sceneSteps([{ id: 'b', name: '1.2', order: 2 }, { id: 'a', name: '1.1', order: 1 }, { id: 'c', name: '2.1', order: 3, page: 9 }]);
  assert.deepEqual(steps.map((s) => L.cueLabel(s.cues[0], new Map())), ['1.1', '1.2', '2.1']);
  assert.equal(L.nextStep(steps, { id: 'a', page: 0, y: 1 }), 1);
  assert.equal(L.nextStep([steps[0], steps[2]], { id: 'b', page: 0, y: 2 }), 1);
  const len = L.sceneLengths([{ key: 'x', at: 0, kind: 'scene' }, { key: 'b', at: 60, kind: 'event', event: 'break' }, { key: 'r', at: 90, kind: 'event', event: 'resume' }, { key: 'y', at: 100, kind: 'scene' }], 150);
  assert.deepEqual([...len], [['x', 70], ['y', 50]]);
});
