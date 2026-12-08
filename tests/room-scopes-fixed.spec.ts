// Regression after BUG-003/004 fixes on 1336b5c. Uses only an isolated test DB.
import {test,expect,type Browser,type Page,type TestInfo} from '@playwright/test';
import {randomBytes,randomUUID} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {hash} from 'argon2';
import {buildApp} from '../server/app.ts';
import {config} from '../server/core.ts';
import {mailWorker} from '../server/mail.ts';
import {processNotifications} from '../server/modules/notifications.ts';
import {generateDuties} from '../server/modules/tasks.ts';
import {testDatabase} from './database.ts';
import {mailLink,password} from './helpers.ts';

const origin='http://127.0.0.1:3218';
const universityId='10000000-0000-4000-8000-000000000001';
test.use({actionTimeout:15_000});
async function loadedPage(page:Page,path:string) {
  await page.goto(path);
  await expect(page.locator('#prototype-main h1')).toBeVisible();
  if(path==='/app') await expect(page.locator('.home-skeleton')).toHaveCount(0);
}
async function fixture(browser:Browser) {
  const storage=await testDatabase();
  const settings=config({...process.env,DATABASE_URL:storage.url,APP_ORIGIN:origin,PORT:'3218',MAIL_JOB_KEY:randomBytes(32).toString('hex')});
  const app=await buildApp(settings,{logs:false});
  await app.listen({host:'127.0.0.1',port:3218});
  const contexts:Awaited<ReturnType<Browser['newContext']>>[]=[];
  const deliver=mailWorker(storage.db,settings);
  let pending:Promise<void>|undefined;
  const mailErrors:string[]=[];
  const timer=setInterval(()=>{
    pending??=(async()=>{await deliver();await processNotifications(storage.db);})()
      .catch(error=>{mailErrors.push(error.name);}).finally(()=>{pending=undefined;});
  },150);
  const requests:{path:string;method:string;status:number}[]=[];
  async function api(page:Page,path:string,method='GET',body?:unknown) {
    const headers:Record<string,string>={origin};
    if(method!=='GET') {
      headers['x-csrf-token']=(await (await page.request.get(origin+'/api/v1/auth/csrf')).json()).data.token;
      headers['idempotency-key']=randomUUID();
    }
    const response=await page.request.fetch(origin+'/api/v1'+path,{method,headers,data:body});
    const result={status:response.status(),body:response.status()===204?null:await response.json()};
    requests.push({path,method,status:result.status});
    return result;
  }
  async function ok(page:Page,path:string,method='GET',body?:unknown,status=200) {
    const result=await api(page,path,method,body);
    expect(result.status,path+' '+JSON.stringify(result.body)).toBe(status);
    return result.body?.data;
  }
  async function account(name:string,ui=false) {
    const context=await browser.newContext({baseURL:origin});contexts.push(context);
    const page=await context.newPage();
    const username=name+randomBytes(4).toString('hex'),email=username+'@example.test';
    if(ui) {
      await page.goto('/register');
      await page.getByLabel('Имя',{exact:true}).fill(name);
      await page.getByLabel('Username').fill(username);
      await page.getByLabel('Email',{exact:true}).fill(email);
      await page.getByLabel('Пароль',{exact:true}).fill(password);
      await page.getByRole('button',{name:'Зарегистрироваться',exact:true}).click();
      await expect(page).toHaveURL(origin+'/verify-email');
      // Registration already leaves this tab on /verify-email. The mail URL
      // changes its hash; wait for navigation commitment and the actual form,
      // rather than a new window.load event on this same-document navigation.
      await page.goto(await mailLink(email,'verify-email'),{waitUntil:'commit',timeout:15_000});
      await page.getByRole('button',{name:'Подтвердить почту'}).click();
      await expect(page).toHaveURL(origin+'/login?verified=1');
      await login(page,email);
    } else {
      const {rows:[user]}=await storage.db.query(`INSERT INTO users(name,username,username_key,email,email_key,password_hash,email_verified_at)
        VALUES($1,$2,$2,$3,$3,$4,now()) RETURNING id`,[name,username,email,await hash(password)]);
      await storage.db.query('INSERT INTO user_profiles(user_id) VALUES($1)',[user.id]);
      await ok(page,'/auth/login','POST',{email,password});
    }
    const session=await ok(page,'/auth/session');
    return {page,id:session.id as string,email,username,name};
  }
  async function login(page:Page,email:string) {
    await page.goto('/login');
    await page.getByLabel('Email',{exact:true}).fill(email);
    await page.getByLabel('Пароль',{exact:true}).fill(password);
    await page.locator('form').getByRole('button',{name:'Войти',exact:true}).click();
    await expect(page).toHaveURL(origin+'/app');
  }
  async function evidence(info:TestInfo,name:string,value:unknown) {
    await writeFile(info.outputPath(name+'.json'),JSON.stringify({sourceCommit:process.env.QA_SOURCE_COMMIT,...value as object,requests,mailErrors},null,2));
  }
  return {db:storage.db,account,api,ok,login,evidence,async close(){
    clearInterval(timer);await pending;await Promise.all(contexts.map(context=>context.close()));await app.close();await storage.close();
  }};
}

