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
    await expect(page.getByRole('heading',{name:'Привет, '+prefix+'!'})).toBeVisible();
    await expect(page.getByRole('link',{name:'Открыть «Мой блок»'})).toBeVisible();
    await page.getByRole('link',{name:'Открыть «Мой блок»'}).click();
    await expect(page).toHaveURL('/app/block');
  }
  async function block(page:Page,label:string,verifyStates=false,mai=false) {
    const university=page.getByRole('button',{name:/^Выбрать вуз/});
    const dorm=page.getByLabel('Общежитие',{exact:true});
    const floor=page.getByLabel('Этаж',{exact:true});
    const number=page.getByLabel('Номер блока');
    const create=page.getByRole('button',{name:'Создать блок'});
    const dormUrl='**/api/v1/universities/*/dormitories';
    const floorUrl='**/api/v1/dormitories/*/floors';
    const chooseUniversity=async()=>{
      await university.click();
      await page.getByRole('searchbox',{name:'Поиск вуза по названию'}).fill(mai?'маи':'учебный');
      await page.getByRole('button',{name:mai?/^МАИ · .*Московский авиационный институт/:'Учебный университет · Москва'}).click();
    };
    await expect(dorm).toBeDisabled();
    await expect(floor).toBeDisabled();
    await expect(number).toBeDisabled();
    await expect(create).toBeDisabled();
    if (verifyStates) {
      await page.route(dormUrl,route=>route.fulfill({status:503,json:{error:{message:'Справочник недоступен'}}}),{times:1});
    }
    await chooseUniversity();
    if (verifyStates) {
      await expect(page.getByText('Не удалось загрузить общежития. Повторите загрузку.')).toBeVisible();
      await expect(dorm).toBeDisabled();
      await page.route(dormUrl,route=>route.fulfill({json:{data:[]}}),{times:1});
      await page.getByRole('button',{name:'Повторить загрузку'}).click();
      await expect(page.getByText(/^В справочнике нет общежитий/)).toBeVisible();
      await expect(university).toBeFocused();
      await university.click();
      await page.getByRole('button',{name:'Очистить выбор'}).click();
      await chooseUniversity();
      await page.route(floorUrl,route=>route.fulfill({json:{data:[]}}),{times:1});
      await dorm.selectOption({label:'Учебное общежитие'});
      await expect(page.getByText(/^В справочнике нет этажей/)).toBeVisible();
      await expect(floor).toBeDisabled();
      await dorm.selectOption('');
    }
    await dorm.selectOption({label:mai?'Корпус № 5':'Учебное общежитие'});
    await floor.selectOption({label:'3'});
    if (verifyStates) {
      await number.fill('   ');
      await expect(create).toBeDisabled();
      await number.fill(label);
      await university.click();
      await page.getByRole('button',{name:'Очистить выбор'}).click();
      await expect(dorm).toHaveValue('');
      await expect(floor).toHaveValue('');
      await expect(number).toHaveValue('');
      await chooseUniversity();
      await dorm.selectOption({label:'Учебное общежитие'});
      await floor.selectOption({label:'3'});
      await page.route('**/api/v1/blocks',route=>route.fulfill({status:409,json:{error:{message:'Блок с таким номером уже существует'}}}),{times:1});
      await number.fill(label);
      await create.click();
      await expect(page.getByRole('alert').filter({hasText:'Блок с таким номером уже существует'})).toBeVisible();
      await expect(dorm.locator('option:checked')).toHaveText('Учебное общежитие');
      await expect(floor.locator('option:checked')).toHaveText('3');
      await expect(number).toHaveValue(label);
      let finishRequest!:()=>void;
      const pending=new Promise<void>(resolve=>{finishRequest=resolve;});
      await page.route('**/api/v1/blocks',async route=>{
        await pending;
        await route.fulfill({status:503,json:{error:{message:'Сервис временно недоступен'}}});
      },{times:1});
      const sent=page.waitForRequest('**/api/v1/blocks');
      await create.click();
      await sent;
      await university.click();
      await page.getByRole('button',{name:'Очистить выбор'}).click();
      finishRequest();
      await expect(page.getByRole('alert').filter({hasText:'Сервис временно недоступен'})).toBeVisible();
      await expect(create).toBeDisabled();
      await chooseUniversity();
      await dorm.selectOption({label:'Учебное общежитие'});
      await floor.selectOption({label:'3'});
    }
    await number.fill(label);
    await create.click();
    const code=page.locator('code');
    await expect(code).toBeVisible();
    const id=(await code.textContent())!;
    await page.reload();
    await expect(page.getByRole('heading',{name:'Блок '+label})).toBeVisible();
    await expect(page.locator('.live-block-cover').getByText('Администратор')).toBeVisible();
    await expect(code).toHaveText(id);
    return id;
  }
  await account(userA,'anna');
  await userA.goto('/app/profile');
  const profileEditor=userA.getByText('Редактировать профиль',{exact:true});
  await profileEditor.click();
  const university=userA.getByRole('button',{name:/^Выбрать вуз/});
  await university.click();
  const universityQuery=userA.getByRole('searchbox',{name:'Поиск вуза по названию'});
  await universityQuery.fill('учебный');
  await expect(userA.getByRole('button',{name:'Учебный университет · Москва'})).toBeVisible();
  await universityQuery.press('ArrowDown');
  await userA.keyboard.press('Enter');
  await expect(university).toHaveAccessibleName('Выбрать вуз · Учебный университет');
  const dormitory=userA.getByRole('combobox',{name:'Общежитие',exact:true});
  await dormitory.selectOption({label:'Учебное общежитие'});
  await userA.locator('[data-live-form=profile]').getByRole('button',{name:'Сохранить',exact:true}).click();
  await expect(userA.getByText('Профиль сохранён')).toBeVisible();
  await userA.reload();
  await profileEditor.click();
  await expect(university).toHaveAccessibleName('Выбрать вуз · Учебный университет');
  await expect(dormitory.locator('option:checked')).toHaveText('Учебное общежитие');
  await university.click();
  await userA.getByRole('button',{name:'Очистить выбор'}).click();
  await expect(dormitory).toHaveValue('');
  await university.click();
  await universityQuery.fill('неттакоговуза');
  await expect(userA.getByText('По этому запросу ничего не найдено',{exact:true})).toBeVisible();
  await universityQuery.press('Escape');
  await expect(university).toHaveAttribute('aria-expanded','false');
  await expect(university).toBeFocused();
  await profileEditor.click();
  const privacy=userA.getByText('Видимость профиля',{exact:true});
  await privacy.click();
  const visibility=userA.getByRole('switch',{name:'Вуз',exact:true});
  const original=await visibility.isChecked();
  for(const width of [320,390,1440]) {
    await userA.setViewportSize({width,height:800});
    const geometry=await visibility.evaluate(input=>{
      const label=input.closest('label')!;
      const text=label.querySelector('span')!.getBoundingClientRect();
      const control=input.getBoundingClientRect();
      const form=label.closest('form')!.getBoundingClientRect();
      const submit=label.closest('form')!.querySelector('button')!.getBoundingClientRect();
      return {width:control.width,height:control.height,labelHeight:label.getBoundingClientRect().height,
        rightAligned:Math.abs(form.right-control.right)<1,fullButton:Math.abs(form.width-submit.width)<1,
        separated:text.right<control.left,overflow:document.documentElement.scrollWidth>innerWidth};
    });
    expect(geometry).toMatchObject({width:38,height:22,separated:true,overflow:false,rightAligned:true,fullButton:true});
    expect(geometry.labelHeight).toBeGreaterThanOrEqual(44);
  }
  await visibility.focus();
  await userA.keyboard.press('Space');
  await expect(visibility).toBeChecked({checked:!original});
  await userA.getByRole('button',{name:'Сохранить видимость'}).click();
  await expect(userA.getByText('Настройки видимости сохранены')).toBeVisible();
  await userA.reload();
  await privacy.click();
  await expect(visibility).toBeChecked({checked:!original});
  await userA.goto('/app/block');
  const blockId=await block(userA,'A-'+tag,true);
  const listsURL='**/blocks/'+blockId+'/shopping-lists';
  await userA.route(listsURL,route=>route.fulfill({status:503,json:{error:{message:'Ошибка проверки'}}}));
  await userA.goto('/app');
  const shopping=userA.locator('[data-home-card=shopping]');
  const retry=shopping.getByRole('button',{name:'Повторить'});
  await retry.evaluate(el=>el.setAttribute('data-test-original','true'));
  await Promise.all([
    userA.waitForResponse(response=>response.url().endsWith('/shopping-lists')&&response.status()===503),
    userA.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
  ]);
  await expect(retry).toHaveAttribute('data-test-original','true');
  await userA.unroute(listsURL);
  await retry.click();
  await expect(shopping.getByText('Активных списков пока нет')).toBeVisible();
  await userA.goto('/app/block');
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
  const assignee=dialog.getByRole('checkbox',{name:'boris · @boris'+tag});
  expect(await assignee.evaluate(el=>{
    const {width,height,padding}=getComputedStyle(el);
    return [width,height,padding];
  })).toEqual(['18px','18px','0px']);
  const title='Дежурство '+tag;
  await dialog.getByLabel('Название',{exact:true}).fill(title);
  await dialog.getByLabel('boris · @boris'+tag).check();
  await dialog.locator('[name=dueAt]').fill(new Date(Date.now()+86400000).toISOString().slice(0,16));
  await dialog.getByRole('button',{name:'Сохранить'}).click();
  const card=userB.getByRole('article').filter({hasText:title});
  await expect(card).toBeVisible({timeout:10_000});
  await userB.goto('/app');
  await expect(userB.locator('[data-home-card=tasks]').getByText(title,{exact:true})).toBeVisible();
  await userB.getByRole('link',{name:'Мои задачи',exact:true}).click();
  await expect(userB).toHaveURL('/app/tasks?mine=1');
  await userA.getByRole('button',{name:'Новая задача'}).click();
  const draft=dialog.getByLabel('Название',{exact:true});
  await draft.fill('Черновик задачи');
  await Promise.all([
    userA.waitForResponse(response=>response.url().endsWith('/api/v1/me/block')&&response.ok()),
    card.getByRole('checkbox',{name:'Выполнить'}).click()
  ]);
  await expect(draft).toHaveValue('Черновик задачи');
  await expect(draft).toBeFocused();
  await userA.keyboard.press('Escape');
  await expect(userA.getByRole('article').filter({hasText:title})).toContainText('Выполнена',{timeout:10_000});

  await userA.setViewportSize({width:360,height:800});
  await userA.goto('/app');
  await expect(userA.getByRole('heading',{name:'Мои дела'})).toBeVisible();
  await expect(userA.getByText('Открытых расчётов нет')).toBeVisible();
  await userA.getByRole('link',{name:'Быт',exact:true}).click();
  await expect(userA).toHaveURL('/app?section=life');
  await userA.getByRole('link',{name:'Дежурства',exact:true}).click();
  await expect(userA).toHaveURL('/app/tasks/calendar');
  await expect(userA.locator('.calendar-grid .today')).toHaveCount(1);
  await expect.poll(()=>userA.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await userA.getByRole('button',{name:'Повторяющееся дежурство'}).click();
  const recurrence=userA.getByRole('dialog');
  const weekdays=recurrence.locator('[data-weekdays]');
  await expect(weekdays).toBeHidden();
  await recurrence.getByLabel('Повторение').selectOption('weekly');
  await expect(weekdays).toBeVisible();
  await recurrence.getByRole('checkbox',{name:'Пн',exact:true}).check();
  await recurrence.getByLabel('Повторение').selectOption('daily');
  await expect(weekdays).toBeHidden();
  await expect(recurrence.locator('[name=weekdays]').first()).toBeDisabled();
  await userA.getByRole('dialog').getByLabel('Название',{exact:true}).fill('Повтор '+tag);
  await userA.getByRole('dialog').getByRole('button',{name:'Сохранить'}).click();
  await expect(userA.getByRole('dialog')).toHaveCount(0);
  await expect(userA.getByText('Серия сохранена')).toBeVisible();

  await account(userC,'clara');
  await userC.setViewportSize({width:390,height:844});
  const maiBlock=await block(userC,'C-'+tag,false,true);
  expect((await (await userC.request.get('/api/v1/me/block')).json()).data).toMatchObject({id:maiBlock,role:'admin'});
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
  await userC.goto('/expenses.html');
  await userC.getByRole('button',{name:'Добавить расход'}).click();
  const demoExpense=userC.getByRole('dialog');
  await demoExpense.getByLabel('На что потратились').fill('Демо '+tag);
  const demoAmount=demoExpense.getByLabel('Сумма в рублях');
  await demoAmount.fill('1 2 00');
  await demoExpense.getByRole('button',{name:'Добавить расход'}).click();
  await expect(demoAmount).toHaveValue('1 2 00');
  await expect(demoAmount).toHaveAttribute('aria-invalid','true');
  await expect(demoExpense.getByText('Например, 1 200,50').first()).toBeVisible();
  await demoAmount.fill('1 200 , 50');
  await demoExpense.getByRole('button',{name:'Добавить расход'}).click();
  await expect(userC.locator('.expense-card').filter({hasText:'Демо '+tag})).toContainText(/1\s200,50/);
  await Promise.all([a.close(),b.close(),c.close()]);
});
