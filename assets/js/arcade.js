// AI: Neural Arcade — shared UI toolkit for every page.
// Import with: import { ... } from '../../assets/js/arcade.js';
import { TUTORIALS, PARTS, byN, IO } from './series.js';
import { play, soundToggle, installSfx } from './sfx.js';
export { play as sfx, soundToggle } from './sfx.js';
installSfx(); // button clicks, slider releases and switch flips make a sound on every page (one global on/off)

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
    else if (k === 'style' && typeof v === 'object') for (const [sk, sv] of Object.entries(v)) { if (sk.startsWith('--')) e.style.setProperty(sk, sv); else e.style[sk] = sv; }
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
// Share of all missions in the series that are done, 0..1 (same saved progress as the landing page).
export function seriesProgress(p = loadProgress()) {
  let done = 0, total = 0;
  for (const t of TUTORIALS) { const k = t.concepts.length; total += k; done += Math.min(k, p[t.n]?.missions?.length || 0); }
  return total ? done / total : 0;
}
const EXTRA_KEYS = { 15: 'neural-arcade-l15-collapse' };   // per-level notes other levels quote
export function resetProgress() { saveProgress({}); try { Object.values(EXTRA_KEYS).forEach(k => localStorage.removeItem(k)); } catch {} }
export function resetLevel(n) { const p = loadProgress(); delete p[n]; saveProgress(p); try { if (EXTRA_KEYS[n]) localStorage.removeItem(EXTRA_KEYS[n]); } catch {} }

// A button that needs two taps (the first arms it), so progress is never wiped by accident.
export function confirmButton(label, armedLabel, action, cls = 'ghost small') {
  let t; const b = button(label, () => {
    if (b.dataset.armed) { clearTimeout(t); delete b.dataset.armed; b.textContent = label; b.classList.remove('armed'); b.dataset.sfx = 'armed'; action(); return; }
    b.dataset.armed = '1'; b.textContent = armedLabel; b.classList.add('armed'); b.dataset.sfx = 'reset';
    t = setTimeout(() => { delete b.dataset.armed; b.textContent = label; b.classList.remove('armed'); b.dataset.sfx = 'armed'; }, 4000);
  }, cls);
  b.dataset.sfx = 'armed';
  return b;
}

/* ---------- Top bar ---------- */
export function topbar({ crumb = '' } = {}) {
  const bar = el('header', { class: 'topbar' },
    el('a', { class: 'brand', href: url('') }, el('span', { class: 'brand-dot', 'aria-hidden': 'true' }), el('span', { class: 'brand-name' }, 'Neural Arcade')),
    crumb ? el('span', { class: 'crumb' }, crumb) : null,
    el('span', { class: 'spacer' }),
    el('nav', {}, el('a', { class: 'btn small ghost', href: url('hub.html') }, 'All levels'), soundToggle()));
  document.body.prepend(bar);
  return bar;
}

/* ---------- Beckon ---------- */
// beckon(el) makes a control pulse gently until the learner first touches it (or until unbeckon(el)).
// Use it on the control that starts the current mission. Works on buttons, sliders, switches and seg controls.
// .beckon's animation hides any .just-revealed one on the same element. Dropping .beckon would restart the
// reveal (fade in from 12px lower) under the learner's finger mid-drag, so both classes go together.
const dropBeckon = e => { e.classList.remove('beckon', 'just-revealed'); e._cueOff?.(); };
export function beckon(e) {
  if (!e) return e;
  e.classList.add('beckon'); scheduleCue();
  if (!e._beckonOff) {
    e._beckonOff = () => dropBeckon(e);
    ['pointerdown', 'keydown', 'change'].forEach(t => e.addEventListener(t, e._beckonOff));
  }
  return e;
}
export const unbeckon = e => { if (e) dropBeckon(e); return e; };

