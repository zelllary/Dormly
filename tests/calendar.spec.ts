import {expect,test} from '@playwright/test';

test.use({timezoneId:'Europe/Moscow'});

test('demo calendar highlights the local current date across the year boundary',async({page})=>{
  const heading=page.locator('.calendar-heading h3');
  const today=page.locator('.calendar-cell.today > span');
  await page.goto('/tasks.html#calendar');
  const actual=await page.evaluate(()=>{
    const date=new Date();
    return {month:new Intl.DateTimeFormat('ru',{month:'long'}).format(date)+' '+date.getFullYear(),day:String(date.getDate())};
  });
  await expect(heading).toHaveText(actual.month);
  await expect(today).toHaveText([actual.day]);

  await page.clock.install({time:new Date('2027-01-02T12:00:00+03:00')});
  await page.reload();
  await expect(heading).toHaveText('январь 2027');
  await expect(today).toHaveText(['2']);
  await page.locator('[data-action=calendar-prev]').click();
  await expect(heading).toHaveText('декабрь 2026');
  await expect(today).toHaveCount(0);
});
