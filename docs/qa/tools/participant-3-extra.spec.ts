// Additional audit on an isolated schema and a real API at 3216.
import {test,expect,type Page} from '@playwright/test';
import {randomBytes,randomUUID} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {hash} from 'argon2';
import {buildApp} from '../server/app.ts';
import {config} from '../server/core.ts';
import {testDatabase} from './database.ts';
import {password} from './helpers.ts';

const origin='http://127.0.0.1:3216';
async function fixture(page:Page) {
  const storage=await testDatabase();
  const app=await buildApp(config({...process.env,DATABASE_URL:storage.url,APP_ORIGIN:origin,PORT:'3216',MAIL_JOB_KEY:randomBytes(32).toString('hex')}),{logs:false});
  await app.listen({host:'127.0.0.1',port:3216});
  async function api(path:string,method='GET',body?:unknown) {
    const headers:Record<string,string>={origin};
    if(method!=='GET') {
      headers['x-csrf-token']=(await (await page.request.get(origin+'/api/v1/auth/csrf')).json()).data.token;
      headers['idempotency-key']=randomUUID();
    }
    const response=await page.request.fetch(origin+'/api/v1'+path,{method,headers,data:body});
    return {status:response.status(),body:response.status()===204?null:await response.json()};
  }
  const name='audit'+randomBytes(5).toString('hex'),email=name+'@example.test';
  const {rows:[user]}=await storage.db.query(`INSERT INTO users(name,username,username_key,email,email_key,password_hash,email_verified_at)
    VALUES($1,$1,$1,$2,$2,$3,now()) RETURNING id`,[name,email,await hash(password)]);
  await storage.db.query('INSERT INTO user_profiles(user_id) VALUES($1)',[user.id]);
  expect((await api('/auth/login','POST',{email,password})).status).toBe(200);
  return {db:storage.db,userId:user.id,api,async close(){await app.close();await storage.close();}};
}

test('additional module audit: mobile layout, dialog keyboard and input recovery after a failed save',async({page},testInfo)=>{
  const f=await fixture(page);
  const errors:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  try {
    const block=await f.api('/blocks','POST',{floorId:'10000000-0000-4000-8000-000000000003',label:'QA '+randomBytes(3).toString('hex')});
    expect(block.status).toBe(201);
    const blockId=block.body.data.id;
    const list=await f.api('/blocks/'+blockId+'/shopping-lists','POST',{title:'Список QA'});
    expect(list.status).toBe(201);
    const layouts:unknown[]=[];
    for(const width of [360,390,768,1440]) {
      await page.setViewportSize({width,height:900});
      for(const path of ['/app/tasks','/app/tasks/calendar','/app/shopping','/app/events','/app/notifications']) {
        await page.goto(origin+path);
        await expect(page.locator('#prototype-main h1')).toBeVisible();
        const geometry=await page.evaluate(()=>({viewport:innerWidth,document:document.documentElement.scrollWidth}));
        layouts.push({width,path,...geometry});
        expect(geometry.document,path+' at '+width).toBeLessThanOrEqual(geometry.viewport+1);
      }
    }
    await page.setViewportSize({width:390,height:900});
    await page.goto(origin+'/app/tasks');
    const open=page.getByRole('button',{name:'Новая задача',exact:true});
    await open.focus();
    await page.keyboard.press('Enter');
    const dialog=page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('Название',{exact:true}).fill('Проверка после сбоя');
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    await expect(open).toBeFocused();
    await open.click();
    await dialog.getByLabel('Название',{exact:true}).fill('Проверка после сбоя');
    const route='**/api/v1/blocks/'+blockId+'/tasks';
    await page.route(route,handler=>handler.request().method()==='POST'
      ?handler.fulfill({status:503,json:{error:{code:'QA_UNAVAILABLE',message:'Тестовый сбой сохранения'}}})
      :handler.continue());
    await dialog.getByRole('button',{name:'Сохранить',exact:true}).click();
    await expect(dialog.locator('.form-error')).toContainText('Тестовый сбой сохранения');
    await expect(dialog.getByLabel('Название',{exact:true})).toHaveValue('Проверка после сбоя');
    expect((await f.api('/blocks/'+blockId+'/tasks')).body.data).toHaveLength(0);
    await page.unroute(route);
    await dialog.getByRole('button',{name:'Сохранить',exact:true}).click();
    await expect(dialog).not.toBeVisible();
    expect((await f.api('/blocks/'+blockId+'/tasks')).body.data).toHaveLength(1);
    await page.goto(origin+'/app/shopping');
    await page.getByRole('button',{name:'Добавить товар',exact:true}).click();
    await dialog.getByLabel('Название товара').fill('Молоко QA');
    await dialog.getByLabel('Оценочная стоимость, ₽').fill('1 200,50');
    const itemRoute='**/api/v1/shopping-lists/'+list.body.data.id+'/items';
    await page.route(itemRoute,handler=>handler.request().method()==='POST'
      ?handler.fulfill({status:503,json:{error:{code:'QA_UNAVAILABLE',message:'Тестовый сбой покупки'}}})
      :handler.continue());
    await dialog.getByRole('button',{name:'Сохранить',exact:true}).click();
    await expect(dialog.locator('.form-error')).toContainText('Тестовый сбой покупки');
    await expect(dialog.getByLabel('Название товара')).toHaveValue('Молоко QA');
    await expect(dialog.getByLabel('Оценочная стоимость, ₽')).toHaveValue('1 200,50');
    await page.unroute(itemRoute);
    await dialog.getByRole('button',{name:'Сохранить',exact:true}).click();
    await expect(dialog).not.toBeVisible();
    const saved=(await f.api('/shopping-lists/'+list.body.data.id+'/items')).body.data;
    expect(saved).toHaveLength(1);
    expect(saved[0].estimatedMinor).toBe('120050');
    await writeFile(testInfo.outputPath('module-observation.json'),JSON.stringify({sourceCommit:process.env.QA_SOURCE_COMMIT,layouts,
      keyboardEscapeFocus:true,taskSaveRecovery:true,shoppingSaveRecovery:true,pageErrors:errors},null,2));
    expect(errors).toEqual([]);
  } finally {await f.close();}
});

