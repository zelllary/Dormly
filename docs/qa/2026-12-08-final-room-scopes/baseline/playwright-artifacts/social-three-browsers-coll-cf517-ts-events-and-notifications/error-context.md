# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: social.spec.ts >> three browsers collaborate across shopping, expenses, chats, events and notifications
- Location: tests\social.spec.ts:17:1

# Error details

```
Test timeout of 180000ms exceeded.
```

# Page snapshot

```yaml
- generic [ref=e1]:
  - link "К содержимому" [ref=e2] [cursor=pointer]:
    - /url: "#prototype-main"
  - banner [ref=e3]:
    - link "Dormly — главная" [ref=e4] [cursor=pointer]:
      - /url: /app
      - img [ref=e5]
      - text: Dormly
    - link "Уведомления · 3 непрочитанных уведомлений" [ref=e8] [cursor=pointer]:
      - /url: /app/notifications
      - img [ref=e9]
      - generic [ref=e11]: "3"
    - link "Профиль · anna" [ref=e12] [cursor=pointer]:
      - /url: /app/profile
      - generic [ref=e13]: A
  - navigation "Разделы Dormly" [ref=e14]:
    - link "Главная" [ref=e15] [cursor=pointer]:
      - /url: /app
      - generic [ref=e16]: ⌂
      - text: Главная
    - link "Моё жильё" [ref=e17] [cursor=pointer]:
      - /url: /app/block
      - generic [ref=e18]: ▣
      - text: Моё жильё
    - link "Быт" [ref=e19] [cursor=pointer]:
      - /url: /app?section=life
      - generic [ref=e20]: ☷
      - text: Быт
    - link "Общение" [ref=e21] [cursor=pointer]:
      - /url: /app?section=social
      - generic [ref=e22]: ▤
      - text: Общение
  - main [ref=e24]:
    - generic [ref=e25]:
      - heading "Мероприятия" [level=1] [ref=e27]
      - button "Создать мероприятие" [ref=e29] [cursor=pointer]
    - group "Представление мероприятий" [ref=e30]:
      - button "Все мероприятия" [pressed] [ref=e31] [cursor=pointer]
      - button "Мои мероприятия" [ref=e32] [cursor=pointer]
      - button "Фильтры" [expanded] [ref=e33] [cursor=pointer]
    - region "Фильтры мероприятий" [ref=e34]:
      - generic [ref=e35]:
        - generic [ref=e36]:
          - generic [ref=e37]: Тип мероприятия
          - combobox "Тип мероприятия Тип мероприятия" [ref=e38]:
            - option "Все типы" [selected]
            - option "Встреча"
            - option "Тренировка"
        - button "Сбросить" [ref=e39] [cursor=pointer]
        - button "Применить" [ref=e40] [cursor=pointer]
    - generic [ref=e41]:
      - article "Тихий вечер" [ref=e42]:
        - time [ref=e44]: 9 декабря в 16:15 UTC+3
        - heading "Тихий вечер" [level=2] [ref=e45]
        - paragraph [ref=e46]: Холл
        - paragraph [ref=e47]: Вы организатор
        - paragraph [ref=e48]: Встреча · Жилая группа
        - paragraph [ref=e49]: 0 участников · вместимость 1
        - generic [ref=e50]: Открыта запись
        - group [ref=e51]:
          - generic "Описание" [ref=e52] [cursor=pointer]
        - generic [ref=e53]:
          - button "Записаться" [ref=e54] [cursor=pointer]
          - group [ref=e55]:
            - button "Действия с мероприятием" [ref=e56] [cursor=pointer]:
              - img [ref=e57]
      - article "Спортивный вечер" [ref=e58]:
        - time [ref=e60]: 10 декабря в 16:15 UTC+0
        - heading "Спортивный вечер" [level=2] [ref=e61]
        - paragraph [ref=e62]: Зал
        - paragraph [ref=e63]: Тренировка · Все аккаунты Dormly
        - paragraph [ref=e64]: 0 участников
        - generic [ref=e65]: Открыта запись
        - group [ref=e66]:
          - generic "Описание" [active] [ref=e67] [cursor=pointer]
        - generic [ref=e68]:
          - button "Записаться" [ref=e69] [cursor=pointer]
          - group [ref=e70]:
            - button "Действия с мероприятием" [ref=e71] [cursor=pointer]:
              - img [ref=e72]
  - contentinfo [ref=e73]:
    - link "Dormly" [ref=e74] [cursor=pointer]:
      - /url: /app
    - paragraph [ref=e75]: Уют — это когда вместе
    - generic [ref=e76]: Аккаунты, жильё и общие дела
  - status: Изменения сохранены
```