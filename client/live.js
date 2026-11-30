import { api, request } from './api.js';
import { connectRealtime } from './realtime.js';
import { mountShell, renderDirectory } from './shell.js';
import {action as button, avatar, heading, menu, mountMenus} from './ui.js';
import {activeScope,changedScope,groupName,housingFormat,housingOptions,housingSection,invitationCode,scopeLabel,scopeTabs,selectScope} from './housing.js';
import {mountUniversityPickers, universityPicker} from './university.js';

const $=selector=>document.querySelector(selector);
const main=()=>$('#prototype-main');
const path=location.pathname;
const categories={cleaning:'Уборка',kitchen:'Кухня',shopping:'Покупки',general:'Общие дела'};
let view,proposalOwner;
let actor,block,members=[],rooms=[],tasks=[],series=[],socket,refreshTimer,shell,taskRevision=0;
let taskFilter={status:'',category:'',assigneeId:'',from:'',to:'',sort:'due'};
let month, selectedDay, taskFiltersOpen=false, taskRefreshDeferred=false, taskAccessPending=false;
const saveTaskHistory=()=>history.replaceState({...history.state,taskFilter,month,selectedDay},'');
const input=(form,name)=>new FormData(form).get(name)?.toString()??'';
const optional=(form,name)=>input(form,name)||null;
const label=user=>user.name+' · @'+user.username;
const write=(url,body,method='POST',key)=>api(url,{method,body,key});
const action=(code,text,id='',options)=>button('live',code,text,id,view.h,options);
const submit=text=>`<button class="button primary" type="submit">${text}</button>`;
const errorBox='<p class="form-error" role="alert"></p>';
const form=(id,content,text)=>`<form class="proto-form" data-live-form="${id}">${content}${errorBox}${submit(text)}</form>`;
const panel=(title,content)=>`<section class="paper-panel"><h2>${title}</h2>${content}</section>`;
const setPage=(html,intro=false)=>{
  main().innerHTML=(intro?view.intro():'')+html;
  mountUniversityPickers(main());
};
const tokenFromLink=()=>new URLSearchParams(location.hash.slice(1)).get('token')??'';
const options=(rows,display)=>rows.map(item=>[item.id,display(item)]);
const dormitoryName=dorm=>[dorm.name,dorm.address,dorm.status==='unverified'?'Не подтверждено':null].filter(Boolean).join(' · ');
const directoryRetry='<button type="button" class="button secondary" data-directory-retry hidden>Повторить загрузку справочника</button>';
const userOptions=()=>options(members,label);
const roomName=roomId=>rooms.find(room=>room.id===roomId)?.label;
const categoryOptions=()=>Object.entries(categories);
const passwordField=(name,label,auto,min=false)=>`<div class="live-password">${view.field(label,name,'','password',`required autocomplete="${auto}" maxlength="256"${min?' minlength="15"':''}`)}
  <button type="button" class="button secondary" data-live-action="password-toggle" aria-controls="field-${name}">Показать пароль</button>
  ${min?'<p class="live-muted">От 15 до 128 символов</p>':''}</div>`;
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
  const formError=container instanceof HTMLFormElement&&container.isConnected?container.querySelector('.form-error'):null;
  const item=formError??$('#live-error');
  const message=errorText(error)+(formError&&error.status===409?' · Введённые данные сохранены в форме':'');
  if (item) item.textContent=message;
  else view.toast(message);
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

function mountAuthHeader() {
  const header=$('.profile-chip');
  const destination=actor?(actor.emailVerified?'/app':'/verify-email'):'/';
  document.querySelectorAll('a.brand').forEach(link=>link.href=destination);
  header.href=actor?(actor.emailVerified?'/app/profile':'/verify-email'):'/login';
  header.innerHTML=`<span>${actor?view.h(actor.name):'Войти'}</span>`;
  const links=[['/login','Вход'],['/register','Регистрация']];
  $('#preview-navigation').innerHTML=links.map(([url,name])=>`<li><a href="${url}"${url===path?' aria-current="page"':''}>${name}</a></li>`).join('');
  $('.prototype-nav').hidden=false;
}

async function session() {
  try { return await api('/auth/session'); }
  catch(error) { if (error.status===401) return null; throw error; }
}
function showAuth() {
  const {field}=view;
  const frame=(title,content,links='')=>setPage(`<div class="live-auth"><section class="paper-panel live-auth-card"><h1>${title}</h1>
    ${content}${links}</section><aside><img src="/assets/dorm-world.svg" alt="" width="550" height="235"><p>Общие дела, свои люди</p></aside></div>`);
  if (path==='/login'||path==='/register') {
    const register=path==='/register';
    frame(register?'Создать аккаунт':'Снова дома',form('auth',
      (register?field('Имя','name','','text','required autocomplete="given-name" maxlength="80"')+
      field('Username','username','','text','required autocomplete="username" minlength="3" maxlength="24"')+
      '<p class="live-muted">Латинские буквы, цифры и нижнее подчёркивание</p>':'')+
      field('Email','email','','email','required autocomplete="email"')+
      passwordField('password','Пароль',register?'new-password':'current-password',register)+
      (register?universityPicker(null,view.h,'Можно указать позже'):''),
      register?'Зарегистрироваться':'Войти'),
      register?'<a href="/login">Уже есть аккаунт? Войти</a>':'<div class="live-actions"><a href="/forgot-password">Забыли пароль?</a><a href="/register">Создать аккаунт</a></div>');
    return;
  }
  if (path==='/verify-email') {
    frame('Подтверждение почты',tokenFromLink()
      ?form('verify','<p>Подтвердите адрес, чтобы пользоваться Dormly</p>','Подтвердить почту')
      :'<p>Откройте ссылку из письма. Если письма нет, проверьте папку «Спам» или запросите новое</p>'+
      (actor&&!actor.emailVerified?'<div class="live-actions">'+action('resend','Отправить письмо повторно','',{primary:true})+action('logout','Выйти')+'</div>':'<a href="/login">Войти</a>')+
      '<p id="live-error" class="form-error" role="alert"></p>');
  } else if (path==='/forgot-password') {
    frame('Восстановление пароля',form('forgot',field('Email','email','','email','required autocomplete="email"'),'Запросить письмо'),'<a href="/login">Вернуться ко входу</a>');
  } else {
    frame('Новый пароль',tokenFromLink()?form('reset',passwordField('newPassword','Новый пароль','new-password',true),'Сменить пароль'):'<p>Откройте ссылку из письма</p><a href="/forgot-password">Запросить письмо</a>');
  }
}

