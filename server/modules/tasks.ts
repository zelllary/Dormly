import { Temporal } from '@js-temporal/polyfill';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { conflict, data, day, digest, forbidden, HttpError, idParam, missing, parse, title, uuid, version } from '../core.ts';
import { transaction, type Database } from '../db/index.ts';
import type { Identity } from './auth.ts';
import { lockBlock, membership } from './groups.ts';
import { requireRoomScope,roomField,scopeFilter,scopeSql } from './group-rooms.ts';

const category = z.enum(['cleaning','kitchen','shopping','general']);
const status = z.enum(['active','done']);
const instant = z.iso.datetime({offset:true});
const assignees = z.array(uuid).max(50).refine(ids => new Set(ids).size===ids.length);
const taskInput = z.strictObject({title,category,assigneeIds:assignees.default([]),dueAt:instant.nullable().default(null),roomId:roomField});
const seriesInput = z.strictObject({
  title,category,assigneeIds:assignees.default([]),cadence:z.enum(['daily','weekly']),
  interval:z.number().int().min(1).max(52),weekdays:z.array(z.number().int().min(1).max(7)).max(7).default([]),
  localTime:z.iso.time({precision:-1}),startDate:day,endDate:day.nullable().default(null)
});
type TaskInput = z.infer<typeof taskInput>;
type SeriesInput = z.infer<typeof seriesInput>;
type Task = {
  id:string; blockId:string; title:string; category:TaskInput['category']; status:'active'|'done'; version:number;
  dueAt:Date|null; createdAt:Date; createdBy:string; completedBy:string|null; completedAt:Date|null;
  seriesId:string|null; occurrenceOn:string|null; assigneeIds:string[]; roomId:string|null;
};
type Series = Omit<SeriesInput,'assigneeIds'> & { id:string; blockId:string; roomId:string|null; timezone:string; createdBy:string; active:boolean; version:number; membershipIds:string[] };

const taskFields = `t.id,t.block_id AS "blockId",t.room_id AS "roomId",t.title,t.category,t.status,t.version,t.due_at AS "dueAt",
  t.created_at AS "createdAt",t.created_by AS "createdBy",t.completed_by AS "completedBy",t.completed_at AS "completedAt",
  t.series_id AS "seriesId",t.occurrence_on::text AS "occurrenceOn",
  ARRAY(SELECT m.user_id FROM task_assignees a JOIN block_memberships m ON m.id=a.membership_id
    WHERE a.task_id=t.id ORDER BY m.user_id) AS "assigneeIds"`;
const seriesFields = `id,block_id AS "blockId",room_id AS "roomId",created_by AS "createdBy",title,category,timezone,cadence,every AS interval,
  weekdays,to_char(local_time,'HH24:MI') AS "localTime",start_date::text AS "startDate",end_date::text AS "endDate",active,version,
  assignee_memberships AS "membershipIds"`;
const dayIn = (zone:string) => Temporal.Now.plainDateISO(zone);
const recurrenceError = (message:string) => new HttpError(422,'VALIDATION_ERROR',message);

export function occurrences(series: Pick<Series,'startDate'|'endDate'|'cadence'|'interval'|'weekdays'|'timezone'|'localTime'>,
  from:Temporal.PlainDate, through:Temporal.PlainDate) {
  const start = Temporal.PlainDate.from(series.startDate);
  const anchor = start.subtract({days:start.dayOfWeek-1});
  const end = series.endDate ? Temporal.PlainDate.from(series.endDate) : through;
  const result: Array<{date:string; dueAt:string}> = [];
  for (let date=Temporal.PlainDate.compare(start,from)>0?start:from;
       Temporal.PlainDate.compare(date,through)<=0 && Temporal.PlainDate.compare(date,end)<=0; date=date.add({days:1})) {
    const daily = series.cadence==='daily';
    const elapsed = (daily?start:anchor).until(date).days;
    if (daily ? elapsed%series.interval!==0 : Math.floor(elapsed/7)%series.interval!==0 || !series.weekdays.includes(date.dayOfWeek)) continue;
    const local = date.toPlainDateTime(series.localTime);
    result.push({date:date.toString(),dueAt:local.toZonedDateTime(series.timezone,{disambiguation:'compatible'}).toInstant().toString()});
  }
  return result;
}

