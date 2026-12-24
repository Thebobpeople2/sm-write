// Everything drawn on top of a script page: cue lines and markers, highlights and added text.
// The screen and the printed prompt book both use this, so they always match.
import { html } from './ui.js';
import { cueLabel, layoutMargin, textHeight, TEXT_LINE } from './logic.js';

export const NOTE = '#5b6770', STANDBY = '#c9372c';
export const MARGIN = 0.36; // cue margin, as a share of page width
export const cueColor = (c, depts) => (c.kind === 'note' ? NOTE : depts.get(c.dept)?.color || NOTE);
export const lineColor = (c, depts) => (c.kind === 'standby' && !c.shape ? STANDBY : cueColor(c, depts));
export const paperLeft = (W, side) => (side === 'left' ? MARGIN * W : 0);
export const labelBox = (W, side) => ({ left: side === 'left' ? W * 0.008 : W * 1.012, width: W * (MARGIN - 0.02) });

export function placeLabels(cues, W, h, depts, { title = 20, line = 15, titleChar = 8, lineChar = 6.6, max = 3 } = {}) {
  const wide = labelBox(W, 'left').width - 14;
  return layoutMargin(cues.map((c) => {
    const rows = Math.ceil((cueLabel(c, depts).length + (c.joined ? 2 : 0)) * titleChar / wide) || 1;
    return { c, want: c.y * h - title * rows + 4, h: 4 + title * rows + Math.min(max, Math.ceil((c.text || '').length * lineChar / wide)) * line, rows, title };
  }), h);
}

/** `y` is the line a cue sits on (the bottom of its box or end mark), `h` how far the mark rises above it. */
export function Overlay({ labels, marks, depts, W, h, side, activeIds, doneIds, selected, grab, ghosted }) {
  const ox = paperLeft(W, side), left = side === 'left', box = labelBox(W, side), out = left ? box.left + box.width : box.left;
  const X = (x) => ox + x * W, Y = (y) => y * h, on = (rec, mode) => (grab ? (e) => grab(e, rec, mode) : undefined);
  const sizer = (rec, x, y) => grab && selected === rec.id && html`<rect class="sizer" x=${x - 5} y=${y - 5} width="10" height="10" onPointerDown=${on(rec, 'size')} />`;
  const lines = marks.filter((m) => m.kind === 'highlight'), texts = marks.filter((m) => m.kind === 'text');
  return html`<svg class=${'overlay' + (grab ? ' live' : '')} viewBox=${`0 0 ${W * (1 + MARGIN)} ${h}`}>
    ${lines.map((m) => html`<g key=${m.id}><rect data-mark=${m.id} class=${'hl' + (selected === m.id ? ' sel' : '')} x=${X(m.x)} y=${Y(m.y)} width=${m.w * W} height=${m.h * h} fill=${m.color} onPointerDown=${on(m, 'move')} />${sizer(m, X(m.x + m.w), Y(m.y + m.h))}</g>`)}
    ${labels.map(({ c, top, title, rows }) => {
      const x = X(c.x ?? 0.9), y = Y(c.y), w = (c.w || 0) * W, mh = (c.h || 0.022) * h, col = lineColor(c, depts), from = top + title * rows + 1;
      const end = c.shape === 'box' ? (left ? x : x + w) : x, elbow = left ? ox + W * 0.035 : W * 0.985;
      return html`<g key=${c.id} class=${`lead ${c.shape || 'dot'}${activeIds?.has(c.id) ? ' active' : ''}${doneIds?.has(c.id) ? ' done' : ''}`} stroke=${col}>
        <path d=${`M${out} ${from} L${elbow} ${y} H${end}`} />
        ${c.shape === 'box' && html`<rect data-handle=${c.id} class="grip" x=${x} y=${y - mh} width=${w} height=${mh} fill=${col} onPointerDown=${on(c, 'move')} />`}
        ${c.shape === 'end' && html`<path d=${`M${x} ${y} V${y - mh}`} />`}
        ${c.shape === 'end' && grab && html`<rect data-handle=${c.id} class="grip clear" x=${x - 8} y=${y - mh - 3} width="16" height=${mh + 6} onPointerDown=${on(c, 'move')} />`}
        ${!c.shape && html`<circle data-handle=${c.id} class="grip dot" cx=${x} cy=${y} r="6" fill=${cueColor(c, depts)} onPointerDown=${on(c, 'move')} />`}
        ${c.shape === 'box' && sizer(c, x + w, y)}</g>`;
    })}
    ${texts.map((m) => {
      const fs = ((m.size || 14) / 612) * W, rows = String(m.text || '').split('\n'), wide = Math.max(1, ...rows.map((r) => r.length)) * fs * 0.52, tall = textHeight(m, h / W) * h;
      return html`<g key=${m.id} data-mark=${m.id} class=${'txt' + (selected === m.id ? ' sel' : '')} onPointerDown=${on(m, 'move')}>
        ${grab && html`<rect class="txt-hit" x=${X(m.x) - 3} y=${Y(m.y)} width=${wide + 6} height=${tall} />`}
        <text font-size=${fs} fill=${m.color}>${rows.map((r, i) => html`<tspan x=${X(m.x)} y=${Y(m.y) + (i + 0.95) * TEXT_LINE * fs - fs * 0.12}>${r || '\u00a0'}</tspan>`)}</text>${sizer(m, X(m.x) + wide + 3, Y(m.y) + tall)}</g>`;
    })}
    ${ghosted && (ghosted.line
      ? html`<path class="draft" stroke=${ghosted.color} d=${`M${X(ghosted.x)} ${Y(ghosted.y)} h${ghosted.w * W}`} />`
      : html`<rect class="draft" stroke=${ghosted.color} fill=${ghosted.color} x=${X(ghosted.x)} y=${Y(ghosted.y)} width=${ghosted.w * W} height=${ghosted.h * h} />`)}
  </svg>`;
}
