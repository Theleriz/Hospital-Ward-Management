# Развёртывание: интерфейс на Vercel, backend на своём сервере

```
браузер ──HTTPS──> https://<проект>.vercel.app        (Vercel: собранный React)
                       │  /api/*  (rewrite, тот же адрес для браузера)
                       └──HTTPS──> https://<IP-сервера>.sslip.io   (Caddy, сертификат Let's Encrypt)
                                        └──> backend:8000 ──> db:5432   (Docker на сервере)
```

Для браузера всё живёт на одном адресе `*.vercel.app`: Vercel сам пересылает `/api/*` на сервер.
Поэтому cookie сессии остаётся «своей» (`SameSite=Lax` работает), CORS не нужен, а камера
(сканирование бейджа) работает — Vercel отдаёт страницу по HTTPS.

Файлы:

| Файл | Что делает |
|---|---|
| [frontend/vercel.json](../frontend/vercel.json) | сборка на Vercel, пересылка `/api/*` на сервер, SPA-fallback |
| [docker-compose.server.yml](../docker-compose.server.yml) | надстройка над `docker-compose.yml`: обязательный секрет сессии, cookie только по HTTPS, табло только по токену, Caddy, автоперезапуск; nginx-интерфейс на сервере не поднимается |
| [deploy/Caddyfile](../deploy/Caddyfile) | HTTPS на сервере; наружу открыт только `/api/*` |

## 1. Сервер

Нужны Linux, Docker с Compose и открытые наружу порты **80** и **443** (80 нужен Let's Encrypt
для выдачи сертификата). Порты базы (55440) и backend (8000) остаются только на `127.0.0.1`.

Своего домена не нужно: имя вида `203-0-113-10.sslip.io` указывает на IP `203.0.113.10`,
и Caddy сам получит для него сертификат. Если домен есть — укажите его вместо этого имени.

```bash
git clone https://github.com/Theleriz/Hospital-Ward-Management.git medbase
cd medbase

cp .env.example .env
# в .env задайте MEDBASE_SESSION_SECRET (вывод `openssl rand -hex 32`) и допишите строку:
#   MEDBASE_BACKEND_HOST=203-0-113-10.sslip.io

docker compose -f docker-compose.yml -f docker-compose.server.yml up -d --build --wait
curl https://203-0-113-10.sslip.io/api/health
```

`.env` не коммитится (он в `.gitignore`). Все переменные описаны в `.env.example` и в
[docs/security/environment-configuration.md](security/environment-configuration.md).
`MEDBASE_SESSION_HTTPS_ONLY=true` и пустой `MEDBASE_BOARD_ALLOWED_NETWORKS` на сервере ставит
сам `docker-compose.server.yml`, в `.env` их менять не нужно. Если на сервере ещё не установлен Docker:
`curl -fsSL https://get.docker.com | sh`.

Что ещё стоит проверить в `.env`:

| Переменная | По умолчанию | Зачем |
|---|---|---|
| `MEDBASE_SIMULATOR_ENABLED` | `true` | симулятор устройств для демо; для реального использования — `false` |
| `MEDBASE_DEMO_BADGE_LOGIN` | `false` | вход по бейджу без PIN (decisions.md, запись 16); в интернете не включать |
| `MEDBASE_BOARD_SCREEN_TOKENS` | пусто | токены экранов табло через запятую (`openssl rand -hex 24`); пусто — табло закрыто |

Обновление после новых коммитов:

```bash
git pull
docker compose -f docker-compose.yml -f docker-compose.server.yml up -d --build --wait
```

## 2. Vercel

1. В [frontend/vercel.json](../frontend/vercel.json) замените `BACKEND_HOST` на имя сервера
   (`203-0-113-10.sslip.io`) и закоммитьте.
2. vercel.com → **Add New → Project** → импорт репозитория с GitHub.
3. **Root Directory**: `frontend`. Остальное Vercel возьмёт из `vercel.json`
   (Vite, `npm run build`, папка `dist`).
4. **Deploy**. Адрес — `https://<имя-проекта>.vercel.app`; имя меняется в
   **Settings → Domains**. После этого каждый push в `main` выкатывается сам,
   а каждая ветка получает свой preview-адрес.

Через CLI то же самое: `cd frontend && npx vercel` (первый раз), потом `npx vercel --prod`.

## 3. Проверка

- `https://<проект>.vercel.app/api/health` отвечает — значит пересылка на сервер работает.
- Вход по PIN проходит, после перезагрузки страницы пользователь остаётся в системе — значит cookie
  сессии доходит (в DevTools → Application → Cookies у `medbase_session` стоит `Secure`).
- Сканирование бейджа камерой открывается без предупреждений о сертификате.

## Сервер за NAT (порты 80/443 снаружи недоступны)

Если у сервера только внутренний адрес (например, сервер в сети университета), Let's Encrypt
не выдаст сертификат, а Vercel не достучится до Caddy. Тогда backend выводится наружу через
Cloudflare quick tunnel: [docker-compose.tunnel.yml](../docker-compose.tunnel.yml) добавляет
контейнер `cloudflared`, который сам подключается к Cloudflare и получает адрес
`https://<случайное-имя>.trycloudflare.com`. Caddy остаётся в цепочке (табло, заголовки), но
слушает только HTTP внутри Docker-сети; на хосте не публикуется ни один порт.

```bash
# в .env, кроме MEDBASE_SESSION_SECRET:
#   MEDBASE_BACKEND_HOST=:80
docker compose -p medbase -f docker-compose.yml -f docker-compose.server.yml \
  -f docker-compose.tunnel.yml up -d --build --wait
docker logs medbase-tunnel 2>&1 | grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' | tail -1
```

Этот адрес подставляется в `frontend/vercel.json` вместо `BACKEND_HOST`. Ограничения quick
tunnel: аккаунт не нужен, но адрес меняется при каждом пересоздании контейнера `medbase-tunnel`
(тогда обновить `vercel.json` и передеплоить Vercel), а гарантий доступности Cloudflare не даёт —
вариант для показа и защиты. Для постоянного адреса нужен именованный туннель Cloudflare со
своим доменом.

## Табло в коридоре

Через интернет внутренних сетей нет, поэтому на сервере табло открывается только известному
экрану: `https://<проект>.vercel.app/board.html#screen=<токен>`, где токен есть в
`MEDBASE_BOARD_SCREEN_TOKENS`. Токен стоит после `#`: он остаётся в браузере и уходит только
в заголовке `X-Board-Screen`, не попадая в журналы Vercel и Caddy. Caddy подставляет настоящий адрес отправителя в `X-Real-IP`
и не передаёт cookie, как nginx в локальной сборке. Ограничения частоты запросов
(`limit_req` из nginx) в Caddy нет.

## Что учесть

- Сервер виден в интернете и напрямую: `https://<сервер>/api/…` работает и без Vercel. Это тот же
  API с той же проверкой входа, но защита от перебора PIN (T-48) теперь — единственная преграда.
- Пароли базы в `docker-compose.yml` учебные (`medbase/medbase`); база слушает только `127.0.0.1`,
  наружу не открыта.
- Swagger открыт по `/api/docs`.
- Тариф Vercel Hobby — для некоммерческих проектов; учебный проект подходит.
