'use strict';
if (location.pathname === '/') {
  const page = document.querySelector('#public-page').content.cloneNode(true);
  document.body.replaceChildren(page);
  import('/client/api.js').then(({api}) => api('/auth/session')).then(actor => {
    const destination = actor.emailVerified ? '/app' : '/verify-email';
    document.querySelector('.header .brand').href = destination;
    const primary = document.querySelector('.public-actions .primary');
    primary.href = destination;
    primary.textContent = actor.emailVerified ? 'Открыть кабинет' : 'Подтвердить почту';
  }).catch(() => {});
} else {
document.body.replaceChildren(document.querySelector('#demo-page').content.cloneNode(true));
const STORAGE_KEY = 'dormly.tasks.v1';
const residents = ['Аня', 'Миша', 'Соня', 'Дима'];
const initialTasks = [
  { id: 'demo-1', title: 'Убрать кухню', owner: 'Аня', done: false },
  { id: 'demo-2', title: 'Вынести мусор', owner: 'Миша', done: false },
  { id: 'demo-3', title: 'Помыть пол в коридоре', owner: 'Соня', done: false },
  { id: 'demo-4', title: 'Протереть общий стол', owner: 'Дима', done: true }
];
const $ = (selector) => document.querySelector(selector);
let tasks = initialTasks.map(task => ({ ...task }));
let filter = 'all';
let categoryFilter = 'all';
let storageWritable = true;
const categoryNames = { cleaning: 'Уборка', kitchen: 'Кухня', shopping: 'Покупки', general: 'Общие дела' };
let noticeTimer;
let returnFocus;
const dialog = $('#task-dialog');
const form = $('#task-form');

function storageWarning() { $('#storage-warning').hidden = false; }
function validTask(task) {
  return task && typeof task.id === 'string' && typeof task.title === 'string' &&
    task.title.trim().length > 0 && task.title.trim().length <= 80 &&
    residents.includes(task.owner) && typeof task.done === 'boolean';
}
function save() {
  if (!storageWritable) return;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks)); }
  catch { storageWarning(); }
}
try {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved !== null) {
    const parsed = JSON.parse(saved);
    if (!Array.isArray(parsed) || !parsed.every(validTask) || new Set(parsed.map(t => t.id)).size !== parsed.length) throw new Error('Invalid data');
    tasks = parsed;
  }
  save();
} catch {
  // Keep unreadable existing records intact rather than replacing them with demo data
  storageWritable = false;
  storageWarning();
}

