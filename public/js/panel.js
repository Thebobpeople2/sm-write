// The Control Panel: what the greenroom screen says, plays and shows. It opens from the Call page, and on the screen itself for whoever has a number password.
import { html, useState, useEffect, useRef, useLayoutEffect, Modal, ask, toast } from './ui.js';
import { api } from './store.js';
import { AnyColor, ColorRow } from './look.js';
import { uid, boardNow, screenLook, cleanLines, mmss, SCREEN_SOUNDS, SCREEN_EVENTS } from './logic.js';
import { LinkBox } from './team.js';
import { play, unlock, toWav, LONGEST } from './chimes.js';

const HUES = [['White', '#ffffff'], ['Yellow', '#ffe14d'], ['Orange', '#ff9f43'], ['Red', '#ff6b61'], ['Green', '#5fdc8c'], ['Blue', '#6fc3ff'], ['Purple', '#c9a6ff']];
const blank = (h = 1) => ({ h, text: '', color: '#ffffff' }), USUAL = [['Half Hour', 30], ['15 Minutes', 15], ['5 Minutes', 5], ['Places'], ['House Is Open']];
const STAY = [[0, 'Until I take it off'], [1, 'For 1 minute'], [2, 'For 2 minutes'], [5, 'For 5 minutes'], [10, 'For 10 minutes'], [30, 'For 30 minutes']], COUNT = [0, 1, 2, 5, 10, 15, 20, 30, 45, 60];

/** The lines as they look on the screen. */
export const BoardLines = ({ lines }) => lines.map((l, i) => html`<p key=${i} class=${'h' + l.h} style=${{ color: l.color }}>${l.text}</p>`);
export const ownSounds = (show) => Object.entries(show || {}).filter(([k, v]) => k.startsWith('snd:') && v).map(([k, v]) => ({ id: k.slice(4), name: String(v.name || 'My sound'), at: v.at || 0 })).sort((a, b) => a.at - b.at);

/** From the Call page, for whoever may call the show. */
export function ControlPanel({ store, run }) {
  const [open, setOpen] = useState(false), [link, setLink] = useState(undefined), [screens, setScreens] = useState(null), S = `/shows/${store.id}`;
  useEffect(() => {
    if (!open) return; api('GET', S + '/share').then((r) => setLink(r.details)).catch(() => {});
    const look = () => api('GET', S + '/screens').then(setScreens).catch(() => setScreens(null)); look(); const t = setInterval(look, 6000); return () => clearInterval(t);
  }, [open]);
  const door = { show: store.show, run, link, screens, save: (patch, o = { undo: false }) => store.mutate([{ id: store.id, type: 'show', patch }], o), undo: true,
    ring: (sound) => api('POST', S + '/ring', { sound }), putSound: (id, blob) => api('PUT', `${S}/sounds/${id}`, blob, { type: 'audio/wav' }), getSound: (id) => api('GET', `${S}/sounds/${id}`, null, { raw: true }) };
  return store.canEdit && html`<button onClick=${() => setOpen(true)}>Control Panel</button>${open && html`<${Panel} door=${door} onClose=${() => setOpen(false)} />`}`;
}

/** `door` is how it reads and changes the show: `show, run, save, ring, putSound, getSound, screens`. `top` is a row of its own for the screen's version. */
export const Panel = ({ door, top, onClose }) => html`<${Modal} wide title="Control Panel" onClose=${onClose}><${Controls} door=${door} top=${top} /><//>`;
export function Controls({ door, top }) {
  const [tab, setTab] = useState('text'), { mute } = screenLook(door.show), says = screensSay(door.screens, mute);
  return html`<div class="panel-box">${top}
    <div class="sound-switch"><span>Screen sound${says && html`<small>${says}</small>`}</span><div class="seg" role="group" aria-label="Screen sound">${[['On', false], ['Off', true]].map(([l, m]) => html`<button aria-pressed=${mute === m} onClick=${() => door.save({ screen: { ...door.show.screen, mute: m } })}>${l}</button>`)}</div></div>
    <div class="seg parts" role="group" aria-label="Control Panel part">${[['text', 'Text'], ['sounds', 'Sounds'], ['look', 'Screen']].map(([k, l]) => html`<button aria-pressed=${tab === k} onClick=${() => setTab(k)}>${l}</button>`)}</div>
    <div class="panel-part" hidden=${tab !== 'text'}><${TextPart} door=${door} /></div>${tab === 'sounds' && html`<${SoundPart} door=${door} />`}${tab === 'look' && html`<${LookPart} door=${door} />`}</div>`;
}

