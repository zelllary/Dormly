import {api,request} from './api.js';
import {connectRealtime} from './realtime.js';

const $=selector=>document.querySelector(selector);
const page=location.pathname.split('/').at(-1);
const param=new URLSearchParams(location.search);
let view,actor,block,members,main,currentSelection=param.get('select');
let rows=[],items=[],detail,balances=[],cursor,sessionError,refreshTimer;
let queryText='',draft='',draftId,unreadOnly=false,throughCursor='0',eventType='',myEvents=false;
const get=(form,name)=>new FormData(form).get(name)?.toString()??'';
const keys=new WeakMap();
function stableKey(form,payload) {
  const fingerprint=JSON.stringify(payload);
  if(keys.get(form)?.fingerprint!==fingerprint) keys.set(form,{fingerprint,id:crypto.randomUUID()});
  return keys.get(form).id;
}
const save=(url,body,method='POST',key)=>api(url,{method,body,key});
const h=value=>view.h(value);
const field=(...args)=>view.field(...args);
const select=(...args)=>view.select(...args);
const action=(name,text,id='')=>`<button class="button secondary" type="button" data-social-action="${name}" data-id="${h(id)}">${text}</button>`;
const submit=text=>`<button class="button primary" type="submit">${text}</button>`;
const panel=(title,html)=>`<section class="paper-panel social-panel"><h2>${title}</h2>${html}</section>`;
const form=(name,html,text)=>`<form class="proto-form" data-form="${name}">${html}<p class="form-error" role="alert"></p>${submit(text)}</form>`;
const popup=(title,html,name,id='',text='Сохранить')=>view.openDialog(title,html+(name?submit(text):''),name??'view',id);
const link=(route,text)=>`<a class="button secondary" href="${h(route)}">${text}</a>`;
const blockPath=()=>'/blocks/'+block.id;
const memberOptions=()=>members.map(row=>[row.id,row.name+' · @'+row.username]);
const memberName=id=>members.find(row=>row.id===id)?.name??'Бывший участник';
const canEdit=row=>row.createdBy===actor.id||block?.role==='admin';
const timeText=(value,timezone)=>new Intl.DateTimeFormat('ru',{dateStyle:'short',timeStyle:'short',...(timezone?{timeZone:timezone}:{})}).format(new Date(value));
const rub=value=>{
  const amount=BigInt(value),absolute=amount<0n?-amount:amount;
  return (amount<0n?'−':'')+(absolute/100n).toLocaleString('ru')+','+String(absolute%100n).padStart(2,'0')+' ₽';
};
const today=()=>new Date().toLocaleDateString('sv-SE',{timeZone:block?.timezone??'UTC'});
const version=value=>`<input name="version" type="hidden" value="${h(value)}">`;
function render(html) {
  main().innerHTML=view.intro()+`<p id="social-status" class="form-error" role="alert"></p>${html}`;
}
function error(error,form) {
  if(error.status===401) return location.assign('/login');
  const message=error.message||'Не удалось выполнить действие';
  const target=form?.querySelector('.form-error')??$('#social-status');
  if(target) target.textContent=message;
  else view.toast(message);
  for(const [key,value] of Object.entries(error.fields??{})) {
    const control=form?.elements.namedItem(key);
    const status=form?.querySelector('#error-'+CSS.escape(key));
    if(status) status.textContent=value;
    control?.setAttribute?.('aria-invalid','true');
  }
}
function rememberSelection(id) {
  currentSelection=id;
  const url=new URL(location.href);
  if(id) url.searchParams.set('select',id); else url.searchParams.delete('select');
  history.replaceState(null,'',url);
}
function currentRow(id) {return rows.find(row=>row.id===id);}
function blankBlock() {
  render(panel('Ваш блок','<p>Создайте блок или вступите в существующий, чтобы открыть общий раздел</p>'+link('/app/block','Мой блок')));
}
async function refreshBlock() {
  block=await api('/me/block');
  members=block?await api(blockPath()+'/members'):[];
}

