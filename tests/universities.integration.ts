import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {buildApp} from '../server/app.ts';
import {config} from '../server/core.ts';
import {importUniversities} from '../server/db/university-import.ts';
import {testDatabase} from './database.ts';
import {browserless,password} from './helpers.ts';

test('official university catalog keeps IDs and links, paginates Unicode search and persists profile selections',async t=>{
  const origin='http://127.0.0.1:3213';
  const testDb=await testDatabase();
  t.after(()=>testDb.close());
  const input=JSON.parse(await readFile(new URL('../server/db/data/russian-universities.json',import.meta.url),'utf8'));
  const mai=input.records.find((row:{shortName:string})=>row.shortName==='МАИ');
  assert.ok(mai);
  const {db}=testDb;
  const {rows:[prior]}=await db.query('INSERT INTO universities(name,city) VALUES($1,$2) RETURNING id',[mai.name,mai.city]);
  const {rows:[dormitory]}=await db.query("INSERT INTO dormitories(university_id,name,timezone) VALUES($1,'QA fixture','Europe/Moscow') RETURNING id",[prior.id]);
  const {rows:[floor]}=await db.query("INSERT INTO floors(dormitory_id,label) VALUES($1,'2') RETURNING id",[dormitory.id]);
  const first=await importUniversities(db,input);
  assert.deepEqual(first,{total:input.records.length,inserted:input.records.length-1,updated:1,unchanged:0});
  for(const result of await Promise.all([importUniversities(db,input),importUniversities(db,input)])) {
    assert.deepEqual(result,{total:first.total,inserted:0,updated:0,unchanged:first.total});
  }
  assert.equal((await db.query('SELECT COUNT(*)::int AS count FROM universities WHERE source_key IS NOT NULL')).rows[0].count,first.total);
  assert.equal((await db.query('SELECT university_id FROM dormitories WHERE id=$1',[dormitory.id])).rows[0].university_id,prior.id);
  assert.equal((await db.query('SELECT dormitory_id FROM floors WHERE id=$1',[floor.id])).rows[0].dormitory_id,dormitory.id);

  const settings=config({...process.env,APP_ORIGIN:origin,DATABASE_URL:testDb.url,MAIL_JOB_KEY:randomBytes(32).toString('hex')});
  const app=await buildApp(settings,{logs:false});
  t.after(()=>app.close());
  await app.listen({host:'127.0.0.1',port:3213});
  const visitor=browserless(origin);
  const find=(query:string,limit=50,cursor?:string)=>visitor.send('/universities?'+new URLSearchParams({query,limit:String(limit),...(cursor?{cursor}:{})}));
  for(const query of ['МАИ','маи','авиационныи\u0306','авиационный']) {
    const found=await find(query);
    assert.equal(found.status,200);
    assert.ok(found.body.data.some((row:{id:string})=>row.id===prior.id),query);
    if(query.length===3) assert.equal(found.body.data[0].id,prior.id);
  }
  assert.deepEqual((await find('неттакоговуза-012345')).body,{data:[],meta:{nextCursor:null}});
  const ids=new Set<string>();
  let cursor:string|undefined;
  do {
    const page=await find('',19,cursor);
    assert.equal(page.status,200);
    const rows=page.body.data;
    assert.ok(rows.length>0&&rows.length<=19);
    for(const row of rows) { assert.ok(!ids.has(row.id)); ids.add(row.id); }
    cursor=page.body.meta.nextCursor;
    if(cursor) assert.equal((await find('МАИ',19,cursor)).status,400);
  } while(cursor);
  assert.equal(ids.size,first.total+1);
  assert.deepEqual((await visitor.send('/universities/'+prior.id)).body.data,{id:prior.id,name:mai.name,shortName:'МАИ',city:mai.city});
  assert.equal((await visitor.send('/universities/'+randomUUID())).status,404);
  assert.equal((await visitor.send('/universities/'+prior.id+'/dormitories')).status,401);

  const second=(await find('баумана')).body.data[0];
  assert.ok(second?.id&&second.id!==prior.id);
  const credentials={name:'QA',username:'catalogqa',email:'catalogqa@example.test',password};
  const register=(universityId:string)=>visitor.write('/auth/register','POST',{...credentials,universityId});
  const absent=await register(randomUUID());
  assert.equal(absent.status,422);
  assert.equal(absent.body.error.code,'INVALID_UNIVERSITY');
  assert.equal((await register(prior.id)).status,201);
  await db.query('UPDATE users SET email_verified_at=now() WHERE email_key=$1',[credentials.email]);
  const login=(client=visitor)=>client.write('/auth/login','POST',{email:credentials.email,password});
  assert.equal((await login()).status,200);
  assert.equal((await visitor.send('/dormitories/'+dormitory.id+'/floors')).body.data[0].id,floor.id);
  assert.deepEqual((await visitor.send('/universities/'+second.id+'/dormitories')).body.data,[]);
  const profile=(await visitor.send('/me')).body.data;
  assert.equal(profile.universityId,prior.id);
  const located=await visitor.write('/me','PATCH',{version:profile.version,dormitoryId:dormitory.id,floor:'2',room:'123'});
  assert.equal(located.status,200);
  assert.equal((await visitor.write('/me','PATCH',{version:located.body.data.version,universityId:second.id,dormitoryId:dormitory.id})).status,404);
  const saved=await visitor.write('/me','PATCH',{version:located.body.data.version,universityId:second.id});
  assert.equal(saved.status,200);
  assert.equal((await visitor.write('/auth/logout')).status,204);
  const returning=browserless(origin);
  assert.equal((await login(returning)).status,200);
  const current=(await returning.send('/me')).body.data;
  assert.deepEqual([current.universityId,current.dormitoryId,current.floor,current.room],[second.id,null,null,null]);
});
