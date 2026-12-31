import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { createApp } from '../server/app.js';
import { goodAddress } from '../server/push.js';
import * as webpush from 'web-push';
import { createECDH, randomBytes } from 'node:crypto';

let db, app, srv, base; const pushes = [];
before(async () => {
  db = await openDb({ dir: 'memory://', url: process.env.TEST_DATABASE_URL || '' });
  app = createApp(db, { sendPush: async (sub, m, o) => { if (/gone/.test(sub.endpoint)) throw Object.assign(new Error('gone'), { statusCode: 410 }); pushes.push({ to: sub.endpoint.split('/').pop(), o, ...JSON.parse(m) }); } }); srv = app.listen(0);
  await new Promise((r) => srv.once('listening', r));
  base = `http://127.0.0.1:${srv.address().port}/api`;
});
after(async () => { srv.closeAllConnections(); srv.close(); await db.close(); });

function client() {
  const jar = new Map();
  return async (method, url, body, headers = {}) => {
    const raw = body instanceof Uint8Array;
    const r = await fetch(base + url, { method, headers: { 'X-App': '1', cookie: [...jar].map((c) => c.join('=')).join('; '), ...(raw ? {} : { 'Content-Type': 'application/json' }), ...headers }, body: body && (raw ? body : JSON.stringify(body)) });
    for (const c of r.headers.getSetCookie()) { const [k, v] = c.split(';')[0].split('='); jar.set(k, v); }
    const type = r.headers.get('content-type') || '';
    return { status: r.status, body: type.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
  };
}
const acct = (n) => ({ email: `${n}@example.com`, name: n, password: 'correct horse' });
const op = (seq, id, patch, extra = {}) => ({ seq, id, type: 'chart', patch, ...extra });
const owner = client(), editor = client(), viewer = client(), stranger = client();

test('first account sets up the site, then signup closes', async () => {
  assert.equal((await owner('GET', '/me')).body.needsSetup, true);
  assert.equal((await owner('POST', '/setup', acct('olive'))).body.user.isAdmin, true);
  assert.equal((await stranger('POST', '/setup', acct('mallory'))).status, 403);
  assert.equal((await stranger('GET', '/shows')).status, 401);
  assert.equal((await stranger('POST', '/login', { email: 'olive@example.com', password: 'nope' })).status, 401);
});

test('invites give the role they were made with', async () => {
  await owner('POST', '/shows', { id: 's1', title: 'Our Show' });
  for (const [c, role, name] of [[editor, 'editor', 'ed'], [viewer, 'viewer', 'vi']]) {
    const { token } = (await owner('POST', '/shows/s1/invites', { role })).body;
    assert.deepEqual((await c('GET', `/invite/${token}`)).body, { title: 'Our Show', role: { editor: 'Editor', viewer: 'Viewer' }[role] });
    assert.equal((await c('POST', `/invite/${token}`, acct(name))).status, 200);
    assert.equal((await c('GET', '/shows')).body.shows[0].role, role);
  }
  assert.equal((await editor('POST', '/shows/s1/invites', { role: 'editor' })).status, 403);
  assert.equal((await owner('POST', '/shows/s1/invites', { role: 'owner' })).status, 400);
});

test('edits to different fields merge, and resends are ignored', async () => {
  const s = (c, clientId, since, ops) => c('POST', '/shows/s1/sync', { clientId, since, ops });
  await s(owner, 'A', 0, [op(1, 'c1', { name: 'Opening', 'p:x': { x: 0, y: 0 } })]);
  await s(editor, 'B', 0, [op(1, 'c1', { 'p:x': { x: 5, y: 5 } })]);
  await s(owner, 'A', 0, [op(1, 'c1', { name: 'Opening', 'p:x': { x: 0, y: 0 } })]); // resend
  await s(owner, 'A', 0, [op(2, 'c1', { name: 'Act 1' })]);
  const r = (await s(viewer, 'C', 0, [])).body;
  assert.deepEqual(r.records[0].data, { name: 'Act 1', 'p:x': { x: 5, y: 5 } });
  assert.equal((await s(viewer, 'C', r.rev, [])).body.records.length, 0);
  await s(owner, 'A', 0, [op(3, 'c1', {}, { deleted: true })]);
  await s(editor, 'B', 0, [op(2, 'c1', { notes: 'late' })]);
  assert.equal((await s(viewer, 'C', 0, [])).body.records[0].deleted, true);
});

test('view only people can tick their own jobs and nothing else', async () => {
  const s = async (c, clientId, ops) => (await c('POST', '/shows/s1/sync', { clientId, since: 0, ops })).body, job = (seq, id, patch, x) => op(seq, id, patch, { type: 'task', ...x });
  const people = (await owner('GET', '/shows/s1/members')).body.members, vi = people.find((p) => p.name === 'vi').id, ed = people.find((p) => p.name === 'ed').id;
  const role = async (name) => (await owner('POST', '/shows/s1/roles', { name, access: 'viewer' }), (await owner('GET', '/shows/s1/members')).body.roles.find((r) => r.name === name).id), props = await role('Props crew'), wigs = await role('Wigs');
  await owner('PUT', `/shows/s1/members/${vi}/roles`, { roles: [props] });
  await s(editor, 'J1', [job(1, 'j1', { text: 'Sweep', who: [{ t: 'u', id: vi }] }), job(2, 'j2', { text: 'Lamps', who: [{ t: 'u', id: ed }] }), job(3, 'j3', { text: 'Doors', who: [] }), job(4, 'j4', { text: 'Cups', who: [{ t: 'r', id: props }] }), job(5, 'j5', { text: 'Hair', who: [{ t: 'r', id: wigs }] })]);
  let n = 0; const done = { done: { at: 5, by: 'someone else' } }, tick = (id, patch = done, x) => s(viewer, 'J2', [job(++n, id, patch, x)]);
  for (const id of ['j1', 'j3', 'j4']) { const r = await tick(id); assert.ok(!r.rejected, id); assert.deepEqual(r.records.find((x) => x.id === id).data.done, { at: 5, by: 'vi', byId: vi }); }
  const note = { 'n:a': { at: 6, text: ' Lamp out ', by: 'fake' } }; assert.deepEqual((await tick('j1', note)).records.find((x) => x.id === 'j1').data['n:a'], { at: 6, text: 'Lamp out', by: 'vi', byId: vi });
  await s(editor, 'J1', [job(6, 'j1', { 'n:e': { at: 7, text: 'Thanks', by: 'ed', byId: ed } })]); for (const bad of [{ 'n:e': null }, { 'n:e': { at: 8, text: 'x' } }, { 'n:b': { at: 8, text: '' } }, { 'n:b': { at: 8, text: 'x'.repeat(501) } }, {}]) assert.equal((await tick('j1', bad)).rejected, true, JSON.stringify(bad).slice(0, 60));
  assert.ok(!(await tick('j1', { 'n:a': null })).rejected);
  assert.ok(!(await tick('j1', { done: null })).rejected);
  for (const [id, patch, x] of [['j2'], ['j5'], ['nope'], ['j1', { text: 'x' }], ['j1', { ...done, text: 'x' }], ['j1', done, { deleted: true }], ['j1', { done: 'yes' }], ['new1', done, { type: 'cue' }]]) assert.equal((await tick(id, patch, x)).rejected, true, id + JSON.stringify(patch));
  const r = (await s(viewer, 'J2', [])).records; assert.equal(r.find((x) => x.id === 'j1').data.text, 'Sweep'); assert.ok(!r.some((x) => x.id === 'nope')); assert.ok(!r.find((x) => x.id === 'j2').data.done);
});

test('checklist reminders', async () => {
  const people = (await owner('GET', '/shows/s1/members')).body, id = (n) => people.members.find((p) => p.name === n).id, ol = id('olive'), ed = id('ed'), vi = id('vi'); assert.equal(people.sm, ol);
  await owner('POST', '/shows', { id: 'rem', title: 'Reminder Show' }); const { token } = (await owner('POST', '/shows/rem/invites', { role: 'viewer' })).body; for (const c of [editor, viewer]) await c('POST', `/invite/${token}`, {});
  let n = 0; const s = async (ops) => { const r = await owner('POST', '/shows/rem/sync', { clientId: 'R', since: 0, ops: ops.map((o) => ({ seq: ++n, ...o })) }); assert.ok(!r.body.rejected); await new Promise((ok) => setTimeout(ok, 150)); }, rem = app.locals.reminders;
  const got = async (c, me) => ((await c('GET', '/chat/messages?channel=' + encodeURIComponent('dm:' + [me, ol].sort().join(':')))).body.messages || []).filter((m) => m.todo === 'rem').map((m) => m.body);
  const u = (x) => ({ t: 'u', id: x }), t0 = Date.now() + 3 * 3600e3, task = (tid, when, text, who, x) => ({ id: tid, type: 'task', patch: { day: 'd1', when, text, who, done: null, ...x } });
  await s([task('k1', 'pre', 'Sweep', [u(ed), u(vi)]), task('k2', 'pre', 'Already', [u(vi)], { done: { at: 1 } }), task('k3', 'mid', 'Table', [u(vi)]), task('k4', 'post', 'Lock up', []), task('k5', 'pre', 'Other day', [u(vi)], { day: 'd2' }), { id: 'd1', type: 'day', patch: { kind: 'perf', date: new Date(t0).toISOString().slice(0, 10), time: '19:30', at: t0 } }]);
  assert.deepEqual(await got(viewer, vi), []); await rem.check(t0 - 3601e3); assert.deepEqual(await got(viewer, vi), []);
  await rem.check(t0 - 3599e3); assert.deepEqual(await got(viewer, vi), ['Reminder Show: The show starts at 7:30 PM. Please do this first:\n• Sweep']); assert.equal((await got(editor, ed)).length, 1);
  rem.changed(); await rem.check(t0 - 3000e3); assert.equal((await got(viewer, vi)).length, 1, 'only once');
  await s([{ id: 'd1', type: 'day', patch: { at: t0 + 7200e3, time: '21:30' } }]); await rem.check(t0 + 3700e3); assert.match((await got(viewer, vi))[1], /9:30 PM/, 'a new time gets a new reminder'); rem.changed(); await rem.check(t0 + 9000e3); assert.equal((await got(viewer, vi)).length, 2, 'not after it started');
  const now = Date.now(); await s([{ id: 'r1', type: 'run', patch: { startedAt: now, day: 'd1' } }]); assert.equal((await got(viewer, vi)).length, 2);
  await s([{ id: 'r1', type: 'run', patch: { breakAt: now } }]); assert.match((await got(viewer, vi))[2], /Intermission has started.*\n• Table$/); assert.equal((await got(editor, ed)).length, 2);
  const crew = (await owner('POST', '/shows/rem/roles', { name: 'Files', can: { files: 2 } })).body.id; await owner('PUT', `/shows/rem/members/${ed}/roles`, { roles: [crew] });
  await s([{ id: 'r1', type: 'run', patch: { breakAt: null, endedAt: now } }]); await s([{ id: 'r1', type: 'run', patch: { endedAt: now + 1 } }]);
  assert.match((await got(viewer, vi))[3], /The show is over.*\n• Lock up$/); assert.equal((await got(viewer, vi)).length, 4); assert.equal((await got(editor, ed)).length, 2, 'a job for anyone goes to people who can see the lists');
  await s([{ id: 'd3', type: 'day', patch: { kind: 'perf', date: new Date(t0).toISOString().slice(0, 10), from: '18:00', to: '23:15', startAt: t0, endAt: t0 + 5 * 3600e3 } }, task('k6', 'pre', 'Mop', [u(vi)], { day: 'd3' })]);
  await rem.check(t0 - 60e3); assert.equal((await got(viewer, vi)).length, 4); await rem.check(t0 + 1e3); assert.equal((await got(viewer, vi))[4], "Reminder Show: Today's To-Do List has started, and ends at 11:15 PM. Please do this before the show:\n• Mop");
  await s([task('k7', 'mid', 'Chairs', [u(vi)], { day: 'd3' }), { id: 'd3', type: 'day', patch: { open: { mid: Date.now() }, went: { fake: 1 } } }]); assert.match((await got(viewer, vi))[5], /Chairs$/, 'opened by hand');
  // The Stage Manager hears when the last job on a list is ticked: once, and not about their own ticks.
  let vn = 0; const sm = async () => (await got(viewer, vi)).filter((b) => /all done/.test(b)), tick = async (tid, done = { at: 1 }) => { await viewer('POST', '/shows/rem/sync', { clientId: 'RV', since: 0, ops: [{ seq: ++vn, id: tid, type: 'task', patch: { done } }] }); await new Promise((ok) => setTimeout(ok, 150)); };
  await owner('POST', '/push', { endpoint: 'https://fcm.googleapis.com/fcm/send/smdone', keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) } }); await s([task('k8', 'mid', 'Lamps', [], { day: 'd3' })]);
  await tick('k7'); assert.deepEqual(await sm(), []); pushes.length = 0; await tick('k8'); assert.equal((await sm()).length, 1); assert.match((await sm())[0], /^Reminder Show: Intermission is all done, 2 of 2 \(.*\)\. vi ticked the last job\.$/); assert.deepEqual(pushes.map((p) => [p.to, p.title]), [['smdone', 'olive']]);
  await tick('k8', null); await tick('k8'); assert.equal((await sm()).length, 1, 'once for the same jobs'); await s([task('k9', 'mid', 'Late', [], { day: 'd3' })]); await tick('k9'); assert.equal((await sm()).length, 2, 'again after a job was added');
  await s([{ id: 'k6', type: 'task', patch: { done: { at: 2 } } }]); assert.equal((await sm()).length, 2, 'not for their own tick'); await tick('k5'); assert.equal((await sm()).length, 2, 'only for real days');
  await owner('POST', '/push/off', { endpoint: 'https://fcm.googleapis.com/fcm/send/smdone' });
  await owner('PUT', `/shows/rem/members/${ed}/roles`, { roles: [] });
  await s([{ id: 'rem', type: 'show', patch: { sm: ed } }]); assert.equal((await owner('GET', '/shows/rem/members')).body.sm, ed); await owner('DELETE', '/shows/rem');
});

