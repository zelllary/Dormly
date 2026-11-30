import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import sharp from 'sharp';
import { z } from 'zod';
import { conflict, data, digest, forbidden, HttpError, idParam, missing, parse, title, uuid, version } from '../core.ts';
import { transaction, type Database } from '../db/index.ts';
import { limit, username, type Identity } from './auth.ts';
import {addDormitory,dormitoryFields,dormitoryInput,floorRangeError,locationFields,lockUniversity,mergeDormitories,resolveLocation} from './residences.ts';
import {groupKind} from './group-rooms.ts';

export async function membership(db: Database, blockId: string, userId: string, admin = false) {
  const { rows:[member] } = await db.query<{ id:string; role:'admin' | 'member'; roomId:string|null }>(
    `SELECT m.id,m.role,m.room_id AS "roomId" FROM block_memberships m JOIN blocks b ON b.id=m.block_id
     WHERE m.block_id=$1 AND m.user_id=$2 AND m.left_at IS NULL AND b.archived_at IS NULL`,[blockId,userId]
  );
  if (!member) throw missing();
  if (admin && member.role !== 'admin') throw forbidden();
  return member;
}

// Every membership change and task mutation in a block takes this lock before checking policy.
export async function lockBlock(tx: Database, blockId: string) {
  const result = await tx.query('SELECT id FROM blocks WHERE id=$1 AND archived_at IS NULL FOR UPDATE',[blockId]);
  if (!result.rowCount) throw missing();
}

const publicProfile = `u.id,u.name,u.username,p.avatar_file_id AS "avatarFileId",
  CASE WHEN p.visibility->>'university'='true' THEN v.name END AS university,
  CASE WHEN p.visibility->>'dormitory'='true' THEN d.name END AS dormitory,
  CASE WHEN p.visibility->>'floor'='true' THEN p.floor_label END AS floor,
  CASE WHEN p.visibility->>'room'='true' THEN p.room_label END AS room,
  CASE WHEN p.visibility->>'about'='true' THEN p.about END AS about,
  CASE WHEN p.visibility->>'interests'='true' THEN p.interests END AS interests`;
const profileFrom = `JOIN user_profiles p ON p.user_id=u.id
  LEFT JOIN universities v ON v.id=p.university_id LEFT JOIN dormitories d ON d.id=p.dormitory_id`;
const flags = z.strictObject({ university:z.boolean(), dormitory:z.boolean(), floor:z.boolean(), room:z.boolean(), about:z.boolean(), interests:z.boolean() }).partial();
const label = z.string().trim().min(1).max(40);
const cursorData = z.object({ id:uuid,key:z.string().max(24),filter:z.string().length(64) });
const decodeCursor = (raw: string) => {
  try { return cursorData.parse(JSON.parse(Buffer.from(raw,'base64url').toString())); }
  catch { throw new HttpError(400,'INVALID_CURSOR','Некорректная страница'); }
};