const none='— Выбрать —';
async function showProfile() {
  const {h,field,select}=view;
  if (path==='/app/settings') {
    const profile=await api('/me');
    shell.updateProfile(profile);
    setPage(heading('Настройки аккаунта')+panel('Аккаунт',`<p>${h(profile.name)} · ${h(profile.email)}</p>`+action('logout','Выйти'))+
      panel('Пароль',form('password',passwordField('currentPassword','Текущий пароль','current-password')+
      passwordField('newPassword','Новый пароль','new-password',true),'Сменить пароль')));
    return;
  }
  const profile=await api('/me');
  shell.updateProfile(profile);
  const dormitories=profile.universityId?await api('/universities/'+profile.universityId+'/dormitories'):[];
  const directoryStatus=profile.universityId&&!dormitories.length?'У вуза пока нет подтверждённых общежитий':'';
  const flags={university:'Вуз',dormitory:'Общежитие',floor:'Этаж',room:'Комната',about:'О себе',interests:'Интересы'};
  const edit=field('Имя','name',profile.name,'text','required maxlength="80"')+field('Username','username',profile.username,'text','required minlength="3" maxlength="24"')+
    universityPicker(profile.universityId,h)+
    select('Общежитие','dormitoryId',[['',none],...options(dormitories,dormitoryName)],profile.dormitoryId,dormitories.length?'':'disabled')+
    `<p data-directory-status role="status">${directoryStatus}</p>`+directoryRetry+
    field('Этаж','floor',profile.floor)+field('Комната','room',profile.room)+field('Интересы через запятую','interests',profile.interests.join(', '))+
    field('О себе','about',profile.about,'text','maxlength="500"')+
    field('Аватар','avatar','','file','accept="image/png,image/jpeg,image/webp"')+`<input type="hidden" name="version" value="${profile.version}">`;
  setPage(heading('Профиль','<a href="/app/settings" class="button secondary">Настройки аккаунта</a>')+
    `<section class="profile-cover live-person-cover">${avatar(profile,h)}<div><h2>${h(profile.name)}</h2><p>@${h(profile.username)}</p></div></section>`+
    '<div class="live-grid">'+panel('О себе',(profile.about?`<p>${h(profile.about)}</p>`:'<p>Описание пока не добавлено</p>')+
      `<div class="live-actions">${profile.interests.map(interest=>`<span class="live-badge">${h(interest)}</span>`).join('')}</div>`)+
    panel('Личные данные',`<p>${h(profile.email)}</p>`+(profile.floor||profile.room?`<p>${h([profile.floor&&'Этаж '+profile.floor,profile.room&&'Комната '+profile.room].filter(Boolean).join(' · '))}</p>`:''))+'</div>'+
    '<details class="paper-panel live-filters" id="profile-editor"><summary>Редактировать профиль</summary>'+
      form('profile','<div class="form-grid">'+edit+'</div>','Сохранить')+'</details>'+
    '<details class="paper-panel live-filters"><summary>Видимость профиля</summary>'+
    '<p class="live-muted">Выберите, какие сведения о вас смогут увидеть другие студенты</p>'+form('privacy',Object.entries(flags)
      .map(([key,text])=>`<label class="live-switch"><span>${text}</span><input type="checkbox" role="switch" name="${key}"${profile.visibility[key]?' checked':''}></label>`).join(''),'Сохранить видимость')+'</details>');
}

async function showPeople(query) {
  const {h,field}=view;
  const existing=$('[data-live-form=people]');
  if (!existing) {
    setPage(heading('Студенты')+panel('Поиск',form('people',field('Имя или username','query','','search','minlength="2" maxlength="80"')+
      '<details class="live-filters"><summary>Фильтры</summary>'+universityPicker(null,h,'Все вузы')+
      field('Интерес','interest')+'</details>','Найти'))+'<div class="live-grid" id="live-people"><p>Введите имя, username или выберите фильтр</p></div>');
  }
  if (!query) return;
  const result=await request('/users?'+query);
  $('#live-people').innerHTML=result.data.length?result.data.map(user=>`<article class="paper-panel"><div class="live-row">${avatar(user,h)}
    <div class="live-row-body"><h3>${h(user.name)}</h3><p>@${h(user.username)}${user.university?' · '+h(user.university):''}</p></div></div>
    ${user.interests?.length?`<div class="live-actions">${user.interests.map(interest=>`<span class="live-badge">${h(interest)}</span>`).join('')}</div>`:''}
    <div class="live-actions">${action('person','Открыть профиль',user.username)}${user.id!==actor.id?action('chat-person','Написать',user.id):''}
    ${block?.role==='admin'&&user.id!==actor.id?menu(action('invite-person','Пригласить в '+housingFormat(block.kind).accusative,user.id),'Действия с профилем'):''}</div></article>`).join('')+
      (result.meta.nextCursor?action('people-next','Следующая страница',result.meta.nextCursor):''):'<p>Никого не нашли</p>';
}

function residenceFields(universityId=null) {
  const {h,select,field}=view;
  return universityPicker(universityId,h)+select('Общежитие','dormitoryId',[['',none]],'','disabled')+
    '<button type="button" class="button secondary" data-live-action="proposal" disabled>Моего общежития нет в списке</button>'+
    select('Этаж','floorId',[['',none]],'','disabled')+
    '<div data-manual-floor hidden>'+field('Номер этажа','floorNumber','','text','disabled inputmode="numeric" pattern="[1-9][0-9]?"')+'</div>'+
    '<p data-directory-status role="status">Выберите вуз. Общежитие и этаж можно указать позже.</p>'+directoryRetry;
}

