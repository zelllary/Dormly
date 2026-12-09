import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { Temporal } from '@js-temporal/polyfill';
import { io, type Socket } from 'socket.io-client';
import { buildApp } from '../server/app.ts';
import { config } from '../server/core.ts';
import { migrate } from '../server/db/index.ts';
import { testDatabase } from './database.ts';
import { mailWorker } from '../server/mail.ts';
import { generateDuties } from '../server/modules/tasks.ts';
import { browserless, mailLink, password } from './helpers.ts';

function socketEvent(socket:Socket,event:string) {
  return new Promise<any[]>((resolve,reject)=>{
    const receive=(...args:unknown[])=>{clearTimeout(timer);resolve(args);};
    const timer=setTimeout(()=>{socket.off(event,receive);reject(new Error('Socket timeout: '+event));},5000);
    socket.once(event,receive);
  });
}

test('PostgreSQL, SMTP, block isolation, conflict handling, realtime, restart and recovery',{timeout:60_000},async t=>{
  const origin='http://127.0.0.1:3210';
  const testDb=await testDatabase();
  const settings=config({...process.env,APP_ORIGIN:origin,DATABASE_URL:testDb.url,MAIL_JOB_KEY:randomBytes(32).toString('hex')});
  const database=testDb.db;
  await migrate(database);
  const deliver=mailWorker(database,settings);
  let working=false;
  const timer=setInterval(async()=>{if (!working) {working=true;try {await deliver();} finally {working=false;}}},150);
  let app=await buildApp(settings,{logs:false});
  await app.listen({host:'127.0.0.1',port:3210});
  t.after(async()=>{
    clearInterval(timer);
    while(working) await wait(25);
    await app.close();
    await testDb.close();
  });
  const run=randomBytes(5).toString('hex');
  const client=browserless(origin);
  assert.equal((await client.send('/health/ready')).status,200);
  const resetClient=browserless(origin);
  async function register(prefix:string, user=browserless(origin)) {
    const username=prefix+run;
    const email=username+'@example.test';
    const response=await user.write('/auth/register','POST',{name:prefix,email,username,password});
    assert.equal(response.status,201,JSON.stringify(response.body));
    assert.equal(response.body.data.status,'pending');
    assert.equal((await user.send('/me')).status,403);
    const link=await mailLink(email,'verify-email');
    assert.equal((await fetch(link)).status,200);
    const token=new URLSearchParams(new URL(link).hash.slice(1)).get('token');
    assert.equal((await user.write('/auth/email/verify','POST',{token})).status,204);
    assert.equal((await user.write('/auth/email/verify','POST',{token})).status,422);
    const login=await user.write('/auth/login','POST',{email,password});
    assert.equal(login.status,200,JSON.stringify(login.body));
    return {user,id:login.body.data.id,email};
  }
  const race=[browserless(origin),browserless(origin)];
  const attempts=await Promise.all(race.map((user,i)=>user.write('/auth/register','POST',{
    name:'Race',email:(i?'RACE':'race')+run+'@example.test',username:(i?'RACE':'race')+run,password
  })));
  assert.deepEqual(attempts.map(item=>item.status).sort(),[201,409]);
  const pending=race[attempts.findIndex(item=>item.status===201)];
  const expired=new URL(await mailLink('race'+run+'@example.test','verify-email'));
  await database.query("UPDATE account_tokens SET expires_at=now()-interval '1 minute' WHERE user_id=(SELECT id FROM users WHERE email_key=$1)",['race'+run+'@example.test']);
  assert.equal((await pending.write('/auth/email/verify','POST',{token:new URLSearchParams(expired.hash.slice(1)).get('token')})).status,422);
  const a=await register('alice',client);
  const b=await register('boris');
  const c=await register('clara');
  const floorId='10000000-0000-4000-8000-000000000003';
  const body={floorId,label:'X-'+run};
  const block=await a.user.write('/blocks','POST',body);
  assert.equal(block.status,201,JSON.stringify(block.body));
  const x=block.body.data.id;
  const y=await c.user.write('/blocks','POST',{floorId,label:'Y-'+run});
  assert.equal(y.status,201,JSON.stringify(y.body));
  assert.equal((await b.user.write('/blocks/'+x+'/join-requests')).status,201);
  assert.equal((await b.user.send('/blocks/'+x+'/members')).status,404);
  const request=(await a.user.send('/blocks/'+x+'/join-requests')).body.data[0];
  const approvals=await Promise.all([a.user.write('/join-requests/'+request.id+'/decision','POST',{decision:'approve'}),a.user.write('/join-requests/'+request.id+'/decision','POST',{decision:'approve'})]);
  assert.deepEqual(approvals.map(result=>result.status),[200,200]);
  assert.equal((await b.user.send('/me/block')).body.data.id,x);
  assert.equal((await a.user.send('/blocks/'+x+'/members')).body.data.length,2);

  assert.equal((await a.user.write('/blocks/'+x+'/leave')).status,409);
  assert.equal((await c.user.send('/blocks/'+x+'/join-requests')).status,404);
  const d=await register('denis');
  const invitation=await a.user.write('/blocks/'+x+'/invitations','POST',{inviteeId:d.id});
  assert.equal(invitation.status,201);
  assert.equal((await d.user.send('/blocks/'+x+'/members')).status,404);
  assert.equal((await c.user.write('/invitations/'+invitation.body.data.id+'/accept')).status,404);
  assert.equal((await d.user.write('/invitations/'+invitation.body.data.id+'/accept')).status,200);

  await database.query('ALTER TABLE users ALTER COLUMN name TYPE text COLLATE pg_catalog."C"');
  let profile=(await a.user.send('/me')).body.data;
  const profileEdit=await a.user.write('/me','PATCH',{version:profile.version,name:'Миша Ветров',about:'личное',interests:['Скрытый интерес'],room:'17',universityId:'10000000-0000-4000-8000-000000000001'});
  assert.equal(profileEdit.status,200);
  const cyrillic=await c.user.send('/users?query='+encodeURIComponent('мИшА'));
  assert.equal(cyrillic.status,200);
  assert.deepEqual(cyrillic.body.data.map((item:{id:string})=>item.id),[a.id]);
  const universities=await c.user.send('/universities?query='+encodeURIComponent('УЧЕБНЫЙ'));
  assert.equal(universities.status,200);
  assert.ok(universities.body.data.some((item:{name:string})=>item.name==='Учебный университет'));
  assert.equal((await c.user.send('/users?interest='+encodeURIComponent('скрытый интерес'))).body.data.length,0);
  assert.equal((await a.user.write('/me/privacy','PATCH',{interests:true})).status,200);
  assert.ok((await c.user.send('/users?interest='+encodeURIComponent('скрытый интерес'))).body.data.some((item:{id:string})=>item.id===a.id));
  assert.equal((await a.user.send('/users/by-username/alice'+run)).body.data.room,null);
  assert.equal((await a.user.write('/me','PATCH',{version:profileEdit.body.data.version,platform_role:'moderator'})).status,422);
  assert.equal((await c.user.write('/me','PATCH',{version:1,username:'alice'+run})).status,409);
  assert.equal((await a.user.send('/moderation/block-requests')).status,403);
  const rawSession=a.user.cookies.get('dormly_dev_session');
  assert.ok(rawSession);
  const secretRows=await database.query('SELECT password_hash,(SELECT count(*) FROM sessions WHERE token_hash=$2)::int AS raw_sessions FROM users WHERE id=$1',[a.id,rawSession]);
  assert.match(secretRows.rows[0].password_hash,/^\$argon2id\$/);
  assert.equal(secretRows.rows[0].raw_sessions,0);


  const csrf=await b.user.csrf();
  const cookie=[...b.user.cookies].map(([key,value])=>key+'='+value).join('; ');
  const socket=io(origin,{transports:['websocket'],auth:{csrf},extraHeaders:{origin,cookie},timeout:2500});
  t.after(()=>{socket.disconnect();});
  await socketEvent(socket,'connect');
  assert.deepEqual(await socket.timeout(2500).emitWithAck('scope:subscribe',x),{ok:true});
  const event=socketEvent(socket,'task:event');
  void event.catch(()=>{});

  const route='/blocks/'+x+'/tasks';
  const payload={title:'Убрать кухню',category:'kitchen',assigneeIds:[b.id]};
  const key={'idempotency-key':randomUUID()};
  const writes=await Promise.all([a.user.write(route,'POST',payload,key),a.user.write(route,'POST',payload,key)]);
  assert.equal(writes[0].status,201,JSON.stringify(writes[0].body));
  const item=writes[0].body.data;
  assert.equal(writes[1].body.data.id,item.id);
  assert.equal((await a.user.write(route,'POST',{...payload,title:'Другое'},key)).status,409);
  assert.equal((await event)[0].resourceId,item.id);
  assert.equal((await b.user.send(route)).body.data[0].id,item.id);
  const task='/tasks/'+item.id;
  for (const url of [task,task+'/history',route,'/blocks/'+x+'/sync']) assert.equal((await c.user.send(url)).status,404);
  assert.deepEqual(await socket.timeout(2500).emitWithAck('scope:subscribe',y.body.data.id),{ok:false});
  assert.equal((await b.user.write(task,'PATCH',{version:1,title:'Нельзя'})).status,403);
  const updates=await Promise.all([
    b.user.write(task+'/status','PATCH',{version:1,status:'done'}),
    a.user.write(task+'/status','PATCH',{version:1,status:'done'})
  ]);
  assert.deepEqual(updates.map(update=>update.status).sort(),[200,409]);
  assert.equal((await a.user.send(task)).body.data.status,'done');

  const date=Temporal.Now.plainDateISO('Europe/Moscow').add({days:1}).toString();
  const nextDate=Temporal.PlainDate.from(date).add({days:1}).toString();
  const endDate=Temporal.PlainDate.from(date).add({days:2}).toString();
  const planRoute='/blocks/'+x+'/task-series';
  const planInput={title:'Дежурство',category:'cleaning',assigneeIds:[b.id],cadence:'daily',interval:1,localTime:'14:30',startDate:date,endDate:nextDate};
  const planKey={'idempotency-key':randomUUID()};
  const plan=await a.user.write(planRoute,'POST',planInput,planKey);
  assert.equal(plan.status,201,JSON.stringify(plan.body));
  assert.equal((await a.user.write(planRoute,'POST',planInput,planKey)).body.data.id,plan.body.data.id);
  assert.equal((await a.user.write(planRoute,'POST',{...planInput,title:'Другая серия'},planKey)).status,409);
  await Promise.all([generateDuties(database),generateDuties(database)]);
  const calendar=await a.user.send('/blocks/'+x+'/calendar?from='+date+'&to='+Temporal.PlainDate.from(date).add({days:1}).toString());
  const scheduled=calendar.body.data.tasks.filter((row:{seriesId:string})=>row.seriesId===plan.body.data.id);
  assert.equal(scheduled.length,1);
  assert.equal((await a.user.write('/tasks/'+scheduled[0].id,'PATCH',{version:1,title:'Только один экземпляр'})).status,200);
  const tooFar=Temporal.PlainDate.from(date).add({days:45}).toString();
  assert.equal((await a.user.write('/task-series/'+plan.body.data.id,'PATCH',{version:1,fromOccurrence:tooFar,endDate:tooFar,title:'За пределами окна'})).status,422);
  const changedSeries=await a.user.write('/task-series/'+plan.body.data.id,'PATCH',{version:1,fromOccurrence:nextDate,title:'Дальше другое дежурство'});
  assert.equal(changedSeries.status,200,JSON.stringify(changedSeries.body));
  const revised=await a.user.send('/blocks/'+x+'/calendar?from='+date+'&to='+endDate);
  assert.deepEqual(revised.body.data.tasks.map((row:{title:string})=>row.title),['Только один экземпляр','Дальше другое дежурство']);
  assert.equal((await a.user.write('/task-series/'+plan.body.data.id,'DELETE',{version:2})).status,204);
  assert.equal((await a.user.send('/blocks/'+x+'/calendar?from='+date+'&to='+endDate)).body.data.tasks.length,0);
  const legacy={confirmed:true,items:[{sourceId:'legacy-1',title:'Мои старые дела',category:'general',assigneeIds:[]}]};
  const importing='/blocks/'+x+'/task-imports';
  const first=await a.user.write(importing,'POST',legacy);
  assert.equal(first.status,201);
  assert.equal((await a.user.write(importing,'POST',legacy)).body.data[0].taskId,first.body.data[0].taskId);

  const revoke=socketEvent(socket,'scope:revoked');
  void revoke.catch(()=>{});

  assert.equal((await a.user.write('/blocks/'+x+'/members/'+b.id,'DELETE')).status,204);
  await revoke;
  assert.equal((await b.user.send(task)).status,404);
  socket.disconnect();
  await app.close();
  app=await buildApp(settings,{logs:false});
  await app.listen({host:'127.0.0.1',port:3210});
  assert.equal((await a.user.send(task)).body.data.status,'done');
  assert.equal((await a.user.send('/auth/session')).body.data.id,a.id);

  assert.equal((await a.user.send('/auth/logout','POST')).status,403);
  assert.equal((await a.user.write('/auth/logout','POST',undefined,{origin:'https://other.example.test'})).status,403);
  const unavailable=await a.user.write('/auth/password/forgot','POST',{email:'unknown'+run+'@example.test'});
  const known=await a.user.write('/auth/password/forgot','POST',{email:a.email});
  assert.equal(known.status,202);
  assert.deepEqual(unavailable.body,known.body);
  const resetLink=new URL(await mailLink(a.email,'reset-password'));
  const raw=new URLSearchParams(resetLink.hash.slice(1)).get('token');
  const changed='Dormly changed password 26';
  assert.equal((await resetClient.write('/auth/password/reset','POST',{token:raw,newPassword:changed})).status,204);
  assert.equal((await resetClient.write('/auth/password/reset','POST',{token:raw,newPassword:changed})).status,422);
  assert.equal((await a.user.send('/auth/session')).status,401);
  assert.equal((await a.user.write('/auth/login','POST',{email:a.email,password:changed})).status,200);
  const other=browserless(origin);
  assert.equal((await other.write('/auth/login','POST',{email:a.email,password:changed})).status,200);
  assert.equal((await a.user.write('/auth/password/change','POST',{currentPassword:changed,newPassword:'New Dormly test password 2'})).status,204);
  assert.equal((await other.send('/auth/session')).status,401);
  assert.equal((await a.user.send('/auth/session')).status,200);
  assert.equal((await a.user.write('/auth/logout')).status,204);
  assert.equal((await a.user.send('/auth/session')).status,401);
  const malformed=browserless(origin);
  const unknown='missing'+run+'@example.test';
  for (let i=0;i<5;i++) assert.equal((await malformed.write('/auth/login','POST',{email:unknown,password})).status,401);
  const throttled=await malformed.write('/auth/login','POST',{email:unknown,password});
  assert.equal(throttled.status,429);
  assert.match(throttled.headers.get('retry-after')??'',/^\d+$/);
});