async function timezone(tx:Database,blockId:string) {
  return (await tx.query("SELECT coalesce(d.timezone,'UTC') AS timezone FROM blocks b LEFT JOIN dormitories d ON d.id=b.dormitory_id WHERE b.id=$1",[blockId])).rows[0].timezone as string;
}

function checkSeries(input:SeriesInput, today:Temporal.PlainDate) {
  if (input.startDate<today.toString() || input.startDate>today.add({days:366}).toString() ||
      input.endDate && input.endDate<input.startDate ||
      input.cadence==='weekly' && (!input.weekdays.length || new Set(input.weekdays).size!==input.weekdays.length)) {
    throw recurrenceError('Проверьте даты и дни повторения');
  }
}

async function resolvedAssignees(tx:Database,blockId:string,ids:string[],roomId:string|null=null) {
  const result=await tx.query(`SELECT id FROM block_memberships WHERE block_id=$1 AND user_id=ANY($2::uuid[])
    AND left_at IS NULL AND ($3::uuid IS NULL OR room_id=$3)`,[blockId,ids,roomId]);
  if (result.rowCount!==ids.length) throw new HttpError(422,'INVALID_ASSIGNEES',roomId?'Назначайте только участников этой комнаты':'Назначайте только участников этой группы');
  return result.rows.map(row=>row.id as string);
}

async function replaceAssignees(tx:Database,taskId:string,blockId:string,ids:string[]) {
  await tx.query('DELETE FROM task_assignees WHERE task_id=$1',[taskId]);
  await tx.query(`INSERT INTO task_assignees(task_id,block_id,membership_id)
    SELECT $1::uuid,$2::uuid,m.id FROM block_memberships m WHERE m.id=ANY($3::uuid[]) AND m.block_id=$2 AND m.left_at IS NULL`,[taskId,blockId,ids]);
}

async function task(tx:Database,id:string) {
  const result=await tx.query<Task>(`SELECT ${taskFields} FROM tasks t WHERE t.id=$1 AND t.deleted_at IS NULL`,[id]);
  if (!result.rowCount) throw missing();
  return result.rows[0];
}

async function record(tx:Database,row:{id:string;blockId:string;version:number},actor:string|null,action:string,before?:Task|null,after?:Task|null) {
  await tx.query('INSERT INTO task_history(task_id,actor_id,action,before,after) VALUES($1,$2,$3,$4,$5)',
    [row.id,actor,action,before?JSON.stringify(before):null,after?JSON.stringify(after):null]);
  const newAssignees=after?.assigneeIds.filter(id=>!before?.assigneeIds.includes(id))??[];
  await tx.query('INSERT INTO outbox_events(type,block_id,resource_id,version,actor_id,details) VALUES($1,$2,$3,$4,$5,$6)',
    [action==='delete'?'task.deleted':'task.changed',row.blockId,row.id,row.version,actor,{newAssignees}]);
}
async function seriesChanged(tx:Database,row:Series,actor:string,revision=row.version) {
  await tx.query(`INSERT INTO outbox_events(type,block_id,resource_id,version,actor_id)
    VALUES('task.series.changed',$1,$2,$3,$4)`,[row.blockId,row.id,revision,actor]);
}

async function warnings(tx:Database,blockId:string,dueAt:Date|string|null,exclude:string,roomId:string|null=null) {
  if (!dueAt) return [];
  const others=await tx.query(`SELECT 1 FROM tasks WHERE block_id=$1 AND id<>$2 AND due_at=$3 AND (room_id IS NULL OR room_id=$4::uuid)
    AND deleted_at IS NULL AND status='active' LIMIT 1`,[blockId,exclude,dueAt,roomId]);
  return others.rowCount?['На это время уже назначено дело']:[];
}

