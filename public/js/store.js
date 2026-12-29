// Offline-first storage. Every edit is written to this browser's database first, queued, and sent
// to the server when there is a connection. Nothing in the UI waits for the network.
import { uid } from './logic.js';
import { EVERYTHING, LOOK, changes, merge } from './access.js';

const wrap = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const done = (t) => new Promise((ok, no) => { t.oncomplete = ok; t.onerror = t.onabort = () => no(t.error); });
export class ApiError extends Error { constructor(status, msg, more) { super(msg); this.status = status; this.more = more; } }

export async function api(method, url, body, { type, raw } = {}) {
  let r;
  try {
    r = await fetch('/api' + url, {
      method, headers: { 'X-App': '1', ...(type ? { 'X-File-Type': type, 'Content-Type': 'application/octet-stream' } : body ? { 'Content-Type': 'application/json' } : {}) },
      body: type ? body : body && JSON.stringify(body), signal: AbortSignal.timeout(type || raw ? 180000 : 25000),
    });
  } catch { throw new ApiError(0, "Can't reach the server. Check your connection and try again."); }
  if (raw && r.ok) return r.blob();
  const isJson = (r.headers.get('content-type') || '').includes('json');
  const data = isJson ? await r.json().catch(() => ({})) : {};
  if (data.held && !r.ok) dispatchEvent(new CustomEvent('pc-held', { detail: data.held }));
  if (!r.ok || !isJson) throw new ApiError(r.ok ? 0 : r.status, data.error || 'The server is not responding properly. Try again shortly.', data);
  return data;
}

let db, clientId, dbName;
export const getClientId = () => clientId;
/** What to call this device when another one says it is connected to it. */
const device = () => { const u = navigator.userAgent, touch = navigator.maxTouchPoints > 1; return /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) || (/Macintosh/.test(u) && touch) ? 'iPad' : /Android/.test(u) ? (/Mobile/.test(u) ? 'phone' : 'tablet') : /CrOS/.test(u) ? 'Chromebook' : /Macintosh/.test(u) ? 'Mac' : /Windows/.test(u) ? 'PC' : 'computer'; };
export async function openLocal(userId) {
  const name = 'prompt-corner-' + userId;
  if (db && dbName === name) return; // opening it twice would stop signing out from clearing this device
  db?.close(); db = null; dbName = name;
  const req = indexedDB.open(dbName, 1);
  req.onupgradeneeded = () => {
    const d = req.result;
    d.createObjectStore('meta');
    d.createObjectStore('shows', { keyPath: 'id' });
    d.createObjectStore('records', { keyPath: ['showId', 'id'] }).createIndex('show', 'showId');
    d.createObjectStore('outbox', { keyPath: 'seq', autoIncrement: true }).createIndex('show', 'showId');
    d.createObjectStore('files', { keyPath: ['showId', 'id'] }).createIndex('show', 'showId');
  };
  db = await wrap(req);
  const mine = db; mine.onversionchange = () => { mine.close(); if (db === mine) db = null; }; // signed out in another tab
  const t = db.transaction('meta', 'readwrite'), m = t.objectStore('meta');
  clientId = await wrap(m.get('clientId'));
  if (!clientId) m.put(clientId = uid(), 'clientId');
  await done(t);
  navigator.storage?.persist?.(); // ask the browser not to evict this under disk pressure
}
export async function wipeLocal() {
  db?.close(); db = null;
  const req = indexedDB.deleteDatabase(dbName);
  await new Promise((ok) => { req.onsuccess = req.onerror = req.onblocked = ok; }); // blocked: it goes once another tab lets go
}
const all = (store, showId) => {
  const s = db.transaction(store).objectStore(store);
  return wrap(showId ? s.index('show').getAll(showId) : s.getAll());
};
const get = (store, key) => wrap(db.transaction(store).objectStore(store).get(key));
async function put(store, value) { const t = db.transaction(store, 'readwrite'); t.objectStore(store).put(value); await done(t); }

