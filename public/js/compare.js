// Running times side by side, one column for each performance.
import { html, useState, Modal, download } from './ui.js';
import { clock, compareRuns, mmss, csv } from './logic.js';

const short = (t) => new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' }), hour = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const gap = (ms) => (ms == null ? '' : Math.abs(ms) < 500 ? 'same' : `${ms > 0 ? '+' : '−'}${mmss(Math.round(Math.abs(ms) / 1000))}`);
export function CompareRuns({ runs, title, onOpen, onClose }) {
  const [picked, setPicked] = useState(() => new Set(runs.slice(0, 5).map((r) => r.id))), list = runs.filter((r) => picked.has(r.id)).sort((a, b) => a.startedAt - b.startedAt);
  const { rows } = compareRuns(list), toggle = (id) => { const n = new Set(picked); n.has(id) ? n.delete(id) : n.add(id); setPicked(n); };
  const file = () => csv([[title, 'Running times'], ['', ...list.map((r) => `${short(r.startedAt)} ${hour(r.startedAt)}`), 'Latest against the others'], ...rows.map((r) => [r.label, ...r.cells.map((c) => (c == null ? '' : clock(c))), gap(r.diff)])]);
  return html`<${Modal} wide title="Compare runs" onClose=${onClose}><div class="run-picks" role="group" aria-label="Runs to compare">${runs.map((r) => html`<label class="check" key=${r.id}><input type="checkbox" checked=${picked.has(r.id)} onChange=${() => toggle(r.id)} />${short(r.startedAt)}, ${hour(r.startedAt)}</label>`)}</div>
    ${list.length < 2 ? html`<p class="hint">Choose at least two runs.</p>` : html`<div class="report compare"><table><thead><tr><th></th>${list.map((r) => html`<th><button class="ghost" title="Open this report" onClick=${() => onOpen(r.id)}>${short(r.startedAt)}<small>${hour(r.startedAt)}</small></button></th>`)}<th>Latest against<small>the others' average</small></th></tr></thead>
      <tbody>${rows.map((r) => html`<tr key=${r.key} class=${r.kind}><td>${r.label}</td>${r.cells.map((c) => html`<td>${c == null ? '–' : clock(c)}</td>`)}<td class="gap">${gap(r.diff)}</td></tr>`)}</tbody></table></div><p class="hint">+ means the latest run was longer. Scene lengths leave out breaks.</p>`}
    <footer><button disabled=${list.length < 2} onClick=${() => download(`${title} running times.csv`, new Blob([file()], { type: 'text/csv' }))}>Download spreadsheet</button></footer><//>`;
}
