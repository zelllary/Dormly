import { api } from './api.js';
import { connectRealtime } from './realtime.js';
import { changedScope, groupName, housingFormat, housingSection } from './housing.js';

const tasksLink = '/app/tasks?mine=1';
const blockLink = '/app/block';
const noticesLink = '/app/notifications';
const day = 86400000;
const categories = { cleaning: 'Уборка', kitchen: 'Кухня', shopping: 'Покупки', general: 'Общие дела' };
const number = new Intl.NumberFormat('ru');
const money = minor => number.format(minor / 100n) + ',' + String(minor % 100n).padStart(2, '0') + ' ₽';
const date = (value, timeZone, time = true) => new Intl.DateTimeFormat('ru', {
  timeZone, ...(time ? { dateStyle: 'medium', timeStyle: 'short' } : { weekday: 'long', day: 'numeric', month: 'long' })
}).format(new Date(value));
const dayKey = (value, timeZone) => {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(value);
  return ['year', 'month', 'day'].map(key => parts.find(part => part.type === key).value).join('-');
};
const dayOffset = (key, days) => new Date(Date.parse(key + 'T00:00:00Z') + days * day).toISOString().slice(0, 10);
const relativeDate = (value, timeZone, now) => {
  const today = dayKey(now, timeZone);
  const key = dayKey(new Date(value), timeZone);
  const label = key === today ? 'Сегодня' : key === dayOffset(today, -1) ? 'Вчера' : key === dayOffset(today, 1) ? 'Завтра' : '';
  if (!label) return date(value, timeZone);
  const time = new Intl.DateTimeFormat('ru', { timeZone, hour: '2-digit', minute: '2-digit' }).format(new Date(value));
  return label + ', ' + time;
};
const empty = text => `<p>${text}</p>`;
const link = (url, text, css = '') => `<a href="${url}" class="${css}">${text}</a>`;
const badge = (label, urgent = false) => `<span class="home-badge${urgent ? ' urgent' : ''}">${label}</span>`;
const skeleton = '<div class="home-skeleton" aria-hidden="true"></div>';
const noAccess = error => [403, 404].includes(error.status);