test('FINAL-01 full UI journey, validation, responsive pages and repeat login',async({browser},info)=>{
  test.setTimeout(240_000);
  const f=await fixture(browser);
  try {
    const owner=await f.account('qaowner',true),neighbor=await f.account('qaneighbor',true);
    const workarounds:string[]=[];
    console.log('FINAL-01: two users registered and verified through UI');
    const a=owner.page,b=neighbor.page,dialog=a.getByRole('dialog');
    const errors:string[]=[];a.on('pageerror',error=>errors.push(error.message));
    await a.goto('/app/block');
    await a.getByRole('button',{name:/^Выбрать вуз/}).click();
    await a.getByRole('searchbox',{name:'Поиск вуза по названию'}).fill('учебный');
    await a.getByRole('button',{name:'Учебный университет · Москва'}).click();
    const label=a.getByLabel('Название или номер блока');
    await a.getByRole('button',{name:'Создать блок',exact:true}).click();
    expect(await label.evaluate((node:HTMLInputElement)=>node.validity.valueMissing)).toBe(true);
    await label.fill('Финальный QA');
    await a.getByRole('button',{name:'Создать блок',exact:true}).click();
    await expect(a.getByRole('heading',{name:'Блок Финальный QA',exact:true})).toBeVisible();
    const group=await f.ok(a,'/me/block');
    await a.goto('/app/people');
    await a.getByLabel('Имя или username').fill(neighbor.username);
    await a.getByRole('button',{name:'Найти',exact:true}).click();
    const profile=a.getByRole('article').filter({has:a.getByRole('heading',{name:neighbor.name,exact:true})});
    await profile.getByRole('button',{name:'Действия с профилем'}).click();
    await profile.getByRole('button',{name:'Пригласить в блок',exact:true}).click();
    await expect(a.locator('#prototype-toast')).toHaveText('Приглашение отправлено');
    await b.goto('/app/block');
    await b.getByRole('button',{name:'Принять',exact:true}).click();
    await expect(b.getByRole('heading',{name:'Блок Финальный QA',exact:true})).toBeVisible();
    console.log('FINAL-01: housing created and invitation accepted');
    await a.goto('/app/tasks');
    await a.getByRole('button',{name:'Новая задача',exact:true}).click();
    await dialog.getByRole('button',{name:'Сохранить',exact:true}).click();
    expect(await dialog.getByLabel('Название',{exact:true}).evaluate((node:HTMLInputElement)=>node.validity.valueMissing)).toBe(true);
    await dialog.getByLabel('Название',{exact:true}).fill('Убрать общую кухню QA');
    await dialog.getByRole('checkbox',{name:new RegExp(neighbor.username)}).check();
    await dialog.getByRole('button',{name:'Сохранить',exact:true}).click();
    await expect(a.getByRole('heading',{name:'Убрать общую кухню QA',exact:true})).toBeVisible();
    await a.goto('/app/shopping');
    await a.getByRole('button',{name:'Новый список',exact:true}).click();
    await dialog.getByLabel('Название',{exact:true}).fill('Общие покупки QA');
    await dialog.getByRole('button',{name:'Сохранить',exact:true}).click();
    await a.getByRole('button',{name:'Добавить товар',exact:true}).click();
    await dialog.getByLabel('Название товара').fill('Чай финального QA');
    const amount=dialog.getByLabel('Оценочная стоимость, ₽');
    await amount.fill('1,005');
    await dialog.getByRole('button',{name:'Сохранить',exact:true}).click();
    await expect(amount).toHaveAttribute('aria-invalid','true');
    await amount.fill('1 200,50');
    await dialog.getByRole('button',{name:'Сохранить',exact:true}).click();
    await a.getByRole('checkbox',{name:'Отметить купленным'}).click();
    await expect(a.getByRole('article').filter({hasText:'Чай финального QA'})).toHaveClass(/live-completed/);
    await a.getByRole('button',{name:'Действия с покупкой',exact:true}).click();
    const transfer=a.getByRole('button',{name:'Перенести в расходы',exact:true});
    try {await transfer.click({timeout:2_000});}
    catch(error) {
      if((error as Error).name!=='TimeoutError') throw error;
      workarounds.push('Purchase action menu disappeared; reopened once (BUG-004 candidate)');
      console.log('FINAL-01: explicit workaround - reopen purchase action menu once');
      await a.getByRole('button',{name:'Действия с покупкой',exact:true}).click();
      await transfer.click();
    }
    await dialog.getByLabel('Фактическая сумма, ₽').fill('1 200,50');
    await dialog.getByRole('checkbox',{name:new RegExp(neighbor.username)}).check();
    await dialog.getByRole('button',{name:'Сохранить',exact:true}).click();
    await expect(a.getByRole('link',{name:'Учтено в расходах'})).toBeVisible();
    const expense=(await f.ok(a,'/blocks/'+group.id+'/expenses'))[0];
    expect(expense.amountMinor).toBe('120050');
    console.log('FINAL-01: task and purchase saved, purchase transferred to expense');
    await a.goto('/app/chats');
    await a.getByRole('button',{name:'Чат блока',exact:true}).click();
    await a.getByLabel('Сообщение',{exact:true}).fill('Покупка сохранена, проверка QA завершена');
    await a.getByRole('button',{name:'Отправить',exact:true}).click();
    await b.goto('/app/chats');
    await b.getByRole('button',{name:/^Чат блока(?: ·|$)/}).click();
    await expect(b.getByRole('region',{name:'Переписка'})).toContainText('Покупка сохранена, проверка QA завершена');
    await b.reload();
    await expect(b.getByRole('region',{name:'Переписка'})).toContainText('Покупка сохранена, проверка QA завершена');
    await f.ok(b,'/auth/logout','POST',undefined,204);
    await f.login(b,neighbor.email);
    await b.goto('/app/tasks');
    await expect(b.getByRole('heading',{name:'Убрать общую кухню QA',exact:true})).toBeVisible();
    await b.goto('/app/expenses');
    await expect(b.getByRole('heading',{name:'Чай финального QA',exact:true})).toBeVisible();
    const layouts:unknown[]=[];
    for(const width of [390,1440]) {
      await a.setViewportSize({width,height:900});
      for(const path of ['/app','/app/block','/app/tasks','/app/tasks/calendar','/app/shopping','/app/expenses','/app/chats','/app/events','/app/notifications']) {
        await loadedPage(a,path);
        const geometry=await a.evaluate(()=>({viewport:innerWidth,document:document.documentElement.scrollWidth}));
        layouts.push({width,path,...geometry});
        expect.soft(geometry.document,path+' '+width).toBeLessThanOrEqual(geometry.viewport+1);
      }
      await loadedPage(a,'/app/expenses');
      await expect(a.getByRole('heading',{name:'Чай финального QA',exact:true})).toBeVisible();
      await a.screenshot({path:info.outputPath('full-journey-'+width+'.png'),fullPage:true});
    }
    expect(errors).toEqual([]);
    await f.evidence(info,'full-journey',{completed:true,expenseMinor:expense.amountMinor,layouts,pageErrors:errors,reloginPersisted:true,workarounds});
  } finally {await f.close();}
});

