// Turning notifications on and off for this device.
import { html, useState, useEffect, toast } from './ui.js';
import { api } from './store.js';

const KEY = 'pc-push', get = () => { try { return localStorage.getItem(KEY); } catch { return null; } }, put = (v) => { try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch { /* asked again next time */ } };
const can = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const apple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const same = (a, b) => a && a.byteLength === b.length && new Uint8Array(a).every((x, i) => x === b[i]);

async function subscribe(shows) {
  const { key } = await api('GET', '/push'), reg = await Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => setTimeout(no, 10000, new Error("Notifications didn't start. Reload the page and try again.")))]), k = bytes(key); let sub = await reg.pushManager.getSubscription();
  if (sub && !same(sub.options?.applicationServerKey, k)) { await sub.unsubscribe(); sub = null; }
  sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: k });
  await api('POST', '/push', { ...sub.toJSON(), shows }); put(shows ? 'all' : 'direct');
}
/** Browsers change a device's address now and then, so give the server the current one each time the app opens. */
export async function renewPush() { if (get() && can() && Notification.permission === 'granted') await subscribe(get() === 'all').catch(() => {}); }
export async function stopPush() {
  put(null); if (!can()) return;
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription(); if (!sub) return;
  await api('POST', '/push/off', { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe().catch(() => {});
}
const isOn = () => can() && Notification.permission === 'granted' && !!get();

export const PushHint = () => !isOn() && (can() || apple()) && html`<p class="hint push-hint"><a href="#/me/notifications">Get notified of new messages</a></p>`;
export function Notifications({ focus }) {
  const [on, setOn] = useState(isOn), [shows, setShows] = useState(get() !== 'direct'), [busy, setBusy] = useState(false), [, again] = useState(0);
  useEffect(() => { if (focus) document.getElementById('notifications')?.scrollIntoView(); }, []);
  const run = async (f) => { setBusy(true); try { await f(); } catch (e) { toast(e.name === 'NotAllowedError' || e.name === 'AbortError' ? "This browser wouldn't turn notifications on. Check its settings, and that you aren't in a private window." : e.message); } setBusy(false); };
  const turn = (v) => run(async () => {
    if (!v) { await stopPush(); return setOn(false); }
    if (await Notification.requestPermission() !== 'granted') return again((n) => n + 1);
    await subscribe(shows); setOn(true); toast('Notifications are on for this device.');
  });
  const about = !can() ? (apple() && !installed() ? 'On an iPhone or iPad, open this site in Safari, tap Share, then Add to Home Screen. Open SM Write from the Home Screen and turn notifications on here.' : "This browser can't show notifications.")
    : Notification.permission === 'denied' ? 'Notifications from this site are blocked. Allow them in the settings of your browser or phone, then come back here.' : null;
  return html`<section id="notifications"><h2>Notifications</h2>${about ? html`<p class="hint">${about}</p>` : html`<p class="hint">Hear about new chat messages when SM Write is closed. This is for this device only.</p>
    <label class="check"><input type="checkbox" disabled=${busy} checked=${on} onChange=${(e) => { const v = e.target.checked; e.target.checked = on; turn(v); }} />Notifications on this device</label>
    ${on && html`<label class="check"><input type="checkbox" disabled=${busy} checked=${shows} onChange=${(e) => { const v = e.target.checked; run(async () => { await subscribe(v); setShows(v); }); }} />Include show chats, not only direct messages</label><p class="hint">Quick messages from whoever is calling, such as Places, always come through.</p><div class="row"><button disabled=${busy} onClick=${() => run(async () => { await subscribe(shows); await api('POST', '/push/test'); toast('Sent. It should appear in a moment.'); })}>Send a test</button></div>`}`}</section>`;
}
