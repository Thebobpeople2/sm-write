// The Check tab beside the script.
import { html, useState } from './ui.js';
import { checkCues, RULES } from './checkcues.js';
import { cueLabel, pageRef } from './logic.js';

export function CheckPanel({ store, cues, depts, first, hasDoc, edit, onOpen }) {
  const [show, setShow] = useState(false), all = checkCues(cues, depts), now = all.filter((x) => !x.ignored), old = all.filter((x) => x.ignored);
  const set = (list, on) => store.mutate(list.map((x) => ({ id: x.id, type: 'cue', patch: { ['ok:' + x.rule]: on ? x.msg : null } })));
  const row = (x, on) => { const c = cues.find((q) => q.id === x.id), name = cueLabel(c, depts); return html`<li key=${x.id + x.rule + x.msg}><button class="open" onClick=${() => onOpen(c)}><b>${name}</b><em>${hasDoc ? pageRef(c.page, first) : ''}</em><span>${x.msg}</span></button>${edit && html`<button class="ghost" aria-label=${`${on ? 'Ignore' : 'Check again'}: ${name}`} onClick=${() => set([x], on)}>${on ? 'Ignore' : 'Check again'}</button>`}</li>`; };
  return html`<div class="check-panel">${now.length ? Object.keys(RULES).map((r) => { const list = now.filter((x) => x.rule === r); return list.length > 0 && html`<section key=${r}><header><h3>${RULES[r]} <small>${list.length}</small></h3>${edit && list.length > 1 && html`<button class="ghost" aria-label=${`Ignore all: ${RULES[r]}`} onClick=${() => set(list, true)}>Ignore all</button>`}</header><ul>${list.map((x) => row(x, true))}</ul></section>`; })
    : html`<p class="hint">${cues.length ? 'Nothing to fix. The cues, numbers and standbys agree.' : 'Add cues and they are checked here.'}</p>`}
    ${old.length > 0 && html`<button class="ghost link" aria-expanded=${show} onClick=${() => setShow(!show)}>${show ? 'Hide' : 'Show'} ${old.length} ignored</button>${show && html`<ul>${old.map((x) => row(x, false))}</ul>`}`}
    ${cues.length > 0 && html`<p class="hint">Layers with no standbys at all are not checked for them. If you change a cue after ignoring it, a new problem shows up again.</p>`}</div>`;
}