async function showShopping() {
  if(!block) return blankBlock();
  rows=await api(blockPath()+'/shopping-lists');
  if(!currentRow(currentSelection)) currentSelection=rows[0]?.id;
  const current=currentRow(currentSelection);
  items=current?await api('/shopping-lists/'+current.id+'/items'):[];
  const linked=new Set((await api(blockPath()+'/expenses')).map(row=>row.sourceShoppingItemId));
  const tabs=rows.map(row=>action('shop-select',h(row.title)+(row.archivedAt?' · архив':''),row.id)).join('');
  const controls=action('list-new','Новый список')+
    (current? action('list-history','История',current.id)+(canEdit(current)?action('list-edit','Переименовать',current.id)+
      (current.archivedAt?action('list-restore','Восстановить',current.id):action('list-archive','Архивировать',current.id)):'')+
      (!current.archivedAt?action('item-new','Добавить товар',current.id):''):'');
  render(panel('Общие покупки',`<div class="row-actions">${tabs}</div><div class="row-actions">${controls}</div>`)+
    (current?panel(h(current.title),items.map(row=>`<article class="social-item"><h3>${h(row.title)}</h3>
      <p>${h(row.quantity)} ${h(row.unit)} · ${row.boughtAt?'Куплено':'Нужно купить'}${row.estimatedMinor===null?'':' · '+rub(row.estimatedMinor)}</p>
      ${row.assigneeId?`<p>Ответственный · ${h(memberName(row.assigneeId))}</p>`:''}<div class="row-actions">${current.archivedAt?'':action('item-check',row.boughtAt?'Вернуть в список':'Отметить купленным',row.id)+
        (canEdit(row)?action('item-edit','Изменить товар',row.id)+action('item-delete','Удалить товар',row.id):'')}${linked.has(row.id)
        ?link('/app/expenses','Учтено в расходах'):row.boughtAt?action('expense-transfer','Перенести в расходы',row.id):''}</div></article>`).join('')||'<p>В списке пока пусто</p>'):''));
}
function listDialog(row) {
  popup(row?'Название списка':'Новый список',field('Название','title',row?.title??'','text','required maxlength="80"')+(row?version(row.version):''),'list',row?.id);
}
function itemDialog(row) {
  popup(row?'Изменить товар':'Добавить товар',field('Название товара','title',row?.title??'','text','required maxlength="80"')+
    field('Количество','quantity',row?.quantity??'1','text','required inputmode="decimal" pattern="[0-9]{1,9}([.,][0-9]{1,3})?"')+
    field('Единица','unit',row?.unit??'шт','text','required maxlength="24"')+
    field('Оценка в копейках','estimatedMinor',row?.estimatedMinor??'','text','inputmode="numeric" pattern="[0-9]{1,12}"')+
    select('Ответственный','assigneeId',[['','Без назначения'],...memberOptions()],row?.assigneeId)+(row?version(row.version):''),'item',row?.id);
}
const showListHistory=async id=>{
  const history=await api('/shopping-lists/'+id+'/history');
  const names={'list.create':'Создан список','list.edit':'Список изменён','list.archive':'Список в архиве','item.create':'Добавлен товар','item.edit':'Товар изменён','item.delete':'Товар удалён'};
  popup('История списка',history.map(entry=>`<p>${h(names[entry.action]??entry.action)} · ${h(memberName(entry.actorId))} · ${h(timeText(entry.createdAt))}
    ${entry.after?.title?' · '+h(entry.after.title):''}</p>`).join('')||'<p>Изменений пока нет</p>');
};

