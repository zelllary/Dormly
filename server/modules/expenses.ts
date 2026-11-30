import type { FastifyInstance, FastifyRequest } from 'fastify';
import type pg from 'pg';
import {z} from 'zod';
import {conflict,data,day,digest,forbidden,HttpError,idParam,missing,parse,title,uuid,version} from '../core.ts';
import type {Database} from '../db/index.ts';
import type {Identity} from './auth.ts';
import {checkVersion,once,requestKey,signal,withBlock,type BlockContext} from './shared.ts';
import {requireRoomScope,roomField,scopeFilter,scopeSql} from './group-rooms.ts';

const minor=z.string().regex(/^\d{1,9}$/).refine(value=>/^\d+$/.test(value)&&BigInt(value)<=100000000n);
const positiveMinor=minor.refine(value=>/^\d+$/.test(value)&&BigInt(value)>0n);
const reason=z.string().trim().min(1).max(300);
const share=z.strictObject({userId:uuid,amountMinor:minor});
const inputs=z.strictObject({
  title,amountMinor:positiveMinor,currency:z.literal('RUB').default('RUB'),category:z.string().trim().min(1).max(40),
  date:day,payerId:uuid,participantIds:z.array(uuid).min(1).max(50),
  shares:z.array(share).max(50).optional()
});
type ExpenseInput=z.infer<typeof inputs>;
type Position={userId:string;amountMinor:string};

export function splitExpense(amount:string,participants:string[],shares?:Position[]):Position[] {
  const gross=BigInt(amount);
  const ids=[...new Set(participants)].sort();
  const invalid=()=>new HttpError(422,'INVALID_SPLIT','Проверьте участников и сумму долей');
  if(gross<=0n || !ids.length || ids.length!==participants.length) throw invalid();
  if (!shares) {
    const count=BigInt(ids.length);
    return ids.map((userId,index)=>({userId,amountMinor:String(gross/count+(BigInt(index)<gross%count?1n:0n))}));
  }
  const byId=new Map(shares.map(row=>[row.userId,BigInt(row.amountMinor)]));
  if(byId.size!==ids.length || shares.length!==ids.length || ids.some(id=>!byId.has(id)) ||
     [...byId.values()].some(value=>value<0n) || [...byId.values()].reduce((total,value)=>total+value,0n)!==gross) throw invalid();
  return ids.map(userId=>({userId,amountMinor:String(byId.get(userId))}));
}

const fields=`e.id,e.block_id AS "blockId",e.room_id AS "roomId",e.created_by AS "createdBy",e.source_shopping_item_id AS "sourceShoppingItemId",e.status,
  e.version,e.current_revision AS "revision",r.title,r.amount_minor::text AS "amountMinor",r.currency,r.category,
  r.expense_date::text AS date,r.payer_id AS "payerId",e.created_at AS "createdAt"`;
