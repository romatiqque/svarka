/**
 * SVARKA — клиент. Говорит с локальным сервером по /api/*,
 * тот хранит всё в SQLite-файле. Состояние рендерится из снапшота.
 */
(function () {
  'use strict';

  const STICKERS = ['⚡', '🔥', '🌊', '📌', '✅', '🚀', '💡', '📦', '🔧', '☕', '❤️', '🎯', '📷', '🗄️', '🧠', '⏳', '🎨', '🍀', '⭐', '📝', '🛠️', '🧹'];
  const CAT_COLORS = ['#10a37f', '#e0a33e', '#6aa6e0', '#d9779b', '#a78bfa', '#e5675e', '#5fbf8f'];
  const INK_PRESETS = [
    { name: 'Мята', rgb: '130, 255, 214', hex: '#82ffd6' },
    { name: 'Волна', rgb: '110, 200, 255', hex: '#6ec8ff' },
    { name: 'Лаванда', rgb: '190, 160, 255', hex: '#bea0ff' },
    { name: 'Закат', rgb: '255, 150, 110', hex: '#ff966e' },
    { name: 'Роза', rgb: '255, 130, 190', hex: '#ff82be' },
    { name: 'Лимон', rgb: '240, 220, 110', hex: '#f0dc6e' },
    { name: 'Белый', rgb: '235, 235, 235', hex: '#ebebeb' },
  ];
  // Акцент: --accent / --accent-2 / --accent-ink / --ring считаются от одного hex
  const ACCENT_PRESETS = [
    { name: 'Мята', hex: '#10a37f' },
    { name: 'Океан', hex: '#3b82f6' },
    { name: 'Фиалка', hex: '#8b5cf6' },
    { name: 'Роза', hex: '#e2558a' },
    { name: 'Закат', hex: '#f0713a' },
    { name: 'Янтарь', hex: '#d99a1e' },
    { name: 'Графит', hex: '#8a8a8a' },
  ];
  // Шрифты интерфейса. Свои стеки — с кириллицей, чтобы подписи не ломались
  const FONT_CYR = '"Inter", "Segoe UI Variable", "Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif';
  const FONT_SYS = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
  const FONT_SERIF = '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, "Times New Roman", serif';
  const FONT_MONO = '"JetBrains Mono", "Cascadia Mono", "SFMono-Regular", Consolas, "Liberation Mono", ui-monospace, monospace';
  const FONT_ROUND = '"SF Pro Rounded", "Nunito", "Segoe UI Variable", "Segoe UI", system-ui, sans-serif';
  const FONT_PRESETS = [
    { id: 'inter', name: 'Inter', stack: FONT_CYR },
    { id: 'system', name: 'Системный', stack: FONT_SYS },
    { id: 'serif', name: 'С засечками', stack: FONT_SERIF },
    { id: 'mono', name: 'Моноширинный', stack: FONT_MONO },
    { id: 'rounded', name: 'Округлый', stack: FONT_ROUND },
  ];
  const FONT_MAX = 5 * 1024 * 1024; // 5 МБ на файл
  const FONT_EXT = /\.(ttf|otf|woff2?)$/i;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  const state = {
    data: { categories: [], grids: [], tasks: [], meta: {} },
    filter: { type: 'all', id: null },  // all | category | grid
    theme: 'dark',
    composerSticker: null,
    editingTask: null,
    rippleInk: null,      // 'r, g, b' или null — цвет из темы
    rippleStrength: 1,    // яркость ряби (0.4 … 1.5)
    accent: null,         // '#rrggbb' или null — акцент из темы
    font: { type: 'preset', id: 'inter' }, // пресет или загруженный шрифт { type: 'custom', id }
    customFonts: [],      // [{ id, name, ext, size, dataUrl }]
  };
  // Загруженные шрифты: держим в IndexedDB (запасной вариант — localStorage)
  const fontDb = {
    open() {
      return new Promise((resolve, reject) => {
        if (!('indexedDB' in window)) { reject(new Error('IndexedDB недоступен')); return; }
        const req = indexedDB.open('svarka-fonts', 1);
        req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains('fonts')) req.result.createObjectStore('fonts', { keyPath: 'id' }); };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('IndexedDB'));
      });
    },
    async tx(mode, fn) {
      const db = await this.open();
      try {
        return await new Promise((resolve, reject) => {
          const t = db.transaction('fonts', mode);
          const store = t.objectStore('fonts');
          const req = fn(store);
          t.oncomplete = () => resolve(req && req.result);
          t.onerror = () => reject(t.error || new Error('IndexedDB'));
          t.onabort = () => reject(t.error || new Error('IndexedDB'));
        });
      } finally { db.close(); }
    },
    all() { return this.tx('readonly', s => s.getAll()); },
    put(item) { return this.tx('readwrite', s => s.put(item)); },
    del(id) { return this.tx('readwrite', s => s.delete(id)); },
  };
  const FONT_LS_KEY = 'svarka.customFonts';

  /* ── Утилиты ─────────────────────────────────────────── */
  const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const catById = (id) => state.data.categories.find(c => c.id === id);
  const gridById = (id) => state.data.grids.find(g => g.id === id);
  const tasksOf = (gid) => state.data.tasks.filter(t => t.grid_id === gid).sort((a, b) => a.position - b.position || a.created_at - b.created_at);
  const plural = (n, one, few, many) => {
    const m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
    return many;
  };

  /* ── Цвет и яркость ASCII-ряби ───────────────────────── */
  const INK_RE = /^\d{1,3},\s*\d{1,3},\s*\d{1,3}$/;

  function hexToRgb(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
    if (!m) return null;
    const n = parseInt(m[1], 16);
    return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
  }
  function rgbToHex(rgb) {
    const p = String(rgb).split(',').map(x => parseInt(x, 10));
    if (p.length !== 3 || p.some(isNaN)) return '#82ffd6';
    return '#' + p.map(v => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('');
  }
  function applyRipple(ink, strength) {
    const clean = typeof ink === 'string' && INK_RE.test(ink.trim()) ? ink.trim() : null;
    const s = Math.max(0.4, Math.min(1.5, Number(strength) || 1));
    state.rippleInk = clean;
    state.rippleStrength = s;
    const root = document.documentElement;
    if (clean) root.style.setProperty('--ripple-ink', clean);
    else root.style.removeProperty('--ripple-ink');
    if (window.SVARKARipple) {
      window.SVARKARipple.refreshTheme();
      if (window.SVARKARipple.setStrength) window.SVARKARipple.setStrength(s);
    }
    renderInkPicker();
  }

  function saveRipple() {
    try {
      if (state.rippleInk) localStorage.setItem('svarka.rippleInk', state.rippleInk);
      else localStorage.removeItem('svarka.rippleInk');
      localStorage.setItem('svarka.rippleStrength', String(state.rippleStrength));
    } catch {}
  }

  function renderInkPicker() {
    const box = $('#inkPick');
    if (!box) return;
    const cur = state.rippleInk;
    const defInk = state.theme === 'dark' ? '130, 255, 214' : '0, 110, 86';
    const on = (p) => (cur ? cur === p.rgb : p.rgb === defInk);
    box.innerHTML = INK_PRESETS.map(p =>
      `<button type="button" class="inkswatch${on(p) ? ' is-on' : ''}" data-ink="${p.rgb}" aria-pressed="${on(p)}" title="${p.name}"><i style="--c:${p.hex}"></i><span>${p.name}</span></button>`
    ).join('');
    const custom = $('#inkCustom');
    const hexOut = $('#inkHex');
    const effective = cur || (state.theme === 'dark' ? '130, 255, 214' : '0, 110, 86');
    if (custom) custom.value = rgbToHex(effective);
    if (hexOut) hexOut.textContent = custom ? custom.value.toUpperCase() : '';
    const rng = $('#inkStrength');
    if (rng) rng.value = String(Math.round(state.rippleStrength * 100));
    const out = $('#inkStrengthOut');
    if (out) out.textContent = Math.round(state.rippleStrength * 100) + '%';
    const prev = $('#inkPreview');
    if (prev) prev.style.color = `rgb(${effective})`;
  }

  function openSettings() {
    renderInkPicker();
    renderAccentPicker();
    renderFontPicker();
    const dlg = $('#settingsModal');
    if (dlg && !dlg.open) dlg.showModal();
  }

  /* ── Акцентный цвет ──────────────────────────────────── */
  const HEX_RE = /^#[0-9a-f]{6}$/i;
  function hexToRgbArr(hex) {
    const m = HEX_RE.exec(String(hex).trim());
    if (!m) return null;
    const n = parseInt(m[0].slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgbArrToHex(arr) {
    return '#' + arr.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  }
  function mixHex(a, b, k) { // a→b, k=0..1
    const A = hexToRgbArr(a), B = hexToRgbArr(b);
    return rgbArrToHex(A.map((v, i) => v + (B[i] - v) * k));
  }
  function luminance(hex) {
    const [r, g, b] = hexToRgbArr(hex).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  // Акцент: пресеты и «Сбросить» считаем от дефолтов темы, а не от текущего inline-значения
  function defaultAccentHex() {
    return state.theme === 'dark' ? '#10a37f' : '#0d8f70';
  }
  // Из одного цвета получаем всю палитру акцента
  function applyAccent(hex) {
    const root = document.documentElement;
    const clean = typeof hex === 'string' && HEX_RE.test(hex.trim()) ? hex.trim().toLowerCase() : null;
    state.accent = clean;
    if (!clean) {
      ['--accent', '--accent-2', '--accent-ink', '--ring'].forEach(p => root.style.removeProperty(p));
      return;
    }
    const dark = state.theme === 'dark';
    // В тёмной теме hover чуть светлее, в светлой — чуть темнее
    const accent2 = dark ? mixHex(clean, '#ffffff', 0.16) : mixHex(clean, '#000000', 0.14);
    const ink = luminance(clean) > 0.42 ? '#0b0b0b' : '#ffffff';
    const rgb = hexToRgbArr(clean);
    root.style.setProperty('--accent', clean);
    root.style.setProperty('--accent-2', accent2);
    root.style.setProperty('--accent-ink', ink);
    root.style.setProperty('--ring', `rgba(${rgb.join(', ')}, ${dark ? 0.42 : 0.32})`);
  }
  function saveAccent() {
    try {
      if (state.accent) localStorage.setItem('svarka.accent', state.accent);
      else localStorage.removeItem('svarka.accent');
    } catch {}
  }
  function renderAccentPicker() {
    const box = $('#accentPick');
    if (!box) return;
    const cur = state.accent;
    const on = (p) => (cur ? cur === p.hex : p.hex === defaultAccentHex());
    box.innerHTML = ACCENT_PRESETS.map(p =>
      `<button type="button" class="inkswatch${on(p) ? ' is-on' : ''}" data-accent="${p.hex}" aria-pressed="${on(p)}" title="${p.name}"><i style="--c:${p.hex}"></i><span>${p.name}</span></button>`
    ).join('');
    const custom = $('#accentCustom');
    const hexOut = $('#accentHex');
    const effective = cur || defaultAccentHex();
    if (custom) custom.value = effective;
    if (hexOut) hexOut.textContent = effective.toUpperCase();
  }

  /* ── Шрифты интерфейса ───────────────────────────────── */
  function cssFontName(id) { return 'SVARKA_' + String(id).replace(/[^a-z0-9]/gi, ''); }
  function fontStackOf(f) {
    // Загруженный шрифт подстраховываем системным стеком прямо в значении переменной
    if (f.type === 'custom') return `"${cssFontName(f.id)}", ${FONT_SYS}`;
    const p = FONT_PRESETS.find(x => x.id === f.id) || FONT_PRESETS[0];
    return p.stack;
  }
  function applyFont() {
    document.documentElement.style.setProperty('--font', fontStackOf(state.font));
  }
  function saveFont() {
    try { localStorage.setItem('svarka.font', JSON.stringify(state.font)); } catch {}
  }
  async function loadCustomFonts() {
    let list = [];
    try { list = await fontDb.all(); } catch {
      try { list = JSON.parse(localStorage.getItem(FONT_LS_KEY) || '[]'); } catch { list = []; }
    }
    state.customFonts = Array.isArray(list) ? list.filter(f => f && f.id && f.dataUrl) : [];
    for (const f of state.customFonts) await registerFontFace(f);
  }
  async function registerFontFace(f) {
    try {
      const face = new FontFace(cssFontName(f.id), `url(${f.dataUrl})`);
      await face.load();
      document.fonts.add(face);
      return true;
    } catch { return false; }
  }
  async function persistCustomFonts() {
    // основной путь — IndexedDB, запасной — localStorage (может не влезть по квоте)
    try { await fontDb.tx('readwrite', s => s.clear()); for (const f of state.customFonts) await fontDb.put(f); } catch {
      try { localStorage.setItem(FONT_LS_KEY, JSON.stringify(state.customFonts)); } catch {}
    }
  }
  function renderFontPicker() {
    const box = $('#fontPick');
    if (!box) return;
    const cur = state.font;
    const on = (p) => cur.type === 'preset' && cur.id === p.id;
    box.innerHTML = FONT_PRESETS.map(p =>
      `<button type="button" class="inkswatch fontswatch${on(p) ? ' is-on' : ''}" data-font-preset="${p.id}" aria-pressed="${on(p)}" title="${p.name}" style="font-family:${p.stack.replace(/"/g, '&quot;')}"><span class="fontswatch__aa" aria-hidden="true">Aa</span><span>${p.name}</span></button>`
    ).join('');
    const list = $('#fontList');
    if (list) {
      if (!state.customFonts.length) list.innerHTML = '';
      else list.innerHTML = state.customFonts.map(f => {
        const active = cur.type === 'custom' && cur.id === f.id;
        return `<li class="${active ? 'is-on' : ''}" data-font-item="${esc(f.id)}" style="font-family:'${cssFontName(f.id)}', ${FONT_SYS.replace(/"/g, '&quot;')}">
          <button type="button" class="fontlist__name" data-font-custom="${esc(f.id)}" aria-pressed="${active}" title="Применить шрифт ${esc(f.name)}">${esc(f.name)}<small>${esc(f.ext)} · ${Math.max(1, Math.round(f.size / 1024))} КБ</small></button>
          <button type="button" class="iconbtn" data-font-del="${esc(f.id)}" aria-label="Удалить шрифт ${esc(f.name)}" title="Удалить шрифт">${ICON.trash}</button>
        </li>`;
      }).join('');
    }
  }
  async function addCustomFontFile(file) {
    if (!file) return;
    if (!FONT_EXT.test(file.name)) { toast('Нужен файл шрифта: .ttf, .otf, .woff или .woff2', true); return; }
    if (file.size > FONT_MAX) { toast('Шрифт больше 5 МБ — не подойдёт', true); return; }
    const ext = (file.name.match(FONT_EXT) || ['.ttf'])[0].toLowerCase();
    const base = file.name.replace(FONT_EXT, '').replace(/[_-]+/g, ' ').trim() || 'Свой шрифт';
    const dataUrl = await new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result));
      fr.onerror = () => reject(fr.error || new Error('Не удалось прочитать файл'));
      fr.readAsDataURL(file);
    });
    const id = 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const item = { id, name: base.slice(0, 60), ext, size: file.size, dataUrl };
    const ok = await registerFontFace(item);
    if (!ok) { toast('Браузер не смог загрузить этот шрифт', true); return; }
    state.customFonts.push(item);
    await persistCustomFonts();
    state.font = { type: 'custom', id };
    saveFont(); applyFont(); renderFontPicker();
    toast(`Шрифт «${item.name}» применён`);
  }
  async function removeCustomFont(id) {
    const f = state.customFonts.find(x => x.id === id);
    if (!f) return;
    state.customFonts = state.customFonts.filter(x => x.id !== id);
    try { document.fonts.delete([...document.fonts].find(ff => ff.family.replace(/^"|"$/g, '') === cssFontName(id))); } catch {}
    await persistCustomFonts();
    if (state.font.type === 'custom' && state.font.id === id) { state.font = { type: 'preset', id: 'inter' }; saveFont(); applyFont(); }
    renderFontPicker();
    toast(`Шрифт «${f.name}» удалён`);
  }

  let toastTimer = 0;
  function toast(msg, isErr = false) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.toggle('is-err', isErr);
    el.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('is-on'), 2400);
  }

  const api = {
    async call(method, url, body) {
      const res = await fetch(url, {
        method,
        headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      let data = null;
      try { data = await res.json(); } catch {}
      if (!res.ok) throw new Error((data && data.error) || 'Ошибка ' + res.status);
      return data;
    },
    state: () => api.call('GET', '/api/state'),
    addCategory: (b) => api.call('POST', '/api/categories', b),
    patchCategory: (id, b) => api.call('PATCH', '/api/categories/' + id, b),
    delCategory: (id) => api.call('DELETE', '/api/categories/' + id),
    addGrid: (b) => api.call('POST', '/api/grids', b),
    patchGrid: (id, b) => api.call('PATCH', '/api/grids/' + id, b),
    delGrid: (id) => api.call('DELETE', '/api/grids/' + id),
    addTask: (gid, b) => api.call('POST', `/api/grids/${gid}/tasks`, b),
    patchTask: (id, b) => api.call('PATCH', '/api/tasks/' + id, b),
    delTask: (id) => api.call('DELETE', '/api/tasks/' + id),
    resetDemo: () => api.call('POST', '/api/reset-demo'),
    importData: (data) => api.call('POST', '/api/import', data),
  };

  /* ── Прогресс ────────────────────────────────────────── */
  function scopeTasks() {
    if (state.filter.type === 'category') {
      const ids = new Set(state.data.grids.filter(g => g.category_id === state.filter.id).map(g => g.id));
      return state.data.tasks.filter(t => ids.has(t.grid_id));
    }
    if (state.filter.type === 'grid') return state.data.tasks.filter(t => t.grid_id === state.filter.id);
    return state.data.tasks;
  }

  function renderProgress() {
    const ts = scopeTasks();
    const done = ts.filter(t => t.done).length;
    const pct = ts.length ? Math.round(done / ts.length * 100) : 0;
    $('#ringPct').textContent = pct + '%';
    const CIRC = 2 * Math.PI * 14.5;
    const arc = $('#ringArc');
    arc.setAttribute('stroke-dasharray', CIRC.toFixed(1));
    arc.setAttribute('stroke-dashoffset', (CIRC * (1 - pct / 100)).toFixed(2));
    const scopeName = state.filter.type === 'all' ? 'во всех сетках'
      : state.filter.type === 'category' ? 'в категории' : 'в сетке';
    $('#topCount').textContent = `${done} из ${ts.length} готово ${scopeName}`;
    $('#ring').title = `Готово ${pct}% — ${done} из ${ts.length}`;
  }

  /* ── Сайдбар ─────────────────────────────────────────── */
  function renderSide() {
    const { categories, grids, tasks } = state.data;

    const catList = $('#catList');
    const curCat = state.filter.type === 'category' ? state.filter.id : null;
    catList.innerHTML = categories.map(c => {
      const n = grids.filter(g => g.category_id === c.id).length;
      return `<li class="catrow" style="--c:${esc(c.color)}">
        <button class="cat" type="button" data-cat="${esc(c.id)}" aria-current="${curCat === c.id}">
          <i class="cat__dot"></i>
          <span class="cat__name">${esc(c.name)}</span>
          <span class="cat__n" title="Сеток в категории">${n}</span>
        </button>
        <button class="cat__edit" type="button" data-edit-cat="${esc(c.id)}" aria-label="Изменить категорию ${esc(c.name)}" title="Изменить категорию">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"/></svg>
        </button>
      </li>`;
    }).join('') || `<li class="side__none">Категорий пока нет</li>`;

    // Все сетки
    const curGrid = state.filter.type === 'grid' ? state.filter.id : null;
    $('#gridList').innerHTML = grids.map(g => {
      const ts = tasksOf(g.id);
      const done = ts.filter(t => t.done).length;
      const c = catById(g.category_id);
      return `<li>
        <a class="gridlink" href="#/grid/${esc(g.id)}" aria-current="${curGrid === g.id ? 'page' : 'false'}" style="--c:${esc(c ? c.color : '#10a37f')}">
          <svg class="gridlink__ico" viewBox="0 0 24 24" fill="none" stroke="var(--c)" stroke-width="2" stroke-linecap="round"><rect x="3.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.8"/></svg>
          <span class="gridlink__name">${esc(g.name)}</span>
          <span class="gridlink__n" title="${done} из ${ts.length} готово">${done}/${ts.length}</span>
        </a>
      </li>`;
    }).join('') || `<li class="side__none">Сеток пока нет</li>`;

    // Карточка БД
    const meta = state.data.meta || {};
    if (meta.db) {
      const base = meta.db.split(/[\\/]/).pop();
      $('#dbName').textContent = meta.db.length > 30 ? '…/' + base : meta.db;
      $('#dbName').title = meta.db;
      $('#dbMeta').textContent = `SQLite · ${tasks.length} ${plural(tasks.length, 'задача', 'задачи', 'задач')}`;
    }
  }

  /* ── Фильтр и заголовок ──────────────────────────────── */
  function parseHash() {
    const m = location.hash.match(/^#\/(category|grid)\/([a-z0-9]+)/i);
    if (m && m[1] === 'category' && catById(m[2])) { state.filter = { type: 'category', id: m[2] }; return; }
    if (m && m[1] === 'grid' && gridById(m[2])) { state.filter = { type: 'grid', id: m[2] }; return; }
    state.filter = { type: 'all', id: null };
  }

  function renderCrumb() {
    const f = state.filter;
    let text = 'Все сетки';
    if (f.type === 'category') text = 'Категория · ' + catById(f.id).name;
    if (f.type === 'grid') text = 'Сетка · ' + gridById(f.id).name;
    $('#crumb').textContent = text;
    document.title = state.filter.type === 'all' ? 'SVARKA — тодолист с ASCII-рябью' : `${text.split(' · ').pop()} — SVARKA`;
  }

  /* ── Hero: композер и чипы категорий ─────────────────── */
  function renderHero() {
    const { categories, grids } = state.data;

    // Select сеток для композера
    const sel = $('#composerGrid');
    const prev = sel.value;
    const opts = [];
    for (const c of categories) {
      const gs = grids.filter(g => g.category_id === c.id);
      if (!gs.length) continue;
      opts.push(`<optgroup label="${esc(c.name)}">${gs.map(g => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join('')}</optgroup>`);
    }
    const noCat = grids.filter(g => !g.category_id || !catById(g.category_id));
    if (noCat.length) opts.push(`<optgroup label="Без категории">${noCat.map(g => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join('')}</optgroup>`);
    sel.innerHTML = opts.join('') || '<option value="">Сначала создайте сетку</option>';

    // Выбранная сетка по умолчанию
    let want = prev;
    if (state.filter.type === 'grid') want = state.filter.id;
    else if (state.filter.type === 'category') {
      const first = grids.find(g => g.category_id === state.filter.id);
      if (first && !grids.some(g => g.id === prev && g.category_id === state.filter.id)) want = first.id;
    }
    if (want && grids.some(g => g.id === want)) sel.value = want;

    // Чипы категорий
    const chips = $('#heroChips');
    const chipHtml = [`<button class="chip" type="button" data-chip="all" aria-pressed="${state.filter.type === 'all'}"><span>Все сетки</span><b>${grids.length}</b></button>`];
    for (const c of categories) {
      const n = grids.filter(g => g.category_id === c.id).length;
      if (!n) continue;
      chipHtml.push(`<button class="chip" type="button" data-chip="${esc(c.id)}" aria-pressed="${state.filter.type === 'category' && state.filter.id === c.id}" style="--c:${esc(c.color)}"><i></i><span>${esc(c.name)}</span><b>${n}</b></button>`);
    }
    chips.innerHTML = chipHtml.join('');
  }

  function renderStickerPicker() {
    const box = $('#composerStickers');
    box.innerHTML = STICKERS.slice(0, 8).map(s =>
      `<button type="button" data-st="${s}" aria-pressed="${state.composerSticker === s}" aria-label="Стикер ${s}" title="Стикер ${s}">${s}</button>`
    ).join('') + `<button type="button" data-st="" aria-pressed="${!state.composerSticker}" aria-label="Без стикера" title="Без стикера">∅</button>`;
  }

  /* ── Доска ───────────────────────────────────────────── */
  function visibleGrids() {
    const f = state.filter;
    let gs = [...state.data.grids].sort((a, b) => a.position - b.position || a.created_at - b.created_at);
    if (f.type === 'category') gs = gs.filter(g => g.category_id === f.id);
    if (f.type === 'grid') gs = gs.filter(g => g.id === f.id);
    return gs;
  }

  const ICON = {
    edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
    grid: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="3.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.8"/></svg>',
    sticker: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 10-8 8c4.5 0 8-3.5 8-8zM14 20c0-3.3 2.7-6 6-6"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  };

  function renderTask(t, grid) {
    const done = !!t.done;
    const editing = state.editingTask === t.id;
    const st = t.sticker;
    return `<li class="task" data-id="${esc(t.id)}" data-done="${done ? 1 : 0}">
      <div class="task__top">
        <button class="check" type="button" role="checkbox" aria-checked="${done}" data-act="toggle" aria-label="${done ? 'Снять отметку' : 'Отметить готовым'}: ${esc(t.title)}" title="${done ? 'Не готово' : 'Готово'}">${ICON.check}</button>
        ${st
          ? `<button class="task__sticker" type="button" data-act="sticker" aria-label="Сменить стикер: ${st}" title="Сменить стикер">${st}</button>`
          : `<button class="task__sticker--add" type="button" data-act="sticker" aria-label="Поставить стикер" title="Поставить стикер">+</button>`}
      </div>
      ${editing
        ? `<input class="task__edit" data-act="edit-input" type="text" maxlength="400" value="${esc(t.title)}" aria-label="Текст задания">`
        : `<span class="task__title">${esc(t.title)}</span>`}
    </li>`;
  }

  function renderGridCard(g) {
    const c = catById(g.category_id);
    const ts = tasksOf(g.id);
    const done = ts.filter(t => t.done).length;
    const pct = ts.length ? Math.round(done / ts.length * 100) : 0;
    return `<article class="gridcard" data-grid="${esc(g.id)}" style="--gc:${esc(c ? c.color : '#10a37f')}">
      <header class="gridcard__head">
        <div class="gridcard__titles">
          <h2 class="gridcard__title">${esc(g.name)}</h2>
          <div class="gridcard__meta">
            ${c ? `<span class="gridcard__cat"><i></i>${esc(c.name)}</span><span aria-hidden="true">·</span>` : ''}
            <span>${done} из ${ts.length} ${plural(ts.length, 'готово', 'готово', 'готово')}</span>
          </div>
        </div>
        <div class="gridcard__tools">
          <button class="iconbtn" type="button" data-act="edit-grid" aria-label="Изменить сетку" title="Изменить сетку">${ICON.edit}</button>
          <button class="iconbtn" type="button" data-act="del-grid" aria-label="Удалить сетку" title="Удалить сетку">${ICON.trash}</button>
        </div>
      </header>
      <div class="gridcard__bar" aria-hidden="true"><i style="width:${pct}%"></i></div>
      <ul class="tasks" style="--cols:${g.columns}">
        ${ts.map(t => renderTask(t, g)).join('')}
      </ul>
      <button class="addtask" type="button" data-act="add-task">
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
        <span>Добавить задание</span>
      </button>
      <form class="addtask-form" data-act="add-task-form" autocomplete="off">
        <input class="addtask__input" type="text" maxlength="400" placeholder="Название задания… Enter — добавить" aria-label="Новое задание в сетке ${esc(g.name)}">
      </form>
    </article>`;
  }

  function renderBoard() {
    const board = $('#board');
    const { categories, grids } = state.data;
    closePop();

    if (!grids.length) {
      board.className = 'board';
      board.innerHTML = '';
      $('#hero').hidden = false;
      const empty = document.createElement('section');
      empty.className = 'empty';
      empty.id = 'emptyState';
      empty.innerHTML = `<h3>Пока пусто</h3><p>Создайте первую сетку заданий — например, «Запуск недели». Её можно разбить на 2, 3 или 4 колонки и привязать к категории.</p><button class="btn btn--primary" type="button" data-act="first-grid">Создать сетку</button>`;
      board.after(empty);
      $$('.empty').forEach((el, i) => { if (i > 0) el.remove(); });
      renderProgress();
      return;
    }
    $$('.empty').forEach(el => el.remove());

    const gs = visibleGrids();
    if (!gs.length) {
      board.className = 'board';
      board.innerHTML = '';
      const empty = document.createElement('section');
      empty.className = 'empty';
      empty.innerHTML = `<h3>В этой категории пока нет сеток</h3><p>Создайте новую сетку и выберите эту категорию — или перенесите сюда существующую через кнопку «Изменить».</p><button class="btn btn--primary" type="button" data-act="first-grid">Создать сетку</button>`;
      board.after(empty);
    } else {
      board.className = 'board' + (state.filter.type !== 'all' ? ' board--single' : '');
      board.innerHTML = gs.map(renderGridCard).join('');
    }

    renderProgress();

    if (state.editingTask) {
      const inp = board.querySelector('.task__edit');
      if (inp) { inp.focus(); inp.select(); }
    }
  }

  function renderAll() {
    renderSide();
    renderCrumb();
    renderHero();
    renderStickerPicker();
    renderBoard();
  }

  /* ── Загрузка данных ─────────────────────────────────── */
  async function reload() {
    state.data = await api.state();
    if (state.filter.type === 'category' && !catById(state.filter.id)) state.filter = { type: 'all', id: null };
    if (state.filter.type === 'grid' && !gridById(state.filter.id)) state.filter = { type: 'all', id: null };
    renderAll();
  }

  async function mutate(fn, errPrefix) {
    try { return await fn(); }
    catch (e) {
      toast((errPrefix ? errPrefix + ': ' : '') + e.message, true);
      throw e;
    }
  }

  /* ── Поповеры (фиксированные, не обрезаются карточками) ─ */
  let popEl = null;
  function closePop() {
    if (popEl) { popEl.remove(); popEl = null; }
  }
  function openPop(anchor, html, onPick) {
    closePop();
    const pop = document.createElement('div');
    pop.className = 'pop';
    pop.setAttribute('role', 'menu');
    pop.innerHTML = html;
    document.body.appendChild(pop);
    const r = anchor.getBoundingClientRect();
    const pr = pop.getBoundingClientRect();
    let left = r.right - pr.width;
    if (left < 8) left = Math.min(8, r.left);
    if (left + pr.width > window.innerWidth - 8) left = window.innerWidth - pr.width - 8;
    let top = r.bottom + 6;
    if (top + pr.height > window.innerHeight - 8) top = Math.max(8, r.top - pr.height - 6);
    pop.style.left = Math.max(8, left) + 'px';
    pop.style.top = top + 'px';
    pop.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      onPick(b);
    });
    popEl = pop;
    return pop;
  }

  function openStickerPop(anchor, task) {
    const grid = gridById(task.grid_id);
    const html = `<div class="pop__label">Стикер</div>
      <div class="pop__stickers">${STICKERS.map(s => `<button type="button" data-st="${s}" aria-pressed="${task.sticker === s}" title="${s}">${s}</button>`).join('')}</div>
      <div class="pop__sep"></div>
      <button class="pop__item" type="button" data-st="">${ICON.sticker}<span>Убрать стикер</span></button>
      <div class="pop__sep"></div>
      <button class="pop__item" type="button" data-extra="edit">${ICON.edit}<span>Переименовать</span></button>
      <button class="pop__item" type="button" data-extra="move" style="color:var(--text-3)">${ICON.grid}<span>Перенести в сетку…</span></button>
      <button class="pop__item pop__item--danger" type="button" data-extra="del">${ICON.trash}<span>Удалить задание</span></button>`;
    openPop(anchor, html, async (b) => {
      if (b.dataset.st !== undefined && !b.dataset.extra) {
        const val = b.dataset.st || null;
        closePop();
        await mutate(() => api.patchTask(task.id, { sticker: val }));
        await reload();
        return;
      }
      closePop();
      if (b.dataset.extra === 'edit') startEditTask(task.id);
      if (b.dataset.extra === 'del') {
        const ok = await confirmDialog('Удалить задание?', `«${task.title}» будет удалено из сетки «${grid ? grid.name : ''}». Это действие нельзя отменить.`);
        if (!ok) return;
        await mutate(() => api.delTask(task.id));
        await reload();
        toast('Задание удалено');
      }
      if (b.dataset.extra === 'move') openMovePop(anchor, task);
    });
  }

  function openMovePop(anchor, task) {
    const grids = state.data.grids;
    const html = `<div class="pop__label">Перенести в…</div>` + grids.map(g => {
      const c = catById(g.category_id);
      const disabled = g.id === task.grid_id;
      return `<button class="pop__item" type="button" data-move="${esc(g.id)}" ${disabled ? 'disabled style="opacity:.4;cursor:default"' : ''}>
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="${esc(c ? c.color : '#10a37f')}" stroke-width="2"><rect x="3.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.8"/></svg>
        <span>${esc(g.name)}</span></button>`;
    }).join('');
    openPop(anchor, html, async (b) => {
      const to = b.dataset.move;
      if (!to || to === task.grid_id) return;
      closePop();
      try {
        // В API нет отдельного move — переносим: создаём копию и удаляем старую
        await api.addTask(to, { title: task.title, sticker: task.sticker });
        await api.delTask(task.id);
        await reload();
        toast('Задание перенесено');
      } catch (e) { toast(e.message, true); }
    });
  }

  function openTaskMenu(anchor, task) {
    const html = `<div class="pop__label">Задание</div>
      <button class="pop__item" type="button" data-extra="sticker">${ICON.sticker}<span>Стикер…</span></button>
      <button class="pop__item" type="button" data-extra="edit">${ICON.edit}<span>Переименовать</span></button>
      <button class="pop__item" type="button" data-extra="move">${ICON.grid}<span>Перенести в сетку…</span></button>
      <div class="pop__sep"></div>
      <button class="pop__item pop__item--danger" type="button" data-extra="del">${ICON.trash}<span>Удалить задание</span></button>`;
    openPop(anchor, html, async (b) => {
      const extra = b.dataset.extra;
      closePop();
      if (extra === 'edit') startEditTask(task.id);
      if (extra === 'move') openMovePop(anchor, task);
      if (extra === 'sticker') {
        const pop = openStickerPop(anchor, task);
        pop.dataset.for = task.id;
      }
      if (extra === 'del') {
        const ok = await confirmDialog('Удалить задание?', `«${task.title}» будет удалено. Это действие нельзя отменить.`);
        if (!ok) return;
        await mutate(() => api.delTask(task.id));
        await reload();
        toast('Задание удалено');
      }
    });
  }

  function openGridMenu(anchor, grid) {
    const html = `<div class="pop__label">Сетка</div>
      <button class="pop__item" type="button" data-extra="edit">${ICON.edit}<span>Изменить сетку…</span></button>
      <div class="pop__sep"></div>
      <button class="pop__item pop__item--danger" type="button" data-extra="del">${ICON.trash}<span>Удалить сетку</span></button>`;
    openPop(anchor, html, async (b) => {
      const extra = b.dataset.extra;
      closePop();
      if (extra === 'edit') { openGridModal(grid); return; }
      if (extra === 'del') {
        const n = tasksOf(grid.id).length;
        const ok = await confirmDialog('Удалить сетку?', `«${grid.name}» и ${n} ${plural(n, 'задание', 'задания', 'заданий')} внутри будут удалены безвозвратно.`, 'Удалить сетку');
        if (!ok) return;
        await mutate(() => api.delGrid(grid.id));
        await reload();
        toast('Сетка удалена');
      }
    });
  }

  async function deleteGrid(grid) {
    const n = tasksOf(grid.id).length;
    const ok = await confirmDialog('Удалить сетку?', `«${grid.name}» и ${n} ${plural(n, 'задание', 'задания', 'заданий')} внутри будут удалены безвозвратно.`, 'Удалить сетку');
    if (!ok) return;
    await mutate(() => api.delGrid(grid.id));
    await reload();
    toast('Сетка удалена');
  }

  async function deleteTask(task) {
    const grid = gridById(task.grid_id);
    const ok = await confirmDialog('Удалить задание?', `«${task.title}» будет удалено из сетки «${grid ? grid.name : ''}». Это действие нельзя отменить.`);
    if (!ok) return;
    await mutate(() => api.delTask(task.id));
    await reload();
    toast('Задание удалено');
  }

  function startEditTask(id) {
    state.editingTask = id;
    renderBoard();
  }

  /* ── Диалоги ─────────────────────────────────────────── */
  function askConfirm(title, text, okLabel = 'Удалить') {
    return new Promise((resolve) => {
      const dlg = $('#confirmModal');
      $('#confirmTitle').textContent = title;
      $('#confirmText').textContent = text;
      $('#confirmOk').textContent = okLabel;
      const onClose = () => { dlg.removeEventListener('close', onClose); resolve(dlg.returnValue === 'ok'); };
      dlg.addEventListener('close', onClose);
      dlg.returnValue = 'cancel';
      dlg.showModal();
      $('#confirmOk').focus();
    });
  }
  const confirmDialog = askConfirm;

  const field = (form, name) => form.elements.namedItem(name);

  function openGridModal(grid = null, presetCat = undefined) {
    const dlg = $('#gridModal');
    const form = $('#gridForm');
    state.editGridId = grid ? grid.id : null;
    $('#gridModalTitle').textContent = grid ? 'Изменить сетку' : 'Новая сетка';
    $('#gridSubmit').textContent = grid ? 'Сохранить' : 'Создать';
    const nameInput = field(form, 'name');
    nameInput.value = grid ? grid.name : '';
    const catSel = field(form, 'categoryId');
    const wantCat = grid ? grid.category_id : (presetCat !== undefined ? presetCat : state.filter.type === 'category' ? state.filter.id : '');
    catSel.innerHTML = `<option value="">Без категории</option>` + state.data.categories.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
    catSel.value = wantCat && state.data.categories.some(c => c.id === wantCat) ? wantCat : '';
    const colCount = grid ? grid.columns : 3;
    $$('input[name="columns"]', form).forEach(r => { r.checked = Number(r.value) === colCount; });
    dlg.showModal();
    setTimeout(() => { nameInput.focus(); nameInput.select(); }, 30);
  }

  function openCatModal(cat = null) {
    const dlg = $('#catModal');
    const form = $('#catForm');
    editingCatId = cat ? cat.id : null;
    $('#catModalTitle').textContent = cat ? 'Изменить категорию' : 'Новая категория';
    $('#catSubmit').textContent = cat ? 'Сохранить' : 'Создать';
    const nameInput = field(form, 'name');
    nameInput.value = cat ? cat.name : '';
    const cur = cat ? cat.color : CAT_COLORS[0];
    $('#catSwatches').innerHTML = CAT_COLORS.map(c => `<label><input type="radio" name="color" value="${c}" ${c === cur ? 'checked' : ''}><span style="--c:${c}" title="${c}"></span></label>`).join('');
    const delBtn = $('[data-del-cat]', form);
    if (delBtn) delBtn.hidden = !cat;
    dlg.showModal();
    setTimeout(() => { nameInput.focus(); nameInput.select(); }, 30);
  }

  /* ── События: сайдбар и шапка ────────────────────────── */
  function setSide(open) {
    const app = $('#app');
    app.classList.toggle('side-open', open);
    $('#sideBackdrop').hidden = !open;
  }

  function setTheme(t) {
    state.theme = t === 'light' ? 'light' : 'dark';
    document.documentElement.dataset.theme = state.theme;
    try { localStorage.setItem('svarka.theme', state.theme); } catch {}
    $('#themeLabel').textContent = state.theme === 'dark' ? 'Тёмная' : 'Светлая';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = state.theme === 'dark' ? '#212121' : '#f7f7f5';
    // Пользовательский цвет ряби хранится отдельно и переживает смену темы
    if (state.rippleInk) document.documentElement.style.setProperty('--ripple-ink', state.rippleInk);
    if (state.accent) applyAccent(state.accent);
    applyFont();
    if (window.SVARKARipple) window.SVARKARipple.refreshTheme();
    renderInkPicker();
    renderAccentPicker();
  }

  function navigate(filter) {
    if (filter.type === 'all') location.hash = '#/';
    else location.hash = `#/${filter.type}/${filter.id}`;
    setSide(false);
  }

  /* ── Главный делегат кликов ──────────────────────────── */
  document.addEventListener('click', async (e) => {
    // Закрытие поповера по клику вне
    if (popEl && !e.target.closest('.pop') && !e.target.closest('[data-act="sticker"]')) closePop();

    const t = e.target;

    // Сайдбар
    if (t.closest('#menuBtn')) { setSide(true); return; }
    if (t.closest('#sideClose') || t.closest('#sideBackdrop')) { setSide(false); return; }
    if (t.closest('#themeBtn')) { setTheme(state.theme === 'dark' ? 'light' : 'dark'); return; }
    if (t.closest('#settingsBtn')) { setSide(false); openSettings(); return; }
    if (t.closest('#newGridBtn')) { setSide(false); openGridModal(); return; }
    if (t.closest('#newCatBtn')) { setSide(false); openCatModal(); return; }
    if (t.closest('#exportBtn')) { location.href = '/api/export'; return; }

    const editCatBtn = t.closest('[data-edit-cat]');
    if (editCatBtn) {
      e.preventDefault(); e.stopPropagation();
      const cat = catById(editCatBtn.dataset.editCat);
      if (cat) openCatModal(cat);
      return;
    }

    const catBtn = t.closest('.cat[data-cat]');
    if (catBtn) {
      const id = catBtn.dataset.cat;
      navigate(state.filter.type === 'category' && state.filter.id === id ? { type: 'all' } : { type: 'category', id });
      renderSide(); renderCrumb(); renderHero(); renderBoard();
      return;
    }

    const chip = t.closest('.chip[data-chip]');
    if (chip) {
      const v = chip.dataset.chip;
      navigate(v === 'all' ? { type: 'all' } : { type: 'category', id: v });
      renderSide(); renderCrumb(); renderHero(); renderBoard();
      return;
    }

    const stBtn = t.closest('#composerStickers button');
    if (stBtn) {
      state.composerSticker = stBtn.dataset.st || null;
      renderStickerPicker();
      $('#composerInput').focus();
      return;
    }

    // Доска
    const actBtn = t.closest('[data-act]');
    const card = t.closest('.gridcard');
    const taskEl = t.closest('.task');

    if (actBtn) {
      const act = actBtn.dataset.act;

      if (act === 'first-grid') { openGridModal(); return; }

      if (act === 'edit-grid' && card) {
        const g = gridById(card.dataset.grid);
        if (g) openGridModal(g);
        return;
      }
      if (act === 'del-grid' && card) {
        const g = gridById(card.dataset.grid);
        if (!g) return;
        await deleteGrid(g);
        return;
      }
      if (act === 'add-task' && card) {
        // Раскрываем инлайн-поле внутри карточки; отправка — через форму addtask-form
        const form = $('.addtask-form', card);
        if (!form) return;
        card.classList.add('is-adding');
        const inp = $('input', form);
        inp.value = '';
        inp.focus();
        return;
      }
      if (act === 'add-task-form') return;
      if (act === 'toggle' && taskEl && !popEl) {
        const task = state.data.tasks.find(x => x.id === taskEl.dataset.id);
        if (!task) return;
        // оптимистично
        task.done = task.done ? 0 : 1;
        taskEl.dataset.done = task.done ? '1' : '0';
        const chk = actBtn;
        chk.setAttribute('aria-checked', String(!!task.done));
        chk.setAttribute('aria-label', `${task.done ? 'Снять отметку' : 'Отметить готовым'}: ${task.title}`);
        const gc = taskEl.closest('.gridcard');
        const g = gc && gridById(gc.dataset.grid);
        if (g && gc) {
          const ts = tasksOf(g.id); const done = ts.filter(x => x.done).length;
          gc.querySelector('.gridcard__bar i').style.width = (ts.length ? Math.round(done / ts.length * 100) : 0) + '%';
          const meta = gc.querySelector('.gridcard__meta span:last-child');
          if (meta) meta.textContent = `${done} из ${ts.length} готово`;
        }
        renderProgress(); renderSide();
        if (window.SVARKARipple && task.done) {
          const r = taskEl.getBoundingClientRect();
          window.SVARKARipple.splashAt(r.left + r.width / 2, r.top + r.height / 2, 2.6);
        }
        try {
          await api.patchTask(task.id, { done: task.done });
        } catch (err) { toast(err.message, true); await reload(); }
        return;
      }
      if (act === 'sticker' && taskEl) {
        const task = state.data.tasks.find(x => x.id === taskEl.dataset.id);
        if (!task) return;
        if (popEl && popEl.dataset.for === task.id) { closePop(); return; }
        closePop();
        const pop = openStickerPop(actBtn, task);
        pop.dataset.for = task.id;
        return;
      }
      if (act === 'edit-input') return;
    }
  });

  // Правый клик: по заданию — меню задания, по сетке — меню сетки
  document.addEventListener('contextmenu', (e) => {
    const taskEl = e.target.closest('.task');
    if (taskEl) {
      const task = state.data.tasks.find(x => x.id === taskEl.dataset.id);
      if (!task) return;
      e.preventDefault();
      closePop();
      openTaskMenu(taskEl, task);
      return;
    }
    const card = e.target.closest('.gridcard');
    if (card && !e.target.closest('.pop')) {
      const grid = gridById(card.dataset.grid);
      if (!grid) return;
      e.preventDefault();
      closePop();
      // Меню позиционируем у курсора
      const ghost = document.createElement('span');
      ghost.style.cssText = `position:fixed;left:${e.clientX}px;top:${e.clientY}px;width:0;height:0;pointer-events:none`;
      document.body.appendChild(ghost);
      openGridMenu(ghost, grid);
      ghost.remove();
      if (popEl) {
        const pr = popEl.getBoundingClientRect();
        let left = e.clientX + 4, top = e.clientY + 4;
        if (left + pr.width > window.innerWidth - 8) left = Math.max(8, e.clientX - pr.width - 4);
        if (top + pr.height > window.innerHeight - 8) top = Math.max(8, e.clientY - pr.height - 4);
        popEl.style.left = left + 'px';
        popEl.style.top = top + 'px';
      }
    }
  });

  // Правый клик по категории в сайдбаре — редактировать
  document.addEventListener('contextmenu', (e) => {
    const row = e.target.closest('.catrow');
    if (!row) return;
    const btn = row.querySelector('[data-edit-cat]');
    if (!btn) return;
    e.preventDefault();
    const cat = catById(btn.dataset.editCat);
    if (cat) openCatModal(cat);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (popEl) { closePop(); return; }
      if (state.editingTask) { state.editingTask = null; renderBoard(); return; }
      setSide(false);
    }
  });

  // Переименование задания по двойному клику
  document.addEventListener('dblclick', (e) => {
    const title = e.target.closest('.task__title');
    if (!title) return;
    const taskEl = title.closest('.task');
    if (!taskEl) return;
    e.preventDefault();
    startEditTask(taskEl.dataset.id);
  });

  // Инлайн-переименование задания: Enter — сохранить, Esc — отмена, blur — сохранить
  document.addEventListener('keydown', async (e) => {
    const inp = e.target.closest('.task__edit');
    if (!inp) return;
    const id = inp.closest('.task').dataset.id;
    if (e.key === 'Enter') {
      e.preventDefault();
      const title = inp.value.trim();
      state.editingTask = null;
      if (title) { await mutate(() => api.patchTask(id, { title })); }
      await reload();
    } else if (e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation();
      state.editingTask = null;
      renderBoard();
    }
  });
  document.addEventListener('focusout', async (e) => {
    const inp = e.target.closest && e.target.closest('.task__edit');
    if (!inp || state.editingTask !== inp.closest('.task').dataset.id) return;
    const id = inp.closest('.task').dataset.id;
    const title = inp.value.trim();
    state.editingTask = null;
    if (title) { await mutate(() => api.patchTask(id, { title })); }
    await reload();
  });

  // Инлайн-добавление задания внутри карточки: отправка формы
  document.addEventListener('submit', async (e) => {
    const form = e.target.closest('.addtask-form');
    if (!form) return;
    e.preventDefault();
    const card = form.closest('.gridcard');
    const gid = card && card.dataset.grid;
    const inp = $('input', form);
    const title = inp.value.trim();
    if (!gid || !title) { inp.focus(); return; }
    try {
      await api.addTask(gid, { title, sticker: state.composerSticker });
      state.editingTask = null;
      await reload();
      const newCard = $(`.gridcard[data-grid="${gid}"]`);
      if (newCard) {
        newCard.classList.add('is-adding');
        const ni = $('.addtask-form input', newCard);
        if (ni) ni.focus();
      }
    } catch (err) { toast(err.message, true); }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const form = e.target.closest && e.target.closest('.addtask-form');
    if (!form) return;
    e.stopPropagation();
    const card = form.closest('.gridcard');
    if (card) card.classList.remove('is-adding');
    form.querySelector('input').value = '';
  });
  document.addEventListener('focusout', (e) => {
    const form = e.target.closest && e.target.closest('.addtask-form');
    if (!form) return;
    const card = form.closest('.gridcard');
    if (!card) return;
    setTimeout(() => {
      if (!card.classList.contains('is-adding')) return;
      if (card.contains(document.activeElement)) return;
      if (form.querySelector('input').value.trim()) return;
      card.classList.remove('is-adding');
    }, 0);
  });

  /* ── Формы модалок ───────────────────────────────────── */
  $('#gridForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const name = field(form, 'name').value.trim();
    if (!name) return;
    const payload = {
      name,
      categoryId: field(form, 'categoryId').value || null,
      columns: Number(new FormData(form).get('columns')) || 3,
    };
    try {
      if (state.editGridId) {
        await api.patchGrid(state.editGridId, payload);
        toast('Сетка сохранена');
      } else {
        const g = await api.addGrid(payload);
        toast('Сетка создана');
        if (state.filter.type === 'category' && state.filter.id !== g.category_id) navigate({ type: 'all' });
        else if (state.filter.type === 'grid') navigate({ type: 'all' });
      }
      $('#gridModal').close();
      await reload();
    } catch (err) { toast(err.message, true); }
  });

  let editingCatId = null;
  $('#catForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const name = field(form, 'name').value.trim();
    if (!name) return;
    const fd = new FormData(form);
    const payload = { name, color: fd.get('color') || CAT_COLORS[0] };
    try {
      if (editingCatId) { await api.patchCategory(editingCatId, payload); toast('Категория сохранена'); }
      else { await api.addCategory(payload); toast('Категория создана'); }
      $('#catModal').close();
      await reload();
    } catch (err) { toast(err.message, true); }
  });

  // Кнопка «Удалить категорию» в модалке категории (видна только при редактировании)
  $('#catForm').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-del-cat]');
    if (!btn) return;
    const cat = catById(editingCatId);
    if (!cat) return;
    const n = state.data.grids.filter(g => g.category_id === cat.id).length;
    const ok = await confirmDialog('Удалить категорию?', `Категория «${cat.name}» будет удалена. ${n ? `Сетки (${n} шт.) останутся, но без категории.` : ''}`, 'Удалить категорию');
    if (!ok) return;
    $('#catModal').close();
    await mutate(() => api.delCategory(cat.id));
    if (state.filter.type === 'category' && state.filter.id === cat.id) navigate({ type: 'all' });
    await reload();
    toast('Категория удалена');
  });

  // Закрытие по data-close и по клику на backdrop
  $$('dialog').forEach(dlg => {
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close('cancel'); });
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-close]');
    if (b) { const dlg = b.closest('dialog'); if (dlg) dlg.close('cancel'); }
  });

  // Кнопка удаления категории — в самой разметке модалки, показываем при редактировании
  const delCatBtn = $('#catForm [data-del-cat]');
  delCatBtn.hidden = true;
  $('#catModal').addEventListener('close', () => { editingCatId = null; });

  /* ── Настройки: акцент, шрифт, ASCII-фон ─────────────── */
  $('#settingsModal').addEventListener('click', (e) => {
    const sw = e.target.closest('[data-ink]');
    if (sw) {
      applyRipple(sw.dataset.ink, state.rippleStrength);
      saveRipple();
      return;
    }
    if (e.target.closest('[data-ink-reset]')) {
      applyRipple(null, state.rippleStrength);
      saveRipple();
      toast('Цвет ряби — как в теме');
      return;
    }
    const acc = e.target.closest('[data-accent]');
    if (acc) {
      applyAccent(acc.dataset.accent);
      saveAccent();
      renderAccentPicker();
      return;
    }
    if (e.target.closest('[data-accent-reset]')) {
      applyAccent(null);
      saveAccent();
      renderAccentPicker();
      toast('Акцент — как в теме');
      return;
    }
    const fp = e.target.closest('[data-font-preset]');
    if (fp) {
      state.font = { type: 'preset', id: fp.dataset.fontPreset };
      saveFont(); applyFont(); renderFontPicker();
      return;
    }
    const fc = e.target.closest('[data-font-custom]');
    if (fc) {
      state.font = { type: 'custom', id: fc.dataset.fontCustom };
      saveFont(); applyFont(); renderFontPicker();
      return;
    }
    const fd = e.target.closest('[data-font-del]');
    if (fd) {
      removeCustomFont(fd.dataset.fontDel);
      return;
    }
    if (e.target.closest('#fontUploadBtn')) { $('#fontFile').click(); return; }
  });
  $('#accentCustom').addEventListener('input', (e) => {
    const hex = String(e.target.value || '').toLowerCase();
    if (!HEX_RE.test(hex)) return;
    applyAccent(hex);
    saveAccent();
    renderAccentPicker();
  });
  $('#fontFile').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try { await addCustomFontFile(file); } catch (err) { toast(err.message || 'Не удалось загрузить шрифт', true); }
  });
  $('#inkCustom').addEventListener('input', (e) => {
    const rgb = hexToRgb(e.target.value);
    if (!rgb) return;
    applyRipple(rgb, state.rippleStrength);
    saveRipple();
  });
  $('#inkStrength').addEventListener('input', (e) => {
    applyRipple(state.rippleInk, Number(e.target.value) / 100);
    saveRipple();
  });

  /* ── Композер ────────────────────────────────────────── */
  const composerInput = $('#composerInput');
  function autoGrow() {
    composerInput.style.height = 'auto';
    composerInput.style.height = Math.min(180, composerInput.scrollHeight) + 'px';
  }
  composerInput.addEventListener('input', autoGrow);
  composerInput.addEventListener('keydown', async (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      $('#composer').requestSubmit();
    }
  });
  $('#composer').addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = composerInput.value.trim();
    const gid = $('#composerGrid').value;
    if (!title) { composerInput.focus(); return; }
    if (!gid) { toast('Сначала создайте сетку', true); openGridModal(); return; }
    const st = state.composerSticker;
    try {
      await api.addTask(gid, { title, sticker: st });
      composerInput.value = '';
      autoGrow();
      await reload();
      // При активном фильтре другой категории/сетки переключаемся на целевую сетку
      const g = gridById(gid);
      if (state.filter.type === 'category' && state.filter.id !== g.category_id) navigate({ type: 'grid', id: gid });
      else if (state.filter.type === 'grid' && state.filter.id !== gid) navigate({ type: 'grid', id: gid });
      renderBoard();
      composerInput.focus();
      const card = $(`.gridcard[data-grid="${gid}"]`);
      if (card) card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (err) { toast(err.message, true); }
  });

  /* ── Импорт / экспорт / демо ─────────────────────────── */
  $('#importBtn').addEventListener('click', () => $('#importFile').click());
  $('#importFile').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    let parsed;
    try { parsed = JSON.parse(await file.text()); } catch { toast('Это не JSON-файл резервной копии', true); return; }
    const n = (parsed.tasks || []).length, g = (parsed.grids || []).length;
    const ok = await confirmDialog('Заменить все данные?', `Импорт из «${file.name}»: ${g} ${plural(g, 'сетка', 'сетки', 'сеток')}, ${n} ${plural(n, 'задание', 'задания', 'заданий')}. Текущие данные будут заменены.`, 'Импортировать');
    if (!ok) return;
    try {
      state.data = await api.importData(parsed);
      navigate({ type: 'all' });
      await reload();
      toast('Данные импортированы');
    } catch (err) { toast(err.message, true); }
  });

  // Сброс к демо — по Shift+клику на версию в футере (не мозолит глаза, но доступно)
  document.addEventListener('click', async (e) => {
    const ver = e.target.closest('.brand__ver');
    if (!ver || !e.shiftKey) return;
    const ok = await confirmDialog('Сбросить к демо?', 'Все ваши категории, сетки и задания будут заменены демо-набором. Это действие нельзя отменить.', 'Сбросить');
    if (!ok) return;
    state.data = await api.resetDemo();
    navigate({ type: 'all' });
    await reload();
    toast('Загружен демо-набор');
  });

  /* ── Горячие клавиши ─────────────────────────────────── */
  document.addEventListener('keydown', (e) => {
    const typing = e.target.closest('input, textarea, select, [contenteditable="true"]');
    if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
    if (document.querySelector('dialog[open]')) return;
    const k = e.key.toLowerCase();
    if (k === 'n') { e.preventDefault(); openGridModal(); }
    else if (k === 'c' && !e.shiftKey) { e.preventDefault(); openCatModal(); }
    else if (k === 't') { e.preventDefault(); setTheme(state.theme === 'dark' ? 'light' : 'dark'); }
    else if (k === 's') { e.preventDefault(); openSettings(); }
    else if (k === '/') { e.preventDefault(); composerInput.focus(); }
  });

  /* ── Старт ───────────────────────────────────────────── */
  window.addEventListener('hashchange', () => {
    parseHash();
    renderAll();
  });

  async function init() {
    try { state.theme = localStorage.getItem('svarka.theme') || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'); } catch { state.theme = 'dark'; }
    setTheme(state.theme);
    // Сохранённый цвет и яркость ASCII-ряби
    try {
      const savedInk = localStorage.getItem('svarka.rippleInk');
      const savedStrength = Number(localStorage.getItem('svarka.rippleStrength'));
      if (savedInk && INK_RE.test(savedInk)) state.rippleInk = savedInk;
      if (savedStrength) state.rippleStrength = Math.max(0.4, Math.min(1.5, savedStrength));
    } catch {}
    applyRipple(state.rippleInk, state.rippleStrength);
    // Сохранённый акцент
    try {
      const savedAccent = localStorage.getItem('svarka.accent');
      if (savedAccent && HEX_RE.test(savedAccent)) { state.accent = savedAccent.toLowerCase(); applyAccent(state.accent); }
    } catch {}
    // Сохранённый шрифт и загруженные шрифты (IndexedDB / localStorage)
    try {
      const savedFont = JSON.parse(localStorage.getItem('svarka.font') || 'null');
      if (savedFont && (savedFont.type === 'preset' || savedFont.type === 'custom') && savedFont.id) state.font = savedFont;
    } catch {}
    await loadCustomFonts();
    if (state.font.type === 'custom' && !state.customFonts.some(f => f.id === state.font.id)) state.font = { type: 'preset', id: 'inter' };
    applyFont();
    // Сначала тянем данные, потом разбираем hash — иначе фильтр не найдёт категорию/сетку
    try { state.data = await api.state(); } catch (err) {
      document.body.insertAdjacentHTML('beforeend', `<div class="noscript">Не удалось связаться с сервером SVARKA.<br>Запустите <code>node server.js</code> и обновите страницу.<br><small>${esc(err.message)}</small></div>`);
      return;
    }
    parseHash();
    renderAll();
  }
  init();
})();
