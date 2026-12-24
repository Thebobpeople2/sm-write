import { openDb } from './db.js';
import { createApp } from './app.js';

if (process.env.REPLIT_DEPLOYMENT && !process.env.DATABASE_URL) {
  console.error('No DATABASE_URL. A published Replit app loses files on disk whenever it restarts, so add a PostgreSQL database to this project and publish again.');
  process.exit(1);
}
const port = Number(process.env.PORT) || 3000;
const db = await openDb();
const server = createApp(db).listen(port, '0.0.0.0', () => {
  console.log(`Prompt Corner is running on port ${port}, using ${process.env.DATABASE_URL ? 'PostgreSQL' : 'the built-in database in ./data'}`);
});
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => {
  server.close(async () => { await db.close(); process.exit(0); });
  server.closeIdleConnections();
  setTimeout(() => process.exit(0), 3000).unref();
});