/** One line, typed right where it will show. */
function Line({ line, i, focus, onFocus, onText, onEmpty }) {
  const ref = useRef();
  const fit = () => { const e = ref.current; if (!e?.offsetWidth) return; e.style.height = '0'; e.style.height = e.scrollHeight + 'px'; };
  useLayoutEffect(fit, [line.text, line.h]);
  useEffect(() => { let w = 0; const o = new ResizeObserver(() => { if (ref.current?.offsetWidth !== w) { w = ref.current?.offsetWidth; fit(); } }); o.observe(ref.current); return () => o.disconnect(); }, []); // it has no size until the box opens
  useLayoutEffect(() => { if (focus?.i === i) { ref.current.focus(); const at = focus.end ? line.text.length : 0; ref.current.setSelectionRange(at, at); } }, [focus]);
  return html`<textarea ref=${ref} rows="1" class=${'h' + line.h} style=${{ color: line.color }} aria-label=${`Line ${i + 1}`} placeholder=${i ? '' : 'Type here'} maxlength="400" value=${line.text} onFocus=${onFocus} onInput=${(e) => onText(e.target.value)} onKeyDown=${(e) => { if (e.key === 'Backspace' && !line.text) { e.preventDefault(); onEmpty(); } }}></textarea>`;
}

function TextPart({ door }) {
  const { show, run, save } = door, now = boardNow(show, run, Date.now()), [lines, setLines] = useState([blank()]), [cur, setCur] = useState(0), [focus, setFocus] = useState(null), [stay, setStay] = useState(0), [count, setCount] = useState(0), [editing, setEditing] = useState(null), [tidy, setTidy] = useState(false);
  const ready = cleanLines(lines), at = Math.min(cur, lines.length - 1), on = lines[at];
  const presets = Object.entries(show).filter(([k, v]) => k.startsWith('bp:') && v).map(([key, v]) => ({ key, order: v.order || 0, stay: v.stay || 0, count: v.count || 0, lines: cleanLines(v.lines) })).filter((p) => p.lines.length).sort((a, b) => a.order - b.order || (a.key < b.key ? -1 : 1));
  const label = (p) => p.lines.map((l) => l.text).join(' / ') + (p.count ? ` (${p.count} min)` : '');
  const put = (p) => { const t = Date.now(); save({ board: { id: uid(), at: t, lines: p.lines, ...(p.stay ? { until: t + p.stay * 60e3 } : {}), ...(p.count ? { timer: t + p.count * 60e3 } : {}) } }); toast('It is on the screen.'); };
  const load = (p, key = null) => { setLines(p.lines.map((l) => ({ ...l }))); setStay(p.stay || 0); setCount(p.count || 0); setEditing(key); setTidy(false); setCur(0); setFocus({ i: 0, end: true }); }, reset = () => { setLines([blank()]); setStay(0); setCount(0); setEditing(null); setCur(0); };
  const set = (patch) => { setLines(lines.map((l, j) => (j === at ? { ...l, ...patch } : l))); setFocus({ i: at, end: true }); };
  /** Enter, or pasting several lines, makes new lines. */
  const text = (i, v) => { const parts = v.split(/\r?\n/), l = lines[i], room = 8 - lines.length; if (parts.length === 1) return setLines(lines.map((x, j) => (j === i ? { ...x, text: v } : x))); const more = parts.slice(1, 1 + room).map((t) => ({ ...l, h: Math.min(3, l.h + (i ? 0 : 1)), text: t })); setLines([...lines.slice(0, i), { ...l, text: parts[0] }, ...more, ...lines.slice(i + 1)]); if (more.length) { setCur(i + more.length); setFocus({ i: i + more.length, end: more.length > 1 }); } };
  const empty = (i) => { if (lines.length < 2) return; setLines(lines.filter((_, j) => j !== i)); const to = Math.max(0, i - 1); setCur(to); setFocus({ i: to, end: true }); };
  const keep = () => { const was = presets.find((p) => p.key === editing); save({ [editing || 'bp:' + uid()]: { order: was ? was.order : Date.now(), lines: ready, stay, count } }); toast(editing ? 'Button changed.' : 'Button saved.'); reset(); };
  const drop = async (p) => { if (!door.undo && !await ask({ title: 'Delete this button?', body: label(p), action: 'Delete' })) return; save({ [p.key]: null }, {}); if (editing === p.key) reset(); toast(door.undo ? 'Button deleted. Undo brings it back.' : 'Button deleted.'); };
  return html`<section><div class="team-head"><h3>On the screen now</h3>${now && html`<button onClick=${() => load({ lines: now.lines })}>Change it</button><button class="danger-text" onClick=${() => save({ board: null })}>Take it off</button>`}</div>
      ${now ? html`<div class="board-look" aria-label="On the screen now"><${BoardLines} lines=${now.lines} />${now.timer && html`<b>${mmss(Math.max(0, Math.ceil((now.timer - Date.now()) / 1000)))}</b>`}</div>` : html`<p class="hint">None of your text. It shows the time, and the show details while you are calling.</p>`}
      ${door.link === null ? html`<p class="hint">The screen's link is off. An owner can turn it on from Team, under Viewer links, Show details.</p>` : door.link && html`<p class="hint"><a href=${'/#/details/' + door.link} target="_blank" rel="noopener">Open the screen</a></p>`}</section>
    <section><div class="team-head"><h3>Your buttons</h3>${presets.length > 0 && html`<button class="ghost" aria-pressed=${tidy} onClick=${() => setTidy(!tidy)}>${tidy ? 'Done' : 'Edit buttons'}</button>`}</div>
      ${presets.length ? tidy ? html`<ul class="preset-rows">${presets.map((p) => html`<li key=${p.key}><span>${label(p)}</span><button aria-label=${`Edit ${label(p)}`} onClick=${() => load(p, p.key)}>Edit</button><button class="danger-text" aria-label=${`Delete ${label(p)}`} onClick=${() => drop(p)}>Delete</button></li>`)}</ul>`
        : html`<div class="quick-msgs">${presets.map((p) => html`<button key=${p.key} onClick=${() => put(p)}>${label(p)}</button>`)}</div>`
      : html`<p class="hint">Save text as a button, and one press puts it on the screen. <button class="ghost link" onClick=${() => save(Object.fromEntries(USUAL.map(([t, n], i) => ['bp:' + uid(), { order: i + 1, count: n || 0, lines: [{ ...blank(), text: t }] }])))}>Add the usual ones</button></p>`}</section>
    <section><h3>${editing ? 'Change this button' : 'Write something'}</h3>
      <div class="line-tools"><div class="seg" role="group" aria-label="Size">${[1, 2, 3].map((h) => html`<button type="button" aria-pressed=${on.h === h} title=${['Biggest', 'Middle', 'Smallest'][h - 1]} onClick=${() => set({ h })}>H${h}</button>`)}</div>
        <div class="swatches small" role="group" aria-label="Text colour">${HUES.map(([n, c]) => html`<button type="button" aria-label=${n} title=${n} aria-pressed=${c === on.color} style=${{ background: c }} onClick=${() => set({ color: c })}></button>`)}<${AnyColor} label="Any text colour" value=${on.color} known=${HUES.some(([, c]) => c === on.color)} onPick=${(color) => setLines(lines.map((l, j) => (j === at ? { ...l, color } : l)))} /></div></div>
      <div class="board-look typing" onClick=${(e) => { if (e.target === e.currentTarget) setFocus({ i: lines.length - 1, end: true }); }}>${lines.map((l, i) => html`<${Line} key=${i} line=${l} i=${i} focus=${focus} onFocus=${() => setCur(i)} onText=${(v) => text(i, v)} onEmpty=${() => empty(i)} />`)}</div>
      <p class="hint">Press Enter for another line. Size and colour change the line you are on.</p>
      <div class="row pair"><label class="field"><span>Keep it up</span><select value=${stay} onChange=${(e) => setStay(Number(e.target.value))}>${STAY.map(([v, l]) => html`<option value=${v}>${l}</option>`)}</select></label><label class="field"><span>Count down under it</span><select value=${count} onChange=${(e) => setCount(Number(e.target.value))}>${COUNT.map((n) => html`<option value=${n}>${n ? `${n} min` : 'No countdown'}</option>`)}</select></label></div>
      <div class="row"><button class="primary" disabled=${!ready.length} onClick=${() => { put({ lines: ready, stay, count }); if (!editing) reset(); }}>Put on screen</button><button disabled=${!ready.length} onClick=${keep}>${editing ? 'Save changes' : 'Save as a button'}</button>${(editing || ready.length > 0) && html`<button class="ghost" onClick=${reset}>${editing ? 'Cancel' : 'Clear'}</button>`}</div>
      <p class="hint">It also goes when START is pressed.</p></section>`;
}

const BLOCKED = 'the browser there is blocking it. Unlock the screen once to allow it.';
const screensSay = (s, mute) => (!s ? '' : !s.on ? 'No screen is open right now.' : `${s.on === 1 ? '1 screen is' : `${s.on} screens are`} open. ${mute ? 'Sound is turned off.' : s.loud === s.on ? 'Sound is on.' : s.loud ? `Sound is on for ${s.loud}.` : `No sound yet: ${BLOCKED}`}`);
function SoundPart({ door }) {
  const { show, save } = door, look = screenLook(show), mine = ownSounds(show), all = [...SCREEN_SOUNDS, ...mine.map((s) => [s.id, s.name])], [said, setSaid] = useState(''), [vol, setVol] = useState(null);
  const screen = (patch) => save({ screen: { ...show.screen, ...patch } }), here = async (id) => { await unlock(); play(id, look.volume || 100, door.getSound); };
  const ring = async (id, name) => { setSaid('Sending…'); try { const r = await door.ring(id); setSaid(!r.on ? 'No screen is open, so nobody heard it.' : look.mute ? 'Screen sound is off, so nobody heard it. Turn it on above.' : !r.loud ? `Nobody heard it: ${BLOCKED}` : !look.volume ? 'The volume below is 0, so nobody heard it.' : `${name} is playing on the screen.`); } catch (e) { setSaid(e.status === 0 ? 'Not sent. This needs a connection.' : e.message); } };
  return html`<section><h3>Play a sound on the screen</h3><p class="hint">One press plays it in the greenroom.</p><div class="quick-msgs sounds">${all.map(([id, name]) => html`<button key=${id} onClick=${() => ring(id, name)}>${name}</button>`)}</div><p role="status">${said}</p></section>
    <${MakeSound} door=${door} count=${mine.length} here=${here} />
    ${mine.length > 0 && html`<section><h3>Your sounds</h3><ul class="preset-rows">${mine.map((s) => html`<li key=${s.id}><span>${s.name}</span><button aria-label=${`Listen to ${s.name}`} onClick=${() => here(s.id)}>Listen</button><button class="danger-text" aria-label=${`Delete ${s.name}`} onClick=${async () => { if (await ask({ title: `Delete ${s.name}?`, body: 'Anything set to use it plays a bell instead.', action: 'Delete' })) save({ ['snd:' + s.id]: null }); }}>Delete</button></li>`)}</ul></section>`}
    <section><h3>What plays when</h3>${SCREEN_EVENTS.map(([k, name]) => html`<div class="sound-row" key=${k}><label><span>${name}</span><select aria-label=${name} value=${all.some(([id]) => id === look.sounds[k]) ? look.sounds[k] : look.sounds[k] === 'none' ? 'none' : 'bell'} onChange=${(e) => { screen({ sounds: { ...show.screen?.sounds, [k]: e.target.value } }); if (e.target.value !== 'none') here(e.target.value); }}><option value="none">No sound</option>${all.map(([id, n]) => html`<option value=${id}>${n}</option>`)}</select></label><button aria-label=${`Listen: ${name}`} disabled=${look.sounds[k] === 'none'} onClick=${() => here(look.sounds[k])}>Listen</button></div>`)}
      <p class="hint">A reminder as long as intermission itself is skipped.</p>
      <label class="field"><span>Volume on the screen: ${vol ?? look.volume}%</span><input type="range" min="0" max="100" step="5" value=${vol ?? look.volume} onInput=${(e) => setVol(Number(e.target.value))} onChange=${(e) => { screen({ volume: Number(e.target.value) }); setVol(null); }} /></label></section>`;
}

/** Record a sound, or bring in a file. */
function MakeSound({ door, count, here }) {
  const [rec, setRec] = useState(null), [left, setLeft] = useState(0), [got, setGot] = useState(null), [name, setName] = useState(''), [busy, setBusy] = useState(false), file = useRef(), live = useRef(null);
  useEffect(() => () => live.current?.(), []);
  const take = async (blob, called) => { setBusy(true); try { setGot(await toWav(blob)); setName(called || `My sound ${count + 1}`); } catch (e) { toast(e.message); } setBusy(false); };
  async function record() {
    let s; try { s = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return toast("The microphone isn't available. Allow it for this site in your browser, then try again."); }
    const r = new MediaRecorder(s), bits = [], end = Date.now() + LONGEST * 1000, t = setInterval(() => { const n = Math.ceil((end - Date.now()) / 1000); setLeft(n); if (n <= 0) stop(); }, 200), off = () => { clearInterval(t); s.getTracks().forEach((x) => x.stop()); live.current = null; }, stop = () => r.state !== 'inactive' && r.stop();
    r.ondataavailable = (e) => bits.push(e.data); r.onstop = () => { const quit = !live.current; off(); if (quit) return; setRec(null); take(new Blob(bits, { type: r.mimeType })); };
    live.current = () => { live.current = null; stop(); off(); }; setLeft(LONGEST); r.start(); setRec({ stop });
  }
  async function keep(e) { e.preventDefault(); if (busy || !name.trim()) return; setBusy(true); const id = uid(); try { await door.putSound(id, got); await door.save({ ['snd:' + id]: { name: name.trim().slice(0, 40), at: Date.now() } }); setGot(null); toast('Sound saved. It is with the others above.'); } catch (x) { toast(x.status === 0 ? 'Not saved. This needs a connection.' : x.message); } setBusy(false); }
  const listen = async () => { await unlock(); const id = 'try' + uid(); play(id, 100, async () => got); };
  return html`<section><h3>Make your own</h3>${got ? html`<form onSubmit=${keep}><label class="field"><span>Name this sound</span><input maxlength="40" required value=${name} onInput=${(e) => setName(e.target.value)} /></label><div class="row"><button class="primary" disabled=${busy}>Save sound</button><button type="button" onClick=${listen}>Listen</button><button type="button" class="ghost" onClick=${() => setGot(null)}>Throw away</button></div></form>`
    : rec ? html`<div class="row recording"><button class="danger" onClick=${rec.stop}>Stop recording</button><span role="timer">${left} seconds left</span></div>`
    : html`<div class="row"><button disabled=${busy} onClick=${record}>Record a sound</button><button disabled=${busy} onClick=${() => file.current.click()}>Choose a sound file</button></div><p class="hint">Your voice, a bell, anything up to ${LONGEST} seconds.</p>`}
    <input ref=${file} type="file" accept="audio/*" hidden aria-label="Sound file" onChange=${(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) f.size > 30e6 ? toast('That file is too large. Use one under 30 MB.') : take(f, f.name.replace(/\.\w+$/, '').slice(0, 40)); }} /></section>`;
}

function LookPart({ door }) {
  const { show, save } = door, look = screenLook(show), screen = (patch) => save({ screen: { ...show.screen, ...patch } }), color = (patch) => save({ boardLook: { start: look.start, end: look.end, ...patch } });
  const part = (k, title) => html`<label class="field"><span>${title}</span><input maxlength="60" value=${look[k + 'Text']} onChange=${(e) => screen({ [k + 'Text']: e.target.value.trim() })} /></label><${ColorRow} label=${`${title}: colour`} value=${look[k]} onPick=${(c) => color({ [k]: c })} />`;
  return html`<section><h3>Start and end of the show</h3><p class="hint">The whole screen fades to these when you press START, and when the show ends.</p>${part('start', 'When the show starts')}${part('end', 'When the show ends')}
      <label class="field"><span>How long they stay</span><select value=${look.secs} onChange=${(e) => screen({ secs: Number(e.target.value) })}>${[3, 5, 10, 15].map((n) => html`<option value=${n}>${n} seconds</option>`)}</select></label></section>
    <section><h3>What it shows during the show</h3>${[['by', 'Who is calling'], ['run', 'Run time'], ['next', 'What is next']].map(([k, l]) => html`<label class="check" key=${k}><input type="checkbox" checked=${look[k]} onChange=${(e) => screen({ [k]: e.target.checked })} />${l}</label>`)}<p class="hint">Intermission always shows only the time left and when places is.</p></section>
    ${door.link && html`<section><h3>Control Panel for your phone</h3><${LinkBox} url=${`${location.origin}/#/control/${door.link}`} note="Open this on your phone and type your number password. An owner sets one for each person from Team, Manage." /></section>`}
    ${door.undo && html`<section><h3>Opening this on the screen itself</h3><p class="hint">Press the lock in its top left corner and type your number password.</p></section>`}`;
}
