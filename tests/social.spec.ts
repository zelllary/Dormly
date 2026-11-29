import {test,expect,type Page} from '@playwright/test';
import {randomBytes,randomUUID} from 'node:crypto';
import {mailLink,password} from './helpers.ts';

const origin='http://127.0.0.1:3211';
async function api(page:Page,path:string,method='GET',body?:unknown) {
  const headers:Record<string,string>={origin};
  if(method!=='GET') {
    const csrf=await page.request.get(origin+'/api/v1/auth/csrf');
    headers['x-csrf-token']=(await csrf.json()).data.token;
    headers['idempotency-key']=randomUUID();
  }
  const response=await page.request.fetch(origin+'/api/v1'+path,{method,headers,data:body});
  return {response,value:response.status()===204?null:await response.json()};
}

test('three browsers collaborate across shopping, expenses, chats, events and notifications',async({browser})=>{
  const contexts=await Promise.all([1,2,3].map(()=>browser.newContext({baseURL:origin})));
  const [a,b,c]=await Promise.all(contexts.map(ctx=>ctx.newPage()));
  const tag=randomBytes(4).toString('hex');
  type Account={id:string};
  async function account(page:Page,name:string):Promise<Account> {
    const username=name+tag;
    const email=username+'@example.test';
    const registered=await api(page,'/auth/register','POST',{username,email,password,name});
    expect(registered.response.status()).toBe(201);
    const verify=new URL(await mailLink(email,'verify-email'));
    const token=new URLSearchParams(verify.hash.slice(1)).get('token');
    expect((await api(page,'/auth/email/verify','POST',{token})).response.status()).toBe(204);
    const logged=await api(page,'/auth/login','POST',{email,password});
    expect(logged.response.status()).toBe(200);
    return logged.value.data;
  }
  const [aa,bb]=await Promise.all([account(a,'anna'),account(b,'boris'),account(c,'clara')]);
  const location={floorId:'10000000-0000-4000-8000-000000000003'};
  const x=(await api(a,'/blocks','POST',{...location,label:'X-'+tag})).value.data.id;
  await api(c,'/blocks','POST',{...location,label:'Y-'+tag});
  const invite=(await api(a,'/blocks/'+x+'/invitations','POST',{inviteeId:bb.id})).value.data.id;
  expect((await api(b,'/invitations/'+invite+'/accept','POST')).response.status()).toBe(200);
  const dialog=(page:Page)=>page.getByRole('dialog');
  try {
    await a.goto('/app/shopping');
    await b.goto('/app/shopping');
    await a.getByRole('button',{name:'Новый список'}).click();
    await dialog(a).getByLabel('Название',{exact:true}).fill('Общая кухня');
    await dialog(a).getByRole('button',{name:'Сохранить'}).click();
    await a.getByRole('button',{name:'Добавить товар'}).click();
    await dialog(a).getByLabel('Название товара').fill('Молоко');
    await dialog(a).getByLabel('Количество').fill('1,5');
    await dialog(a).getByRole('button',{name:'Сохранить'}).click();
    await expect(b.getByRole('heading',{name:'Молоко'})).toBeVisible({timeout:12_000});
    await b.getByRole('checkbox',{name:'Отметить купленным'}).click();
    await expect(a.getByRole('article').filter({hasText:'Молоко'})).toHaveClass(/live-completed/);
    await a.getByRole('button',{name:'Действия с покупкой'}).click();
    await a.getByRole('button',{name:'Перенести в расходы'}).click();
    await dialog(a).getByLabel('Фактическая сумма, ₽').fill('100,00');
    await dialog(a).getByRole('checkbox',{name:'boris · @boris'+tag,exact:true}).check();
    await dialog(a).getByRole('button',{name:'Сохранить'}).click();
    await expect(a.getByRole('link',{name:'Учтено в расходах'})).toBeVisible();
    await b.goto('/app/expenses');
    await expect(b.getByText(/boris → anna · 50,00 ₽/)).toBeVisible();
    await b.getByRole('button',{name:'Сообщить о погашении'}).click();
    await dialog(b).getByLabel('Сумма, ₽').fill('20.00');
    await dialog(b).getByRole('button',{name:'Отправить'}).click();
    await a.goto('/app/expenses');
    const milk=a.locator('.expense-entry').filter({hasText:'Молоко'});
    await milk.getByRole('button',{name:'Подробнее'}).click();
    await expect(milk.getByText('Распределение суммы')).toBeVisible();
    await milk.getByRole('button',{name:'Свернуть'}).click();
    await expect(milk.getByText('Распределение суммы')).toHaveCount(0);
    await milk.getByRole('button',{name:'Подробнее'}).click();
    a.once('dialog',dialog=>dialog.accept());
    await a.getByRole('button',{name:'Подтвердить погашение'}).click();
    await expect(a.getByText(/boris → anna · 30,00 ₽/)).toBeVisible();
    await milk.getByRole('button',{name:'Действия с расходом'}).click();
    await a.getByRole('button',{name:'Отменить расход'}).click();
    await expect(dialog(a)).toContainText('сначала потребуется отменить это погашение');
    await dialog(a).getByLabel('Причина').fill('Проверка ограничения');
    await dialog(a).getByRole('button',{name:'Отменить расход'}).click();
    await expect(dialog(a).getByRole('alert').filter({hasText:'Сначала отмените'})).toBeVisible();
    await a.keyboard.press('Escape');
    await a.getByRole('button',{name:'Добавить расход'}).click();
    await dialog(a).getByLabel('Название расхода').fill('Чай');
    await dialog(a).getByLabel('Фактическая сумма, ₽').fill('50');
    await dialog(a).getByRole('checkbox',{name:'boris · @boris'+tag,exact:true}).check();
    await dialog(a).getByRole('button',{name:'Сохранить'}).click();
    const tea=a.locator('.expense-entry').filter({hasText:'Чай'});
    await expect(tea.getByRole('button',{name:'Свернуть'})).toBeVisible();
    await milk.getByRole('button',{name:'Подробнее'}).click();
    await tea.getByRole('button',{name:'Подробнее'}).click();
    await expect(tea.getByRole('button',{name:'Свернуть'})).toHaveAttribute('aria-expanded','true');
    await expect(milk.getByRole('button',{name:'Подробнее'})).toHaveAttribute('aria-expanded','false');
    await a.setViewportSize({width:390,height:844});
    await tea.getByRole('button',{name:'Действия с расходом'}).click();
    const menu=await tea.locator('.live-menu-items').boundingBox();
    const nav=await a.locator('.cabinet-bottom').boundingBox();
    expect(menu!.y+menu!.height).toBeLessThanOrEqual(nav!.y);
    await a.getByRole('button',{name:'Редактировать расход'}).click();
    await dialog(a).getByLabel('Название расхода').fill('Чай и сахар');
    await dialog(a).getByLabel('Причина').fill('Уточнение покупки');
    await dialog(a).getByRole('button',{name:'Сохранить'}).click();
    await expect(tea.getByRole('heading',{name:'Чай и сахар'})).toBeVisible();
    await tea.getByRole('button',{name:'Действия с расходом'}).click();
    await a.getByRole('button',{name:'Отменить расход'}).click();
    await dialog(a).getByLabel('Причина').fill('Возврат покупки');
    await dialog(a).getByRole('button',{name:'Отменить расход'}).click();
    await expect(tea).toContainText('Отменён');
    const debts=(await api(a,'/blocks/'+x+'/balances')).value.data.debts;
    expect(debts.map((row:{amountMinor:string})=>row.amountMinor)).toEqual(['3000']);
    await expect(a.getByText(/boris → anna · 30,00 ₽/)).toBeVisible();
    await tea.getByRole('button',{name:'Действия с расходом'}).click();
    await a.getByRole('button',{name:'История изменений'}).click();
    await expect(dialog(a)).toContainText('Версия 2');
    await expect(dialog(a)).toContainText('Расход отменён');
    await a.keyboard.press('Escape');
    await a.setViewportSize({width:1440,height:844});
    await c.goto('/app/shopping');
    await expect(c.getByText('Молоко')).toHaveCount(0);
    expect((await api(c,'/blocks/'+x+'/expenses')).response.status()).toBe(404);

    await a.goto('/app/chats');
    await b.goto('/app/chats');
    await a.getByRole('button',{name:'Начать диалог'}).click();
    await dialog(a).getByLabel('Username собеседника').fill('boris'+tag);
    await dialog(a).getByRole('button',{name:'Открыть'}).click();
    await a.getByLabel('Сообщение',{exact:true}).fill('Договорились о покупке');
    await a.getByRole('button',{name:'Отправить'}).click();
    await b.getByRole('button',{name:new RegExp('@anna'+tag+' · 1')}).click();
    await expect(b.locator('.thread-history').getByText('Договорились о покупке')).toBeVisible();
    const incoming=b.locator('[data-message-row]').filter({hasText:'Договорились о покупке'});
    await incoming.getByText('Договорились о покупке').click({button:'right'});
    await expect(incoming.getByRole('button',{name:'Копировать'})).toBeFocused();
    await b.keyboard.press('ArrowDown');
    await expect(incoming.getByRole('button',{name:'Пожаловаться'})).toBeFocused();
    await expect(incoming.getByRole('button',{name:'Править'})).toHaveCount(0);
    await b.keyboard.press('Escape');
    await expect(incoming.getByRole('button',{name:'Действия с сообщением'})).toBeFocused();
    await b.getByLabel('Сообщение',{exact:true}).fill('Сохраняемый черновик');
    await a.getByLabel('Сообщение',{exact:true}).fill('Второе сообщение');
    await a.getByRole('button',{name:'Отправить'}).click();
    await expect(b.locator('.thread-history').getByText('Второе сообщение',{exact:true})).toBeVisible();
    await expect(b.getByLabel('Сообщение',{exact:true})).toHaveValue('Сохраняемый черновик');
    const personal=(await api(a,'/chats')).value.data.find((row:{peerId:string})=>row.peerId===bb.id);
    expect((await api(c,'/chats/'+personal.id+'/messages')).response.status()).toBe(404);
    await b.reload();
    await expect(b.locator('.thread-history').getByText('Договорились о покупке')).toBeVisible();
    await expect(b.locator('.thread-search summary')).toHaveCount(0);
    const chatMenu=b.getByRole('button',{name:'Действия чата',exact:true});
    await chatMenu.click();
    await b.getByRole('button',{name:'Поиск по чату',exact:true}).click();
    await expect(b.getByRole('searchbox',{name:'Поиск по чату'})).toBeFocused();
    await b.setViewportSize({width:390,height:380});
    const composer=b.getByLabel('Сообщение',{exact:true});
    await expect(composer).toBeInViewport({ratio:1});
    await b.setViewportSize({width:1280,height:720});
    await b.getByRole('button',{name:'Закрыть поиск'}).click();
    await expect(b.getByRole('searchbox',{name:'Поиск по чату'})).toBeHidden();
    await expect(chatMenu).toBeFocused();
    for(const [width,height] of [[320,568],[390,480],[768,800],[1024,620],[1440,900],[1920,1080]]) {
      await b.setViewportSize({width,height});
      const layout=await b.locator('.live-chat').evaluate(chat=>{
        const viewport=window.visualViewport;
        const composer=chat.querySelector('[data-form=message]')!.getBoundingClientRect();
        const history=chat.querySelector('.thread-history')!.getBoundingClientRect();
        const nav=document.querySelector('.cabinet-bottom')!.getBoundingClientRect();
        const last=chat.querySelector('.thread-line:last-child')!.getBoundingClientRect();
        return {viewportEnough:composer.bottom<=(viewport?.height??innerHeight)+1,
          beforeNav:nav.height===0||composer.bottom<=nav.top,
          noOuterScroll:document.documentElement.scrollHeight<=innerHeight+1,
          fullMobileWidth:innerWidth>900||chat.getBoundingClientRect().width>=innerWidth-1,
          fromBottom:history.bottom-last.bottom,
          noOverflow:document.documentElement.scrollWidth<=innerWidth+1};
      });
      expect(layout).toMatchObject({viewportEnough:true,beforeNav:true,noOuterScroll:true,noOverflow:true,fullMobileWidth:true});
      expect(layout.fromBottom).toBeLessThan(24);
    }
    await b.setViewportSize({width:1280,height:720});

    await a.goto('/app/events');
    const switcher=a.getByRole('button',{name:'Фильтры',exact:true});
    const eventBar=a.getByRole('group',{name:'Представление мероприятий'});
    await expect(eventBar.getByRole('button')).toHaveCount(3);
    await a.evaluate(async()=>{await document.fonts.ready;});
    const coordinates=()=>eventBar.getByRole('button').evaluateAll(buttons=>buttons.map(button=>{
      const rect=button.getBoundingClientRect();
      return [rect.x,rect.y,rect.width,rect.height];
    }));
    for(const width of [320,390,768,1440]) {
      await a.setViewportSize({width,height:844});
      const closed=await coordinates();
      await switcher.focus();
      await a.keyboard.press('Enter');
      await expect(switcher).toHaveAttribute('aria-expanded','true');
      expect(await coordinates()).toEqual(closed);
      expect(new Set(closed.map(rect=>rect[1])).size).toBe(1);
      const panel=a.getByRole('region',{name:'Фильтры мероприятий'});
      const placement=await panel.evaluate(element=>{
        const label=element.querySelector('label')!.getBoundingClientRect();
        const field=element.querySelector('select')!.getBoundingClientRect();
        const submit=element.querySelector('button[type=submit]')!.getBoundingClientRect();
        const toolbar=document.querySelector('.event-controls')!.getBoundingClientRect();
        return {labelAbove:label.bottom<=field.top,fieldLeft:field.right<submit.left,
          panelBelow:element.getBoundingClientRect().top>=toolbar.bottom,buttonInside:submit.right<=innerWidth};
      });
      expect(Object.values(placement)).toEqual([true,true,true,true]);
      await panel.getByLabel('Тип мероприятия').focus();
      await a.keyboard.press('Escape');
      await expect(panel).toBeHidden();
      await expect(switcher).toBeFocused();
      expect(await coordinates()).toEqual(closed);
    }
    await a.getByRole('button',{name:'Создать мероприятие'}).click();
    await dialog(a).getByLabel('Название мероприятия').fill('Тихий вечер');
    await dialog(a).getByLabel('Описание').fill('Читаем в холле');
    await dialog(a).getByLabel('Начало',{exact:true}).fill(new Date(Date.now()+86400000).toISOString().slice(0,16));
    await dialog(a).getByLabel('Место').fill('Холл');
    await dialog(a).getByLabel('Кто увидит').selectOption('block');
    await dialog(a).getByLabel('Мест · пусто без лимита').fill('1');
    await dialog(a).getByRole('button',{name:'Сохранить'}).click();
    await expect(a.getByRole('heading',{name:'Тихий вечер'})).toBeVisible();
    const card=a.locator('.live-event').filter({hasText:'Тихий вечер'});
    expect((await card.boundingBox())!.width).toBeLessThan((await a.locator('.social-events').boundingBox())!.width/2);
    await expect(card).toContainText('0 участников');
    await expect(card.locator('time')).not.toContainText('Europe/');
    await card.getByText('Описание',{exact:true}).click();
    await expect(card.getByText('Читаем в холле',{exact:true})).toBeVisible();
    await switcher.click();
    await a.getByLabel('Тип мероприятия').selectOption('Встреча');
    await a.getByRole('button',{name:'Мои мероприятия',exact:true}).click();
    await expect(a.getByRole('button',{name:'Мои мероприятия',exact:true})).toHaveAttribute('aria-pressed','true');
    await expect(card.getByText('Читаем в холле',{exact:true})).toBeVisible();
    await expect(switcher).toHaveAttribute('aria-expanded','true');
    await expect(a.getByLabel('Тип мероприятия')).toHaveValue('Встреча');
    const exactFilter=a.waitForRequest(req=>new URL(req.url()).searchParams.get('type')==='Встреча');
    await a.getByRole('button',{name:'Применить',exact:true}).click();
    expect(new URL((await exactFilter).url()).pathname).toBe('/api/v1/me/events');
    await expect(a.getByLabel('Тип мероприятия')).toBeFocused();
    await expect(card).toBeVisible();
    const recent=a.getByRole('button',{name:'Все мероприятия',exact:true});
    const personalEvents=a.getByRole('button',{name:'Мои мероприятия',exact:true});
    await recent.click();
    await expect(recent).toHaveAttribute('aria-pressed','true');
    const personalURL=/\/api\/v1\/me\/events\?type=/;
    let release!:()=>void;
    const delayed=new Promise<void>(resolve=>{release=resolve;});
    await a.route(personalURL,async route=>{await delayed;await route.fulfill({json:{data:[]}});});
    const inFlight=a.waitForRequest(personalURL);
    await personalEvents.click();
    await inFlight;
    await recent.click();
    await expect(recent).toBeFocused();
    const stale=a.waitForResponse(personalURL);
    release();
    await (await stale).finished();
    await expect(personalEvents).toBeEnabled();
    await expect(recent).toHaveAttribute('aria-pressed','true');
    await expect(card).toBeVisible();
    await a.unroute(personalURL);
    const longText='Длинное описание\n'+'длинноеслово'.repeat(60);
    const other=(await api(c,'/events','POST',{title:'Спортивный вечер',description:longText,
      startsAt:new Date(Date.now()+172800000).toISOString(),timezone:'UTC',venue:'Зал',type:'Тренировка',visibility:'platform'}));
    expect(other.response.status()).toBe(201);
    const longCard=a.getByRole('article',{name:'Спортивный вечер'});
    const type=a.getByLabel('Тип мероприятия');
    await recent.click();
    await expect(type.locator('option[value="Тренировка"]')).toHaveCount(1);
    await type.selectOption('Тренировка');
    await a.getByRole('button',{name:'Применить',exact:true}).click();
    await expect(longCard).toBeVisible();
    await expect(card).toHaveCount(0);
    await personalEvents.click();
    await expect(a.getByText('Мероприятий выбранного типа нет')).toBeVisible();
    await recent.click();
    await expect(longCard).toBeVisible();
    await a.getByRole('button',{name:'Сбросить'}).click();
    await expect(type).toHaveValue('');
    await expect(card).toBeVisible();
    for(const width of [1440,390]) {
      await a.setViewportSize({width,height:844});
      const neighbor=await card.boundingBox();
      await longCard.getByText('Описание',{exact:true}).click();
      await expect(longCard.getByText(/Длинное описание/)).toBeVisible();
      expect(await longCard.evaluate(node=>node.scrollWidth<=node.clientWidth+1)).toBe(true);
      expect((await card.boundingBox())!.height).toBe(neighbor!.height);
      await longCard.getByText('Описание',{exact:true}).click();
      await expect(longCard.getByText(/Длинное описание/)).toBeHidden();
    }
    await b.goto('/app/events');
    await b.getByRole('article',{name:'Тихий вечер'}).getByRole('button',{name:'Записаться'}).click();
    await expect(b.getByRole('button',{name:'Отменить участие'})).toBeVisible();
    await expect(b.getByRole('article',{name:'Тихий вечер'})).toContainText('1 участник');
    await c.goto('/app/events');
    await expect(c.getByRole('heading',{name:'Тихий вечер'})).toHaveCount(0);
    const visible=(await api(b,'/events')).value.data.find((row:{title:string})=>row.title==='Тихий вечер');
    expect((await api(c,'/events/'+visible.id)).response.status()).toBe(404);

    await b.goto('/app');
    const home=b.getByRole('main');
    await expect(home.getByText('Тихий вечер',{exact:true})).toBeVisible();
    const totals=home.locator('[data-home-card=balances]');
    await expect(totals.getByText('Вы должны')).toContainText('30,00 ₽');
    await expect(totals.getByText('Вам должны')).toContainText('0,00 ₽');
    await expect(b.getByRole('link',{name:/Уведомления · [1-9]/})).toBeVisible();

    await b.goto('/app/notifications');
    await expect(b.getByRole('heading',{name:'Новое сообщение'}).first()).toBeVisible({timeout:12_000});
    await expect(b.getByRole('heading',{name:'Обновление мероприятия'})).toBeVisible();
    await b.getByRole('button',{name:'Прочитать все'}).click();
    await expect(b.getByText('Непрочитанных · 0')).toBeVisible();
    await b.getByRole('button',{name:'Действия с уведомлениями',exact:true}).click();
    await b.getByRole('button',{name:'Настройки уведомлений'}).click();
    await dialog(b).getByLabel('Покупки',{exact:true}).uncheck();
    await dialog(b).getByRole('button',{name:'Сохранить'}).click();
    await expect(dialog(b)).toHaveCount(0);
    expect((await api(b,'/me/notification-preferences')).value.data['shopping.changed']).toBe(false);
    expect((await api(c,'/me/notifications')).value.data.items.some((row:{resourceId:string})=>row.resourceId===personal.id||row.resourceId===visible.id)).toBe(false);
    expect(aa.id).not.toBe(bb.id);
  } finally {await Promise.all(contexts.map(ctx=>ctx.close()));}
});
