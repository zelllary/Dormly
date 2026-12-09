import { config } from '../server/core.ts';
import { testDatabase } from './database.ts';
import { buildApp } from '../server/app.ts';
import { mailWorker } from '../server/mail.ts';
import { processNotifications, reminders } from '../server/modules/notifications.ts';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { importUniversities } from '../server/db/university-import.ts';
import { importDormitories } from '../server/db/dormitory-import.ts';

const testDb=await testDatabase();
const settings=config({...process.env,DATABASE_URL:testDb.url,APP_ORIGIN:'http://127.0.0.1:3211',PORT:'3211',MAIL_JOB_KEY:randomBytes(32).toString('hex')});
const db=testDb.db;
await importUniversities(db,JSON.parse(await readFile(new URL('../server/db/data/russian-universities.json',import.meta.url),'utf8')));
await importDormitories(db,JSON.parse(await readFile(new URL('../server/db/data/mai-dormitories.json',import.meta.url),'utf8')));
await db.query("INSERT INTO universities(name,city) VALUES('Ясный университет','Москва')");

const app=await buildApp(settings);
const deliver=mailWorker(db,settings);
let pending:Promise<void>|undefined;
let reminderCheck=0;
const timer=setInterval(()=>{
  pending??=(async()=>{
    await deliver();
    await processNotifications(db);
    if(Date.now()>reminderCheck) {
      reminderCheck=Date.now()+3000;
      await reminders(db);
    }
  })().catch(()=>console.error('Test mail worker failed')).finally(()=>{pending=undefined;});
},150);
async function stop() {
  clearInterval(timer);
  await pending;
  await app.close();
  await testDb.close();
}
for (const signal of ['SIGTERM','SIGINT'] as const) process.once(signal,()=>void stop());
await app.listen({host:settings.host,port:settings.port});
