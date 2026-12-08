# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: qa-focused.spec.ts >> FINAL-01 full UI journey, validation, responsive pages and repeat login
- Location: tests\qa-focused.spec.ts:91:1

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
      - generic [ref=e31]:
        - heading "Привет, qaowner!" [level=1] [ref=e32]
        - paragraph [ref=e33]: Твои дела и жизнь общежития
      - status [ref=e34]
      - generic [ref=e35]:
        - heading "Моё жильё" [level=2] [ref=e36]
        - generic [ref=e37]:
          - paragraph [ref=e38]: Можно создать группу или отправить заявку по коду приглашения
          - link "Открыть «Моё жильё»" [ref=e39] [cursor=pointer]:
            - /url: /app/block
      - generic [ref=e40]:
        - generic [ref=e41]:
          - heading "Ближайшие мероприятия" [level=2] [ref=e42]
          - generic [ref=e43]:
            - paragraph [ref=e44]: Ближайших встреч пока нет
            - link "Открыть мероприятия" [ref=e45] [cursor=pointer]:
              - /url: /app/events
        - generic [ref=e46]:
          - heading "Уведомления" [level=2] [ref=e47]
          - generic [ref=e48]:
            - paragraph [ref=e49]: Непрочитанных уведомлений нет
            - link "Все уведомления" [ref=e50] [cursor=pointer]:
              - /url: /app/notifications
  - contentinfo [ref=e51]:
    - link "Dormly" [ref=e52] [cursor=pointer]:
      - /url: /app
    - paragraph [ref=e53]: Уют — это когда вместе
    - generic [ref=e54]: Аккаунты, жильё и общие дела
  - status
```