async function showExpenses() {
  if(!block) return blankBlock();
  [rows,balances]=await Promise.all([api(blockPath()+'/expenses'),api(blockPath()+'/balances')]);
  detail=currentSelection&&currentRow(currentSelection)?await api('/expenses/'+currentSelection):null;
  const debts=balances.debts.map(row=>`<p>${h(memberName(row.debtorId))} → ${h(memberName(row.creditorId))} · ${rub(row.amountMinor)}
    ${row.debtorId===actor.id?action('settle','Сообщить о погашении',row.expenseId+':'+row.creditorId):''}</p>`).join('');
  const positions=balances.balances.map(row=>`<p>${h(memberName(row.userId))} · ${rub(row.amountMinor)}</p>`).join('');
  render(panel('Общие расходы','<p>Учёт договорённостей жильцов блока</p>'+action('expense-new','Добавить расход'))+
    panel('Кто кому должен',debts||'<p>Непогашенных долгов нет</p>')+(positions?panel('Балансы',positions):'')+
    panel('История расходов',rows.map(row=>`<p>${h(row.title)} · ${rub(row.amountMinor)} · ${h(row.date)}
      ${row.status==='voided'?' · Сторнирован':''} ${action('expense-detail','Подробности',row.id)}</p>`).join('')||'<p>Расходов пока нет</p>')+
    (detail?expenseDetail(detail):''));
}
function expenseDetail(row) {
  const canRevise=[row.createdBy,row.payerId].includes(actor.id)&&row.status==='active';
  const statuses={pending:'Ожидает подтверждения',confirmed:'Подтверждено',rejected:'Отклонено',reversed:'Отменено'};
  const settlements=row.settlements.map(entry=>{
    const own=actor.id===entry.creditorId||actor.id===entry.debtorId;
    const reversal=row.reversals.find(x=>x.settlementId===entry.id&&x.status==='pending');
    return `<p>${h(memberName(entry.debtorId))} → ${h(memberName(entry.creditorId))} · ${rub(entry.amountMinor)} · ${statuses[entry.status]}${entry.reason?' · '+h(entry.reason):''}
    ${entry.status==='pending'&&actor.id===entry.creditorId?action('settle-confirm','Подтвердить расчёт',entry.id)+action('settle-reject','Отклонить',entry.id):''}
    ${entry.status==='confirmed'&&own&&!reversal?action('reversal-new','Запросить отмену расчёта',entry.id):''}
    ${reversal?' · Запрошена отмена':''}${reversal&&own&&actor.id!==reversal.requestedBy
      ?action('reversal-confirm','Подтвердить отмену',reversal.id)+action('reversal-reject','Отклонить отмену',reversal.id):''}</p>`;
  }).join('');
  return panel(h(row.title),`<p>Оплатил(а) ${h(memberName(row.payerId))} · ${rub(row.amountMinor)} · Ревизия ${row.revision}</p>`+
    row.shares.map(share=>`<p>${h(memberName(share.userId))} · ${rub(share.amountMinor)}</p>`).join('')+
    '<h3>Расчёты</h3>'+(settlements||'<p>Погашений пока нет</p>')+
    action('expense-history','История ревизий',row.id)+(canRevise?action('expense-edit','Исправить расход',row.id)+action('expense-void','Сторнировать расход',row.id):''));
}
function expenseDialog(row,shoppingId) {
  const known=row?.shares??[];
  const parties=memberOptions().map(([id,name])=>`<div><label><input name="participant" type="checkbox" value="${h(id)}"
      ${row?known.some(share=>share.userId===id)?'checked':'':id===actor.id?'checked':''}> ${h(name)}</label>
      <div data-manual${row?'':' hidden'}>${field('Ручная доля · '+name,'share-'+id,known.find(share=>share.userId===id)?.amountMinor??'','text',
        'inputmode="numeric" pattern="[0-9]{1,9}"'+(row?'':' disabled'))}</div></div>`).join('');
  popup(shoppingId?'Перенести покупку в расходы':row?'Исправить расход':'Добавить расход',
    (shoppingId?'':field('Название расхода','title',row?.title??'','text','required maxlength="80"'))+
    field('Фактическая сумма в копейках','amountMinor',row?.amountMinor??'','text','required inputmode="numeric" pattern="[0-9]{1,9}"')+
    field('Категория','category',row?.category??(shoppingId?'Покупки':'Общее'),'text','required maxlength="40"')+
    field('Дата','date',row?.date??today(),'date','required')+
    select('Плательщик','payerId',memberOptions(),row?.payerId??actor.id)+
    select('Деление','split',[['equal','Поровну'],['manual','Вручную']],row?'manual':'equal')+
    `<fieldset><legend>Участники</legend>${parties}</fieldset>`+
    (row?version(row.version)+field('Причина','reason','','text','required maxlength="300"'):''),
    shoppingId?'transfer':row?'expense-edit':'expense',shoppingId??row?.id);
}
const reasonPopup=(title,kind,id)=>popup(title,field('Причина','reason','','text','required maxlength="300"'),kind,id,'Подтвердить');
async function showExpenseHistory(id) {
  const value=await api('/expenses/'+id+'/history');
  popup('История расхода',value.revisions.map(row=>`<p>Ревизия ${row.revision} · ${h(row.title)} · ${rub(row.amountMinor)}${row.reason?' · '+h(row.reason):''}</p>`).join('')
    +value.audit.map(row=>`<p>${h(row.action)} · ${h(timeText(row.createdAt))}${row.reason?' · '+h(row.reason):''}</p>`).join(''));
}

