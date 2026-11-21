# Dormly — проект API

Дата: 19 ноября 2026 года · Статус: контракт для согласования, перечисленные маршруты ещё не реализованы

База `/api/v1`, JSON over HTTPS, same-origin cookie sessions
Scope и ограничения: [full-spec.md](full-spec.md), таблицы: [data-model.md](data-model.md)

## Общие правила

Успех: `{ "data": ..., "meta": { "nextCursor": null } }`
Ошибка: `{ "error": { "code": "VALIDATION_ERROR", "message": "Проверьте поля", "fields": { "title": "Введите название" }, "requestId": "..." } }`
Коды ошибок стабильны для клиента, сообщения локализованы и не имеют конечной точки

| HTTP | Смысл |
| --- | --- |
| 200/201/204 | Прочитано/создано/выполнено без тела |
| 202 | Нейтрально принят запрос письма/фонового действия, не гарантия доставки |
| 400 | Некорректный JSON, cursor или query |
| 401 | Нет действующей сессии |
| 403 | Неподтверждённый email или запрещённое действие в уже доступной области |
| 404 | Не найдено либо ресурс скрыт от пользователя; никаких приватных названий в ответе |
| 409 | Дубликат, version conflict, место занято, запрещённое изменение погашенного расхода |
| 422 | Поля не прошли доменную валидацию |
| 429 | Лимит, с Retry-After |
| 500/503 | Внутренняя ошибка/временная недоступность без stack trace |

Все защищённые маршруты проверяют сессию и разрешения независимо от frontend
Проверки read/write/replay одинаковы для вложенных URL — parent blockId сверяется с фактической записью child
Неизвестные поля role/userId/blockId в изменениях владельца не принимаются, allowlist свойств задаётся схемой

Дата-время — ISO 8601 с offset на входе, UTC на выходе плюс отдельная IANA timezone
Деньги — `"amountMinor": "120000"`, валюта RUB; количество товара — decimal string, не float
Пагинация: default 20, max 50, поиск max 20; cursor непрозрачный, связан с фильтром и стабильной сортировкой
GET не изменяет состояние, кроме технического учёта лимитов/сессии

POST/PATCH/DELETE требуют CSRF-token + разрешённый Origin; login/register тоже защищены от cross-site запросов
`GET /auth/csrf` выдаёт связанный с pre-auth/session токен, после login его обновляют
Серверные cookie HttpOnly/Secure в production, токены не передаются в localStorage

Для обновлений — `version` в body, сервер атомарно сравнивает её с текущей
Для повторяемых созданий — `Idempotency-Key` (UUID); тот же actor/scope/key/body возвращает тот же результат, другой body → 409
Для финансов operationId уникален постоянно, не только в краткоживущем кешировании ответа

## Этап 1 — инфраструктура

| Метод и путь | Назначение |
| --- | --- |
| `GET /health/live` | Жизнеспособность процесса, без секретов |
| `GET /health/ready` | Доступность БД/нужных миграций после этапа 2 |

Это API-префикс: полный путь, например `/api/v1/health/live`

## Этап 2 — auth

| Метод и путь | Вход / результат |
| --- | --- |
| `GET /auth/csrf` | CSRF bootstrap, без раскрытия чужого аккаунта |
| `POST /auth/register` | name, email, username, password → pending account, новая pending-session, письмо |
| `POST /auth/login` | email, password → собственная краткая проекция, ротация сессии |
| `POST /auth/logout` | Отзыв текущей сессии и сокета → 204 |
| `GET /auth/session` | Свой id/name/username/status/emailVerified; никакого password_hash |
| `POST /auth/email/verify` | token → атомарное подтверждение |
| `POST /auth/email/resend` | Для своей pending-session; ограничение частоты → 202 |
| `POST /auth/password/forgot` | email → нейтральный 202 независимо от существования |
| `POST /auth/password/reset` | token, newPassword → отзыв сессий, 204 |
| `POST /auth/password/change` | currentPassword, newPassword; действующая сессия и CSRF |

Login возвращает одинаковую ошибку для неверного пароля/несуществующего аккаунта
Сроки токенов и правила нормализации задаются после утверждения full-spec, уникальность — транзакция/БД

## Этап 3 — профили, поиск, справочники и группы

