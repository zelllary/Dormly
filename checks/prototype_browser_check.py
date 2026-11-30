"""Browser checks for local design previews; run only with a disposable Edge profile.
Resets dormly.tasks.v1 and dormly.platform-preview.v1 in that browser profile.
See docs/testing.md before running. No application server or database is created.
"""
import argparse,base64,json,os,socket,struct,time,urllib.request
from pathlib import Path
from urllib.parse import urlparse

BASE='http://127.0.0.1:8765/'
targets=json.load(urllib.request.urlopen('http://127.0.0.1:9335/json'))
target=next(t for t in targets if t['type']=='page')
url=urlparse(target['webSocketDebuggerUrl']);sock=socket.create_connection((url.hostname,url.port),timeout=30)
key=base64.b64encode(os.urandom(16)).decode()
sock.sendall((f'GET {url.path} HTTP/1.1\r\nHost: {url.netloc}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\nOrigin: http://localhost:9335\r\n\r\n').encode())
header=b''
while not header.endswith(b'\r\n\r\n'):header+=sock.recv(1)
assert header.startswith(b'HTTP/1.1 101 '),header
errors=[];seq=0;results=[]
def exact(n):
 out=b''
 while len(out)<n:
  chunk=sock.recv(n-len(out))
  if not chunk:raise EOFError()
  out+=chunk
 return out
def call(method,params=None):
 global seq
 seq+=1;ident=seq;data=json.dumps({'id':ident,'method':method,'params':params or {}}).encode();n=len(data);mask=os.urandom(4)
 head=bytes([0x81,0x80|n]) if n<126 else bytes([0x81,0xFE])+struct.pack('!H',n) if n<65536 else bytes([0x81,0xFF])+struct.pack('!Q',n)
 sock.sendall(head+mask+bytes(v^mask[i%4] for i,v in enumerate(data)))
 while True:
  a,b=exact(2);size=b&127
  if size==126:size=struct.unpack('!H',exact(2))[0]
  elif size==127:size=struct.unpack('!Q',exact(8))[0]
  message=json.loads(exact(size))
  if message.get('method')=='Runtime.exceptionThrown':errors.append(message['params']['exceptionDetails'])
  if message.get('id')==ident:
   if 'error' in message:raise RuntimeError(message['error'])
   return message.get('result',{})
def js(code):
 r=call('Runtime.evaluate',{'expression':code,'returnByValue':True,'awaitPromise':True})
 if r.get('exceptionDetails'):raise RuntimeError(r['exceptionDetails'])
 return r.get('result',{}).get('value')
def check(name,condition):
 if not condition:raise AssertionError(name)
 results.append(name)
 print('PASS',name,flush=True)
def viewport(width):call('Emulation.setDeviceMetricsOverride',{'width':width,'height':950,'deviceScaleFactor':1,'mobile':width<760})
def goto(page):
 call('Page.navigate',{'url':BASE+page})
 for _ in range(80):
  if js("location.href==="+json.dumps(BASE+page)+"&&document.readyState==='complete'"):break
  time.sleep(.1)
 js("Promise.race([document.fonts.ready,new Promise(r=>setTimeout(r,3500))]).then(()=>true)")
 return js("({title:document.title,main:!!document.querySelector('#prototype-main'),errorCount:0})")
def click(selector):js(f"document.querySelector({json.dumps(selector)}).focus();document.querySelector({json.dumps(selector)}).click()")
def open_expense_form():
 click('[data-action=new-expense]')
 for _ in range(50):
  if js("Boolean(document.querySelector('dialog[open] [name=amount]'))"):return
  time.sleep(.1)
 raise RuntimeError('Demo expense form did not open')
