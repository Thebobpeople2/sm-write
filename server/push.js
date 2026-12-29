// Notifications to phones and computers, through the push service of each browser.
import * as webpush from 'web-push';

// The address of a subscription comes from the browser, so only send to the real push services.
const SERVICES = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|([a-z0-9-]+\.)+(push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com))$/;
export function goodAddress(url) { try { const u = new URL(url); return u.protocol === 'https:' && !u.port && !u.username && url.length < 1000 && SERVICES.test(u.hostname); } catch { return false; } }

const deliver = (sub, message, options) => webpush.sendNotification(sub, message, options);
export function pushSender({ db, send = deliver }) {
  let keys;
  /** This site's own pair of keys, made the first time they are needed. */
  async function ready() {
    if (keys) return keys;
    await db.q("insert into site_settings values ('push', $1) on conflict (key) do nothing", [JSON.stringify(webpush.generateVAPIDKeys())]);
    return (keys = JSON.parse((await db.q("select value from site_settings where key='push'"))[0].value));
  }
  /** Tell people, on each device where they asked for it. Never throws: a message is sent whether or not anyone hears of it.
      Says how many devices the push services took it for, how many not, and whose. `ttl` is how many seconds it is worth delivering late. */
  async function tell(site, userIds, message, { direct, ttl = 86400 } = {}) {
    const out = { sent: 0, failed: 0, off: 0, who: [] };
    try {
      if (!userIds.length) return out;
      const subs = await db.q(`select p.* from push_subs p join sessions s on s.token_hash=p.session_hash join users u on u.id=p.user_id
        where p.user_id = any($1::text[]) and s.expires_at > now() and not u.suspended ${direct ? '' : 'and p.shows'}`, [userIds]);
      if (!subs.length) return out;
      const k = await ready(), options = { TTL: ttl, urgency: 'high', timeout: 10000, vapidDetails: { subject: site, publicKey: k.publicKey, privateKey: k.privateKey } };
      await Promise.all(subs.map(async (s) => {
        try { await send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(message), options); out.sent++; if (!out.who.includes(s.user_id)) out.who.push(s.user_id); } catch (e) {
          if (e.statusCode === 404 || e.statusCode === 410) { out.off++; await db.q('delete from push_subs where endpoint=$1', [s.endpoint]); } // turned off in the browser
          else { out.failed++; console.error('Notification not sent:', e.statusCode || '', e.message); }
        }
      }));
    } catch (e) { out.failed ||= 1; console.error('Notifications failed:', e.message); }
    return out;
  }
  return { ready, tell };
}
