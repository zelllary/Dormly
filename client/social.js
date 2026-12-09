import {api,request} from './api.js';
import {connectRealtime} from './realtime.js';
import {action as button, avatar, decimalMoney, expenseLimit, heading, menu, minorUnits, moneyField, showMoneyFormatError} from './ui.js';
import {activeScope,changedScope,groupName,housingFormat,housingSection,scopeLabel,scopeTabs,selectScope} from './housing.js';

const $=selector=>document.querySelector(selector);
const page=location.pathname.split('/').at(-1);
const param=new URLSearchParams(location.search);
let view,actor,block,members,main,shell,currentSelection=param.get('select');
let rows=[],items=[],detail,balances=[],cursor,sessionError,refreshTimer;
let queryText='',draft='',draftId,unreadOnly=false,throughCursor='0',eventType='',myEvents=false;
let eventFiltersOpen=false,eventRequest,noticeRequest;
let expenseRequest,shoppingRequest,accessRevision=0,eventTypes=[];
let eventPages=1,eventNextCursor,eventLoads=0;
const get=(form,name)=>new FormData(form).get(name)?.toString()??'';
const positiveExpense={max:expenseLimit,positive:true};
const expenseShare={max:expenseLimit,required:true};
function readMoney(form,name,limits) {
  try { return minorUnits(get(form,name),limits); }
  catch (cause) { throw Object.assign(cause,{fields:{[name]:cause.message}}); }
}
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
const action=(name,text,id='',options)=>button('social',name,text,id,h,options);
const submit=text=>`<button class="button primary" type="submit">${text}</button>`;
const panel=(title,html)=>`<section class="paper-panel social-panel"><h2>${title}</h2>${html}</section>`;
const form=(name,html,text)=>`<form class="proto-form" data-form="${name}">${html}<p class="form-error" role="alert"></p>${submit(text)}</form>`;
const popup=(title,html,name,id='',text='Сохранить')=>view.openDialog(title,html+(name?submit(text):''),name??'view',id);
const link=(route,text)=>`<a class="button secondary" href="${h(route)}">${text}</a>`;
const unavailable='<p class="live-unavailable" role="status">Объект недоступен. Можно продолжить работу в этом разделе</p>';
const toggle=(name,label,id,checked)=>`<button type="button" class="live-toggle" role="checkbox" aria-checked="${checked}"
  aria-label="${label}" title="${label}" data-social-action="${name}" data-id="${h(id)}"></button>`;
const blockPath=()=>'/blocks/'+block.id;
const memberOptions=(roomId=null)=>members.filter(row=>!roomId||row.roomId===roomId).map(row=>[row.id,row.name+' · @'+row.username]);
const shoppingScope=()=>currentRow(currentSelection)?.roomId??null;
const tabRoom=()=>activeScope(block)==='room'?block.roomId:null;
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
  main().innerHTML=`<p id="social-status" class="form-error" role="alert"></p>${html}`;
}
function error(error,form) {
  if(error.status===401) return location.assign('/login');
  const expenseErrors={'Расход уже сторнирован':'Расход уже отменён',
    'Сначала отмените подтверждённые расчёты':'Сначала отмените подтверждённые погашения'};
  const message=(page==='expenses'?expenseErrors[error.message]:null)||error.message||'Не удалось выполнить действие';
  const formError=form?.isConnected?form.querySelector('.form-error'):null;
  const target=formError??$('#social-status');
  if(target) target.textContent=message+(formError&&error.status===409?' · Введённые данные сохранены в форме':'');
  else view.toast(message);
  for(const [key,value] of Object.entries(error.fields??{})) {
    const control=form?.elements.namedItem(key);
    const status=form?.querySelector('#error-'+CSS.escape(key));
    if(status) status.textContent=value;
    control?.setAttribute?.('aria-invalid','true');
  }
}
function rememberSelection(id, record=false) {
  currentSelection=id;
  const url=new URL(location.href);
  if(id) url.searchParams.set('select',id); else url.searchParams.delete('select');
  if (record) history.pushState(history.state,'',url);
  else history.replaceState(history.state,'',url);
}
function currentRow(id) {return rows.find(row=>row.id===id);}
function blankBlock() {
  render(heading(page==='shopping'?'Покупки':'Расходы')+panel(housingSection,'<p>Создайте группу или вступите в неё, чтобы открыть общий раздел</p>'+link('/app/block',housingSection)));
}
async function refreshBlock() {
  block=await api('/me/block');
  members=block?await api(blockPath()+'/members'):[];
}

