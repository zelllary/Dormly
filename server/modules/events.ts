import type {FastifyInstance} from 'fastify';
import type pg from 'pg';
import {z} from 'zod';
import {conflict,data,forbidden,HttpError,idParam,missing,parse,title,uuid,version} from '../core.ts';
import {transaction,type Database} from '../db/index.ts';
import type {Identity} from './auth.ts';
import {checkVersion,once,requestKey,signal} from './shared.ts';

const visibility=z.enum(['platform','block','floor','dormitory']);
const timezone=z.string().min(1).max(80).refine(value=>{
  if(!/^[A-Za-z][A-Za-z0-9_+\-/]*$/.test(value)) return false;
  try {new Intl.DateTimeFormat('en',{timeZone:value}); return true;} catch {return false;}
});
const input=z.strictObject({title,description:z.string().trim().min(1).max(2000),startsAt:z.iso.datetime({offset:true}),timezone,
  venue:z.string().trim().min(1).max(150),type:z.string().trim().min(1).max(40),visibility,capacity:z.number().int().min(1).max(1000).nullable().optional(),
  coverFileId:uuid.nullable().optional()});
type EventInput=z.infer<typeof input>;

const fields=`e.id,e.organizer_id AS "organizerId",e.title,e.description,e.starts_at AS "startsAt",e.timezone,e.venue,e.type,e.visibility,e.capacity,
  e.cover_file_id AS "coverFileId",e.version,e.cancelled_at AS "cancelledAt",
  (SELECT count(*)::int FROM event_participants p WHERE p.event_id=e.id AND p.status='joined') AS attendees,
  EXISTS(SELECT 1 FROM event_participants p WHERE p.event_id=e.id AND p.user_id=$1 AND p.status='joined') AS joined`;
