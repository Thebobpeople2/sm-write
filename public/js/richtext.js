// Typing on the script page, with colour and size for whatever part of the text is selected.
import { html, useState, useRef, useLayoutEffect } from './ui.js';
import { gather, restyle, textLines } from './logic.js';

/** Read the box back as plain text and styles. Browsers put line breaks in as \n, <br> or <div>. */
function read(root) {
  let text = ''; const st = [];
  const add = (t, s) => { for (let i = 0; i < t.length; i++) st.push(s); text += t; };
  (function walk(node, s) {
    for (const n of node.childNodes) {
      if (n.nodeType === 3) add(n.data.replace(/\r/g, ''), s);
      else if (n.nodeName === 'BR') add('\n', s);
      else if (n.nodeType === 1) {
        if (/^(DIV|P)$/.test(n.nodeName) && text && !text.endsWith('\n')) add('\n', s);
        walk(n, { color: n.dataset.c || s.color, size: Number(n.dataset.s) || s.size });
      }
    }
  })(root, {});
  return { text, fmt: gather(st) };
}
function write(root, { text, fmt }, scale) {
  root.replaceChildren(); let at = 0;
  const put = (t, f) => { if (!t) return; if (!f) return root.append(t); const n = document.createElement('span'); n.textContent = t; if (f.color) { n.dataset.c = f.color; n.style.color = f.color; } if (f.size) { n.dataset.s = f.size; n.style.fontSize = f.size * scale + 'px'; } root.append(n); };
  for (const f of fmt || []) { put(text.slice(at, f.s)); put(text.slice(f.s, f.e), f); at = f.e; }
  put(text.slice(at));
}
const offset = (root, node, off) => { const r = document.createRange(); r.selectNodeContents(root); r.setEnd(node, off); return read(r.cloneContents()).text.length; };
function select(root, s, e) {
  const find = (n) => { const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let t, last; while ((t = w.nextNode())) { if (n <= t.length) return [t, n]; n -= t.length; last = t; } return last ? [last, last.length] : [root, 0]; };
  const r = document.createRange(); r.setStart(...find(s)); r.setEnd(...find(e)); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
}

export function RichText({ mark, left, top, scale, pageWidth, colors, onDone }) {
  const ref = useRef(), last = useRef(null), done = useRef(false), cb = useRef(); cb.current = onDone;
  const base = mark.size || 14, [now, setNow] = useState({ size: base, color: mark.color, part: false });
  const end = (save) => {
    if (done.current) return; done.current = true;
    if (!save) return cb.current(null);
    const { text, fmt } = read(ref.current), t = text.trimEnd();
    cb.current({ text: t, fmt: fmt.filter((f) => f.s < t.length).map((f) => ({ ...f, e: Math.min(f.e, t.length) })) });
  };
  /** The selected stretch, or the whole box when nothing is selected. */
  const range = () => { const sel = getSelection(), len = read(ref.current).text.length; if (!sel.rangeCount || !ref.current.contains(sel.anchorNode)) return last.current || [0, len, false]; const r = sel.getRangeAt(0), s = offset(ref.current, r.startContainer, r.startOffset), e = offset(ref.current, r.endContainer, r.endOffset); return s === e ? [0, len, false] : [s, e, !(s === 0 && e >= len)]; };
  function look() {
    if (!ref.current) return;
    const r = range(), { text, fmt } = read(ref.current), f = fmt.find((x) => x.s <= r[0] && x.e > r[0]); last.current = r;
    setNow({ size: f?.size || base, color: f?.color || mark.color, part: r[2] });
  }
  useLayoutEffect(() => {
    const el = ref.current; write(el, mark, scale);
    try { el.contentEditable = 'plaintext-only'; } catch { el.contentEditable = 'true'; }
    el.focus({ preventScroll: true }); select(el, 0, (mark.text || '').length); look();
    document.addEventListener('selectionchange', look); return () => document.removeEventListener('selectionchange', look);
  }, []);
  function style(change) {
    const [s, e] = range(), v = read(ref.current);
    write(ref.current, { text: v.text, fmt: restyle(v.text.length, v.fmt, s, e, change) }, scale);
    ref.current.focus({ preventScroll: true }); select(ref.current, s, e); look();
  }
  const grow = (d) => style((x) => { const n = x.size || base; return { size: Math.min(300, Math.max(4, n + d * (n + (d < 0 ? -1 : 0) >= 24 ? 4 : 1))) }; });
  const hold = (e) => { e.preventDefault(); e.stopPropagation(); }, tall = textLines(mark).reduce((n, l) => n + l.max * 1.25, 0) * scale;
  return html`<div class="rich-bar" role="toolbar" aria-label="Style the selected text" style=${{ left: Math.max(4, Math.min(left, pageWidth - 408)) + 'px', top: (top > 84 ? top - 8 : top + tall + 12) + 'px', transform: top > 84 ? 'translateY(-100%)' : 'none' }} onPointerDown=${hold} onMouseDown=${hold} onDblClick=${hold}>
      <div class="swatches">${colors.map((c) => html`<button type="button" aria-label=${'Text colour ' + c} aria-pressed=${c === now.color?.toLowerCase()} style=${{ background: c }} onClick=${() => style(() => ({ color: c }))}></button>`)}</div>
      <button type="button" aria-label="Smaller text" onClick=${() => grow(-1)}>A−</button><b>${now.size}</b><button type="button" aria-label="Larger text" onClick=${() => grow(1)}>A+</button><button type="button" onClick=${() => end(true)}>Done</button>
      <small>${now.part ? 'Changes the selected words' : 'Changes all of it. Select words to change only those.'}</small></div>
    <div ref=${ref} class="inline-words rich" role="textbox" aria-multiline="true" aria-label="Words on the script" spellcheck="false" style=${{ left: left + 'px', top: top + 'px', fontSize: base * scale + 'px', color: mark.color }}
      onPointerDown=${(e) => e.stopPropagation()} onDblClick=${(e) => e.stopPropagation()} onBlur=${() => end(true)}
      onPaste=${(e) => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n')); }}
      onKeyDown=${(e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); end(true); } if (e.key === 'Escape') end(false); }}></div>`;
}
