# Dormly — проект модели данных

Дата: 19 ноября 2026 года · Статус: проект, SQL-схема и миграции ещё не созданы

Основание: [full-spec.md](full-spec.md) и [architecture.md](architecture.md)
Сущности вводятся по этапам, а не одной миграцией на всю платформу

## Общие правила

- Первичные ключи UUID; даты действий `timestamptz`, время хранится в UTC
- Календарные даты без времени — `date`; повторения и мероприятия дополнительно хранят IANA timezone
- Изменяемые сущности имеют `created_at`, `updated_at`, integer `version`; автор изменения берётся из сессии
- Ключи уникальности защищаются БД, а не только предварительным SELECT
- Денежные поля — `bigint` в копейках; в JSON передаются десятичными строками целых чисел, без float
- Для принадлежащих блоку сущностей хранится `block_id`; связанные исполнители/списки/расходы проверяются в той же области
- Персональные поля не включаются в универсальный `SELECT *` ответ API
- История не удаляется каскадно при выходе участника; удаление аккаунта и сроки хранения требуют отдельного утверждения

## Основные связи

```mermaid
erDiagram
  USERS ||--|| USER_PROFILES : owns
  USERS ||--o{ SESSIONS : signs_in
  UNIVERSITIES ||--o{ DORMITORIES : contains
  DORMITORIES ||--o{ FLOORS : contains
  FLOORS ||--o{ BLOCKS : contains
  BLOCKS ||--o{ BLOCK_MEMBERSHIPS : has
  USERS ||--o{ BLOCK_MEMBERSHIPS : joins
  BLOCKS ||--o{ TASKS : owns
  TASKS ||--o{ TASK_ASSIGNEES : assigns
  BLOCKS ||--o{ SHOPPING_LISTS : owns
  SHOPPING_LISTS ||--o{ SHOPPING_ITEMS : contains
  BLOCKS ||--o{ EXPENSES : records
  EXPENSES ||--o{ EXPENSE_REVISIONS : versions
  EXPENSE_REVISIONS ||--o{ EXPENSE_SPLITS : divides
  CHATS ||--o{ MESSAGES : contains
  EVENTS ||--o{ EVENT_PARTICIPANTS : admits
  USERS ||--o{ NOTIFICATIONS : receives
```

Диаграмма показывает основные связи, таблицы безопасности, аудита и фоновых работ описаны ниже

## Аккаунты — этап 2

| Таблица | Основные поля | Ограничения |
| --- | --- | --- |
| `users` | id, name, email, email_key, username, username_key, password_hash, email_verified_at, status, platform_role | UNIQUE email_key, UNIQUE username_key; role только user/moderator; password_hash не возвращается клиенту |
| `sessions` | id, user_id, token_hash, created_at, last_seen_at, expires_at, absolute_expires_at, revoked_at | UNIQUE token_hash; индекс user_id; проверяются оба срока |
| `account_tokens` | id, user_id, purpose, token_hash, expires_at, consumed_at | purpose verify_email/reset_password; UNIQUE token_hash; расходование атомарно |
| `jobs` | id, kind, payload_ref, dedupe_key, available_at, lease_until, attempts, status | UNIQUE dedupe_key; lease и ограниченные повторы |
| `outbox_events` | id, type, aggregate_type/id, block_id nullable, actor_id, version, created_at, published_at | Событие и изменение сущности коммитятся вместе; payload не содержит пароля/reset token |

Почтовая работа с секретной ссылкой требует временного зашифрованного payload задания с ключом из server environment либо формирования токена worker-ом перед отправкой
Хеш в `account_tokens` не позволяет восстановить сам токен; сырая ссылка не хранится в обычном outbox и не логируется
После успешной отправки временный секрет удаляется; повтор должен использовать ещё действующий токен либо атомарно инвалидировать старый

## Профили, приватность и справочники — этап 3

