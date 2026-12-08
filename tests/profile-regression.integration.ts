import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {test} from 'node:test';
import {buildApp} from '../server/app.ts';
import {config} from '../server/core.ts';
import {testDatabase} from './database.ts';
import {browserless,password} from './helpers.ts';

test('partial profile updates clear only dependent location fields',async t=>{
  const {client,db}=await fixture(t,3217);
  const old='10000000-0000-4000-8000-000000000001';
  const dorm='10000000-0000-4000-8000-000000000002';
  const {rows:[next]}=await db.query("INSERT INTO universities(name,city) VALUES('QA new','QA') RETURNING id");
  const current=(await client.send('/me')).body.data;
  const located=await client.write('/me','PATCH',{version:current.version,universityId:old,dormitoryId:dorm,floor:'3',room:'12'});
  assert.equal(located.status,200);
  const changed=await client.write('/me','PATCH',{version:located.body.data.version,universityId:next.id});
  assert.equal(changed.status,200);
  assert.deepEqual([changed.body.data.universityId,changed.body.data.dormitoryId,changed.body.data.floor,changed.body.data.room],[next.id,null,null,null]);
});

test('public people search is case insensitive for Cyrillic names and interests in a C locale',async t=>{
  const {client,db}=await fixture(t,3218);
  await db.query("UPDATE users SET name='АЛЁНА' WHERE username='qauser'");
  await db.query(`UPDATE user_profiles SET interests=ARRAY['Настольные игры'],visibility='{"interests":true}'`);
  for(const params of [new URLSearchParams({query:'алёна'}),new URLSearchParams({interest:'НАСТОЛЬНЫЕ ИГРЫ'})]) {
    const found=await client.send('/users?'+params);
    assert.equal(found.status,200);
    assert.ok(found.body.data.some((row:{username:string})=>row.username==='qauser'),params.toString());
  }
});

async function fixture(t:import('node:test').TestContext,port:number) {
  const storage=await testDatabase();
  const origin='http://127.0.0.1:'+port;
  const app=await buildApp(config({...process.env,APP_ORIGIN:origin,DATABASE_URL:storage.url,MAIL_JOB_KEY:randomBytes(32).toString('hex')}),{logs:false});
  t.after(async()=>{await app.close();await storage.close();});
  await app.listen({host:'127.0.0.1',port});
  const client=browserless(origin);
  const email='qauser@example.test';
  assert.equal((await client.write('/auth/register','POST',{email,password,name:'QA',username:'qauser'})).status,201);
  await storage.db.query('UPDATE users SET email_verified_at=now() WHERE email_key=$1',[email]);
  assert.equal((await client.write('/auth/login','POST',{email,password})).status,200);
  return {client,db:storage.db};
}
