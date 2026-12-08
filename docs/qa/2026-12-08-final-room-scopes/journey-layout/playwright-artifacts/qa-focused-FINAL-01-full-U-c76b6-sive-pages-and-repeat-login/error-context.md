# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: qa-focused.spec.ts >> FINAL-01 full UI journey, validation, responsive pages and repeat login
- Location: tests\qa-focused.spec.ts:86:1

# Error details

```
TimeoutError: locator.click: Timeout 15000ms exceeded.
Call log:
  - waiting for getByRole('button', { name: 'Чат блока', exact: true })

```

# Test source

```ts
  52  |       await page.goto('/register');
  53  |       await page.getByLabel('Имя',{exact:true}).fill(name);
  54  |       await page.getByLabel('Username').fill(username);
  55  |       await page.getByLabel('Email',{exact:true}).fill(email);
  56  |       await page.getByLabel('Пароль',{exact:true}).fill(password);
  57  |       await page.getByRole('button',{name:'Зарегистрироваться',exact:true}).click();
  58  |       await expect(page).toHaveURL(origin+'/verify-email');
  59  |       await page.goto(await mailLink(email,'verify-email'));
  60  |       await page.getByRole('button',{name:'Подтвердить почту'}).click();
  61  |       await login(page,email);
  62  |     } else {
  63  |       const {rows:[user]}=await storage.db.query(`INSERT INTO users(name,username,username_key,email,email_key,password_hash,email_verified_at)
  64  |         VALUES($1,$2,$2,$3,$3,$4,now()) RETURNING id`,[name,username,email,await hash(password)]);
  65  |       await storage.db.query('INSERT INTO user_profiles(user_id) VALUES($1)',[user.id]);
  66  |       await ok(page,'/auth/login','POST',{email,password});
  67  |     }
  68  |     const session=await ok(page,'/auth/session');
  69  |     return {page,id:session.id as string,email,username,name};
  70  |   }
  71  |   async function login(page:Page,email:string) {
  72  |     await page.goto('/login');
  73  |     await page.getByLabel('Email',{exact:true}).fill(email);
  74  |     await page.getByLabel('Пароль',{exact:true}).fill(password);
  75  |     await page.locator('form').getByRole('button',{name:'Войти',exact:true}).click();
  76  |     await expect(page).toHaveURL(origin+'/app');
  77  |   }
  78  |   async function evidence(info:TestInfo,name:string,value:unknown) {
  79  |     await writeFile(info.outputPath(name+'.json'),JSON.stringify({sourceCommit:process.env.QA_SOURCE_COMMIT,...value as object,requests,mailErrors},null,2));
  80  |   }
  81  |   return {db:storage.db,account,api,ok,login,evidence,async close(){
  82  |     clearInterval(timer);await pending;await Promise.all(contexts.map(context=>context.close()));await app.close();await storage.close();
  83  |   }};
  84  | }
  85  | 
  86  | test('FINAL-01 full UI journey, validation, responsive pages and repeat login',async({browser},info)=>{
  87  |   test.setTimeout(240_000);
  88  |   const f=await fixture(browser);
  89  |   try {
  90  |     const owner=await f.account('qaowner',true),neighbor=await f.account('qaneighbor',true);
  91  |     console.log('FINAL-01: two users registered and verified through UI');
  92  |     const a=owner.page,b=neighbor.page,dialog=a.getByRole('dialog');
  93  |     const errors:string[]=[];a.on('pageerror',error=>errors.push(error.message));
  94  |     await a.goto('/app/block');
  95  |     await a.getByRole('button',{name:/^Выбрать вуз/}).click();
  96  |     await a.getByRole('searchbox',{name:'Поиск вуза по названию'}).fill('учебный');
  97  |     await a.getByRole('button',{name:'Учебный университет · Москва'}).click();
  98  |     const label=a.getByLabel('Название или номер блока');
  99  |     await a.getByRole('button',{name:'Создать блок',exact:true}).click();
  100 |     expect(await label.evaluate((node:HTMLInputElement)=>node.validity.valueMissing)).toBe(true);
  101 |     await label.fill('Финальный QA');
  102 |     await a.getByRole('button',{name:'Создать блок',exact:true}).click();
  103 |     await expect(a.getByRole('heading',{name:'Блок Финальный QA',exact:true})).toBeVisible();
  104 |     const group=await f.ok(a,'/me/block');
  105 |     await a.goto('/app/people');
  106 |     await a.getByLabel('Имя или username').fill(neighbor.username);
  107 |     await a.getByRole('button',{name:'Найти',exact:true}).click();
  108 |     const profile=a.getByRole('article').filter({has:a.getByRole('heading',{name:neighbor.name,exact:true})});
  109 |     await profile.getByRole('button',{name:'Действия с профилем'}).click();
  110 |     await profile.getByRole('button',{name:'Пригласить в блок',exact:true}).click();
  111 |     await expect(a.locator('#prototype-toast')).toHaveText('Приглашение отправлено');
  112 |     await b.goto('/app/block');
  113 |     await b.getByRole('button',{name:'Принять',exact:true}).click();
  114 |     await expect(b.getByRole('heading',{name:'Блок Финальный QA',exact:true})).toBeVisible();
  115 |     console.log('FINAL-01: housing created and invitation accepted');
  116 |     await a.goto('/app/tasks');
  117 |     await a.getByRole('button',{name:'Новая задача',exact:true}).click();
  118 |     await dialog.getByRole('button',{name:'Сохранить',exact:true}).click();
  119 |     expect(await dialog.getByLabel('Название',{exact:true}).evaluate((node:HTMLInputElement)=>node.validity.valueMissing)).toBe(true);
  120 |     await dialog.getByLabel('Название',{exact:true}).fill('Убрать общую кухню QA');
  121 |     await dialog.getByRole('checkbox',{name:new RegExp(neighbor.username)}).check();
  122 |     await dialog.getByRole('button',{name:'Сохранить',exact:true}).click();
  123 |     await expect(a.getByRole('heading',{name:'Убрать общую кухню QA',exact:true})).toBeVisible();
  124 |     await a.goto('/app/shopping');
  125 |     await a.getByRole('button',{name:'Новый список',exact:true}).click();
  126 |     await dialog.getByLabel('Название',{exact:true}).fill('Общие покупки QA');
  127 |     await dialog.getByRole('button',{name:'Сохранить',exact:true}).click();
  128 |     await a.getByRole('button',{name:'Добавить товар',exact:true}).click();
  129 |     await dialog.getByLabel('Название товара').fill('Чай финального QA');
  130 |     const amount=dialog.getByLabel('Оценочная стоимость, ₽');
  131 |     await amount.fill('1,005');
  132 |     await dialog.getByRole('button',{name:'Сохранить',exact:true}).click();
  133 |     await expect(amount).toHaveAttribute('aria-invalid','true');
  134 |     await amount.fill('1 200,50');
  135 |     await dialog.getByRole('button',{name:'Сохранить',exact:true}).click();
  136 |     await a.getByRole('checkbox',{name:'Отметить купленным'}).click();
  137 |     await expect(a.getByRole('article').filter({hasText:'Чай финального QA'})).toHaveClass(/live-completed/);
  138 |     await a.getByRole('button',{name:'Действия с покупкой',exact:true}).click();
  139 |     await a.getByRole('button',{name:'Перенести в расходы',exact:true}).click();
  140 |     await dialog.getByLabel('Фактическая сумма, ₽').fill('1 200,50');
  141 |     await dialog.getByRole('checkbox',{name:new RegExp(neighbor.username)}).check();
  142 |     await dialog.getByRole('button',{name:'Сохранить',exact:true}).click();
  143 |     await expect(a.getByRole('link',{name:'Учтено в расходах'})).toBeVisible();
  144 |     const expense=(await f.ok(a,'/blocks/'+group.id+'/expenses'))[0];
  145 |     expect(expense.amountMinor).toBe('120050');
  146 |     console.log('FINAL-01: task and purchase saved, purchase transferred to expense');
  147 |     await a.goto('/app/chats');
  148 |     await a.getByRole('button',{name:'Чат блока',exact:true}).click();
  149 |     await a.getByLabel('Сообщение',{exact:true}).fill('Покупка сохранена, проверка QA завершена');
  150 |     await a.getByRole('button',{name:'Отправить',exact:true}).click();
  151 |     await b.goto('/app/chats');
> 152 |     await b.getByRole('button',{name:'Чат блока',exact:true}).click();
      |                                                               ^ TimeoutError: locator.click: Timeout 15000ms exceeded.
  153 |     await expect(b.getByRole('region',{name:'Переписка'})).toContainText('Покупка сохранена, проверка QA завершена');
  154 |     await b.reload();
  155 |     await expect(b.getByRole('region',{name:'Переписка'})).toContainText('Покупка сохранена, проверка QA завершена');
  156 |     await f.ok(b,'/auth/logout','POST',undefined,204);
  157 |     await f.login(b,neighbor.email);
  158 |     await b.goto('/app/tasks');
  159 |     await expect(b.getByRole('heading',{name:'Убрать общую кухню QA',exact:true})).toBeVisible();
  160 |     await b.goto('/app/expenses');
  161 |     await expect(b.getByRole('heading',{name:'Чай финального QA',exact:true})).toBeVisible();
  162 |     const layouts:unknown[]=[];
  163 |     for(const width of [390,1440]) {
  164 |       await a.setViewportSize({width,height:900});
  165 |       for(const path of ['/app','/app/block','/app/tasks','/app/tasks/calendar','/app/shopping','/app/expenses','/app/chats','/app/events','/app/notifications']) {
  166 |         await a.goto(path);await expect(a.locator('#prototype-main h1')).toBeVisible();
  167 |         const geometry=await a.evaluate(()=>({viewport:innerWidth,document:document.documentElement.scrollWidth}));
  168 |         layouts.push({width,path,...geometry});
  169 |         expect.soft(geometry.document,path+' '+width).toBeLessThanOrEqual(geometry.viewport+1);
  170 |       }
  171 |       await a.goto('/app/expenses');
  172 |       await a.screenshot({path:info.outputPath('full-journey-'+width+'.png'),fullPage:true});
  173 |     }
  174 |     expect(errors).toEqual([]);
  175 |     await f.evidence(info,'full-journey',{completed:true,expenseMinor:expense.amountMinor,layouts,pageErrors:errors,reloginPersisted:true});
  176 |   } finally {await f.close();}
  177 | });
  178 | 
  179 | test('FINAL-02 two rooms, API isolation, relocation, debt and financial history',async({browser},info)=>{
  180 |   test.setTimeout(180_000);
  181 |   const f=await fixture(browser);
  182 |   try {
  183 |     const aa=await f.account('adminqa'),bb=await f.account('residentqa'),cc=await f.account('otherqa');
  184 |     const a=aa.page,b=bb.page,c=cc.page;
  185 |     const group=await f.ok(a,'/blocks','POST',{universityId,label:'Rooms QA',kind:'block'},201);
  186 |     const base='/blocks/'+group.id;
  187 |     for(const member of [bb,cc]) {
  188 |       const invite=await f.ok(a,base+'/invitations','POST',{inviteeId:member.id},201);
  189 |       await f.ok(member.page,'/invitations/'+invite.id+'/accept','POST');
  190 |     }
  191 |     const first=await f.ok(a,base+'/rooms','POST',{label:'101'},201);
  192 |     const second=await f.ok(a,base+'/rooms','POST',{label:'102'},201);
  193 |     const move=(id:string,roomId:string)=>f.ok(a,base+'/members/'+id+'/room','PATCH',{roomId});
  194 |     await move(aa.id,first.id);await move(bb.id,first.id);await move(cc.id,second.id);
  195 |     const invalid:{path:string;status:number}[]=[];
  196 |     for(const [path,method,payload,status] of [
  197 |       [base+'/rooms','POST',{label:'  '},422],[base+'/rooms','POST',{label:'101'},409],
  198 |       [base+'/tasks','POST',{title:'',category:'general'},422],
  199 |       [base+'/tasks','POST',{title:'X',category:'general',roomId:first.id,assigneeIds:[cc.id]},422],
  200 |       [base+'/tasks?scope=invalid','GET',undefined,422],
  201 |       [base+'/expenses','POST',{title:'Bad',amountMinor:'-1',category:'QA',date:'2026-12-08',payerId:aa.id,participantIds:[bb.id]},422]
  202 |     ] as const) {
  203 |       const r=await f.api(a,path,method,payload);invalid.push({path,status:r.status});expect.soft(r.status,path).toBe(status);
  204 |     }
  205 |     expect((await f.api(b,base+'/members/'+bb.id+'/room','PATCH',{roomId:second.id})).status).toBe(403);
  206 |     const task=await f.ok(a,base+'/tasks','POST',{title:'Private task 101',category:'general',roomId:first.id,assigneeIds:[bb.id]},201);
  207 |     const sharedTask=await f.ok(a,base+'/tasks','POST',{title:'Shared task QA',category:'general'},201);
  208 |     const otherTask=await f.ok(c,base+'/tasks','POST',{title:'Private task 102',category:'general',roomId:second.id},201);
  209 |     expect((await f.api(a,'/tasks/'+otherTask.id)).status).toBe(404);
  210 |     const tomorrow=new Date(Date.now()+86400000).toISOString().slice(0,10);
  211 |     const schedule={title:'Duty 101',category:'cleaning',cadence:'daily',interval:1,localTime:'10:00',startDate:tomorrow,endDate:tomorrow,roomId:first.id,assigneeIds:[bb.id]};
  212 |     const series=await f.ok(a,base+'/task-series','POST',schedule,201);
  213 |     await f.ok(a,base+'/task-series','POST',{...schedule,title:'Shared duty',roomId:null,assigneeIds:[]},201);
  214 |     await generateDuties(f.db);
  215 |     const list=await f.ok(a,base+'/shopping-lists','POST',{title:'Private list 101',roomId:first.id},201);
  216 |     const item=await f.ok(a,'/shopping-lists/'+list.id+'/items','POST',{title:'Private product',quantity:'1',unit:'шт',assigneeId:bb.id},201);
  217 |     await f.ok(a,base+'/shopping-lists','POST',{title:'Shared list'},201);
  218 |     const charge={title:'Private expense 101',amountMinor:'1000',category:'QA',date:new Date().toISOString().slice(0,10),payerId:aa.id,participantIds:[aa.id,bb.id],roomId:first.id,operationId:randomUUID()};
  219 |     const expense=await f.ok(a,base+'/expenses','POST',charge,201);
  220 |     await f.ok(a,base+'/expenses','POST',{...charge,title:'Shared expense',roomId:null,participantIds:[aa.id,cc.id],operationId:randomUUID()},201);
  221 |     const chats=await f.ok(a,'/chats');
  222 |     const chat=chats.find((row:{kind:string})=>row.kind==='room');expect(chat).toBeTruthy();
  223 |     await f.ok(a,'/chats/'+chat.id+'/messages','POST',{body:'Private message 101',clientMessageId:randomUUID()},201);
  224 |     const privatePaths=['/tasks/'+task.id,'/tasks/'+task.id+'/history','/shopping-lists/'+list.id+'/items',
  225 |       '/shopping-lists/'+list.id+'/history','/expenses/'+expense.id,'/expenses/'+expense.id+'/history','/chats/'+chat.id+'/messages','/chats/'+chat.id+'/search?query=Private'];
  226 |     const access:unknown[]=[];
  227 |     for(const path of privatePaths) {
  228 |       const own=await f.api(b,path),other=await f.api(c,path);
  229 |       access.push({path,own:own.status,other:other.status});expect.soft(own.status,path).toBe(200);expect.soft(other.status,path).toBe(404);
  230 |     }
  231 |     for(const [path,method,payload] of [
  232 |       ['/tasks/'+task.id,'PATCH',{version:1,title:'Forbidden'}],
  233 |       ['/task-series/'+series.id,'DELETE',{version:1}],
  234 |       ['/shopping-items/'+item.id,'PATCH',{version:1,bought:true}],
  235 |       ['/expenses/'+expense.id+'/void','POST',{version:1,reason:'Forbidden'}],
  236 |       ['/chats/'+chat.id+'/messages','POST',{body:'Forbidden',clientMessageId:randomUUID()}]
  237 |     ] as const) expect.soft((await f.api(c,path,method,payload)).status,path).toBe(404);
  238 |     const nextDay=new Date(Date.now()+3*86400000).toISOString().slice(0,10);
  239 |     const calendar=await f.ok(c,base+'/calendar?from='+tomorrow+'&to='+nextDay+'&scope=all');
  240 |     expect(calendar.tasks.some((row:{seriesId:string})=>row.seriesId===series.id)).toBe(false);
  241 |     expect((await f.ok(c,base+'/task-series')).some((row:{id:string})=>row.id===series.id)).toBe(false);
  242 |     expect((await f.ok(c,base+'/shopping-lists')).some((row:{id:string})=>row.id===list.id)).toBe(false);
  243 |     expect((await f.ok(c,base+'/expenses')).some((row:{id:string})=>row.id===expense.id)).toBe(false);
  244 |     for(const [path,hidden,visible] of [
  245 |       ['/app/tasks','Private task 101','Shared task QA'],['/app/shopping','Private list 101','Shared list'],
  246 |       ['/app/expenses','Private expense 101','Shared expense'],['/app/tasks/calendar','Duty 101','Shared duty']
  247 |     ]) {
  248 |       await c.goto(path);await expect(c.locator('#prototype-main')).toContainText(visible);
  249 |       await expect(c.locator('#prototype-main')).not.toContainText(hidden);
  250 |     }
  251 |     await c.goto('/app/chats');await expect(c.getByRole('button',{name:'Чат комнаты 101',exact:true})).toHaveCount(0);
  252 |     await expect(c.getByRole('button',{name:'Чат комнаты 102',exact:true})).toBeVisible();
```