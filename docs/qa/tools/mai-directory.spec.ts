// Focused reproduction of UX-001. Uses an isolated DB and real API; no UI mocks.
import {test,expect} from '@playwright/test';
import {randomBytes} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {mailLink,password} from './helpers.ts';

test('UX-001: MAI has no dormitories and blocks residential selection',async({page},testInfo)=>{
  const tag=randomBytes(5).toString('hex'),email='directory'+tag+'@example.test';
  const origin='http://127.0.0.1:3211';
  async function write(path:string,body:unknown) {
    const csrf=await page.request.get(origin+'/api/v1/auth/csrf');
    const response=await page.request.post(origin+'/api/v1'+path,{headers:{origin,'x-csrf-token':(await csrf.json()).data.token},data:body});
    return {status:response.status(),data:response.status()===204?null:await response.json()};
  }
  expect((await write('/auth/register',{username:'directory'+tag,email,password,name:'QA справочник'})).status).toBe(201);
  const verification=new URL(await mailLink(email,'verify-email'));
  expect((await write('/auth/email/verify',{token:new URLSearchParams(verification.hash.slice(1)).get('token')})).status).toBe(204);
  expect((await write('/auth/login',{email,password})).status).toBe(200);
  await page.goto('/app/block');
  const chooser=page.getByRole('button',{name:/^Выбрать вуз/});
  const search=page.getByRole('searchbox',{name:'Поиск вуза по названию'});
  const dorm=page.getByLabel('Общежитие',{exact:true});
  const floor=page.getByLabel('Этаж',{exact:true});
  const create=page.getByRole('button',{name:'Создать блок',exact:true});
  async function demo() {
    await chooser.click();
    await search.fill('учебный');
    await page.getByRole('button',{name:'Учебный университет · Москва'}).click();
    await dorm.selectOption({label:'Учебное общежитие'});
    await floor.selectOption({label:'3'});
    await expect(create).toBeEnabled();
  }
  await demo();
  await chooser.click();
  await search.fill('маи');
  const responsePromise=page.waitForResponse(response=>/\/universities\/[^/]+\/dormitories$/.test(new URL(response.url()).pathname));
  await page.getByRole('button',{name:/^МАИ ·.*Московский авиационный институт/}).click();
  const response=await responsePromise;
  const payload=await response.json();
  expect(response.status()).toBe(200);
  expect(payload.data).toEqual([]);
  await expect(dorm).toBeDisabled();
  await expect(floor).toBeDisabled();
  await expect(dorm).toHaveValue('');
  await expect(floor).toHaveValue('');
  await expect(create).toBeDisabled();
  const status=page.locator('[data-directory-status]');
  await expect(status).toHaveText('У вуза пока нет подтверждённых общежитий. Можно предложить запись или вступить по коду');
  await page.screenshot({path:testInfo.outputPath('mai-disabled-directory.png'),fullPage:true});
  const observation={date:new Date().toISOString(),sourceCommit:process.env.QA_SOURCE_COMMIT,scenario:'UX-001-MAI',
    university:await chooser.getAttribute('aria-label'),dormitoriesUrl:response.url(),httpStatus:response.status(),response:payload,
    dormitoryDisabled:await dorm.isDisabled(),floorDisabled:await floor.isDisabled(),createDisabled:await create.isDisabled(),
    dormitoryValue:await dorm.inputValue(),floorValue:await floor.inputValue(),message:await status.textContent(),
    controlDemoBefore:true,controlDemoAfter:false};
  await demo();
  await expect(dorm).toBeEnabled();
  await expect(floor).toBeEnabled();
  observation.controlDemoAfter=true;
  await writeFile(testInfo.outputPath('mai-directory-observation.json'),JSON.stringify(observation,null,2));
});