async function showShopping({background=false}={}) {
  const requestId=shoppingRequest=Symbol();
  if(!block) return blankBlock();
  const all=await api(blockPath()+'/shopping-lists');
  if(shoppingRequest!==requestId) return;
  const selected=all.find(row=>row.id===currentSelection);
  const missing=currentSelection&&!selected;
  if (selected) selectScope(block,selected.roomId);
  const roomId=tabRoom();
  const next=all.filter(row=>row.roomId===roomId);
  const current=selected??next[0];
  const [nextItems,expenses]=await Promise.all([
    current?api('/shopping-lists/'+current.id+'/items'):[],
    api(blockPath()+'/expenses?scope='+activeScope(block))
  ]);
  // An interaction may start while the background request is in flight.
  // Forced access refreshes call this with background=false and still render.
  if(shoppingRequest!==requestId||background&&refreshBlocked()) return;
  rows=next;
  currentSelection=current?.id;
  items=nextItems;
  const linked=new Map(expenses.filter(row=>row.sourceShoppingItemId).map(row=>[row.sourceShoppingItemId,row.id]));
  const tabs=rows.map(row=>action('shop-select',h(row.title)+(row.archivedAt?' · архив':''),row.id,{attrs:`aria-pressed="${row.id===currentSelection}"`})).join('');
  const controls=action('list-new','Новый список')+
    (current? action('list-history','История',current.id)+(canEdit(current)?action('list-edit','Переименовать',current.id)+
      (current.archivedAt?action('list-restore','Восстановить',current.id):action('list-archive','Архивировать',current.id,{danger:true})):''):'');
  const itemRow=row=>{
    const bought=Boolean(row.boughtAt);
    const inExpense=linked.has(row.id);
    const actions=(bought&&!inExpense?action('expense-transfer','Перенести в расходы',row.id):'')+
      (!current.archivedAt&&canEdit(row)?action('item-edit','Изменить товар',row.id,{icon:'edit'})+
        action('item-delete','Удалить товар',row.id,{icon:'remove',danger:true}):'');
    return `<article class="live-row${bought?' live-completed':''}">${current.archivedAt?'':toggle('item-check',bought?'Вернуть в список':'Отметить купленным',row.id,bought)}
      <div class="live-row-body"><h3>${h(row.title)}</h3>
      <p>${Number(row.quantity).toLocaleString('ru')} ${h(row.unit)}${row.estimatedMinor===null?'':' · '+rub(row.estimatedMinor)} · ${h(row.assigneeId?memberName(row.assigneeId):'Без назначения')}</p>
      ${inExpense?`<a href="/app/expenses?select=${encodeURIComponent(linked.get(row.id))}">Учтено в расходах</a>`:''}</div>${menu(actions,'Действия с покупкой')}</article>`;
  };
  render(heading('Покупки',current&&!current.archivedAt?action('item-new','Добавить товар',current.id,{primary:true}):
    !current?action('list-new','Новый список','',{primary:true}):'', h(groupName(block)))+
    scopeTabs(block,h)+(missing?unavailable:'')+(current?`<div class="live-toolbar" aria-label="Списки покупок">${tabs}${menu(controls,'Управление списками')}</div>`+
      panel('Нужно купить',items.filter(row=>!row.boughtAt).map(itemRow).join('')||'<p>В этом списке нет ожидающих покупок</p>')+
      panel('Куплено',items.filter(row=>row.boughtAt).map(itemRow).join('')||'<p>Покупок пока нет</p>'):
      panel('Списки покупок','<p>Создайте список, чтобы добавлять товары</p>')));
}
function listDialog(row) {
  const scope=block.roomId&&(row?'<p>Область · '+scopeLabel(row.roomId)+'</p>':
    select('Область списка','roomId',[['','Вся группа'],[block.roomId,'Моя комната']],tabRoom()??''));
  popup(row?'Название списка':'Новый список',field('Название','title',row?.title??'','text','required maxlength="80"')+
    (scope||'')+(row?version(row.version):''),'list',row?.id);
}
function itemDialog(row) {
  popup(row?'Изменить товар':'Добавить товар',field('Название товара','title',row?.title??'','text','required maxlength="80"')+
    field('Количество','quantity',row?.quantity??'1','text','required inputmode="decimal" pattern="[0-9]{1,9}([.,][0-9]{1,3})?"')+
    field('Единица','unit',row?.unit??'шт','text','required maxlength="24"')+
    moneyField(field,'Оценочная стоимость, ₽','estimatedMinor',decimalMoney(row?.estimatedMinor))+
    select('Ответственный','assigneeId',[['','Без назначения'],...memberOptions(shoppingScope())],row?.assigneeId)+(row?version(row.version):''),'item',row?.id);
}
const showListHistory=async id=>{
  const revision=accessRevision;
  const history=await api('/shopping-lists/'+id+'/history');
  if(revision!==accessRevision) return;
  const names={'list.create':'Создан список','list.edit':'Список изменён','list.archive':'Список в архиве','item.create':'Добавлен товар','item.edit':'Товар изменён','item.delete':'Товар удалён',
    'assignee.room.changed':'Исполнитель сменил комнату'};
  popup('История списка',history.map(entry=>`<p>${h(names[entry.action]??entry.action)} · ${h(memberName(entry.actorId))} · ${h(timeText(entry.createdAt))}
    ${entry.after?.title?' · '+h(entry.after.title):''}</p>`).join('')||'<p>Изменений пока нет</p>');
};