test('FINAL-02 two rooms, API isolation, relocation, debt and financial history',async({browser},info)=>{
  test.setTimeout(180_000);
  const f=await fixture(browser);
  try {
    const aa=await f.account('adminqa'),bb=await f.account('residentqa'),cc=await f.account('otherqa');
    const a=aa.page,b=bb.page,c=cc.page;
    const group=await f.ok(a,'/blocks','POST',{universityId,label:'Rooms QA',kind:'block'},201);
    const base='/blocks/'+group.id;
    for(const member of [bb,cc]) {
      const invite=await f.ok(a,base+'/invitations','POST',{inviteeId:member.id},201);
      await f.ok(member.page,'/invitations/'+invite.id+'/accept','POST');
    }
    const first=await f.ok(a,base+'/rooms','POST',{label:'101'},201);
    const second=await f.ok(a,base+'/rooms','POST',{label:'102'},201);
    const move=(id:string,roomId:string)=>f.ok(a,base+'/members/'+id+'/room','PATCH',{roomId});
    await move(aa.id,first.id);await move(bb.id,first.id);await move(cc.id,second.id);
    const invalid:{path:string;status:number}[]=[];
    for(const [path,method,payload,status] of [
      [base+'/rooms','POST',{label:'  '},422],[base+'/rooms','POST',{label:'101'},409],
      [base+'/tasks','POST',{title:'',category:'general'},422],
      [base+'/tasks','POST',{title:'X',category:'general',roomId:first.id,assigneeIds:[cc.id]},422],
      [base+'/tasks?scope=invalid','GET',undefined,422],
      [base+'/expenses','POST',{title:'Bad',amountMinor:'-1',category:'QA',date:'2026-12-08',payerId:aa.id,participantIds:[bb.id]},422]
    ] as const) {
      const r=await f.api(a,path,method,payload);invalid.push({path,status:r.status});expect.soft(r.status,path).toBe(status);
    }
    expect((await f.api(b,base+'/members/'+bb.id+'/room','PATCH',{roomId:second.id})).status).toBe(403);
    const task=await f.ok(a,base+'/tasks','POST',{title:'Private task 101',category:'general',roomId:first.id,assigneeIds:[bb.id]},201);
    const sharedTask=await f.ok(a,base+'/tasks','POST',{title:'Shared task QA',category:'general'},201);
    const otherTask=await f.ok(c,base+'/tasks','POST',{title:'Private task 102',category:'general',roomId:second.id},201);
    expect((await f.api(a,'/tasks/'+otherTask.id)).status).toBe(404);
    const tomorrow=new Date(Date.now()+86400000).toISOString().slice(0,10);
    const schedule={title:'Duty 101',category:'cleaning',cadence:'daily',interval:1,localTime:'10:00',startDate:tomorrow,endDate:tomorrow,roomId:first.id,assigneeIds:[bb.id]};
    const series=await f.ok(a,base+'/task-series','POST',schedule,201);
    await f.ok(a,base+'/task-series','POST',{...schedule,title:'Shared duty',roomId:null,assigneeIds:[]},201);
    await generateDuties(f.db);
    const list=await f.ok(a,base+'/shopping-lists','POST',{title:'Private list 101',roomId:first.id},201);
    const item=await f.ok(a,'/shopping-lists/'+list.id+'/items','POST',{title:'Private product',quantity:'1',unit:'шт',assigneeId:bb.id},201);
    await f.ok(a,base+'/shopping-lists','POST',{title:'Shared list'},201);
    const charge={title:'Private expense 101',amountMinor:'1000',category:'QA',date:new Date().toISOString().slice(0,10),payerId:aa.id,participantIds:[aa.id,bb.id],roomId:first.id,operationId:randomUUID()};
    const expense=await f.ok(a,base+'/expenses','POST',charge,201);
    await f.ok(a,base+'/expenses','POST',{...charge,title:'Shared expense',roomId:null,participantIds:[aa.id,cc.id],operationId:randomUUID()},201);
    const chats=await f.ok(a,'/chats');
    const chat=chats.find((row:{kind:string})=>row.kind==='room');expect(chat).toBeTruthy();
    await f.ok(a,'/chats/'+chat.id+'/messages','POST',{body:'Private message 101',clientMessageId:randomUUID()},201);
    const privatePaths=['/tasks/'+task.id,'/tasks/'+task.id+'/history','/shopping-lists/'+list.id+'/items',
      '/shopping-lists/'+list.id+'/history','/expenses/'+expense.id,'/expenses/'+expense.id+'/history','/chats/'+chat.id+'/messages','/chats/'+chat.id+'/search?query=Private'];
    const access:unknown[]=[];
    for(const path of privatePaths) {
      const own=await f.api(b,path),other=await f.api(c,path);
      access.push({path,own:own.status,other:other.status});expect.soft(own.status,path).toBe(200);expect.soft(other.status,path).toBe(404);
    }
    for(const [path,method,payload] of [
      ['/tasks/'+task.id,'PATCH',{version:1,title:'Forbidden'}],
      ['/task-series/'+series.id,'DELETE',{version:1}],
      ['/shopping-items/'+item.id,'PATCH',{version:1,bought:true}],
      ['/expenses/'+expense.id+'/void','POST',{version:1,reason:'Forbidden'}],
      ['/chats/'+chat.id+'/messages','POST',{body:'Forbidden',clientMessageId:randomUUID()}]
    ] as const) expect.soft((await f.api(c,path,method,payload)).status,path).toBe(404);
    const nextDay=new Date(Date.now()+3*86400000).toISOString().slice(0,10);
    const calendar=await f.ok(c,base+'/calendar?from='+tomorrow+'&to='+nextDay+'&scope=all');
    expect(calendar.tasks.some((row:{seriesId:string})=>row.seriesId===series.id)).toBe(false);
    expect((await f.ok(c,base+'/task-series')).some((row:{id:string})=>row.id===series.id)).toBe(false);
    expect((await f.ok(c,base+'/shopping-lists')).some((row:{id:string})=>row.id===list.id)).toBe(false);
    expect((await f.ok(c,base+'/expenses')).some((row:{id:string})=>row.id===expense.id)).toBe(false);
    for(const [path,hidden,visible] of [
      ['/app/tasks','Private task 101','Shared task QA'],['/app/shopping','Private list 101','Shared list'],
      ['/app/expenses','Private expense 101','Shared expense'],['/app/tasks/calendar','Duty 101','Shared duty']
    ]) {
      await c.goto(path);await expect(c.locator('#prototype-main')).toContainText(visible);
      await expect(c.locator('#prototype-main')).not.toContainText(hidden);
    }
    await c.goto('/app/chats');await expect(c.getByRole('button',{name:'Чат комнаты 101',exact:true})).toHaveCount(0);
    await expect(c.getByRole('button',{name:'Чат комнаты 102',exact:true})).toBeVisible();
    const history=await f.ok(a,'/expenses/'+expense.id+'/history');
    await move(bb.id,second.id);
    for(const path of privatePaths) expect.soft((await f.api(b,path)).status,'After move '+path).toBe(404);
    expect((await f.ok(a,'/tasks/'+task.id)).assigneeIds).not.toContain(bb.id);
    expect((await f.ok(a,'/shopping-lists/'+list.id+'/items'))[0].assigneeId).toBeNull();
    let obligations=await f.ok(b,'/me/financial-obligations');
    expect(obligations.debts).toHaveLength(1);expect(obligations.debts[0].amountMinor).toBe('500');
    expect(Object.hasOwn(obligations.debts[0],'title')).toBe(false);
    await b.goto('/app/expenses');await expect(b.getByRole('heading',{name:'Личные расчёты после переезда'})).toBeVisible();
    await b.screenshot({path:info.outputPath('debt-after-room-change.png'),fullPage:true});
    await f.ok(b,base+'/leave','POST',undefined,204);
    const apartment=await f.ok(b,'/blocks','POST',{universityId,label:'Apartment QA',kind:'apartment'},201);
    expect(apartment.kind).toBe('apartment');
    obligations=await f.ok(b,'/me/financial-obligations');expect(obligations.debts[0].amountMinor).toBe('500');
    expect(await f.ok(a,'/expenses/'+expense.id+'/history')).toEqual(history);
    const payment=await f.ok(b,'/expenses/'+expense.id+'/settlements','POST',{debtorId:bb.id,creditorId:aa.id,amountMinor:'500',operationId:randomUUID()},201);
    await f.ok(a,'/settlements/'+payment.id+'/confirm','POST');
    await f.ok(b,'/auth/logout','POST',undefined,204);await f.ok(b,'/auth/login','POST',{email:bb.email,password});
    obligations=await f.ok(b,'/me/financial-obligations');expect(obligations.debts).toHaveLength(0);
    expect(obligations.settlements.some((row:{id:string;status:string})=>row.id===payment.id&&row.status==='confirmed')).toBe(true);
    await f.ok(c,base+'/leave','POST',undefined,204);
    const room=await f.ok(c,'/blocks','POST',{universityId,label:'Standalone QA',kind:'room'},201);expect(room.kind).toBe('room');
    expect((await f.api(c,'/blocks/'+room.id+'/rooms','POST',{label:'Nested'})).status).toBe(422);
    await f.evidence(info,'room-isolation',{access,invalid,groupKinds:['block','apartment','room'],roomMoveClosedAccess:true,
      debtPreservedAfterMoveAndHousingChange:true,historyPreserved:true,settlementPersistedAfterLogin:true,sharedTaskId:sharedTask.id});
  } finally {await f.close();}
});

