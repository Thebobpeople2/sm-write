import { openDb } from './db.js';
import { createApp } from './app.js';

// These hosts lose files on disk at every restart, and the built-in database needs more memory than their small plans have.
const host = process.env.REPLIT_DEPLOYMENT ? 'Replit' : process.env.RENDER ? 'Render' : null;
if (host && !process.env.DATABASE_URL && !process.env.DATA_DIR) {
  console.error(`DATABASE_URL is not set. On ${host}, this app needs a PostgreSQL database: add an environment variable named DATABASE_URL with the database's address, then deploy again.`);
  process.exit(1);
}
const port = Number(process.env.PORT) || 3000;
const db = await openDb();
const app = createApp(db), server = app.listen(port, '0.0.0.0', () => {
  console.log(`SM Write is running on port ${port}, using ${process.env.DATABASE_URL ? 'PostgreSQL' : 'the built-in database in ./data'}`);
});
const check = () => app.locals.reminders.check(); check(); setInterval(check, 20000).unref();
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => {
  server.close(async () => { await db.close(); process.exit(0); });
  server.closeIdleConnections();
  setTimeout(() => process.exit(0), 3000).unref();
});
