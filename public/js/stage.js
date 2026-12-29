// The stage drawing, shared by the chart editor, the calling view and print.
import { html, useState, useEffect } from './ui.js';
import { getFile } from './store.js';
import { initials, numLook, noteLook, wrapWords, chartName, TEXT_LINE } from './logic.js';
import { textWidth, Bubble } from './overlay.js';
import { actorLook } from './look.js';

export const APRON = 4;
const urls = new Map();
export function useFileUrl(showId, fileId) {
  const [url, set] = useState(() => urls.get(fileId)?.url || null);
  useEffect(() => {
    if (!fileId) return set(null);
    let live = true, it = urls.get(fileId); if (!it) urls.set(fileId, it = { n: 0, url: null });
    it.n++; clearTimeout(it.gone); it.got ||= getFile(showId, fileId).then((b) => (it.url = URL.createObjectURL(b))); set(it.url);
    it.got.then((u) => { if (live) set(u); }).catch(() => { if (urls.get(fileId) === it) urls.delete(fileId); });
    // Kept a moment, so the same page drawn again as the script scrolls doesn't blink.
    return () => { live = false; if (!--it.n) it.gone = setTimeout(() => { if (urls.get(fileId) === it) urls.delete(fileId); if (it.url) URL.revokeObjectURL(it.url); }, 3000); };
  }, [fileId]);
  return url;
}
export const occupants = (chart, prefix) => Object.keys(chart || {}).filter((k) => k.startsWith(prefix) && chart[k]).map((k) => [k, chart[k]]);

/** What can sit on a chart: people, set, numbers and text. */
export const ITEM = /^[psnt]:/;
/** A point, as on a page 612 points wide, in the chart's own measure. */
export const pointOf = (s, chart) => chartBox(s, chart)[2] / 612;
/** Text on a chart, laid out from its top left corner: the lines, and room for the number in front. */
/** `t.num` is the size of the number in front, the same for every number in the show. */
export function noteBox(t, pt, width = t.w) {
  const fs = (t.size || 11) * pt, num = t.n ? (t.num || 11) * pt : 0, r = num * 0.95, indent = num ? 2 * r + fs * 0.4 : 0, w = (width || 200) * pt, lh = fs * TEXT_LINE;
  const rows = wrapWords(t.text, Math.max(fs, w - indent) / fs, (x) => textWidth(x, t.font)), off = Math.max(0, r - lh / 2);
  return { rows, fs, lh, r, num, indent, w, off, h: Math.max(2 * r, off + rows.length * lh) };
}
/** Room for someone new, away from everyone already there. */
export function freeSpot(show, taken) {
  const r = show.token * Math.max(show.width / 40, 0.2) * 2.4;
  for (let y = r; y < show.depth; y += r) for (let i = 0; i <= show.width / r - 1; i++) {
    const x = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * r;
    if (Math.abs(x) <= show.width / 2 && !taken.some((t) => Math.hypot(t.x - x, t.y - y) < r * 0.95)) return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
  }
  return { x: 0, y: 0 };
}

/** The page behind a chart: its own, or the one for every chart. `page` means it is shown whole, in place of the stage drawing. */
export function planOf(s, chart) {
  if (chart?.plan?.file) return chart.plan;
  return s.planFile ? { file: s.planFile, ratio: s.planRatio || 1, w: s.planW || s.width, x: s.planX || 0, y: s.planY || 0, opacity: s.planOpacity ?? 0.6, page: !!s.planPage } : null;
}
/** The part of the world a chart shows when it isn't zoomed: [left, top, width, height]. */
export function chartBox(s, chart, flip) {
  const p = planOf(s, chart), unit = Math.max(s.width / 40, 0.2);
  if (p?.page) { const h = p.w * p.ratio, x = p.x - p.w / 2, y = -p.y - h; return flip ? [-x - p.w, -y - h, p.w, h] : [x, y, p.w, h]; }
  return [-(s.width / 2 + s.wing), flip ? -APRON * unit : -(s.depth + 1.5 * unit), s.width + 2 * s.wing, s.depth + (APRON + 1.5) * unit];
}
export const zoomBox = ([x, y, w, h], view) => (view ? [view.x - w / view.k / 2, view.y - h / view.k / 2, w / view.k, h / view.k] : [x, y, w, h]);

