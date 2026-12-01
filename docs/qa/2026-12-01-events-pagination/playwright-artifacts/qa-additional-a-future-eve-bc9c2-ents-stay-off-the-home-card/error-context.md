# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: qa-additional.spec.ts >> a future event remains accessible after 100 past events and cancelled events stay off the home card
- Location: tests\qa-additional.spec.ts:92:1

# Error details

```
Error: expect(locator).toHaveCount(expected) failed

Locator:  locator('.live-event')
Expected: 30
Received: 20
Timeout:  5000ms

Call log:
  - Expect "toHaveCount" with timeout 5000ms
  - waiting for locator('.live-event')
    9 × locator resolved to 20 elements
      - unexpected value "20"

```

# Page snapshot

```yaml
- generic [active] [ref=e1]:
  - link "К содержимому" [ref=e2] [cursor=pointer]:
    - /url: "#prototype-main"
  - banner [ref=e3]:
    - link "Dormly — главная" [ref=e4] [cursor=pointer]:
      - /url: /app
      - img [ref=e5]
      - text: Dormly
    - link "Уведомления" [ref=e8] [cursor=pointer]:
      - /url: /app/notifications
      - img [ref=e9]
      - generic [ref=e11]: Уведомления
    - link "Профиль · paging0840aa7d15" [ref=e12] [cursor=pointer]:
      - /url: /app/profile
      - generic [ref=e13]: P
  - generic [ref=e14]:
    - navigation "Разделы Dormly" [ref=e15]:
      - link "Главная" [ref=e16] [cursor=pointer]:
        - /url: /app
      - link "Мой блок" [ref=e17] [cursor=pointer]:
        - /url: /app/block
      - generic [ref=e18]:
        - heading "Быт" [level=2] [ref=e19]
        - link "Задачи" [ref=e20] [cursor=pointer]:
          - /url: /app/tasks
        - link "Дежурства" [ref=e21] [cursor=pointer]:
          - /url: /app/tasks/calendar
        - link "Покупки" [ref=e22] [cursor=pointer]:
          - /url: /app/shopping
        - link "Расходы" [ref=e23] [cursor=pointer]:
          - /url: /app/expenses
      - generic [ref=e24]:
        - heading "Общение" [level=2] [ref=e25]
        - link "Чаты" [ref=e26] [cursor=pointer]:
          - /url: /app/chats
        - link "Мероприятия" [ref=e27] [cursor=pointer]:
          - /url: /app/events
        - link "Студенты" [ref=e28] [cursor=pointer]:
          - /url: /app/people
    - main [ref=e29]:
      - generic [ref=e30]:
        - heading "Мероприятия" [level=1] [ref=e32]
        - button "Создать мероприятие" [ref=e34] [cursor=pointer]
      - group "Представление мероприятий" [ref=e35]:
        - button "Все мероприятия" [pressed] [ref=e36] [cursor=pointer]
        - button "Мои мероприятия" [ref=e37] [cursor=pointer]
        - button "Фильтры" [ref=e38] [cursor=pointer]
      - generic [ref=e39]:
        - article "Прошлая встреча 100" [ref=e40]:
          - time [ref=e42]: 23 августа в 16:34 UTC+0
          - heading "Прошлая встреча 100" [level=2] [ref=e43]
          - paragraph [ref=e44]: Зал
          - paragraph [ref=e45]: Вы организатор
          - paragraph [ref=e46]: Встреча · Все аккаунты Dormly
          - paragraph [ref=e47]: 0 участников
          - generic [ref=e48]: Регистрация закрыта
          - group [ref=e49]:
            - generic "Описание" [ref=e50] [cursor=pointer]
          - group [ref=e52]:
            - button "Действия с мероприятием" [ref=e53] [cursor=pointer]:
              - img [ref=e54]
        - article "Прошлая встреча 99" [ref=e55]:
          - time [ref=e57]: 24 августа в 16:34 UTC+0
          - heading "Прошлая встреча 99" [level=2] [ref=e58]
          - paragraph [ref=e59]: Зал
          - paragraph [ref=e60]: Вы организатор
          - paragraph [ref=e61]: Встреча · Все аккаунты Dormly
          - paragraph [ref=e62]: 0 участников
          - generic [ref=e63]: Регистрация закрыта
          - group [ref=e64]:
            - generic "Описание" [ref=e65] [cursor=pointer]
          - group [ref=e67]:
            - button "Действия с мероприятием" [ref=e68] [cursor=pointer]:
              - img [ref=e69]
        - article "Прошлая встреча 98" [ref=e70]:
          - time [ref=e72]: 25 августа в 16:34 UTC+0
          - heading "Прошлая встреча 98" [level=2] [ref=e73]
          - paragraph [ref=e74]: Зал
          - paragraph [ref=e75]: Вы организатор
          - paragraph [ref=e76]: Встреча · Все аккаунты Dormly
          - paragraph [ref=e77]: 0 участников
          - generic [ref=e78]: Регистрация закрыта
          - group [ref=e79]:
            - generic "Описание" [ref=e80] [cursor=pointer]
          - group [ref=e82]:
            - button "Действия с мероприятием" [ref=e83] [cursor=pointer]:
              - img [ref=e84]
        - article "Прошлая встреча 97" [ref=e85]:
          - time [ref=e87]: 26 августа в 16:34 UTC+0
          - heading "Прошлая встреча 97" [level=2] [ref=e88]
          - paragraph [ref=e89]: Зал
          - paragraph [ref=e90]: Вы организатор
          - paragraph [ref=e91]: Встреча · Все аккаунты Dormly
          - paragraph [ref=e92]: 0 участников
          - generic [ref=e93]: Регистрация закрыта
          - group [ref=e94]:
            - generic "Описание" [ref=e95] [cursor=pointer]
          - group [ref=e97]:
            - button "Действия с мероприятием" [ref=e98] [cursor=pointer]:
              - img [ref=e99]
        - article "Прошлая встреча 96" [ref=e100]:
          - time [ref=e102]: 27 августа в 16:34 UTC+0
          - heading "Прошлая встреча 96" [level=2] [ref=e103]
          - paragraph [ref=e104]: Зал
          - paragraph [ref=e105]: Вы организатор
          - paragraph [ref=e106]: Встреча · Все аккаунты Dormly
          - paragraph [ref=e107]: 0 участников
          - generic [ref=e108]: Регистрация закрыта
          - group [ref=e109]:
            - generic "Описание" [ref=e110] [cursor=pointer]
          - group [ref=e112]:
            - button "Действия с мероприятием" [ref=e113] [cursor=pointer]:
              - img [ref=e114]
        - article "Прошлая встреча 95" [ref=e115]:
          - time [ref=e117]: 28 августа в 16:34 UTC+0
          - heading "Прошлая встреча 95" [level=2] [ref=e118]
          - paragraph [ref=e119]: Зал
          - paragraph [ref=e120]: Вы организатор
          - paragraph [ref=e121]: Встреча · Все аккаунты Dormly
          - paragraph [ref=e122]: 0 участников
          - generic [ref=e123]: Регистрация закрыта
          - group [ref=e124]:
            - generic "Описание" [ref=e125] [cursor=pointer]
          - group [ref=e127]:
            - button "Действия с мероприятием" [ref=e128] [cursor=pointer]:
              - img [ref=e129]
        - article "Прошлая встреча 94" [ref=e130]:
          - time [ref=e132]: 29 августа в 16:34 UTC+0
          - heading "Прошлая встреча 94" [level=2] [ref=e133]
          - paragraph [ref=e134]: Зал
          - paragraph [ref=e135]: Вы организатор
          - paragraph [ref=e136]: Встреча · Все аккаунты Dormly
          - paragraph [ref=e137]: 0 участников
          - generic [ref=e138]: Регистрация закрыта
          - group [ref=e139]:
            - generic "Описание" [ref=e140] [cursor=pointer]
          - group [ref=e142]:
            - button "Действия с мероприятием" [ref=e143] [cursor=pointer]:
              - img [ref=e144]
        - article "Прошлая встреча 93" [ref=e145]:
          - time [ref=e147]: 30 августа в 16:34 UTC+0
          - heading "Прошлая встреча 93" [level=2] [ref=e148]
          - paragraph [ref=e149]: Зал
          - paragraph [ref=e150]: Вы организатор
          - paragraph [ref=e151]: Встреча · Все аккаунты Dormly
          - paragraph [ref=e152]: 0 участников
          - generic [ref=e153]: Регистрация закрыта
          - group [ref=e154]:
            - generic "Описание" [ref=e155] [cursor=pointer]
          - group [ref=e157]:
            - button "Действия с мероприятием" [ref=e158] [cursor=pointer]:
              - img [ref=e159]
        - article "Прошлая встреча 92" [ref=e160]:
          - time [ref=e162]: 31 августа в 16:34 UTC+0
          - heading "Прошлая встреча 92" [level=2] [ref=e163]
          - paragraph [ref=e164]: Зал
          - paragraph [ref=e165]: Вы организатор
          - paragraph [ref=e166]: Встреча · Все аккаунты Dormly
          - paragraph [ref=e167]: 0 участников
          - generic [ref=e168]: Регистрация закрыта
          - group [ref=e169]:
            - generic "Описание" [ref=e170] [cursor=pointer]
          - group [ref=e172]:
            - button "Действия с мероприятием" [ref=e173] [cursor=pointer]:
              - img [ref=e174]
        - article "Прошлая встреча 91" [ref=e175]:
          - time [ref=e177]: 1 сентября в 16:34 UTC+0
          - heading "Прошлая встреча 91" [level=2] [ref=e178]
          - paragraph [ref=e179]: Зал
          - paragraph [ref=e180]: Вы организатор
          - paragraph [ref=e181]: Встреча · Все аккаунты Dormly
          - paragraph [ref=e182]: 0 участников
          - generic [ref=e183]: Регистрация закрыта
          - group [ref=e184]:
            - generic "Описание" [ref=e185] [cursor=pointer]
          - group [ref=e187]:
            - button "Действия с мероприятием" [ref=e188] [cursor=pointer]:
              - img [ref=e189]
        - article "Прошлая встреча 90" [ref=e190]:
          - time [ref=e192]: 2 сентября в 16:34 UTC+0
          - heading "Прошлая встреча 90" [level=2] [ref=e193]
          - paragraph [ref=e194]: Зал
          - paragraph [ref=e195]: Вы организатор
          - paragraph [ref=e196]: Встреча · Все аккаунты Dormly
          - paragraph [ref=e197]: 0 участников
          - generic [ref=e198]: Регистрация закрыта
          - group [ref=e199]:
            - generic "Описание" [ref=e200] [cursor=pointer]
          - group [ref=e202]:
            - button "Действия с мероприятием" [ref=e203] [cursor=pointer]:
              - img [ref=e204]
        - article "Прошлая встреча 89" [ref=e205]:
          - time [ref=e207]: 3 сентября в 16:34 UTC+0
          - heading "Прошлая встреча 89" [level=2] [ref=e208]
          - paragraph [ref=e209]: Зал
          - paragraph [ref=e210]: Вы организатор
          - paragraph [ref=e211]: Встреча · Все аккаунты Dormly
          - paragraph [ref=e212]: 0 участников
          - generic [ref=e213]: Регистрация закрыта
          - group [ref=e214]:
            - generic "Описание" [ref=e215] [cursor=pointer]
          - group [ref=e217]:
            - button "Действия с мероприятием" [ref=e218] [cursor=pointer]:
              - img [ref=e219]
        - article "Прошлая встреча 88" [ref=e220]:
          - time [ref=e222]: 4 сентября в 16:34 UTC+0
          - heading "Прошлая встреча 88" [level=2] [ref=e223]
          - paragraph [ref=e224]: Зал
          - paragraph [ref=e225]: Вы организатор
          - paragraph [ref=e226]: Встреча · Все аккаунты Dormly
          - paragraph [ref=e227]: 0 участников
          - generic [ref=e228]: Регистрация закрыта
          - group [ref=e229]:
            - generic "Описание" [ref=e230] [cursor=pointer]
          - group [ref=e232]:
            - button "Действия с мероприятием" [ref=e233] [cursor=pointer]:
              - img [ref=e234]
        - article "Прошлая встреча 87" [ref=e235]:
          - time [ref=e237]: 5 сентября в 16:34 UTC+0
          - heading "Прошлая встреча 87" [level=2] [ref=e238]
          - paragraph [ref=e239]: Зал
          - paragraph [ref=e240]: Вы организатор
          - paragraph [ref=e241]: Встреча · Все аккаунты Dormly
          - paragraph [ref=e242]: 0 участников
          - generic [ref=e243]: Регистрация закрыта
          - group [ref=e244]:
            - generic "Описание" [ref=e245] [cursor=pointer]
          - group [ref=e247]:
            - button "Действия с мероприятием" [ref=e248] [cursor=pointer]:
              - img [ref=e249]
        - article "Прошлая встреча 86" [ref=e250]:
          - time [ref=e252]: 6 сентября в 16:34 UTC+0
          - heading "Прошлая встреча 86" [level=2] [ref=e253]
          - paragraph [ref=e254]: Зал
          - paragraph [ref=e255]: Вы организатор
          - paragraph [ref=e256]: Встреча · Все аккаунты Dormly
          - paragraph [ref=e257]: 0 участников
          - generic [ref=e258]: Регистрация закрыта
          - group [ref=e259]:
            - generic "Описание" [ref=e260] [cursor=pointer]
          - group [ref=e262]:
            - button "Действия с мероприятием" [ref=e263] [cursor=pointer]:
              - img [ref=e264]
        - article "Прошлая встреча 85" [ref=e265]:
          - time [ref=e267]: 7 сентября в 16:34 UTC+0
          - heading "Прошлая встреча 85" [level=2] [ref=e268]
          - paragraph [ref=e269]: Зал
          - paragraph [ref=e270]: Вы организатор
          - paragraph [ref=e271]: Встреча · Все аккаунты Dormly
          - paragraph [ref=e272]: 0 участников
          - generic [ref=e273]: Регистрация закрыта
          - group [ref=e274]:
            - generic "Описание" [ref=e275] [cursor=pointer]
          - group [ref=e277]:
            - button "Действия с мероприятием" [ref=e278] [cursor=pointer]:
              - img [ref=e279]
        - article "Прошлая встреча 84" [ref=e280]:
          - time [ref=e282]: 8 сентября в 16:34 UTC+0
          - heading "Прошлая встреча 84" [level=2] [ref=e283]
          - paragraph [ref=e284]: Зал
          - paragraph [ref=e285]: Вы организатор
          - paragraph [ref=e286]: Встреча · Все аккаунты Dormly
          - paragraph [ref=e287]: 0 участников
          - generic [ref=e288]: Регистрация закрыта
          - group [ref=e289]:
            - generic "Описание" [ref=e290] [cursor=pointer]
          - group [ref=e292]:
            - button "Действия с мероприятием" [ref=e293] [cursor=pointer]:
              - img [ref=e294]
        - article "Прошлая встреча 83" [ref=e295]:
          - time [ref=e297]: 9 сентября в 16:34 UTC+0
          - heading "Прошлая встреча 83" [level=2] [ref=e298]
          - paragraph [ref=e299]: Зал
          - paragraph [ref=e300]: Вы организатор
          - paragraph [ref=e301]: Встреча · Все аккаунты Dormly
          - paragraph [ref=e302]: 0 участников
          - generic [ref=e303]: Регистрация закрыта
          - group [ref=e304]:
            - generic "Описание" [ref=e305] [cursor=pointer]
          - group [ref=e307]:
            - button "Действия с мероприятием" [ref=e308] [cursor=pointer]:
              - img [ref=e309]
        - article "Прошлая встреча 82" [ref=e310]:
          - time [ref=e312]: 10 сентября в 16:34 UTC+0
          - heading "Прошлая встреча 82" [level=2] [ref=e313]
          - paragraph [ref=e314]: Зал
          - paragraph [ref=e315]: Вы организатор
          - paragraph [ref=e316]: Встреча · Все аккаунты Dormly
          - paragraph [ref=e317]: 0 участников
          - generic [ref=e318]: Регистрация закрыта
          - group [ref=e319]:
            - generic "Описание" [ref=e320] [cursor=pointer]
          - group [ref=e322]:
            - button "Действия с мероприятием" [ref=e323] [cursor=pointer]:
              - img [ref=e324]
        - article "Прошлая встреча 81" [ref=e325]:
          - time [ref=e327]: 11 сентября в 16:34 UTC+0
          - heading "Прошлая встреча 81" [level=2] [ref=e328]
          - paragraph [ref=e329]: Зал
          - paragraph [ref=e330]: Вы организатор
          - paragraph [ref=e331]: Встреча · Все аккаунты Dormly
          - paragraph [ref=e332]: 0 участников
          - generic [ref=e333]: Регистрация закрыта
          - group [ref=e334]:
            - generic "Описание" [ref=e335] [cursor=pointer]
          - group [ref=e337]:
            - button "Действия с мероприятием" [ref=e338] [cursor=pointer]:
              - img [ref=e339]
      - status [ref=e340]: "Показано мероприятий: 20"
      - button "Показать ещё 10" [ref=e341] [cursor=pointer]
  - contentinfo [ref=e342]:
    - link "Dormly" [ref=e343] [cursor=pointer]:
      - /url: /app
    - paragraph [ref=e344]: Уют — это когда вместе
    - generic [ref=e345]: Аккаунты, блоки и общие дела
  - status
```

