import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { Server } from 'socket.io';
import { matches, uuid, type Config } from './core.ts';
import type { Identity } from './modules/auth.ts';
import { membership } from './modules/groups.ts';

export function realtime(app:FastifyInstance,db:pg.Pool,config:Config,auth:Identity) {
  const io = new Server(app.server,{
    maxHttpBufferSize:4096,
    allowRequest:(req,done)=>done(null,req.headers.origin===config.origin)
  });
  const cookies=(raw?:string)=>app.parseCookie(raw??'');
  io.use(async(socket,next)=>{
    try {
      const jar=cookies(socket.request.headers.cookie);
      if (!matches(jar[auth.csrfCookie],socket.handshake.auth.csrf) || !(await auth.lookupCookies(jar))?.email_verified_at) {
        return next(new Error('UNAUTHENTICATED'));
      }
      next();
    } catch { next(new Error('UNAVAILABLE')); }
  });
  io.on('connection',socket=>{
    socket.on('scope:subscribe',async(value,ack)=>{
      if (typeof ack!=='function') return;
      try {
        const blockId=uuid.parse(value);
        const actor=await auth.lookupCookies(cookies(socket.request.headers.cookie));
        if (!actor?.email_verified_at) throw new Error();
        await membership(db,blockId,actor.id);
        await socket.join('block:'+blockId);
        ack({ok:true});
      } catch { ack({ok:false}); }
    });
  });
  let busy=false;
  const interval=setInterval(async()=>{
    if (busy) return;
    busy=true;
    try {
      const result=await db.query(`SELECT id AS "eventId",type,block_id AS scope,resource_id AS "resourceId",version,occurred_at AS "occurredAt",recipient_id AS "recipientId",details
        FROM outbox_events WHERE published_at IS NULL ORDER BY occurred_at,id LIMIT 200`);
      const active=new Map<string,Set<string>>();
      const listeners=new Map<string,string>();
      for (const socket of io.sockets.sockets.values()) {
        const actor=await auth.lookupCookies(cookies(socket.request.headers.cookie));
        if (!actor?.email_verified_at) { socket.disconnect(true); continue; }
        listeners.set(socket.id,actor.id);
        for (const room of socket.rooms) {
          if (!room.startsWith('block:')) continue;
          try {
            await membership(db,room.slice(6),actor.id);
            if (!active.has(room)) active.set(room,new Set());
            active.get(room)!.add(socket.id);
          } catch {
            await socket.leave(room);
            socket.emit('scope:revoked');
          }
        }
      }
      for (const event of result.rows) {
        const {recipientId,details,...envelope}=event;
        if (event.type.startsWith('task.')) {
          for (const socketId of active.get('block:'+event.scope)??[]) {
            const socket=io.sockets.sockets.get(socketId);
            if (!socket) continue;
            const actor=await auth.lookupCookies(cookies(socket.request.headers.cookie));
            if (!actor?.email_verified_at) continue;
            const access=event.type==='task.series.changed'?`SELECT 1 FROM task_series s JOIN residential_scope_access a
              ON a.block_id=s.block_id AND a.room_id IS NOT DISTINCT FROM s.room_id WHERE s.id=$1 AND a.user_id=$2`:
              'SELECT 1 FROM task_access WHERE task_id=$1 AND user_id=$2';
            if (!(await db.query(access,[event.resourceId,actor.id])).rowCount) continue;
            socket.emit('task:event',envelope);
          }
          continue;
        }
        for (const [socketId,userId] of listeners) {
          const socket=io.sockets.sockets.get(socketId);
          if (!socket || recipientId && recipientId!==userId) continue;
          const actor=await auth.lookupCookies(cookies(socket.request.headers.cookie));
          if (!actor?.email_verified_at) continue;
          if (event.type.startsWith('message.')) {
            if (!(await db.query(`SELECT 1 FROM chat_access a JOIN messages m ON m.chat_id=a.chat_id
              WHERE a.chat_id=$1 AND a.user_id=$2 AND m.id=$3 AND m.created_at>=a.since`,
              [event.resourceId,userId,details.messageId])).rowCount) continue;
          } else if (event.type.startsWith('event.')) {
            if (!(await db.query('SELECT 1 FROM event_access WHERE event_id=$1 AND user_id=$2',[event.resourceId,userId])).rowCount) continue;
          } else if (event.type==='shopping.changed'||event.type==='expense.changed') {
            const access=event.type==='shopping.changed'?'SELECT 1 FROM shopping_access WHERE list_id=$1 AND user_id=$2':
              'SELECT 1 FROM expense_access WHERE expense_id=$1 AND user_id=$2';
            if (!(await db.query(access,[event.resourceId,userId])).rowCount) continue;
          } else if (!recipientId) {
            if (!event.scope) continue;
            try { await membership(db,event.scope,userId); } catch { continue; }
          }
          socket.emit('platform:event',envelope);
        }
      }
      if (result.rows.length) await db.query('UPDATE outbox_events SET published_at=now() WHERE id=ANY($1::uuid[])',[result.rows.map(row=>row.eventId)]);
    } catch { app.log.warn('Realtime poll failed'); }
    finally { busy=false; }
  },750);
  interval.unref();
  app.addHook('preClose',async()=>{ clearInterval(interval); io.disconnectSockets(); });
  app.addHook('onClose',async()=>{ await io.close(); });
}