const chatNames={block:'Чат блока',floor:'Чат этажа',dormitory:'Чат общежития'};
async function showChats({more=false}={}) {
  rows=await api('/chats');
  const selected=currentRow(currentSelection);
  if(currentSelection&&!selected) {rememberSelection(null);draft='';draftId=null;}
  if(selected) {
    const params=new URLSearchParams();
    if(more&&cursor) params.set('cursor',cursor);
    if(queryText) params.set('query',queryText);
    const result=await request('/chats/'+selected.id+'/'+(queryText?'search':'messages')+'?'+params);
    items=more?[...items,...result.data]:result.data;
    cursor=result.meta.nextCursor;
    if(!queryText&&items.length) {
      await save('/chats/'+selected.id+'/read',{lastReadSeq:items[0].seq});
      selected.unread=0;
    }
  } else {items=[];cursor=null;}
  const previous=$('#live-message');
  const selection=document.activeElement===previous&&previous?[previous.selectionStart,previous.selectionEnd]:null;
  const tabs=rows.map(row=>action('chat-select',h(chatNames[row.kind]??('@'+row.peerUsername))+(row.unread?' · '+row.unread:''),row.id)).join('');
  const nav=panel('Диалоги','<div class="row-actions">'+tabs+action('chat-new','Начать диалог')+action('blocked','Блокировки')+'</div>');
  const history=items.slice().reverse().map(row=>`<article class="message${row.senderId===actor.id?' own':''}">
    <p><strong>@${h(row.senderUsername)}</strong> · ${h(timeText(row.createdAt))}${row.updatedAt&&!row.deletedAt?' · изменено':''}</p>
    <p class="social-message">${row.body===null?'Сообщение удалено':h(row.body)}</p>
    <div class="row-actions">${row.body===null?'':row.senderId===actor.id?action('message-edit','Править',row.id)+action('message-delete','Удалить',row.id):action('report','Пожаловаться',row.id)}</div></article>`).join('');
  render(nav+(selected?panel(h(chatNames[selected.kind]??('@'+selected.peerUsername)),
    (selected.kind==='direct'?action('block-user','Заблокировать личные сообщения',selected.peerId):'')+
    form('chat-search',field('Поиск по чату','query',queryText,'search','minlength="2" maxlength="80"'),'Найти')+
    (queryText?action('chat-reset','Показать переписку'):'')+(cursor?action('chat-more','Загрузить более ранние'):'')+
    '<div class="messages" aria-label="История сообщений">'+(history||'<p>Сообщений пока нет</p>')+'</div>'+
    form('message',`<label for="live-message">Сообщение</label><textarea id="live-message" name="body" required maxlength="4000">${h(draft)}</textarea>`,'Отправить'))
  :'<p>Выберите диалог или начните личную переписку</p>'));
  if(selection) {
    const composer=$('#live-message');
    composer?.focus({preventScroll:true});
    composer?.setSelectionRange(...selection);
  }
}
async function showBlocked() {
  const blocked=await api('/me/blocked-users');
  popup('Блокировки','<p>Блокировка останавливает отправку личных сообщений в обе стороны. Общие чаты остаются доступны</p>'+
    (blocked.length?blocked.map(row=>`<p>@${h(row.username)} ${action('unblock','Разблокировать',row.id)}</p>`).join(''):'<p>Список пуст</p>'));
}