| Таблица | Поля и назначение |
| --- | --- |
| `user_profiles` | user_id PK/FK, avatar_file_id, university_id nullable, dormitory_id nullable, floor_label, room_label, about |
| `profile_visibility` | user_id PK/FK, university_visible, dormitory_visible, floor_visible, room_visible, about_visible, interests_visible; все false по умолчанию |
| `interests` | id, normalized_name UNIQUE, display_name |
| `user_interests` | user_id, interest_id; составной PK |
| `universities` | id, name, normalized_name, city, approval_status; утверждение справочника модератором |
| `dormitories` | id, university_id, name, normalized_name, approval_status; уникальность имени в вузе |
| `floors` | id, dormitory_id, label; UNIQUE(dormitory_id, label) |
| `blocks` | id, floor_id, label, status pending/active/archived, affiliation_status pending/verified/rejected, requested_by, verified_by/at |
| `block_memberships` | id, block_id, user_id, role member/admin, status pending/active/left/removed, joined_at, left_at, approved_by, history_from_seq |
| `block_invitations` | id, block_id, inviter_id, invitee_id, status pending/accepted/declined/revoked/expired, expires_at, responded_at |
| `files` | id, owner_id, object_key, media_type, size, width, height, status, created_at |

Предложение пилота: UNIQUE active membership на user_id, UNIQUE active membership на (block_id,user_id), UNIQUE pending invitation на (block_id,invitee_id)
Повторное вступление создаёт новый membership epoch, старый не переписывается
Для активной/ожидающей группы действует уникальность (floor_id, normalized block label), чтобы не выдавать разные группы за один официальный блок
Создание pending группы не выдаёт административные права; утверждение группы и назначение первого admin выполняются транзакцией модератора
Смена profile room_label не меняет `block_memberships`

Удаление последнего администратора блокируется, пока не выполнена передача или архивирование
Проверки active membership и verified affiliation для scope этажа/общежития общие для API, поиска и realtime

## Задачи, повторения и аудит — этап 4

| Таблица | Поля и ограничения |
| --- | --- |
| `tasks` | id, block_id, title, category, status active/done, due_at nullable, created_by, completed_by/at, series_id nullable, occurrence_at nullable, deleted_at, version |
| `task_assignees` | task_id, block_id, membership_id; UNIQUE(task_id,membership_id); membership той же группы |
| `task_series` | id, block_id, title template, category, timezone, cadence daily/weekly, interval, weekdays, local_time, start_date, end_date, active, version |
| `task_series_assignees` | series_id, membership_id, block_id; назначение только участникам группы |
| `task_history` | id, task_id, actor_id, action, before/after разрешённых полей, created_at |
| `local_import_batches` | id, block_id, actor_id, client_batch_id, created_at; UNIQUE(actor_id,client_batch_id) |
| `local_import_items` | batch_id, source_task_id, task_id; UNIQUE(batch_id,source_task_id) |

Категория хранится явно — текущая функция распознавания слов может только предлагать начальное значение
UNIQUE(series_id,occurrence_at) для экземпляров; timezone/DST policy согласуются до генератора повторений
При выходе исполнителя старое назначение остаётся в истории, новые задачи ему не назначаются; UI предлагает переназначить активные задачи
Календарь — представление tasks/series по диапазону дат, не отдельная конкурирующая база расписаний

## Покупки — этап 5

| Таблица | Поля |
| --- | --- |
| `shopping_lists` | id, block_id, title, created_by, archived_at, version |
| `shopping_items` | id, list_id, block_id, title, quantity numeric(12,3), unit, estimated_minor nullable, assignee_membership_id nullable, bought_at/by, deleted_at, version |
| `shopping_history` | id, list_id, item_id nullable, actor_id, action, before/after, created_at |

CHECK quantity >0, estimated_minor >=0 или null; composite FK/серверная транзакция исключают list из другого блока
Запись bought не означает реальный расход и не создаёт долг без отдельного подтверждения

## Финансы — этап 6

| Таблица | Назначение |
| --- | --- |
| `expenses` | id, block_id, created_by, current_revision, status active/voided, version |
| `expense_revisions` | id, expense_id, revision_no, title, amount_minor >0, currency RUB, category, expense_date, payer_membership_id, author_id, reason, created_at; UNIQUE(expense_id,revision_no) |
| `expense_splits` | revision_id, participant_membership_id, share_minor >=0; UNIQUE(revision_id,participant_membership_id) |
| `ledger_entries` | id, block_id, expense_id, revision_id, debtor_user_id, creditor_user_id, amount_minor signed, kind obligation/reversal/settlement/settlement_reversal, reverses_id nullable, operation_id, created_at |
| `settlements` | id, block_id, expense_id, debtor_user_id, creditor_user_id, amount_minor >0, requested_by, confirmed_by nullable, status pending/confirmed/rejected/reversed, confirmed_at, operation_id |
| `settlement_reversal_requests` | id, settlement_id, requested_by, approved_by nullable, reason, status pending/confirmed/rejected, operation_id; подтвердить может только вторая сторона |
| `financial_audit` | operation_id, actor_id, action, reason, before/after refs, created_at; append-only |
| `idempotency_records` | actor_id, route_scope, key, request_hash, response_status, result_ref, created_at; UNIQUE(actor_id,route_scope,key) |

