import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';

export const password = 'Dormly test password 17';
export async function mailLink(email:string,kind:'verify-email'|'reset-password',
  mail=process.env.MAILPIT_URL??('http://127.0.0.1:'+(process.env.MAILPIT_HTTP_PORT??8025))) {
  const stop=Date.now()+20_000;
  const pattern=new RegExp('https?://[^\\s]+/'+kind+'#token=[A-Za-z0-9_-]{43}');
  let lastError='письмо не найдено';
  while(Date.now()<stop) {
    try {
      const list=await fetch(mail+'/api/v1/search?query='+encodeURIComponent('to:'+email),{signal:AbortSignal.timeout(2000)});
      if(!list.ok) throw new Error('HTTP '+list.status);
      const {messages}=await list.json();
      for(const item of messages??[]) {
        const response=await fetch(mail+'/api/v1/message/'+item.ID,{signal:AbortSignal.timeout(2000)});
        if(!response.ok) throw new Error('HTTP '+response.status);
        const message=await response.json();
        const found=String(message.Text??'').match(pattern);
        if(found) return found[0];
      }
      lastError='письмо не найдено';
    } catch(error) { lastError=(error as Error).message; }
    await wait(250);
  }
  throw new Error('Mailpit: '+lastError+' на '+new URL(mail).origin);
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
