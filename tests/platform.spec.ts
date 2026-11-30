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
    if(prefix==='anna') {
      await page.goto('/');
      await expect(page.getByRole('link',{name:'Войти',exact:true})).toBeVisible();
      await page.getByRole('link',{name:'Зарегистрироваться',exact:true}).click();
    } else await page.goto('/register');
    await page.getByLabel('Имя',{exact:true}).fill(prefix);
    await page.getByLabel('Username').fill(prefix+tag);
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Пароль',{exact:true}).fill(password);
    if(prefix==='anna') {
      await page.getByRole('button',{name:/^Выбрать вуз/}).click();
      await page.getByRole('searchbox',{name:'Поиск вуза по названию'}).fill('маи');
      await page.getByRole('button',{name:/^МАИ ·.*Московский авиационный институт/}).click();
    }
    await page.getByRole('button',{name:'Зарегистрироваться'}).click();
    await expect(page).toHaveURL('/verify-email');
    if(prefix==='anna') {
      await page.goto('/');
      await expect(page.getByRole('link',{name:'Подтвердить почту',exact:true})).toBeVisible();
    }
    const link=await mailLink(email,'verify-email');
    await page.goto(link);
    await page.getByRole('button',{name:'Подтвердить почту'}).click();
    await expect(page).toHaveURL('/login?verified=1');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Пароль',{exact:true}).fill(password);
    await page.locator('form').getByRole('button',{name:'Войти'}).click();
    await expect(page).toHaveURL('/app');
    if(prefix==='anna') {
      await page.goto('/');
      await page.getByRole('link',{name:'Открыть кабинет',exact:true}).click();
      await expect(page).toHaveURL('/app');
    }
    await expect(page.getByRole('heading',{name:'Привет, '+prefix+'!'})).toBeVisible();
    await expect(page.getByRole('link',{name:'Открыть «Моё жильё»'})).toBeVisible();
    await page.getByRole('link',{name:'Открыть «Моё жильё»'}).click();
    await expect(page).toHaveURL('/app/block');
  }
  async function block(page:Page,label:string,checkReset=false) {
    const chooser=page.getByRole('button',{name:/^Выбрать вуз/});
    const search=page.getByRole('searchbox',{name:'Поиск вуза по названию'});
    const dorm=page.getByLabel('Общежитие',{exact:true});
    const floor=page.getByLabel('Этаж',{exact:true});
    const submit=page.getByRole('button',{name:'Создать блок'});
    async function chooseDemo() {
      await chooser.click();
      await search.fill('учебный');
      await page.getByRole('button',{name:'Учебный университет · Москва'}).click();
      await dorm.selectOption({label:'Учебное общежитие'});
      await floor.selectOption({label:'3'});
    }
    await chooseDemo();
    if(checkReset) {
      await expect(submit).toBeEnabled();
      await page.route('**/api/v1/universities/*/dormitories',route=>route.fulfill({status:503,json:{error:{message:'QA'}}}),{times:1});
      await chooser.click();
      await search.fill('авиационный');
      await page.getByRole('button',{name:/^МАИ ·.*Московский авиационный институт/}).click();
      const retry=page.getByRole('button',{name:'Повторить загрузку справочника'});
      await expect(retry).toBeVisible();
      await expect(dorm).toHaveValue('');
      await expect(floor).toHaveValue('');
      await expect(dorm).toBeDisabled();
      await expect(floor).toBeDisabled();
      await expect(submit).toBeEnabled();
      await retry.click();
      await expect(dorm.locator('option')).toHaveCount(10);
      await expect(dorm.locator('option').filter({hasText:'Дружба'})).toHaveText(/Фестивальная, д. 4, к. 3/);
      const dormRanges={
        'Корпус № 1':5,'Корпус № 2':5,'Корпус № 3 • Общежитие «Башня»':16,'Корпус № 4 • Общежитие «Морг»':5,
        'Корпус № 5':4,'Корпус № 6 • Общежитие «Альфа»':5,'Корпус № 7А':16,'Корпус № 7В':16,'Общежитие «Дружба»':20
      };
      for(const [name,last] of Object.entries(dormRanges)) {
        const option=dorm.locator('option').filter({hasText:`${name} · Москва,`});
        await expect(option).toHaveCount(1);
        const value=await option.getAttribute('value');
        await dorm.selectOption(value!);
        await expect(floor).toHaveValue('');
        await expect(submit).toBeEnabled();
        await expect(page.getByRole('button',{name:'Предложить этаж'})).toBeHidden();
        await expect(floor.locator('option:not([value=""])')).toHaveText(Array.from({length:last-1},(_,i)=>String(i+2)));
        await floor.selectOption({label:String(last)});
        await expect(submit).toBeEnabled();
      }
      const panfilova={label:'Корпус № 5 · Москва, ул. Панфилова, д. 20, стр. 1'};
      await dorm.selectOption(panfilova);
      await floor.selectOption({label:'3'});
    }
    await page.getByLabel('Название или номер блока').fill(label);
    await submit.click();
    if(checkReset) await expect(page.getByText(/Корпус № 5 · Этаж 3/)).toBeVisible();
    const code=page.locator('code');
    await expect(code).toBeVisible();
    return (await code.textContent())!;
  }
  await account(userA,'anna');
  await userA.goto('/app/profile');
  const profileEditor=userA.getByText('Редактировать профиль',{exact:true});
  await profileEditor.click();
  const university=userA.getByRole('button',{name:/^Выбрать вуз/});
  await expect(university).toHaveAccessibleName(/МАИ.*Московский авиационный институт|Московский авиационный институт/);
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
  await university.click();
  await universityQuery.fill('');
  await expect(userA.getByRole('button',{name:'Ясный университет · Москва'})).toHaveCount(0);
  const options=userA.getByRole('list',{name:'Доступные вузы'}).getByRole('button');
  await expect(options).toHaveCount(50);
  await userA.getByRole('button',{name:'Показать ещё'}).click();
  await expect(options).toHaveCount(100);
  await universityQuery.fill('ясный');
  await userA.getByRole('button',{name:'Ясный университет · Москва'}).click();
  await userA.locator('[data-live-form=profile]').getByRole('button',{name:'Сохранить',exact:true}).click();
  await expect(userA.getByText('Профиль сохранён')).toBeVisible();
  await userA.reload();
  await profileEditor.click();
  await expect(university).toHaveAccessibleName('Выбрать вуз · Ясный университет');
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
  await userA.goto('/app/people');
  await userA.getByText('Фильтры',{exact:true}).click();
  await userA.getByRole('button',{name:/^Выбрать вуз/}).click();
  await userA.getByRole('searchbox',{name:'Поиск вуза по названию'}).fill('МАИ');
  await userA.getByRole('button',{name:/^МАИ ·.*Московский авиационный институт/}).click();
  const filtered=userA.waitForRequest(request=>new URL(request.url()).pathname==='/api/v1/users');
  await userA.getByRole('button',{name:'Найти',exact:true}).click();
  expect(new URL((await filtered).url()).searchParams.get('universityId')).toMatch(/^[\da-f-]{36}$/u);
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
  await userB.getByLabel('Код приглашения').fill(blockId);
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
  await draft.fill('Сохранить черновик при обновлении');
  await Promise.all([
    userA.waitForResponse(response=>response.url().endsWith('/api/v1/me/block')&&response.ok()),
    card.getByRole('checkbox',{name:'Выполнить'}).click()
  ]);
  await expect(draft).toHaveValue('Сохранить черновик при обновлении');
  await userA.keyboard.press('Escape');
  await expect(userA.getByRole('article').filter({hasText:title})).toContainText('Выполнена',{timeout:8_000});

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