async function showBlock() {
  const {h,field,select}=view;
  const invitations=await api('/me/invitations');
  const format=housingFormat(block?.kind);
  const title=block?format.heading:housingSection;
  document.title=title+' — Dormly';
  const target=new URLSearchParams(location.search).get('select');
  invitations.sort((a,b)=>Number(b.id===target)-Number(a.id===target)||Number(b.status==='pending')-Number(a.status==='pending'));
  const invites=panel('Приглашения',(target&&!invitations.some(entry=>entry.id===target)?'<p role="status">Приглашение недоступно</p>':'')+(invitations.length?invitations.map(entry=>`<div class="live-row"${entry.id===target?' data-selected':''}><div class="live-row-body"><strong>${h(groupName(entry))}</strong>
    <p>${entry.direction==='incoming'?'Входящее':'Исходящее'} · @${h(entry.username)} ·
    ${({pending:'ожидает ответа',accepted:'принято',declined:'отклонено',revoked:'отозвано',expired:'истекло'})[entry.status]}
    </p></div>${entry.status==='pending'?(entry.direction==='incoming'?(!block?action('accept','Принять',entry.id,{primary:true}):'')+
      menu(action('decline','Отклонить',entry.id),'Действия с приглашением'):menu(action('revoke','Отозвать',entry.id),'Действия с приглашением')):''}</div>`).join(''):'<p>Приглашений пока нет</p>'))
    .replace('<section ', '<section id="block-invitations" tabindex="-1" ');
  if (!block) {
    const pick=select('Формат проживания','kind',housingOptions,'block')+residenceFields();
    setPage(heading(title)+(new URLSearchParams(location.search).get('changed')==='1'?'<p role="status">Вы покинули прежнюю группу. Создайте новую группу, примите приглашение или отправьте заявку по коду. Для вступления по заявке нужно одобрение администратора.</p>':'')+
      invites+'<div class="live-grid">'+panel('Создать группу',form('block',pick+field('Название или номер '+format.genitive,'label','','text','required maxlength="40"'),'Создать '+format.accusative)+
      '<div id="live-directory"></div>')+panel('Вступить по коду',form('join',field(invitationCode,'blockId','','text','required'),'Отправить заявку'))+'</div>'+
      '<details class="paper-panel live-filters"><summary>Нет нужного вуза</summary>'+action('propose-university','Предложить вуз')+'</details><p id="live-error" class="form-error" role="alert"></p>');
    $('[data-live-form=block] button[type=submit]').disabled=true;
    return;
  }
  const requests=block.role==='admin'?await api('/blocks/'+block.id+'/join-requests'):[];
  const role=block.role==='admin'?'Администратор':'Участник';
  setPage(heading(title)+`<section class="profile-cover live-block-cover"><img src="/assets/dorm-world.svg" alt="" width="130" height="130"><div><h2>${h(groupName(block))}</h2>
    <p>${h([block.university,block.dormitory,block.floor&&'Этаж '+block.floor].filter(Boolean).join(' · '))} <span class="live-badge current">${role}</span>
    ${block.dormitoryStatus==='unverified'?'<span class="live-badge">Общежитие не подтверждено</span>':''}</p><a class="button primary" href="/app/tasks">Общие задачи</a>
    <a class="button secondary" href="/app/tasks/calendar">Календарь дежурств</a>
    ${action('change-block','Сменить жильё')}</div></section>`+
    '<div class="live-grid">'+panel('Участники',members.map(member=>`<article class="live-row">${avatar(member,h)}<div class="live-row-body"><h3>${h(member.name)}</h3>
      <p>@${h(member.username)}${member.id===actor.id?' · Вы':''} · ${member.role==='admin'?'Администратор':'Участник'}
      ${member.roomId?' · Комната '+h(roomName(member.roomId)??'') : ''}</p></div>${block.role==='admin'?
      menu((rooms.length?action('room-member','Назначить комнату',member.id):'')+(member.id!==actor.id?
        action('transfer','Передать роль',member.id)+action('remove','Исключить',member.id,{icon:'remove',danger:true}):''),'Управление участником'):''}</article>`).join(''))+
    (block.kind==='room'?'':panel('Комнаты',
      (rooms.length?'<ul>'+rooms.map(room=>'<li>Комната '+h(room.label)+'</li>').join('')+'</ul>':'<p>Комнат пока нет</p>')+
      (block.role==='admin'?form('room-create',field('Номер комнаты','label','','text','required maxlength="40"'),'Добавить комнату'):'')))+
    invites+
    (block.role==='admin'?panel('Заявки',requests.length?requests.map(item=>`<p>${h(label(item))} ${action('approve','Одобрить',item.id)}${action('reject','Отклонить',item.id)}</p>`).join(''):'<p>Новых заявок нет</p>'):'')+
    panel('Управление жильём','<div class="live-row"><div class="live-row-body"><p>'+invitationCode+'</p><code>'+h(block.id)+'</code></div>'+
      menu(action('leave','Покинуть '+format.accusative,'',{danger:true})+
        (block.role==='admin'?action('archive','Архивировать '+format.accusative,'',{danger:true}):''),'Действия с жильём')+'</div>')+
    '</div>'+(block.role==='admin'?'<details id="block-location" class="paper-panel live-filters"><summary>Изменить местоположение</summary>'+
      form('block-location',residenceFields(block.universityId),'Сохранить местоположение')+'</details>':'')+'<p id="live-error" role="alert"></p>');
  const editor=$('#block-location');
  editor?.addEventListener('toggle',()=>{
    if(!editor.open||editor.dataset.loaded) return;
    editor.dataset.loaded='true';
    const current=editor.querySelector('form');
    void loadDirectory(current.elements.universityId,current,block);
  });
}

function changeBlockDialog() {
  const {h,select}=view;
  const {accusative}=housingFormat(block.kind);
  const others=members.filter(member=>member.id!==actor.id);
  const lastAdmin=block.role==='admin'&&!others.some(member=>member.role==='admin');
  const archive=lastAdmin&&!others.length;
  const successor=lastAdmin&&others.length?select('Новый администратор','successorId',[
    ['', '— Выберите участника —'],...options(others,label)
  ],'','required'):'';
  view.openDialog('Сменить жильё',`<p>Ваша жилая группа — «${h(groupName(block))}». После выхода вы сможете создать новую группу или подать заявку в существующую по её коду.</p>
    <p>Доступ к задачам, покупкам и чатам прежней группы закроется. История и финансовые обязательства сохранятся. Вступить в другую группу можно после одобрения заявки или по приглашению.</p>`+
    (successor?'<p>Перед выходом передайте управление одному из оставшихся участников. Передача роли и выход выполнятся вместе.</p>'+successor:'')+
    (archive?'<p>Вы единственный участник. После выхода группа будет архивирована. Её история сохранится.</p><input type="hidden" name="archiveIfAlone" value="true">':'')+
    `<label><input type="checkbox" name="confirmed" required> Подтверждаю, что хочу покинуть ${accusative}${archive?' с архивированием группы':''}</label>`+
    `<div class="form-actions">${submit('Покинуть '+accusative+' и выбрать другое жильё')}${action('close-dialog','Отмена')}</div>`,'change-block',block.id);
}

function taskCard(item) {
  const {h}=view;
  const owner=item.createdBy===actor.id||block.role==='admin';
  const canToggle=owner||!item.assigneeIds.length||item.assigneeIds.includes(actor.id);
  const names=item.assigneeIds.map(id=>members.find(x=>x.id===id)?.name??'Бывший участник').join(', ');
  const done=item.status==='done';
  const overdue=!done&&item.dueAt&&Date.parse(item.dueAt)<Date.now();
  const status=done?'Возобновить':'Выполнить';
  return `<article class="live-row${done?' live-completed':''}">${canToggle?`<button type="button" class="live-toggle" role="checkbox"
    aria-checked="${done}" aria-label="${status}" title="${status}" data-live-action="task-status" data-id="${h(item.id)}"></button>`:''}
    <div class="live-row-body"><h3>${h(item.title)}</h3><p>${categories[item.category]} · ${h(dueText(item.dueAt))} · ${h(names||'Без исполнителя')}</p>
    ${item.roomId?`<span class="live-badge">Комната ${h(roomName(item.roomId)??'')}</span>`:''}
    ${done||overdue||item.seriesId?`<span class="live-badge${overdue?' urgent':''}">${done?'Выполнена':overdue?'Просрочено':'Повторяется'}</span>`:''}</div>
    ${!item.assigneeIds.length&&item.status==='active'?action('task-claim','Взять себе',item.id):''}
    ${menu((owner?action('task-edit','Изменить',item.id,{icon:'edit'})+action('task-delete','Удалить',item.id,{icon:'remove',danger:true}):'')+
      action('task-history','История',item.id),'Действия задачи')}</article>`;
}