function announce(message) {
  clearTimeout(noticeTimer);
  $('#notice').textContent = message;
  $('#notice').classList.add('visible');
  noticeTimer = setTimeout(() => $('#notice').classList.remove('visible'), 3500);
}
function plural(number) {
  const last = number % 10, lastTwo = number % 100;
  if (lastTwo >= 11 && lastTwo <= 14) return 'активных задач';
  if (last === 1) return 'активная задача';
  if (last >= 2 && last <= 4) return 'активные задачи';
  return 'активных задач';
}
function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
// Decorative categories never change the task title or its stored data
function taskCategory(title) {
  if (/куп|покуп|магазин|заказ|продукт/i.test(title)) return { id: 'shopping', type: 'list', color: 'lilac' };
  if (/кухн|посуд|стол|готов|чай/i.test(title)) return { id: 'kitchen', type: 'cup', color: 'peach' };
  if (/мусор|вынести|выброс|мыть|помы|убра|убор|пол|чист|стир/i.test(title)) return { id: 'cleaning', type: 'sparkle', color: 'mint' };
  return { id: 'general', type: 'list', color: 'lilac' };
}
function taskIcon(type) {
  const paths = {
    check: 'm5 12 4 4L19 6',
    bin: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7M14 10v7',
    cup: 'M5 5h11v11a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V5ZM16 7h2a3 3 0 0 1 0 6h-2M3 22h17',
    sparkle: 'm12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3ZM20 2v4M18 4h4',
    list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01'
  };
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.7');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', paths[type]);
  svg.append(path);
  return svg;
}
function render(focusId) {
  const done = tasks.filter(task => task.done).length;
  const active = tasks.length - done;
  $('#active-summary').textContent = `${active} ${plural(active)} · справимся вместе`;
  const categoryTasks = tasks.filter(task => categoryFilter === 'all' || taskCategory(task.title).id === categoryFilter);
  $('#count-all').textContent = categoryTasks.length;
  $('#count-active').textContent = categoryTasks.filter(task => !task.done).length;
  $('#count-done').textContent = categoryTasks.filter(task => task.done).length;
  $('#list-heading').textContent = categoryFilter === 'all' ? 'Все дела блока' : categoryNames[categoryFilter];
  $('#reset-category').hidden = categoryFilter === 'all';
  document.querySelectorAll('[data-category]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.category === categoryFilter));
    const count = tasks.filter(task => taskCategory(task.title).id === button.dataset.category).length;
    button.querySelector('[data-category-count]').textContent = `${count} ${taskWord(count)}`;
  });
  $('#progress-text').textContent = `${done} из ${tasks.length}`;
  $('#progress').max = tasks.length || 1;
  $('#progress').value = done;
  $('#progress-caption').textContent = tasks.length ? `${Math.round(done / tasks.length * 100)}% общих дел уже позади` : 'Начните с одной небольшой задачи';
  document.querySelectorAll('[data-filter]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.filter === filter)));
  const list = $('#task-list');
  list.replaceChildren();
  const visible = categoryTasks.filter(task => filter === 'all' || (filter === 'done' ? task.done : !task.done));
  $('#results-announcement').textContent = `Показано: ${visible.length} ${taskWord(visible.length)}`;
  if (!visible.length) {
    const empty = element('div', 'empty');
    empty.append(element('h3', '', tasks.length ? 'Здесь пока нет задач' : 'Пока нет общих задач'));
    empty.append(element('p', '', tasks.length ? 'Выберите другую категорию или вернитесь ко всем делам' : 'Добавьте первую, чтобы договорённости не терялись'));
    const button = element('button', 'button secondary', tasks.length ? 'Показать все' : 'Добавить задачу');
    button.addEventListener('click', () => {
      if (tasks.length) { filter = 'all'; categoryFilter = 'all'; render(); $('[data-filter="all"]').focus(); }
      else openForm();
    });
    empty.append(button);
    list.append(empty);
  }
  visible.forEach(task => {
    const card = element('article', `task-card${task.done ? ' done' : ''}`);
    const category = taskCategory(task.title);
    const icon = element('div', `task-icon ${category.color}`);
    icon.append(taskIcon(task.done ? 'check' : category.type));
    icon.setAttribute('aria-hidden', 'true');
    if (focusId === task.id) card.classList.add('status-changed');
    const content = element('div');
    const top = element('div', 'task-top');
    top.append(element('h3', '', task.title), element('span', 'status', task.done ? 'Выполнена' : 'Активна'));
    const action = element('button', 'task-action');
    action.dataset.id = task.id;
    const mark = element('span', '', task.done ? '↶' : '✓');
    mark.setAttribute('aria-hidden', 'true');
    action.append(mark, document.createTextNode(task.done ? 'Вернуть в активные' : 'Отметить выполненной'));
    action.setAttribute('aria-label', `${task.done ? 'Вернуть в активные' : 'Отметить выполненной'}: ${task.title}`);
    action.addEventListener('click', () => {
      task.done = !task.done;
      save();
      render(task.id);
      announce('Статус обновлён');
    });
    const owner = element('p', 'owner');
    const avatar = element('span', `owner-avatar resident-${residents.indexOf(task.owner)}`, task.owner[0]);
    avatar.setAttribute('aria-hidden', 'true');
    owner.append(avatar, document.createTextNode(`Ответственный: ${task.owner}`));
    content.append(top, owner, action);
    card.append(icon, content);
    list.append(card);
  });
  if (focusId) {
    const action = [...list.querySelectorAll('button[data-id]')].find(button => button.dataset.id === focusId);
    (action || document.querySelector(`[data-filter="${filter}"]`)).focus();
  }
}
function clearErrors() {
  ['title', 'owner'].forEach(name => {
    $(`#${name}-error`).textContent = '';
    $(`#task-${name}`).removeAttribute('aria-invalid');
  });
}
function openForm() {
  returnFocus = document.activeElement;
  form.reset();
  clearErrors();
  $('#char-count').textContent = '0/80';
  dialog.showModal();
  $('#task-title').focus();
}
function closeForm() { dialog.close(); }
$('#add-task').addEventListener('click', openForm);
$('#close-dialog').addEventListener('click', closeForm);
$('#cancel-dialog').addEventListener('click', closeForm);
dialog.addEventListener('close', () => {
  (returnFocus && returnFocus.isConnected ? returnFocus : $('#add-task')).focus();
});
$('#task-title').addEventListener('input', () => {
  $('#char-count').textContent = `${$('#task-title').value.trim().length}/80`;
});
form.addEventListener('submit', event => {
  event.preventDefault();
  clearErrors();
  const title = $('#task-title').value.trim();
  const owner = $('#task-owner').value;
  let firstInvalid;
  function error(name, message) {
    $(`#${name}-error`).textContent = message;
    $(`#task-${name}`).setAttribute('aria-invalid', 'true');
    firstInvalid ||= $(`#task-${name}`);
  }
  if (!title) error('title', 'Введите название задачи');
  else if (title.length > 80) error('title', 'Название не должно превышать 80 символов');
  if (!residents.includes(owner)) error('owner', 'Выберите ответственного');
  if (firstInvalid) { firstInvalid.focus(); return; }
  tasks.unshift({ id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, title, owner, done: false });
  filter = 'all';
  categoryFilter = 'all';
  save();
  render();
  closeForm();
  announce('Задача добавлена');
});
document.querySelectorAll('[data-filter]').forEach(button => button.addEventListener('click', () => {
  filter = button.dataset.filter;
  render();
}));
render();

function taskWord(number) {
  if (number % 100 >= 11 && number % 100 <= 14) return 'задач';
  if (number % 10 === 1) return 'задача';
  if (number % 10 >= 2 && number % 10 <= 4) return 'задачи';
  return 'задач';
}
document.querySelectorAll('[data-category]').forEach(button => button.addEventListener('click', () => {
  categoryFilter = categoryFilter === button.dataset.category ? 'all' : button.dataset.category;
  render();
}));
$('#reset-category').addEventListener('click', () => {
  categoryFilter = 'all';
  render();
  $('[data-filter="all"]').focus();
});

// Progressive enhancement: the page remains visible if motion or this API is unavailable
const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
let revealObserver;
function setupReveals() {
  if (revealObserver) revealObserver.disconnect();
  document.documentElement.classList.remove('motion-ready');
  if (motionPreference.matches || !('IntersectionObserver' in window)) return;
  revealObserver = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add('is-visible');
      revealObserver.unobserve(entry.target);
    });
  }, { threshold: 0.12 });
  document.querySelectorAll('.reveal:not(.is-visible)').forEach(node => {
    // Keyboard users should never have to focus an invisible control
    node.addEventListener('focusin', () => node.classList.add('is-visible'), { once: true });
    revealObserver.observe(node);
  });
  document.documentElement.classList.add('motion-ready');
}
setupReveals();
motionPreference.addEventListener('change', setupReveals);
}