const eventLabels={platform:'Все аккаунты Dormly',block:'Блок',floor:'Этаж',dormitory:'Общежитие'};
async function showEvents() {
  rows=await api((myEvents?'/me/events':'/events')+(eventType?'?type='+encodeURIComponent(eventType):''));
  if(currentSelection) rows.sort((a,b)=>Number(b.id===currentSelection)-Number(a.id===currentSelection));
  render(panel('Мероприятия',action('event-new','Создать мероприятие')+
    action('event-mine',myEvents?'Все мероприятия':'Мои мероприятия')+
    form('event-filter',field('Тип инициативы','type',eventType),'Найти'))+
    '<div class="social-events">'+(rows.map(row=>`<article class="paper-panel social-panel" aria-label="${h(row.title)}">
      ${row.coverFileId?`<img class="social-cover" src="/api/v1/files/${h(row.coverFileId)}" alt="">`:''}
      <h2>${h(row.title)}</h2><p>${h(row.description)}</p><p>${h(timeText(row.startsAt,row.timezone))} · ${h(row.timezone)} · ${h(row.venue)}</p>
      <p>${h(row.type)} · ${eventLabels[row.visibility]} · ${row.attendees}${row.capacity===null?'':' / '+row.capacity} участников
      ${row.cancelledAt?' · Отменено':''}</p><div class="row-actions">
      ${!row.cancelledAt&&(row.joined||Date.parse(row.startsAt)>Date.now())?action('event-join',row.joined?'Отменить участие':'Записаться',row.id):''}
      ${action('event-people','Участники',row.id)}
      ${row.organizerId===actor.id&&!row.cancelledAt?action('event-edit','Изменить событие',row.id)+action('event-cancel','Отменить событие',row.id):''}</div></article>`).join('')
      ||'<p>Доступных мероприятий пока нет</p>')+'</div>');
}
function eventDialog(row) {
  const timezone=row?.timezone??block?.timezone??Intl.DateTimeFormat().resolvedOptions().timeZone;
  const temporal=window.temporal.Temporal;
  const date=row?temporal.Instant.from(row.startsAt).toZonedDateTimeISO(timezone).toPlainDateTime().toString({smallestUnit:'minute'}):'';
  const allowed=['platform',...(block?['block']:[]),...(block?.affiliationStatus==='verified'?['floor','dormitory']:[])];
  popup(row?'Изменить мероприятие':'Создать мероприятие',
    field('Название мероприятия','title',row?.title??'','text','required maxlength="80"')+
    `<label for="event-description">Описание</label><textarea id="event-description" name="description" required maxlength="2000">${h(row?.description??'')}</textarea>`+
    field('Начало','startsAt',date,'datetime-local','required')+field('Часовой пояс','timezone',timezone,'text','required')+
    field('Место','venue',row?.venue??'','text','required maxlength="150"')+
    field('Тип инициативы','type',row?.type??'Встреча','text','required maxlength="40"')+
    select('Кто увидит','visibility',allowed.map(id=>[id,eventLabels[id]]),row?.visibility??'platform')+
    field('Мест · пусто без лимита','capacity',row?.capacity??'','number','min="1" max="1000"')+
    field('Обложка','cover','','file','accept="image/jpeg,image/png,image/webp"')+
    (row?version(row.version)+(row.coverFileId?'<label><input type="checkbox" name="removeCover"> Убрать обложку</label>':''):''),
    'event',row?.id);
}

const noticeLabels={'task.assigned':'Назначение задач','task.reminder':'Сроки задач и дежурств','shopping.changed':'Покупки',
  'expense.changed':'Расходы','invitation.received':'Приглашения','message.received':'Сообщения','event.changed':'Мероприятия','event.reminder':'Начало мероприятий'};
async function showNotices({more=false}={}) {
  const keys=new URLSearchParams();
  if(unreadOnly) keys.set('unread','true');
  if(more&&cursor) keys.set('cursor',cursor);
  const value=await api('/me/notifications?'+keys);
  if(!more) throughCursor=value.throughCursor;
  cursor=value.nextCursor;
  rows=more?[...rows,...value.items]:value.items;
  const paths={'/app/shopping':true,'/app/expenses':true,'/app/chats':true,'/app/events':true};
  render(panel('Уведомления',`<p>Непрочитанных · ${value.unread}</p>`+action('notice-filter',unreadOnly?'Показать все':'Только непрочитанные')+
    action('notice-read-all','Прочитать все')+action('notice-settings','Настройки уведомлений'))+
    (rows.map(row=>panel(h(row.label),`<p>${h(timeText(row.createdAt))} · ${row.readAt?'Прочитано':'Новое'}</p><div class="row-actions">
    ${link(row.path+(paths[row.path]?'?select='+encodeURIComponent(row.resourceId):''),'Открыть раздел')}${action('notice-read',row.readAt?'Отметить непрочитанным':'Отметить прочитанным',row.id)}</div>`)).join('')||
    '<p>Уведомлений пока нет</p>')+(cursor?action('notice-more','Показать ещё'):''));
}
async function preferences() {
  const values=await api('/me/notification-preferences');
  popup('Получать уведомления',Object.entries(noticeLabels).map(([id,label])=>
    `<label><input type="checkbox" name="${id}"${values[id]?' checked':''}> ${h(label)}</label>`).join(''),'preferences');
}

const show={shopping:showShopping,expenses:showExpenses,chats:showChats,events:showEvents,notifications:showNotices};
async function reload() { await show[page](); }
const riskConfirm=text=>window.confirm(text);

