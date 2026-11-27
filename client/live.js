import { api, request } from './api.js';
import { connectRealtime } from './realtime.js';

const $=selector=>document.querySelector(selector);
const main=()=>$('#prototype-main');
const path=location.pathname;
const categories={cleaning:'Уборка',kitchen:'Кухня',shopping:'Покупки',general:'Общие дела'};
let view;
let actor,block,members=[],tasks=[],series=[],socket,refreshTimer;
let taskFilter={status:'',category:'',assigneeId:'',from:'',to:'',sort:'due'};
let month;
const input=(form,name)=>new FormData(form).get(name)?.toString()??'';
const optional=(form,name)=>input(form,name)||null;
const label=user=>user.name+' · @'+user.username;
const write=(url,body,method='POST',key)=>api(url,{method,body,key});
const action=(code,text,id='')=>`<button class="button secondary" type="button" data-live-action="${code}" data-id="${view.h(id)}">${text}</button>`;
const submit=text=>`<button class="button primary" type="submit">${text}</button>`;
const errorBox='<p class="form-error" role="alert"></p>';
const form=(id,content,text)=>`<form class="proto-form" data-live-form="${id}">${content}${errorBox}${submit(text)}</form>`;
const panel=(title,content)=>`<section class="paper-panel"><h2>${title}</h2>${content}</section>`;
const setPage=(html,intro=false)=>{main().innerHTML=(intro?view.intro():'')+html;};
const tokenFromLink=()=>new URLSearchParams(location.hash.slice(1)).get('token')??'';
const options=(rows,display)=>rows.map(item=>[item.id,display(item)]);
const userOptions=()=>options(members,label);
const categoryOptions=()=>Object.entries(categories);
const passwordField=(name,label,auto,min=false)=>view.field(label,name,'','password',`required autocomplete="${auto}" maxlength="256"${min?' minlength="15"':''}`);
const dateKey=(date=new Date(),timezone=block?.timezone??'UTC')=>{
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);
  const value=key=>parts.find(part=>part.type===key)?.value;
  return `${value('year')}-${value('month')}-${value('day')}`;
};
const localTime=value=>window.temporal.Temporal.Instant.from(value).toZonedDateTimeISO(block.timezone)
  .toPlainDateTime().toString({smallestUnit:'minute'});
const dueInstant=value=>window.temporal.Temporal.PlainDateTime.from(value).toZonedDateTime(block.timezone,{disambiguation:'compatible'})
  .toInstant().toString();
const dueText=value=>value?new Intl.DateTimeFormat('ru',{timeZone:block.timezone,dateStyle:'short',timeStyle:'short'}).format(new Date(value)):'Без срока';
const errorText=error=>error?.message??'Не удалось выполнить действие';
function setError(container,error) {
  const item=container.querySelector('.form-error')??$('#live-error');
  if (item) item.textContent=errorText(error);
  else view.toast(errorText(error));
  for (const [name,text] of Object.entries(error.fields??{})) {
    const field=container.querySelector('#error-'+CSS.escape(name));
    if (field) {
      field.textContent=text;
      const control=container.elements?.namedItem(name);
      control?.setAttribute('aria-invalid','true');
      control?.setAttribute('aria-describedby',field.id);
    }
  }
}
function navigate(target) { location.assign(target); }

function profileChip() {
  const header=$('.profile-chip');
  header.href=actor?.emailVerified?'/app/profile':'/login';
  header.innerHTML=`<span>${actor?view.h(actor.name):'Войти'}</span>`;
  $('.block-label').textContent=block?'Блок '+block.label:'Dormly';
  const links=actor?.emailVerified?[
    ['/app','Мой блок'],['/app/tasks','Задачи'],['/app/tasks/calendar','Календарь'],['/app/people','Люди'],['/app/shopping','Покупки'],['/app/expenses','Расходы'],['/app/chats','Чаты'],
    ['/app/events','Мероприятия'],['/app/notifications','Уведомления'],['/app/profile','Профиль'],['/app/settings','Настройки']
  ]:[['/login','Вход'],['/register','Регистрация']];
  links.push(['/index.html','Демо']);
  $('#preview-navigation').innerHTML=links.map(([url,name])=>`<li><a href="${url}"${url===path?' aria-current="page"':''}>${name}</a></li>`).join('');
}

async function session() {
  try { return await api('/auth/session'); }
  catch(error) { if (error.status===401) return null; throw error; }
}
function showAuth() {
  const {field,authView}=view;
  if (path==='/login'||path==='/register') {
    setPage(authView(path==='/register'));
    return;
  }
  if (path==='/verify-email') {
    setPage(panel('Подтверждение почты',tokenFromLink()
      ?form('verify','<p>Подтвердите адрес, чтобы пользоваться Dormly</p>','Подтвердить почту')
      :'<p>Откройте письмо со ссылкой для подтверждения</p>'+(actor&&!actor.emailVerified?action('resend','Отправить письмо повторно')+action('logout','Выйти'):'<a href="/login">Войти</a>')+'<p id="live-error" role="alert"></p>'));
  } else if (path==='/forgot-password') {
    setPage(panel('Восстановление пароля',form('forgot',field('Email','email','','email','required autocomplete="email"'),'Запросить письмо')));
  } else {
    setPage(panel('Новый пароль',tokenFromLink()?form('reset',passwordField('newPassword','Новый пароль','new-password',true),'Сменить пароль'):'<p>Откройте ссылку из письма</p><a href="/forgot-password">Запросить письмо</a>'));
  }
}