test('FINAL-03 regression BUG-003: future event after 100 historical records',async({browser},info)=>{
  const f=await fixture(browser);
  try {
    const owner=await f.account('historyqa');const page=owner.page;
    await f.db.query(`INSERT INTO events(organizer_id,title,description,starts_at,timezone,venue,type,visibility)
      SELECT $1,'Past '||n,'QA',now()-n*interval '1 day','UTC','QA','QA','platform' FROM generate_series(1,100) n`,[owner.id]);
    const {rows:[future]}=await f.db.query(`INSERT INTO events(organizer_id,title,description,starts_at,timezone,venue,type,visibility)
      VALUES($1,'Future after history QA','QA',now()+interval '1 day','UTC','QA','QA','platform') RETURNING id`,[owner.id]);
    const events=await f.ok(page,'/events'),direct=await f.api(page,'/events/'+future.id);
    await page.goto('/app');await expect(page.locator('[data-home-card=events] a')).toBeVisible();
    const home=await page.locator('[data-home-card=events]').innerText();
    await page.screenshot({path:info.outputPath('history-home.png')});
    await page.goto('/app/events');await expect(page.getByRole('heading',{name:'Мероприятия',exact:true})).toBeVisible();
    const moreButton=page.getByRole('button',{name:'Показать ещё 10',exact:true});
    await expect(page.locator('.live-event')).toHaveCount(10);
    const more=await moreButton.count()>0;
    const counts=[10];
    for(let i=1;i<=10;i++) {
      await moreButton.click();
      await expect(page.locator('.live-event')).toHaveCount(Math.min(101,(i+1)*10));
      counts.push(await page.locator('.live-event').count());
    }
    await expect(moreButton).toHaveCount(0);
    const visible=await page.getByRole('heading',{name:'Future after history QA',exact:true}).isVisible();
    await page.screenshot({path:info.outputPath('history-list.png')});
    await f.evidence(info,'history-regression',{past:100,future:1,returned:events.length,futureInApi:events.some((row:{id:string})=>row.id===future.id),
      counts,directStatus:direct.status,futureInHome:home.includes('Future after history QA'),futureInList:visible,loadMorePresent:more});
    expect.soft(home.includes('Future after history QA'),'Upcoming event must remain discoverable on home').toBe(true);
    expect.soft(visible||more,'Event list must allow reaching accessible future events').toBe(true);
  } finally {await f.close();}
});