async function clicked(event) {
  const control=event.target.closest('[data-social-action],[data-action="close-dialog"]');
  if(!control||control.disabled) return;
  const id=control.dataset.id;
  const code=control.dataset.socialAction;
  const row=currentRow(id);
  const item=items.find(item=>item.id===id);
  control.disabled=true;
  try {
    switch(code) {
      case undefined: return view.closeDialog();
      case 'shop-select': rememberSelection(id); break;
      case 'list-new': return listDialog();
      case 'list-edit': return listDialog(row);
      case 'list-history': return await showListHistory(id);
      case 'list-archive':
      case 'list-restore':
        if(!riskConfirm(code==='list-archive'?'Архивировать список?':'Восстановить список?')) return;
        await save('/shopping-lists/'+id,{archive:code==='list-archive',version:row.version},'PATCH'); break;
      case 'item-new': return itemDialog();
      case 'item-edit': return itemDialog(item);
      case 'item-check': await save('/shopping-items/'+id,{version:item.version,bought:!item.boughtAt},'PATCH'); break;
      case 'item-delete':
        if(!riskConfirm('Удалить товар «'+item.title+'»?')) return;
        await save('/shopping-items/'+id,{version:item.version},'DELETE'); break;
      case 'expense-transfer': return expenseDialog(null,id);
      case 'expense-new': return expenseDialog();
      case 'expense-edit': return expenseDialog(detail);
      case 'expense-detail': rememberSelection(id); break;
      case 'expense-history': return await showExpenseHistory(id);
      case 'expense-void': return reasonPopup('Сторнировать расход','expense-void',id);
      case 'settle': return popup('Сообщить о погашении',field('Сумма в копейках','amountMinor','','text','required inputmode="numeric" pattern="[0-9]{1,9}"'),'settle',id,'Отправить');
      case 'settle-reject': return reasonPopup('Отклонить расчёт','settle-reject',id);
      case 'settle-confirm':
        if(!riskConfirm('Подтвердить получение суммы?')) return;
        await save('/settlements/'+id+'/confirm'); break;
      case 'reversal-new': return reasonPopup('Запросить отмену расчёта','reversal-new',id);
      case 'reversal-confirm':
      case 'reversal-reject':
        if(!riskConfirm('Подтвердить решение по отмене расчёта?')) return;
        await save('/settlement-reversals/'+id+'/'+code.slice('reversal-'.length)); break;
      case 'chat-select': rememberSelection(id);queryText='';draft='';draftId=null;break;
      case 'chat-new': return popup('Личный диалог',field('Username собеседника','username','','text','required maxlength="25"'),'chat-new','','Открыть');
      case 'chat-reset': queryText='';break;
      case 'chat-more': return await showChats({more:true});
      case 'message-edit': return popup('Изменить сообщение',`<label for="message-edit-body">Текст</label>
        <textarea id="message-edit-body" name="body" required maxlength="4000">${h(item.body)}</textarea>`+version(item.version),'message-edit',id);
      case 'message-delete':
        if(!riskConfirm('Удалить своё сообщение?')) return;
        await save('/messages/'+id,{version:item.version},'DELETE'); break;
      case 'report': return reasonPopup('Пожаловаться на сообщение','report',id);
      case 'blocked': return await showBlocked();
      case 'unblock':
        await save('/me/blocked-users/'+id,undefined,'DELETE');
        view.closeDialog();
        return await showBlocked();
      case 'block-user':
        if(!riskConfirm('Остановить личные сообщения с этим пользователем?')) return;
        await save('/me/blocked-users',{userId:id});
        view.toast('Личные сообщения заблокированы'); return;
      case 'event-new': return eventDialog();
      case 'event-edit': return eventDialog(row);
      case 'event-mine': myEvents=!myEvents;break;
      case 'event-cancel': return reasonPopup('Отменить мероприятие','event-cancel',id);
      case 'event-join': await save('/events/'+id+'/participation',undefined,row.joined?'DELETE':'POST');break;
      case 'event-people': {
        const people=await api('/events/'+id+'/participants');
        return popup('Участники',people.map(user=>`<p>${h(user.name)} · @${h(user.username)}</p>`).join('')||'<p>Пока никто не записался</p>');
      }
      case 'notice-filter': unreadOnly=!unreadOnly;break;
      case 'notice-read': await save('/me/notifications/'+id,{read:!row.readAt},'PATCH');break;
      case 'notice-read-all': await save('/me/notifications/read-all',{throughCursor});break;
      case 'notice-settings': return await preferences();
      case 'notice-more': return await showNotices({more:true});
      default: return;
    }
    await reload();
  } catch(cause) {error(cause,control.closest('form'));}
  finally {control.disabled=false;}
}

