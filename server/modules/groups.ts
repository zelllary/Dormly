import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import sharp from 'sharp';
import { z } from 'zod';
import { conflict, data, digest, forbidden, HttpError, idParam, missing, parse, title, uuid, version } from '../core.ts';
import { transaction, type Database } from '../db/index.ts';
import { limit, username, type Identity } from './auth.ts';

export async function membership(db: Database, blockId: string, userId: string, admin = false) {
  const { rows:[member] } = await db.query<{ id:string; role:'admin' | 'member' }>(
    `SELECT m.id,m.role FROM block_memberships m JOIN blocks b ON b.id=m.block_id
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
        if (next.universityId && !(await tx.query('SELECT 1 FROM universities WHERE id=$1',[next.universityId])).rowCount) throw missing();
        if (next.dormitoryId && !(await tx.query('SELECT 1 FROM dormitories WHERE id=$1 AND university_id=$2',[next.dormitoryId,next.universityId])).rowCount) throw missing();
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

  app.get('/universities',async req => {
    await auth.requireActor(req);
    const {query}=parse(z.object({query:z.string().trim().max(80).optional()}),req.query);
    return data((await db.query('SELECT id,name,city FROM universities WHERE strpos(lower(name COLLATE pg_catalog.pg_unicode_fast),lower($1 COLLATE pg_catalog.pg_unicode_fast))>0 OR $1=\'\' ORDER BY name,id LIMIT 50',[query??''])).rows);
  });
  app.get('/universities/:id',async req => {
    await auth.requireActor(req);
    const {rows:[university]}=await db.query('SELECT id,name,city FROM universities WHERE id=$1',[idParam(req)]);
    if(!university) throw missing();
    return data(university);
  });
  app.get('/universities/:id/dormitories',async req => {
    await auth.requireActor(req);
    return data((await db.query('SELECT id,name,timezone FROM dormitories WHERE university_id=$1 ORDER BY name,id LIMIT 50',[idParam(req)])).rows);
  });
  app.get('/dormitories/:id/floors',async req => {
    await auth.requireActor(req);
    return data((await db.query('SELECT id,label FROM floors WHERE dormitory_id=$1 ORDER BY label,id LIMIT 50',[idParam(req)])).rows);
  });
  app.get('/floors/:id/blocks',async req => {
    await auth.requireActor(req);
    return data((await db.query("SELECT id,label FROM blocks WHERE floor_id=$1 AND archived_at IS NULL AND affiliation_status='verified' ORDER BY label,id LIMIT 50",[idParam(req)])).rows);
  });
  app.post('/directory-proposals',async (req,reply) => {
    const actor=await auth.requireActor(req);
    const body=parse(z.strictObject({kind:z.enum(['university','dormitory','floor']),name:title,parentId:uuid.optional(),city:title.optional(),timezone:z.string().max(80).optional()}),req.body);
    if (body.kind==='university' && !body.city || body.kind!=='university' && !body.parentId || body.kind==='dormitory' && !body.timezone) throw new HttpError(422,'VALIDATION_ERROR','Заполните данные справочника');
    if (body.timezone) {
      try { new Intl.DateTimeFormat('ru',{timeZone:body.timezone}); } catch { throw new HttpError(422,'VALIDATION_ERROR','Некорректный часовой пояс'); }
    }
    const result=await db.query('INSERT INTO directory_proposals(requester_id,kind,name,parent_id,city,timezone) VALUES($1,$2,$3,$4,$5,$6) RETURNING id',[actor.id,body.kind,body.name,body.parentId,body.city,body.timezone]);
    return reply.code(202).send(data(result.rows[0]));
  });

  app.post('/blocks',async (req,reply) => {
    const actor=await auth.requireActor(req);
    const body=parse(z.strictObject({floorId:uuid,label}),req.body);
    try {
      const block=await transaction(db,async tx=>{
        if (!(await tx.query('SELECT 1 FROM floors WHERE id=$1',[body.floorId])).rowCount) throw missing();
        const {rows:[row]}=await tx.query('INSERT INTO blocks(floor_id,label,label_key,created_by) VALUES($1,$2,$3,$4) RETURNING id,label',[body.floorId,body.label,body.label.normalize('NFKC').toLowerCase(),actor.id]);
        await addMember(tx,row.id,actor.id,'admin');
        return { ...row,role:'admin',affiliationStatus:'pending' };
      });
      return reply.code(201).send(data(block));
    } catch (error) {
      if ((error as {code?:string}).code==='23505') throw conflict('Блок с таким номером уже существует');
      throw error;
    }
  });
  app.get('/me/block',async req => {
    const actor=await auth.requireActor(req);
    const result=await db.query(`SELECT b.id,b.label,b.affiliation_status AS "affiliationStatus",m.role,m.id AS "membershipId",
      f.label AS floor,d.name AS dormitory,d.timezone,v.name AS university FROM block_memberships m
      JOIN blocks b ON b.id=m.block_id JOIN floors f ON f.id=b.floor_id JOIN dormitories d ON d.id=f.dormitory_id
      JOIN universities v ON v.id=d.university_id WHERE m.user_id=$1 AND m.left_at IS NULL AND b.archived_at IS NULL`,[actor.id]);
    return data(result.rows[0]??null);
  });
  app.get('/blocks/:blockId/members',async req => {
    const actor=await auth.requireActor(req);
    const id=idParam(req,'blockId');
    return data(await transaction(db,async tx=>{
      await lockBlock(tx,id);
      await membership(tx,id,actor.id);
      return (await tx.query(`SELECT ${publicProfile},m.role FROM block_memberships m JOIN users u ON u.id=m.user_id
        ${profileFrom} WHERE m.block_id=$1 AND m.left_at IS NULL ORDER BY u.username_key,u.id`,[id])).rows;
    }));
  });

  app.post('/blocks/:blockId/join-requests',async (req,reply) => {
    const actor=await auth.requireActor(req);
    const id=idParam(req,'blockId');
    const result=await transaction(db,async tx=>{
      await lockBlock(tx,id);
      if ((await tx.query('SELECT 1 FROM block_memberships WHERE user_id=$1 AND left_at IS NULL',[actor.id])).rowCount) throw conflict('Сначала выйдите из текущего блока');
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
      if ((await tx.query('SELECT 1 FROM block_memberships WHERE user_id=$1 AND left_at IS NULL',[inviteeId])).rowCount) throw conflict('Пользователь уже состоит в блоке');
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
    return data((await db.query(`SELECT i.id,i.block_id AS "blockId",b.label,i.expires_at AS "expiresAt",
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

  async function leave(blockId:string, caller:string, target:string, remove:boolean, archive:boolean) {
    await transaction(db,async tx=>{
      await lockBlock(tx,blockId);
      await membership(tx,blockId,caller,remove);
      const member=await membership(tx,blockId,target);
      const {rows:[count]}=await tx.query("SELECT count(*)::int AS total FROM block_memberships WHERE block_id=$1 AND role='admin' AND left_at IS NULL",[blockId]);
      let departed:string[];
      if (member.role==='admin' && count.total===1) {
        if (!archive || remove || caller!==target) throw conflict('Передайте роль администратора или подтвердите архивирование блока');
        await tx.query('UPDATE blocks SET archived_at=now() WHERE id=$1',[blockId]);
        departed=(await tx.query<{user_id:string}>('UPDATE block_memberships SET left_at=now() WHERE block_id=$1 AND left_at IS NULL RETURNING user_id',[blockId])).rows.map(row=>row.user_id);
      } else {
        if (archive) throw conflict('Архивирование доступно последнему администратору');
        await tx.query('UPDATE block_memberships SET left_at=now() WHERE id=$1',[member.id]);
        departed=[target];
      }
      await revokeEventParticipation(tx,departed,caller);
      await tx.query(`INSERT INTO outbox_events(type,resource_id,version,recipient_id)
        SELECT 'residence.revoked',id,1,id FROM unnest($1::uuid[]) AS changed(id)`,[departed]);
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
    const body=parse(z.strictObject({archive:z.boolean().optional()}),req.body??{});
    await leave(idParam(req,'blockId'),actor.id,actor.id,false,!!body.archive);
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
    return data((await db.query("SELECT id,label,floor_id AS \"floorId\" FROM blocks WHERE affiliation_status='pending' AND archived_at IS NULL ORDER BY id LIMIT 100")).rows);
  });
  app.post('/moderation/block-requests/:id/decision',async req=>{
    const actor=await moderator(req);
    const id=idParam(req);
    const {decision}=parse(z.strictObject({decision:z.enum(['verify','reject'])}),req.body);
    return data(await transaction(db,async tx=>{
      await lockBlock(tx,id);
      const status=decision==='verify'?'verified':'rejected';
      const result=await tx.query("UPDATE blocks SET affiliation_status=$2 WHERE id=$1 AND affiliation_status='pending' RETURNING id",[id,status]);
      if (!result.rowCount) throw conflict();
      await tx.query("INSERT INTO audit_log(actor_id,action,entity_id,created_at) VALUES($1,$2,$3,clock_timestamp())",[actor.id,'block.affiliation.'+status,id]);
      return {id,status};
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
          if (!(await tx.query('SELECT 1 FROM universities WHERE id=$1',[row.parent_id])).rowCount) throw missing();
          await tx.query('INSERT INTO dormitories(university_id,name,timezone) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[row.parent_id,row.name,row.timezone]);
        }
        if (row.kind==='floor') {
          if (!(await tx.query('SELECT 1 FROM dormitories WHERE id=$1',[row.parent_id])).rowCount) throw missing();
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
  if (!result.rowCount) throw conflict('Сначала выйдите из текущего блока');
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