test('viewers and strangers cannot write', async () => {
  const r = (await viewer('POST', '/shows/s1/sync', { clientId: 'C', since: 0, ops: [op(1, 'c9', { name: 'x' })] })).body;
  assert.equal(r.rejected, true);
  assert.equal((await owner('POST', '/shows/s1/sync', { clientId: 'A', since: 0, ops: [] })).body.records.some((x) => x.id === 'c9'), false);
  assert.equal((await viewer('PUT', '/shows/s1/files/f1', new Uint8Array([1]), { 'X-File-Type': 'application/pdf' })).status, 403);
  assert.equal((await viewer('DELETE', '/shows/s1')).status, 403);
  const token = (await owner('POST', '/shows', { id: 's2', title: 'Private' })) && 's2';
  assert.equal((await editor('POST', `/shows/${token}/sync`, { clientId: 'B', since: 0, ops: [] })).status, 404);
  assert.equal((await owner('POST', '/logout', null, { 'X-App': '' })).status, 403);
});

test('files round trip and only allowed types are kept', async () => {
  const bytes = new Uint8Array([0, 1, 2, 250, 255]);
  assert.equal((await editor('PUT', '/shows/s1/files/f1', bytes, { 'X-File-Type': 'application/pdf' })).status, 200);
  assert.deepEqual([...(await viewer('GET', '/shows/s1/files/f1')).body], [...bytes]);
});

test('the share link shows only what is shared', async () => {
  const put = (id, body, type) => editor('PUT', `/shows/s1/files/${id}`, body, { 'X-File-Type': type });
  const big = new Uint8Array(2_500_000).map((_, i) => i % 251);
  await put('b1', big, 'audio/mpeg'); await put('b2', new TextEncoder().encode('<script>1</script>'), 'text/html'); await put('b3', new Uint8Array([1]), 'application/pdf');
  const rec = (seq, id, type, patch) => ({ seq, id, type, patch });
  await editor('POST', '/shows/s1/sync', { clientId: 'D', since: 0, ops: [
    rec(1, 'pub', 'folder', { name: 'Cast' }), rec(2, 'priv', 'folder', { name: 'Contacts', teamOnly: true }), rec(3, 'deep', 'folder', { name: 'Inner', parent: 'priv' }),
    rec(4, 'song', 'file', { name: 'Söng "1".mp3', parent: 'pub', fileId: 'b1', size: big.length }), rec(5, 'page', 'file', { name: 'x.html', fileId: 'b2' }),
    rec(6, 'secret', 'file', { name: 'phones.pdf', parent: 'deep', fileId: 'b3' }), rec(7, 'orphan', 'file', { name: 'o.pdf', parent: 'gone', fileId: 'b3' })] });
  assert.equal((await editor('POST', '/shows/s1/share', { on: true })).status, 403);
  const { token } = (await owner('POST', '/shows/s1/share', { on: true })).body;
  const list = (await stranger('GET', `/public/${token}`)).body;
  assert.deepEqual(list.items.map((i) => i.id).sort(), ['page', 'pub', 'song']);
  assert.ok(!JSON.stringify(list).includes('fileId'));
  assert.deepEqual((await stranger('GET', `/public/${token}/song`)).body, Buffer.from(big));
  assert.equal((await stranger('GET', `/public/${token}/secret`)).status, 404);
  assert.equal((await stranger('GET', `/public/${token}/c1`)).status, 404);
  assert.equal((await stranger('GET', '/shows/s1/drive/song')).status, 401);
  assert.equal((await viewer('GET', '/shows/s1/drive/secret')).status, 200);
  const part = await fetch(`${base}/public/${token}/song`, { headers: { Range: 'bytes=1048570-1048590' } });
  assert.equal(part.status, 206); assert.deepEqual(Buffer.from(await part.arrayBuffer()), Buffer.from(big.slice(1048570, 1048591)));
  const page = await fetch(`${base}/public/${token}/page`);
  assert.equal(page.headers.get('content-type'), 'application/octet-stream'); assert.match(page.headers.get('content-disposition'), /^attachment/);
  assert.equal((await viewer('DELETE', '/shows/s1/drive/song')).status, 403);
  const next = (await owner('POST', '/shows/s1/share', { on: true })).body.token;
  assert.equal((await stranger('GET', `/public/${token}`)).status, 404); assert.equal((await stranger('GET', `/public/${next}`)).status, 200);
  await owner('POST', '/shows/s1/share', { on: false });
  assert.equal((await stranger('GET', `/public/${next}`)).status, 404); assert.equal((await stranger('GET', '/public/null')).status, 404);
});