async function showTasks(cursor='') {
  if (taskAccessPending) return;
  const revision=++taskRevision;
  const {h,select}=view;
  if (!block) return setPage(heading(path.endsWith('/calendar')?'Дежурства':'Задачи')+
    panel(housingSection,`<p>Создайте группу или вступите в неё, чтобы увидеть общие дела</p><a href="/app/block">Открыть «${housingSection}»</a>`));
  const scope=activeScope(block);
  const roomQuery=scope==='room'?'scope=room':'';
  const filters=new URLSearchParams({scope});
  for (const key of ['status','category','assigneeId','sort']) if (taskFilter[key]) filters.set(key,taskFilter[key]);
  if (taskFilter.from) filters.set('dueFrom',dueInstant(taskFilter.from+'T00:00'));
  if (taskFilter.to) {
    const next=window.temporal.Temporal.PlainDate.from(taskFilter.to).add({days:1});
    filters.set('dueTo',dueInstant(next.toString()+'T00:00'));
  }
  if (cursor) filters.set('cursor',cursor);
  const calendar=path.endsWith('/calendar');
  let result,plans;
  if (calendar) {
    month??=dateKey().slice(0,7);
    if (!selectedDay?.startsWith(month)) selectedDay=dateKey().startsWith(month)?dateKey():month+'-01';
    const current=new Date(month+'-01T12:00:00Z');
    const next=new Date(current);
    next.setUTCMonth(next.getUTCMonth()+1);
    const end=next.toISOString().slice(0,10);
    let events;
    [events,plans]=await Promise.all([
      api('/blocks/'+block.id+'/calendar?'+new URLSearchParams({scope,from:month+'-01',to:end,...taskFilter.category&&{category:taskFilter.category}})),
      api('/blocks/'+block.id+'/task-series?'+new URLSearchParams({scope}))
    ]);
    result={data:events.tasks};
  } else {
    result=await request('/blocks/'+block.id+'/tasks?'+filters);
  }
  if (revision!==taskRevision) return;
  const nextTasks=cursor?[...tasks,...result.data]:result.data;
  const target=calendar?null:new URLSearchParams(location.search).get('select');
  let linkedTask,missingTarget=false;
  if(target) {
    try {
      linkedTask=nextTasks.find(item=>item.id===target)??await api('/tasks/'+encodeURIComponent(target));
      if (revision!==taskRevision) return;
      if (Boolean(linkedTask.roomId)!==(scope==='room')) {
        if (linkedTask.roomId&&linkedTask.roomId!==block.roomId) {
          linkedTask=null;
          missingTarget=true;
        } else {
          selectScope(block,linkedTask.roomId);
          return await showTasks();
        }
      }
      if(linkedTask&&!nextTasks.some(item=>item.id===target)) nextTasks.push(linkedTask);
    } catch (error) { if (![400,403,404].includes(error.status)) throw error;missingTarget=true; }
  }
  if (revision!==taskRevision) return;
  tasks=nextTasks;
  series=plans??[];
  const settings=select('Категория','category',[['','Все категории'],...categoryOptions()],taskFilter.category)+
    (calendar?'':select('Статус','status',[['','Все'],['active','Активные'],['done','Выполненные']],taskFilter.status)+
    select('Исполнитель','assigneeId',[['','Все'],...userOptions()],taskFilter.assigneeId)+
    view.field('С даты','from',taskFilter.from,'date')+view.field('По дату','to',taskFilter.to,'date')+
    select('Сортировка','sort',[['due','По сроку'],['created','По дате создания']],taskFilter.sort));
  const calendarHeading=calendar?`<div class="calendar-heading"><button type="button" class="icon-button" data-live-action="month-prev" aria-label="Предыдущий месяц">‹</button>
    <h3>${h(new Intl.DateTimeFormat('ru',{year:'numeric',month:'long',timeZone:'UTC'}).format(new Date(month+'-01T12:00:00Z')))}</h3>
    <button type="button" class="icon-button" data-live-action="month-next" aria-label="Следующий месяц">›</button></div>`:'';
  const byDate=calendar?Object.groupBy(tasks,item=>dateKey(new Date(item.dueAt))):{};
  const grouped=calendar
    ? `<div class="live-grid">${panel('Календарь',calendarHeading+calendarGrid(byDate))}${panel('Повестка',calendarAgenda(byDate))}</div>`
    : [['active','Активные'],['done','Выполненные']].filter(([status])=>!taskFilter.status||taskFilter.status===status)
      .map(([status,title])=>panel(title,tasks.filter(item=>item.status===status&&item!==linkedTask).map(taskCard).join('')||'<p>Дел по выбранным условиям пока нет</p>')).join('');
  taskFiltersOpen=$('.live-filters')?.open??taskFiltersOpen;
  setPage(heading(calendar?'Дежурства':'Задачи',action('task-new',calendar?'Разовое дежурство':'Новая задача','',{primary:true}),
    `${h(groupName(block))} · ${h(block.timezone)}`)+
    scopeTabs(block,h)+
    '<div class="live-toolbar">'+(calendar?action('series-new','Повторяющееся дежурство'):`<a class="button secondary" href="/app/tasks?mine=1${roomQuery?'&'+roomQuery:''}">Мои задачи</a>`)+
    `<a class="button secondary" href="${calendar?'/app/tasks':'/app/tasks/calendar'}${roomQuery?'?'+roomQuery:''}">${calendar?'Список задач':'Календарь'}</a>`+
    menu(action('import','Импортировать мои задачи из демо'),'Другие действия')+'</div>'+
    `<details class="live-filters"${taskFiltersOpen?' open':''}><summary>Фильтры</summary>`+
    form('task-filter',`<div class="task-filters">${settings}</div>`,'Применить')+'</details><p id="live-error" class="form-error" role="alert"></p>'+
    (linkedTask?panel('Задача из уведомления',taskCard(linkedTask)):missingTarget?'<p role="status">Задача недоступна</p>':'')+grouped+
    (result.meta?.nextCursor?action('task-more','Показать ещё',result.meta.nextCursor):'')+
    (calendar?panel('Серии дежурств',series.length?series.map(plan=>`<div class="live-row"><div class="live-row-body"><strong>${h(plan.title)}</strong><p>${plan.active?'Активна':'Остановлена'}</p></div>
      ${plan.active&&(plan.createdBy===actor.id||block.role==='admin')?menu(action('series-edit','Изменить будущие',plan.id,{icon:'edit'})+
        action('series-stop','Остановить серию',plan.id,{danger:true}),'Действия серии'):''}</div>`).join(''):'<p>Повторений пока нет</p>'):''));
}

