const formats = {
  block: { name: 'Блок', heading: 'Мой блок', genitive: 'блока', accusative: 'блок', created: 'Блок создан' },
  room: { name: 'Комната', heading: 'Моя комната', genitive: 'комнаты', accusative: 'комнату', created: 'Комната создана' },
  apartment: { name: 'Квартира', heading: 'Моя квартира', genitive: 'квартиры', accusative: 'квартиру', created: 'Квартира создана' }
};

export const housingSection = 'Моё жильё';
export const invitationCode = 'Код приглашения';
export const housingFormat = kind => Object.hasOwn(formats, kind) ? formats[kind] : formats.block;
export const housingOptions = Object.entries(formats).map(([kind, format]) =>
  [kind, kind === 'room' ? 'Отдельная комната' : format.name]);
export const groupName = group => `${housingFormat(group.kind).name} ${group.label}`;

export function activeScope(group) {
  return group?.roomId && new URLSearchParams(location.search).get('scope') === 'room' ? 'room' : 'group';
}

export function selectScope(group, roomId, clearSelection = false) {
  const url = new URL(location.href);
  if (clearSelection) url.searchParams.delete('select');
  if (group?.roomId && roomId === group.roomId) url.searchParams.set('scope', 'room');
  else url.searchParams.delete('scope');
  history.replaceState(history.state, '', url);
}

export function scopeTabs(group, escape) {
  if (!group?.roomId) return '';
  const url = new URL(location.href);
  url.searchParams.delete('select');
  const selected = activeScope(group);
  return '<nav class="live-toolbar" aria-label="Область доступа">' +
    [['group', 'Общие'], ['room', 'Моя комната']].map(([scope, label]) => {
      if (scope === 'group') url.searchParams.delete('scope');
      else url.searchParams.set('scope', scope);
      return `<a class="button ${selected === scope ? 'primary' : 'secondary'}" href="${escape(url.pathname + url.search)}"${selected === scope ? ' aria-current="page"' : ''}>${label}</a>`;
    }).join('') + '</nav>';
}

export const scopeLabel = roomId => roomId ? 'Моя комната' : 'Вся группа';

export const changedScope = (before, after) => before?.membershipId !== after?.membershipId ||
  before?.roomId !== after?.roomId || before?.roomEpoch !== after?.roomEpoch;
