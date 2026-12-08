# Dormly — техническая спецификация

Спецификация backend. Реализация этапов 2–9 и рабочие отклонения описаны в [local-platform.md](local-platform.md). Продуктовые правила утверждены в [product.md](product.md); технические предложения подтверждаются с backend до соответствующего этапа
Код текущего клиента и финансовые гипотезы [business.md](business.md) этим документом не изменяются

## Архитектура и границы

Один origin: TLS-прокси → Node.js/Fastify → PostgreSQL; тот же API обслуживает клиент и Socket.IO
Worker выполняет почту, генерацию дежурств, напоминания и доставку durable outbox
Маршрут → сессия → схема → policy ресурса → сервис → транзакция → проекция ответа
Клиентские userId/role/membershipStatus/баланс не являются источником прав; notification не зависит от DOM

| Область | Техническое предложение |
| --- | --- |
| Клиент | Существующие HTML/CSS/JS, затем ES-модули без переписывания на React |
| Сервер | Node.js 24 LTS, Fastify 5, TypeScript |
| Данные | PostgreSQL 18, pg, параметризованный SQL и версионируемые SQL-миграции |
| Обновления | Socket.IO 4; одна API-реплика и worker для пилота |
| Вход | Непрозрачные серверные сессии PostgreSQL, Argon2id |
| Почта/файлы | SMTP / локальный почтовый приёмник; private volume / S3-совместимое хранилище |
| Тесты/запуск | Node test runner, реальный PostgreSQL, Playwright; Docker Compose, TLS и постоянные volumes |

Patch/minor и теги образов фиксируются после проверки совместимости, не считаются установленными
Redis, микросервисы и внешний поиск для первого пилота не предложены; несколько API-реплик потребуют общего rate limit и адаптера Socket.IO