async function directory() {
  const universities=await api('/universities');
  return {
    universities,
    dormitories:async id=>id?api('/universities/'+id+'/dormitories'):[],
    floors:async id=>id?api('/dormitories/'+id+'/floors'):[]
  };
}
const none='— Выбрать —';
async function showProfile() {
  const {h,field,select}=view;
  if (path==='/app/settings') {
    const profile=await api('/me');
    setPage(panel('Аккаунт',`<p>${h(profile.name)} · ${h(profile.email)}</p>`+action('logout','Выйти'))+
      panel('Пароль',form('password',passwordField('currentPassword','Текущий пароль','current-password')+
      passwordField('newPassword','Новый пароль','new-password',true),'Сменить пароль')));
    return;
  }
  const [profile,catalog]=await Promise.all([api('/me'),directory()]);
  const dormitories=await catalog.dormitories(profile.universityId);
  const flags={university:'Вуз',dormitory:'Общежитие',floor:'Этаж',room:'Комната',about:'О себе',interests:'Интересы'};
  const edit=field('Имя','name',profile.name,'text','required maxlength="80"')+field('Username','username',profile.username,'text','required minlength="3" maxlength="24"')+
    select('Вуз','universityId',[['',none],...options(catalog.universities,x=>x.name)],profile.universityId)+
    select('Общежитие','dormitoryId',[['',none],...options(dormitories,x=>x.name)],profile.dormitoryId)+
    field('Этаж','floor',profile.floor)+field('Комната','room',profile.room)+field('Интересы через запятую','interests',profile.interests.join(', '))+
    field('О себе','about',profile.about,'text','maxlength="500"')+
    field('Аватар','avatar','','file','accept="image/png,image/jpeg,image/webp"')+`<input type="hidden" name="version" value="${profile.version}">`;
  setPage(`<section class="profile-cover">${profile.avatarFileId?`<img src="/api/v1/files/${h(profile.avatarFileId)}" alt="" width="130" height="130">`:''}
      <div><h2>${h(profile.name)}</h2><p>@${h(profile.username)}</p></div></section>`+
    panel('Мой профиль',form('profile',edit,'Сохранить'))+panel('Видимость профиля',form('privacy',Object.entries(flags)
      .map(([key,text])=>`<label><input type="checkbox" name="${key}"${profile.visibility[key]?' checked':''}> ${text}</label>`).join(''),'Сохранить видимость')),true);
}

async function showPeople(query) {
  const {h,field}=view;
  const existing=$('[data-live-form=people]');
  if (!existing) {
    const catalog=await directory();
    setPage(panel('Поиск людей',form('people',field('Имя или username','query','','search','minlength="2"')+
      view.select('Вуз','universityId',[['','Все вузы'],...options(catalog.universities,x=>x.name)])+
      field('Интерес','interest'),'Найти'))+'<div class="people-grid" id="live-people"></div>',true);
  }
  if (!query) return;
  const result=await request('/users?'+query);
  $('#live-people').innerHTML=result.data.length?result.data.map(user=>panel(h(user.name),`<p>@${h(user.username)}</p>${user.university?`<p>${h(user.university)}</p>`:''}
      ${action('person','Открыть профиль',user.username)}${user.id!==actor.id?action('chat-person','Написать',user.id):''}${block?.role==='admin'&&user.id!==actor.id?action('invite-person','Пригласить в блок',user.id):''}`)).join('')+
      (result.meta.nextCursor?action('people-next','Следующая страница',result.meta.nextCursor):''):'<p>Никого не нашли</p>';
}

