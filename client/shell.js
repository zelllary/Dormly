import { api } from './api.js';
import { housingSection } from './housing.js';

const sections = {
  life: ['Быт', [['/app/tasks', 'Задачи'], ['/app/tasks/calendar', 'Дежурства'], ['/app/shopping', 'Покупки'], ['/app/expenses', 'Расходы']]],
  social: ['Общение', [['/app/chats', 'Чаты'], ['/app/events', 'Мероприятия'], ['/app/people', 'Студенты']]]
};
const path = location.pathname;
const directoryKey = path === '/app' ? new URLSearchParams(location.search).get('section') : null;
const directory = Object.hasOwn(sections, directoryKey) ? sections[directoryKey] : null;
const blockPage = path === '/app/block' || path === '/app/block/setup';
const current = (url, type = 'page') => url ? ` aria-current="${type}"` : '';
const noticePath = '/app/notifications';

function navLink([url, name], active = path === url, counter = '', icon = '') {
  return `<a href="${url}"${current(active)}>${icon ? `<span aria-hidden="true">${icon}</span>` : ''}${name}${counter}</a>`;
}

const count = kind => `<span class="cabinet-count" data-count="${kind}" aria-hidden="true" hidden></span>`;
const chatLink = item => navLink(item, path === item[0], item[0] === '/app/chats' ? count('chats') : '');

export function renderDirectory(main) {
  if (!directory) return false;
  main.innerHTML = `<h1>${directory[0]}</h1><nav class="cabinet-directory" aria-label="${directory[0]}">${directory[1].map(chatLink).join('')}</nav>`;
  return true;
}

export function mountShell({ actor, h, main, onExpired }) {
  const header = document.querySelector('.header');
  const profile = header.querySelector('.profile-chip');
  document.body.classList.add('cabinet');
  header.classList.add('cabinet-bar');
  header.querySelector('.header-note').remove();
  header.querySelector('.block-label').remove();
  header.querySelector('.brand').href = '/app';
  profile.href = '/app/profile';
  if (path === '/app/profile' || path === '/app/settings') {
    profile.setAttribute('aria-current', path === '/app/profile' ? 'page' : 'location');
  }
  function updateProfile({ name, avatarFileId }) {
    const initials = name.trim().split(/\s+/).slice(0, 2).map(part => [...part][0]).join('').toLocaleUpperCase('ru');
    profile.title = name;
    profile.setAttribute('aria-label', 'Профиль · ' + name);
    profile.innerHTML = `<span class="cabinet-avatar" aria-hidden="true">${h(initials)}</span>`;
    if (avatarFileId) {
      const image = document.createElement('img');
      image.alt = '';
      image.className = 'cabinet-avatar';
      image.addEventListener('load', () => {
        if (profile.title === name && profile.dataset.avatar === avatarFileId) profile.replaceChildren(image);
      }, { once: true });
      image.src = '/api/v1/files/' + encodeURIComponent(avatarFileId);
    }
    profile.dataset.avatar = avatarFileId || '';
  }
  updateProfile(actor);
  profile.insertAdjacentHTML('beforebegin', `<a class="cabinet-notices" href="${noticePath}" aria-label="Уведомления"${current(path === noticePath)}>
    <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M10 21h4M5 17h14l-2-3V9a5 5 0 0 0-10 0v5z"/></svg><span class="cabinet-notice-label">Уведомления</span>${count('notices')}</a>`);

  const homeItem = ['/app', 'Главная'];
  const housingItem = ['/app/block', housingSection];
  const homePage = path === '/app' && !directory;
  const rail = document.querySelector('.prototype-nav');
  rail.className = 'cabinet-rail';
  rail.hidden = false;
  rail.innerHTML = navLink(homeItem, homePage) + navLink(housingItem, blockPage) + Object.values(sections).map(([title, links]) =>
    `<div class="cabinet-group"><h2>${title}</h2>${links.map(chatLink).join('')}</div>`).join('');
  rail.insertAdjacentHTML('beforebegin', '<div class="cabinet-layout"></div>');
  rail.previousElementSibling.append(rail, main);
  header.insertAdjacentHTML('afterend', `<nav class="cabinet-bottom" aria-label="Разделы Dormly">
    ${navLink(homeItem, homePage, '', '⌂')}
    ${navLink(housingItem, blockPage, '', '▣')}
    ${Object.entries(sections).map(([key, [title, links]]) => {
      const own = directory && directoryKey === key;
      return `<a href="/app?section=${key}"${current(own || links.some(([url]) => url === path), own ? 'page' : 'location')}><span aria-hidden="true">${key === 'life' ? '☷' : '▤'}</span>${title}${key === 'social' ? count('chats') : ''}</a>`;
    }).join('')}</nav>`);
  document.querySelector('footer .brand').href = '/app';

  function setCount(kind, value) {
    const suffix = kind === 'chats' ? 'непрочитанных сообщений' : 'непрочитанных уведомлений';
    for (const badge of document.querySelectorAll(`[data-count="${kind}"]`)) {
      const link = badge.closest('a');
      link.dataset.label ??= link.getAttribute('aria-label') || Array.from(link.childNodes)
        .filter(node => node.nodeType === Node.TEXT_NODE).map(node => node.textContent).join('').trim();
      badge.hidden = !(value > 0);
      badge.textContent = value > 99 ? '99+' : value || '';
      link.setAttribute('aria-label', value > 0 ? `${link.dataset.label} · ${value} ${suffix}` : link.dataset.label);
    }
  }

  const ownsNotices = path === '/app' && !directory || path === '/app/notifications';
  let pending;
  function refreshCounts() {
    if (pending) return pending;
    const load = async (url, kind, value) => {
      try { setCount(kind, value(await api(url))); }
      catch (error) {
        setCount(kind);
        if (error.status === 401) onExpired();
        if (error.code === 'EMAIL_UNVERIFIED') location.replace('/verify-email');
      }
    };
    pending = Promise.all([
      load('/chats', 'chats', rows => rows.reduce((sum, row) => sum + Number(row.unread), 0)),
      ...(ownsNotices ? [] : [load('/me/notifications?unread=true', 'notices', result => result.unread)])
    ]).finally(() => { pending = null; });
    return pending;
  }
  const refreshVisible = () => { if (!document.hidden) void refreshCounts(); };
  const timer = setInterval(refreshVisible, 10000);
  document.addEventListener('visibilitychange', refreshVisible);
  document.addEventListener('dormly:unread', refreshVisible);
  window.addEventListener('pageshow', event => { if (event.persisted) refreshVisible(); });
  window.addEventListener('pagehide', event => { if (!event.persisted) clearInterval(timer); });
  void refreshCounts();
  if (path !== '/app/profile' && path !== '/app/settings') {
    void api('/me').then(updateProfile).catch(() => {});
  }
  return { setCount, refreshCounts, updateProfile };
}
