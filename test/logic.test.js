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
  assert.equal(v({ kind: 'cue', dept: 'lx' }, 'snd', 'standby'), true);
  assert.equal(v({ kind: 'standby', dept: 'lx' }, 'standby'), false);
  assert.equal(v({ kind: 'highlight', dept: 'lx' }, 'lx'), false);
  assert.equal(v({ kind: 'text' }, 'lx'), true);
  assert.equal(L.suggestNumber([cue('m', 1, 0.1, { number: '3, 4 & 11' })], 'lx', { page: 2, y: 0 }), '');
});
