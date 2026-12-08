# RUN-011 — исправление и повтор BUG-003/004

**8 декабря 2026 года. Проверенная версия: `feature/room-scopes`, база `1336b5c6d228c7ebb8d97c24fe5e4b48ab13190e` + [локальный патч](../../../changes/room-scopes-fixes.patch).** Использован [dormly-qa](../../skills/dormly-qa/SKILL.md). Исправление кода выполнено по отдельному запросу автора после независимой проверки RUN-010.

**Итог полного прогона: типы без ошибок; 33/33 теста пройдены, 0 неуспешных. BUG-003 и BUG-004 исправлены и закрыты для этой локальной версии.** Исходный `1336b5c` без патча сохраняет ошибки, показанные в [RUN-010](../2026-12-08-final-room-scopes/README.md). Публикация исправлений, PR, merge и обновление пользовательского сайта не выполнялись.

## Версия и сохранность

SHA-256 проверенного патча: **`2949e1d45b439213dc358a5095d443f27f26203a551176ed1ed2641cbaba4c35`**. [Состав и применение](../../../changes/room-scopes-fixes.md).

Исходный коммит получен из уже обновлённого GitHub в RUN-010. Для исправлений и тестирования созданы отдельные архивные копии; ветка QA осталась `modules`, HEAD `35b85fe`. Тесты не используют рабочую БД. Из 183 исходных файлов приложения изменены только три: `server/modules/events.ts`, `client/home.js`, `client/social.js`. Добавлены два файла регрессионных тестов; миграций и зависимостей нет.

Все **185 файлов** из свежего архива с повторно применённым окончательным патчем совпадают с проверенной копией; остальные 180 исходных файлов не изменены. [Машинная сводка](results-summary.json), [манифест файлов и SHA-256](source-manifest.json), [проверка ссылок и QA-ветки](verification.json).

Среда: Windows 11 `10.0.26300`, Node.js `24.22.3`, Python 3.14, Microsoft Edge `158.0.4370.61`, образ PostgreSQL `postgres:18`, нативный Mailpit `1.27.10`. База `dormly_test` на 15435 со случайными тестовыми схемами; SMTP 21025, почтовый HTTP 28025, тестовые API 3210–3218. Рабочие сайт 3000 и база 15434 не использовались и не обновлялись. После каждого из двух прогонов удалены только его тестовый Docker-проект и том; Mailpit остановлен. Оба этапа очистки завершились кодом 0.

## Изменения и повтор ошибок

| Ошибка | Исправление | Реальное подтверждение | Статус |
|---|---|---|---|
| BUG-003, средняя серьёзность | Курсорная пагинация по `(starts_at, id)`, первые 10 и «Показать ещё 10»; отдельный серверный отбор будущих неотменённых встреч для главной. Адаптирован патч RUN-009 к ветке комнат. | 26 записей загружены как 10/10/6 без дублей, включая микросекунды; фильтры, «Мои», сброс, ошибка/повтор и фоновый запрос пройдены. При 100 прошлых + 1 отменённой + 1 будущей главная показывает будущую, исключает отменённую; список раскрывается до всех 102 записей. | **Исправлен, повтор пройден** на базе + патч |
| BUG-004, низкая серьёзность | `showShopping({background})` повторно проверяет `refreshBlocked()` после получения данных, перед заменой DOM. Принудительный отзыв доступа не откладывается. | Настоящий ответ списков задержан до открытия меню; после завершения всех трёх запросов загрузки меню остаётся открытым. После закрытия меню следующее обновление показывает новое название товара. Дополнительно переселение убирает приватную покупку и меню, старый API отвечает 404. | **Исправлен, повтор пройден** на базе + патч |

### Доказательства BUG-003

