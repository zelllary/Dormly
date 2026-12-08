# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: qa-focused.spec.ts >> FINAL-05 an open purchase menu survives an in-flight background refresh
- Location: tests\qa-focused.spec.ts:345:1

# Error details

```
Error: Background refresh must preserve an already open action menu

expect(received).toBe(expected) // Object.is equality

Expected: true
Received: false
```

# Test source

```ts
  282 |     await f.ok(c,base+'/leave','POST',undefined,204);
  283 |     const room=await f.ok(c,'/blocks','POST',{universityId,label:'Standalone QA',kind:'room'},201);expect(room.kind).toBe('room');
  284 |     expect((await f.api(c,'/blocks/'+room.id+'/rooms','POST',{label:'Nested'})).status).toBe(422);
  285 |     await f.evidence(info,'room-isolation',{access,invalid,groupKinds:['block','apartment','room'],roomMoveClosedAccess:true,
  286 |       debtPreservedAfterMoveAndHousingChange:true,historyPreserved:true,settlementPersistedAfterLogin:true,sharedTaskId:sharedTask.id});
  287 |   } finally {await f.close();}
  288 | });
  289 | 
  290 | test('FINAL-03 regression BUG-003: future event after 100 historical records',async({browser},info)=>{
  291 |   const f=await fixture(browser);
  292 |   try {
  293 |     const owner=await f.account('historyqa');const page=owner.page;
  294 |     await f.db.query(`INSERT INTO events(organizer_id,title,description,starts_at,timezone,venue,type,visibility)
  295 |       SELECT $1,'Past '||n,'QA',now()-n*interval '1 day','UTC','QA','QA','platform' FROM generate_series(1,100) n`,[owner.id]);
  296 |     const {rows:[future]}=await f.db.query(`INSERT INTO events(organizer_id,title,description,starts_at,timezone,venue,type,visibility)
  297 |       VALUES($1,'Future after history QA','QA',now()+interval '1 day','UTC','QA','QA','platform') RETURNING id`,[owner.id]);
  298 |     const events=await f.ok(page,'/events'),direct=await f.api(page,'/events/'+future.id);
  299 |     await page.goto('/app');await expect(page.locator('[data-home-card=events] a')).toBeVisible();
  300 |     const home=await page.locator('[data-home-card=events]').innerText();
  301 |     await page.screenshot({path:info.outputPath('history-home.png')});
  302 |     await page.goto('/app/events');await expect(page.getByRole('heading',{name:'Мероприятия',exact:true})).toBeVisible();
  303 |     const visible=await page.getByRole('heading',{name:'Future after history QA',exact:true}).count()>0;
  304 |     const more=await page.getByRole('button',{name:'Показать ещё 10',exact:true}).count()>0;
  305 |     await page.screenshot({path:info.outputPath('history-list.png')});
  306 |     await f.evidence(info,'history-regression',{past:100,future:1,returned:events.length,futureInApi:events.some((row:{id:string})=>row.id===future.id),
  307 |       directStatus:direct.status,futureInHome:home.includes('Future after history QA'),futureInList:visible,loadMorePresent:more});
  308 |     expect.soft(home.includes('Future after history QA'),'Upcoming event must remain discoverable on home').toBe(true);
  309 |     expect.soft(visible||more,'Event list must allow reaching accessible future events').toBe(true);
  310 |   } finally {await f.close();}
  311 | });
  312 | 
  313 | test('FINAL-04 independent desktop and mobile layout, empty forms and keyboard',async({browser},info)=>{
  314 |   test.setTimeout(120_000);
  315 |   const f=await fixture(browser);
  316 |   try {
  317 |     const owner=await f.account('layoutqa');const page=owner.page;
  318 |     await f.ok(page,'/blocks','POST',{universityId,label:'Layout QA'},201);
  319 |     const layouts:unknown[]=[];
  320 |     const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  321 |     for(const width of [390,1440]) {
  322 |       await page.setViewportSize({width,height:900});
  323 |       for(const path of ['/app','/app/block','/app/tasks','/app/tasks/calendar','/app/shopping','/app/expenses','/app/chats','/app/events','/app/notifications']) {
  324 |         await page.goto(path);await expect(page.locator('#prototype-main h1')).toBeVisible();
  325 |         const geometry=await page.evaluate(()=>({viewport:innerWidth,document:document.documentElement.scrollWidth}));
  326 |         layouts.push({width,path,...geometry});expect.soft(geometry.document,path+' '+width).toBeLessThanOrEqual(geometry.viewport+1);
  327 |       }
  328 |       await page.goto('/app/block');
  329 |       await page.screenshot({path:info.outputPath('housing-'+width+'.png'),fullPage:true});
  330 |     }
  331 |     const room=page.getByLabel('Номер комнаты',{exact:true});
  332 |     await page.getByRole('button',{name:'Добавить комнату',exact:true}).click();
  333 |     expect(await room.evaluate((node:HTMLInputElement)=>node.validity.valueMissing)).toBe(true);
  334 |     await page.goto('/app/tasks');
  335 |     const create=page.getByRole('button',{name:'Новая задача',exact:true});
  336 |     await create.focus();await page.keyboard.press('Enter');
  337 |     await expect(page.getByRole('dialog')).toBeVisible();
  338 |     await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).not.toBeVisible();
  339 |     await expect(create).toBeFocused();
  340 |     expect(errors).toEqual([]);
  341 |     await f.evidence(info,'layout-keyboard',{layouts,emptyRoomRejected:true,keyboardDialog:true,pageErrors:errors});
  342 |   } finally {await f.close();}
  343 | });
  344 | 
  345 | test('FINAL-05 an open purchase menu survives an in-flight background refresh',async({browser},info)=>{
  346 |   test.setTimeout(60_000);
  347 |   const f=await fixture(browser);
  348 |   let release:undefined|(()=>void);
  349 |   try {
  350 |     const owner=await f.account('menuqa'),page=owner.page;
  351 |     const group=await f.ok(page,'/blocks','POST',{universityId,label:'Menu QA'},201);
  352 |     const list=await f.ok(page,'/blocks/'+group.id+'/shopping-lists','POST',{title:'Menu list'},201);
  353 |     const item=await f.ok(page,'/shopping-lists/'+list.id+'/items','POST',{title:'Bought QA item',quantity:'1',unit:'шт'},201);
  354 |     await f.ok(page,'/shopping-items/'+item.id,'PATCH',{version:1,bought:true});
  355 |     await page.goto('/app/shopping');
  356 |     await expect(page.getByRole('heading',{name:'Bought QA item',exact:true})).toBeVisible();
  357 |     const captured=Promise.withResolvers<void>(),gate=Promise.withResolvers<void>();release=gate.resolve;
  358 |     await page.route('**/api/v1/blocks/'+group.id+'/shopping-lists',async route=>{
  359 |       const response=await route.fetch();captured.resolve();await gate.promise;await route.fulfill({response});
  360 |     },{times:1});
  361 |     await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  362 |     await captured.promise;
  363 |     await page.getByRole('button',{name:'Действия с покупкой',exact:true}).click();
  364 |     const transfer=page.getByRole('button',{name:'Перенести в расходы',exact:true});
  365 |     await expect(transfer).toBeVisible();
  366 |     await page.screenshot({path:info.outputPath('purchase-menu-before.png')});
  367 |     const repaint=page.evaluate(()=>new Promise<boolean>(resolve=>{
  368 |       const root=document.querySelector('#prototype-main')!;
  369 |       const observer=new MutationObserver(()=>{observer.disconnect();clearTimeout(timer);resolve(true);});
  370 |       const timer=setTimeout(()=>{observer.disconnect();resolve(false);},5_000);
  371 |       observer.observe(root,{childList:true});
  372 |     }));
  373 |     gate.resolve();expect(await repaint).toBe(true);
  374 |     const remainedOpen=await transfer.isVisible();
  375 |     await page.screenshot({path:info.outputPath('purchase-menu-after.png')});
  376 |     let recovered=true;
  377 |     if(!remainedOpen) {
  378 |       await page.getByRole('button',{name:'Действия с покупкой',exact:true}).click();
  379 |       recovered=await transfer.isVisible();
  380 |     }
  381 |     await f.evidence(info,'purchase-menu-refresh',{openedBefore:true,repainted:true,remainedOpen,recoveredByReopening:recovered});
> 382 |     expect(remainedOpen,'Background refresh must preserve an already open action menu').toBe(true);
      |                                                                                         ^ Error: Background refresh must preserve an already open action menu
  383 |   } finally {release?.();await f.close();}
  384 | });
  385 | 
```