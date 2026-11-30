import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {setTimeout as wait} from 'node:timers/promises';
import {Temporal} from '@js-temporal/polyfill';
import {hash} from 'argon2';
import {io} from 'socket.io-client';
import {buildApp} from '../server/app.ts';
import {config} from '../server/core.ts';
import {processNotifications,reminders} from '../server/modules/notifications.ts';
import {generateDuties} from '../server/modules/tasks.ts';
import {testDatabase} from './database.ts';
import {browserless,password} from './helpers.ts';

test('room scopes isolate series, shopping, finance, realtime and chat epochs while preserving personal debt',{timeout:45_000},async t=>{
  const fixture=await testDatabase();
  const {db}=fixture;
  const origin='http://127.0.0.1:3217';
  const app=await buildApp(config({...process.env,APP_ORIGIN:origin,DATABASE_URL:fixture.url,MAIL_JOB_KEY:randomBytes(32).toString('hex')}),{logs:false});
  t.after(async()=>{await app.close();await fixture.close();});
  await app.listen({host:'127.0.0.1',port:3217});
  const passwordHash=await hash(password);
  async function account(name:string) {
    const email=name+'@example.test';
    const {rows:[{id}]}=await db.query(`INSERT INTO users(name,username,username_key,email,email_key,password_hash,email_verified_at)
      VALUES($1,$1,$1,$2,$2,$3,now()) RETURNING id`,[name,email,passwordHash]);
    await db.query('INSERT INTO user_profiles(user_id) VALUES($1)',[id]);
    const client=browserless(origin);
    assert.equal((await client.write('/auth/login','POST',{email,password})).status,200);
    return {client,id:id as string,email};
  }
  const admin=await account('alice'),tenant=await account('bob'),neighbor=await account('clara');
  const roommate=await account('dina'),outsider=await account('ellen');
  const {client:a}=admin,{client:b}=tenant,{client:c}=neighbor,{client:d}=roommate,{client:e}=outsider;
  const key=()=>({'idempotency-key':randomUUID()});
  const lookup=(response:{status:number;body:any},status=200)=>{
    assert.equal(response.status,status,JSON.stringify(response.body));
    return response.body?.data;
  };
  const ids=(rows:{id:string}[])=>rows.map(row=>row.id).sort();
  const universityId='10000000-0000-4000-8000-000000000001';
  const group=lookup(await a.write('/blocks','POST',{universityId,label:'305'}),201);
  const path='/blocks/'+group.id;
  const lists=path+'/shopping-lists';
  const expenses=path+'/expenses';
  const series=path+'/task-series';
  for(const person of [tenant,neighbor,roommate]){
    const invite=lookup(await a.write(path+'/invitations','POST',{inviteeId:person.id}),201);
    lookup(await person.client.write('/invitations/'+invite.id+'/accept'));
  }
  const one=lookup(await a.write(path+'/rooms','POST',{label:'305А'}),201).id;
  const two=lookup(await a.write(path+'/rooms','POST',{label:'305Б'}),201).id;
  const move=(id:string,roomId:string)=>a.write(path+'/members/'+id+'/room','PATCH',{roomId});
  lookup(await move(admin.id,one));
  lookup(await move(tenant.id,one));
  lookup(await move(roommate.id,one));
  lookup(await move(neighbor.id,two));

  const day=Temporal.Now.plainDateISO('UTC');
  const schedule={title:'Вымыть пол',category:'cleaning',cadence:'daily',interval:1,localTime:'10:00',
    startDate:day.add({days:1}).toString(),endDate:day.add({days:2}).toString()};
  const commonSeries=lookup(await a.write(series,'POST',schedule,key()),201);
  const seriesKey=key();
  const roomSchedule={...schedule,title:'Проветрить 305А',roomId:one,assigneeIds:[tenant.id]};
  lookup(await a.write(series,'POST',{...roomSchedule,assigneeIds:[neighbor.id]},key()),422);
  const privateSeries=lookup(await a.write(series,'POST',roomSchedule,seriesKey),201);
  lookup(await c.write('/task-series/'+privateSeries.id,'PATCH',{version:1,fromOccurrence:schedule.startDate}),404);
  lookup(await c.write('/task-series/'+privateSeries.id,'DELETE',{version:1}),404);
  await generateDuties(db);
  const calendar=`${path}/calendar?from=${day}&to=${day.add({days:4})}`;
  assert.deepEqual(ids(lookup(await c.send(series))),[commonSeries.id]);
  assert.equal(lookup(await b.send(series+'?scope=room'))[0].id,privateSeries.id);
  assert.equal(lookup(await b.send(calendar+'&scope=room')).tasks.length,2);
  assert.equal(lookup(await b.send(calendar+'&scope=group')).tasks.length,2);
  assert.deepEqual(lookup(await c.send(calendar+'&scope=room')).tasks,[]);

  const sharedList=lookup(await a.write(lists,'POST',{title:'Общая кухня'},key()),201);
  const privateList=lookup(await a.write(lists,'POST',{title:'Полки 305А',roomId:one},key()),201);
  const otherList=lookup(await c.write(lists,'POST',{title:'Полки 305Б',roomId:two},key()),201);
  assert.deepEqual(ids(lookup(await b.send(lists))),[privateList.id,sharedList.id].sort());
  assert.deepEqual(ids(lookup(await c.send(lists+'?scope=room'))),[otherList.id]);
  assert.deepEqual(ids(lookup(await c.send(lists+'?scope=group'))),[sharedList.id]);
  const listPath='/shopping-lists/'+privateList.id;
  for(const client of [c,e]){
    lookup(await client.send(listPath+'/items'),404);
    lookup(await client.send(listPath+'/history'),404);
    lookup(await client.write(listPath,'PATCH',{title:'Чужая правка',version:1}),404);
  }
  const product={title:'Закрытая покупка',quantity:'1',unit:'шт',assigneeId:tenant.id};
  lookup(await a.write(listPath+'/items','POST',{...product,assigneeId:neighbor.id},key()),422);
  const item=lookup(await a.write(listPath+'/items','POST',product,key()),201);
  const unbought=lookup(await a.write(listPath+'/items','POST',{...product,title:'Купить завтра'},key()),201);
  const itemPath='/shopping-items/'+item.id;
  lookup(await c.write(itemPath,'PATCH',{version:1,bought:true}),404);
  lookup(await c.write(itemPath,'DELETE',{version:1}),404);
  lookup(await b.write(itemPath,'PATCH',{version:1,bought:true}));

  const charge={title:'Закрытый расход',amountMinor:'500',category:'Покупки',date:day.toString(),payerId:admin.id,participantIds:[tenant.id,roommate.id]};
  lookup(await a.write(expenses,'POST',{...charge,roomId:one,participantIds:[neighbor.id],operationId:randomUUID()},key()),422);
  lookup(await a.write(expenses,'POST',{...charge,roomId:one,payerId:neighbor.id,operationId:randomUUID()},key()),422);
  const privateExpense=lookup(await a.write(expenses,'POST',{...charge,roomId:one,operationId:randomUUID()},key()),201);
  const sharedExpense=lookup(await a.write(expenses,'POST',{...charge,participantIds:[neighbor.id],operationId:randomUUID()},key()),201);
  const {title:_,amountMinor,...transfer}=charge;
  const transferred=lookup(await b.write(itemPath+'/expense','POST',{...transfer,actualAmountMinor:amountMinor,operationId:randomUUID()},key()),201);
  assert.equal(transferred.roomId,one);
  lookup(await c.write(itemPath+'/expense','POST',{...transfer,actualAmountMinor:amountMinor,operationId:randomUUID()},key()),404);
  const expensePath='/expenses/'+privateExpense.id;
  lookup(await c.send(expensePath),404);
  lookup(await c.send(expensePath+'/history'),404);
  lookup(await c.write(expensePath+'/void','POST',{version:1,reason:'Проверка прав'}),404);
  assert.deepEqual(ids(lookup(await c.send(expenses))),[sharedExpense.id]);
  assert.equal(lookup(await c.send(path+'/balances?scope=room')).debts.length,0);
  assert.equal(lookup(await b.send(path+'/balances?scope=room')).debts.length,4);
  assert.equal(lookup(await b.send(path+'/balances?scope=group')).debts.length,1);

  const chats=async(client:typeof a)=>lookup(await client.send('/chats')) as {id:string;kind:string;roomLabel:string;unread:number}[];
  const aChats=await chats(a),bChats=await chats(b),cChats=await chats(c);
  const sharedChat=aChats.find(chat=>chat.kind==='block')!.id;
  const roomChat=bChats.find(chat=>chat.kind==='room')!.id;
  const otherChat=cChats.find(chat=>chat.kind==='room')!.id;
  assert.equal(aChats.find(chat=>chat.kind==='room')!.roomLabel,'305А');
  assert.notEqual(roomChat,otherChat);
  const route='/chats/'+roomChat;
  const socketEvents=async(client:typeof a)=>{
    const csrf=await client.csrf();
    const socket=io(origin,{autoConnect:false,transports:['websocket'],auth:{csrf},extraHeaders:{
      Origin:origin,Cookie:[...client.cookies].map(([key,value])=>key+'='+value).join('; ')
    }});
    t.after(()=>socket.disconnect());
    const events:{type:string;resourceId:string}[]=[];
    socket.on('platform:event',event=>events.push(event));
    await new Promise<void>((resolve,reject)=>{
      socket.once('connect',resolve).once('connect_error',reject).connect();
    });
    return events;
  };
  const [privateEvents,otherEvents]=await Promise.all([socketEvents(b),socketEvents(c)]);
  lookup(await a.write(listPath,'PATCH',{version:1,title:'Новая полка 305А'}));
  lookup(await a.write(expensePath+'/revisions','POST',{...charge,version:1,reason:'Уточнение покупки'}));
  const send=(client:typeof a,chatId:string,body:string)=>client.write('/chats/'+chatId+'/messages','POST',{body,clientMessageId:randomUUID()});
  const privateMessage=lookup(await send(a,roomChat,'Закрытый чат 305А'),201);
  const formerMessage=lookup(await send(b,roomChat,'Сообщение до переезда'),201);
  lookup(await send(c,otherChat,'Чат 305Б'),201);
  lookup(await send(a,sharedChat,'Проверка общего чата'),201);
  for(let tries=0;tries<40&&!otherEvents.some(event=>event.resourceId===sharedChat);tries++) await wait(100);
  assert.ok(otherEvents.some(event=>event.resourceId===sharedChat));
  assert.ok(!otherEvents.some(event=>event.resourceId===roomChat));
  assert.ok(privateEvents.some(event=>event.type==='message.created'&&event.resourceId===roomChat));
  for (const id of [privateList.id,privateExpense.id]) {
    assert.ok(privateEvents.some(event=>event.resourceId===id));
    assert.ok(!otherEvents.some(event=>event.resourceId===id));
  }
  lookup(await c.send(route+'/messages'),404);
  lookup(await e.send(route+'/search?query='+encodeURIComponent('Закрытый')),404);
  lookup(await send(c,roomChat,'Попытка чужой записи'),404);
  lookup(await c.write(route+'/read','POST',{lastReadSeq:'1'}),404);
  assert.equal((await chats(b)).find(chat=>chat.id===roomChat)?.unread,1);
  assert.equal(lookup(await b.send(route+'/search?query='+encodeURIComponent('закрытый')))[0].id,privateMessage.id);
  lookup(await b.write(route+'/read','POST',{lastReadSeq:privateMessage.seq}));
  assert.equal((await chats(b)).find(chat=>chat.id===roomChat)?.unread,0);
  lookup(await c.write('/messages/'+privateMessage.id,'PATCH',{version:1,body:'Нельзя'}),404);
  lookup(await a.write('/messages/'+privateMessage.id,'PATCH',{version:1,body:'Правка 305А'}));
  await processNotifications(db);
  await reminders(db);
  const notices=async(client:typeof a)=>lookup(await client.send('/me/notifications')).items as {resourceId:string}[];
  const privateIds=[privateList.id,privateExpense.id,transferred.id,roomChat];
  assert.ok((await notices(b)).some(row=>row.resourceId===roomChat));
  assert.ok(!(await notices(c)).some(row=>privateIds.includes(row.resourceId)));
  lookup(await a.write('/messages/'+privateMessage.id,'DELETE',{version:2}));
  assert.equal(lookup(await b.send(route+'/messages')).find((row:{id:string})=>row.id===privateMessage.id).body,null);

  const firstRoomEpoch=lookup(await b.send('/me/block')).roomEpoch;
  lookup(await move(tenant.id,two));
  lookup(await b.send(route+'/messages'),404);
  lookup(await send(b,roomChat,'Больше недоступно'),404);
  lookup(await b.send(listPath+'/history'),404);
  lookup(await b.send(expensePath+'/history'),404);
  lookup(await b.send(expensePath),404);
  assert.ok(!(await notices(b)).some(row=>privateIds.includes(row.resourceId)));
  assert.deepEqual(lookup(await a.send(series+'?scope=room'))[0].assigneeIds,[]);
  lookup(await b.write(series,'POST',roomSchedule,seriesKey),404);
  assert.equal(lookup(await a.send(listPath+'/items')).find((row:{id:string})=>row.id===unbought.id).assigneeId,null);
  assert.equal(lookup(await a.write(itemPath,'PATCH',{version:2,bought:false})).assigneeId,null);
  const personal='/me/financial-obligations';
  const own=lookup(await b.send(personal));
  assert.equal(own.debts.length,2);
  assert.ok(own.debts.every((row:{debtorId:string;amountMinor:string})=>row.debtorId===tenant.id&&row.amountMinor==='250'));
  assert.ok(own.debts.every((row:Record<string,unknown>)=>!Object.hasOwn(row,'title')));
  assert.deepEqual(lookup(await c.send(personal)).debts,[]);
  lookup(await move(tenant.id,one));
  assert.notEqual(lookup(await b.send('/me/block')).roomEpoch,firstRoomEpoch);
  assert.deepEqual(lookup(await b.send(route+'/messages')),[]);
  lookup(await move(tenant.id,two));
  const pay={debtorId:tenant.id,creditorId:admin.id,amountMinor:'250',operationId:randomUUID()};
  lookup(await c.write(expensePath+'/settlements','POST',pay,key()),404);
  lookup(await b.write(path+'/leave'),204);
  assert.equal(lookup(await b.send(personal)).debts.length,2);
  const payment=lookup(await b.write(expensePath+'/settlements','POST',pay,key()),201);
  lookup(await a.write('/settlements/'+payment.id+'/confirm'));
  assert.equal(lookup(await b.send(personal)).debts.length,1);
  assert.equal(lookup(await b.send(personal)).settlements[0].status,'confirmed');
  assert.ok(!Object.hasOwn(lookup(await b.send(personal)).settlements[0],'reason'));

  const reinvite=lookup(await a.write(path+'/invitations','POST',{inviteeId:tenant.id}),201);
  lookup(await b.write('/invitations/'+reinvite.id+'/accept'));
  lookup(await move(tenant.id,one));
  assert.deepEqual(lookup(await b.send(route+'/messages')),[]);
  lookup(await b.write('/messages/'+formerMessage.id,'PATCH',{version:1,body:'Нельзя вернуть сообщение'}),404);
  lookup(await move(admin.id,two));
  lookup(await a.send(route+'/messages'),404);
  lookup(await a.send(listPath+'/history'),404);
  lookup(await a.send(expensePath+'/history'),404);
  lookup(await a.write(series,'POST',roomSchedule,seriesKey),404);
  assert.equal(lookup(await a.send(personal)).debts.length,3);
  lookup(await b.write('/auth/logout'),204);
  lookup(await b.write('/auth/login','POST',{email:tenant.email,password}));
  assert.deepEqual(ids(lookup(await b.send(lists+'?scope=room'))),[privateList.id]);
  assert.equal(lookup(await b.send(series+'?scope=room'))[0].id,privateSeries.id);
});