test('locked files stay shut without the password, however they are asked for', async () => {
  const S = '/shows/s1', rec = (seq, id, type, patch, extra) => ({ seq, id, type, patch, ...extra }), sync = (c, clientId, ops) => c('POST', S + '/sync', { clientId, since: 0, ops });
  await editor('PUT', S + '/files/z1', new Uint8Array([7, 7]), { 'X-File-Type': 'application/pdf' }); await editor('PUT', S + '/files/z2', new Uint8Array([8]), { 'X-File-Type': 'application/pdf' });
  await sync(editor, 'L1', [rec(1, 'vault', 'folder', { name: 'Vault' }), rec(2, 'plan', 'file', { name: 'plan.pdf', parent: 'vault', fileId: 'z1' }), rec(3, 'solo', 'file', { name: 'solo.pdf', fileId: 'z2', locked: true })]);
  const status = async (c, m, u, b) => (await c(m, u, b)).status, { token } = (await owner('POST', S + '/share', { on: true })).body, P = '/public/' + token;
  assert.equal(await status(stranger, 'GET', P + '/plan'), 200); assert.equal(await status(viewer, 'GET', S + '/drive/solo'), 200); // a flag sent by a client is not a lock
  assert.equal(await status(viewer, 'PUT', S + '/drive/vault/lock', { password: 'secret' }), 403); assert.equal(await status(editor, 'PUT', S + '/drive/vault/lock', { password: 'abc' }), 400);
  assert.equal(await status(editor, 'PUT', S + '/drive/vault/lock', { password: 'secret' }), 200);
  for (const c of [owner, editor, viewer]) assert.equal(await status(c, 'GET', S + '/drive/plan'), 403);
  assert.equal(await status(stranger, 'GET', P + '/plan'), 403); assert.equal(await status(viewer, 'GET', S + '/files/z1'), 404);
  const seen = (await stranger('GET', P)).body.items; assert.ok(seen.find((i) => i.id === 'vault').locked); assert.ok(!seen.some((i) => i.id === 'plan'));
  // An editor without the password can't move, delete, re-point or copy the way in.
  await sync(editor, 'L2', [rec(1, 'plan', 'cue', { parent: null }), rec(2, 'vault', 'folder', { locked: false }, { deleted: true }), rec(3, 'copy', 'file', { name: 'c.pdf', fileId: 'z1' }), rec(4, 'thief', 'script', { fileId: 'z1' })]);
  assert.equal(await status(editor, 'GET', S + '/drive/plan'), 403); assert.equal(await status(editor, 'GET', S + '/drive/copy'), 404); assert.equal(await status(editor, 'GET', S + '/files/z1'), 404); assert.equal(await status(editor, 'DELETE', S + '/drive/plan'), 403);
  const recs = (await sync(viewer, 'L3', [])).body.records, r = (id) => recs.find((x) => x.id === id); assert.equal(r('vault').deleted, false); assert.equal(r('vault').data.locked, true); assert.equal(r('plan').data.parent, 'vault'); assert.ok(!JSON.stringify(recs).includes('password'));
  assert.equal(await status(editor, 'PUT', S + '/drive/vault/lock', { password: null }), 403);
  // The password opens it for that browser only, until it changes.
  assert.equal(await status(stranger, 'POST', P + '/vault/unlock', { password: 'nope' }), 403); assert.equal(await status(stranger, 'POST', P + '/vault/unlock', { password: 'secret' }), 200);
  assert.equal(await status(stranger, 'GET', P + '/plan'), 200); assert.ok((await stranger('GET', P)).body.items.some((i) => i.id === 'plan')); assert.equal(await status(viewer, 'GET', S + '/drive/plan'), 403);
  assert.equal(await status(viewer, 'POST', S + '/drive/vault/unlock', { password: 'secret' }), 200); assert.deepEqual((await viewer('GET', S + '/unlocked')).body.open, ['vault']);
  assert.equal(await status(editor, 'POST', S + '/drive/vault/unlock', { password: 'secret' }), 200); assert.equal(await status(editor, 'PUT', S + '/drive/vault/lock', { password: 'changed' }), 200);
  assert.equal(await status(stranger, 'GET', P + '/plan'), 403); assert.equal(await status(viewer, 'GET', S + '/drive/plan'), 403);
  // A new version replaces the old bytes. An owner can clear a forgotten password.
  await editor('PUT', S + '/files/z3', new Uint8Array([9]), { 'X-File-Type': 'application/pdf' }); await sync(editor, 'L4', [rec(1, 'solo', 'file', { fileId: 'z3' })]);
  assert.deepEqual([...(await viewer('GET', S + '/drive/solo')).body], [9]); assert.equal(await status(viewer, 'GET', S + '/files/z2'), 404);
  assert.equal(await status(owner, 'PUT', S + '/drive/vault/lock', { password: null }), 200); assert.equal(await status(viewer, 'GET', S + '/drive/plan'), 200);
  for (let i = 0; i < 12; i++) await stranger('POST', P + '/solo/unlock', { password: 'x' }); await editor('PUT', S + '/drive/solo/lock', { password: 'right' });
  for (let i = 0; i < 10; i++) await stranger('POST', P + '/solo/unlock', { password: 'x' }); assert.equal(await status(stranger, 'POST', P + '/solo/unlock', { password: 'right' }), 429);
  await owner('POST', S + '/share', { on: false });
});

test('a role shows and changes only its own areas', async () => {
  await owner('POST', '/shows', { id: 'ar', title: 'Areas' }); const S = '/shows/ar', asm = client(), me = (await owner('GET', '/me')).body.user.id;
  const { token } = (await owner('POST', S + '/invites', { role: 'none' })).body; assert.equal((await asm('GET', `/invite/${token}`)).body.role, null); const uid = (await asm('POST', `/invite/${token}`, acct('asm'))).body.user.id;
  let n = 0; const sync = async (c, id, ops = [], x = {}) => (await c('POST', S + '/sync', { clientId: id, since: 0, ops: ops.map((o) => ({ seq: ++n, patch: {}, ...o })), ...x })).body, types = (r) => [...new Set(r.records.map((x) => x.type))].sort();
  await owner('PUT', S + '/files/pdf', new Uint8Array([1]), { 'X-File-Type': 'application/pdf' }); await owner('PUT', S + '/files/pic', new Uint8Array([2]), { 'X-File-Type': 'image/png' });
  await sync(owner, 'OW', [{ id: 'ar', type: 'show', patch: { title: 'Areas', poster: 'pic' } }, { id: 'sc', type: 'script', patch: { fileId: 'pdf' } }, { id: 'c', type: 'cue', patch: { number: '1' } }, { id: 'ch', type: 'chart', patch: { name: 'One' } }, { id: 'd', type: 'day', patch: { kind: 'perf', date: '2027-01-01', startAt: 1, endAt: 2 } }, { id: 't', type: 'task', patch: { day: 'd', when: 'pre', text: 'Sweep', who: [] } }, { id: 'f', type: 'folder', patch: { name: 'F' } }, { id: 'r', type: 'run', patch: { startedAt: 5 } }]);
  // Without a role: on the show, and nothing in it.
  let r = await sync(asm, 'AS', [], { scope: '' }); assert.deepEqual(r.records, []); assert.equal(r.scope, '00000000'); assert.ok(!(await asm('GET', '/chat')).body.channels.length); assert.equal((await asm('GET', '/chat/messages?channel=show:ar')).status, 404);
  let team = (await asm('GET', S + '/members')).body; assert.deepEqual(team.members.map((p) => p.name).sort(), ['asm', 'olive']); assert.ok(!team.members.find((p) => p.name === 'olive').email); assert.deepEqual((await asm('GET', '/chat')).body.people.map((p) => p.name), ['olive']);
  for (const u of ['/files/pdf', '/files/pic', '/unlocked', '/backups', '/drive/f']) assert.equal((await asm('GET', S + u)).status, 403, u); assert.deepEqual((await asm('GET', S + '/share')).body, { token: null, script: null, details: null, scriptCues: true });
  // An assistant who can see the To-Do list sees that, and nothing else.
  const role = async (name, can) => (await owner('POST', S + '/roles', { name, can })).body.id, give = (...roles) => owner('PUT', `${S}/members/${uid}/roles`, { roles }), todo = await role('ASM', { todo: 1, nonsense: 9, script: 'x' }); await give(todo);
  r = await sync(asm, 'AS', [], { since: 999, scope: '00000000' }); assert.equal(r.reset, true); assert.deepEqual(types(r), ['day', 'show', 'task']); assert.equal((await asm('GET', S + '/files/pic')).status, 200); assert.equal((await asm('GET', S + '/files/pdf')).status, 404);
  assert.ok(!(await sync(asm, 'AS', [], { since: 999, scope: r.scope })).reset);
  r = await sync(asm, 'AS', [{ id: 'c', type: 'cue', patch: { number: '9' } }, { id: 't', type: 'cue', patch: { text: 'Hacked' } }, { id: 't', type: 'task', patch: { done: { at: 5 } } }, { id: 'ar', type: 'show', patch: { title: 'Mine' } }], { scope: r.scope }); assert.match(r.refused, /role/); assert.equal(r.reset, true);
  const job = r.records.find((x) => x.id === 't').data; assert.equal(job.text, 'Sweep'); assert.equal(job.done.by, 'asm', 'the rest of what was sent still counts'); assert.equal(r.records.find((x) => x.id === 'ar').data.title, 'Areas');
  // Several roles add up. Each area is changed only by those whose role says so.
  const charts = await role('Movement', { charts: 2, chat: 1 }), caller = await role('Caller', { call: 2 }); await give(todo, charts); r = await sync(asm, 'AS', [{ id: 'ch', type: 'chart', patch: { name: 'Two' } }, { id: 'ar', type: 'show', patch: { width: 50 } }], { scope: '' }); assert.ok(!r.refused); assert.deepEqual(types(r), ['chart', 'day', 'show', 'task']); assert.equal(r.records.find((x) => x.id === 'ar').data.width, 50); assert.equal((await asm('GET', '/chat/messages?channel=show:ar')).status, 200);
  await give(caller); r = await sync(asm, 'AS', [{ id: 'r', type: 'run', patch: { at: null } }], { scope: '' }); assert.ok(!r.refused); assert.deepEqual(types(r), ['cue', 'day', 'run', 'script', 'show']); assert.match((await sync(asm, 'AS', [{ id: 'c', type: 'cue', deleted: true }], { scope: '' })).refused, /role/); assert.equal((await asm('GET', S + '/files/pdf')).status, 200);
  await owner('PUT', `${S}/members/${uid}`, { role: 'owner' }); assert.equal((await sync(asm, 'AS', [], { scope: '' })).scope, 'owner'); await owner('PUT', `${S}/members/${uid}`, { role: 'member' }); assert.equal((await sync(asm, 'AS', [], { scope: 'owner' })).reset, true);
  assert.equal((await owner('PUT', `${S}/members/${uid}`, { role: 'nope' })).status, 400); assert.equal((await owner('PUT', `/admin/shows/ar/people/${uid}`, { role: todo })).status, 200); assert.deepEqual((await owner('GET', '/admin')).body.members.find((m) => m.userId === uid && m.showId === 'ar').roles, [todo]);
  await owner('DELETE', S);
});

