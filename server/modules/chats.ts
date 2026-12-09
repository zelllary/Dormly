import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import {z} from 'zod';
import {conflict,data,digest,forbidden,HttpError,idParam,missing,parse,uuid,version} from '../core.ts';
import {transaction,type Database} from '../db/index.ts';
import {limit,type Identity} from './auth.ts';
import {lockBlock} from './groups.ts';
import {checkVersion,signal} from './shared.ts';

const seq=z.string().regex(/^\d{1,19}$/).refine(s=>/^\d+$/.test(s)&&BigInt(s)<=9223372036854775807n);
const bodyText=z.string().min(1).max(4000).refine(t=>!!t.trim());
const note=z.string().trim().min(1).max(300);
const messageFields=`m.id,m.chat_id AS "chatId",m.seq::text,m.sender_id AS "senderId",
  CASE WHEN deleted_at IS NULL THEN m.body END AS body,m.created_at AS "createdAt",
  m.updated_at AS "updatedAt",m.deleted_at AS "deletedAt",m.version,u.username AS "senderUsername"`;

export async function chatRights(tx:Database,chat:string,actor:string) {
  const {rows:[row]}=await tx.query(`SELECT chat_access.epoch,c.kind,c.low_user_id,c.high_user_id,c.scope_id,r.block_id
    FROM chat_access JOIN chats c ON c.id=chat_access.chat_id LEFT JOIN group_rooms r ON r.id=c.room_id
    WHERE c.id=$1 AND chat_access.user_id=$2`,[chat,actor]);
  if(!row) throw missing();
  return row;
}
async function message(tx:Database,id:string,actor:string) {
  const {rows:[row]}=await tx.query(`SELECT ${messageFields} FROM messages m JOIN users u ON u.id=m.sender_id
    JOIN chat_access a ON a.chat_id=m.chat_id AND a.user_id=$2 AND m.created_at>=a.since WHERE m.id=$1`,[id,actor]);
  if(!row) throw missing();
  return row;
}
async function pairLock(tx:Database,a:string,b:string) {
  await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,7))',[[a,b].sort().join(':')]);
}
async function checkBlocked(tx:Database,a:string,b:string) {
  if((await tx.query(`SELECT 1 FROM user_blocks WHERE (blocker_id,blocked_id) IN (($1,$2),($2,$1))`,[a,b])).rowCount) {
    throw new HttpError(403,'DM_UNAVAILABLE','Личная переписка недоступна');
  }
}

