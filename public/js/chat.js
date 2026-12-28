import { html, useState, useEffect, useLayoutEffect, useRef, ask, toast } from './ui.js';
import { api } from './store.js';
import { Avatar, PersonCard, dmWith } from './profile.js';
import { uid } from './logic.js';
import { PushHint } from './notify.js';

/* The channel list is polled in one place: often while a chat is open, rarely for the unread badge. */
let data = null, error = '', timer, fast = 0; const subs = new Set();
const tell = () => subs.forEach((f) => f());
export async function refreshChat() {
  clearTimeout(timer);
  if (!subs.size) return;
  if (document.visibilityState === 'visible') { try { data = await api('GET', '/chat'); error = ''; } catch (e) { error = e.message; } tell(); }
  clearTimeout(timer); timer = setTimeout(refreshChat, fast ? 5000 : 30000);
}
export function resetChat() { data = null; error = ''; }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refreshChat(); });
function useChat() {
  const [, tick] = useState(0);
  useEffect(() => { const f = () => tick((n) => n + 1); subs.add(f); if (subs.size === 1 || !data) refreshChat(); return () => subs.delete(f); }, []);
  return data;
}
export function ChatLink() {
  const n = (useChat()?.channels || []).reduce((s, c) => s + c.unread, 0);
  return html`<a class="chat-link" href="#/chat" aria-label=${n ? `Chat, ${n} unread` : 'Chat'}>Chat${n > 0 && html`<b class="badge">${n > 99 ? '99+' : n}</b>`}</a>`;
}
const when = (t) => { const d = new Date(t), today = d.toDateString() === new Date().toDateString(); return today ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' }); };
const day = (t) => new Date(t).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });

