import type { FastifyRequest } from 'fastify';
import type pg from 'pg';
import { conflict, digest, forbidden, HttpError, idParam, missing, parse, uuid } from '../core.ts';
import { transaction, type Database } from '../db/index.ts';
import type { Identity } from './auth.ts';
import { lockBlock, membership } from './groups.ts';
import {mayReadScope} from './group-rooms.ts';

export type BlockContext = {tx:pg.PoolClient; blockId:string; actor:string; role:'member'|'admin'; memberRoomId:string|null;roomId:string|null};
const resources = {
  shopping_lists:'SELECT block_id,room_id FROM shopping_lists WHERE id=$1',
  shopping_items:`SELECT i.block_id,l.room_id FROM shopping_items i JOIN shopping_lists l ON l.id=i.list_id
    WHERE i.id=$1 AND i.deleted_at IS NULL`,
  expenses:'SELECT block_id,room_id FROM expenses WHERE id=$1',
  settlements:`SELECT e.block_id,e.room_id FROM settlements s JOIN expenses e ON e.id=s.expense_id WHERE s.id=$1`,
  settlement_reversal_requests:`SELECT e.block_id,e.room_id FROM settlement_reversal_requests r
    JOIN settlements s ON s.id=r.settlement_id JOIN expenses e ON e.id=s.expense_id WHERE r.id=$1`
};
type BlockResource = keyof typeof resources;
const financialParty = {
  expenses:'SELECT 1 FROM ledger_entries WHERE expense_id=$1 AND $2 IN (debtor_id,creditor_id) LIMIT 1',
  settlements:'SELECT 1 FROM settlements WHERE id=$1 AND $2 IN (debtor_id,creditor_id)',
  settlement_reversal_requests:`SELECT 1 FROM settlement_reversal_requests r JOIN settlements s ON s.id=r.settlement_id
    WHERE r.id=$1 AND $2 IN (s.debtor_id,s.creditor_id)`
};

export async function withBlock<T>(db:pg.Pool,auth:Identity,req:FastifyRequest,fn:(context:BlockContext)=>Promise<T>,
  resource?:BlockResource,personal?:keyof typeof financialParty) {
  const actor=(await auth.requireActor(req)).id;
  const id=idParam(req,resource?'id':'blockId');
  return transaction(db,async tx=>{
    const blockId=resource?(await tx.query<{block_id:string}>(resources[resource],[id])).rows[0]?.block_id:id;
    if (!blockId) throw missing();
    if (personal) {
      if (!(await tx.query('SELECT id FROM blocks WHERE id=$1 FOR UPDATE',[blockId])).rowCount) throw missing();
    } else await lockBlock(tx,blockId);
    const target=resource?(await tx.query<{room_id:string|null}>(resources[resource],[id])).rows[0]:{room_id:null};
    if (!target) throw missing();
    const member=await membership(tx,blockId,actor).catch(error=>{
      if (!personal||!(error instanceof HttpError)||error.status!==404) throw error;
      return null;
    });
    if (!(member&&mayReadScope(target.room_id,member.roomId)) &&
      !(personal&&(await tx.query(financialParty[personal],[id,actor])).rowCount)) throw missing();
    return fn({tx,blockId,actor,role:member?.role??'member',memberRoomId:member?.roomId??null,roomId:target.room_id});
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