async function submitted(event) {
  const form=event.target;
  const name=form.dataset.form;
  if(!name) return;
  event.preventDefault();
  if(form.dataset.busy||!form.reportValidity()) return;
  form.dataset.busy='true';
  form.setAttribute('aria-busy','true');
  const button=event.submitter;
  if(button) button.disabled=true;
  const alert=form.querySelector('.form-error');
  if(alert) alert.textContent='';
  const values=new FormData(form);
  const id=form.dataset.id;
  const v=()=>Number(get(form,'version'));
  try {
    switch(name) {
      case 'list': {
        const payload={title:get(form,'title')};
        const row=await save(id?'/shopping-lists/'+id:blockPath()+'/shopping-lists',
          id?{...payload,version:v()}:payload,id?'PATCH':'POST',id?undefined:stableKey(form,payload));
        rememberSelection(row.id);
        break;
      }
      case 'item': {
        const payload={title:get(form,'title'),quantity:get(form,'quantity').replace(',','.'),unit:get(form,'unit'),
          assigneeId:get(form,'assigneeId')||null,estimatedMinor:get(form,'estimatedMinor')||null};
        await save(id?'/shopping-items/'+id:'/shopping-lists/'+currentSelection+'/items',
          id?{...payload,version:v()}:payload,id?'PATCH':'POST',id?undefined:stableKey(form,payload));
        break;
      }
      case 'expense':
      case 'expense-edit':
      case 'transfer': {
        const participantIds=values.getAll('participant');
        if(!participantIds.length) throw new Error('Выберите хотя бы одного участника');
        const payload={category:get(form,'category'),date:get(form,'date'),payerId:get(form,'payerId'),participantIds,
          ...(get(form,'split')==='manual'?{shares:participantIds.map(userId=>({userId,amountMinor:get(form,'share-'+userId)}))}:{})};
        if(name==='transfer') payload.actualAmountMinor=get(form,'amountMinor');
        else {payload.amountMinor=get(form,'amountMinor');payload.title=get(form,'title');}
        const key=stableKey(form,payload);
        const path=name==='transfer'?'/shopping-items/'+id+'/expense':name==='expense-edit'?'/expenses/'+id+'/revisions':blockPath()+'/expenses';
        const row=await save(path,name==='expense-edit'?{...payload,version:v(),reason:get(form,'reason')}:{...payload,operationId:key},'POST',key);
        if(name!=='transfer') rememberSelection(row.id);
        break;
      }
      case 'expense-void':
        await save('/expenses/'+id+'/void',{version:detail.version,reason:get(form,'reason')});break;
      case 'settle': {
        const [expenseId,creditorId]=id.split(':');
        const payload={debtorId:actor.id,creditorId,amountMinor:get(form,'amountMinor')};
        const key=stableKey(form,payload);
        await save('/expenses/'+expenseId+'/settlements',{...payload,operationId:key},'POST',key);
        rememberSelection(expenseId);
        break;
      }
      case 'settle-reject': await save('/settlements/'+id+'/reject',{reason:get(form,'reason')}); break;
      case 'reversal-new': {
        const payload={reason:get(form,'reason')};
        const key=stableKey(form,payload);
        await save('/settlements/'+id+'/reversal-requests',{...payload,operationId:key},'POST',key);
        break;
      }
      case 'chat-new': {
        const username=get(form,'username').trim().replace(/^@/,'');
        const peer=await api('/users/by-username/'+encodeURIComponent(username));
        const chat=await save('/chats/direct',{peerId:peer.id});
        rememberSelection(chat.id);
        draft='';draftId=null;queryText='';
        break;
      }
      case 'chat-search': queryText=get(form,'query').trim();return await reload();
      case 'message': {
        const text=get(form,'body');
        if(!draftId||draft!==text) draftId=crypto.randomUUID();
        draft=text;
        await save('/chats/'+currentSelection+'/messages',{body:draft,clientMessageId:draftId});
        draft='';draftId=null;queryText='';
        break;
      }
      case 'message-edit': await save('/messages/'+id,{version:v(),body:get(form,'body')},'PATCH');break;
      case 'report':
        await save('/reports',{targetType:'message',targetId:id,reason:get(form,'reason')});
        view.closeDialog();view.toast('Жалоба передана на рассмотрение');return;
      case 'event': {
        const zone=get(form,'timezone');
        let startsAt;
        try { startsAt=window.temporal.Temporal.PlainDateTime.from(get(form,'startsAt')).toZonedDateTime(zone,{disambiguation:'compatible'}).toInstant().toString(); }
        catch { throw new Error('Проверьте дату, время и часовой пояс'); }
        const file=values.get('cover');
        const uploadFingerprint=file?.size?[file.name,file.size,file.lastModified].join(':'):'';
        const old=keys.get(form);
        let coverFileId=id&&!values.has('removeCover')?currentRow(id).coverFileId:null;
        if(uploadFingerprint) {
          if(old?.upload===uploadFingerprint) coverFileId=old.cover;
          else {
            const data=new FormData();
            data.set('file',file);
            coverFileId=(await save('/files?purpose=event-cover',data)).fileId;
          }
        }
        const payload={title:get(form,'title'),description:get(form,'description'),startsAt,timezone:zone,venue:get(form,'venue'),
          type:get(form,'type'),visibility:get(form,'visibility'),capacity:get(form,'capacity')?Number(get(form,'capacity')):null,coverFileId};
        const key=id?undefined:stableKey(form,payload);
        if(key) Object.assign(keys.get(form),{upload:uploadFingerprint,cover:coverFileId});
        const row=await save(id?'/events/'+id:'/events',id?{...payload,version:v()}:payload,id?'PATCH':'POST',key);
        rememberSelection(row.id);
        break;
      }
      case 'event-cancel': await save('/events/'+id+'/cancel',{version:currentRow(id).version,reason:get(form,'reason')});break;
      case 'event-filter': eventType=get(form,'type').trim();return await reload();
      case 'preferences':
        await save('/me/notification-preferences',Object.fromEntries(Object.keys(noticeLabels).map(key=>[key,values.has(key)])),'PATCH');break;
      default:return;
    }
    if(form.closest('dialog')) view.closeDialog();
    await reload();
    view.toast('Изменения сохранены');
  } catch(cause) {
    error(cause,form);
  } finally {
    delete form.dataset.busy;
    form.removeAttribute('aria-busy');
    if(button) button.disabled=false;
  }
}