test('an owner can hold jobs back until they are happening', async () => {
  await owner('POST', '/shows', { id: 'st', title: 'Strict' }); const S = '/shows/st', { token } = (await owner('POST', S + '/invites', { role: 'editor' })).body; await editor('POST', `/invite/${token}`, {});
  let n = 0; const sync = async (c, id, ...ops) => (await c('POST', S + '/sync', { clientId: id, since: 0, scope: c === owner ? 'owner' : '22222111', ops: ops.map((o) => ({ seq: ++n, ...o })) })).body, H = 3600e3, now = Date.now(), rec = (r, id) => r.records.find((x) => x.id === id).data;
  const task = (id, when) => ({ id, type: 'task', patch: { day: 'd', when, text: id, who: [], done: null } }), tick = async (id, at = Date.now()) => !(await sync(editor, 'E', { id, type: 'task', patch: { done: { at, by: 'ed' } } })).refused, untick = (id) => sync(editor, 'E', { id, type: 'task', patch: { done: null } });
  await sync(owner, 'O', { id: 'd', type: 'day', patch: { kind: 'perf', date: '2027-01-01', startAt: now + H, endAt: now + 2 * H } }, task('pre', 'pre'), task('mid', 'mid'), task('post', 'post'), task('post2', 'post'));
  assert.equal(await tick('post'), true, 'off until it is chosen'); await untick('post');
  assert.match((await sync(editor, 'E', { id: 'st', type: 'show', patch: { strict: true } })).refused, /role/, 'only an owner chooses'); await sync(owner, 'O', { id: 'st', type: 'show', patch: { strict: true } });
  for (const id of ['pre', 'mid', 'post']) assert.equal(await tick(id), false, id); let r = await sync(editor, 'E', { id: 'post', type: 'task', patch: { done: { at: 1, by: 'ed' }, text: 'Lock up' } }); assert.match(r.refused, /isn't happening now/); assert.equal(rec(r, 'post').done, null); assert.equal(rec(r, 'post').text, 'Lock up');
  await sync(owner, 'O', { id: 'd', type: 'day', patch: { startAt: now - H } }); assert.equal(await tick('pre', now - 2 * H), false, 'ticked before it started'); assert.equal(await tick('pre'), true);
  await sync(owner, 'O', { id: 'int', type: 'scene', patch: { name: 'Intermission', break: true } }, { id: 'r', type: 'run', patch: { startedAt: now, day: 'd', breakAt: now + 1, ['t:' + (now + 1)]: { kind: 'event', event: 'break' } } }); assert.equal(await tick('mid'), false, 'a hold is not intermission');
  const at = Date.now(); r = await sync(owner, 'O', { id: 'r', type: 'run', patch: { breakAt: at, ['t:' + at]: { kind: 'event', event: 'break', id: 'int' } } }); assert.deepEqual(rec(r, 'd').went, { run: 'r', on: now, mid: at, post: null }); assert.equal(await tick('mid'), true); assert.equal(await tick('post'), false);
  await sync(owner, 'O', { id: 'd', type: 'day', patch: { open: { post: Date.now() } } }); assert.equal(await tick('post'), true, 'opened by hand'); await sync(owner, 'O', { id: 'd', type: 'day', patch: { open: null } }); assert.equal(await tick('post2'), false); assert.equal(await tick('post'), true, 'already done');
  await sync(owner, 'O', { id: 'r', type: 'run', patch: { breakAt: null, endedAt: Date.now() } }); assert.equal(await tick('post2'), true); await owner('DELETE', S);
});

test('a role can make people editors, for as long as they hold it', async () => {
  await owner('POST', '/shows', { id: 'r1', title: 'Roles' }); await owner('POST', '/shows', { id: 'r2', title: 'Other' });
  const crew = client(), crewId = (await crew('POST', `/invite/${(await owner('POST', '/shows/r1/invites', { role: 'viewer' })).body.token}`, acct('crew'))).body.user.id;
  const add = async (show, name, access) => (await owner('POST', `/shows/${show}/roles`, { name, access })).body.id, give = (roles, c = owner) => c('PUT', `/shows/r1/members/${crewId}/roles`, { roles });
  const dsm = await add('r1', 'Deputy', 'editor'), cast = await add('r1', 'Cast', 'viewer'), other = await add('r2', 'Boss', 'editor');
  const can = async () => { const r = (await crew('POST', '/shows/r1/sync', { clientId: 'R', since: 0, ops: [{ seq: Date.now() + Math.random(), id: 'x', type: 'chart', patch: { a: 1 } }] })).body; return !r.rejected && r.role === 'editor'; };
  assert.equal((await crew('POST', '/shows/r1/roles', { name: 'Me', access: 'editor' })).status, 403); assert.equal((await give([dsm], crew)).status, 403); assert.equal((await owner('POST', '/shows/r1/roles', { name: 'X', access: 'owner' })).status, 400);
  await give([cast, other]); assert.equal(await can(), false); // a role from another show gives nothing here
  await give([cast, dsm]); assert.equal(await can(), true); assert.equal((await crew('GET', '/shows')).body.shows.find((s) => s.id === 'r1').role, 'editor'); assert.equal((await give([dsm], crew)).status, 403);
  const t = (await crew('GET', '/shows/r1/members')).body, m = t.members.find((x) => x.id === crewId); assert.equal(m.owner, false); assert.deepEqual(m.roles.sort(), [cast, dsm].sort()); assert.deepEqual(t.roles.map((r) => r.name), ['Cast', 'Deputy', 'Viewer']);
  await owner('PUT', `/shows/r1/roles/${dsm}`, { name: 'Deputy', access: 'viewer' }); assert.equal(await can(), false);
  await owner('PUT', `/shows/r1/roles/${dsm}`, { name: 'Deputy', access: 'editor' }); assert.equal(await can(), true); await owner('DELETE', `/shows/r1/roles/${dsm}`); assert.equal(await can(), false);
  assert.equal((await owner('DELETE', `/shows/r1/members/${crewId}`)).status, 200);
});

test('the site admin can offer one show as the example', async () => {
  await owner('POST', '/shows', { id: 'x1', title: 'Real Show' }); const put = (id, b) => owner('PUT', `/shows/x1/files/${id}`, new Uint8Array(b), { 'X-File-Type': 'text/plain' }); await put('fs', [65]); await put('fp', [66]);
  const add = (seq, id, type, patch) => ({ seq, id, type, patch }); await owner('POST', '/shows/x1/sync', { clientId: 'X', since: 0, ops: [add(1, 'sc', 'script', { fileId: 'fs' }), add(2, 'q', 'cue', { number: '1' }), add(3, 'r', 'run', { notes: 'private' }), add(4, 'f', 'file', { name: 'p', fileId: 'fp' })] });
  assert.equal((await viewer('GET', '/example')).body.title, null); assert.equal((await viewer('GET', '/example/records')).status, 404);
  assert.equal((await editor('PUT', '/shows/x1/example', { on: true })).status, 404); await editor('POST', '/shows', { id: 'x2', title: 'Theirs' }); assert.equal((await editor('PUT', '/shows/x2/example', { on: true })).status, 403);
  assert.equal((await owner('PUT', '/shows/x1/example', { on: true })).status, 200); assert.equal((await stranger('GET', '/example/records')).status, 401);
  const e = (await viewer('GET', '/example/records')).body; assert.equal(e.title, 'Real Show'); assert.deepEqual(e.records.map((r) => r.type).filter((t) => t !== 'show').sort(), ['cue', 'script']); assert.deepEqual(e.files, ['fs']);
  assert.equal((await viewer('GET', '/example/files/fs')).body.toString(), 'A'); assert.equal((await viewer('GET', '/example/files/fp')).status, 404); assert.equal((await viewer('GET', '/shows/x1/files/fs')).status, 404);
  await owner('DELETE', '/shows/x1'); assert.equal((await viewer('GET', '/example')).body.title, null); await editor('DELETE', '/shows/x2');
});

test('chat reaches teammates only, and profiles stay inside the team', async () => {
  await owner('POST', '/shows', { id: 'c1', title: 'Chatty' });
  const { token } = (await owner('POST', '/shows/c1/invites', { role: 'viewer' })).body, pal = client();
  const palId = (await pal('POST', `/invite/${token}`, acct('pal'))).body.user.id, ownId = (await owner('GET', '/me')).body.user.id;
  await owner('POST', '/shows', { id: 'c2', title: 'Elsewhere' });
  const out = client(); await out('POST', `/invite/${(await owner('POST', '/shows/c2/invites', { role: 'editor' })).body.token}`, acct('out'));
  const say = (c, id, channel, body) => c('POST', '/chat/messages', { id, channel, body }), dm = 'dm:' + [ownId, palId].sort().join(':');
  assert.equal((await say(pal, 'm1', 'show:c1', 'Hello all')).status, 200); await say(pal, 'm1', 'show:c1', 'Hello all');
  assert.equal((await say(pal, 'm2', dm, 'Just you')).status, 200);
  assert.equal((await say(out, 'm3', 'show:c1', 'hi')).status, 404);
  assert.equal((await out('GET', `/chat/messages?channel=${dm}`)).status, 404);
  assert.equal((await say(pal, 'm4', 'dm:' + [palId, (await out('GET', '/me')).body.user.id].sort().join(':'), 'x')).status, 403);
  let list = (await owner('GET', '/chat')).body.channels; const ch = (id) => list.find((c) => c.id === id);
  assert.equal(ch('show:c1').unread, 1); assert.equal(ch(dm).unread, 1); assert.equal(ch(dm).title, 'pal');
  const got = (await owner('GET', '/chat/messages?channel=show:c1')).body.messages; assert.equal(got.length, 1);
  await owner('POST', '/chat/read', { channel: 'show:c1', seq: got[0].seq }); list = (await owner('GET', '/chat')).body.channels; assert.equal(ch('show:c1').unread, 0);
  assert.equal((await owner('DELETE', '/chat/messages/m1')).status, 404); assert.equal((await pal('DELETE', '/chat/messages/m1')).status, 200);
  assert.equal((await owner('GET', '/chat/messages?channel=show:c1')).body.messages[0].body, '');
  const me = (await pal('PUT', '/me', { name: 'Pal P', title: 'ASM', color: 'red;' })).body.user; assert.equal(me.name, 'Pal P'); assert.equal(me.profile.title, undefined); /* roles come from the show's owner */ assert.equal(me.profile.color, null);
  assert.equal((await pal('PUT', '/me/avatar', new Uint8Array([60, 115]))).status, 400);
  assert.equal((await pal('PUT', '/me/avatar', new Uint8Array([255, 216, 255, 1]))).status, 200);
  assert.equal((await owner('GET', `/users/${palId}/avatar`)).status, 200); assert.equal((await out('GET', `/users/${palId}`)).status, 404); assert.equal((await out('GET', `/users/${palId}/avatar`)).status, 404);
  const seen = JSON.stringify((await owner('GET', `/users/${palId}`)).body); assert.ok(!/password|avatar":\{/.test(seen));
  assert.equal((await pal('PUT', '/me/password', { current: 'wrong', password: 'another long one' })).status, 400);
  assert.equal((await pal('PUT', '/me/password', { current: 'correct horse', password: 'another long one' })).status, 200); assert.equal((await pal('GET', '/shows')).status, 200);
});

test('the last owner stays, and resets sign everyone out', async () => {
  const people = (await owner('GET', '/shows/s1/members')).body.members;
  const id = (n) => people.find((p) => p.name === n).id;
  assert.equal((await owner('PUT', `/shows/s1/members/${id('olive')}`, { role: 'viewer' })).status, 400);
  assert.equal((await viewer('DELETE', `/shows/s1/members/${id('ed')}`)).status, 403);
  assert.equal((await editor('POST', `/users/${id('vi')}/reset-link`)).status, 403);
  const { token } = (await owner('POST', `/users/${id('vi')}/reset-link`)).body;
  assert.equal((await stranger('POST', `/reset/${token}`, { password: 'brand new pass' })).status, 200);
  assert.equal((await viewer('GET', '/shows')).status, 401);
  assert.equal((await stranger('POST', `/reset/${token}`, { password: 'brand new pass' })).status, 404);
  assert.equal((await owner('DELETE', `/shows/s1/members/${id('ed')}`)).status, 200);
  assert.equal((await editor('GET', '/shows/s1/members')).status, 404);
});

test('shows are backed up before they change, for editors only', async () => {
  const me = client(); await owner('POST', '/shows', { id: 'bk', title: 'Backed' });
  const s = (since, seq, id, patch, type = 'cue') => owner('POST', '/shows/bk/sync', { clientId: 'BK', since, ops: [{ seq, id, type, patch }] });
  await s(0, 1, 'q1', { number: '1' }); const list = async () => (await owner('GET', '/shows/bk/backups')).body.backups;
  assert.equal((await list()).length, 0); // there was nothing to keep yet
  await s(0, 2, 'q1', { number: '2' }); await s(0, 3, 'q1', { number: '3' }); await s(0, 4, 'secret', { name: 'Payroll' }, 'file');
  let all = await list(); assert.equal(all.length, 1); assert.equal(all[0].cues, 1); // once per spell, not once per change
  const got = (await owner('GET', '/shows/bk/backups/' + all[0].id)).body; assert.equal(got.records.find((r) => r.id === 'q1').data.number, '1');
  assert.equal((await owner('POST', '/shows/bk/backups')).status, 200); all = await list(); assert.equal(all.length, 2); assert.ok(all[0].by);
  assert.ok(!/Payroll/.test(JSON.stringify((await owner('GET', '/shows/bk/backups/' + all[0].id)).body)));
  assert.equal((await owner('GET', '/shows/s1/backups/' + all[0].id)).status, 404); assert.ok((await stranger('GET', '/shows/bk/backups')).status >= 401); assert.ok((await me('GET', '/shows/bk/backups/' + all[0].id)).status >= 401);
  const { token } = (await owner('POST', '/shows/bk/invites', { role: 'viewer' })).body; assert.ok(token);
  for (let i = 0; i < 31; i++) await owner('POST', '/shows/bk/backups'); assert.equal((await list()).length, 30);
  assert.equal((await owner('DELETE', '/shows/bk')).status, 200);
});

test('roles shown in chat and on profiles are the ones an owner gave', async () => {
  await owner('POST', '/shows', { id: 'rl', title: 'Rolling' }); const mate = client(), id = (await mate('POST', `/invite/${(await owner('POST', '/shows/rl/invites', { role: 'viewer' })).body.token}`, acct('mate'))).body.user.id;
  const mine = (await owner('GET', '/me')).body.user.id, dm = 'dm:' + [mine, id].sort().join(':'), seen = async () => (await owner('GET', '/chat')).body.people.find((p) => p.id === id).role;
  assert.equal(await seen(), ''); const rid = (await owner('POST', '/shows/rl/roles', { name: 'Fly Crew', access: 'viewer' })).body.id; await owner('PUT', `/shows/rl/members/${id}/roles`, { roles: [rid] }); assert.equal(await seen(), '');
  assert.equal((await mate('GET', '/chat')).body.people.find((p) => p.id === mine).role, 'Owner');
  await mate('POST', '/chat/messages', { id: 'rl1', channel: 'show:rl', body: 'hi' }); await mate('POST', '/chat/messages', { id: 'rl2', channel: dm, body: 'hi' });
  for (const [ch, r] of [['show:rl', 'Fly Crew'], [dm, '']]) assert.equal((await owner('GET', '/chat/messages?channel=' + ch)).body.messages[0].role, r);
  for (const [ch, r] of [['show:rl', 'Owner, Developer'], [dm, 'Owner']]) { await owner('POST', '/chat/messages', { id: 'o' + r.length, channel: ch, body: 'yo' }); assert.equal((await mate('GET', '/chat/messages?channel=' + ch)).body.messages.at(-1).role, r); }
  assert.deepEqual((await mate('GET', '/users/' + mine)).body.user.site, ['Owner', 'Developer']); assert.deepEqual((await mate('GET', '/me/roles')).body.site, []);
  assert.deepEqual((await owner('GET', '/users/' + id)).body.user.roles, [{ show: 'Rolling', role: 'Fly Crew' }]); assert.deepEqual((await mate('GET', '/me/roles')).body.roles, [{ show: 'Rolling', role: 'Fly Crew' }]);
  await owner('DELETE', '/shows/rl');
});

test('a site admin runs every show and account, and nobody else can', async () => {
  const mk = async (n, role = 'viewer') => { const c = client(), r = await c('POST', `/invite/${(await owner('POST', '/shows/ad/invites', { role })).body.token}`, acct(n)); return [c, r.body.user.id]; };
  await owner('POST', '/shows', { id: 'ad', title: 'Admin Show' }); const [ann, annId] = await mk('ann'), [ben, benId] = await mk('ben'), me = (await owner('GET', '/me')).body.user.id;
  await ann('POST', '/shows', { id: 'hers', title: 'Hers' }); const got = async () => (await owner('GET', '/admin')).body;
  for (const [m, u, b] of [['GET', '/admin'], ['PUT', '/admin/notice', { text: 'x' }], ['PUT', `/admin/users/${annId}`, { isAdmin: true }], ['DELETE', `/admin/users/${benId}`], ['POST', `/admin/users/${benId}/sign-out`], ['PUT', `/admin/shows/hers/people/${annId}`, { role: 'owner' }]]) { assert.equal((await ann(m, u, b)).status, 403, u); assert.equal((await client()(m, u, b)).status, 401, u); }
  let d = await got(); assert.ok(d.users.some((u) => u.id === annId && u.seen)); assert.ok(d.shows.some((s) => s.id === 'hers')); assert.ok(d.size > 0); assert.ok(!/password|scrypt/.test(JSON.stringify(d.users)));
  // A show the admin isn't on: open, change, manage people. Its chat stays with its team.
  assert.ok(!(await owner('GET', '/shows')).body.shows.some((s) => s.id === 'hers')); const r = (await owner('POST', '/shows/hers/sync', { clientId: 'AD', since: 0, ops: [{ seq: 1, id: 'hers', type: 'show', patch: { title: 'Renamed' } }] })).body; assert.equal(r.role, 'owner'); assert.equal((await ann('GET', '/shows')).body.shows.find((s) => s.id === 'hers').title, 'Renamed');
  assert.equal((await ben('GET', '/shows/hers/members')).status, 404); assert.equal((await owner('GET', '/chat/messages?channel=show:hers')).status, 404); assert.equal((await owner('GET', '/shows/nope/members')).status, 404);
  assert.equal((await owner('PUT', `/admin/shows/hers/people/${benId}`, { role: 'editor' })).status, 200); assert.equal((await ben('GET', '/shows/hers/members')).status, 200); assert.equal((await owner('PUT', `/admin/shows/hers/people/${annId}`, { role: 'viewer' })).status, 400);
  // Someone suspended can sign in, and gets the message and nothing else.
  assert.equal((await owner('PUT', `/admin/users/${benId}`, { suspended: true, suspendNote: 'See me first.' })).status, 200);
  const shut = await ben('GET', '/shows'); assert.equal(shut.status, 403); assert.equal(shut.body.held.message, 'See me first.');
  const again = await ben('POST', '/login', acct('ben')); assert.equal(again.status, 200); assert.ok(!again.body.user); assert.equal(again.body.held.message, 'See me first.'); assert.equal((await ben('GET', '/me')).body.user, null);
  for (const [m, u] of [['GET', '/chat'], ['GET', '/shows/ad/members'], ['POST', '/shows'], ['PUT', '/me/profile'], ['POST', '/invite/x'], ['POST', '/signup']]) assert.equal((await ben(m, u, m === 'GET' ? undefined : {})).status, 403, u);
  await owner('PUT', `/admin/users/${benId}`, { suspendNote: 'Changed.' }); assert.equal((await ben('GET', '/me')).body.held.message, 'Changed.');
  await owner('PUT', `/admin/users/${benId}`, { suspended: false }); assert.equal((await ben('POST', '/login', acct('ben'))).status, 200);
  assert.equal((await owner('PUT', `/admin/users/${benId}`, { email: 'ann@example.com' })).status, 409); assert.equal((await owner('PUT', `/admin/users/${benId}`, { name: 'Benny', email: 'BEN2@example.com' })).status, 200); assert.equal((await ben('GET', '/me')).body.user.email, 'ben2@example.com');
  assert.equal((await owner('PUT', `/admin/users/${me}`, { isAdmin: false })).status, 400); assert.equal((await owner('PUT', `/admin/users/${me}`, { suspended: true })).status, 400); assert.equal((await owner('DELETE', `/admin/users/${me}`)).status, 400);
  await owner('PUT', `/admin/users/${benId}`, { isAdmin: true }); assert.equal((await ben('GET', '/admin')).status, 200);
  // Another admin can't take over the owner's account.
  for (const [m, u, b] of [['PUT', '', { isAdmin: false }], ['PUT', '', { suspended: true }], ['PUT', '', { email: 'x@example.com' }], ['DELETE', ''], ['POST', '/sign-out']]) assert.equal((await ben(m, `/admin/users/${me}${u}`, b)).status, 403, m + u);
  assert.equal((await ben('POST', `/users/${me}/reset-link`)).status, 403);
  // Nor change what the owner is on a show, even one the admin owns. Admins can do the rest, including making admins.
  assert.equal((await ben('PUT', `/admin/shows/ad/people/${me}`, { role: 'viewer' })).status, 403); assert.equal((await ben('PUT', `/shows/ad/members/${me}`, { role: 'viewer' })).status, 403); assert.equal((await ben('DELETE', `/shows/ad/members/${me}`)).status, 403);
  assert.equal((await ben('PUT', `/admin/users/${annId}`, { isAdmin: true })).status, 200); assert.equal((await owner('PUT', `/admin/users/${me}`, { isAdmin: false })).status, 400); await ben('PUT', `/admin/users/${annId}`, { isAdmin: false });
  d = (await ben('GET', '/admin')).body; assert.deepEqual(d.users.filter((u) => u.isOwner).map((u) => u.id), [me]);
  await owner('PUT', `/admin/users/${benId}`, { isAdmin: false }); assert.equal((await ben('GET', '/admin')).status, 403);
  // Deleting the only owner hands the show to the admin.
  assert.equal((await owner('DELETE', `/admin/users/${annId}`)).body.kept, 1); assert.equal((await ann('GET', '/shows')).status, 401); assert.equal((await owner('GET', '/shows')).body.shows.find((s) => s.id === 'hers').role, 'owner');
  await owner('PUT', '/admin/notice', { text: 'Tech on Friday' }); assert.equal((await ben('GET', '/notice')).body.text, 'Tech on Friday'); await owner('PUT', '/admin/notice', { text: '' });
  assert.ok((await got()).log.some((l) => /Deleted the account of ann/.test(l.what))); await owner('DELETE', '/shows/hers'); await owner('DELETE', '/shows/ad');
});

test('anyone can make an account, until the admin says otherwise', async () => {
  const c = client(); assert.equal((await c('GET', '/me')).body.signup, true);
  const u = (await c('POST', '/signup', { ...acct('nia'), isAdmin: true })).body.user; assert.equal(u.isAdmin, false); assert.deepEqual((await c('GET', '/shows')).body.shows, []);
  assert.equal((await client()('POST', '/signup', acct('nia'))).status, 409); assert.equal((await client()('POST', '/signup', { ...acct('zed'), password: 'short' })).status, 400);
  assert.equal((await c('PUT', '/admin/signup', { on: false })).status, 403); await owner('PUT', '/admin/signup', { on: false });
  assert.equal((await client()('GET', '/me')).body.signup, false); assert.equal((await client()('POST', '/signup', acct('zed'))).status, 403); await owner('PUT', '/admin/signup', { on: true });
});

test('role templates: admins make them, any owner brings them in', async () => {
  const c = client(); await c('POST', '/login', acct('nia')); await c('POST', '/shows', { id: 'tp', title: 'Nia Show' });
  assert.equal((await c('POST', '/admin/role-templates', { name: 'X', access: 'viewer' })).status, 403);
  await owner('POST', '/admin/role-templates', { name: 'Fly Crew, Props, props', access: 'viewer' }); await owner('POST', '/admin/role-templates', { name: 'Deputy', access: 'editor' });
  let t = (await c('GET', '/role-templates')).body.roles; assert.deepEqual(t.map((r) => r.name), ['Deputy', 'Fly Crew', 'Props']);
  await c('POST', '/shows/tp/roles', { name: 'fly crew', access: 'viewer' });
  assert.equal((await c('POST', '/shows/tp/roles/import', { ids: t.map((r) => r.id) })).body.added, 2); assert.equal((await c('POST', '/shows/tp/roles/import', { ids: t.map((r) => r.id) })).body.added, 0);
  assert.deepEqual((await c('GET', '/shows/tp/members')).body.roles.map((r) => [r.name, r.access]).sort(), [['Deputy', 'editor'], ['Props', 'viewer'], ['fly crew', 'viewer']]);
  assert.equal((await client()('POST', '/shows/s1/roles/import', { ids: [] })).status, 401);
  await owner('PUT', '/admin/role-templates/' + t[0].id, { name: 'Deputy SM', access: 'viewer' }); await owner('DELETE', '/admin/role-templates/' + t[1].id);
  assert.deepEqual((await c('GET', '/role-templates')).body.roles.map((r) => r.name), ['Deputy SM', 'Props']);
});

test('the show details link gives the times and scene names, and nothing else', async () => {
  await owner('POST', '/shows', { id: 'sd', title: 'Boards' }); const S = '/shows/sd', t = Date.now() - 600e3; let n = 0;
  const s = async (...ops) => assert.ok(!(await owner('POST', S + '/sync', { clientId: 'SD', since: 0, ops: ops.map(([id, type, patch]) => ({ seq: ++n, id, type, patch })) })).body.rejected);
  await s(['a', 'scene', { name: 'One', order: 1 }], ['b', 'scene', { name: 'Two', order: 2 }], ['q', 'cue', { kind: 'cue', page: 1, x: 0.5, y: 0.5, number: '1', text: 'HUSH1' }],
    ['r0', 'run', { startedAt: 1000, endedAt: 700e3, notes: 'HUSH2', by: 'HUSH3', ['t:1001']: { kind: 'scene', id: 'preshow' }, ['t:60000']: { kind: 'scene', id: 'a', label: 'One' }, ['t:360000']: { kind: 'scene', id: 'b', label: 'Two' } }]);
  assert.equal((await editor('POST', S + '/share', { on: true, kind: 'details' })).status, 404); assert.equal((await stranger('GET', '/public-details/null')).status, 404);
  const { token } = (await owner('POST', S + '/share', { on: true, kind: 'details' })).body, P = '/public-details/' + token, get = async () => (await stranger('GET', P)).body; assert.equal((await owner('GET', S + '/share')).body.details, token);
  const idle = await get(); assert.deepEqual([idle.title, idle.on], ['Boards', null]); assert.ok(Math.abs(idle.now - Date.now()) < 5000);
  await s(['r1', 'run', { startedAt: t, notes: 'HUSH4', by: 'Olive', device: 'HUSH6', at: { id: 'a', kind: 'scene', i: 0 }, ['t:' + (t + 5000)]: { kind: 'scene', id: 'a', label: 'One' } }]);
  const d = await get(); assert.deepEqual(d.on, { startedAt: t, by: 'Olive', state: 'scene', title: 'Scene 1', name: 'One', from: t + 5000, held: null, back: null, mins: null, next: { title: 'Scene 2', name: 'Two', kind: 'scene' }, usual: 300e3 }); assert.ok(!JSON.stringify(d).includes('HUSH'));
  // Text from the Control Panel: tidied, gone when the show starts, and only for those who call.
  assert.deepEqual([d.board, d.look.start, d.look.startText, d.look.endText, d.look.sounds.m10, d.began, d.ended], [null, '#1f8a57', 'The Show Has Started', 'The Show Has Ended', 'chime', { at: t, run: t }, null]);
  const board = (at, x) => ({ board: { id: 'b1', at, lines: [{ h: 2, text: ' Half hour ', color: '#FF0000', extra: 'HUSH7' }, { h: 9, text: 'x'.repeat(300), color: 'url(x)' }, { text: '  ' }, 5], ...x } });
  await s(['sd', 'show', { ...board(t - 1), boardLook: { start: '#112233', end: 'red' }, screen: { volume: 900, secs: 4, by: false, sounds: { m10: 'gong', m5: '../x' } } }]); assert.equal((await get()).board, null, 'put up before the show started'); { const l = (await get()).look; assert.deepEqual([l.start, l.end, l.volume, l.secs, l.by, l.next, l.sounds.m10, l.sounds.m5], ['#112233', '#7a45c4', 100, 3, false, true, 'gong', 'chime']); }
  await s(['sd', 'show', board(t + 6000)]); assert.deepEqual((await get()).board, { id: 'b1', at: t + 6000, until: null, timer: null, lines: [{ h: 2, text: 'Half hour', color: '#FF0000' }, { h: 1, text: 'x'.repeat(200), color: '#ffffff' }] }); await s(['sd', 'show', { board: null }]); assert.equal((await get()).board, null);
  await s(['b', 'scene', { name: 'Two again' }], ['sd', 'show', { title: 'New name' }]); assert.deepEqual([(await get()).on.next.name, (await get()).title], ['Two again', 'New name'], 'a change is seen at once');
  const over = Date.now(); await s(['r1', 'run', { endedAt: over }]); assert.equal((await get()).on, null); assert.equal((await get()).ended, over);
  assert.equal((await stranger('GET', '/public/' + token)).status, 404); assert.equal((await stranger('GET', '/public-script/' + token)).status, 404);
  const next = (await owner('POST', S + '/share', { on: true, kind: 'details' })).body.token; assert.equal((await stranger('GET', P)).status, 404); assert.equal((await stranger('GET', '/public-details/' + next)).status, 200);
  await owner('DELETE', S); assert.equal((await stranger('GET', '/public-details/' + next)).status, 404, 'gone with the show');
});

test('the lock on the greenroom screen', async () => {
  const S = '/shows/lockd'; await owner('POST', '/shows', { id: 'lockd', title: 'Lock' }); const ids = Object.fromEntries((await owner('GET', S + '/members')).body.members.map((m) => [m.email, m.id])), me = Object.values(ids)[0];
  const inv = (await owner('POST', S + '/invites', { role: 'viewer' })).body.token; await editor('POST', '/invite/' + inv, {}); const ed = (await owner('GET', S + '/members')).body.members.find((m) => m.id !== me).id;
  const { token } = (await owner('POST', S + '/share', { on: true, kind: 'details' })).body, P = '/public-details/' + token, pin = (who, id, p) => who('PUT', `${S}/members/${id}/pin`, { pin: p });
  assert.equal((await stranger('POST', P + '/unlock', { pin: '1234' })).status, 403); for (const bad of ['123', '123456789', '12a4', 1234, '']) assert.equal((await pin(owner, me, bad)).status, 400, String(bad));
  assert.equal((await pin(editor, ed, '5555')).status, 403, 'only owners set them'); assert.equal((await pin(owner, me, '246810')).status, 200); assert.equal((await pin(owner, ed, '246810')).status, 409); assert.equal((await pin(owner, ed, '1357')).status, 200); assert.equal((await pin(owner, 'nobody', '9999')).status, 404);
  assert.deepEqual((await owner('GET', S + '/members')).body.members.map((m) => m.pin), [true, true]); assert.ok(!JSON.stringify((await editor('GET', S + '/members')).body).includes('"pin"')); assert.ok(!JSON.stringify((await owner('GET', S + '/members')).body).includes('246810'));
  assert.equal((await stranger('POST', P + '/unlock', { pin: '0000' })).status, 403); const on = (await stranger('POST', P + '/unlock', { pin: '1357' })).body, key = on.key; assert.ok(key && on.name); const panel = (patch, k = key) => stranger('POST', P + '/panel', { key: k, ...(patch ? { patch } : {}) });
  assert.equal((await panel(null, 'x')).status, 401); assert.equal((await stranger('POST', P + '/panel', {})).status, 401); let p = (await panel({ board: { id: 'q', at: 5, lines: [{ h: 1, text: 'Hi', color: '#ffffff' }] } })).body; assert.deepEqual(Object.keys(p.show), ['board'], 'only what the panel changes'); assert.equal((await stranger('GET', P)).body.board.lines[0].text, 'Hi');
  for (const k of ['title', 'strict', 'quick', 'sm', 'bp:../x']) assert.equal((await panel({ [k]: 'x' })).status, 400, k); assert.equal((await owner('POST', S + '/sync', { clientId: 'lk', since: 0, ops: [] })).body.records.find((x) => x.type === 'show').data.title, undefined);
  // Sounds: rung at once, and the show's own.
  await stranger('GET', P + '?screen=s1&loud=0'); await stranger('GET', P + '?screen=s2&loud=1'); assert.deepEqual((await owner('POST', S + '/ring', { sound: 'gong' })).body, { on: 2, loud: 1 }); const rung = (await stranger('GET', P)).body.ring; assert.equal(rung.sound, 'gong'); assert.equal((await editor('POST', S + '/ring', { sound: 'gong' })).status, 403); assert.equal((await stranger('POST', P + '/ring', { key: 'x', sound: 'gong' })).status, 401);
  assert.equal((await stranger('POST', P + '/ring', { key, sound: 'bell' })).status, 200); assert.notEqual((await stranger('GET', P)).body.ring.id, rung.id);
  const w = Buffer.alloc(100); w.write('RIFF', 0); w.write('WAVE', 8); const up = (who, url, b) => who('PUT', url, b, { type: 'audio/wav' });
  assert.equal((await up(owner, S + '/sounds/a1', Buffer.alloc(100))).status, 400); assert.equal((await up(editor, S + '/sounds/a1', w)).status, 403); assert.equal((await up(stranger, P + '/sound/a1', w)).status, 401); assert.equal((await up(stranger, `${P}/sound/a1?key=${key}`, w)).status, 200); await panel({ 'snd:a1': { name: 'Mine', at: 1 } });
  assert.equal((await stranger('GET', P + '/sound/a1')).status, 200); assert.deepEqual((await stranger('GET', P)).body.sounds, ['a1']); await owner('POST', S + '/sync', { clientId: 'lk', since: 0, ops: [{ seq: 1, id: 'lockd', type: 'show', patch: { 'snd:a1': null } }] }); assert.equal((await stranger('GET', P + '/sound/a1')).status, 404); assert.deepEqual((await stranger('GET', P)).body.sounds, []);
  // It ends when they lock it, or when the number is changed or taken away.
  await pin(owner, ed, null); assert.equal((await panel()).status, 401); const k2 = (await stranger('POST', P + '/unlock', { pin: '246810' })).body.key; assert.equal((await panel(null, k2)).status, 200); await stranger('POST', P + '/lock', { key: k2 }); assert.equal((await panel(null, k2)).status, 401);
  let last; for (let i = 0; i < 12; i++) last = await stranger('POST', P + '/unlock', { pin: '1111' }); assert.equal(last.status, 429, 'guessing is stopped'); await owner('DELETE', S);
});

test('the Stage Manager is told when a break is nearly over', async () => {
  await owner('POST', '/shows', { id: 'bk', title: 'Break Show' }); const S = '/shows/bk', rem = app.locals.reminders; let n = 0;
  const run = async (patch, x) => { assert.ok(!(await owner('POST', S + '/sync', { clientId: 'BK', since: 0, ops: [{ seq: ++n, id: 'r', type: 'run', patch, ...x }] })).body.rejected); await new Promise((ok) => setTimeout(ok, 120)); };
  await owner('POST', '/push', { endpoint: 'https://fcm.googleapis.com/fcm/send/smbreak', keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) } });
  const t = Date.now(), len = (m) => ({ breakMins: m, breakEnds: t + m * 60e3, breakBack: '3:30 PM', breakName: 'Intermission' }), said = () => pushes.splice(0).filter((p) => p.to === 'smbreak').map((p) => [p.title, p.body]), at = async (m, s = 1) => { await rem.sweep(t + m * 60e3 + s * 1000); return said(); }, left = (m, back = '3:30 PM') => [['olive', `Intermission ends in ${m} minutes. Places at ${back}.\nBreak Show`]];
  pushes.length = 0; await run({ startedAt: t, breakAt: t }); assert.deepEqual(await at(5), [], 'no length yet');
  await run(len(15)); assert.deepEqual(await at(0), [], 'not 15 for a break of 15'); assert.deepEqual(await at(4), []); assert.deepEqual(await at(5), left(10)); assert.deepEqual(await at(5, 5), [], 'once'); assert.deepEqual(await at(10), left(5)); assert.deepEqual(await at(13), left(2)); assert.deepEqual(await at(15), []);
  await run({ ...len(20), breakBack: '3:35 PM' }); assert.deepEqual(await at(5), left(15, '3:35 PM'), 'made longer'); assert.deepEqual(await at(12), [], 'too late to say'); assert.deepEqual(await at(15), left(5, '3:35 PM'));
  await run({ breakAt: null, breakMins: null, breakEnds: null }); assert.deepEqual(await at(18), [], 'ended early');
  await run({ breakAt: t, ...len(30) }); await run({}, { deleted: true }); assert.deepEqual(await at(15), []);
  await owner('POST', '/push/off', { endpoint: 'https://fcm.googleapis.com/fcm/send/smbreak' }); await owner('DELETE', S);
});