async function showBlock() {
  const {h,field,select}=view;
  const invitations=await api('/me/invitations');
  const invites=panel('Приглашения',invitations.length?invitations.map(entry=>`<p>${entry.direction==='incoming'?'Входящее':'Исходящее'} · Блок ${h(entry.label)} · @${h(entry.username)} ·
    ${({pending:'ожидает ответа',accepted:'принято',declined:'отклонено',revoked:'отозвано',expired:'истекло'})[entry.status]}
    ${entry.status==='pending'?(entry.direction==='incoming'?(!block?action('accept','Принять',entry.id):'')+action('decline','Отклонить',entry.id):action('revoke','Отозвать',entry.id)):''}</p>`).join(''):'<p>Приглашений пока нет</p>');
  if (!block) {
    const {universities}=await directory();
    const pick=select('Вуз','universityId',[['',none],...options(universities,x=>x.name)])+
      select('Общежитие','dormitoryId',[['',none]])+select('Этаж','floorId',[['',none]],'','required');
    setPage(panel('Новый блок',form('block',pick+field('Номер блока','label','','text','required maxlength="40"'),'Создать блок')+
      '<div id="live-directory"></div>')+panel('Заявка на вступление',form('join',field('Код блока','blockId','','text','required'),'Отправить заявку'))+invites+
      panel('Нет нужного места в справочнике',action('proposal','Предложить запись'))+'<p id="live-error" role="alert"></p>',true);
    return;
  }
  const requests=block.role==='admin'?await api('/blocks/'+block.id+'/join-requests'):[];
  const role=block.role==='admin'?'Администратор':'Участник';
  setPage(`<section class="profile-cover"><img src="/assets/dorm-world.svg" alt="" width="130" height="130"><div><h2>Блок ${h(block.label)}</h2>
    <p>${h(block.dormitory)} · Этаж ${h(block.floor)} · ${role}</p><p>Код блока для заявки <code>${h(block.id)}</code></p><a class="button primary" href="/app/tasks">Общие задачи</a>
    <a class="button secondary" href="/app/tasks/calendar">Календарь дежурств</a></div></section>`+
    panel('Соседи',members.map(member=>`<p>${h(label(member))} · ${member.role==='admin'?'администратор':'участник'} ${block.role==='admin'&&member.id!==actor.id?
      action('transfer','Передать роль',member.id)+action('remove','Исключить',member.id):''}</p>`).join(''))+
    (block.role==='admin'?panel('Заявки',requests.length?requests.map(item=>`<p>${h(label(item))} ${action('approve','Одобрить',item.id)}${action('reject','Отклонить',item.id)}</p>`).join(''):'<p>Новых заявок нет</p>'):'')+
    invites+panel('Участие',action('leave','Выйти из блока')+(block.role==='admin'?action('archive','Архивировать блок'):''))+'<p id="live-error" role="alert"></p>',true);
}

function taskCard(item) {
  const {h}=view;
  const owner=item.createdBy===actor.id||block.role==='admin';
  const canToggle=owner||!item.assigneeIds.length||item.assigneeIds.includes(actor.id);
  const names=item.assigneeIds.map(id=>members.find(x=>x.id===id)?.name??'Бывший участник').join(', ');
  return `<article class="paper-panel"><h3>${h(item.title)}</h3><p>${categories[item.category]} · ${h(dueText(item.dueAt))} · ${item.status==='done'?'Выполнена':'Активна'}</p>
    <p>${h(names||'Без исполнителя')}</p>${canToggle?action('task-status',item.status==='done'?'Возобновить':'Выполнить',item.id):''}
    ${!item.assigneeIds.length&&item.status==='active'?action('task-claim','Взять себе',item.id):''}
    ${owner?action('task-edit','Изменить',item.id)+action('task-delete','Удалить',item.id):''}
    ${action('task-history','История',item.id)}</article>`;
}

