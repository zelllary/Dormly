// Copied into the disposable checkout by run_platform_checks.py.
// Real UI regression for UX acceptance criterion 07; no application mocks.
import {test,expect,type Page} from '@playwright/test';
import {randomBytes,randomUUID} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {mailLink,password} from './helpers.ts';

const origin='http://127.0.0.1:3211';
async function api(page:Page,path:string,method='GET',body?:unknown) {
  const headers:Record<string,string>={origin};
  if(method!=='GET') {
    headers['x-csrf-token']=(await (await page.request.get(origin+'/api/v1/auth/csrf')).json()).data.token;
    headers['idempotency-key']=randomUUID();
  }
  const response=await page.request.fetch(origin+'/api/v1'+path,{method,headers,data:body});
  return {status:response.status(),body:response.status()===204?null:await response.json()};
}

test('LIVE-RUB-01: shopping accepts grouped rubles according to UX criterion 07',async({page},testInfo)=>{
  const tag=randomBytes(5).toString('hex'),email='qa'+tag+'@example.test';
  expect((await api(page,'/auth/register','POST',{username:'qa'+tag,email,password,name:'QA'})).status).toBe(201);
  const verify=new URL(await mailLink(email,'verify-email'));
  expect((await api(page,'/auth/email/verify','POST',{token:new URLSearchParams(verify.hash.slice(1)).get('token')})).status).toBe(204);
  expect((await api(page,'/auth/login','POST',{email,password})).status).toBe(200);
  const block=await api(page,'/blocks','POST',{floorId:'10000000-0000-4000-8000-000000000003',label:'QA-'+tag});
  expect(block.status).toBe(201);
  const list=await api(page,'/blocks/'+block.body.data.id+'/shopping-lists','POST',{title:'QA рубли'});
  expect(list.status).toBe(201);
  const route='/shopping-lists/'+list.body.data.id+'/items';
  await page.goto('/app/shopping');
  const dialog=page.getByRole('dialog');
  // Successful control through the same form and server, before the grouped input.
  await page.getByRole('button',{name:'Добавить товар'}).click();
  await dialog.getByLabel('Название товара').fill('Контроль без пробела');
  await dialog.getByLabel('Оценочная стоимость, ₽').fill('1200,50');
  await dialog.getByRole('button',{name:'Сохранить'}).click();
  await expect(page.getByRole('heading',{name:'Контроль без пробела'})).toBeVisible();
  const control=await api(page,route);
  expect(control.body.data[0].estimatedMinor).toBe('120050');

  await page.getByRole('button',{name:'Добавить товар'}).click();
  await dialog.getByLabel('Название товара').fill('Сумма с пробелом');
  const amount=dialog.getByLabel('Оценочная стоимость, ₽');
  await amount.fill('1 200,50');
  const validity=await amount.evaluate((el:HTMLInputElement)=>({valid:el.validity.valid,patternMismatch:el.validity.patternMismatch,pattern:el.pattern}));
  await dialog.getByRole('button',{name:'Сохранить'}).click();
  if(validity.valid) await expect(page.getByRole('heading',{name:'Сумма с пробелом'})).toBeVisible();
  const after=await api(page,route);
  const dialogStillOpen=await dialog.isVisible();
  const observed={sourceCommit:process.env.QA_SOURCE_COMMIT??'e78a1630c535cdae9fd5cead45f31f3d45348ea7',scenario:'LIVE-RUB-01',
    input:'1 200,50',expectedMinor:'120050',controlMinor:control.body.data[0].estimatedMinor,
    validity,dialogStillOpen,retainedInput:dialogStillOpen?await amount.inputValue():null,itemCount:after.body.data.length,
    savedItem:after.body.data.find((item:{title:string})=>item.title==='Сумма с пробелом')};
  const file=testInfo.outputPath('grouped-rubles-observation.json');
  await writeFile(file,JSON.stringify(observed,null,2));
  await testInfo.attach('grouped-rubles-observation',{path:file,contentType:'application/json'});
  await page.screenshot({path:testInfo.outputPath('grouped-rubles.png'),fullPage:true});
  expect(validity.valid,'UX criterion 07 requires accepting 1 200,50').toBe(true);
  expect(after.body.data.some((item:{title:string;estimatedMinor:string})=>item.title==='Сумма с пробелом'&&item.estimatedMinor==='120050')).toBe(true);
});
