// The number password: the lock on the greenroom screen, and the Control Panel's own page for a phone. It says who is signed in, and gives them the Control Panel with no account.
import { html, useState, useEffect, useRef, Modal, toast } from './ui.js';
import { api } from './store.js';
import { Panel, Controls } from './panel.js';
import { audible, unlock } from './chimes.js';

const IDLE = 3 * 60e3; // the screen locks itself when left alone this long
const Icon = ({ open }) => html`<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2" /><path d=${open ? 'M8 11V7a4 4 0 0 1 7.6-1.7' : 'M8 11V7a4 4 0 0 1 8 0v4'} /></svg>`;
const Muted = () => html`<svg class="muted" viewBox="0 0 24 24" role="img" aria-label="Sound is off"><path d="M4 10v4h3l5 4V6L7 10zM16 9.5l5 5M21 9.5l-5 5" /></svg>`;

/** Someone signed in with their number. `saved` is a key kept from before; `watching` is whether the panel is in view and should stay up to date. */
function useSignIn(token, { saved = null, watching, onOut }) {
  const P = '/public-details/' + encodeURIComponent(token), [me, setMe] = useState(null), [state, setState] = useState(null), [gone, setGone] = useState(''), [lost, setLost] = useState(false), key = useRef(saved), turn = useRef(0);
  const out = (tell = true) => { if (key.current && tell) api('POST', P + '/lock', { key: key.current }).catch(() => {}); key.current = null; setMe(null); setState(null); onOut?.(); };
  const call = async (path, body) => { try { const r = await api('POST', P + path, { key: key.current, ...body }); setLost(false); return r; } catch (e) { if (e.status === 401 && key.current) { out(false); if (me) toast('Locked. Enter your number again.'); } if (e.status === 404) setGone(e.message); if (e.status === 0) setLost(true); throw e; } };
  // An answer from before a later change is out of date, so it is not shown.
  const load = async (patch) => { const mine = key.current, n = patch ? ++turn.current : turn.current, r = await call('/panel', patch ? { patch } : {}); if (key.current !== mine) return; setMe(r.name); if (n === turn.current) setState(r); };
  useEffect(() => { if (!watching || !key.current) return; const go = () => document.visibilityState === 'visible' && key.current && load().catch(() => {}); go(); const t = setInterval(go, 4000); document.addEventListener('visibilitychange', go); return () => { clearInterval(t); document.removeEventListener('visibilitychange', go); }; }, [watching]);
  const door = state && { show: state.show, run: state.run, screens: state.screens, ring: (sound) => call('/ring', { sound }),
    save: (patch) => { setState((s) => s && { ...s, show: { ...s.show, ...patch } }); return load(patch).catch((e) => { if (e.status !== 401) toast(e.status === 0 ? 'Not saved. This needs a connection.' : e.message); load().catch(() => {}); }); },
    putSound: (id, blob) => api('PUT', `${P}/sound/${id}?key=${encodeURIComponent(key.current)}`, blob, { type: 'audio/wav' }), getSound: (id) => api('GET', `${P}/sound/${id}`, null, { raw: true }) };
  return { P, me, door, gone, lost, out, enter: (r) => { key.current = r.key; setMe(r.name); setGone(''); } };
}

