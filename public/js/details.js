// The show details screen: a link for the greenroom, with no account. The time, and while a show is being called, who is calling, how long it has run, the act and scene, and when the next one is likely. On a break of a set length, it counts down to places. The Stage Manager can put text on it from the Control Panel.
import { html, useState, useRef, useEffect, useLayoutEffect } from './ui.js';
import { api } from './store.js';
import { clock, mmss, inkOn, uid } from './logic.js';
import { BoardLines } from './panel.js';
import { ScreenLock } from './lock.js';
import { audible, play, ready } from './chimes.js';

/** "in about 6 min". Rounded, as it is a guess from earlier runs. */
export function roughly(ms) {
  if (ms <= 0) return 'any moment'; if (ms < 60e3) return 'in under a minute';
  const m = Math.round(ms / 60e3); return m < 60 ? `in about ${m} min` : `in about ${Math.floor(m / 60)} hr${m % 60 ? ` ${m % 60} min` : ''}`;
}
const Clock = ({ now }) => { const t = new Date(now).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), m = /^(.*\d)\s*(\D+)$/.exec(t); return html`<b class="big">${m ? html`${m[1]}<small>${m[2]}</small>` : t}</b>`; };

const FADE = 800, FRESH = 20e3; // a start or end older than this is not announced, such as when the page is opened later
/** Text from the Control Panel, as big as fits. */
function Notice({ board, at }) {
  const box = useRef();
  useLayoutEffect(() => { const el = box.current, fit = () => { let k = 1; do { el.style.setProperty('--k', k); k *= 0.93; } while (k > 0.2 && (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)); }; fit(); document.fonts?.ready.then(fit); const o = new ResizeObserver(fit); o.observe(el); return () => o.disconnect(); }, [board.id]);
  return html`<section class="notice" ref=${box} role="status"><${BoardLines} lines=${board.lines}  />${board.timer && html`<b class="count" role="timer">${mmss(Math.max(0, Math.ceil((board.timer - at) / 1000)))}</b>`}</section>`;
}
export function PublicDetails({ token }) {
  const [d, setD] = useState(null), [gone, setGone] = useState(''), [, tick] = useState(0), seen = useRef(0), off = useRef(0), was = useRef({ board: undefined }), [splash, setSplash] = useState(null), [quiet, setQuiet] = useState(() => { try { return localStorage.getItem('pc-screen-quiet') === '1'; } catch { return false; } }), mute = useRef(), me = useRef(uid()), look = useRef(); mute.current = quiet;
  const getSound = (id) => api('GET', `/public-details/${encodeURIComponent(token)}/sound/${id}`, null, { raw: true }), sound = (what, id = look.current?.sounds[what]) => { if (!mute.current) play(id, look.current?.volume, getSound); };
  useEffect(() => {
    let live = true, t;
    /** The show has just started or ended: the screen fades to a colour, and what is under it changes once it is covered. */
    const show = (r) => {
      look.current = r.look; for (const id of r.sounds) ready(id, getSound)?.catch(() => {});
      const w = was.current, fresh = (t) => t && r.now - t < FRESH, end = fresh(r.ended) && w.end !== r.ended, start = !end && !r.ended && fresh(r.began?.at) && w.start !== r.began.run;
      if (r.began) w.start = r.began.run; if (r.ended) w.end = r.ended;
      if (end || start) { sound(end ? 'end' : 'start'); w.until = Date.now() + FADE; setSplash({ key: Date.now(), text: end ? r.look.endText : r.look.startText, color: end ? r.look.end : r.look.start, secs: r.look.secs }); clearTimeout(w.off); w.off = setTimeout(() => live && setSplash(null), 2 * FADE + r.look.secs * 1000); }
      if (w.board !== undefined && r.board && r.board.id !== w.board) sound('text'); w.board = r.board?.id || null;
      if (r.ring && r.ring.id !== w.ring && w.seen) sound('', r.ring.sound); w.ring = r.ring?.id || w.ring;
      const rest = r.on?.state === 'break'; if (w.seen && rest && !w.rest) sound('rest'); w.rest = rest; w.seen = true;
      const wait = (w.until || 0) - Date.now(); if (wait > 0) setTimeout(() => live && setD(r), wait); else setD(r);
    };
    const load = async () => {
      let wait = 2000;
      try { const r = await api('GET', '/public-details/' + encodeURIComponent(token) + `?screen=${me.current}&loud=${!mute.current && audible() ? 1 : 0}`); if (!live) return; seen.current = Date.now(); off.current = r.now - Date.now(); show(r); setGone(''); document.title = `${r.title} show details`; }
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
  if (gone) return html`<main class="door"><div><h1>This screen is off</h1><p>${gone}</p></div></main>`;
  const now = Date.now(), at = now + off.current, on = d?.on, lost = seen.current && now - seen.current > 20e3;
  const went = on?.from ? Math.max(0, (on.held || at) - on.from) : null, left = on?.usual == null || went == null ? null : on.usual - went;
  const back = on?.back ? on.back - at : null;
  // A sound as each reminder comes up, unless intermission was only that long.
  const mark = back == null ? null : [0, 2, 5, 10, 15].find((m) => back <= m * 60e3) ?? 99, b = was.current;
  useEffect(() => { if (b.ends === on?.back && mark != null && mark < b.mark && mark < (on.mins || 99)) sound(mark ? 'm' + mark : 'places'); b.ends = on?.back; b.mark = mark; }, [mark, on?.back]);
  const board = d?.board && !(d.board.until && at >= d.board.until) ? d.board : null, over = on?.state === 'break' && !(d.board?.at > on.from), up = !!board?.timer && at >= board.timer, rest = on?.state === 'break' && (!board || over); // text from before intermission waits until it is over
  useEffect(() => { if (up && b.timing === board.id) sound('timer'); b.timing = board?.timer && !up ? board.id : null; }, [board?.id, up]);
  const hm = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), show = d?.look || {};
  const setSound = (q) => { setQuiet(q); mute.current = q; try { localStorage.setItem('pc-screen-quiet', q ? '1' : '0'); } catch { /* only for now */ } };
  return html`<main class=${'greenroom' + (rest ? ' resting' : board ? ' noted' : on ? ' on' : '')}>
    ${on?.by && show.by && !rest && html`<header>Called by ${on.by}</header>`}
    ${board && !rest ? html`<section class=${'strip' + (on ? '' : ' alone')}><div><span>Time</span><b>${hm(now)}</b></div>${on && html`${show.run && html`<div><span>Run time</span><b>${clock(at - on.startedAt)}</b></div>`}<div><span>${back != null ? `Places at ${hm(on.back - off.current)}` : 'Now'}</span><b>${on.title}${back != null ? ` ${mmss(Math.max(0, Math.ceil(back / 1000)))}` : ''}</b></div>`}</section><${Notice} key=${board.id} board=${board} at=${at} />`
    : !on ? html`<section class="only-time"><${Clock} now=${now} /><p>${new Date(now).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}</p></section>`
    : rest ? html`<section class="part"><div class="now rest"><h1>${on.title}</h1>${back == null ? html`<p>${clock(went)} so far</p>` : html`<b class="big" role="timer">${mmss(Math.max(0, Math.ceil(back / 1000)))}</b><h2>${back > 0 ? 'Places at' : 'Places was at'} ${hm(on.back - off.current)}</h2>`}</div></section>`
    : html`<section class="times"><div><span>Time</span><${Clock} now=${now} /></div>${show.run && html`<div><span>Run time</span><b class="big">${clock(at - on.startedAt)}</b></div>`}</section>
      <section class="part"><div class="now"><h1>${on.title}</h1>${on.name && html`<h2>${on.name}</h2>`}${went != null && html`<p>${clock(went)} so far</p>`}</div>
      ${show.next && html`<div class="up-next"><span>${on.next ? 'Next' : 'Then'}</span><h2>${on.next ? on.next.title : 'End of the show'}</h2>${on.next?.name && html`<h3>${on.next.name}</h3>`}<p>${on.held ? 'On hold' : on.state === 'between' ? 'any moment' : left == null ? 'No estimate yet' : roughly(left)}</p></div>`}</section>`}
    ${lost && html`<p class="lost" role="status">Not connected. Last update ${new Date(seen.current).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.</p>`}
    ${splash && html`<div class="splash" key=${splash.key} role="status" style=${{ background: splash.color, color: inkOn(splash.color), '--stay': splash.secs + 's' }}><b>${splash.text}</b></div>`}</main><${ScreenLock} token=${token} quiet=${quiet} setQuiet=${setSound} />`;
}
