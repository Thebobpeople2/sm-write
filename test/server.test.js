import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { createApp } from '../server/app.js';

let db, srv, base;
before(async () => {
  db = await openDb({ dir: 'memory://', url: process.env.TEST_DATABASE_URL || '' });
  srv = createApp(db).listen(0);
  await new Promise((r) => srv.once('listening', r));
  base = `http://127.0.0.1:${srv.address().port}/api`;
});
after(async () => { srv.closeAllConnections(); srv.close(); await db.close(); });

function client() {
  let cookie = '';
  return async (method, url, body, headers = {}) => {
    const raw = body instanceof Uint8Array;
    const r = await fetch(base + url, { method, headers: { 'X-App': '1', cookie, ...(raw ? {} : { 'Content-Type': 'application/json' }), ...headers }, body: body && (raw ? body : JSON.stringify(body)) });
    const set = r.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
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
    assert.deepEqual((await c('GET', `/invite/${token}`)).body, { title: 'Our Show', role });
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