Сумма `expense_splits` проверяется в транзакции с блокировкой expense; ограничение между строками нельзя заменить простым CHECK одной строки
Предложение: отложенный constraint trigger дополнительно проверяет сумму долей при commit
В одинаковом распределении сортируются userId, остаток копеек получают первые участники; участники не повторяются

Записи ledger создаются только для debtor != creditor, нулевая доля не создаёт обязательство
Баланс по паре и расходу — сумма знаковых проводок; подтверждённое погашение уменьшает долг, его reversal возвращает долг
Коррекция расхода атомарно компенсирует старые обязательства и создаёт новую ревизию/новые обязательства
Expense с подтверждённым погашением нельзя обычным PATCH переписать — требуется согласованный обратный процесс

Pending settlement не уменьшает баланс; подтверждает второй участник пары, не автор запроса
Транзакция блокирует соответствующий expense и проверяет текущий остаток; сумма подтверждённых погашений не превышает долг
Все финансовые операции получают постоянный operation_id с UNIQUE, в том числе после истечения транспортного кеша idempotency
Повтор ключа с другим request_hash → 409; повтор проверяет текущие права, прежде чем возвращать прежний результат

После ухода из блока финансы не исчезают; модель личной выписки бывшего участника требует решения D08, доступ ко всей группе автоматически не сохраняется

## Переписки и модерация — этап 7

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

Последовательность `seq` выдаётся сервером в транзакции; `last_read_seq` монотонен и не может перескакивать за последнюю доступную запись
Количество unread исключает свои сообщения, tombstones и записи до history_from_seq
Full-text/trigram индексы добавляются с серверным фильтром доступности чата и epoch, а не после выдачи результатов
Блокировка не удаляет ранее отправленные сообщения и не даёт права исключить другого из общей группы
Содержимое жалобы не становится публичным и не открывает модератору всю историю переписки

## Мероприятия — этап 8

| Таблица | Поля и ограничения |
| --- | --- |
| `events` | id, organizer_id, title, description, starts_at, timezone, venue, cover_file_id, capacity nullable, visibility, block_id/floor_id/dormitory_id nullable, type, cancelled_at, version |
| `event_participants` | event_id, user_id, status joined/cancelled, joined_at, updated_at; UNIQUE(event_id,user_id) |
| `event_history` | event_id, actor_id, action, change refs, created_at |

Для visibility platform scope-поля null, для прочих заполнено ровно соответствующее поле
capacity >0 или null; запись на последнее место выполняется при блокировке строки события и повторной проверке доступа/вместимости
Точное место заполняет организатор, не копируется из приватной комнаты
Расписание хранится в UTC с исходной timezone для правильного показа и изменения

## Уведомления — этап 9

| Таблица | Поля |
| --- | --- |
| `notifications` | id, recipient_id, event_id, type, resource_type/id, created_at, read_at; UNIQUE(recipient_id,event_id,type) |
| `notification_preferences` | user_id, type, in_app_enabled; UNIQUE(user_id,type) |
| `reminder_deliveries` | task_id, recipient_id, reminder_kind, scheduled_for, outbox_event_id; UNIQUE(task_id,recipient_id,reminder_kind,scheduled_for) |

Текст проецируется с текущей проверкой прав: старое уведомление не выдаёт название чужой задачи или закрытого чата после отзыва членства
Read all принимает верхний cursor/время, чтобы не отмечать прочитанными сообщения, пришедшие после открытия списка

## Сквозной аудит и жизненный цикл

`audit_log`: actor_id, action, entity_type/id, block_id nullable, request_id, reason, timestamp; allowlist полей без секретов и текстов сообщений
Обычный soft delete не является бессрочным согласием на хранение — сроки удаления/анонимизации утверждаются отдельно
Удалённый участник не может получить данные через историю, audit, экспорт, socket room, file URL или idempotency response

## Контроль до первой миграции

Утвердить нормализацию identity, один/несколько активных блоков, процедуру подтверждения группы, history boundary чата, сроки хранения и финансовую выписку после выхода
На этапе 2 создаются только identity/session/token/jobs/outbox и минимальный аудит; остальные таблицы вводятся вместе с проверками своего этапа
