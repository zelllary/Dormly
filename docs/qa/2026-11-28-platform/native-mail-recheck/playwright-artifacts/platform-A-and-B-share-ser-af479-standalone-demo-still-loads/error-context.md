# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: platform.spec.ts >> A and B share server tasks, C has no access, standalone demo still loads
- Location: tests\platform.spec.ts:5:1

# Error details

```
Test timeout of 70000ms exceeded.
```

```
Error: expect(locator).toBeVisible() failed

Locator: getByRole('heading', { name: 'Привет, clara!' })
Expected: visible
Timeout: 5000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" with timeout 5000ms
  - waiting for getByRole('heading', { name: 'Привет, clara!' })

```

# Page snapshot

```yaml
- generic [active] [ref=e1]:
  - link "К содержимому" [ref=e2] [cursor=pointer]:
    - /url: "#prototype-main"
  - banner [ref=e3]:
    - link "Dormly — главная" [ref=e4] [cursor=pointer]:
      - /url: /app
      - img [ref=e5]
      - text: Dormly
    - link "Уведомления" [ref=e8] [cursor=pointer]:
      - /url: /app/notifications
      - img [ref=e9]
    - link "Профиль · anna" [ref=e11] [cursor=pointer]:
      - /url: /app/profile
      - generic [ref=e12]: A
  - navigation "Разделы Dormly" [ref=e13]:
    - link "Главная" [ref=e14] [cursor=pointer]:
      - /url: /app
      - generic [ref=e15]: ⌂
      - text: Главная
    - link "Мой блок" [ref=e16] [cursor=pointer]:
      - /url: /app/block
      - generic [ref=e17]: ▣
      - text: Мой блок
    - link "Быт" [ref=e18] [cursor=pointer]:
      - /url: /app?section=life
      - generic [ref=e19]: ☷
      - text: Быт
    - link "Общение" [ref=e20] [cursor=pointer]:
      - /url: /app?section=social
      - generic [ref=e21]: ▤
      - text: Общение
  - main [ref=e23]:
    - generic [ref=e24]:
      - generic [ref=e25]:
        - heading "Дежурства" [level=1] [ref=e26]
        - paragraph [ref=e27]: Блок A-b82dd5db7d · Europe/Moscow
      - button "Разовое дежурство" [ref=e29] [cursor=pointer]
    - generic [ref=e30]:
      - button "Повторяющееся дежурство" [ref=e31] [cursor=pointer]
      - link "Список задач" [ref=e32] [cursor=pointer]:
        - /url: /app/tasks
      - group [ref=e33]:
        - button "Другие действия" [ref=e34] [cursor=pointer]:
          - img [ref=e35]
    - group [ref=e36]:
      - generic "Фильтры" [ref=e37] [cursor=pointer]
      - option "Все категории" [selected]
      - option "Уборка"
      - option "Кухня"
      - option "Покупки"
      - option "Общие дела"
    - generic [ref=e38]:
      - generic [ref=e39]:
        - heading "Календарь" [level=2] [ref=e40]
        - generic [ref=e41]:
          - button "Предыдущий месяц" [ref=e42] [cursor=pointer]: ‹
          - heading "ноябрь 2026 г." [level=3] [ref=e43]
          - button "Следующий месяц" [ref=e44] [cursor=pointer]: ›
        - generic [ref=e45]:
          - generic [ref=e46]: Пн
          - generic [ref=e47]: Вт
          - generic [ref=e48]: Ср
          - generic [ref=e49]: Чт
          - generic [ref=e50]: Пт
          - generic [ref=e51]: Сб
          - generic [ref=e52]: Вс
          - 'button "2026-11-01 · Дел: 0" [ref=e59] [cursor=pointer]':
            - generic [ref=e60]: "1"
          - 'button "2026-11-02 · Дел: 0" [ref=e61] [cursor=pointer]':
            - generic [ref=e62]: "2"
          - 'button "2026-11-03 · Дел: 0" [ref=e63] [cursor=pointer]':
            - generic [ref=e64]: "3"
          - 'button "2026-11-04 · Дел: 0" [ref=e65] [cursor=pointer]':
            - generic [ref=e66]: "4"
          - 'button "2026-11-05 · Дел: 0" [ref=e67] [cursor=pointer]':
            - generic [ref=e68]: "5"
          - 'button "2026-11-06 · Дел: 0" [ref=e69] [cursor=pointer]':
            - generic [ref=e70]: "6"
          - 'button "2026-11-07 · Дел: 0" [ref=e71] [cursor=pointer]':
            - generic [ref=e72]: "7"
          - 'button "2026-11-08 · Дел: 0" [ref=e73] [cursor=pointer]':
            - generic [ref=e74]: "8"
          - 'button "2026-11-09 · Дел: 0" [ref=e75] [cursor=pointer]':
            - generic [ref=e76]: "9"
          - 'button "2026-11-10 · Дел: 0" [ref=e77] [cursor=pointer]':
            - generic [ref=e78]: "10"
          - 'button "2026-11-11 · Дел: 0" [ref=e79] [cursor=pointer]':
            - generic [ref=e80]: "11"
          - 'button "2026-11-12 · Дел: 0" [ref=e81] [cursor=pointer]':
            - generic [ref=e82]: "12"
          - 'button "2026-11-13 · Дел: 0" [ref=e83] [cursor=pointer]':
            - generic [ref=e84]: "13"
          - 'button "2026-11-14 · Дел: 0" [ref=e85] [cursor=pointer]':
            - generic [ref=e86]: "14"
          - 'button "2026-11-15 · Дел: 0" [ref=e87] [cursor=pointer]':
            - generic [ref=e88]: "15"
          - 'button "2026-11-16 · Дел: 0" [ref=e89] [cursor=pointer]':
            - generic [ref=e90]: "16"
          - 'button "2026-11-17 · Дел: 0" [ref=e91] [cursor=pointer]':
            - generic [ref=e92]: "17"
          - 'button "2026-11-18 · Дел: 0" [ref=e93] [cursor=pointer]':
            - generic [ref=e94]: "18"
          - 'button "2026-11-19 · Дел: 0" [ref=e95] [cursor=pointer]':
            - generic [ref=e96]: "19"
          - 'button "2026-11-20 · Дел: 0" [ref=e97] [cursor=pointer]':
            - generic [ref=e98]: "20"
          - 'button "2026-11-21 · Дел: 0" [ref=e99] [cursor=pointer]':
            - generic [ref=e100]: "21"
          - 'button "2026-11-22 · Дел: 0" [ref=e101] [cursor=pointer]':
            - generic [ref=e102]: "22"
          - 'button "2026-11-23 · Дел: 0" [ref=e103] [cursor=pointer]':
            - generic [ref=e104]: "23"
          - 'button "2026-11-24 · Дел: 0" [ref=e105] [cursor=pointer]':
            - generic [ref=e106]: "24"
          - 'button "2026-11-25 · Дел: 0" [ref=e107] [cursor=pointer]':
            - generic [ref=e108]: "25"
          - 'button "2026-11-26 · Дел: 0" [ref=e109] [cursor=pointer]':
            - generic [ref=e110]: "26"
          - 'button "2026-11-27 · Дел: 0" [ref=e111] [cursor=pointer]':
            - generic [ref=e112]: "27"
          - 'button "2026-11-28 · Дел: 0" [ref=e113] [cursor=pointer]':
            - generic [ref=e114]: "28"
          - 'button "2026-11-29 · Дел: 2" [pressed] [ref=e115] [cursor=pointer]':
            - generic [ref=e116]: "29"
            - generic [ref=e117]: "2"
          - 'button "2026-11-30 · Дел: 1" [ref=e118] [cursor=pointer]':
            - generic [ref=e119]: "30"
            - generic [ref=e120]: "1"
      - generic [ref=e127]:
        - heading "Повестка" [level=2] [ref=e128]
        - generic [ref=e129]:
          - heading "29 ноября" [level=3] [ref=e130]
          - article [ref=e131]:
            - checkbox "Выполнить" [ref=e132] [cursor=pointer]
            - generic [ref=e133]:
              - heading "Повтор b82dd5db7d" [level=3] [ref=e134]
              - paragraph [ref=e135]: Уборка · 29.11.2026, 18:00 · Без исполнителя
              - generic [ref=e136]: Повторяется
            - button "Взять себе" [ref=e137] [cursor=pointer]
            - group [ref=e138]:
              - button "Действия задачи" [ref=e139] [cursor=pointer]:
                - img [ref=e140]
          - article [ref=e141]:
            - checkbox "Возобновить" [checked] [ref=e142] [cursor=pointer]: ✓
            - generic [ref=e143]:
              - heading "Дежурство b82dd5db7d" [level=3] [ref=e144]
              - paragraph [ref=e145]: Уборка · 29.11.2026, 21:02 · boris
              - generic [ref=e146]: Выполнена
            - group [ref=e147]:
              - button "Действия задачи" [ref=e148] [cursor=pointer]:
                - img [ref=e149]
    - generic [ref=e150]:
      - heading "Серии дежурств" [level=2] [ref=e151]
      - generic [ref=e152]:
        - generic [ref=e153]:
          - strong [ref=e154]: Повтор b82dd5db7d
          - paragraph [ref=e155]: Активна
        - group [ref=e156]:
          - button "Действия серии" [ref=e157] [cursor=pointer]:
            - img [ref=e158]
  - contentinfo [ref=e159]:
    - link "Dormly" [ref=e160] [cursor=pointer]:
      - /url: /app
    - paragraph [ref=e161]: Уют — это когда вместе
    - generic [ref=e162]: Аккаунты, блоки и общие дела
  - status: Серия сохранена
```