export function ChatPage({ me, channel }) {
  const d = useChat(), [q, setQ] = useState('');
  useEffect(() => { fast++; refreshChat(); return () => { fast--; }; }, []);
  if (!d) return html`<div class="empty"><p>${error ? 'Chat needs a connection. ' + error : 'Opening chat…'}</p></div>`;
  const shows = d.channels.filter((c) => !c.person), dms = d.channels.filter((c) => c.person).sort((a, b) => (b.last?.seq || 0) - (a.last?.seq || 0));
  const fresh = d.people.filter((p) => !dms.some((c) => c.person.id === p.id) && p.name.toLowerCase().includes(q.trim().toLowerCase()));
  const other = channel?.startsWith('dm:') && channel.split(':').slice(1).find((x) => x !== me.id);
  const open = channel && (d.channels.find((c) => c.id === channel) || (other && d.people.some((p) => p.id === other) && { id: channel, person: d.people.find((p) => p.id === other), title: d.people.find((p) => p.id === other).name }));
  const row = (c) => html`<li key=${c.id}><a href=${'#/chat/' + encodeURIComponent(c.id)} aria-current=${c.id === channel ? 'page' : undefined}>${c.person ? html`<${Avatar} person=${c.person} />` : html`<${Avatar} person=${{ name: c.title }} />`}<span><b>${c.title}</b>${c.person?.role && html`<small class="role">${c.person.role}</small>`}<small>${c.last ? `${c.last.mine ? 'You: ' : c.person ? '' : (c.last.name || 'Someone').split(' ')[0] + ': '}${c.last.body || 'Message deleted'}` : 'No messages yet'}</small></span>${c.unread > 0 && html`<b class="badge">${c.unread}</b>`}</a></li>`;
  return html`<div class=${'chat' + (channel ? ' open' : '')}><aside class="side chat-list"><h2>Shows</h2>${shows.length ? html`<ul>${shows.map(row)}</ul>` : html`<p class="hint">Your shows' chats appear here.</p>`}
      ${dms.length > 0 && html`<h2>Direct messages</h2><ul>${dms.map(row)}</ul>`}
      ${(!d.people.length || fresh.length > 0 || q) && html`<h2>Start a chat</h2>`}${d.people.length > 6 && html`<input type="search" aria-label="Find someone" placeholder="Find someone" value=${q} onInput=${(e) => setQ(e.target.value)} />`}
      ${d.people.length ? html`<ul>${fresh.map((p) => html`<li key=${p.id}><a href=${dmWith(me.id, p.id)}><${Avatar} person=${p} /><span><b>${p.name}</b>${p.role && html`<small class="role">${p.role}</small>`}</span></a></li>`)}</ul>` : html`<p class="hint">Invite people to a show, and you can message them here.</p>`}<${PushHint} /></aside>
    ${open ? html`<${Thread} key=${open.id} me=${me} channel=${open} />` : html`<div class="empty thread-empty"><p>${channel ? 'This chat is no longer available.' : 'Pick a chat to read it.'}</p></div>`}</div>`;
}

function Thread({ me, channel }) {
  const [msgs, setMsgs] = useState(null), [more, setMore] = useState(false), [text, setText] = useState(''), [err, setErr] = useState(''), [who, setWho] = useState(null), [busy, setBusy] = useState(false), box = useRef(), stick = useRef(true), readTo = useRef(0), live = useRef(true);
  const url = '/chat/messages?channel=' + encodeURIComponent(channel.id);
  async function load() {
    try {
      const r = await api('GET', url); if (!live.current) return;
      setErr(''); setMsgs((old) => { const from = r.messages[0]?.seq ?? 0; return [...(old || []).filter((m) => m.seq < from), ...r.messages]; }); setMore((m) => m || r.more);
      const last = r.messages.at(-1)?.seq || 0;
      if (last > readTo.current && document.visibilityState === 'visible') { readTo.current = last; await api('POST', '/chat/read', { channel: channel.id, seq: last }); refreshChat(); }
    } catch (e) { if (live.current) setErr(e.message); }
  }
  useEffect(() => { live.current = true; load(); const t = setInterval(() => document.visibilityState === 'visible' && load(), 3000); return () => { live.current = false; clearInterval(t); }; }, []);
  useLayoutEffect(() => { if (stick.current && box.current) box.current.scrollTop = box.current.scrollHeight; }, [msgs]);
  async function older() {
    const el = box.current, h = el.scrollHeight; stick.current = false;
    try { const r = await api('GET', `${url}&before=${msgs[0].seq}`); setMsgs((m) => [...r.messages, ...m]); setMore(r.more); requestAnimationFrame(() => { el.scrollTop += el.scrollHeight - h; }); } catch (e) { toast(e.message); }
  }
  async function send(e) {
    e?.preventDefault(); const body = text.trim(); if (!body || busy) return;
    setBusy(true); stick.current = true;
    try { await api('POST', '/chat/messages', { id: uid(), channel: channel.id, body }); setText(''); await load(); } catch (x) { toast(x.message); }
    setBusy(false);
  }
  async function answer(m, approve) { if (!approve && !await ask({ title: 'Reject this appeal?', body: 'They stay suspended and can\'t appeal again.', action: 'Reject' })) return; try { await api('POST', '/appeals/' + m.id, { approve }); toast(approve ? `${m.name} can use the site again.` : 'Appeal rejected.'); } catch (e) { toast(e.message); } await load(); }
  async function remove(m) { if (await ask({ title: 'Delete this message?', body: 'It disappears for everyone in this chat.', action: 'Delete' })) { try { await api('DELETE', '/chat/messages/' + m.id); await load(); } catch (e) { toast(e.message); } } }
  let lastDay = '', lastWho = null;
  return html`<section class="thread"><header><a class="back-link" href="#/chat">←<span> Chats</span></a>${channel.person ? html`<button class="ghost who" onClick=${() => setWho(channel.person.id)}><${Avatar} person=${channel.person} size=${34} /><span><b>${channel.title}</b>${channel.person.role && html`<small>${channel.person.role}</small>`}</span></button>` : html`<b>${channel.title}</b><small>Everyone on this show</small>`}</header>
    <div class="msgs" ref=${box} role="log" aria-label="Messages" onScroll=${(e) => { const b = e.target; stick.current = b.scrollHeight - b.scrollTop - b.clientHeight < 60; }}>
      ${more && html`<button class="ghost" onClick=${older}>Show earlier messages</button>`}
      ${msgs?.length === 0 && html`<p class="hint">No messages yet. Say hello.</p>`}
      ${msgs?.map((m) => { const d = day(m.created_at), newDay = d !== lastDay, mine = m.user_id === me.id, head = newDay || lastWho !== m.user_id; lastDay = d; lastWho = m.user_id;
        return html`${newDay && html`<p class="day" key=${'d' + m.seq}>${d}</p>`}<div key=${m.seq} class=${'msg' + (mine ? ' mine' : '') + (head ? ' head' : '')}>${!mine && (head ? html`<button class="face" aria-label=${`${m.name || 'Former member'}'s profile`} onClick=${() => m.user_id && setWho(m.user_id)}><${Avatar} person=${{ id: m.user_id, name: m.name, profile: m.profile }} size=${32} /></button>` : html`<span class="face"></span>`)}
          <div class="bubble">${head && !mine && html`<b>${m.name || 'Former member'}</b>${m.role && html`<small class="role">${m.role}</small>`}`}${m.appeal && html`<b class="appeal">Appeal against suspension</b>`}${m.todo && html`<b class="appeal">Automatic reminder</b>`}<p>${m.deleted ? html`<i>Message deleted</i>` : m.body}</p>${m.todo && !mine && !m.deleted && html`<div class="row"><a class="button" href=${`#/show/${m.todo}/todo`}>Open To-Do list</a></div>`}${m.appeal === 'pending' && !mine && html`<div class="row"><button class="primary" onClick=${() => answer(m, true)}>Approve</button><button onClick=${() => answer(m, false)}>Reject</button></div>`}${m.appeal && (mine || m.appeal !== 'pending') && html`<p class="hint">${{ pending: 'Waiting for an answer', approved: 'Approved', rejected: 'Rejected' }[m.appeal]}</p>`}<small>${when(m.created_at)}</small></div>${mine && !m.deleted && html`<button class="ghost del" aria-label="Delete message" onClick=${() => remove(m)}>✕</button>`}</div>`; })}</div>
    ${err && html`<p class="error pad" role="alert">${err}</p>`}
    <form class="compose" onSubmit=${send}><textarea rows="1" maxlength="4000" aria-label="Message" placeholder=${`Message ${channel.title}`} value=${text} onInput=${(e) => setText(e.target.value)} onKeyDown=${(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(hover:hover)').matches) send(e); }}></textarea><button class="primary" disabled=${busy || !text.trim()}>Send</button></form>
    ${who && html`<${PersonCard} id=${who} me=${me.id} onClose=${() => setWho(null)} />`}</section>`;
}
