// AI: Neural Arcade — shared UI toolkit for every page.
// Import with: import { ... } from '../../assets/js/arcade.js';
import { TUTORIALS, PARTS, byN, IO } from './series.js';

/* ---------- Paths ---------- */
// Root of the site, worked out from this module's URL so pages work under /ai-neural-arcade/ on Pages and locally.
export const ROOT = new URL('../../', import.meta.url).href;
export const url = p => new URL(p, ROOT).href;
export const tutorialUrl = t => url(`tutorials/${t.slug}/`);

/* ---------- DOM helpers ---------- */
export function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (k === 'html') e.innerHTML = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(k));
  return e;
}
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/* ---------- Progress (localStorage) ---------- */
const KEY = 'neural-arcade-progress-v1';
export function loadProgress() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } }
function saveProgress(p) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch {} }
// progress[n] = { missions: [indices done], complete: bool, visited: bool }
export function markVisited(n) { const p = loadProgress(); p[n] = { ...(p[n] || {}), visited: true }; saveProgress(p); }
export function markMission(n, i) {
  const p = loadProgress(); const t = p[n] || { missions: [] };
  t.missions = [...new Set([...(t.missions || []), i])];
  const tut = byN(n); if (tut && t.missions.length >= tut.concepts.length) t.complete = true;
  p[n] = t; saveProgress(p); return t;
}
export function resetProgress() { saveProgress({}); }

/* ---------- Top bar ---------- */
export function topbar({ crumb = '' } = {}) {
  const bar = el('header', { class: 'topbar' },
    el('a', { class: 'brand', href: url('') }, el('span', { class: 'brand-dot', 'aria-hidden': 'true' }), el('span', { class: 'brand-name' }, 'Neural Arcade')),
    crumb ? el('span', { class: 'crumb' }, crumb) : null,
    el('span', { class: 'spacer' }),
    el('nav', {}, el('a', { class: 'btn small ghost', href: url('hub.html') }, 'All levels')));
  document.body.prepend(bar);
  return bar;
}

/* ---------- Toast ---------- */
let toastEl, toastT;
export function toast(msg, ms = 2400) {
  if (!toastEl) { toastEl = el('div', { class: 'toast', role: 'status', 'aria-live': 'polite' }); document.body.append(toastEl); }
  toastEl.textContent = msg; toastEl.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('show'), ms);
}

/* ---------- Controls ---------- */
export function button(label, onclick, cls = '') { return el('button', { class: `btn ${cls}`, type: 'button', onclick }, label); }

// slider({label, min, max, step, value, format, oninput}) -> element with .value getter/setter
export function slider({ label, min = 0, max = 1, step = 0.01, value = 0.5, format = v => v, oninput = () => {}, id } = {}) {
  id = id || 's' + Math.random().toString(36).slice(2, 8);
  const input = el('input', { type: 'range', id, min, max, step, value });
  const out = el('output', { for: id });
  const wrap = el('div', { class: 'slider' }, el('label', { for: id }, label), out, input);
  const paint = () => {
    const v = +input.value; out.textContent = format(v);
    input.style.setProperty('--fill', `${((v - min) / (max - min)) * 100}%`);
  };
  input.addEventListener('input', () => { paint(); oninput(+input.value); });
  paint();
  Object.defineProperty(wrap, 'value', { get: () => +input.value, set: v => { input.value = v; paint(); } });
  wrap.input = input;
  return wrap;
}

export function toggle(label, onchange = () => {}, checked = false) {
  const input = el('input', { type: 'checkbox' }); input.checked = checked;
  input.addEventListener('change', () => onchange(input.checked));
  const wrap = el('label', { class: 'toggle' }, input, el('span', { class: 'track', 'aria-hidden': 'true' }), el('span', {}, label));
  Object.defineProperty(wrap, 'checked', { get: () => input.checked, set: v => { input.checked = v; } });
  wrap.input = input;
  return wrap;
}