test('FINAL-04 independent desktop and mobile layout, empty forms and keyboard',async({browser},info)=>{
  test.setTimeout(120_000);
  const f=await fixture(browser);
  try {
    const owner=await f.account('layoutqa');const page=owner.page;
    await f.ok(page,'/blocks','POST',{universityId,label:'Layout QA'},201);
    const layouts:unknown[]=[];
    const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
    for(const width of [390,1440]) {
      await page.setViewportSize({width,height:900});
      for(const path of ['/app','/app/block','/app/tasks','/app/tasks/calendar','/app/shopping','/app/expenses','/app/chats','/app/events','/app/notifications']) {
        await loadedPage(page,path);
        const geometry=await page.evaluate(()=>({viewport:innerWidth,document:document.documentElement.scrollWidth}));
        layouts.push({width,path,...geometry});expect.soft(geometry.document,path+' '+width).toBeLessThanOrEqual(geometry.viewport+1);
      }
      await loadedPage(page,'/app/block');
      await expect(page.getByRole('heading',{name:'Блок Layout QA',exact:true})).toBeVisible();
      await page.screenshot({path:info.outputPath('housing-'+width+'.png'),fullPage:true});
    }
    const room=page.getByLabel('Номер комнаты',{exact:true});
    await page.getByRole('button',{name:'Добавить комнату',exact:true}).click();
    expect(await room.evaluate((node:HTMLInputElement)=>node.validity.valueMissing)).toBe(true);
    await page.goto('/app/tasks');
    const create=page.getByRole('button',{name:'Новая задача',exact:true});
    await create.focus();await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).not.toBeVisible();
    await expect(create).toBeFocused();
    expect(errors).toEqual([]);
    await f.evidence(info,'layout-keyboard',{layouts,emptyRoomRejected:true,keyboardDialog:true,pageErrors:errors});
  } finally {await f.close();}
});

