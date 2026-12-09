# CHATX

Один общий чат для всех: регистрация по почте, сообщения в реальном времени, бот GigaChat по команде `/gigachat`.

- Сайт: GitHub Pages (статика).
- API: Cloudflare Pages Functions + D1 (`https://chatx-6r9.pages.dev`).
- Бот: `/gigachat ваш вопрос` — ответ приходит в чат.

## Как это работает

Регистрация: почта + пароль (PBKDF2, 100k итераций, соль на пользователя). Письма не отправляются — почта нужна как логин.
Сообщения: polling раз в 3 секунды. Лимит — 1 сообщение в 2,5 секунды, длина до 500 символов.

## API

| Метод | Путь | Назначение |
|---|---|---|
| POST | /api/register | регистрация, возвращает токен |
| POST | /api/login | вход |
| GET | /api/me | проверка сессии |
| GET | /api/messages?since=ID | сообщения после ID |
| POST | /api/messages | отправить сообщение |

Команда `/gigachat <вопрос>` сохраняет вопрос и ответ бота отдельным сообщением.

## Развёртывание

```bash
npx wrangler pages deploy . --project-name chatx
```

Для бота нужен секрет `GIGACHAT_AUTH_KEY` (Base64 от `client_id:client_secret` из личного кабинета GigaChat):

```bash
npx wrangler pages secret put GIGACHAT_AUTH_KEY --project-name chatx
```