// segmented control: seg(['A','B'], i => ..., 0)
export function seg(options, onchange = () => {}, initial = 0) {
  const wrap = el('div', { class: 'seg', role: 'group' });
  const btns = options.map((o, i) => el('button', { type: 'button', 'aria-pressed': String(i === initial), onclick: () => set(i, true) }, o));
  function set(i, fire) { btns.forEach((b, j) => b.setAttribute('aria-pressed', String(i === j))); wrap.index = i; if (fire) onchange(i); }
  wrap.append(...btns); wrap.index = initial; wrap.set = set;
  return wrap;
}

export function stat(k, v = '–') {
  const vEl = el('div', { class: 'v' }, v);
  const s = el('div', { class: 'stat' }, el('div', { class: 'k' }, k), vEl);
  s.set = x => { vEl.textContent = x; }; return s;
}

/* ---------- Canvas ---------- */
// Creates a crisp HiDPI canvas with a fixed logical size that scales to its container width.
export function makeCanvas(w, h, attrs = {}) {
  const c = el('canvas', attrs);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
  c.style.aspectRatio = `${w} / ${h}`;
  const ctx = c.getContext('2d'); ctx.scale(dpr, dpr);
  c.logicalWidth = w; c.logicalHeight = h; c.ctx = ctx;
  return c;
}
// Convert a pointer event into logical canvas coordinates.
export function pointerPos(canvas, e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) * (canvas.logicalWidth || canvas.width) / r.width, y: (e.clientY - r.top) * (canvas.logicalHeight || canvas.height) / r.height };
}