test('FINAL-05 an open purchase menu survives an in-flight background refresh',async({browser},info)=>{
  test.setTimeout(60_000);
  const f=await fixture(browser);
  let release:undefined|(()=>void);
  try {
    const owner=await f.account('menuqa'),page=owner.page;
    const group=await f.ok(page,'/blocks','POST',{universityId,label:'Menu QA'},201);
    const list=await f.ok(page,'/blocks/'+group.id+'/shopping-lists','POST',{title:'Menu list'},201);
    const item=await f.ok(page,'/shopping-lists/'+list.id+'/items','POST',{title:'Bought QA item',quantity:'1',unit:'шт'},201);
    await f.ok(page,'/shopping-items/'+item.id,'PATCH',{version:1,bought:true});
    await page.goto('/app/shopping');
    await expect(page.getByRole('heading',{name:'Bought QA item',exact:true})).toBeVisible();
    const captured=Promise.withResolvers<void>(),gate=Promise.withResolvers<void>();release=gate.resolve;
    await page.route('**/api/v1/blocks/'+group.id+'/shopping-lists',async route=>{
      const response=await route.fetch();captured.resolve();await gate.promise;await route.fulfill({response});
    },{times:1});
    await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await captured.promise;
    await page.getByRole('button',{name:'Действия с покупкой',exact:true}).click();
    const transfer=page.getByRole('button',{name:'Перенести в расходы',exact:true});
    await expect(transfer).toBeVisible();
    await page.screenshot({path:info.outputPath('purchase-menu-before.png')});
    const responseDone=Promise.all([
      '/api/v1/blocks/'+group.id+'/shopping-lists',
      '/api/v1/shopping-lists/'+list.id+'/items',
      '/api/v1/blocks/'+group.id+'/expenses?scope='
    ].map(path=>page.waitForResponse(response=>response.url().includes(path))));
    gate.resolve();
    await Promise.all((await responseDone).map(response=>response.finished()));
    await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    const remainedOpen=await transfer.isVisible();
    await page.screenshot({path:info.outputPath('purchase-menu-after.png')});
    expect(remainedOpen,'Background refresh must preserve an already open action menu').toBe(true);
    await page.getByRole('heading',{name:'Покупки',exact:true}).click();
    const latest=(await f.ok(page,'/shopping-lists/'+list.id+'/items'))[0];
    await f.ok(page,'/shopping-items/'+item.id,'PATCH',{version:latest.version,title:'Updated after menu closed'});
    await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await expect(page.getByRole('heading',{name:'Updated after menu closed',exact:true})).toBeVisible();
    await f.evidence(info,'purchase-menu-refresh',{openedBefore:true,responseCompleted:true,remainedOpen,refreshAfterClosing:true});
    expect(remainedOpen,'Background refresh must preserve an already open action menu').toBe(true);
  } finally {release?.();await f.close();}
});