# Test source

```ts
  18  |       headers['x-csrf-token']=(await (await page.request.get(origin+'/api/v1/auth/csrf')).json()).data.token;
  19  |       headers['idempotency-key']=randomUUID();
  20  |     }
  21  |     const response=await page.request.fetch(origin+'/api/v1'+path,{method,headers,data:body});
  22  |     return {status:response.status(),body:response.status()===204?null:await response.json()};
  23  |   }
  24  |   const name='paging'+randomBytes(5).toString('hex'),email=name+'@example.test';
  25  |   const {rows:[user]}=await storage.db.query(`INSERT INTO users(name,username,username_key,email,email_key,password_hash,email_verified_at)
  26  |     VALUES($1,$1,$1,$2,$2,$3,now()) RETURNING id`,[name,email,await hash(password)]);
  27  |   await storage.db.query('INSERT INTO user_profiles(user_id) VALUES($1)',[user.id]);
  28  |   expect((await api('/auth/login','POST',{email,password})).status).toBe(200);
  29  |   return {db:storage.db,userId:user.id,api,async close(){await app.close();await storage.close();}};
  30  | }
  31  | 
  32  | test('events load in tens, preserve filters and can retry a failed next page',async({page},testInfo)=>{
  33  |   const f=await fixture(page);
  34  |   const errors:string[]=[];
  35  |   page.on('pageerror',error=>errors.push(error.message));
  36  |   try {
  37  |     await f.db.query(`INSERT INTO events(organizer_id,title,description,starts_at,timezone,venue,type,visibility)
  38  |       SELECT $1,'Встреча '||n,'QA',date_trunc('second',now())+interval '2 days'+n*interval '1 microsecond','UTC','Зал',
  39  |         CASE WHEN n<=20 THEN 'Встреча' ELSE 'Спорт' END,'platform' FROM generate_series(1,26) n`,[f.userId]);
  40  |     const ids:string[]=[];
  41  |     let cursor:string|null=null;
  42  |     const sizes:number[]=[];
  43  |     do {
  44  |       const result=await f.api('/events'+(cursor?'?cursor='+encodeURIComponent(cursor):''));
  45  |       expect(result.status).toBe(200);
  46  |       sizes.push(result.body.data.length);
  47  |       ids.push(...result.body.data.map((row:{id:string})=>row.id));
  48  |       cursor=result.body.meta.nextCursor;
  49  |     } while(cursor);
  50  |     expect(sizes).toEqual([10,10,6]);
  51  |     expect(new Set(ids).size).toBe(26);
  52  |     expect((await f.api('/events?cursor=invalid')).status).toBe(422);
  53  |     expect((await f.api('/events?limit=0')).status).toBe(422);
  54  |     expect((await f.api('/events?type='+encodeURIComponent('Спорт'))).body.data).toHaveLength(6);
  55  |     await page.setViewportSize({width:390,height:900});
  56  |     await page.goto(origin+'/app/events');
  57  |     const cards=page.locator('.live-event');
  58  |     const more=page.getByRole('button',{name:'Показать ещё 10',exact:true});
  59  |     await expect(cards).toHaveCount(10);
  60  |     await page.route('**/api/v1/events?**',route=>new URL(route.request().url()).searchParams.has('cursor')
  61  |       ?route.fulfill({status:503,json:{error:{code:'QA_UNAVAILABLE',message:'Тестовый сбой страницы'}}}):route.continue());
  62  |     await more.click();
  63  |     await expect(cards).toHaveCount(10);
  64  |     await expect(page.getByText('Тестовый сбой страницы',{exact:true})).toBeVisible();
  65  |     await page.unroute('**/api/v1/events?**');
  66  |     await more.focus();
  67  |     await page.keyboard.press('Enter');
  68  |     await expect(cards).toHaveCount(20);
  69  |     await expect(cards.nth(10).getByRole('heading')).toBeFocused();
  70  |     await more.click();
  71  |     await expect(cards).toHaveCount(26);
  72  |     await expect(more).toHaveCount(0);
  73  |     expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  74  |     await page.screenshot({path:testInfo.outputPath('events-expanded-mobile.png'),fullPage:true});
  75  |     await page.getByRole('button',{name:'Фильтры',exact:true}).click();
  76  |     await page.getByLabel('Тип мероприятия',{exact:true}).selectOption('Спорт');
  77  |     await page.getByRole('button',{name:'Применить',exact:true}).click();
  78  |     await expect(cards).toHaveCount(6);
  79  |     await expect(more).toHaveCount(0);
  80  |     await page.getByRole('button',{name:'Сбросить',exact:true}).click();
  81  |     await expect(cards).toHaveCount(10);
  82  |     await more.click();
  83  |     await expect(cards).toHaveCount(20);
  84  |     await page.getByRole('button',{name:'Мои мероприятия',exact:true}).click();
  85  |     await expect(cards).toHaveCount(10);
  86  |     expect(errors).toEqual([]);
  87  |     await writeFile(testInfo.outputPath('pagination-observation.json'),JSON.stringify({sizes,uniqueIds:new Set(ids).size,
  88  |       uiCounts:[10,20,26],filterCount:6,resetCount:10,failedPageRetained:true,keyboardFocus:true,mobileOverflow:false,errors},null,2));
  89  |   } finally {await f.close();}
  90  | });
  91  | 
  92  | test('a future event remains accessible after 100 past events and cancelled events stay off the home card',async({page},testInfo)=>{
  93  |   const f=await fixture(page);
  94  |   try {
  95  |     await f.db.query(`INSERT INTO events(organizer_id,title,description,starts_at,timezone,venue,type,visibility)
  96  |       SELECT $1,'Прошлая встреча '||n,'QA',now()-n*interval '1 day','UTC','Зал','Встреча','platform' FROM generate_series(1,100) n`,[f.userId]);
  97  |     await f.db.query(`INSERT INTO events(organizer_id,title,description,starts_at,timezone,venue,type,visibility,cancelled_at)
  98  |       VALUES($1,'Отменённая встреча','QA',now()+interval '1 hour','UTC','Зал','Встреча','platform',now())`,[f.userId]);
  99  |     const {rows:[future]}=await f.db.query(`INSERT INTO events(organizer_id,title,description,starts_at,timezone,venue,type,visibility)
  100 |       VALUES($1,'Будущая встреча QA','QA',now()+interval '1 day','UTC','Зал','Встреча','platform') RETURNING id`,[f.userId]);
  101 |     for(const route of ['/events','/me/events']) {
  102 |       const response=await f.api(route+'?upcoming=true&limit=2');
  103 |       expect(response.status).toBe(200);
  104 |       expect(response.body.data.map((row:{id:string})=>row.id)).toEqual([future.id]);
  105 |     }
  106 |     await page.goto(origin+'/app');
  107 |     const home=page.locator('[data-home-card=events]');
  108 |     await expect(home.getByText('Будущая встреча QA',{exact:true})).toBeVisible();
  109 |     await expect(home.getByText('Отменённая встреча',{exact:true})).toHaveCount(0);
  110 |     await page.screenshot({path:testInfo.outputPath('events-history-home-fixed.png')});
  111 |     await page.goto(origin+'/app/events');
  112 |     const cards=page.locator('.live-event');
  113 |     await expect(cards).toHaveCount(10);
  114 |     const counts=[10];
  115 |     for(let i=1;i<=10;i++) {
  116 |       await page.getByRole('button',{name:'Показать ещё 10',exact:true}).click();
  117 |       const count=Math.min((i+1)*10,102);
> 118 |       await expect(cards).toHaveCount(count);
      |                           ^ Error: expect(locator).toHaveCount(expected) failed
  119 |       counts.push(count);
  120 |     }
  121 |     await expect(page.getByRole('heading',{name:'Будущая встреча QA',exact:true})).toBeVisible();
  122 |     await expect(page.getByRole('button',{name:'Показать ещё 10',exact:true})).toHaveCount(0);
  123 |     expect(new Set(await cards.evaluateAll(nodes=>nodes.map(node=>node.getAttribute('data-event-id')))).size).toBe(102);
  124 |     await writeFile(testInfo.outputPath('events-history-fixed.json'),JSON.stringify({sourceCommit:process.env.QA_SOURCE_COMMIT,
  125 |       past:100,upcoming:1,cancelled:1,counts,futureInHome:true,futureInList:true,uniqueCards:102},null,2));
  126 |   } finally {await f.close();}
  127 | });
  128 | 
```