async function expense(tx:Database,id:string) {
  const {rows:[row]}=await tx.query(`SELECT ${fields} FROM expenses e JOIN expense_revisions r ON
    (r.expense_id,r.revision_no)=(e.id,e.current_revision) WHERE e.id=$1`,[id]);
  if(!row) throw missing();
  return row;
}
async function activeUsers({tx,blockId,roomId}:BlockContext,ids:string[]) {
  const keys=[...new Set(ids)];
  const result=await tx.query(`SELECT user_id FROM block_memberships WHERE block_id=$1 AND left_at IS NULL AND user_id=ANY($2::uuid[])
    AND ($3::uuid IS NULL OR room_id=$3)`,[blockId,keys,roomId]);
  if(result.rowCount!==keys.length) throw new HttpError(422,'INVALID_PARTICIPANTS',roomId?'Выберите участников этой комнаты':'Выберите действующих участников группы');
}
async function permanent(ctx:BlockContext,req:FastifyRequest,scope:string,operation:string,body:unknown,action:()=>Promise<string>) {
  const key=requestKey(req);
  const fingerprint=digest(JSON.stringify(body));
  // Operation IDs can contend across two different block locks.
  await ctx.tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[ctx.actor+operation]);
  return once(ctx.tx,ctx.actor,scope,key,{operation,body},async()=>{
    const {rows:[cached]}=await ctx.tx.query('SELECT scope,request_hash,result_id FROM financial_operations WHERE actor_id=$1 AND operation_id=$2',[ctx.actor,operation]);
    if(cached) {
      if(cached.scope!==scope||cached.request_hash!==fingerprint) throw conflict('Операция уже использована');
      return cached.result_id as string;
    }
    const id=await action();
    await ctx.tx.query('INSERT INTO financial_operations(actor_id,operation_id,scope,request_hash,result_id) VALUES($1,$2,$3,$4,$5)',[ctx.actor,operation,scope,fingerprint,id]);
    return id;
  });
}
async function audit(ctx:BlockContext,id:string,action:string,note:string|null=null) {
  await ctx.tx.query('INSERT INTO financial_audit(expense_id,actor_id,action,reason) VALUES($1,$2,$3,$4)',[id,ctx.actor,action,note]);
  const row=await expense(ctx.tx,id);
  await signal(ctx.tx,{type:'expense.changed',resourceId:id,blockId:ctx.blockId,actor:ctx.actor,version:row.version});
}
async function ledger(ctx:BlockContext,id:string,revision:number,debtor:string,creditor:string,value:string,kind:string) {
  await ctx.tx.query(`INSERT INTO ledger_entries(expense_id,revision_no,debtor_id,creditor_id,amount_minor,kind,actor_id)
    VALUES($1,$2,$3,$4,$5,$6,$7)`,[id,revision,debtor,creditor,value,kind,ctx.actor]);
}
async function newRevision(ctx:BlockContext,id:string,revision:number,body:ExpenseInput,note:string|null) {
  const shares=splitExpense(body.amountMinor,body.participantIds,body.shares);
  await activeUsers(ctx,[body.payerId,...body.participantIds]);
  await ctx.tx.query(`INSERT INTO expense_revisions(expense_id,revision_no,title,amount_minor,category,expense_date,payer_id,author_id,reason)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[id,revision,body.title,body.amountMinor,body.category,body.date,body.payerId,ctx.actor,note]);
  for(const entry of shares) {
    await ctx.tx.query('INSERT INTO expense_splits VALUES($1,$2,$3,$4)',[id,revision,entry.userId,entry.amountMinor]);
    if(entry.userId!==body.payerId&&BigInt(entry.amountMinor)>0n) await ledger(ctx,id,revision,entry.userId,body.payerId,entry.amountMinor,'obligation');
  }
}
async function create(ctx:BlockContext,body:ExpenseInput,source:string|null,hash:string|null) {
  const {rows:[row]}=await ctx.tx.query(`INSERT INTO expenses(block_id,created_by,source_shopping_item_id,source_hash,room_id)
    VALUES($1,$2,$3,$4,$5) RETURNING id`,[ctx.blockId,ctx.actor,source,hash,ctx.roomId]);
  await newRevision(ctx,row.id,1,body,null);
  await audit(ctx,row.id,'expense.create');
  return row.id as string;
}
async function currentDebt(tx:Database,id:string,debtor:string,creditor:string) {
  const {rows:[row]}=await tx.query('SELECT coalesce(sum(amount_minor),0)::text AS total FROM ledger_entries WHERE expense_id=$1 AND debtor_id=$2 AND creditor_id=$3',[id,debtor,creditor]);
  return BigInt(row.total);
}
const settlementFields=`id,expense_id AS "expenseId", debtor_id AS "debtorId",creditor_id AS "creditorId",amount_minor::text AS "amountMinor",
  requested_by AS "requestedBy",decided_by AS "decidedBy",status,reason`;
async function settlement(tx:Database,id:string) {
  const {rows:[row]}=await tx.query(`SELECT ${settlementFields} FROM settlements WHERE id=$1`,[id]);
  if(!row) throw missing();
  return row;
}

export async function expenseRoutes(app:FastifyInstance,db:pg.Pool,auth:Identity) {
  app.get('/blocks/:blockId/expenses',async req=>withBlock(db,auth,req,async({tx,blockId,memberRoomId})=>{
    const {scope}=parse(z.strictObject({scope:scopeFilter}),req.query);
    return data((await tx.query(`SELECT ${fields} FROM expenses e JOIN expense_revisions r ON (r.expense_id,r.revision_no)=(e.id,e.current_revision)
      WHERE e.block_id=$1 AND ${scopeSql('e.room_id','$2','$3')} ORDER BY e.created_at DESC,e.id LIMIT 100`,[blockId,memberRoomId,scope])).rows);
  }));
  app.get('/me/financial-obligations',async req=>{
    const actor=(await auth.requireActor(req)).id;
    const result=await db.query(`WITH own_ledger AS MATERIALIZED (
      SELECT l.* FROM ledger_entries l WHERE $1 IN (l.debtor_id,l.creditor_id)
        AND NOT EXISTS(SELECT 1 FROM expense_access a WHERE a.expense_id=l.expense_id AND a.user_id=$1)
    ), own_debts AS (
      SELECT l.expense_id AS "expenseId",l.debtor_id AS "debtorId",l.creditor_id AS "creditorId",
        sum(l.amount_minor)::text AS "amountMinor",u.name AS "counterpartyName"
      FROM own_ledger l JOIN users u ON u.id=CASE WHEN l.debtor_id=$1 THEN l.creditor_id ELSE l.debtor_id END
      GROUP BY l.expense_id,l.debtor_id,l.creditor_id,u.id HAVING sum(l.amount_minor)>0
    ), own_settlements AS (
      SELECT s.id,s.expense_id AS "expenseId",s.debtor_id AS "debtorId",s.creditor_id AS "creditorId",
        s.amount_minor::text AS "amountMinor",s.status,u.name AS "counterpartyName",
        r.id AS "reversalId",r.requested_by AS "reversalRequestedBy"
      FROM settlements s JOIN users u ON u.id=CASE WHEN s.debtor_id=$1 THEN s.creditor_id ELSE s.debtor_id END
      LEFT JOIN settlement_reversal_requests r ON r.settlement_id=s.id AND r.status='pending'
      WHERE $1 IN (s.debtor_id,s.creditor_id) AND NOT EXISTS(SELECT 1 FROM expense_access a WHERE a.expense_id=s.expense_id AND a.user_id=$1)
      ORDER BY s.created_at DESC,s.id
    )
    SELECT coalesce((SELECT jsonb_agg(d) FROM own_debts d),'[]') AS debts,
      coalesce((SELECT jsonb_agg(s) FROM own_settlements s),'[]') AS settlements`,[actor]);
    return data(result.rows[0]);
  });
  app.post('/blocks/:blockId/expenses',async(req,reply)=>{
    const {operationId,...body}=parse(inputs.extend({operationId:uuid,roomId:roomField}),req.body);
    const result=await withBlock(db,auth,req,async ctx=>{
      requireRoomScope(body.roomId,ctx.memberRoomId);
      const scoped={...ctx,roomId:body.roomId??null};
      const id=await permanent(ctx,req,'expense:'+ctx.blockId,operationId,body,()=>create(scoped,body,null,null));
      return expense(ctx.tx,id);
    });
    return reply.code(201).send(data(result));
  });
  app.post('/shopping-items/:id/expense',async(req,reply)=>{
    const id=idParam(req);
    const {operationId,actualAmountMinor,...body}=parse(inputs.omit({title:true,amountMinor:true}).extend({operationId:uuid,actualAmountMinor:positiveMinor}),req.body);
    const result=await withBlock(db,auth,req,async ctx=>{
      const hash=digest(JSON.stringify({actualAmountMinor,...body}));
      const expenseId=await permanent(ctx,req,'shopping-expense:'+id,operationId,{actualAmountMinor,...body},async()=>{
        const {rows:[old]}=await ctx.tx.query('SELECT id,source_hash FROM expenses WHERE source_shopping_item_id=$1',[id]);
        if(old) {
          if(old.source_hash!==hash) throw conflict('Покупка уже связана с расходом');
          return old.id as string;
        }
        const {rows:[item]}=await ctx.tx.query(`SELECT title,bought_at FROM shopping_items
          WHERE id=$1 AND deleted_at IS NULL`,[id]);
        if(!item) throw missing();
        if(!item.bought_at) throw conflict('Сначала отметьте товар купленным');
        const created=await create(ctx,{...body,title:item.title,amountMinor:actualAmountMinor},id,hash);
        const {rows:[list]}=await ctx.tx.query('SELECT list_id FROM shopping_items WHERE id=$1',[id]);
        await signal(ctx.tx,{type:'shopping.changed',resourceId:list.list_id,blockId:ctx.blockId,actor:ctx.actor});
        return created;
      });
      return expense(ctx.tx,expenseId);
    },'shopping_items');
    return reply.code(201).send(data(result));
  });
  app.get('/expenses/:id',async req=>withBlock(db,auth,req,async({tx})=>{
    const row=await expense(tx,idParam(req));
    const shares=(await tx.query(`SELECT user_id AS "userId",share_minor::text AS "amountMinor" FROM expense_splits
      WHERE expense_id=$1 AND revision_no=$2 ORDER BY user_id`,[row.id,row.revision])).rows;
    const settlements=(await tx.query(`SELECT ${settlementFields} FROM settlements WHERE expense_id=$1 ORDER BY created_at DESC,id`,[row.id])).rows;
    const reversals=(await tx.query(`SELECT r.id,r.settlement_id AS "settlementId",r.requested_by AS "requestedBy",r.status,r.reason
      FROM settlement_reversal_requests r JOIN settlements s ON s.id=r.settlement_id WHERE s.expense_id=$1`,[row.id])).rows;
    return data({...row,shares,settlements,reversals});
  },'expenses'));
  app.get('/expenses/:id/history',async req=>withBlock(db,auth,req,async({tx})=>{
    const id=idParam(req);
    return data({
      revisions:(await tx.query(`SELECT revision_no AS revision,title,amount_minor::text AS "amountMinor",payer_id AS "payerId",reason,
        expense_date::text AS date,author_id AS "authorId",created_at AS "createdAt",
        (SELECT coalesce(jsonb_agg(jsonb_build_object('userId',s.user_id,'amountMinor',s.share_minor::text) ORDER BY s.user_id),'[]')
         FROM expense_splits s WHERE (s.expense_id,s.revision_no)=(r.expense_id,r.revision_no)) AS shares
        FROM expense_revisions r WHERE expense_id=$1 ORDER BY revision_no`,[id])).rows,
      audit:(await tx.query('SELECT action,reason,actor_id AS "actorId",created_at AS "createdAt" FROM financial_audit WHERE expense_id=$1 ORDER BY id',[id])).rows
    });
  },'expenses'));
  app.get('/blocks/:blockId/balances',async req=>withBlock(db,auth,req,async({tx,blockId,memberRoomId})=>{
    const {scope}=parse(z.strictObject({scope:scopeFilter}),req.query);
    const debts=(await tx.query(`SELECT l.expense_id AS "expenseId",l.debtor_id AS "debtorId",l.creditor_id AS "creditorId",
      sum(l.amount_minor)::text AS "amountMinor" FROM ledger_entries l JOIN expenses e ON e.id=l.expense_id
      WHERE e.block_id=$1 AND ${scopeSql('e.room_id','$2','$3')} GROUP BY l.expense_id,l.debtor_id,l.creditor_id HAVING sum(l.amount_minor)>0
      ORDER BY l.expense_id,l.debtor_id,l.creditor_id`,[blockId,memberRoomId,scope])).rows;
    const positions=new Map<string,bigint>();
    for(const d of debts) {
      positions.set(d.debtorId,(positions.get(d.debtorId)??0n)-BigInt(d.amountMinor));
      positions.set(d.creditorId,(positions.get(d.creditorId)??0n)+BigInt(d.amountMinor));
    }
    return data({debts,balances:[...positions].map(([userId,value])=>({userId,amountMinor:String(value)}))});
  }));
  for(const action of ['revisions','void'] as const) app.post('/expenses/:id/'+action,async req=>withBlock(db,auth,req,async ctx=>{
    const id=idParam(req);
    const current=await expense(ctx.tx,id);
    const schema=z.strictObject({version,reason});
    const update=action==='revisions'?parse(inputs.extend(schema.shape),req.body):null;
    const control=update??parse(schema,req.body);
    if(![current.createdBy,current.payerId].includes(ctx.actor)) throw forbidden();
    checkVersion(current.version,control.version);
    if(current.status!=='active') throw conflict('Расход уже сторнирован');
    if((await ctx.tx.query("SELECT 1 FROM settlements WHERE expense_id=$1 AND status='confirmed' LIMIT 1",[id])).rowCount) {
      throw conflict('Сначала отмените подтверждённые расчёты');
    }
    await ctx.tx.query(`INSERT INTO ledger_entries(expense_id,revision_no,debtor_id,creditor_id,amount_minor,kind,actor_id)
      SELECT expense_id,revision_no,debtor_id,creditor_id,-amount_minor,'revision.reversal',$3
      FROM ledger_entries WHERE expense_id=$1 AND revision_no=$2 AND kind='obligation'`,[id,current.revision,ctx.actor]);
    await ctx.tx.query("UPDATE settlements SET status='rejected',reason=$2,decided_by=$3 WHERE expense_id=$1 AND status='pending'",[id,control.reason,ctx.actor]);
    if(update) await newRevision(ctx,id,current.revision+1,update,control.reason);
    await ctx.tx.query('UPDATE expenses SET current_revision=$2,status=$3,version=version+1 WHERE id=$1',
      [id,current.revision+(update?1:0),update?'active':'voided']);
    await audit(ctx,id,update?'expense.revise':'expense.void',control.reason);
    return data(await expense(ctx.tx,id));
  },'expenses'));
  app.post('/expenses/:id/settlements',async(req,reply)=>{
    const id=idParam(req);
    const {operationId,...body}=parse(z.strictObject({operationId:uuid,debtorId:uuid,creditorId:uuid,amountMinor:positiveMinor}),req.body);
    const row=await withBlock(db,auth,req,async ctx=>{
      if(ctx.actor!==body.debtorId) throw forbidden();
      const sid=await permanent(ctx,req,'settlement:'+id,operationId,body,async()=>{
        const current=await expense(ctx.tx,id);
        if(current.status!=='active'||await currentDebt(ctx.tx,id,body.debtorId,body.creditorId)<BigInt(body.amountMinor)) throw conflict('Сумма превышает остаток долга');
        const {rows:[result]}=await ctx.tx.query(`INSERT INTO settlements(expense_id,block_id,debtor_id,creditor_id,amount_minor,requested_by)
          VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,[id,ctx.blockId,body.debtorId,body.creditorId,body.amountMinor,ctx.actor]);
        await audit(ctx,id,'settlement.request');
        return result.id;
      });
      return settlement(ctx.tx,sid);
    },'expenses','expenses');
    return reply.code(201).send(data(row));
  });
  for(const action of ['confirm','reject'] as const) app.post('/settlements/:id/'+action,async req=>withBlock(db,auth,req,async ctx=>{
    const item=await settlement(ctx.tx,idParam(req));
    const body=parse(z.strictObject({reason:reason.optional()}),req.body??{});
    if(ctx.actor!==item.creditorId) throw forbidden();
    const next=action==='confirm'?'confirmed':'rejected';
    if(item.status===next) return data(item);
    if(item.status!=='pending') throw conflict('Запрос уже рассмотрен');
    if(action==='confirm') {
      const current=await expense(ctx.tx,item.expenseId);
      if(current.status!=='active'||await currentDebt(ctx.tx,item.expenseId,item.debtorId,item.creditorId)<BigInt(item.amountMinor)) throw conflict('Сумма превышает остаток долга');
      await ledger(ctx,item.expenseId,current.revision,item.debtorId,item.creditorId,String(-BigInt(item.amountMinor)),'settlement');
    }
    await ctx.tx.query('UPDATE settlements SET status=$2,decided_by=$3,reason=$4 WHERE id=$1',[item.id,next,ctx.actor,body.reason??null]);
    await audit(ctx,item.expenseId,'settlement.'+next,body.reason);
    return data(await settlement(ctx.tx,item.id));
  },'settlements','settlements'));
  app.post('/settlements/:id/reversal-requests',async(req,reply)=>{
    const {operationId,...body}=parse(z.strictObject({operationId:uuid,reason}),req.body);
    const result=await withBlock(db,auth,req,async ctx=>{
      const item=await settlement(ctx.tx,idParam(req));
      if(![item.debtorId,item.creditorId].includes(ctx.actor)) throw forbidden();
      const id=await permanent(ctx,req,'settlement-reversal:'+item.id,operationId,body,async()=>{
        if(item.status!=='confirmed') throw conflict();
        const {rows:[row]}=await ctx.tx.query(`INSERT INTO settlement_reversal_requests(settlement_id,block_id,requested_by,reason)
          VALUES($1,$2,$3,$4) ON CONFLICT(settlement_id) WHERE status='pending' DO NOTHING RETURNING id`,[item.id,ctx.blockId,ctx.actor,body.reason]);
        if(!row) throw conflict('Уже есть запрос на отмену');
        await audit(ctx,item.expenseId,'settlement.reversal-request',body.reason);
        return row.id;
      });
      return {id};
    },'settlements','settlements');
    return reply.code(201).send(data(result));
  });
  for(const action of ['confirm','reject'] as const) app.post('/settlement-reversals/:id/'+action,async req=>withBlock(db,auth,req,async ctx=>{
    const id=idParam(req);
    const {rows:[row]}=await ctx.tx.query('SELECT * FROM settlement_reversal_requests WHERE id=$1',[id]);
    const item=await settlement(ctx.tx,row.settlement_id);
    if(ctx.actor===row.requested_by||![item.debtorId,item.creditorId].includes(ctx.actor)) throw forbidden();
    const status=action==='confirm'?'confirmed':'rejected';
    if(row.status===status) return data({id,status});
    if(row.status!=='pending'||item.status!=='confirmed') throw conflict();
    if(action==='confirm') {
      const current=await expense(ctx.tx,item.expenseId);
      await ledger(ctx,item.expenseId,current.revision,item.debtorId,item.creditorId,item.amountMinor,'settlement.reversal');
      await ctx.tx.query("UPDATE settlements SET status='reversed' WHERE id=$1",[item.id]);
    }
    await ctx.tx.query('UPDATE settlement_reversal_requests SET status=$2,decided_by=$3 WHERE id=$1',[id,status,ctx.actor]);
    await audit(ctx,item.expenseId,'settlement.reversal-'+status,row.reason);
    return data({id,status});
  },'settlement_reversal_requests','settlement_reversal_requests'));
}
