import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import {z} from 'zod';
import {conflict,data,HttpError,idParam,missing,parse,title,uuid,version} from '../core.ts';
import type { Database } from '../db/index.ts';
import type { Identity } from './auth.ts';
import {checkVersion,once,owns,requestKey,signal,withBlock,type BlockContext} from './shared.ts';
import {requireRoomScope,roomField,scopeFilter,scopeSql} from './group-rooms.ts';

const listFields='id,block_id AS "blockId",room_id AS "roomId",title,created_by AS "createdBy",archived_at AS "archivedAt",version';
const itemFields=`i.id,i.block_id AS "blockId",i.list_id AS "listId",i.title,i.quantity::text,i.unit,i.estimated_minor::text AS "estimatedMinor",
  m.user_id AS "assigneeId",i.created_by AS "createdBy",i.bought_at AS "boughtAt",i.bought_by AS "boughtBy",i.version`;
const itemInput=z.strictObject({
  title,
  quantity:z.string().regex(/^\d{1,9}(\.\d{1,3})?$/).refine(value=>Number(value)>0),
  unit:z.string().trim().min(1).max(24),
  estimatedMinor:z.string().regex(/^\d{1,12}$/).nullable().optional(),
  assigneeId:uuid.nullable().optional()
});

async function list(tx:Database,id:string) {
  const {rows:[row]}=await tx.query(`SELECT ${listFields} FROM shopping_lists WHERE id=$1`,[id]);
  if(!row) throw missing();
  return row;
}
async function item(tx:Database,id:string) {
  const {rows:[row]}=await tx.query(`SELECT ${itemFields} FROM shopping_items i
    LEFT JOIN block_memberships m ON m.id=i.assignee_membership_id AND m.left_at IS NULL
    WHERE i.id=$1 AND i.deleted_at IS NULL`,[id]);
  if(!row) throw missing();
  return row;
}
function available(row:{archivedAt:Date|null}) {
  if(row.archivedAt) throw conflict('Список находится в архиве');
}
async function assignee(context:BlockContext,id:string|null) {
  if(!id) return null;
  const {rows:[row]}=await context.tx.query(`SELECT id FROM block_memberships
    WHERE block_id=$1 AND user_id=$2 AND left_at IS NULL AND ($3::uuid IS NULL OR room_id=$3)`,[context.blockId,id,context.roomId]);
  if(!row) throw new HttpError(422,'INVALID_ASSIGNEE',context.roomId?'Выберите участника этой комнаты':'Выберите участника этой группы');
  return row.id;
}
async function history(context:BlockContext,listId:string,itemId:string|null,action:string,before:unknown,after:unknown,revision:number) {
  await context.tx.query(`INSERT INTO shopping_history(list_id,item_id,actor_id,action,before,after) VALUES($1,$2,$3,$4,$5,$6)`,
    [listId,itemId,context.actor,action,before?JSON.stringify(before):null,after?JSON.stringify(after):null]);
  await signal(context.tx,{type:'shopping.changed',resourceId:listId,blockId:context.blockId,actor:context.actor,version:revision});
}
export async function shoppingRoutes(app:FastifyInstance,db:pg.Pool,auth:Identity) {
  app.get('/blocks/:blockId/shopping-lists',async req=>withBlock(db,auth,req,async({tx,blockId,memberRoomId})=>{
    const {scope}=parse(z.strictObject({scope:scopeFilter}),req.query);
    return data((await tx.query(`SELECT ${listFields} FROM shopping_lists WHERE block_id=$1 AND ${scopeSql('room_id','$2','$3')}
      ORDER BY archived_at NULLS FIRST,created_at,id`,[blockId,memberRoomId,scope])).rows);
  }));
  app.post('/blocks/:blockId/shopping-lists',async(req,reply)=>{
    const body=parse(z.strictObject({title,roomId:roomField}),req.body);
    const row=await withBlock(db,auth,req,ctx=>{
      requireRoomScope(body.roomId,ctx.memberRoomId);
      return once(ctx.tx,ctx.actor,'shopping-list:'+ctx.blockId,requestKey(req),body,async()=>{
        const {rows:[next]}=await ctx.tx.query(`INSERT INTO shopping_lists(block_id,title,created_by,room_id) VALUES($1,$2,$3,$4) RETURNING ${listFields}`,
          [ctx.blockId,body.title,ctx.actor,body.roomId??null]);
        await history(ctx,next.id,null,'list.create',null,next,next.version);
        return next;
      });
    });
    return reply.code(201).send(data({...row,roomId:row.roomId??null}));
  });
  app.patch('/shopping-lists/:id',async req=>withBlock(db,auth,req,async ctx=>{
    const id=idParam(req);
    const body=parse(z.strictObject({title:title.optional(),archive:z.boolean().optional(),version}),req.body);
    const before=await list(ctx.tx,id);
    owns(ctx,before.createdBy);
    checkVersion(before.version,body.version);
    const {rows:[after]}=await ctx.tx.query(`UPDATE shopping_lists SET title=coalesce($2,title),
      archived_at=CASE WHEN $3::boolean THEN coalesce(archived_at,now()) WHEN $3=false THEN NULL ELSE archived_at END,
      version=version+1 WHERE id=$1 RETURNING ${listFields}`,[id,body.title??null,body.archive??null]);
    await history(ctx,id,null,body.archive===true?'list.archive':'list.edit',before,after,after.version);
    return data(after);
  },'shopping_lists'));
  app.get('/shopping-lists/:id/items',async req=>withBlock(db,auth,req,async({tx})=>data((await tx.query(`SELECT ${itemFields}
    FROM shopping_items i LEFT JOIN block_memberships m ON m.id=i.assignee_membership_id AND m.left_at IS NULL
    WHERE i.list_id=$1 AND i.deleted_at IS NULL ORDER BY i.bought_at NULLS FIRST,i.title,i.id`,[idParam(req)])).rows),'shopping_lists'));
  app.post('/shopping-lists/:id/items',async(req,reply)=>{
    const id=idParam(req);
    const body=parse(itemInput,req.body);
    const row=await withBlock(db,auth,req,ctx=>once(ctx.tx,ctx.actor,'shopping-item:'+id,requestKey(req),body,async()=>{
      available(await list(ctx.tx,id));
      const member=await assignee(ctx,body.assigneeId??null);
      const {rows:[created]}=await ctx.tx.query(`INSERT INTO shopping_items(list_id,block_id,title,quantity,unit,estimated_minor,assignee_membership_id,created_by)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,[id,ctx.blockId,body.title,body.quantity,body.unit,body.estimatedMinor??null,member,ctx.actor]);
      const next=await item(ctx.tx,created.id);
      await history(ctx,id,next.id,'item.create',null,next,next.version);
      return next;
    }),'shopping_lists');
    return reply.code(201).send(data(row));
  });
  app.patch('/shopping-items/:id',async req=>withBlock(db,auth,req,async ctx=>{
    const body=parse(itemInput.partial().extend({version,bought:z.boolean().optional()}),req.body);
    const before=await item(ctx.tx,idParam(req));
    available(await list(ctx.tx,before.listId));
    if(Object.keys(body).some(key=>key!=='bought'&&key!=='version')) owns(ctx,before.createdBy);
    checkVersion(before.version,body.version);
    await ctx.tx.query(`UPDATE shopping_items SET title=coalesce($2,title),quantity=coalesce($3,quantity),unit=coalesce($4,unit),
      estimated_minor=CASE WHEN $5 THEN $6 ELSE estimated_minor END,
      assignee_membership_id=CASE WHEN $7 THEN $8
        WHEN $9=false AND NOT EXISTS(SELECT 1 FROM block_memberships m WHERE m.id=shopping_items.assignee_membership_id
          AND m.left_at IS NULL AND ($11::uuid IS NULL OR m.room_id=$11)) THEN NULL ELSE assignee_membership_id END,
      bought_at=CASE WHEN $9::boolean THEN coalesce(bought_at,now()) WHEN $9=false THEN NULL ELSE bought_at END,
      bought_by=CASE WHEN $9 THEN coalesce(bought_by,$10) WHEN $9=false THEN NULL ELSE bought_by END,version=version+1 WHERE id=$1`,
      [before.id,body.title??null,body.quantity??null,body.unit??null,body.estimatedMinor!==undefined,body.estimatedMinor??null,
        body.assigneeId!==undefined,body.assigneeId===undefined?null:await assignee(ctx,body.assigneeId),body.bought??null,ctx.actor,ctx.roomId]);
    const after=await item(ctx.tx,before.id);
    await history(ctx,before.listId,before.id,'item.edit',before,after,after.version);
    return data(after);
  },'shopping_items'));
  app.delete('/shopping-items/:id',async(req,reply)=>{
    await withBlock(db,auth,req,async ctx=>{
      const before=await item(ctx.tx,idParam(req));
      available(await list(ctx.tx,before.listId));
      owns(ctx,before.createdBy);
      checkVersion(before.version,parse(z.strictObject({version}),req.body).version);
      await ctx.tx.query('UPDATE shopping_items SET deleted_at=now(),version=version+1 WHERE id=$1',[before.id]);
      await history(ctx,before.listId,before.id,'item.delete',before,null,before.version+1);
    },'shopping_items');
    return reply.code(204).send();
  });
  app.get('/shopping-lists/:id/history',async req=>withBlock(db,auth,req,async({tx})=>data((await tx.query(`SELECT id,item_id AS "itemId",
    actor_id AS "actorId",action,before,after,created_at AS "createdAt" FROM shopping_history WHERE list_id=$1 ORDER BY id DESC LIMIT 100`,[idParam(req)])).rows),'shopping_lists'));
}
