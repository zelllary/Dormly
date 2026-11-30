import {expect,test,type Page} from '@playwright/test';
import {randomBytes} from 'node:crypto';
import {mailLink,password} from './helpers.ts';

test('apartment roommates see their own tasks and a standalone room works without nested rooms',async({browser})=>{
  test.setTimeout(110_000);
  const tag=randomBytes(5).toString('hex');
  const contexts=await Promise.all([browser.newContext(),browser.newContext(),browser.newContext()]);
  const [a,b,c]=await Promise.all(contexts.map(context=>context.newPage()));

  async function register(page:Page,name:string) {
    const email=name+tag+'@example.test';
    await page.goto('/register');
    await page.getByLabel('Имя',{exact:true}).fill(name);
    await page.getByLabel('Username').fill(name+tag);
    await page.getByLabel('Email',{exact:true}).fill(email);
    await page.getByLabel('Пароль',{exact:true}).fill(password);
    await page.getByRole('button',{name:'Зарегистрироваться',exact:true}).click();
    await expect(page).toHaveURL('/verify-email');
    await page.goto(await mailLink(email,'verify-email'));
    await page.getByRole('button',{name:'Подтвердить почту'}).click();
    await expect(page).toHaveURL('/login?verified=1');
    await page.getByLabel('Email',{exact:true}).fill(email);
    await page.getByLabel('Пароль',{exact:true}).fill(password);
    await page.locator('form').getByRole('button',{name:'Войти',exact:true}).click();
    await expect(page).toHaveURL('/app');
  }
  async function chooseUniversity(page:Page) {
    await page.getByRole('button',{name:/^Выбрать вуз/}).click();
    await page.getByRole('searchbox',{name:'Поиск вуза по названию'}).fill('учебный');
    await page.getByRole('button',{name:'Учебный университет · Москва'}).click();
  }
  async function assign(name:string,number:string) {
    const member=a.locator('article').filter({has:a.getByRole('heading',{name,exact:true})});
    await member.getByRole('button',{name:'Управление участником'}).click();
    await member.getByRole('button',{name:'Назначить комнату'}).click();
    const dialog=a.getByRole('dialog');
    await dialog.getByLabel('Комната',{exact:true}).selectOption({label:'Комната '+number});
    await dialog.getByRole('button',{name:'Сохранить комнату'}).click();
    await expect(member).toContainText('Комната '+number);
  }
  async function inviteNeighbor() {
    await a.goto('/app/people');
    await a.getByLabel('Имя или username').fill('neighbor'+tag);
    await a.getByRole('button',{name:'Найти',exact:true}).click();
    const profile=a.locator('article').filter({has:a.getByRole('heading',{name:'neighbor',exact:true})});
    await profile.getByRole('button',{name:'Действия с профилем'}).click();
    await profile.getByRole('button',{name:'Пригласить в квартиру',exact:true}).click();
  }

  try {
    await register(a,'owner');
    await register(b,'neighbor');
    await a.goto('/app/block');
    await a.getByLabel('Формат проживания').selectOption({label:'Квартира'});
    await chooseUniversity(a);
    await a.getByLabel('Название или номер квартиры').fill('18 '+tag);
    await a.getByRole('button',{name:'Создать квартиру'}).click();
    await expect(a.getByRole('heading',{name:'Квартира 18 '+tag})).toBeVisible();
    await expect(a.getByRole('heading',{name:'Моя квартира',level:1})).toBeVisible();
    await expect(a).toHaveTitle('Моя квартира — Dormly');
    await expect(a.getByRole('link',{name:'Моё жильё',exact:true})).toHaveAttribute('aria-current','page');
    await a.getByRole('button',{name:'Действия с жильём'}).click();
    await expect(a.getByRole('button',{name:'Покинуть квартиру',exact:true})).toBeVisible();
    await expect(a.getByRole('button',{name:'Архивировать квартиру',exact:true})).toBeVisible();
    await a.keyboard.press('Escape');
    await inviteNeighbor();
    await expect(a.locator('#prototype-toast')).toHaveText('Приглашение отправлено');
    await b.goto('/app');
    await expect(b.getByText('Тебя пригласили в квартиру 18 '+tag,{exact:true})).toBeVisible();
    await b.goto('/app/notifications');
    await b.getByRole('link',{name:'Приглашение в жилую группу',exact:true}).click();
    await b.getByRole('button',{name:'Принять',exact:true}).click();
    await expect(b.getByRole('heading',{name:'Квартира 18 '+tag})).toBeVisible();
    await expect(b.getByRole('heading',{name:'Моя квартира',level:1})).toBeVisible();
    await inviteNeighbor();
    await expect(a.locator('#prototype-toast')).toHaveText('Пользователь уже состоит в жилой группе');
    await b.goto('/app/chats');
    await expect(b.getByRole('button',{name:'Чат квартиры',exact:true})).toBeVisible();
    await b.goto('/app/expenses');
    await expect(b.getByRole('heading',{name:'Расчёты квартиры',exact:true})).toBeVisible();
    await b.goto('/app/settings');
    await expect(b.getByRole('link',{name:'Моё жильё',exact:true})).toBeVisible();
    await a.goto('/app/block');
    for (const number of ['101','102']) {
      await a.getByLabel('Номер комнаты').fill(number);
      await a.getByRole('button',{name:'Добавить комнату'}).click();
      await expect(a.getByRole('listitem').filter({hasText:'Комната '+number})).toBeVisible();
    }
    await assign('owner','101');
    await assign('neighbor','102');

    const roomTab=(page:Page)=>page.getByRole('link',{name:'Моя комната',exact:true});
    const taskDialog=a.getByRole('dialog');
    await a.goto('/app/shopping');
    await roomTab(a).click();
    await a.getByRole('button',{name:'Новый список'}).click();
    await taskDialog.getByLabel('Название',{exact:true}).fill('Покупки 101');
    await expect(taskDialog.getByLabel('Область списка').locator('option:checked')).toHaveText('Моя комната');
    await taskDialog.getByRole('button',{name:'Сохранить',exact:true}).click();
    await a.getByRole('button',{name:'Добавить товар'}).click();
    await taskDialog.getByLabel('Название товара').fill('Чай комнаты 101');
    await expect(taskDialog.getByLabel('Ответственный').locator('option').filter({hasText:'neighbor'})).toHaveCount(0);
    await taskDialog.getByRole('button',{name:'Сохранить',exact:true}).click();
    await expect(a.getByRole('heading',{name:'Чай комнаты 101'})).toBeVisible();
    await b.goto('/app/shopping?scope=room');
    await expect(b.getByRole('button',{name:'Новый список'})).toBeVisible();
    await expect(b.getByText('Покупки 101',{exact:true})).toHaveCount(0);

    await a.goto('/app');
    await expect(a.locator('[data-home-card=shopping]')).toContainText('Чай комнаты 101');
    await a.goto('/app/tasks/calendar?scope=room');
    await a.getByRole('button',{name:'Повторяющееся дежурство',exact:true}).click();
    await taskDialog.getByLabel('Название',{exact:true}).fill('Дежурство 101');
    await expect(taskDialog.getByLabel('Область дежурства').locator('option:checked')).toHaveText('Комната 101');
    await taskDialog.getByRole('button',{name:'Сохранить',exact:true}).click();
    await expect(a.getByText('Дежурство 101',{exact:true}).first()).toBeVisible();
    await b.goto('/app/tasks/calendar?scope=room');
    await expect(b.getByText('Повторений пока нет')).toBeVisible();

    await a.goto('/app/chats');
    await a.getByRole('button',{name:'Чат комнаты 101',exact:true}).click();
    await a.getByLabel('Сообщение',{exact:true}).fill('Только для комнаты 101');
    await a.getByRole('button',{name:'Отправить',exact:true}).click();
    await expect(a.getByRole('region',{name:'Переписка'})).toContainText('Только для комнаты 101');
    await b.goto('/app/chats');
    await expect(b.getByRole('button',{name:'Чат комнаты 102',exact:true})).toBeVisible();
    await expect(b.getByRole('button',{name:'Чат комнаты 101',exact:true})).toHaveCount(0);

    await a.goto('/app/tasks');
    await b.goto('/app/tasks');
    const secret='Проветрить комнату';
    const shared='Убрать прихожую';
    await a.getByRole('button',{name:'Новая задача'}).click();
    await taskDialog.getByLabel('Название',{exact:true}).fill(secret);
    await taskDialog.getByLabel('Область задачи').selectOption({label:'Комната 101'});
    await expect(taskDialog.getByRole('checkbox',{name:/neighbor/})).toBeHidden();
    await expect(taskDialog.getByRole('checkbox',{name:/owner/})).toBeEnabled();
    await taskDialog.getByRole('button',{name:'Сохранить',exact:true}).click();
    await expect(a.getByRole('heading',{name:secret})).toBeVisible();
    await a.getByRole('button',{name:'Новая задача'}).click();
    await taskDialog.getByLabel('Название',{exact:true}).fill(shared);
    await taskDialog.getByLabel('Область задачи').selectOption({label:'Вся группа'});
    await expect(taskDialog.getByRole('checkbox',{name:/neighbor/})).toBeEnabled();
    await taskDialog.getByRole('button',{name:'Сохранить',exact:true}).click();
    await expect(a.getByRole('heading',{name:shared})).toBeVisible();
    await expect(b.getByRole('heading',{name:shared})).toBeVisible({timeout:12_000});
    await expect(b.getByText(secret,{exact:true})).toHaveCount(0);

    await a.goto('/app/block');
    await assign('neighbor','101');
    const chatB=await b.context().newPage();
    await chatB.goto('/app/chats');
    await chatB.getByRole('button',{name:'Чат комнаты 101',exact:true}).click();
    await expect(chatB.getByText('Сообщений пока нет')).toBeVisible();
    await a.goto('/app/expenses?scope=room');
    await a.getByRole('button',{name:'Добавить расход'}).click();
    await taskDialog.getByLabel('Название расхода').fill('Расход 101');
    await taskDialog.getByLabel('Фактическая сумма, ₽').fill('5,00');
    await taskDialog.getByRole('checkbox',{name:/neighbor/}).check();
    await taskDialog.getByRole('button',{name:'Сохранить',exact:true}).click();
    await expect(a.getByRole('heading',{name:'Расход 101'})).toBeVisible();
    await roomTab(b).click();
    const otherTask=b.locator('article').filter({has:b.getByRole('heading',{name:secret,exact:true})});
    await expect(otherTask).toBeVisible({timeout:10_000});
    await a.goto('/app/tasks?scope=room');
    const ownerTask=a.locator('article').filter({has:a.getByRole('heading',{name:secret,exact:true})});
    await ownerTask.getByRole('button',{name:'Действия задачи'}).click();
    await ownerTask.getByRole('button',{name:'Изменить',exact:true}).click();
    await taskDialog.getByRole('checkbox',{name:/neighbor/}).check();
    await taskDialog.getByRole('button',{name:'Сохранить',exact:true}).click();
    await expect(taskDialog).not.toBeVisible();

    const inbox=await b.context().newPage();
    await inbox.goto('/app/notifications');
    const privateNotice=inbox.getByRole('link',{name:'Вам назначили задачу'});
    await expect(privateNotice).toBeVisible({timeout:12_000});
    const captured=Promise.withResolvers<void>(), release=Promise.withResolvers<void>();
    await inbox.route(url=>url.pathname==='/api/v1/me/notifications'&&url.searchParams.get('unread')==='true',async route=>{
      const response=await route.fetch();
      captured.resolve();
      await release.promise;
      await route.fulfill({response});
    },{times:1});
    await inbox.getByRole('button',{name:'Непрочитанные',exact:true}).click();
    await captured.promise;

    await otherTask.getByRole('button',{name:'Действия задачи'}).click();
    await otherTask.getByRole('button',{name:'История'}).click();
    await expect(b.getByRole('dialog')).toBeVisible();
    // The targeted socket event must clear the old view even if the membership refresh fails.
    await b.route('**/api/v1/me/block',route=>route.fulfill({status:503}));
    await a.goto('/app/block');
    await assign('neighbor','102');
    await expect(chatB.getByRole('button',{name:'Чат комнаты 102',exact:true})).toBeVisible({timeout:10_000});
    await expect(chatB.getByRole('button',{name:'Чат комнаты 101',exact:true})).toHaveCount(0);
    await expect(b.getByRole('dialog')).not.toBeVisible({timeout:10_000});
    await expect(otherTask).toHaveCount(0);
    await b.unroute('**/api/v1/me/block');
    await b.getByRole('link',{name:'Общие',exact:true}).click();
    await expect(b.getByRole('heading',{name:shared})).toBeVisible({timeout:10_000});
    await expect(privateNotice).toHaveCount(0);
    await expect(inbox.getByText('Непрочитанных · 0')).toBeVisible();
    const delayed=inbox.waitForResponse(response=>new URL(response.url()).searchParams.get('unread')==='true');
    release.resolve();
    await delayed;
    await expect(privateNotice).toHaveCount(0);
    await b.goto('/app/expenses?scope=room');
    await expect(b.getByRole('heading',{name:'Личные расчёты после переезда'})).toBeVisible();
    await expect(b.getByText('Расход 101',{exact:true})).toHaveCount(0);
    await b.getByRole('button',{name:'Сообщить о погашении'}).click();
    await b.getByRole('dialog').getByLabel('Сумма, ₽').fill('2,50');
    await b.getByRole('dialog').getByRole('button',{name:'Отправить',exact:true}).click();
    await expect(b.getByText(/Ожидает подтверждения/)).toBeVisible();
    await expect(b.getByText(/Объект недоступен/)).toHaveCount(0);

    await register(c,'single');
    await c.goto('/app/block');
    await c.getByLabel('Формат проживания').selectOption({label:'Отдельная комната'});
    await chooseUniversity(c);
    await c.getByLabel('Название или номер комнаты').fill('340 '+tag);
    await c.getByRole('button',{name:'Создать комнату'}).click();
    await expect(c.getByRole('heading',{name:'Комната 340 '+tag})).toBeVisible();
    await expect(c.getByRole('heading',{name:'Моя комната',level:1})).toBeVisible();
    await expect(c.getByRole('heading',{name:'Комнаты',exact:true})).toHaveCount(0);
    await c.setViewportSize({width:375,height:812});
    await expect(c.getByRole('navigation',{name:'Разделы Dormly',exact:true})
      .getByRole('link',{name:'Моё жильё',exact:true})).toHaveAttribute('aria-current','page');
    await c.getByRole('button',{name:'Сменить жильё',exact:true}).click();
    await expect(c.getByRole('dialog').getByRole('button',{name:'Покинуть комнату и выбрать другое жильё'})).toBeVisible();
    await c.getByRole('dialog').getByRole('button',{name:'Отмена',exact:true}).click();
    await c.goto('/app/chats');
    await expect(c.getByRole('button',{name:'Чат комнаты',exact:true})).toBeVisible();
    await c.goto('/app/events');
    await c.getByRole('button',{name:'Создать мероприятие',exact:true}).click();
    await expect(c.getByLabel('Кто увидит').locator('option[value="block"]')).toHaveText('Жилая группа');
    await c.goto('/app/tasks');
    await expect(c.getByRole('navigation',{name:'Область доступа'})).toHaveCount(0);
    await c.getByRole('button',{name:'Новая задача'}).click();
    const solo=c.getByRole('dialog');
    await expect(solo.getByLabel('Область задачи')).toHaveCount(0);
    await solo.getByLabel('Название',{exact:true}).fill('Собрать вещи');
    await solo.getByRole('button',{name:'Сохранить',exact:true}).click();
    await expect(c.getByRole('heading',{name:'Собрать вещи'})).toBeVisible();
    await expect(c.getByRole('heading',{name:shared})).toHaveCount(0);
  } finally {
    await Promise.all(contexts.map(context=>context.close()));
  }
});