export const localShows = () => all('shows');
/** What the show list needs: each show with its title, image, theatre, director and dates. */
export async function showCards() {
  const out = [];
  for (const s of await localShows()) { if (s.admin) continue; const r = await get('records', [s.id, s.id]); out.push({ ...s, show: { ...r?.data, title: r?.data?.title || s.title } }); }
  return out;
}
export async function unsyncedCount() {
  const files = (await all('files')).filter((f) => f.pending).length;
  return (await wrap(db.transaction('outbox').objectStore('outbox').count())) + files + (await localShows()).filter((s) => s.pendingCreate).length;
}
export async function forgetShow(showId) {
  const t = db.transaction(['shows', 'records', 'outbox', 'files'], 'readwrite');
  t.objectStore('shows').delete(showId);
  for (const s of ['records', 'outbox', 'files']) {
    const r = t.objectStore(s).index('show').openCursor(showId);
    r.onsuccess = () => { if (r.result) { r.result.delete(); r.result.continue(); } };
  }
  await done(t);
}

export async function createShow(title, seed) {
  const id = uid();
  await put('shows', { id, title, role: 'owner', cursor: 0, pendingCreate: true, createdAt: Date.now() });
  const s = await openShow(id);
  s.mutate([{ id, type: 'show', patch: { title, unit: 'ft', width: 40, depth: 28, wing: 10, token: 1 } }, ...(seed ? seed(id) : [])], { undo: false });
  await s.flush();
  return s;
}

export async function refreshShowList() {
  const { shows } = await api('GET', '/shows');
  const mine = new Map((await localShows()).map((s) => [s.id, s]));
  for (const [i, s] of shows.entries()) {
    await put('shows', { cursor: 0, ...mine.get(s.id), id: s.id, title: s.title, role: s.role, can: s.can, names: s.names, pendingCreate: false, sort: i, admin: false });
    mine.delete(s.id);
  }
  for (const s of mine.values()) if (!s.pendingCreate && !s.admin) await forgetShow(s.id);
}
/** A site admin opening a show they aren't on. It is kept off their own show list. */
export async function openAsAdmin({ id, title }) { if (!await get('shows', id)) await put('shows', { id, title, role: 'owner', cursor: 0, admin: true }); }

export async function saveFile(showId, blob, type) {
  const id = uid();
  await put('files', { showId, id, blob: new Blob([blob], { type }), type, pending: true });
  return id;
}
export async function getFile(showId, id) {
  const f = await get('files', [showId, id]);
  if (f) return f.blob;
  const blob = await api('GET', `/shows/${showId}/files/${id}`, null, { raw: true });
  await put('files', { showId, id, blob, type: blob.type });
  return blob;
}

const applyOp = (rec, op) => ({
  showId: op.showId, id: op.id, type: rec?.type || op.type,
  data: { ...rec?.data, ...op.patch }, deleted: op.deleted ?? rec?.deleted ?? false,
});

/** Shows kept on this device from before roles had areas only say owner, editor or viewer. */
const canFrom = (m) => (m.can ? merge([m.can]) : m.role === 'viewer' ? LOOK : EVERYTHING);

class ShowStore {
  constructor(meta, recs) {
    this.id = meta.id; this.title = meta.title; this.role = meta.role; this.can = canFrom(meta); this.gone = false; this.views = new Map();
    this.recs = new Map(recs.map((r) => [r.id, r]));
    this.unsaved = []; this.writes = Promise.resolve(); this.undoStack = []; this.redoStack = [];
    this.here = undefined; this.others = []; // on the Call page, and which other devices are
    this.subs = new Set(); this.status = { state: 'saved', pending: 0 }; this.version = 0;
  }
  get canEdit() { return changes(this.can); }
  sees(area) { return this.can[area] > 0; }
  /** This show as one part of the site uses it: the same thing, with `canEdit` saying whether that part may be changed. */
  as(area) {
    if (!this.views.has(area)) {
      const bound = new Map(), me = this;
      this.views.set(area, new Proxy(this, { get(t, k) {
        if (k === 'canEdit') return me.can[area] > (area === 'settings' ? 0 : 1);
        const v = Reflect.get(t, k, t); if (typeof v !== 'function') return v;
        if (bound.get(k)?.f !== v) bound.set(k, { f: v, call: v.bind(t) }); return bound.get(k).call;
      } }));
    }
    return this.views.get(area);
  }
  subscribe(f) { this.subs.add(f); return () => this.subs.delete(f); }
  emit() { this.version++; this.cache = new Map(); for (const f of this.subs) f(); }
  setStatus(state, error) { this.status = { ...this.status, state, error }; this.emit(); }
  get(id) { const r = this.recs.get(id); return r && !r.deleted ? { ...r.data, id } : null; }
  list(type) {
    this.cache ||= new Map();
    if (!this.cache.has(type)) this.cache.set(type, [...this.recs.values()].filter((r) => r.type === type && !r.deleted).map((r) => ({ ...r.data, id: r.id })));
    return this.cache.get(type);
  }
  get show() { return { unit: 'ft', width: 40, depth: 28, wing: 10, token: 1, title: '', ...this.get(this.id) }; }

