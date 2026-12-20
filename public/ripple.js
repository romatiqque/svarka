/**
 * SVARKA — ASCII Water Ripple.
 * Волновая симуляция на сетке символов: курсор гонит рябь,
 * редкие капли падают сами. Чистый canvas 2D, без библиотек.
 */
(function () {
  'use strict';

  const canvas = document.getElementById('ripple');
  if (!canvas) return;
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return;

  const CHARS = ' .,:;+*#%@';          // рампа плотности (пробел = пусто)
  const LEVELS = CHARS.length - 1;
  const CW = 12;                        // ширина ячейки, px
  const CH = 16;                        // высота ячейки, px
  const FONT_SIZE = 12.5;
  const C2 = 0.26;                      // скорость волны
  const DAMP = 0.984;                   // затухание
  const EPS = 0.018;                    // порог отрисовки

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Авто-режим (отдельная страница-фон /ripple.html): «призрачный курсор» сам водит рябь.
  const auto = canvas.dataset.auto === '1';
  const autoPrev = { x: 0, y: 0, ready: false };

  let W = 0, H = 0, dpr = 1;
  let cols = 0, rows = 0;
  let cur, prev;
  let raf = 0, lastT = 0, running = false;
  let ink = '130, 255, 214';
  let strength = 1;                      // множитель яркости (из настроек)

  let pointer = { x: -9999, y: -9999, px: -9999, py: -9999, active: false, lastMove: 0 };
  let nextDrop = 0;
  let seedTimer = 0;

  function readInk() {
    const v = getComputedStyle(document.documentElement).getPropertyValue('--ripple-ink').trim();
    if (v) ink = v;
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    cols = Math.ceil(W / CW) + 2;
    rows = Math.ceil(H / CH) + 2;
    cur = new Float32Array(cols * rows);
    prev = new Float32Array(cols * rows);
    ctx.font = `${FONT_SIZE}px "JetBrains Mono", "Cascadia Mono", Consolas, "Courier New", monospace`;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';

    seedTimer = 0;
    nextDrop = performance.now() + 250;
  }

  /** Капля: гауссов импульс в сетке координат (gx, gy) в ячейках. */
  function splash(gx, gy, strength, radius) {
    const r = Math.ceil(radius);
    const cx = Math.round(gx), cy = Math.round(gy);
    for (let dy = -r; dy <= r; dy++) {
      const y = cy + dy;
      if (y <= 0 || y >= rows - 1) continue;
      for (let dx = -r; dx <= r; dx++) {
        const x = cx + dx;
        if (x <= 0 || x >= cols - 1) continue;
        const d2 = (dx * dx + dy * dy) / (radius * radius);
        if (d2 >= 1) continue;
        const f = 0.5 * (1 + Math.cos(Math.PI * Math.sqrt(d2))); // гладкий колокол
        cur[y * cols + x] += strength * f;
      }
    }
  }

  function step() {
    const c = cols, r = rows;
    for (let y = 1; y < r - 1; y++) {
      const row = y * c;
      for (let x = 1; x < c - 1; x++) {
        const i = row + x;
        const v = cur[i];
        const lap = cur[i - 1] + cur[i + 1] + cur[i - c] + cur[i + c] - 4 * v;
        prev[i] = (v + (v - prev[i]) + C2 * lap) * DAMP;
      }
    }
    // края гасим
    for (let x = 0; x < c; x++) { prev[x] = 0; prev[(r - 1) * c + x] = 0; }
    for (let y = 0; y < r; y++) { prev[y * c] = 0; prev[y * c + c - 1] = 0; }
    const t = cur; cur = prev; prev = t;
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    const c = cols;
    const fs = FONT_SIZE;
    let lastLevel = -1, lastAlpha = -1;
    for (let y = 1; y < rows - 1; y++) {
      const row = y * c;
      const py = (y - 1) * CH;
      for (let x = 1; x < c - 1; x++) {
        const v = cur[row + x];
        const m = v < 0 ? -v : v;
        if (m < EPS) continue;
        let lvl = Math.min(LEVELS, Math.max(1, Math.round(m * 7.5)));
        let alpha = Math.min(0.9, (0.10 + m * 0.62) * strength);
        if (lvl !== lastLevel || Math.abs(alpha - lastAlpha) > 0.02) {
          lastLevel = lvl;
          lastAlpha = alpha;
          ctx.fillStyle = `rgba(${ink}, ${alpha.toFixed(2)})`;
        }
        ctx.fillText(CHARS[lvl], (x - 1) * CW, py);
      }
    }
  }

  function frame(t) {
    if (!running) return;
    const dt = Math.min(50, t - (lastT || t));
    lastT = t;

    // Авто-режим: плавная траектория по всей ширине экрана
    if (auto) {
      const tt = t * 0.001;
      const ax = (0.5 + 0.36 * Math.sin(tt * 0.62) + 0.07 * Math.sin(tt * 1.7)) * W;
      const ay = (0.5 + 0.34 * Math.cos(tt * 0.47) + 0.07 * Math.sin(tt * 1.3 + 1)) * H;
      if (!autoPrev.ready) { autoPrev.x = ax; autoPrev.y = ay; autoPrev.ready = true; }
      const adx = ax - autoPrev.x, ady = ay - autoPrev.y;
      const adist = Math.hypot(adx, ady);
      if (adist > 1.2) {
        splash(ax / CW, ay / CH, Math.min(1.1, 0.24 + adist / 44), 1.9 + Math.min(1.8, adist / 30));
        autoPrev.x = ax;
        autoPrev.y = ay;
      }
    }

    // Курсор: рябь от движения
    if (pointer.active) {
      const dx = pointer.x - pointer.px;
      const dy = pointer.y - pointer.py;
      const dist = Math.hypot(dx, dy);
      if (dist > 1.5) {
        const gx = pointer.x / CW, gy = pointer.y / CH;
        const strength = Math.min(1.5, 0.22 + dist / 42);
        splash(gx, gy, strength, 2.2 + Math.min(2.4, dist / 34));
        pointer.px = pointer.x;
        pointer.py = pointer.y;
        pointer.lastMove = t;
      }
    }

    // Капли: в начале — россыпь, потом редко; в покое — чаще
    if (t > nextDrop) {
      if (seedTimer < 7) {
        seedTimer++;
        splash((0.15 + Math.random() * 0.7) * cols, (0.15 + Math.random() * 0.7) * rows, 1.5 + Math.random() * 0.8, 2.4 + Math.random() * 1.6);
        nextDrop = t + 160;
      } else {
        const idle = t - pointer.lastMove > 2200;
        splash(1 + Math.random() * (cols - 2), 1 + Math.random() * (rows - 2), 0.9 + Math.random() * 0.7, 2.0 + Math.random() * 1.5);
        nextDrop = t + (idle ? 900 + Math.random() * 900 : 1900 + Math.random() * 1600);
      }
    }

    step();
    draw();
    raf = requestAnimationFrame(frame);
  }

  function start() {
    if (running || reduced) return;
    running = true;
    lastT = 0;
    raf = requestAnimationFrame(frame);
  }
  function stop() {
    running = false;
    cancelAnimationFrame(raf);
  }

  /* ── Ввод ─────────────────────────────────────────────── */
  function setPointer(e) {
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    if (!pointer.active) { pointer.px = pointer.x; pointer.py = pointer.y; pointer.active = true; }
  }
  window.addEventListener('pointermove', setPointer, { passive: true });
  window.addEventListener('pointerdown', (e) => {
    setPointer(e);
    splash(e.clientX / CW, e.clientY / CH, 3.4, 5.2);
    pointer.px = e.clientX; pointer.py = e.clientY;
  }, { passive: true });
  window.addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse') pointer.active = false; }, { passive: true });
  document.addEventListener('pointerleave', () => { pointer.active = false; }, { passive: true });
  window.addEventListener('blur', () => { pointer.active = false; });

  /* ── Жизненный цикл ───────────────────────────────────── */
  let resizeRaf = 0;
  window.addEventListener('resize', () => {
    cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(() => { resize(); if (reduced) staticFrame(); });
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
    else start();
  });

  function staticFrame() {
    // Для prefers-reduced-motion: одна спокойная картинка без анимации
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = `rgba(${ink}, ${(0.16 * strength).toFixed(2)})`;
    for (let y = 2; y < rows - 1; y += 2) {
      for (let x = 1; x < cols - 1; x++) {
        const w = Math.sin(x * 0.21 + y * 0.13) + Math.sin(x * 0.07 - y * 0.29);
        if (w > 1.25) ctx.fillText(w > 1.6 ? '~' : '-', (x - 1) * CW, (y - 1) * CH);
      }
    }
  }

  readInk();
  if (auto) {
    // /ripple.html?ink=130,255,214&strength=1.2 — быстрая настройка под запись
    try {
      const q = new URLSearchParams(location.search);
      const qInk = q.get('ink');
      if (qInk && /^\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*$/.test(qInk)) ink = qInk.replace(/\s+/g, '');
      const qs = Number(q.get('strength'));
      if (qs) strength = Math.max(0.3, Math.min(2, qs));
    } catch {}
  }
  resize();
  if (reduced) staticFrame(); else start();

  window.SVARKARipple = {
    refreshTheme() { readInk(); if (reduced) staticFrame(); },
    setStrength(v) { strength = Math.max(0.3, Math.min(2, Number(v) || 1)); if (reduced) staticFrame(); },
    getInk() { return ink; },
    splashAt(x, y, s = 2.4) { splash(x / CW, y / CH, s, 4); },
  };
})();
