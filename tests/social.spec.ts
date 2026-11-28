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
    await a.getByRole('button',{name:'Подробности'}).click();
    a.once('dialog',dialog=>dialog.accept());
    await a.getByRole('button',{name:'Подтвердить расчёт'}).click();
    await expect(a.getByText(/boris → anna · 30,00 ₽/)).toBeVisible();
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

    await a.goto('/app/events');
    await a.getByRole('button',{name:'Создать мероприятие'}).click();
    await dialog(a).getByLabel('Название мероприятия').fill('Тихий вечер');
    await dialog(a).getByLabel('Описание').fill('Читаем в холле');
    await dialog(a).getByLabel('Начало',{exact:true}).fill(new Date(Date.now()+86400000).toISOString().slice(0,16));
    await dialog(a).getByLabel('Место').fill('Холл');
    await dialog(a).getByLabel('Кто увидит').selectOption('block');
    await dialog(a).getByLabel('Мест · пусто без лимита').fill('1');
    await dialog(a).getByRole('button',{name:'Сохранить'}).click();
    await expect(a.getByRole('heading',{name:'Тихий вечер'})).toBeVisible();
    await b.goto('/app/events');
    await b.getByRole('button',{name:'Записаться'}).click();
    await expect(b.getByRole('button',{name:'Отменить участие'})).toBeVisible();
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
