# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: social.spec.ts >> three browsers collaborate across shopping, expenses, chats, events and notifications
- Location: tests\social.spec.ts:17:1

# Error details

```
Test timeout of 70000ms exceeded.
```

# Page snapshot

```yaml
- generic [active] [ref=e1]:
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
      - generic [ref=e11]: Уведомления
      - generic [ref=e12]: "3"
    - link "Профиль · anna" [ref=e13] [cursor=pointer]:
      - /url: /app/profile
      - generic [ref=e14]: A
  - generic [ref=e15]:
    - navigation "Разделы Dormly" [ref=e16]:
      - link "Главная" [ref=e17] [cursor=pointer]:
        - /url: /app
      - link "Мой блок" [ref=e18] [cursor=pointer]:
        - /url: /app/block
      - generic [ref=e19]:
        - heading "Быт" [level=2] [ref=e20]
        - link "Задачи" [ref=e21] [cursor=pointer]:
          - /url: /app/tasks
        - link "Дежурства" [ref=e22] [cursor=pointer]:
          - /url: /app/tasks/calendar
        - link "Покупки" [ref=e23] [cursor=pointer]:
          - /url: /app/shopping
        - link "Расходы" [ref=e24] [cursor=pointer]:
          - /url: /app/expenses
      - generic [ref=e25]:
        - heading "Общение" [level=2] [ref=e26]
        - link "Чаты" [ref=e27] [cursor=pointer]:
          - /url: /app/chats
        - link "Мероприятия" [ref=e28] [cursor=pointer]:
          - /url: /app/events
        - link "Студенты" [ref=e29] [cursor=pointer]:
          - /url: /app/people
    - main [ref=e30]:
      - generic [ref=e31]:
        - heading "Мероприятия" [level=1] [ref=e33]
        - button "Создать мероприятие" [ref=e35] [cursor=pointer]
      - generic [ref=e36]:
        - button "Все мероприятия" [pressed] [ref=e37] [cursor=pointer]
        - button "Мои мероприятия" [ref=e38] [cursor=pointer]
        - group [ref=e39]:
          - generic "Фильтры" [ref=e40] [cursor=pointer]
      - article "Тихий вечер" [ref=e42]:
        - time [ref=e44]: 29.11.2026, 21:03
        - heading "Тихий вечер" [level=2] [ref=e45]
        - paragraph [ref=e46]: Холл · Europe/Moscow
        - paragraph [ref=e47]: Встреча · Блок · 1 из 1 · Участники
        - paragraph [ref=e48]: Вы организатор
        - generic [ref=e49]: Мест нет
        - group [ref=e50]:
          - generic "Описание" [ref=e51] [cursor=pointer]
        - group [ref=e53]:
          - button "Действия с мероприятием" [ref=e54] [cursor=pointer]:
            - img [ref=e55]
  - contentinfo [ref=e56]:
    - link "Dormly" [ref=e57] [cursor=pointer]:
      - /url: /app
    - paragraph [ref=e58]: Уют — это когда вместе
    - generic [ref=e59]: Аккаунты, блоки и общие дела
  - status: Изменения сохранены
```