# Test source

```ts
  1   | import { test, expect, type Page } from '@playwright/test';
  2   | import { randomBytes } from 'node:crypto';
  3   | import { mailLink, password } from './helpers.ts';
  4   | 
  5   | test('A and B share server tasks, C has no access, standalone demo still loads',async({browser})=>{
  6   |   const a=await browser.newContext();
  7   |   const b=await browser.newContext();
  8   |   const c=await browser.newContext();
  9   |   const tag=randomBytes(5).toString('hex');
  10  |   const userA=await a.newPage();
  11  |   const userB=await b.newPage();
  12  |   const userC=await c.newPage();
  13  |   async function account(page:Page,prefix:string) {
  14  |     const email=prefix+tag+'@example.test';
  15  |     await page.goto('/register');
  16  |     await page.getByLabel('Имя',{exact:true}).fill(prefix);
  17  |     await page.getByLabel('Username').fill(prefix+tag);
  18  |     await page.getByLabel('Email').fill(email);
  19  |     await page.getByLabel('Пароль',{exact:true}).fill(password);
  20  |     await page.getByRole('button',{name:'Зарегистрироваться'}).click();
  21  |     await expect(page).toHaveURL('/verify-email');
  22  |     const link=await mailLink(email,'verify-email');
  23  |     await page.goto(link);
  24  |     await page.getByRole('button',{name:'Подтвердить почту'}).click();
  25  |     await expect(page).toHaveURL('/login?verified=1');
  26  |     await page.getByLabel('Email').fill(email);
  27  |     await page.getByLabel('Пароль',{exact:true}).fill(password);
  28  |     await page.locator('form').getByRole('button',{name:'Войти'}).click();
  29  |     await expect(page).toHaveURL('/app');
> 30  |     await expect(page.getByRole('heading',{name:'Привет, '+prefix+'!'})).toBeVisible();
      |                                                                          ^ Error: expect(locator).toBeVisible() failed
  31  |     await expect(page.getByRole('link',{name:'Открыть «Мой блок»'})).toBeVisible();
  32  |     await page.getByRole('link',{name:'Открыть «Мой блок»'}).click();
  33  |     await expect(page).toHaveURL('/app/block');
  34  |   }
  35  |   async function block(page:Page,label:string) {
  36  |     await page.getByLabel('Вуз',{exact:true}).selectOption({label:'Учебный университет'});
  37  |     await page.getByLabel('Общежитие',{exact:true}).selectOption({label:'Учебное общежитие'});
  38  |     await page.getByLabel('Этаж',{exact:true}).selectOption({label:'3'});
  39  |     await page.getByLabel('Номер блока').fill(label);
  40  |     await page.getByRole('button',{name:'Создать блок'}).click();
  41  |     const code=page.locator('code');
  42  |     await expect(code).toBeVisible();
  43  |     return (await code.textContent())!;
  44  |   }
  45  |   await account(userA,'anna');
  46  |   const blockId=await block(userA,'A-'+tag);
  47  |   await account(userB,'boris');
  48  |   await userB.getByLabel('Код блока').fill(blockId);
  49  |   await userB.getByRole('button',{name:'Отправить заявку'}).click();
  50  |   await expect(userB.getByText('Заявка отправлена администратору')).toBeVisible();
  51  |   await userA.reload();
  52  |   await userA.getByRole('button',{name:'Одобрить'}).click();
  53  |   await expect(userA.getByText('Новых заявок нет')).toBeVisible();
  54  |   await userA.goto('/app/tasks');
  55  |   await userB.goto('/app/tasks');
  56  |   await userA.getByRole('button',{name:'Новая задача'}).click();
  57  |   const dialog=userA.getByRole('dialog');
  58  |   const title='Дежурство '+tag;
  59  |   await dialog.getByLabel('Название',{exact:true}).fill(title);
  60  |   await dialog.getByLabel('boris · @boris'+tag).check();
  61  |   await dialog.locator('[name=dueAt]').fill(new Date(Date.now()+86400000).toISOString().slice(0,16));
  62  |   await dialog.getByRole('button',{name:'Сохранить'}).click();
  63  |   const card=userB.getByRole('article').filter({hasText:title});
  64  |   await expect(card).toBeVisible({timeout:10_000});
  65  |   await userB.goto('/app');
  66  |   await expect(userB.locator('[data-home-card=tasks]').getByText(title,{exact:true})).toBeVisible();
  67  |   await userB.getByRole('link',{name:'Мои задачи',exact:true}).click();
  68  |   await expect(userB).toHaveURL('/app/tasks?mine=1');
  69  |   await card.getByRole('checkbox',{name:'Выполнить'}).click();
  70  |   await expect(userA.getByRole('article').filter({hasText:title})).toContainText('Выполнена',{timeout:10_000});
  71  | 
  72  |   await userA.setViewportSize({width:360,height:800});
  73  |   await userA.goto('/app');
  74  |   await expect(userA.getByRole('heading',{name:'Мои дела'})).toBeVisible();
  75  |   await expect(userA.getByText('Открытых расчётов нет')).toBeVisible();
  76  |   await userA.getByRole('link',{name:'Быт',exact:true}).click();
  77  |   await expect(userA).toHaveURL('/app?section=life');
  78  |   await userA.getByRole('link',{name:'Дежурства',exact:true}).click();
  79  |   await expect(userA).toHaveURL('/app/tasks/calendar');
  80  |   await expect(userA.locator('.calendar-grid .today')).toHaveCount(1);
  81  |   await expect.poll(()=>userA.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  82  |   await userA.getByRole('button',{name:'Повторяющееся дежурство'}).click();
  83  |   await userA.getByRole('dialog').getByLabel('Название',{exact:true}).fill('Повтор '+tag);
  84  |   await userA.getByRole('dialog').getByRole('button',{name:'Сохранить'}).click();
  85  |   await expect(userA.getByRole('dialog')).toHaveCount(0);
  86  |   await expect(userA.getByText('Серия сохранена')).toBeVisible();
  87  | 
  88  |   await account(userC,'clara');
  89  |   await block(userC,'C-'+tag);
  90  |   const own=await userA.evaluate(async ({id,title})=>{
  91  |     const result=await (await fetch('/api/v1/blocks/'+id+'/tasks')).json();
  92  |     return result.data.find((item:{title:string})=>item.title===title);
  93  |   },{id:blockId,title});
  94  |   const denied=await userC.request.get('/api/v1/tasks/'+own.id);
  95  |   expect(denied.status()).toBe(404);
  96  |   await userC.goto('/app/tasks');
  97  |   await expect(userC.getByText(title)).toHaveCount(0);
  98  |   await userC.goto('/tasks.html');
  99  |   await expect(userC.getByText('Интерактивный прототип')).toBeVisible();
  100 |   await userC.goto('/shopping.html');
  101 |   await expect(userC.getByText('Новый список')).toBeVisible();
  102 |   await Promise.all([a.close(),b.close(),c.close()]);
  103 | });
  104 | 
```