// Two-step sign-in: the second step when signing in, and turning it on from the profile page.
import { html, render, useState, useEffect, Modal, ask, toast, download } from './ui.js';
import { api } from './store.js';

const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const text = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const refused = (e) => new Error(e.name === 'InvalidStateError' ? 'That key is already on this account.' : e.name === 'NotAllowedError' ? 'The key was not used in time, or it was cancelled. Try again.' : "This browser couldn't use the key.");
const noKeys = () => !window.PublicKeyCredential;
const list = (l = []) => l.map((c) => ({ ...c, id: bytes(c.id) }));
async function makeKey(o) {
  let c; try { c = await navigator.credentials.create({ publicKey: { ...o, challenge: bytes(o.challenge), user: { ...o.user, id: bytes(o.user.id) }, excludeCredentials: list(o.excludeCredentials) } }); } catch (e) { throw refused(e); }
  return { id: c.id, rawId: c.id, type: c.type, clientExtensionResults: {}, response: { clientDataJSON: text(c.response.clientDataJSON), attestationObject: text(c.response.attestationObject), transports: c.response.getTransports?.() || [] } };
}
async function useKey(o) {
  let c; try { c = await navigator.credentials.get({ publicKey: { ...o, challenge: bytes(o.challenge), allowCredentials: list(o.allowCredentials) } }); } catch (e) { throw refused(e); }
  const r = c.response; return { id: c.id, rawId: c.id, type: c.type, clientExtensionResults: {}, response: { clientDataJSON: text(r.clientDataJSON), authenticatorData: text(r.authenticatorData), signature: text(r.signature), userHandle: r.userHandle?.byteLength ? text(r.userHandle) : undefined } };
}

const CodeInput = ({ value, set, label = 'Code', recovery }) => html`<label class="field"><span>${label}</span><input autofocus required class="code-input" inputmode=${recovery ? 'text' : 'numeric'} autocomplete=${recovery ? 'off' : 'one-time-code'} maxlength="14" value=${value} onInput=${(e) => set(e.target.value)} /></label>`;

/** The second step. `step` is { token, methods } from the server. */
export function SecondStep({ step, onDone, onCancel }) {
  const [kind, setKind] = useState(''), [code, setCode] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false), m = step.methods.find((x) => x.kind === kind);
  const run = async (f) => { setBusy(true); setErr(''); try { await f(); } catch (e) { setErr(e.message); } setBusy(false); };
  const check = async (more) => onDone(await api('POST', '/login/step', { token: step.token, ...more }));
  const choose = (k) => run(async () => {
    setCode(''); if (k === 'recovery') return setKind(k);
    if (k === 'key' && noKeys()) throw new Error("This browser can't use security keys.");
    const r = await api('POST', '/login/send', { token: step.token, kind: k }); setKind(k);
    if (k === 'key') await check({ kind: k, response: await useKey(r.options) });
  });
  const name = { key: 'Use a security key', email: 'Email me a code', sms: 'Text me a code' }, others = step.methods.filter((x) => x.kind !== kind);
  return html`<main class="door"><form onSubmit=${(e) => { e.preventDefault(); run(() => check({ kind, code })); }}><img src="/icon.svg" alt="" width="44" height="44" /><h1>One more step</h1>
    <p>${kind === 'email' || kind === 'sms' ? `Type the code sent to ${m.to}.` : kind === 'recovery' ? 'Type one of the recovery codes you saved. Each works once.' : kind === 'key' ? 'Plug in or tap your security key when your browser asks.' : "Show that it's you."}</p>
    ${(kind === 'email' || kind === 'sms' || kind === 'recovery') && html`<${CodeInput} key=${kind} value=${code} set=${setCode} label=${kind === 'recovery' ? 'Recovery code' : 'Code'} recovery=${kind === 'recovery'} />`}
    ${err && html`<p class="error" role="alert">${err}</p>`}
    ${kind && kind !== 'key' && html`<button class="primary big" disabled=${busy || !code.trim()}>Sign in</button>`}${kind === 'key' && html`<button type="button" class="primary big" disabled=${busy} onClick=${() => choose('key')}>${busy ? 'Waiting for your key…' : 'Try the key again'}</button>`}
    <div class="ways">${others.map((x) => html`<button type="button" class=${kind ? 'ghost' : 'big'} disabled=${busy} onClick=${() => choose(x.kind)}>${name[x.kind]}${x.to && !kind ? html`<small>${x.to}</small>` : ''}</button>`)}${(kind === 'email' || kind === 'sms') && html`<button type="button" class="ghost" disabled=${busy} onClick=${() => choose(kind)}>Send a new code</button>`}${kind !== 'recovery' && html`<button type="button" class="ghost" disabled=${busy} onClick=${() => choose('recovery')}>Use a recovery code</button>`}<button type="button" class="ghost" onClick=${onCancel}>Back to sign in</button></div>
    <p class="hint">Lost all of these? Ask your site admin to turn off two-step sign-in for you.</p></form></main>`;
}