async function onceCreated<T>(tx:Database,actor:string,scope:string,key:string,body:unknown,create:()=>Promise<T>):Promise<T> {
  const fingerprint=digest(JSON.stringify(body));
  const cached=(await tx.query<{request_hash:string;result:T}>(
    "SELECT request_hash,result FROM idempotency_records WHERE actor_id=$1 AND scope=$2 AND key=$3 AND created_at>now()-interval '24 hours'",[actor,scope,key])).rows[0];
  if (cached) {
    if (cached.request_hash!==fingerprint) throw conflict('Ключ запроса уже использован');
    return cached.result;
  }
  const result=await create();
  await tx.query(`INSERT INTO idempotency_records(actor_id,scope,key,request_hash,result) VALUES($1,$2,$3,$4,$5)
    ON CONFLICT(actor_id,scope,key) DO UPDATE SET request_hash=excluded.request_hash,result=excluded.result,created_at=now()`,[actor,scope,key,fingerprint,JSON.stringify(result)]);
  return result;
}

async function createTask(tx:Database,blockId:string,actor:string,input:TaskInput) {
  const roomId=input.roomId??null;
  const ids=await resolvedAssignees(tx,blockId,input.assigneeIds,roomId);
  const row=(await tx.query('INSERT INTO tasks(block_id,created_by,title,category,due_at,room_id) VALUES($1,$2,$3,$4,$5,$6) RETURNING id',
    [blockId,actor,input.title,input.category,input.dueAt,roomId])).rows[0];
  await replaceAssignees(tx,row.id,blockId,ids);
  const result=await task(tx,row.id);
  await record(tx,result,actor,'create',null,result);
  return {...result,warnings:await warnings(tx,blockId,input.dueAt,row.id,roomId)};
}

async function generate(tx:Database,series:Series,from?:Temporal.PlainDate,restore=false,through?:Temporal.PlainDate) {
  const today=dayIn(series.timezone);
  const dates=occurrences(series,from??today.subtract({days:7}),through??today.add({days:30}));
  const overlaps=new Set<string>();
  const {rows:eligible}=await tx.query<{id:string}>(`SELECT id FROM block_memberships WHERE id=ANY($1::uuid[]) AND left_at IS NULL
    AND ($2::uuid IS NULL OR room_id=$2)`,[series.membershipIds,series.roomId]);
  for (const occurrence of dates) {
    const result=await tx.query(`INSERT INTO tasks(block_id,created_by,title,category,due_at,series_id,occurrence_on,room_id)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(series_id,occurrence_on) ${restore
        ? "DO UPDATE SET title=excluded.title,category=excluded.category,due_at=excluded.due_at,deleted_at=NULL,updated_at=now(),version=tasks.version+1 WHERE tasks.status='active' AND NOT tasks.exception"
        : 'DO NOTHING'} RETURNING id`,[series.blockId,series.createdBy,series.title,series.category,occurrence.dueAt,series.id,occurrence.date,series.roomId]);
    if (!result.rowCount) continue;
    const id=result.rows[0].id;
    await replaceAssignees(tx,id,series.blockId,eligible.map(row=>row.id));
    const item=await task(tx,id);
    await record(tx,item,null,'series.generate',null,item);
    for (const warning of await warnings(tx,series.blockId,occurrence.dueAt,id,series.roomId)) overlaps.add(warning);
  }
  return [...overlaps];
}

export async function generateDuties(db:pg.Pool) {
  const pending=await db.query<{id:string;blockId:string}>(
    `SELECT s.id,s.block_id AS "blockId" FROM task_series s JOIN blocks b ON b.id=s.block_id
     WHERE s.active AND b.archived_at IS NULL AND (s.end_date IS NULL OR s.end_date>current_date-8)`);
  for (const {id,blockId} of pending.rows) {
    await transaction(db,async tx=>{
      const exists=await tx.query('SELECT id FROM blocks WHERE id=$1 AND archived_at IS NULL FOR UPDATE',[blockId]);
      if (!exists.rowCount) return;
      const row=(await tx.query<Series>(`SELECT ${seriesFields} FROM task_series WHERE id=$1 AND active`,[id])).rows[0];
      if (row) await generate(tx,row);
    });
  }
}

