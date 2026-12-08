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
  const name='paging'+randomBytes(5).toString('hex'),email=name+'@example.test';
  const {rows:[user]}=await storage.db.query(`INSERT INTO users(name,username,username_key,email,email_key,password_hash,email_verified_at)
    VALUES($1,$1,$1,$2,$2,$3,now()) RETURNING id`,[name,email,await hash(password)]);
  await storage.db.query('INSERT INTO user_profiles(user_id) VALUES($1)',[user.id]);
  expect((await api('/auth/login','POST',{email,password})).status).toBe(200);
  return {db:storage.db,userId:user.id,api,async close(){await app.close();await storage.close();}};
}

test('events load in tens, preserve filters and can retry a failed next page',async({page},testInfo)=>{
  const f=await fixture(page);
  const errors:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  try {
    await f.db.query(`INSERT INTO events(organizer_id,title,description,starts_at,timezone,venue,type,visibility)
      SELECT $1,'Встреча '||n,'QA',date_trunc('second',now())+interval '2 days'+n*interval '1 microsecond','UTC','Зал',
        CASE WHEN n<=20 THEN 'Встреча' ELSE 'Спорт' END,'platform' FROM generate_series(1,26) n`,[f.userId]);
    const ids:string[]=[];
    let cursor:string|null=null;
    const sizes:number[]=[];
    do {
      const result=await f.api('/events'+(cursor?'?cursor='+encodeURIComponent(cursor):''));
      expect(result.status).toBe(200);
      sizes.push(result.body.data.length);
      ids.push(...result.body.data.map((row:{id:string})=>row.id));
      cursor=result.body.meta.nextCursor;
    } while(cursor);
    expect(sizes).toEqual([10,10,6]);
    expect(new Set(ids).size).toBe(26);
    expect((await f.api('/events?cursor=invalid')).status).toBe(422);
    expect((await f.api('/events?limit=0')).status).toBe(422);
    expect((await f.api('/events?limit=101')).status).toBe(422);
    expect((await f.api('/events?type='+encodeURIComponent('Спорт'))).body.data).toHaveLength(6);
    await page.setViewportSize({width:390,height:900});
    await page.goto(origin+'/app/events');
    const cards=page.locator('.live-event');
    const more=page.getByRole('button',{name:'Показать ещё 10',exact:true});
    await expect(cards).toHaveCount(10);
    await page.route('**/api/v1/events?**',route=>new URL(route.request().url()).searchParams.has('cursor')
      ?route.fulfill({status:503,json:{error:{code:'QA_UNAVAILABLE',message:'Тестовый сбой страницы'}}}):route.continue());
    await more.click();
    await expect(cards).toHaveCount(10);
    await expect(page.getByText('Тестовый сбой страницы',{exact:true})).toBeVisible();
    await page.unroute('**/api/v1/events?**');
    await more.focus();
    await page.keyboard.press('Enter');
    await expect(cards).toHaveCount(20);
    await expect(cards.nth(10).getByRole('heading')).toBeFocused();

    const filters=page.getByRole('button',{name:'Фильтры',exact:true});
    await filters.click();
    await page.getByLabel('Тип мероприятия',{exact:true}).selectOption('Спорт');
    await page.route(url=>url.pathname==='/api/v1/events'&&url.searchParams.get('type')==='Спорт',
      route=>route.fulfill({status:503,json:{error:{message:'Не удалось применить фильтр'}}}),{times:1});
    await page.getByRole('button',{name:'Применить',exact:true}).click();
    await expect(page.getByText('Не удалось применить фильтр',{exact:true})).toBeVisible();
    await expect(cards).toHaveCount(20);
    await filters.click();
    await page.route(url=>url.pathname==='/api/v1/me/events',
      route=>route.fulfill({status:503,json:{error:{message:'Не удалось открыть мои мероприятия'}}}),{times:1});
    await page.getByRole('button',{name:'Мои мероприятия',exact:true}).click();
    await expect(page.getByText('Не удалось открыть мои мероприятия',{exact:true})).toBeVisible();
    await expect(page.getByRole('button',{name:'Все мероприятия',exact:true})).toHaveAttribute('aria-pressed','true');

    let release!:()=>void;
    const delayed=new Promise<void>(resolve=>{release=resolve;});
    await page.route('**/api/v1/events?**',async route=>{
      if(new URL(route.request().url()).searchParams.has('cursor')) await delayed;
      await route.continue();
    });
    const nextRequest=page.waitForRequest(req=>req.url().includes('/api/v1/events?')&&new URL(req.url()).searchParams.has('cursor'));
    await more.click();
    const requestedUrl=new URL((await nextRequest).url());
    expect(requestedUrl.pathname).toBe('/api/v1/events');
    expect(requestedUrl.searchParams.has('type')).toBe(false);
    await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
    // Let the existing 150ms background-refresh debounce run during this request.
    await page.waitForTimeout(350);
    release();
    await expect(cards).toHaveCount(26);
    await page.unroute('**/api/v1/events?**');
    await expect(more).toHaveCount(0);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
    await page.screenshot({path:testInfo.outputPath('events-expanded-mobile.png'),fullPage:true});
    await page.getByRole('button',{name:'Фильтры',exact:true}).click();
    await page.getByLabel('Тип мероприятия',{exact:true}).selectOption('Спорт');
    await page.getByRole('button',{name:'Применить',exact:true}).click();
    await expect(cards).toHaveCount(6);
    await expect(more).toHaveCount(0);
    await page.getByRole('button',{name:'Сбросить',exact:true}).click();
    await expect(cards).toHaveCount(10);
    await more.click();
    await expect(cards).toHaveCount(20);
    await page.getByRole('button',{name:'Мои мероприятия',exact:true}).click();
    await expect(cards).toHaveCount(10);
    expect(errors).toEqual([]);
    await writeFile(testInfo.outputPath('pagination-observation.json'),JSON.stringify({sizes,uniqueIds:new Set(ids).size,
      uiCounts:[10,20,26],filterCount:6,resetCount:10,failedPageRetained:true,backgroundDuringLoad:true,keyboardFocus:true,mobileOverflow:false,errors},null,2));
  } finally {await f.close();}
});