/* ---------- Line chart ---------- */
// const ch = new LineChart(container, {series:[{name,color}], yMin, yMax, height})
// ch.push([v1, v2]); ch.reset();
export class LineChart {
  constructor(parent, { series = [{ name: 'loss', color: '#FFB84D' }], yMin = null, yMax = null, height = 160, maxPoints = 400, xLabel = '', yLabel = '' } = {}) {
    this.series = series; this.yMin = yMin; this.yMax = yMax; this.maxPoints = maxPoints; this.xLabel = xLabel; this.yLabel = yLabel;
    this.data = series.map(() => []);
    this.canvas = el('canvas', { class: 'chart', style: { height: height + 'px' } });
    this.legend = el('div', { class: 'note', style: { display: 'flex', gap: '14px', flexWrap: 'wrap', marginTop: '6px' } },
      series.map(s => el('span', {}, el('span', { style: { display: 'inline-block', width: '10px', height: '10px', borderRadius: '50%', background: s.color, marginRight: '6px' } }), s.name)));
    this.root = el('div', {}, this.canvas, series.length > 1 || series[0].name ? this.legend : null);
    parent?.append(this.root);
    this._ro = new ResizeObserver(() => this.draw()); this._ro.observe(this.canvas);
  }
  push(vals) { vals = [].concat(vals); vals.forEach((v, i) => { const d = this.data[i]; d.push(v); if (d.length > this.maxPoints) d.splice(0, d.length - this.maxPoints); }); this.draw(); }
  set(i, arr) { this.data[i] = arr.slice(); this.draw(); }
  reset() { this.data = this.series.map(() => []); this.draw(); }
  draw() {
    const c = this.canvas, dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = c.clientWidth, H = c.clientHeight; if (!W) return;
    if (c.width !== Math.round(W * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const all = this.data.flat().filter(Number.isFinite);
    let lo = this.yMin ?? Math.min(0, ...all), hi = this.yMax ?? Math.max(1e-6, ...all);
    if (hi - lo < 1e-4) hi = lo + 1;   // flat or all-zero data: keep a readable axis (not five "0.00" ticks)
    const pad = { l: 38, r: 10, t: 10, b: 20 };
    g.strokeStyle = 'rgba(255,255,255,.07)'; g.fillStyle = '#8D90B8'; g.font = '11px "JetBrains Mono", monospace'; g.lineWidth = 1;
    for (let k = 0; k <= 4; k++) {
      const y = pad.t + (H - pad.t - pad.b) * k / 4; g.beginPath(); g.moveTo(pad.l, y); g.lineTo(W - pad.r, y); g.stroke();
      const v = hi - (hi - lo) * k / 4; g.fillText(hi - lo >= 8 ? v.toFixed(0) : hi - lo >= 1 ? v.toFixed(1) : v.toFixed(2), 2, y + 4);
    }
    if (this.xLabel) g.fillText(this.xLabel, W - pad.r - g.measureText(this.xLabel).width, H - 4);
    const n = Math.max(2, ...this.data.map(d => d.length));
    this.data.forEach((d, i) => {
      if (!d.length) return;
      g.strokeStyle = this.series[i].color; g.lineWidth = 2.5; g.lineJoin = 'round'; g.beginPath();
      d.forEach((v, j) => { const x = pad.l + (W - pad.l - pad.r) * j / (n - 1); const y = pad.t + (H - pad.t - pad.b) * (1 - (v - lo) / (hi - lo)); j ? g.lineTo(x, y) : g.moveTo(x, y); });
      g.stroke();
    });
  }
}

/* ---------- Game / training loop ---------- */
// const loop = new Loop(dt => {...}); loop.start(); loop.stop(); loop.running
export class Loop {
  constructor(fn) { this.fn = fn; this.running = false; this._t = 0; }
  start() { if (this.running) return; this.running = true; this._t = performance.now(); const tick = t => { if (!this.running) return; const dt = Math.min(0.05, (t - this._t) / 1000); this._t = t; this.fn(dt); this._raf = requestAnimationFrame(tick); }; this._raf = requestAnimationFrame(tick); }
  stop() { this.running = false; cancelAnimationFrame(this._raf); }
  toggle() { this.running ? this.stop() : this.start(); return this.running; }
}

/* ---------- Tutorial page scaffold ---------- */
// Builds the standard tutorial page and returns handles:
// const T = tutorialPage(n, { missions: [{concept, html, try}] });
// T.main, T.side are containers; T.complete(i) marks mission i done; T.focus(i) highlights it.
export function tutorialPage(n, { missions = [], intro = '' } = {}) {
  const t = byN(n), part = PARTS[t.part - 1];
  document.title = `${t.n}. ${t.title} · AI: Neural Arcade`;
  document.documentElement.style.setProperty('--accent', part.color);
  topbar({ crumb: `Part ${part.n} · ${part.name}` });
  markVisited(n);
  const prog = loadProgress()[n] || { missions: [] };

  const missionEls = missions.map((m, i) => el('article', { class: 'mission' + ((prog.missions || []).includes(i) ? ' done' : '') },
    el('span', { class: 'concept-tag' }, m.concept),
    el('h3', {}, m.title || m.concept),
    el('div', { html: m.html || '' }),
    m.try ? el('p', { class: 'try' }, m.try) : null));
  const prev = byN(n - 1), next = byN(n + 1);

  const main = el('div', { class: 'lab-main' });
  const meterFill = el('span'), meterText = el('span', { class: 'mono' });
  const side = el('aside', { class: 'lab-side' },
    el('div', { class: 'mission-head' }, el('h2', {}, 'Missions'), meterText),
    el('div', { class: 'bar', role: 'progressbar', 'aria-label': 'Missions complete' }, meterFill),
    el('div', { class: 'missions' }, missionEls));
  const paintMeter = () => { const d = missionEls.filter(m => m.classList.contains('done')).length; meterText.textContent = `${d}/${missionEls.length}`; meterFill.style.width = `${100 * d / Math.max(1, missionEls.length)}%`; };
  const wrap = el('main', { class: 'tut-wrap' },
    el('section', { class: 'tut-hero' },
      el('div', { class: 'eyebrow' }, `Level ${t.n} · Part ${part.n}: ${part.scope}`),
      el('h1', {}, `${t.icon} ${t.title}`),
      el('p', { class: 'lead' }, intro || t.tagline),
      ioChip(t)),
    el('section', { class: 'lab' }, main, side),
    el('footer', { class: 'tut-footer' },
      prev ? el('a', { class: 'btn ghost', href: tutorialUrl(prev) }, `← ${prev.n}. ${prev.title}`) : el('span'),
      el('a', { class: 'btn ghost small', href: url('hub.html') }, 'All levels'),
      next ? el('a', { class: 'btn', href: tutorialUrl(next) }, `${next.n}. ${next.title} →`) : el('a', { class: 'btn', href: url('hub.html') }, 'Back to the arcade →')));
  document.body.append(wrap);

  // Phone/tablet: a docked bar keeps the current mission in view while the learner plays.
  const dockTxt = el('span', { class: 'dock-txt' }), dockNum = el('span', { class: 'dock-num' });
  const dock = el('button', { class: 'mission-dock', type: 'button', 'aria-label': 'Show current mission', onclick: () => missionEls[current]?.scrollIntoView({ behavior: 'smooth', block: 'center' }) }, dockNum, dockTxt);
  document.body.append(dock);
  let current = -1;
  const firstOpen = () => missionEls.findIndex(m => !m.classList.contains('done'));
  function focus(i) {
    missionEls.forEach((m, j) => m.classList.toggle('current', j === i)); current = i;
    if (i >= 0) { dockNum.textContent = `${i + 1}/${missions.length}`; dockTxt.textContent = missions[i].try || missions[i].title || missions[i].concept; dock.hidden = false; }
    else { dockNum.textContent = '🏆'; dockTxt.textContent = next ? `Level cleared! Next: ${next.title}` : 'Series cleared!'; dock.onclick = () => { location.href = next ? tutorialUrl(next) : url('hub.html'); }; }
  }
  function complete(i) {
    const m = missionEls[i]; if (!m || m.classList.contains('done')) return;
    m.classList.add('done'); const st = markMission(n, i); paintMeter();
    m.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.03)' }, { transform: 'scale(1)' }], { duration: 400, easing: 'ease-out' });
    if (st.complete) { toast(`🏆 Level ${n} complete! On to the next one.`, 3500); confetti(); }
    else toast(`✓ Mission done: ${missions[i].concept}`);
    if (i === current) { const nx = firstOpen(); focus(nx); if (nx >= 0 && window.matchMedia('(min-width: 1080px)').matches) missionEls[nx].scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  }
  paintMeter();
  focus(firstOpen());
  return { tut: t, part, main, side, wrap, complete, focus, missions: missionEls };
}

/* ---------- Celebration ---------- */
export function confetti(n = 120) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const c = el('canvas', { style: { position: 'fixed', inset: 0, width: '100vw', height: '100vh', pointerEvents: 'none', zIndex: 200 } });
  document.body.append(c); const W = c.width = innerWidth, H = c.height = innerHeight, g = c.getContext('2d');
  const cols = ['#FFB84D', '#5EE6C9', '#B18CFF', '#FF6F91', '#6FB7FF', '#F6F1E7'];
  const ps = Array.from({ length: n }, () => ({ x: W / 2, y: H * 0.35, vx: (Math.random() - .5) * 14, vy: -Math.random() * 14 - 4, r: Math.random() * 6 + 3, c: cols[Math.random() * cols.length | 0], a: Math.random() * 6 }));
  let f = 0; (function tick() { g.clearRect(0, 0, W, H); ps.forEach(p => { p.vy += .35; p.x += p.vx; p.y += p.vy; p.a += .2; g.save(); g.translate(p.x, p.y); g.rotate(p.a); g.fillStyle = p.c; g.fillRect(-p.r, -p.r / 2, p.r * 2, p.r); g.restore(); }); if (++f < 140) requestAnimationFrame(tick); else c.remove(); })();
}

/* ---------- Comprehension / Generation chip ---------- */
export function ioChip(t, { compact = false } = {}) {
  const k = IO[t.io]; if (!k) return null;
  return el('p', { class: `io-chip io-${t.io}${compact ? ' compact' : ''}` },
    el('span', { class: 'io-label' }, `${k.icon} ${k.label}`), compact ? null : el('span', { class: 'io-hint' }, k.hint));
}

export { TUTORIALS, PARTS, byN, IO };