export function mountHome({ main, actor, h, shell, onExpired }) {
  let block, generation = 0, socket, subscribed, activeRefresh, refreshAgain = false, timer;
  const row = (title, detail, extra = '') => `<div class="home-entry"><div><strong>${h(title)}</strong><p>${h(detail)}</p></div>${extra}</div>`;
  const panel = (key, title, tone = '') => `<section class="paper-panel home-card ${tone}" data-home-card="${key}" tabindex="-1">
    <h2>${title}</h2><div data-home-content>${skeleton}</div></section>`;
  main.innerHTML = `<section class="home-welcome"><div><h1>Привет, ${h(actor.name)}!</h1><p id="home-context"></p></div>
    <img src="/assets/together.svg" width="190" height="148" alt=""></section>
    <p id="home-status" class="sr-only" role="status">Загрузка главной</p>
    ${panel('attention', 'Требует внимания', 'peach')}
    <div class="home-grid">${panel('tasks', 'Мои дела', 'sage')}${panel('shopping', 'Покупки', 'blue')}
    ${panel('balances', 'Мои расчёты')}${panel('events', 'Ближайшие мероприятия')}${panel('notices', 'Уведомления')}</div>`;

  const cards = Object.fromEntries([...main.querySelectorAll('[data-home-card]')].map(card => [card.dataset.homeCard, card]));
  const heading = (key, title) => { cards[key].firstElementChild.textContent = title; };
  const context = text => { main.querySelector('#home-context').textContent = text; };
  const content = key => cards[key].querySelector('[data-home-content]');
  const rendered = new Map();
  const show = (key, html) => {
    if (rendered.get(key) === html) return;
    rendered.set(key, html);
    const focused = document.activeElement;
    const href = content(key).contains(focused) && focused.getAttribute('href');
    const restore = content(key).contains(focused);
    content(key).innerHTML = html;
    if (restore) ([...content(key).querySelectorAll('a')].find(node => node.getAttribute('href') === href)
      ?? content(key).querySelector('button') ?? cards[key]).focus({ preventScroll: true });
  };
  const retryButton = '<button type="button" class="button secondary" data-home-retry>Повторить</button>';
  const errorHTML = text => `<p class="home-error" role="alert">${text}</p>${retryButton}`;
  const closedKeys = ['tasks', 'shopping', 'balances'];
  const pending = new Map();
  const tasksLinks = link(tasksLink, 'Мои задачи') + ' · ' + link('/app/tasks/calendar', 'Календарь');
  const loadTasks = (scope, range) => api('/blocks/' + scope.id + '/tasks?' + new URLSearchParams({
    status: 'active', assigneeId: actor.id, sort: 'due', ...range
  }));

  const loaders = {
    async attention(scope, now) {
      if (!scope) {
        const rows = (await api('/me/invitations')).filter(item => item.direction === 'incoming' && item.status === 'pending').slice(0, 3);
        return rows.length
          ? rows.map(item => row('Тебя пригласили в ' + housingFormat(item.kind).accusative + ' ' + item.label, '@' + item.username)).join('') +
            link(blockLink + '#block-invitations', 'Посмотреть приглашения', 'button primary')
          : empty('Можно создать группу или отправить заявку по коду приглашения') + link(blockLink, 'Открыть «' + housingSection + '»', 'button primary');
      }
      const rows = (await loadTasks(scope, { dueTo: now.toISOString() }))
        .filter(item => item.dueAt && Date.parse(item.dueAt) < +now).slice(0, 3);
      return (rows.map(item => row(item.title, relativeDate(item.dueAt, scope.timezone, now) + ' · ' + categories[item.category], badge('Просрочено', true))).join('')
        || empty('Просроченных задач нет')) + link(tasksLink, 'К моим задачам', 'button secondary');
    },
    async tasks(scope, now) {
      const end = dayOffset(dayKey(now, scope.timezone), 7);
      const rows = (await loadTasks(scope, {
        dueFrom: now.toISOString(), dueTo: new Date(+now + 8 * day).toISOString()
      })).filter(item => item.dueAt && dayKey(new Date(item.dueAt), scope.timezone) < end).slice(0, 3);
      return (rows.map(item => row(item.title, relativeDate(item.dueAt, scope.timezone, now) + ' · ' +
        (item.seriesId ? 'Дежурство · Повторяется' : 'Дело по расписанию'))).join('') || empty('На ближайшие дни дел нет')) + tasksLinks;
    },
    async shopping(scope) {
      const lists = (await api('/blocks/' + scope.id + '/shopping-lists')).filter(item => !item.archivedAt);
      const items = [];
      let failed = false;
      for (let index = 0; index < lists.length; index += 3) {
        const batch = await Promise.allSettled(lists.slice(index, index + 3).map(async list =>
          (await api('/shopping-lists/' + list.id + '/items')).map(item => ({ ...item, list }))));
        for (const result of batch) {
          if (result.status === 'fulfilled') items.push(...result.value);
          else if (result.reason.status === 401 || result.reason.code === 'EMAIL_UNVERIFIED') throw result.reason;
          else failed = true;
        }
      }
      const rank = item => item.assigneeId === actor.id ? 0 : item.assigneeId ? 2 : 1;
      const available = items.filter(item => !item.boughtAt).sort((a, b) => rank(a) - rank(b)).slice(0, 3);
      return (failed ? errorHTML('Не удалось проверить все списки покупок') : '') +
        (available.map(item => row(item.title, [number.format(Number(item.quantity)) + ' ' + item.unit, item.list.title,
          rank(item) === 0 ? 'Назначено вам' : rank(item) === 1 ? 'Без назначения' : 'Назначено участнику'].join(' · '))).join('') ||
          (failed ? '' : empty(lists.length ? 'В активных списках всё куплено' : 'Активных списков пока нет'))) +
        link('/app/shopping', 'Открыть покупки');
    },
    async balances(scope) {
      const { debts } = await api('/blocks/' + scope.id + '/balances');
      let owed = 0n, due = 0n;
      for (const debt of debts) {
        if (debt.debtorId === actor.id) owed += BigInt(debt.amountMinor);
        if (debt.creditorId === actor.id) due += BigInt(debt.amountMinor);
      }
      return `<div class="home-figures"><div>Вы должны<b>${money(owed)}</b></div><div>Вам должны<b>${money(due)}</b></div></div>` +
        (!owed && !due ? empty('Открытых расчётов нет') : '') + link('/app/expenses', 'Открыть расходы');
    },
    async events(_scope, now) {
      const upcoming = events => events.filter(item => !item.cancelledAt && Date.parse(item.startsAt) >= +now);
      const personal = await api('/me/events');
      let rows = upcoming(personal);
      let limited = personal.length >= 100;
      if (!rows.length) {
        const all = await api('/events');
        rows = upcoming(all);
        limited ||= all.length >= 100;
      }
      return (rows.slice(0, 2).map(item => row(item.title, relativeDate(item.startsAt, item.timezone, now) + ' · ' + item.venue)).join('')
        || empty(limited ? 'Откройте полный список мероприятий' : 'Ближайших встреч пока нет')) + link('/app/events', 'Открыть мероприятия');
    },
    async notices(_scope, now) {
      const { items, unread } = await api('/me/notifications?unread=true');
      return {
        unread,
        html: (items.slice(0, 3).map(item => row(item.label, relativeDate(item.createdAt, undefined, now), badge('Новое'))).join('')
          || empty('Непрочитанных уведомлений нет')) + link(noticesLink, 'Все уведомления')
      };
    }
  };

  function handleSession(error) {
    if (error.status === 401) { onExpired(); return true; }
    if (error.code === 'EMAIL_UNVERIFIED') { location.replace('/verify-email'); return true; }
    return false;
  }

  function load(key, now = new Date()) {
    const revision = generation;
    const scope = block;
    const scoped = key === 'attention' || closedKeys.includes(key) || key === 'events' || key === 'notices';
    if (pending.has(key) && (!scoped || pending.get(key).revision === revision)) return pending.get(key).request;
    const request = (async () => {
      try {
        const result = await loaders[key](scope, now);
        if (scoped && revision !== generation) return;
        if (key === 'notices') shell.setCount('notices', result.unread);
        show(key, result.html ?? result);
      } catch (error) {
        if (handleSession(error)) return;
        if (scoped && revision !== generation) return;
        if (key === 'notices') shell.setCount('notices');
        show(key, errorHTML(noAccess(error) ? 'Раздел недоступен' : 'Не удалось загрузить данные'));
        if (scope && noAccess(error) && (key === 'attention' || closedKeys.includes(key))) {
          void checkMembership().then(latest => { if (latest?.membershipId !== scope.membershipId) queueRefresh(); })
            .catch(error => { if (!handleSession(error)) clearScope(); });
        }
      }
    })().finally(() => { if (pending.get(key)?.request === request) pending.delete(key); });
    pending.set(key, { revision, request });
    return request;
  }

  function clearScope() {
    generation++;
    block = undefined;
    const reconnect = subscribed && socket?.connected;
    subscribed = null;
    if (reconnect) socket.disconnect().connect();
    context('Твои дела и жизнь общежития');
    for (const key of ['attention', ...closedKeys, 'events', 'notices']) show(key, skeleton);
    shell.setCount('notices',0);
    for (const key of closedKeys) {
      if (cards[key].contains(document.activeElement)) main.focus({ preventScroll: true });
      cards[key].hidden = true;
    }
    heading('attention', housingSection);
  }

  let membershipRequest;
  function checkMembership() {
    if (!membershipRequest) {
      const revision = generation;
      membershipRequest = api('/me/block').then(scope => {
        if (revision !== generation) return block;
        if (block !== undefined && changedScope(block,scope)) clearScope();
        block = scope;
        if (scope && socket?.connected && subscribed !== scope.id) {
          subscribed = scope.id;
          socket.emit('scope:subscribe', scope.id, result => {
            if (!result.ok && block?.membershipId === scope.membershipId) clearScope();
          });
        }
        return scope;
      }).finally(() => { membershipRequest = null; });
    }
    return membershipRequest;
  }

  function refresh() {
    if (activeRefresh) return activeRefresh;
    const now = new Date();
    const revision = generation;
    const notices = load('notices', now);
    const events = load('events', now);
    const currentEvents = () => revision === generation ? events : load('events', now);
    activeRefresh = (async () => {
      try {
        const scope = await checkMembership();
        context(scope ? [date(now,scope.timezone,false),groupName(scope),scope.dormitory??scope.university,
          scope.floor&&`этаж ${scope.floor}`].filter(Boolean).join(' · ') : 'Твои дела и жизнь общежития');
        heading('attention', scope ? 'Требует внимания' : housingSection);
        for (const key of closedKeys) cards[key].hidden = !scope;
        await Promise.all([revision === generation ? notices : load('notices', now), currentEvents(),
          load('attention', now), ...(scope ? closedKeys.map(key => load(key, now)) : [])]);
      } catch (error) {
        if (handleSession(error)) return;
        if (block) clearScope();
        block = undefined;
        context('Твои дела и жизнь общежития');
        heading('attention', housingSection);
        for (const key of closedKeys) cards[key].hidden = true;
        show('attention', errorHTML(noAccess(error) ? 'Доступ к группе ограничен' : 'Не удалось загрузить информацию о жилье'));
        await Promise.all([notices, currentEvents()]);
      } finally {
        main.querySelector('#home-status').textContent = '';
        activeRefresh = null;
        if (refreshAgain) { refreshAgain = false; queueRefresh(); }
      }
    })();
    return activeRefresh;
  }

  main.addEventListener('click', async event => {
    const button = event.target.closest('[data-home-retry]');
    if (!button || button.getAttribute('aria-disabled') === 'true') return;
    button.setAttribute('aria-disabled', 'true');
    const key = button.closest('[data-home-card]').dataset.homeCard;
    await (key === 'attention' && block === undefined ? refresh() : load(key));
    button.removeAttribute('aria-disabled');
  });

  function queueRefresh() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (activeRefresh) refreshAgain = true;
      else if (!document.hidden) void refresh();
    }, 150);
  }
  void refresh();
  void connectRealtime().then(connection => {
    socket = connection;
    socket.on('connect', queueRefresh);
    socket.on('disconnect', () => { subscribed = null; queueRefresh(); });
    socket.on('task:event', queueRefresh);
    socket.on('platform:event', event => {
      if (event.type==='room.access') clearScope();
      queueRefresh();
      if (event.type.startsWith('message.')) void shell.refreshCounts();
    });
    socket.on('scope:revoked', () => { clearScope(); queueRefresh(); });
  }).catch(() => {});
  const poll = setInterval(queueRefresh, 10000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) queueRefresh(); });
  window.addEventListener('pageshow', event => { if (event.persisted) queueRefresh(); });
  window.addEventListener('pagehide', event => {
    if (event.persisted) return;
    clearInterval(poll);
    clearTimeout(timer);
    socket?.disconnect();
  });
}
