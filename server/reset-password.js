// npm run reset-password -- someone@example.com
import { openDb } from './db.js';
import { hashPassword, newToken } from './auth.js';
const email = (process.argv[2] || '').trim().toLowerCase();
if (!email) { console.error('Usage: npm run reset-password -- someone@example.com'); process.exit(1); }
const db = await openDb();
const password = newToken().slice(0, 14);
const [u] = await db.q('update users set password=$1 where email=$2 returning id', [await hashPassword(password), email]);
if (u) {
  await db.q('delete from sessions where user_id=$1', [u.id]);
  console.log(`New password for ${email}: ${password}`);
} else console.error(`No account for ${email}`);
await db.close();
process.exit(u ? 0 : 1);
