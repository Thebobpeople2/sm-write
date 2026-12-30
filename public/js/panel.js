// The Control Panel: words to put on the greenroom screen, buttons for the ones used often, and the colours the show starts and ends with.
import { html, useState, useEffect, Modal, toast } from './ui.js';
import { api } from './store.js';
import { AnyColor, ColorRow } from './look.js';
import { uid, boardNow, boardLook, cleanLines } from './logic.js';

const HUES = [['White', '#ffffff'], ['Yellow', '#ffe14d'], ['Orange', '#ff9f43'], ['Red', '#ff6b61'], ['Green', '#5fdc8c'], ['Blue', '#6fc3ff'], ['Purple', '#c9a6ff']];
const SIZES = [[1, 'H1, biggest'], [2, 'H2, middle'], [3, 'H3, smallest']], blank = (h = 1) => ({ h, text: '', color: '#ffffff' });
const USUAL = ['Half Hour', '15 Minutes', '5 Minutes', 'Places', 'House Is Open'];

/** The lines as they look on the screen. */
export const BoardLines = ({ lines }) => lines.map((l, i) => html`<p key=${i} class=${'h' + l.h} style=${{ color: l.color }}>${l.text}</p>`);

export function ControlPanel({ store, run }) {
  const [open, setOpen] = useState(false);
  return store.canEdit && html`<button onClick=${() => setOpen(true)}>Control Panel</button>${open && html`<${Panel} store=${store} run=${run} onClose=${() => setOpen(false)} />`}`;
}

function Panel({ store, run, onClose }) {
  const show = store.show, now = boardNow(show, run), look = boardLook(show), [lines, setLines] = useState([blank()]), [editing, setEditing] = useState(null), [tidy, setTidy] = useState(false), [link, setLink] = useState(undefined);
  useEffect(() => { api('GET', `/shows/${store.id}/share`).then((r) => setLink(r.details)).catch(() => {}); }, []);
  const save = (patch, o = { undo: false }) => store.mutate([{ id: store.id, type: 'show', patch }], o), ready = cleanLines(lines);
  const presets = Object.entries(show).filter(([k, v]) => k.startsWith('bp:') && v).map(([key, v]) => ({ key, order: v.order || 0, lines: cleanLines(v.lines) })).filter((p) => p.lines.length).sort((a, b) => a.order - b.order || (a.key < b.key ? -1 : 1));
  const put = (list) => { save({ board: { id: uid(), at: Date.now(), lines: list } }); toast('It is on the screen.'); }, label = (list) => list.map((l) => l.text).join(' / ');
  const set = (i, patch) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l))), reset = () => { setLines([blank()]); setEditing(null); };
  const keep = () => { const was = presets.find((p) => p.key === editing); save({ [editing || 'bp:' + uid()]: { order: was ? was.order : Date.now(), lines: ready } }); toast(editing ? 'Button changed.' : 'Button saved.'); reset(); };
  return html`<${Modal} wide title="Control Panel" onClose=${onClose}><div class="panel-box">
    <section><div class="team-head"><h3>On the screen now</h3>${now && html`<button class="danger-text" onClick=${() => save({ board: null })}>Take it off</button>`}</div>
      ${now ? html`<div class="board-look" aria-label="On the screen now"><${BoardLines} lines=${now.lines} /></div>` : html`<p class="hint">None of your text. It shows the time, and the show details while you are calling.</p>`}
      ${link === null ? html`<p class="hint">The screen's link is off. An owner can turn it on from Team, under Viewer links, Show details.</p>` : link && html`<p class="hint"><a href=${'/#/details/' + link} target="_blank" rel="noopener">Open the screen</a></p>`}</section>
    <section><div class="team-head"><h3>Your buttons</h3>${presets.length > 0 && html`<button class="ghost" aria-pressed=${tidy} onClick=${() => setTidy(!tidy)}>${tidy ? 'Done' : 'Edit buttons'}</button>`}</div>
      ${presets.length ? tidy ? html`<ul class="preset-rows">${presets.map((p) => html`<li key=${p.key}><span>${label(p.lines)}</span><button aria-label=${`Edit ${label(p.lines)}`} onClick=${() => { setLines(p.lines); setEditing(p.key); setTidy(false); }}>Edit</button><button class="danger-text" aria-label=${`Delete ${label(p.lines)}`} onClick=${() => { save({ [p.key]: null }, {}); if (editing === p.key) reset(); toast('Button deleted. Undo brings it back.'); }}>Delete</button></li>`)}</ul>`
        : html`<div class="quick-msgs">${presets.map((p) => html`<button key=${p.key} onClick=${() => put(p.lines)}>${label(p.lines)}</button>`)}</div>`
      : html`<p class="hint">Save text as a button, and one press puts it on the screen. <button class="ghost link" onClick=${() => save(Object.fromEntries(USUAL.map((text, i) => ['bp:' + uid(), { order: i + 1, lines: [{ ...blank(), text }] }])))}>Add the usual ones</button></p>`}</section>
    <section><h3>${editing ? 'Change this button' : 'Write something'}</h3>
      ${lines.map((l, i) => html`<div class="board-line" key=${i}><select aria-label=${`Size of line ${i + 1}`} value=${l.h} onChange=${(e) => set(i, { h: Number(e.target.value) })}>${SIZES.map(([v, t]) => html`<option value=${v}>${t}</option>`)}</select><input aria-label=${`Line ${i + 1}`} placeholder="Text for the screen" maxlength="200" value=${l.text} onInput=${(e) => set(i, { text: e.target.value })} />${lines.length > 1 && html`<button class="ghost" aria-label=${`Remove line ${i + 1}`} onClick=${() => setLines(lines.filter((_, j) => j !== i))}>✕</button>`}
        <div class="swatches small" role="group" aria-label=${`Colour of line ${i + 1}`}>${HUES.map(([n, c]) => html`<button type="button" aria-label=${n} title=${n} aria-pressed=${c === l.color} style=${{ background: c }} onClick=${() => set(i, { color: c })}></button>`)}<${AnyColor} label=${`Any colour for line ${i + 1}`} value=${l.color} known=${HUES.some(([, c]) => c === l.color)} onPick=${(color) => set(i, { color })} /></div></div>`)}
      ${ready.length > 0 && html`<div class="board-look" aria-label="How it will look"><${BoardLines} lines=${ready} /></div>`}
      <div class="row"><button disabled=${lines.length >= 8} onClick=${() => setLines([...lines, blank(Math.min(3, lines.at(-1).h + 1))])}>Add a line</button><button disabled=${!ready.length} onClick=${keep}>${editing ? 'Save changes' : 'Save as a button'}</button>${editing && html`<button class="ghost" onClick=${reset}>Cancel</button>`}<button class="primary" disabled=${!ready.length} onClick=${() => { put(ready); if (!editing) reset(); }}>Put on screen</button></div>
      <p class="hint">It stays until you take it off or the show starts.</p></section>
    <section><h3>Start and end of the show</h3><p class="hint">The whole screen fades to this colour for 3 seconds.</p><${ColorRow} label="Show Has Started" value=${look.start} onPick=${(start) => save({ boardLook: { ...look, start } })} /><${ColorRow} label="Show Has Ended" value=${look.end} onPick=${(end) => save({ boardLook: { ...look, end } })} /></section></div><//>`;
}
