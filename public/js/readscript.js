// The script link: the script's pages for someone without an account, and nothing else about the show.
import { html, useState, useEffect, useRef } from './ui.js';
import { api } from './store.js';
import { readDoc } from './doc.js';
import { Page, usePageWidth } from './script.js';
import { pageTotal } from './overlay.js';
import { byPlace, pageName, sceneMarks, numLook } from './logic.js';

export function PublicScript({ token }) {
  const [d, setD] = useState(null), [doc, setDoc] = useState(null), [err, setErr] = useState(''), [zoom, setZoom] = useState(1), [now, setNow] = useState(1), box = useRef(), base = '/public-script/' + encodeURIComponent(token);
  const load = () => api('GET', base).then((r) => { setD(r); setErr(''); document.title = `${r.title} script`; }).catch((e) => { if (e.status === 404) setD(null); setErr(e.message); });
  useEffect(() => { load(); const f = () => document.visibilityState === 'visible' && load(); document.addEventListener('visibilitychange', f); return () => document.removeEventListener('visibilitychange', f); }, [token]);
  const file = d?.script?.fileId;
  useEffect(() => { let live = true; setDoc(null); if (file) api('GET', base + '/file', null, { raw: true }).then((b) => readDoc(b, d.script.format)).then((x) => live && setDoc(x)).catch((e) => live && setErr(e.message)); return () => { live = false; }; }, [file]);
  const mg = d?.margins || { l: 0, r: 0 }, width = usePageWidth(box, pageTotal(mg), zoom, [!!doc]), first = d?.script?.firstPage || 1;
  const go = (n) => { const el = box.current?.querySelector(`[data-page="${n}"]`); if (el) box.current.scrollTo({ top: el.offsetTop - 12 }); };
  useEffect(() => { if (doc && width) go(first); }, [doc, !!width]);
  const onScroll = (e) => { const s = e.currentTarget, mid = s.scrollTop + s.clientHeight / 3; let n = 1; for (const el of s.children) if (el.offsetTop <= mid) n = Number(el.dataset.page); else break; setNow(n); };
  if (err && !d) return html`<main class="door"><div><h1>This script didn't open</h1><p>${err}</p><button onClick=${load}>Try again</button></div></main>`;
  if (!d) return null;
  const depts = new Map(d.depts.map((x) => [x.id, x])), cues = d.cues.slice().sort(byPlace), lines = sceneMarks(d.scenes);
  return html`<div class="public reader"><header class="bar"><img src="/icon.svg" alt="" width="26" height="26" /><b class="title grow">${d.title}</b>${doc && html`<select aria-label="Go to page" value=${now} onChange=${(e) => go(Number(e.target.value))}>${doc.ratios.map((_, i) => html`<option value=${i + 1}>${pageName(i + 1, first)}</option>`)}</select><button aria-label="Zoom out" onClick=${() => setZoom(Math.max(0.6, zoom - 0.2))}>−</button><button aria-label="Zoom in" onClick=${() => setZoom(Math.min(3, zoom + 0.2))}>+</button>`}</header>
    ${doc ? html`<div class="pages" ref=${box} onScroll=${onScroll}>${width > 0 && doc.ratios.map((_, i) => html`<${Page} key=${file + i} doc=${doc} n=${i + 1} width=${width} mg=${mg} depts=${depts} cues=${cues.filter((c) => c.page === i + 1)} marks=${d.marks.filter((m) => m.page === i + 1)} scenes=${lines.filter((m) => m.page === i + 1)} look=${numLook(d)} />`)}</div>` : html`<div class="empty"><p>${err || (d.script ? 'Opening the script…' : 'There is no script yet.')}</p></div>`}</div>`;
}
