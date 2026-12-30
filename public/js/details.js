// The show details screen: a link for the greenroom, with no account. The time, and while a show is being called, who is calling, how long it has run, the act and scene, and when the next one is likely. On a break of a set length, it counts down to places.
import { html, useState, useRef, useEffect } from './ui.js';
import { api } from './store.js';
import { clock, mmss } from './logic.js';

/** "in about 6 min". Rounded, as it is a guess from earlier runs. */
export function roughly(ms) {
  if (ms <= 0) return 'any moment'; if (ms < 60e3) return 'in under a minute';
  const m = Math.round(ms / 60e3); return m < 60 ? `in about ${m} min` : `in about ${Math.floor(m / 60)} hr${m % 60 ? ` ${m % 60} min` : ''}`;
}
const Clock = ({ now }) => { const t = new Date(now).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), m = /^(.*\d)\s*(\D+)$/.exec(t); return html`<b class="big">${m ? html`${m[1]}<small>${m[2]}</small>` : t}</b>`; };

export function PublicDetails({ token }) {
  const [d, setD] = useState(null), [gone, setGone] = useState(''), [, tick] = useState(0), [near, setNear] = useState(false), seen = useRef(0), off = useRef(0), idle = useRef();
  useEffect(() => {
    let live = true, t;
    const load = async () => {
      let wait = 5000;
      try { const r = await api('GET', '/public-details/' + encodeURIComponent(token)); if (!live) return; seen.current = Date.now(); off.current = r.now - Date.now(); setD(r); setGone(''); document.title = `${r.title} show details`; if (r.on) wait = 2000; }
      catch (e) { if (!live) return; if (e.status === 404) { setGone(e.message); setD(null); wait = 60e3; } }
      if (live) t = setTimeout(load, wait);
    };
    load(); const s = setInterval(() => tick((n) => n + 1), 500); return () => { live = false; clearTimeout(t); clearInterval(s); };
  }, [token]);
  // The screen stays on for as long as this is open.
  useEffect(() => {
    let lock, live = true; const get = () => { if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').then((l) => (live ? (lock = l) : l.release())).catch(() => {}); };
    get(); document.addEventListener('visibilitychange', get); return () => { live = false; lock?.release(); document.removeEventListener('visibilitychange', get); };
  }, []);
  const stir = () => { setNear(true); clearTimeout(idle.current); idle.current = setTimeout(() => setNear(false), 3000); };
  if (gone) return html`<main class="door"><div><h1>This screen is off</h1><p>${gone}</p></div></main>`;
  const now = Date.now(), at = now + off.current, on = d?.on, lost = seen.current && now - seen.current > 20e3;
  const went = on?.from ? Math.max(0, (on.held || at) - on.from) : null, left = on?.usual == null || went == null ? null : on.usual - went;
  const back = on?.back ? on.back - at : null;
  return html`<main class=${'greenroom' + (on ? ' on' : '') + (near ? ' near' : '')} onPointerMove=${stir} onPointerDown=${stir}>
    ${on?.by && html`<header>Called by ${on.by}</header>`}
    ${!on ? html`<section class="only-time"><${Clock} now=${now} /><p>${new Date(now).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}</p></section>`
    : html`<section class="times"><div><span>Time</span><${Clock} now=${now} /></div><div><span>Run time</span><b class="big">${clock(at - on.startedAt)}</b></div></section>
      <section class="part">${on.state === 'break' ? html`<div class="now rest"><h1>${on.title}</h1>${back == null ? html`<p>${clock(went)} so far</p>` : html`<b class="big" role="timer">${mmss(Math.max(0, Math.ceil(back / 1000)))}</b><h2>${back > 0 ? 'Places at' : 'Places was at'} ${new Date(on.back - off.current).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</h2>`}</div>`
        : html`<div class="now"><h1>${on.title}</h1>${on.name && html`<h2>${on.name}</h2>`}${went != null && html`<p>${clock(went)} so far</p>`}</div>`}
      <div class="up-next"><span>${on.next ? 'Next' : 'Then'}</span><h2>${on.next ? on.next.title : 'End of the show'}</h2>${on.next?.name && html`<h3>${on.next.name}</h3>`}${on.state !== 'break' && html`<p>${on.held ? 'On hold' : on.state === 'between' ? 'any moment' : left == null ? 'No estimate yet' : roughly(left)}</p>`}</div></section>`}
    ${lost && html`<p class="lost" role="status">Not connected. Last update ${new Date(seen.current).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.</p>`}
    ${near && document.fullscreenEnabled && !document.fullscreenElement && html`<button class="full" onClick=${() => document.documentElement.requestFullscreen().catch(() => {})}>Full screen</button>`}</main>`;
}