Будущие пути: client/{api,auth,navigation,modules,shared}, server/{app.ts,worker.ts,modules,policies,db/migrations,jobs}, tests/{unit,integration,e2e,fixtures}, ops/
Каталоги и конфигурация вводятся по [этапам](delivery.md#этапы)
После этапа 4 авторизованные задачи читаются из API; localStorage остаётся для UI и явного импорта

## Решения D01–D13

| ID | Вопрос | Статус / техническое решение | Когда необходимо |
| --- | --- | --- | --- |
| D01 | Стек и размер пилота | Существующий JS-клиент, Node 24 LTS/Fastify/TypeScript/pg, PostgreSQL 18, Socket.IO; один API-инстанс + worker; без React/микросервисов на старте | До этапа 2 |
| D02 | Username, email, пароль и session lifetime | Username ASCII lower-case 3–24, email trim/lower без удаления alias, пароль 15–128, session idle 7/absolute 30 дней | До этапа 2 |
| D03 | Кто подтверждает группу/проживание и назначает первого admin | Утверждено: создатель блока — admin; вступление по приглашению/заявке; принадлежность к иерархии и выдача служебной роли уточняются отдельно | До этапа 3 |
| D04 | Права участников и администратора | Утверждено: статус — ответственные/автор/admin, без ответственных — любой участник; править/удалять задачу/товар может автор/admin, расходы — только автор/плательщик с аудитом; admin не читает DM | До этапа 3 |
| D05 | Одновременное членство и переход между блоками | Один active блок на пользователя для пилота; профиль не меняет членство, последнему admin нужна передача | До этапа 3 |
| D06 | Приватность/поиск | Name/username/avatar видны вошедшим; email скрыт; остальное opt-in; max 20 результатов, без экспорта; открытые события — для вошедших Dormly | До этапа 3 |
| D07 | Деньги и спорные операции | RUB/копейки, равное или ручное деление, двустороннее подтверждение погашения, сторно вместо переписывания; предложенный лимит 100000000 копеек | До этапа 6 |
| D08 | Долги и история после выхода | Выход сразу отзывает групповой доступ, обязательства не стираются; решить ограниченную личную выписку/порядок спора без открытия чужих данных | До этапа 6 |
| D09 | История чата, блокировки, жалобы | История с начала текущего membership epoch; block останавливает DM, не групповой чат; moderator видит только контекст случая | До этапа 7 |
| D10 | Расписания и уведомления | Утверждено: timezone общежития, разовые/повторения, предупреждение пересечений, правка экземпляра/последующей серии, in-app 30 дней, task −24ч/event −1ч без автора; DST/планировщик уточнить | До этапа 4/9 |
| D11 | Хостинг, почта, данные и бюджет | Выбрать сервер/регион/SMTP/файлы, владельца домена, backup и оператора; определить retention, удаление аккаунта и локальные требования обработки данных | До подключения реальных студентов и production |
| D12 | Перенос демо | Не удалять localStorage; отдельный opt-in preview/import, сопоставление имён реальным аккаунтам | До этапа 4 |
| D13 | Производительность и эксплуатация | Согласовать размер группы/пилота, concurrent users, latency, RPO/RTO, поддержку и модерацию | До нагрузочной приёмки и запуска |

Q-01–Q-12 имеют приоритет над предложениями D03/D04/D10; остальные параметры, сроки хранения и операционные процедуры не считаются принятыми автоматически
До кода уточнить DST и смену timezone, диапазон генерации/исключения серии, пересчёт напоминаний при переносе/отмене, события менее чем за 24 часа/1 час и опоздавшие jobs
Также согласовать общие схемы ещё не утверждённых полей, полную матрицу адресатов без автора, измерение ≤5 секунд от commit до онлайн-клиента и нагрузку
Постоянная уникальность покупки/расхода обязательна, TTL ключей 24 часа — только техническое предложение

## Безопасность и эксплуатация

| Область | Ограничения |
| --- | --- |
| Сессия | Случайный token ≥256 бит, в БД hash; ротация при входе/смене привилегий, revoke на logout/reset |
| Cookie | Production: __Host-dormly_session, HttpOnly, Secure, SameSite=Lax, Path=/, без Domain; HTTP development — иное имя без __Host-, небезопасный режим запрещён в production |
| Сроки — предложения | Idle 7 дней, absolute 30 дней; verification 24 часа, reset 30 минут |
| Пароль — предложение | 15–128 Unicode-символов, без обязательных классов, разрешена вставка; не обрезать и не логировать |
| Хеширование | Argon2id минимум m=19456 KiB, t=2, p=1; калибровка сервера, ограничение параллельных хешей |
| CSRF/Origin | POST/PATCH/DELETE, login/register и socket handshake; pre-auth/session CSRF bootstrap, обновление после login |
| Токены почты | Одноразовые purpose/expiry, только hash; POST подтверждает email, GET ссылки не расходует токен сканером |
| Приватность | Заявленное проживание ≠ membership; active membership + verified affiliation для floor/dorm; скрытые поля исключены из поиска и счётчиков |
| Модерация | Оператор назначает первого moderator; нет публичного повышения role и общего endpoint чтения DM; контекст жалобы ограничен случаем и аудитом |
| Upload | JPEG/PNG/WebP, проверка реального формата/размеров, ≤5 MiB, декодирование/перекодирование, удаление EXIF; пользовательский SVG запрещён, проектные SVG доверенные |
| Файловые права | Привязка только собственного fileId; приватная обложка выдаётся после проверки события |
| Логи | requestId/error code/actorId; без паролей, tokens, cookies, reset URL, содержимого сообщений и точного проживания |
| Эксплуатация | Liveness без секретов; readiness БД/миграций; jobs с lease/retry/backoff/dedupe, контроль backlog и задержки |
| Допуск к пилоту | HTTPS, лимиты, восстановление backup БД/файлов, мониторинг и порядок жалоб; RPO/RTO, retention, размещение и обязанности оператора — D11/D13 |

Login не различает неверный пароль и отсутствующий аккаунт; forgot всегда нейтральный
Занятость email при регистрации — явно ограничиваемый по частоте компромисс уникальности
Reset отзывает сессии/сокеты, отзыв членства закрывает subscriptions; права проверяются и перед realtime-отправкой
Параметры password hashing и версии библиотек перепроверяются перед реализацией, не выдаются за действующую защиту

Будущие server-only настройки:
`NODE_ENV, PORT, APP_ORIGIN, DATABASE_URL, SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, MAIL_FROM, UPLOAD_DRIVER, UPLOAD_DIR, S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY`
.env исключается из Git, .env.example не содержит рабочих ключей; JWT signing key для выбранной схемы сессий не нужен

## HTTP и форматы

База **/api/v1**, JSON over HTTPS, same-origin cookie sessions
Успех: `{ "data": ..., "meta": { "nextCursor": null } }`
Ошибка: `{ "error": { "code": "VALIDATION_ERROR", "message": "Проверьте поля", "fields": { "title": "Введите название" }, "requestId": "..." } }`
Коды стабильны; локализованный служебный текст без конечной точки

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

Сессия/policy проверяются для read/write/replay; parent blockId сверяется с фактической областью child
Allowlist полей не принимает подменённые role/userId/blockId владельца; никакого SELECT * для публичной проекции
Вход даты — ISO 8601 с offset, выход — UTC + IANA timezone
Деньги: `"amountMinor": "120000"`, RUB, integer decimal string; количество — decimal string, не float
Pagination: default 20, max 50, search max 20; непрозрачный cursor связан с фильтрами и стабильной сортировкой
GET не меняет состояние кроме технического учёта сессии/лимитов
Version в body сравнивается атомарно; повтор actor/scope/Idempotency-Key/body возвращает тот же результат, другой body → 409
Idempotency-Key — UUID, кеш предложен на 24 часа; финансовый operationId уникален постоянно
Отказ/истечение прав проверяется до возврата кешированного ответа

## Контракты API

Все пути ниже относительны к /api/v1. Фактический объём локальной версии описан в [local-platform.md](local-platform.md)

### 1. инфраструктура

| Метод и путь | Назначение |
| --- | --- |
| `GET /health/live` | Жизнеспособность процесса, без секретов |
| `GET /health/ready` | Доступность БД/нужных миграций после этапа 2 |

### 2. auth

| Метод и путь | Вход / результат |
| --- | --- |
| `GET /auth/csrf` | CSRF bootstrap, без раскрытия чужого аккаунта |
| `POST /auth/register` | name, email, username, password и необязательный UUID `universityId` → pending account, новая pending-session, письмо. Вуз записывается в профиль в той же транзакции. Неизвестный UUID даёт `422 INVALID_UNIVERSITY` |
| `POST /auth/login` | email, password → собственная краткая проекция, ротация сессии |
| `POST /auth/logout` | Отзыв текущей сессии и сокета → 204 |
| `GET /auth/session` | Свой id/name/username/status/emailVerified; никакого password_hash |
| `POST /auth/email/verify` | token → атомарное подтверждение |
| `POST /auth/email/resend` | Для своей pending-session; ограничение частоты → 202 |
| `POST /auth/password/forgot` | email → нейтральный 202 независимо от существования |
| `POST /auth/password/reset` | token, newPassword → отзыв сессий, 204 |
| `POST /auth/password/change` | currentPassword, newPassword; действующая сессия и CSRF |

### 3. профили, поиск, справочники и группы

| Метод и путь | Доступ и действие |
| --- | --- |
| `GET /me` | Свой профиль, включая email и заявленное проживание |
| `PATCH /me` | Свои name/username/about/interests/declared location/avatarFileId, version |
| `GET /me/privacy` / `PATCH /me/privacy` | Разрешённые privacy flags, без изменения ролей |
| `GET /users?query=&universityId=&interest=&cursor=` | Только публичные проекции, verified session, privacy-aware фильтры, max 20 |
| `GET /users/by-username/:username` | Публичный профиль, без email/скрытых сведений |
| `POST /files` | Multipart avatar/event-cover, формат и лимит, возвращает только собственный fileId |
| `GET /files/:id` | Публичный аватар либо разрешённая обложка; для приватного scope нужна проверка |
| `GET /universities?query=&limit=&cursor=` | Публичный справочник названий и городов для регистрации и кабинета. Возвращает `{data, meta: {nextCursor}}` |
| `GET /universities/:id` | Публичное получение карточки вуза по UUID. Возвращает `{data}` или `404` |
| `GET /universities/:id/dormitories` | Справочник для подтверждённой сессии. Возвращает `id`, `name`, `address` (может быть `null`), `timezone`, `hasFloorRange` и `status` (`verified` или `unverified`) |
| `GET /dormitories/:id/floors` | Доступные этажи по номеру с `status`. Объединённые записи исключены из справочника |
| `GET /floors/:id/blocks` | Минимальные поля официальных групп, не их задачи/участники |
| `POST /directory-proposals` | Для общежития `{kind:'dormitory', universityId, name, city, street, house}`. `201` возвращает добавленное `unverified` общежитие; `200` возвращает существующее по совпавшему адресу. Предложения вуза и прежнего типа этажа сохраняются для модерации (`202`) |
| `GET /blocks?universityId=&dormitoryId=&floorId=&query=` | До 50 подходящих проверенных групп с UUID, названием, форматом `kind` и местом. Только `universityId` обязателен. Членство и закрытые данные маршрут не выдаёт |
| `POST /blocks` | Создать закрытую жилую группу. `kind` принимает `block` (по умолчанию), `room` или `apartment`. Обязательны `universityId` и `label`, общежитие и этаж необязательны. Этаж передаётся через `floorId` или `floorNumber` (1–99). Для прежних клиентов `floorId` также определяет вуз и общежитие. Создатель получает роль администратора |
| `PATCH /blocks/:blockId/location` | Администратор заменяет местоположение той же структурой без `label`. Клиент передаёт `locationVersion` из `/me/block` для защиты от устаревшего сохранения. При смене места подтверждение блока сбрасывается, история и членство сохраняются |
| `POST /blocks/:blockId/join-requests` | Заявка на вступление без доступа до одобрения |
| `GET /blocks/:blockId/join-requests` | Только admin данного блока |
| `POST /join-requests/:id/decision` | Admin соответствующего блока, approve/reject; idempotent переход |
| `GET /me/block` | Текущая группа с `kind` и своим `roomId` (может быть `null`). При отсутствии группы возвращает `null` |
| `GET /blocks/:blockId/members` | Активные участники группы, разрешённые поля их профилей и назначенный `roomId` |
| `GET /blocks/:blockId/rooms` | Список `{id,label}` для активных участников группы |
| `POST /blocks/:blockId/rooms` | Администратор блока или квартиры передаёт `{label}`. Дубликат номера возвращает `409`. В отдельной комнате вложенных комнат нет |
| `PATCH /blocks/:blockId/members/:userId/room` | Администратор назначает активному участнику `{roomId}` своей группы или сбрасывает назначение через `{roomId:null}`. Смена комнаты снимает назначения с активных задач прежней комнаты в той же транзакции |
| `POST /blocks/:blockId/invitations` | Admin, inviteeId; адресат не выбирается через email-экспорт |
| `GET /me/invitations` | Только свои |
| `POST /invitations/:id/accept` | Только адресат; recheck inviter/group/membership в транзакции |
| `POST /invitations/:id/decline` | Только адресат |
| `DELETE /invitations/:id` | Действующий admin соответствующей группы |
| `POST /blocks/:blockId/leave` | Свой выход и отзыв подписок. `successorId` передаёт роль активному участнику в той же транзакции. `archive: true, onlyIfAlone: true` архивирует блок при отсутствии других участников |
| `DELETE /blocks/:blockId/members/:userId` | Admin; нельзя обойти last-admin guard |
| `POST /blocks/:blockId/admin-transfer` | Текущий admin, target active user, повторная проверка/подтверждение |
| `GET /moderation/block-requests` | Только moderator, ограниченная выдача вместе с `kind` и `locationVersion` |
| `POST /moderation/block-requests/:id/decision` | Проверяет `decision` и `locationVersion` из просмотренной заявки. Устаревшая версия возвращает `409` |
| `POST /moderation/directory-proposals/:id/decision` | Проверяемая модерация справочника |
| `GET /moderation/residences` | Очередь пользовательских общежитий и этажей для модератора |
| `POST /moderation/dormitories/:id/decision` | `verify` или `merge` с `targetId` подтверждённого общежития того же вуза. Объединение переносит ссылки, сохраняет исходную запись для повторного поиска по её адресу и полностью отменяется при конфликте |
| `POST /moderation/floors/:id/verify` | Подтверждение этажа после проверки общежития |

### 4. задачи и дежурства

| Метод и путь | Назначение |
| --- | --- |
| `GET /blocks/:blockId/tasks` | Общие задачи группы и задачи своей комнаты. Фильтры status/category/assigneeId/dueFrom/dueTo/sort/cursor |
| `POST /blocks/:blockId/tasks` | `title`, `category`, `assigneeIds`, `dueAt`, необязательный `roomId` и заголовок `Idempotency-Key`. Без `roomId` задача общая. Для задачи комнаты создатель и исполнители должны состоять в ней |
| `GET /tasks/:id` | Общий доступ внутри группы или доступ внутри комнаты. Недоступная задача возвращает `404` |
| `PATCH /tasks/:id` | Поля задачи, включая необязательный assigneeIds=[], author/admin, version |
| `PATCH /tasks/:id/status` | active/done и version, отдельная проверка прав статуса |
| `POST /tasks/:id/claim` | Взять неназначенную задачу на себя; active membership, атомарная проверка version/текущих назначений |
| `DELETE /tasks/:id` | Автор/admin, version; soft delete, подтверждение в UI |
| `GET /tasks/:id/history` | Автор изменений/даты без приватных полей профилей |
| `GET /blocks/:blockId/task-series` / `POST /blocks/:blockId/task-series` | Список и создание общих и комнатных расписаний |
| `PATCH /task-series/:id` | Изменить выбранный и последующие экземпляры серии, version и fromOccurrence; завершённая история не переписывается |
| `PATCH /tasks/:id` для экземпляра | Правка только выбранного экземпляра, сохранение исключения серии |
| `DELETE /task-series/:id` | Остановка будущего повторения, не удаление выполненного |
| `GET /blocks/:blockId/calendar?from=&to=&category=` | Общие задачи и дежурства, плюс задачи комнаты участника, на ограниченный диапазон |
| `POST /blocks/:blockId/task-imports` | Opt-in batch, source ids и явное сопоставление исполнителей |
| `GET /blocks/:blockId/sync?cursor=` | Доступные изменения или указание full refetch после устаревшего cursor |

### Область доступа жилой группы

Миграция `014_residential_scopes.sql` добавляет необязательный `room_id` к сериям дежурств, спискам покупок и расходам. `NULL` означает общую запись, в том числе для уже сохранённых данных. Область фиксируется при создании. Существующие маршруты списка задач, календаря, серий, покупок, расходов и балансов принимают `scope=group|room|all`. При отсутствии параметра возвращаются обе доступные области. `scope=room` обращается к комнате текущего участника.

При создании задачи, серии, списка покупок или расхода можно передать `roomId` текущей комнаты. Прямые запросы по ID проверяют область родительского ресурса, включая историю, назначение и изменение. Администратор получает доступ к комнатной записи по тому же правилу членства. События Socket.IO и уведомления проверяют текущий доступ через `residential_scope_access` и представления модулей.

`GET /chats` возвращает диалог `kind: 'room'` с `roomLabel` и идентификатором текущего периода `roomEpoch`. Чтение, поиск, счётчик, изменения сообщений и доставка используют начало этого периода. `GET /me/block` также возвращает свой `roomEpoch` для обновления интерфейса после переезда.

`GET /me/financial-obligations` возвращает собственные открытые долги и погашения по расходам, полные карточки которых потеряли доступность после переезда или выхода из группы. Выписка исключает сторонние доли, описания и комментарии. Текущие редакции, долг и погашения по-прежнему используют единый денежный журнал в копейках. Прежние контрагенты могут запросить, подтвердить и отменить своё погашение через существующие маршруты.

### 5. покупки

| Метод и путь | Назначение |
| --- | --- |
| `GET /blocks/:blockId/shopping-lists` / `POST /blocks/:blockId/shopping-lists` | Списки / новый список |
| `PATCH /shopping-lists/:id` | Название или archive, author/admin, version |
| `GET /shopping-lists/:id/items` / `POST /shopping-lists/:id/items` | Товары / добавление |
| `PATCH /shopping-items/:id` | Поля или bought, version; автор действия из сессии |
| `DELETE /shopping-items/:id` | Author/admin, version, подтверждение |
| `GET /shopping-lists/:id/history` | Изменения списка/товаров |

### 6. деньги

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

### 7. чаты и жалобы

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

### 8. мероприятия

| Метод и путь | Назначение |
| --- | --- |
| `GET /events` | Страница доступных мероприятий. Фильтры `type`, `visibility` и `upcoming` |
| `POST /events` | Создать мероприятие в разрешённой области |
| `GET /events/:id` / `PATCH /events/:id` | Чтение / организатор, version |
| `POST /events/:id/cancel` | Организатор, reason, version |
| `POST /events/:id/participation` | Запись себя, атомарная capacity check |
| `DELETE /events/:id/participation` | Отмена собственного участия |
| `GET /events/:id/participants` | Только разрешённые публичные поля участников |
| `GET /me/events` | Собственные мероприятия и мероприятия с активным участием. Принимает те же фильтры и параметры пагинации |

Оба списка возвращают `{data, meta: {nextCursor, types}}`. `limit` принимает значения от 1 до 100, по умолчанию 10. Для продолжения передайте `cursor=nextCursor` с прежними фильтрами. `nextCursor: null` означает конец списка. Сортировка по времени начала и ID сохраняет порядок при совпадающем времени. `upcoming=true` выбирает будущие неотменённые мероприятия. `meta.types` содержит типы из всех мероприятий, доступных пользователю, независимо от фильтров и страницы. Права доступа проверяются на каждом запросе.

### 9. уведомления

| Метод и путь | Назначение |
| --- | --- |
| `GET /me/notifications?cursor=` | Свои read/unread и счётчик |
| `PATCH /me/notifications/:id` | read=true/false, только своё |
| `POST /me/notifications/read-all` | throughCursor/seenBefore |
| `GET /me/notification-preferences` / `PATCH /me/notification-preferences` | Настройки разрешённых типов |

### Уточнения тел и переходов

| Модуль | Контракт |
| --- | --- |
| Auth | Нормализация и сроки — D02; уникальность на БД, token расходуется атомарно |
| Me / поиск | Новый username проверяется как register; конфликт 409, userId сохраняется; публичного setter platform_role нет |
| Task scope | В ответах `roomId:null` означает общую задачу. Область фиксируется при создании. Для чтения, истории, изменения и удаления комнатной задачи требуется членство в самой комнате, включая администратора |
| Пример task | `{"title":"Убрать кухню","category":"kitchen","assigneeIds":["uuid-A","uuid-B"],"dueAt":"2026-12-01T18:00:00+03:00"}`; uuid-A/B — обозначения, не валидные UUID |
| Shopping item | title, quantity decimal string, unit, estimatedMinor integer string или null, assigneeId или null |
| POST /shopping-items/:id/expense | actualAmountMinor, payerId, participantIds/доли, operationId и Idempotency-Key; active membership того же блока; одна транзакция и UNIQUE source_shopping_item_id |
| Повтор переноса | Новый ключ или истёкший кеш не создаёт второй expense; изменённые параметры — явная ревизия существующего расхода, не тихая перезапись |
| Expense | Amount >0; equal считает сервер, manual shares точно сходятся; confirmed settlement блокирует простую коррекцию до согласованного reversal |
| Settlement reversal | Запрос в settlement_reversal_requests с requester/approver/status; переходы согласовать до этапа 6 |
| Chat | Запись только REST, Socket.IO доставляет после commit, чтобы не было двух независимых путей записи |
| Event | Свободная запись без предварительного одобрения, повторная проверка visibility/capacity и владения cover; место не копируется из комнаты профиля |
| Notification | 30 дней от createdAt, readAt не продлевает; expired исключён из выдачи/unread, ссылка не выдаёт доступ |

Личная финансовая выписка после выхода — D08, endpoint не обещан до решения; купленный товар сам не выполняет POST расхода
Точки в пользовательском title сохраняются

### Realtime и доставка

В одной транзакции: сущность + аудит + outbox, публикация только после commit
Worker повторяет неотправленное; PostgreSQL LISTEN/NOTIFY — сигнал без приватного payload, durable outbox — источник восстановления
Handshake использует сессию/Origin; scope subscribe проверяет сервер и возвращает ack, произвольная client room не даёт доступ
Envelope: `{ eventId, type, scope, resourceId, version, occurredAt }`
Типы: task.changed, task.deleted, shopping.changed, expense.changed, message.created/updated/deleted, event.changed, notification.created/read, membership.revoked
Перед отправкой `task.changed` и `task.deleted` сервер сверяет текущий доступ к задаче. `room.access` сообщает только перемещённому жильцу, что нужно обновить доступ. `rooms.changed` сообщает участникам группы, что нужно обновить состав комнат. Оба события обходятся без ID задач.
Не рассылать email/room labels/закрытые тексты посторонним; payload сообщения допустим только после проверки подписки
Клиент дедуплицирует eventId и получает проекцию; reconnect → REST history/sync/refetch, старый cursor → полный разрешённый снимок
Все сессии вышедшего участника отписываются; следующий запрос отклоняется
Цель ≤5 секунд для онлайн-клиента не обещает offline-доставку; Socket.IO сам не обеспечивает persist/replay
Начальные лимиты — предложения: search 30/min/account, login 5/min/IP+email-key, message 60/min/account, JSON body 64 KiB, upload 5 MiB
IP/global limits, trusted proxy и scale-out требуют отдельного решения; ошибки логируются без payload/секретов

## Модель данных

UUID PK; timestamptz/UTC для instants, date для календарной даты; timezone IANA для серий/событий
Изменяемые записи имеют created_at, updated_at, integer version; автор берётся из сессии
Деньги — bigint копейки / JSON integer string, не float; уникальность — ограничение БД, не предварительный SELECT
Связанные block_id/list/assignee/expense проверяются в одной области; выход не удаляет каскадно историю
Сущности вводятся по этапам: на этапе 2 identity/session/token/jobs/outbox и минимальный аудит, не вся схема сразу

### Аккаунты — этап 2

| Таблица | Основные поля | Ограничения |
| --- | --- | --- |
| `users` | id, name, email, email_key, username, username_key, password_hash, email_verified_at, status, platform_role | UNIQUE email_key, UNIQUE username_key; role только user/moderator; password_hash не возвращается клиенту |
| `sessions` | id, user_id, token_hash, created_at, last_seen_at, expires_at, absolute_expires_at, revoked_at | UNIQUE token_hash; индекс user_id; проверяются оба срока |
| `account_tokens` | id, user_id, purpose, token_hash, expires_at, consumed_at | purpose verify_email/reset_password; UNIQUE token_hash; расходование атомарно |
| `jobs` | id, kind, payload_ref, dedupe_key, available_at, lease_until, attempts, status | UNIQUE dedupe_key; lease и ограниченные повторы |
| `outbox_events` | id, type, aggregate_type/id, block_id nullable, actor_id, version, created_at, published_at | Событие и изменение сущности коммитятся вместе; payload не содержит пароля/reset token |

### Профили, приватность и справочники — этап 3

| Таблица | Поля и назначение |
| --- | --- |
| `user_profiles` | user_id PK/FK, avatar_file_id, university_id nullable, dormitory_id nullable, floor_label, room_label, about |
| `profile_visibility` | user_id PK/FK, university_visible, dormitory_visible, floor_visible, room_visible, about_visible, interests_visible; все false по умолчанию |
| `interests` | id, normalized_name UNIQUE, display_name |
| `user_interests` | user_id, interest_id; составной PK |
| `universities` | UUID `id`, `name`, `short_name`, `city`, уникальный `source_key` для записей из официальной выгрузки. Для учебной и ранее созданной записи `short_name` может быть `NULL` |
| `dormitories` | `id`, `university_id`, `name`, `timezone`, `address`, `source_key`, `available_floors`, `status`, `created_by`, `merged_into_id`. Вставки адреса сериализуются по вузу, поиск дубля сравнивает нормализованный адрес |
| `floors` | id, dormitory_id, label; UNIQUE(dormitory_id, label) |
| `blocks` | id, floor_id, label, kind block/room/apartment, status active/archived, affiliation_status pending/verified/rejected, requested_by, verified_by/at |
| `group_rooms` | id, block_id, label, label_key, уникальный нормализованный номер в группе |
| `block_memberships` | id, block_id, user_id, room_id nullable, role member/admin, status pending/active/left/removed, joined_at, left_at, approved_by, history_from_seq |
| `block_join_requests` | id, block_id, user_id, status pending/approved/rejected/cancelled, decided_by/at; одна pending-заявка пары, approve только admin и атомарное создание membership |
| `block_invitations` | id, block_id, inviter_id, invitee_id, status pending/accepted/declined/revoked/expired, expires_at, responded_at |
| `files` | id, owner_id, object_key, media_type, size, width, height, status, created_at |

### Задачи, повторения и аудит — этап 4

| Таблица | Поля и ограничения |
| --- | --- |
| `tasks` | id, block_id, room_id nullable, title, category, status active/done, due_at nullable, created_by, completed_by/at, series_id nullable, occurrence_at nullable, deleted_at, version |
| `task_assignees` | task_id, block_id, membership_id; UNIQUE(task_id,membership_id); membership той же группы |
| `task_series` | id, block_id, title template, category, timezone, cadence daily/weekly, interval, weekdays, local_time, start_date, end_date, active, version |
| `task_series_assignees` | series_id, membership_id, block_id; назначение только участникам группы |
| `task_history` | id, task_id, actor_id, action, before/after разрешённых полей, created_at |
| `local_import_batches` | id, block_id, actor_id, client_batch_id, created_at; UNIQUE(actor_id,client_batch_id) |
| `local_import_items` | batch_id, source_task_id, task_id; UNIQUE(batch_id,source_task_id) |

Миграция `013_group_rooms.sql` присваивает существующим группам формат `block`, сохраняет их ID, участников, задачи и историю. Составные внешние ключи пары `(room_id, block_id)` привязывают членство и задачи только к комнатам той же группы. Для напоминаний, уведомлений и Socket.IO используется представление текущего доступа `task_access`.

### Покупки — этап 5

| Таблица | Поля |
| --- | --- |
| `shopping_lists` | id, block_id, title, created_by, archived_at, version |
| `shopping_items` | id, list_id, block_id, title, quantity numeric(12,3), unit, estimated_minor nullable, assignee_membership_id nullable, bought_at/by, deleted_at, version |
| `shopping_history` | id, list_id, item_id nullable, actor_id, action, before/after, created_at |

### Финансы — этап 6

| Таблица | Назначение |
| --- | --- |
| `expenses` | id, block_id, created_by, source_shopping_item_id nullable UNIQUE, current_revision, status active/voided, version; ссылка на покупку той же группы |
| `expense_revisions` | id, expense_id, revision_no, title, amount_minor >0, currency RUB, category, expense_date, payer_membership_id, author_id, reason, created_at; UNIQUE(expense_id,revision_no) |
| `expense_splits` | revision_id, participant_membership_id, share_minor >=0; UNIQUE(revision_id,participant_membership_id) |
| `ledger_entries` | id, block_id, expense_id, revision_id, debtor_user_id, creditor_user_id, amount_minor signed, kind obligation/reversal/settlement/settlement_reversal, reverses_id nullable, operation_id, created_at |
| `settlements` | id, block_id, expense_id, debtor_user_id, creditor_user_id, amount_minor >0, requested_by, confirmed_by nullable, status pending/confirmed/rejected/reversed, confirmed_at, operation_id |
| `settlement_reversal_requests` | id, settlement_id, requested_by, approved_by nullable, reason, status pending/confirmed/rejected, operation_id; подтвердить может только вторая сторона |
| `financial_audit` | operation_id, actor_id, action, reason, before/after refs, created_at; append-only |
| `idempotency_records` | actor_id, route_scope, key, request_hash, response_status, result_ref, created_at; UNIQUE(actor_id,route_scope,key) |

### Переписки и модерация — этап 7

| Таблица | Поля и ограничения |
| --- | --- |
| `chats` | id, kind direct/block/floor/dormitory, block_id/floor_id/dormitory_id nullable, created_at; ровно один scope для группового чата |
| `direct_chat_pairs` | chat_id, low_user_id, high_user_id; low < high, UNIQUE(low_user_id,high_user_id) |
| `chat_members` | chat_id, user_id, joined_at, left_at, history_from_seq, last_read_seq; личное участие либо подтверждённый epoch группового доступа |
| `messages` | id, chat_id, seq bigint, sender_id, body, created_at, edited_at, deleted_at, client_message_id, version; UNIQUE(chat_id,seq), UNIQUE(sender_id,client_message_id) |
| `message_revisions` | message_id, revision_no, actor_id, action, created_at, content_ref; доступ по политике хранения/жалоб |
| `user_blocks` | blocker_id, blocked_id, created_at; UNIQUE pair, запрет self |
| `reports` | id, reporter_id, target_type/id, reason, status, assigned_moderator_id, created_at |
| `moderation_actions` | id, report_id, moderator_id, action, reason, created_at |

### Мероприятия — этап 8

| Таблица | Поля и ограничения |
| --- | --- |
| `events` | id, organizer_id, title, description, starts_at, timezone, venue, cover_file_id, capacity nullable, visibility, block_id/floor_id/dormitory_id nullable, type, cancelled_at, version |
| `event_participants` | event_id, user_id, status joined/cancelled, joined_at, updated_at; UNIQUE(event_id,user_id) |
| `event_history` | event_id, actor_id, action, change refs, created_at |

### Уведомления — этап 9

| Таблица | Поля |
| --- | --- |
| `notifications` | id, recipient_id, event_id, type, resource_type/id, created_at, expires_at = created_at + 30 дней, read_at; UNIQUE(recipient_id,event_id,type) |
| `notification_preferences` | user_id, type, in_app_enabled; UNIQUE(user_id,type) |
| `reminder_deliveries` | resource_type task/event, resource_id, recipient_id, reminder_kind, scheduled_for, schedule_version, outbox_event_id; UNIQUE(resource_type,resource_id,recipient_id,reminder_kind,scheduled_for,schedule_version) |

### Инварианты БД и транзакций

| Область | Обязательное ограничение / техническое предложение |
| --- | --- |
| Почта | Hash account_tokens нельзя восстановить; временный секрет задания шифруется server key либо token создаёт worker; не хранить сырую ссылку в outbox/логах, удалить секрет после отправки; retry использует действующий token или атомарно инвалидирует старый |
| Membership | Предложены UNIQUE active membership(user_id), UNIQUE active(block_id,user_id), UNIQUE pending invite(block_id,invitee_id); новое вступление — новый epoch |
| Блок | UNIQUE(floor_id, normalized block label) для active/pending; создание блока + membership/admin — одна транзакция; profile.room_label не меняет membership |
| Admin | Последний admin не удаляется без передачи/архивирования; verified affiliation отдельно от роли создателя |
| Tasks | Явная category, распознавание слов — только подсказка; UNIQUE(series_id,occurrence_at); task_assignees может быть 0 строк, ушедший исключается из текущих назначений с сохранением истории |
| Серии | Календарь — представление tasks/series; изменение экземпляра хранит исключение, последующая серия не дублирует исключения и не переписывает историю; DST/горизонт генерации согласовать |
| Shopping | CHECK quantity >0, estimated_minor ≥0 или null; composite FK/транзакция не допускает чужой list; UNIQUE expense.source_shopping_item_id сохраняется при сторно/архивировании, без TTL |
| Splits | Сумма долей проверяется в транзакции с блокировкой expense; межстрочную сумму не заменяет CHECK строки; предложен deferred constraint trigger на commit |
| Equal split | Сортировка userId, остаток первым, участники не повторяются; доля плательщика не создаёт долг себе, нулевая доля не создаёт обязательство |
| Ledger | Баланс пары/расхода = сумма знаковых проводок; коррекция компенсирует старое и создаёт новую ревизию атомарно; confirmed settlement уменьшает долг, reversal восстанавливает |
| Settlement | Pending не меняет баланс; подтверждает второй участник, не автор запроса; lock expense + текущий остаток исключает перепогашение; confirmed expense нельзя обычным PATCH переписать |
| Idempotency | Постоянный operation_id UNIQUE; ключ с другим request_hash →409; возврат результата также проверяет текущие права |
| Chat | seq серверный транзакционный; last_read_seq монотонен и не выше доступной последней записи; unread исключает свои, tombstones и записи до history_from_seq |
| Поиск чата | Full-text/trigram с фильтром scope/epoch на сервере до выдачи; block не удаляет старые сообщения и не исключает из общего чата |
| Жалоба | Не публична, не открывает модератору всю переписку; привязанный контекст ограничен случаем |
| Event | Platform: scope null, иначе ровно соответствующий scope; capacity >0 или null; последнее место под lock с повторной проверкой прав/мест |
| Notification | expires_at = created_at +30 дней; read_at не продлевает; через старое уведомление не выдаётся закрытый текст после отзыва доступа |
| Reminder | UNIQUE включает schedule_version; отменённое/завершённое и прежнее расписание не доставляются; очистка payload notification не вызывает повтор старого outbox |
| Аудит | audit_log: actor_id, action, entity_type/id, block_id, request_id, reason, timestamp; allowlist без секретов/DM; soft delete не заменяет политику удаления/анонимизации |
| Отзыв доступа | Нельзя обойти через history/audit/export/socket/file URL/idempotency response; ограниченная личная выписка бывшего участника требует D08 |

Напоминания и пользовательское хранение — Q-07/Q-08; техническая дедупликация доставки, индексы, jobs/очистка и способ коррекции перенесённой покупки уточняются с backend
Срок 24 часа относится к предложенному кешу запросов, не к постоянной уникальности операций

## Импорт локальных данных

Opt-in preview/import: пользователь явно выбирает задачи и сопоставляет каждое имя реальному участнику с подтверждением admin/автора
Сохранить dormly.tasks.v1; demo не становится реальной историей автоматически
Уникальные batch/source id исключают повтор; ошибка или повреждение не стирают исходные данные; необратимое удаление не входит в переход

## Источники технических предложений

Проверены 19 ноября 2026 года; пересмотреть версии перед установкой

- [Node.js — поддерживаемые ветки](https://nodejs.org/en/about/previous-releases)
- [Fastify — политика поддержки](https://fastify.dev/docs/latest/Reference/LTS/)
- [PostgreSQL — поддержка версий](https://www.postgresql.org/support/versioning/)
- [PostgreSQL — изоляция транзакций](https://www.postgresql.org/docs/current/transaction-iso.html)
- [Socket.IO — гарантии доставки](https://socket.io/docs/v4/delivery-guarantees/)
- [Socket.IO — rooms](https://socket.io/docs/v4/rooms/)
- [OWASP — хранение паролей](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
- [OWASP — управление сессиями](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
