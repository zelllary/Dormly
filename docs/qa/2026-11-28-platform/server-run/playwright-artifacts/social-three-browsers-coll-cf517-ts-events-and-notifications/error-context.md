# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: social.spec.ts >> three browsers collaborate across shopping, expenses, chats, events and notifications
- Location: tests\social.spec.ts:17:1

# Error details

```
Error: Test message was not delivered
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
> 16 |   throw new Error('Test message was not delivered');
     |         ^ Error: Test message was not delivered
  17 | }
  18 | 
  19 | export function browserless(origin:string) {
  20 |   const cookies=new Map<string,string>();
  21 |   async function send(path:string,method='GET',body?:unknown,extra:Record<string,string>={}) {
  22 |     const headers:Record<string,string>={ cookie:[...cookies].map(([key,value])=>key+'='+value).join('; '),origin,...extra };
  23 |     if (body!==undefined) headers['content-type']='application/json';
  24 |     const response=await fetch(origin+'/api/v1'+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
  25 |     for (const header of response.headers.getSetCookie()) {
  26 |       const [name,value]=header.split(';',1)[0].split('=');
  27 |       if (value) cookies.set(name,value); else cookies.delete(name);
  28 |     }
  29 |     return { status:response.status, headers:response.headers, body:response.status===204?null:await response.json() };
  30 |   }
  31 |   async function csrf() {
  32 |     const result=await send('/auth/csrf');
  33 |     assert.equal(result.status,200);
  34 |     return result.body.data.token as string;
  35 |   }
  36 |   return { send,csrf,cookies,
  37 |     async write(path:string,method='POST',body?:unknown,extra:Record<string,string>={}) {
  38 |       return send(path,method,body,{'x-csrf-token':await csrf(),...extra});
  39 |     }
  40 |   };
  41 | }
  42 | 
```