import {api,request} from './api.js';
import {connectRealtime} from './realtime.js';
import {action as button, avatar, decimalMoney, heading, menu, minorUnits, moneyInput} from './ui.js';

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
  main().innerHTML=`<p id="social-status" class="form-error" role="alert"></p>${html}`;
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
function rememberSelection(id, record=false) {
  currentSelection=id;
  const url=new URL(location.href);
  if(id) url.searchParams.set('select',id); else url.searchParams.delete('select');
  if (record) history.pushState(history.state,'',url);
  else history.replaceState(history.state,'',url);
}
function currentRow(id) {return rows.find(row=>row.id===id);}
function blankBlock() {
  render(heading(page==='shopping'?'Покупки':'Расходы')+panel('Ваш блок','<p>Создайте блок или вступите в существующий, чтобы открыть общий раздел</p>'+link('/app/block','Мой блок')));
}
async function refreshBlock() {
  block=await api('/me/block');
  members=block?await api(blockPath()+'/members'):[];
}

async function showShopping() {
  if(!block) return blankBlock();
  rows=await api(blockPath()+'/shopping-lists');
  const missing=currentSelection&&!currentRow(currentSelection);
  if(!currentRow(currentSelection)) currentSelection=rows[0]?.id;
  const current=currentRow(currentSelection);
  items=current?await api('/shopping-lists/'+current.id+'/items'):[];
  const linked=new Map((await api(blockPath()+'/expenses')).filter(row=>row.sourceShoppingItemId).map(row=>[row.sourceShoppingItemId,row.id]));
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
    !current?action('list-new','Новый список','',{primary:true}):'', 'Блок '+h(block.label))+
    (missing?unavailable:'')+(current?`<div class="live-toolbar" aria-label="Списки покупок">${tabs}${menu(controls,'Управление списками')}</div>`+
      panel('Нужно купить',items.filter(row=>!row.boughtAt).map(itemRow).join('')||'<p>В этом списке нет ожидающих покупок</p>')+
      panel('Куплено',items.filter(row=>row.boughtAt).map(itemRow).join('')||'<p>Покупок пока нет</p>'):
      panel('Списки покупок','<p>Создайте список, чтобы добавлять товары</p>')));
}
function listDialog(row) {
  popup(row?'Название списка':'Новый список',field('Название','title',row?.title??'','text','required maxlength="80"')+(row?version(row.version):''),'list',row?.id);
}
function itemDialog(row) {
  popup(row?'Изменить товар':'Добавить товар',field('Название товара','title',row?.title??'','text','required maxlength="80"')+
    field('Количество','quantity',row?.quantity??'1','text','required inputmode="decimal" pattern="[0-9]{1,9}([.,][0-9]{1,3})?"')+
    field('Единица','unit',row?.unit??'шт','text','required maxlength="24"')+
    field('Оценочная стоимость, ₽','estimatedMinor',decimalMoney(row?.estimatedMinor),'text',moneyInput)+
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
  detail=null;
  if(currentSelection) {
    try { detail=await api('/expenses/'+encodeURIComponent(currentSelection)); }
    catch (error) { if (![400,403,404].includes(error.status)) throw error; }
  }
  const debtRows=rows=>rows.map(row=>`<div class="live-row"><div class="live-row-body"><p>${h(memberName(row.debtorId))} → ${h(memberName(row.creditorId))} · ${rub(row.amountMinor)}</p>
    <p>${h(currentRow(row.expenseId)?.title??'Расход блока')}</p></div>${row.debtorId===actor.id?
      action('settle','Сообщить о погашении',row.expenseId+':'+row.creditorId):''}</div>`).join('');
  const owed=balances.debts.filter(row=>row.debtorId===actor.id), due=balances.debts.filter(row=>row.creditorId===actor.id);
  const total=(title,rows)=>panel(title,`<strong class="live-total">${rub(rows.reduce((sum,row)=>sum+BigInt(row.amountMinor),0n))}</strong>`+
    (rows.length?debtRows(rows):'<p>Открытых расчётов нет</p>'));
  const positions=balances.balances.map(row=>`<p>${h(memberName(row.userId))} · ${rub(row.amountMinor)}</p>`).join('');
  render(heading('Расходы',action('expense-new','Добавить расход','',{primary:true}),'Блок '+h(block.label))+
    '<div class="live-grid live-balance">'+total('Вы должны',owed)+total('Вам должны',due)+'</div>'+
    (detail?`<div id="expense-selected" tabindex="-1">${expenseDetail(detail)}</div>`:currentSelection?unavailable:'')+
    panel('История расходов',rows.map(row=>`<article class="live-row"><div class="live-row-body"><h3>${h(row.title)}</h3>
      <p>${h(row.date)} · Оплатил(а) ${h(memberName(row.payerId))}${row.status==='voided'?' · Сторнирован':''}</p>
      ${action('expense-detail','Подробности',row.id)}</div><strong>${rub(row.amountMinor)}</strong></article>`).join('')||'<p>Расходов пока нет</p>')+
    panel('Расчёты блока',`<details class="live-filters"><summary>Другие обязательства и балансы</summary>${debtRows(balances.debts.filter(row=>row.debtorId!==actor.id&&row.creditorId!==actor.id))||'<p>Других непогашенных долгов нет</p>'}
    ${positions?'<h3>Балансы</h3>'+positions:''}</details>`));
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
    menu(action('expense-history','История ревизий',row.id)+(canRevise?action('expense-edit','Исправить расход',row.id,{icon:'edit'})+
      action('expense-void','Сторнировать расход',row.id,{danger:true}):''),'Действия с расходом'));
}
function expenseDialog(row,shoppingId) {
  const known=row?.shares??[];
  const parties=memberOptions().map(([id,name])=>`<div><label><input name="participant" type="checkbox" value="${h(id)}"
      ${row?known.some(share=>share.userId===id)?'checked':'':id===actor.id?'checked':''}> ${h(name)}</label>
      <div data-manual${row?'':' hidden'}>${field('Ручная доля, ₽ · '+name,'share-'+id,decimalMoney(known.find(share=>share.userId===id)?.amountMinor),'text',
        moneyInput+(row?'':' disabled'))}</div></div>`).join('');
  popup(shoppingId?'Перенести покупку в расходы':row?'Исправить расход':'Добавить расход',
    (shoppingId?'':field('Название расхода','title',row?.title??'','text','required maxlength="80"'))+
    field('Фактическая сумма, ₽','amountMinor',decimalMoney(row?.amountMinor),'text','required '+moneyInput)+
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
const chatTitle=row=>chatNames[row.kind]??('@'+row.peerUsername);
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
  const searchOpen=$('.thread-search')?.open;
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
  const nav=`<section class="paper-panel thread-inbox"><div class="thread-head"><h2>Диалоги</h2>
    ${menu(action('blocked','Блокировки'),'Настройки диалогов')}</div>
    ${action('chat-new','Начать диалог','',{primary:true})}<div class="thread-dialogs">${tabs||'<p>Диалогов пока нет</p>'}</div></section>`;
  const conversation=selected?`<section class="paper-panel thread-conversation">
    <header class="thread-head">${action('chat-back','‹ Диалоги','',{attrs:'aria-label="Вернуться к диалогам"'})}
    <h2 tabindex="-1">${h(peers.get(selected.peerUsername)?.name??chatTitle(selected))}</h2>${menu(
      action('chat-find','Поиск по чату')+(selected.kind==='direct'?action('block-user','Заблокировать личные сообщения',selected.peerId):''),'Действия чата')}</header>
    <details class="thread-search"${searchOpen||query?' open':''}><summary class="sr-only">Поиск по чату</summary>
    ${form('chat-search',field('Поиск по чату','query',query,'search','minlength="2" maxlength="80"'),'Найти')}
    ${action('chat-reset',query?'Показать переписку':'Закрыть поиск')}</details>
    <div class="thread-history" tabindex="0" aria-label="История сообщений">
    ${cursor?action('chat-more','Загрузить более ранние'):''}${chatHistory()||'<p>Сообщений пока нет</p>'}</div>
    ${form('message',`<label class="sr-only" for="live-message">Сообщение</label><textarea id="live-message" name="body" rows="1" placeholder="Напишите сообщение" required maxlength="4000">${h(draft)}</textarea>`,'Отправить')}</section>`
    :'<section class="paper-panel thread-placeholder"><p>Выберите диалог или начните личную переписку</p></section>';
  render(heading('Чаты')+(missing?unavailable:'')+`<div class="live-chat${selected?' thread-open':''}">${nav}${conversation}</div>`);
  for(const row of rows) {
    const choice=$(`.thread-choice[data-id="${CSS.escape(row.id)}"]`);
    choice.setAttribute('aria-label', [peers.get(row.peerUsername)?.name,chatTitle(row)+(row.unread?' · '+row.unread+' непрочитанных':'')].filter(Boolean).join(' · '));
  }
  observeChatCards();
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

const eventLabels={platform:'Все аккаунты Dormly',block:'Блок',floor:'Этаж',dormitory:'Общежитие'};
async function showEvents() {
  rows=await api((myEvents?'/me/events':'/events')+(eventType?'?type='+encodeURIComponent(eventType):''));
  let missing=false;
  if(currentSelection&&!currentRow(currentSelection)&&!myEvents&&!eventType) {
    try {rows.unshift(await api('/events/'+encodeURIComponent(currentSelection)));}
    catch(error) {if (![400,403,404].includes(error.status)) throw error;missing=true;}
  }
  if(currentSelection) rows.sort((a,b)=>Number(b.id===currentSelection)-Number(a.id===currentSelection));
  render(heading('Мероприятия',action('event-new','Создать мероприятие','',{primary:true}))+
    '<div class="live-toolbar">'+action('event-all','Все мероприятия','',{attrs:`aria-pressed="${!myEvents}"`})+
    action('event-mine','Мои мероприятия','',{attrs:`aria-pressed="${myEvents}"`})+
    `<details class="live-filters"${eventType?' open':''}><summary>Фильтры</summary>
    ${form('event-filter',field('Тип инициативы','type',eventType),'Найти')}</details></div>`+
    (missing?unavailable:'')+'<div class="social-events">'+(rows.map(row=>{
      const full=row.capacity!==null&&row.attendees>=row.capacity;
      const started=Date.parse(row.startsAt)<=Date.now();
      const own=row.organizerId===actor.id;
      const organiser=members.find(member=>member.id===row.organizerId)?.name;
      const status=row.cancelledAt?'Отменено':row.joined?'Вы участвуете':started?'Регистрация закрыта':full?'Мест нет':'Открыта запись';
      return `<article class="paper-panel live-event" aria-label="${h(row.title)}"${row.id===currentSelection?' data-selected':''}>
      <div class="live-event-art">${row.coverFileId?`<img src="/api/v1/files/${encodeURIComponent(row.coverFileId)}" alt="">`:'<img src="/assets/together.svg" alt="">'}
      <time datetime="${h(row.startsAt)}">${h(timeText(row.startsAt,row.timezone))}</time></div>
      <h2>${h(row.title)}</h2><p>${h(row.venue)} · ${h(row.timezone)}</p>
      <p>${h(row.type)} · ${eventLabels[row.visibility]} · ${row.attendees}${row.capacity===null?'':' из '+row.capacity} · Участники</p>
      ${own||organiser?`<p>${own?'Вы организатор':'Организатор · '+h(organiser)}</p>`:''}
      <span class="live-badge${row.joined?' current':''}">${status}</span>
      <details class="live-filters"><summary>Описание</summary><p>${h(row.description)}</p></details>
      <div class="live-actions">${!row.cancelledAt&&(row.joined||!started&&!full)?action('event-join',row.joined?'Отменить участие':'Записаться',row.id,{primary:!row.joined}):''}
      ${menu(action('event-people','Участники',row.id)+(own&&!row.cancelledAt?
        action('event-edit','Изменить событие',row.id,{icon:'edit'})+action('event-cancel','Отменить событие',row.id,{danger:true}):''),'Действия с мероприятием')}</div></article>`;
    }).join('')||'<p>Доступных мероприятий пока нет</p>')+'</div>');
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
  const params=new URLSearchParams();
  if(unreadOnly) params.set('unread','true');
  if(more&&cursor) params.set('cursor',cursor);
  const value=await api('/me/notifications?'+params);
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
      case 'expense-detail': rememberSelection(id);await showExpenses();$('#expense-selected')?.focus();return;
      case 'expense-history': return await showExpenseHistory(id);
      case 'expense-void': return reasonPopup('Сторнировать расход','expense-void',id);
      case 'settle': return popup('Сообщить о погашении',field('Сумма, ₽','amountMinor','','text','required '+moneyInput),'settle',id,'Отправить');
      case 'settle-reject': return reasonPopup('Отклонить расчёт','settle-reject',id);
      case 'settle-confirm':
        if(!riskConfirm('Подтвердить получение суммы?')) return;
        await save('/settlements/'+id+'/confirm'); break;
      case 'reversal-new': return reasonPopup('Запросить отмену расчёта','reversal-new',id);
      case 'reversal-confirm':
      case 'reversal-reject':
        if(!riskConfirm('Подтвердить решение по отмене расчёта?')) return;
        await save('/settlement-reversals/'+id+'/'+code.slice('reversal-'.length)); break;
      case 'chat-select': if(id!==currentSelection) await switchChat(id);return;
      case 'chat-back': return await switchChat(null,{record:false,returnTo:currentSelection});
      case 'chat-find': $('.thread-search').open=true;$('.thread-search input').focus();return;
      case 'chat-new': return popup('Личный диалог',field('Username собеседника','username','','text','required maxlength="25"'),'chat-new','','Открыть');
      case 'chat-reset': queryText='';$('.thread-search').open=false;break;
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
      case 'event-all': myEvents=false;break;
      case 'event-mine': myEvents=true;break;
      case 'event-cancel': return reasonPopup('Отменить мероприятие','event-cancel',id);
      case 'event-join': await save('/events/'+id+'/participation',undefined,row.joined?'DELETE':'POST');break;
      case 'event-people': {
        const people=await api('/events/'+id+'/participants');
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
          assigneeId:get(form,'assigneeId')||null,estimatedMinor:minorUnits(get(form,'estimatedMinor'))||null};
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
          ...(get(form,'split')==='manual'?{shares:participantIds.map(userId=>({userId,amountMinor:minorUnits(get(form,'share-'+userId))}))}:{})};
        if(name==='transfer') payload.actualAmountMinor=minorUnits(get(form,'amountMinor'));
        else {payload.amountMinor=minorUnits(get(form,'amountMinor'));payload.title=get(form,'title');}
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
        const payload={debtorId:actor.id,creditorId,amountMinor:minorUnits(get(form,'amountMinor'))};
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
  if(page==='chats') document.body.classList.add('cabinet-chat');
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
  if(page==='chats') window.addEventListener('popstate',()=>{
    const selected=new URLSearchParams(location.search).get('select');
    if(selected!==currentSelection) void switchChat(selected,{record:false,returnTo:selected?null:currentSelection}).catch(error);
  });
  const prefix={shopping:'shopping.',expenses:'expense.',chats:'message.',events:'event.',notifications:'notification.'}[page];
  let membershipCheck=false,accessLost=false;
  function scheduleRefresh(refreshContext=false,revoked=false) {
    membershipCheck||=refreshContext;
    accessLost||=revoked;
    if(revoked) {
      if(page==='chats') clearChatAccess();
      if($('#preview-dialog').open) view.closeDialog();
      main().textContent='Обновление доступа…';
    }
    clearTimeout(refreshTimer);
    refreshTimer=setTimeout(async()=>{
      try {
        if(membershipCheck) {
          membershipCheck=false;
          const former=block?.membershipId;
          await refreshBlock();
          if (former&&former!==block?.membershipId) {
            accessLost=true;
            if (page==='chats') clearChatAccess();
          }
        }
        const active=document.activeElement;
        if(accessLost) {
          if($('#preview-dialog').open) view.closeDialog();
          main().textContent='Обновление доступа…';
          accessLost=false;
        } else if($('#preview-dialog').open||document.querySelector('[data-busy],.live-menu[open],[data-menu-press]')||
          (active?.matches(page==='chats'?'input,textarea,select':'input,textarea,select,summary,button,a')&&active.id!=='live-message')) return;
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
