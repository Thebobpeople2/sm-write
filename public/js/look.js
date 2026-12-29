// Colours, sizes and fonts for people, numbers and text on the charts. What is chosen here holds for the whole show.
import { html, useState, Field, Modal, toast } from './ui.js';
import { COLORS, FONTS, TRAY, textColors, numLook, noteLook, initials, byOrder } from './logic.js';
import { Bubble } from './overlay.js';

const PLAIN = ['#ffffff', '#1f2529'];
export const AnyColor = ({ value, known, onPick, label = 'Any colour' }) => html`<label class="any-color" title="Any colour" style=${known ? {} : { background: value }}><input type="color" aria-label=${label} value=${value} onChange=${(e) => onPick(e.target.value)} /></label>`;
export const ColorRow = ({ label, value, colors = [...PLAIN, ...COLORS], onPick }) => { const now = (value || '').toLowerCase(); return html`<div class="field" role="group" aria-label=${label}><span>${label}</span><div class="swatches small">${colors.map((c) => html`<button type="button" aria-label=${'Colour ' + c} aria-pressed=${c === now} style=${{ background: c }} onClick=${() => onPick(c)}></button>`)}<${AnyColor} label=${`${label}: any colour`} value=${value || '#ffffff'} known=${colors.includes(now)} onPick=${onPick} /></div></div>`; };
/** Drag to choose. The change is saved, as one undo step, when it is let go. */
export function Slider({ label, value, min, max, step, words = (v) => v, onSave }) {
  const [v, setV] = useState(null), now = v ?? value;
  return html`<label class="field slide"><span>${label}<b>${words(now)}</b></span><input type="range" min=${min} max=${max} step=${step} value=${now} onInput=${(e) => setV(Number(e.target.value))} onChange=${(e) => { setV(null); onSave(Number(e.target.value)); }} /></label>`;
}
const percent = (v) => Math.round(v * 100) + '%';
export const FontPick = ({ value, onPick }) => html`<label class="field"><span>Font</span><select value=${value} style=${{ fontFamily: value }} onChange=${(e) => onPick(e.target.value)}>${FONTS.map(([f, n]) => html`<option value=${f} style=${{ fontFamily: f }}>${n}</option>`)}</select></label>`;

export const actorLook = (p) => ({ size: 1, line: 1, ini: 1, border: '#ffffff', ink: '#ffffff', font: '', ...Object.fromEntries(['size', 'line', 'ini', 'border', 'ink', 'font'].filter((k) => p[k] != null).map((k) => [k, p[k]])) });
/** How one actor is drawn, on every chart. */
export function ActorLook({ store, p }) {
  const save = (patch) => store.mutate([{ id: p.id, type: 'performer', patch }]), l = actorLook(p);
  function forAll() {
    const { size, line, ini, border, ink, font } = l, rest = store.list('performer').filter((x) => x.id !== p.id);
    store.mutate(rest.map((x) => ({ id: x.id, type: 'performer', patch: { size, line, ini, border, ink, font } }))); toast('Every actor now has this size, border and initials style. Undo puts them back.');
  }
  return html`<div class="look"><svg class="look-now" viewBox="-32 -32 64 64" aria-hidden="true"><circle r="24" fill=${p.color} stroke=${l.border} stroke-width=${4.3 * l.line} /><text text-anchor="middle" dy=".36em" font-size=${23 * l.ini} font-weight="600" fill=${l.ink} style=${{ fontFamily: l.font || 'var(--cond)' }}>${p.short || initials(p.name)}</text></svg>
    <${Field} label="Initials (empty for automatic)" maxlength="4" value=${p.short} onSave=${(v) => save({ short: v.trim() })} /></div>
    <${ColorRow} label="Circle" value=${p.color} colors=${[...COLORS, '#8b7355', '#1f2529', '#ffffff']} onPick=${(color) => save({ color })} />
    <${ColorRow} label="Border" value=${l.border} onPick=${(border) => save({ border })} />
    <${ColorRow} label="Initials" value=${l.ink} onPick=${(ink) => save({ ink })} />
    <${Slider} label="Size of this actor" value=${l.size} min=${0.3} max=${3} step=${0.05} words=${percent} onSave=${(size) => save({ size })} />
    <${Slider} label="Border thickness" value=${l.line} min=${0} max=${3} step=${0.1} words=${percent} onSave=${(line) => save({ line })} />
    <${Slider} label="Size of the initials" value=${l.ini} min=${0.5} max=${1.6} step=${0.05} words=${percent} onSave=${(ini) => save({ ini })} />
    <label class="field"><span>Font</span><select value=${l.font} onChange=${(e) => save({ font: e.target.value })}><option value="">Standard</option>${FONTS.map(([f, n]) => html`<option value=${f}>${n}</option>`)}</select></label>
    ${store.list('performer').length > 1 && html`<button type="button" class="block" onClick=${forAll}>Use this size, border and initials style for everyone</button>`}`;
}
export function ActorBox({ store, id, onClose }) {
  const p = store.get(id); if (!p) return null;
  const save = (x) => store.mutate([{ id, type: 'performer', patch: x }]);
  return html`<${Modal} title=${p.name} onClose=${onClose}>
    <${Field} label="Name" value=${p.name} onSave=${(v) => v.trim() && save({ name: v.trim() })} /><${Field} label="Role" value=${p.role} onSave=${(role) => save({ role })} />
    <${ActorLook} store=${store} p=${p} /><p class="hint">This is how ${p.name} looks on every chart.</p>
    <footer><button class="danger-text" onClick=${() => { store.mutate([{ id, type: 'performer', deleted: true }]); toast(`${p.name} removed from every chart. Press Ctrl+Z to undo.`); onClose(); }}>Remove from show</button></footer><//>`;
}
/** One scale for every actor in the show. */
export const ActorScale = ({ store }) => html`<${Slider} label="Size of all actors" value=${store.show.token} min=${0.2} max=${3} step=${0.05} words=${percent} onSave=${(token) => store.mutate([{ id: store.id, type: 'show', patch: { token } }])} />`;

