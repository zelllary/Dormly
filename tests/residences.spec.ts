import {expect,test} from '@playwright/test';
import {randomBytes} from 'node:crypto';
import {mailLink,password} from './helpers.ts';

test('add a residence, reuse a duplicate, create a block and edit or omit its location',async({page})=>{
  const tag=randomBytes(5).toString('hex');
  const email=`residence${tag}@example.test`;
  await page.goto('/register');
  await page.getByLabel('Имя',{exact:true}).fill('Житель');
  await page.getByLabel('Username').fill('residence'+tag);
  await page.getByLabel('Email',{exact:true}).fill(email);
  await page.getByLabel('Пароль',{exact:true}).fill(password);
  await page.getByRole('button',{name:'Зарегистрироваться',exact:true}).click();
  await expect(page).toHaveURL('/verify-email');
  await page.goto(await mailLink(email,'verify-email'));
  await page.getByRole('button',{name:'Подтвердить почту'}).click();
  async function login() {
    await page.getByLabel('Email',{exact:true}).fill(email);
    await page.getByLabel('Пароль',{exact:true}).fill(password);
    await page.locator('form').getByRole('button',{name:'Войти',exact:true}).click();
    await expect(page).toHaveURL('/app');
  }
  await expect(page).toHaveURL('/login?verified=1');
  await login();
  await page.goto('/app/block');
  async function chooseUniversity() {
    await page.getByRole('button',{name:/^Выбрать вуз/}).click();
    await page.getByRole('searchbox',{name:'Поиск вуза по названию'}).fill('ясный');
    await page.getByRole('button',{name:'Ясный университет · Москва'}).click();
  }
  await expect(page.getByRole('button',{name:'Создать блок'})).toBeDisabled();
  await chooseUniversity();
  await expect(page.getByRole('button',{name:'Создать блок'})).toBeEnabled();
  await expect(page.getByLabel('Этаж',{exact:true})).toBeDisabled();
  async function addResidence(name:string) {
    await page.getByRole('button',{name:'Моего общежития нет в списке'}).click();
    const dialog=page.getByRole('dialog');
    await expect(dialog).toHaveAccessibleName('Новое место в справочнике');
    await dialog.getByLabel('Название или номер общежития').fill(name);
    await dialog.getByLabel('Город',{exact:true}).fill('Москва');
    await dialog.getByLabel('Улица',{exact:true}).fill('Тестовый проезд '+tag);
    await dialog.getByLabel('Дом',{exact:true}).fill('17');
    await dialog.getByRole('button',{name:'Добавить общежитие'}).click();
    await expect(dialog).not.toBeVisible();
  }
  const dorm=page.getByLabel('Общежитие',{exact:true});
  await addResidence('Корпус QA');
  await expect(dorm.locator('option:checked')).toHaveText(/Корпус QA.*Не подтверждено/);
  const dormId=await dorm.inputValue();
  await addResidence('Повтор QA');
  await expect(dorm).toHaveValue(dormId);
  await expect(dorm.locator('option')).toHaveCount(2);
  await page.getByLabel('Этаж',{exact:true}).selectOption({label:'Указать другой этаж'});
  await page.getByLabel('Номер этажа',{exact:true}).fill('14');
  await page.getByLabel('Название или номер блока').fill('QA '+tag);
  await page.getByRole('button',{name:'Создать блок'}).click();
  await expect(page.getByText(/Корпус QA · Этаж 14/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/Корпус QA · Этаж 14/)).toBeVisible();
  await page.goto('/app/settings');
  await page.getByRole('button',{name:'Выйти',exact:true}).click();
  await expect(page).toHaveURL('/login');
  await login();
  await page.goto('/app/block');
  await expect(page.getByText(/Корпус QA · Этаж 14/)).toBeVisible();
  await page.getByText('Изменить местоположение',{exact:true}).click();
  await expect(dorm).toHaveValue(dormId);
  await expect(page.getByLabel('Этаж',{exact:true}).locator('option:checked')).toHaveText('14 · Не подтверждено');
  await dorm.selectOption('');
  await page.getByRole('button',{name:'Сохранить местоположение'}).click();
  await expect(page.getByText('Местоположение обновлено',{exact:true})).toBeVisible();
  await expect(page.getByText(/Корпус QA · Этаж 14/)).toHaveCount(0);
  await page.getByRole('button',{name:'Сменить жильё'}).click();
  const move=page.getByRole('dialog');
  await move.getByRole('checkbox').check();
  await move.getByRole('button',{name:'Покинуть блок и выбрать другое жильё'}).click();
  await expect(page).toHaveURL('/app/block?changed=1');
  await chooseUniversity();
  await page.getByLabel('Название или номер блока').fill('Без адреса '+tag);
  await page.getByRole('button',{name:'Создать блок'}).click();
  await expect(page.getByRole('heading',{name:'Блок Без адреса '+tag})).toBeVisible();
});
