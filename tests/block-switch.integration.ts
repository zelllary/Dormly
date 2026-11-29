import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {hash,argon2id} from 'argon2';
import {buildApp} from '../server/app.ts';
import {config} from '../server/core.ts';
import {testDatabase} from './database.ts';
import {browserless,password} from './helpers.ts';

test('relocation transfers administration atomically, preserves history and revokes old access',{timeout:60_000},async t=>{
  const db=await testDatabase();
  const origin='http://127.0.0.1:3214';
  const app=await buildApp(config({...process.env,DATABASE_URL:db.url,APP_ORIGIN:origin,MAIL_JOB_KEY:randomBytes(32).toString('hex')}),{logs:false});
  t.after(async()=>{await app.close();await db.close();});
  await app.listen({host:'127.0.0.1',port:3214});
  const passwordHash=await hash(password,{type:argon2id});
  const status=(res:{status:number;body:unknown},code:number)=>assert.equal(res.status,code,JSON.stringify(res.body));
  async function account(name:string) {
    const email=name+'@example.test';
    const {rows:[{id}]}=await db.db.query(`INSERT INTO users(name,email,email_key,username,username_key,password_hash,email_verified_at)
      VALUES($1,$2,$2,$1,$1,$3,now()) RETURNING id`,[name,email,passwordHash]);
    await db.db.query('INSERT INTO user_profiles(user_id) VALUES($1)',[id]);
    const client=browserless(origin);
    status(await client.write('/auth/login','POST',{email,password}),200);
    return {...client,id};
  }
  const a=await account('alice'), b=await account('boris'), c=await account('clara');
  const floorId='10000000-0000-4000-8000-000000000003';
  const old=(await a.write('/blocks','POST',{floorId,label:'Прежний'})).body.data.id;
  const next=(await c.write('/blocks','POST',{floorId,label:'Новый'})).body.data.id;
  const invitation=await a.write('/blocks/'+old+'/invitations','POST',{inviteeId:b.id});
  status(await b.write('/invitations/'+invitation.body.data.id+'/accept'),200);
  const task=await a.write('/blocks/'+old+'/tasks','POST',{title:'Дело до переезда',category:'general',assigneeIds:[a.id,b.id]}, {'idempotency-key':randomUUID()});
  status(task,201);
  const expense=await a.write('/blocks/'+old+'/expenses','POST',{
    title:'Общий расход',amountMinor:'120000',category:'Еда',date:'2026-11-29',payerId:a.id,participantIds:[a.id,b.id],operationId:randomUUID()
  },{'idempotency-key':randomUUID()});
  status(expense,201);
  const financialBefore=(await db.db.query('SELECT * FROM expense_splits WHERE expense_id=$1 ORDER BY user_id',[expense.body.data.id])).rows;
  const ledgerBefore=(await db.db.query('SELECT * FROM ledger_entries WHERE expense_id=$1 ORDER BY id',[expense.body.data.id])).rows;
  // Failed transitions must leave both membership and administrator unchanged.
  status(await a.write('/blocks/'+old+'/leave'),409);
  status(await a.write('/blocks/'+old+'/leave','POST',{successorId:c.id}),404);
  status(await a.write('/blocks/'+old+'/leave','POST',{successorId:a.id}),409);
  status(await a.write('/blocks/'+old+'/leave','POST',{archive:true,onlyIfAlone:true}),409);
  status(await b.write('/blocks/'+old+'/leave','POST',{successorId:a.id}),403);
  status(await a.write('/blocks/'+old+'/leave','POST',{successorId:b.id,archive:true}),409);
  assert.equal((await a.send('/me/block')).body.data.role,'admin');
  assert.equal((await b.send('/me/block')).body.data.role,'member');
  status(await a.write('/blocks/'+old+'/leave','POST',{successorId:b.id}),204);
  assert.equal((await a.send('/me/block')).body.data,null);
  assert.equal((await b.send('/me/block')).body.data.role,'admin');
  status(await a.send('/blocks/'+old+'/tasks'),404);
  status(await a.send('/blocks/'+old+'/expenses'),404);
  const retainedTask=(await b.send('/blocks/'+old+'/tasks')).body.data.find((row:{id:string})=>row.id===task.body.data.id);
  assert.ok(retainedTask);
  assert.deepEqual(retainedTask.assigneeIds,[b.id]);
  assert.deepEqual((await db.db.query('SELECT * FROM expense_splits WHERE expense_id=$1 ORDER BY user_id',[expense.body.data.id])).rows,financialBefore);
  assert.deepEqual((await db.db.query('SELECT * FROM ledger_entries WHERE expense_id=$1 ORDER BY id',[expense.body.data.id])).rows,ledgerBefore);
  // Joining the new block still needs its administrator's decision.
  const request=await a.write('/blocks/'+next+'/join-requests');
  status(request,201);
  status(await a.send('/blocks/'+next+'/tasks'),404);
  status(await c.write('/join-requests/'+request.body.data.id+'/decision','POST',{decision:'approve'}),200);
  assert.equal((await a.send('/me/block')).body.data.id,next);
  // Ordinary member leaves without affecting the remaining administrator.
  status(await a.write('/blocks/'+next+'/leave'),204);
  assert.equal((await c.send('/me/block')).body.data.role,'admin');
  // Only an actually empty block can use the guarded archive flow.
  status(await b.write('/blocks/'+old+'/leave','POST',{archive:true,onlyIfAlone:true}),204);
  assert.ok((await db.db.query('SELECT archived_at FROM blocks WHERE id=$1',[old])).rows[0].archived_at);
  assert.deepEqual((await db.db.query('SELECT * FROM expense_splits WHERE expense_id=$1 ORDER BY user_id',[expense.body.data.id])).rows,financialBefore);
  assert.deepEqual((await db.db.query('SELECT * FROM ledger_entries WHERE expense_id=$1 ORDER BY id',[expense.body.data.id])).rows,ledgerBefore);
  const fresh=await b.write('/blocks','POST',{floorId,label:'После переезда'});
  status(fresh,201);
  assert.equal((await b.send('/me/block')).body.data.id,fresh.body.data.id);
});
