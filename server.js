#!/usr/bin/env node
/**
 * SVARKA — локальный тодолист с ASCII-рябью.
 * Один процесс: HTTP-сервер + SQLite-файл (data/svarka.db). Без зависимостей.
 * Запуск:  node server.js   (или двойной клик по SVARKA.bat)
 */
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { exec } = require('node:child_process');
const crypto = require('node:crypto');

let DatabaseSync;
try {
  ({ DatabaseSync } = require('node:sqlite'));
} catch {
  console.error('\n  SVARKA: нужен Node.js 22.5+ (встроенный модуль node:sqlite).');
  console.error('  Сейчас: ' + process.version + '. Обнови Node: https://nodejs.org\n');
  process.exit(1);
}

const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const DB_PATH = process.env.SVARKA_DB || path.join(DATA_DIR, 'svarka.db');
const HOST = '127.0.0.1';
const PORT_START = Number(process.env.PORT) || 4173;
const VERSION = '1.0.0';

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

/* ─────────────────────────────  БАЗА  ───────────────────────────── */

const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS categories (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    color      TEXT NOT NULL DEFAULT '#10a37f',
    position   INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS grids (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
    columns     INTEGER NOT NULL DEFAULT 3,
    position    INTEGER NOT NULL DEFAULT 0,
    created_at  INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS tasks (
    id         TEXT PRIMARY KEY,
    grid_id    TEXT NOT NULL REFERENCES grids(id) ON DELETE CASCADE,
    title      TEXT NOT NULL,
    done       INTEGER NOT NULL DEFAULT 0,
    sticker    TEXT,
    position   INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    done_at    INTEGER
  );

  CREATE INDEX IF NOT EXISTS idx_tasks_grid ON tasks(grid_id, position);
  CREATE INDEX IF NOT EXISTS idx_grids_cat  ON grids(category_id, position);
`);

const uid = () => crypto.randomBytes(6).toString('hex');
const now = () => Date.now();

const q = {
  categories: db.prepare('SELECT * FROM categories ORDER BY position, created_at'),
  category: db.prepare('SELECT * FROM categories WHERE id = ?'),
  insertCategory: db.prepare('INSERT INTO categories (id,name,color,position,created_at) VALUES (?,?,?,?,?)'),
  updateCategory: db.prepare('UPDATE categories SET name = ?, color = ? WHERE id = ?'),
  deleteCategory: db.prepare('DELETE FROM categories WHERE id = ?'),

  grids: db.prepare('SELECT * FROM grids ORDER BY position, created_at'),
  grid: db.prepare('SELECT * FROM grids WHERE id = ?'),
  insertGrid: db.prepare('INSERT INTO grids (id,name,category_id,columns,position,created_at) VALUES (?,?,?,?,?,?)'),
  updateGrid: db.prepare('UPDATE grids SET name = ?, category_id = ?, columns = ? WHERE id = ?'),
  deleteGrid: db.prepare('DELETE FROM grids WHERE id = ?'),
  nextGridPos: db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM grids'),

  tasks: db.prepare('SELECT * FROM tasks ORDER BY position, created_at'),
  tasksByGrid: db.prepare('SELECT * FROM tasks WHERE grid_id = ? ORDER BY position, created_at'),
  task: db.prepare('SELECT * FROM tasks WHERE id = ?'),
  insertTask: db.prepare('INSERT INTO tasks (id,grid_id,title,done,sticker,position,created_at) VALUES (?,?,?,?,?,?,?)'),
  updateTask: db.prepare('UPDATE tasks SET title = ?, done = ?, sticker = ?, done_at = ? WHERE id = ?'),
  deleteTask: db.prepare('DELETE FROM tasks WHERE id = ?'),
  nextTaskPos: db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM tasks WHERE grid_id = ?'),
};

function snapshot() {
  return {
    categories: q.categories.all(),
    grids: q.grids.all(),
    tasks: q.tasks.all(),
    meta: { version: VERSION, db: DB_PATH, engine: 'node:sqlite' },
  };
}

function seedDemo() {
  const t = now();
  const cats = [
    ['Запуск', '#10a37f'],
    ['Дом', '#e0a33e'],
    ['Идеи', '#6aa6e0'],
  ].map(([name, color], i) => ({ id: uid(), name, color, position: i, created_at: t + i }));

  const insCat = db.prepare('INSERT INTO categories (id,name,color,position,created_at) VALUES (?,?,?,?,?)');
  const insGrid = db.prepare('INSERT INTO grids (id,name,category_id,columns,position,created_at) VALUES (?,?,?,?,?,?)');
  const insTask = db.prepare('INSERT INTO tasks (id,grid_id,title,done,sticker,position,created_at,done_at) VALUES (?,?,?,?,?,?,?,?)');

  const grids = [
    { name: 'Запуск SVARKA', cat: 0, cols: 3, tasks: [
      ['Придумать название', 1, '⚡'], ['Сверстать ASCII-рябь', 1, '🌊'], ['Подключить SQLite-файл', 1, '🗄️'],
      ['Сделать сетки заданий', 0, null], ['Добавить категории и стикеры', 0, '🔥'], ['Написать README для GitHub', 0, '📌'],
      ['Снять скриншоты интерфейса', 0, '📷'], ['Залить на GitHub', 0, '🚀'],
    ]},
    { name: 'Дом: неделя', cat: 1, cols: 2, tasks: [
      ['Вынести коробки на балкон', 1, '📦'], ['Починить кран на кухне', 0, '🔧'], ['Купить кофе', 0, '☕'],
      ['Позвонить маме', 0, '❤️'], ['Разобрать шкаф', 0, null],
    ]},
    { name: 'Идеи для проектов', cat: 2, cols: 2, tasks: [
      ['Тодолист с рябью на ASCII', 1, '💡'], ['Генератор обоев из шума', 0, '🎨'], ['Бот для учёта расходов', 0, null],
    ]},
  ];

  db.exec('BEGIN');
  try {
    cats.forEach(c => insCat.run(c.id, c.name, c.color, c.position, c.created_at));
    grids.forEach((g, gi) => {
      const gid = uid();
      insGrid.run(gid, g.name, cats[g.cat].id, g.cols, gi, t + gi);
      g.tasks.forEach(([title, done, sticker], ti) => {
        insTask.run(uid(), gid, title, done, sticker, ti, t + gi * 100 + ti, done ? t : null);
      });
    });
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

function wipeAll() {
  db.exec('BEGIN');
  try {
    db.exec('DELETE FROM tasks; DELETE FROM grids; DELETE FROM categories;');
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}

/* ─────────────────────────────  API  ───────────────────────────── */

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const str = (v, max = 200) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const color = (v) => /^#[0-9a-f]{6}$/i.test(String(v)) ? String(v).toLowerCase() : '#10a37f';
const cols = (v) => [2, 3, 4].includes(Number(v)) ? Number(v) : 3;
const sticker = (v) => {
  const s = String(v ?? '').trim();
  return s ? [...s].slice(0, 2).join('') : null;
};

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > 2 * 1024 * 1024) { reject(new HttpError(413, 'Слишком большой запрос')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new HttpError(400, 'Некорректный JSON')); }
    });
    req.on('error', reject);
  });
}

async function api(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean).slice(1); // без "api"
  const method = req.method;
  const body = ['POST', 'PATCH', 'PUT'].includes(method) ? await readBody(req) : {};
  const ok = (data, status = 200) => send(res, status, data);

  // /api/state
  if (parts[0] === 'state' && method === 'GET') return ok(snapshot());

  // /api/export
  if (parts[0] === 'export' && method === 'GET') {
    const s = snapshot();
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="svarka-backup-${new Date().toISOString().slice(0, 10)}.json"`,
    });
    return res.end(JSON.stringify(s, null, 2));
  }

  // /api/import
  if (parts[0] === 'import' && method === 'POST') {
    const d = body.data || body;
    if (!d || !Array.isArray(d.categories) || !Array.isArray(d.grids) || !Array.isArray(d.tasks)) {
      throw new HttpError(400, 'В файле нет categories/grids/tasks');
    }
    const t = now();
    const catIds = new Set();
    const gridIds = new Set();
    wipeAll();
    db.exec('BEGIN');
    try {
      d.categories.forEach((c, i) => {
        const id = String(c.id || uid()); catIds.add(id);
        q.insertCategory.run(id, str(c.name) || 'Категория', color(c.color), i, Number(c.created_at) || t + i);
      });
      d.grids.forEach((g, i) => {
        const id = String(g.id || uid()); gridIds.add(id);
        const cid = catIds.has(g.category_id) ? g.category_id : null;
        q.insertGrid.run(id, str(g.name) || 'Сетка', cid, cols(g.columns), i, Number(g.created_at) || t + i);
      });
      d.tasks.forEach((k, i) => {
        if (!gridIds.has(k.grid_id)) return;
        q.insertTask.run(String(k.id || uid()), k.grid_id, str(k.title, 400) || 'Задача', k.done ? 1 : 0,
          sticker(k.sticker), i, Number(k.created_at) || t + i);
      });
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    return ok(snapshot());
  }

  // /api/reset-demo
  if (parts[0] === 'reset-demo' && method === 'POST') {
    wipeAll(); seedDemo();
    return ok(snapshot());
  }

  // /api/categories
  if (parts[0] === 'categories') {
    if (method === 'POST') {
      const name = str(body.name) || 'Новая категория';
      const pos = q.categories.all().length;
      const id = uid();
      q.insertCategory.run(id, name, color(body.color), pos, now());
      return ok(q.category.get(id), 201);
    }
    if (parts[1] && method === 'PATCH') {
      const c = q.category.get(parts[1]);
      if (!c) throw new HttpError(404, 'Категория не найдена');
      q.updateCategory.run(body.name !== undefined ? (str(body.name) || c.name) : c.name,
        body.color !== undefined ? color(body.color) : c.color, c.id);
      return ok(q.category.get(c.id));
    }
    if (parts[1] && method === 'DELETE') {
      if (!q.category.get(parts[1])) throw new HttpError(404, 'Категория не найдена');
      q.deleteCategory.run(parts[1]);
      return ok(snapshot());
    }
  }

  // /api/grids
  if (parts[0] === 'grids') {
    if (parts.length === 1 && method === 'POST') {
      const name = str(body.name) || 'Новая сетка';
      const cid = body.categoryId && q.category.get(body.categoryId) ? body.categoryId : null;
      const id = uid();
      q.insertGrid.run(id, name, cid, cols(body.columns), q.nextGridPos.get().p, now());
      return ok(q.grid.get(id), 201);
    }
    if (parts.length === 2 && method === 'PATCH') {
      const g = q.grid.get(parts[1]);
      if (!g) throw new HttpError(404, 'Сетка не найдена');
      const name = body.name !== undefined ? (str(body.name) || g.name) : g.name;
      let cid = g.category_id;
      if (body.categoryId !== undefined) cid = body.categoryId && q.category.get(body.categoryId) ? body.categoryId : null;
      q.updateGrid.run(name, cid, body.columns !== undefined ? cols(body.columns) : g.columns, g.id);
      return ok(q.grid.get(g.id));
    }
    if (parts.length === 2 && method === 'DELETE') {
      if (!q.grid.get(parts[1])) throw new HttpError(404, 'Сетка не найдена');
      q.deleteGrid.run(parts[1]);
      return ok({ deleted: parts[1] });
    }
    if (parts.length === 3 && parts[2] === 'tasks' && method === 'POST') {
      const g = q.grid.get(parts[1]);
      if (!g) throw new HttpError(404, 'Сетка не найдена');
      const title = str(body.title, 400);
      if (!title) throw new HttpError(400, 'Пустая задача');
      const id = uid();
      q.insertTask.run(id, g.id, title, 0, sticker(body.sticker), q.nextTaskPos.get(g.id).p, now());
      return ok(q.task.get(id), 201);
    }
  }

  // /api/tasks/:id
  if (parts[0] === 'tasks' && parts[1]) {
    const task = q.task.get(parts[1]);
    if (!task) throw new HttpError(404, 'Задача не найдена');
    if (method === 'PATCH') {
      const title = body.title !== undefined ? (str(body.title, 400) || task.title) : task.title;
      const done = body.done !== undefined ? (body.done ? 1 : 0) : task.done;
      const st = body.sticker !== undefined ? sticker(body.sticker) : task.sticker;
      const doneAt = done ? (task.done_at || now()) : null;
      q.updateTask.run(title, done, st, doneAt, task.id);
      return ok(q.task.get(task.id));
    }
    if (method === 'DELETE') {
      q.deleteTask.run(task.id);
      return ok({ deleted: task.id });
    }
  }

  throw new HttpError(404, 'Неизвестный маршрут API');
}

