import express from 'express';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPassword, checkPassword, newToken, hashToken, newId, hashPin } from './auth.js';
import { byOrder, jobDay, partOpen, wentOf, buildSteps, showNow, runBegan, boardNow, screenLook } from '../public/js/logic.js';
import { EVERYTHING, NOTHING, readCan, readable, writable, showKey, screenKey, scopeOf, changes, full } from '../public/js/access.js';
import { BASIC, canOf, accessWord, everyone, showsOf, onShow, basicRole } from './access.js';
import { reminders, stageManager } from './reminders.js';
import { pushSender, goodAddress } from './push.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const NM = path.join(ROOT, 'node_modules');
const SESSION_DAYS = 90;
const TYPES = new Set(['show', 'performer', 'piece', 'chart', 'script', 'dept', 'cue', 'run', 'mark', 'folder', 'file', 'scene', 'task', 'day']);
// Types a browser can show without running anything. Everything else is stored as plain bytes and only ever downloads.
const SAFE = new Set(['application/pdf', 'text/plain', 'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'video/mp4', 'video/webm', 'video/quicktime']);
const CHUNK = 1024 * 1024;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

class Fail extends Error { constructor(status, msg, more) { super(msg); this.status = status; this.more = more; } }
const need = (ok, status, msg, more) => { if (!ok) throw new Fail(status, msg, more); };

/* ---------- static files, including everything the offline app needs ---------- */
const VENDOR = {
  '/vendor/preact.js': 'htm/preact/standalone.module.js',
  '/vendor/pdfjs/pdf.min.mjs': 'pdfjs-dist/legacy/build/pdf.min.mjs',
  '/vendor/pdfjs/pdf.worker.min.mjs': 'pdfjs-dist/legacy/build/pdf.worker.min.mjs',
};
for (const w of [400, 500, 600]) VENDOR[`/vendor/fonts/barlow-${w}.woff2`] = `@fontsource/barlow/files/barlow-latin-${w}-normal.woff2`;
for (const w of [500, 600]) VENDOR[`/vendor/fonts/barlow-condensed-${w}.woff2`] = `@fontsource/barlow-condensed/files/barlow-condensed-latin-${w}-normal.woff2`;
const PDF_DIRS = ['standard_fonts', 'wasm', 'iccs', 'cmaps'];
for (const d of PDF_DIRS) for (const f of readdirSync(path.join(NM, 'pdfjs-dist', d))) {
  if (!f.startsWith('LICENSE')) VENDOR[`/vendor/pdfjs/${d}/${f}`] = `pdfjs-dist/${d}/${f}`;
}

function buildServiceWorker() {
  const own = readdirSync(PUBLIC, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && e.name !== 'sw.js')
    .map((e) => '/' + path.relative(PUBLIC, path.join(e.parentPath, e.name)).split(path.sep).join('/'));
  const hash = createHash('sha256');
  for (const f of own) hash.update(f).update(readFileSync(path.join(PUBLIC, f)));
  for (const f of Object.values(VENDOR)) hash.update(f).update(readFileSync(path.join(NM, f)));
  const files = [...own.filter((f) => f !== '/index.html'), '/', ...Object.keys(VENDOR)];
  return readFileSync(path.join(PUBLIC, 'sw.js'), 'utf8')
    .replace('__VERSION__', hash.digest('hex').slice(0, 12))
    .replace("['__FILES__']", JSON.stringify(files));
}

/* ---------- login throttling (per process) ---------- */
const attempts = new Map();
function throttle(key, max = 10) {
  const now = Date.now();
  if (attempts.size > 5000) for (const [k, a] of attempts) if (a.until < now) attempts.delete(k);
  let a = attempts.get(key);
  if (!a || a.until < now) attempts.set(key, a = { n: 0, until: now + 15 * 60e3 });
  need(a.n < max, 429, 'Too many attempts. Wait 15 minutes, then try again.');
  a.n++;
}

export function createApp(db, { sendPush } = {}) {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' blob: data:; worker-src 'self' blob:; media-src 'self' blob:; connect-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'",
    });
    next();
  });

  const api = express.Router();
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    // A custom header can't be sent cross-site without CORS approval, which this app never gives.
    if (req.method !== 'GET' && req.get('X-App') !== '1') throw new Fail(403, 'Missing X-App header.');
    next();
  });
  api.use(express.json({ limit: '10mb' }));
  // What someone suspended is told: why, and how their appeal stands. Suspending them again allows a new appeal.
  const appealOf = async (q, u) => (await q("select appeal from messages where user_id=$1 and appeal is not null and ($2::timestamptz is null or created_at >= $2) order by seq desc limit 1", [u.id, u.suspended_at]))[0]?.appeal || null;
  const held = async (u) => ({ name: u.name, message: u.suspend_note || '', appeal: await appealOf(db.q, u) });
  api.use(async (req, res, next) => {
    const m = /(?:^|;\s*)pc_session=([^;]+)/.exec(req.headers.cookie || '');
    if (m) {
      req.tokenHash = hashToken(m[1]);
      [req.user] = await db.q(`select u.id, u.email, u.name, u.is_admin, u.profile, u.suspended, u.suspend_note, u.suspended_at, (u.last_seen is null or u.last_seen < now() - interval '5 minutes') stale from sessions s join users u on u.id=s.user_id
        where s.token_hash=$1 and s.expires_at > now()`, [req.tokenHash]);
      if (req.user?.stale) await db.q('update users set last_seen=now() where id=$1', [req.user.id]);
      // Someone suspended stays signed in, but all they get is the reason.
      if (req.user?.suspended) {
        req.held = await held(req.user); req.heldUser = req.user; req.user = undefined;
        need((req.method === 'GET' && req.path === '/me') || /^\/(appeal|logout|login|public\/.*|public-script\/.*)$/.test(req.path), 403, 'This account is suspended.', { held: req.held });
      }
    }
    next();
  });

  /** Remembers which locked files this browser has the password for, with or without an account. */
  const fileKey = (req) => { const m = /(?:^|;\s*)pc_files=([^;]+)/.exec(req.headers.cookie || ''); return m && hashToken(m[1]); };
  const auth = (req, res, next) => { need(req.user, 401, 'Please sign in.'); next(); };
  const pub = (u) => ({ id: u.id, email: u.email, name: u.name, isAdmin: u.is_admin, profile: u.profile || {} });
  async function startSession(req, res, userId) {
    const t = newToken();
    await db.q('delete from sessions where expires_at < now()');
    await db.q(`insert into sessions values ($1,$2, now() + interval '${SESSION_DAYS} days')`, [hashToken(t), userId]);
    res.cookie('pc_session', t, { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: SESSION_DAYS * 864e5, path: '/' });
  }
  function readAccount(b = {}) {
    const email = String(b.email || '').trim().toLowerCase(), name = String(b.name || '').trim().slice(0, 80);
    const password = String(b.password || '');
    need(/^\S+@\S+\.\S+$/.test(email) && email.length < 200, 400, 'Enter a valid email address.');
    need(name, 400, 'Enter your name.');
    checkNewPassword(password);
    return { email, name, password };
  }
  function checkNewPassword(p) { need(typeof p === 'string' && p.length >= 8 && p.length <= 200, 400, 'Use a password of at least 8 characters.'); }
  // What someone may do on a show comes from the roles they hold there. Owners can do everything, and so can the site's admins.
  const onIt = async (q, showId, userId) => !!(await q('select 1 from members where show_id=$1 and user_id=$2', [showId, userId])).length;
  /** `member()` lets in anyone on the show, `member('owner')` its owners, and `member('files', 2)` those whose roles reach that level. */
  const member = (what, level = 1) => async (req, res, next) => {
    need(req.user, 401, 'Please sign in.');
    const m = await onShow(db.q, req.params.id, req.user.id);
    const boss = m?.owner || (req.user.is_admin && (await db.q('select 1 from shows where id=$1', [req.params.id])).length > 0);
    need(m || boss, 404, "This show doesn't exist, or you no longer have access.");
    req.owner = !!boss; req.can = boss ? EVERYTHING : m.can; req.roles = m?.roles || [];
    need(boss || !what || (what !== 'owner' && (typeof what === 'function' ? what(req.can) : req.can[what] >= level)), 403, what === 'owner' ? 'Only an owner can do that.' : "Your role on this show doesn't allow that.");
    next();
  };
  /** One word for the whole, for the parts of the site that only ask who is an owner. */
  const wordFor = (owner, can) => (owner ? 'owner' : changes(can) ? 'editor' : 'viewer');

  /* ----- accounts ----- */
  const setting = async (k) => (await db.q('select value from site_settings where key=$1', [k]))[0]?.value;
  const setSetting = (k, v) => db.q('insert into site_settings values ($1,$2) on conflict (key) do update set value=excluded.value', [k, v]);
  const signupOpen = async () => (await setting('signup')) !== 'off';
  // The first account on the site owns it. Other admins can't suspend, delete or take it over.
  const siteOwner = () => setting('owner'), SITE_ROLES = ['Owner', 'Developer'];
  const welcome = async (u) => (u.suspended ? { held: await held(u) } : { user: pub(u) });
  api.get('/me', async (req, res) => {
    const [{ n }] = await db.q('select count(*)::int n from users');
    res.json({ user: req.user ? pub(req.user) : null, held: req.held, needsSetup: n === 0, signup: await signupOpen() });
  });
  api.post('/setup', async (req, res) => {
    const a = readAccount(req.body), id = newId(), hash = await hashPassword(a.password);
    const u = await db.tx(async (q) => {
      await q('lock table users in exclusive mode');
      need((await q('select count(*)::int n from users'))[0].n === 0, 403, 'This site is already set up. Ask a teammate for an invite link.');
      const [made] = await q('insert into users (id,email,name,password,is_admin) values ($1,$2,$3,$4,true) returning *', [id, a.email, a.name, hash]);
      await q("insert into site_settings values ('owner',$1) on conflict (key) do update set value=excluded.value", [id]); return made;
    });
    await startSession(req, res, id);
    res.json({ user: pub(u) });
  });
  api.post('/signup', async (req, res) => {
    need(await signupOpen(), 403, 'New accounts need an invite link here. Ask your stage manager for one.');
    const a = readAccount(req.body); throttle('signup|' + req.ip, 30); // a whole cast may share one connection
    need((await db.q('select 1 from users limit 1')).length, 400, 'Set up the site first.');
    const [u] = await db.q('insert into users (id,email,name,password) values ($1,$2,$3,$4) on conflict (email) do nothing returning *', [newId(), a.email, a.name, await hashPassword(a.password)]);
    need(u, 409, 'That email already has an account. Sign in instead.');
    await startSession(req, res, u.id); res.json(await welcome(u));
  });
  const DUMMY = hashPassword('not a real password');
  api.post('/login', async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase(), key = `${req.ip}|${email}`;
    throttle(key);
    const [u] = await db.q('select * from users where email=$1', [email]);
    const ok = await checkPassword(String(req.body?.password || '').slice(0, 200), u ? u.password : await DUMMY);
    need(u && ok, 401, "That email and password don't match.");
    attempts.delete(key);
    await startSession(req, res, u.id); res.json(await welcome(u));
  });
  api.post('/logout', async (req, res) => {
    if (req.tokenHash) await db.q('delete from sessions where token_hash=$1', [req.tokenHash]);
    if (fileKey(req)) await db.q('delete from unlocks where key_hash=$1', [fileKey(req)]);
    res.clearCookie('pc_session', { path: '/' }); res.clearCookie('pc_files', { path: '/' });
    res.json({ ok: true });
  });

  async function readToken(q, token, kind) {
    const [t] = await q(`select t.*, s.title, u.email, r.name role_name from tokens t left join shows s on s.id=t.show_id left join show_roles r on r.id=t.role_id left join users u on u.id=t.user_id
      where t.token_hash=$1 and t.kind=$2 and t.expires_at > now()`, [hashToken(token), kind]);
    need(t, 404, 'This link has expired or was withdrawn. Ask for a new one.');
    return t;
  }
  api.get('/invite/:token', async (req, res) => {
    const t = await readToken(db.q, req.params.token, 'invite');
    res.json({ title: t.title, role: t.role_name || BASIC[t.role]?.[0] || null });
  });
  api.post('/invite/:token', async (req, res) => {
    let userId = req.user?.id;
    const account = userId ? null : readAccount(req.body);
    const hash = account && await hashPassword(account.password);
    const showId = await db.tx(async (q) => {
      const t = await readToken(q, req.params.token, 'invite');
      if (account) {
        userId = newId();
        const made = await q('insert into users (id,email,name,password) values ($1,$2,$3,$4) on conflict (email) do nothing returning id', [userId, account.email, account.name, hash]);
        need(made.length, 409, 'That email already has an account. Sign in, and this invite will still work.');
      }
      await q("insert into members values ($1,$2,'viewer') on conflict do nothing", [t.show_id, userId]);
      const gives = t.role_id || (BASIC[t.role] ? await basicRole(q, t.show_id, t.role) : null); // someone who already has a role keeps it as it is
      if (gives) await q('insert into member_roles select $1, $2, id from show_roles where id=$3 and show_id=$1 and not exists (select 1 from member_roles where show_id=$1 and user_id=$2)', [t.show_id, userId, gives]);
      return t.show_id;
    });
    if (account) await startSession(req, res, userId);
    const [u] = await db.q('select * from users where id=$1', [userId]);
    res.json({ showId, user: pub(u) });
  });
  api.post('/reset/:token', async (req, res) => {
    checkNewPassword(req.body?.password);
    const hash = await hashPassword(req.body.password);
    const uid = await db.tx(async (q) => {
      const t = await readToken(q, req.params.token, 'reset');
      await q('update users set password=$1 where id=$2', [hash, t.user_id]);
      await q('delete from sessions where user_id=$1', [t.user_id]);
      await q("delete from tokens where user_id=$1 and kind='reset'", [t.user_id]);
      return t.user_id;
    });
    await startSession(req, res, uid); res.json(await welcome((await db.q('select * from users where id=$1', [uid]))[0]));
  });
  api.post('/users/:uid/reset-link', auth, async (req, res) => {
    need(req.user.is_admin, 403, 'Only the site admin can reset passwords.');
    const [u] = await db.q('select name from users where id=$1', [req.params.uid]); need(u, 404, 'No such person.'); await notOwner(req, req.params.uid);
    await note(req, `Made a password reset link for ${u.name}`);
    const t = newToken();
    await db.q("insert into tokens (token_hash,kind,user_id,expires_at) values ($1,'reset',$2, now() + interval '2 days')", [hashToken(t), req.params.uid]);
    res.json({ token: t });
  });

  /* ----- profiles ----- */
  // What someone is on each of these shows: the roles an owner gave them, or else their access.
  const rolesOn = async (showIds) => (await db.q(`select m.show_id, s.title, m.user_id, m.role, coalesce(array_agg(r.name order by r.name) filter (where r.name is not null), '{}') names
    from members m join shows s on s.id=m.show_id left join member_roles mr on mr.show_id=m.show_id and mr.user_id=m.user_id left join show_roles r on r.id=mr.role_id
    where m.show_id = any($1::text[]) group by m.show_id, s.title, m.user_id, m.role order by s.title`, [showIds]))
    .map((r) => ({ showId: r.show_id, show: r.title, userId: r.user_id, given: r.names.length > 0, role: r.names.join(', ') || (r.role === 'owner' ? 'Owner' : 'No role yet') }));
  /** The shows where this person may see who else is on them. */
  const teamsOf = async (uid) => (await showsOf(db.q, uid)).filter((m) => m.can.team || m.can.chat).map((m) => m.showId);
  const labelFor = (all, uid) => { const mine = all.filter((r) => r.userId === uid), given = mine.filter((r) => r.given); return [...new Set((given.length ? given : mine).map((r) => r.role))].join(', '); };
  const note = (req, what) => db.q('insert into admin_log (who, what) values ($1,$2)', [req.user.name, what]);
  api.get('/me/roles', auth, async (req, res) => {
    res.json({ roles: (await rolesOn((await showsOf(db.q, req.user.id)).map((m) => m.showId))).filter((r) => r.userId === req.user.id)
      .map(({ show, role }) => ({ show, role })), site: req.user.id === await siteOwner() ? SITE_ROLES : [] });
  });
  const text = (v, max) => String(v ?? '').trim().slice(0, max);
  api.put('/me', auth, async (req, res) => {
    const b = req.body || {}, name = text(b.name, 80);
    need(name, 400, 'Enter your name.');
    const profile = { ...req.user.profile, pronouns: text(b.pronouns, 40), phone: text(b.phone, 40), bio: text(b.bio, 600), color: /^#[0-9a-f]{6}$/i.test(b.color || '') ? b.color : null };
    const [u] = await db.q('update users set name=$2, profile=$3::text::jsonb where id=$1 returning *', [req.user.id, name, JSON.stringify(profile)]);
    res.json({ user: pub(u) });
  });
  api.put('/me/password', auth, async (req, res) => {
    throttle('pw|' + req.user.id);
    const [u] = await db.q('select password from users where id=$1', [req.user.id]);
    need(await checkPassword(String(req.body?.current || '').slice(0, 200), u.password), 400, "Your current password isn't right.");
    checkNewPassword(req.body?.password);
    await db.q('update users set password=$2 where id=$1', [req.user.id, await hashPassword(req.body.password)]);
    await db.q('delete from sessions where user_id=$1 and token_hash<>$2', [req.user.id, req.tokenHash]);
    attempts.delete('pw|' + req.user.id);
    res.json({ ok: true });
  });
  api.put('/me/avatar', auth, express.raw({ type: () => true, limit: '400kb' }), async (req, res) => {
    const ok = Buffer.isBuffer(req.body) && req.body[0] === 0xff && req.body[1] === 0xd8;
    need(ok, 400, "That picture couldn't be used.");
    const [u] = await db.q("update users set avatar=$2, profile = profile || $3::text::jsonb where id=$1 returning *", [req.user.id, req.body, JSON.stringify({ avatar: Date.now() })]);
    res.json({ user: pub(u) });
  });
  api.delete('/me/avatar', auth, async (req, res) => {
    const [u] = await db.q("update users set avatar=null, profile = profile - 'avatar' where id=$1 returning *", [req.user.id]);
    res.json({ user: pub(u) });
  });
  // People can see and message those they share a show with. Without a role that shows the team or its chat, that is only the owners and the Stage Manager.
  async function circle(me) {
    const open = await teamsOf(me), ids = new Set((await db.q("select distinct user_id from members where show_id = any($1::text[]) or (role='owner' and show_id in (select show_id from members where user_id=$2))", [open, me])).map((r) => r.user_id));
    for (const r of await db.q("select m.user_id from members m join records r on r.show_id=m.show_id and r.id=m.show_id and r.data->>'sm'=m.user_id where m.show_id in (select show_id from members where user_id=$1)", [me])) ids.add(r.user_id);
    ids.delete(me); return ids;
  }
  const knows = async (me, other) => me === other || (await circle(me)).has(other) || (await circle(other)).has(me);
  api.get('/users/:uid', auth, async (req, res) => {
    const uid = req.params.uid, known = await knows(req.user.id, uid);
    need(known || req.user.is_admin, 404, 'No such person.');
    const [row] = await db.q('select * from users where id=$1', [uid]); need(row, 404, 'No such person.');
    const { isAdmin, ...u } = pub(row), roles = (await rolesOn(await teamsOf(req.user.id))).filter((r) => r.userId === uid);
    res.json({ user: { ...u, roles: roles.map(({ show, role }) => ({ show, role })), site: uid === await siteOwner() ? SITE_ROLES : [], canMessage: known } });
  });
  api.get('/users/:uid/avatar', auth, async (req, res) => {
    need(req.user.is_admin || await knows(req.user.id, req.params.uid), 404, 'No such person.');
    const [u] = await db.q('select avatar from users where id=$1', [req.params.uid]);
    need(u?.avatar, 404, 'No picture.');
    res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=604800' }).send(Buffer.from(u.avatar));
  });

  /* ----- chat -----
     Channels are `show:<id>` for everyone on a show, and `dm:<a>:<b>` (ids sorted) for two people. */
  async function openChannel({ id: userId, is_admin: isAdmin }, channel, writing) {
    const [kind, a, b, extra] = String(channel).split(':');
    if (kind === 'show' && a && b === undefined) need((await showsOf(db.q, userId)).some((m) => m.showId === a && (m.can.chat || isAdmin)), 404, 'This chat is no longer available.');
    else {
      need(kind === 'dm' && a && b && !extra && a < b && (a === userId || b === userId), 404, 'This chat is no longer available.');
      const other = a === userId ? b : a, top = await siteOwner(); // the site's owner can write to anyone, and anyone they are already talking with can answer
      if (writing) need(await knows(userId, other) || userId === top || (other === top && (await db.q('select 1 from messages where channel=$1 limit 1', [channel])).length), 403, "You can only message people you share a show with.");
    }
  }
  /* ----- notifications ----- Each belongs to a sign-in, so signing out, or being signed out, stops it. */
  const push = pushSender({ db, send: sendPush }), siteUrl = (req) => (site = 'https://' + req.host); let site = process.env.RENDER_EXTERNAL_URL || 'https://localhost';
  api.get('/push', auth, async (req, res) => { res.json({ key: (await push.ready()).publicKey }); });
  api.post('/push', auth, async (req, res) => {
    const { endpoint, keys, shows } = req.body || {}, key = (v, min, max) => typeof v === 'string' && /^[\w-]+=*$/.test(v) && v.length >= min && v.length <= max;
    need(typeof endpoint === 'string' && goodAddress(endpoint) && key(keys?.p256dh, 80, 100) && key(keys?.auth, 16, 40), 400, "This browser's notifications aren't supported.");
    await db.q('insert into push_subs values ($1,$2,$3,$4,$5,$6) on conflict (endpoint) do update set user_id=excluded.user_id, session_hash=excluded.session_hash, p256dh=excluded.p256dh, auth=excluded.auth, shows=excluded.shows', [endpoint, req.user.id, req.tokenHash, keys.p256dh, keys.auth, shows !== false]);
    await db.q('delete from push_subs where session_hash=$1 and endpoint<>$2', [req.tokenHash, endpoint]); // one device each
    res.json({ ok: true });
  });
  api.post('/push/off', auth, async (req, res) => { await db.q('delete from push_subs where endpoint=$1 and user_id=$2', [String(req.body?.endpoint || ''), req.user.id]); res.json({ ok: true }); });
  api.post('/push/test', auth, async (req, res) => { throttle('push|' + req.user.id); await push.tell(siteUrl(req), [req.user.id], { title: 'SM Write', body: 'Notifications are working.', url: '/#/chat', tag: 'test' }, { direct: true }); res.json({ ok: true }); });
  const watching = new Map(); // who has which chat on screen, so their phone stays quiet
  const isWatching = (uid, channel) => Date.now() - (watching.get(uid + '|' + channel) || 0) < 5000;
  const remind = reminders({ db, newId, push, site: () => site, isWatching });
  async function announce(req, channel, body) {
    const direct = channel.startsWith('dm:'), me = req.user, [, a, b] = channel.split(':');
    const to = direct ? [a === me.id ? b : a] : (await everyone(db.q, a)).filter((m) => m.id !== me.id && m.can.chat).map((m) => m.id);
    const line = body.length > 180 ? body.slice(0, 179) + '…' : body, show = direct ? '' : (await db.q('select title from shows where id=$1', [a]))[0]?.title;
    await push.tell(siteUrl(req), to.filter((u) => !isWatching(u, channel)), { title: me.name, body: direct ? line : `${line}\n${show}`, url: '/#/chat/' + encodeURIComponent(channel), tag: channel }, { direct });
  }
  api.get('/chat', auth, async (req, res) => {
    const me = req.user.id;
    const people = await db.q('select id, name, profile from users where id = any($1::text[]) order by name', [[...await circle(me)]]), chats = (await showsOf(db.q, me)).filter((m) => m.can.chat || req.user.is_admin).map((m) => m.showId);
    const shows = await db.q('select id, title from shows where id = any($1::text[]) order by title', [chats]);
    const mine = [...shows.map((s) => 'show:' + s.id)];
    const stats = await db.q(`select m.channel, max(m.seq)::int last, count(*) filter (where m.seq > coalesce(r.seq,0) and m.user_id is distinct from $1 and not m.deleted)::int unread
      from messages m left join chat_reads r on r.channel=m.channel and r.user_id=$1
      where m.channel = any($2::text[]) or m.channel like 'dm:' || $1 || ':%' or m.channel like 'dm:%:' || $1 group by m.channel`, [me, mine]);
    const lasts = stats.length ? await db.q('select m.seq, m.body, m.deleted, m.user_id, m.created_at, u.name from messages m left join users u on u.id=m.user_id where m.seq = any($1::int[])', [stats.map((s) => s.last)]) : [];
    const others = stats.filter((s) => s.channel.startsWith('dm:')).map((s) => s.channel.split(':').slice(1).find((x) => x !== me));
    const known = new Map([...people, ...(others.length ? await db.q('select id, name, profile from users where id = any($1::text[])', [others]) : [])].map((p) => [p.id, p]));
    const top = await siteOwner(), withRole = (p) => ({ ...p, role: p.id === top ? 'Owner' : '' }); // show roles appear in show chats only
    const info = (channel) => { const s = stats.find((x) => x.channel === channel), m = s && lasts.find((x) => x.seq === s.last); return { unread: s?.unread || 0, last: m ? { seq: m.seq, body: m.deleted ? '' : m.body.slice(0, 120), name: m.name, mine: m.user_id === me, at: m.created_at } : null }; };
    res.json({
      channels: [...shows.map((s) => ({ id: 'show:' + s.id, title: s.title, ...info('show:' + s.id) })),
        ...others.filter((o) => known.has(o)).map((o) => { const id = 'dm:' + [me, o].sort().join(':'); return { id, title: known.get(o).name, person: withRole(known.get(o)), ...info(id) }; })],
      people: people.map(withRole),
    });
  });
  api.get('/chat/messages', auth, async (req, res) => {
    const channel = String(req.query.channel || ''), before = Number.parseInt(req.query.before, 10) || 2147483647;
    await openChannel(req.user, channel, false);
    if (!req.query.before) { if (watching.size > 5000) watching.clear(); watching.set(req.user.id + '|' + channel, Date.now()); }
    const rows = await db.q(`select m.seq, m.id, m.user_id, m.deleted, m.appeal, m.todo, case when m.deleted then '' else m.body end body, m.created_at, u.name, u.profile
      from messages m left join users u on u.id=m.user_id where m.channel=$1 and m.seq<$2 order by m.seq desc limit 60`, [channel, before]);
    const top = await siteOwner(), roles = channel.startsWith('show:') && await rolesOn([channel.slice(5)]);
    const roleOn = (uid) => { if (!roles) return uid === top ? 'Owner' : ''; const l = labelFor(roles, uid); return uid === top ? [...new Set([...SITE_ROLES, ...(l ? l.split(', ') : [])])].join(', ') : l; };
    res.json({ messages: rows.reverse().map((m) => ({ ...m, role: roleOn(m.user_id) })), more: rows.length === 60 });
  });
  api.post('/chat/messages', auth, async (req, res) => {
    const { id, channel } = req.body || {}, body = text(req.body?.body, 4000);
    need(ID.test(id || '') && body, 400, 'Write a message first.');
    await openChannel(req.user, channel, true);
    const added = await db.q('insert into messages (id,channel,user_id,body) values ($1,$2,$3,$4) on conflict (id) do nothing returning id', [id, channel, req.user.id, body]);
    res.json({ ok: true });
    if (added.length) announce(req, channel, body).catch((e) => console.error('Notifications failed:', e.message));
  });
  /** One press tells everyone on the show, whatever they chose about show chats. It is of no use late, so it isn't delivered after 15 minutes. */
  api.post('/shows/:id/quick', member('call', 2), async (req, res) => {
    const { id } = req.body || {}, body = text(req.body?.body, 180), showId = req.params.id, channel = 'show:' + showId; need(ID.test(id || '') && body, 400, 'Write a message first.');
    throttle('quick|' + req.user.id, 40);
    if (!(await db.q('insert into messages (id,channel,user_id,body) values ($1,$2,$3,$4) on conflict (id) do nothing returning id', [id, channel, req.user.id, body])).length) return res.json({ reached: 0, missed: [] });
    const to = (await everyone(db.q, showId)).filter((m) => m.id !== req.user.id && Object.values(m.can).some(Boolean)), [show] = await db.q('select title from shows where id=$1', [showId]);
    const tell = (ids, url) => push.tell(siteUrl(req), ids, { title: req.user.name, body: `${body}\n${show.title}`, url, tag: 'quick:' + showId }, { direct: true, ttl: 900 });
    const sent = await Promise.all([tell(to.filter((m) => m.can.chat).map((m) => m.id), '/#/chat/' + encodeURIComponent(channel)), tell(to.filter((m) => !m.can.chat).map((m) => m.id), '/#/show/' + showId)]), got = sent.flatMap((s) => s.who);
    const missed = await db.q('select name from users where id = any($1::text[]) and not suspended order by name', [to.map((m) => m.id).filter((u) => !got.includes(u))]);
    res.json({ reached: got.length, missed: missed.map((u) => u.name) });
  });
  api.delete('/chat/messages/:mid', auth, async (req, res) => {
    const rows = await db.q("update messages set deleted=true, body='' where id=$1 and user_id=$2 returning id", [req.params.mid, req.user.id]);
    need(rows.length, 404, 'You can only delete your own messages.');
    res.json({ ok: true });
  });
  api.post('/chat/read', auth, async (req, res) => {
    const { channel, seq } = req.body || {};
    need(Number.isInteger(seq) && seq >= 0, 400, 'Bad request.');
    await openChannel(req.user, channel, false);
    await db.q('insert into chat_reads values ($1,$2,$3) on conflict (user_id,channel) do update set seq=greatest(chat_reads.seq, excluded.seq)', [req.user.id, channel, seq]);
    res.json({ ok: true });
  });

  /* ----- appeals ----- A suspended person can write to the site's owner once. It arrives in their chat, to approve or turn down. */
  api.post('/appeal', async (req, res) => {
    const u = req.heldUser, body = text(req.body?.body, 1000), top = await siteOwner(); need(u, 400, "Your account isn't suspended."); need(body, 400, 'Write your appeal first.'); need(top, 400, 'This site has no owner to appeal to.');
    const channel = 'dm:' + [u.id, top].sort().join(':');
    await db.tx(async (q) => {
      const [now] = await q('select * from users where id=$1 for update', [u.id]); need(now?.suspended, 400, "Your account isn't suspended.");
      need(!await appealOf(q, now), 409, 'You have already sent an appeal.');
      await q("insert into messages (id,channel,user_id,body,appeal) values ($1,$2,$3,$4,'pending')", [newId(), channel, u.id, body]);
    });
    res.json({ held: await held(u) });
    if (!isWatching(top, channel)) push.tell(siteUrl(req), [top], { title: u.name, body: `Appeal against suspension: ${body.slice(0, 180)}`, url: '/#/chat/' + encodeURIComponent(channel), tag: channel }, { direct: true });
  });
  api.post('/appeals/:mid', auth, async (req, res) => {
    need(req.user.id === await siteOwner(), 403, "Only the site's owner can answer an appeal."); need(typeof req.body?.approve === 'boolean', 400, 'Bad request.');
    await db.tx(async (q) => {
      const [m] = await q("update messages set appeal=$2 where id=$1 and appeal='pending' returning user_id", [req.params.mid, req.body.approve ? 'approved' : 'rejected']); need(m, 409, 'This appeal was already answered.');
      const u = await person(q, m.user_id); if (req.body.approve) await q('update users set suspended=false, suspended_at=null where id=$1', [u.id]);
      await q('insert into admin_log (who, what) values ($1,$2)', [req.user.name, `${u.name}: appeal ${req.body.approve ? 'approved, let back in' : 'rejected'}`]);
    });
    res.json({ ok: true });
  });

  /* ----- shows ----- */
  api.get('/shows', auth, async (req, res) => {
    const mine = new Map((await showsOf(db.q, req.user.id)).map((m) => [m.showId, m]));
    res.json({ shows: (await db.q('select id, title, rev from shows where id = any($1::text[]) order by created_at desc', [[...mine.keys()]])).map((s) => { const m = mine.get(s.id), owner = m.owner || req.user.is_admin, can = owner ? EVERYTHING : m.can; return { ...s, role: wordFor(owner, can), can, names: m.names }; }) });
  });
  api.post('/shows', auth, async (req, res) => {
    const { id } = req.body || {}, title = String(req.body?.title || '').trim().slice(0, 120);
    need(ID.test(id || '') && title, 400, 'A show needs a title.');
    await db.tx(async (q) => {
      const made = await q('insert into shows (id,title) values ($1,$2) on conflict do nothing returning id', [id, title]);
      if (made.length) await q("insert into members values ($1,$2,'owner')", [id, req.user.id]);
      else need(await onIt(q, id, req.user.id), 409, 'That show id is taken.');
    });
    res.json({ ok: true });
  });
  api.delete('/shows/:id', member('owner'), async (req, res) => {
    if (req.user.is_admin) await note(req, `Deleted the show ${(await db.q('select title from shows where id=$1', [req.params.id]))[0].title}`);
    await db.tx(async (q) => {
      await q('delete from shows where id=$1', [req.params.id]);
      await q('delete from messages where channel=$1', ['show:' + req.params.id]);
      await q('delete from chat_reads where channel=$1', ['show:' + req.params.id]);
    }); staleDetails(req.params.id);
    res.json({ ok: true });
  });

  /* ----- the example show: one the site admin picked, which anyone signed in can copy ----- */
  const example = async () => (await db.q('select s.id, s.title from site_example e join shows s on s.id=e.show_id'))[0];
  const EXAMPLE_TYPES = ['show', 'script', 'dept', 'cue', 'mark', 'scene', 'chart', 'piece', 'performer'];
  const exampleRecords = (id) => db.q('select id, type, data from records where show_id=$1 and not deleted and type = any($2::text[])', [id, EXAMPLE_TYPES]);
  const exampleFiles = (recs) => new Set(recs.flatMap((r) => (r.type === 'script' ? [r.data.fileId] : r.type === 'show' ? [r.data.planFile, r.data.poster] : r.type === 'chart' ? [r.data.plan?.file] : [])).filter(Boolean));
  api.get('/example', auth, async (req, res) => { const e = await example(); res.json({ title: e?.title || null, id: req.user.is_admin ? e?.id : undefined }); });
  api.get('/example/records', auth, async (req, res) => {
    const e = await example(); need(e, 404, 'There is no example show.');
    const records = await exampleRecords(e.id); res.json({ title: e.title, records, files: [...exampleFiles(records)] });
  });
  api.get('/example/files/:fid', auth, async (req, res) => {
    const e = await example(); need(e && exampleFiles(await exampleRecords(e.id)).has(req.params.fid), 404, 'File not found.');
    await sendFile(req, res, e.id, req.params.fid, 'file', false);
  });
  api.put('/shows/:id/example', member('owner'), async (req, res) => {
    need(req.user.is_admin, 403, 'Only the site admin can choose the example show.');
    if (req.body?.on) await db.q('insert into site_example (show_id) values ($1) on conflict (only_one) do update set show_id=excluded.show_id', [req.params.id]);
    else await db.q('delete from site_example where show_id=$1', [req.params.id]);
    res.json({ ok: true });
  });

  /* ----- site admin ----- */
  const admin = (req, res, next) => { need(req.user, 401, 'Please sign in.'); need(req.user.is_admin, 403, 'Only a site admin can do that.'); next(); };
  const person = async (q, uid) => { const [u] = await q('select * from users where id=$1', [uid]); need(u, 404, 'That account no longer exists.'); return u; };
  const notOwner = async (req, uid) => need(uid === req.user.id || uid !== await siteOwner(), 403, "Only the site's owner can change their own account.");
  const keepAnAdmin = async (q, uid) => { // locked, so two admins can't remove each other at once
    const all = await q('select id from users where is_admin and not suspended order by id for update');
    need(all.some((a) => a.id !== uid), 400, 'The site needs at least one admin.');
  };
  api.get('/notice', auth, async (req, res) => { res.json({ text: (await db.q("select value from site_settings where key='notice'"))[0]?.value || '' }); });
  api.put('/admin/notice', admin, async (req, res) => {
    const v = text(req.body?.text, 400); await db.q("insert into site_settings values ('notice',$1) on conflict (key) do update set value=excluded.value", [v]);
    await note(req, v ? `Set the notice: ${v}` : 'Took down the notice'); res.json({ ok: true });
  });
  /** A test notification to one person, or to everyone who has them on. */
  api.post('/admin/ping', admin, async (req, res) => {
    const to = String(req.body?.to || ''), all = to === 'all', body = text(req.body?.body, 180) || 'This is a test. Notifications are working.', who = all ? null : await person(db.q, to);
    throttle('ping|' + req.user.id, 30);
    const ids = all ? (await db.q('select distinct user_id id from push_subs')).map((r) => r.id) : [who.id];
    const { who: _, ...out } = await push.tell(siteUrl(req), ids, { title: req.user.name, body, url: '/#/', tag: 'ping' }, { direct: true });
    await note(req, `Sent a test ping to ${all ? 'everyone with notifications on' : who.name}`); res.json(out);
  });
  api.put('/admin/signup', admin, async (req, res) => { const on = req.body?.on === true; await setSetting('signup', on ? 'on' : 'off'); await note(req, on ? 'Let anyone create an account' : 'Made new accounts invite only'); res.json({ ok: true }); });
  /* Role templates: roles any show can bring in instead of typing them again. */
  api.get('/role-templates', auth, async (req, res) => { res.json({ roles: (await db.q('select id, name, access, can from role_templates order by name')).map((r) => ({ ...r, can: canOf(r) })) }); });
  api.post('/admin/role-templates', admin, async (req, res) => {
    const names = String(req.body?.name || '').split(',').map((n) => n.trim()).filter(Boolean).slice(0, 40), roles = (names.length ? names : ['']).map((name) => readRole({ ...req.body, name }));
    const have = new Set((await db.q('select lower(name) n from role_templates')).map((r) => r.n));
    for (const [name, access, can] of roles) if (!have.has(name.toLowerCase())) { have.add(name.toLowerCase()); await db.q('insert into role_templates (id,name,access,can) values ($1,$2,$3,$4::text::jsonb)', [newId(), name, access, can]); }
    res.json({ ok: true });
  });
  api.put('/admin/role-templates/:rid', admin, async (req, res) => { need((await db.q('update role_templates set name=$2, access=$3, can=$4::text::jsonb where id=$1 returning id', [req.params.rid, ...readRole(req.body)])).length, 404, 'That role was deleted.'); res.json({ ok: true }); });
  api.delete('/admin/role-templates/:rid', admin, async (req, res) => { await db.q('delete from role_templates where id=$1', [req.params.rid]); res.json({ ok: true }); });
  api.get('/admin', admin, async (req, res) => {
    const [users, shows, members, log, [{ size }], [{ value: notice } = {}]] = [
      await db.q('select id, name, email, profile, is_admin "isAdmin", suspended, suspend_note "suspendNote", suspended_at, created_at "joined", last_seen "seen" from users order by created_at'),
      await db.q(`select s.id, s.title, s.created_at "made", (select count(*)::int from records r where r.show_id=s.id and r.type='cue' and not r.deleted) cues,
        (select coalesce(sum(octet_length(f.bytes)),0)::float8 from files f where f.show_id=s.id) bytes from shows s order by s.created_at desc`),
      (await db.q(`select m.show_id "showId", m.user_id "userId", m.role='owner' owner, coalesce(array_agg(r.role_id) filter (where r.role_id is not null), '{}') roles from members m left join member_roles r on r.show_id=m.show_id and r.user_id=m.user_id group by 1,2,3`)),
      await db.q('select seq, at, who, what from admin_log order by seq desc limit 100'),
      await db.q('select pg_database_size(current_database())::float8 size'),
      await db.q("select value from site_settings where key='notice'")];
    const top = await siteOwner(), heard = new Map((await db.q('select p.user_id id, count(*)::int n from push_subs p join sessions s on s.token_hash=p.session_hash where s.expires_at > now() group by 1')).map((r) => [r.id, r.n]));
    for (const u of users) { u.devices = u.suspended ? 0 : heard.get(u.id) || 0; u.appeal = u.suspended ? await appealOf(db.q, u) : null; delete u.suspended_at; }
    res.json({ users: users.map((u) => ({ ...u, isOwner: u.id === top })), shows, members, roles: await db.q('select id, show_id "showId", name from show_roles order by name'), log, size, notice: notice || '', signup: await signupOpen() });
  });
  api.put('/admin/users/:uid', admin, async (req, res) => {
    const uid = req.params.uid, b = req.body || {}, top = await siteOwner(); await notOwner(req, uid);
    await db.tx(async (q) => {
      const u = await person(q, uid), name = 'name' in b ? text(b.name, 80) : u.name, email = 'email' in b ? text(b.email, 200).toLowerCase() : u.email;
      const isAdmin = typeof b.isAdmin === 'boolean' ? b.isAdmin : u.is_admin, suspended = typeof b.suspended === 'boolean' ? b.suspended : u.suspended, why = 'suspendNote' in b ? text(b.suspendNote, 1000) : u.suspend_note;
      need(name, 400, 'Enter a name.'); need(/^\S+@\S+\.\S+$/.test(email), 400, 'Enter a valid email address.');
      need(!(suspended && uid === req.user.id), 400, "You can't suspend yourself."); need(isAdmin || uid !== top, 400, "The site's owner is always an admin.");
      need(!(await q('select 1 from users where email=$1 and id<>$2', [email, uid])).length, 409, 'Another account already uses that email.');
      if (u.is_admin && (!isAdmin || suspended)) await keepAnAdmin(q, uid);
      await q('update users set name=$2, email=$3, is_admin=$4, suspended=$5, suspend_note=$6, suspended_at=case when not $5 then null when suspended then suspended_at else now() end where id=$1', [uid, name, email, isAdmin, suspended, why]);
      if (u.suspended && !suspended) await q("update messages set appeal='approved' where user_id=$1 and appeal='pending'", [uid]);
      const did = [name !== u.name && `renamed to ${name}`, email !== u.email && 'changed the email', isAdmin !== u.is_admin && (isAdmin ? 'made a site admin' : 'no longer a site admin'), suspended !== u.suspended && (suspended ? 'suspended' : 'let back in')].filter(Boolean);
      if (did.length) await q('insert into admin_log (who, what) values ($1,$2)', [req.user.name, `${u.name}: ${did.join(', ')}`]);
    });
    res.json({ ok: true });
  });
  api.post('/admin/users/:uid/sign-out', admin, async (req, res) => {
    const u = await person(db.q, req.params.uid); await notOwner(req, u.id); await db.q('delete from sessions where user_id=$1 and token_hash<>$2', [u.id, req.tokenHash]);
    await note(req, `Signed ${u.name} out everywhere`); res.json({ ok: true });
  });
  api.delete('/admin/users/:uid', admin, async (req, res) => {
    const uid = req.params.uid; need(uid !== req.user.id, 400, "You can't delete your own account here."); await notOwner(req, uid);
    const kept = await db.tx(async (q) => {
      const u = await person(q, uid); if (u.is_admin) await keepAnAdmin(q, uid);
      // A show they alone owned passes to the admin, so the rest of its team keeps it.
      const alone = await q(`select m.show_id from members m where m.user_id=$1 and m.role='owner' and not exists (select 1 from members o where o.show_id=m.show_id and o.role='owner' and o.user_id<>$1)`, [uid]);
      for (const s of alone) await q("insert into members values ($1,$2,'owner') on conflict (show_id,user_id) do update set role='owner'", [s.show_id, req.user.id]);
      await q('delete from users where id=$1', [uid]);
      await q('insert into admin_log (who, what) values ($1,$2)', [req.user.name, `Deleted the account of ${u.name}`]);
      return alone.length;
    });
    res.json({ kept });
  });
  api.put('/admin/shows/:id/people/:uid', admin, async (req, res) => { // add someone without an invite link
    const what = String(req.body?.role || ''); await notOwner(req, req.params.uid);
    const u = await person(db.q, req.params.uid), [s] = await db.q('select title from shows where id=$1', [req.params.id]); need(s, 404, 'This show was deleted.');
    const now = await changeMember(req.params.id, u.id, what, true);
    await note(req, `${u.name} is now ${now} on ${s.title}`); res.json({ ok: true });
  });

  /** The team. Someone whose role hides it gets only themselves and the Stage Manager, so they know who to ask. */
  api.get('/shows/:id/members', member(), async (req, res) => {
    const id = req.params.id, on = new Map((await everyone(db.q, id)).map((m) => [m.id, m])), sm = (await stageManager(db.q, id))?.id || null, top = await siteOwner();
    const all = req.owner || req.can.team > 0, names = all || req.can.todo > 1 || req.can.settings > 0; // writing lists means choosing people for them
    const pins = req.owner && new Set((await db.q('select user_id from members where show_id=$1 and pin is not null', [id])).map((r) => r.user_id));
    const members = (await db.q('select id, name, email, profile from users where id = any($1::text[]) order by name', [[...on.keys()].filter((x) => names || x === req.user.id || x === sm)])).map((u) => {
      const m = on.get(u.id); return { id: u.id, name: u.name, profile: u.profile, ...(all || u.id === req.user.id ? { email: u.email } : {}), owner: m.owner, site: u.id === top ? SITE_ROLES : [], roles: m.roles, todo: m.can.todo > 0, ...(pins ? { pin: pins.has(u.id) } : {}) };
    });
    const held = new Set(names ? [] : req.roles);
    res.json({ sm, members, roles: (await db.q('select id, name, access, can from show_roles where show_id=$1 order by name', [id])).filter((r) => names || held.has(r.id)).map((r) => ({ ...r, can: canOf(r) })) });
  });
  const readRole = (b = {}) => {
    const name = String(b.name || '').trim().slice(0, 60); need(name, 400, 'Name the role.');
    need((b.can && typeof b.can === 'object') || (typeof b.access === 'string' && Object.hasOwn(BASIC, b.access)), 400, 'Choose what the role can do.');
    const can = b.can ? readCan(b.can) : BASIC[b.access][1]; return [name, accessWord(can), JSON.stringify(can)];
  };
  api.post('/shows/:id/roles', member('owner'), async (req, res) => {
    const id = newId(); await db.q('insert into show_roles (id,show_id,name,access,can) values ($1,$2,$3,$4,$5::text::jsonb)', [id, req.params.id, ...readRole(req.body)]);
    res.json({ id });
  });
  api.post('/shows/:id/roles/import', member('owner'), async (req, res) => {
    const ids = req.body?.ids; need(Array.isArray(ids) && ids.every((x) => typeof x === 'string') && ids.length <= 200, 400, 'Bad request.');
    const have = new Set((await db.q('select lower(name) n from show_roles where show_id=$1', [req.params.id])).map((r) => r.n)); let added = 0;
    for (const r of await db.q('select * from role_templates where id = any($1::text[]) order by name', [ids])) if (!have.has(r.name.toLowerCase())) { added++; await db.q('insert into show_roles (id,show_id,name,access,can) values ($1,$2,$3,$4,$5::text::jsonb)', [newId(), req.params.id, r.name, r.access, JSON.stringify(canOf(r))]); }
    res.json({ added });
  });
  api.put('/shows/:id/roles/:rid', member('owner'), async (req, res) => {
    need((await db.q('update show_roles set name=$3, access=$4, can=$5::text::jsonb where show_id=$1 and id=$2 returning id', [req.params.id, req.params.rid, ...readRole(req.body)])).length, 404, 'That role was deleted.');
    res.json({ ok: true });
  });
  api.delete('/shows/:id/roles/:rid', member('owner'), async (req, res) => {
    await db.q('delete from show_roles where show_id=$1 and id=$2', [req.params.id, req.params.rid]);
    res.json({ ok: true });
  });
  api.put('/shows/:id/members/:uid/roles', member('owner'), async (req, res) => {
    const { id, uid } = req.params, want = req.body?.roles;
    need(Array.isArray(want) && want.every((x) => typeof x === 'string') && want.length <= 100, 400, 'Bad request.');
    await db.tx(async (q) => {
      need(await onIt(q, id, uid), 404, 'They are no longer on this show.');
      await q('delete from member_roles where show_id=$1 and user_id=$2', [id, uid]);
      await q('insert into member_roles select $1, $2, id from show_roles where show_id=$1 and id = any($3::text[])', [id, uid, want]);
    });
    res.json({ ok: true });
  });
  /** Make someone an owner, a member with the roles they have, or a member with one role: an id, `editor` or `viewer` for the usual two, or `none`. Null takes them off the show. */
  async function changeMember(showId, uid, what, add = false) {
    return db.tx(async (q) => {
      await q('select 1 from shows where id=$1 for update', [showId]);
      const [r] = what && !['owner', 'member', 'none'].includes(what) && !Object.hasOwn(BASIC, what) ? await q('select id, name from show_roles where show_id=$1 and id=$2', [showId, what]) : []; need(!what || r || ['owner', 'member', 'none'].includes(what) || Object.hasOwn(BASIC, what), 400, 'Unknown role.');
      if (add) await q("insert into members values ($1,$2,'viewer') on conflict do nothing", [showId, uid]);
      const [cur] = await q('select role from members where show_id=$1 and user_id=$2', [showId, uid]); need(cur, 404, 'They are no longer on this show.');
      if (cur.role === 'owner' && what !== 'owner') {
        const [{ n }] = await q("select count(*)::int n from members where show_id=$1 and role='owner'", [showId]);
        need(n > 1, 400, 'A show needs at least one owner. Make someone else an owner first.');
      }
      if (!what) { await q('delete from members where show_id=$1 and user_id=$2', [showId, uid]); return null; }
      await q('update members set role=$3 where show_id=$1 and user_id=$2', [showId, uid, what === 'owner' ? 'owner' : 'viewer']);
      if (what === 'owner') return 'an owner'; if (what === 'member') return 'a member';
      await q('delete from member_roles where show_id=$1 and user_id=$2', [showId, uid]);
      if (what !== 'none') await q('insert into member_roles values ($1,$2,$3)', [showId, uid, r?.id || await basicRole(q, showId, what)]);
      return what === 'none' ? 'a member without a role' : r?.name || BASIC[what][0];
    });
  }
  api.put('/shows/:id/members/:uid', member('owner'), async (req, res) => {
    need(req.body?.role, 400, 'Unknown role.'); await notOwner(req, req.params.uid);
    await changeMember(req.params.id, req.params.uid, String(req.body.role));
    res.json({ ok: true });
  });
  api.delete('/shows/:id/members/:uid', member(), async (req, res) => {
    need(req.owner || req.params.uid === req.user.id, 403, 'Only an owner can remove people.'); await notOwner(req, req.params.uid);
    await changeMember(req.params.id, req.params.uid, null);
    res.json({ ok: true });
  });
  /* A number password lets someone open the Control Panel on the greenroom screen, and says who they are there. */
  api.put('/shows/:id/members/:uid/pin', member('owner'), async (req, res) => {
    const { id, uid } = req.params, pin = req.body?.pin ?? null; await notOwner(req, uid); need(pin === null || typeof pin === 'string' && /^\d{4,8}$/.test(pin), 400, 'Use 4 to 8 numbers.');
    const hash = pin && await hashPin(id, pin); need(!hash || !(await db.q('select 1 from members where show_id=$1 and pin=$2 and user_id<>$3', [id, hash, uid])).length, 409, 'Someone else on this show has that number. Choose another.');
    try { need((await db.q('update members set pin=$3 where show_id=$1 and user_id=$2 returning user_id', [id, uid, hash])).length, 404, 'They are no longer on this show.'); } catch (e) { if (e.code === '23505') throw new Fail(409, 'Someone else on this show has that number. Choose another.'); throw e; }
    res.json({ ok: true });
  });
  api.post('/shows/:id/invites', member('owner'), async (req, res) => {
    const what = String(req.body?.role || ''), basic = Object.hasOwn(BASIC, what); // a role of this show, one of the usual two, or `none`
    if (!basic && what !== 'none') need((await db.q('select 1 from show_roles where show_id=$1 and id=$2', [req.params.id, what])).length, 400, 'Unknown role.');
    const t = newToken();
    await db.q("insert into tokens (token_hash,kind,show_id,role,role_id,expires_at) values ($1,'invite',$2,$3,$4, now() + interval '14 days')", [hashToken(t), req.params.id, basic ? what : 'none', basic || what === 'none' ? null : what]);
    res.json({ token: t });
  });
  api.delete('/shows/:id/invites', member('owner'), async (req, res) => {
    await db.q("delete from tokens where kind='invite' and show_id=$1", [req.params.id]);
    res.json({ ok: true });
  });

  /* ----- sync -----
     The client sends field-level patches in order; each is merged into its record, so two people
     changing different fields both keep their work. The reply is every record newer than `since`.
     last_seq makes a resend after a lost reply harmless. */
  /* ----- automatic backups: the records of a show as they were. Names in the Files tab stay out, since some may be locked. ----- */
  async function takeBackup(q, showId, by = null) {
    const records = await q("select id, type, data from records where show_id=$1 and not deleted and type not in ('folder','file') order by id", [showId]);
    if (!records.some((r) => r.type !== 'show' && r.type !== 'dept')) return; // nothing worth keeping yet
    await q('insert into backups (id, show_id, made_by, cues, body) values ($1,$2,$3,$4,$5)', [newId(), showId, by, records.filter((r) => r.type === 'cue' && r.data.kind !== 'note').length, JSON.stringify(records)]);
    await q('delete from backups where show_id=$1 and id not in (select id from backups where show_id=$1 order by at desc, id limit 30)', [showId]);
  }
  api.get('/shows/:id/backups', member(full), async (req, res) => {
    res.json({ backups: await db.q('select id, at, made_by "by", cues from backups where show_id=$1 order by at desc, id', [req.params.id]) });
  });
  api.post('/shows/:id/backups', member(full), async (req, res) => {
    await db.tx(async (q) => { await q('select 1 from shows where id=$1 for update', [req.params.id]); await takeBackup(q, req.params.id, req.user.name); });
    res.json({ ok: true });
  });
  api.get('/shows/:id/backups/:bid', member(full), async (req, res) => {
    const [b] = await db.q('select body from backups where show_id=$1 and id=$2', [req.params.id, req.params.bid]); need(b, 404, 'That backup is no longer kept.');
    const records = JSON.parse(b.body), want = [...exampleFiles(records)];
    res.json({ records, files: (await db.q('select id from files where show_id=$1 and id = any($2::text[])', [req.params.id, want])).map((f) => f.id) });
  });

  const isNote = (k) => /^n:[\w-]{1,40}$/.test(k);
  /** Leaves out what someone's roles don't allow. Someone who can only do jobs may tick off those that are theirs, or anyone's, and comment on them.
      `no` is what to tell them, when something was left out. */
  async function allowed(q, req, showId, ops) {
    if (!ops.length) return { ops };
    const rows = new Map((await q('select id, type, data from records where show_id=$1 and id = any($2::text[])', [showId, ops.map((o) => o.id)])).map((r) => [r.id, r])), out = [];
    let no = null; const deny = (why = "Some of your changes weren't saved, because your role on this show doesn't allow them.") => { no = why; };
    const strict = ops.some((o) => o.type === 'task' && o.patch.done) && (await q("select 1 from records where show_id=$1 and id=$1 and data->>'strict'='true'", [showId])).length > 0, days = new Map();
    const dayOf = async (id) => { if (!days.has(id)) days.set(id, (await q("select data from records where show_id=$1 and id=$2 and type='day' and not deleted", [showId, id]))[0]?.data); return days.get(id); };
    for (const o of ops) {
      const was = rows.get(o.id), type = was?.type || (o.id === showId ? 'show' : o.type); let patch = { ...o.patch };
      if (type === 'show') {
        if (o.id !== showId) { deny(); continue; }
        if (!req.owner) for (const k of Object.keys(patch)) if (!showKey(req.can, k)) { delete patch[k]; deny(); }
        if (!Object.keys(patch).length && Object.keys(o.patch).length) continue;
      } else if (type === 'task' && !writable(req.can, type)) {
        const j = req.can.todo && was && o.deleted === undefined ? was.data : null, mine = j && (!Array.isArray(j.who) || !j.who.length || j.who.some((w) => (w?.t === 'u' ? w.id === req.user.id : req.roles.includes(w?.id))));
        const fine = (k, v) => (k === 'done' ? v === null || Number.isFinite(v?.at) : isNote(k) && (!j[k] || j[k].byId === req.user.id) && (v === null || (Number.isFinite(v?.at) && typeof v.text === 'string' && v.text.trim() && v.text.length <= 500)));
        if (!mine || !Object.keys(patch).length || !Object.entries(patch).every(([k, v]) => fine(k, v))) { deny(); continue; }
        for (const [k, v] of Object.entries(patch)) if (v) patch[k] = { at: v.at, by: req.user.name, byId: req.user.id, ...(k === 'done' ? (v.told === true ? { told: true } : {}) : { text: v.text.trim() }) };
      } else if (!writable(req.can, type)) { deny(); continue; }
      if (type === 'day') delete patch.went; // only a run changes this
      if (type === 'task' && patch.done && strict && !was?.data.done) { // a tick made offline counts from when it was made
        const j = { ...was?.data, ...patch }, day = await dayOf(jobDay(j));
        if (day && !partOpen(day, j.when, Math.min(Number(patch.done.at) || Date.now(), Date.now()))) { delete patch.done; deny("A job wasn't ticked off, because that part of the To-Do List isn't happening now."); if (!Object.keys(patch).length) continue; }
      }
      if (!was) rows.set(o.id, { id: o.id, type, data: patch }); else rows.set(o.id, { ...was, data: { ...was.data, ...patch } });
      out.push({ ...o, type, patch });
    }
    return { ops: out, no };
  }
  /** Keep on the day what its run has done, so everyone's lists know when intermission or the end came. */
  async function followRun(q, showId, runId, rev) {
    const [r] = await q("select data, deleted from records where show_id=$1 and id=$2 and type='run'", [showId, runId]); if (!r?.data.day) return;
    const [d] = await q("select data from records where show_id=$1 and id=$2 and type='day'", [showId, String(r.data.day)]); if (!d) return;
    const marked = (await q("select 1 from records where show_id=$1 and type='scene' and not deleted and data->>'break'='true' limit 1", [showId])).length > 0;
    const went = wentOf(runId, r.deleted ? null : r.data, d.data.went, marked), key = (w) => w && [w.run, w.on, w.mid, w.post].join();
    if (key(went) !== key(d.data.went)) await q('update records set data = data || $3::text::jsonb, rev=$4 where show_id=$1 and id=$2', [showId, String(r.data.day), JSON.stringify({ went }), rev]);
  }
  // Which devices have a show's Call page open. Someone who may not see the team is told of their own and of those who can call. Kept in memory: each says so again every few seconds, and one that goes quiet without leaving is lost.
  const callPages = new Map(), DEVICES = new Set(['iPhone', 'iPad', 'phone', 'tablet', 'Chromebook', 'Mac', 'PC', 'computer']);
  function together(req, clientId, here) {
    const showId = req.params.id, on = callPages.get(showId) || new Map(), now = Date.now();
    if (here !== undefined) on.delete(clientId); if (DEVICES.has(here) && req.can.call) on.set(clientId, { user: req.user.id, name: req.user.name, device: here, calls: req.can.call > 1, at: now });
    for (const [id, d] of on) if (now - d.at > 5 * 60e3) on.delete(id);
    on.size ? callPages.set(showId, on) : callPages.delete(showId);
    return on.has(clientId) ? [...on].filter(([id, d]) => id !== clientId && (req.can.team || d.calls || d.user === req.user.id)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([id, { at, calls, ...d }]) => ({ id, ...d, ...(now - at > 10e3 ? { lost: true } : {}) })) : undefined;
  }
  api.post('/shows/:id/sync', member(), async (req, res) => {
    const { since: from = 0, clientId, ops = [], scope: had } = req.body || {}, showId = req.params.id, scope = req.owner ? 'owner' : scopeOf(req.can); let since = from;
    need(Number.isInteger(since) && ID.test(clientId || '') && Array.isArray(ops) && ops.length <= 500, 400, 'Bad sync request.');
    for (const o of ops) {
      need(o && Number.isFinite(o.seq) && ID.test(o.id || '') && TYPES.has(o.type)
        && o.patch && typeof o.patch === 'object' && !Array.isArray(o.patch), 400, 'Bad change in sync request.');
      need(JSON.stringify(o.patch).length < 200_000, 413, 'One change is too large.');
    }
    const out = await db.tx(async (q) => {
      const [show] = await q(`select rev from shows where id=$1 ${ops.length ? 'for update' : ''}`, [showId]);
      need(show, 404, 'This show was deleted.');
      let rev = show.rev;
      const last = (await q('select last_seq from sync_clients where show_id=$1 and client_id=$2', [showId, clientId]))[0]?.last_seq ?? -1;
      const sent = ops.filter((o) => o.seq > last), { ops: may, no } = await allowed(q, req, showId, sent), fresh = await guardDrive(q, req, showId, may);
      // Their roles changed, or something was refused: they get the show afresh, with only what they may see.
      const reset = (had !== undefined && had !== scope) || !!no; if (reset) since = 0;
      if (fresh.length) {
        // Before the first change after a quiet spell, keep how the show was.
        if (!(await q("select 1 from backups where show_id=$1 and at > now() - interval '12 hours' limit 1", [showId])).length) await takeBackup(q, showId);
        rev++;
        for (const o of fresh) {
          await q(`insert into records (show_id,id,type,data,deleted,rev) values ($1,$2,$3,$4::text::jsonb,$5,$6)
            on conflict (show_id,id) do update set data = records.data || excluded.data,
            deleted = coalesce($7::boolean, records.deleted), rev = excluded.rev`,
          [showId, o.id, o.type, JSON.stringify(o.patch), o.deleted === true, rev, typeof o.deleted === 'boolean' ? o.deleted : null]);
          if (o.type === 'show') await dropSounds(q, showId, o.patch);
          if (o.type === 'show' && typeof o.patch.title === 'string' && o.patch.title.trim())
            await q('update shows set title=$2 where id=$1', [showId, o.patch.title.trim().slice(0, 120)]);
        }
        for (const id of new Set(fresh.filter((o) => o.type === 'run').map((o) => o.id))) await followRun(q, showId, id, rev);
        await q('update shows set rev=$2 where id=$1', [showId, rev]);
      }
      if (sent.length) await q('insert into sync_clients values ($1,$2,$3) on conflict (show_id,client_id) do update set last_seq=excluded.last_seq', [showId, clientId, Math.max(...sent.map((o) => o.seq))]);
      const records = await q('select id,type,data,deleted,rev from records where show_id=$1 and rev>$2 and rev<=$3 and type = any($4::text[]) order by rev', [showId, since, rev, readable(req.can)]);
      return { rev, records, ...(reset ? { reset: true } : {}), ...(no ? { refused: no } : {}), ...(no && had === undefined ? { rejected: true, rev: 0, records: [] } : {}) };
    });
    if (ops.some((o) => ['show', 'run', 'scene', 'cue'].includes(o.type))) staleDetails(showId);
    res.json({ role: wordFor(req.owner, req.can), can: req.can, scope, ...out, others: together(req, clientId, req.body.here) });
    if (ops.some((o) => o.type === 'day')) { remind.changed(); remind.check(); }
    for (const o of ops) if (o.type === 'day' && o.patch.open) remind.opened(showId, o.id).catch((e) => console.error('Reminders failed:', e.message));
    const ticks = ops.filter((o) => o.type === 'task' && o.patch.done).map((o) => o.id); if (ticks.length) remind.ticked(showId, ticks, { id: req.user.id, name: req.user.name }).catch((e) => console.error('Reminders failed:', e.message));
    for (const id of new Set(ops.filter((o) => o.type === 'run' && (o.deleted || ['breakAt', 'breakEnds', 'endedAt'].some((k) => k in o.patch))).map((o) => o.id))) remind.onBreak(showId, id).catch((e) => console.error('Reminders failed:', e.message));
    for (const id of new Set(ops.filter((o) => o.type === 'run' && (o.patch.breakAt || o.patch.endedAt)).map((o) => o.id))) remind.run(showId, id).catch((e) => console.error('Reminders failed:', e.message));
  });

  api.put('/shows/:id/files/:fid', member((c) => c.script > 1 || c.charts > 1 || c.settings > 0 || c.files > 1), express.raw({ type: () => true, limit: '40mb' }), async (req, res) => {
    const given = String(req.get('X-File-Type') || ''), mime = SAFE.has(given) ? given : 'application/octet-stream';
    need(ID.test(req.params.fid) && Buffer.isBuffer(req.body) && req.body.length, 400, 'That file is empty.');
    await db.q('insert into files values ($1,$2,$3,$4) on conflict do nothing', [req.params.id, req.params.fid, mime, req.body]);
    res.json({ ok: true });
  });
  api.get('/shows/:id/files/:fid', member((c) => Object.values(c).some(Boolean)), async (req, res) => {
    // Files in the Files tab may be locked, so they open only through /drive.
    need(!(await db.q("select 1 from records where show_id=$1 and type='file' and data->>'fileId'=$2", [req.params.id, req.params.fid])).length, 404, 'File not found.');
    if (!req.owner) { // the poster is for everyone on the show, the script and the plans for those who can see them
      const uses = await db.q("select type, data->>'poster' poster from records where show_id=$1 and ((type='script' and data->>'fileId'=$2) or (type='show' and (data->>'poster'=$2 or data->>'planFile'=$2)) or (type='chart' and data->'plan'->>'file'=$2))", [req.params.id, req.params.fid]), { script, call, charts } = req.can;
      need(uses.length ? uses.some((u) => u.poster === req.params.fid || (u.type === 'script' ? script || call : charts)) : script && charts, 404, 'File not found.');
    }
    await sendFile(req, res, req.params.id, req.params.fid, 'file', false);
  });

  /* ----- shared files -----
     Folder and file names are ordinary synced records; the bytes live in `files`.
     Anyone holding the show's share link can read items that are not marked teamOnly, and nothing else. */
  async function sendFile(req, res, showId, fid, name, inline) {
    const [f] = await db.q('select mime, octet_length(bytes) size from files where show_id=$1 and id=$2', [showId, fid]);
    need(f, 404, 'File not found.');
    let from = 0, to = f.size - 1;
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.get('Range') || '');
    if (m && (m[1] || m[2])) {
      if (m[1]) { from = Number(m[1]); if (m[2]) to = Math.min(to, Number(m[2])); } else from = Math.max(0, f.size - Number(m[2]));
      if (from > to) return res.status(416).set('Content-Range', `bytes */${f.size}`).end();
      res.status(206).set('Content-Range', `bytes ${from}-${to}/${f.size}`);
    }
    const plain = name.replace(/[^\w. -]/g, '_'), full = encodeURIComponent(name).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16));
    res.set({
      'Content-Type': f.mime === 'text/plain' ? 'text/plain; charset=utf-8' : f.mime, 'Content-Length': to - from + 1, 'Accept-Ranges': 'bytes',
      'Content-Disposition': `${inline && SAFE.has(f.mime) ? 'inline' : 'attachment'}; filename="${plain}"; filename*=UTF-8''${full}`,
    });
    // Read in pieces, so many people opening a large file at once doesn't exhaust a small server's memory.
    for (let at = from; at <= to && !res.destroyed; at += CHUNK) {
      const [{ part }] = await db.q('select substring(bytes from $3::int for $4::int) part from files where show_id=$1 and id=$2', [showId, fid, at + 1, Math.min(CHUNK, to - at + 1)]);
      if (!res.write(Buffer.from(part))) await new Promise((ok) => { const go = () => { res.off('drain', go); res.off('close', go); ok(); }; res.on('drain', go); res.on('close', go); });
    }
    res.end();
  }
  /** Every folder and file of a show, with what this browser may open. Deleted folders count, so deleting one never unlocks what was inside. */
  async function loadDrive(q, req, showId) {
    const rows = await q("select id, type, data, deleted from records where show_id=$1 and type in ('folder','file')", [showId]);
    const locks = new Set((await q('select item_id from locks where show_id=$1', [showId])).map((r) => r.item_id)), key = fileKey(req);
    const open = new Set(locks.size && key ? (await q('select item_id from unlocks where show_id=$1 and key_hash=$2 and expires_at > now()', [showId, key])).map((r) => r.item_id) : []);
    const all = new Map(rows.map((r) => [r.id, { ...r.data, id: r.id, type: r.type, deleted: r.deleted }]));
    const chain = (item) => { const out = new Set(); for (let x = item; x && !out.has(x); x = all.get(x.parent)) out.add(x); return [...out]; };
    const shut = (x) => locks.has(x.id) && !open.has(x.id);
    return {
      all, locks, open,
      items: [...all.values()].filter((x) => !x.deleted),
      blocked: (item) => chain(item).some(shut),
      hidden: (item) => chain(item).slice(1).some(shut), // inside something locked
      shared: (item) => { const c = chain(item); return !c.at(-1).parent && !c.some((x) => x.teamOnly || x.deleted); },
    };
  }
  /** Changes sent by sync must not be a way round a lock: no moving or deleting locked items, and no borrowing their bytes. */
  async function guardDrive(q, req, showId, ops) {
    if (!ops.length) return ops;
    const known = new Set((await q("select id from records where show_id=$1 and type in ('folder','file') and id = any($2::text[])", [showId, ops.map((o) => o.id)])).map((r) => r.id));
    const about = (o) => known.has(o.id) || o.type === 'folder' || o.type === 'file';
    if (!ops.some(about)) return ops;
    const d = await loadDrive(q, req, showId), out = [];
    for (const o of ops) {
      if (!about(o)) { out.push(o); continue; }
      const { locked, ...patch } = o.patch, cur = d.all.get(o.id); let { deleted } = o;
      if (cur && d.blocked(cur)) { delete patch.parent; delete patch.fileId; deleted = undefined; }
      if ('fileId' in patch && patch.fileId !== cur?.fileId) {
        if ([...d.all.values()].some((x) => x.id !== o.id && x.fileId === patch.fileId)) delete patch.fileId;
        else if (cur?.fileId) await q('delete from files where show_id=$1 and id=$2', [showId, String(cur.fileId)]); // replaced by a new version
      }
      d.all.set(o.id, { type: o.type, ...cur, ...patch, id: o.id, deleted: deleted ?? cur?.deleted ?? false });
      out.push({ ...o, patch, deleted });
    }
    return out;
  }
  const openItem = async (req, res, showId, publicOnly) => {
    const d = await loadDrive(db.q, req, showId), item = d.items.find((x) => x.type === 'file' && x.id === req.params.item);
    need(item && (!publicOnly || d.shared(item)), 404, 'This file was removed or is no longer shared.');
    need(!d.blocked(item), 403, 'This is locked. Go back to Files and enter its password.');
    await sendFile(req, res, showId, String(item.fileId), String(item.name || 'file'), !('download' in req.query));
  };
  async function unlockItem(req, res, showId, publicOnly) {
    const d = await loadDrive(db.q, req, showId), item = d.items.find((x) => x.id === req.params.item);
    need(item && (!publicOnly || d.shared(item)), 404, 'This was removed or is no longer shared.');
    need(!d.hidden(item), 403, 'The folder it is in is locked too. Open that first.');
    const slot = `lock|${req.ip}|${showId}|${item.id}`; throttle(slot);
    const [l] = await db.q('select password from locks where show_id=$1 and item_id=$2', [showId, item.id]);
    if (l) {
      need(await checkPassword(String(req.body?.password || '').slice(0, 200), l.password), 403, "That password isn't right.");
      let key = fileKey(req);
      if (!key) { const t = newToken(); key = hashToken(t); res.cookie('pc_files', t, { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: 864e5, path: '/' }); }
      await db.q('delete from unlocks where expires_at < now()');
      // Only while the password just checked is still the one in force.
      await db.q(`insert into unlocks select $1, show_id, item_id, now() + interval '12 hours' from locks where show_id=$2 and item_id=$3 and password=$4
        on conflict (key_hash, show_id, item_id) do update set expires_at=excluded.expires_at`, [key, showId, item.id, l.password]);
    }
    attempts.delete(slot);
    res.json({ ok: true });
  }
  api.get('/shows/:id/unlocked', member('files'), async (req, res) => {
    res.json({ open: [...(await loadDrive(db.q, req, req.params.id)).open] });
  });
  api.get('/shows/:id/drive/:item', member('files'), (req, res) => openItem(req, res, req.params.id, false));
  api.post('/shows/:id/drive/:item/unlock', member('files'), (req, res) => unlockItem(req, res, req.params.id, false));
  /** Set, change or remove a password. Someone who can't open the item can't change its lock, except an owner removing it. */
  api.put('/shows/:id/drive/:item/lock', member('files', 2), async (req, res) => {
    const id = req.params.id, given = req.body?.password, password = given == null ? null : String(given);
    need(password === null || (password.length >= 4 && password.length <= 200), 400, 'Use a password of at least 4 characters.');
    const hash = password && await hashPassword(password);
    await db.tx(async (q) => {
      await q('select 1 from shows where id=$1 for update', [id]);
      const d = await loadDrive(q, req, id), item = d.items.find((x) => x.id === req.params.item);
      need(item, 404, 'This was removed.');
      need(!d.blocked(item) || (password === null && req.owner), 403, 'Enter the current password first.');
      await q('delete from locks where show_id=$1 and item_id=$2', [id, item.id]); // also forgets everyone who had opened it
      if (hash) await q('insert into locks values ($1,$2,$3)', [id, item.id, hash]);
      const [{ rev }] = await q('update shows set rev=rev+1 where id=$1 returning rev', [id]);
      await q('update records set data = data || $3::text::jsonb, rev=$4 where show_id=$1 and id=$2', [id, item.id, JSON.stringify({ locked: !!hash }), rev]);
    });
    res.json({ ok: true });
  });
  api.delete('/shows/:id/drive/:item', member('files', 2), async (req, res) => {
    const d = await loadDrive(db.q, req, req.params.id), item = d.items.find((x) => x.type === 'file' && x.id === req.params.item);
    need(!item || !d.blocked(item), 403, 'This is locked. Enter its password first.');
    if (item) await db.q('delete from files where show_id=$1 and id=$2', [req.params.id, String(item.fileId)]);
    res.json({ ok: true });
  });
  api.get('/shows/:id/share', member(), async (req, res) => {
    const [s] = await db.q('select share_token, script_token, details_token, script_cues from shows where id=$1', [req.params.id]);
    res.json({ token: req.can.files ? s.share_token : null, script: req.can.script ? s.script_token : null, details: req.can.call ? s.details_token : null, scriptCues: s.script_cues });
  });
  api.post('/shows/:id/share', member('owner'), async (req, res) => {
    const token = req.body?.on ? newToken() : null;
    await db.q(`update shows set ${{ script: 'script_token', details: 'details_token' }[req.body?.kind] || 'share_token'}=$2 where id=$1`, [req.params.id, token]); staleDetails(req.params.id);
    res.json({ token });
  });
  api.put('/shows/:id/share', member('owner'), async (req, res) => { await db.q('update shows set script_cues=$2 where id=$1', [req.params.id, req.body?.cues === true]); res.json({ ok: true }); });
  /* The script link shows the script's pages and what is drawn on them. Nothing else about the show is sent. */
  const DRAWN = { cue: ['kind', 'page', 'x', 'y', 'w', 'h', 'shape', 'lx', 'ly', 'number', 'dept', 'plain', 'size', 'secs', 'color', 'printed', 'showText', 'order'], mark: ['kind', 'page', 'x', 'y', 'w', 'h', 'text', 'fmt', 'size', 'color', 'dept', 'order', 'n'], scene: ['name', 'page', 'endPage', 'y', 'endY', 'order', 'break'], dept: ['code', 'name', 'color', 'order'] };
  const scriptLink = async (token) => {
    const [s] = await db.q('select id, title, script_cues from shows where script_token=$1', [token]); need(s, 404, 'This link was turned off or replaced. Ask your stage manager for the new one.');
    const rows = (await db.q("select id, type, data from records where show_id=$1 and not deleted and type in ('script','cue','mark','scene','dept','show')", [s.id])).map((r) => ({ ...r.data, id: r.id, type: r.type }));
    return { s, rows, script: rows.filter((r) => r.type === 'script').sort(byOrder).at(-1) };
  };
  api.get('/public-script/:token', async (req, res) => {
    const { s, rows, script } = await scriptLink(req.params.token), show = rows.find((r) => r.type === 'show') || {};
    const pick = (type) => (s.script_cues ? rows.filter((r) => r.type === type).map((r) => ({ id: r.id, ...Object.fromEntries(DRAWN[type].filter((k) => r[k] != null).map((k) => [k, r[k]])), ...(type === 'cue' && (r.kind === 'note' || r.showText) ? { text: r.text } : {}) })) : []);
    res.json({ title: s.title, script: script ? { fileId: script.fileId, format: script.format, firstPage: script.firstPage } : null, margins: s.script_cues ? { l: show.marginL || 0, r: show.marginR || 0 } : { l: 0, r: 0 }, cues: pick('cue'), marks: pick('mark'), scenes: pick('scene'), depts: pick('dept'), numLook: s.script_cues ? show.numLook : undefined });
  });
  api.get('/public-script/:token/file', async (req, res) => { const { s, script } = await scriptLink(req.params.token); need(script, 404, 'There is no script yet.'); await sendFile(req, res, s.id, String(script.fileId), 'script', true); });
  /* The show details link, for a screen in the greenroom. Only the title, who is calling, the times, the scenes now and next, and text put up from the Control Panel are sent.
     A screen asks every few seconds all day, so the answer is kept until something in the show changes, and the database can rest. */
  const details = new Map();
  function staleDetails(showId) { for (const [t, x] of details) if (x.show === showId) details.delete(t); }
  async function findDetails(token, kept) {
    const [s] = await db.q('select id, title from shows where details_token=$1', [token]); need(s, 404, 'This link was turned off or replaced. Ask your stage manager for the new one.');
    kept.show = s.id; details.set(token, kept); // from here on, a change to the show throws this answer away
    const runs = (await db.q("select data from records where show_id=$1 and type='run' and not deleted order by coalesce((data->>'startedAt')::numeric, 0) desc limit 16", [s.id])).map((r) => r.data), run = runs.find((r) => !r.endedAt && r.startedAt);
    const [{ title }] = await db.q('select title from shows where id=$1', [s.id]), show = (await db.q("select data from records where show_id=$1 and id=$1 and type='show'", [s.id]))[0]?.data, last = run || runs[0], began = runBegan(last);
    const about = { title, board: boardNow(show, last), look: screenLook(show), sounds: Object.keys(show || {}).filter((k) => k.startsWith('snd:') && show[k]).map((k) => k.slice(4)), began: began && { at: began, run: last.startedAt }, ended: (began && last.endedAt) || null }; if (!run) return { ...about, on: null };
    const rows = (await db.q("select id, type, data from records where show_id=$1 and not deleted and type in ('cue','scene')", [s.id])).map((r) => ({ ...r.data, id: r.id, type: r.type }));
    return { ...about, on: showNow(run, runs.filter((r) => r.endedAt).slice(0, 10), buildSteps(rows.filter((r) => r.type === 'cue'), rows.filter((r) => r.type === 'scene'))) };
  }
  api.get('/public-details/:token', async (req, res) => {
    const { token } = req.params; let kept = details.get(token);
    if (!kept) { kept = {}; kept.answer = findDetails(token, kept).catch((e) => { if (details.get(token) === kept) details.delete(token); throw e; }); }
    const answer = await kept.answer, now = Date.now(), rang = rings.get(kept.show);
    if (ID.test(req.query.screen || '')) { const on = screens.get(kept.show) || new Map(); if (on.size < 50 || on.has(req.query.screen)) on.set(req.query.screen, { at: now, loud: req.query.loud === '1' }); screens.set(kept.show, on); }
    res.json({ ...answer, ...(rang && now - rang.at < 12e3 ? { ring: { id: rang.id, sound: rang.sound } } : {}), now });
  });

  /* ----- the Control Panel ----- */
  // Which screens are open and what was last rung on them. Kept in memory: a screen says so again every few seconds, and an old ring is of no use.
  const rings = new Map(), screens = new Map();
  const screensOf = (showId) => { const on = screens.get(showId), now = Date.now(); for (const [id, x] of on || []) if (now - x.at > 10e3) on.delete(id); return { on: on?.size || 0, loud: [...(on?.values() || [])].filter((x) => x.loud).length }; };
  const ring = (showId, sound) => { need(/^[\w-]{1,40}$/.test(sound || ''), 400, 'Choose a sound.'); rings.set(showId, { id: newId(), at: Date.now(), sound }); return screensOf(showId); };
  const soundFile = (sid) => 'snd-' + sid;
  async function dropSounds(q, showId, patch) { for (const [k, v] of Object.entries(patch)) if (k.startsWith('snd:') && v === null) await q('delete from files where show_id=$1 and id=$2', [showId, soundFile(k.slice(4))]); }
  async function putSound(req, res, showId) {
    const b = req.body, sid = req.params.sid; need(/^[\w-]{1,40}$/.test(sid) && Buffer.isBuffer(b) && b.length > 44 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WAVE', 400, "That isn't a sound this can keep.");
    need((await db.q("select count(*)::int n from files where show_id=$1 and id like 'snd-%'", [showId]))[0].n < 30, 400, 'This show has 30 sounds already. Delete one first.');
    await db.q('insert into files values ($1,$2,$3,$4) on conflict do nothing', [showId, soundFile(sid), 'audio/wav', b]); res.json({ ok: true });
  }
  const getSound = async (req, res, showId) => { need(/^[\w-]{1,40}$/.test(req.params.sid), 404, 'That sound was removed.'); await sendFile(req, res, showId, soundFile(req.params.sid), 'sound.wav', true); };
  const wav = express.raw({ type: () => true, limit: '1mb' });
  api.get('/shows/:id/screens', member('call', 2), (req, res) => { res.json(screensOf(req.params.id)); });
  api.post('/shows/:id/ring', member('call', 2), (req, res) => { throttle('ring|' + req.user.id, 200); res.json(ring(req.params.id, req.body?.sound)); });
  api.put('/shows/:id/sounds/:sid', member('call', 2), wav, (req, res) => putSound(req, res, req.params.id));
  api.get('/shows/:id/sounds/:sid', member('call'), (req, res) => getSound(req, res, req.params.id));

  // On the screen itself there is no account. A number password opens it for one person, for as long as they keep using it.
  const signedIn = new Map(), AWAY = 5 * 60e3, PHONE = 12 * 3600e3; // the screen is in a shared room, a phone is someone's own
  const screenShow = async (token) => { const [s] = await db.q('select id from shows where details_token=$1', [token]); need(s, 404, 'This link was turned off or replaced. Ask your stage manager for the new one.'); return s.id; };
  async function onScreen(req, key) {
    const showId = await screenShow(req.params.token), now = Date.now(), x = signedIn.get(String(key || '')); for (const [k, v] of signedIn) if (now - v.at > v.stay) signedIn.delete(k);
    // Taking away their number, their place on the show or their account ends it at once.
    const [m] = x && x.showId === showId && now - x.at <= x.stay ? await db.q('select u.name from members m join users u on u.id=m.user_id where m.show_id=$1 and m.user_id=$2 and m.pin=$3 and not u.suspended', [showId, x.uid, x.pin]) : [];
    if (!m) signedIn.delete(String(key || '')); need(m, 401, 'The screen is locked.'); x.at = now; req.onScreen = m.name; return showId;
  }
  api.post('/public-details/:token/unlock', async (req, res) => {
    const showId = await screenShow(req.params.token), mine = `pin|${req.ip}|${showId}`, pin = String(req.body?.pin || ''); throttle(mine); throttle('pin|' + showId, 25); // guesses from everywhere count together too
    need((await db.q('select 1 from members where show_id=$1 and pin is not null limit 1', [showId])).length, 403, 'Nobody has a number password yet. An owner sets them from Team, Manage.');
    const hash = /^\d{4,8}$/.test(pin) && await hashPin(showId, pin), [m] = hash ? await db.q('select u.id, u.name from members m join users u on u.id=m.user_id where m.show_id=$1 and m.pin=$2 and not u.suspended', [showId, hash]) : [];
    need(m, 403, "That number isn't right."); attempts.delete(mine); const key = newToken(); signedIn.set(key, { showId, uid: m.id, pin: hash, at: Date.now(), stay: req.body.phone === true ? PHONE : AWAY }); res.json({ key, name: m.name });
  });
  api.post('/public-details/:token/lock', (req, res) => { signedIn.delete(String(req.body?.key || '')); res.json({ ok: true }); });
  api.post('/public-details/:token/panel', async (req, res) => {
    const showId = await onScreen(req, req.body?.key), { patch } = req.body;
    if (patch !== undefined) {
      need(patch && typeof patch === 'object' && !Array.isArray(patch) && Object.keys(patch).length && Object.keys(patch).every(screenKey) && JSON.stringify(patch).length < 20_000, 400, "That can't be changed from here.");
      await db.tx(async (q) => {
        await q('select 1 from shows where id=$1 for update', [showId]); const [{ rev }] = await q('update shows set rev=rev+1 where id=$1 returning rev', [showId]);
        await q("insert into records (show_id,id,type,data,deleted,rev) values ($1,$1,'show',$2::text::jsonb,false,$3) on conflict (show_id,id) do update set data = records.data || excluded.data, rev = excluded.rev", [showId, JSON.stringify(patch), rev]); await dropSounds(q, showId, patch);
      });
      staleDetails(showId);
    }
    const [show] = await db.q("select data from records where show_id=$1 and id=$1 and type='show'", [showId]), [run] = await db.q("select data->'startedAt' as began from records where show_id=$1 and type='run' and not deleted order by coalesce((data->>'startedAt')::numeric, 0) desc limit 1", [showId]);
    res.json({ show: Object.fromEntries(Object.entries(show?.data || {}).filter(([k]) => screenKey(k))), run: run ? { startedAt: run.began } : null, screens: screensOf(showId), name: req.onScreen });
  });
  api.post('/public-details/:token/ring', async (req, res) => { const showId = await onScreen(req, req.body?.key); throttle('ring|' + showId, 300); res.json(ring(showId, req.body?.sound)); });
  api.put('/public-details/:token/sound/:sid', wav, async (req, res) => putSound(req, res, await onScreen(req, req.query.key)));
  api.get('/public-details/:token/sound/:sid', async (req, res) => getSound(req, res, await screenShow(req.params.token)));
  const shared = async (token) => {
    const [s] = await db.q('select id, title from shows where share_token=$1', [token]);
    need(s, 404, 'This link was turned off or replaced. Ask your stage manager for the new one.');
    return s;
  };
  api.get('/public/:token', async (req, res) => {
    const s = await shared(req.params.token);
    const d = await loadDrive(db.q, req, s.id);
    res.json({ title: s.title, open: [...d.open], items: d.items.filter((x) => d.shared(x) && !d.hidden(x)).map(({ id, type, name, parent, size, mime, note, star, addedAt }) => ({ id, type, name, parent, size, mime, note, star, addedAt, locked: d.locks.has(id) })) });
  });
  api.post('/public/:token/:item/unlock', async (req, res) => unlockItem(req, res, (await shared(req.params.token)).id, true));
  api.get('/public/:token/:item', async (req, res) => openItem(req, res, (await shared(req.params.token)).id, true));
  api.use((req, res) => res.status(404).json({ error: 'Not found.' }));
  app.use('/api', api);

  /* ----- static ----- */
  const sw = buildServiceWorker();
  app.get('/sw.js', (req, res) => res.set('Cache-Control', 'no-cache').type('js').send(sw));
  app.get('/healthz', (req, res) => res.send('ok'));
  app.use('/vendor', (req, res, next) => {
    const f = VENDOR['/vendor' + req.path];
    if (!f) return next();
    res.sendFile(f, { root: NM, maxAge: '1h' });
  });
  app.use(express.static(PUBLIC, { setHeaders: (res) => res.set('Cache-Control', 'no-cache') }));

  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error(err);
    const msg = err instanceof Fail ? err.message : err.code === '53100' || /size limit/i.test(err.message) ? 'The database is out of space. Delete some files or upgrade its plan.' : status === 413 ? 'That file is too large (40 MB maximum).' : status >= 500 ? 'Something went wrong on the server.' : 'Bad request.';
    res.status(status).json({ error: msg, ...(err instanceof Fail ? err.more : {}) });
  });
  app.locals.reminders = remind;
  return app;
}
