// Practice calling: the same Call screen, along with a recording if there is one. Nothing is added to the show's runs.
import { html, useState, Modal, toast, pickFile } from './ui.js';
import { clock, practiceRows } from './logic.js';

const media = (f) => /^(audio|video)\//.test(f.mime || '');
export function PracticeSetup({ store, onPick, onClose }) {
  const by = new Map([...store.list('folder'), ...store.list('file')].map((x) => [x.id, x]));
  const shut = (f) => { for (let x = f, n = 0; x && n < 50; x = by.get(x.parent), n++) if (x.locked) return true; return false; };
  const files = store.list('file').filter((f) => media(f) && !shut(f)).sort((a, b) => (a.name || '').localeCompare(b.name || '')), [id, setId] = useState(files[0]?.id);
  async function choose() { const f = await pickFile('audio/*,video/*'); if (f) onPick({ url: URL.createObjectURL(f), name: f.name, video: f.type.startsWith('video/') }); }
  return html`<${Modal} title="Practice calling" onClose=${onClose}><p>Call the show for practice. No report is made, and nobody following along sees it. Add a recording of the show to call along with it.</p>
    <div class="choices"><button onClick=${choose}><b>Choose a recording</b><small>Sound or video from this device. It stays on this device and isn't uploaded.</small></button><button onClick=${() => onPick({})}><b>Practice without a recording</b><small>Call at your own pace.</small></button></div>
    ${files.length > 0 && html`<h3>From the Files tab</h3><div class="row pick-rec"><select aria-label="Recording from the Files tab" value=${id} onChange=${(e) => setId(e.target.value)}>${files.map((f) => html`<option value=${f.id}>${f.name}</option>`)}</select><button onClick=${() => { const f = by.get(id) || files[0]; onPick({ url: `/api/shows/${store.id}/drive/${f.id}`, name: f.name, video: f.mime.startsWith('video/') }); }}>Use this</button></div>`}<//>`;
}

export function Recording({ rec, innerRef, onSeeked, onFail }) {
  const p = { ref: innerRef, src: rec.url, controls: true, preload: 'auto', onSeeked, onError: () => { toast("This browser can't play that recording. Try an MP3, M4A or MP4."); onFail(); } };
  const jump = (s) => { const m = innerRef.current; m.currentTime = Math.max(0, m.currentTime + s); };
  return html`<div class="rec">${rec.video ? html`<video playsinline ...${p}></video>` : html`<audio ...${p}></audio>`}<div class="row"><span>${rec.name}</span><button onClick=${() => jump(-10)}>Back 10 seconds</button></div></div>`;
}

export function PracticeResult({ store, rec, run, steps, label, onClose }) {
  const g = store.show.guide, guide = rec.name && g?.name === rec.name ? g : null, rows = practiceRows(run, steps, guide?.secs);
  const near = rows.filter((r) => r.diff != null && Math.abs(r.diff) <= 1).length, of = rows.filter((r) => r.right != null).length;
  const say = (r) => (r.secs == null ? 'Not called' : r.diff == null ? '' : Math.abs(r.diff) <= 1 ? 'On time' : `${Math.abs(r.diff).toFixed(1)} s ${r.diff < 0 ? 'early' : 'late'}`);
  const keep = () => { store.mutate([{ id: store.id, type: 'show', patch: { guide: { name: rec.name, secs: Object.fromEntries(rows.filter((r) => r.secs != null).map((r) => [r.id, r.secs])) } } }]); toast('Saved as the right times. The next practice with this recording is checked against them.'); onClose(); };
  return html`<${Modal} wide title="How the practice went" onClose=${onClose}>
    <p>${guide ? `${near} of ${of} calls were within 1 second of the right time.` : rec.name ? (store.canEdit ? 'If these calls were right, save them as the right times. After that, every practice with this recording shows how early or late each call was.' : 'No right times are saved for this recording yet. Someone who can edit the show can save theirs.') : 'Without a recording there is nothing to check the timing against, so these are just your times.'}</p>
    <div class="report"><table><thead><tr><th>Time</th><th>Call</th>${guide && html`<th>Right time</th><th></th>`}</tr></thead><tbody>${rows.map((r) => html`<tr key=${r.id} class=${r.kind}><td>${r.secs == null ? '' : clock(r.secs * 1000)}</td><td>${label(r.step)}</td>${guide && html`<td>${r.right == null ? '' : clock(r.right * 1000)}</td><td class=${r.right != null && (r.secs == null || Math.abs(r.diff) > 1) ? 'off' : ''}>${r.right == null ? '' : say(r)}</td>`}</tr>`)}</tbody></table></div>
    <footer>${rec.name && store.canEdit && rows.some((r) => r.secs != null) && html`<button onClick=${keep}>${guide ? 'Replace the right times with these' : 'Save as the right times'}</button>`}<button class="primary" onClick=${onClose}>Practice again</button></footer><//>`;
}