for(const mode of ['socket','http'] as const) test(`FIX-06 room access revocation via ${mode} clears an open purchase menu`,async({browser},info)=>{
  test.setTimeout(60_000);
  const f=await fixture(browser);
  const release=Promise.withResolvers<void>();
  try {
    const owner=await f.account('accessowner'),neighbor=await f.account('accessneighbor');
    const a=owner.page,b=neighbor.page;
    const group=await f.ok(a,'/blocks','POST',{universityId,label:'Access QA'},201);
    const base='/blocks/'+group.id;
    const invite=await f.ok(a,base+'/invitations','POST',{inviteeId:neighbor.id},201);
    await f.ok(b,'/invitations/'+invite.id+'/accept','POST');
    const first=await f.ok(a,base+'/rooms','POST',{label:'101'},201);
    const second=await f.ok(a,base+'/rooms','POST',{label:'102'},201);
    for(const id of [owner.id,neighbor.id]) await f.ok(a,base+'/members/'+id+'/room','PATCH',{roomId:first.id});
    const list=await f.ok(a,base+'/shopping-lists','POST',{title:'Restricted room list',roomId:first.id},201);
    const item=await f.ok(a,'/shopping-lists/'+list.id+'/items','POST',{title:'Restricted room purchase',quantity:'1',unit:'шт'},201);
    await f.ok(a,'/shopping-items/'+item.id,'PATCH',{version:1,bought:true});
    if (mode==='http') await b.route('**/socket.io/**',route=>route.abort());
    await b.goto('/app/shopping?scope=room');
    await expect(b.getByRole('heading',{name:'Restricted room purchase',exact:true})).toBeVisible();
    if (mode==='http') {
      const captured=Promise.withResolvers<void>();
      await b.route('**/api/v1/shopping-lists/'+list.id+'/items',async route=>{
        captured.resolve();
        await release.promise;
        await route.continue();
      },{times:1});
      await b.evaluate(()=>window.dispatchEvent(new Event('focus')));
      await captured.promise;
    }
    await b.getByRole('button',{name:'Действия с покупкой',exact:true}).click();
    await expect(b.getByRole('button',{name:'Перенести в расходы',exact:true})).toBeVisible();
    await f.ok(a,base+'/members/'+neighbor.id+'/room','PATCH',{roomId:second.id});
    release.resolve();
    await expect(b.getByRole('heading',{name:'Restricted room purchase',exact:true})).toHaveCount(0,{timeout:12_000});
    await expect(b.getByRole('button',{name:'Перенести в расходы',exact:true})).toHaveCount(0);
    const denied=await f.api(b,'/shopping-lists/'+list.id+'/items');expect(denied.status).toBe(404);
    await b.screenshot({path:info.outputPath('purchase-access-revoked.png'),fullPage:true});
    await f.evidence(info,'purchase-access-revoked',{mode,menuWasOpen:true,privatePurchaseCleared:true,oldResourceStatus:denied.status});
  } finally {release.resolve();await f.close();}
});