export async function chatRoutes(app:FastifyInstance,db:pg.Pool,auth:Identity) {
  app.get('/chats',async req=>{
    const actor=(await auth.requireActor(req)).id;
    return data(await transaction(db,async tx=>{
      const {rows:[access]}=await tx.query(`SELECT a.*,m.room_id FROM residence_access a JOIN block_memberships m ON m.id=a.epoch
        WHERE a.user_id=$1`,[actor]);
      if(access) {
        const kinds=['block',...(access.room_id?['room']:[]),...(access.affiliated?['floor','dormitory']:[])];
        const ids=[access.block_id,...(access.room_id?[access.room_id]:[]),...(access.affiliated?[access.floor_id,access.dormitory_id]:[])];
        await tx.query(`INSERT INTO chats(kind,scope_id) SELECT * FROM unnest($1::text[],$2::uuid[])
          ON CONFLICT(kind,scope_id) DO NOTHING`,[kinds,ids]);
      }
      return (await tx.query(`SELECT c.id,c.kind,c.scope_id AS "scopeId",r.label AS "roomLabel",u.id AS "peerId",u.username AS "peerUsername",
        CASE WHEN c.kind='room' THEN a.epoch END AS "roomEpoch",
        (SELECT count(*)::int FROM messages m WHERE m.chat_id=c.id AND m.created_at>=a.since
          AND m.sender_id<>$1 AND m.deleted_at IS NULL AND m.seq>coalesce(p.last_read_seq,0)) AS unread
        FROM chat_access a JOIN chats c ON c.id=a.chat_id
        LEFT JOIN group_rooms r ON r.id=c.room_id
        LEFT JOIN users u ON u.id=CASE WHEN c.low_user_id=$1 THEN c.high_user_id ELSE c.low_user_id END
        LEFT JOIN chat_read_positions p ON (p.chat_id,p.user_id,p.epoch)=(c.id,a.user_id,a.epoch)
        WHERE a.user_id=$1 ORDER BY c.kind,u.username,c.id LIMIT 100`,[actor])).rows;
    }));
  });
  app.post('/chats/direct',async(req,reply)=>{
    const actor=(await auth.requireActor(req)).id;
    const {peerId}=parse(z.strictObject({peerId:uuid}),req.body);
    if(peerId===actor) throw new HttpError(422,'INVALID_PEER','Выберите другого пользователя');
    await limit(db,'direct:'+actor,30,60);
    const result=await transaction(db,async tx=>{
      await pairLock(tx,actor,peerId);
      if(!(await tx.query('SELECT 1 FROM users WHERE id=$1 AND email_verified_at IS NOT NULL',[peerId])).rowCount) throw missing();
      await checkBlocked(tx,actor,peerId);
      const {rows:[row]}=await tx.query(`INSERT INTO chats(kind,low_user_id,high_user_id) VALUES('direct',least($1::uuid,$2::uuid),greatest($1::uuid,$2::uuid))
        ON CONFLICT(low_user_id,high_user_id) DO UPDATE SET low_user_id=excluded.low_user_id RETURNING id,kind`,[actor,peerId]);
      return row;
    });
    return reply.code(201).send(data(result));
  });
  for(const route of ['messages','search'] as const) app.get('/chats/:id/'+route,async req=>{
    const actor=(await auth.requireActor(req)).id;
    const id=idParam(req);
    const filter=parse(z.strictObject({cursor:seq.optional(),query:z.string().trim().min(2).max(80).optional()}),req.query);
    if(route==='search'&&!filter.query) throw new HttpError(422,'VALIDATION_ERROR','Введите минимум два символа');
    if(route==='search') await limit(db,'chat-search:'+actor,30,60);
    await chatRights(db,id,actor);
    const result=await db.query(`SELECT ${messageFields} FROM messages m JOIN users u ON u.id=m.sender_id
      JOIN chat_access a ON a.chat_id=m.chat_id AND a.user_id=$2 AND m.created_at>=a.since
      WHERE m.chat_id=$1 AND ($3::bigint IS NULL OR m.seq<$3)
      AND ($4::text IS NULL OR (m.deleted_at IS NULL AND strpos(lower(m.body COLLATE pg_catalog.pg_unicode_fast),lower($4 COLLATE pg_catalog.pg_unicode_fast))>0)) ORDER BY m.seq DESC LIMIT 31`,
      [id,actor,filter.cursor??null,filter.query??null]);
    return {data:result.rows.slice(0,30),meta:{nextCursor:result.rows.length>30?result.rows[29].seq:null}};
  });
  app.post('/chats/:id/messages',async(req,reply)=>{
    const actor=(await auth.requireActor(req)).id;
    const chat=idParam(req);
    const body=parse(z.strictObject({body:bodyText,clientMessageId:uuid}),req.body);
    await limit(db,'message:'+actor,60,60);
    const result=await transaction(db,async tx=>{
      const access=await chatRights(tx,chat,actor);
      if(access.kind==='direct') {
        await pairLock(tx,access.low_user_id,access.high_user_id);
        await checkBlocked(tx,access.low_user_id,access.high_user_id);
      } else {
        const own=(await tx.query('SELECT block_id FROM residence_access WHERE user_id=$1',[actor])).rows[0];
        if(!own) throw missing();
        await lockBlock(tx,own.block_id);
      }
      await chatRights(tx,chat,actor);
      const {rows:[old]}=await tx.query('SELECT id,chat_id,request_hash FROM messages WHERE sender_id=$1 AND client_message_id=$2',[actor,body.clientMessageId]);
      const fingerprint=digest(body.body);
      if(old) {
        if(old.chat_id!==chat||old.request_hash!==fingerprint) throw conflict('Идентификатор сообщения уже использован');
        return message(tx,old.id,actor);
      }
      const {rows:[next]}=await tx.query('UPDATE chats SET last_seq=last_seq+1 WHERE id=$1 RETURNING last_seq',[chat]);
      const {rows:[newRow]}=await tx.query(`INSERT INTO messages(chat_id,seq,sender_id,body,client_message_id,request_hash)
        VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(sender_id,client_message_id) DO NOTHING RETURNING id`,[chat,next.last_seq,actor,body.body,body.clientMessageId,fingerprint]);
      if(!newRow) throw conflict('Идентификатор сообщения уже использован');
      await signal(tx,{type:'message.created',resourceId:chat,actor,details:{messageId:newRow.id}});
      return message(tx,newRow.id,actor);
    });
    return reply.code(201).send(data(result));
  });
  for(const method of ['PATCH','DELETE'] as const) app.route({method,url:'/messages/:id',handler:async req=>{
    const actor=(await auth.requireActor(req)).id;
    const id=idParam(req);
    const body=parse(z.strictObject({version,...method==='PATCH'?{body:bodyText}:{}}),req.body) as {version:number;body?:string};
    return data(await transaction(db,async tx=>{
      let before=await message(tx,id,actor);
      const access=await chatRights(tx,before.chatId,actor);
      if(access.block_id) {
        await lockBlock(tx,access.block_id);
        before=await message(tx,id,actor);
      }
      if(before.senderId!==actor) throw forbidden();
      if(before.deletedAt) throw missing();
      checkVersion(before.version,body.version);
      const result=await tx.query(`UPDATE messages SET body=coalesce($3,body),updated_at=now(),
        deleted_at=CASE WHEN $3::text IS NULL THEN now() END,version=version+1 WHERE id=$1 AND version=$2
        AND EXISTS(SELECT 1 FROM chat_access a WHERE a.chat_id=messages.chat_id AND a.user_id=$4 AND messages.created_at>=a.since)`,[id,body.version,body.body??null,actor]);
      if(!result.rowCount) throw conflict();
      const action=method==='PATCH'?'updated':'deleted';
      await tx.query('INSERT INTO message_revisions(message_id,actor_id,action) VALUES($1,$2,$3)',[id,actor,action]);
      await signal(tx,{type:'message.'+action,resourceId:before.chatId,actor,version:before.version+1,details:{messageId:id}});
      return message(tx,id,actor);
    }));
  }});
  app.post('/chats/:id/read',async req=>{
    const actor=(await auth.requireActor(req)).id;
    const chat=idParam(req);
    const {lastReadSeq}=parse(z.strictObject({lastReadSeq:seq}),req.body);
    await chatRights(db,chat,actor);
    const result=await db.query(`INSERT INTO chat_read_positions(chat_id,user_id,epoch,last_read_seq)
      SELECT chat_id,user_id,epoch,least($3::bigint,coalesce((SELECT max(seq) FROM messages m WHERE m.chat_id=$1 AND m.created_at>=a.since),0))
      FROM chat_access a WHERE a.chat_id=$1 AND a.user_id=$2
      ON CONFLICT(chat_id,user_id,epoch) DO UPDATE SET last_read_seq=greatest(chat_read_positions.last_read_seq,excluded.last_read_seq)
      RETURNING last_read_seq::text AS "lastReadSeq"`,[chat,actor,lastReadSeq]);
    if(!result.rowCount) throw missing();
    return data(result.rows[0]);
  });
  app.get('/me/blocked-users',async req=>{
    const actor=(await auth.requireActor(req)).id;
    return data((await db.query('SELECT u.id,u.username FROM user_blocks b JOIN users u ON u.id=b.blocked_id WHERE b.blocker_id=$1 ORDER BY u.username',[actor])).rows);
  });
  for(const method of ['POST','DELETE'] as const) app.route({method,url:'/me/blocked-users'+(method==='DELETE'? '/:userId':''),handler:async(req,reply)=>{
    const actor=(await auth.requireActor(req)).id;
    const peer=method==='POST'?parse(z.strictObject({userId:uuid}),req.body).userId:idParam(req,'userId');
    if(peer===actor) throw new HttpError(422,'INVALID_PEER','Выберите другого пользователя');
    await transaction(db,async tx=>{
      await pairLock(tx,actor,peer);
      if(method==='POST') {
        if(!(await tx.query('SELECT 1 FROM users WHERE id=$1 AND email_verified_at IS NOT NULL',[peer])).rowCount) throw missing();
        await tx.query('INSERT INTO user_blocks VALUES($1,$2) ON CONFLICT DO NOTHING',[actor,peer]);
      } else await tx.query('DELETE FROM user_blocks WHERE blocker_id=$1 AND blocked_id=$2',[actor,peer]);
    });
    return reply.code(204).send();
  }});
  app.post('/reports',async(req,reply)=>{
    const actor=(await auth.requireActor(req)).id;
    const {targetId,reason}=parse(z.strictObject({targetId:uuid,targetType:z.literal('message'),reason:note}),req.body);
    await limit(db,'report:'+actor,12,3600);
    const row=await transaction(db,async tx=>{
      const target=await message(tx,targetId,actor);
      if(target.deletedAt) throw missing();
      const {rows:[first]}=await tx.query(`INSERT INTO reports(reporter_id,message_id,reason,context) VALUES($1,$2,$3,$4)
        ON CONFLICT(reporter_id,message_id) DO NOTHING RETURNING id`,[actor,targetId,reason,{body:target.body,senderUsername:target.senderUsername,createdAt:target.createdAt}]);
      return first??(await tx.query('SELECT id FROM reports WHERE reporter_id=$1 AND message_id=$2',[actor,targetId])).rows[0];
    });
    return reply.code(201).send(data(row));
  });
  app.get('/moderation/reports',async req=>{
    const actor=await auth.requireActor(req);
    if(actor.platform_role!=='moderator') throw forbidden();
    return data((await db.query(`SELECT id,status,created_at AS "createdAt",moderator_id AS "moderatorId",
      CASE WHEN moderator_id=$1 THEN reason END AS reason,CASE WHEN moderator_id=$1 THEN context END AS context
      FROM reports WHERE moderator_id=$1 OR moderator_id IS NULL AND status='open' ORDER BY created_at,id LIMIT 100`,[actor.id])).rows);
  });
  app.post('/moderation/reports/:id/actions',async req=>{
    const actor=await auth.requireActor(req);
    if(actor.platform_role!=='moderator') throw forbidden();
    const id=idParam(req);
    const body=parse(z.strictObject({action:z.enum(['claim','resolve','dismiss','remove-message']),reason:note}),req.body);
    return data(await transaction(db,async tx=>{
      const {rows:[row]}=await tx.query('SELECT * FROM reports WHERE id=$1 FOR UPDATE',[id]);
      if(!row||row.moderator_id&&row.moderator_id!==actor.id) throw missing();
      if(row.status!=='open'||body.action!=='claim'&&row.moderator_id!==actor.id) throw conflict();
      if(body.action==='remove-message') {
        const removed=await tx.query(`UPDATE messages SET deleted_at=now(),updated_at=now(),version=version+1
          WHERE id=$1 AND deleted_at IS NULL RETURNING chat_id,version`,[row.message_id]);
        if(removed.rowCount) await signal(tx,{type:'message.deleted',resourceId:removed.rows[0].chat_id,actor:actor.id,version:removed.rows[0].version,details:{messageId:row.message_id}});
      }
      const status=body.action==='claim'?'open':body.action==='dismiss'?'dismissed':'resolved';
      await tx.query('UPDATE reports SET moderator_id=$2,status=$3 WHERE id=$1',[id,actor.id,status]);
      await tx.query('INSERT INTO moderation_actions(report_id,moderator_id,action,reason) VALUES($1,$2,$3,$4)',[id,actor.id,body.action,body.reason]);
      return {id,status};
    }));
  });
}
