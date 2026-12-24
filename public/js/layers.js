// Which layers this person sees. A personal choice, kept on this device, never synced.
import { html, useState } from './ui.js';
import { byOrder } from './logic.js';

const EXTRA = [['standby', 'Standbys'], ['note', 'Blocking'], ['text', 'Added text'], ['highlight', 'Highlights']];
export function useLayers(store) {
  const key = 'pc-layers-' + store.id;
  const [hidden, set] = useState(() => { try { return new Set(JSON.parse(localStorage.getItem(key)) || []); } catch { return new Set(); } });
  return [hidden, (next) => { set(next); try { localStorage.setItem(key, JSON.stringify([...next])); } catch { /* view still changes */ } }];
}
export function Layers({ store, hidden, setHidden }) {
  const depts = store.list('dept').slice().sort(byOrder), all = [...depts.map((d) => d.id), ...EXTRA.map(([k]) => k)];
  const toggle = (k) => { const n = new Set(hidden); n.has(k) ? n.delete(k) : n.add(k); setHidden(n); };
  // "Only" keeps that department's own standbys, text and highlights; the rest goes.
  const only = (id) => setHidden(new Set([...depts.filter((d) => d.id !== id).map((d) => d.id), 'note']));
  return html`<div class="layers"><ul>${depts.map((d) => html`<li key=${d.id}><label class="check"><input type="checkbox" checked=${!hidden.has(d.id)} onChange=${() => toggle(d.id)} /><i style=${{ background: d.color }}></i>${d.name}</label><button class="ghost" aria-label=${`Show only ${d.name}`} onClick=${() => only(d.id)}>Only</button></li>`)}
    ${EXTRA.map(([k, l]) => html`<li key=${k} class=${k === 'standby' ? 'first' : ''}><label class="check"><input type="checkbox" checked=${!hidden.has(k)} onChange=${() => toggle(k)} />${l}</label></li>`)}</ul>
    <div class="row"><button disabled=${!hidden.size} onClick=${() => setHidden(new Set())}>Show all</button><button onClick=${() => setHidden(new Set(all))}>Hide all</button></div></div>`;
}