test('a late event participants response stays hidden after access is revoked',async({browser})=>{
  const f=await fixture(browser);
  const captured=Promise.withResolvers<void>(),release=Promise.withResolvers<void>();
  try {
    const owner=await f.account('eventowner'),neighbor=await f.account('eventneighbor');
    const a=owner.page,b=neighbor.page;
    const group=await f.ok(a,'/blocks','POST',{universityId,label:'Event access QA'},201);
    const base='/blocks/'+group.id;
    const invite=await f.ok(a,base+'/invitations','POST',{inviteeId:neighbor.id},201);
    await f.ok(b,'/invitations/'+invite.id+'/accept','POST');
    const event=await f.ok(a,'/events','POST',{
      title:'Закрытая встреча QA',description:'QA',startsAt:new Date(Date.now()+3600_000).toISOString(),
      timezone:'UTC',venue:'Зал',type:'Учёба',visibility:'block'
    },201);
    await f.ok(a,'/events/'+event.id+'/participation','POST');
    await b.goto('/app/events');
    const card=b.getByRole('article',{name:'Закрытая встреча QA',exact:true});
    await expect(card).toBeVisible();
    const participants='/api/v1/events/'+event.id+'/participants';
    await b.route('**'+participants,async route=>{
      const response=await route.fetch();
      captured.resolve();
      await release.promise;
      await route.fulfill({response});
    },{times:1});
    await card.getByRole('button',{name:'Действия с мероприятием',exact:true}).click();
    await card.getByRole('button',{name:'Участники',exact:true}).click();
    await captured.promise;
    await f.ok(b,base+'/leave','POST',undefined,204);
    await expect(card).toHaveCount(0,{timeout:12_000});
    const list=await f.api(b,'/events?upcoming=true&limit=1');
    expect(list.status).toBe(200);
    expect(list.body).toEqual({data:[],meta:{types:[],nextCursor:null}});
    const response=b.waitForResponse(item=>item.url().endsWith(participants));
    release.resolve();
    expect((await response).status()).toBe(200);
    await b.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    await expect(b.getByRole('dialog')).not.toBeVisible();
  } finally {release.resolve();await f.close();}
});