/** Ask for the password again before a change that matters. */
function confirmPassword() {
  return new Promise((ok) => {
    const el = document.createElement('div'); document.body.append(el); const end = (v) => { render(null, el); el.remove(); ok(v); };
    const Box = () => {
      const [pw, setPw] = useState(''), [err, setErr] = useState('');
      return html`<${Modal} title="Type your password" onClose=${() => end(false)}><form onSubmit=${async (e) => { e.preventDefault(); try { await api('POST', '/me/confirm', { password: pw }); end(true); } catch (x) { setErr(x.message); } }}><p>This keeps anyone else using this device from changing how you sign in.</p><label class="field"><span>Your password</span><input autofocus required type="password" autocomplete="current-password" value=${pw} onInput=${(e) => setPw(e.target.value)} /></label>${err && html`<p class="error" role="alert">${err}</p>`}<footer><button class="primary">Continue</button></footer></form><//>`;
    };
    render(html`<${Box} />`, el);
  });
}
async function guarded(f) { try { return await f(); } catch (e) { if (e.more?.code !== 'confirm') throw e; if (!await confirmPassword()) return null; return f(); } }

const KIND = { key: ['Security key', 'A physical key, such as a YubiKey, or this device\'s own fingerprint or face unlock.'], email: ['Email code', 'A code sent to the email you sign in with.'], sms: ['Text code', 'A code sent to your phone.'] };
export function TwoStep() {
  const [d, setD] = useState(null), [err, setErr] = useState(''), [adding, setAdding] = useState(null), [codes, setCodes] = useState(null);
  const load = () => api('GET', '/me/two-step').then(setD).catch((e) => setErr(e.status === 0 ? 'This needs a connection.' : e.message)); useEffect(() => { load(); }, []);
  const act = async (f) => { try { await guarded(f); await load(); } catch (e) { toast(e.message); } };
  async function add(kind) {
    if (kind === 'key' && noKeys()) return toast("This browser can't use security keys.");
    if (kind === 'sms') return setAdding({ kind });
    if (kind === 'email') { try { const r = await guarded(() => api('POST', '/me/two-step/start', { kind })); if (r) setAdding({ kind, ...r }); } catch (e) { toast(e.message); } return; }
    setAdding({ kind });
  }
  const drop = async (f) => { const last = d.factors.length === 1; if (await ask({ title: `Remove ${f.label}?`, body: last ? 'This turns two-step sign-in off. Only your password will be needed.' : "You won't be able to use it to sign in any more.", action: 'Remove' })) act(() => api('DELETE', '/me/two-step/' + f.id)); };
  const done = (r) => { setAdding(null); load(); if (r.codes) setCodes(r.codes); else toast('Added.'); };
  return html`<section class="two-step"><h2>Two-step sign-in</h2>${!d ? html`<p class="hint">${err || 'Loading…'}</p>` : html`<p class="hint">${d.factors.length ? 'On. After your password, you use one of these.' : 'Off. Turn it on by adding one of these, and signing in will need it as well as your password.'}</p>
      ${d.factors.length > 0 && html`<ul class="factors">${d.factors.map((f) => html`<li key=${f.id}><span><b>${KIND[f.kind][0]}</b><small>${f.label}</small></span><button class="danger-text" aria-label=${`Remove ${f.label}`} onClick=${() => drop(f)}>Remove</button></li>`)}</ul>`}
      <ul class="factors">${['key', 'email', 'sms'].filter((k) => k !== 'sms' || d.can.sms).filter((k) => k === 'key' || !d.factors.some((f) => f.kind === k)).map((k) => html`<li key=${'add' + k}><span><b>${k === 'key' && d.factors.some((f) => f.kind === k) ? 'Another security key' : KIND[k][0]}</b><small>${d.can[k] ? KIND[k][1] : 'The site admin has to connect a sending service first.'}</small></span><button disabled=${!d.can[k]} aria-label=${`Add ${KIND[k][0].toLowerCase()}`} onClick=${() => add(k)}>Add</button></li>`)}</ul>
      ${d.factors.length > 0 && html`<p class="hint">${d.codes} recovery ${d.codes === 1 ? 'code' : 'codes'} left, for when you can't use the others.</p><div class="row"><button onClick=${() => act(async () => { const r = await api('POST', '/me/two-step/codes'); setCodes(r.codes); })}>Make new recovery codes</button></div>`}`}
    ${adding && html`<${AddFactor} ...${adding} onDone=${done} onClose=${() => setAdding(null)} />`}
    ${codes && html`<${Modal} title="Save your recovery codes" onClose=${() => setCodes(null)}><p>If you lose your key or phone, one of these signs you in. Each works once. They won't be shown again.</p><pre class="codes">${codes.join('\n')}</pre><footer><button onClick=${() => navigator.clipboard.writeText(codes.join('\n')).then(() => toast('Codes copied.'), () => toast('Select the codes and copy them.'))}>Copy</button><button onClick=${() => download('SM Write recovery codes.txt', new Blob([`SM Write recovery codes. Each works once.\n\n${codes.join('\n')}\n`], { type: 'text/plain' }))}>Download</button><button class="primary" onClick=${() => setCodes(null)}>I've saved them</button></footer><//>`}</section>`;
}
function AddFactor({ kind, token: given, to: sent, onDone, onClose }) {
  const [token, setToken] = useState(given), [to, setTo] = useState(sent), [phone, setPhone] = useState(''), [label, setLabel] = useState(''), [code, setCode] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      if (kind === 'key') { const r = await guarded(() => api('POST', '/me/two-step/start', { kind })); if (r) { const response = await makeKey(r.options); return onDone(await api('POST', '/me/two-step/finish', { token: r.token, response, label })); } }
      else if (!token) { const r = await guarded(() => api('POST', '/me/two-step/start', { kind, phone })); if (r) { setToken(r.token); setTo(r.to); } }
      else { const r = await guarded(() => api('POST', '/me/two-step/finish', { token, code })); if (r) return onDone(r); }
    } catch (x) { setErr(x.message); }
    setBusy(false);
  }
  return html`<${Modal} title=${`Add ${kind === 'key' ? 'a security key' : kind === 'sms' ? 'text codes' : 'email codes'}`} onClose=${onClose}><form onSubmit=${submit}>
    ${kind === 'key' ? html`<p>Name it, press Continue, then plug in or tap the key when your browser asks.</p><label class="field"><span>Name for this key</span><input autofocus maxlength="60" placeholder="Blue YubiKey" value=${label} onInput=${(e) => setLabel(e.target.value)} /></label>`
    : !token ? html`<label class="field"><span>Phone number. Outside the US and Canada, start with + and the country code.</span><input autofocus required type="tel" autocomplete="tel" value=${phone} onInput=${(e) => setPhone(e.target.value)} /></label>`
    : html`<p>Type the code sent to ${to}.</p><${CodeInput} value=${code} set=${setCode} />`}
    ${err && html`<p class="error" role="alert">${err}</p>`}<footer><button class="primary" disabled=${busy}>${busy && kind === 'key' ? 'Waiting for your key…' : kind === 'sms' && !token ? 'Send code' : 'Continue'}</button></footer></form><//>`;
}
