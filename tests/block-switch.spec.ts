import {test,expect,type Page} from '@playwright/test';
import {randomBytes} from 'node:crypto';
import {mailLink,password} from './helpers.ts';

test('visible relocation flow supports cancellation, successor, approved joining and an empty block',async({browser},testInfo)=>{
  test.setTimeout(180_000);
  const contexts=await Promise.all([browser.newContext(),browser.newContext(),browser.newContext()]);
  const [a,b,c]=await Promise.all(contexts.map(context=>context.newPage()));
  const tag=randomBytes(5).toString('hex');
  async function api(page:Page,path:string,method='GET',body?:unknown) {
    return page.evaluate(async({path,method,body})=>{
      const headers:Record<string,string>={};
      if(method!=='GET') {
        const csrf=await fetch('/api/v1/auth/csrf').then(r=>r.json());
        headers['x-csrf-token']=csrf.data.token;
      }
      if(body!==undefined) headers['content-type']='application/json';
      const response=await fetch('/api/v1'+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
      return {status:response.status,body:response.status===204?null:await response.json()};
    },{path,method,body});
  }
  async function account(page:Page,name:string) {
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
    return (await api(page,'/auth/session')).body.data.id as string;
  }
  try {
    await account(a,'anna');
    const bId=await account(b,'boris');
    await account(c,'clara');
    const floorId='10000000-0000-4000-8000-000000000003';
    const old=(await api(a,'/blocks','POST',{floorId,label:'Old-'+tag})).body.data.id;
    const next=(await api(c,'/blocks','POST',{floorId,label:'Next-'+tag})).body.data.id;
    const invite=(await api(a,'/blocks/'+old+'/invitations','POST',{inviteeId:bId})).body.data.id;
    expect((await api(b,'/invitations/'+invite+'/accept','POST')).status).toBe(200);
    await a.goto('/app/block');
    await expect(a.getByRole('heading',{name:'Мой блок',level:1})).toBeVisible();
    await expect(a.getByRole('link',{name:'Моё жильё',exact:true})).toHaveAttribute('aria-current','page');
    await expect(a.getByText('Код приглашения',{exact:true})).toBeVisible();
    await a.getByRole('button',{name:'Действия с жильём'}).click();
    await expect(a.getByRole('button',{name:'Покинуть блок',exact:true})).toBeVisible();
    await expect(a.getByRole('button',{name:'Архивировать блок',exact:true})).toBeVisible();
    await a.keyboard.press('Escape');
    const change=a.getByRole('button',{name:'Сменить жильё',exact:true});
    const dialog=a.getByRole('dialog');
    const leaveName='Покинуть блок и выбрать другое жильё';
    await change.click();
    await expect(dialog).toHaveAccessibleName('Сменить жильё');
    await dialog.getByRole('button',{name:'Отмена',exact:true}).click();
    await expect(dialog).not.toBeVisible();
    await expect(change).toBeFocused();
    expect((await api(a,'/me/block')).body.data.id).toBe(old);
    await change.click();
    const confirm=dialog.getByRole('checkbox');
    await dialog.getByRole('button',{name:leaveName}).click();
    await expect(dialog).toBeVisible();
    expect((await api(a,'/me/block')).body.data.role).toBe('admin');
    await dialog.getByLabel('Новый администратор',{exact:true}).selectOption(bId);
    await confirm.check();
    await a.screenshot({path:testInfo.outputPath('block-switch-dialog.png'),fullPage:true});
    await dialog.getByRole('button',{name:leaveName}).click();
    await expect(a).toHaveURL('/app/block?changed=1');
    await expect(a.getByText('Вы покинули прежнюю группу.',{exact:false})).toBeVisible();
    await expect(a.getByRole('heading',{name:'Моё жильё',level:1})).toBeVisible();
    await expect(a.getByRole('heading',{name:'Создать группу',exact:true})).toBeVisible();
    await expect(a.getByRole('heading',{name:'Вступить по коду',exact:true})).toBeVisible();
    expect((await api(a,'/blocks/'+old+'/tasks')).status).toBe(404);
    await b.goto('/app/block');
    expect((await api(b,'/me/block')).body.data.role).toBe('admin');
    await a.getByLabel('Код приглашения',{exact:true}).fill(next);
    await a.getByRole('button',{name:'Отправить заявку',exact:true}).click();
    await expect(a.getByText('Заявка отправлена администратору',{exact:true})).toBeVisible();
    expect((await api(a,'/blocks/'+next+'/tasks')).status).toBe(404);
    const pending=(await api(c,'/blocks/'+next+'/join-requests')).body.data;
    expect((await api(c,'/join-requests/'+pending[0].id+'/decision','POST',{decision:'approve'})).status).toBe(200);
    await a.reload();
    await expect(a.getByRole('heading',{name:'Блок Next-'+tag})).toBeVisible();
    await a.getByRole('button',{name:'Сменить жильё',exact:true}).click();
    await expect(dialog.getByLabel('Новый администратор',{exact:true})).toHaveCount(0);
    await dialog.getByRole('checkbox').check();
    await dialog.getByRole('button',{name:leaveName}).click();
    await expect(a).toHaveURL('/app/block?changed=1');
    await b.getByRole('button',{name:'Сменить жильё',exact:true}).click();
    await expect(b.getByRole('dialog').getByText(/Вы единственный участник/)).toBeVisible();
    await b.getByRole('dialog').getByRole('checkbox').check();
    await b.getByRole('dialog').getByRole('button',{name:leaveName}).click();
    await expect(b).toHaveURL('/app/block?changed=1');
    await expect(b.getByRole('button',{name:'Создать блок',exact:true})).toBeVisible();
  } finally {await Promise.all(contexts.map(context=>context.close()));}
});