def fill(selector,value):js(f"document.querySelector({json.dumps(selector)}).value={json.dumps(value)};document.querySelector({json.dumps(selector)}).dispatchEvent(new Event('input',{{bubbles:true}}))")
def submit(selector):js(f"document.querySelector({json.dumps(selector)}).dispatchEvent(new Event('submit',{{bubbles:true,cancelable:true}}))")
def shot(name):
 js("document.activeElement.blur();scrollTo({top:0,behavior:'instant'})")
 size=call('Page.getLayoutMetrics')['cssContentSize']
 data=call('Page.captureScreenshot',{'format':'png','captureBeyondViewport':True,'clip':{'x':0,'y':0,'width':size['width'],'height':min(size['height'],4500),'scale':1}})['data']
 screenshots=output/'screenshots'
 screenshots.mkdir(exist_ok=True)
 (screenshots/(name+'.png')).write_bytes(base64.b64decode(data))

call('Page.enable');call('Runtime.enable');call('Emulation.setFocusEmulationEnabled',{'enabled':True})
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--output',required=True,type=Path)
output=parser.parse_args().output.resolve()
if output.is_relative_to(Path(__file__).resolve().parents[1]):
 parser.error('--output must be outside the source tree')
output.mkdir(parents=True,exist_ok=True)
viewport(1440);goto('index.html')
js("localStorage.removeItem('dormly.platform-preview.v1');localStorage.removeItem('dormly.tasks.v1')")
goto('index.html')
goto('login.html');click('[data-action=auth-mode][data-mode=register]');time.sleep(.4);check('registration page navigation',js("location.pathname.endsWith('register.html')"))
click('[data-action=auth-mode][data-mode=login]');time.sleep(.4);check('login page navigation',js("location.pathname.endsWith('login.html')"))
pages=['login','register','profile','people','block','tasks','shopping','expenses','chats','events','notifications']
for page in pages:
 goto(page+'.html')
 check(page+' renders',js("!!document.querySelector('#prototype-main h1')"))
 check(page+' links to all sections',js("document.querySelectorAll('#preview-navigation a').length===11"))
 for width in [375,768,1440]:
  viewport(width);time.sleep(.08)
  check(page+' layout '+str(width),js('document.documentElement.scrollWidth<=innerWidth'))
 check(page+' illustrations',js('[...document.images].every(i=>i.complete&&i.naturalWidth>0)'))
 if page in ['block','profile','tasks','chats','events']:shot(page+'-desktop')
 if page in ['people','shopping','expenses','login']:
  viewport(375);shot(page+'-mobile');viewport(1440)

goto('register.html')
fill('[name=name]','Анна Пример');fill('[name=username]','demo_anya_new');fill('[name=email]','preview@example.com');fill('[name=password]','preview-only-123')
submit('[data-form=auth]');time.sleep(.4)
check('registration demo navigation',js("location.pathname.endsWith('profile.html')"))
check('password never persisted',js("!localStorage.getItem('dormly.platform-preview.v1').includes('preview-only-123')"))
check('demo profile saved',js("document.querySelector('.profile-cover h2').textContent==='Анна Пример'"))
click('[data-action=edit-profile]');fill('[name=username]','vika_pr');submit('#preview-dialog form')
check('duplicate demo username rejected',js("!!document.querySelector('#error-username').textContent&&document.querySelector('dialog').open"))
fill('[name=username]','demo_anya_new');fill('[name=about]','Люблю <b>чай</b>.');submit('#preview-dialog form');time.sleep(.1)
check('profile literal text and punctuation',js("document.querySelector('#prototype-main').textContent.includes('Люблю <b>чай</b>.')&&!document.querySelector('#prototype-main p b')"))
goto('people.html');fill('#people-query','@vika_pr');check('people search',js("document.querySelectorAll('.person-card').length===1"))
click('[data-action=public-profile]');check('public profile privacy',js("!document.querySelector('dialog').textContent.includes('@example.com')"));click('[data-action=close-dialog]')
click('[data-action=start-chat]');time.sleep(.4)
check('start direct chat',js("location.pathname.endsWith('chats.html')&&document.querySelector('.chat-thread-heading h2').textContent==='Вика Полянская'"))
fill('[name=message]','Сообщение <b>привет</b>.');submit('[data-form=message]')
check('local message literal and sent',js("document.querySelector('.message.own p').textContent==='Сообщение <b>привет</b>.'&&!document.querySelector('.message p b')"))