function calendarAgenda(byDate) {
  const label=new Intl.DateTimeFormat('ru',{day:'numeric',month:'long',timeZone:'UTC'}).format(new Date(selectedDay+'T12:00:00Z'));
  return `<div id="live-agenda"><h3>${label}</h3>${(byDate[selectedDay]??[]).map(taskCard).join('')||'<p>На этот день дел нет</p>'}</div>`;
}

function calendarGrid(byDate) {
  const first=window.temporal.Temporal.PlainDate.from(month+'-01');
  const names=['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];
  const cells=Array.from({length:Math.ceil((first.dayOfWeek-1+first.daysInMonth)/7)*7},(_,i)=>{
    const date=first.add({days:i-(first.dayOfWeek-1)});
    const key=date.toString();
    if (date.month!==first.month) return '<div class="calendar-cell outside"></div>';
    const items=byDate[key]??[];
    return `<button type="button" class="calendar-cell live-date${key===dateKey()?' today':''}" data-live-action="calendar-day" data-id="${key}"
      aria-pressed="${key===selectedDay}"${key===dateKey()?' aria-current="date"':''} aria-label="${key} · Дел: ${items.length}">
      <span>${date.day}</span>${items.length?`<small aria-hidden="true">${items.length}</small>`:''}</button>`;
  });
  return '<div class="calendar-grid">'+names.map(name=>`<div class="calendar-day-name">${name}</div>`).join('')+cells.join('')+'</div>';
}

function assigneeFields(ids=[],roomId=null) {
  const {h}=view;
  return `<fieldset><legend>Исполнители</legend>${members.filter(member=>!roomId||member.roomId===roomId).map(member=>
    `<label data-assignee-room="${h(member.roomId??'')}"><input type="checkbox" name="assigneeIds" value="${h(member.id)}"${ids.includes(member.id)?' checked':''}> ${h(label(member))}</label>`).join('')}</fieldset>`;
}
function taskDialog(item) {
  const {h,field,select}=view;
  const initial=item?.dueAt?localTime(item.dueAt):'';
  const selected=item?.roomId??(!item&&activeScope(block)==='room'?block.roomId:null);
  const scope=taskScopePicker(item,'Область задачи',selected);
  view.openDialog(item?'Изменить задачу':'Новое общее дело',
    field('Название','title',item?.title??'','text','required maxlength="80"')+
    select('Категория','category',categoryOptions(),item?.category??'cleaning')+scope+assigneeFields(item?.assigneeIds,item?.roomId)+
    field('Срок · '+block.timezone,'dueAt',initial,'datetime-local')+
    (item?`<input type="hidden" name="version" value="${item.version}">`:'')+submit('Сохранить'),'task',item?.id);
  initializeTaskScope();
}
function taskScopePicker(item,title,selected) {
  if (!block.roomId) return '';
  if (item) return '<p>Область · '+scopeLabel(item.roomId)+'</p>';
  return view.select(title,'taskRoom',[['','Вся группа'],[block.roomId,'Комната '+roomName(block.roomId)]],selected??'');
}
function initializeTaskScope() {
  const control=$('#preview-dialog [name=taskRoom]');
  if(control) changeDirectory({target:control});
}
function seriesDialog(plan,occurrence) {
  const {field,select,h}=view;
  const start=occurrence??(plan&&plan.startDate>dateKey()?plan.startDate:dateKey());
  const selected=plan?.roomId??(!plan&&activeScope(block)==='room'?block.roomId:null);
  view.openDialog(plan?'Изменить будущие дежурства':'Повторяющееся дежурство',
    field('Название','title',plan?.title??'','text','required maxlength="80"')+
    select('Категория','category',categoryOptions(),plan?.category??'cleaning')+taskScopePicker(plan,'Область дежурства',selected)+
    assigneeFields(plan?.assigneeIds,plan?.roomId)+
    select('Повторение','cadence',[['daily','По дням'],['weekly','По неделям']],plan?.cadence)+
    field('Интервал','interval',plan?.interval??'1','number','required min="1" max="52"')+
    `<fieldset data-weekdays${plan?.cadence==='weekly'?'':' hidden disabled'}><legend>Дни недели</legend>${['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map((name,i)=>`<label><input type="checkbox" name="weekdays" value="${i+1}"${plan?.weekdays.includes(i+1)?' checked':''}> ${name}</label>`).join('')}</fieldset>`+
    field('Время · '+block.timezone,'localTime',plan?.localTime??'18:00','time','required')+
    field(plan?'Изменить начиная с даты · ближайшие 30 дней':'Начало','startDate',start,'date','required')+field('Окончание','endDate',plan?.endDate??'','date')+
    (plan?`<input type="hidden" name="version" value="${h(plan.version)}">`:'')+submit('Сохранить'),'series',plan?.id);
  initializeTaskScope();
}
let importRows=[];
function importDialog() {
  const {h,select}=view;
  const raw=localStorage.getItem('dormly.tasks.v1');
  let rows=[];
  try { rows=raw?JSON.parse(raw):[]; } catch { /* a broken legacy value is kept intact */ }
  importRows=Array.isArray(rows)?rows.filter(item=>item&&typeof item.id==='string'&&typeof item.title==='string').slice(0,50):[];
  if (!importRows.length) return view.toast('В этом браузере нет доступных локальных задач');
  view.openDialog('Предварительный просмотр импорта',`<p>Выберите задачи и сопоставьте имена с участниками группы. Прежние записи останутся в браузере.</p>`+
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
      if (registration) {
        Object.assign(payload,{name:input(current,'name'),username:input(current,'username')});
        const universityId=input(current,'universityId');
        if(universityId) payload.universityId=universityId;
      }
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
    if (kind==='change-block') {
      const successorId=input(current,'successorId');
      const archive=input(current,'archiveIfAlone')==='true';
      await write('/blocks/'+current.dataset.id+'/leave',{
        ...(successorId?{successorId}:{}),...(archive?{archive:true,onlyIfAlone:true}:{})
      });
      view.closeDialog();
      return navigate('/app/block?changed=1');
    }
    if (kind==='block'||kind==='block-location') {
      const universityId=input(current,'universityId');
      if(!universityId) throw new Error('Выберите вуз');
      const choice=input(current,'floorId');
      const location={universityId,dormitoryId:optional(current,'dormitoryId'),
        ...(choice==='manual'?{floorNumber:input(current,'floorNumber')}:{floorId:choice||null})};
      if(kind==='block') await write('/blocks',{...location,label:input(current,'label'),kind:input(current,'kind')});
      else if(location.universityId!==block.universityId||location.dormitoryId!==block.dormitoryId||location.floorId!==block.floorId) {
        await write('/blocks/'+block.id+'/location',{...location,locationVersion:block.locationVersion},'PATCH');
      }
      await refreshBlock();
      await showBlock();
      return view.toast(kind==='block'?housingFormat(block.kind).created:'Местоположение обновлено');
    }
    if (kind==='room-create'||kind==='room-member') {
      if (kind==='room-create') await write('/blocks/'+block.id+'/rooms',{label:input(current,'label')});
      else {
        await write('/blocks/'+block.id+'/members/'+current.dataset.id+'/room',{roomId:optional(current,'roomId')},'PATCH');
        view.closeDialog();
      }
      await refreshBlock();
      return await showBlock();
    }
    if (kind==='join') {
      await write('/blocks/'+encodeURIComponent(input(current,'blockId').trim())+'/join-requests');
      current.reset();
      return view.toast('Заявка отправлена администратору');
    }
    if (kind==='proposal') {
      if(input(current,'kind')==='dormitory') {
        const universityId=input(current,'universityId'),owner=proposalOwner;
        const dorm=await write('/directory-proposals',{kind:'dormitory',universityId,name:input(current,'name'),
          city:input(current,'city'),street:input(current,'street'),house:input(current,'house')});
        view.closeDialog();
        if(owner?.isConnected&&owner.elements.universityId.value===universityId) {
          const field=owner.elements.dormitoryId;
          if(!Array.from(field.options).some(option=>option.value===dorm.id)) field.add(directoryOption(dorm,dormitoryName));
          field.disabled=false;
          field.value=dorm.id;
          await loadDirectory(field,owner);
        }
        return;
      }
      await write('/directory-proposals',{kind:input(current,'kind'),name:input(current,'name'),
        city:input(current,'city')});
      view.closeDialog();
      return view.toast('Предложение отправлено');
    }
    if (kind==='task-filter') {
      taskFilter=Object.fromEntries([...submitted]);
      saveTaskHistory();
      return await showTasks();
    }
    const id=current.dataset.id;
    if (kind==='task') {
      const payload={ title:input(current,'title'),category:input(current,'category'),assigneeIds:submitted.getAll('assigneeIds'),dueAt:due('dueAt') };
      if (id) payload.version=Number(input(current,'version'));
      else if (input(current,'taskRoom')) payload.roomId=input(current,'taskRoom');
      const result=await write(id?'/tasks/'+id:'/blocks/'+block.id+'/tasks',payload,id?'PATCH':'POST',id?undefined:creationKey(current,payload));
      if (!id) selectScope(block,result.roomId,true);
      view.closeDialog();
      await showTasks();
      return view.toast(result.warnings?.join(' · ')||'Задача сохранена');
    }
    if (kind==='series') {
      const payload={title:input(current,'title'),category:input(current,'category'),assigneeIds:submitted.getAll('assigneeIds'),
        cadence:input(current,'cadence'),interval:Number(input(current,'interval')),weekdays:submitted.getAll('weekdays').map(Number),
        startDate:input(current,'startDate'),endDate:optional(current,'endDate'),localTime:input(current,'localTime')};
      if (id) Object.assign(payload,{version:Number(input(current,'version')),fromOccurrence:payload.startDate});
      else if (input(current,'taskRoom')) payload.roomId=input(current,'taskRoom');
      const result=await write(id?'/task-series/'+id:'/blocks/'+block.id+'/task-series',payload,id?'PATCH':'POST',id?undefined:creationKey(current,payload));
      if (!id) selectScope(block,result.roomId);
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
    if (button) button.disabled=['block','block-location'].includes(kind)&&!current.elements.universityId.value;
  }
}
const directoryChanges=new WeakMap();
function changeDirectory(event) {
  const control=event.target;
  const current=control.form;
  if (control.name==='kind'&&current?.dataset.liveForm==='block') {
    const format=housingFormat(control.value);
    current.querySelector('label[for=field-label]').textContent='Название или номер '+format.genitive;
    current.querySelector('button[type=submit]').textContent='Создать '+format.accusative;
    return;
  }
  if (control.name==='taskRoom'&&current) {
    for (const option of current.querySelectorAll('[data-assignee-room]')) {
      const checkbox=option.querySelector('input');
      option.hidden=checkbox.disabled=Boolean(control.value&&option.dataset.assigneeRoom!==control.value);
      if (checkbox.disabled) checkbox.checked=false;
    }
    return;
  }
  const weekdays=current?.querySelector('[data-weekdays]');
  if (control.name==='cadence'&&weekdays) {
    weekdays.hidden=weekdays.disabled=control.value!=='weekly';
    return;
  }
  if (!current||!['profile','block','block-location'].includes(current.dataset.liveForm)) return;
  void loadDirectory(control,current);
}
function directoryOption(item,display) {
  const option=new Option(display(item),item.id);
  if(item.hasFloorRange) option.dataset.floorRange='';
  return option;
}
async function loadDirectory(control,current,initial) {
  const {name,value:selected}=control;
  if (!['universityId','dormitoryId','floorId'].includes(name)) return;
  const revision=Symbol();
  directoryChanges.set(current,revision);
  const latest=()=>directoryChanges.get(current)===revision&&current.isConnected;
  const blocks=current.parentElement?.querySelector('#live-directory');
  const {universityId,dormitoryId,floorId,floorNumber,floor,room}=current.elements;
  const status=current.querySelector('[data-directory-status]');
  const retry=current.querySelector('[data-directory-retry]');
  retry.hidden=true;
  retry.onclick=null;
  const submitBlock=floorId?current.querySelector('button[type=submit]'):null;
  const addDorm=current.querySelector('[data-live-action=proposal]');
  function replace(field,rows,display) {
    if(!field) return;
    field.replaceChildren(new Option(none,''),...rows.map(item=>directoryOption(item,display)));
    field.disabled=!rows.length;
  }
  function showFloorInput(enabled) {
    if(!floorNumber) return;
    floorNumber.closest('[data-manual-floor]').hidden=!enabled;
    floorNumber.disabled=!enabled;
    floorNumber.required=enabled;
    if(!enabled) floorNumber.value='';
  }
  blocks?.replaceChildren();
  if(submitBlock) submitBlock.disabled=!universityId.value||Boolean(initial?.dormitoryId);
  try {
    if (name==='universityId'||name==='dormitoryId') {
      if(floor) floor.value='';
      if(room) room.value='';
      replace(floorId,[],item=>item.label);
      showFloorInput(false);
    }
    if (name==='universityId') {
      if(addDorm) addDorm.disabled=!selected;
      replace(dormitoryId,[],dormitoryName);
      status.textContent=selected?'Загружаются общежития…':'Выберите вуз';
      if(!selected) return;
      const rows=await api('/universities/'+selected+'/dormitories');
      if(!latest()) return;
      replace(dormitoryId,rows,dormitoryName);
      if(initial?.dormitoryId) {
        if(!rows.some(row=>row.id===initial.dormitoryId)) {
          status.textContent='Местоположение изменилось. Обновите страницу перед сохранением.';
          return;
        }
        dormitoryId.value=initial.dormitoryId;
        return await loadDirectory(dormitoryId,current,initial);
      }
      if(submitBlock) submitBlock.disabled=false;
      status.textContent=rows.length?'Общежитие можно не указывать':
        (floorId?'В справочнике пока нет общежитий этого вуза. Можно добавить своё или продолжить без него.':'У вуза пока нет общежитий');
    }
    if (name==='dormitoryId'&&floorId) {
      status.textContent=selected?'Загружаются этажи…':'Общежитие можно не указывать';
      if(selected) {
        const rows=await api('/dormitories/'+selected+'/floors');
        if(!latest()) return;
        replace(floorId,rows,item=>item.label+(item.status==='unverified'?' · Не подтверждено':''));
        if(!dormitoryId.selectedOptions[0]?.hasAttribute('data-floor-range')) {
          floorId.add(new Option('Указать другой этаж','manual'));
          floorId.disabled=false;
        }
        if(initial?.floorId) {
          if(rows.some(row=>row.id===initial.floorId)) floorId.value=initial.floorId;
          else {
            floorId.add(new Option(initial.floor+' · Текущее местоположение',initial.floorId));
            floorId.value=initial.floorId;
          }
        }
        status.textContent='Этаж можно не указывать';
      }
      if(submitBlock) submitBlock.disabled=false;
    }
    if(name==='floorId') showFloorInput(selected==='manual');
    if(blocks&&universityId.value) {
      const params=new URLSearchParams({universityId:universityId.value});
      if(dormitoryId.value) params.set('dormitoryId',dormitoryId.value);
      if(floorId.value&&floorId.value!=='manual') params.set('floorId',floorId.value);
      const rows=await api('/blocks?'+params);
      if(!latest()) return;
      blocks.innerHTML=rows.length?'<h3>Проверенные группы</h3>'+rows.map(item=>`<p>${view.h([groupName(item),item.dormitory,item.floor&&'этаж '+item.floor].filter(Boolean).join(' · '))} ${action('choose-block','Подать заявку',item.id)}</p>`).join(''):'';
    }
  } catch(error) {
    if(latest()) {
      if(error.status===401) return navigate('/login');
      status.textContent=name==='floorId'?'Не удалось загрузить список групп':'Не удалось загрузить справочник';
      retry.hidden=false;
      retry.onclick=()=>void loadDirectory(control,current,initial);
    }
  }
}

async function onClick(event) {
  const button=event.target.closest('button[data-live-action],button[data-action]');
  if (!button||button.disabled) return;
  const {id}=button.dataset;
  const code=button.dataset.liveAction??button.dataset.action;
  try {
    if (code==='password-toggle') {
      const control=document.getElementById(button.getAttribute('aria-controls'));
      const show=control.type==='password';
      control.type=show?'text':'password';
      button.textContent=show?'Скрыть пароль':'Показать пароль';
      return;
    }
    if (code==='auth-mode') return navigate(button.dataset.mode==='register'?'/register':'/login');
    if (code==='forgot-password') return navigate('/forgot-password');
    if (code==='close-dialog') return view.closeDialog();
    if (code==='change-block') {
      await refreshBlock();
      if (!block) return await showBlock();
      return changeBlockDialog();
    }
    if (code==='logout') {await write('/auth/logout'); return navigate('/login');}
    if (code==='resend') {button.disabled=true;await write('/auth/email/resend');return view.toast('Запрос на повторное письмо принят');}
    if (code==='person') {
      const user=await api('/users/by-username/'+encodeURIComponent(id));
      const {h}=view;
      return view.openDialog(user.name,`<div class="live-row">${avatar(user,h)}<p>@${h(user.username)}</p></div>`+
        Object.entries({university:'Вуз',dormitory:'Общежитие',floor:'Этаж',room:'Комната',about:'О себе',interests:'Интересы'})
          .filter(([key])=>user[key]).map(([key,name])=>`<p>${name} · ${h(Array.isArray(user[key])?user[key].join(', '):user[key])}</p>`).join(''));
    }
    if (code==='people-next') return await showPeople(lastPeopleQuery+'&cursor='+id);
    if (code==='chat-person') {const chat=await write('/chats/direct',{peerId:id});return navigate('/app/chats?select='+chat.id);}
    if (code==='invite-person') {await write('/blocks/'+block.id+'/invitations',{inviteeId:id}); return view.toast('Приглашение отправлено');}
    if (code==='room-member') {
      const member=members.find(item=>item.id===id);
      if (!member) return;
      const {h,select}=view;
      return view.openDialog('Назначить комнату','<p>'+h(label(member))+'</p>'+
        select('Комната','roomId',[['','Без комнаты'],...options(rooms,room=>'Комната '+room.label)],member.roomId??'')+
        submit('Сохранить комнату'),'room-member',id);
    }
    if (code==='choose-block') {
      const input=$('[data-live-form=join] [name=blockId]');
      input.value=id;
      input.focus();
      return;
    }
    if (code==='proposal') {
      const owner=button.form,universityId=owner.elements.universityId.value;
      if(!universityId) return;
      proposalOwner=owner;
      const {h,field}=view;
      return view.openDialog('Новое место в справочнике',`<input type="hidden" name="kind" value="dormitory">
        <input type="hidden" name="universityId" value="${h(universityId)}">`+
        field('Название или номер общежития','name','','text','required maxlength="100"')+
        field('Город','city','','text','required maxlength="80"')+field('Улица','street','','text','required maxlength="100"')+
        field('Дом','house','','text','required maxlength="45"')+submit('Добавить общежитие'),'proposal');
    }
    if (code==='propose-university') {
      const {field}=view;
      return view.openDialog('Новое место в справочнике','<input type="hidden" name="kind" value="university">'+
        field('Название вуза','name','','text','required')+field('Город','city','','text','required')+submit('Отправить'),'proposal');
    }
    if (['accept','decline','revoke','approve','reject','leave','archive','remove','transfer'].includes(code)) {
      if (['leave','archive','remove','transfer'].includes(code)) {
        const {accusative}=housingFormat(block.kind);
        const question={leave:'Покинуть '+accusative,archive:'Архивировать '+accusative,
          remove:'Исключить участника из группы',transfer:'Передать роль администратора'}[code];
        if (!confirm(question+'?')) return;
      }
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
      saveTaskHistory();
      await showTasks();
      document.querySelector(`[data-live-action="${code}"]`)?.focus();
      return;
    }
    if (code==='calendar-day') {
      selectedDay=id;
      saveTaskHistory();
      for(const cell of document.querySelectorAll('.live-date')) cell.setAttribute('aria-pressed',String(cell===button));
      $('#live-agenda').outerHTML=calendarAgenda(Object.groupBy(tasks,item=>dateKey(new Date(item.dueAt))));
      return;
    }
    const item=tasks.find(task=>task.id===id);
    if (!item) return;
    if (code==='task-edit') return taskDialog(item);
    if (code==='task-history') {
      const room=block.roomId,membershipId=block.membershipId;
      const history=await api('/tasks/'+id+'/history');
      if (membershipId!==block?.membershipId||room!==block?.roomId) return;
      const names={create:'Создана',edit:'Изменена',status:'Статус изменён',claim:'Назначена',delete:'Удалена','series.generate':'По расписанию',
        'assignee.left':'Исполнитель вышел','assignee.room.changed':'Исполнитель сменил комнату'};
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
    $(`button[data-live-action="task-status"][data-id="${CSS.escape(id)}"]`)?.focus({preventScroll:true});
    view.toast('Изменения сохранены');
  } catch(error) {
    if (error.status===401&&path.startsWith('/app')) return navigate('/login');
    if (error.status===409&&code.startsWith('task-')) {
      await showTasks().catch(()=>{});
    }
    setError(main(),error);
  } finally {button.disabled=false;}
}

async function blockDetails(scope) {
  return scope?Promise.all([
    api('/blocks/'+scope.id+'/members'),
    scope.kind==='room'?[]:api('/blocks/'+scope.id+'/rooms')
  ]):[[],[]];
}
async function refreshBlock() {
  block=await api('/me/block');
  [members,rooms]=await blockDetails(block);
}
function taskRefreshBlocked() {
  return $('#preview-dialog').open||$('.live-menu[open],[data-busy]')||
    document.activeElement?.closest('.live-filters');
}
function clearTaskAccess() {
  taskAccessPending=true;
  taskRevision++;
  tasks=[];
  series=[];
  if ($('#preview-dialog').open) view.closeDialog();
  main().textContent='Обновление доступа…';
}
let needsTaskRefresh=false, scopeRefresh=0;
function refreshTasks(checkOnly=false) {
  const revision=++scopeRefresh;
  needsTaskRefresh||=!checkOnly;
  clearTimeout(refreshTimer);
  refreshTimer=setTimeout(async()=>{
    try {
      const latest=await api('/me/block');
      if (revision!==scopeRefresh) return;
      const accessChanged=changedScope(block,latest);
      if (!accessChanged&&!needsTaskRefresh&&!taskAccessPending) return;
      needsTaskRefresh=false;
      if (!accessChanged&&!taskAccessPending&&taskRefreshBlocked()) {
        taskRefreshDeferred=true;
        return;
      }
      taskRefreshDeferred=false;
      const focused=document.activeElement?.closest('[data-live-action]');
      if (accessChanged&&!taskAccessPending) clearTaskAccess();
      const details=await blockDetails(latest);
      if (revision!==scopeRefresh) return;
      if (latest&&latest.id!==block?.id) socket?.emit('scope:subscribe',latest.id,()=>{});
      if (taskAccessPending) void shell.refreshCounts();
      block=latest;
      [members,rooms]=details;
      taskAccessPending=false;
      await showTasks();
      if (focused&&!focused.isConnected&&document.activeElement===document.body) {
        const {liveAction,id=''}=focused.dataset;
        const replacement=[...main().querySelectorAll('[data-live-action]')].find(control=>
          control.dataset.liveAction===liveAction&&(control.dataset.id??'')===id);
        (replacement??main()).focus({preventScroll:true});
      }
    }
    catch(error) {
      if (revision!==scopeRefresh) return;
      if (error.status===401) return navigate('/login');
      if (taskAccessPending) main().textContent='Не удалось обновить доступ к задачам. Повторяем проверку…';
      else setError(main(),error);
    }
  },150);
}
async function startSocket() {
  if (!block) return;
  void connectRealtime().then(connection=>{
    socket=connection;
    socket.on('connect',()=>{
      if (block) socket.emit('scope:subscribe',block.id,()=>refreshTasks());
      else refreshTasks();
    });
    socket.on('task:event',()=>refreshTasks());
    socket.on('scope:revoked',()=>{clearTaskAccess();refreshTasks();});
    socket.on('platform:event',event=>{
      if (event.type==='room.access') clearTaskAccess();
      if (event.type==='room.access'||event.type==='rooms.changed') refreshTasks();
    });
    socket.on('disconnect',()=>refreshTasks());
  }).catch(()=>{});
  const poll=setInterval(()=>{
    refreshTasks(socket?.connected&&!taskRefreshDeferred);
  },4000);
  window.addEventListener('pageshow',event=>{if(event.persisted) refreshTasks();});
  window.addEventListener('pagehide',event=>{if(!event.persisted){clearInterval(poll);socket?.disconnect();}});
}

export async function mount(components) {
  view=components;
  const stylesheet=document.createElement('link');
  stylesheet.rel='stylesheet';
  stylesheet.href='/client/workspace.css';
  document.head.append(stylesheet);
  mountMenus();
  $('.prototype-badge').hidden=true;
  document.querySelector('footer span')?.replaceChildren('Аккаунты, жильё и общие дела');
  $('.skip-link').addEventListener('click',event=>{event.preventDefault();main().focus();});
  document.querySelectorAll('a.brand').forEach(link=>link.href='/');
  document.title='Dormly';
  try { actor=await session(); }
  catch {
    main().innerHTML='<p role="alert">Не удалось проверить сессию</p><button class="button secondary" type="button">Повторить</button>';
    main().querySelector('button').addEventListener('click',()=>location.reload(),{once:true});
    return;
  }
  if (!path.startsWith('/app')) mountAuthHeader();
  if (path.startsWith('/app')) {
    if (!actor) return navigate('/login');
    if (!actor.emailVerified) return navigate('/verify-email');
    const onExpired=()=>location.replace('/login');
    shell=mountShell({actor,h:view.h,main:main(),onExpired});
    if (path==='/app') {
      if (renderDirectory(main())) return;
      const {mountHome}=await import('./home.js');
      return mountHome({actor,h:view.h,main:main(),shell,onExpired});
    }
    if (path==='/app/tasks'&&new URLSearchParams(location.search).get('mine')==='1') {
      taskFilter.status='active';
      taskFilter.assigneeId=actor.id;
    }
    if (path.startsWith('/app/tasks')&&history.state?.taskFilter) {
      taskFilter=history.state.taskFilter;
      month=history.state.month;
      selectedDay=history.state.selectedDay;
    }
    const dayLink=/^#day-(\d{4}-\d{2}-\d{2})$/.exec(location.hash);
    if (path.endsWith('/calendar')&&dayLink&&Number.isFinite(Date.parse(dayLink[1]))) {
      selectedDay=dayLink[1];
      month=selectedDay.slice(0,7);
    }
  }
  if (['/app/shopping','/app/expenses','/app/chats','/app/events','/app/notifications'].includes(path)) {
    if (!actor?.emailVerified) return navigate('/login');
    await refreshBlock();
    const {mountSocial}=await import('./social.js');
    return mountSocial({view,actor,block,members,main,shell});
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
  await refreshBlock();
  if (path.startsWith('/app/tasks')) {await showTasks();await startSocket();}
  else if (path==='/app/people') await showPeople();
  else if (path==='/app/settings'||path==='/app/profile') await showProfile();
  else {
    await showBlock();
    if (location.hash==='#block-invitations'||new URLSearchParams(location.search).has('select')) $('#block-invitations').focus();
  }
}