async function showTasks(cursor='') {
  const {h,select}=view;
  if (!block) return setPage(panel('Общие задачи','<p>Создайте блок или вступите в него, чтобы увидеть общие дела</p><a href="/app/block">Открыть «Мой блок»</a>'),true);
  const filters=new URLSearchParams();
  for (const key of ['status','category','assigneeId','sort']) if (taskFilter[key]) filters.set(key,taskFilter[key]);
  if (taskFilter.from) filters.set('dueFrom',dueInstant(taskFilter.from+'T00:00'));
  if (taskFilter.to) {
    const next=window.temporal.Temporal.PlainDate.from(taskFilter.to).add({days:1});
    filters.set('dueTo',dueInstant(next.toString()+'T00:00'));
  }
  if (cursor) filters.set('cursor',cursor);
  const calendar=path.endsWith('/calendar');
  let result;
  if (calendar) {
    month??=dateKey().slice(0,7);
    const current=new Date(month+'-01T12:00:00Z');
    const next=new Date(current);
    next.setUTCMonth(next.getUTCMonth()+1);
    const end=next.toISOString().slice(0,10);
    const [events,plans]=await Promise.all([
      api('/blocks/'+block.id+'/calendar?'+new URLSearchParams({from:month+'-01',to:end,...taskFilter.category&&{category:taskFilter.category}})),
      api('/blocks/'+block.id+'/task-series')
    ]);
    series=plans;
    result={data:events.tasks};
  } else {
    result=await request('/blocks/'+block.id+'/tasks?'+filters);
  }
  tasks=cursor?[...tasks,...result.data]:result.data;
  const settings=select('Категория','category',[['','Все категории'],...categoryOptions()],taskFilter.category)+
    (calendar?'':select('Статус','status',[['','Все'],['active','Активные'],['done','Выполненные']],taskFilter.status)+
    select('Исполнитель','assigneeId',[['','Все'],...userOptions()],taskFilter.assigneeId)+
    view.field('С даты','from',taskFilter.from,'date')+view.field('По дату','to',taskFilter.to,'date')+
    select('Сортировка','sort',[['due','По сроку'],['created','По дате создания']],taskFilter.sort));
  const calendarHeading=calendar?`<div class="calendar-heading"><button type="button" class="icon-button" data-live-action="month-prev" aria-label="Предыдущий месяц">‹</button>
    <h3>${h(new Intl.DateTimeFormat('ru',{year:'numeric',month:'long',timeZone:'UTC'}).format(new Date(month+'-01T12:00:00Z')))}</h3>
    <button type="button" class="icon-button" data-live-action="month-next" aria-label="Следующий месяц">›</button></div>`:'';
  const byDate=calendar?Object.groupBy(tasks,item=>dateKey(new Date(item.dueAt))):{};
  const grid=calendar?calendarGrid(byDate):'';
  const grouped=calendar?Object.entries(byDate).map(([date,items])=>`<section id="day-${h(date)}"><h3>${h(date)}</h3>${items.map(taskCard).join('')}</section>`).join(''):tasks.map(taskCard).join('');
  setPage(panel(calendar?'Календарь дежурств':'Общие задачи',`<p>Блок ${h(block.label)} · ${h(block.timezone)}</p>`+
    action('task-new',calendar?'Разовое дежурство':'Новая задача')+(calendar?action('series-new','Повторяющееся дежурство'):'')+
    action('import','Импортировать мои задачи из демо')+
    ` <a class="button secondary" href="${calendar?'/app/tasks':'/app/tasks/calendar'}">${calendar?'Список задач':'Календарь'}</a>`+
    form('task-filter',`<div class="task-filters">${settings}</div>`,'Применить')+calendarHeading+grid)+'<p id="live-error" role="alert"></p>'+
    (grouped?`<div class="proto-task-list">${grouped}</div>`:'<p>Дел по выбранным условиям пока нет</p>')+
    (result.meta?.nextCursor?action('task-more','Показать ещё',result.meta.nextCursor):'')+
    (calendar?panel('Серии дежурств',series.length?series.map(plan=>`<p>${h(plan.title)} · ${plan.active?'активна':'остановлена'}
      ${plan.active&&(plan.createdBy===actor.id||block.role==='admin')?action('series-edit','Изменить будущие',plan.id)+action('series-stop','Остановить серию',plan.id):''}</p>`).join(''):'<p>Повторений пока нет</p>'):''),true);
}