export async function taskRoutes(app:FastifyInstance,db:pg.Pool,auth:Identity) {
  async function blockAction<T>(req:Parameters<Identity['requireActor']>[0],action:(tx:pg.PoolClient,blockId:string,actor:string,roomId:string|null)=>Promise<T>) {
    const actor=await auth.requireActor(req);
    const blockId=idParam(req,'blockId');
    return transaction(db,async tx=>{
      await lockBlock(tx,blockId);
      const member=await membership(tx,blockId,actor.id);
      return action(tx,blockId,actor.id,member.roomId);
    });
  }

  async function taskAction<T>(req:Parameters<Identity['requireActor']>[0],action:(tx:pg.PoolClient,before:Task,actor:string,role:string)=>Promise<T>) {
    const actor=await auth.requireActor(req);
    const id=idParam(req);
    return transaction(db,async tx=>{
      const found=(await tx.query('SELECT block_id FROM tasks WHERE id=$1 AND deleted_at IS NULL',[id])).rows[0];
      if (!found) throw missing();
      await lockBlock(tx,found.block_id);
      const member=await membership(tx,found.block_id,actor.id);
      const before=await task(tx,id);
      requireRoomScope(before.roomId,member.roomId);
      return action(tx,before,actor.id,member.role);
    });
  }

  const queryFilters=z.strictObject({
    status:status.optional(),category:category.optional(),assigneeId:uuid.optional(),
    dueFrom:instant.optional(),dueTo:instant.optional(),sort:z.enum(['due','created']).default('due'),cursor:uuid.optional(),scope:scopeFilter
  });
  app.get('/blocks/:blockId/tasks',async req=>blockAction(req,async(tx,id,_actor,roomId)=>{
    const q=parse(queryFilters,req.query);
    const order=q.sort==='due'?"coalesce(t.due_at,'infinity'),t.created_at,t.id":"t.created_at,t.id";
    const after=q.sort==='due'?"(coalesce(t.due_at,'infinity'),t.created_at,t.id)>(coalesce(a.due_at,'infinity'),a.created_at,a.id)":"(t.created_at,t.id)>(a.created_at,a.id)";
    const result=await tx.query(`SELECT ${taskFields} FROM tasks t LEFT JOIN tasks a ON a.id=$7 AND a.block_id=t.block_id
        AND ${scopeSql('a.room_id','$8','$9')}
      WHERE t.block_id=$1 AND t.deleted_at IS NULL AND ($2::text IS NULL OR t.status=$2)
      AND ${scopeSql('t.room_id','$8','$9')}
      AND ($3::text IS NULL OR t.category=$3) AND ($4::timestamptz IS NULL OR t.due_at>=$4)
      AND ($5::timestamptz IS NULL OR t.due_at<$5)
      AND ($6::uuid IS NULL OR EXISTS(SELECT 1 FROM task_assignees s JOIN block_memberships m ON m.id=s.membership_id WHERE s.task_id=t.id AND m.user_id=$6))
      AND ($7::uuid IS NULL OR (${after})) ORDER BY ${order} LIMIT 51`,
      [id,q.status??null,q.category??null,q.dueFrom??null,q.dueTo??null,q.assigneeId??null,q.cursor??null,roomId,q.scope]);
    return {data:result.rows.slice(0,50),meta:{nextCursor:result.rows.length>50?result.rows[49].id:null}};
  }));
  app.get('/tasks/:id',async req=>taskAction(req,async(_tx,before)=>data(before)));
  app.post('/blocks/:blockId/tasks',async (req,reply)=>{
    const body=parse(taskInput,req.body);
    const key=parse(uuid,req.headers['idempotency-key']);
    const row=await blockAction(req,async(tx,id,actor,roomId)=>{
      requireRoomScope(body.roomId,roomId);
      return onceCreated(tx,actor,id,key,body,()=>createTask(tx,id,actor,body));
    });
    return reply.code(201).send(data({...row,roomId:row.roomId??null}));
  });
  app.patch('/tasks/:id',async req=>{
    const patch=parse(z.strictObject({title,category,assigneeIds:assignees,dueAt:instant.nullable()}).partial().extend({version}),req.body);
    return taskAction(req,async(tx,before,actor,role)=>{
      if (before.createdBy!==actor && role!=='admin') throw forbidden();
      if (before.version!==patch.version) throw conflict();
      if (patch.assigneeIds) await replaceAssignees(tx,before.id,before.blockId,await resolvedAssignees(tx,before.blockId,patch.assigneeIds,before.roomId));
      const next={...before,...patch};
      await tx.query('UPDATE tasks SET title=$2,category=$3,due_at=$4,exception=(series_id IS NOT NULL),version=version+1,updated_at=now() WHERE id=$1',[before.id,next.title,next.category,next.dueAt]);
      const result=await task(tx,before.id);
      await record(tx,result,actor,'edit',before,result);
      return data({...result,warnings:await warnings(tx,before.blockId,next.dueAt,before.id,before.roomId)});
    });
  });
  app.patch('/tasks/:id/status',async req=>{
    const body=parse(z.strictObject({status,version}),req.body);
    return taskAction(req,async(tx,before,actor,role)=>{
      if (before.assigneeIds.length && !before.assigneeIds.includes(actor) && before.createdBy!==actor && role!=='admin') throw forbidden();
      if (before.version!==body.version) throw conflict();
      if (before.status===body.status) return data(before);
      await tx.query(`UPDATE tasks SET status=$2,completed_by=CASE WHEN $2='done' THEN $3::uuid END,
        completed_at=CASE WHEN $2='done' THEN now() END,version=version+1,updated_at=now() WHERE id=$1`,[before.id,body.status,actor]);
      if (body.status==='active') {
        await tx.query(`DELETE FROM task_assignees a USING block_memberships m WHERE a.task_id=$1 AND m.id=a.membership_id
          AND (m.left_at IS NOT NULL OR ($2::uuid IS NOT NULL AND m.room_id IS DISTINCT FROM $2))`,[before.id,before.roomId]);
      }
      const result=await task(tx,before.id);
      await record(tx,result,actor,'status',before,result);
      return data(result);
    });
  });
  app.post('/tasks/:id/claim',async req=>{
    const body=parse(z.strictObject({version}),req.body);
    return taskAction(req,async(tx,before,actor)=>{
      if (before.version!==body.version || before.assigneeIds.length || before.status!=='active') throw conflict('Задача уже назначена, изменена или завершена');
      await replaceAssignees(tx,before.id,before.blockId,await resolvedAssignees(tx,before.blockId,[actor],before.roomId));
      await tx.query('UPDATE tasks SET version=version+1,updated_at=now(),exception=(series_id IS NOT NULL) WHERE id=$1',[before.id]);
      const result=await task(tx,before.id);
      await record(tx,result,actor,'claim',before,result);
      return data(result);
    });
  });
  app.delete('/tasks/:id',async (req,reply)=>{
    const body=parse(z.strictObject({version}),req.body);
    await taskAction(req,async(tx,before,actor,role)=>{
      if (before.createdBy!==actor && role!=='admin') throw forbidden();
      if (before.version!==body.version) throw conflict();
      await tx.query('UPDATE tasks SET deleted_at=now(),exception=true,version=version+1,updated_at=now() WHERE id=$1',[before.id]);
      await record(tx,{...before,version:before.version+1},actor,'delete',before);
    });
    return reply.code(204).send();
  });
  app.get('/tasks/:id/history',async req=>taskAction(req,async(tx,before)=>data((await tx.query(
    'SELECT id,actor_id AS "actorId",action,before,after,created_at AS "createdAt" FROM task_history WHERE task_id=$1 ORDER BY id DESC LIMIT 100',[before.id])).rows)));

  function seriesBody(body:SeriesInput,zone:string) {
    checkSeries(body,dayIn(zone));
    return [body.title,body.category,body.cadence,body.interval,body.weekdays,body.localTime,body.startDate,body.endDate];
  }
  const projectSeries=({membershipIds:_,...row}:Series)=>row;
  app.get('/blocks/:blockId/task-series',async req=>blockAction(req,async(tx,id,_actor,roomId)=>{
    const {scope}=parse(z.strictObject({scope:scopeFilter}),req.query);
    const list=(await tx.query<Series>(`SELECT ${seriesFields} FROM task_series WHERE block_id=$1 AND ${scopeSql('room_id','$2','$3')}
      ORDER BY active DESC,start_date,id LIMIT 100`,[id,roomId,scope])).rows;
    return data(await Promise.all(list.map(async row=>({
      ...projectSeries(row),
      assigneeIds:(await tx.query(`SELECT user_id FROM block_memberships WHERE id=ANY($1::uuid[]) AND left_at IS NULL
        AND ($2::uuid IS NULL OR room_id=$2) ORDER BY user_id`,[row.membershipIds,row.roomId])).rows.map(item=>item.user_id)
    }))));
  }));
  app.post('/blocks/:blockId/task-series',async (req,reply)=>{
    const body=parse(seriesInput.extend({roomId:roomField}),req.body);
    const key=parse(uuid,req.headers['idempotency-key']);
    const result=await blockAction(req,async(tx,blockId,actor,memberRoom)=>{
      requireRoomScope(body.roomId,memberRoom);
      return onceCreated(tx,actor,'series:'+blockId,key,body,async()=>{
        const zone=await timezone(tx,blockId);
        const fields=seriesBody(body,zone);
        const roomId=body.roomId??null;
        const ids=await resolvedAssignees(tx,blockId,body.assigneeIds,roomId);
        const row=(await tx.query<Series>(`INSERT INTO task_series(block_id,created_by,timezone,assignee_memberships,title,category,cadence,every,weekdays,local_time,start_date,end_date,room_id)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING ${seriesFields}`,[blockId,actor,zone,ids,...fields,roomId])).rows[0];
        await seriesChanged(tx,row,actor);
        return {...projectSeries(row),warnings:await generate(tx,row,Temporal.PlainDate.from(body.startDate))};
      });
    });
    return reply.code(201).send(data({...result,roomId:result.roomId??null}));
  });
  async function seriesAction<T>(req:Parameters<Identity['requireActor']>[0],action:(tx:pg.PoolClient,row:Series,actor:string)=>Promise<T>) {
    const actor=await auth.requireActor(req);
    const id=idParam(req);
    return transaction(db,async tx=>{
      const initial=(await tx.query('SELECT block_id FROM task_series WHERE id=$1',[id])).rows[0];
      if (!initial) throw missing();
      await lockBlock(tx,initial.block_id);
      const member=await membership(tx,initial.block_id,actor.id);
      const row=(await tx.query<Series>(`SELECT ${seriesFields} FROM task_series WHERE id=$1`,[id])).rows[0];
      requireRoomScope(row.roomId,member.roomId);
      if (row.createdBy!==actor.id && member.role!=='admin') throw forbidden();
      return action(tx,row,actor.id);
    });
  }
  async function removeFuture(tx:Database,series:Series,from:string,actor:string,includeExceptions=false) {
    const result=await tx.query(`UPDATE tasks SET deleted_at=now(),version=version+1,updated_at=now()
      WHERE series_id=$1 AND occurrence_on>=$2 AND deleted_at IS NULL AND status='active' AND ($3 OR NOT exception)
      RETURNING id,block_id AS "blockId",version`,[series.id,from,includeExceptions]);
    for (const row of result.rows) await record(tx,row,actor,'delete');
  }
  app.patch('/task-series/:id',async req=>{
    const patch=parse(seriesInput.partial().extend({ version,fromOccurrence:day }),req.body);
    return seriesAction(req,async(tx,before,actor)=>{
      if (!before.active || before.version!==patch.version) throw conflict();
      const startDate=patch.startDate??patch.fromOccurrence;
      if (startDate<patch.fromOccurrence) throw recurrenceError('Дата начала не может предшествовать выбранному дежурству');
      const body={...before,...patch,startDate,assigneeIds:patch.assigneeIds??[]};
      const fields=seriesBody(body,before.timezone);
      const today=dayIn(before.timezone);
      const cutoff=Temporal.PlainDate.from(patch.fromOccurrence);
      if (patch.fromOccurrence<today.toString() || patch.fromOccurrence<before.startDate ||
          patch.fromOccurrence>today.add({days:30}).toString()) {
        throw recurrenceError('Выберите дату серии в ближайшие 30 дней');
      }
      await generate(tx,before,today,false,cutoff.subtract({days:1}));
      const ids=patch.assigneeIds ? await resolvedAssignees(tx,before.blockId,patch.assigneeIds,before.roomId) : before.membershipIds;
      const row=(await tx.query<Series>(`UPDATE task_series SET assignee_memberships=$2,title=$3,category=$4,cadence=$5,every=$6,weekdays=$7,
        local_time=$8,start_date=$9,end_date=$10,version=version+1 WHERE id=$1 RETURNING ${seriesFields}`,[before.id,ids,...fields])).rows[0];
      await removeFuture(tx,before,patch.fromOccurrence,actor);
      await seriesChanged(tx,row,actor);
      return data({...projectSeries(row),warnings:await generate(tx,row,Temporal.PlainDate.from(startDate),true)});
    });
  });
  app.delete('/task-series/:id',async (req,reply)=>{
    const body=parse(z.strictObject({version}),req.body);
    await seriesAction(req,async(tx,row,actor)=>{
      if (row.version!==body.version) throw conflict();
      await tx.query('UPDATE task_series SET active=false,version=version+1 WHERE id=$1',[row.id]);
      await removeFuture(tx,row,dayIn(row.timezone).toString(),actor,true);
      await seriesChanged(tx,row,actor,row.version+1);
    });
    return reply.code(204).send();
  });
  app.get('/blocks/:blockId/calendar',async req=>blockAction(req,async(tx,id,_actor,roomId)=>{
    const q=parse(z.strictObject({from:day,to:day,category:category.optional(),scope:scopeFilter}),req.query);
    const from=Temporal.PlainDate.from(q.from);
    const end=Temporal.PlainDate.from(q.to);
    const days=from.until(end).days;
    if (days<1 || days>93) throw recurrenceError('Выберите период до 93 дней');
    const zone=await timezone(tx,id);
    const list=await tx.query(`SELECT ${taskFields} FROM tasks t WHERE t.block_id=$1 AND t.deleted_at IS NULL
      AND t.due_at>=$2 AND t.due_at<$3 AND ($4::text IS NULL OR t.category=$4)
      AND ${scopeSql('t.room_id','$5','$6')} ORDER BY t.due_at,t.id LIMIT 1000`,
      [id,from.toZonedDateTime(zone).toInstant().toString(),end.toZonedDateTime(zone).toInstant().toString(),q.category??null,roomId,q.scope]);
    return data({timezone:zone,tasks:list.rows});
  }));
  app.get('/blocks/:blockId/sync',async req=>blockAction(req,async()=>data({fullRefetch:true})));
  app.post('/blocks/:blockId/task-imports',async (req,reply)=>{
    const input=parse(z.strictObject({confirmed:z.literal(true),items:z.array(taskInput.omit({roomId:true}).extend({sourceId:z.string().min(1).max(120)})).min(1).max(50)}),req.body);
    if (new Set(input.items.map(item=>item.sourceId)).size!==input.items.length) throw recurrenceError('Уберите повторяющиеся исходные записи');
    const result=await blockAction(req,async(tx,id,actor)=>{
      const imported=[];
      for (const item of input.items) {
        const previous=(await tx.query('SELECT task_id FROM local_import_items WHERE actor_id=$1 AND block_id=$2 AND source_task_id=$3',[actor,id,item.sourceId])).rows[0];
        if (previous) { imported.push({sourceId:item.sourceId,taskId:previous.task_id,reused:true}); continue; }
        const newTask=await createTask(tx,id,actor,item);
        await tx.query('INSERT INTO local_import_items(actor_id,block_id,source_task_id,task_id) VALUES($1,$2,$3,$4)',[actor,id,item.sourceId,newTask.id]);
        imported.push({sourceId:item.sourceId,taskId:newTask.id,reused:false});
      }
      return imported;
    });
    return reply.code(201).send(data(result));
  });
}