- [Пагинация 10/10/6, фильтры, ошибка/повтор, клавиатура](regression/playwright-artifacts/events-pagination-events-l-6de6f-an-retry-a-failed-next-page/pagination-observation.json), [мобильный список](regression/playwright-artifacts/events-pagination-events-l-6de6f-an-retry-a-failed-next-page/events-expanded-mobile.png).
- [100 прошлых + отменённая + будущая: все 102 доступны](regression/playwright-artifacts/events-pagination-a-future-c4f7d-ents-stay-off-the-home-card/events-history-fixed.json), [будущая встреча на главной](regression/playwright-artifacts/events-pagination-a-future-c4f7d-ents-stay-off-the-home-card/events-history-home-fixed.png).
- [Повтор исходного FINAL-03 со всеми 101 записями](regression/playwright-artifacts/room-scopes-fixed-FINAL-03-9ac62-fter-100-historical-records/history-regression.json), [список](regression/playwright-artifacts/room-scopes-fixed-FINAL-03-9ac62-fter-100-historical-records/history-list.png).

Первая страница API теперь содержит 10 записей, поэтому `futureInApi=false` в FINAL-03 ожидаемо для первой страницы с прошлыми встречами. Исправление подтверждается отдельным запросом ближайших и достижимостью будущего события через последующие страницы; не требуется помещать всю историю в один ответ.

### Доказательства BUG-004 и сохранения доступа

- [Меню сохраняется, обновление после его закрытия работает](regression/playwright-artifacts/room-scopes-fixed-FINAL-05-a2deb-n-flight-background-refresh/purchase-menu-refresh.json): `responseCompleted=true`, `remainedOpen=true`, `refreshAfterClosing=true`.
- [Меню до ответа](regression/playwright-artifacts/room-scopes-fixed-FINAL-05-a2deb-n-flight-background-refresh/purchase-menu-before.png), [после ответа](regression/playwright-artifacts/room-scopes-fixed-FINAL-05-a2deb-n-flight-background-refresh/purchase-menu-after.png).
- [Отзыв комнатного доступа при открытом меню](regression/playwright-artifacts/room-scopes-fixed-FIX-06-r-79a2b-ase-even-with-its-menu-open/purchase-access-revoked.json), [интерфейс после отзыва](regression/playwright-artifacts/room-scopes-fixed-FIX-06-r-79a2b-ase-even-with-its-menu-open/purchase-access-revoked.png). Приватная запись удалена из страницы, API старого списка — 404. Скриншоты просмотрены при проверке.

## Выполненные команды

| Команда полного прогона | Пройдено | Не пройдено | Подтверждение |
|---|---:|---:|---|
| `npm run typecheck` | Код 0 | — | [Лог](regression/02-typecheck.log) |
| `npm test` | 11 | 0 | [Лог](regression/03-unit.log) |
| `npm run test:integration` | 7 | 0 | [Лог](regression/06-integration.log) |
| `npm run test:e2e -- --config …` | 15 | 0 | [Лог](regression/07-e2e.log), [JSON](regression/playwright-results.json) |
| **Уникальные тесты полного прогона** | **33** | **0** | [Все команды и коды](regression/platform-results.json) |

Typecheck учитывается отдельно. Из 15 браузерных тестов: шесть исходных сценариев репозитория, прежняя денежная регрессия LIVE-RUB-01, FINAL-01–05, новый FIX-06 и два расширенных сценария мероприятий. Это один полный успешный прогон, а не объединение удачных повторов разных запусков.

До него выполнен [адресный прогон](focused/platform-results.json): типы, 11/11 unit, 7/7 интеграционных и 4/4 браузерных проверки двух исправлений. В нём использовался [первый вариант патча](focused/tested.patch); окончательный патч уменьшен за счёт исключения изменений окончаний строк и дополнен FIX-06. Содержимое трёх файлов приложения совпадает после нормализации CRLF/LF, что отдельно проверено. Предварительные четыре браузерных теста не прибавляются к числу 33. Всего после исправления выполнено **19 успешных браузерных попыток, 0 неуспешных**. Неуспешные попытки исходной версии остаются в RUN-010.

## Основные сценарии после исправления