/** One size for every blocking number, on the script and on the charts, alone or in front of text. */
export const NumberScale = ({ store, label = 'Size of all number circles' }) => { const l = numLook(store.show); return html`<${Slider} label=${label} value=${l.size} min=${5} max=${36} step=${0.5} words=${(v) => v + ' pt'} onSave=${(size) => store.mutate([{ id: store.id, type: 'show', patch: { numLook: { ...l, size } } }])} />`; };
/** The same, a step at a time, for the bar that shows when a number is picked. */
export const NumberSteps = ({ store }) => { const l = numLook(store.show), to = (d) => store.mutate([{ id: store.id, type: 'show', patch: { numLook: { ...l, size: Math.min(36, Math.max(5, l.size + d)) } } }]); return html`<span class="steps" role="group" aria-label="Size of all number circles"><small>Circles</small><button aria-label="Smaller number circles" title="Makes every number smaller" disabled=${l.size <= 5} onClick=${() => to(-1)}>−</button><button aria-label="Bigger number circles" title="Makes every number bigger" disabled=${l.size >= 36} onClick=${() => to(1)}>+</button></span>`; };
/** How the number bubbles look, on the script and the charts, for the whole show. */
export function NumberLook({ store }) {
  const l = numLook(store.show), save = (p) => store.mutate([{ id: store.id, type: 'show', patch: { numLook: { ...l, ...p } } }]);
  return html`<div class="look"><svg class="look-now" viewBox="-32 -32 64 64" aria-hidden="true"><${Bubble} x=${0} y=${0} n="25" look=${l} k=${2} size=${11} /></svg><p class="hint">Every number looks like this, on the script and the charts, through the whole show.</p></div>
    <${ColorRow} label="Circle" value=${l.color} onPick=${(color) => save({ color })} /><${ColorRow} label="Border" value=${l.border} onPick=${(border) => save({ border })} /><${ColorRow} label="Number" value=${l.ink} onPick=${(ink) => save({ ink })} />
    <${NumberScale} store=${store} /><${Slider} label="Border thickness" value=${l.line} min=${0} max=${5} step=${0.1} words=${(v) => v + ' pt'} onSave=${(line) => save({ line })} /><${FontPick} value=${l.font} onPick=${(font) => save({ font })} />`;
}
/** A number already placed: which one it is, and how all of them look. */
export const NumberBox = ({ store, n, canLook, onNumber, onDelete, onClose }) => html`<${Modal} title=${n == null ? 'Number bubbles' : `Number ${n}`} onClose=${onClose}>
  ${n != null && html`<${Field} label="Number" inputmode="numeric" maxlength="4" value=${n} onSave=${(v) => v.trim() && onNumber(v.trim())} />`}${canLook && html`<${NumberLook} store=${store} />`}
  ${onDelete && html`<footer><button class="danger-text" onClick=${() => { onDelete(); onClose(); }}>Delete</button></footer>`}<//>`;

/** Text on a chart. It asks which number it goes with, and the number is drawn in front of it. */
export function NoteBox({ store, note, numbers, next, onSave, onDelete, onClose }) {
  const l = noteLook(store.show), [f, setF] = useState(() => ({ color: l.color, size: l.size, font: l.font, n: next ?? '', text: '', ...note })), set = (p) => setF({ ...f, ...p });
  const colors = textColors(store.list('dept').slice().sort(byOrder)), quick = numbers.length ? numbers : TRAY.filter((n) => n % 5 === 0).map(String);
  function keep(e) {
    e.preventDefault(); const text = f.text.trim(), n = String(f.n ?? '').trim(); if (!text) return;
    onSave({ ...note, text, n: n || null, color: f.color, size: f.size, font: f.font }, { color: f.color, size: f.size, font: f.font }); onClose();
  }
  return html`<${Modal} title=${note?.text ? 'Edit text' : 'Add text'} onClose=${onClose}><form class="note-box" onSubmit=${keep}>
    <label class="field"><span>Which number is it for? Leave it empty for none.</span><input inputmode="numeric" maxlength="4" value=${f.n ?? ''} onInput=${(e) => set({ n: e.target.value })} /></label>
    <div class="quick" role="group" aria-label=${numbers.length ? 'Numbers on this page' : 'Numbers'}>${quick.map((n) => html`<button type="button" aria-pressed=${String(f.n) === String(n)} onClick=${() => set({ n: String(f.n) === String(n) ? '' : String(n) })}>${n}</button>`)}</div>
    <label class="field"><span>Text</span><textarea rows="3" autofocus maxlength="2000" value=${f.text} style=${{ fontFamily: f.font }} onInput=${(e) => set({ text: e.target.value })}></textarea></label>
    <${FontPick} value=${f.font} onPick=${(font) => set({ font })} /><${Slider} label="Size" value=${f.size} min=${5} max=${60} step=${0.5} words=${(v) => v + ' pt'} onSave=${(size) => set({ size })} />
    ${String(f.n ?? '').trim() && html`<${NumberScale} store=${store} />`}
    <${ColorRow} label="Colour" value=${f.color} colors=${colors} onPick=${(color) => set({ color })} />
    <p class="hint">New text starts with the font, size and colour you used last, on every chart in the show.</p>
    <footer>${onDelete && html`<button type="button" class="danger-text" onClick=${() => { onDelete(); onClose(); }}>Delete</button>`}<button class="primary" disabled=${!f.text.trim()}>${note?.text ? 'Save' : 'Add'}</button></footer></form><//>`;
}
