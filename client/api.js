let csrf;
export async function csrfToken(refresh=false) {
  if (!csrf || refresh) csrf=(await api('/auth/csrf')).token;
  return csrf;
}
export async function request(path,{method='GET',body,key,retry=true}={}) {
  const headers={};
  if (method!=='GET') headers['x-csrf-token']=await csrfToken();
  if (key) headers['Idempotency-Key']=key;
  if (body && !(body instanceof FormData)) headers['Content-Type']='application/json';
  let response;
  try {
    response=await fetch('/api/v1'+path,{method,headers,body:body instanceof FormData?body:body===undefined?undefined:JSON.stringify(body),cache:'no-store'});
  } catch { throw new Error('Связь прервалась · Проверьте состояние и повторите действие'); }
  if (response.status===204) return {data:null};
  const result=await response.json();
  if (!response.ok) {
    if (result.error?.code==='CSRF' && retry) {
      await csrfToken(true);
      return request(path,{method,body,key,retry:false});
    }
    const message=result.error?.message??'Не удалось выполнить действие';
    const error=new Error(response.status===409?message+' · Введённые данные сохранены в форме':message);
    throw Object.assign(error,{status:response.status,code:result.error?.code,fields:result.error?.fields});
  }
  return result;
}
export const api=async(...args)=>(await request(...args)).data;
