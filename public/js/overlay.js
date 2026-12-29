// Everything drawn on top of a script page: cue text, lines and markers, highlights and added text.
// The screen and the printed prompt book both use this, so they always match.
// Sizes are in points on a page 612 points wide. Positions are shares of the page: x can go below 0
// or above 1 into the optional margins.
import { html } from './ui.js';
import { cueLabel, textLines, TEXT_LINE, numLook } from './logic.js';

export const NOTE = '#5b6770', CUE_SIZE = 11;
const FONT = 'Arial, Helvetica, sans-serif';
export const cueColor = (c, depts) => (c.kind === 'note' ? NOTE : depts.get(c.dept)?.color || NOTE);
export const margins = (show) => ({ l: show.marginL || 0, r: show.marginR || 0 });
export const pageTotal = (mg) => 1 + mg.l + mg.r;
/** Where new cue text starts: the left margin, or the page's own white space when there is none. */
export const homeX = (mg) => (mg.l ? 0.02 - mg.l : mg.r ? 1.02 : 0.03);
const clamp = (v, a, b) => Math.min(Math.max(a, b), Math.max(a, v));

let ctx;
const measured = new Map();
export function textWidth(text, font = FONT, weight = '') { // for a 1-unit font
  const key = font === FONT && !weight ? text : weight + font + '\n' + text;
  if (!measured.has(key)) {
    ctx ||= document.createElement('canvas').getContext('2d'); ctx.font = `${weight} 100px ${font}`;
    if (measured.size > 4000) measured.clear();
    measured.set(key, ctx.measureText(text).width / 100);
  }
  return measured.get(key);
}
/** Cues placed by the old dot marker are shown with an end mark. */
export const marker = (c) => (c.shape ? c : { ...c, shape: 'end', h: 0.022, y: Math.min(1, c.y + 0.009) });
export function cueLines(c, depts) {
  if (c.kind === 'note') return String(c.text || 'Blocking').split('\n');
  return [cueLabel(c, depts), ...(c.showText && c.text ? c.text.split('\n') : [])];
}

/** Give every cue on a page a place for its text. Text someone has placed stays put; the rest stacks below its marker. */
export function settle(cues, depts, mg, ratio) {
  const taken = [], out = new Map();
  const size = (c) => { const rows = cueLines(c, depts), fs = (c.size || CUE_SIZE) / 612; return { rows, fs, tw: Math.max(...rows.map(textWidth)) * fs, th: rows.length * fs * TEXT_LINE / ratio }; };
  const put = (c, lx, ly, s) => { const p = { c: marker(c), lx, ly, ...s }; taken.push(p); out.set(c.id, p); };
  const fit = (lx, s) => clamp(lx, -mg.l, 1 + mg.r - s.tw);
  // A countdown is plain text, at the place someone put it.
  const asText = (c) => c.kind === 'timer' && !c.printed;
  for (const c of cues) if (asText(c)) { const s = size(c); out.set(c.id, { c, lx: fit(c.x ?? 0.9, s), ly: clamp(c.y, s.th, 0.998), ...s }); }
  for (const c of cues) if (!asText(c) && c.lx != null && c.ly != null) { const s = size(c); put(c, fit(c.lx, s), clamp(c.ly, s.th, 0.998), s); }
  for (const c of cues) if (!out.has(c.id)) {
    const s = size(c), lx = fit(c.lx ?? homeX(mg), s), step = s.th * 1.25, start = clamp(marker(c).y, s.th, 0.998);
    const free = (y) => !taken.some((t) => lx < t.lx + t.tw && t.lx < lx + s.tw && y - s.th < t.ly && t.ly - t.th < y);
    let ly = start;
    while (ly <= 0.998 && !free(ly)) ly += step / 4;
    if (ly > 0.998) { ly = start; while (ly > s.th && !free(ly)) ly -= step / 4; if (ly <= s.th) ly = start; }
    put(c, lx, ly, s);
  }
  return cues.map((c) => out.get(c.id));
}