/** x: + is stage left. y: + is upstage from the stage edge. Drawn with the audience at the bottom, or flipped. */
export function Stage({ store, chart, prev, planUrl, flip, selected, focus, moved, svgRef, view, glow, live, children, ...events }) {
  const s = store.show, W = s.width, D = s.depth, G = s.wing, f = flip ? -1 : 1, unit = Math.max(W / 40, 0.2), plan = planOf(s, chart), whole = plan?.page, pt = pointOf(s, chart), nl = numLook(s), lit = (n) => glow != null && n != null && String(glow) === String(n);
  const X = (x) => f * x, Y = (y) => -f * y;
  const vb = chartBox(s, chart, flip);
  const step = s.unit === 'm' ? 1 : 2, line = [];
  for (let n = 0; n <= W / 2 + 0.01; n += step) line.push(n, ...(n ? [-n] : []));
  const people = new Map(store.list('performer').map((p) => [p.id, p])), pieces = new Map(store.list('piece').map((p) => [p.id, p]));
  const R = s.token * unit, at = (k, p) => moved?.[k] || p, sel = selected || new Set();
  const rect = (y0, y1, x0, x1) => ({ x: Math.min(X(x0), X(x1)), y: Math.min(Y(y0), Y(y1)), width: Math.abs(x1 - x0), height: Math.abs(y1 - y0) });
  return html`<svg class="stage" ref=${svgRef} viewBox=${zoomBox(vb, view).join(' ')} preserveAspectRatio="xMidYMid meet" role="img" aria-label=${'Stage chart ' + chartName(chart)} ...${events}>
    <rect class=${whole ? 'sheet-white' : 'wings'} x=${vb[0]} y=${vb[1]} width=${vb[2]} height=${vb[3]} />
    ${!whole && html`<rect class="deck" ...${rect(0, D, -W / 2, W / 2)} />`}
    ${planUrl && plan && html`<g transform=${flip ? 'rotate(180)' : ''}><image href=${planUrl} x=${plan.x - plan.w / 2} y=${-plan.y - plan.w * plan.ratio} width=${plan.w} height=${plan.w * plan.ratio} opacity=${plan.opacity} /></g>`}
    ${!whole && html`<g class="grid" stroke-width=${0.05 * unit}>
      <line x1=${0} y1=${Y(0)} x2=${0} y2=${Y(D)} />
      ${[-0.25, 0.25].map((q) => html`<line class="faint" x1=${X(q * W)} y1=${Y(0)} x2=${X(q * W)} y2=${Y(D)} />`)}
      ${[1 / 3, 2 / 3].map((q) => html`<line class="faint" x1=${-W / 2} y1=${Y(q * D)} x2=${W / 2} y2=${Y(q * D)} />`)}
    </g>
    <g class="numbers" font-size=${0.85 * unit} text-anchor="middle">
      ${line.map((n) => html`<line x1=${X(n)} x2=${X(n)} y1=${Y(0)} y2=${Y(-0.5 * unit)} stroke-width=${0.07 * unit} /><text x=${X(n)} y=${Y(-1.25 * unit)} dy=".35em">${Math.abs(n)}</text>`)}
      <text class="aud" x="0" y=${Y(-2.9 * unit)} dy=".35em">AUDIENCE</text>
      <text class="aud" x=${X(W / 2 + G / 2)} y=${Y(-2.9 * unit)} dy=".35em">SL</text><text class="aud" x=${X(-W / 2 - G / 2)} y=${Y(-2.9 * unit)} dy=".35em">SR</text>
    </g>`}
    ${occupants(chart, 's:').map(([k, p0]) => {
      const pc = pieces.get(k.slice(2)); if (!pc) return null;
      const p = at(k, p0);
      return html`<g key=${k} data-key=${k} class=${'piece' + (sel.has(k) ? ' sel' : '')} transform=${`translate(${X(p.x)} ${Y(p.y)}) rotate(${(p.r || 0) + (flip ? 180 : 0)})`}>
        ${pc.shape === 'round' ? html`<ellipse rx=${pc.w / 2} ry=${pc.d / 2} fill=${pc.color} stroke=${pc.color} stroke-width=${0.12 * unit} />`
        : html`<rect x=${-pc.w / 2} y=${-pc.d / 2} width=${pc.w} height=${pc.d} fill=${pc.color} stroke=${pc.color} stroke-width=${0.12 * unit} />`}
        <text transform=${flip ? 'rotate(180)' : ''} font-size=${0.85 * unit} text-anchor="middle" dy=".35em">${pc.name}</text></g>`;
    })}
    ${prev && occupants(chart, 'p:').map(([k, p0]) => {
      const q = prev[k], p = at(k, p0);
      if (!q || Math.hypot(q.x - p.x, q.y - p.y) < 0.1) return null;
      return html`<g key=${'t' + k} class="trail" stroke=${people.get(k.slice(2))?.color || '#888'} stroke-width=${0.12 * unit}><line x1=${X(q.x)} y1=${Y(q.y)} x2=${X(p.x)} y2=${Y(p.y)} stroke-dasharray=${`${0.4 * unit} ${0.3 * unit}`} /><circle cx=${X(q.x)} cy=${Y(q.y)} r=${R * 0.35} /></g>`;
    })}
    ${occupants(chart, 'p:').map(([k, p0]) => {
      const pf = people.get(k.slice(2)); if (!pf) return null;
      const p = at(k, p0), l = actorLook(pf), r = R * l.size;
      return html`<g key=${k} data-key=${k} class=${'person' + (sel.has(k) ? ' sel' : '') + (focus && focus !== k ? ' dim' : '')} transform=${`translate(${X(p.x)} ${Y(p.y)})`}>
        <title>${pf.name}</title><circle class="disc" r=${r} fill=${pf.color} stroke=${l.border} stroke-width=${0.18 * r * l.line} />${sel.has(k) && html`<circle class="ring" r=${r * (1 + 0.09 * l.line) + 0.2 * unit} stroke-width=${0.16 * unit} />`}<text class="ini" font-size=${r * 0.95 * l.ini} fill=${l.ink} style=${l.font ? { fontFamily: l.font } : {}} text-anchor="middle" dy=".36em">${pf.short || initials(pf.name)}</text></g>`;
    })}
    ${occupants(chart, 't:').map(([k, p0]) => {
      const t = { ...noteLook(), ...at(k, p0) }, b = noteBox({ ...t, num: nl.size }, pt), x = X(t.x) - (flip ? b.w : 0), y = Y(t.y) - (flip ? b.h : 0);
      return html`<g key=${k} data-key=${k} class=${'note' + (sel.has(k) ? ' sel' : '') + (lit(t.n) ? ' lit' : '')} transform=${`translate(${x} ${y})`}>
        <rect class="note-hit" x=${-2 * pt} y=${-2 * pt} width=${b.w + 4 * pt} height=${b.h + 4 * pt} stroke-width=${1.4 * pt} />${t.n && html`<${Bubble} x=${b.r} y=${Math.max(b.r, b.lh / 2)} n=${t.n} look=${nl} k=${pt} size=${b.num / pt} />`}
        <text font-size=${b.fs} fill=${t.color} style=${{ fontFamily: t.font }}>${b.rows.map((l, i) => html`<tspan x=${b.indent} y=${b.off + (i + 0.95) * b.lh - b.fs * 0.12}>${l || '\u00a0'}</tspan>`)}</text>
        ${live && sel.has(k) && !flip && html`<rect class="note-grip" data-grip=${k} x=${b.w - 2 * pt} y=${b.h / 2 - 9 * pt} width=${8 * pt} height=${18 * pt} rx=${2 * pt} stroke-width=${1.2 * pt} />`}</g>`;
    })}
    ${occupants(chart, 'n:').map(([k, p0]) => { const p = at(k, p0); return html`<g key=${k} data-key=${k} class="num"><${Bubble} x=${X(p.x)} y=${Y(p.y)} n=${p.n} look=${nl} k=${pt} ring=${sel.has(k) || lit(p.n)} /></g>`; })}
    ${children?.({ X, Y, unit })}
  </svg>`;
}
