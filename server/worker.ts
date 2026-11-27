import { setTimeout as wait } from 'node:timers/promises';
import { config } from './core.ts';
import { pool } from './db/index.ts';
import { mailWorker } from './mail.ts';
import { processNotifications, reminders } from './modules/notifications.ts';
import { generateDuties } from './modules/tasks.ts';

const settings=config();
const db=pool(settings.databaseUrl);
db.on('error',()=>console.error('Worker database connection failed'));
const deliver=mailWorker(db,settings);
let stopping=false;
for (const signal of ['SIGINT','SIGTERM'] as const) process.once(signal,()=>{stopping=true;});
let nextDuties=0;
try {
  while (!stopping) {
    try { await deliver(); } catch { console.error('Mail worker unavailable'); }
    try { await processNotifications(db); } catch { console.error('Notification worker unavailable'); }
    if (Date.now()>=nextDuties) {
      nextDuties=Date.now()+60_000;
      try {
        await generateDuties(db);
        await reminders(db);
        await db.query('DELETE FROM rate_limits WHERE expires_at<now()');
        await db.query("DELETE FROM idempotency_records WHERE created_at<now()-interval '24 hours'");
        await db.query("DELETE FROM outbox_events WHERE notified_at IS NOT NULL AND published_at<now()-interval '7 days'");
      } catch { console.error('Duty worker unavailable'); }
    }
    await wait(500);
  }
} finally {
  await db.end();
}
