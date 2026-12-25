// Two-step sign-in: after the password, a code by email or text, a security key, or a recovery code.
import { randomInt, randomBytes } from 'node:crypto';
import { generateRegistrationOptions, verifyRegistrationResponse, generateAuthenticationOptions, verifyAuthenticationResponse } from '@simplewebauthn/server';
import { hashToken, newToken, newId, checkPassword } from './auth.js';

export function twoStep({ db, api, auth, need, throttle, forget, startSession, welcome, senders }) {
  const site = (req) => ({ rpID: req.hostname, origin: `${req.protocol}://${req.host}` });
  const factorsOf = (uid) => db.q('select * from factors where user_id=$1 order by created_at', [uid]);
  const hideMail = (m) => m.replace(/^(.)(.*)@/, (_, a, b) => `${a}${b ? '•••' : ''}@`), hidePhone = (p) => '••• ' + p.slice(-4);
  const code6 = () => String(randomInt(1e6)).padStart(6, '0');
  const tidy = (c) => String(c || '').replace(/\s/g, '').slice(0, 40);

  /** Send a code, or make the question a security key answers. Returns what to remember about it. */
  async function ask(req, kind, { uid, email, phone, token }) {
    need(kind === 'email' || kind === 'sms', 400, 'Unknown method.');
    need(senders[kind], 400, kind === 'email' ? "Email codes aren't set up on this site." : "Text codes aren't set up on this site.");
    throttle('codes|' + uid); // texts cost money
    const code = kind === 'email' ? code6() : null;
    need(await (kind === 'email' ? senders.email.send(email, code) : senders.sms.send(phone)), 502, kind === 'email' ? "The email couldn't be sent. Try again shortly." : "The text couldn't be sent. Check the number and try again.");
    return code && hashToken(token + code);
  }
  const rightCode = async (s, token, code, phone) => /^\d{4,10}$/.test(code) && (s.kind === 'email' ? s.code_hash === hashToken(token + code) : s.kind === 'sms' && senders.sms ? senders.sms.check(phone, code) : false);
  /** Finds a step in progress and counts this try, so a code can't be guessed at. */
  async function takeTry(token, purpose, uid) {
    const [s] = await db.q('update login_steps set tries=tries+1 where token_hash=$1 and purpose=$2 and expires_at>now() and tries<6 and ($3::text is null or user_id=$3) returning *', [hashToken(token), purpose, uid || null]);
    need(s, 401, 'That took too long or had too many tries. Start again.');
    return s;
  }
  const finish = async (token) => need((await db.q('delete from login_steps where token_hash=$1 returning 1 x', [hashToken(token)])).length, 401, 'That was already used. Start again.');
  async function makeStep(uid, purpose) {
    const token = newToken(); await db.q('delete from login_steps where expires_at < now()');
    await db.q("insert into login_steps (token_hash, user_id, purpose, expires_at) values ($1,$2,$3, now() + interval '15 minutes')", [hashToken(token), uid, purpose]);
    return token;
  }

  /** Called once the password, or a reset link, has been accepted. */
  async function finishLogin(req, res, u) {
    const f = await factorsOf(u.id);
    if (!f.length) { await startSession(req, res, u.id); return res.json(welcome(u)); }
    const has = (k) => f.find((x) => x.kind === k), methods = [has('key') && { kind: 'key' }, has('email') && senders.email && { kind: 'email', to: hideMail(u.email) }, has('sms') && senders.sms && { kind: 'sms', to: hidePhone(has('sms').data.phone) }].filter(Boolean);
    res.json({ twoStep: { token: await makeStep(u.id, 'login'), methods } });
  }
  api.post('/login/send', async (req, res) => {
    const { token, kind } = req.body || {};
    const [s] = await db.q("select l.*, u.email from login_steps l join users u on u.id=l.user_id where l.token_hash=$1 and l.purpose='login' and l.expires_at>now()", [hashToken(token)]);
    need(s, 401, 'That took too long. Sign in again.');
    const mine = (await factorsOf(s.user_id)).filter((f) => f.kind === kind); need(mine.length, 400, 'Unknown method.');
    if (kind === 'key') {
      const options = await generateAuthenticationOptions({ rpID: site(req).rpID, allowCredentials: mine.map((f) => ({ id: f.data.id, transports: f.data.transports })), userVerification: 'discouraged' });
      await db.q("update login_steps set kind='key', challenge=$2 where token_hash=$1", [s.token_hash, options.challenge]);
      return res.json({ options });
    }
    need(!s.sent_at || Date.now() - new Date(s.sent_at) > 20000, 429, 'A code was just sent. Wait a moment before asking for another.');
    const hash = await ask(req, kind, { uid: s.user_id, email: s.email, phone: mine[0].data.phone, token });
    await db.q("update login_steps set kind=$2, code_hash=$3, sent_at=now(), expires_at=now() + interval '10 minutes' where token_hash=$1", [s.token_hash, kind, hash]);
    res.json({ ok: true });
  });
  api.post('/login/step', async (req, res) => {
    const { token, kind, response } = req.body || {}, code = tidy(req.body?.code), s = await takeTry(token, 'login'), slot = 'step|' + s.user_id;
    throttle(slot);
    let ok = false;
    if (kind === 'recovery') ok = (await db.q('delete from recovery_codes where user_id=$1 and code_hash=$2 returning 1 x', [s.user_id, hashToken(code.toLowerCase().replace(/-/g, ''))])).length > 0;
    else if (kind === s.kind) {
      const mine = (await factorsOf(s.user_id)).filter((f) => f.kind === kind);
      if (kind === 'key') {
        const f = mine.find((x) => x.data.id === response?.id);
        if (f && s.challenge) try {
          const { rpID, origin } = site(req), v = await verifyAuthenticationResponse({ response, expectedChallenge: s.challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: false,
            credential: { id: f.data.id, publicKey: new Uint8Array(Buffer.from(f.data.key, 'base64url')), counter: f.data.counter, transports: f.data.transports } });
          ok = v.verified; if (ok) await db.q('update factors set data = data || $2::text::jsonb where id=$1', [f.id, JSON.stringify({ counter: v.authenticationInfo.newCounter })]);
        } catch (e) { console.error('Security key refused:', e.message); }
      } else if (mine.length) ok = await rightCode(s, token, code, mine[0].data.phone);
    }
    need(ok, 401, kind === 'key' ? "That key didn't work. Use one you added to this account." : "That code isn't right.");
    await finish(token); forget(slot); await startSession(req, res, s.user_id);
    res.json(welcome((await db.q('select * from users where id=$1', [s.user_id]))[0]));
  });

  /* ----- changing it. A session left open isn't enough: the password must have been typed in the last 10 minutes. ----- */
  const fresh = async (req, res, next) => {
    need((await db.q("select 1 from sessions where token_hash=$1 and confirmed_at > now() - interval '10 minutes'", [req.tokenHash])).length, 403, 'Type your password first.', { code: 'confirm' });
    next();
  };
  api.post('/me/confirm', auth, async (req, res) => {
    throttle('pw|' + req.user.id);
    const [u] = await db.q('select password from users where id=$1', [req.user.id]);
    need(await checkPassword(String(req.body?.password || '').slice(0, 200), u.password), 400, "That password isn't right.");
    forget('pw|' + req.user.id); await db.q('update sessions set confirmed_at=now() where token_hash=$1', [req.tokenHash]); res.json({ ok: true });
  });
  async function newCodes(uid) {
    const codes = Array.from({ length: 8 }, () => randomBytes(5).toString('hex'));
    await db.tx(async (q) => { await q('delete from recovery_codes where user_id=$1', [uid]); for (const c of codes) await q('insert into recovery_codes values ($1,$2)', [uid, hashToken(c)]); });
    return codes.map((c) => c.slice(0, 5) + '-' + c.slice(5));
  }
  api.get('/me/two-step', auth, async (req, res) => {
    const [{ n }] = await db.q('select count(*)::int n from recovery_codes where user_id=$1', [req.user.id]);
    res.json({ factors: (await factorsOf(req.user.id)).map((f) => ({ id: f.id, kind: f.kind, label: f.kind === 'email' ? req.user.email : f.kind === 'sms' ? f.data.phone : f.label, added: f.created_at })), codes: n, can: { key: true, email: !!senders.email, sms: !!senders.sms } });
  });
  api.post('/me/two-step/start', auth, fresh, async (req, res) => {
    const { kind } = req.body || {}, uid = req.user.id, have = await factorsOf(uid), token = await makeStep(uid, 'add');
    if (kind === 'key') {
      const keys = have.filter((f) => f.kind === 'key'); need(keys.length < 10, 400, 'You have 10 keys. Remove one first.');
      const options = await generateRegistrationOptions({ rpName: 'SM Write', rpID: site(req).rpID, userName: req.user.email, userDisplayName: req.user.name, userID: new TextEncoder().encode(uid), attestationType: 'none',
        excludeCredentials: keys.map((f) => ({ id: f.data.id, transports: f.data.transports })), authenticatorSelection: { residentKey: 'discouraged', userVerification: 'discouraged' } });
      await db.q("update login_steps set kind='key', challenge=$2 where token_hash=$1", [hashToken(token), options.challenge]);
      return res.json({ token, options });
    }
    let phone = null;
    if (kind === 'sms') { const raw = String(req.body.phone || ''), d = raw.replace(/\D/g, ''); phone = raw.trim().startsWith('+') ? '+' + d : d.length === 10 ? '+1' + d : d.length === 11 && d[0] === '1' ? '+' + d : ''; need(/^\+[1-9]\d{7,14}$/.test(phone), 400, 'Enter the whole number. Outside the US and Canada, start with + and the country code.'); }
    const hash = await ask(req, kind, { uid, email: req.user.email, phone, token });
    await db.q("update login_steps set kind=$2, code_hash=$3, target=$4, sent_at=now(), expires_at=now() + interval '10 minutes' where token_hash=$1", [hashToken(token), kind, hash, phone || req.user.email]);
    res.json({ token, to: phone || req.user.email });
  });
  api.post('/me/two-step/finish', auth, fresh, async (req, res) => {
    const { token, response } = req.body || {}, uid = req.user.id, s = await takeTry(token, 'add', uid); let data = {};
    if (s.kind === 'key') {
      let v; const { rpID, origin } = site(req);
      try { v = await verifyRegistrationResponse({ response, expectedChallenge: s.challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: false }); } catch (e) { console.error('Security key not added:', e.message); }
      need(v?.verified, 400, "That key couldn't be added. Try again."); const c = v.registrationInfo.credential;
      data = { id: c.id, key: Buffer.from(c.publicKey).toString('base64url'), counter: c.counter, transports: c.transports || [] };
    } else {
      need(await rightCode(s, token, tidy(req.body.code), s.target), 400, "That code isn't right.");
      need(s.kind !== 'email' || s.target === req.user.email, 400, 'Your email changed. Start again.');
      if (s.kind === 'sms') data = { phone: s.target };
    }
    await finish(token); const label = String(req.body.label || '').trim().slice(0, 60) || 'Security key';
    await db.tx(async (q) => {
      if (s.kind !== 'key') await q('delete from factors where user_id=$1 and kind=$2', [uid, s.kind]);
      await q('insert into factors (id,user_id,kind,label,data) values ($1,$2,$3,$4,$5::text::jsonb)', [newId(), uid, s.kind, label, JSON.stringify(data)]);
    });
    const first = !(await db.q('select 1 from recovery_codes where user_id=$1 limit 1', [uid])).length;
    res.json({ codes: first ? await newCodes(uid) : null });
  });
  api.post('/me/two-step/codes', auth, fresh, async (req, res) => { need((await factorsOf(req.user.id)).length, 400, 'Turn on two-step sign-in first.'); res.json({ codes: await newCodes(req.user.id) }); });
  api.delete('/me/two-step/:fid', auth, fresh, async (req, res) => {
    await db.q('delete from factors where id=$1 and user_id=$2', [req.params.fid, req.user.id]);
    if (!(await factorsOf(req.user.id)).length) await clear(req.user.id);
    res.json({ ok: true });
  });
  async function clear(uid) { await db.q('delete from factors where user_id=$1', [uid]); await db.q('delete from recovery_codes where user_id=$1', [uid]); }
  return { finishLogin, clear };
}
