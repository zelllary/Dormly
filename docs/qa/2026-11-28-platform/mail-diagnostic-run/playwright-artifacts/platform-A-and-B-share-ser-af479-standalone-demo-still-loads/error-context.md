# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: platform.spec.ts >> A and B share server tasks, C has no access, standalone demo still loads
- Location: tests\platform.spec.ts:5:1

# Error details

```
Error: Test message was not delivered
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
    - link "Профиль · anna" [ref=e12] [cursor=pointer]:
      - /url: /app/profile
      - generic [ref=e13]: A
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
      - heading "Мой блок" [level=1] [ref=e32]
      - generic [ref=e34]:
        - heading "Блок A-5a3be52882" [level=2] [ref=e35]
        - paragraph [ref=e36]:
          - text: Учебное общежитие · Этаж 3
          - generic [ref=e37]: Администратор
        - link "Общие задачи" [ref=e38] [cursor=pointer]:
          - /url: /app/tasks
        - link "Календарь дежурств" [ref=e39] [cursor=pointer]:
          - /url: /app/tasks/calendar
      - generic [ref=e40]:
        - generic [ref=e41]:
          - heading "Участники" [level=2] [ref=e42]
          - article [ref=e43]:
            - generic [ref=e44]: A
            - generic [ref=e45]:
              - heading "anna" [level=3] [ref=e46]
              - paragraph [ref=e47]: "@anna5a3be52882 · Вы · Администратор"
        - generic [ref=e48]:
          - heading "Приглашения" [level=2] [ref=e49]
          - paragraph [ref=e50]: Приглашений пока нет
        - generic [ref=e51]:
          - heading "Заявки" [level=2] [ref=e52]
          - paragraph [ref=e53]: Новых заявок нет
        - generic [ref=e54]:
          - heading "Управление блоком" [level=2] [ref=e55]
          - generic [ref=e56]:
            - generic [ref=e57]:
              - paragraph [ref=e58]: Код для заявки
              - code [ref=e59]: 0e47da73-2ccb-4c5b-b59b-de56601d1c40
            - group [ref=e60]:
              - button "Действия блока" [ref=e61] [cursor=pointer]:
                - img [ref=e62]
      - alert
  - contentinfo [ref=e63]:
    - link "Dormly" [ref=e64] [cursor=pointer]:
      - /url: /app
    - paragraph [ref=e65]: Уют — это когда вместе
    - generic [ref=e66]: Аккаунты, блоки и общие дела
  - status: Блок создан
```

# Test source

```ts
  1  | import assert from 'node:assert/strict';
  2  | import { setTimeout as wait } from 'node:timers/promises';
  3  | 
  4  | export const password = 'Dormly test password 17';
  5  | export async function mailLink(email:string,kind:'verify-email'|'reset-password',mail='http://127.0.0.1:18025') {
  6  |   for (let attempt=0;attempt<40;attempt++) {
  7  |     const response=await fetch(mail+'/api/v1/search?query='+encodeURIComponent('to:'+email));
  8  |     const {messages}=await response.json();
  9  |     for (const item of messages??[]) {
  10 |       const message=await (await fetch(mail+'/api/v1/message/'+item.ID)).json();
  11 |       const found=String(message.Text??'').match(new RegExp('https?://[^\\s]+/'+kind+'#token=[A-Za-z0-9_-]{43}'));
  12 |       if (found) return found[0];
  13 |     }
  14 |     await wait(250);
  15 |   }
  16 |   // QA-only failure diagnostics. Do not print message bodies, tokens or secrets.
  17 |   try {
  18 |     const sent=await (await fetch(mail+'/api/v1/messages')).json();
  19 |     const matches=(sent.messages??[]).filter((item:any)=>(item.To??[]).some((to:any)=>String(to.Address).toLowerCase()===email.toLowerCase()));
  20 |     const pg=(await import('pg')).default;
  21 |     const diagnosticsDb=new pg.Pool({connectionString:process.env.TEST_DATABASE_URL});
  22 |     const jobs=[];
  23 |     try {
  24 |       const schemas=await diagnosticsDb.query("SELECT schema_name FROM information_schema.schemata WHERE schema_name LIKE 'test_%'");
  25 |       for(const row of schemas.rows) {
  26 |         const schema=row.schema_name;
  27 |         if(!/^test_[a-f0-9]{16}$/.test(schema)) continue;
  28 |         const found=await diagnosticsDb.query(`SELECT j.kind,j.status,j.attempts,j.available_at,j.lease_until FROM "${schema}".jobs j JOIN "${schema}".users u ON u.id=j.recipient_id WHERE u.email_key=$1`,[email.toLowerCase()]);
  29 |         jobs.push(...found.rows);
  30 |       }
  31 |     } finally {await diagnosticsDb.end();}
  32 |     console.error('QA_MAIL_TIMEOUT_DIAGNOSTICS',JSON.stringify({email,matchedMailpitMessages:matches.length,jobs}));
  33 |   } catch {console.error('QA_MAIL_DIAGNOSTICS_UNAVAILABLE');}
  34 | 
> 35 |   throw new Error('Test message was not delivered');
     |         ^ Error: Test message was not delivered
  36 | }
  37 | 
  38 | export function browserless(origin:string) {
  39 |   const cookies=new Map<string,string>();
  40 |   async function send(path:string,method='GET',body?:unknown,extra:Record<string,string>={}) {
  41 |     const headers:Record<string,string>={ cookie:[...cookies].map(([key,value])=>key+'='+value).join('; '),origin,...extra };
  42 |     if (body!==undefined) headers['content-type']='application/json';
  43 |     const response=await fetch(origin+'/api/v1'+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
  44 |     for (const header of response.headers.getSetCookie()) {
  45 |       const [name,value]=header.split(';',1)[0].split('=');
  46 |       if (value) cookies.set(name,value); else cookies.delete(name);
  47 |     }
  48 |     return { status:response.status, headers:response.headers, body:response.status===204?null:await response.json() };
  49 |   }
  50 |   async function csrf() {
  51 |     const result=await send('/auth/csrf');
  52 |     assert.equal(result.status,200);
  53 |     return result.body.data.token as string;
  54 |   }
  55 |   return { send,csrf,cookies,
  56 |     async write(path:string,method='POST',body?:unknown,extra:Record<string,string>={}) {
  57 |       return send(path,method,body,{'x-csrf-token':await csrf(),...extra});
  58 |     }
  59 |   };
  60 | }
  61 | 
```