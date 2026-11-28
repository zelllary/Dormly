// Focused BUG-001 regression. Takes an archived checkout, evidence directory,
// and Edge executable. Requires Playwright from that checkout's node_modules.
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const [checkoutArg, outputArg, edge] = process.argv.slice(2);
const checkout = path.resolve(checkoutArg), output = path.resolve(outputArg);
const workspace = path.resolve(__dirname, '../../..');
if (!output.startsWith(path.join(workspace, 'docs', 'qa') + path.sep)) throw Error('Output must stay in docs/qa');
const {chromium} = require(path.join(checkout, 'node_modules', 'playwright'));
const cases = [];
let browser;
const server = http.createServer(async (req, res) => {
  try {
    const relative = decodeURIComponent(new URL(req.url, 'http://localhost').pathname).replace(/^\/+/, '');
    const target = path.resolve(checkout, relative || 'index.html');
    if (!target.startsWith(checkout + path.sep)) { res.writeHead(403); return res.end(); }
    const types = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml'};
    const data = await fs.readFile(target);
    res.writeHead(200, {'Content-Type':types[path.extname(target)] || 'application/octet-stream'});
    res.end(data);
  } catch { res.writeHead(404); res.end(); }
});
async function observe(id, page, expected) {
  const actual = await page.evaluate(() => {
    const date = new Date();
    return {localDate:[date.getFullYear(),date.getMonth()+1,date.getDate()],
      month:document.querySelector('.calendar-heading h3')?.textContent,
      today:[...document.querySelectorAll('.calendar-cell.today > span')].map(el=>el.textContent)};
  });
  const passed = actual.month === expected.month && JSON.stringify(actual.today) === JSON.stringify(expected.today);
  cases.push({id,status:passed?'passed':'failed',expected,actual});
}
(async () => {
  await fs.mkdir(output, {recursive:true});
  try { await fs.access(path.join(output,'calendar-results.json')); throw Error('Existing evidence must not be overwritten'); }
  catch (error) { if(error.code !== 'ENOENT') throw error; }
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  try {
    browser = await chromium.launch({executablePath:edge, headless:true});
    for (const scenario of [{label:'actual',time:null},{label:'year-boundary',time:'2027-01-02T12:00:00+03:00'}]) {
      const context = await browser.newContext({timezoneId:'Europe/Moscow',viewport:{width:1280,height:900}});
      const page = await context.newPage();
      if (scenario.time) await page.clock.install({time:new Date(scenario.time)});
      await page.goto(origin+'/tasks.html#calendar');
      await page.locator('.calendar-heading h3').waitFor();
      const expected = await page.evaluate(() => {
        const d=new Date();
        return {month:new Intl.DateTimeFormat('ru-RU',{month:'long'}).format(d)+' '+d.getFullYear(),today:[String(d.getDate())]};
      });
      await observe('CAL-'+scenario.label, page, expected);
      await page.screenshot({path:path.join(output,'calendar-'+scenario.label+'.png'),fullPage:true});
      if (scenario.time) {
        await page.locator('[data-action=calendar-prev]').click();
        await observe('CAL-previous-month',page,{month:'декабрь 2026',today:[]});
      }
      await context.close();
    }
    const source = await fs.readFile(path.join(checkout,'prototype.js'));
    const report = {date:'2026-11-28',sourceCommit:'e78a1630c535cdae9fd5cead45f31f3d45348ea7',
      method:'Headless Edge via Playwright; actual date plus emulated year boundary; static HTML demo only',
      browser:browser.version(),timezone:'Europe/Moscow',prototypeSha256:crypto.createHash('sha256').update(source).digest('hex'),cases};
    await fs.writeFile(path.join(output,'calendar-results.json'),JSON.stringify(report,null,2));
    console.log(JSON.stringify(report,null,2));
    process.exitCode = cases.some(c=>c.status!=='passed') ? 1 : 0;
  } finally { await browser?.close(); await new Promise(resolve=>server.close(resolve)); }
})().catch(error=>{console.error(error);server.close();process.exitCode=2;});
