"""Extra QA for interface commit ab5163c, using its reviewed browser-test helpers.

Requires a disposable Edge debugging profile at 127.0.0.1:9335 and a static
copy of interface at 127.0.0.1:8765. Never connect a normal browser profile.
Usage: python prototype_extra_checks.py --source CHECKOUT --output EVIDENCE
Only the disposable browser's Dormly keys are changed. No application edits.
"""
import argparse
import base64
import json
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--source', required=True, type=Path)
parser.add_argument('--output', required=True, type=Path)
args = parser.parse_args()
args.output.mkdir(parents=True, exist_ok=True)

# Reuse transport and navigation helpers, without running or modifying the suite.
source = (args.source / 'checks' / 'prototype_browser_check.py').read_text(encoding='utf-8')
marker = "call('Page.enable');call('Runtime.enable');"
if source.count(marker) != 1:
    raise SystemExit('Unexpected source harness version; review helpers before running')
exec(compile(source.split(marker)[0], 'reviewed-interface-helpers', 'exec'), globals())
observations = []

def observe(case_id, title, expression, predicate, expected):
    try:
        actual = js(expression)
        status = 'passed' if predicate(actual) else 'failed'
        record = dict(id=case_id, title=title, expected=expected, actual=actual, status=status)
    except Exception as error:
        record = dict(id=case_id, title=title, expected=expected, status='blocked', error=str(error))
    observations.append(record)
    print(record['status'].upper(), case_id, title, flush=True)
    return record

def key(name, code, value, modifiers=0):
    params = dict(key=name, code=code, windowsVirtualKeyCode=value, modifiers=modifiers)
    text = dict(text='\r', unmodifiedText='\r') if name == 'Enter' else {}
    call('Input.dispatchKeyEvent', dict(type='keyDown', **params, **text))
    call('Input.dispatchKeyEvent', dict(type='keyUp', **params))
    js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))')

def screenshot(name):
    image_data = call('Page.captureScreenshot', dict(format='png', captureBeyondViewport=False))['data']
    (args.output / name).write_bytes(base64.b64decode(image_data))