export async function eventRights(tx:Database,id:string,actor:string) {
  if(!(await tx.query('SELECT 1 FROM event_access WHERE event_id=$1 AND user_id=$2',[id,actor])).rowCount) throw missing();
}
async function event(tx:Database,id:string,actor:string) {
  const {rows:[row]}=await tx.query(`SELECT ${fields} FROM events e JOIN event_access a ON a.event_id=e.id AND a.user_id=$1 WHERE e.id=$2`,[actor,id]);
  if(!row) throw missing();
  return row;
}
async function scope(tx:Database,actor:string,kind:EventInput['visibility']) {
  if(kind==='platform') return null;
  const {rows:[a]}=await tx.query('SELECT * FROM residence_access WHERE user_id=$1',[actor]);
  if(!a||kind!=='block'&&!a.affiliated) throw forbidden();
  return kind==='block'?a.block_id:kind==='floor'?a.floor_id:a.dormitory_id;
}
async function validate(tx:Database,actor:string,payload:EventInput,newDate:boolean) {
  if(newDate && Date.parse(payload.startsAt)<=Date.now()) throw new HttpError(422,'PAST_EVENT','Выберите время в будущем');
  if(payload.coverFileId && !(await tx.query("SELECT 1 FROM files WHERE id=$1 AND owner_id=$2 AND purpose='event-cover'",[payload.coverFileId,actor])).rowCount) throw missing();
  return scope(tx,actor,payload.visibility);
}
async function audit(tx:Database,actor:string,id:string,kind:string,before:unknown,after:unknown,version:number,reason?:string) {
  await tx.query('INSERT INTO event_history(event_id,actor_id,action,prior,after,reason) VALUES($1,$2,$3,$4,$5,$6)',
    [id,actor,kind,before?JSON.stringify(before):null,after?JSON.stringify(after):null,reason??null]);
  await signal(tx,{type:'event.'+kind,resourceId:id,actor,version});
}
export async function eventRoutes(app:FastifyInstance,db:pg.Pool,auth:Identity) {
  for(const route of ['/events','/me/events']) app.get(route,async req=>{
    const actor=(await auth.requireActor(req)).id;
    const filter=parse(z.strictObject({type:z.string().trim().max(40).optional(),visibility:visibility.optional(),
      limit:z.coerce.number().int().min(1).max(100).default(10),cursor:z.string().max(600).optional(),
      upcoming:z.enum(['true','false']).optional()}),req.query);
    let after:[string,string]|undefined;
    if(filter.cursor) {
      let decoded:unknown;
      try {decoded=JSON.parse(Buffer.from(filter.cursor,'base64url').toString('utf8'));}
      catch {throw new HttpError(422,'VALIDATION_ERROR','Некорректная страница мероприятий');}
      after=parse(z.tuple([z.iso.datetime({offset:true}),uuid]),decoded);
    }
    const mine=route==='/me/events';
    const {rows}=await db.query(`SELECT ${fields},
      to_char(e.starts_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "pageStart"
      FROM events e JOIN event_access a ON a.event_id=e.id AND a.user_id=$1
      WHERE ($2::text IS NULL OR e.type=$2) AND ($3::text IS NULL OR e.visibility=$3)
      AND (NOT $4::boolean OR e.organizer_id=$1 OR EXISTS(SELECT 1 FROM event_participants p WHERE p.event_id=e.id AND p.user_id=$1 AND p.status='joined'))
      AND (NOT $5::boolean OR (e.cancelled_at IS NULL AND e.starts_at>=now()))
      AND ($6::timestamptz IS NULL OR (e.starts_at,e.id)>($6::timestamptz,$7::uuid))
      ORDER BY e.starts_at,e.id LIMIT $8`,[actor,filter.type??null,filter.visibility??null,mine,
        filter.upcoming==='true',after?.[0]??null,after?.[1]??null,filter.limit+1]);
    const page=rows.slice(0,filter.limit);
    const last=page.at(-1);
    const types=(await db.query(`SELECT DISTINCT e.type FROM events e JOIN event_access a ON a.event_id=e.id AND a.user_id=$1 ORDER BY e.type`,[actor])).rows.map(row=>row.type);
    return {...data(page.map(({pageStart,...row})=>row)),meta:{types,
      nextCursor:rows.length>filter.limit?Buffer.from(JSON.stringify([last.pageStart,last.id])).toString('base64url'):null}};
  });
  app.get('/events/:id',async req=>data(await event(db,idParam(req),(await auth.requireActor(req)).id)));
  app.post('/events',async(req,reply)=>{
    const actor=(await auth.requireActor(req)).id;
    const body=parse(input,req.body);
    const key=requestKey(req);
    const row=await transaction(db,async tx=>{
      await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,8))',[actor]);
      return once(tx,actor,'event:create',key,body,async()=>{
        const target=await validate(tx,actor,body,true);
        const {rows:[record]}=await tx.query(`INSERT INTO events(organizer_id,title,description,starts_at,timezone,venue,type,visibility,scope_id,capacity,cover_file_id)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
          [actor,body.title,body.description,body.startsAt,body.timezone,body.venue,body.type,body.visibility,target,body.capacity??null,body.coverFileId??null]);
        const next=await event(tx,record.id,actor);
        await audit(tx,actor,record.id,'created',null,next,1);
        return next;
      }).then(row=>event(tx,row.id,actor));
    });
    return reply.code(201).send(data(row));
  });
  app.patch('/events/:id',async req=>{
    const actor=(await auth.requireActor(req)).id;
    const id=idParam(req);
    const update=parse(input.partial().extend({version}),req.body);
    return data(await transaction(db,async tx=>{
      const base=(await tx.query('SELECT scope_id FROM events WHERE id=$1 FOR UPDATE',[id])).rows[0];
      const before=await event(tx,id,actor);
      if(before.organizerId!==actor) throw forbidden();
      checkVersion(before.version,update.version);
      if(before.cancelledAt) throw conflict('Событие отменено');
      const startsAt=update.startsAt??before.startsAt.toISOString();
      const body:EventInput={...before,...update,startsAt};
      const target=await validate(tx,actor,body,!!update.startsAt);
      if (before.attendees && (body.visibility!==before.visibility||target!==base.scope_id)) throw conflict('Нельзя менять аудиторию после записи участников');
      if(body.capacity!=null&&body.capacity<before.attendees) throw conflict('Мест меньше, чем записавшихся участников');
      await tx.query(`UPDATE events SET title=$2,description=$3,starts_at=$4,timezone=$5,venue=$6,type=$7,visibility=$8,scope_id=$9,
        capacity=$10,cover_file_id=$11,version=version+1 WHERE id=$1`,
        [id,body.title,body.description,startsAt,body.timezone,body.venue,body.type,body.visibility,target,body.capacity??null,body.coverFileId??null]);
      const next=await event(tx,id,actor);
      await audit(tx,actor,id,'changed',before,next,next.version);
      return next;
    }));
  });
  app.post('/events/:id/cancel',async req=>{
    const actor=(await auth.requireActor(req)).id;
    const id=idParam(req);
    const body=parse(z.strictObject({version,reason:z.string().trim().min(1).max(300)}),req.body);
    return data(await transaction(db,async tx=>{
      await tx.query('SELECT id FROM events WHERE id=$1 FOR UPDATE',[id]);
      const before=await event(tx,id,actor);
      if(before.organizerId!==actor) throw forbidden();
      if(before.cancelledAt) return before;
      checkVersion(before.version,body.version);
      await tx.query('UPDATE events SET cancelled_at=now(),version=version+1 WHERE id=$1',[id]);
      const next=await event(tx,id,actor);
      await audit(tx,actor,id,'cancelled',before,next,next.version,body.reason);
      return next;
    }));
  });
  for(const method of ['POST','DELETE'] as const) app.route({method,url:'/events/:id/participation',handler:async req=>{
    const actor=(await auth.requireActor(req)).id;
    const id=idParam(req);
    return data(await transaction(db,async tx=>{
      // Match the order used when leaving a block: residence first, then event.
      await tx.query(`SELECT b.id FROM blocks b JOIN residence_access a ON a.block_id=b.id
        WHERE a.user_id=$1 FOR UPDATE OF b`,[actor]);
      await tx.query('SELECT id FROM events WHERE id=$1 FOR UPDATE',[id]);
      const before=await event(tx,id,actor);
      const join=method==='POST';
      if(before.joined===join) return before;
      if(join&&(before.cancelledAt||before.startsAt<=new Date())) throw conflict('Запись уже закрыта');
      if(join&&before.capacity!==null&&before.attendees>=before.capacity) throw conflict('Свободных мест нет');
      await tx.query(`INSERT INTO event_participants(event_id,user_id,status) VALUES($1,$2,$3)
        ON CONFLICT(event_id,user_id) DO UPDATE SET status=excluded.status,updated_at=now()`,[id,actor,join?'joined':'cancelled']);
      const after=await event(tx,id,actor);
      await audit(tx,actor,id,join?'joined':'left',null,null,after.version);
      return after;
    }));
  }});
  app.get('/events/:id/participants',async req=>{
    const actor=(await auth.requireActor(req)).id;
    const id=idParam(req);
    await eventRights(db,id,actor);
    return data((await db.query(`SELECT u.id,u.name,u.username FROM event_participants p JOIN users u ON u.id=p.user_id
      JOIN event_access viewer ON viewer.event_id=p.event_id AND viewer.user_id=$2
      JOIN event_access participant ON participant.event_id=p.event_id AND participant.user_id=p.user_id
      WHERE p.event_id=$1 AND p.status='joined' ORDER BY u.username,u.id LIMIT 100`,[id,actor])).rows);
  });
}