test('the script link gives the script and nothing else', async () => {
  await owner('POST', '/shows', { id: 'sl', title: 'Linked' }); const S = '/shows/sl', r = (seq, id, type, patch) => ({ seq, id, type, patch });
  await owner('PUT', S + '/files/pdf1', new Uint8Array([37, 80, 68, 70]), { 'X-File-Type': 'application/pdf' }); await owner('PUT', S + '/files/priv1', new Uint8Array([9]), { 'X-File-Type': 'application/pdf' });
  await owner('POST', S + '/sync', { clientId: 'SL', since: 0, ops: [r(1, 'sc', 'script', { fileId: 'pdf1', format: 'pdf', firstPage: 2, title: 'HUSH1' }), r(2, 'd', 'dept', { code: 'LxQ', name: 'Lights', color: '#123456' }), r(3, 'q', 'cue', { kind: 'cue', dept: 'd', number: '1', page: 1, x: 0.5, y: 0.5, text: 'HUSH2', chartId: 'HUSH3' }), r(4, 'n', 'cue', { kind: 'note', text: 'Cross left', page: 1, x: 0.5, y: 0.6 }), r(5, 'run1', 'run', { notes: 'HUSH4', startedAt: 1 }), r(6, 'f', 'file', { name: 'HUSH5', fileId: 'priv1' })] });
  assert.equal((await stranger('GET', '/public-script/null')).status, 404); assert.equal((await editor('POST', S + '/share', { on: true, kind: 'script' })).status, 404);
  const { token } = (await owner('POST', S + '/share', { on: true, kind: 'script' })).body, P = '/public-script/' + token, d = (await stranger('GET', P)).body;
  assert.equal(d.title, 'Linked'); assert.equal(d.cues.length, 2); assert.equal(d.cues.find((c) => c.id === 'n').text, 'Cross left'); assert.ok(!/HUSH/.test(JSON.stringify(d)), JSON.stringify(d));
  assert.equal((await stranger('GET', P + '/file')).body.length, 4); assert.equal((await stranger('GET', '/public/' + token)).status, 404); assert.equal((await client()('GET', S + '/files/pdf1')).status, 401);
  const files = (await owner('POST', S + '/share', { on: true })).body.token; assert.equal((await stranger('GET', '/public-script/' + files)).status, 404); assert.equal((await stranger('GET', '/public/' + files)).status, 200); assert.ok(!JSON.stringify((await stranger('GET', '/public/' + files)).body).includes('pdf1'));
  await owner('PUT', S + '/share', { cues: false }); const bare = (await stranger('GET', P)).body; assert.deepEqual([bare.cues, bare.marks, bare.scenes, bare.depts], [[], [], [], []]);
  await owner('POST', S + '/share', { on: false, kind: 'script' }); assert.equal((await stranger('GET', P)).status, 404); assert.equal((await stranger('GET', P + '/file')).status, 404); assert.equal((await stranger('GET', '/public/' + files)).status, 200); await owner('DELETE', S);
});