try:
    call('Page.enable')
    call('Runtime.enable')
    call('Emulation.setFocusEmulationEnabled', dict(enabled=True))
    call('Emulation.setTimezoneOverride', dict(timezoneId='Europe/Moscow'))
    viewport(1440)
    goto('index.html')
    js("localStorage.removeItem('dormly.tasks.v1');localStorage.removeItem('dormly.platform-preview.v1')")
    goto('tasks.html')
    click('[data-action=new-task]')
    fill('[name=title]', '   QA <b>задача</b>.   ')
    fill('[name=due]', '2026-12-01')
    js("document.querySelector('[name=category]').value='kitchen';document.querySelectorAll('[name=assignees]').forEach(n=>n.checked=false)")
    submit('#preview-dialog form')
    observe('P-TASK-01', 'No responsible person rejected', "({open:document.querySelector('dialog').open,error:document.querySelector('dialog .form-error').textContent})", lambda x:x['open'] and bool(x['error']), 'Dialog remains open with an error')
    js("document.querySelectorAll('[name=assignees]').forEach(n=>n.checked=['Аня','Миша'].includes(n.value))")
    submit('#preview-dialog form')
    observe('P-TASK-02', 'Trim, literal title, multiple assignees and deadline', "(()=>{let t=JSON.parse(localStorage.getItem('dormly.tasks.v1'))[0];return {title:t.title,assignees:t.assignees,due:t.due,category:t.category,html:!!document.querySelector('.proto-task h3 b')}})()", lambda x:x==dict(title='QA <b>задача</b>.',assignees=['Аня','Миша'],due='2026-12-01',category='kitchen',html=False), 'Trimmed literal title and all selected fields persisted')
    click('.proto-task [data-action=delete-task]')
    click('[data-action=close-dialog]')
    observe('P-TASK-03', 'Cancel task deletion', "document.querySelector('.proto-task h3').textContent", lambda x:x=='QA <b>задача</b>.', 'Task remains after cancel')
    goto('index.html')
    click('.task-action')
    goto('tasks.html')
    observe('P-TASK-04', 'Homepage toggle preserves added task fields', "JSON.parse(localStorage.getItem('dormly.tasks.v1'))[0]", lambda x:x['done'] and x.get('assignees')==['Аня','Миша'] and x.get('due')=='2026-12-01' and x.get('category')=='kitchen', 'Status changes, added fields remain')
    for length in (1,80):
        click('[data-action=new-task]')
        fill('[name=title]', 'x'*length)
        submit('#preview-dialog form')
        observe('P-TASK-05-'+str(length), 'Task title boundary '+str(length), "({open:document.querySelector('dialog').open,title:JSON.parse(localStorage.getItem('dormly.tasks.v1'))[0].title})", lambda x,n=length:not x['open'] and len(x['title'])==n, 'Title accepted at length '+str(length))
    goto('block.html')
    click('a[href="tasks.html#calendar"]')
    for _ in range(50):
        if js("location.pathname.endsWith('tasks.html')&&document.readyState==='complete'"):break
        time.sleep(.1)
    record=observe('P-CAL-01', 'Block calendar link opens calendar', "({hash:location.hash,calendar:!!document.querySelector('.calendar-grid'),pressed:document.querySelector('[data-view=calendar]')?.getAttribute('aria-pressed')})", lambda x:x==dict(hash='#calendar',calendar=True,pressed='true'), 'Calendar displayed after the block link')
    if record['status']=='failed':screenshot('calendar-link.png')
    click('[data-view=calendar]')
    record=observe('P-CAL-02', 'Highlighted calendar day matches today', "(()=>{const d=new Date();return {browserDate:[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-'),month:document.querySelector('.calendar-heading h3').textContent,highlight:document.querySelector('.calendar-cell.today > span')?.textContent||null}})()", lambda x:x['highlight']==str(int(x['browserDate'][-2:])), 'Today uses browser date, not a fixed demo day; inspect month separately')
    if record['status']=='failed':screenshot('calendar-today.png')
    goto('shopping.html')
    click('[data-action=new-shopping-list]')
    fill('[name=title]', '   ')
    submit('#preview-dialog form')
    observe('P-SHOP-01', 'Whitespace list title rejected', "({open:document.querySelector('dialog').open,error:document.querySelector('#error-title').textContent})", lambda x:x['open'] and bool(x['error']), 'List is not created; field error appears')
    fill('[name=title]', 'QA покупки')
    submit('#preview-dialog form')
    click('[data-action=new-shopping-item]')
    fill('[name=title]', 'QA молоко')
    fill('[name=quantity]', '   ')
    submit('#preview-dialog form')
    observe('P-SHOP-02', 'Empty quantity rejected', "({open:document.querySelector('dialog').open,error:document.querySelector('#error-quantity').textContent})", lambda x:x['open'] and bool(x['error']), 'Item is not created; quantity error appears')
    fill('[name=quantity]', '2 литра')
    submit('#preview-dialog form')
    click('[data-action=toggle-shopping-item]')
    click('[data-action=edit-shopping-item]')
    fill('[name=quantity]', '3 литра')
    submit('#preview-dialog form')
    observe('P-SHOP-03', 'Editing a bought item preserves its status', "(()=>{const l=JSON.parse(localStorage.getItem('dormly.platform-preview.v1')).lists.find(l=>l.name==='QA покупки');return l.items[0]})()", lambda x:x['quantity']=='3 литра' and x['bought'], 'Edited quantity; bought remains true')
    click('[data-action=delete-shopping-item]')
    click('[data-action=close-dialog]')
    observe('P-SHOP-04', 'Cancel item deletion', "document.querySelectorAll('.shopping-item').length", lambda x:x==1, 'One item remains')
    goto('shopping.html')
    observe('P-SHOP-05', 'Shopping values survive navigation/reload', "JSON.parse(localStorage.getItem('dormly.platform-preview.v1')).lists.find(l=>l.name==='QA покупки').items[0]", lambda x:x['quantity']=='3 литра' and x['bought'], 'Saved list, item, quantity and state retained')
    goto('events.html')
    click('[data-action=new-event]')
    fill('[name=title]', 'QA одно место')
    fill('textarea[name=description]', 'Проверка записи')
    fill('[name=date]', '2026-12-01')
    fill('[name=place]', 'Общая гостиная')
    for capacity in ('0','101','1.5'):
        fill('[name=capacity]',capacity)
        submit('#preview-dialog form')
        observe('P-EVENT-01-'+capacity, 'Invalid capacity '+capacity, "({open:document.querySelector('dialog').open,error:document.querySelector('#error-capacity').textContent})", lambda x:x['open'] and bool(x['error']), 'Invalid capacity rejected')
    fill('[name=capacity]','1')
    submit('#preview-dialog form')
    observe('P-EVENT-02', 'Creator occupies one seat', "JSON.parse(localStorage.getItem('dormly.platform-preview.v1')).events[0]", lambda x:x['capacity']==1 and x['attendees']==1 and x['joined'], 'Creator joined; one of one occupied')
    click('.event-card [data-action=join-event]')
    observe('P-EVENT-03', 'Cancel then rejoin updates seat count', "JSON.parse(localStorage.getItem('dormly.platform-preview.v1')).events[0]", lambda x:x['attendees']==0 and not x['joined'], 'Cancellation leaves zero of one occupied')
    click('.event-card [data-action=join-event]')
    observe('P-EVENT-04', 'Rejoin fills the seat once', "JSON.parse(localStorage.getItem('dormly.platform-preview.v1')).events[0]", lambda x:x['attendees']==1 and x['joined'], 'One of one occupied after rejoin')
    goto('notifications.html')
    click('[data-action=notification-settings]')
    js("document.querySelector('[name=tasks]').checked=false")
    submit('#preview-dialog form')
    before=js("JSON.parse(localStorage.getItem('dormly.platform-preview.v1')).notices.length")
    goto('tasks.html')
    click('[data-action=new-task]')
    fill('[name=title]', 'QA без уведомления')
    submit('#preview-dialog form')
    observe('P-NOTIF-01', 'Disabled task notifications are not added', "JSON.parse(localStorage.getItem('dormly.platform-preview.v1')).notices.length", lambda x:x==before, 'Notification count unchanged after task creation')
    goto('notifications.html')
    click('[data-action=read-all]')
    goto('notifications.html')
    click('[data-action=notice-filter][data-filter=unread]')
    observe('P-NOTIF-02', 'Read all survives navigation and unread filter is empty', "document.querySelectorAll('.notification').length", lambda x:x==0, 'No unread notifications')
    goto('tasks.html')
    js("document.querySelector('[data-action=new-task]').focus()")
    key('Enter','Enter',13)
    keyboard_open=observe('P-KEY-01', 'Enter opens task dialog with field focus', "({open:document.querySelector('dialog').open,field:document.activeElement.name})", lambda x:x==dict(open=True,field='title'), 'Dialog open, title field focused')
    if keyboard_open['status']=='passed':
        js("document.querySelector('dialog .close').focus()")
        reverse_states=[]
        for _ in range(3):
            key('Tab','Tab',9,8)
            reverse_states.append(js("({inside:document.querySelector('dialog').contains(document.activeElement),tag:document.activeElement.tagName,action:document.activeElement.dataset.action||null})"))
        # Native browsers can move focus to browser chrome. BODY/HTML as the
        # page's active element does not prove focus reached a background control.
        observe('P-KEY-02', 'Reverse Tab does not activate background controls', json.dumps(reverse_states), lambda states:all(s['inside'] or s['tag'] in ('BODY','HTML') for s in states) and any(s['inside'] for s in states), 'No background page controls focused; native browser chrome is allowed')
        js("document.querySelector('dialog .form-actions [data-action=close-dialog]').focus()")
        forward_states=[]
        for _ in range(3):
            key('Tab','Tab',9)
            forward_states.append(js("({inside:document.querySelector('dialog').contains(document.activeElement),tag:document.activeElement.tagName,action:document.activeElement.dataset.action||null})"))
        observe('P-KEY-03', 'Forward Tab does not activate background controls', json.dumps(forward_states), lambda states:all(s['inside'] or s['tag'] in ('BODY','HTML') for s in states) and any(s['inside'] for s in states), 'No background page controls focused; native browser chrome is allowed')
        key('Escape','Escape',27)
        observe('P-KEY-04', 'Escape closes and returns focus', "({open:document.querySelector('dialog').open,action:document.activeElement.dataset.action})", lambda x:x==dict(open=False,action='new-task'), 'Dialog closed; add-task button focused')
    else:
        for case_id in ('P-KEY-02','P-KEY-03','P-KEY-04'):
            observations.append(dict(id=case_id,status='blocked',error='Depends on opening dialog with keyboard'))
    for page_name in ('tasks','shopping','events','notifications'):
        viewport(360)
        goto(page_name+'.html')
        observe('P-UI-360-'+page_name, 'No horizontal overflow at 360: '+page_name, "({viewport:innerWidth,document:document.documentElement.scrollWidth})", lambda x:x['document']<=x['viewport'], 'Document width does not exceed viewport')
    viewport(1440)
    goto('tasks.html')
    original=js("localStorage.getItem('dormly.tasks.v1')")
    js("localStorage.setItem('dormly.tasks.v1','not-json')")
    goto('tasks.html')
    observe('P-STORAGE-01', 'Damaged task storage is preserved with warning', "({raw:localStorage.getItem('dormly.tasks.v1'),warning:!document.querySelector('#prototype-storage-warning').hidden})", lambda x:x==dict(raw='not-json',warning=True), 'Unreadable raw value unchanged, visible warning')
    js('localStorage.setItem("dormly.tasks.v1",'+json.dumps(original)+')')
    hook=call('Page.addScriptToEvaluateOnNewDocument', dict(source="Object.defineProperty(Storage.prototype,'setItem',{value:function(){throw new DOMException('QA storage denied','QuotaExceededError')}})"))['identifier']
    goto('tasks.html')
    click('[data-action=new-task]')
    fill('[name=title]', 'QA только в памяти')
    submit('#preview-dialog form')
    observe('P-STORAGE-02', 'Write failure warns and leaves current-page task usable', "({warning:!document.querySelector('#prototype-storage-warning').hidden,title:document.querySelector('.proto-task h3').textContent})", lambda x:x==dict(warning=True,title='QA только в памяти'), 'Warning displayed, task usable in memory')
    call('Page.removeScriptToEvaluateOnNewDocument', dict(identifier=hook))
finally:
    report=dict(sourceCommit='ab5163c798fb3f7259fc7ccfa7fde70e15121959', timezone='Europe/Moscow', observations=observations, runtimeErrors=errors)
    (args.output/'extra-results.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    print('SUMMARY', json.dumps({s:sum(x['status']==s for x in observations) for s in ('passed','failed','blocked')}), flush=True)
    try:call('Browser.close')
    finally:sock.close()
