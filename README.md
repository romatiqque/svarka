# SVARKA

**Локальный тодолист с ASCII-рябью на фоне. / A local-first todo list with an ASCII water-ripple background.**

[![Node.js 22.5+](https://img.shields.io/badge/Node.js-22.5%2B-3c873a?logo=node.js&logoColor=white)](https://nodejs.org)
[![Zero dependencies](https://img.shields.io/badge/dependencies-0-10a37f)](#)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

![SVARKA — скриншот](docs/screenshot.png)

### Рябь как фон / Ripple as a background

Автономная ASCII-рябь без интерфейса — страница `/ripple.html` (волны и капли двигаются сами, без курсора). Потыкать курсором: **https://romatiqque.github.io/svarka/ripple.html** (после включения GitHub Pages).

Превью (7 секунд, без звука) — на GitHub анимированный GIF проигрывается прямо в README:

![SVARKA — ASCII-рябь](docs/ripple-preview.gif)

Полная запись 1920×1080, 60 fps, без звука: [back-silent.mp4](back-silent.mp4)

Параметры страницы: `/ripple.html?ink=130,255,214&strength=1.2&mark=0` — цвет чернил RGB, сила ряби, `mark=0` убирает подпись внизу.

---

## Русский

**SVARKA** — это бесплатный open-source тодолист, который живёт целиком на вашем компьютере. Никаких аккаунтов, облаков и подписок: сервер и база данных SQLite лежат в одной папке, а интерфейс открывается в браузере.

Задания разложены по **сеткам** (колонки), сетки — по **категориям** с цветными метками. Задания можно отмечать выполненными, переименовывать двойным кликом, вешать на них **стикеры** и удалять через контекстное меню по правому клику. Фон — интерактивная **ASCII-рябь**, которая реагирует на курсор.

### Возможности

- **Сетки заданий** — от 2 до 4 колонок, редактирование названия, перенос в другую категорию.
- **Категории** — цвет, переименование, удаление (сетки при этом остаются, но без категории).
- **Задания** — добавить, отметить «сделано / не сделано», переименовать (двойной клик), удалить (правый клик), стикер из 22 эмодзи.
- **ASCII-рябь** — волновая симуляция на canvas, курсор гонит волны, редкие капли падают сами. Цвет «чернил» и сила ряби настраиваются, уважается `prefers-reduced-motion`.
- **Оформление** — тёмная и светлая темы, 7 пресетов акцентного цвета + свой цвет, 5 шрифтов интерфейса + загрузка собственных `.ttf / .otf / .woff / .woff2` (до 5 МБ, хранятся в IndexedDB).
- **Данные** — всё в одном файле `data/svarka.db` (SQLite). Экспорт и импорт резервной копии в JSON, сброс к демо-набору.
- **Без зависимостей** — только Node.js 22.5+ и его встроенный модуль `node:sqlite`. Ни `npm install`, ни сборки.

### Быстрый старт

Нужен [Node.js 22.5 или новее](https://nodejs.org) (из-за встроенного `node:sqlite`).

```bash
# 1. Запустить (Windows — можно просто дважды кликнуть по SVARKA.bat)
node server.js

# или
npm start
```

Приложение само откроется на `http://127.0.0.1:4173`. Если порт занят, сервер попробует следующие (до 20 попыток) и напишет адрес в консоль. При первом запуске создаётся демо-набор: 4 категории, 2 сетки, 8 заданий.

```bash
npm run dev     # то же самое, но с авто-перезапуском при изменении server.js
```

### Переменные окружения

| Переменная | По умолчанию | Назначение |
| --- | --- | --- |
| `PORT` | `4173` | Стартовый порт (при занятости берётся следующий) |
| `SVARKA_DB` | `data/svarka.db` | Путь к файлу базы данных SQLite |
| `SVARKA_NO_OPEN` | — | Если задана, браузер не открывается автоматически |

### Горячие клавиши

| Клавиша | Действие |
| --- | --- |
| `N` | Новая сетка |
| `C` | Новая категория |
| `T` | Переключить тему (тёмная / светлая) |
| `S` | Настройки (акцент, шрифт, фон) |
| `/` | Фокус в поле добавления задания |
| `Enter` | Добавить задание из поля ввода |
| `Esc` | Закрыть меню, попап или отменить переименование |

### Как это устроено

```
server.js        HTTP-сервер + SQLite (node:sqlite), REST API, статика из public/
public/
  index.html     разметка, диалоги, настройки
  styles.css     темы, вёрстка, компоненты
  app.js         вся клиентская логика: состояние, рендер, акцент, шрифты, настройки
  ripple.js      ASCII-рябь на canvas
  logo.png       логотип и фавикон
data/svarka.db   база (создаётся при запуске, в git не попадает)
docs/screenshot.png
SVARKA.bat       запуск одним кликом в Windows
```

Схема базы: `categories (id, name, color, position, created_at)` → `grids (id, name, category_id, columns, position, created_at)` → `tasks (id, grid_id, title, done, sticker, position, created_at, done_at)`. Удаление категории обнуляет `category_id` у её сеток, удаление сетки каскадно удаляет её задания.

#### API

Все ответы — JSON. Ошибки приходят как `{ "error": "..." }` с соответствующим HTTP-статусом.

| Метод и путь | Что делает |
| --- | --- |
| `GET /api/state` | Полный снимок: категории, сетки, задания, мета |
| `GET /api/export` | Скачать резервную копию `svarka-backup-ГГГГ-ММ-ДД.json` |
| `POST /api/import` | Импортировать копию (тело: `{ categories, grids, tasks }`) |
| `POST /api/reset-demo` | Сбросить всё к демо-набору |
| `POST /api/categories` | Создать категорию `{ name, color }` |
| `PATCH /api/categories/:id` | Переименовать / перекрасить категорию |
| `DELETE /api/categories/:id` | Удалить категорию |
| `POST /api/grids` | Создать сетку `{ name, categoryId, columns }` |
| `PATCH /api/grids/:id` | Изменить сетку `{ name, categoryId, columns }` |
| `DELETE /api/grids/:id` | Удалить сетку вместе с заданиями |
| `POST /api/grids/:id/tasks` | Добавить задание `{ title, sticker }` |
| `PATCH /api/tasks/:id` | Изменить задание `{ title, done, sticker }` |
| `DELETE /api/tasks/:id` | Удалить задание |

### Данные и приватность

- Ничего не уходит в сеть: сервер слушает только `127.0.0.1`.
- Чтобы сделать резервную копию, скопируйте `data/svarka.db` или используйте экспорт в JSON.
- `data/` добавлена в `.gitignore`, так что ваши личные задания не попадут в репозиторий.

---

## English

**SVARKA** is a free open-source todo list that lives entirely on your machine. No accounts, no cloud, no subscriptions: the server and the SQLite database sit in one folder, and the UI opens in your browser.

Tasks are grouped into **grids** (columns), and grids belong to **categories** with colored labels. Tasks can be marked done, renamed with a double click, tagged with **stickers**, and deleted from a right-click context menu. The background is an interactive **ASCII water ripple** that reacts to your cursor.

### Features

- **Task grids** — 2 to 4 columns, rename, move between categories.
- **Categories** — color, rename, delete (grids stay, just lose their category).
- **Tasks** — add, toggle done / not done, rename (double click), delete (right click), pick one of 22 emoji stickers.
- **ASCII ripple** — a canvas wave simulation; the cursor drives the waves and occasional drops fall on their own. Ink color and strength are configurable, and `prefers-reduced-motion` is respected.
- **Look & feel** — dark and light themes, 7 accent presets + a custom color picker, 5 interface fonts + upload your own `.ttf / .otf / .woff / .woff2` (up to 5 MB, stored in IndexedDB).
- **Data** — everything lives in a single `data/svarka.db` file (SQLite). JSON backup export/import and a reset-to-demo action.
- **Zero dependencies** — only Node.js 22.5+ with its built-in `node:sqlite` module. No `npm install`, no build step.

### Quick start

You need [Node.js 22.5 or newer](https://nodejs.org) (for the built-in `node:sqlite`).

```bash
# 1. Run it (on Windows you can also just double-click SVARKA.bat)
node server.js

# or
npm start
```

The app opens at `http://127.0.0.1:4173`. If the port is busy, the server tries the next ones (up to 20 attempts) and prints the chosen address to the console. On first launch a demo set is created: 4 categories, 2 grids, 8 tasks.

```bash
npm run dev     # same, but restarts automatically when server.js changes
```

### Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `4173` | Starting port (increments if busy) |
| `SVARKA_DB` | `data/svarka.db` | Path to the SQLite database file |
| `SVARKA_NO_OPEN` | — | If set, the browser is not opened automatically |

### Hotkeys

| Key | Action |
| --- | --- |
| `N` | New grid |
| `C` | New category |
| `T` | Toggle theme (dark / light) |
| `S` | Settings (accent, font, background) |
| `/` | Focus the new-task input |
| `Enter` | Add the task from the input |
| `Esc` | Close a menu / popup or cancel renaming |

### How it works

```
server.js        HTTP server + SQLite (node:sqlite), REST API, static files from public/
public/
  index.html     markup, dialogs, settings
  styles.css     themes, layout, components
  app.js         all client logic: state, rendering, accent, fonts, settings
  ripple.js      ASCII ripple on canvas
  logo.png       brand mark and favicon
data/svarka.db   database (created on launch, ignored by git)
docs/screenshot.png
SVARKA.bat       one-click launcher for Windows
```

Database schema: `categories (id, name, color, position, created_at)` → `grids (id, name, category_id, columns, position, created_at)` → `tasks (id, grid_id, title, done, sticker, position, created_at, done_at)`. Deleting a category sets `category_id` to `NULL` on its grids; deleting a grid cascades to its tasks.

#### API

All responses are JSON. Errors come back as `{ "error": "..." }` with the matching HTTP status.

| Method & path | What it does |
| --- | --- |
| `GET /api/state` | Full snapshot: categories, grids, tasks, meta |
| `GET /api/export` | Download a `svarka-backup-YYYY-MM-DD.json` backup |
| `POST /api/import` | Import a backup (body: `{ categories, grids, tasks }`) |
| `POST /api/reset-demo` | Reset everything to the demo set |
| `POST /api/categories` | Create a category `{ name, color }` |
| `PATCH /api/categories/:id` | Rename / recolor a category |
| `DELETE /api/categories/:id` | Delete a category |
| `POST /api/grids` | Create a grid `{ name, categoryId, columns }` |
| `PATCH /api/grids/:id` | Update a grid `{ name, categoryId, columns }` |
| `DELETE /api/grids/:id` | Delete a grid and its tasks |
| `POST /api/grids/:id/tasks` | Add a task `{ title, sticker }` |
| `PATCH /api/tasks/:id` | Update a task `{ title, done, sticker }` |
| `DELETE /api/tasks/:id` | Delete a task |

### Data & privacy

- Nothing leaves your machine: the server listens on `127.0.0.1` only.
- To back up, copy `data/svarka.db` or use the JSON export.
- `data/` is in `.gitignore`, so your personal tasks never end up in the repository.

---

## Доработка нейронкой / AI-assisted development

Короткий гайд, как просить ИИ (ChatGPT, Claude, Cursor, OpenCode и т. п.) доработать SVARKA и не сломать то, что уже работает.

### 1. Дайте контекст

Скормите модели `README.md` (этот файл) и, если задача про интерфейс, — `public/index.html`, `public/app.js` и нужный кусок `public/styles.css`. Для задач про хранение — `server.js`. Проект маленький: целиком влезает в контекст.

### 2. Где что менять

| Хочу… | Куда идти |
| --- | --- |
| Новое поле у задания (например, дедлайн) | `server.js`: таблица `tasks` + `q.insertTask` / `q.updateTask` + PATCH-обработчик; `public/app.js`: рендер `.task` и обработчики |
| Новый раздел или фильтр в сайдбаре | `public/index.html` (`.side`), `public/app.js` (`parseHash`, `renderSide`, `renderBoard`) |
| Изменить рябь (символы, скорость, затухание) | `public/ripple.js`: `CHARS`, `C2`, `DAMP`, `EPS` |
| Новый цвет/тему/шрифт | `public/styles.css` (переменные в `:root` и `[data-theme]`), `public/app.js` (`ACCENT_PRESETS`, `FONT_PRESETS`, `INK_PRESETS`) |
| Новый эндпоинт API | `server.js`: блок `api()`, затем метод в `const api = {…}` в `public/app.js` |

### 3. Шаблон запроса

> Ты работаешь с проектом SVARKA (см. README.md). Стек: Node.js 22.5+, встроенный `node:sqlite`, ванильный JS/CSS без сборки и зависимостей. Сделай: **<что именно>**. Ограничения: не добавляй npm-зависимостей; не меняй существующую схему базы без миграции в `server.js`; сохраняй стиль кода и русские тексты интерфейса; после правок перечисли изменённые файлы и как проверить результат вручную.

Хорошие формулировки — конкретные: «добавь заданию поле `due_date` типа TEXT, покажи его в карточке задания и дай менять в попапе», а не «улучши задания».

### 4. Правила, которые стоит продублировать модели

- **Ноль зависимостей.** Только стандартная библиотека Node и браузерные API.
- **Один файл базы.** Схема создаётся в `server.js` через `CREATE TABLE IF NOT EXISTS`. Для нового столбца в существующей базе добавьте `ALTER TABLE … ADD COLUMN` с проверкой через `PRAGMA table_info(tasks)`.
- **Рендер из снапшота.** Клиент после каждого изменения перезагружает `/api/state` и перерисовывает доску — не заводите отдельного «теневого» состояния.
- **Тексты интерфейса — на русском**, комментарии в коде тоже.
- **Никакого «слопа».** Никаких градиентных «стеклянных» карточек, теней ради теней и лишних анимаций: плотная сетка, спокойные цвета, акцент — только на главных действиях.
- **Не ломайте доступность:** видимый фокус, `aria-label` у иконочных кнопок, закрытие диалогов по `Esc`.

### 5. Проверка после правок

1. Запустите `node server.js` (или `npm run dev`) и откройте `http://127.0.0.1:4173`.
2. Пройдите сценарий из запроса: создание, переименование, отметка «сделано», удаление через правый клик, перезагрузка страницы (данные должны сохраниться).
3. Откройте консоль разработчика — ошибок быть не должно.
4. Для задач про хранение проверьте файл базы: `node -e "const {DatabaseSync}=require('node:sqlite');const d=new DatabaseSync('data/svarka.db');console.log(d.prepare('SELECT COUNT(*) c FROM tasks').get())"`.
5. Попросите ИИ перечислить, что он изменил, и просмотрите дифф (`git diff`) перед коммитом.

### 6. Идеи для следующих доработок

- Дедлайны и напоминания у заданий.
- Drag-and-drop заданий между сетками и колонками.
- Поиск и теги.
- Автобэкап `data/svarka.db` при запуске.
- Экспорт в Markdown.

---

## Лицензия / License

MIT — см. [LICENSE](LICENSE). Делайте что хотите, только сохраните копирайт.
