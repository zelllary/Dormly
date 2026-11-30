import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import {z} from 'zod';
import {data,missing,parse} from '../core.ts';
import {transaction,type Database} from '../db/index.ts';
import type {Identity} from './auth.ts';
import {signal} from './shared.ts';

const kinds=['task.assigned','task.reminder','invitation.received','shopping.changed','expense.changed','message.received','event.changed','event.reminder'] as const;
const kind=z.enum(kinds);
type Kind=z.infer<typeof kind>;
type Scope='task'|'invitation'|'shopping'|'expense'|'chat'|'event';
const cursor=z.string().regex(/^\d{1,19}$/).refine(value=>/^\d+$/.test(value)&&BigInt(value)<=9223372036854775807n);
const retained="created_at>now()-interval '720 hours'";
const display:Record<Kind,{label:string;path:string}>={
  'task.assigned':{label:'Вам назначили задачу',path:'/app/tasks'},
  'task.reminder':{label:'Приближается срок задачи',path:'/app/tasks'},
  'invitation.received':{label:'Приглашение в жилую группу',path:'/app/block'},
  'shopping.changed':{label:'Изменились общие покупки',path:'/app/shopping'},
  'expense.changed':{label:'Обновление общих расходов',path:'/app/expenses'},
  'message.received':{label:'Новое сообщение',path:'/app/chats'},
  'event.changed':{label:'Обновление мероприятия',path:'/app/events'},
  'event.reminder':{label:'Мероприятие скоро начнётся',path:'/app/events'}
};

async function deliver(tx:Database,ids:string[],key:string,category:Kind,scope:Scope,resourceId:string,exclude:string|null=null,subjectId:string|null=null) {
  const result=await tx.query<{user_id:string}>(`WITH accepted AS (
    INSERT INTO notification_deliveries(user_id,event_key,kind)
    SELECT DISTINCT u.id,$2,$3 FROM users u LEFT JOIN notification_preferences p ON p.user_id=u.id AND p.kind=$3
    WHERE u.id=ANY($1::uuid[]) AND u.id IS DISTINCT FROM $6::uuid AND u.email_verified_at IS NOT NULL AND coalesce(p.enabled,true)
    ON CONFLICT DO NOTHING RETURNING user_id
  ) INSERT INTO notifications(user_id,kind,resource_type,resource_id,subject_id)
    SELECT user_id,$3,$4,$5,$7 FROM accepted RETURNING user_id`,[ids,key,category,scope,resourceId,exclude,subjectId]);
  for(const {user_id} of result.rows) await signal(tx,{type:'notification.changed',recipient:user_id,resourceId:user_id});
}
type Pending={id:string;type:string;resource_id:string;actor_id:string|null;recipient_id:string|null;block_id:string|null;details:{messageId?:string;newAssignees?:string[]}};
export async function processNotifications(db:pg.Pool) {
  await transaction(db,async tx=>{
    await tx.query('SELECT pg_advisory_xact_lock(725924)');
    const records=await tx.query<Pending>(`SELECT id,type,resource_id,actor_id,recipient_id,block_id,details FROM outbox_events
      WHERE notified_at IS NULL ORDER BY occurred_at,id LIMIT 100 FOR UPDATE SKIP LOCKED`);
    for(const row of records.rows) {
      if(row.type==='task.changed' && row.details.newAssignees?.length) {
        const target=await tx.query(`SELECT a.user_id FROM tasks t JOIN task_assignees ass ON ass.task_id=t.id
          JOIN task_access a ON a.membership_id=ass.membership_id AND a.task_id=t.id
          WHERE t.id=$1 AND t.status='active' AND t.deleted_at IS NULL AND a.user_id=ANY($2::uuid[])`,[row.resource_id,row.details.newAssignees]);
        await deliver(tx,target.rows.map(item=>item.user_id),row.id,'task.assigned','task',row.resource_id,row.actor_id);
      }
      if(row.type==='invite.created'&&row.recipient_id) await deliver(tx,[row.recipient_id],row.id,'invitation.received','invitation',row.resource_id,row.actor_id);
      if(row.type==='shopping.changed'||row.type==='expense.changed') {
        const target=await tx.query(row.type==='shopping.changed'?
          'SELECT user_id FROM shopping_access WHERE list_id=$1':'SELECT user_id FROM expense_access WHERE expense_id=$1',[row.resource_id]);
        await deliver(tx,target.rows.map(item=>item.user_id),row.id,row.type,row.type==='shopping.changed'?'shopping':'expense',row.resource_id,row.actor_id);
      }
      if(row.type==='message.created'&&row.details.messageId) {
        const target=await tx.query(`SELECT a.user_id FROM chat_access a JOIN messages m ON m.chat_id=a.chat_id
          WHERE m.id=$1 AND m.created_at>=a.since AND m.deleted_at IS NULL`,[row.details.messageId]);
        await deliver(tx,target.rows.map(item=>item.user_id),row.id,'message.received','chat',row.resource_id,row.actor_id,row.details.messageId);
      }
      if(['event.created','event.changed','event.cancelled','event.joined','event.left'].includes(row.type)) {
        const target=await tx.query(`SELECT a.user_id FROM event_access a JOIN events e ON e.id=a.event_id WHERE e.id=$1 AND
          (($2='event.created' AND e.visibility<>'platform') OR a.user_id=e.organizer_id OR EXISTS(
           SELECT 1 FROM event_participants p WHERE p.event_id=e.id AND p.user_id=a.user_id AND p.status='joined' AND $2 NOT IN ('event.joined','event.left')))`,
          [row.resource_id,row.type]);
        await deliver(tx,target.rows.map(item=>item.user_id),row.id,'event.changed','event',row.resource_id,row.actor_id);
      }
    }
    if (records.rowCount) await tx.query('UPDATE outbox_events SET notified_at=now() WHERE id=ANY($1::uuid[])',[records.rows.map(row=>row.id)]);
  });
}