| Сценарий | Результат и доказательство |
|---|---|
| Регистрация → жильё → приглашение → задача → покупка → расход → чат | **Пройден** FINAL-01: регистрация и подтверждение email двух пользователей через UI, приглашение принято, сумма `120050` копеек сохранена, сосед увидел сообщение. Данные сохранились после reload и повторного входа. [JSON](regression/playwright-artifacts/room-scopes-fixed-FINAL-01-a0c3e-sive-pages-and-repeat-login/full-journey.json), [мобильный](regression/playwright-artifacts/room-scopes-fixed-FINAL-01-a0c3e-sive-pages-and-repeat-login/full-journey-390.png), [десктоп](regression/playwright-artifacts/room-scopes-fixed-FINAL-01-a0c3e-sive-pages-and-repeat-login/full-journey-1440.png). |
| Блок, квартира, отдельная комната; общие и комнатные данные | **Пройден** FINAL-02 и штатный `group-rooms.spec.ts`: комнаты 101/102, задачи, дежурства, покупки, расходы, чаты; чужие приватные данные не видны в UI/API. [JSON](regression/playwright-artifacts/room-scopes-fixed-FINAL-02-53bae--debt-and-financial-history/room-isolation.json). |
| Переезд, долги и история | **Пройден** FINAL-02: доступ старой комнаты закрыт, личный долг 500 копеек сохранился после смены комнаты и жилья; история не потеряна, погашение подтверждено и сохранено после нового входа. [Снимок](regression/playwright-artifacts/room-scopes-fixed-FINAL-02-53bae--debt-and-financial-history/debt-after-room-change.png). |
| Пустые/некорректные данные и права | **Пройдено** в FINAL-01/02/04: пустые названия, дубли комнат, неверный scope, чужой исполнитель, отрицательная сумма, неправильный денежный формат, запрет самостоятельного переназначения комнаты. |
| Мобильный/десктоп и клавиатура | **Пройден** FINAL-04: девять страниц × два разрешения 390×900 и 1440×900, без внешнего горизонтального переполнения; Enter/Escape и возврат фокуса. Дополнительные 18 сочетаний проверены в заполненном FINAL-01. [JSON](regression/playwright-artifacts/room-scopes-fixed-FINAL-04-63bc4-ut-empty-forms-and-keyboard/layout-keyboard.json), [мобильное жильё](regression/playwright-artifacts/room-scopes-fixed-FINAL-04-63bc4-ut-empty-forms-and-keyboard/housing-390.png). |
| Регрессии календаря, денег, жилья и совместной работы | **Пройдены** исходные сценарии и LIVE-RUB-01; новые подтверждённые дефекты в этом наборе не обнаружены. |

## Готовность и ограничения

**Версия `1336b5c` с указанным локальным патчем готова к учебной демонстрации в пределах проверенных сценариев.** Два известных дефекта RUN-010 устранены и проверены повторно; разграничение комнат и финансовая история сохранились. Это не утверждение об отсутствии всех возможных ошибок.

Для общей сдачи нужно включить патч в командную ветку и проверить получившийся точный коммит. Не подтверждены production-развёртывание, нагрузочное тестирование, полный аудит безопасности/доступности, полнота всех каталогов вузов и новый повтор со студентами. Ранее описанная студенческая проверка остаётся сведениями автора. Docker-SMTP не перепроверялся: использована отдельная нативная тестовая почта.

Материал для раздела 4 — [coursework-section-4.md](coursework-section-4.md). Пакет остаётся локальным в `modules`; git commit, push, PR и изменения удалённых веток не выполнялись.

## Повторение полного прогона

```powershell
& 'C:\msys64\ucrt64\bin\python.exe' -X utf8 docs/qa/tools/run_platform_checks.py --source 1336b5c6d228c7ebb8d97c24fe5e4b48ab13190e --patch changes/room-scopes-fixes.patch --output docs/qa/room-scopes-fixes-new-run --dependency-cache '..\Dormly-local' --node-dir '..\Dormly-local-runtime\node' --native-mailpit-exe '..\Dormly-local-runtime\mailpit.exe' --smtp-port 21025 --mailpit-port 28025 --database-port 15435 --browser-timeout 300000
```

Выбирать новый каталог результатов и чистый runtime. Дополнительные spec уже входят в патч. Скрипт изолирует `git apply` от родительского репозитория, чтобы патч действительно применялся к архиву внутри рабочего каталога. Изменения тестового инструмента не подменяют проверки приложения.
