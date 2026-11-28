# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: qa-extra.spec.ts >> LIVE-RUB-01: shopping accepts grouped rubles according to UX criterion 07
- Location: tests\qa-extra.spec.ts:19:1

# Error details

```
Error: UX criterion 07 requires accepting 1 200,50

expect(received).toBe(expected) // Object.is equality

Expected: true
Received: false
```

# Page snapshot

```yaml
- generic [ref=e1]:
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
    - link "Профиль · QA" [ref=e12] [cursor=pointer]:
      - /url: /app/profile
      - generic [ref=e13]: Q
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
        - generic [ref=e31]:
          - heading "Покупки" [level=1] [ref=e32]
          - paragraph [ref=e33]: Блок QA-4e8f270e21
        - button "Добавить товар" [ref=e35] [cursor=pointer]
      - generic "Списки покупок" [ref=e36]:
        - button "QA рубли" [pressed] [ref=e37] [cursor=pointer]
        - group [ref=e38]:
          - button "Управление списками" [ref=e39] [cursor=pointer]:
            - img [ref=e40]
      - generic [ref=e41]:
        - heading "Нужно купить" [level=2] [ref=e42]
        - article [ref=e43]:
          - checkbox "Отметить купленным" [ref=e44] [cursor=pointer]
          - generic [ref=e45]:
            - heading "Контроль без пробела" [level=3] [ref=e46]
            - paragraph [ref=e47]: 1 шт · 1 200,50 ₽ · Без назначения
          - group [ref=e48]:
            - button "Действия с покупкой" [ref=e49] [cursor=pointer]:
              - img [ref=e50]
      - generic [ref=e51]:
        - heading "Куплено" [level=2] [ref=e52]
        - paragraph [ref=e53]: Покупок пока нет
  - contentinfo [ref=e54]:
    - link "Dormly" [ref=e55] [cursor=pointer]:
      - /url: /app
    - paragraph [ref=e56]: Уют — это когда вместе
    - generic [ref=e57]: Аккаунты, блоки и общие дела
  - status: Изменения сохранены
  - dialog "Добавить товар" [ref=e58]:
    - generic [ref=e59]:
      - generic [ref=e60]:
        - heading "Добавить товар" [level=2] [ref=e62]
        - button "Закрыть форму" [ref=e63] [cursor=pointer]: ×
      - generic [ref=e64]:
        - generic [ref=e65]: Название товара
        - textbox "Название товара" [ref=e66]: Сумма с пробелом
      - generic [ref=e67]:
        - generic [ref=e68]: Количество
        - textbox "Количество" [ref=e69]: "1"
      - generic [ref=e70]:
        - generic [ref=e71]: Единица
        - textbox "Единица" [ref=e72]: шт
      - generic [ref=e73]:
        - generic [ref=e74]: Оценочная стоимость, ₽
        - textbox "Оценочная стоимость, ₽" [active] [ref=e75]: 1 200,50
      - generic [ref=e76]:
        - generic [ref=e77]: Ответственный
        - combobox "Ответственный" [ref=e78]:
          - option "Без назначения" [selected]
          - option "QA · @qa4e8f270e21"
      - button "Сохранить" [ref=e79] [cursor=pointer]
```

# Test source

