import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {hash} from 'argon2';
import {io,type Socket} from 'socket.io-client';
import {buildApp} from '../server/app.ts';
import {config} from '../server/core.ts';
import {processNotifications,reminders} from '../server/modules/notifications.ts';
import {testDatabase} from './database.ts';
import {browserless,password} from './helpers.ts';

function waitForEvent(socket:Socket,name:string,matches:(event:{type:string;resourceId:string})=>boolean=()=>true) {
  return new Promise<void>((resolve,reject)=>{
    const receive=(event:{type:string;resourceId:string})=>{
      if (!matches(event)) return;
      clearTimeout(timer);
      socket.off(name,receive);
      resolve();
    };
    const timer=setTimeout(()=>{
      socket.off(name,receive);
      reject(new Error('Socket event not received: '+name));
    },5000);
    socket.on(name,receive);
  });
}

test('residential formats preserve shared access and isolate room tasks, live updates and notices',{timeout:45_000},async t=>{
  const fixture=await testDatabase();
  const {db}=fixture;
  const origin='http://127.0.0.1:3216';
  const app=await buildApp(config({...process.env,APP_ORIGIN:origin,DATABASE_URL:fixture.url,MAIL_JOB_KEY:randomBytes(32).toString('hex')}),{logs:false});
  t.after(async()=>{await app.close();await fixture.close();});
  await app.listen({host:'127.0.0.1',port:3216});
  const passwordHash=await hash(password);
  async function account(username:string) {
    const email=username+'@example.test';
    const {rows:[{id}]}=await db.query(`INSERT INTO users(name,username,username_key,email,email_key,password_hash,email_verified_at)
      VALUES($1,$1,$1,$2,$2,$3,now()) RETURNING id`,[username,email,passwordHash]);
    await db.query('INSERT INTO user_profiles(user_id) VALUES($1)',[id]);
    const client=browserless(origin);
    assert.equal((await client.write('/auth/login','POST',{email,password})).status,200);
    return {id,client,email};
  }
  const admin=await account('admin'), first=await account('first'), second=await account('second');
  const outsider=await account('outsider'), legacy=await account('legacy');
  const {client:a}=admin,{client:b}=first,{client:c}=second,{client:d}=outsider,{client:e}=legacy;
  const floorId='10000000-0000-4000-8000-000000000003';
  const samePlace={label:'14',floorId};
  const apartment=await a.write('/blocks','POST',{...samePlace,kind:'apartment'});
  const standalone=await d.write('/blocks','POST',{...samePlace,kind:'room'});
  const original=await e.write('/blocks','POST',samePlace);
  assert.deepEqual([apartment,standalone,original].map(response=>response.status),[201,201,201]);
  assert.deepEqual([apartment,standalone,original].map(response=>response.body.data.kind),['apartment','room','block']);
  const group='/blocks/'+apartment.body.data.id, ownRoom='/blocks/'+standalone.body.data.id, oldBlock='/blocks/'+original.body.data.id;
  const rooms=group+'/rooms', tasks=group+'/tasks';
  const makeKey=()=>({'idempotency-key':randomUUID()});
  const roomTask={title:'Уборка комнаты',category:'cleaning'};
  const date=new Date(Date.now()+600_000);
  const calendar=group+'/calendar?from='+new Date(date.getTime()-864e5).toISOString().slice(0,10)+
    '&to='+new Date(date.getTime()+1728e5).toISOString().slice(0,10);
  const soloTask=await d.write(ownRoom+'/tasks','POST',roomTask,makeKey());
  assert.equal(soloTask.status,201);
  assert.equal(soloTask.body.data.roomId,null);
  assert.equal((await d.send(ownRoom+'/tasks')).body.data[0].id,soloTask.body.data.id);
  assert.equal((await d.write(ownRoom+'/rooms','POST',{label:'1'})).status,422);
  assert.equal((await e.write(oldBlock+'/rooms','POST',{label:'1'})).status,201);

  for (const resident of [first,second]) {
    const invite=await a.write(group+'/invitations','POST',{inviteeId:resident.id});
    assert.equal(invite.status,201);
    assert.equal((await resident.client.write('/invitations/'+invite.body.data.id+'/accept')).status,200);
  }
  assert.equal((await d.send(rooms)).status,404);
  assert.equal((await b.write(rooms,'POST',{label:'3'})).status,403);
  const duplicates=await Promise.all([a.write(rooms,'POST',{label:'01'}),a.write(rooms,'POST',{label:'０１'})]);
  assert.deepEqual(duplicates.map(response=>response.status).sort(),[201,409]);
  const one=duplicates.find(response=>response.status===201)!.body.data.id as string;
  const two=(await a.write(rooms,'POST',{label:'02'})).body.data.id as string;
  const otherRoom=(await e.send(oldBlock+'/rooms')).body.data[0].id;
  const setRoom=(id:string,roomId:string|null)=>a.write(group+'/members/'+id+'/room','PATCH',{roomId});
  assert.equal((await setRoom(first.id,otherRoom)).status,404);
  assert.equal((await b.write(group+'/members/'+first.id+'/room','PATCH',{roomId:one})).status,403);
  assert.equal((await setRoom(first.id,one)).status,200);
  assert.equal((await setRoom(second.id,two)).status,200);
  assert.equal((await a.write(tasks,'POST',{...roomTask,roomId:one},makeKey())).status,404);
  assert.equal((await setRoom(admin.id,one)).status,200);
  assert.equal((await a.write(tasks,'POST',{...roomTask,roomId:one,assigneeIds:[second.id]},makeKey())).status,422);

  async function subscribe(client:typeof b) {
    const csrf=await client.csrf();
    const socket=io(origin,{autoConnect:false,transports:['websocket'],auth:{csrf},extraHeaders:{
      Origin:origin,Cookie:[...client.cookies].map(([key,value])=>key+'='+value).join('; ')
    }});
    t.after(()=>{socket.disconnect();});
    const opened=waitForEvent(socket,'connect');
    socket.connect();
    await opened;
    assert.deepEqual(await socket.timeout(5000).emitWithAck('scope:subscribe',apartment.body.data.id),{ok:true});
    return socket;
  }
  const [socketB,socketC]=await Promise.all([subscribe(b),subscribe(c)]);
  const seenB:string[]=[],seenC:string[]=[];
  socketB.on('task:event',event=>seenB.push(event.resourceId));
  socketC.on('task:event',event=>seenC.push(event.resourceId));
  const posted={...roomTask,roomId:one,assigneeIds:[first.id],dueAt:date.toISOString()};
  const key=makeKey();
  const result=await a.write(tasks,'POST',posted,key);
  assert.equal(result.status,201,JSON.stringify(result.body));
  const item=result.body.data;
  const task='/tasks/'+item.id;
  const publicTask=await a.write(tasks,'POST',{...roomTask,title:'Уборка квартиры',dueAt:posted.dueAt},makeKey());
  assert.equal(publicTask.status,201);
  assert.deepEqual(publicTask.body.data.warnings,[]);
  const publicId=publicTask.body.data.id;
  // The later shared event is received by both clients after the private event is processed.
  for (const socket of [socketB,socketC]) {
    const seen=socket===socketB?seenB:seenC;
    if (!seen.includes(publicId)) await waitForEvent(socket,'task:event',event=>event.resourceId===publicId);
  }
  assert.ok(seenB.includes(item.id));
  assert.ok(!seenC.includes(item.id));
  assert.equal((await b.send(task)).status,200);
  assert.equal((await b.send(task+'/history')).status,200);
  for(const client of [c,d]) {
    for (const url of [task,task+'/history']) assert.equal((await client.send(url)).status,404);
    assert.equal((await client.write(task,'PATCH',{title:'Ошибка',version:1})).status,404);
    assert.equal((await client.write(task+'/status','PATCH',{status:'done',version:1})).status,404);
    assert.equal((await client.write(task+'/claim','POST',{version:1})).status,404);
    assert.equal((await client.write(task,'DELETE',{version:1})).status,404);
  }
  assert.equal((await a.write(task,'PATCH',{version:1,assigneeIds:[second.id]})).status,422);
  assert.equal((await a.write(task,'PATCH',{version:1,roomId:null})).status,422);
  const ids=(list:{id:string}[])=>list.map(row=>row.id).sort();
  assert.deepEqual(ids((await b.send(tasks)).body.data),[item.id,publicId].sort());
  assert.deepEqual(ids((await c.send(tasks)).body.data),[publicId]);
  assert.deepEqual((await c.send(tasks+'?cursor='+item.id)).body.data,[]);
  assert.deepEqual(ids((await c.send(calendar)).body.data.tasks),[publicId]);
  assert.deepEqual(ids((await b.send(calendar)).body.data.tasks),[item.id,publicId].sort());
  await processNotifications(db);
  await reminders(db);
  const inbox=async(client:typeof b)=>(await client.send('/me/notifications')).body.data.items
    .filter((notice:{resourceId:string})=>notice.resourceId===item.id);
  const notices=await inbox(b);
  assert.deepEqual(notices.map((notice:{kind:string})=>notice.kind).sort(),['task.assigned','task.reminder']);
  assert.deepEqual(await inbox(c),[]);
  assert.deepEqual(await inbox(d),[]);

  const [,moved]=await Promise.all([waitForEvent(socketB,'platform:event',event=>event.type==='room.access'),setRoom(first.id,two)]);
  assert.equal(moved.status,200);
  assert.equal((await b.send(task)).status,404);
  assert.deepEqual(await inbox(b),[]);
  assert.equal((await b.write('/me/notifications/'+notices[0].id,'PATCH',{read:true})).status,404);
  assert.deepEqual((await a.send(task)).body.data.assigneeIds,[]);
  assert.ok((await a.send(task+'/history')).body.data.some((entry:{action:string})=>entry.action==='assignee.room.changed'));
  assert.equal((await b.send('/me/block')).body.data.roomId,two);
  assert.deepEqual(ids((await b.send(tasks)).body.data),[publicId]);
  const secondRoomTask=await b.write(tasks,'POST',{...roomTask,roomId:two,assigneeIds:[second.id],dueAt:posted.dueAt},makeKey());
  assert.equal(secondRoomTask.status,201);
  assert.equal(secondRoomTask.body.data.warnings.length,1);
  assert.equal((await a.send('/tasks/'+secondRoomTask.body.data.id)).status,404);
  assert.equal((await c.send('/tasks/'+secondRoomTask.body.data.id)).status,200);
  assert.equal((await a.write(tasks,'POST',posted,key)).body.data.id,item.id);
  assert.equal((await setRoom(admin.id,null)).status,200);
  assert.equal((await a.write(tasks,'POST',posted,key)).status,404);
  assert.equal((await b.write('/auth/logout')).status,204);
  assert.equal((await b.write('/auth/login','POST',{email:first.email,password})).status,200);
  assert.equal((await b.send('/me/block')).body.data.roomId,two);
});