/* ─────────────────────────────  HTTP  ───────────────────────────── */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function send(res, status, data) {
  const buf = Buffer.from(JSON.stringify(data));
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': buf.length, 'Cache-Control': 'no-store' });
  res.end(buf);
}

function serveStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('404');
    }
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': 'no-cache',
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname.startsWith('/api/')) {
      await api(req, res, url);
    } else if (req.method === 'GET' || req.method === 'HEAD') {
      serveStatic(req, res, url);
    } else {
      res.writeHead(405); res.end('Method Not Allowed');
    }
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    if (status === 500) console.error('[SVARKA]', e);
    if (!res.headersSent) send(res, status, { error: e.message || 'Ошибка сервера' });
    else res.end();
  }
});

/* ─────────────────────────────  СТАРТ  ───────────────────────────── */

function listen(port, attempt = 0) {
  server.once('error', (e) => {
    if (e.code === 'EADDRINUSE' && attempt < 20) return listen(port + 1, attempt + 1);
    console.error('[SVARKA] Не удалось запустить сервер:', e.message);
    process.exit(1);
  });
  server.listen(port, HOST, () => {
    const addr = `http://${HOST}:${port}`;
    const first = q.categories.all().length === 0 && q.grids.all().length === 0;
    if (first) seedDemo();
    console.log('');
    console.log('  ███████ ██    ██  █████  ██████  ██   ██  █████  ');
    console.log('  ██      ██    ██ ██   ██ ██   ██ ██  ██  ██   ██ ');
    console.log('  ███████ ██    ██ ███████ ██████  █████   ███████ ');
    console.log('       ██  ██  ██  ██   ██ ██   ██ ██  ██  ██   ██ ');
    console.log('  ███████   ████   ██   ██ ██   ██ ██   ██ ██   ██ ');
    console.log('');
    console.log(`  SVARKA v${VERSION}  →  ${addr}`);
    console.log(`  База данных:       ${DB_PATH}`);
    if (first) console.log('  Первый запуск: добавлены демо-категории и сетки.');
    console.log('  Остановить: Ctrl+C');
    console.log('');

    if (!process.env.SVARKA_NO_OPEN) {
      const cmd = process.platform === 'win32' ? `start "" "${addr}"`
        : process.platform === 'darwin' ? `open "${addr}"` : `xdg-open "${addr}"`;
      exec(cmd, () => {});
    }
  });
}

listen(PORT_START);

process.on('SIGINT', () => { try { db.close(); } catch {} process.exit(0); });