async function showExpenses({background=false}={}) {
  const requestId=expenseRequest=Symbol();
  const ownRequest=api('/me/financial-obligations');
  if(!block) {
    const own=await ownRequest;
    if(expenseRequest!==requestId) return;
    if(!own.debts.length&&!own.settlements.length) return blankBlock();
    return render(heading('Расходы')+personalFinances(own));
  }
  const selected=currentSelection;
  const scope=activeScope(block);
  const [nextRows,nextBalances,nextDetail,own]=await Promise.all([
    api(blockPath()+'/expenses?scope='+scope),api(blockPath()+'/balances?scope='+scope),
    selected?api('/expenses/'+encodeURIComponent(selected)).catch(error=>{
      if (![400,403,404].includes(error.status)) throw error;
      return null;
    }):null,ownRequest
  ]);
  if(expenseRequest!==requestId||background&&refreshBlocked()) return;
  if(nextDetail&&Boolean(nextDetail.roomId)!==(scope==='room')) {
    if(nextDetail.roomId&&nextDetail.roomId!==block.roomId) return;
    selectScope(block,nextDetail.roomId);
    return await showExpenses({background});
  }
  [rows,balances,detail]=[nextRows,nextBalances,nextDetail];
  if(detail&&!currentRow(detail.id)) rows.unshift(detail);
  const debtRows=rows=>rows.map(row=>`<div class="live-row"><div class="live-row-body"><p>${h(memberName(row.debtorId))} → ${h(memberName(row.creditorId))} · ${rub(row.amountMinor)}</p>
    <p>${h(currentRow(row.expenseId)?.title??'Общий расход')}</p></div>${row.debtorId===actor.id?
      action('settle','Сообщить о погашении',row.expenseId+':'+row.creditorId):''}</div>`).join('');
  const owed=balances.debts.filter(row=>row.debtorId===actor.id), due=balances.debts.filter(row=>row.creditorId===actor.id);
  const total=(title,rows)=>panel(title,`<strong class="live-total">${rub(rows.reduce((sum,row)=>sum+BigInt(row.amountMinor),0n))}</strong>`+
    (rows.length?debtRows(rows):'<p>Открытых расчётов нет</p>'));
  const positions=balances.balances.map(row=>`<p>${h(memberName(row.userId))} · ${rub(row.amountMinor)}</p>`).join('');
  render(heading('Расходы',action('expense-new','Добавить расход','',{primary:true}),h(groupName(block)))+
    scopeTabs(block,h)+'<div class="live-grid live-balance">'+total('Вы должны',owed)+total('Вам должны',due)+'</div>'+
    (selected&&!detail?unavailable:'')+
    panel('История расходов',rows.map(row=>`<article class="expense-entry"><div class="live-row"><div class="live-row-body"><h3>${h(row.title)}</h3>
      <p>${h(row.date)} · Оплатил(а) ${h(memberName(row.payerId))}${row.status==='voided'?' · Отменён':''}</p>
      ${action('expense-detail',row.id===detail?.id?'Свернуть':'Подробнее',row.id,{attrs:`aria-expanded="${row.id===detail?.id}" aria-controls="expense-${h(row.id)}"`})}</div>
      <strong>${rub(row.amountMinor)}</strong>${row.id===detail?.id?expenseMenu(detail):''}</div>
      <div id="expense-${h(row.id)}"${row.id===detail?.id?' class="expense-breakdown"':' hidden'}>${row.id===detail?.id?expenseDetail(detail):''}</div></article>`).join('')||'<p>Расходов пока нет</p>')+
    panel('Расчёты '+(scope==='room'?'комнаты':housingFormat(block.kind).genitive),`<details class="live-filters"><summary>Другие обязательства и балансы</summary>${debtRows(balances.debts.filter(row=>row.debtorId!==actor.id&&row.creditorId!==actor.id))||'<p>Других непогашенных долгов нет</p>'}
    ${positions?'<h3>Балансы</h3>'+positions:''}</details>`)+personalFinances(own));
}
function settlementRow(entry,reversal,parties) {
  const statuses={pending:'Ожидает подтверждения',confirmed:'Подтверждено',rejected:'Отклонено',reversed:'Отменено'};
    const own=actor.id===entry.creditorId||actor.id===entry.debtorId;
    let actions='';
    if(entry.status==='pending'&&actor.id===entry.creditorId) {
      actions=action('settle-confirm','Подтвердить погашение',entry.id)+action('settle-reject','Отклонить',entry.id);
    } else if(reversal&&own&&actor.id!==reversal.requestedBy) {
      actions=action('reversal-confirm','Подтвердить отмену',reversal.id)+action('reversal-reject','Отклонить отмену',reversal.id);
    } else if(entry.status==='confirmed'&&own&&!reversal) {
      actions=action('reversal-new','Запросить отмену погашения',entry.id);
    }
    return `<p>${h(parties)} · ${rub(entry.amountMinor)} · ${statuses[entry.status]}${entry.reason?' · '+h(entry.reason):''}
    ${reversal?' · Запрошена отмена':''}</p>${actions?`<div class="live-actions">${actions}</div>`:''}`;
}
function personalFinances({debts,settlements}) {
  if(!debts.length&&!settlements.length) return '';
  const parties=row=>actor.id===row.debtorId?'Вы → '+row.counterpartyName:row.counterpartyName+' → Вы';
  return panel('Личные расчёты после переезда',debts.map(row=>`<div class="live-row"><p>${h(parties(row))} · ${rub(row.amountMinor)}</p>
    ${row.debtorId===actor.id?action('settle','Сообщить о погашении',row.expenseId+':'+row.creditorId):''}</div>`).join('')+
    (settlements.length?'<h3>Погашения</h3>'+settlements.map(row=>settlementRow(row,
      row.reversalId?{id:row.reversalId,requestedBy:row.reversalRequestedBy}:null,parties(row))).join(''):''));
}
function expenseDetail(row) {
  const settlements=row.settlements.map(entry=>settlementRow(entry,
    row.reversals.find(x=>x.settlementId===entry.id&&x.status==='pending'),memberName(entry.debtorId)+' → '+memberName(entry.creditorId))).join('');
  return '<h4>Распределение суммы</h4>'+
    row.shares.map(share=>`<p>${h(memberName(share.userId))} · ${rub(share.amountMinor)}</p>`).join('')+
    '<h4>Погашения</h4>'+(settlements||'<p>Погашений пока нет</p>');
}
function expenseMenu(row) {
  const canRevise=[row.createdBy,row.payerId].includes(actor.id)&&row.status==='active';
  return menu(action('expense-history','История изменений',row.id)+(canRevise?action('expense-edit','Редактировать расход',row.id,{icon:'edit'})+
    action('expense-void','Отменить расход',row.id,{danger:true}):''),'Действия с расходом');
}
function expenseDialog(row,shoppingId) {
  const known=row?.shares??[];
  const roomId=row?row.roomId:shoppingId?shoppingScope():tabRoom();
  const people=memberOptions(roomId);
  const parties=people.map(([id,name])=>{
    const share=known.find(item=>item.userId===id);
    const selected=row?Boolean(share):id===actor.id;
    const enabled=Boolean(row&&selected);
    return `<div><label><input name="participant" type="checkbox" value="${h(id)}"${selected?' checked':''}> ${h(name)}</label>
      <div data-manual${enabled?'':' hidden'}>${moneyField(field,'Ручная доля, ₽ · '+name,'share-'+id,decimalMoney(share?.amountMinor),
        {disabled:!enabled})}</div></div>`;
  }).join('');
  popup(shoppingId?'Перенести покупку в расходы':row?'Редактировать расход':'Добавить расход',
    (block?.roomId?'<p>Область · '+scopeLabel(roomId)+'</p>':'')+(shoppingId?'':field('Название расхода','title',row?.title??'','text','required maxlength="80"'))+
    moneyField(field,'Фактическая сумма, ₽','amountMinor',decimalMoney(row?.amountMinor),{required:true})+
    field('Категория','category',row?.category??(shoppingId?'Покупки':'Общее'),'text','required maxlength="40"')+
    field('Дата','date',row?.date??today(),'date','required')+
    select('Плательщик','payerId',people,row?.payerId??actor.id)+
    select('Деление','split',[['equal','Поровну'],['manual','Вручную']],row?'manual':'equal')+
    `<fieldset><legend>Участники</legend>${parties}</fieldset>`+
    (row?version(row.version)+field('Причина','reason','','text','required maxlength="300"'):'')+
    (!row&&!shoppingId&&roomId?`<input type="hidden" name="roomId" value="${h(roomId)}">`:''),
    shoppingId?'transfer':row?'expense-edit':'expense',shoppingId??row?.id);
}
const reasonPopup=(title,kind,id)=>popup(title,field('Причина','reason','','text','required maxlength="300"'),kind,id,'Подтвердить');
async function showExpenseHistory(id) {
  const revision=accessRevision;
  const value=await api('/expenses/'+id+'/history');
  if(revision!==accessRevision) return;
  const labels={'expense.create':'Расход добавлен','expense.revise':'Расход изменён','expense.void':'Расход отменён',
    'settlement.request':'Запрошено подтверждение погашения','settlement.confirmed':'Погашение подтверждено',
    'settlement.rejected':'Погашение отклонено','settlement.reversal-request':'Запрошена отмена погашения',
    'settlement.reversal-confirmed':'Отмена погашения подтверждена','settlement.reversal-rejected':'Отмена погашения отклонена'};
  popup('История изменений',value.revisions.map(row=>`<details class="live-disclosure"><summary>Версия ${row.revision} · ${h(row.title)} · ${rub(row.amountMinor)}</summary>
    <div><p>${h(row.date)} · Оплатил(а) ${h(memberName(row.payerId))} · Изменил(а) ${h(memberName(row.authorId))}</p>
    ${row.reason?`<p>${h(row.reason)}</p>`:''}${row.shares.map(share=>`<p>${h(memberName(share.userId))} · ${rub(share.amountMinor)}</p>`).join('')}</div></details>`).join('')
    +value.audit.map(row=>`<p>${h(labels[row.action]??'Финансовая операция')} · ${h(memberName(row.actorId))} · ${h(timeText(row.createdAt))}${row.reason?' · '+h(row.reason):''}</p>`).join(''));
}

const chatNames={floor:'Чат этажа',dormitory:'Чат общежития'};
const chatTitle=row=>row.kind==='room'?'Чат комнаты '+row.roomLabel:
  row.kind==='block'?'Чат '+housingFormat(block?.kind).genitive:chatNames[row.kind]??('@'+row.peerUsername);
const dayGroup=value=>new Intl.DateTimeFormat('ru',{dateStyle:'long'}).format(new Date(value));
const shortTime=value=>new Intl.DateTimeFormat('ru',{hour:'2-digit',minute:'2-digit'}).format(new Date(value));
const previews=new Map(), peers=new Map(), chatCardJobs=new Map();
let renderedChat, renderedQuery, lastRead, chatRequest, chatObserver, chatAccessRevision=0, inboxScroll=0;
let chatCardWorkers=0;
const chatCardQueue=new Map();

function chatChoiceContent(row) {
  const preview=previews.get(row.id), peer=peers.get(row.peerUsername);
  return `${avatar(peer??(row.peerUsername?{username:row.peerUsername}:{name:chatTitle(row)}),h)}
    <span><strong>${h(peer?.name??chatTitle(row))}</strong>${preview?`<small>${h(preview.body??'Сообщение удалено')}</small>`:''}</span>
    <span>${preview?`<time datetime="${h(preview.createdAt)}">${h(shortTime(preview.createdAt))}</time>`:''}
    ${row.unread?`<span class="cabinet-count">${row.unread>99?'99+':row.unread}</span>`:''}</span>`;
}