test('upcoming event remains discoverable when the history exceeds the first 100 records',async({page},testInfo)=>{
  const f=await fixture(page);
  try {
    await f.db.query(`INSERT INTO events(organizer_id,title,description,starts_at,timezone,venue,type,visibility)
      SELECT $1,'Прошлое QA '||n,'История тестового аккаунта',now()-n*interval '1 day','UTC','QA','QA','platform'
      FROM generate_series(1,99) AS n`,[f.userId]);
    const {rows:[future]}=await f.db.query(`INSERT INTO events(organizer_id,title,description,starts_at,timezone,venue,type,visibility)
      VALUES($1,'Будущая встреча QA','Будущее событие',now()+interval '1 day','UTC','QA','QA','platform') RETURNING id`,[f.userId]);
    await page.goto(origin+'/app');
    const card=page.locator('[data-home-card=events]');
    await expect(card.getByText('Будущая встреча QA',{exact:true})).toBeVisible();
    const control=(await f.api('/events')).body.data;
    expect(control.some((event:{id:string})=>event.id===future.id)).toBe(true);
    // Historical data is seeded directly to model events that have already happened.
    await f.db.query(`INSERT INTO events(organizer_id,title,description,starts_at,timezone,venue,type,visibility)
      VALUES($1,'Ещё одно прошлое QA','История тестового аккаунта',now()-interval '200 days','UTC','QA','QA','platform')`,[f.userId]);
    const all=await f.api('/events'),mine=await f.api('/me/events'),direct=await f.api('/events/'+future.id);
    await page.reload();
    await expect(card.getByRole('link',{name:'Открыть мероприятия'})).toBeVisible();
    const homeText=await card.innerText();
    await page.screenshot({path:testInfo.outputPath('events-history-home.png')});
    await page.goto(origin+'/app/events');
    await expect(page.getByRole('heading',{name:'Мероприятия',exact:true})).toBeVisible();
    const futureInList=await page.getByRole('heading',{name:'Будущая встреча QA',exact:true}).count()>0;
    await page.screenshot({path:testInfo.outputPath('events-history-list.png')});
    const observed={sourceCommit:process.env.QA_SOURCE_COMMIT,scenario:'LIVE-EVENT-HISTORY-100',controlPast:99,controlFutureVisible:true,
      actualPast:100,actualFuture:1,allReturned:all.body.data.length,mineReturned:mine.body.data.length,
      futureInApi:all.body.data.some((event:{id:string})=>event.id===future.id),directStatus:direct.status,
      homeText,futureInHome:homeText.includes('Будущая встреча QA'),futureInList};
    await writeFile(testInfo.outputPath('events-history-observation.json'),JSON.stringify(observed,null,2));
    expect(observed.futureInHome,'The home page must show the accessible upcoming event').toBe(true);
    expect(futureInList,'The full events page must allow finding that event').toBe(true);
  } finally {await f.close();}
});
