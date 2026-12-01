// Positive regression for UX-001 after the residence catalog was added.
import {test,expect} from '@playwright/test';
import {randomBytes} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {mailLink,password} from './helpers.ts';

test('UX-001: MAI residence catalog allows selecting a real building and floor',async({page},testInfo)=>{
  const tag=randomBytes(5).toString('hex'),email='mai'+tag+'@example.test';
  const origin='http://127.0.0.1:3211';
  async function write(path:string,body:unknown) {
    const csrf=await page.request.get(origin+'/api/v1/auth/csrf');
    const response=await page.request.post(origin+'/api/v1'+path,{headers:{origin,'x-csrf-token':(await csrf.json()).data.token},data:body});
    return {status:response.status(),data:response.status()===204?null:await response.json()};
  }
  expect((await write('/auth/register',{username:'mai'+tag,email,password,name:'QA МАИ'})).status).toBe(201);
  const verify=new URL(await mailLink(email,'verify-email'));
  expect((await write('/auth/email/verify',{token:new URLSearchParams(verify.hash.slice(1)).get('token')})).status).toBe(204);
  expect((await write('/auth/login',{email,password})).status).toBe(200);
  await page.goto('/app/block');
  await page.getByRole('button',{name:/^Выбрать вуз/}).click();
  await page.getByRole('searchbox',{name:'Поиск вуза по названию'}).fill('маи');
  const responsePromise=page.waitForResponse(response=>/\/universities\/[^/]+\/dormitories$/.test(new URL(response.url()).pathname));
  await page.getByRole('button',{name:/^МАИ ·.*Московский авиационный институт/}).click();
  const response=await responsePromise;
  const catalog=await response.json();
  expect(response.status()).toBe(200);
  expect(catalog.data).toHaveLength(9);
  const dorm=page.getByLabel('Общежитие',{exact:true});
  const floor=page.getByLabel('Этаж',{exact:true});
  await expect(dorm).toBeEnabled();
  const fifth=catalog.data.find((item:{name:string})=>item.name==='Корпус № 5');
  expect(fifth).toBeTruthy();
  await dorm.selectOption(fifth.id);
  await expect(floor).toBeEnabled();
  await floor.selectOption({label:'3'});
  await page.getByLabel('Название или номер блока').fill('МАИ QA '+tag);
  await expect(page.getByRole('button',{name:'Создать блок',exact:true})).toBeEnabled();
  await page.screenshot({path:testInfo.outputPath('mai-residence-selection.png'),fullPage:true});
  await page.getByRole('button',{name:'Создать блок',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Блок МАИ QA '+tag})).toBeVisible();
  const current=await page.request.get(origin+'/api/v1/me/block');
  const block=(await current.json()).data;
  expect(block.dormitoryId).toBe(fifth.id);
  expect(block.floor).toBe('3');
  const observation={sourceCommit:process.env.QA_SOURCE_COMMIT,scenario:'UX-001-MAI-FIX',date:new Date().toISOString(),
    dormitories:catalog.data,selectedDormitory:fifth.id,block};
  await writeFile(testInfo.outputPath('mai-residences-observation.json'),JSON.stringify(observation,null,2));
});