// Start cue: when a level opens, the first pulsing control also gets a stronger glow and a "Tap to start" bubble,
// so nobody is left wondering what to press. Shown once per page load; it goes as soon as the control is used.
let cueArmed = false, cueT;
function scheduleCue() { if (!cueArmed) return; clearTimeout(cueT); cueT = setTimeout(placeCue, 500); }
function placeCue() {
  if (!cueArmed) return;
  const t = [...document.querySelectorAll('main .beckon')].find(e => !e.hidden && e.offsetParent !== null);
  if (!t) return;
  cueArmed = false;
  const touch = window.matchMedia('(pointer: coarse)').matches;
  const draw = t.tagName === 'CANVAS';
  // canvas and input elements can't hold children, so their wrapper carries the bubble
  const host = t.matches('canvas, input') ? t.parentElement : t;
  // a real element, hidden from screen readers, so the control's accessible name stays "▶ Play" and not "▶ Play Tap here…"
  const tip = el('span', { class: 'cue-tip' + (draw || t.closest('.stage') ? ' in' : ''), 'aria-hidden': 'true' }, draw ? '✏️ Draw here to start' : `👇 ${touch ? 'Tap' : 'Click'} here to start`);
  const rel = getComputedStyle(host).position === 'static';
  t.classList.add('start-cue'); if (rel) host.classList.add('cue-rel'); host.append(tip);
  const off = () => { t.classList.remove('start-cue'); if (rel) host.classList.remove('cue-rel'); tip.remove(); };
  t._cueOff = off;
  // some levels add .beckon by class rather than beckon(), so the cue clears itself on first use too
  ['pointerdown', 'keydown', 'change'].forEach(ev => t.addEventListener(ev, off, { once: true }));
}

