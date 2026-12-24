// The stage drawing, shared by the chart editor, the calling view and print.
import { html, useState, useEffect } from './ui.js';
import { getFile } from './store.js';
import { initials } from './logic.js';

export const APRON = 4;
export function useFileUrl(showId, fileId) {
  const [url, set] = useState(null);
  useEffect(() => {
    let u, live = true;
    if (fileId) getFile(showId, fileId).then((b) => { if (live) set(u = URL.createObjectURL(b)); }).catch(() => {});
    return () => { live = false; set(null); if (u) URL.revokeObjectURL(u); };
  }, [fileId]);
  return url;
}
export const occupants = (chart, prefix) => Object.keys(chart || {}).filter((k) => k.startsWith(prefix) && chart[k]).map((k) => [k, chart[k]]);

/** x: + is stage left. y: + is upstage from the stage edge. Drawn with the audience at the bottom, or flipped. */
export function Stage({ store, chart, prev, planUrl, flip, names, selected, focus, moved, svgRef, children, ...events }) {
  const s = store.show, W = s.width, D = s.depth, G = s.wing, f = flip ? -1 : 1, unit = Math.max(W / 40, 0.2), ap = APRON * unit;
  const X = (x) => f * x, Y = (y) => -f * y;
  const vb = [-(W / 2 + G), flip ? -ap : -(D + 1.5 * unit), W + 2 * G, D + ap + 1.5 * unit];
  const step = s.unit === 'm' ? 1 : 2, line = [];
  for (let n = 0; n <= W / 2 + 0.01; n += step) line.push(n, ...(n ? [-n] : []));
  const people = new Map(store.list('performer').map((p) => [p.id, p])), pieces = new Map(store.list('piece').map((p) => [p.id, p]));
  const R = s.token * unit, at = (k, p) => moved?.[k] || p, sel = selected || new Set();
  const rect = (y0, y1, x0, x1) => ({ x: Math.min(X(x0), X(x1)), y: Math.min(Y(y0), Y(y1)), width: Math.abs(x1 - x0), height: Math.abs(y1 - y0) });
  return html`<svg class="stage" ref=${svgRef} viewBox=${vb.join(' ')} preserveAspectRatio="xMidYMid meet" role="img" aria-label=${'Stage chart ' + (chart?.name || '')} ...${events}>
    <rect class="wings" x=${vb[0]} y=${vb[1]} width=${vb[2]} height=${vb[3]} />
    <rect class="deck" ...${rect(0, D, -W / 2, W / 2)} />
    ${planUrl && html`<g transform=${flip ? 'rotate(180)' : ''}><image href=${planUrl} x=${(s.planX || 0) - (s.planW || W) / 2} y=${-(s.planY || 0) - (s.planW || W) * (s.planRatio || 1)} width=${s.planW || W} height=${(s.planW || W) * (s.planRatio || 1)} opacity=${s.planOpacity ?? 0.6} /></g>`}
    <g class="grid" stroke-width=${0.05 * unit}>
      <line x1=${0} y1=${Y(0)} x2=${0} y2=${Y(D)} />
      ${[-0.25, 0.25].map((q) => html`<line class="faint" x1=${X(q * W)} y1=${Y(0)} x2=${X(q * W)} y2=${Y(D)} />`)}
      ${[1 / 3, 2 / 3].map((q) => html`<line class="faint" x1=${-W / 2} y1=${Y(q * D)} x2=${W / 2} y2=${Y(q * D)} />`)}
    </g>
    <g class="numbers" font-size=${0.85 * unit} text-anchor="middle">
      ${line.map((n) => html`<line x1=${X(n)} x2=${X(n)} y1=${Y(0)} y2=${Y(-0.5 * unit)} stroke-width=${0.07 * unit} /><text x=${X(n)} y=${Y(-1.25 * unit)} dy=".35em">${Math.abs(n)}</text>`)}
      <text class="aud" x="0" y=${Y(-2.9 * unit)} dy=".35em">AUDIENCE</text>
      <text class="aud" x=${X(W / 2 + G / 2)} y=${Y(-2.9 * unit)} dy=".35em">SL</text><text class="aud" x=${X(-W / 2 - G / 2)} y=${Y(-2.9 * unit)} dy=".35em">SR</text>
    </g>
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
      const p = at(k, p0);
      return html`<g key=${k} data-key=${k} class=${'person' + (sel.has(k) ? ' sel' : '') + (focus && focus !== k ? ' dim' : '')} transform=${`translate(${X(p.x)} ${Y(p.y)})`}>
        <circle r=${R} fill=${pf.color} stroke-width=${0.18 * unit} /><text class="ini" font-size=${R * 0.95} text-anchor="middle" dy=".36em">${pf.short || initials(pf.name)}</text>
        ${names && html`<text class="name" font-size=${0.8 * unit} text-anchor="middle" y=${R + 0.85 * unit}>${pf.name}</text>`}</g>`;
    })}
    ${children?.({ X, Y, unit })}
  </svg>`;
}