```ts
  1  | // Copied into the disposable checkout by run_platform_checks.py.
  2  | // Real UI regression for UX acceptance criterion 07; no application mocks.
  3  | import {test,expect,type Page} from '@playwright/test';
  4  | import {randomBytes,randomUUID} from 'node:crypto';
  5  | import {writeFile} from 'node:fs/promises';
  6  | import {mailLink,password} from './helpers.ts';
  7  | 
  8  | const origin='http://127.0.0.1:3211';
  9  | async function api(page:Page,path:string,method='GET',body?:unknown) {
  10 |   const headers:Record<string,string>={origin};
  11 |   if(method!=='GET') {
  12 |     headers['x-csrf-token']=(await (await page.request.get(origin+'/api/v1/auth/csrf')).json()).data.token;
  13 |     headers['idempotency-key']=randomUUID();
  14 |   }
  15 |   const response=await page.request.fetch(origin+'/api/v1'+path,{method,headers,data:body});
  16 |   return {status:response.status(),body:response.status()===204?null:await response.json()};
  17 | }
  18 | 
  19 | test('LIVE-RUB-01: shopping accepts grouped rubles according to UX criterion 07',async({page},testInfo)=>{
  20 |   const tag=randomBytes(5).toString('hex'),email='qa'+tag+'@example.test';
  21 |   expect((await api(page,'/auth/register','POST',{username:'qa'+tag,email,password,name:'QA'})).status).toBe(201);
  22 |   const verify=new URL(await mailLink(email,'verify-email'));
  23 |   expect((await api(page,'/auth/email/verify','POST',{token:new URLSearchParams(verify.hash.slice(1)).get('token')})).status).toBe(204);
  24 |   expect((await api(page,'/auth/login','POST',{email,password})).status).toBe(200);
  25 |   const block=await api(page,'/blocks','POST',{floorId:'10000000-0000-4000-8000-000000000003',label:'QA-'+tag});
  26 |   expect(block.status).toBe(201);
  27 |   const list=await api(page,'/blocks/'+block.body.data.id+'/shopping-lists','POST',{title:'QA рубли'});
  28 |   expect(list.status).toBe(201);
  29 |   const route='/shopping-lists/'+list.body.data.id+'/items';
  30 |   await page.goto('/app/shopping');
  31 |   const dialog=page.getByRole('dialog');
  32 |   // Successful control through the same form and server, before the grouped input.
  33 |   await page.getByRole('button',{name:'Добавить товар'}).click();
  34 |   await dialog.getByLabel('Название товара').fill('Контроль без пробела');
  35 |   await dialog.getByLabel('Оценочная стоимость, ₽').fill('1200,50');
  36 |   await dialog.getByRole('button',{name:'Сохранить'}).click();
  37 |   await expect(page.getByRole('heading',{name:'Контроль без пробела'})).toBeVisible();
  38 |   const control=await api(page,route);
  39 |   expect(control.body.data[0].estimatedMinor).toBe('120050');
  40 | 
  41 |   await page.getByRole('button',{name:'Добавить товар'}).click();
  42 |   await dialog.getByLabel('Название товара').fill('Сумма с пробелом');
  43 |   const amount=dialog.getByLabel('Оценочная стоимость, ₽');
  44 |   await amount.fill('1 200,50');
  45 |   const validity=await amount.evaluate((el:HTMLInputElement)=>({valid:el.validity.valid,patternMismatch:el.validity.patternMismatch,pattern:el.pattern}));
  46 |   await dialog.getByRole('button',{name:'Сохранить'}).click();
  47 |   const after=await api(page,route);
  48 |   const observed={sourceCommit:'e78a1630c535cdae9fd5cead45f31f3d45348ea7',scenario:'LIVE-RUB-01',
  49 |     input:'1 200,50',expectedMinor:'120050',controlMinor:control.body.data[0].estimatedMinor,
  50 |     validity,dialogStillOpen:await dialog.isVisible(),retainedInput:await amount.inputValue(),itemCount:after.body.data.length};
  51 |   const file=testInfo.outputPath('grouped-rubles-observation.json');
  52 |   await writeFile(file,JSON.stringify(observed,null,2));
  53 |   await testInfo.attach('grouped-rubles-observation',{path:file,contentType:'application/json'});
  54 |   await page.screenshot({path:testInfo.outputPath('grouped-rubles.png'),fullPage:true});
> 55 |   expect(validity.valid,'UX criterion 07 requires accepting 1 200,50').toBe(true);
     |                                                                        ^ Error: UX criterion 07 requires accepting 1 200,50
  56 |   expect(after.body.data.some((item:{title:string;estimatedMinor:string})=>item.title==='Сумма с пробелом'&&item.estimatedMinor==='120050')).toBe(true);
  57 | });
  58 | 
```