export function ScreenLock({ token, mute }) {
  const [open, setOpen] = useState(''), last = useRef(0), who = useSignIn(token, { watching: open === 'panel', onOut: () => setOpen('') }), { me, door } = who, full = !!document.fullscreenElement;
  useEffect(() => {
    if (!me) return; last.current = Date.now(); const stir = () => { last.current = Date.now(); if (!audible()) unlock(); }, t = setInterval(() => Date.now() - last.current > IDLE && who.out(), 1000);
    addEventListener('pointerdown', stir); addEventListener('keydown', stir); return () => { clearInterval(t); removeEventListener('pointerdown', stir); removeEventListener('keydown', stir); };
  }, [me]);
  return html`<div class="lock"><button aria-label=${me ? 'Open the Control Panel' : 'Unlock'} onClick=${() => setOpen(me ? 'panel' : 'pin')}><${Icon} open=${!!me} />${me && html`<b>${me}</b>`}</button>${(mute || !audible()) && html`<${Muted} />`}</div>
    ${open === 'pin' && html`<${Modal} label="Unlock" onClose=${() => setOpen((o) => (o === 'pin' ? '' : o))}><${Pad} P=${who.P} onIn=${(r) => { who.enter(r); unlock(); setOpen('panel'); }} onIdle=${() => setOpen((o) => (o === 'pin' ? '' : o))} /><//>`}
    ${open === 'panel' && door && html`<${Panel} door=${door} onClose=${() => setOpen('')} top=${html`<div class="signed"><span>Signed in as <b>${me}</b></span>${document.fullscreenEnabled && html`<button onClick=${() => (full ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {})}>${full ? 'Leave full screen' : 'Full screen'}</button>`}<button class="primary" onClick=${() => who.out()}>Lock</button></div>`} />`}`;
}

/** The Control Panel as a page of its own, for a phone. It stays signed in there for 12 hours after it was last used. */
export function PhonePanel({ token }) {
  const slot = 'pc-control-' + token, read = () => { try { return localStorage.getItem(slot); } catch { return null; } }, keep = (v) => { try { v ? localStorage.setItem(slot, v) : localStorage.removeItem(slot); } catch { /* only for now */ } };
  const [on, setOn] = useState(() => !!read()), first = useRef(read()), who = useSignIn(token, { saved: first.current, watching: on, onOut: () => { keep(null); setOn(false); } });
  // Without the site's own manifest, adding this page to a home screen opens this page.
  useEffect(() => { document.title = 'Control Panel'; const m = document.querySelector('link[rel=manifest]'), at = m?.parentNode; m?.remove(); return () => m && at.append(m); }, []);
  if (who.gone) return html`<main class="door"><div><h1>This link is off</h1><p>${who.gone}</p></div></main>`;
  return html`<main class="remote">${!on ? html`<div class="remote-pin"><${Pad} P=${who.P} phone onIn=${(r) => { who.enter(r); keep(r.key); setOn(true); }} /></div>`
    : html`<header><div><h1>Control Panel</h1>${who.me && html`<small>${who.me}</small>`}</div><button onClick=${() => who.out()}>Lock</button></header>
      ${who.lost && html`<p class="error" role="status">Not connected. Trying again.</p>`}${who.door ? html`<${Controls} door=${who.door} />` : !who.lost && html`<p class="hint">Loading…</p>`}`}</main>`;
}

function Pad({ P, phone, onIn, onIdle }) {
  const [pin, setPin] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false), now = useRef();
  const add = (n) => { setErr(''); setPin((p) => (p + n).slice(0, 8)); }, back = () => setPin((p) => p.slice(0, -1));
  const enter = async () => { if (busy || pin.length < 4) return; setBusy(true); try { onIn(await api('POST', P + '/unlock', { pin, phone })); } catch (e) { setErr(e.message); setPin(''); setBusy(false); } };
  now.current = { add, back, enter };
  useEffect(() => { const k = (e) => { if (/^\d$/.test(e.key)) now.current.add(e.key); else if (e.key === 'Backspace') now.current.back(); else if (e.key === 'Enter') { e.preventDefault(); now.current.enter(); } }; addEventListener('keydown', k); const t = onIdle && setTimeout(onIdle, 60e3); return () => { removeEventListener('keydown', k); clearTimeout(t); }; }, []);
  return html`<div class="pad"><p class="dots" role="status" aria-label=${`${pin.length} numbers entered`}>${'●'.repeat(pin.length)}</p>${err && html`<p class="error" role="alert">${err}</p>`}
    <div class="keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => html`<button type="button" onClick=${() => add(String(n))}>${n}</button>`)}<button type="button" aria-label="Delete the last number" onClick=${back}>⌫</button><button type="button" onClick=${() => add('0')}>0</button><button type="button" class="primary" disabled=${busy || pin.length < 4} onClick=${enter}>Enter</button></div></div>`;
}