export async function groupRoutes(app: FastifyInstance, db: pg.Pool, auth: Identity) {
  async function ownProfile(sql: Database, id: string) {
    return (await sql.query(`SELECT u.id,u.name,u.email,u.username,u.version,p.about,p.interests,p.visibility,
      p.university_id AS "universityId", p.dormitory_id AS "dormitoryId",p.floor_label AS floor,
      p.room_label AS room,p.avatar_file_id AS "avatarFileId" FROM users u JOIN user_profiles p ON p.user_id=u.id WHERE u.id=$1`,[id])).rows[0];
  }
  app.get('/me',async req => data(await ownProfile(db,(await auth.requireActor(req)).id)));
  app.patch('/me',async req => {
    const actor = await auth.requireActor(req);
    const patch = parse(z.strictObject({
      name:title,username,about:z.string().trim().max(500),interests:z.array(z.string().trim().min(1).max(40)).max(8),
      universityId:uuid.nullable(),dormitoryId:uuid.nullable(),floor:label.nullable(),room:label.nullable(),
      avatarFileId:uuid.nullable()
    }).partial().extend({ version }),req.body);
    try {
      return data(await transaction(db, async tx => {
        await tx.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[actor.id]);
        const before = await ownProfile(tx,actor.id);
        if (before.version !== patch.version) throw conflict();
        const next = { ...before,...patch };
        if (next.universityId!==before.universityId && patch.dormitoryId===undefined) next.dormitoryId=null;
        if (next.universityId!==before.universityId || next.dormitoryId!==before.dormitoryId) {
          if(patch.floor===undefined) next.floor=null;
          if(patch.room===undefined) next.room=null;
        }
        if (next.universityId && !(await tx.query('SELECT 1 FROM universities WHERE id=$1',[next.universityId])).rowCount) throw missing();
        if(next.dormitoryId) {
          const {rows:[dormitory]}=await tx.query('SELECT coalesce(merged_into_id,id) AS id FROM dormitories WHERE id=$1 AND university_id=$2 FOR SHARE',
            [next.dormitoryId,next.universityId]);
          if(!dormitory) throw missing();
          next.dormitoryId=dormitory.id;
        }
        if (next.avatarFileId && !(await tx.query("SELECT 1 FROM files WHERE id=$1 AND owner_id=$2 AND purpose='avatar'",[next.avatarFileId,actor.id])).rowCount) throw missing();
        await tx.query('UPDATE users SET name=$2,username=$3,username_key=$3,version=version+1 WHERE id=$1',[actor.id,next.name,next.username]);
        await tx.query(`UPDATE user_profiles SET university_id=$2,dormitory_id=$3,floor_label=$4,room_label=$5,
          about=$6,interests=$7,avatar_file_id=$8 WHERE user_id=$1`,
          [actor.id,next.universityId,next.dormitoryId,next.floor,next.room,next.about,[...new Set(next.interests)],next.avatarFileId]);
        return ownProfile(tx,actor.id);
      }));
    } catch (error) {
      if ((error as {code?:string}).code==='23505') throw conflict('Имя пользователя уже занято');
      throw error;
    }
  });
  app.get('/me/privacy',async req => data((await ownProfile(db,(await auth.requireActor(req)).id)).visibility));
  app.patch('/me/privacy',async req => {
    const actor = await auth.requireActor(req);
    const body = parse(flags,req.body);
    return data((await db.query('UPDATE user_profiles SET visibility=visibility || $2::jsonb WHERE user_id=$1 RETURNING visibility',[actor.id,JSON.stringify(body)])).rows[0].visibility);
  });
  app.get('/users',{ config:{ rateLimit:{ max:90,timeWindow:'1 minute',keyGenerator:req=>req.ip } } },async req => {
    const actor=await auth.requireActor(req);
    await limit(db,'search:'+actor.id,30,60);
    const filter = parse(z.strictObject({query:z.string().trim().min(2).max(80).optional(),universityId:uuid.optional(),
      interest:z.string().trim().min(1).max(40).optional(),cursor:z.string().max(250).optional()}),req.query);
    const query = filter.query?.replace(/^@/,'').toLowerCase();
    if (filter.query && (query?.length ?? 0)<2) throw new HttpError(422,'VALIDATION_ERROR','Введите минимум два символа');
    if (!query && !filter.universityId && !filter.interest) return {data:[],meta:{nextCursor:null}};
    const fingerprint=digest(JSON.stringify([query??null,filter.universityId??null,filter.interest??null]));
    const cursor = filter.cursor ? decodeCursor(filter.cursor) : undefined;
    if (cursor && cursor.filter!==fingerprint) throw new HttpError(400,'INVALID_CURSOR','Некорректная страница');
    const result = await db.query(
      `SELECT ${publicProfile} FROM users u ${profileFrom} WHERE u.email_verified_at IS NOT NULL
       AND ($1::text IS NULL OR strpos(lower(u.name COLLATE pg_catalog.pg_unicode_fast),$1)>0 OR strpos(u.username_key,$1)>0)
       AND ($2::uuid IS NULL OR (p.visibility->>'university'='true' AND p.university_id=$2))
       AND ($3::text IS NULL OR (p.visibility->>'interests'='true' AND EXISTS(SELECT 1 FROM unnest(p.interests) i WHERE lower(i COLLATE pg_catalog.pg_unicode_fast)=lower($3 COLLATE pg_catalog.pg_unicode_fast))))
       AND ($4::text IS NULL OR (u.username_key,u.id)>($4,$5::uuid)) ORDER BY u.username_key,u.id LIMIT 21`,
      [query??null,filter.universityId??null,filter.interest??null,cursor?.key??null,cursor?.id??null]);
    const last = result.rows[19];
    return { data:result.rows.slice(0,20),meta:{nextCursor:result.rows.length>20?Buffer.from(JSON.stringify({ id:last.id,key:last.username,filter:fingerprint })).toString('base64url'):null} };
  });
  app.get('/users/by-username/:username',async req => {
    await auth.requireActor(req);
    const name = parse(username,(req.params as {username:string}).username);
    const result = await db.query(`SELECT ${publicProfile} FROM users u ${profileFrom} WHERE u.username_key=$1 AND u.email_verified_at IS NOT NULL`,[name]);
    if (!result.rowCount) throw missing();
    return data(result.rows[0]);
  });
  app.post('/files',{config:{rateLimit:{max:12,timeWindow:'1 minute'}}},async (req,reply) => {
    const actor = await auth.requireActor(req);
    const {purpose}=parse(z.strictObject({purpose:z.enum(['avatar','event-cover']).default('avatar')}),req.query);
    const file = await req.file({ limits:{files:1,fileSize:5*1024*1024} });
    if (!file) throw new HttpError(422,'FILE_INVALID','Выберите изображение');
    const bytes = await file.toBuffer();
    let avatar: Buffer;
    try {
      const image=sharp(bytes,{ limitInputPixels:16_000_000, failOn:'error' });
      const metadata = await image.metadata();
      if (!['png','jpeg','webp'].includes(metadata.format ?? '') || (metadata.pages ?? 1)>1) throw new Error();
      avatar=await image.rotate().resize(384,384,{fit:'inside',withoutEnlargement:true}).webp().toBuffer();
    } catch { throw new HttpError(422,'FILE_INVALID','Выберите JPEG, PNG или WebP допустимого размера'); }
    const row=(await db.query('INSERT INTO files(owner_id,content,purpose) VALUES($1,$2,$3) RETURNING id',[actor.id,avatar,purpose])).rows[0];
    return reply.code(201).send(data({fileId:row.id}));
  });
  app.get('/files/:id',async (req,reply) => {
    const actor=await auth.requireActor(req);
    const result=await db.query(`SELECT f.content FROM files f WHERE f.id=$1 AND
      (f.owner_id=$2 OR EXISTS(SELECT 1 FROM user_profiles p JOIN users u ON u.id=p.user_id
       WHERE p.avatar_file_id=f.id AND u.email_verified_at IS NOT NULL) OR EXISTS(
       SELECT 1 FROM events e JOIN event_access a ON a.event_id=e.id WHERE e.cover_file_id=f.id AND a.user_id=$2))`,[idParam(req),actor.id]);
    if (!result.rowCount) throw missing();
    return reply.type('image/webp').header('Cache-Control','private, no-store').send(result.rows[0].content);
  });

  app.get('/universities/:id/dormitories',async req => {
    await auth.requireActor(req);
    return data((await db.query(`SELECT ${dormitoryFields}
      FROM dormitories WHERE university_id=$1 AND merged_into_id IS NULL ORDER BY name,id`,[idParam(req)])).rows);
  });
  app.get('/dormitories/:id/floors',async req => {
    await auth.requireActor(req);
    return data((await db.query(`SELECT f.id,f.label,raw.status FROM selectable_floors f JOIN floors raw ON raw.id=f.id
      JOIN dormitories d ON d.id=f.dormitory_id AND d.merged_into_id IS NULL WHERE f.dormitory_id=$1
      ORDER BY CASE WHEN f.label ~ '^[0-9]+$' THEN length(f.label) END NULLS LAST, f.label, f.id`,[idParam(req)])).rows);
  });
  app.get('/floors/:id/blocks',async req => {
    await auth.requireActor(req);
    return data((await db.query("SELECT id,label,kind FROM blocks WHERE floor_id=$1 AND archived_at IS NULL AND affiliation_status='verified' ORDER BY label,id LIMIT 50",[idParam(req)])).rows);
  });
  app.get('/blocks',async req=>{
    await auth.requireActor(req);
    const filter=parse(z.strictObject({universityId:uuid,dormitoryId:uuid.optional(),floorId:uuid.optional(),query:label.optional()}),req.query);
    return data((await db.query(`SELECT b.id,b.label,b.kind,d.name AS dormitory,f.label AS floor FROM blocks b
      LEFT JOIN dormitories d ON d.id=b.dormitory_id LEFT JOIN floors f ON f.id=b.floor_id
      WHERE b.university_id=$1 AND b.archived_at IS NULL AND b.affiliation_status='verified'
      AND ($2::uuid IS NULL OR b.dormitory_id=$2) AND ($3::uuid IS NULL OR b.floor_id=$3)
      AND ($4::text IS NULL OR strpos(directory_key(b.label),directory_key($4))>0) ORDER BY b.label,b.id LIMIT 50`,
    [filter.universityId,filter.dormitoryId??null,filter.floorId??null,filter.query??null])).rows);
  });
  async function checkFloorProposal(db:Database,dormitoryId:string|undefined,label:string) {
    const {rows:[dormitory]}=await db.query(`SELECT available_floors IS NULL OR CASE WHEN $2 ~ '^[1-9][0-9]?$'
      THEN available_floors @> $2::integer ELSE false END AS allowed FROM dormitories WHERE id=$1 AND merged_into_id IS NULL`,[dormitoryId,label]);
    if(!dormitory) throw missing();
    if(!dormitory.allowed) throw floorRangeError();
  }
  app.post('/directory-proposals',async (req,reply) => {
    const actor=await auth.requireActor(req);
    if((req.body as {kind?:string}|null)?.kind==='dormitory') {
      const body=parse(dormitoryInput,req.body);
      await limit(db,'directory:dormitory:user:'+actor.id,8,86400);
      await limit(db,'directory:dormitory:ip:'+req.ip,60,3600);
      const {row,created}=await transaction(db,tx=>addDormitory(tx,body,actor.id));
      return reply.code(created?201:200).send(data(row));
    }
    const body=parse(z.strictObject({kind:z.enum(['university','floor']),name:title,parentId:uuid.optional(),city:title.optional()}),req.body);
    if (body.kind==='university' && !body.city || body.kind==='floor' && !body.parentId) throw new HttpError(422,'VALIDATION_ERROR','Заполните данные справочника');
    if(body.kind==='floor') await checkFloorProposal(db,body.parentId,body.name);
    await limit(db,'directory:proposal:'+actor.id,8,86400);
    const result=await db.query('INSERT INTO directory_proposals(requester_id,kind,name,parent_id,city) VALUES($1,$2,$3,$4,$5) RETURNING id',[actor.id,body.kind,body.name,body.parentId,body.city]);
    return reply.code(202).send(data(result.rows[0]));
  });

  app.post('/blocks',async (req,reply) => {
    const actor=await auth.requireActor(req);
    const body=parse(z.strictObject({...locationFields,label,kind:groupKind.default('block')}),req.body);
    if(body.floorNumber) await limit(db,'directory:floor:'+actor.id,12,86400);
    try {
      const block=await transaction(db,async tx=>{
        const location=await resolveLocation(tx,body);
        const {rows:[row]}=await tx.query('INSERT INTO blocks(university_id,dormitory_id,floor_id,label,label_key,created_by,kind) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,label,kind',
          [location.universityId,location.dormitoryId,location.floorId,body.label,body.label.normalize('NFKC').toLowerCase(),actor.id,body.kind]);
        await addMember(tx,row.id,actor.id,'admin');
        return { ...row,role:'admin',affiliationStatus:'pending' };
      });
      return reply.code(201).send(data(block));
    } catch (error) {
      if ((error as {code?:string}).code==='23505') throw conflict('Группа этого формата с таким названием или номером уже существует');
      throw error;
    }
  });
  app.patch('/blocks/:blockId/location',async req=>{
    const actor=await auth.requireActor(req);
    const id=idParam(req,'blockId');
    const body=parse(z.strictObject({...locationFields,universityId:uuid,locationVersion:version.optional()}),req.body);
    await membership(db,id,actor.id,true);
    if(body.floorNumber) await limit(db,'directory:floor:'+actor.id,12,86400);
    try {
      return data(await transaction(db,async tx=>{
        const location=await resolveLocation(tx,body);
        await lockBlock(tx,id);
        await membership(tx,id,actor.id,true);
        const {rows:[previous]}=await tx.query(`SELECT location_version, EXISTS(SELECT 1 FROM residence_access WHERE block_id=$1 AND affiliated) AS scoped
          FROM blocks WHERE id=$1`,[id]);
        if(body.locationVersion!==undefined&&body.locationVersion!==previous.location_version) throw conflict('Местоположение уже изменилось. Обновите страницу');
        const {rowCount}=await tx.query(`UPDATE blocks SET university_id=$2,dormitory_id=$3,floor_id=$4,affiliation_status='pending',location_version=location_version+1
          WHERE id=$1 AND (university_id,dormitory_id,floor_id) IS DISTINCT FROM ($2::uuid,$3::uuid,$4::uuid)`,
        [id,location.universityId,location.dormitoryId,location.floorId]);
        if(rowCount) {
          await tx.query("INSERT INTO audit_log(actor_id,action,entity_id) VALUES($1,'block.location.change',$2)",[actor.id,id]);
          if(previous.scoped) {
            const {rows}=await tx.query<{user_id:string}>('SELECT user_id FROM block_memberships WHERE block_id=$1 AND left_at IS NULL',[id]);
            const residents=rows.map(row=>row.user_id);
            await revokeEventParticipation(tx,residents,actor.id);
            await signalResidenceRevocation(tx,residents);
          }
        }
        return location;
      }));
    } catch(error) {
      if((error as {code?:string}).code==='23505') throw conflict('В этом месте уже есть группа этого формата с таким названием');
      throw error;
    }
  });
  app.get('/me/block',async req => {
    const actor=await auth.requireActor(req);
    const result=await db.query(`SELECT b.id,b.label,b.kind,b.affiliation_status AS "affiliationStatus",m.role,m.id AS "membershipId",m.room_id AS "roomId",
      m.room_epoch AS "roomEpoch",
      f.label AS floor,d.name AS dormitory,d.status AS "dormitoryStatus",coalesce(d.timezone,'UTC') AS timezone,v.name AS university,
      b.university_id AS "universityId",b.dormitory_id AS "dormitoryId",b.floor_id AS "floorId",b.location_version AS "locationVersion" FROM block_memberships m
      JOIN blocks b ON b.id=m.block_id LEFT JOIN floors f ON f.id=b.floor_id LEFT JOIN dormitories d ON d.id=b.dormitory_id
      JOIN universities v ON v.id=b.university_id WHERE m.user_id=$1 AND m.left_at IS NULL AND b.archived_at IS NULL`,[actor.id]);
    return data(result.rows[0]??null);
  });
  app.get('/blocks/:blockId/members',async req => {
    const actor=await auth.requireActor(req);
    const id=idParam(req,'blockId');
    return data(await transaction(db,async tx=>{
      await lockBlock(tx,id);
      await membership(tx,id,actor.id);
      return (await tx.query(`SELECT ${publicProfile},m.role,m.room_id AS "roomId" FROM block_memberships m JOIN users u ON u.id=m.user_id
        ${profileFrom} WHERE m.block_id=$1 AND m.left_at IS NULL ORDER BY u.username_key,u.id`,[id])).rows;
    }));
  });

  app.get('/blocks/:blockId/rooms',async req=>{
    const actor=await auth.requireActor(req);
    const blockId=idParam(req,'blockId');
    return data(await transaction(db,async tx=>{
      await lockBlock(tx,blockId);
      await membership(tx,blockId,actor.id);
      return (await tx.query('SELECT id,label FROM group_rooms WHERE block_id=$1 ORDER BY label,id',[blockId])).rows;
    }));
  });

  app.post('/blocks/:blockId/rooms',async(req,reply)=>{
    const actor=await auth.requireActor(req);
    const blockId=idParam(req,'blockId');
    const body=parse(z.strictObject({label}),req.body);
    const room=await transaction(db,async tx=>{
      await lockBlock(tx,blockId);
      await membership(tx,blockId,actor.id,true);
      const {rows:[group]}=await tx.query('SELECT kind FROM blocks WHERE id=$1',[blockId]);
      if(group.kind==='room') throw new HttpError(422,'INVALID_GROUP_KIND','В отдельной комнате нет вложенных комнат');
      const {rows:[row]}=await tx.query(`INSERT INTO group_rooms(block_id,label,label_key) VALUES($1,$2,$3)
        ON CONFLICT(block_id,label_key) DO NOTHING RETURNING id,label`,[blockId,body.label,body.label.normalize('NFKC').toLowerCase()]);
      if(!row) throw conflict('Комната с таким номером уже есть');
      return row;
    });
    return reply.code(201).send(data(room));
  });

  app.patch('/blocks/:blockId/members/:userId/room',async req=>{
    const actor=await auth.requireActor(req);
    const blockId=idParam(req,'blockId'),userId=idParam(req,'userId');
    const {roomId}=parse(z.strictObject({roomId:uuid.nullable()}),req.body);
    return data(await transaction(db,async tx=>{
      await lockBlock(tx,blockId);
      await membership(tx,blockId,actor.id,true);
      const member=await membership(tx,blockId,userId);
      if(roomId&&!(await tx.query('SELECT 1 FROM group_rooms WHERE id=$1 AND block_id=$2',[roomId,blockId])).rowCount) throw missing();
      if(member.roomId===roomId) return {userId,roomId};
      await tx.query(`UPDATE block_memberships SET room_id=$2,
        room_epoch=CASE WHEN $2::uuid IS NOT NULL THEN gen_random_uuid() END,
        room_joined_at=CASE WHEN $2::uuid IS NOT NULL THEN clock_timestamp() END WHERE id=$1`,[member.id,roomId]);
      await tx.query(`UPDATE task_series SET assignee_memberships=array_remove(assignee_memberships,$1),version=version+1
        WHERE block_id=$3 AND room_id IS NOT NULL AND room_id IS DISTINCT FROM $2::uuid AND $1=ANY(assignee_memberships)`,[member.id,roomId,blockId]);
      await tx.query(`WITH cleared AS (
        UPDATE shopping_items i SET assignee_membership_id=NULL,version=i.version+1 FROM shopping_lists l
        WHERE i.list_id=l.id AND i.assignee_membership_id=$1 AND i.deleted_at IS NULL AND i.bought_at IS NULL
          AND l.room_id IS NOT NULL AND l.room_id IS DISTINCT FROM $2::uuid RETURNING i.list_id,i.id)
        INSERT INTO shopping_history(list_id,item_id,actor_id,action) SELECT list_id,id,$3,'assignee.room.changed' FROM cleared`,[member.id,roomId,actor.id]);
      const {rows:affected}=await tx.query(`WITH removed AS (
        DELETE FROM task_assignees a USING tasks t WHERE a.task_id=t.id AND a.membership_id=$1
          AND t.room_id IS NOT NULL AND t.room_id IS DISTINCT FROM $2::uuid AND t.status='active' AND t.deleted_at IS NULL
        RETURNING a.task_id)
        UPDATE tasks t SET version=version+1,updated_at=now() FROM removed WHERE t.id=removed.task_id RETURNING t.id,t.version`,[member.id,roomId]);
      for(const row of affected) {
        await tx.query("INSERT INTO task_history(task_id,actor_id,action) VALUES($1,$2,'assignee.room.changed')",[row.id,actor.id]);
        await tx.query("INSERT INTO outbox_events(type,block_id,resource_id,version) VALUES('task.changed',$1,$2,$3)",[blockId,row.id,row.version]);
      }
      await tx.query("INSERT INTO audit_log(actor_id,action,entity_id) VALUES($1,'member.room.change',$2)",[actor.id,member.id]);
      await tx.query(`INSERT INTO outbox_events(type,block_id,resource_id,version,recipient_id)
        VALUES('room.access',$1,$2,1,$2),('rooms.changed',$1,$1,1,NULL)`,[blockId,userId]);
      return {userId,roomId};
    }));
  });

  app.post('/blocks/:blockId/join-requests',async (req,reply) => {
    const actor=await auth.requireActor(req);
    const id=idParam(req,'blockId');
    const result=await transaction(db,async tx=>{
      await lockBlock(tx,id);
      if ((await tx.query('SELECT 1 FROM block_memberships WHERE user_id=$1 AND left_at IS NULL',[actor.id])).rowCount) throw conflict('Сначала покиньте текущую группу');
      return (await tx.query(`INSERT INTO block_join_requests(block_id,user_id) VALUES($1,$2)
        ON CONFLICT(block_id,user_id) WHERE status='pending' DO UPDATE SET user_id=excluded.user_id RETURNING id,status`,[id,actor.id])).rows[0];
    });
    return reply.code(201).send(data(result));
  });
  app.get('/blocks/:blockId/join-requests',async req => {
    const actor=await auth.requireActor(req);
    const id=idParam(req,'blockId');
    return data(await transaction(db,async tx=>{
      await lockBlock(tx,id);
      await membership(tx,id,actor.id,true);
      return (await tx.query(`SELECT r.id,r.status,u.id AS "userId",u.name,u.username FROM block_join_requests r
        JOIN users u ON u.id=r.user_id WHERE r.block_id=$1 AND r.status='pending' ORDER BY r.id`,[id])).rows;
    }));
  });
  app.post('/join-requests/:id/decision',async req => {
    const actor=await auth.requireActor(req);
    const id=idParam(req);
    const {decision}=parse(z.strictObject({decision:z.enum(['approve','reject'])}),req.body);
    return data(await transaction(db,async tx=>{
      const initial=(await tx.query('SELECT block_id FROM block_join_requests WHERE id=$1',[id])).rows[0];
      if (!initial) throw missing();
      await lockBlock(tx,initial.block_id);
      await membership(tx,initial.block_id,actor.id,true);
      const row=(await tx.query('SELECT * FROM block_join_requests WHERE id=$1 FOR UPDATE',[id])).rows[0];
      const status=decision==='approve'?'approved':'rejected';
      if (row.status===status) return {id,status};
      if (row.status!=='pending') throw conflict();
      if (decision==='approve') await addMember(tx,row.block_id,row.user_id);
      await tx.query('UPDATE block_join_requests SET status=$2,decided_by=$3,decided_at=now() WHERE id=$1',[id,status,actor.id]);
      return {id,status};
    }));
  });
  app.post('/blocks/:blockId/invitations',async (req,reply) => {
    const actor=await auth.requireActor(req);
    const id=idParam(req,'blockId');
    const {inviteeId}=parse(z.strictObject({inviteeId:uuid}),req.body);
    const row=await transaction(db,async tx=>{
      await lockBlock(tx,id);
      await membership(tx,id,actor.id,true);
      if (!(await tx.query('SELECT 1 FROM users WHERE id=$1 AND email_verified_at IS NOT NULL',[inviteeId])).rowCount) throw missing();
      if ((await tx.query('SELECT 1 FROM block_memberships WHERE user_id=$1 AND left_at IS NULL',[inviteeId])).rowCount) throw conflict('Пользователь уже состоит в жилой группе');
      await tx.query("UPDATE block_invitations SET status='expired' WHERE block_id=$1 AND invitee_id=$2 AND status='pending' AND expires_at<=now()",[id,inviteeId]);
      const result=await tx.query(`INSERT INTO block_invitations(block_id,inviter_id,invitee_id) VALUES($1,$2,$3)
        ON CONFLICT(block_id,invitee_id) WHERE status='pending' DO NOTHING RETURNING id,status,expires_at AS "expiresAt"`,[id,actor.id,inviteeId]);
      if (!result.rowCount) throw conflict('Приглашение уже отправлено');
      await tx.query("INSERT INTO outbox_events(type,block_id,resource_id,version,actor_id,recipient_id) VALUES('invite.created',$1,$2,1,$3,$4)",[id,result.rows[0].id,actor.id,inviteeId]);
      return result.rows[0];
    });
    return reply.code(201).send(data(row));
  });
  app.get('/me/invitations',async req => {
    const actor=await auth.requireActor(req);
    return data((await db.query(`SELECT i.id,i.block_id AS "blockId",b.label,b.kind,i.expires_at AS "expiresAt",
      CASE WHEN i.status='pending' AND i.expires_at<=now() THEN 'expired' ELSE i.status END AS status,
      CASE WHEN i.invitee_id=$1 THEN 'incoming' ELSE 'outgoing' END AS direction,
      CASE WHEN i.invitee_id=$1 THEN s.username ELSE u.username END AS username
      FROM block_invitations i JOIN blocks b ON b.id=i.block_id JOIN users s ON s.id=i.inviter_id JOIN users u ON u.id=i.invitee_id
      WHERE i.invitee_id=$1 OR (i.inviter_id=$1 AND EXISTS(SELECT 1 FROM block_memberships m WHERE m.user_id=$1 AND m.block_id=b.id AND m.role='admin' AND m.left_at IS NULL))
      ORDER BY i.expires_at DESC LIMIT 100`,[actor.id])).rows);
  });
  for (const action of ['accept','decline','revoke'] as const) {
    app.route({method:action==='revoke'?'DELETE':'POST',url:'/invitations/:id'+(action==='revoke'?'':'/'+action),handler:async req=>{
      const actor=await auth.requireActor(req);
      const id=idParam(req);
      return data(await transaction(db,async tx=>{
        const initial=(await tx.query('SELECT block_id,invitee_id FROM block_invitations WHERE id=$1',[id])).rows[0];
        if (!initial || action!=='revoke' && initial.invitee_id!==actor.id) throw missing();
        await lockBlock(tx,initial.block_id);
        if (action==='revoke') await membership(tx,initial.block_id,actor.id,true);
        const row=(await tx.query('SELECT *,expires_at>now() AS valid FROM block_invitations WHERE id=$1 FOR UPDATE',[id])).rows[0];
        const status=action==='accept'?'accepted':action==='decline'?'declined':'revoked';
        if (row.status===status) return {id,status};
        if (row.status!=='pending' || !row.valid) throw conflict('Приглашение больше недоступно');
        if (action==='accept') {
          await membership(tx,row.block_id,row.inviter_id,true);
          await addMember(tx,row.block_id,actor.id);
        }
        await tx.query('UPDATE block_invitations SET status=$2 WHERE id=$1',[id,status]);
        return {id,status};
      }));
    }});
  }

  async function leave(blockId:string, caller:string, target:string, remove:boolean, archive:boolean,
    options:{successorId?:string;onlyIfAlone?:boolean}={}) {
    await transaction(db,async tx=>{
      await lockBlock(tx,blockId);
      await membership(tx,blockId,caller,remove);
      const member=await membership(tx,blockId,target);
      if (options.onlyIfAlone) {
        if (!archive || remove || caller!==target) throw conflict('Подтвердите архивирование пустой группы');
        const {rows:[residents]}=await tx.query('SELECT count(*)::int AS total FROM block_memberships WHERE block_id=$1 AND left_at IS NULL',[blockId]);
        if (residents.total!==1) throw conflict('В группе есть другие участники. Обновите страницу и выберите нового администратора');
      }
      if (options.successorId) {
        if (remove || archive || caller!==target) throw conflict('Передача роли несовместима с архивированием или исключением');
        if (member.role!=='admin') throw forbidden();
        const successor=await membership(tx,blockId,options.successorId);
        if (successor.id===member.id) throw conflict('Выберите другого участника');
        await tx.query("UPDATE block_memberships SET role=CASE WHEN id=$1 THEN 'admin' ELSE 'member' END WHERE id IN ($1,$2)",[successor.id,member.id]);
        await tx.query("INSERT INTO audit_log(actor_id,action,entity_id) VALUES($1,'block.transfer',$2)",[caller,blockId]);
        member.role='member';
      }
      const {rows:[count]}=await tx.query("SELECT count(*)::int AS total FROM block_memberships WHERE block_id=$1 AND role='admin' AND left_at IS NULL",[blockId]);
      let departed:string[];
      if (member.role==='admin' && count.total===1) {
        if (!archive || remove || caller!==target) throw conflict('Передайте роль администратора или подтвердите архивирование группы');
        await tx.query('UPDATE blocks SET archived_at=now() WHERE id=$1',[blockId]);
        departed=(await tx.query<{user_id:string}>('UPDATE block_memberships SET left_at=now() WHERE block_id=$1 AND left_at IS NULL RETURNING user_id',[blockId])).rows.map(row=>row.user_id);
      } else {
        if (archive) throw conflict('Архивирование доступно последнему администратору');
        await tx.query('UPDATE block_memberships SET left_at=now() WHERE id=$1',[member.id]);
        departed=[target];
      }
      await revokeEventParticipation(tx,departed,caller);
      await signalResidenceRevocation(tx,departed);
      const affected=await tx.query(`UPDATE tasks t SET version=version+1,updated_at=now() WHERE t.block_id=$1 AND t.status='active'
        AND t.deleted_at IS NULL AND EXISTS(SELECT 1 FROM task_assignees a JOIN block_memberships m ON m.id=a.membership_id
        WHERE a.task_id=t.id AND m.left_at IS NOT NULL) RETURNING id,version`,[blockId]);
      await tx.query(`DELETE FROM task_assignees a USING tasks t,block_memberships m
        WHERE a.task_id=t.id AND a.membership_id=m.id AND t.block_id=$1 AND t.status='active' AND m.left_at IS NOT NULL`,[blockId]);
      for (const row of affected.rows) {
        await tx.query("INSERT INTO task_history(task_id,actor_id,action) VALUES($1,$2,'assignee.left')",[row.id,caller]);
        await tx.query("INSERT INTO outbox_events(type,block_id,resource_id,version) VALUES('task.changed',$1,$2,$3)",[blockId,row.id,row.version]);
      }
      await tx.query("INSERT INTO audit_log(actor_id,action,entity_id) VALUES($1,$2,$3)",[caller,archive?'block.archive':remove?'block.remove':'block.leave',blockId]);
    });
  }
  app.post('/blocks/:blockId/leave',async (req,reply)=>{
    const actor=await auth.requireActor(req);
    const body=parse(z.strictObject({archive:z.boolean().optional(),successorId:uuid.optional(),onlyIfAlone:z.boolean().optional()}),req.body??{});
    await leave(idParam(req,'blockId'),actor.id,actor.id,false,!!body.archive,body);
    return reply.code(204).send();
  });
  app.delete('/blocks/:blockId/members/:userId',async (req,reply)=>{
    const actor=await auth.requireActor(req);
    await leave(idParam(req,'blockId'),actor.id,idParam(req,'userId'),true,false);
    return reply.code(204).send();
  });
  app.post('/blocks/:blockId/admin-transfer',async req=>{
    const actor=await auth.requireActor(req);
    const blockId=idParam(req,'blockId');
    const {userId}=parse(z.strictObject({userId:uuid,confirm:z.literal(true)}),req.body);
    await transaction(db,async tx=>{
      await lockBlock(tx,blockId);
      const from=await membership(tx,blockId,actor.id,true);
      const to=await membership(tx,blockId,userId);
      if (from.id===to.id) throw conflict('Выберите другого участника');
      await tx.query("UPDATE block_memberships SET role=CASE WHEN id=$1 THEN 'admin' ELSE 'member' END WHERE id IN ($1,$2)",[to.id,from.id]);
      await tx.query("INSERT INTO audit_log(actor_id,action,entity_id) VALUES($1,'block.transfer',$2)",[actor.id,blockId]);
    });
    return data(null);
  });

  async function moderator(req: Parameters<Identity['requireActor']>[0]) {
    const actor=await auth.requireActor(req);
    if (actor.platform_role!=='moderator') throw forbidden();
    return actor;
  }
  app.get('/moderation/block-requests',async req=>{
    await moderator(req);
    return data((await db.query(`SELECT id,label,kind,university_id AS "universityId",dormitory_id AS "dormitoryId",floor_id AS "floorId",location_version AS "locationVersion"
      FROM blocks WHERE affiliation_status='pending' AND archived_at IS NULL ORDER BY id LIMIT 100`)).rows);
  });
  app.post('/moderation/block-requests/:id/decision',async req=>{
    const actor=await moderator(req);
    const id=idParam(req);
    const {decision,locationVersion}=parse(z.strictObject({decision:z.enum(['verify','reject']),locationVersion:version}),req.body);
    return data(await transaction(db,async tx=>{
      await lockBlock(tx,id);
      if(!(await tx.query("SELECT 1 FROM blocks WHERE id=$1 AND location_version=$2 AND affiliation_status='pending'",[id,locationVersion])).rowCount) {
        throw conflict('Местоположение группы изменилось или решение уже принято');
      }
      const status=decision==='verify'?'verified':'rejected';
      if(decision==='verify'&&!(await tx.query(`SELECT 1 FROM blocks b JOIN dormitories d ON d.id=b.dormitory_id
        JOIN floors f ON f.id=b.floor_id JOIN selectable_floors s ON s.id=f.id
        WHERE b.id=$1 AND d.status='verified' AND d.merged_into_id IS NULL AND f.status='verified'`,[id])).rowCount) {
        throw new HttpError(422,'UNVERIFIED_LOCATION','Сначала подтвердите общежитие и этаж группы');
      }
      const result=await tx.query("UPDATE blocks SET affiliation_status=$2 WHERE id=$1 AND affiliation_status='pending' RETURNING id",[id,status]);
      if (!result.rowCount) throw conflict();
      await tx.query("INSERT INTO audit_log(actor_id,action,entity_id,created_at) VALUES($1,$2,$3,clock_timestamp())",[actor.id,'block.affiliation.'+status,id]);
      return {id,status};
    }));
  });
  app.get('/moderation/residences',async req=>{
    await moderator(req);
    const {rows:dormitories}=await db.query(`SELECT d.id,d.university_id AS "universityId",d.name,d.address
      FROM dormitories d WHERE d.status='unverified' AND d.merged_into_id IS NULL ORDER BY d.id LIMIT 100`);
    const {rows:floors}=await db.query(`SELECT f.id,f.dormitory_id AS "dormitoryId",f.label FROM floors f
      JOIN dormitories d ON d.id=f.dormitory_id WHERE f.status='unverified' AND d.merged_into_id IS NULL ORDER BY f.id LIMIT 100`);
    return data({dormitories,floors});
  });
  app.post('/moderation/dormitories/:id/decision',async req=>{
    const actor=await moderator(req);
    const id=idParam(req);
    const body=parse(z.discriminatedUnion('decision',[
      z.strictObject({decision:z.literal('verify')}),z.strictObject({decision:z.literal('merge'),targetId:uuid})
    ]),req.body);
    try {
      return data(await transaction(db,async tx=>{
        const {rows:[source]}=await tx.query('SELECT university_id FROM dormitories WHERE id=$1',[id]);
        if(!source) throw missing();
        await lockUniversity(tx,source.university_id);
        if(!(await tx.query("SELECT 1 FROM dormitories WHERE id=$1 AND status='unverified' AND merged_into_id IS NULL FOR UPDATE",[id])).rowCount) throw conflict();
        if(body.decision==='verify') await tx.query("UPDATE dormitories SET status='verified' WHERE id=$1",[id]);
        else await mergeDormitories(tx,source.university_id,id,body.targetId);
        await tx.query('INSERT INTO audit_log(actor_id,action,entity_id) VALUES($1,$2,$3)',[actor.id,'directory.dormitory.'+body.decision,id]);
        return {id,...body};
      }));
    } catch(error) {
      if((error as {code?:string}).code==='23505') throw conflict('В целевом общежитии уже есть одноимённая группа этого формата');
      throw error;
    }
  });
  app.post('/moderation/floors/:id/verify',async req=>{
    const actor=await moderator(req);
    const id=idParam(req);
    return data(await transaction(db,async tx=>{
      const result=await tx.query(`UPDATE floors f SET status='verified' FROM dormitories d,selectable_floors s
        WHERE f.id=$1 AND s.id=f.id AND f.dormitory_id=d.id AND d.status='verified' AND d.merged_into_id IS NULL`,[id]);
      if(!result.rowCount) throw new HttpError(422,'UNVERIFIED_LOCATION','Сначала подтвердите общежитие и проверьте номер этажа');
      await tx.query("INSERT INTO audit_log(actor_id,action,entity_id) VALUES($1,'directory.floor.verify',$2)",[actor.id,id]);
      return {id,status:'verified'};
    }));
  });
  app.post('/moderation/directory-proposals/:id/decision',async req=>{
    const actor=await moderator(req);
    const id=idParam(req);
    const {decision}=parse(z.strictObject({decision:z.enum(['approve','reject'])}),req.body);
    return data(await transaction(db,async tx=>{
      const {rows:[row]}=await tx.query('SELECT * FROM directory_proposals WHERE id=$1 FOR UPDATE',[id]);
      if (!row) throw missing();
      if (row.status!=='pending') throw conflict();
      if (decision==='approve') {
        if (row.kind==='university') await tx.query('INSERT INTO universities(name,city) VALUES($1,$2) ON CONFLICT DO NOTHING',[row.name,row.city]);
        if (row.kind==='dormitory') {
          await lockUniversity(tx,row.parent_id);
          await tx.query(`INSERT INTO dormitories(university_id,name,timezone) SELECT $1,$2,$3
            WHERE NOT EXISTS(SELECT 1 FROM dormitories WHERE university_id=$1 AND directory_key(name)=directory_key($2))`,[row.parent_id,row.name,row.timezone]);
        }
        if (row.kind==='floor') {
          await checkFloorProposal(tx,row.parent_id,row.name);
          await tx.query('INSERT INTO floors(dormitory_id,label) VALUES($1,$2) ON CONFLICT DO NOTHING',[row.parent_id,row.name]);
        }
      }
      const status=decision==='approve'?'approved':'rejected';
      await tx.query('UPDATE directory_proposals SET status=$2,decided_by=$3 WHERE id=$1',[id,status,actor.id]);
      await tx.query("INSERT INTO audit_log(actor_id,action,entity_id) VALUES($1,$2,$3)",[actor.id,'directory.'+status,id]);
      return {id,status};
    }));
  });
}

