import { autoSave } from './backups.js';
import { html, render, useState, useEffect, useStore, Field, Modal, ask, toast, pickFile } from './ui.js';
import { api, openLocal, wipeLocal, localShows, showCards, refreshShowList, createShow, openShow, closeAll, unsyncedCount, getClientId } from './store.js';
import { Charts } from './charts.js';
import { Script } from './script.js';
import { Call } from './call.js';
import { Todo, useTeam } from './checklist.js';
import { Team, restore, copyExample } from './team.js';
import { Drive, PublicFiles } from './drive.js';
import { ShowSettings, LeaveShow, Poster, runDates } from './settings.js';
import { Avatar, ProfilePage, applyColor, dmWith } from './profile.js';
import { AdminPage, DEFAULT_HOLD } from './admin.js';
import { renewPush, stopPush } from './notify.js';
import { PublicScript } from './readscript.js';
import { PublicDetails } from './details.js';
import { PhonePanel } from './lock.js';
import { ChatLink, ChatPage, resetChat } from './chat.js';
import { PrintDialog } from './print.js';
import { sampleOps } from './sample.js';
import { uid, DEFAULT_DEPTS } from './logic.js';

const go = (h) => { location.hash = h; };
const saved = () => { try { return JSON.parse(localStorage.getItem('pc-user')); } catch { return null; } };
function useRoute() {
  const read = () => location.hash.replace(/^#\/?/, '').split('/'), [r, set] = useState(read());
  useEffect(() => { const f = () => set(read()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  return r;
}

function Account({ mode, onDone, token, invite, onSwitch, onMode, signup }) {
  const [f, setF] = useState({ email: '', name: '', password: '' }), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const make = mode === 'setup' || mode === 'join' || mode === 'signup', input = (k, label, type, auto) => html`<label class="field"><span>${label}</span><input required type=${type} autocomplete=${auto} minlength=${k === 'password' && mode !== 'login' ? 8 : undefined} value=${f[k]} onInput=${(e) => setF({ ...f, [k]: e.target.value })} /></label>`;
  async function submit(e) {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const url = { setup: '/setup', login: '/login', signup: '/signup', join: '/invite/' + token, reset: '/reset/' + token }[mode];
      await onDone(await api('POST', url, f));
    } catch (x) { setErr(x.message); setBusy(false); }
  }
  return html`<main class="door"><form onSubmit=${submit}><img src="/icon.svg" alt="" width="44" height="44" />
    <h1>${{ setup: 'Set up SM Write', login: 'SM Write', signup: 'Create an account', join: `Join ${invite?.title}`, reset: 'Choose a new password' }[mode]}</h1>
    <p>${{ setup: 'You are the first person here, so this account owns the site and is its admin.', login: 'Sign in to open your shows.', signup: 'Start your own shows, or join one with an invite link.', join: `You've been invited${invite?.role ? ` as ${invite.role}` : ''}. Create an account to continue.`, reset: 'You will be signed in with it straight away.' }[mode]}</p>
    ${make && input('name', 'Your name', 'text', 'name')}${mode !== 'reset' && input('email', 'Email', 'email', 'email')}${input('password', mode === 'login' ? 'Password' : 'Password (at least 8 characters)', 'password', mode === 'login' ? 'current-password' : 'new-password')}
    ${err && html`<p class="error" role="alert">${err}</p>`}<button class="primary big" disabled=${busy}>${{ setup: 'Create admin account', login: 'Sign in', signup: 'Create account', join: 'Create account and join', reset: 'Save password' }[mode]}</button>
    ${mode === 'join' && html`<button type="button" class="ghost" onClick=${onSwitch}>I already have an account</button>`}
    ${mode === 'login' && signup && onMode && html`<button type="button" class="big" onClick=${() => onMode('signup')}>Create an account</button>`}${mode === 'signup' && html`<button type="button" class="ghost" onClick=${() => onMode('login')}>I already have an account</button>`}
    ${mode === 'login' && html`<p class="hint">Forgot your password? Ask your site admin for a reset link.</p>`}</form></main>`;
}

/** All that someone suspended can see. */
function Held({ held, setHeld, retry, signOut }) {
  const [t, setT] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  useEffect(() => { const i = setInterval(() => document.visibilityState === 'visible' && api('GET', '/me').then((me) => (me.held ? setHeld(me.held) : retry())).catch(() => {}), 15000); return () => clearInterval(i); }, []);
  async function appeal(e) { e.preventDefault(); if (!t.trim()) return; setBusy(true); setErr(''); try { setHeld((await api('POST', '/appeal', { body: t.trim() })).held); } catch (x) { setErr(x.message); } setBusy(false); }
  return html`<div class="home"><header class="bar"><span class="home-link"><img src="/icon.svg" alt="" width="26" height="26" /><b>SM Write</b></span><span class="grow"></span>${held.name && html`<span class="as">${held.name}</span>`}<button onClick=${signOut}>Sign out</button></header>
    <main class="page-body held"><h1>Your account is suspended</h1><p class="why" role="alert">${held.message || DEFAULT_HOLD}</p>
    ${held.appeal === 'pending' ? html`<h2>Appeal sent</h2><p>The site owner has your message. This page opens your account again if they approve it.</p>` : held.appeal === 'rejected' ? html`<h2>Appeal rejected</h2><p>The site owner read your appeal and is keeping the suspension.</p>`
      : html`<h2>Appeal</h2><form onSubmit=${appeal}><label class="field"><span>Tell the site owner why you should be let back in. You can send this once.</span><textarea required rows="5" maxlength="1000" value=${t} onInput=${(e) => setT(e.target.value)}></textarea></label>${err && html`<p class="error" role="alert">${err}</p>`}<button class="primary" disabled=${busy || !t.trim()}>Send appeal</button></form>`}</main></div>`;
}
const Me = ({ user }) => html`<a class="me" href="#/me" aria-label="Your profile"><${Avatar} person=${user} size=${30} /></a>`;
const TopBar = ({ user }) => html`<header class="bar"><a class="home-link" href="#/"><img src="/icon.svg" alt="" width="26" height="26" /><b>SM Write</b></a><span class="grow"></span>${user.isAdmin && html`<a class="chat-link" href="#/admin">Admin panel</a>`}<${ChatLink} /><${Me} user=${user} /></header>`;

function Home({ user, signedOut, signIn, onOut }) {
  const [shows, setShows] = useState(null), [offline, setOffline] = useState(false), [making, setMaking] = useState(false), [title, setTitle] = useState(''), [example, setExample] = useState(null), [copying, setCopying] = useState(false), [notice, setNotice] = useState('');
  useEffect(() => { if (!signedOut) api('GET', '/notice').then((r) => setNotice(r.text)).catch(() => {}); }, [signedOut]);
  useEffect(() => { if (!signedOut) api('GET', '/example').then((r) => setExample(r.title)).catch(() => {}); }, [signedOut]);
  const load = async () => setShows((await showCards()).sort((a, b) => (a.sort ?? -1) - (b.sort ?? -1)));
  useEffect(() => {
    let live = true;
    (async () => {
      await load();
      try {
        await refreshShowList(); if (!live) return; setOffline(false); await load();
        // Bring every show up to date on this device, so any of them opens without a connection.
        for (const s of await localShows()) { if (!live) return; await (await openShow(s.id))?.sync(); }
        if (live) await load();
      } catch (e) { if (live) { if (e.status === 401) onOut(); else setOffline(true); } }
    })();
    return () => { live = false; };
  }, [signedOut]);
  const depts = () => DEFAULT_DEPTS.map((d, i) => ({ id: uid(), type: 'dept', patch: { ...d, order: i + 1 } }));
  async function create(e) { e.preventDefault(); if (!title.trim()) return; const s = await createShow(title.trim(), depts); s.sync(); go(`/show/${s.id}/script`); }
  async function sample() { const d = depts(), s = await createShow('The Last Ferry (example)', () => d); s.mutate(await sampleOps(s.id, d.map((x) => ({ id: x.id, code: x.patch.code }))), { undo: false }); await s.flush(); s.sync(); go(`/show/${s.id}/script`); }
  async function openExample() { setCopying(true); try { const s = await copyExample(); s.sync(); go(`/show/${s.id}/script`); } catch (e) { toast(e.message); setCopying(false); } }
  async function bring() { const f = await pickFile('.smwrite,.promptcorner,application/json'); if (!f) return; try { const s = await restore(f); s.sync(); go(`/show/${s.id}/script`); } catch (e) { toast(e.message); } }
  return html`<div class="home"><${TopBar} user=${user} />
    ${signedOut && html`<div class="banner">You've been signed out. Your work is still on this device. <button onClick=${signIn}>Sign in to sync</button></div>`}
    ${notice && html`<div class="banner" role="status">${notice}</div>`}
    <main><div class="home-head"><h1>Shows</h1><button onClick=${bring}>Restore a backup</button><button class="primary" onClick=${() => setMaking(true)}>New show</button></div>
    ${offline && html`<p class="hint">You're offline. These shows are stored on this device and will sync when you reconnect.</p>`}
    ${shows && (shows.length ? html`<ul class="shows">${shows.map((s) => html`<li key=${s.id}><a href=${`#/show/${s.id}/script`}><${Poster} showId=${s.id} show=${s.show} /><div class="info"><b>${s.show.title}</b>${s.show.theatre && html`<span>${s.show.theatre}</span>`}${s.show.director && html`<span>Directed by ${s.show.director}</span>`}${runDates(s.show) && html`<span>${runDates(s.show)}</span>`}</div></a><footer><small>${s.role === 'owner' ? 'Owner' : s.names?.join(', ') || 'No role yet'}</small>${(s.role === 'owner' || s.can?.settings > 0 || s.can?.todo > 1) && html`<a class="settings-link" href=${`#/show/${s.id}/settings`} aria-label=${`Settings for ${s.show.title}`}>Settings</a>`}</footer></li>`)}</ul>` : html`<div class="empty"><h2>Start your first show</h2><p>Or open the example, with cues and charts already in place.</p><div class="row"><button class="primary" onClick=${() => setMaking(true)}>New show</button>${example && html`<button disabled=${copying} onClick=${openExample}>${copying ? 'Copying…' : `Open ${example}`}</button>`}<button onClick=${sample}>Open the example</button></div></div>`)}
    ${shows?.length > 0 && html`<div class="row">${example && html`<button class="ghost" disabled=${copying} onClick=${openExample}>${copying ? 'Copying…' : `Add the example: ${example}`}</button>`}<button class="ghost" onClick=${sample}>Add the ${example ? 'short ' : ''}example show</button></div>`}</main>
    ${making && html`<${Modal} title="New show" onClose=${() => setMaking(false)}><form onSubmit=${create}><label class="field"><span>Title</span><input autofocus required maxlength="120" value=${title} onInput=${(e) => setTitle(e.target.value)} /></label><footer><button class="primary">Create show</button></footer></form><//>`}</div>`;
}

const STATUS = { saved: 'Saved', saving: 'Saving…', offline: 'Offline. Saved on this device', signedout: 'Signed out. Saved on this device' };
function ShowPage({ id, tab, chartId, item, user, signIn }) {
  const [store, setStore] = useState(undefined);
  useEffect(() => { let live = true; (async () => { let s = await openShow(id); if (!s) { await refreshShowList().catch(() => {}); s = await openShow(id); } if (live) setStore(s); })(); return () => { live = false; }; }, [id]);
  if (store === undefined) return null;
  if (!store) return html`<div class="empty"><h2>This show isn't on this device</h2><p>It may have been deleted, or you may need a connection to open it the first time.</p><a href="#/">Back to shows</a></div>`;
  return html`<${Loaded} key=${id} ...${{ store, tab, chartId, item, user, signIn }} />`;
}
function Loaded({ store, tab: asked, chartId, item, user, signIn }) {
  useStore(store); const team = useTeam(store, asked + store.role + Object.values(store.can).join(''));
  const [printing, setPrinting] = useState(false), [chart, setChart] = useState(null);
  // Following a run on the Call tab: ask more often, so this screen keeps up with the one that is calling.
  const following = asked === 'call' && store.sees('call') && store.list('run').some((r) => !r.endedAt && r.device !== getClientId());
  const calling = asked === 'call' && store.sees('call'), paired = calling && (store.others.length > 0 || store.list('run').some((r) => !r.endedAt));
  useEffect(() => { if (!calling) return; store.here = true; return () => { store.here = false; store.sync(); }; }, [store, calling]);
  useEffect(() => {
    const f = () => { if (document.visibilityState === 'visible' && store.status.state !== 'signedout') store.sync(); };
    store.sync(); const t = setInterval(f, following ? 1000 : paired ? 2000 : 4000);
    addEventListener('online', f); addEventListener('focus', f);
    return () => { clearInterval(t); removeEventListener('online', f); removeEventListener('focus', f); };
  }, [store, following, paired, calling]);
  useEffect(() => { const f = (e) => toast(e.detail); addEventListener('pc-refused', f); return () => removeEventListener('pc-refused', f); }, []);
  useEffect(() => { const t = setTimeout(() => autoSave(store), 6000); return () => clearTimeout(t); }, [store]);
  useEffect(() => {
    const f = (e) => {
      if (!(e.ctrlKey || e.metaKey) || /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
      const k = e.key.toLowerCase();
      if (k === 'z') { e.preventDefault(); e.shiftKey ? store.redo() : store.undo(); } else if (k === 'y') { e.preventDefault(); store.redo(); }
    };
    addEventListener('keydown', f); return () => removeEventListener('keydown', f);
  }, [store]);
  useEffect(() => { document.title = `${store.show.title} · SM Write`; return () => { document.title = 'SM Write'; }; }, [store.show.title]);
  if (store.gone) return html`<div class="empty"><h2>You no longer have access to this show</h2><p>It was deleted, or an owner removed you.</p><a href="#/">Back to shows</a></div>`;
  const st = store.status, base = `#/show/${store.id}/`, sees = (a) => store.sees(a);
  // Each tab is there for those whose roles let them see it.
  const tabs = [['script', 'Script', sees('script')], ['charts', 'Charts', sees('charts')], ['call', 'Call', sees('call')], ['todo', 'To-Do', sees('todo')], ['files', 'Files', sees('files')], ['team', 'Team', sees('team')], ['settings', 'Settings', sees('settings') || store.can.todo > 1]].filter((t) => t[2]);
  const tab = tabs.some(([k]) => k === asked) ? asked : tabs[0]?.[0], leave = () => go('/');
  if (!tab) return html`<div class="home"><${TopBar} user=${user} /><main class="page-body no-role"><h1>${store.show.title || store.title}</h1><p>You don't have a role on this show yet, so there is nothing to see. Ask the Stage Manager for one. This page opens the show as soon as you have it.</p><div class="row">${team.sm && team.sm !== user.id && html`<a class="button primary" href=${dmWith(user.id, team.sm)}>Message the Stage Manager</a>`}<a class="button" href="#/">Back to shows</a></div><${LeaveShow} ...${{ store, user, leave }} /></main></div>`;
  return html`<div class=${'show tab-' + tab}><header class="bar"><a class="home-link" href="#/" aria-label="All shows"><img src="/icon.svg" alt="" width="26" height="26" /></a><b class="title">${store.show.title}</b>
    <nav>${tabs.map(([k, l]) => html`<a href=${base + k} aria-current=${tab === k ? 'page' : undefined}>${l}</a>`)}</nav>
    <span class=${'status ' + st.state} role="status" title=${st.error || ''}>${st.state === 'error' ? st.error : STATUS[st.state]}</span>
    ${st.state === 'signedout' && html`<button onClick=${signIn}>Sign in</button>`}
    ${store.canEdit && tab !== 'team' ? html`<button class="ghost" title="Undo (Ctrl+Z)" disabled=${!store.undoStack.length} onClick=${() => store.undo()}>Undo</button><button class="ghost wide-only" title="Redo (Ctrl+Shift+Z)" disabled=${!store.redoStack.length} onClick=${() => store.redo()}>Redo</button>` : ''}${['script', 'charts', 'files'].includes(tab) && !store.as(tab).canEdit && html`<span class="tag">View only</span>`}
    ${(sees('script') || sees('charts')) && html`<button class="ghost wide-only" onClick=${() => setPrinting(true)}>Print</button>`}<${ChatLink} /><${Me} user=${user} /></header>
    ${tab === 'charts' ? html`<${Charts} store=${store.as('charts')} chartId=${chart} setChartId=${setChart} />` : tab === 'call' ? html`<${Call} store=${store.as('call')} user=${user} team=${team} />` : tab === 'todo' ? html`<${Todo} store=${store.as('todo')} user=${user} team=${team} />` : tab === 'files' ? html`<${Drive} store=${store.as('files')} user=${user} />` : tab === 'settings' ? html`<${ShowSettings} store=${store} user=${user} team=${team} at=${chartId} item=${item} leave=${() => go('/')} />` : tab === 'team' ? html`<${Team} store=${store} user=${user} leave=${() => go('/')} />`
    : html`<${Script} store=${store.as('script')} onDownload=${() => setPrinting(true)} openChart=${(c) => { setChart(c); go(`/show/${store.id}/charts`); }} />`}
    ${printing && html`<${PrintDialog} store=${store} onClose=${() => setPrinting(false)} />`}</div>`;
}

function App() {
  const route = useRoute(), [st, setSt] = useState({ phase: 'boot' });
  async function enter(user, showId) {
    const old = saved();
    if (old && old.id !== user.id) { closeAll(); resetChat(); }
    localStorage.setItem('pc-user', JSON.stringify(user));
    await openLocal(user.id);
    setSt({ phase: 'in', user }); renewPush();
    if (showId) { await refreshShowList().catch(() => {}); go(`/show/${showId}/script`); }
    else if (/^#\/(reset|join)/.test(location.hash)) go('/');
  }
  /** Sign-in is finished: into the app, or to the reason they can't use it. */
  const arrive = (r, showId) => (r.held ? hold(r.held) : enter(r.user, showId));
  const hold = (h) => { closeAll(); try { h ? localStorage.setItem('pc-held', JSON.stringify(h)) : localStorage.removeItem('pc-held'); } catch { /* the server says so again next time */ } setSt((s) => ({ ...s, phase: h ? 'held' : 'boot', held: h })); };
  useEffect(() => { const f = (e) => hold(e.detail); addEventListener('pc-held', f); return () => removeEventListener('pc-held', f); }, []);
  async function boot() {
    const u = saved(); let was = null; try { was = JSON.parse(localStorage.getItem('pc-held')); } catch { /* not suspended */ }
    if (was) {
      try { if (u) await openLocal(u.id); const me = await api('GET', '/me'); if (me.held) return hold(me.held); hold(null); } catch { return setSt({ phase: 'held', held: was }); }
    }
    if (u) { try { await openLocal(u.id); setSt({ phase: 'in', user: u }); } catch { setSt({ phase: 'nostorage' }); return; } }
    try {
      const me = await api('GET', '/me');
      if (me.held) return hold(me.held);
      if (me.user) { if (!u || me.user.id !== u.id) await enter(me.user); else { localStorage.setItem('pc-user', JSON.stringify(me.user)); setSt({ phase: 'in', user: me.user }); renewPush(); } }
      else if (!u) setSt({ phase: me.needsSetup ? 'setup' : 'login', signup: me.signup });
      else setSt({ phase: 'in', user: u, signedOut: true, signup: me.signup });
    } catch (e) { if (!u) setSt({ phase: 'offline', message: e.message }); }
  }
  useEffect(() => { boot(); }, []);
  const [invite, setInvite] = useState(null), joining = route[0] === 'join' && route[1];
  useEffect(() => { if (joining) { setInvite(null); api('GET', '/invite/' + joining).then(setInvite).catch((e) => setInvite({ error: e.message })); } }, [joining]);
  async function signOut() {
    const n = await unsyncedCount().catch(() => 0);
    if (n && !await ask({ title: "Some work hasn't synced", body: 'Signing out clears this device, and changes made offline would be lost. Reconnect and wait for “Saved” first.', action: 'Sign out and lose changes' })) return;
    if (navigator.onLine) await Promise.race([stopPush().catch(() => {}), new Promise((ok) => setTimeout(ok, 3000))]);
    try { await api('POST', '/logout'); } catch { return toast("You're offline. Sign out when you have a connection."); }
    setSt({ phase: 'boot' }); await new Promise((ok) => setTimeout(ok, 50)); // close every page first, so nothing reads what is being cleared
    closeAll(); await wipeLocal(); localStorage.removeItem('pc-user'); localStorage.removeItem('pc-held'); location.hash = '/'; location.reload();
  }
  const signIn = () => setSt((s) => ({ ...s, phase: 'login' }));
  useEffect(() => applyColor(st.user), [st.user?.profile?.color]);
  const onUser = (user) => { localStorage.setItem('pc-user', JSON.stringify(user)); setSt((s) => ({ ...s, user })); };
  if (st.phase === 'boot') return null;
  if (st.phase === 'held') return html`<${Held} held=${st.held} setHeld=${hold} retry=${boot} signOut=${signOut} />`;
  if (route[0] === 'reset') return html`<${Account} mode="reset" token=${route[1]} onDone=${(r) => arrive(r)} />`;
  if (joining && st.phase !== 'setup') {
    if (!invite) return null;
    if (invite.error) return html`<main class="door"><div><h1>This invite didn't open</h1><p>${invite.error}</p><a href="#/">Go to SM Write</a></div></main>`;
    if (st.phase === 'in' && !st.signedOut) return html`<main class="door"><div><h1>Join ${invite.title}</h1><p>You're signed in as ${st.user.name}.</p><button class="primary big" onClick=${() => api('POST', '/invite/' + joining).then((r) => enter(r.user, r.showId)).catch((e) => toast(e.message))}>Join show</button></div></main>`;
    if (st.haveAccount || st.signedOut) return html`<${Account} key="l" mode="login" onDone=${async (r) => { if (r.held) return hold(r.held); const j = await api('POST', '/invite/' + joining); await enter(r.user, j.showId); }} />`;
    return html`<${Account} key="j" mode="join" token=${joining} invite=${invite} onSwitch=${() => setSt({ ...st, haveAccount: true })} onDone=${(r) => arrive(r, r.showId)} />`;
  }
  if (['setup', 'login', 'signup'].includes(st.phase)) return html`<${Account} key=${st.phase} mode=${st.phase} signup=${st.signup} onMode=${(phase) => setSt({ ...st, phase })} onDone=${(r) => arrive(r)} />`;
  if (st.phase === 'offline') return html`<main class="door"><div><h1>Can't connect</h1><p>${st.message}</p><p class="hint">Sign in once on this device while online. After that, your shows open without a connection.</p><button class="primary" onClick=${boot}>Try again</button></div></main>`;
  if (st.phase === 'nostorage') return html`<main class="door"><div><h1>This browser is blocking storage</h1><p>SM Write keeps your shows on this device so they work offline. Leave private browsing or allow site data, then reload.</p></div></main>`;
  if (route[0] === 'me') return html`<div class="home"><${TopBar} user=${st.user} /><${ProfilePage} user=${st.user} onUser=${onUser} signOut=${signOut} at=${route[1]} /></div>`;
  if (route[0] === 'admin' && st.user.isAdmin) return html`<div class="home"><${TopBar} user=${st.user} /><${AdminPage} user=${st.user} go=${go} at=${route[1]} /></div>`;
  if (route[0] === 'chat') return html`<div class="show"><${TopBar} user=${st.user} /><${ChatPage} me=${st.user} channel=${route[1] ? decodeURIComponent(route[1]) : null} /></div>`;
  if (route[0] === 'show' && route[1]) return html`<${ShowPage} key=${route[1]} id=${route[1]} tab=${route[2] || 'script'} chartId=${route[3]} item=${route[4]} user=${st.user} signIn=${signIn} />`;
  return html`<${Home} user=${st.user} signedOut=${st.signedOut} signIn=${signIn} onOut=${() => setSt((s) => ({ ...s, signedOut: true }))} />`;
}
// The cast page needs no account, no local database and no offline copy of the app.
const isPublic = () => /^#\/(files|read|details|control)\//.test(location.hash);
function Root() {
  const r = useRoute();
  if (r[0] === 'read' && r[1]) return html`<${PublicScript} key=${r[1]} token=${r[1]} />`;
  if (r[0] === 'control' && r[1]) return html`<${PhonePanel} key=${r[1]} token=${r[1]} />`;
  if (r[0] === 'details' && r[1]) return html`<${PublicDetails} key=${r[1]} token=${r[1]} />`;
  return r[0] === 'files' && r[1] ? html`<${PublicFiles} key=${r[1]} token=${r[1]} />` : html`<${App} />`;
}
render(html`<${Root} />`, document.getElementById('app'));
// A hand that slips while clicking a link would start dragging it, and the click would be lost.
addEventListener('dragstart', (e) => { if (e.target.closest?.('a')) e.preventDefault(); });
/** A new version has arrived. Straight after opening, just show it. Later, ask, so nobody is interrupted while calling. */
function updated() {
  if (performance.now() < 15000 && !document.querySelector('dialog, .call') && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) return location.reload();
  const el = document.createElement('div'); document.body.append(el);
  render(html`<div class="update" role="status"><span>SM Write has been updated.</span><button class="primary" onClick=${() => location.reload()}>Reload</button><button class="ghost" aria-label="Later" onClick=${() => { render(null, el); el.remove(); }}>✕</button></div>`, el);
}
if (!isPublic() && 'serviceWorker' in navigator && navigator.serviceWorker.controller) navigator.serviceWorker.addEventListener('controllerchange', updated, { once: true });
if (!isPublic() && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('Offline mode unavailable:', e));
