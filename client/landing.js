import { api } from './api.js';

api('/auth/session').then(actor => {
  const destination = actor.emailVerified ? '/app' : '/verify-email';
  document.querySelector('.header .brand').href = destination;
  const primary = document.querySelector('.public-actions .primary');
  primary.href = destination;
  primary.textContent = actor.emailVerified ? 'Открыть кабинет' : 'Подтвердить почту';
}).catch(() => {
  // The links to sign in and register remain available to guests.
});
