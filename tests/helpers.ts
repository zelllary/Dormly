import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';

export const password = 'Dormly test password 17';
export async function mailLink(email:string,kind:'verify-email'|'reset-password',mail='http://127.0.0.1:8025') {
  for (let attempt=0;attempt<40;attempt++) {
    const response=await fetch(mail+'/api/v1/search?query='+encodeURIComponent('to:'+email));
    const {messages}=await response.json();
    for (const item of messages??[]) {
      const message=await (await fetch(mail+'/api/v1/message/'+item.ID)).json();
      const found=String(message.Text??'').match(new RegExp('https?://[^\\s]+/'+kind+'#token=[A-Za-z0-9_-]{43}'));
      if (found) return found[0];
    }
    await wait(250);
  }
  throw new Error('Test message was not delivered');
}

export function browserless(origin:string) {
  const cookies=new Map<string,string>();
  async function send(path:string,method='GET',body?:unknown,extra:Record<string,string>={}) {
    const headers:Record<string,string>={ cookie:[...cookies].map(([key,value])=>key+'='+value).join('; '),origin,...extra };
    if (body!==undefined) headers['content-type']='application/json';
    const response=await fetch(origin+'/api/v1'+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
    for (const header of response.headers.getSetCookie()) {
      const [name,value]=header.split(';',1)[0].split('=');
      if (value) cookies.set(name,value); else cookies.delete(name);
    }
    return { status:response.status, headers:response.headers, body:response.status===204?null:await response.json() };
  }
  async function csrf() {
    const result=await send('/auth/csrf');
    assert.equal(result.status,200);
    return result.body.data.token as string;
  }
  return { send,csrf,cookies,
    async write(path:string,method='POST',body?:unknown,extra:Record<string,string>={}) {
      return send(path,method,body,{'x-csrf-token':await csrf(),...extra});
    }
  };
}