function paintChatChoice(row) {
  const choice=$(`.thread-choice[data-id="${CSS.escape(row.id)}"]`);
  if (!choice) return;
  const name=peers.get(row.peerUsername)?.name;
  const title=$('.thread-conversation h2');
  if(name&&title&&row.id===currentSelection&&title.textContent!==name) title.textContent=name;
  choice.setAttribute('aria-label',[name,chatTitle(row)+(row.unread?' · '+row.unread+' непрочитанных':'')].filter(Boolean).join(' · '));
  choice.innerHTML=chatChoiceContent(row);
}

function fillVisibleChats() {
  while (chatCardWorkers<3&&chatCardQueue.size) {
    const [id,revision]=chatCardQueue.entries().next().value;
    chatCardQueue.delete(id);
    const row=currentRow(id);
    if (!row||revision!==chatAccessRevision) continue;
    chatCardWorkers++;
    const job=Promise.all([
      previews.has(id)?null:api('/chats/'+encodeURIComponent(id)+'/messages').then(items=>{
        if (revision===chatAccessRevision&&currentRow(id)&&!previews.has(id)) previews.set(id,items[0]??null);
      }),
      !row.peerUsername||peers.has(row.peerUsername)?null:api('/users/by-username/'+encodeURIComponent(row.peerUsername)).then(peer=>{
        if (revision===chatAccessRevision&&currentRow(id)) peers.set(row.peerUsername,peer);
      })
    ].map(query=>Promise.resolve(query).catch(()=>{}))).then(()=>{
      if (revision===chatAccessRevision&&currentRow(id)) paintChatChoice(currentRow(id));
    }).finally(()=>{
      chatCardWorkers--;
      if (chatCardJobs.get(id)===job) chatCardJobs.delete(id);
      fillVisibleChats();
    });
    chatCardJobs.set(id,job);
  }
}

function observeChatCards() {
  chatObserver?.disconnect();
  chatCardQueue.clear();
  chatObserver=new IntersectionObserver(entries=>{
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const id=entry.target.dataset.id, row=currentRow(id);
      if (row&&!chatCardJobs.has(id)&&(!previews.has(id)||row.peerUsername&&!peers.has(row.peerUsername))) chatCardQueue.set(id,chatAccessRevision);
    }
    fillVisibleChats();
  },{root:$('.thread-dialogs')});
  for (const choice of document.querySelectorAll('.thread-choice')) chatObserver.observe(choice);
}

function clearChatAccess() {
  chatAccessRevision++;
  chatObserver?.disconnect();
  chatCardQueue.clear();
  previews.clear();
  peers.clear();
  chatRequest=null;
  items=[];
  rows=[];
  queryText='';
  cursor=null;
  renderedChat=null;
  lastRead=null;
  draft='';
  draftId=null;
}

async function switchChat(id,{record=true,returnTo}={}) {
  const inbox=$('.thread-dialogs');
  if (inbox?.offsetParent) inboxScroll=inbox.scrollTop;
  rememberSelection(id,record);
  queryText='';
  draft='';
  draftId=null;
  await showChats();
  if (returnTo) $(`.thread-choice[data-id="${CSS.escape(returnTo)}"]`)?.focus({preventScroll:true});
}

function chatHistory() {
  let day, sender;
  return items.slice().reverse().map(row=>{
    const date=dayGroup(row.createdAt);
    const separator=day!==date?`<p class="thread-date">${h(date)}</p>`:'';
    const own=row.senderId===actor.id;
    const grouped=day===date&&sender===row.senderId;
    day=date;
    sender=row.senderId;
    const actions=row.body===null?'':action('message-copy','Копировать',row.id,{icon:'copy'})+
      (own?action('message-edit','Править',row.id,{icon:'edit'})+action('message-delete','Удалить',row.id,{icon:'remove',danger:true})
        :action('report','Пожаловаться',row.id,{icon:'flag'}));
    return separator+`<div class="thread-line${own?' own':''}${grouped?' grouped':''}" data-message-row="${h(row.id)}">
      <article class="thread-bubble">
       ${!grouped&&!own?`<strong class="thread-author">@${h(row.senderUsername)}</strong>`:''}
       <p class="social-message">${row.body===null?'Сообщение удалено':h(row.body)}</p>
       <small>${row.updatedAt&&!row.deletedAt?'изменено · ':''}<time datetime="${h(row.createdAt)}">${h(shortTime(row.createdAt))}</time></small>
      </article>${menu(actions,'Действия с сообщением','thread-menu')}</div>`;
  }).join('');
}

async function markChatRead(selected, seq) {
  if (!seq||lastRead?.chat===selected.id&&BigInt(lastRead.seq)>=BigInt(seq)) return;
  lastRead={chat:selected.id,seq};
  try {
    await save('/chats/'+selected.id+'/read',{lastReadSeq:seq});
    document.dispatchEvent(new Event('dormly:unread'));
  } catch (error) {
    if (lastRead?.seq===seq&&lastRead.chat===selected.id) lastRead=null;
    throw error;
  }
}