export async function mountSocial(context) {
  ({view,actor,block,members,main}=context);
  document.addEventListener('click',clicked);
  document.addEventListener('submit',submitted);
  document.addEventListener('change',event=>{
    if(event.target.name==='split'&&event.target.form) {
      const manual=event.target.value==='manual';
      for(const row of event.target.form.querySelectorAll('[data-manual]')) {
        row.hidden=!manual;
        row.querySelector('input').disabled=!manual;
      }
    }
  });
  document.addEventListener('input',event=>{
    if(event.target.id==='live-message') {
      if(draft!==event.target.value) draftId=null;
      draft=event.target.value;
    }
  });
  const prefix={shopping:'shopping.',expenses:'expense.',chats:'message.',events:'event.',notifications:'notification.'}[page];
  let membershipCheck=false,accessLost=false;
  function scheduleRefresh(refreshContext=false,revoked=false) {
    membershipCheck||=refreshContext;
    accessLost||=revoked;
    if(revoked) {
      if($('#preview-dialog').open) view.closeDialog();
      main().textContent='Обновление доступа…';
    }
    clearTimeout(refreshTimer);
    refreshTimer=setTimeout(async()=>{
      try {
        if(membershipCheck) {
          membershipCheck=false;
          const former=block?.id;
          await refreshBlock();
          accessLost||=!!former&&former!==block?.id;
        }
        const active=document.activeElement;
        if(accessLost) {
          if($('#preview-dialog').open) view.closeDialog();
          main().textContent='Обновление доступа…';
          accessLost=false;
        } else if($('#preview-dialog').open||document.querySelector('[data-busy]')||(active?.matches('input,textarea,select')&&active.id!=='live-message')) return;
        if(!sessionError) await reload();
      } catch(cause) {
        if(cause.status===401) {sessionError=true;return location.assign('/login');}
        if(cause.status===404&&(page==='shopping'||page==='expenses')) {
          await refreshBlock();
          if(!block) return blankBlock();
        }
        if(cause.status===404&&page==='chats') {rememberSelection(null);items=[];draft='';draftId=null;return showChats();}
        error(cause);
      }
    },150);
  }
  await reload();
  let socket;
  void connectRealtime().then(connection=>{
    socket=connection;
    connection.on('connect',()=>scheduleRefresh(true));
    connection.on('platform:event',event=>{
      if(event.type==='residence.revoked') scheduleRefresh(true,true);
      else if(event.type.startsWith(prefix)) scheduleRefresh();
    });
  }).catch(()=>{});
  const poll=setInterval(()=>scheduleRefresh(true),8000);
  window.addEventListener('focus',()=>scheduleRefresh(true));
  window.addEventListener('pagehide',()=>{clearInterval(poll);clearTimeout(refreshTimer);socket?.disconnect();},{once:true});
}
