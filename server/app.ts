import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import Fastify, { LogController } from 'fastify';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import staticFiles from '@fastify/static';
import { data, HttpError, type Config } from './core.ts';
import { migrations, pool } from './db/index.ts';
import { authRoutes, identity } from './modules/auth.ts';
import { groupRoutes } from './modules/groups.ts';
import { universityRoutes } from './modules/universities.ts';
import { taskRoutes } from './modules/tasks.ts';
import { shoppingRoutes } from './modules/shopping.ts';
import { expenseRoutes } from './modules/expenses.ts';
import { chatRoutes } from './modules/chats.ts';
import { eventRoutes } from './modules/events.ts';
import { notificationRoutes } from './modules/notifications.ts';
import { realtime } from './realtime.ts';

const demo=['index','login','register','profile','people','block','tasks','shopping','expenses','chats','events','notifications'];
const screens:Record<string,string>={
  '/login':'login','/register':'register','/verify-email':'login','/forgot-password':'login','/reset-password':'login',
  '/app':'block','/app/block':'block','/app/block/setup':'block','/app/tasks':'tasks','/app/tasks/calendar':'tasks',
  '/app/profile':'profile','/app/settings':'profile','/app/people':'people',
  '/app/shopping':'shopping','/app/expenses':'expenses','/app/chats':'chats','/app/events':'events','/app/notifications':'notifications'
};
const root=new URL('../',import.meta.url);
const read=(file:string)=>readFile(new URL(file,root),'utf8');

export async function buildApp(config:Config,{logs=true,sockets=true}={}) {
  const app=Fastify({ logger:logs,logController:new LogController({disableRequestLogging:true}),bodyLimit:64*1024 });
  const db=pool(config.databaseUrl);
  db.on('error',()=>app.log.error('Idle database connection failed'));
  app.addHook('onClose',async()=>{await db.end();});
  await app.register(cookie);
  await app.register(multipart,{limits:{fileSize:5*1024*1024,files:1,parts:2}});
  await app.register(rateLimit,{global:false});
  const auth=identity(db,config);
  app.addHook('onRequest',async(_req,reply)=>{
    reply.header('X-Content-Type-Options','nosniff').header('Referrer-Policy','no-referrer').header('X-Frame-Options','DENY');
  });
  app.setErrorHandler((error,req,reply)=>{
    const err=error as Error & { statusCode?: number };
    const status=error instanceof HttpError?error.status:err.statusCode && err.statusCode<500?err.statusCode:500;
    if (status>=500) app.log.error({requestId:req.id,status},'Request failed');
    if (error instanceof HttpError && error.retryAfter) reply.header('Retry-After',error.retryAfter);
    reply.code(status).send({error:{code:error instanceof HttpError?error.code:status===429?'RATE_LIMIT':status===413?'PAYLOAD_TOO_LARGE':status<500?'INVALID_REQUEST':'INTERNAL_ERROR',
      message:error instanceof HttpError?error.message:status===413?'Файл или запрос слишком большой':status===429?'Слишком много запросов':status<500?'Проверьте запрос':'Не удалось выполнить действие',
      fields:error instanceof HttpError?error.fields:undefined,requestId:req.id}});
  });
  await app.register(async api=>{
    api.addHook('onRequest',async(req,reply)=>{
      reply.header('Cache-Control','no-store');
      if (['POST','PATCH','DELETE','PUT'].includes(req.method)) auth.csrf(req);
    });
    api.get('/health/live',async()=>data({status:'live'}));
    api.get('/health/ready',async(_req,reply)=>{
      try {
        const expected=await migrations();
        const {rows}=await db.query('SELECT name FROM schema_migrations');
        if (expected.every(name=>rows.some(row=>row.name===name))) return data({status:'ready'});
      } catch { /* Readiness intentionally omits connection details. */ }
      return reply.code(503).send(data({status:'unavailable'}));
    });
    await authRoutes(api,db,config,auth);
    universityRoutes(api,db);
    await groupRoutes(api,db,auth);
    await taskRoutes(api,db,auth);
    await shoppingRoutes(api,db,auth);
    await expenseRoutes(api,db,auth);
    await chatRoutes(api,db,auth);
    await eventRoutes(api,db,auth);
    await notificationRoutes(api,db,auth);
  },{prefix:'/api/v1'});
  await app.register(staticFiles,{root:fileURLToPath(new URL('assets/',root)),prefix:'/assets/',decorateReply:false,index:false});
  await app.register(staticFiles,{root:fileURLToPath(new URL('client/',root)),prefix:'/client/',decorateReply:false,index:false});
  for (const name of ['styles.css','prototype.css','prototype.js']) {
    app.get('/'+name,async(_req,reply)=>reply.type(name.endsWith('.css')?'text/css':'text/javascript').send(await read(name)));
  }
  if (!config.production) {
    app.get('/app.js',async(_req,reply)=>reply.type('text/javascript').send(await read('app.js')));
    for (const screen of demo) app.get('/'+screen+'.html',async(_req,reply)=>reply.type('text/html').send(await read(screen+'.html')));
  }
  app.get('/vendor/temporal.js',async(_req,reply)=>reply.type('text/javascript').send(
    await read('node_modules/@js-temporal/polyfill/dist/index.umd.js')));
  app.get('/',async(_req,reply)=>reply.type('text/html').send(await read('landing.html')));
  for (const [path,screen] of Object.entries(screens)) {
    app.get(path,async(req,reply)=>{
      if (path.startsWith('/app')) {
        const actor=await auth.lookup(req);
        if (!actor) return reply.redirect('/login');
        if (!actor.email_verified_at) return reply.redirect('/verify-email');
      }
      const html=(await read(screen+'.html'))
        .replace('<head>','<head><base href="/">')
        .replace('<body ','<body data-live="true" ')
        .replace(' — интерактивный прототип Dormly</title>','</title>')
        .replace(/<meta name="description" content="[^"]*">/,
          '<meta name="description" content="Dormly — платформа для совместной жизни в общежитии">')
        .replace(/<noscript>[\s\S]*?<\/noscript>/,
          '<noscript><main class="page-width"><p>Для работы Dormly включите JavaScript.</p><a href="/">На главную</a></main></noscript>');
      const page=(path.startsWith('/app/tasks')||path==='/app/events')
        ? html.replace('</head>','<script src="/vendor/temporal.js" defer></script></head>').replace(
          '<script src="prototype.js" defer></script>','').replace('</head>','<script src="/prototype.js" defer></script></head>')
        : html;
      return reply.header('Cache-Control','no-store').type('text/html').send(page);
    });
  }
  if (sockets) realtime(app,db,config,auth);
  return app;
}
