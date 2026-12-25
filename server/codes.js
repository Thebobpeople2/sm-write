// Sends sign-in codes through web services, because free hosts often block ordinary email.
// Email: Brevo. Text messages: Twilio Verify, which makes and checks the code itself.
// Each works only when its settings are present, and the app hides the ones that aren't.
export function codeSenders(env = process.env) {
  async function post(url, headers, body) {
    let r, t = '';
    try { r = await fetch(url, { method: 'POST', headers, body, signal: AbortSignal.timeout(15000) }); t = await r.text(); } catch (e) { console.error('Code service unreachable:', e.message); return { status: 0 }; }
    let data = {}; try { data = JSON.parse(t); } catch { /* an error page */ }
    if (!r.ok) console.error(`Code service answered ${r.status}: ${String(data.message || '').slice(0, 200)}`);
    return { status: r.status, data };
  }
  const out = {};
  if (env.BREVO_API_KEY && env.MAIL_FROM) {
    const m = /^(.*)<(.+)>\s*$/.exec(env.MAIL_FROM), sender = m ? { name: m[1].trim() || 'SM Write', email: m[2].trim() } : { name: 'SM Write', email: env.MAIL_FROM.trim() };
    out.email = { send: async (to, code) => {
      const r = await post((env.BREVO_URL || 'https://api.brevo.com') + '/v3/smtp/email', { 'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
        JSON.stringify({ sender, to: [{ email: to }], subject: `${code} is your SM Write code`, textContent: `Your SM Write code is ${code}. It works for 10 minutes.\n\nIf you didn't ask for it, someone may know your password. Change it from your profile.` }));
      return r.status >= 200 && r.status < 300;
    } };
  }
  if (env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_VERIFY_SID) {
    const base = `${env.TWILIO_URL || 'https://verify.twilio.com'}/v2/Services/${env.TWILIO_VERIFY_SID}`;
    const headers = { Authorization: 'Basic ' + Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' };
    out.sms = {
      send: async (to) => { const r = await post(base + '/Verifications', headers, new URLSearchParams({ To: to, Channel: 'sms' }).toString()); return r.status >= 200 && r.status < 300; },
      check: async (to, code) => (await post(base + '/VerificationCheck', headers, new URLSearchParams({ To: to, Code: code }).toString())).data?.status === 'approved',
    };
  }
  return out;
}