function calendarGrid(byDate) {
  const first=window.temporal.Temporal.PlainDate.from(month+'-01');
  const names=['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];
  const cells=Array.from({length:Math.ceil((first.dayOfWeek-1+first.daysInMonth)/7)*7},(_,i)=>{
    const date=first.add({days:i-(first.dayOfWeek-1)});
    const key=date.toString();
    if (date.month!==first.month) return '<div class="calendar-cell outside"></div>';
    const items=byDate[key]??[];
    return `<div class="calendar-cell${key===dateKey()?' today':''}"><span>${date.day}</span>
      ${items.length?`<a href="${view.h(path)}#day-${key}" class="calendar-task" aria-label="${key} · Задач: ${items.length}">${items.length}</a>`:''}</div>`;
  });
  return '<div class="calendar-grid">'+names.map(name=>`<div class="calendar-day-name">${name}</div>`).join('')+cells.join('')+'</div>';
}

function assigneeFields(ids=[]) {
  const {h}=view;
  return `<fieldset><legend>Исполнители</legend>${userOptions().map(([id,name])=>
    `<label><input type="checkbox" name="assigneeIds" value="${h(id)}"${ids.includes(id)?' checked':''}> ${h(name)}</label>`).join('')}</fieldset>`;
}
function taskDialog(item) {
  const {field,select}=view;
  const initial=item?.dueAt?localTime(item.dueAt):'';
  view.openDialog(item?'Изменить задачу':'Новое общее дело',
    field('Название','title',item?.title??'','text','required maxlength="80"')+
    select('Категория','category',categoryOptions(),item?.category??'cleaning')+assigneeFields(item?.assigneeIds)+
    field('Срок · '+block.timezone,'dueAt',initial,'datetime-local')+
    (item?`<input type="hidden" name="version" value="${item.version}">`:'')+submit('Сохранить'),'task',item?.id);
}
function seriesDialog(plan,occurrence) {
  const {field,select,h}=view;
  const start=occurrence??(plan&&plan.startDate>dateKey()?plan.startDate:dateKey());
  view.openDialog(plan?'Изменить будущие дежурства':'Повторяющееся дежурство',
    field('Название','title',plan?.title??'','text','required maxlength="80"')+
    select('Категория','category',categoryOptions(),plan?.category??'cleaning')+assigneeFields(plan?.assigneeIds)+
    select('Повторение','cadence',[['daily','По дням'],['weekly','По неделям']],plan?.cadence)+
    field('Интервал','interval',plan?.interval??'1','number','required min="1" max="52"')+
    `<fieldset><legend>Дни при еженедельном повторении</legend>${['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map((name,i)=>`<label><input type="checkbox" name="weekdays" value="${i+1}"${plan?.weekdays.includes(i+1)?' checked':''}> ${name}</label>`).join('')}</fieldset>`+
    field('Время · '+block.timezone,'localTime',plan?.localTime??'18:00','time','required')+
    field(plan?'Изменить начиная с даты · ближайшие 30 дней':'Начало','startDate',start,'date','required')+field('Окончание','endDate',plan?.endDate??'','date')+
    (plan?`<input type="hidden" name="version" value="${h(plan.version)}">`:'')+submit('Сохранить'),'series',plan?.id);
}
let importRows=[];
function importDialog() {
  const {h,select}=view;
  const raw=localStorage.getItem('dormly.tasks.v1');
  let rows=[];
  try { rows=raw?JSON.parse(raw):[]; } catch { /* a broken legacy value is kept intact */ }
  importRows=Array.isArray(rows)?rows.filter(item=>item&&typeof item.id==='string'&&typeof item.title==='string').slice(0,50):[];
  if (!importRows.length) return view.toast('В этом браузере нет доступных локальных задач');
  view.openDialog('Предварительный просмотр импорта',`<p>Выберите задачи и сопоставьте имена с участниками блока · Прежние записи останутся в браузере</p>`+
    importRows.map((item,i)=>{const names=Array.isArray(item.assignees)?item.assignees:item.owner?[item.owner]:[];
      return `<fieldset><legend>${h(item.title)}</legend><label><input type="checkbox" name="selected" value="${i}"> Импортировать ${item.done?'как новое активное дело':''}</label>`+
        names.map((name,j)=>select('Было назначено · '+String(name),'assignee-'+i+'-'+j,[['','Без назначения'],...userOptions()])).join('')+
        (item.due?`<p>Старый срок ${h(item.due)} · Выберите новый при необходимости</p>`:'')+
        view.field('Новый срок · '+block.timezone,'due-'+i,'','datetime-local')+'</fieldset>';}).join('')+submit('Подтвердить импорт'),'import');
}

function creationKey(form,payload) {
  const fingerprint=JSON.stringify(payload);
  if (form.dataset.fingerprint!==fingerprint) {
    form.dataset.fingerprint=fingerprint;
    form.dataset.key=crypto.randomUUID();
  }
  return form.dataset.key;
}

let lastPeopleQuery='';
async function onSubmit(event) {
  const current=event.target;
  const kind=current.dataset.liveForm??current.dataset.form;
  if (!kind) return;
  event.preventDefault();
  if (current.dataset.busy||!current.reportValidity()) return;
  current.dataset.busy='true';
  current.setAttribute('aria-busy','true');
  current.querySelectorAll('.field-error,.form-error').forEach(node=>node.textContent='');
  current.querySelectorAll('[aria-invalid]').forEach(node=>node.removeAttribute('aria-invalid'));
  const button=event.submitter;
  if (button) button.disabled=true;
  const submitted=new FormData(current);
  const due=name=>input(current,name)?dueInstant(input(current,name)):null;
  try {
    const passwordName=kind==='auth'&&path==='/register'?'password':['reset','password'].includes(kind)?'newPassword':'';
    if (passwordName) {
      const value=input(current,passwordName);
      if (!value.isWellFormed()||[...value].length<15||[...value].length>128) {
        throw Object.assign(new Error('Проверьте пароль'),{fields:{[passwordName]:'Введите от 15 до 128 символов'}});
      }
    }
    if (kind==='auth') {
      const registration=path==='/register';
      const payload={ email:input(current,'email'),password:input(current,'password') };
      if (registration) Object.assign(payload,{name:input(current,'name'),username:input(current,'username')});
      const user=await write('/auth/'+(registration?'register':'login'),payload);
      return navigate(user.emailVerified?'/app':'/verify-email');
    }
    if (kind==='verify') {
      await write('/auth/email/verify',{token:tokenFromLink()});
      return navigate('/login?verified=1');
    }
    if (kind==='forgot') {
      await write('/auth/password/forgot',{email:input(current,'email')});
      current.reset();
      return view.toast('Если аккаунт существует, придёт письмо');
    }
    if (kind==='reset') {
      await write('/auth/password/reset',{token:tokenFromLink(),newPassword:input(current,'newPassword')});
      return navigate('/login?reset=1');
    }
    if (kind==='password') {
      await write('/auth/password/change',{currentPassword:input(current,'currentPassword'),newPassword:input(current,'newPassword')});
      current.reset();
      return view.toast('Пароль изменён');
    }
    if (kind==='profile') {
      const payload=Object.fromEntries(['name','username','about'].map(name=>[name,input(current,name)]));
      Object.assign(payload,Object.fromEntries(['universityId','dormitoryId','floor','room'].map(name=>[name,optional(current,name)])));
      payload.interests=input(current,'interests').split(',').map(x=>x.trim()).filter(Boolean);
      payload.version=Number(input(current,'version'));
      const file=submitted.get('avatar');
      if (file?.size) {
        const body=new FormData();
        body.append('file',file);
        payload.avatarFileId=(await write('/files',body)).fileId;
      }
      actor={...actor,...await write('/me',payload,'PATCH')};
      profileChip();
      await showProfile();
      return view.toast('Профиль сохранён');
    }
    if (kind==='privacy') {
      await write('/me/privacy',Object.fromEntries([...current.querySelectorAll('input[type=checkbox]')].map(node=>[node.name,node.checked])),'PATCH');
      return view.toast('Настройки видимости сохранены');
    }
    if (kind==='people') {
      lastPeopleQuery=new URLSearchParams([...submitted].filter(([,value])=>value)).toString();
      if (!lastPeopleQuery) { $('#live-people').textContent='Введите имя, username или фильтр'; return; }
      return await showPeople(lastPeopleQuery);
    }
    if (kind==='block') {
      await write('/blocks',{floorId:input(current,'floorId'),label:input(current,'label')});
      await refreshBlock();
      await showBlock();
      return view.toast('Блок создан');
    }
    if (kind==='join') {
      await write('/blocks/'+encodeURIComponent(input(current,'blockId').trim())+'/join-requests');
      current.reset();
      return view.toast('Заявка отправлена администратору');
    }
    if (kind==='proposal') {
      await write('/directory-proposals',{kind:input(current,'kind'),name:input(current,'name'),
        parentId:optional(current,'parentId')??undefined,city:optional(current,'city')??undefined,timezone:optional(current,'timezone')??undefined});
      view.closeDialog();
      return view.toast('Предложение отправлено');
    }
    if (kind==='task-filter') {
      taskFilter=Object.fromEntries([...submitted]);
      return await showTasks();
    }
    const id=current.dataset.id;
    if (kind==='task') {
      const payload={ title:input(current,'title'),category:input(current,'category'),assigneeIds:submitted.getAll('assigneeIds'),dueAt:due('dueAt') };
      if (id) payload.version=Number(input(current,'version'));
      const result=await write(id?'/tasks/'+id:'/blocks/'+block.id+'/tasks',payload,id?'PATCH':'POST',id?undefined:creationKey(current,payload));
      view.closeDialog();
      await showTasks();
      return view.toast(result.warnings?.join(' · ')||'Задача сохранена');
    }
    if (kind==='series') {
      const payload={title:input(current,'title'),category:input(current,'category'),assigneeIds:submitted.getAll('assigneeIds'),
        cadence:input(current,'cadence'),interval:Number(input(current,'interval')),weekdays:submitted.getAll('weekdays').map(Number),
        startDate:input(current,'startDate'),endDate:optional(current,'endDate'),localTime:input(current,'localTime')};
      if (id) Object.assign(payload,{version:Number(input(current,'version')),fromOccurrence:payload.startDate});
      const result=await write(id?'/task-series/'+id:'/blocks/'+block.id+'/task-series',payload,id?'PATCH':'POST',id?undefined:creationKey(current,payload));
      view.closeDialog();
      await showTasks();
      return view.toast(result.warnings?.join(' · ')||'Серия сохранена');
    }
    if (kind==='import') {
      const items=submitted.getAll('selected').map(Number).map(i=>{
        const row=importRows[i];
        const assigneeIds=[...new Set([...submitted].filter(([name,value])=>name.startsWith('assignee-'+i+'-')&&value).map(([,value])=>value))];
        return { sourceId:row.id,title:row.title,category:row.category in categories?row.category:'general',assigneeIds,dueAt:due('due-'+i) };
      });
      if (!items.length) throw new Error('Выберите хотя бы одну задачу');
      await write('/blocks/'+block.id+'/task-imports',{confirmed:true,items});
      view.closeDialog();
      await showTasks();
      return view.toast('Импорт завершён');
    }
    if (kind==='task-history') view.closeDialog();
  } catch(error) {
    setError(current,error);
    if (error.status===401&&path.startsWith('/app')) return navigate('/login');
    if (error.status===409&&kind==='task'&&current.dataset.id&&!current.querySelector('[data-live-action=task-compare]')) {
      current.insertAdjacentHTML('beforeend',action('task-compare','Посмотреть актуальную версию',current.dataset.id));
    }
  }
  finally {
    delete current.dataset.busy;
    current.removeAttribute('aria-busy');
    if (button) button.disabled=false;
  }
}
async function changeDirectory(event) {
  const control=event.target;
  const current=control.form;
  if (!current||!['profile','block'].includes(current.dataset.liveForm)) return;
  const replace=(name,rows,label)=>current.elements[name].replaceChildren(new Option(none,''),...rows.map(item=>new Option(item[label],item.id)));
  try {
    if (control.name==='universityId') {
      const selected=control.value;
      replace('dormitoryId',[],'name');
      if (current.elements.floorId) replace('floorId',[],'label');
      if (!selected) return;
      const rows=await api('/universities/'+selected+'/dormitories');
      if (control.value===selected) replace('dormitoryId',rows,'name');
    }
    if (control.name==='dormitoryId'&&current.elements.floorId) {
      const selected=control.value;
      replace('floorId',[],'label');
      if (!selected) return;
      const rows=await api('/dormitories/'+selected+'/floors');
      if (control.value===selected) replace('floorId',rows,'label');
    }
    if (control.name==='floorId'&&$('#live-directory')) {
      const selected=control.value;
      const rows=selected?await api('/floors/'+selected+'/blocks'):[];
      if (control.value!==selected) return;
      $('#live-directory').innerHTML=rows.length?'<h3>Проверенные блоки на этаже</h3>'+rows.map(item=>`<p>${view.h(item.label)} ${action('choose-block','Подать заявку',item.id)}</p>`).join(''):'';
    }
  } catch(error) {setError(current,error);}
}

async function onClick(event) {
  const button=event.target.closest('button[data-live-action],button[data-action]');
  if (!button||button.disabled) return;
  const {id}=button.dataset;
  const code=button.dataset.liveAction??button.dataset.action;
  try {
    if (code==='auth-mode') return navigate(button.dataset.mode==='register'?'/register':'/login');
    if (code==='forgot-password') return navigate('/forgot-password');
    if (code==='close-dialog') return view.closeDialog();
    if (code==='logout') {await write('/auth/logout'); return navigate('/login');}
    if (code==='resend') {await write('/auth/email/resend'); return view.toast('Запрос на повторное письмо принят');}
    if (code==='person') {
      const user=await api('/users/by-username/'+id);
      const {h}=view;
      return view.openDialog(user.name,`<p>@${h(user.username)}</p>${user.avatarFileId?`<img src="/api/v1/files/${h(user.avatarFileId)}" alt="" width="96" height="96">`:''}`+
        Object.entries({university:'Вуз',dormitory:'Общежитие',floor:'Этаж',room:'Комната',about:'О себе',interests:'Интересы'})
          .filter(([key])=>user[key]).map(([key,name])=>`<p>${name} · ${h(Array.isArray(user[key])?user[key].join(', '):user[key])}</p>`).join(''));
    }
    if (code==='people-next') return await showPeople(lastPeopleQuery+'&cursor='+id);
    if (code==='chat-person') {const chat=await write('/chats/direct',{peerId:id});return navigate('/app/chats?select='+chat.id);}
    if (code==='invite-person') {await write('/blocks/'+block.id+'/invitations',{inviteeId:id}); return view.toast('Приглашение отправлено');}
    if (code==='choose-block') {
      const input=$('[data-live-form=join] [name=blockId]');
      input.value=id;
      input.focus();
      return;
    }
    if (code==='proposal') {
      const {field,select}=view;
      return view.openDialog('Новое место в справочнике',
        select('Тип','kind',[['university','Вуз'],['dormitory','Общежитие'],['floor','Этаж']])+
        field('Название или номер','name','','text','required')+field('Город для вуза','city')+
        field('Код родительской записи','parentId')+field('Часовой пояс общежития','timezone','','text','placeholder="Europe/Moscow"')+submit('Отправить'),'proposal');
    }
    if (['accept','decline','revoke','approve','reject','leave','archive','remove','transfer'].includes(code)) {
      if (['leave','archive','remove','transfer'].includes(code)&&!confirm('Подтвердить действие над членством в блоке?')) return;
      button.disabled=true;
      if (code==='revoke') await write('/invitations/'+id,undefined,'DELETE');
      if (['accept','decline'].includes(code)) await write('/invitations/'+id+'/'+code);
      if (['approve','reject'].includes(code)) await write('/join-requests/'+id+'/decision',{decision:code});
      if (['leave','archive'].includes(code)) await write('/blocks/'+block.id+'/leave',{archive:code==='archive'});
      if (code==='remove') await write('/blocks/'+block.id+'/members/'+id,undefined,'DELETE');
      if (code==='transfer') await write('/blocks/'+block.id+'/admin-transfer',{userId:id,confirm:true});
      await refreshBlock();
      await showBlock();
      return view.toast('Изменения сохранены');
    }
    if (code==='task-compare') {
      const latest=await api('/tasks/'+id);
      const {h}=view;
      button.insertAdjacentHTML('afterend',`<p>На сервере · ${h(latest.title)} · ${h(dueText(latest.dueAt))} · ${latest.status==='done'?'Выполнена':'Активна'}</p>`);
      if (confirm('Применить ваш ввод поверх показанной версии?')) {
        button.form.elements.version.value=latest.version;
        button.form.querySelector('.form-error').textContent='Проверьте поля и нажмите «Сохранить»';
        button.remove();
      }
      return;
    }
    if (code==='task-new') return taskDialog();
    if (code==='series-new') return seriesDialog();
    if (code==='import') return importDialog();
    if (code==='task-more') return await showTasks(id);
    if (code==='series-edit') return seriesDialog(series.find(plan=>plan.id===id));
    if (code==='series-stop') {
      const plan=series.find(item=>item.id===id);
      if (plan&&confirm('Остановить будущие дежурства этой серии?')) {
        await write('/task-series/'+id,{version:plan.version},'DELETE');
        await showTasks();
        return view.toast('Серия остановлена');
      }
      return;
    }
    if (code==='month-prev'||code==='month-next') {
      const date=new Date(month+'-01T12:00:00Z');
      date.setUTCMonth(date.getUTCMonth()+(code==='month-prev'?-1:1));
      month=date.toISOString().slice(0,7);
      return await showTasks();
    }
    const item=tasks.find(task=>task.id===id);
    if (!item) return;
    if (code==='task-edit') return taskDialog(item);
    if (code==='task-history') {
      const history=await api('/tasks/'+id+'/history');
      const names={create:'Создана',edit:'Изменена',status:'Статус изменён',claim:'Назначена',delete:'Удалена','series.generate':'По расписанию','assignee.left':'Исполнитель вышел'};
      return view.openDialog('История задачи',history.map(row=>`<p>${view.h(names[row.action]??row.action)} · ${view.h(dueText(row.createdAt))}</p>`).join(''));
    }
    button.disabled=true;
    if (code==='task-status') await write('/tasks/'+id+'/status',{status:item.status==='done'?'active':'done',version:item.version},'PATCH');
    else if (code==='task-claim') await write('/tasks/'+id+'/claim',{version:item.version});
    else if (code==='task-delete') {
      if (!confirm('Удалить задачу «'+item.title+'»?')) return;
      await write('/tasks/'+id,{version:item.version},'DELETE');
    } else return;
    await showTasks();
    view.toast('Изменения сохранены');
  } catch(error) {
    if (error.status===401&&path.startsWith('/app')) return navigate('/login');
    if (error.status===409&&code.startsWith('task-')) {
      await showTasks().catch(()=>{});
    }
    setError(main(),error);
  } finally {button.disabled=false;}
}

async function refreshBlock() {
  block=await api('/me/block');
  members=block?await api('/blocks/'+block.id+'/members'):[];
  profileChip();
}
function refreshTasks() {
  clearTimeout(refreshTimer);
  refreshTimer=setTimeout(async()=>{
    try {await refreshBlock();await showTasks();}
    catch(error) {if (error.status===401) return navigate('/login');setError(main(),error);}
  },150);
}
async function startSocket() {
  if (!block) return;
  const blockId=block.id;
  void connectRealtime().then(connection=>{
    socket=connection;
    socket.on('connect',()=>socket.emit('scope:subscribe',blockId,()=>refreshTasks()));
    socket.on('task:event',refreshTasks);
    socket.on('scope:revoked',refreshTasks);
    socket.on('disconnect',refreshTasks);
  }).catch(()=>{});
  // Refetch also covers a failed connection or a missed event.
  const poll=setInterval(()=>{if (!socket?.connected&&!$('#preview-dialog').open) refreshTasks();},4000);
  window.addEventListener('pagehide',()=>{clearInterval(poll);socket?.disconnect();},{once:true});
}

export async function mount(components) {
  view=components;
  $('.prototype-badge').hidden=true;
  document.querySelector('footer span')?.replaceChildren('Аккаунты, блоки и общие дела');
  $('.skip-link').addEventListener('click',event=>{event.preventDefault();main().focus();});
  document.querySelectorAll('a.brand').forEach(link=>link.href='/');
  document.title='Dormly';
  actor=await session();
  profileChip();
  if (['/app/shopping','/app/expenses','/app/chats','/app/events','/app/notifications'].includes(path)) {
    if (!actor?.emailVerified) return navigate('/login');
    await refreshBlock();
    const {mountSocial}=await import('./social.js');
    return mountSocial({view,actor,block,members,main});
  }
  document.addEventListener('submit',onSubmit);
  document.addEventListener('click',onClick);
  document.addEventListener('change',changeDirectory);
  if (!path.startsWith('/app')) {
    showAuth();
    if (path==='/verify-email'||path==='/reset-password') window.addEventListener('hashchange',showAuth);
    const query=new URLSearchParams(location.search);
    if (query.has('verified')) view.toast('Почта подтверждена · Войдите в аккаунт');
    if (query.has('reset')) view.toast('Пароль изменён · Войдите в аккаунт');
    return;
  }
  if (!actor) return navigate('/login');
  if (!actor.emailVerified) return navigate('/verify-email');
  await refreshBlock();
  if (path.startsWith('/app/tasks')) {await showTasks();await startSocket();}
  else if (path==='/app/people') await showPeople();
  else if (path==='/app/settings'||path==='/app/profile') await showProfile();
  else await showBlock();
}