  /** ops: [{id, type, patch, deleted?}]. One call is one undo step. */
  mutate(ops, { undo = true, tick = false } = {}) {
    if (!(this.canEdit || tick) || !ops.length) return; // `tick`: a checklist job, which the server also takes from people who can only view
    const inverse = [];
    for (const o of ops) {
      const rec = this.recs.get(o.id), op = { patch: {}, ...o, showId: this.id };
      const back = {};
      for (const k of Object.keys(op.patch)) back[k] = rec?.data[k] ?? null;
      inverse.unshift({ id: o.id, type: rec?.type || o.type, patch: back, deleted: rec ? rec.deleted : true });
      this.recs.set(o.id, applyOp(rec, op));
      this.unsaved.push(op);
      this.persist(op);
    }
    if (undo) { this.undoStack.push(inverse); if (this.undoStack.length > 200) this.undoStack.shift(); this.redoStack = []; }
    this.status = { ...this.status, state: this.status.state === 'offline' ? 'offline' : 'saving' };
    this.emit();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.sync(), 600);
    return inverse;
  }
  undo() { const inv = this.undoStack.pop(); if (inv) this.redoStack.push(this.mutate(inv, { undo: false })); }
  redo() { const inv = this.redoStack.pop(); if (inv) this.undoStack.push(this.mutate(inv, { undo: false })); }

  persist(op) {
    this.writes = this.writes.then(async () => {
      const t = db.transaction(['records', 'outbox'], 'readwrite'), rs = t.objectStore('records');
      const r = rs.get([this.id, op.id]);
      r.onsuccess = () => rs.put(applyOp(r.result, op));
      t.objectStore('outbox').add(op);
      await done(t);
      this.unsaved.splice(this.unsaved.indexOf(op), 1);
    }).catch((e) => { console.error(e); this.storageFailed = true; this.setStatus('error', "This browser can't store changes. Free up disk space, or leave private browsing."); });
  }
  flush() { return this.writes; }

  /** Resolves once everything queued so far has been sent, or the attempt has failed. */
  sync() {
    if (this.syncing) this.again = true;
    else this.syncing = this.runSync().finally(() => { this.syncing = null; });
    return this.syncing;
  }
  async runSync() {
    try {
      do { this.again = false; await this.flush(); await locked(this.id, () => this.syncOnce()); } while (this.again);
      if (!this.storageFailed) this.setStatus('saved');
    } catch (e) {
      if (e.status === 404) { this.gone = true; await forgetShow(this.id); this.emit(); }
      else if (e.status === 401) this.setStatus('signedout');
      else if (e.status === 0 || e.status >= 500) this.setStatus('offline');
      else { if (!e.more?.held) console.error(e); this.setStatus('error', e.message); }
    }
  }
  async syncOnce() {
    let meta = await get('shows', this.id);
    if (!meta) throw new ApiError(404, 'Gone');
    let out = await all('outbox', this.id);
    this.status.pending = out.length;
    if (meta.pendingCreate) {
      await api('POST', '/shows', { id: this.id, title: this.show.title || meta.title });
      await put('shows', meta = { ...meta, pendingCreate: false });
    }
    if (this.canEdit) for (const f of (await all('files', this.id)).filter((x) => x.pending)) {
      try { await api('PUT', `/shows/${this.id}/files/${f.id}`, f.blob, { type: f.type }); } catch (e) { if (e.status !== 403) throw e; } // their role changed, and the change that used it is refused below
      await put('files', { ...f, pending: false });
    }
    const batch = out.slice(0, 400);
    const res = await api('POST', `/shows/${this.id}/sync`, {
      since: this.cursor ?? meta.cursor ?? 0, clientId, scope: meta.scope ?? (meta.role === 'owner' ? 'owner' : ''),
      ...(this.here === undefined ? {} : { here: this.here && device() }),
      ops: batch.map(({ seq, id, type, patch, deleted }) => ({ seq, id, type, patch, deleted })),
    });
    if (this.here === false) this.here = undefined; // said once
    const met = JSON.stringify(res.others || []) !== JSON.stringify(this.others); this.others = res.others || [];
    const t = db.transaction(['shows', 'records', 'outbox', 'files'], 'readwrite'), ob = t.objectStore('outbox'), rs = t.objectStore('records');
    for (const o of batch) ob.delete(o.seq);
    const left = await wrap(ob.index('show').getAll(this.id));
    const changed = [];
    if (res.reset) { // what we may see has changed, or something was refused: take the server's copy, and what is still waiting to be sent on top
      const got = new Map(res.records.map((r) => [r.id, { showId: this.id, id: r.id, type: r.type, data: r.data, deleted: r.deleted }])), fresh = meta.scope && meta.scope !== res.scope;
      for (const o of left) got.set(o.id, applyOp(got.get(o.id), o));
      for (const s of ['records', ...(fresh ? ['files'] : [])]) await new Promise((ok, no) => { const c = t.objectStore(s).index('show').openCursor(this.id); c.onerror = () => no(c.error); c.onsuccess = () => { if (!c.result) return ok(); if (!c.result.value.pending) c.result.delete(); c.result.continue(); }; });
      for (const r of got.values()) { rs.put(r); changed.push(r); }
    } else for (const r of res.records) {
      let rec = { showId: this.id, id: r.id, type: r.type, data: r.data, deleted: r.deleted };
      for (const o of left) if (o.id === r.id) rec = applyOp(rec, o);
      rs.put(rec); changed.push(rec);
    }
    t.objectStore('shows').put({ ...meta, role: res.role, can: res.can, scope: res.scope, cursor: res.rev, title: this.show.title || meta.title });
    await done(t);
    if (res.reset) { // all at once, so nothing is ever drawn from a half-empty show
      const known = new Set(changed.map((r) => r.id)); for (const o of this.unsaved) if (!known.has(o.id)) { known.add(o.id); changed.push({ showId: this.id, id: o.id, type: o.type, data: {}, deleted: false }); }
      this.recs.clear(); this.undoStack = []; this.redoStack = [];
    }
    for (let rec of changed) {
      for (const o of this.unsaved) if (o.id === rec.id) rec = applyOp(rec, o);
      this.recs.set(rec.id, rec);
    }
    this.cursor = res.rev; this.role = res.role; this.can = canFrom(res); this.status.pending = left.length;
    if (res.refused) dispatchEvent(new CustomEvent('pc-refused', { detail: res.refused }));
    if (left.length) this.again = true;
    if (changed.length || res.reset || met) this.emit();
    this.fetchFiles();
  }
  /** Keep scripts and ground plans on this device so they open without a connection. */
  async fetchFiles() {
    const ids = [...this.list('script').map((s) => s.fileId), this.show.planFile, this.show.poster, ...this.list('chart').map((c) => c.plan?.file)].filter(Boolean);
    for (const id of ids) await getFile(this.id, id).catch(() => {});
  }
}
const locked = (id, fn) => (navigator.locks ? navigator.locks.request('pc-sync-' + id, fn) : fn());

const open = new Map();
export async function openShow(id) {
  if (open.has(id) && !open.get(id).gone) return open.get(id);
  const meta = await get('shows', id);
  if (!meta) return null;
  const s = new ShowStore(meta, await all('records', id));
  open.set(id, s);
  return s;
}
export const closeAll = () => open.clear();