test('notifications go to the right people, and only while they are signed in', async () => {
  const ec = createECDH('prime256v1'); ec.generateKeys(); const keys = { p256dh: ec.getPublicKey('base64url'), auth: randomBytes(16).toString('base64url') }, at = (n) => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/' + n, keys });
  for (const bad of ['http://fcm.googleapis.com/x', 'https://localhost/x', 'https://fcm.googleapis.com.evil.com/x', 'https://evil.com/fcm.googleapis.com', 'https://169.254.169.254/', 'https://fcm.googleapis.com:8443/x', 'nope']) assert.ok(!goodAddress(bad), bad); for (const ok of ['https://web.push.apple.com/Q', 'https://wns2-by3p.notify.windows.com/w', 'https://updates.push.services.mozilla.com/wpush/v2/a']) assert.ok(goodAddress(ok), ok);
  await owner('POST', '/shows', { id: 'pn', title: 'Push Show' }); const mk = async (n) => { const c = client(), r = await c('POST', `/invite/${(await owner('POST', '/shows/pn/invites', { role: 'viewer' })).body.token}`, acct(n)); return [c, r.body.user.id]; };
  const [amy, amyId] = await mk('amy'), [bo, boId] = await mk('bo'), me = (await owner('GET', '/me')).body.user.id; let n = 0;
  const say = async (c, channel, body) => { pushes.length = 0; await c('POST', '/chat/messages', { id: 'pn' + n++, channel, body }); await new Promise((r) => setTimeout(r, 150)); return pushes.map((p) => p.to).sort(); };
  assert.equal((await client()('GET', '/push')).status, 401); assert.equal((await amy('POST', '/push', { endpoint: 'https://evil.com/x', keys })).status, 400); assert.equal((await amy('POST', '/push', { endpoint: at('x').endpoint })).status, 400);
  const k = (await amy('GET', '/push')).body.key; assert.equal((await bo('GET', '/push')).body.key, k); assert.ok(!/privateKey/.test(JSON.stringify((await owner('GET', '/admin')).body)));
  await amy('POST', '/push', at('amy')); await bo('POST', '/push', { ...at('bo'), shows: false }); await owner('POST', '/push', at('own'));
  assert.deepEqual(await say(owner, 'show:pn', 'Places'), ['amy']); assert.equal(pushes[0].title, 'olive', 'from whoever wrote it'); assert.equal(pushes[0].body, 'Places\nPush Show'); assert.equal(pushes[0].url, '/#/chat/show%3Apn');
  const real = webpush.generateRequestDetails(at('amy'), 'hello', pushes[0].o); assert.equal(real.headers.TTL, 86400); assert.match(real.headers.Authorization, /^vapid t=/); assert.ok(real.body.length > 20);
  const dm = 'dm:' + [me, boId].sort().join(':'); assert.deepEqual(await say(owner, dm, 'x'.repeat(400)), ['bo']); assert.equal(pushes[0].title, 'olive'); assert.equal(pushes[0].body.length, 180); assert.deepEqual(await say(bo, dm, 'hi'), ['own']);
  await amy('GET', '/chat/messages?channel=show:pn'); assert.deepEqual(await say(owner, 'show:pn', 'seen on screen'), []); // it is open in front of them
  pushes.length = 0; await bo('POST', '/push/test'); assert.deepEqual(pushes.map((p) => p.to), ['bo']);
  // An admin's test ping: to one person or everyone, saying what became of it.
  assert.equal((await bo('POST', '/admin/ping', { to: 'all' })).status, 403); assert.equal((await owner('POST', '/admin/ping', { to: 'nobody' })).status, 404);
  pushes.length = 0; assert.deepEqual((await owner('POST', '/admin/ping', { to: boId, body: 'Hello' })).body, { sent: 1, failed: 0, off: 0 }); assert.deepEqual(pushes.map((p) => [p.to, p.body]), [['bo', 'Hello']]);
  pushes.length = 0; assert.equal((await owner('POST', '/admin/ping', { to: 'all' })).body.sent, 3); assert.deepEqual(pushes.map((p) => p.to).sort(), ['amy', 'bo', 'own']);
  const seen = (await owner('GET', '/admin')).body; assert.equal(seen.users.find((u) => u.id === boId).devices, 1); assert.match(seen.log[0].what, /test ping to everyone/);
  // A quick message reaches everyone on the show, even with show chats off, and names who it couldn't reach.
  await owner('POST', '/push', at('own')); const cy = await mk('cy'), q = (c, id, body) => c('POST', '/shows/pn/quick', { id, body }); pushes.length = 0;
  assert.equal((await q(bo, 'qk0', 'Places')).status, 403); assert.equal((await q(owner, 'qk0', ' ')).status, 400);
  assert.deepEqual((await q(owner, 'qk1', 'Places')).body, { reached: 2, missed: ['cy'] }); assert.deepEqual(pushes.map((p) => p.to).sort(), ['amy', 'bo']); assert.equal(pushes[0].o.TTL, 900); assert.equal(pushes[0].title, 'olive'); assert.equal(pushes[0].body, 'Places\nPush Show');
  assert.equal((await q(owner, 'qk1', 'Places')).body.reached, 0); assert.equal(pushes.length, 2); assert.equal((await cy[0]('GET', '/chat/messages?channel=show:pn')).body.messages.at(-1).body, 'Places');
  await bo('POST', '/push/off', at('own')); assert.deepEqual(await say(bo, dm, 'still'), ['own']); // someone else's stays
  await owner('PUT', `/admin/users/${boId}`, { suspended: true }); assert.deepEqual(await say(owner, dm, 'held'), []); await owner('PUT', `/admin/users/${boId}`, { suspended: false }); assert.deepEqual(await say(owner, dm, 'back'), ['bo']);
  await bo('POST', '/logout'); assert.deepEqual(await say(owner, dm, 'out'), []);
  await amy('POST', '/push', at('gone')); await say(owner, 'show:pn', 'a'); assert.equal((await db.q('select 1 from push_subs where user_id=$1', [amyId])).length, 0 + (await db.q("select 1 from push_subs where endpoint like '%/gone'")).length);
  await amy('POST', '/push', at('gone')); assert.deepEqual((await owner('POST', '/admin/ping', { to: amyId })).body, { sent: 0, failed: 0, off: 1 });
  await owner('DELETE', '/shows/pn'); await owner('POST', '/push/off', at('own'));
});