test('a future event remains accessible after 100 past events and cancelled events stay off the home card',async({page},testInfo)=>{
  const f=await fixture(page);
  try {
    await f.db.query(`INSERT INTO events(organizer_id,title,description,starts_at,timezone,venue,type,visibility)
      SELECT $1,'Прошлая встреча '||n,'QA',now()-n*interval '1 day','UTC','Зал','Встреча','platform' FROM generate_series(1,100) n`,[f.userId]);
    await f.db.query(`INSERT INTO events(organizer_id,title,description,starts_at,timezone,venue,type,visibility,cancelled_at)
      VALUES($1,'Отменённая встреча','QA',now()+interval '1 hour','UTC','Зал','Встреча','platform',now())`,[f.userId]);
    const {rows:[future]}=await f.db.query(`INSERT INTO events(organizer_id,title,description,starts_at,timezone,venue,type,visibility)
      VALUES($1,'Будущая встреча QA','QA',now()+interval '1 day','UTC','Зал','Встреча','platform') RETURNING id`,[f.userId]);
    for(const route of ['/events','/me/events']) {
      const response=await f.api(route+'?upcoming=true&limit=2');
      expect(response.status).toBe(200);
      expect(response.body.data.map((row:{id:string})=>row.id)).toEqual([future.id]);
    }
    await page.goto(origin+'/app');
    const home=page.locator('[data-home-card=events]');
    await expect(home.getByText('Будущая встреча QA',{exact:true})).toBeVisible();
    await expect(home.getByText('Отменённая встреча',{exact:true})).toHaveCount(0);
    await page.screenshot({path:testInfo.outputPath('events-history-home-fixed.png')});
    await page.goto(origin+'/app/events');
    const cards=page.locator('.live-event');
    await expect(cards).toHaveCount(10);
    const counts=[10];
    for(let i=1;i<=10;i++) {
      await page.getByRole('button',{name:'Показать ещё 10',exact:true}).click();
      const count=Math.min((i+1)*10,102);
      await expect(cards).toHaveCount(count);
      counts.push(count);
    }
    await expect(page.getByRole('heading',{name:'Будущая встреча QA',exact:true})).toBeVisible();
    await expect(page.getByRole('button',{name:'Показать ещё 10',exact:true})).toHaveCount(0);
    expect(new Set(await cards.evaluateAll(nodes=>nodes.map(node=>node.getAttribute('data-event-id')))).size).toBe(102);
    await writeFile(testInfo.outputPath('events-history-fixed.json'),JSON.stringify({sourceCommit:process.env.QA_SOURCE_COMMIT,
      past:100,upcoming:1,cancelled:1,counts,futureInHome:true,futureInList:true,uniqueCards:102},null,2));
  } finally {await f.close();}
});