goto('tasks.html');click('[data-action=new-task]');fill('[name=title]','   ');submit('#preview-dialog form')
check('task whitespace rejected',js("!!document.querySelector('#error-title').textContent"))
fill('[name=title]','x'*81);submit('#preview-dialog form');check('task length rejected',js("!!document.querySelector('#error-title').textContent"))
fill('[name=title]','Проверить общий список.');fill('[name=due]','2026-11-25');submit('#preview-dialog form')
check('task created',js("document.querySelector('.proto-task h3').textContent==='Проверить общий список.'"))
click('.proto-task [data-action=toggle-task]');check('task completed',js("document.querySelector('.proto-task').classList.contains('is-done')"))
goto('index.html');check('homepage sees shared task',js("[...document.querySelectorAll('.task-card h3')].some(n=>n.textContent==='Проверить общий список.')"))
goto('tasks.html');click('.proto-task [data-action=edit-task]');fill('[name=title]','Задача после правки.');submit('#preview-dialog form');check('task edit',js("document.querySelector('.proto-task h3').textContent==='Задача после правки.'"))
click('[data-action=task-view][data-view=calendar]');check('calendar task visible',js("document.querySelector('.calendar-grid').textContent.includes('Задача после правки.')"))
click('[data-action=task-view][data-view=list]');click('.proto-task [data-action=delete-task]');check('delete confirmation',js("document.querySelector('dialog').open"));submit('#preview-dialog form');check('task deleted',js("![...document.querySelectorAll('.proto-task h3')].some(n=>n.textContent==='Задача после правки.')"))

goto('shopping.html');click('[data-action=new-shopping-list]');fill('[name=title]','Пробный список');submit('#preview-dialog form');click('[data-action=new-shopping-item]');fill('[name=title]','Печенье.');fill('[name=quantity]','2 пачки');submit('#preview-dialog form')
check('shopping list and item',js("document.querySelector('.shopping-item h3').textContent==='Печенье.'"));click('[data-action=toggle-shopping-item]');check('shopping bought',js("document.querySelector('.shopping-item').classList.contains('bought')"))

goto('expenses.html');open_expense_form();fill('[name=title]','Один рубль на троих');fill('[name=amount]','1');js("document.querySelector('[name=participants][value=Дима]').checked=false");submit('#preview-dialog form')
check('exact expense split',js("(()=>{const e=JSON.parse(localStorage.getItem('dormly.platform-preview.v1')).expenses[0];return e.amount===100&&JSON.stringify(e.shares)==='[34,33,33]'})()"))
open_expense_form();fill('[name=title]','Неверный расход');fill('[name=amount]','-1');submit('#preview-dialog form');check('negative expense rejected',js("!!document.querySelector('#error-amount').textContent"));click('[data-action=close-dialog]')