/* ---------- Toast ---------- */
let toastEl, toastT;
// While a finished mission is on hold, tutorialPage sets this: a follow-up message (like Level 11's "Deeper saw…")
// delays the next mission and stays up until it unlocks. It returns how long the message must stay visible.
let toastHold = null;
export function toast(msg, ms = 2400) {
  if (!toastEl) { toastEl = el('div', { class: 'toast', role: 'status', 'aria-live': 'polite' }); document.body.append(toastEl); }
  toastEl.textContent = msg; toastEl.classList.add('show');
  if (toastHold) ms = Math.max(ms, toastHold());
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
  // The coloured fill follows the thumb. It reads min/max live (some levels change them later) and repaints
  // whenever code sets input.value directly, not only on the learner's drag.
  const paint = () => {
    const v = +input.value, lo = +input.min, hi = +input.max; out.textContent = format(v);
    input.style.setProperty('--fill', `${hi > lo ? Math.max(0, Math.min(1, (v - lo) / (hi - lo))) * 100 : 0}%`);
  };
  const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  Object.defineProperty(input, 'value', { get() { return proto.get.call(this); }, set(v) { proto.set.call(this, v); paint(); }, configurable: true });
  new MutationObserver(paint).observe(input, { attributes: true, attributeFilter: ['min', 'max'] });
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
    if (this.yLabel) { g.save(); g.fillStyle = '#C9CBE0'; g.fillText(this.yLabel, pad.l + 4, pad.t + 10); g.restore(); }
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
// const T = tutorialPage(n, { missions: [{concept, title, html, try}] });
// T.main, T.side are containers; T.complete(i) marks mission i done.
//
// Step-by-step reveal: missions appear one at a time. Mission i+1 only shows once mission i is done.
// T.gate(i, ...els) hides elements until mission i is reached (i.e. missions 0..i-1 are done),
//   then reveals them with an animation and scrolls them into view. Gate controls that belong to
//   mission i so the learner only sees them when that mission starts. Mission 0's controls need no gate.
// T.onStage(fn) calls fn(stage) now and whenever the stage changes. stage = index of the current
//   mission (missions.length once all are done).
// T.onComplete(fn) calls fn(i) the moment mission i completes (use it to pause whatever is running).
// T.stage() returns the current stage. T.show(el) scrolls an element into view (e.g. back to the game).
// complete(i) for a mission not reached yet is ignored: every mission must be done after it appears,
//   so the learner always takes the step that starts it (owner rule).
export function tutorialPage(n, { missions = [], intro = '', setup = null } = {}) {
  const t = byN(n), part = PARTS[t.part - 1];
  document.title = `${t.n}. ${t.title} · AI: Neural Arcade`;
  document.documentElement.style.setProperty('--accent', part.color);
  topbar({ crumb: `Part ${part.n} · ${part.name}` });
  markVisited(n);
  const prog = loadProgress()[n] || { missions: [] };
  const teachEls = [];
  const doneSet = new Set(prog.missions || []);

  const missionEls = missions.map((m, i) => el('article', { class: 'mission' + (doneSet.has(i) ? ' done' : '') },
    el('span', { class: 'concept-tag' }, m.concept),
    el('h3', {}, m.title || m.concept),
    el('div', { html: m.html || '' }),
    m.try ? el('p', { class: 'try' }, m.try) : null));
  const lockedEl = el('p', { class: 'missions-locked' });
  const prev = byN(n - 1), next = byN(n + 1);

  const main = el('div', { class: 'lab-main' });
  // Optional "How this level works" card: setup = { why, steps: [[title, text], …], note } (HTML strings).
  // A collapsible card, open on every visit; the learner can fold it away.
  if (setup) main.append(el('details', { class: 'panel setup-card', open: '' },
    el('summary', {}, el('h3', {}, setup.title || 'How this level works'), el('span', { class: 'setup-toggle', 'aria-hidden': 'true' })),
    setup.why ? el('p', { class: 'setup-why', html: setup.why }) : null,
    setup.steps ? el('ol', { class: 'setup-steps' }, setup.steps.map(([h, t]) => el('li', {}, el('b', {}, h), el('span', { html: ' ' + t })))) : null,
    setup.note ? el('p', { class: 'note', html: setup.note, style: { margin: '10px 0 0' } }) : null));
  const meterFill = el('span'), meterText = el('span', { class: 'mono' });
  const seriesFill = el('span'), seriesText = el('span', { class: 'series-pct' });
  const paintSeries = () => { const v = Math.round(100 * seriesProgress()); seriesFill.style.width = `${v}%`; seriesFill.parentElement?.setAttribute('aria-valuenow', String(v)); seriesText.textContent = `Series ${v}% complete`; };
  const side = el('aside', { class: 'lab-side' },
    el('div', { class: 'mission-head' }, el('h2', {}, 'Missions'), meterText),
    el('div', { class: 'bar', role: 'progressbar', 'aria-label': 'Missions complete' }, meterFill),
    el('div', { class: 'missions' }, missionEls, lockedEl));
  const paintMeter = () => { const d = missionEls.filter(m => m.classList.contains('done')).length; meterText.textContent = `${d}/${missionEls.length}`; meterFill.style.width = `${100 * d / Math.max(1, missionEls.length)}%`; };
  const nextBtn = next ? el('a', { class: 'btn', href: tutorialUrl(next) }, `${next.n}. ${next.title} →`) : el('a', { class: 'btn', href: url('hub.html') }, 'Back to the arcade →');
  const wrap = el('main', { class: 'tut-wrap' },
    el('section', { class: 'tut-hero' },
      el('div', { class: 'eyebrow' }, `Part ${part.n}: ${part.scope} · Level ${t.n}`),
      el('div', { class: 'series-meter' },
        el('div', { class: 'bar thin', role: 'progressbar', 'aria-label': 'Series complete', 'aria-valuemin': '0', 'aria-valuemax': '100' }, seriesFill),
        seriesText),
      el('h1', {}, `${t.icon} ${t.title}`),
      el('p', { class: 'lead' }, intro || t.tagline),
      // Everything this level teaches, up front (missions reveal one at a time); ticked as each mission is done.
      el('p', { class: 'teaches' }, el('span', { class: 'teaches-k' }, 'Teaches:'), missions.map((m, i) => { const c = el('span', { class: 'teach' + (doneSet.has(i) ? ' done' : '') }, m.concept); teachEls.push(c); return c; })),
      el('div', { class: 'hero-row' }, ioChip(t),
        confirmButton('↺ Reset this level', 'Tap again to reset', () => { resetLevel(n); location.reload(); }))),
    el('section', { class: 'lab' }, main, side),
    el('footer', { class: 'tut-footer' },
      prev ? el('a', { class: 'btn ghost', href: tutorialUrl(prev) }, `← ${prev.n}. ${prev.title}`) : el('span'),
      el('a', { class: 'btn ghost small', href: url('hub.html') }, 'All levels'),
      nextBtn));
  document.body.append(wrap);

  // Phone/tablet: a docked bar keeps the current mission in view while the learner plays.
  const dockTxt = el('span', { class: 'dock-txt' }), dockNum = el('span', { class: 'dock-num' });
  const dock = el('button', { class: 'mission-dock', type: 'button', 'aria-label': 'Show current mission' }, dockNum, dockTxt);
  document.body.append(dock);

  const reduce = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function show(target, block = 'center') { target?.scrollIntoView({ behavior: reduce() ? 'auto' : 'smooth', block }); }
  function inView(e) { const r = e.getBoundingClientRect(); return r.top >= 60 && r.bottom <= innerHeight - 70; }
  function pulse(e) {
    e.classList.remove('just-revealed'); void e.offsetWidth; e.classList.add('just-revealed');
    // Clear the class once the glow ends, so a later class change cannot replay the reveal.
    const off = ev => { if (ev.target === e && ev.animationName === 'glow') { e.classList.remove('just-revealed'); e.removeEventListener('animationend', off); } };
    e.addEventListener('animationend', off);
  }

  let stage = -1; const gates = [], stageFns = [], completeFns = [];
  const ADVANCE_DELAY = 4000, READ_EXTRA = 5000; let advanceT;
  const firstOpen = () => { const k = missionEls.findIndex(m => !m.classList.contains('done')); return k < 0 ? missions.length : k; };

  function applyStage(initial) {
    const s = firstOpen(), changed = s !== stage; stage = s;
    missionEls.forEach((m, j) => { m.hidden = j > s; m.classList.toggle('current', j === s); });
    const left = missions.length - Math.min(missions.length, s + 1);
    lockedEl.hidden = left <= 0; lockedEl.textContent = `🔒 ${left} more mission${left === 1 ? '' : 's'} unlock as you go`;
    if (s < missions.length) { dockNum.textContent = `${s + 1}/${missions.length}`; dockTxt.textContent = missions[s].try || missions[s].title || missions[s].concept; dock.onclick = () => show(missionEls[s]); }
    else { dockNum.textContent = '🏆'; dockTxt.textContent = next ? `Level cleared! Next: ${next.title}` : 'Series cleared!'; dock.onclick = () => { location.href = next ? tutorialUrl(next) : url('hub.html'); }; }
    requestAnimationFrame(() => document.documentElement.style.setProperty('--dock-h', `${dock.offsetHeight || 52}px`));
    const revealed = [];
    for (const g of gates) if (!g.open && s >= g.i) { g.open = true; g.els.forEach(e => { e.hidden = false; if (!initial) { pulse(e); revealed.push(e); } }); }
    if (!changed) return;
    stageFns.forEach(fn => fn(s));
    lastRevealed = revealed;
    // Every open mission gets a Focus button: read the instructions, then Focus scrolls to (and focuses) the control to use.
    missionEls.forEach((m, j) => { m.querySelector('.mission-ok')?.remove(); if (j === s) m.append(okButton()); });
    if (!initial) {
      if (wide()) {
        // Desktop: the mission list sits beside the controls, so both are visible; bring new controls into view.
        if (revealed.length) setTimeout(() => { if (!inView(revealed[0])) show(revealed[0], 'center'); }, 450);
        else if (s < missions.length) missionEls[s].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      } else if (s < missions.length) {
        // Phone/tablet: show the new mission's instructions first; its Focus button then takes the learner to the controls.
        setTimeout(() => show(missionEls[s], 'center'), 300);
      }
      if (revealed.length) toast('✨ New controls unlocked');
      if (s < missions.length) { pulse(missionEls[s]); play('appear'); }
    }
  }
  const wide = () => window.matchMedia('(min-width: 1080px)').matches;
  let lastRevealed = [];
  // The control the current mission starts with: whatever pulses (beckon), else newly unlocked controls, else the first panel.
  function missionTarget() {
    const vis = e => e && !e.hidden && e.offsetParent !== null;
    return [...main.querySelectorAll('.beckon')].find(vis) || lastRevealed.find(vis) || [...main.querySelectorAll('.panel:not(.setup-card)')].find(vis);
  }
  function goToControls() {
    const t = missionTarget(); if (!t) return;
    show(t, 'center'); pulse(t);
    const f = t.matches('button, input, select, textarea, [tabindex]') ? t : t.querySelector('button:not([disabled]), input, select, textarea, [tabindex]');
    setTimeout(() => f?.focus({ preventScroll: true }), reduce() ? 0 : 450);
  }
  function okButton() { return el('button', { type: 'button', class: 'btn small mission-ok', onclick: goToControls }, '🎯 Focus'); }
  function gate(i, ...els) {
    els = els.flat().filter(Boolean);
    const g = { i, els, open: stage >= i };
    els.forEach(e => { e.classList.add('gated'); e.hidden = !g.open; });
    gates.push(g); return els[0];
  }
  function onStage(fn) { stageFns.push(fn); if (stage >= 0) fn(stage); }
  function complete(i) {
    const m = missionEls[i]; if (!m || m.classList.contains('done')) return;
    if (i > stage) return; // not reached yet: it must be done after it appears
    m.classList.add('done'); const st = markMission(n, i); paintMeter(); paintSeries(); teachEls[i]?.classList.add('done');
    completeFns.forEach(fn => { try { fn(i); } catch (e) { console.warn(e); } });   // e.g. pause training so the result stays on screen
    m.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.03)' }, { transform: 'scale(1)' }], { duration: 400, easing: 'ease-out' });
    if (st.complete) { toast(`🏆 Level ${n} complete! On to the next one.`, 3500); confetti(); play('level'); setTimeout(() => { show(nextBtn, 'center'); beckon(nextBtn); }, 2000); }   // then bring the next-level button into view
    else { toast(`✓ Mission done: ${missions[i].concept}`); play('complete'); }
    // Hold for a few seconds so the learner can see the finished state before the next mission
    // reveals new controls and scrolls the page. A level's own follow-up message during the hold adds
    // READ_EXTRA so it can be read before the next mission's "New controls" message replaces it.
    const t0 = performance.now(); let unlockAt = t0 + ADVANCE_DELAY;
    const advance = () => { toastHold = null; applyStage(false); };
    toastHold = () => {
      if (unlockAt === t0 + ADVANCE_DELAY) { unlockAt += READ_EXTRA; clearTimeout(advanceT); advanceT = setTimeout(advance, unlockAt - performance.now()); }
      return unlockAt - performance.now();
    };
    clearTimeout(advanceT); advanceT = setTimeout(advance, ADVANCE_DELAY);
  }
  paintMeter(); paintSeries();
  applyStage(true);
  cueArmed = true; scheduleCue();
  return { tut: t, part, main, side, wrap, complete, gate, onStage, onComplete: fn => completeFns.push(fn), show, stage: () => stage, focus: () => {}, missions: missionEls };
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
