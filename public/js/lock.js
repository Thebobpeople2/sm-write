// The lock on the greenroom screen. A number password opens it, says who is signed in, and gives them the Control Panel there.
import { html, useState, useEffect, useRef, Modal, toast } from './ui.js';
import { api } from './store.js';
import { Panel } from './panel.js';
import { audible, unlock } from './chimes.js';

const IDLE = 3 * 60e3; // it locks itself when left alone this long
const Icon = ({ open }) => html`<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2" /><path d=${open ? 'M8 11V7a4 4 0 0 1 7.6-1.7' : 'M8 11V7a4 4 0 0 1 8 0v4'} /></svg>`;
const Muted = () => html`<svg class="muted" viewBox="0 0 24 24" role="img" aria-label="Sound is off"><path d="M4 10v4h3l5 4V6L7 10zM16 9.5l5 5M21 9.5l-5 5" /></svg>`;

export function ScreenLock({ token, quiet, setQuiet }) {
  const P = '/public-details/' + encodeURIComponent(token), [me, setMe] = useState(null), [open, setOpen] = useState(''), [state, setState] = useState(null), last = useRef(0), key = useRef(null);
  const lock = (tell = true) => { if (key.current && tell) api('POST', P + '/lock', { key: key.current }).catch(() => {}); key.current = null; setMe(null); setState(null); setOpen(''); };
  const call = async (path, body) => { try { return await api('POST', P + path, { key: key.current, ...body }); } catch (e) { if (e.status === 401) { lock(false); toast('The screen has locked. Enter your number password again.'); } throw e; } };
  const load = async (patch) => { const mine = key.current, r = await call('/panel', patch ? { patch } : {}); if (key.current === mine) setState(r); };
  useEffect(() => {
    if (!me) return; last.current = Date.now(); const stir = () => { last.current = Date.now(); if (!quiet && !audible()) unlock(); }, t = setInterval(() => Date.now() - last.current > IDLE && lock(), 1000);
    addEventListener('pointerdown', stir); addEventListener('keydown', stir); return () => { clearInterval(t); removeEventListener('pointerdown', stir); removeEventListener('keydown', stir); };
  }, [me, quiet]);
  useEffect(() => { if (open !== 'panel') return; load().catch(() => {}); const t = setInterval(() => load().catch(() => {}), 4000); return () => clearInterval(t); }, [open]);
  const entered = (r) => { key.current = r.key; setMe(r.name); if (!quiet) unlock(); setOpen('panel'); };
  const door = state && { show: state.show, run: state.run, screens: state.screens, save: (patch) => { setState((s) => s && { ...s, show: { ...s.show, ...patch } }); return load(patch).catch((e) => e.status !== 401 && toast(e.message)); }, ring: (sound) => call('/ring', { sound }),
    putSound: (id, blob) => api('PUT', `${P}/sound/${id}?key=${encodeURIComponent(key.current)}`, blob, { type: 'audio/wav' }), getSound: (id) => api('GET', `${P}/sound/${id}`, null, { raw: true }) };
  const full = !!document.fullscreenElement;
  return html`<div class="lock"><button aria-label=${me ? 'Open the Control Panel' : 'Unlock'} onClick=${() => setOpen(me ? 'panel' : 'pin')}><${Icon} open=${!!me} />${me && html`<b>${me}</b>`}</button>${(quiet || !audible()) && html`<${Muted} />`}</div>
    ${open === 'pin' && html`<${Pad} P=${P} onIn=${entered} onClose=${() => setOpen((o) => (o === 'pin' ? '' : o))} />`}
    ${open === 'panel' && door && html`<${Panel} door=${door} onClose=${() => setOpen('')} top=${html`<div class="signed"><span>Signed in as <b>${me}</b></span><button aria-pressed=${!quiet} onClick=${() => { setQuiet(!quiet); if (quiet) unlock(); }}>${quiet ? 'Turn on sound' : 'Turn off sound'}</button>${document.fullscreenEnabled && html`<button onClick=${() => (full ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {})}>${full ? 'Leave full screen' : 'Full screen'}</button>`}<button class="primary" onClick=${() => lock()}>Lock</button></div>`} />`}`;
}

function Pad({ P, onIn, onClose }) {
  const [pin, setPin] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false), now = useRef();
  const add = (n) => { setErr(''); setPin((p) => (p + n).slice(0, 8)); }, back = () => setPin((p) => p.slice(0, -1));
  const enter = async () => { if (busy || pin.length < 4) return; setBusy(true); try { onIn(await api('POST', P + '/unlock', { pin })); } catch (e) { setErr(e.message); setPin(''); setBusy(false); } };
  now.current = { add, back, enter };
  useEffect(() => { const k = (e) => { if (/^\d$/.test(e.key)) now.current.add(e.key); else if (e.key === 'Backspace') now.current.back(); else if (e.key === 'Enter') { e.preventDefault(); now.current.enter(); } }; addEventListener('keydown', k); const t = setTimeout(onClose, 60e3); return () => { removeEventListener('keydown', k); clearTimeout(t); }; }, []);
  return html`<${Modal} title="Number password" onClose=${onClose}><div class="pad"><p class="dots" role="status" aria-label=${`${pin.length} numbers entered`}>${pin ? '●'.repeat(pin.length) : html`<small>Enter yours to open the Control Panel</small>`}</p>${err && html`<p class="error" role="alert">${err}</p>`}
    <div class="keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => html`<button type="button" onClick=${() => add(String(n))}>${n}</button>`)}<button type="button" aria-label="Delete the last number" onClick=${back}>⌫</button><button type="button" onClick=${() => add('0')}>0</button><button type="button" class="primary" disabled=${busy || pin.length < 4} onClick=${enter}>Enter</button></div></div><//>`;
}