| Метод и путь | Доступ и действие |
| --- | --- |
| `GET /me` | Свой профиль, включая email и заявленное проживание |
| `PATCH /me` | Свои name/username/about/interests/declared location/avatarFileId, version |
| `GET /me/privacy` / `PATCH /me/privacy` | Разрешённые privacy flags, без изменения ролей |
| `GET /users?query=&universityId=&interest=&cursor=` | Только публичные проекции, verified session, privacy-aware фильтры, max 20 |
| `GET /users/by-username/:username` | Публичный профиль, без email/скрытых сведений |
| `POST /files` | Multipart avatar/event-cover, формат и лимит, возвращает только собственный fileId |
| `GET /files/:id` | Публичный аватар либо разрешённая обложка; для приватного scope нужна проверка |
| `GET /universities?query=` | Подтверждённый справочник, без списка жильцов |
| `GET /universities/:id/dormitories` | Разрешённый справочник |
| `GET /dormitories/:id/floors` | Иерархия без данных пользователей |
| `GET /floors/:id/blocks` | Минимальные поля официальных групп, не их задачи/участники |
| `POST /directory-proposals` | Предложение отсутствующего вуза/общежития/этажа, не прямое утверждение |
| `POST /block-requests` | Заявка на группу, не выдаёт роль admin |
| `GET /me/block` | Свой подтверждённый блок либо null/onboarding |
| `GET /blocks/:blockId/members` | Active membership, только разрешённые профили соседей |
| `POST /blocks/:blockId/invitations` | Admin, inviteeId; адресат не выбирается через email-экспорт |
| `GET /me/invitations` | Только свои |
| `POST /invitations/:id/accept` | Только адресат; recheck inviter/group/membership в транзакции |
| `POST /invitations/:id/decline` | Только адресат |
| `DELETE /invitations/:id` | Действующий admin соответствующей группы |
| `POST /blocks/:blockId/leave` | Свой выход; проверка последнего admin, revoke subscriptions |
| `DELETE /blocks/:blockId/members/:userId` | Admin; нельзя обойти last-admin guard |
| `POST /blocks/:blockId/admin-transfer` | Текущий admin, target active user, повторная проверка/подтверждение |
| `GET /moderation/block-requests` | Только moderator, ограниченная выдача |
| `POST /moderation/block-requests/:id/decision` | approve/reject и reason; approve задаёт первого admin атомарно |
| `POST /moderation/directory-proposals/:id/decision` | Проверяемая модерация справочника |

Новый username принимается тем же способом, что при регистрации, конфликт → 409
Нет публичного endpoint установки platform_role

## Этап 4 — задачи и дежурства

Общий guard для всех маршрутов группы: active membership + проверка author/admin для изменяющих защищённых действий

| Метод и путь | Назначение |
| --- | --- |
| `GET /blocks/:blockId/tasks` | status/category/assigneeId/dueFrom/dueTo/sort/cursor |
| `POST /blocks/:blockId/tasks` | title, category, assigneeIds, dueAt; Idempotency-Key |
| `GET /tasks/:id` | Только участник фактической группы |
| `PATCH /tasks/:id` | Разрешённые поля, status active/done и version |
| `DELETE /tasks/:id` | Автор/admin, version; soft delete, подтверждение в UI |
| `GET /tasks/:id/history` | Автор изменений/даты без приватных полей профилей |
| `GET /blocks/:blockId/task-series` / `POST /blocks/:blockId/task-series` | Список/создание расписания |
| `PATCH /task-series/:id` | Изменения только будущих экземпляров, version |
| `DELETE /task-series/:id` | Остановка будущего повторения, не удаление выполненного |
| `GET /blocks/:blockId/calendar?from=&to=&category=` | Задачи/дежурства на ограниченный диапазон |
| `POST /blocks/:blockId/task-imports` | Opt-in batch, source ids и явное сопоставление исполнителей |
| `GET /blocks/:blockId/sync?cursor=` | Доступные изменения или указание full refetch после устаревшего cursor |

Пример тела создания:

```json
{
  "title": "Убрать кухню",
  "category": "kitchen",
  "assigneeIds": ["uuid-A", "uuid-B"],
  "dueAt": "2026-12-01T18:00:00+03:00"
}
```

Строки uuid-A/B здесь — обозначения, не валидные данные для запроса
Сервер назначает id/createdBy/blockId/version; исполнитель должен иметь active membership той же группы
Существующий title с точкой сохраняется как введён пользователем

## Этап 5 — покупки

| Метод и путь | Назначение |
| --- | --- |
| `GET /blocks/:blockId/shopping-lists` / `POST /blocks/:blockId/shopping-lists` | Списки / новый список |
| `PATCH /shopping-lists/:id` | Название или archive, author/admin, version |
| `GET /shopping-lists/:id/items` / `POST /shopping-lists/:id/items` | Товары / добавление |
| `PATCH /shopping-items/:id` | Поля или bought, version; автор действия из сессии |
| `DELETE /shopping-items/:id` | Author/admin, version, подтверждение |
| `GET /shopping-lists/:id/history` | Изменения списка/товаров |

Тело товара: title, quantity decimal string, unit, estimatedMinor integer string|null, assigneeId|null
Никаких платежных полей и автоматического POST расхода при bought

## Этап 6 — деньги

