# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: qa-additional.spec.ts >> FINAL-01 full UI journey, validation, responsive pages and repeat login
- Location: tests\qa-additional.spec.ts:85:1

# Error details

```
Test timeout of 240000ms exceeded.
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
    - link "Уведомления" [ref=e8] [cursor=pointer]:
      - /url: /app/notifications
      - img [ref=e9]
      - generic [ref=e11]: Уведомления
    - link "Профиль · qaowner" [ref=e12] [cursor=pointer]:
      - /url: /app/profile
      - generic [ref=e13]: Q
  - generic [ref=e14]:
    - navigation "Разделы Dormly" [ref=e15]:
      - link "Главная" [ref=e16] [cursor=pointer]:
        - /url: /app
      - link "Моё жильё" [ref=e17] [cursor=pointer]:
        - /url: /app/block
      - generic [ref=e18]:
        - heading "Быт" [level=2] [ref=e19]
        - link "Задачи" [ref=e20] [cursor=pointer]:
          - /url: /app/tasks
        - link "Дежурства" [ref=e21] [cursor=pointer]:
          - /url: /app/tasks/calendar
        - link "Покупки" [ref=e22] [cursor=pointer]:
          - /url: /app/shopping
        - link "Расходы" [ref=e23] [cursor=pointer]:
          - /url: /app/expenses
      - generic [ref=e24]:
        - heading "Общение" [level=2] [ref=e25]
        - link "Чаты" [ref=e26] [cursor=pointer]:
          - /url: /app/chats
        - link "Мероприятия" [ref=e27] [cursor=pointer]:
          - /url: /app/events
        - link "Студенты" [ref=e28] [cursor=pointer]:
          - /url: /app/people
    - main [ref=e29]:
      - generic [ref=e30]:
        - generic [ref=e31]:
          - heading "Покупки" [level=1] [ref=e32]
          - paragraph [ref=e33]: Блок Финальный QA
        - button "Добавить товар" [ref=e35] [cursor=pointer]
      - generic "Списки покупок" [ref=e36]:
        - button "Общие покупки QA" [pressed] [ref=e37] [cursor=pointer]
        - group [ref=e38]:
          - button "Управление списками" [ref=e39] [cursor=pointer]:
            - img [ref=e40]
      - generic [ref=e41]:
        - heading "Нужно купить" [level=2] [ref=e42]
        - paragraph [ref=e43]: В этом списке нет ожидающих покупок
      - generic [ref=e44]:
        - heading "Куплено" [level=2] [ref=e45]
        - article [ref=e46]:
          - checkbox "Вернуть в список" [checked] [ref=e47] [cursor=pointer]: ✓
          - generic [ref=e48]:
            - heading "Чай финального QA" [level=3] [ref=e49]
            - paragraph [ref=e50]: 1 шт · 1 200,50 ₽ · Без назначения
          - group [ref=e51]:
            - button "Действия с покупкой" [ref=e52] [cursor=pointer]:
              - img [ref=e53]
  - contentinfo [ref=e54]:
    - link "Dormly" [ref=e55] [cursor=pointer]:
      - /url: /app
    - paragraph [ref=e56]: Уют — это когда вместе
    - generic [ref=e57]: Аккаунты, жильё и общие дела
  - status: Изменения сохранены
```