export async function reminders(db:pg.Pool) {
  await transaction(db,async tx=>{
    await tx.query('SELECT pg_advisory_xact_lock(725924)');
    const tasks=await tx.query<{id:string;schedule:string;users:string[]}>(`SELECT t.id,extract(epoch FROM t.due_at)::text AS schedule,array_agg(a.user_id) AS users
      FROM tasks t JOIN task_assignees ass ON ass.task_id=t.id JOIN task_access a ON a.membership_id=ass.membership_id AND a.task_id=t.id
      WHERE t.status='active' AND t.deleted_at IS NULL AND t.due_at>now() AND t.due_at<=now()+interval '24 hours'
      GROUP BY t.id ORDER BY t.due_at,t.id`);
    for(const row of tasks.rows) await deliver(tx,row.users,'task:'+row.id+':'+row.schedule,'task.reminder','task',row.id);
    const events=await tx.query<{id:string;schedule:string;users:string[]}>(`SELECT e.id,extract(epoch FROM e.starts_at)::text AS schedule,array_agg(a.user_id) AS users
      FROM events e JOIN event_access a ON a.event_id=e.id
      WHERE e.cancelled_at IS NULL AND e.starts_at>now() AND e.starts_at<=now()+interval '1 hour'
      AND (a.user_id=e.organizer_id OR EXISTS(SELECT 1 FROM event_participants p WHERE p.event_id=e.id AND p.user_id=a.user_id AND p.status='joined'))
      GROUP BY e.id ORDER BY e.starts_at,e.id`);
    for(const row of events.rows) await deliver(tx,row.users,'event:'+row.id+':'+row.schedule,'event.reminder','event',row.id);
    await tx.query("DELETE FROM notifications WHERE created_at<=now()-interval '720 hours'");
  });
}

export async function notificationRoutes(app:FastifyInstance,db:pg.Pool,auth:Identity) {
  app.get('/me/notifications',async req=>{
    const user=(await auth.requireActor(req)).id;
    const args=parse(z.strictObject({cursor:cursor.optional(),unread:z.enum(['true','false']).optional()}),req.query);
    const result=await db.query(`WITH owned AS MATERIALIZED (SELECT * FROM notification_access WHERE user_id=$1 AND ${retained})
      SELECT (SELECT count(*)::int FROM owned WHERE read_at IS NULL) AS unread,
        coalesce((SELECT max(id) FROM owned),0)::text AS "throughCursor",
        coalesce((SELECT jsonb_agg(rows ORDER BY rows.id::bigint DESC) FROM
          (SELECT id::text,kind,resource_id AS "resourceId",created_at AS "createdAt",read_at AS "readAt"
            FROM owned WHERE ($2::bigint IS NULL OR id<$2) AND (NOT $3::boolean OR read_at IS NULL)
            ORDER BY id DESC LIMIT 31) rows),'[]'::jsonb) AS items`,[user,args.cursor??null,args.unread==='true']);
    const {items,unread,throughCursor}=result.rows[0];
    const notices=items.slice(0,30).map((row:{kind:Kind})=>({...row,...display[row.kind]}));
    return data({items:notices,unread,throughCursor,nextCursor:items.length>30?items[29].id:null});
  });
  app.patch('/me/notifications/:id',async req=>{
    const user=(await auth.requireActor(req)).id;
    const id=parse(cursor,(req.params as {id:string}).id);
    const {read}=parse(z.strictObject({read:z.boolean()}),req.body);
    const result=await transaction(db,async tx=>{
      const row=await tx.query(`UPDATE notifications n SET read_at=CASE WHEN $3 THEN coalesce(read_at,now()) END
        WHERE n.id=$1 AND n.user_id=$2 AND EXISTS(SELECT 1 FROM notification_access a WHERE a.id=n.id AND ${retained})
        RETURNING id::text,read_at AS "readAt"`,[id,user,read]);
      if(!row.rowCount) throw missing();
      await signal(tx,{type:'notification.changed',recipient:user,resourceId:user});
      return row.rows[0];
    });
    return data(result);
  });
  app.post('/me/notifications/read-all',async req=>{
    const user=(await auth.requireActor(req)).id;
    const {throughCursor}=parse(z.strictObject({throughCursor:cursor}),req.body);
    await transaction(db,async tx=>{
      await tx.query(`UPDATE notifications n SET read_at=now() WHERE n.user_id=$1 AND n.id<=$2 AND n.read_at IS NULL
        AND EXISTS(SELECT 1 FROM notification_access a WHERE a.id=n.id AND ${retained})`,[user,throughCursor]);
      await signal(tx,{type:'notification.changed',recipient:user,resourceId:user});
    });
    return data(null);
  });
  app.get('/me/notification-preferences',async req=>{
    const user=(await auth.requireActor(req)).id;
    const values=await db.query('SELECT kind,enabled FROM notification_preferences WHERE user_id=$1',[user]);
    return data(Object.fromEntries(kinds.map(name=>[name,values.rows.find(row=>row.kind===name)?.enabled??true])));
  });
  app.patch('/me/notification-preferences',async req=>{
    const user=(await auth.requireActor(req)).id;
    const values=parse(z.partialRecord(kind,z.boolean()),req.body);
    await transaction(db,async tx=>{
      for(const [key,value] of Object.entries(values)) await tx.query(`INSERT INTO notification_preferences(user_id,kind,enabled)
        VALUES($1,$2,$3) ON CONFLICT(user_id,kind) DO UPDATE SET enabled=excluded.enabled`,[user,key,value]);
    });
    return data(values);
  });
}