test('someone suspended can appeal once, and only the owner answers', async () => {
  const c = client(), id = (await c('POST', '/signup', acct('sus'))).body.user.id, x = client(), adminId = (await x('POST', '/signup', acct('adm'))).body.user.id, me = (await owner('GET', '/me')).body.user.id, dm = 'dm:' + [id, me].sort().join(':'); await owner('PUT', `/admin/users/${adminId}`, { isAdmin: true });
  assert.equal((await c('POST', '/appeal', { body: 'x' })).status, 400); assert.equal((await client()('POST', '/appeal', { body: 'x' })).status, 400);
  await x('PUT', `/admin/users/${id}`, { suspended: true, suspendNote: 'Why' }); assert.equal((await c('GET', '/me')).body.held.appeal, null); assert.equal((await c('POST', '/appeal', { body: ' ' })).status, 400);
  assert.equal((await c('POST', '/appeal', { body: 'Sorry' })).body.held.appeal, 'pending'); assert.equal((await c('POST', '/appeal', { body: 'Again' })).status, 409); assert.equal((await c('GET', '/chat')).status, 403);
  const msg = async () => (await owner('GET', '/chat/messages?channel=' + dm)).body.messages.at(-1); let m = await msg(); assert.deepEqual([m.body, m.appeal], ['Sorry', 'pending']); assert.ok((await owner('GET', '/chat')).body.channels.some((ch) => ch.id === dm && ch.unread === 1));
  assert.equal((await x('GET', '/admin')).body.users.find((u) => u.id === id).appeal, 'pending'); assert.equal((await x('POST', '/appeals/' + m.id, { approve: true })).status, 403); assert.equal((await c('POST', '/appeals/' + m.id, { approve: true })).status, 403);
  assert.equal((await owner('POST', '/appeals/' + m.id, { approve: false })).status, 200); assert.equal((await c('GET', '/me')).body.held.appeal, 'rejected'); assert.equal((await c('POST', '/appeal', { body: 'Again' })).status, 409); assert.equal((await owner('POST', '/appeals/' + m.id, { approve: true })).status, 409);
  await owner('PUT', `/admin/users/${id}`, { suspendNote: 'Still' }); assert.equal((await c('GET', '/me')).body.held.appeal, 'rejected'); // new words are not a new suspension
  await owner('PUT', `/admin/users/${id}`, { suspended: false }); assert.equal((await c('GET', '/shows')).status, 200); await new Promise((r) => setTimeout(r, 20)); await owner('PUT', `/admin/users/${id}`, { suspended: true });
  assert.equal((await c('POST', '/appeal', { body: 'Second time' })).status, 200); m = await msg(); assert.equal((await owner('POST', '/appeals/' + m.id, { approve: true })).status, 200); assert.equal((await c('GET', '/me')).body.user.id, id); assert.equal((await msg()).appeal, 'approved');
  assert.equal((await owner('POST', '/chat/messages', { id: 'ap1', channel: dm, body: 'Welcome back' })).status, 200); assert.equal((await c('POST', '/chat/messages', { id: 'ap2', channel: dm, body: 'Thanks' })).status, 200); assert.equal((await c('POST', '/chat/messages', { id: 'ap3', channel: 'dm:' + [id, adminId].sort().join(':'), body: 'hi' })).status, 403);
  await owner('DELETE', `/admin/users/${id}`); await owner('DELETE', `/admin/users/${adminId}`);
});

