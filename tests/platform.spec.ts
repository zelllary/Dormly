import { test, expect, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { mailLink, password } from './helpers.ts';

test('A and B share server tasks, C has no access, standalone demo still loads',async({browser})=>{
  const a=await browser.newContext();
  const b=await browser.newContext();
  const c=await browser.newContext();
  const tag=randomBytes(5).toString('hex');
  const userA=await a.newPage();
  const userB=await b.newPage();
  const userC=await c.newPage();
  async function account(page:Page,prefix:string) {
    const email=prefix+tag+'@example.test';
    await page.goto('/register');
    await page.getByLabel('Имя',{exact:true}).fill(prefix);
    await page.getByLabel('Username').fill(prefix+tag);
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Пароль',{exact:true}).fill(password);
    await page.getByRole('button',{name:'Зарегистрироваться'}).click();
    await expect(page).toHaveURL('/verify-email');
    const link=await mailLink(email,'verify-email');
    await page.goto(link);
    await page.getByRole('button',{name:'Подтвердить почту'}).click();
    await expect(page).toHaveURL('/login?verified=1');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Пароль',{exact:true}).fill(password);
    await page.locator('form').getByRole('button',{name:'Войти'}).click();
    await expect(page).toHaveURL('/app');
  }
  async function block(page:Page,label:string) {
    await page.getByLabel('Вуз',{exact:true}).selectOption({label:'Учебный университет'});
    await page.getByLabel('Общежитие',{exact:true}).selectOption({label:'Учебное общежитие'});
    await page.getByLabel('Этаж',{exact:true}).selectOption({label:'3'});
    await page.getByLabel('Номер блока').fill(label);
    await page.getByRole('button',{name:'Создать блок'}).click();
    const code=page.locator('code');
    await expect(code).toBeVisible();
    return (await code.textContent())!;
  }
  await account(userA,'anna');
  const blockId=await block(userA,'A-'+tag);
  await account(userB,'boris');
  await userB.getByLabel('Код блока').fill(blockId);
  await userB.getByRole('button',{name:'Отправить заявку'}).click();
  await expect(userB.getByText('Заявка отправлена администратору')).toBeVisible();
  await userA.reload();
  await userA.getByRole('button',{name:'Одобрить'}).click();
  await expect(userA.getByText('Новых заявок нет')).toBeVisible();
  await userA.goto('/app/tasks');
  await userB.goto('/app/tasks');
  await userA.getByRole('button',{name:'Новая задача'}).click();
  const dialog=userA.getByRole('dialog');
  const title='Дежурство '+tag;
  await dialog.getByLabel('Название',{exact:true}).fill(title);
  await dialog.getByLabel('boris · @boris'+tag).check();
  await dialog.getByRole('button',{name:'Сохранить'}).click();
  const card=userB.getByRole('article').filter({hasText:title});
  await expect(card).toBeVisible({timeout:10_000});
  await card.getByRole('button',{name:'Выполнить'}).click();
  await expect(userA.getByRole('article').filter({hasText:title})).toContainText('Выполнена',{timeout:10_000});

  await userA.setViewportSize({width:360,height:800});
  await userA.goto('/app/tasks/calendar');
  await expect(userA.locator('.calendar-grid .today')).toHaveCount(1);
  await expect.poll(()=>userA.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await userA.getByRole('button',{name:'Повторяющееся дежурство'}).click();
  await userA.getByRole('dialog').getByLabel('Название',{exact:true}).fill('Повтор '+tag);
  await userA.getByRole('dialog').getByRole('button',{name:'Сохранить'}).click();
  await expect(userA.getByRole('dialog')).toHaveCount(0);
  await expect(userA.getByText('Серия сохранена')).toBeVisible();

  await account(userC,'clara');
  await block(userC,'C-'+tag);
  const own=await userA.evaluate(async ({id,title})=>{
    const result=await (await fetch('/api/v1/blocks/'+id+'/tasks')).json();
    return result.data.find((item:{title:string})=>item.title===title);
  },{id:blockId,title});
  const denied=await userC.request.get('/api/v1/tasks/'+own.id);
  expect(denied.status()).toBe(404);
  await userC.goto('/app/tasks');
  await expect(userC.getByText(title)).toHaveCount(0);
  await userC.goto('/tasks.html');
  await expect(userC.getByText('Интерактивный прототип')).toBeVisible();
  await userC.goto('/shopping.html');
  await expect(userC.getByText('Новый список')).toBeVisible();
  await Promise.all([a.close(),b.close(),c.close()]);
});