goto('events.html');const_before=js("document.querySelector('.event-card .button').textContent");click('.event-card .button');check('event join',js("document.querySelector('.event-card .button').textContent!=="+json.dumps(const_before)))
click('[data-action=new-event]');fill('[name=title]','Пробная встреча');fill('textarea[name=description]','Соберёмся на чай.');fill('[name=date]','2026-12-01');fill('[name=place]','Общая гостиная');submit('#preview-dialog form');check('event created',js("document.querySelector('.event-card h3').textContent==='Пробная встреча'"))
goto('notifications.html');click('[data-action=read-all]');check('notifications read',js("document.querySelectorAll('.notification.unread').length===0"));click('[data-action=notification-settings]');js("document.querySelector('[name=tasks]').checked=false");submit('#preview-dialog form');check('settings saved',js("!JSON.parse(localStorage.getItem('dormly.platform-preview.v1')).noticeSettings.tasks"))
viewport(375);click('#mobile-nav-toggle');check('mobile navigation opens',js("document.querySelector('#mobile-nav-toggle').getAttribute('aria-expanded')==='true'"))
call('Input.dispatchKeyEvent',{'type':'keyDown','key':'Escape','code':'Escape','windowsVirtualKeyCode':27});check('mobile navigation Escape',js("document.querySelector('#mobile-nav-toggle').getAttribute('aria-expanded')==='false'"))
call('Emulation.setEmulatedMedia',{'features':[{'name':'prefers-reduced-motion','value':'reduce'}]});check('reduced motion',js("getComputedStyle(document.querySelector('.proto-main')).animationName==='none'"))
check('no uncaught JavaScript exceptions',len(errors)==0)
goto('index.html');viewport(375);check('homepage mobile layout',js('document.documentElement.scrollWidth<=innerWidth'))
click('#add-task');fill('#task-title','Старая форма тоже работает.');fill('#task-owner','Аня');submit('#task-form');check('original task creation',js("[...document.querySelectorAll('.task-card h3')].some(n=>n.textContent==='Старая форма тоже работает.')"))
click('.task-action');check('original task toggle',js("document.querySelector('.task-card').classList.contains('done')"))
call('Page.reload');time.sleep(.5);check('original task persistence',js("document.querySelector('.task-card h3').textContent==='Старая форма тоже работает.'&&document.querySelector('.task-card').classList.contains('done')"))
goto('login.html');fill('[name=email]','invalid-email');fill('[name=password]','demo-only-123');submit('[data-form=auth]');check('login email validation',js("!!document.querySelector('#error-email').textContent"))
fill('[name=email]','student@example.com');submit('[data-form=auth]');time.sleep(.4);check('login demo navigation',js("location.pathname.endsWith('profile.html')"))
click('[data-action=edit-profile]');check('dialog initial focus',js("document.activeElement.name==='name'"));call('Input.dispatchKeyEvent',{'type':'keyDown','key':'Escape','code':'Escape','windowsVirtualKeyCode':27});time.sleep(.1);check('dialog Escape focus return',js("!document.querySelector('dialog').open&&document.activeElement.dataset.action==='edit-profile'"))
goto('people.html');fill('#people-university','Академия искусств');js("document.querySelector('#people-university').dispatchEvent(new Event('change',{bubbles:true}))");check('university filter',js("document.querySelectorAll('.person-card').length===2"))
fill('#people-interest','Музыка');js("document.querySelector('#people-interest').dispatchEvent(new Event('change',{bubbles:true}))");check('interest filter',js("document.querySelectorAll('.person-card').length===1"))
goto('block.html');click('[data-action=invite-state][data-state=accepted]');check('invitation acceptance',js("document.querySelector('#invitations').textContent.includes('Принято в макете')"))
goto('shopping.html');click('[data-action=edit-shopping-item]');fill('[name=quantity]','3 пачки');submit('#preview-dialog form');check('shopping edit',js("document.querySelector('.shopping-item p').textContent.includes('3 пачки')"))
shopping_count=js("document.querySelectorAll('.shopping-item').length");click('[data-action=delete-shopping-item]');submit('#preview-dialog form');check('shopping delete confirmation',js("document.querySelectorAll('.shopping-item').length")==shopping_count-1)
goto('expenses.html');click('[data-action=new-expense]');fill('[name=title]','Ручное деление');fill('[name=amount]','1');fill('[name=split]','manual');js("document.querySelector('[name=split]').dispatchEvent(new Event('change',{bubbles:true}))");fill('[name=share-0]','0,25');fill('[name=share-1]','0,25');fill('[name=share-2]','0,25');fill('[name=share-3]','0,20');submit('#preview-dialog form');check('manual split sum validation',js("document.querySelector('dialog .form-error').textContent.includes('совпадать')"))
fill('[name=share-3]','0,25');submit('#preview-dialog form');check('manual split created',js("document.querySelector('.expense-card h3').textContent==='Ручное деление'"))
click('[data-action=settle-expense]');submit('#preview-dialog form');check('debt settlement',js("JSON.parse(localStorage.getItem('dormly.platform-preview.v1')).expenses[0].settled.length===1"))
check('final runtime exceptions',len(errors)==0)
(output/'baseline-results.json').write_text(json.dumps({'checks':results,'uncaughtErrors':errors,'pages':pages,'widths':[375,768,1440]},ensure_ascii=False,indent=2),encoding='utf-8')
print('TOTAL',len(results),flush=True)
call('Browser.close')
sock.close()
