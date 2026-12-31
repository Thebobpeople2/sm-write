import { html, render, useState, useEffect, useRef } from '/vendor/preact.js';
export { html, render, useState, useEffect, useRef };
export { useMemo, useLayoutEffect } from '/vendor/preact.js';

export function useStore(store) {
  const [, tick] = useState(0);
  useEffect(() => store.subscribe(() => tick((n) => n + 1)), [store]);
}
export const typing = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable || !!document.querySelector('dialog[open]');

/** Keyboard handler that always sees the latest closure. */
export function useKeys(fn) {
  const ref = useRef(); ref.current = fn;
  useEffect(() => { const h = (e) => { if (!typing(e)) ref.current(e); }; addEventListener('keydown', h); return () => removeEventListener('keydown', h); }, []);
}

/** Text field that saves on blur or Enter, so each edit is one change and one undo step. */
export function Field({ label, value, onSave, onDraft, area, type = 'text', disabled, ...rest }) {
  const [draft, setDraft] = useState(null);
  const latest = useRef(); latest.current = { draft, value, onSave };
  const commit = () => {
    const { draft: d, value: v, onSave: save } = latest.current;
    if (d != null && d !== String(v ?? '')) save(d);
    if (d != null) onDraft?.(null);
    latest.current.draft = null; setDraft(null);
  };
  useEffect(() => () => commit(), []);
  const props = {
    value: draft ?? value ?? '', disabled, onInput: (e) => { setDraft(e.target.value); onDraft?.(e.target.value); }, onBlur: commit,
    onKeyDown: (e) => { if (e.key === 'Enter' && !area) e.target.blur(); if (e.key === 'Escape') { latest.current.draft = null; setDraft(null); onDraft?.(null); } }, ...rest,
  };
  return html`<label class="field"><span>${label}</span>${area ? html`<textarea rows="3" ...${props}></textarea>` : html`<input type=${type} ...${props} />`}</label>`;
}
export const NumField = ({ onSave, min = -Infinity, max = Infinity, ...p }) => html`<${Field} ...${p} type="number" step="any"
  onSave=${(v) => { const n = parseFloat(v); if (Number.isFinite(n)) onSave(Math.min(max, Math.max(min, n))); }} />`;

// Drawing a page again blanks every choice in every dropdown and fills it in again, even when nothing changed. On a Mac or a phone that shuts a menu someone has open, so here only a real change gets through.
{
  const blanked = new WeakMap(), only = (P, same) => { const d = Object.getOwnPropertyDescriptor(P, 'value'); Object.defineProperty(P, 'value', { ...d, set(v) { if (!same(this, String(v), d.get.call(this))) d.set.call(this, v); } }); };
  only(HTMLSelectElement.prototype, (e, v, was) => v === was);
  only(HTMLOptionElement.prototype, (e, v, was) => {
    if (!e.hasAttribute('value')) return false; if (v === was) return true; if (v !== '') return false;
    const n = (blanked.get(e) || 0) + 1; if (n === 1) queueMicrotask(() => blanked.delete(e));
    blanked.set(e, n); return n <= e.childNodes.length; // it is blanked once for each piece of text in it; a choice that really becomes empty is set once more
  });
}
export function Modal({ title, label, onClose, children, wide, preview }) {
  const ref = useRef();
  useEffect(() => { ref.current.showModal(); }, []);
  return html`<dialog ref=${ref} aria-label=${label} class=${preview ? 'big-view' : wide ? 'wide' : ''} onClose=${onClose} onClick=${(e) => { if (e.target === ref.current) ref.current.close(); }}>
    <div class="modal"><header><h2>${title}</h2><button class="ghost" aria-label="Close" onClick=${() => ref.current.close()}>✕</button></header>${children}</div></dialog>`;
}
export function ask({ title, body, action, danger = true }) {
  return new Promise((ok) => {
    const el = document.createElement('div'); document.body.append(el);
    const end = (v) => { render(null, el); el.remove(); ok(v); };
    render(html`<${Modal} title=${title} onClose=${() => end(false)}><p>${body}</p>
      <footer><button onClick=${() => end(false)}>Cancel</button><button class=${danger ? 'danger' : 'primary'} onClick=${() => end(true)}>${action}</button></footer><//>`, el);
  });
}
let toastTimer;
export function toast(msg) {
  let el = document.querySelector('.toast');
  if (!el) { el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status'); document.body.append(el); }
  el.textContent = msg; el.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('on'), 5000);
}
export function download(name, blob) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name.replace(/[\\/:*?"<>|]/g, '-'); a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
export function pickFile(accept) {
  return new Promise((ok) => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.onchange = () => ok(i.files[0]); i.click(); });
}