test('devices with the Call page open know of each other', async () => {
  await owner('POST', '/shows', { id: 'tg', title: 'Together' }); const v = client(); await v('POST', `/invite/${(await owner('POST', '/shows/tg/invites', { role: 'viewer' })).body.token}`, acct('tgv'));
  const at = async (c, id, here) => (await c('POST', '/shows/tg/sync', { clientId: id, since: 0, ops: [], here })).body.others;
  assert.equal(await at(owner, 'T1'), undefined, 'not on the page'); assert.deepEqual(await at(owner, 'T1', 'Mac'), []);
  const [o] = await at(v, 'T2', 'iPad'); assert.equal(o.id, 'T1'); assert.equal(o.device, 'Mac'); assert.equal(o.name, 'olive'); assert.ok(!o.lost && !('at' in o));
  assert.deepEqual((await at(owner, 'T1', 'Mac')).map((d) => [d.id, d.name]), [['T2', 'tgv']]); assert.equal(await at(v, 'T3', '<b>x</b>'), undefined);
  const real = Date.now; Date.now = () => real() + 12e3; try { assert.equal((await at(owner, 'T1', 'Mac'))[0].lost, true); } finally { Date.now = real; }
  await at(v, 'T2', false); assert.deepEqual(await at(owner, 'T1', 'Mac'), [], 'left the page'); await owner('DELETE', '/shows/tg');
});