/** A number in a circle, as on the script and the charts. `k` is how big a point is where it's drawn. */
export const Bubble = ({ x, y, n, look, k, size = look.size, ring }) => html`<g transform=${`translate(${x} ${y})`}><circle r=${size * 0.95 * k} fill=${look.color} stroke=${look.border} stroke-width=${look.line * k} />${ring && html`<circle class="ring" r=${(size * 0.95 + 3) * k} fill="none" stroke="#2a7f97" stroke-width=${1.8 * k} />`}
  <text text-anchor="middle" y=${size * 0.35 * k} font-size=${(String(n).length > 2 ? size * 0.75 : size) * k} font-weight="700" font-family=${look.font} fill=${look.ink}>${n}</text></g>`;

export function Overlay({ placed, marks, depts, W, h, mg, activeIds, doneIds, selected, picked, grab, onPick, draft, scenes = [], grabScene, pickedScene, look = numLook(), glow }) {
  const X = (x) => (mg.l + x) * W, Y = (y) => y * h, on = (rec, mode) => (grab ? (e) => grab(e, rec, mode) : undefined);
  const sizer = (rec, x, y) => grab && selected === rec.id && html`<rect class="sizer" x=${x - 5} y=${y - 5} width="10" height="10" onPointerDown=${on(rec, 'size')} />`;
  const rowsOf = (rows, x, y, fs) => rows.map((r, i) => html`<tspan x=${x} y=${y + (i + 0.95) * TEXT_LINE * fs - fs * 0.12}>${r || '\u00a0'}</tspan>`);
  return html`<svg class=${'overlay' + (grab ? ' live' : '')} viewBox=${`0 0 ${W * pageTotal(mg)} ${h}`} font-family=${FONT}>
    ${marks.filter((m) => m.kind === 'highlight').map((m) => { const x = clamp(m.x, -mg.l, 1 + mg.r - m.w); return html`<g key=${m.id}><rect data-mark=${m.id} class=${'hl' + (selected === m.id ? ' sel' : '')} x=${X(x)} y=${Y(m.y)} width=${m.w * W} height=${m.h * h} fill=${m.color} onPointerDown=${on(m, 'move')} />${sizer(m, X(x + m.w), Y(m.y + m.h))}</g>`; })}
    ${placed.map(({ c, lx, ly, rows, fs, tw, th }) => {
      const col = cueColor(c, depts), box = c.shape === 'box', mw = box ? (c.w || 0.2) * W : 0, mh = (c.h || 0.022) * h, mx = X(c.x ?? 0.9), my = Y(c.y);
      const x = X(lx), y = Y(ly), w = tw * W, leftSide = x + w / 2 <= mx + mw / 2;
      // A short rule under the text, then a straight line to the near corner of the marker.
      const end = leftSide ? mx : mx + mw, rule = leftSide ? x + Math.max(w, Math.min(0.14 * W, end - x)) : x;
      const path = leftSide ? `M${x} ${y} H${rule} L${end} ${my}` : `M${x + w} ${y} H${x} L${end} ${my}`;
      const cls = `lead${selected === c.id ? ' sel' : ''}${activeIds?.has(c.id) ? ' active' : ''}${doneIds?.has(c.id) ? ' done' : ''}${picked?.has(c.id) ? ' picked' : ''}`;
      // These words are already part of the script page, so only a place to click is laid over them.
      if (c.printed) return html`<g key=${c.id} class=${cls + ' printed'} stroke=${col}><g class="label" data-cue=${c.id} onPointerDown=${on(c, 'printed')} onClick=${(e) => onPick?.(c, e)}><title>${cueLabel(c, depts)}</title><rect class="label-hit" x=${mx - 4} y=${my - mh - 2} width=${mw + 8} height=${mh + 6} /></g></g>`;
      if (c.kind === 'timer') return html`<g key=${c.id} class=${cls.replace('lead', 'txt label countdown')} data-cue=${c.id} onPointerDown=${on(c, 'move')} onClick=${(e) => onPick?.(c, e)}>
        <rect class="txt-hit" x=${x - 3} y=${y - th * h - 1} width=${w + 6} height=${th * h + 2} /><text fill=${c.color || col} font-size=${fs * W}>${rowsOf(rows, x, y - th * h, fs * W)}</text>${sizer(c, x + w + 3, y)}</g>`;
      return html`<g key=${c.id} class=${cls} stroke=${col}>
        <path d=${path} />
        ${box ? html`<rect data-marker=${c.id} class="grip" x=${mx} y=${my - mh} width=${mw} height=${mh} onPointerDown=${on(c, 'move')} />`
        : html`<path d=${`M${mx} ${my} V${my - mh}`} /><rect data-marker=${c.id} class="grip clear" x=${mx - 9} y=${my - mh - 3} width="18" height=${mh + 6} onPointerDown=${on(c, 'move')} />`}
        ${box && sizer(c, mx + mw, my)}
        <g class="label" data-cue=${c.id} onPointerDown=${on(c, 'label')} onClick=${(e) => onPick?.(c, e)}>
          <rect class="label-hit" x=${x - 3} y=${y - th * h - 1} width=${w + 6} height=${th * h + 2} />
          <text fill=${col} font-size=${fs * W}>${rowsOf(rows, x, y - th * h, fs * W)}</text></g></g>`;
    })}
    ${marks.filter((m) => m.kind === 'text').map((m) => {
      const k = W / 612, lines = textLines(m), w = Math.max(7 * k, ...lines.map((l) => l.parts.reduce((n, p) => n + textWidth(p.t) * p.size * k, 0))); let tall = 0;
      const spans = lines.map((l) => { const fs = l.max * k, y = Y(m.y) + tall + 0.95 * TEXT_LINE * fs - 0.12 * fs; tall += fs * TEXT_LINE; return (l.parts.length ? l.parts : [{ t: '\u00a0' }]).map((p, i) => html`<tspan ...${i ? {} : { x: X(clamp(m.x, -mg.l, 1 + mg.r - 0.02)), y }} fill=${p.color} font-size=${(p.size || l.max) * k}>${p.t}</tspan>`); });
      const x = X(clamp(m.x, -mg.l, 1 + mg.r - 0.02));
      return html`<g key=${m.id} data-mark=${m.id} class=${'txt' + (selected === m.id ? ' sel' : '')} onPointerDown=${on(m, 'move')}>
        <rect class="txt-hit" x=${x - 3} y=${Y(m.y)} width=${w + 6} height=${tall} />
        <text font-size=${(m.size || 14) * k} fill=${m.color}>${spans}</text>${sizer(m, x + w + 3, Y(m.y) + tall)}</g>`;
    })}
    ${marks.filter((m) => m.kind === 'num').map((m) => html`<g key=${m.id} class="num" data-mark=${m.id} data-n=${m.n} onPointerDown=${on(m, 'move')}><${Bubble} x=${X(m.x)} y=${Y(m.y)} n=${m.n} look=${look} k=${W / 612} ring=${selected === m.id || (glow != null && String(glow) === String(m.n))} /></g>`)}
    ${scenes.map((m) => { const k = W / 612, y = Y(m.y), fs = 10 * k, t = `${m.end ? 'End of' : 'Start of'} ${m.name}`, w = textWidth(t, FONT, 'bold') * fs + 10 * k, x0 = X(-mg.l), x1 = X(1 + mg.r), x = x1 - w, top = m.end ? y - fs * 1.5 : y; // an end sits above its line and a start below, so the two never collide
      return html`<g key=${m.id + m.end} class=${'scene-mark' + (m.end ? ' end' : '') + (pickedScene === m.id + m.end ? ' sel' : '')} data-scene=${m.id} onPointerDown=${grabScene && ((e) => grabScene(e, m))}>
      <path d=${`M${x0} ${y} H${x1}`} stroke-width=${1.6 * k} /><rect class="hit" x=${x0} y=${y - 6} width=${x1 - x0} height="12" /><rect class="flag" x=${x} y=${top} width=${w} height=${fs * 1.5} /><text x=${x + 5 * k} y=${top + fs * 1.1} font-size=${fs}>${t}</text></g>`; })}
    ${draft && html`<rect class="draft" stroke=${draft.color} fill=${draft.color} fill-opacity=${draft.solid ? 0.4 : 0} x=${X(draft.x)} y=${Y(draft.y)} width=${draft.w * W} height=${draft.h * h} />`}
  </svg>`;
}