async function addMember(tx:Database,blockId:string,userId:string,role='member') {
  const result=await tx.query(`INSERT INTO block_memberships(block_id,user_id,role,joined_at) VALUES($1,$2,$3,clock_timestamp())
    ON CONFLICT(user_id) WHERE left_at IS NULL DO NOTHING RETURNING id`,[blockId,userId,role]);
  if (!result.rowCount) throw conflict('Сначала покиньте текущую группу');
}

async function signalResidenceRevocation(tx:Database,users:string[]) {
  await tx.query(`INSERT INTO outbox_events(type,resource_id,version,recipient_id)
    SELECT 'residence.revoked',id,1,id FROM unnest($1::uuid[]) AS changed(id)`,[users]);
}

async function revokeEventParticipation(tx:Database,departed:string[],actor:string) {
  const {rows:events}=await tx.query<{id:string}>(`SELECT id FROM events e WHERE e.visibility<>'platform'
    AND EXISTS(SELECT 1 FROM event_participants p WHERE p.event_id=e.id AND p.user_id=ANY($1::uuid[]) AND p.status='joined')
    ORDER BY e.id FOR UPDATE`,[departed]);
  if(!events.length) return;
  const {rows:changes}=await tx.query<{event_id:string}>(`UPDATE event_participants p SET status='cancelled',updated_at=now()
    WHERE p.event_id=ANY($1::uuid[]) AND p.user_id=ANY($2::uuid[]) AND p.status='joined'
    AND NOT EXISTS(SELECT 1 FROM event_access a WHERE a.event_id=p.event_id AND a.user_id=p.user_id)
    RETURNING p.event_id`,[events.map(row=>row.id),departed]);
  for(const id of new Set(changes.map(row=>row.event_id))) {
    await tx.query("INSERT INTO event_history(event_id,actor_id,action) VALUES($1,$2,'scope.revoked')",[id,actor]);
    await tx.query("INSERT INTO outbox_events(type,resource_id,actor_id,version) SELECT 'event.left',id,$2,version FROM events WHERE id=$1",[id,actor]);
  }
}