async function showChats({more=false}={}) {
  const requestId=Symbol(), requestedChat=currentSelection, query=queryText;
  chatRequest=requestId;
  const nextRows=await api('/chats');
  if (chatRequest!==requestId||currentSelection!==requestedChat) return;
  if (nextRows.some(row=>row.kind==='room'&&currentRow(row.id)&&currentRow(row.id).roomEpoch!==row.roomEpoch)) {
    clearChatAccess();
    if($('#preview-dialog').open) view.closeDialog();
    main().textContent='Обновление доступа…';
    return await showChats();
  }
  for (const row of nextRows) if (currentRow(row.id)?.unread!==row.unread) previews.delete(row.id);
  rows=nextRows;
  for (const id of previews.keys()) if (!currentRow(id)) previews.delete(id);
  const selected=currentRow(requestedChat);
  const same=renderedChat===selected?.id&&renderedQuery===query;
  const pane=$('.thread-history');
  const atEnd=!same||!pane||pane.scrollHeight-pane.clientHeight-pane.scrollTop<48;
  const top=pane?.scrollTop??0;
  const reference=!atEnd||more?[...pane?.querySelectorAll('[data-message-row]')??[]].find(node=>node.offsetTop+node.offsetHeight>=top):null;
  const anchor=reference&&{id:reference.dataset.messageRow,offset:reference.offsetTop-top};
  const missing=requestedChat&&!selected;
  if(missing) {rememberSelection(null);draft='';draftId=null;}
  if(selected) {
    const params=new URLSearchParams();
    if(more&&cursor) params.set('cursor',cursor);
    if(query) params.set('query',query);
    const route='/chats/'+selected.id+'/'+(query?'search':'messages')+'?';
    let result=await request(route+params);
    if (chatRequest!==requestId||currentSelection!==requestedChat) return;
    const oldest=items.at(-1);
    const next=more?[...items,...result.data]:[...result.data];
    // Refresh messages already on screen, including edits or deletions on earlier pages.
    while (!more&&same&&oldest&&result.meta.nextCursor&&next.length&&BigInt(next.at(-1).seq)>BigInt(oldest.seq)) {
      params.set('cursor',result.meta.nextCursor);
      result=await request(route+params);
      if (chatRequest!==requestId||currentSelection!==requestedChat) return;
      next.push(...result.data);
    }
    items=next;
    cursor=result.meta.nextCursor;
    if (!query&&!more) {
      if (items[0]) previews.set(selected.id,items[0]);
      if (atEnd&&items.length&&selected.unread) {
        await markChatRead(selected,items[0].seq);
        if (chatRequest!==requestId||currentSelection!==requestedChat) return;
        selected.unread=0;
      }
    }
  } else {items=[];cursor=null;}
  if ($('.thread-menu[open],[data-menu-press]')&&same&&!more) return;
  const previous=$('#live-message');
  const selection=document.activeElement===previous&&previous?[previous.selectionStart,previous.selectionEnd]:null;
  const inbox=$('.thread-dialogs');
  if (inbox?.offsetParent) inboxScroll=inbox.scrollTop;
  const searchOpen=$('.thread-search')?.hidden===false;
  const focus=document.activeElement;
  const historyFocused=focus===pane;
  const focusedAction=focus?.dataset.socialAction;
  const focusedId=focus?.dataset.id;
  const focusedMessage=focus?.closest('[data-message-row]')?.dataset.messageRow;
  const conversationHeading=focus?.matches('.thread-conversation h2');
  const tabs=rows.map(row=>{
    return `<button class="thread-choice" type="button" data-social-action="chat-select" data-id="${h(row.id)}"
      ${row.id===selected?.id?'aria-current="true"':''}>${chatChoiceContent(row)}</button>`;
  }).join('');
  const nav=`<section class="thread-inbox" aria-label="Диалоги"><div class="thread-head"><h2>Диалоги</h2>
    <div class="thread-actions">${action('chat-new','Начать диалог','',{primary:true})}
    ${menu(action('blocked','Блокировки'),'Настройки диалогов')}</div></div>
    <div class="thread-dialogs">${tabs||'<p>Диалогов пока нет</p>'}</div></section>`;
  const conversation=selected?`<section class="thread-conversation" aria-label="Переписка">
    <header class="thread-head">${action('chat-back','‹ Диалоги','',{attrs:'aria-label="Вернуться к диалогам"'})}
    <h2 tabindex="-1">${h(peers.get(selected.peerUsername)?.name??chatTitle(selected))}</h2>${menu(
      action('chat-find','Поиск по чату')+(selected.kind==='direct'?action('block-user','Заблокировать личные сообщения',selected.peerId):''),'Действия чата')}</header>
    <div class="thread-search"${searchOpen||query?'':' hidden'}>
    ${form('chat-search',field('Поиск по чату','query',query,'search','minlength="2" maxlength="80"'),'Найти')}
    ${action('chat-reset',query?'Показать переписку':'Закрыть поиск')}</div>
    <div class="thread-history" tabindex="0" aria-label="История сообщений">
    <div class="thread-history-stack">${cursor?action('chat-more','Загрузить более ранние'):''}${chatHistory()||'<p>Сообщений пока нет</p>'}</div></div>
    ${form('message',`<label class="sr-only" for="live-message">Сообщение</label><textarea id="live-message" name="body" rows="1" placeholder="Напишите сообщение" required maxlength="4000">${h(draft)}</textarea>`,'Отправить')}</section>`
    :'<section class="thread-placeholder"><p>Выберите диалог или начните личную переписку</p></section>';
  render('<h1 class="sr-only">Чаты</h1>'+(missing?unavailable:'')+`<div class="live-chat${selected?' thread-open':''}">${nav}${conversation}</div>`);
  for(const row of rows) {
    const choice=$(`.thread-choice[data-id="${CSS.escape(row.id)}"]`);
    choice.setAttribute('aria-label', [peers.get(row.peerUsername)?.name,chatTitle(row)+(row.unread?' · '+row.unread+' непрочитанных':'')].filter(Boolean).join(' · '));
  }
  observeChatCards();
  if(selected?.peerUsername&&!peers.has(selected.peerUsername)&&!chatCardJobs.has(selected.id)) {
    chatCardQueue.set(selected.id,chatAccessRevision);
    fillVisibleChats();
  }
  const nextPane=$('.thread-history');
  if (nextPane) {
    const shown=anchor&&nextPane.querySelector(`[data-message-row="${CSS.escape(anchor.id)}"]`);
    nextPane.scrollTop=shown?shown.offsetTop-anchor.offset:atEnd&&!more?nextPane.scrollHeight:top;
    const newest=items[0]?.seq;
    nextPane.addEventListener('scroll',()=>{
      if (currentSelection===selected.id&&nextPane.isConnected&&!query&&nextPane.scrollHeight-nextPane.clientHeight-nextPane.scrollTop<48&&selected.unread) {
        void markChatRead(selected,newest).then(()=>{selected.unread=0;if(nextPane.isConnected)paintChatChoice(selected);}).catch(error);
      }
    },{passive:true});
  }
  $('.thread-dialogs').scrollTop=inboxScroll;
  if (!same&&selected) $('.thread-head h2[tabindex]')?.focus({preventScroll:true});
  else if (historyFocused) nextPane?.focus({preventScroll:true});
  else if (conversationHeading) $('.thread-conversation h2')?.focus({preventScroll:true});
  else if (focusedMessage) $(`[data-message-row="${CSS.escape(focusedMessage)}"] summary`)?.focus({preventScroll:true});
  else if (focusedAction) $(`[data-social-action="${CSS.escape(focusedAction)}"][data-id="${CSS.escape(focusedId??'')}"]`)?.focus({preventScroll:true});
  renderedChat=selected?.id;
  renderedQuery=query;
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

const eventLabels={platform:'Все аккаунты Dormly',block:'Жилая группа',floor:'Этаж',dormitory:'Общежитие'};
const participantForms={one:'участник',few:'участника',many:'участников',other:'участника'};
const participantRules=new Intl.PluralRules('ru');
const eventDate=(value,timeZone)=>new Intl.DateTimeFormat('ru',{
  day:'numeric',month:'long',hour:'2-digit',minute:'2-digit',timeZone,timeZoneName:'shortOffset'
}).format(new Date(value)).replace('GMT','UTC');
function showEventFilter(open) {
  eventFiltersOpen=open;
  $('#event-filter-panel').hidden=!open;
  $('[data-social-action=event-filter-toggle]').setAttribute('aria-expanded',String(open));
}
async function showEvents(options={}) {
  if(options.background&&eventLoads) return;
  if(!options.background) eventLoads++;
  try {return await loadEvents(options);}
  finally {if(!options.background) eventLoads--;}
}
async function loadEvents({background=false,more=false,reset=false,list=myEvents,type=eventType}={}) {
  const requestId=Symbol();
  eventRequest=requestId;
  const selected=currentSelection;
  const pages=more||reset?1:eventPages;
  let nextRows=more?[...rows]:[],catalog=[],nextCursor=more?eventNextCursor:null,loadedPages=0;
  if(more&&!nextCursor) return;
  try {
    for(let i=0;i<pages;i++) {
      const params=new URLSearchParams();
      if(type) params.set('type',type);
      params.set('limit','10');
      if(nextCursor) params.set('cursor',nextCursor);
      const result=await request((list?'/me/events':'/events')+'?'+params);
      if(eventRequest!==requestId) return;
      nextRows.push(...result.data);
      catalog=result.meta?.types??nextRows.map(row=>row.type);
      nextCursor=result.meta?.nextCursor??null;
      loadedPages++;
      if(!nextCursor) break;
    }
  } catch(error) {
    if(eventRequest!==requestId) return;
    throw error;
  }
  if(eventRequest!==requestId) return;
  let missing=false;
  if(selected&&!nextRows.some(row=>row.id===selected)&&!list&&!type) {
    try {nextRows.unshift(await api('/events/'+encodeURIComponent(selected)));}
    catch(error) {
      if(eventRequest!==requestId) return;
      if (![400,403,404].includes(error.status)) throw error;
      missing=true;
    }
  }
  if(eventRequest!==requestId||background&&refreshBlocked()) return;
  if(selected) nextRows.sort((a,b)=>Number(b.id===selected)-Number(a.id===selected));
  const previousIds=new Set(rows.map(row=>row.id));
  rows=[...new Map(nextRows.map(row=>[row.id,row])).values()];
  myEvents=list;
  eventType=type;
  eventPages=more?eventPages+loadedPages:loadedPages;
  eventNextCursor=nextCursor;
  eventTypes=[...new Set([...catalog,...rows.map(row=>row.type)])].sort((a,b)=>a.localeCompare(b,'ru'));
  const filterValue=$('#event-filter-panel [name=type]')?.value??eventType;
  const options=[...new Set([...eventTypes,eventType,filterValue])].filter(Boolean);
  const descriptions=new Set([...document.querySelectorAll('.live-event .live-disclosure[open]')]
    .map(detail=>detail.closest('.live-event').dataset.eventId));
  render(heading('Мероприятия',action('event-new','Создать мероприятие','',{primary:true}))+
    '<div class="live-toolbar event-controls" role="group" aria-label="Представление мероприятий">'+action('event-all','Все мероприятия','',{attrs:`aria-pressed="${!myEvents}"`})+
    action('event-mine','Мои мероприятия','',{attrs:`aria-pressed="${myEvents}"`})+
    action('event-filter-toggle','Фильтры','',{attrs:`aria-controls="event-filter-panel" aria-expanded="${eventFiltersOpen}"`})+'</div>'+
    `<section id="event-filter-panel" class="paper-panel live-filter-panel" aria-label="Фильтры мероприятий"${eventFiltersOpen?'':' hidden'}>
    ${form('event-filter',select('Тип мероприятия','type',[['','Все типы'],...options.map(value=>[value,value])],filterValue)+
      action('event-filter-reset','Сбросить'),'Применить')}</section>`+
    (missing?unavailable:'')+'<div class="social-events">'+(rows.map(row=>{
      const full=row.capacity!==null&&row.attendees>=row.capacity;
      const started=Date.parse(row.startsAt)<=Date.now();
      const own=row.organizerId===actor.id;
      const organiser=members.find(member=>member.id===row.organizerId)?.name;
      const status=row.cancelledAt?'Отменено':row.joined?'Вы участвуете':started?'Регистрация закрыта':full?'Мест нет':'Открыта запись';
      return `<article class="paper-panel live-event" data-event-id="${h(row.id)}" aria-label="${h(row.title)}"${row.id===selected?' data-selected':''}>
      <div class="live-event-art">${row.coverFileId?`<img src="/api/v1/files/${encodeURIComponent(row.coverFileId)}" alt="">`:'<img src="/assets/together.svg" alt="">'}
      <time datetime="${h(row.startsAt)}">${h(eventDate(row.startsAt,row.timezone))}</time></div>
      <h2>${h(row.title)}</h2><p class="live-event-venue">${h(row.venue)}</p>
      ${own||organiser?`<p>${own?'Вы организатор':'Организатор · '+h(organiser)}</p>`:''}
      <p>${h(row.type)} · ${eventLabels[row.visibility]}</p>
      <p>${row.attendees} ${participantForms[participantRules.select(row.attendees)]}${row.capacity===null?'':' · вместимость '+row.capacity}</p>
      <span class="live-badge${row.joined?' current':''}">${status}</span>
      <details class="live-disclosure"${descriptions.has(row.id)?' open':''}><summary>Описание</summary><div><p>${h(row.description)}</p></div></details>
      <div class="live-actions">${!row.cancelledAt&&(row.joined||!started&&!full)?action('event-join',row.joined?'Отменить участие':'Записаться',row.id,{primary:!row.joined}):''}
      ${menu(action('event-people','Участники',row.id)+(own&&!row.cancelledAt?
        action('event-edit','Изменить событие',row.id,{icon:'edit'})+action('event-cancel','Отменить событие',row.id,{danger:true}):''),'Действия с мероприятием')}</div></article>`;
    }).join('')||(type?'<p role="status">Мероприятий выбранного типа нет</p>':'<p>Доступных мероприятий пока нет</p>'))+'</div>'+
    `<p role="status" aria-live="polite">Показано мероприятий: ${rows.length}</p>`+
    (eventNextCursor?action('event-more','Показать ещё 10'):''));
  if(more) {
    const firstNew=rows.find(row=>!previousIds.has(row.id));
    const title=firstNew&&document.querySelector(`[data-event-id="${firstNew.id}"] h2`);
    if(title) {title.tabIndex=-1;title.focus({preventScroll:true});}
  }
  return true;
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
    field('Тип мероприятия','type',row?.type??'Встреча','text','required maxlength="40" list="known-event-types"')+
    `<datalist id="known-event-types">${eventTypes.map(value=>`<option value="${h(value)}"></option>`).join('')}</datalist>`+
    select('Кто увидит','visibility',allowed.map(id=>[id,eventLabels[id]]),row?.visibility??'platform')+
    field('Мест · пусто без лимита','capacity',row?.capacity??'','number','min="1" max="1000"')+
    field('Обложка','cover','','file','accept="image/jpeg,image/png,image/webp"')+
    (row?version(row.version)+(row.coverFileId?'<label><input type="checkbox" name="removeCover"> Убрать обложку</label>':''):''),
    'event',row?.id);
}

