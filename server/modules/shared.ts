import type { FastifyRequest } from 'fastify';
import type pg from 'pg';
import { conflict, digest, forbidden, idParam, missing, parse, uuid } from '../core.ts';
import { transaction, type Database } from '../db/index.ts';
import type { Identity } from './auth.ts';
import { lockBlock, membership } from './groups.ts';

export type BlockContext = {tx:pg.PoolClient; blockId:string; actor:string; role:'member'|'admin'};
export type BlockResource = 'shopping_lists'|'shopping_items'|'expenses'|'settlements'|'settlement_reversal_requests';

export async function withBlock<T>(db:pg.Pool,auth:Identity,req:FastifyRequest,fn:(context:BlockContext)=>Promise<T>,resource?:BlockResource) {
  const actor=(await auth.requireActor(req)).id;
  const id=idParam(req,resource?'id':'blockId');
  return transaction(db,async tx=>{
    const blockId=resource?(await tx.query<{block_id:string}>(`SELECT block_id FROM ${resource} WHERE id=$1`,[id])).rows[0]?.block_id:id;
    if (!blockId) throw missing();
    await lockBlock(tx,blockId);
    const {role}=await membership(tx,blockId,actor);
    return fn({tx,blockId,actor,role});
  });
}

export function owns(context:BlockContext,author:string) {
  if (context.actor!==author && context.role!=='admin') throw forbidden();
}
export function checkVersion(actual:number,expected:number) {
  if(actual!==expected) throw conflict();
}

export const requestKey=(req:FastifyRequest)=>parse(uuid,req.headers['idempotency-key']);
export async function once<T>(tx:Database,actor:string,scope:string,key:string,body:unknown,create:()=>Promise<T>) {
  const fingerprint=digest(JSON.stringify(body));
  const cached=(await tx.query<{request_hash:string;result:T}>(`SELECT request_hash,result FROM idempotency_records
    WHERE actor_id=$1 AND scope=$2 AND key=$3 AND created_at>now()-interval '24 hours'`,[actor,scope,key])).rows[0];
  if (cached) {
    if(cached.request_hash!==fingerprint) throw conflict('Ключ запроса уже использован');
    return cached.result;
  }
  const result=await create();
  await tx.query(`INSERT INTO idempotency_records(actor_id,scope,key,request_hash,result) VALUES($1,$2,$3,$4,$5)
    ON CONFLICT(actor_id,scope,key) DO UPDATE SET request_hash=excluded.request_hash,result=excluded.result,created_at=now()`,
    [actor,scope,key,fingerprint,JSON.stringify(result)]);
  return result;
}

export async function signal(tx:Database,{type,resourceId,blockId=null,actor=null,version=1,recipient=null,details={}}:
  {type:string;resourceId:string;blockId?:string|null;actor?:string|null;version?:number;recipient?:string|null;details?:object}) {
  await tx.query(`INSERT INTO outbox_events(type,resource_id,block_id,actor_id,version,recipient_id,details)
    VALUES($1,$2,$3,$4,$5,$6,$7)`,[type,resourceId,blockId,actor,version,recipient,details]);
}