| Метод и путь | Назначение |
| --- | --- |
| `GET /blocks/:blockId/expenses` / `POST /blocks/:blockId/expenses` | История / создание с постоянным operationId и Idempotency-Key |
| `GET /expenses/:id` | Текущая ревизия и доли |
| `POST /expenses/:id/revisions` | Новая ревизия с reason и expected version |
| `POST /expenses/:id/void` | Серверное сторно с reason, не DELETE истории |
| `GET /expenses/:id/history` | Ревизии и аудит разрешённой области |
| `GET /blocks/:blockId/balances` | Производные балансы и обязательства в копейках |
| `POST /expenses/:id/settlements` | Pending отметка о расчёте, debtor/creditor и amountMinor |
| `POST /settlements/:id/confirm` | Только вторая сторона, остаток проверяется транзакционно |
| `POST /settlements/:id/reject` | Вторая сторона, причина |
| `POST /settlements/:id/reversal-requests` | Запрос сторно, подтверждается второй стороной отдельным решением |
| `POST /settlement-reversals/:id/confirm` | Вторая сторона, аудит и компенсирующая проводка |

В data model reversal request хранится в `settlement_reversal_requests` с requester/approver/status; допустимые переходы окончательно утверждаются до этапа 6
Исходная сумма >0, равные доли сервер вычисляет сам; manual shares должны точно сходиться
Валюта RUB, exact decimals в UI конвертируются в minor string; сервер повторно валидирует
При выходе из блока данные не удаляются, endpoint личной выписки не обещан до решения D08

## Этап 7 — чаты и жалобы

| Метод и путь | Назначение |
| --- | --- |
| `GET /chats` | Разрешённые direct/group с unread |
| `POST /chats/direct` | peerId, idempotent одна пара; запрет self и blocked |
| `GET /chats/:id/messages?cursor=` | Разрешённая история текущего epoch |
| `POST /chats/:id/messages` | body 1–4000 символов, clientMessageId; после commit realtime |
| `PATCH /messages/:id` | Только автор, body и version |
| `DELETE /messages/:id` | Только автор, tombstone и аудит |
| `POST /chats/:id/read` | lastReadSeq как строка; монотонная доступная граница |
| `GET /chats/:id/search?query=&cursor=` | Только доступный чат и видимая история |
| `GET /me/blocked-users` / `POST /me/blocked-users` | Собственный список / блокировка userId |
| `DELETE /me/blocked-users/:userId` | Снять свою блокировку |
| `POST /reports` | targetType/id, reason; нельзя прикладывать чужой закрытый ресурс без доступа |
| `GET /moderation/reports` / `POST /moderation/reports/:id/actions` | Назначенные случаи, ограниченный контекст, аудит |

На первом запуске сообщения отправляются через REST; Socket.IO доставляет события, чтобы не дублировать правила записи двумя независимыми путями

## Этап 8 — мероприятия

| Метод и путь | Назначение |
| --- | --- |
| `GET /events` / `POST /events` | Разрешённые события / создать в разрешённом scope |
| `GET /events/:id` / `PATCH /events/:id` | Чтение / организатор, version |
| `POST /events/:id/cancel` | Организатор, reason, version |
| `POST /events/:id/participation` | Запись себя, атомарная capacity check |
| `DELETE /events/:id/participation` | Отмена собственного участия |
| `GET /events/:id/participants` | Только разрешённые публичные поля участников |
| `GET /me/events` | Собственные и посещаемые доступные события |

Сервер не подставляет место из профиля, upload cover проверяет владение и разрешённый формат

## Этап 9 — уведомления

| Метод и путь | Назначение |
| --- | --- |
| `GET /me/notifications?cursor=` | Свои read/unread и счётчик |
| `PATCH /me/notifications/:id` | read=true/false, только своё |
| `POST /me/notifications/read-all` | throughCursor/seenBefore |
| `GET /me/notification-preferences` / `PATCH /me/notification-preferences` | Настройки разрешённых типов |

Ссылка из уведомления не является токеном доступа к ресурсу

## Realtime с этапа 4

Handshake использует серверную сессию и разрешённый Origin; комнаты выбирает сервер после проверки membership, а не произвольная строка клиента
Клиент может запрашивать `subscribe` на scope, сервер проверяет права и возвращает ack
Первые типы: `task.changed`, `task.deleted`, затем `shopping.changed`, `expense.changed`, `message.created/updated/deleted`, `event.changed`, `notification.created/read`, `membership.revoked`

Envelope: `{ eventId, type, scope, resourceId, version, occurredAt }`
В уведомлении изменения не рассылаются email, room labels и тексты закрытых сообщений посторонним
Клиент дедуплицирует eventId и подтягивает разрешённую проекцию; для сообщений возможен разрешённый payload после повторной проверки подписки
Reconnect → REST history/sync/refetch, устаревший cursor → полный разрешённый снимок
При revoked membership сервер отписывает все сессии пользователя от scope; последующий запрос получает отказ

## Лимиты и наблюдение

Начальные лимиты — предложения: search 30/min/account, login 5/min/IP+email-key, message 60/min/account, max body JSON 64 KiB, upload 5 MiB
Дополнительные IP/global limits, распределение при scale-out и корректное доверие прокси определяются в реализации
Ошибки и лимиты логируются без содержимого сообщений/паролей/токенов
Контракты превратятся в OpenAPI/JSON schemas вместе с кодом этапа, пока этот документ не является опубликованным OpenAPI-сервером