const noticeLabels={'task.assigned':'Назначение задач','task.reminder':'Сроки задач и дежурств','shopping.changed':'Покупки',
  'expense.changed':'Расходы','invitation.received':'Приглашения','message.received':'Сообщения','event.changed':'Мероприятия','event.reminder':'Начало мероприятий'};
async function showNotices({more=false}={}) {
  const requestId=noticeRequest=Symbol();
  const params=new URLSearchParams();
  if(unreadOnly) params.set('unread','true');
  if(more&&cursor) params.set('cursor',cursor);
  const value=await api('/me/notifications?'+params).catch(error=>{
    if (noticeRequest===requestId) throw error;
  });
  if(noticeRequest!==requestId) return;
  shell.setCount('notices',value.unread);
  if(!more) throughCursor=value.throughCursor;
  cursor=value.nextCursor;
  rows=more?[...rows,...value.items]:value.items;
  const paths=new Set(['/app/shopping','/app/expenses','/app/chats','/app/events','/app/tasks','/app/block']);
  const marks={task:'✓',invitation:'✉',shopping:'▤',expense:'₽',message:'▱',event:'◫'};
  let day;
  render(heading('Уведомления',action('notice-read-all','Прочитать все','',{primary:true,attrs:value.unread?'':'disabled'}),
    `Непрочитанных · ${value.unread}`)+
    '<div class="live-toolbar">'+action('notice-all','Все','',{attrs:`aria-pressed="${!unreadOnly}"`})+
    action('notice-unread','Непрочитанные','',{attrs:`aria-pressed="${unreadOnly}"`})+
    menu(action('notice-settings','Настройки уведомлений'),'Действия с уведомлениями')+'</div>'+
    (rows.map(row=>{
      const date=dayGroup(row.createdAt);
      const dateHeading=day===date?'':`<h2 class="live-date-label">${h(date)}</h2>`;
      day=date;
      const route=paths.has(row.path)?row.path+'?select='+encodeURIComponent(row.resourceId):null;
      return dateHeading+`<article class="live-row live-notice${row.readAt?'':' fresh'}">
        <span class="live-avatar" aria-hidden="true">${marks[row.kind.split('.')[0]]??'◦'}</span>
        <div class="live-row-body"><h3>${route?`<a href="${h(route)}">${h(row.label)}</a>`:h(row.label)}</h3>
        <p><time datetime="${h(row.createdAt)}">${h(shortTime(row.createdAt))}</time> · ${row.readAt?'Прочитано':'Новое'}</p></div>
        ${menu(action('notice-read',row.readAt?'Отметить непрочитанным':'Отметить прочитанным',row.id),'Действия с уведомлением')}</article>`;
    }).join('')||
    '<p>Уведомлений пока нет</p>')+(cursor?action('notice-more','Показать ещё'):''));
}
function clearNoticeAccess() {
  noticeRequest=null;
  rows=[];
  cursor=null;
  throughCursor='0';
  shell.setCount('notices',0);
}
async function preferences() {
  const values=await api('/me/notification-preferences');
  popup('Получать уведомления',Object.entries(noticeLabels).map(([id,label])=>
    `<label><input type="checkbox" name="${id}"${values[id]?' checked':''}> ${h(label)}</label>`).join(''),'preferences');
}

