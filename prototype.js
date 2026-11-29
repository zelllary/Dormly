/* Shared Dormly presentation and standalone interactive previews */
(() => {
  'use strict';
  const PREVIEW_KEY = 'dormly.platform-preview.v1';
  const TASK_KEY = 'dormly.tasks.v1';
  const page = document.body.dataset.page;
  const live = document.body.dataset.live === 'true';
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const h = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const uid = () => window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const copy = value => JSON.parse(JSON.stringify(value));
  const owners = ['Аня','Миша','Соня','Дима'];
  const categories = { cleaning:'Уборка', kitchen:'Кухня', shopping:'Покупки', general:'Общие дела' };
  const assets = { cleaning:'cleaning', kitchen:'kitchen', shopping:'shopping', general:'together' };
  const paths = { check:'m5 12 4 4L19 6', plus:'M12 5v14M5 12h14', edit:'m4 16-1 5 5-1L20 8l-4-4L4 16ZM14 6l4 4', trash:'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7M14 10v7', bell:'M6 16V9a6 6 0 0 1 12 0v7l2 3H4l2-3ZM10 22h4', menu:'M4 6h16M4 12h16M4 18h16', close:'m6 6 12 12M18 6 6 18', calendar:'M4 5h16v16H4V5ZM8 2v6M16 2v6M4 10h16', mail:'M3 5h18v14H3V5Zm0 0 9 7 9-7', chat:'M4 4h16v12H9l-5 5V4Z', money:'M3 5h18v14H3V5ZM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z' };
  const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name] || paths.check}"/></svg>`;
  const avatar = i => `assets/portrait-${['anya','misha','sonya','dima'][i % 4]}.svg`;
  const routes = [ ['index','index.html','Главная'],['block','block.html','Мой блок'],['tasks','tasks.html','Задачи'],['shopping','shopping.html','Покупки'],['expenses','expenses.html','Расходы'],['chats','chats.html','Чаты'],['events','events.html','Мероприятия'],['people','people.html','Студенты'],['notifications','notifications.html','Уведомления'],['profile','profile.html','Профиль'],['auth','login.html','Вход'] ];
  const defaults = {
    profile:{ name:'Аня Лисова', username:'anya_lis', email:'anya@example.com', university:'Лесной университет', dorm:'Общежитие «Клён»', floor:'3', room:'3Б', about:'Люблю готовить завтраки, рисовать и собирать друзей на настольные игры', interests:['Рисование','Настолки','Готовка'], avatar:avatar(0), showUniversity:true, showInterests:true, showLocation:false },
    demoSession:false,
    invitations:[{id:'invite-vika',name:'Вика',username:'vika_pr',state:'pending',direction:'outgoing'},{id:'invite-anya',name:'Миша',username:'misha_v',state:'pending',direction:'incoming'}],
    lists:[{id:'weekly',name:'На общую кухню',items:[{id:'tea',name:'Чай с бергамотом',quantity:'1 пачка',owner:'Аня',bought:false},{id:'oats',name:'Овсяное молоко',quantity:'2 литра',owner:'Миша',bought:false},{id:'bread',name:'Хлеб для тостов',quantity:'1 штука',owner:'Соня',bought:true}]},{id:'clean',name:'Для чистоты',items:[{id:'soap',name:'Средство для посуды',quantity:'1 флакон',owner:'Дима',bought:false},{id:'bags',name:'Пакеты для мусора',quantity:'1 рулон',owner:'Миша',bought:false}]}],
    expenses:[{id:'expense-1',title:'Бытовая химия на месяц',amount:120000,payer:'Аня',participants:owners,shares:[30000,30000,30000,30000],date:'2026-11-18',category:'Для дома',settled:[]},{id:'expense-2',title:'Продукты для общего ужина',amount:86000,payer:'Миша',participants:['Аня','Миша','Соня'],shares:[28667,28667,28666],date:'2026-11-17',category:'Продукты',settled:[]}],
    chats:[{id:'block',name:'Наш блок 3Б',kind:'Групповой чат · 4 соседа',avatar:'assets/together.svg',messages:[{id:'m1',author:'Миша',body:'Кто за общий ужин в пятницу? Я могу приготовить пасту',time:'18:20',own:false},{id:'m2',author:'Соня',body:'Я за! Запишу продукты в наш список',time:'18:24',own:false},{id:'m3',author:'Аня',body:'А я возьму на себя салат',time:'18:26',own:true}]},{id:'misha',name:'Миша Ветров',kind:'Личная переписка · пример',avatar:avatar(1),messages:[{id:'m4',author:'Миша',body:'Привет! Оставил книгу на общей полке, забирай, когда удобно',time:'12:10',own:false}]},{id:'dorm',name:'Общежитие «Клён»',kind:'Чат общежития · пример',avatar:'assets/dorm-world.svg',messages:[{id:'m5',author:'Лера',body:'В воскресенье собираемся во дворе поиграть в бадминтон — присоединяйтесь',time:'16:45',own:false}]},{id:'floor',name:'Третий этаж',kind:'Чат этажа · пример',avatar:'assets/cleaning.svg',messages:[{id:'m6',author:'Дима',body:'На подоконнике у кухни появился новый цветок — не забывайте про него',time:'09:15',own:false}]}],
    events:[{id:'boardgames',title:'Вечер без «ещё одну партию»',description:'Достаём любимые настолки, завариваем чай и знакомимся с соседями',date:'2026-11-22',time:'19:00',place:'Общая гостиная',category:'Настолки',capacity:8,attendees:5,joined:false,image:'together',color:'sage'},{id:'dinner',title:'Готовим вместе',description:'Печём яблочный пирог и делимся рецептами, которые напоминают о доме',date:'2026-11-24',time:'18:30',place:'Кухня третьего этажа',category:'Готовка',capacity:6,attendees:3,joined:true,image:'kitchen',color:'coral'},{id:'walk',title:'Маленькая прогулка',description:'Знакомые дорожки, термос какао и час разговоров без спешки',date:'2026-11-28',time:'12:00',place:'У входа в студенческий парк',category:'Прогулки',capacity:12,attendees:4,joined:false,image:'shopping',color:'blue'}],
    notices:[{id:'n1',title:'Тебе поручили кухню',body:'В списке общих дел появилась задача «Убрать кухню»',type:'tasks',date:'Сегодня, 10:30',read:false,href:'tasks.html'},{id:'n2',title:'На кухне будет вкусно',body:'Скоро встреча «Готовим вместе» — ты в списке участников',type:'events',date:'Сегодня, 09:10',read:false,href:'events.html'},{id:'n3',title:'Обновился список покупок',body:'Миша добавил овсяное молоко в список «На общую кухню»',type:'shopping',date:'Вчера, 18:40',read:true,href:'shopping.html'},{id:'n4',title:'Приглашение от соседа',body:'Миша приглашает тебя в группу блока — посмотри приглашение',type:'block',date:'Вчера, 16:00',read:false,href:'block.html#invitations'}],
    noticeSettings:{tasks:true,events:true,chats:true,shopping:true,expenses:true,block:true}
  };
  let state = copy(defaults), canPersist = true, taskWritable = true;
  let taskItems = [ {id:'demo-1',title:'Убрать кухню',owner:'Аня',done:false,due:'2026-11-20'}, {id:'demo-2',title:'Вынести мусор',owner:'Миша',done:false,due:'2026-11-19'}, {id:'demo-3',title:'Помыть пол в коридоре',owner:'Соня',done:false,due:'2026-11-21'}, {id:'demo-4',title:'Протереть общий стол',owner:'Дима',done:true,due:'2026-11-18'} ];
  if (!live) try {
    const raw = localStorage.getItem(PREVIEW_KEY);
    if (raw !== null) {
      const saved = JSON.parse(raw);
      if (!saved || !saved.profile || !['lists','expenses','chats','events','notices','invitations'].every(key => Array.isArray(saved[key]))) throw Error('Invalid preview data');
      state = { ...copy(defaults), ...saved, profile:{...defaults.profile,...saved.profile}, noticeSettings:{...defaults.noticeSettings,...saved.noticeSettings} };
    }
  } catch { canPersist = false; }
  if (!live) try {
    const raw = localStorage.getItem(TASK_KEY);
    if (raw !== null) {
      const saved = JSON.parse(raw);
      if (!Array.isArray(saved) || !saved.every(t => t && typeof t.id === 'string' && typeof t.title === 'string' && t.title.trim().length>0 && t.title.trim().length<=80 && owners.includes(t.owner) && typeof t.done === 'boolean') || new Set(saved.map(t=>t.id)).size!==saved.length) throw Error('Invalid tasks');
      taskItems = saved;
    }
  } catch { taskWritable = false; }
  let taskStatus='all', taskCategory='all', taskOwner='all', taskView='list', taskSearch='', selectedList=state.lists[0]?.id, selectedChat='block', eventCategory='Все', noticeFilter='all';
  selectedChat=new URLSearchParams(location.search).get('chat')||'block';
  const initialToday = new Date();
  let calendarDate=new Date(initialToday.getFullYear(),initialToday.getMonth(),1), returnFocus, toastTimer;
  const money = cents => new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:cents%100?2:0}).format(cents/100);
  const dateText = (date,options={day:'numeric',month:'long'}) => date ? new Intl.DateTimeFormat('ru-RU',options).format(new Date(`${date}T12:00:00`)).replace(/\.$/,'') : 'Без срока';
  const inferCategory = title => /куп|покуп|магазин|продукт/i.test(title)?'shopping':/кухн|посуд|стол|готов|чай/i.test(title)?'kitchen':/мусор|вынести|убра|убор|пол|мыть|помы|чист/i.test(title)?'cleaning':'general';
  const taskCat = task => categories[task.category] ? task.category : inferCategory(task.title);
  const people = [ {id:'misha',name:'Миша Ветров',username:'misha_v',university:'Лесной университет',interests:['Готовка','Кино'],about:'Умею готовить пасту на весь блок и всегда рад хорошему кино',portrait:1}, {id:'sonya',name:'Соня Миронова',username:'sonya_m',university:'Академия искусств',interests:['Рисование','Настолки'],about:'Собираю открытки, рисую в скетчбуке и ищу компанию для выставок',portrait:2}, {id:'dima',name:'Дима Орлов',username:'dima_orl',university:'Лесной университет',interests:['Спорт','Музыка'],about:'Гитара, утренние пробежки и чай после длинного дня',portrait:3}, {id:'vika',name:'Вика Полянская',username:'vika_pr',university:'Городской университет',interests:['Настолки','Кино'],about:'Придумываю маленькие события и ищу людей для больших разговоров',portrait:0}, {id:'lesha',name:'Лёша Соколов',username:'lesha_s',university:'Технический университет',interests:['Спорт','Настолки'],about:'После пар выбираюсь на прогулки и учусь играть в шахматы',portrait:1}, {id:'lera',name:'Лера Рябинина',username:'lera_rya',university:'Академия искусств',interests:['Рисование','Музыка'],about:'Люблю бумажные книги, уютные комнаты и музыку на виниле',portrait:2} ];
  const pageMeta={profile:['МОЯ СТРАНИЧКА','Здесь немного обо мне','Место для твоих интересов, историй и маленьких планов','together'],people:['СВОИ ЛЮДИ ЕЩЁ НАЙДУТСЯ','Давай знакомиться','Соседи по интересам бывают и в другом общежитии','together'],block:['ЧЕТЫРЕ СОСЕДА — ОДНА КОМАНДА','Наш маленький блок','Общие привычки, договорённости и место, где хорошо вместе','dorm-world'],tasks:['ПО ЧУТЬ-ЧУТЬ КАЖДЫЙ ДЕНЬ','Наши общие дела','Договоримся, кто за что отвечает — и оставим время на жизнь','cleaning'],shopping:['НЕ ЗАБЫТЬ САМОЕ НУЖНОЕ','За покупками вместе','Чай, хлеб и ещё пара вещей для общего уюта','shopping'],expenses:['ВСЁ ПО-ЧЕСТНОМУ','Общая копилка','Записываем расходы, делим заботы и помним, кто за что заплатил','kitchen'],chats:['РАЗГОВОРЫ МЕЖДУ ДЕЛОМ','Давай поговорим','Общие планы и маленькие сообщения, которые сближают','together'],events:['ПОСЛЕ ПАР НАЧИНАЕТСЯ ЖИЗНЬ','Повод собраться','Небольшие события для большой студенческой истории','kitchen'],notifications:['ВАЖНОЕ — РЯДОМ','Записки для тебя','Ничего лишнего — только то, о чём стоит вспомнить','together']};
  function persist() {
    if (!canPersist) { storageWarning();return; }
    try { localStorage.setItem(PREVIEW_KEY,JSON.stringify(state)); } catch { storageWarning(); }
  }
  function saveTasks() {
    if (!taskWritable) { storageWarning();return; }
    try { localStorage.setItem(TASK_KEY,JSON.stringify(taskItems)); } catch { storageWarning(); }
  }
  function storageWarning() { const node=$('#prototype-storage-warning');if(node)node.hidden=false; }
  function toast(message) { clearTimeout(toastTimer);$('#prototype-toast').textContent=message;$('#prototype-toast').classList.add('visible');toastTimer=setTimeout(()=>$('#prototype-toast').classList.remove('visible'),3800); }
  function empty(title,text,image='together') { return `<div class="empty-state"><img src="assets/${image}.svg" alt="" width="110" height="85"><h3>${h(title)}</h3><p>${h(text)}</p></div>`; }
  function field(label,name,value='',type='text',extra='',help='') {return `<div><label for="field-${name}">${h(label)}</label><input id="field-${name}" name="${name}" type="${type}" value="${h(value)}" ${extra}>${help?`<p class="field-help" id="help-${name}">${h(help)}</p>`:''}<p class="field-error" id="error-${name}" aria-live="polite"></p></div>`;}
  function select(label,name,options,value='',extra='') {return `<div><label for="field-${name}">${h(label)}</label><select id="field-${name}" name="${name}" ${extra}>${options.map(o=>{const v=typeof o==='string'?o:o[0],text=typeof o==='string'?o:o[1];return `<option value="${h(v)}"${v===value?' selected':''}>${h(text)}</option>`;}).join('')}</select><p class="field-error" id="error-${name}" aria-live="polite"></p></div>`;}
  function intro() { const m=pageMeta[page];return `<section class="page-intro"><div><p class="eyebrow">${m[0]}</p><h1>${m[1]}</h1><p>${m[2]}</p></div><img src="assets/${m[3]}.svg" alt="" width="190" height="150"></section>`; }
  function shell() {
    const userLabel=live?'Загрузка…':state.profile.name.split(' ')[0];
    const userIcon=live?'':`<img class="tiny-avatar" src="${h(state.profile.avatar)}" alt="" width="36" height="36">`;
    document.body.innerHTML=`<a class="skip-link" href="#prototype-main">К содержимому</a><header class="header"><a class="brand" href="index.html" aria-label="Dormly — главная"><svg viewBox="0 0 45 48" fill="none" aria-hidden="true"><path d="m5 24 17-18 18 17-2 22-31-1Z" fill="#B9D6C6" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="m1 24 21-22 22 22M18 44V29h9v15M12 20h5m11 0h5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>Dormly</a><p class="header-note">Общие дела, свои люди</p><span class="block-label">${live?'Dormly':'Блок 3Б <span>пример</span>'}</span><a class="profile-chip" href="profile.html">${userIcon}<span>${h(userLabel)}</span></a></header><nav class="prototype-nav" aria-label="Разделы Dormly"><button class="mobile-nav-toggle" id="mobile-nav-toggle" aria-expanded="false" aria-controls="preview-navigation">Все разделы ${icon('menu')}</button><ul class="nav-links" id="preview-navigation">${routes.map(([id,url,label])=>`<li><a href="${url}"${id===page?' aria-current="page"':''}>${label}</a></li>`).join('')}</ul></nav><div class="prototype-badge"${live?' hidden':''}><strong>Интерактивный прототип</strong><span>Вымышленные примеры · Изменения только в этом браузере · Без сервера</span></div><p class="prototype-storage-warning" id="prototype-storage-warning" role="alert" hidden>Не удалось сохранить данные в браузере — изменения могут потеряться после обновления, прежние записи не удалены</p><main id="prototype-main" class="proto-main" tabindex="-1"></main><footer class="page-width"><a class="brand" href="index.html">Dormly</a><p>Уют — это когда вместе</p><span>Макет для согласования интерфейса<br>Не настоящие аккаунты и переписки</span></footer><div id="prototype-toast" class="notice" role="status" aria-live="polite" aria-atomic="true"></div><dialog id="preview-dialog" aria-labelledby="preview-dialog-title"></dialog>`;
    if (live) {
      $('.prototype-nav').hidden = true;
      $('#preview-navigation').replaceChildren();
      document.querySelectorAll('a.brand').forEach(link => link.href = '/');
      $('.profile-chip').href = '/login';
    }
    if(!canPersist||!taskWritable)storageWarning();
    $('#mobile-nav-toggle').addEventListener('click',()=>{const open=$('#mobile-nav-toggle').getAttribute('aria-expanded')!=='true';$('#mobile-nav-toggle').setAttribute('aria-expanded',String(open));$('#preview-navigation').classList.toggle('is-open',open);});
    $('#preview-dialog').addEventListener('close',()=>{const node=returnFocus?.isConnected?returnFocus:$('#prototype-main');node.focus();});
  }
  function renderPage() {
    const views={auth:authView,profile:profileView,people:peopleView,block:blockView,tasks:tasksView,shopping:shoppingView,expenses:expensesView,chats:chatsView,events:eventsView,notifications:notificationsView};
    $('#prototype-main').innerHTML=(page==='auth'?'':intro())+views[page]();
    if(page==='people')filterPeople();
    if(page==='chats')scrollMessages();
  }
  function openDialog(title,body,kind='none',id='') {
    returnFocus=document.activeElement;
    const dialog=$('#preview-dialog');
    dialog.innerHTML=`<form class="proto-form" data-form="${kind}" data-id="${h(id)}" novalidate><div class="dialog-heading"><div><p class="eyebrow">МАЛЕНЬКАЯ ДОГОВОРЁННОСТЬ</p><h2 id="preview-dialog-title">${h(title)}</h2></div><button class="close" type="button" data-action="close-dialog" aria-label="Закрыть форму">×</button></div>${body}<p class="form-error" role="alert"></p></form>`;
    dialog.showModal();
    const first=dialog.querySelector('input:not([type=checkbox]),select,textarea')||dialog.querySelector('button');first?.focus();
  }
  function closeDialog() {$('#preview-dialog').close();}
  const actions = (submit='Сохранить') => `<div class="form-actions"><button class="button primary" type="submit">${submit}</button><button class="button secondary" type="button" data-action="close-dialog">Отмена</button></div>`;
  function fail(form,message,name) { const node=name?form.querySelector(`#error-${name}`):null;(node||form.querySelector('.form-error')).textContent=message;if(name){const input=form.elements[name];input?.setAttribute('aria-invalid','true');input?.focus();}return false; }
  function validForm(form) {
    form.querySelectorAll('.field-error,.form-error').forEach(n=>n.textContent='');form.querySelectorAll('[aria-invalid]').forEach(n=>n.removeAttribute('aria-invalid'));
    for(const input of form.querySelectorAll('[required]')) {
      if(!input.value.trim())return fail(form,'Заполните это поле',input.name);
      if(input.type==='email'&&!input.validity.valid)return fail(form,'Введите корректный email',input.name);
    }
    return true;
  }
  function authView(registration=location.hash==='#register'||(!location.hash&&document.body.dataset.authmode==='register')) {
    return `<div class="auth-layout"><section class="auth-story"><p class="eyebrow">ЗДЕСЬ НАЧИНАЕТСЯ ТВОЙ УЮТ</p><h1>Добро пожаловать<br>в свой маленький мир</h1><img src="assets/dorm-world.svg" width="550" height="235" alt="Уютное рисованное общежитие"><p>Общие дела, тёплые разговоры и люди, с которыми хорошо рядом</p><a class="proto-link" href="block.html">Посмотреть прототип без входа</a></section><section class="paper-panel auth-card"><div class="tabs" role="group" aria-label="Вход или регистрация"><button data-action="auth-mode" data-mode="login" aria-pressed="${!registration}">Войти</button><button data-action="auth-mode" data-mode="register" aria-pressed="${registration}">Создать аккаунт</button></div><h2>${registration?'Давай знакомиться':'Снова дома'}</h2><p class="small muted">${registration?'Четыре поля — и можно осмотреться':'Рады видеть тебя в Dormly'}</p><form class="proto-form" data-form="auth" data-mode="${registration?'register':'login'}" novalidate>${registration?field('Имя','name','','text','required autocomplete="given-name"')+field('Username','username','','text','required placeholder="vika_pr" autocomplete="username"'):''}${field('Email','email','','email','required placeholder="student@example.com" autocomplete="off"')}${field(live?'Пароль':'Пароль для макета','password','','password',live?(registration?'required autocomplete="new-password" minlength="15" maxlength="256"':'required autocomplete="current-password" maxlength="256"'):'required autocomplete="off" placeholder="Любой пробный пароль от 8 символов"')}${live?registration?'<p class="field-help">От 15 до 128 символов</p>':'':'<p class="field-help">Это только прототип — не вводи настоящий пароль<br>Пароли не сохраняются, письма не отправляются</p>'}<p class="form-error" role="alert"></p><button class="button primary" type="submit">${live?(registration?'Зарегистрироваться':'Войти'):(registration?'Попробовать регистрацию':'Попробовать вход')}</button>${!registration?'<button class="text-button" type="button" data-action="forgot-password">Не помню пароль</button>':''}</form></section></div>`;
  }
  function profileView() {
    const p=state.profile;
    return `<section class="profile-cover"><img src="${h(p.avatar)}" alt="Аватар ${h(p.name)}" width="130" height="130"><div><span class="pill green">Мой профиль · пример</span><h2>${h(p.name)}</h2><p>@${h(p.username)}</p><p>${h(p.university||'Вуз пока не указан')}</p></div><button class="button primary" data-action="edit-profile">Редактировать профиль</button><img class="cover-art" src="assets/together.svg" alt="" width="180" height="140"></section><div class="proto-columns section-gap"><section class="paper-panel"><h2>Немного обо мне</h2><p>${h(p.about||'Здесь можно рассказать о себе')}</p><div class="pills">${p.interests.map(i=>`<span class="pill">${h(i)}</span>`).join('')}</div><dl class="detail-list section-gap"><dt>Вуз</dt><dd>${h(p.university||'Не указан')}</dd><dt>Общежитие</dt><dd>${h(p.dorm||'Не указано')}</dd><dt>Этаж и блок</dt><dd>${h(p.floor||'—')} этаж · ${h(p.room||'—')}</dd><dt>Email</dt><dd>${h(p.email)}<br><span class="small muted">Виден только в собственном кабинете</span></dd></dl><div class="profile-links section-gap"><a class="button secondary" href="tasks.html">Мои дела</a><a class="button secondary" href="events.html">Мои встречи</a><a class="button secondary" href="block.html#invitations">Приглашения</a></div></section><div><section class="paper-panel sand paper-pin" id="privacy"><h2>Личное — твоё</h2><p>Выбери, какие поля показать в публичном макете профиля</p><form class="proto-form" data-form="privacy"><label class="checkbox-line"><input type="checkbox" name="showUniversity" ${p.showUniversity?'checked':''}>Показывать вуз</label><label class="checkbox-line"><input type="checkbox" name="showInterests" ${p.showInterests?'checked':''}>Показывать интересы</label><label class="checkbox-line"><input type="checkbox" name="showLocation" ${p.showLocation?'checked':''}>Показывать общежитие, этаж и блок</label><button class="button secondary" type="submit">Сохранить видимость</button></form><button class="text-button" data-action="my-public-profile">Посмотреть публичный профиль</button></section><section class="paper-panel section-gap"><h3>Настройки аккаунта</h3><p>Здесь можно посмотреть форму смены пароля — настоящего аккаунта пока нет</p><button class="text-button" data-action="change-password">Изменить пароль</button><br><button class="text-button" data-action="demo-logout">Завершить демосеанс</button></section></div></div>`;
  }
  function editProfile() {
    const p=state.profile;
    openDialog('Твоя страничка',`<div class="form-grid">${field('Имя','name',p.name,'text','required')}${field('Username','username',p.username,'text','required')}${field('Вуз','university',p.university)}${field('Общежитие','dorm',p.dorm)}${field('Этаж','floor',p.floor)}${field('Блок или комната','room',p.room)}<div class="full">${field('Интересы через запятую','interests',p.interests.join(', '))}</div><div class="full"><label for="field-about">О себе</label><textarea id="field-about" name="about" maxlength="600">${h(p.about)}</textarea></div><div class="full"><label for="field-avatar">Новый аватар</label><input id="field-avatar" type="file" name="avatar" accept="image/png,image/jpeg,image/webp"><p class="field-help">PNG, JPEG или WebP до 1 МБ · Изображение остаётся в этом браузере</p></div></div>${actions()}`,'profile');
  }
  function peopleView() {
    const universities=[...new Set(people.map(p=>p.university))];
    const interests=[...new Set(people.flatMap(p=>p.interests))];
    return `<section class="paper-panel"><form class="proto-form search-form" data-form="search"><div><label for="people-query">Имя или username</label><input id="people-query" type="search" placeholder="Например, Вика или @vika_pr" autocomplete="off"></div><div><label for="people-university">Вуз</label><select id="people-university"><option value="">Все вузы</option>${universities.map(u=>`<option>${h(u)}</option>`).join('')}</select></div><div><label for="people-interest">Интерес</label><select id="people-interest"><option value="">Любой интерес</option>${interests.map(i=>`<option>${h(i)}</option>`).join('')}</select></div></form></section><div class="proto-toolbar section-gap"><p id="people-count" role="status"></p><button class="text-button" data-action="reset-people">Сбросить фильтры</button></div><div id="people-grid" class="people-grid"></div><p class="field-help section-gap">Все карточки — вымышленные примеры · Email и точное проживание в публичном профиле не показываются</p>`;
  }
  function filterPeople() {
    const q=$('#people-query').value.trim().toLocaleLowerCase('ru').replace(/^@/,'');
    const uni=$('#people-university').value, interest=$('#people-interest').value;
    const result=people.filter(p=>(!q||`${p.name} ${p.username}`.toLocaleLowerCase('ru').includes(q))&&(!uni||p.university===uni)&&(!interest||p.interests.includes(interest)));
    $('#people-count').textContent=`Найдено студентов: ${result.length}`;
    $('#people-grid').innerHTML=result.length?result.map(p=>`<article class="paper-panel person-card"><div class="person-top"><img class="person-avatar" src="${avatar(p.portrait)}" alt="" width="72" height="72"><div><h3>${h(p.name)}</h3><p class="username">@${h(p.username)}</p></div></div><span class="pill blue">${h(p.university)}</span><p class="person-bio">${h(p.about)}</p><div class="pills">${p.interests.map(i=>`<span class="pill">${h(i)}</span>`).join('')}</div><div class="form-actions"><button class="button secondary" data-action="public-profile" data-id="${p.id}">Профиль</button><button class="button primary" data-action="start-chat" data-id="${p.id}">Написать</button></div></article>`).join(''):empty('Пока никого не нашли','Попробуй другое имя или убери один из фильтров');
  }
  function publicProfile(person,self=false) {
    const p=self?state.profile:person;
    const uni=!self||p.showUniversity, interests=!self||p.showInterests;
    openDialog('Знакомься, твой человек',`<div class="public-profile"><img class="person-avatar" src="${h(self?p.avatar:avatar(p.portrait))}" alt="" width="110" height="110"><h3>${h(p.name)}</h3><p class="muted">@${h(p.username)}</p>${uni&&p.university?`<span class="pill blue">${h(p.university)}</span>`:''}<p>${h(p.about)}</p>${interests?`<div class="pills">${p.interests.map(i=>`<span class="pill">${h(i)}</span>`).join('')}</div>`:''}${self&&p.showLocation?`<p>${h(p.dorm)} · ${h(p.floor)} этаж · ${h(p.room)}</p>`:''}<p class="field-help">Вымышленный пример публичного профиля</p>${!self?`<div class="form-actions"><button type="button" class="button primary" data-action="start-chat" data-id="${p.id}">Начать переписку</button><button type="button" class="button secondary" data-action="invite-person" data-id="${p.id}">Пригласить в блок</button></div>`:''}</div>`);
  }
  function blockView() {
    const active=taskItems.filter(t=>!t.done);
    return `<section class="profile-cover"><img src="assets/dorm-world.svg" alt="" width="130" height="130"><div><span class="pill green">Вымышленный блок</span><h2>Блок 3Б · наш дом</h2><p>Лесной университет · общежитие «Клён» · третий этаж</p><div class="demo-stat-row"><span><strong>4</strong>соседа</span><span><strong>${active.length}</strong>активных дел</span><span><strong>${state.events.filter(e=>e.joined).length}</strong>общих встреч</span></div></div><a class="button primary" href="tasks.html">К общим делам</a></section><div class="proto-columns section-gap"><div><section class="paper-panel"><div class="proto-toolbar"><h2>Наша команда</h2><button class="button secondary" data-action="invite-form">Пригласить соседа</button></div>${owners.map((name,i)=>`<div class="resident-row"><img src="${avatar(i)}" alt="" width="44" height="44"><div><strong>${name}</strong><small>${['Любит рисовать','Готовит лучшую пасту','Знает все настолки','Играет на гитаре'][i]}</small></div><span class="pill ${i===0?'green':''}">${i===0?'Демоадминистратор':'Сосед'}</span></div>`).join('')}</section><section class="paper-panel section-gap"><div class="proto-toolbar"><h2>Ближайшие дела</h2><a class="proto-link" href="tasks.html">Все задачи</a></div>${active.length?active.slice(0,3).map(t=>`<div class="resident-row"><span class="pill">${h(categories[taskCat(t)])}</span><div><strong>${h(t.title)}</strong><small>${h(t.owner)} · ${dateText(t.due)}</small></div></div>`).join(''):empty('Всё сделали','Можно выдохнуть и придумать что-нибудь приятное','cleaning')}</section></div><div><section class="paper-panel sand paper-pin" id="invitations"><h2>Открытка соседу</h2><p>Приглашения здесь показывают сценарий — настоящим людям они не отправляются</p>${state.invitations.length?state.invitations.map(i=>`<div class="invite-card"><strong>${h(i.name)}</strong><p>@${h(i.username)} · ${i.direction==='incoming'?'Приглашает в блок':'Приглашение соседу'}</p><span class="pill ${i.state==='accepted'?'green':''}">${({pending:'Ожидает ответа',accepted:'Принято в макете',declined:'Отклонено',revoked:'Отозвано'})[i.state]}</span>${i.state==='pending'?`<div class="form-actions">${i.direction==='incoming'?`<button class="button primary" data-action="invite-state" data-id="${h(i.id)}" data-state="accepted">Принять</button><button class="text-button" data-action="invite-state" data-id="${h(i.id)}" data-state="declined">Не сейчас</button>`:`<button class="text-button" data-action="invite-state" data-id="${h(i.id)}" data-state="revoked">Отозвать</button>`}</div>`:''}</div>`).join(''):empty('Здесь пока тихо','Пригласи вымышленного соседа, чтобы посмотреть сценарий')}</section><section class="paper-panel blue section-gap"><img class="shopping-illustration" src="assets/cleaning.svg" alt="" width="150" height="115"><h2>Дежурим без путаницы</h2><p>Уборка, готовка и другие заботы — в одном календаре</p><a class="button secondary" href="tasks.html#calendar">Календарь дежурств</a></section></div></div>`;
  }
  function tasksView() {
    if(location.hash==='#calendar')taskView='calendar';
    let list=taskItems.filter(t=>(taskStatus==='all'||(taskStatus==='done'?t.done:!t.done))&&(taskCategory==='all'||taskCat(t)===taskCategory)&&(taskOwner==='all'||(t.assignees||[t.owner]).includes(taskOwner))&&(!taskSearch||t.title.toLocaleLowerCase('ru').includes(taskSearch.toLocaleLowerCase('ru'))));
    return `<div class="proto-toolbar"><p>Те же задачи, что и на главной · ${taskItems.length} в блоке</p><button class="button primary" data-action="new-task">${icon('plus')}Добавить задачу</button></div><div class="tabs" role="group" aria-label="Вид задач"><button data-action="task-view" data-view="list" aria-pressed="${taskView==='list'}">Список дел</button><button data-action="task-view" data-view="calendar" aria-pressed="${taskView==='calendar'}">Календарь дежурств</button></div>${taskView==='calendar'?calendarView():`<section class="paper-panel"><div class="task-filters proto-form">${select('Статус','task-status',[['all','Все дела'],['active','Активные'],['done','Выполненные']],taskStatus)}${select('Категория','task-category',[['all','Все категории'],...Object.entries(categories)],taskCategory)}${select('Ответственный','task-owner',[['all','Все соседи'],...owners],taskOwner)}</div><p class="small muted" role="status">Показано задач: ${list.length}</p><div class="proto-task-list">${list.length?list.map(taskCard).join(''):empty('Здесь пока нет дел','Выбери другой фильтр или добавь первую задачу','cleaning')}</div>${list.length?'':'<button class="text-button" data-action="reset-tasks">Показать все задачи</button>'}</section>`}<div class="paper-panel sage section-gap"><h3>Твои договорённости остаются с тобой</h3><p>Названия и статусы сохраняются в прежнем локальном списке главной страницы · Это данные одного браузера, а не общая база студентов</p></div>`;
  }
  function taskCard(t) {
    return `<article class="proto-task ${t.done?'is-done':''}"><button class="task-check" data-action="toggle-task" data-id="${h(t.id)}" aria-pressed="${t.done}" aria-label="${t.done?'Вернуть в активные':'Отметить выполненной'}: ${h(t.title)}">${t.done?icon('check'):''}</button><div><h3>${h(t.title)}</h3><p>Ответственные: ${h((t.assignees||[t.owner]).join(', '))}</p><div class="task-meta"><span class="pill ${t.done?'green':''}">${t.done?'Выполнена':'Активна'}</span><span class="pill">${h(categories[taskCat(t)])}</span><span class="pill blue">${dateText(t.due)}</span></div></div><div class="row-actions"><button class="icon-button" data-action="edit-task" data-id="${h(t.id)}" aria-label="Редактировать: ${h(t.title)}">${icon('edit')}</button><button class="icon-button danger" data-action="delete-task" data-id="${h(t.id)}" aria-label="Удалить: ${h(t.title)}">${icon('trash')}</button></div></article>`;
  }
  function taskForm(id) {
    const t=taskItems.find(t=>t.id===id),selected=t?.assignees||[t?.owner||'Аня'];
    openDialog(t?'Договоримся по-новому':'Новое общее дело',`${field('Название задачи','title',t?.title||'','text','required placeholder="Например, помыть посуду"')}${select('Категория','category',Object.entries(categories),t?taskCat(t):'general')}<fieldset class="checkbox-group"><legend>Ответственные — выбери хотя бы одного</legend>${owners.map((n,i)=>`<label class="checkbox-line"><input type="checkbox" name="assignees" value="${n}" ${selected.includes(n)?'checked':''}>${n}</label>`).join('')}</fieldset>${field('Срок выполнения','due',t?.due||'','date')}<p class="field-help">Срок и несколько исполнителей доступны в этом макете · На главной останется первый ответственный</p>${actions(t?'Сохранить изменения':'Создать задачу')}`,'task',id||'');
  }
  function calendarView() {
    const today = new Date();
    const todayKey = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
    const year=calendarDate.getFullYear(),month=calendarDate.getMonth(),first=new Date(year,month,1),offset=(first.getDay()+6)%7,days=new Date(year,month+1,0).getDate();
    const monthLabel=`${new Intl.DateTimeFormat('ru-RU',{month:'long'}).format(calendarDate)} ${year}`;
    const cells=[];
    for(let i=0;i<Math.ceil((offset+days)/7)*7;i++) {
      const day=i-offset+1,outside=day<1||day>days,date=`${year}-${String(month+1).padStart(2,'0')}-${String(day).padStart(2,'0')}`,items=outside?[]:taskItems.filter(t=>t.due===date);
      cells.push(`<div class="calendar-cell${outside?' outside':''}${!outside&&date===todayKey?' today':''}"><span>${outside?'':day}</span>${items.map(t=>`<button class="calendar-task" data-action="edit-task" data-id="${h(t.id)}" aria-label="${h(t.title)}, ${dateText(date)}">${h(t.title)}</button>`).join('')}</div>`);
    }
    const agenda=taskItems.filter(t=>t.due&&Number(t.due.slice(0,4))===year&&Number(t.due.slice(5,7))===month+1).sort((a,b)=>a.due.localeCompare(b.due));
    return `<section class="paper-panel"><div class="calendar-heading"><button class="icon-button" data-action="calendar-prev" aria-label="Предыдущий месяц">‹</button><h3>${h(monthLabel)}</h3><button class="icon-button" data-action="calendar-next" aria-label="Следующий месяц">›</button></div><div class="calendar-grid" aria-label="Календарь задач">${['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(d=>`<div class="calendar-day-name">${d}</div>`).join('')}${cells.join('')}</div><div class="calendar-agenda"><h3>Дежурства в этом месяце</h3>${agenda.length?agenda.map(t=>`<div class="agenda-row"><span class="agenda-date">${dateText(t.due,{day:'numeric',month:'short'})}</span><div><strong>${h(t.title)}</strong><p class="small muted">${h((t.assignees||[t.owner]).join(', '))} · ${h(categories[taskCat(t)])}</p></div></div>`).join(''):'<p class="muted small">Пока нет задач со сроком в этом месяце — добавь дату в форме задачи</p>'}</div></section>`;
  }
  function shoppingView() {
    const list=state.lists.find(l=>l.id===selectedList)||state.lists[0];selectedList=list?.id;
    const bought=list?.items.filter(i=>i.bought).length||0;
    return `<div class="proto-toolbar"><p>Один список — меньше забытых мелочей</p><button class="button primary" data-action="new-shopping-list">${icon('plus')}Новый список</button></div><div class="list-tabs" role="group" aria-label="Общие списки">${state.lists.map(l=>`<button data-action="select-list" data-id="${h(l.id)}" aria-pressed="${l.id===selectedList}">${h(l.name)} <span class="small">${l.items.length}</span></button>`).join('')}</div>${list?`<div class="proto-columns"><section class="paper-panel"><div class="proto-toolbar"><h2>${h(list.name)}</h2><button class="button secondary" data-action="new-shopping-item">Добавить товар</button></div>${list.items.length?list.items.map(i=>`<article class="shopping-item ${i.bought?'bought':''}"><button class="task-check" data-action="toggle-shopping-item" data-id="${h(i.id)}" aria-pressed="${i.bought}" aria-label="${i.bought?'Вернуть в покупки':'Отметить купленным'}: ${h(i.name)}">${i.bought?icon('check'):''}</button><div><h3>${h(i.name)}</h3><p>${h(i.quantity)} · Ответственный: ${h(i.owner)}</p>${i.changedBy?`<p class="field-help">Изменено: ${h(i.changedBy)}</p>`:''}</div><div class="row-actions"><button class="icon-button" data-action="edit-shopping-item" data-id="${h(i.id)}" aria-label="Редактировать: ${h(i.name)}">${icon('edit')}</button><button class="icon-button danger" data-action="delete-shopping-item" data-id="${h(i.id)}" aria-label="Удалить: ${h(i.name)}">${icon('trash')}</button></div></article>`).join(''):empty('Список ждёт первых покупок','Добавь чай, продукты или что-нибудь для дома','shopping')}</section><aside class="paper-panel blue paper-pin"><img class="shopping-illustration" src="assets/shopping.svg" alt="" width="150" height="115"><h2>Всё по списку</h2><p>Куплено ${bought} из ${list.items.length}</p><progress max="${Math.max(1,list.items.length)}" value="${bought}" aria-label="Куплено товаров"></progress><p>Список помогает договориться, кто зайдёт в магазин</p><a class="proto-link" href="expenses.html">Записать общий расход</a><p class="field-help">Покупка не создаёт расход автоматически</p></aside></div>`:empty('Начнём с чистого листа','Создай общий список покупок','shopping')}`;
  }
  function shoppingItemForm(id) {
    const list=state.lists.find(l=>l.id===selectedList),item=list?.items.find(i=>i.id===id);
    openDialog(item?'Поменяем запись':'Что нужно купить?',`${field('Название товара','title',item?.name||'','text','required')}${field('Количество и единица','quantity',item?.quantity||'','text','required placeholder="Например, 2 литра"')}${select('Кто купит','owner',owners,item?.owner||'Аня')}${actions(item?'Сохранить товар':'Добавить в список')}`,'shopping-item',id||'');
  }
  let demoMoney;
  function parseMoney(value) {
    try {
      return Number(demoMoney.minorUnits(value,{max:demoMoney.expenseLimit,required:true}));
    } catch { return null; }
  }
  function equalShares(amount,people) { const base=Math.floor(amount/people.length),remainder=amount%people.length;return people.map((_,i)=>base+(i<remainder?1:0)); }
  function obligations() {
    return state.expenses.flatMap(e=>e.participants.flatMap((person,i)=>person===e.payer||e.settled.includes(person)||e.shares[i]===0?[]:[{expenseId:e.id,title:e.title,debtor:person,creditor:e.payer,amount:e.shares[i]}]));
  }
  function expensesView() {
    const debts=obligations(),total=state.expenses.reduce((n,e)=>n+e.amount,0);
    return `<div class="proto-toolbar"><p>Учёт договорённостей · Без переводов и банковских операций</p><button class="button primary" data-action="new-expense">${icon('plus')}Добавить расход</button></div><div class="proto-columns"><section class="paper-panel"><h2>История нашей копилки</h2><p>Всего в примерах: <strong>${money(total)}</strong></p>${state.expenses.length?state.expenses.map(e=>`<article class="expense-card"><div class="expense-top"><div><h3>${h(e.title)}</h3><p>${dateText(e.date)} · ${h(e.category)}</p></div><strong class="expense-amount">${money(e.amount)}</strong></div><p>Оплатил${e.payer==='Аня'||e.payer==='Соня'?'а':''} ${h(e.payer)} · Делим на ${e.participants.length}</p><div class="pills">${e.participants.map((p,i)=>`<span class="pill ${e.settled.includes(p)||p===e.payer?'green':''}">${h(p)} · ${money(e.shares[i])}${e.settled.includes(p)?' · возвращено':''}</span>`).join('')}</div><button class="text-button" data-action="expense-details" data-id="${h(e.id)}">Посмотреть распределение</button></article>`).join(''):empty('Пока ничего не записали','Добавь первую общую покупку','kitchen')}</section><aside class="paper-panel sage paper-pin"><h2>Кто кому</h2><p>Баланс соседей по всем непогашенным примерам</p>${owners.map(name=>{const value=debts.filter(d=>d.creditor===name).reduce((n,d)=>n+d.amount,0)-debts.filter(d=>d.debtor===name).reduce((n,d)=>n+d.amount,0);return `<div class="balance-item"><span>${name}</span><strong class="${value>=0?'positive':'negative'}">${value===0?'В расчёте':value>0?`Вернут ${money(value)}`:`Должен${name==='Аня'||name==='Соня'?'а':''} ${money(-value)}`}</strong></div>`;}).join('')}<p class="field-help">Баланс — итог по примерам, а не банковский счёт</p><img class="shopping-illustration" src="assets/kitchen.svg" alt="" width="150" height="115"></aside></div><section class="paper-panel section-gap"><h2>Маленькие договорённости</h2>${debts.length?debts.map(d=>`<div class="resident-row"><div><strong>${h(d.debtor)} возвращает ${h(d.creditor)} ${money(d.amount)}</strong><small>${h(d.title)}</small></div><button class="button secondary" data-action="settle-expense" data-id="${h(d.expenseId)}" data-person="${h(d.debtor)}">Отметить возврат</button></div>`).join(''):empty('Всё по-честному','Непогашенных сумм в этом макете больше нет','together')}</section>`;
  }
  async function expenseForm() {
    demoMoney??=await import('./client/ui.js');
    openDialog('Запишем общий расход',`${field('На что потратились','title','','text','required placeholder="Например, продукты для ужина"')}<div class="form-grid">${demoMoney.moneyField(field,'Сумма в рублях','amount','',{required:true})}${field('Дата','date','2026-11-19','date','required')}${select('Кто оплатил','payer',owners,'Аня')}${select('Категория','category',['Продукты','Для дома','Мероприятия','Другое'],'Для дома')}</div><fieldset class="checkbox-group"><legend>Между кем делим</legend>${owners.map(n=>`<label class="checkbox-line"><input type="checkbox" name="participants" value="${n}" checked>${n}</label>`).join('')}</fieldset>${select('Как разделить','split',[['equal','Поровну'],['manual','Указать доли вручную']],'equal')}<div id="manual-shares" class="form-grid" hidden>${owners.map((n,i)=>demoMoney.moneyField(field,`Доля: ${n}, ₽`,`share-${i}`)).join('')}</div><div id="split-preview" class="split-preview" aria-live="polite">Укажи сумму — здесь появятся доли соседей</div>${actions('Добавить расход')}`,'expense');
  }
  function updateSplitPreview() {
    const form=$('#preview-dialog form');if(form?.dataset.form!=='expense')return;
    const selected=[...form.querySelectorAll('[name=participants]:checked')].map(n=>n.value),amount=parseMoney(form.elements.amount.value),manual=form.elements.split.value==='manual';
    $('#manual-shares').hidden=!manual;
    if(!amount||!selected.length){$('#split-preview').textContent='Укажи сумму и хотя бы одного участника';return;}
    const shares=manual?selected.map(n=>parseMoney(form.elements[`share-${owners.indexOf(n)}`].value)||0):equalShares(amount,selected);
    $('#split-preview').textContent=selected.map((n,i)=>`${n}: ${money(shares[i])}`).join(' · ')+(manual?` · Всего распределено: ${money(shares.reduce((n,v)=>n+v,0))}`:'');
  }
  function chatsView() {
    const requested=new URLSearchParams(location.search).get('chat');
    if(requested&&state.chats.some(c=>c.id===requested)&&!state.chats.some(c=>c.id===selectedChat))selectedChat=requested;
    const chat=state.chats.find(c=>c.id===selectedChat)||state.chats[0];selectedChat=chat.id;
    return `<p class="field-help">Примеры переписок — не реальные сообщения студентов · Введённый текст остаётся только в этом браузере, ответа от другого человека не будет</p><div class="chat-layout section-gap"><section class="paper-panel chat-list" aria-label="Список переписок">${state.chats.map(c=>`<button class="chat-choice" data-action="select-chat" data-id="${h(c.id)}" aria-pressed="${c.id===selectedChat}"><img src="${h(c.avatar)}" alt="" width="44" height="44"><span><strong>${h(c.name)}</strong><small>${h(c.kind)}</small></span></button>`).join('')}<a class="text-button" href="people.html">Найти собеседника</a></section><section class="paper-panel chat-thread" aria-label="${h(chat.name)}"><div class="chat-thread-heading"><img class="tiny-avatar" src="${h(chat.avatar)}" alt="" width="36" height="36"><div><h2>${h(chat.name)}</h2><p>${h(chat.kind)}</p></div></div><div class="messages" id="messages" role="log" aria-label="Демонстрационная переписка" aria-live="polite">${chat.messages.length?chat.messages.map(m=>`<article class="message ${m.own?'own':''}"><strong>${h(m.author)}</strong><p>${h(m.body)}</p><small>${h(m.time)} · ${m.own?'Локальная запись':'Вымышленный пример'}</small></article>`).join(''):empty('Начни с простого «привет»','Это пустой пример личной переписки')}</div><form class="chat-composer" data-form="message" novalidate><label><span class="sr-only">Текст демонстрационного сообщения</span><textarea name="message" placeholder="Напиши что-нибудь тёплое" maxlength="2000" required></textarea></label><button class="button primary" type="submit">Отправить в макете</button><p class="form-error" role="alert"></p></form></section></div>`;
  }
  function scrollMessages() {requestAnimationFrame(()=>{const node=$('#messages');if(node)node.scrollTop=node.scrollHeight;});}
  function startChat(id) {
    const p=people.find(p=>p.id===id);if(!p)return;
    if(!state.chats.some(c=>c.id===p.id))state.chats.push({id:p.id,name:p.name,kind:'Личная переписка · локальный макет',avatar:avatar(p.portrait),messages:[]});
    persist();location.href=`chats.html?chat=${encodeURIComponent(p.id)}`;
  }
  function eventsView() {
    const list=state.events.filter(e=>eventCategory==='Все'||e.category===eventCategory);
    const cats=['Все','Настолки','Готовка','Прогулки','Кино','Спорт','Учёба','Другое'];
    return `<div class="proto-toolbar"><p>Уже выбрано встреч: ${state.events.filter(e=>e.joined).length}</p><button class="button primary" data-action="new-event">${icon('plus')}Создать встречу</button></div><div class="tabs" role="group" aria-label="Категория мероприятия">${cats.map(c=>`<button data-action="event-category" data-category="${c}" aria-pressed="${eventCategory===c}">${c}</button>`).join('')}</div><div class="event-grid">${list.length?list.map(e=>`<article class="paper-panel event-card"><div class="event-art ${h(e.color)}"><span class="date-sticker"><strong>${new Date(`${e.date}T12:00:00`).getDate()}</strong>${dateText(e.date,{month:'short'})}</span><img src="assets/${h(e.image)}.svg" alt="" width="160" height="130"></div><div class="event-body"><span class="pill ${e.joined?'green':''}">${e.joined?'Ты идёшь':h(e.category)}</span><h3 class="section-gap">${h(e.title)}</h3><p>${h(e.description)}</p><div class="event-meta"><span>${dateText(e.date)} · ${h(e.time)}</span><span>${h(e.place)}</span><span>Участников: ${e.attendees} из ${e.capacity}</span></div><button class="button ${e.joined?'secondary':'primary'}" data-action="join-event" data-id="${h(e.id)}" ${!e.joined&&e.attendees>=e.capacity?'disabled':''}>${e.joined?'Не смогу прийти':e.attendees>=e.capacity?'Мест больше нет':'Я приду'}</button></div></article>`).join(''):empty('Повод ещё придумается','В этой категории нет встреч — можно создать свою','kitchen')}</div><p class="field-help section-gap">Даты, места и участники — примеры для согласования интерфейса · Запись на встречу сохраняется только локально</p>`;
  }
  function eventForm() {
    openDialog('Придумаем повод собраться',`${field('Название встречи','title','','text','required placeholder="Например, вечер настольных игр"')}<div><label for="field-description">О чём встреча</label><textarea name="description" id="field-description" required placeholder="Расскажи, что будем делать"></textarea><p class="field-error" id="error-description" aria-live="polite"></p></div><div class="form-grid">${field('Дата','date','','date','required')}${field('Время','time','19:00','time','required')}${field('Место','place','','text','required placeholder="Например, общая гостиная"')}${field('Количество мест','capacity','8','number','required min="1" max="100" step="1"')}</div>${select('Категория','category',['Настолки','Готовка','Прогулки','Кино','Спорт','Учёба','Другое'],'Настолки')}<p class="field-help">Для обложки используется существующая иллюстрация Dormly</p>${actions('Создать встречу')}`,'event');
  }
  function notificationsView() {
    const unread=state.notices.filter(n=>!n.read).length,list=state.notices.filter(n=>noticeFilter==='all'||!n.read);
    return `<div class="proto-toolbar"><p>Непрочитанных записок: ${unread}</p><div class="row-actions"><button class="button secondary" data-action="read-all">Прочитать все</button><button class="button primary" data-action="notification-settings">Настроить уведомления</button></div></div><div class="tabs" role="group" aria-label="Фильтр уведомлений"><button data-action="notice-filter" data-filter="all" aria-pressed="${noticeFilter==='all'}">Все записки</button><button data-action="notice-filter" data-filter="unread" aria-pressed="${noticeFilter==='unread'}">Непрочитанные</button></div><section class="paper-panel" style="padding:0;overflow:hidden">${list.length?list.map(n=>`<article class="notification ${n.read?'':'unread'}"><span class="notification-icon">${icon(({tasks:'check',events:'calendar',shopping:'plus',block:'mail',chats:'chat',expenses:'money'})[n.type]||'bell')}</span><div><h3>${h(n.title)}</h3><p>${h(n.body)}</p><small>${h(n.date)} · ${n.read?'Прочитано':'Не прочитано'}</small><br><a class="text-button" href="${h(n.href)}">Открыть раздел</a></div><div class="row-actions"><button class="icon-button" data-action="toggle-notice" data-id="${h(n.id)}" aria-label="${n.read?'Отметить непрочитанным':'Прочитано'}: ${h(n.title)}">${icon(n.read?'mail':'check')}</button></div></article>`).join(''):empty('Все записки прочитаны','Можно вернуться к своим делам')}</section>`;
  }
  function settingsForm() {
    const labels={tasks:'Задачи и дежурства',events:'Мероприятия',chats:'Новые сообщения в макете',shopping:'Общие покупки',expenses:'Общие расходы',block:'Приглашения в блок'};
    openDialog('Только нужные записки',`<p class="form-intro">Настройки влияют на новые уведомления, которые появляются после действий в прототипе</p><div class="notification-settings">${Object.entries(labels).map(([key,label])=>`<label class="checkbox-line"><input type="checkbox" name="${key}" ${state.noticeSettings[key]?'checked':''}>${label}</label>`).join('')}</div>${actions('Сохранить настройки')}`,'notice-settings');
  }
  function addNotice(type,title,body,href) { if(!state.noticeSettings[type])return;state.notices.unshift({id:uid(),type,title,body,href,date:'Только что · локальный пример',read:false});state.notices=state.notices.slice(0,100); }
  function confirmation(operation,id,title,text,person='') {
    openDialog(title,`<p>${h(text)}</p>${actions(operation==='settle'?'Отметить возврат':'Подтвердить')}`,'confirm',id);
    $('#preview-dialog form').dataset.operation=operation;$('#preview-dialog form').dataset.person=person;
  }
  function rerender(message) {renderPage();if(message)toast(message);}
  if (live) {
    shell();
    $('#prototype-main').innerHTML='<p role="status">Загрузка…</p>';
    import('/client/live.js').then(({mount})=>mount({ h,field,select,intro,authView,openDialog,closeDialog,toast }))
      .catch(()=>{
        const main=$('#prototype-main');
        main.innerHTML='<p role="alert">Не удалось открыть страницу</p><button class="button secondary" type="button">Повторить</button>';
        main.querySelector('button').addEventListener('click',()=>location.reload(),{once:true});
      });
    return;
  }

  document.addEventListener('click',event=>{
    const button=event.target.closest('[data-action]');if(!button)return;
    const id=button.dataset.id,action=button.dataset.action;
    if(action==='close-dialog')return closeDialog();
    if(action==='auth-mode'){location.href=button.dataset.mode==='register'?'register.html':'login.html';return;}
    if(action==='forgot-password')return openDialog('Поможем вернуться',`${field('Email','email','','email','required placeholder="student@example.com"')}<p class="field-help">Это макет восстановления — письмо отправлено не будет</p>${actions('Посмотреть следующий шаг')}`,'forgot');
    if(action==='edit-profile')return editProfile();
    if(action==='my-public-profile')return publicProfile(null,true);
    if(action==='public-profile')return publicProfile(people.find(p=>p.id===id));
    if(action==='change-password')return openDialog('Новый пароль — новый лист',`${field('Текущий пробный пароль','current','','password','required autocomplete="off"')}${field('Новый пробный пароль','new-password','','password','required autocomplete="off"')}<p class="field-help">Не вводи настоящие пароли — это пример формы, данные не сохраняются</p>${actions('Посмотреть сохранение')}`,'password');
    if(action==='demo-logout'){state.demoSession=false;persist();return toast('Демосеанс завершён — настоящей авторизации здесь нет');}
    if(action==='reset-people'){$('#people-query').value='';$('#people-university').value='';$('#people-interest').value='';return filterPeople();}
    if(action==='start-chat')return startChat(id);
    if(action==='invite-person'){
      const p=people.find(p=>p.id===id);if(!p)return;
      if(state.invitations.some(i=>i.username===p.username&&i.state==='pending'))return toast('Этот пример приглашения уже ожидает ответа');
      state.invitations.unshift({id:uid(),name:p.name,username:p.username,state:'pending',direction:'outgoing'});persist();closeDialog();return toast('Пример приглашения добавлен в «Мой блок»');
    }
    if(action==='invite-form')return openDialog('Позовём соседа',`${field('Имя соседа','name','','text','required')}${field('Username','username','','text','required placeholder="vika_pr"')}<p class="field-help">Сохранится только пример приглашения в этом браузере</p>${actions('Добавить приглашение')}`,'invitation');
    if(action==='invite-state'){const invite=state.invitations.find(i=>i.id===id);if(invite){invite.state=button.dataset.state;persist();rerender('Состояние приглашения изменено в макете');}return;}
    if(action==='new-task'||action==='edit-task')return taskForm(id);
    if(action==='toggle-task'){const t=taskItems.find(t=>t.id===id);if(t){t.done=!t.done;saveTasks();rerender(t.done?'Дело выполнено — спасибо за уют':'Задача снова в общих делах');}return;}
    if(action==='delete-task'){const t=taskItems.find(t=>t.id===id);return confirmation('delete-task',id,'Удалить это дело?',`Задача «${t.title}» исчезнет из локального списка и на главной странице`);}
    if(action==='reset-tasks'){taskStatus='all';taskCategory='all';taskOwner='all';return renderPage();}
    if(action==='task-view'){taskView=button.dataset.view;history.replaceState(null,'',taskView==='calendar'?'#calendar':location.pathname);return renderPage();}
    if(action==='calendar-prev'||action==='calendar-next'){calendarDate=new Date(calendarDate.getFullYear(),calendarDate.getMonth()+(action==='calendar-next'?1:-1),1);return renderPage();}
    if(action==='select-list'){selectedList=id;return renderPage();}
    if(action==='new-shopping-list')return openDialog('Новый список забот',`${field('Название списка','title','','text','required placeholder="Например, к пятничному ужину"')}${actions('Создать список')}`,'shopping-list');
    if(action==='new-shopping-item'||action==='edit-shopping-item')return shoppingItemForm(id);
    if(action==='toggle-shopping-item'){
      const list=state.lists.find(l=>l.id===selectedList),item=list?.items.find(i=>i.id===id);if(item){item.bought=!item.bought;item.changedBy=state.profile.name;addNotice('shopping','Обновились покупки',`${item.name} — ${item.bought?'куплено':'снова в списке'}`,'shopping.html');persist();rerender(item.bought?'Куплено — ещё одна забота позади':'Товар снова в списке');}return;
    }
    if(action==='delete-shopping-item')return confirmation('delete-shopping-item',id,'Убрать товар из списка?','В локальном списке эта запись будет удалена');
    if(action==='new-expense')return expenseForm();
    if(action==='expense-details'){
      const e=state.expenses.find(e=>e.id===id);return openDialog('Разделим по-честному',`<h3>${h(e.title)}</h3><p>Оплатил${['Аня','Соня'].includes(e.payer)?'а':''} ${h(e.payer)} · ${money(e.amount)}</p>${e.participants.map((p,i)=>`<div class="balance-item"><span>${h(p)}</span><strong>${money(e.shares[i])}<br><small class="muted">${p===e.payer?'Своя доля':e.settled.includes(p)?'Возвращено в макете':`Вернуть ${h(e.payer)}`}</small></strong></div>`).join('')}<p class="field-help">Сумма долей: ${money(e.shares.reduce((n,v)=>n+v,0))} · Реальные деньги не переводятся</p>`);
    }
    if(action==='settle-expense')return confirmation('settle',id,'Отметить возврат?',`${button.dataset.person} вернул${['Аня','Соня'].includes(button.dataset.person)?'а':''} свою долю — изменится только локальный пример расчёта`,button.dataset.person);
    if(action==='select-chat'){selectedChat=id;history.replaceState(null,'',`${location.pathname}?chat=${encodeURIComponent(id)}`);return renderPage();}
    if(action==='new-event')return eventForm();
    if(action==='event-category'){eventCategory=button.dataset.category;return renderPage();}
    if(action==='join-event'){
      const e=state.events.find(e=>e.id===id);if(!e)return;if(!e.joined&&e.attendees>=e.capacity)return toast('Свободных мест в этом примере больше нет');e.joined=!e.joined;e.attendees+=e.joined?1:-1;addNotice('events',e.joined?'Встреча в твоих планах':'Планы изменились',e.title,'events.html');persist();return rerender(e.joined?'Ты в списке участников макета':'Участие отменено в макете');
    }
    if(action==='notice-filter'){noticeFilter=button.dataset.filter;return renderPage();}
    if(action==='toggle-notice'){const n=state.notices.find(n=>n.id===id);if(n){n.read=!n.read;persist();renderPage();}return;}
    if(action==='read-all'){state.notices.forEach(n=>n.read=true);persist();return rerender('Все записки прочитаны');}
    if(action==='notification-settings')return settingsForm();
  });
  document.addEventListener('input',event=>{
    if(event.target.id==='people-query')filterPeople();
    if(event.target.closest('form')?.dataset.form==='expense')updateSplitPreview();
  });
  document.addEventListener('change',event=>{
    const input=event.target;
    if(['people-university','people-interest'].includes(input.id))filterPeople();
    if(input.name==='task-status'||input.name==='task-category'||input.name==='task-owner'){
      if(input.name==='task-status')taskStatus=input.value;if(input.name==='task-category')taskCategory=input.value;if(input.name==='task-owner')taskOwner=input.value;
      const id=input.id;renderPage();document.getElementById(id)?.focus();
    }
    if(input.closest('form')?.dataset.form==='expense')updateSplitPreview();
  });
  document.addEventListener('submit',async event=>{
    const form=event.target;if(!form.matches('form[data-form]'))return;event.preventDefault();
    if(!validForm(form))return;
    const kind=form.dataset.form,id=form.dataset.id,data=new FormData(form),value=name=>String(data.get(name)||'').trim();
    if(kind==='search')return filterPeople();
    if(kind==='auth') {
      if(value('password').length<8)return fail(form,'Для макета введи не меньше 8 символов','password');
      if(form.dataset.mode==='register') {
        const username=value('username').replace(/^@/,'').toLowerCase();
        if(!/^[a-z0-9_]{3,24}$/.test(username))return fail(form,'От 3 до 24 латинских букв, цифр или подчёркиваний','username');
        if(people.some(p=>p.username===username))return fail(form,'Этот username уже используется в вымышленных примерах','username');
        if(value('name').length>80)return fail(form,'Имя должно быть не длиннее 80 символов','name');
        state.profile={...state.profile,name:value('name'),username,email:value('email')};
      }
      state.demoSession=true;persist();form.reset();location.href='profile.html';return;
    }
    if(kind==='forgot'){closeDialog();return toast('В настоящей версии здесь появится письмо — в макете ничего не отправлено');}
    if(kind==='password'){if(value('new-password').length<8)return fail(form,'Пробный пароль должен содержать от 8 символов','new-password');form.reset();closeDialog();return toast('Форма проверена — настоящий пароль не изменялся и не сохранялся');}
    if(kind==='privacy') {
      for(const key of ['showUniversity','showInterests','showLocation'])state.profile[key]=form.elements[key].checked;
      persist();return toast('Видимость полей сохранена для публичного макета');
    }
    if(kind==='profile') {
      const username=value('username').replace(/^@/,'').toLowerCase();
      if(value('name').length>80)return fail(form,'Имя должно быть не длиннее 80 символов','name');
      if(!/^[a-z0-9_]{3,24}$/.test(username))return fail(form,'От 3 до 24 латинских букв, цифр или подчёркиваний','username');
      if(people.some(p=>p.username===username))return fail(form,'Этот username занят в примерах','username');
      const file=form.elements.avatar.files[0];let image=state.profile.avatar;
      if(file) {
        if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>1024*1024)return fail(form,'Выбери PNG, JPEG или WebP до 1 МБ');
        try {
          image=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file);});
          await new Promise((resolve,reject)=>{const img=new Image();img.onload=resolve;img.onerror=reject;img.src=image;});
        } catch {return fail(form,'Не удалось прочитать изображение — выбери другой файл');}
      }
      const interests=value('interests').split(',').map(i=>i.trim()).filter(Boolean).slice(0,8);
      state.profile={...state.profile,name:value('name'),username,university:value('university'),dorm:value('dorm'),floor:value('floor'),room:value('room'),about:value('about'),interests,avatar:image};
      persist();closeDialog();renderPage();const chip=$('.profile-chip');chip.innerHTML=`<img class="tiny-avatar" src="${h(image)}" alt="" width="36" height="36"><span>${h(state.profile.name.split(' ')[0])}</span>`;return toast('Профиль обновлён в этом браузере');
    }
    if(kind==='invitation') {
      const username=value('username').replace(/^@/,'').toLowerCase();if(!/^[a-z0-9_]{3,24}$/.test(username))return fail(form,'Используй латинские буквы, цифры и подчёркивания','username');
      if(state.invitations.some(i=>i.username===username&&i.state==='pending'))return fail(form,'Такое приглашение уже ожидает ответа','username');
      state.invitations.unshift({id:uid(),name:value('name'),username,state:'pending',direction:'outgoing'});persist();closeDialog();return rerender('Пример приглашения добавлен');
    }
    if(kind==='task') {
      const title=value('title'),assignees=data.getAll('assignees');
      if(title.length>80)return fail(form,'Название не должно превышать 80 символов','title');
      if(!assignees.length||!assignees.every(n=>owners.includes(n)))return fail(form,'Выбери хотя бы одного ответственного');
      const old=taskItems.find(t=>t.id===id);
      if(old)Object.assign(old,{title,owner:assignees[0],assignees,category:value('category'),due:value('due')});
      else taskItems.unshift({id:uid(),title,owner:assignees[0],assignees,category:value('category'),due:value('due'),done:false});
      saveTasks();addNotice('tasks',old?'Изменились общие дела':'Новое дело для блока',title,'tasks.html');persist();closeDialog();return rerender(old?'Изменения задачи сохранены локально':'Новая задача появилась в общих делах');
    }
    if(kind==='shopping-list') {
      if(value('title').length>80)return fail(form,'Название должно быть не длиннее 80 символов','title');
      const list={id:uid(),name:value('title'),items:[]};state.lists.push(list);selectedList=list.id;persist();closeDialog();return rerender('Новый список готов');
    }
    if(kind==='shopping-item') {
      if(value('title').length>80||value('quantity').length>80)return fail(form,'Название и количество должны быть не длиннее 80 символов');
      const list=state.lists.find(l=>l.id===selectedList),old=list.items.find(i=>i.id===id);
      const fields={name:value('title'),quantity:value('quantity'),owner:value('owner'),changedBy:state.profile.name};
      if(old)Object.assign(old,fields);else list.items.push({id:uid(),...fields,bought:false});
      addNotice('shopping','В списке покупок новое',fields.name,'shopping.html');persist();closeDialog();return rerender(old?'Товар обновлён':'Товар добавлен в общий список');
    }
    if(kind==='expense') {
      if(form.elements.amount.validity.patternMismatch)return fail(form,demoMoney.moneyFormatError,'amount');
      const amount=parseMoney(form.elements.amount.value),participants=data.getAll('participants');
      if(!amount||amount>100000000)return fail(form,'Введи положительную сумму до 1 000 000 рублей, не больше двух знаков после запятой','amount');
      if(!participants.length)return fail(form,'Выбери хотя бы одного участника');
      const manual=value('split')==='manual';
      const shareFields=manual?participants.map(n=>form.elements[`share-${owners.indexOf(n)}`]):[];
      const invalidShare=shareFields.find(input=>input.validity.patternMismatch);
      if(invalidShare)return fail(form,demoMoney.moneyFormatError,invalidShare.name);
      const shares=manual?shareFields.map(input=>parseMoney(input.value)):equalShares(amount,participants);
      if(shares.some(v=>v===null)||shares.reduce((n,v)=>n+v,0)!==amount)return fail(form,'Сумма всех долей должна точно совпадать с общей суммой');
      state.expenses.unshift({id:uid(),title:value('title'),amount,payer:value('payer'),participants,shares,date:value('date'),category:value('category'),settled:[]});
      addNotice('expenses','Новый общий расход',`${value('title')} · ${money(amount)}`,'expenses.html');persist();closeDialog();return rerender('Расход добавлен в локальный пример');
    }
    if(kind==='message') {
      const body=String(data.get('message')||'');if(!body.trim())return fail(form,'Напиши сообщение');if(body.length>2000)return fail(form,'Сообщение должно быть не длиннее 2000 символов');
      const chat=state.chats.find(c=>c.id===selectedChat);chat.messages.push({id:uid(),author:state.profile.name,body,time:new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit'}).format(new Date()),own:true});
      addNotice('chats','Локальная запись в переписке',chat.name,'chats.html');persist();renderPage();$('.chat-composer textarea').focus();return toast('Сообщение добавлено в макет — другому человеку оно не отправлено');
    }
    if(kind==='event') {
      const capacity=Number(value('capacity'));if(!Number.isInteger(capacity)||capacity<1||capacity>100)return fail(form,'Выбери от 1 до 100 мест','capacity');
      if(value('title').length>100)return fail(form,'Название должно быть не длиннее 100 символов','title');
      const category=value('category'),image=category==='Готовка'?'kitchen':category==='Прогулки'||category==='Спорт'?'shopping':'together';
      state.events.unshift({id:uid(),title:value('title'),description:value('description'),date:value('date'),time:value('time'),place:value('place'),category,capacity,attendees:1,joined:true,image,color:category==='Готовка'?'coral':'sage'});
      eventCategory='Все';addNotice('events','Появился новый повод собраться',value('title'),'events.html');persist();closeDialog();return rerender('Встреча создана в макете — ты первый участник');
    }
    if(kind==='notice-settings') {Object.keys(state.noticeSettings).forEach(key=>state.noticeSettings[key]=form.elements[key].checked);persist();closeDialog();return toast('Настройки уведомлений сохранены локально');}
    if(kind==='confirm') {
      const operation=form.dataset.operation;
      if(operation==='delete-task'){taskItems=taskItems.filter(t=>t.id!==id);saveTasks();}
      if(operation==='delete-shopping-item'){const list=state.lists.find(l=>l.id===selectedList);list.items=list.items.filter(i=>i.id!==id);persist();}
      if(operation==='settle'){const expense=state.expenses.find(e=>e.id===id),person=form.dataset.person;if(expense&&!expense.settled.includes(person)){expense.settled.push(person);persist();}}
      closeDialog();return rerender(operation==='settle'?'Возврат отмечен в локальном примере':'Запись удалена из локального списка');
    }
  });
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&$('#mobile-nav-toggle')?.getAttribute('aria-expanded')==='true'){$('#mobile-nav-toggle').setAttribute('aria-expanded','false');$('#preview-navigation').classList.remove('is-open');$('#mobile-nav-toggle').focus();}
  });
  window.addEventListener('storage',event=>{
    if(event.key===TASK_KEY&&event.newValue){try{const data=JSON.parse(event.newValue);if(Array.isArray(data)&&data.every(t=>typeof t.id==='string'&&typeof t.title==='string'&&owners.includes(t.owner)&&typeof t.done==='boolean')){taskItems=data;if(page==='tasks'||page==='block')renderPage();}}catch{/* Keep current in-memory tasks intact */}}
  });
  shell();renderPage();
})();