const show={shopping:showShopping,expenses:showExpenses,chats:showChats,events:showEvents,notifications:showNotices};
async function reload(options) { await show[page](options); }
function refreshBlocked() {
  const active=document.activeElement;
  return $('#preview-dialog').open||document.querySelector('[data-busy],.live-menu[open],[data-menu-press]')||
    (active?.matches(page==='chats'?'input,textarea,select':'input,textarea,select,summary,button,a')&&active.id!=='live-message');
}
const riskConfirm=text=>window.confirm(text);

async function clicked(event) {
  const control=event.target.closest('[data-social-action],[data-action="close-dialog"]');
  if(!control||control.disabled) return;
  const id=control.dataset.id;
  const code=control.dataset.socialAction;
  if(code==='event-filter-toggle') {showEventFilter(!eventFiltersOpen);return;}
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
      case 'expense-detail':
        rememberSelection(currentSelection===id?null:id);
        await showExpenses();
        main().querySelector(`[data-social-action="expense-detail"][data-id="${CSS.escape(id)}"]`)?.focus({preventScroll:true});
        return;
      case 'expense-history': return await showExpenseHistory(id);
      case 'expense-void':
        return popup('Отменить расход',
          '<p>Расход останется в истории. Долги по нему будут сняты, а заявки на погашение, ожидающие подтверждения, будут отклонены.</p>'+
          '<p>Если погашение уже подтверждено, сначала потребуется отменить это погашение.</p>'+
          version(detail.version)+field('Причина','reason','','text','required maxlength="300"'),'expense-void',id,'Отменить расход');
      case 'settle': return popup('Сообщить о погашении',moneyField(field,'Сумма, ₽','amountMinor','',{required:true}),'settle',id,'Отправить');
      case 'settle-reject': return reasonPopup('Отклонить погашение','settle-reject',id);
      case 'settle-confirm':
        if(!riskConfirm('Подтвердить получение суммы?')) return;
        await save('/settlements/'+id+'/confirm'); break;
      case 'reversal-new': return reasonPopup('Запросить отмену погашения','reversal-new',id);
      case 'reversal-confirm':
      case 'reversal-reject':
        if(!riskConfirm('Подтвердить решение по отмене расчёта?')) return;
        await save('/settlement-reversals/'+id+'/'+code.slice('reversal-'.length)); break;
      case 'chat-select': if(id!==currentSelection) await switchChat(id);return;
      case 'chat-back': return await switchChat(null,{record:false,returnTo:currentSelection});
      case 'chat-find': $('.thread-search').hidden=false;$('.thread-search input').focus();return;
      case 'chat-new': return popup('Личный диалог',field('Username собеседника','username','','text','required maxlength="25"'),'chat-new','','Открыть');
      case 'chat-reset':
        queryText='';
        $('.thread-search').hidden=true;
        await reload();
        $('.thread-conversation .thread-head summary')?.focus({preventScroll:true});
        return;
      case 'chat-more': return await showChats({more:true});
      case 'message-copy': await navigator.clipboard.writeText(item.body);view.toast('Сообщение скопировано');return;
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
      case 'event-more': return await showEvents({more:true});
      case 'event-filter-reset':
        if(await showEvents({type:'',reset:true})) {
          const field=$('#event-filter-panel [name=type]');
          field.value='';
          field.focus({preventScroll:true});
        }
        return;
      case 'event-all':
      case 'event-mine':
        if(await showEvents({list:code==='event-mine',reset:true})) $(`[data-social-action="${code}"]`)?.focus({preventScroll:true});
        return;
      case 'event-cancel': return reasonPopup('Отменить мероприятие','event-cancel',id);
      case 'event-join': await save('/events/'+id+'/participation',undefined,row.joined?'DELETE':'POST');break;
      case 'event-people': {
        const revision=accessRevision;
        const people=await api('/events/'+id+'/participants');
        if(revision!==accessRevision) return;
        return popup('Участники',people.map(user=>`<p>${h(user.name)} · @${h(user.username)}</p>`).join('')||'<p>Пока никто не записался</p>');
      }
      case 'notice-all': unreadOnly=false;break;
      case 'notice-unread': unreadOnly=true;break;
      case 'notice-read': await save('/me/notifications/'+id,{read:!row.readAt},'PATCH');document.dispatchEvent(new Event('dormly:unread'));break;
      case 'notice-read-all': await save('/me/notifications/read-all',{throughCursor});document.dispatchEvent(new Event('dormly:unread'));break;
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
  form.querySelectorAll('.form-error,.field-error').forEach(node=>node.textContent='');
  form.querySelectorAll('[aria-invalid]').forEach(node=>node.removeAttribute('aria-invalid'));
  const values=new FormData(form);
  const id=form.dataset.id;
  const v=()=>Number(get(form,'version'));
  try {
    switch(name) {
      case 'list': {
        const payload={title:get(form,'title')};
        if(!id&&get(form,'roomId')) payload.roomId=get(form,'roomId');
        const row=await save(id?'/shopping-lists/'+id:blockPath()+'/shopping-lists',
          id?{...payload,version:v()}:payload,id?'PATCH':'POST',id?undefined:stableKey(form,payload));
        rememberSelection(row.id);
        break;
      }
      case 'item': {
        const payload={title:get(form,'title'),quantity:get(form,'quantity').replace(',','.'),unit:get(form,'unit'),
          assigneeId:get(form,'assigneeId')||null,estimatedMinor:readMoney(form,'estimatedMinor')||null};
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
          ...(get(form,'split')==='manual'?{shares:participantIds.map(userId=>({userId,amountMinor:readMoney(form,'share-'+userId,expenseShare)}))}:{})};
        const amount=readMoney(form,'amountMinor',positiveExpense);
        if(name==='transfer') payload.actualAmountMinor=amount;
        else {payload.amountMinor=amount;payload.title=get(form,'title');}
        if(name==='expense'&&get(form,'roomId')) payload.roomId=get(form,'roomId');
        const key=stableKey(form,payload);
        const path=name==='transfer'?'/shopping-items/'+id+'/expense':name==='expense-edit'?'/expenses/'+id+'/revisions':blockPath()+'/expenses';
        const row=await save(path,name==='expense-edit'?{...payload,version:v(),reason:get(form,'reason')}:{...payload,operationId:key},'POST',key);
        if(name!=='transfer') rememberSelection(row.id);
        break;
      }
      case 'expense-void':
        await save('/expenses/'+id+'/void',{version:v(),reason:get(form,'reason')});break;
      case 'settle': {
        const [expenseId,creditorId]=id.split(':');
        const payload={debtorId:actor.id,creditorId,amountMinor:readMoney(form,'amountMinor',positiveExpense)};
        const key=stableKey(form,payload);
        await save('/expenses/'+expenseId+'/settlements',{...payload,operationId:key},'POST',key);
        if(currentRow(expenseId)) rememberSelection(expenseId);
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
      case 'event-filter':
        if(await showEvents({type:get(form,'type').trim(),reset:true})) $('#event-filter-panel [name=type]')?.focus({preventScroll:true});
        return;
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
  ({view,actor,block,members,main,shell}=context);
  if(page==='chats') {
    document.body.classList.add('cabinet-chat');
    const viewport=window.visualViewport;
    if(viewport) {
      const fit=()=>{
        if(viewport.scale===1) document.body.style.setProperty('--chat-viewport-height',viewport.height+'px');
        else document.body.style.removeProperty('--chat-viewport-height');
      };
      viewport.addEventListener('resize',fit);
      fit();
    }
  }
  document.addEventListener('click',clicked);
  if(page==='events') document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&eventFiltersOpen&&event.target.closest('.event-controls,#event-filter-panel')) {
      showEventFilter(false);
      $('[data-social-action=event-filter-toggle]').focus({preventScroll:true});
    }
  });
  document.addEventListener('submit',submitted);
  document.addEventListener('invalid',showMoneyFormatError,true);
  document.addEventListener('change',event=>{
    const {name,form}=event.target;
    if(!form||!['split','participant'].includes(name)) return;
    const manual=form.elements.split?.value==='manual';
    for(const row of form.querySelectorAll('[data-manual]')) {
      const enabled=manual&&row.parentElement.querySelector('input[name=participant]').checked;
      row.hidden=!enabled;
      row.querySelector('input').disabled=!enabled;
    }
  });
  document.addEventListener('input',event=>{
    if(event.target.matches('input[data-money][aria-invalid]')) {
      event.target.removeAttribute('aria-invalid');
      event.target.form.querySelector('#error-'+CSS.escape(event.target.name)).textContent='';
    }
    if(event.target.id==='live-message') {
      if(draft!==event.target.value) draftId=null;
      draft=event.target.value;
    }
  });
  if(page==='chats') window.addEventListener('popstate',()=>{
    const selected=new URLSearchParams(location.search).get('select');
    if(selected!==currentSelection) void switchChat(selected,{record:false,returnTo:selected?null:currentSelection}).catch(error);
  });
  const prefix={shopping:'shopping.',expenses:'expense.',chats:'message.',events:'event.',notifications:'notification.'}[page];
  const roomSensitive=page!=='events';
  let membershipCheck=false,accessLost=false;
  function clearScopedPage() {
    accessRevision++;
    if(page==='chats') clearChatAccess();
    if(page==='events') eventRequest=null;
    if(page==='shopping') {shoppingRequest=null;items=[];rows=[];}
    if(page==='expenses') {expenseRequest=null;detail=null;rows=[];}
    if(page==='notifications') clearNoticeAccess();
    if($('#preview-dialog').open) view.closeDialog();
    main().textContent='Обновление доступа…';
  }
  function scheduleRefresh(refreshContext=false,revoked=false) {
    membershipCheck||=refreshContext;
    accessLost||=revoked;
    if(revoked) clearScopedPage();
    clearTimeout(refreshTimer);
    refreshTimer=setTimeout(async()=>{
      try {
        if(membershipCheck) {
          membershipCheck=false;
          const former=block;
          await refreshBlock();
          const locationRevoked=former?.affiliationStatus==='verified'&&(block?.affiliationStatus!=='verified'||
            former.dormitoryId!==block?.dormitoryId||former.floorId!==block?.floorId);
          if (former&&(former.membershipId!==block?.membershipId||locationRevoked||
            roomSensitive&&changedScope(former,block))) {
            accessLost=true;
            clearScopedPage();
          }
        }
        const force=accessLost;
        if(accessLost) accessLost=false;
        else if(refreshBlocked()) return;
        if(!sessionError) await reload({background:!force});
      } catch(cause) {
        if(cause.status===401) {sessionError=true;return location.assign('/login');}
        if(cause.status===404&&(page==='shopping'||page==='expenses')) {
          const former=block;
          await refreshBlock();
          if(changedScope(former,block)) return scheduleRefresh(false,true);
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
      else if(event.type==='room.access'&&roomSensitive) scheduleRefresh(true,true);
      else if(event.type==='rooms.changed'&&['shopping','expenses'].includes(page)) scheduleRefresh(true);
      else if(event.type.startsWith(prefix)) {
        if(page==='chats') previews.delete(event.resourceId);
        scheduleRefresh();
      }
    });
  }).catch(()=>{});
  const poll=setInterval(()=>scheduleRefresh(true),8000);
  window.addEventListener('focus',()=>scheduleRefresh(true));
  window.addEventListener('pageshow',event=>{if(event.persisted) scheduleRefresh(true);});
  window.addEventListener('pagehide',event=>{if(!event.persisted){clearInterval(poll);clearTimeout(refreshTimer);socket?.disconnect();}});
}
