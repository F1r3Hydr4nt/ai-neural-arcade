// Level 20: Lunar lander. (1) Fly by hand, then hand over to a rule-based autopilot (a feedback controller).
// (2) A tiny neural controller learns throttle AMOUNTS from rewards (policy gradient), with sliders for
//     what the rewards value: fuel and soft touchdowns. (3) Change gravity and wind after training: the
//     controller tuned for one world struggles in another, until it retrains there.
import { tutorialPage, el, button, slider, stat, seg, makeCanvas, LineChart, Loop, toast, beckon, unbeckon } from '../../assets/js/arcade.js';
import * as L from './lander.js';

const GOAL = 0.8;                      // mission 2: test landings
const RATES = [6, 30, Infinity];       // practice batches per second (12 flights each)
const SEEDS = [1, 4, 5, 3, 6];

const T = tutorialPage(20, {
  intro: 'Bring a lander down gently on the pad. First by hand, then with a rule-based autopilot, then with a controller that learns from points alone.',
  setup: {
    why: 'Snake chose between three moves. Real machines, like drones, cars and robot arms, must choose <b>how much</b>: how hard to brake, how far to steer. And they must still work outside the world they practised in.',
    steps: [
      ['Fly it yourself.', 'Hold Burn to slow the fall and push sideways to reach the pad. It is harder than it looks.'],
      ['Hand over to rules.', 'An autopilot written by a person checks height and speed ten times a second and corrects the throttle.'],
      ['Teach a learner.', 'A small network starts knowing nothing. It flies many practice flights, wobbling the throttle, and keeps the wobbles that scored more points. You set what earns points.'],
      ['Change the world.', 'Then you change gravity and wind. A controller that only practised on the Moon may fail somewhere new.'],
    ],
    note: 'In short: learning from points works for amounts too, but it only learns the world it practised in.',
  },
  missions: [
    { concept: 'Control', title: 'You have the stick',
      html: '<p>Fly by hand: burn the engine to slow down, nudge sideways to reach the pad. Then hand over. The autopilot reads height and speed ten times a second and corrects the throttle. That loop is called <b>control</b>.</p>',
      try: 'Press ▶ Launch, then hold ▲ Burn (or ◀ ▶) for a second or two. Before you land, press 🤝 Hand over and let the autopilot land it.' },
    { concept: 'Learning continuous actions', title: 'Throttle by trial and error',
      html: '<p>Snake picked one of three moves. This controller picks <b>amounts</b>: how hard to burn, and which way to push. It wobbles each amount a little and keeps the wobbles that earned more points.</p><p>The Fuel cost and Soft-landing bonus sliders set the points. Change one any time and keep training to see its habits change.</p>',
      try: `Press ▶ Train in Teach a controller and let it run (×5 speeds it up) until Landed reaches ${GOAL * 100}%.` },
    { concept: 'The gap between simulation and reality', title: 'A different moon',
      html: '<p>The controller only ever practised in one world. Real places differ: stronger gravity, gusty wind. A controller tuned for one world can fail badly in another.</p>',
      try: 'Drag the Gravity slider up (or the Wind slider) in the last panel and watch Here collapse.' },
  ],
});
const done = i => T.missions[i].classList.contains('done');
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const ACC = css('--accent') || '#6FB7FF', MINT = '#5EE6C9', PINK = '#FF6F91', AMBER = '#FFB84D', INK = '#F6F1E7', GREY = '#8D90B8';
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const RES_COL = { landed: MINT, missed: AMBER, crashed: PINK, lost: PINK, timeout: GREY };
const pct = v => `${Math.round(v * 100)}%`;
const worldName = w => {
  const g = Math.abs(w.g - L.MOON.g) < 0.03 ? 'Moon gravity' : `gravity ${w.g.toFixed(2)}`;
  return `${g}, ${Math.abs(w.wind) < 0.03 ? 'calm' : `wind ${w.wind > 0 ? '→' : '←'} ${Math.abs(w.wind).toFixed(2)}`}`;
};
const sameWorld = (a, b) => Math.abs(a.g - b.g) < 0.03 && Math.abs(a.wind - b.wind) < 0.03;

/* ---------- State ---------- */
const real = { g: L.MOON.g, wind: 0, gust: 0 };     // the world you fly in (panel 1) and test in (panel 3)
let trainWorld = { ...L.MOON };                      // the world the learner practises in
let rw = { ...L.DEFAULT_REWARD };
let seedIx = 0, learner = L.makeLearner(SEEDS[0]);
let training = false, speed = 0, acc = 0;

/* =====================================================================
   Scene drawing (shared by all three canvases)
   ===================================================================== */
const CW = 600, CH = 450, S = 15, GROUND = 422;
const px = x => x * S, py = y => GROUND - y * S;
const R0 = (() => { let s = 99; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
const STARS = Array.from({ length: 70 }, () => [R0() * CW, R0() * (GROUND - 40), R0() * 1.4 + 0.3]);
const HILLS = Array.from({ length: 13 }, (_, i) => [i * 50, GROUND - 22 - R0() * 46]);
function drawBack(g, w, streaks) {
  g.fillStyle = '#0a0c1c'; g.fillRect(0, 0, CW, CH);
  g.fillStyle = 'rgba(246,241,231,.55)';
  for (const [x, y, r] of STARS) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
  g.fillStyle = '#1b1f40'; g.beginPath(); g.moveTo(0, GROUND);
  for (const [x, y] of HILLS) g.lineTo(x, y);
  g.lineTo(CW, GROUND); g.fill();
  if (streaks && Math.abs(w.wind) + w.gust > 0.02) {
    g.strokeStyle = 'rgba(111,183,255,.35)'; g.lineWidth = 1.5;
    for (const s of streaks) { g.beginPath(); g.moveTo(s.x, s.y); g.lineTo(s.x - Math.sign(s.v || 1) * (10 + Math.abs(s.v) * 0.25), s.y); g.stroke(); }
  }
  g.fillStyle = '#3a3f6e'; g.fillRect(0, GROUND, CW, CH - GROUND);
  g.fillStyle = '#4a5088'; g.fillRect(0, GROUND, CW, 2);
  const a = px(L.PAD_X - L.PAD_HALF), b = px(L.PAD_X + L.PAD_HALF);
  g.fillStyle = AMBER; g.fillRect(a, GROUND - 3, b - a, 7);
  g.fillStyle = '#1a1030';
  for (let x = a + 6; x < b - 4; x += 16) g.fillRect(x, GROUND - 2, 7, 4);
  for (const x of [a, b]) { g.strokeStyle = GREY; g.lineWidth = 2; g.beginPath(); g.moveTo(x, GROUND - 3); g.lineTo(x, GROUND - 22); g.stroke(); g.fillStyle = AMBER; g.beginPath(); g.moveTo(x, GROUND - 22); g.lineTo(x + (x === a ? -11 : 11), GROUND - 18); g.lineTo(x, GROUND - 14); g.fill(); }
}
// Text on the canvases scales up when the canvas is shrunk to phone width, so it stays readable.
const kOf = c => Math.min(1.8, Math.max(1, CW / (c.clientWidth || CW)));
function drawHud(g, txt, right = '') {
  g.font = `700 ${Math.round(13 * kOf(g.canvas))}px "Nunito Sans", sans-serif`; g.textBaseline = 'top'; g.fillStyle = 'rgba(246,241,231,.8)';
  g.textAlign = 'left'; g.fillText(txt, 10, 8);
  if (right) { g.textAlign = 'right'; g.fillText(right, CW - 10, 8); }
  g.textAlign = 'left';
}
function drawLander(g, f, { flame = true, alpha = 1 } = {}) {
  const x = px(f.x), y = py(f.y);
  g.save(); g.globalAlpha = alpha; g.translate(x, y);
  if (flame && f.main > 0.02 && !f.done) {
    const len = (10 + 30 * f.main) * (reduced ? 1 : 0.8 + 0.4 * Math.random());
    g.fillStyle = 'rgba(255,184,77,.9)'; g.beginPath(); g.moveTo(-5, -9); g.lineTo(5, -9); g.lineTo(0, -9 + len); g.fill();
    g.fillStyle = 'rgba(255,255,255,.85)'; g.beginPath(); g.moveTo(-2.5, -9); g.lineTo(2.5, -9); g.lineTo(0, -9 + len * 0.5); g.fill();
  }
  if (flame && Math.abs(f.side) > 0.05 && !f.done) {
    const sx = f.side > 0 ? -14 : 14, d = f.side > 0 ? -1 : 1, l = 6 + 10 * Math.abs(f.side);
    g.fillStyle = 'rgba(111,183,255,.85)'; g.beginPath(); g.moveTo(sx, -22); g.lineTo(sx, -16); g.lineTo(sx + d * l, -19); g.fill();
  }
  g.strokeStyle = '#C9CBE0'; g.lineWidth = 2.2;
  g.beginPath(); g.moveTo(-8, -10); g.lineTo(-13, 0); g.moveTo(8, -10); g.lineTo(13, 0); g.moveTo(-16, 0); g.lineTo(-10, 0); g.moveTo(10, 0); g.lineTo(16, 0); g.stroke();
  g.fillStyle = '#C9CBE0'; g.beginPath(); g.roundRect(-11, -16, 22, 8, 3); g.fill();
  g.fillStyle = INK; g.beginPath(); g.arc(0, -24, 11, 0, 7); g.fill();
  g.fillStyle = ACC; g.beginPath(); g.arc(0, -25, 5.5, 0, 7); g.fill();
  g.fillStyle = 'rgba(255,255,255,.7)'; g.beginPath(); g.arc(-1.8, -27, 1.8, 0, 7); g.fill();
  g.restore();
}
function drawTrails(g, list, prog = 1) {
  g.lineWidth = 2; g.lineJoin = 'round';
  for (const t of list) {
    const p = t.path, n = Math.max(2, Math.floor((p.length / 2) * prog));
    g.strokeStyle = RES_COL[t.result] || GREY; g.globalAlpha = 0.75;
    g.beginPath();
    for (let i = 0; i < n && i * 2 < p.length; i++) { const X = px(p[i * 2]), Y = py(p[i * 2 + 1]); i ? g.lineTo(X, Y) : g.moveTo(X, Y); }
    g.stroke();
    if (prog >= 1) {
      const X = px(p[p.length - 2]), Y = py(p[p.length - 1]);
      g.globalAlpha = 1; g.fillStyle = RES_COL[t.result] || GREY;
      if (t.result === 'landed') { g.beginPath(); g.arc(X, Y - 2, 3.5, 0, 7); g.fill(); }
      else if (t.result !== 'timeout') { g.font = '700 13px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('✕', X, Math.min(GROUND - 6, Math.max(8, Y))); g.textAlign = 'left'; }
    }
  }
  g.globalAlpha = 1;
}
const legend = () => el('div', { class: 'legend' },
  el('span', {}, el('span', { class: 'dot', style: { background: MINT } }), 'landed ●'),
  el('span', {}, el('span', { class: 'dot', style: { background: AMBER } }), 'soft but off the pad ✕'),
  el('span', {}, el('span', { class: 'dot', style: { background: PINK } }), 'crashed or lost ✕'));

/* =====================================================================
   Panel 1: fly it
   ===================================================================== */
const cv = makeCanvas(CW, CH, { role: 'img', 'aria-label': 'Lunar lander scene. The lander starts high above the ground and must touch down gently on the striped amber pad.' });
const sH = stat('Height', '–'), sVy = stat('Fall m/s', '–'), sVx = stat('Drift m/s', '–'), sPad = stat('To the pad', '–');
sVy.title = `Falling speed. Touch down slower than ${L.SAFE_VY} m/s or it crashes.`; sVx.title = 'Sideways speed (m/s).'; sPad.title = 'Which way, and how far, to the landing pad.';
const gMain = el('span', { class: 'gf' }), gSide = el('span', { class: 'gf' }), gFuel = el('span', { class: 'gf fuel' });
const vMain = el('span', { class: 'gv' }), vSide = el('span', { class: 'gv' }), vFuel = el('span', { class: 'gv' });
const gauges = el('div', { class: 'gauges', 'aria-live': 'off' },
  el('div', { class: 'k' }, 'Throttle amounts right now'),
  el('div', { class: 'grow' }, el('span', {}, 'Main engine'), el('span', { class: 'gt' }, gMain), vMain),
  el('div', { class: 'grow' }, el('span', {}, 'Side push'), el('span', { class: 'gt mid' }, gSide), vSide),
  el('div', { class: 'grow' }, el('span', {}, 'Fuel left'), el('span', { class: 'gt' }, gFuel), vFuel));
const who = el('p', { class: 'who', 'aria-live': 'polite' });

const keys = { up: false, left: false, right: false };
function holdBtn(label, big, k) {
  const b = el('button', { class: 'hold', type: 'button', 'aria-label': label }, el('span', { class: 'big', 'aria-hidden': 'true' }, big), el('span', {}, label));
  const on = e => { e.preventDefault(); b.setPointerCapture?.(e.pointerId); press(k, true); };
  const off = () => press(k, false);
  b.addEventListener('pointerdown', on);
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(ev, off);
  b.addEventListener('contextmenu', e => e.preventDefault());
  b.addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); press(k, true); } });
  b.addEventListener('keyup', e => { if (e.key === ' ' || e.key === 'Enter') press(k, false); });
  return b;
}
const bL = holdBtn('Left', '◀', 'left'), bU = holdBtn('Burn', '▲', 'up'), bR = holdBtn('Right', '▶', 'right');
const HB = { left: bL, up: bU, right: bR };
function press(k, on) {
  if (on && (!launched || held)) launch();
  if (on && pilot !== 'hand' && !flight.done) setPilot('hand', true);
  keys[k] = on; HB[k].classList.toggle('on', on);
}
const PILOTS = ['hand', 'auto', 'learned'];
const pilotSeg = seg(['🧑 You', '📐 Autopilot', '🧠 Learner'], i => setPilot(PILOTS[i], true), 0);
pilotSeg.setAttribute('aria-label', 'Who is flying');
const handBtn = button('🤝 Hand over', () => { launch(); setPilot('auto', true); });
const newBtn = button('New flight', () => newFlight(), 'ghost small');
// Nothing flies until the learner presses Launch (or a stick control): the first frame waits at the top.
let launched = false;
const launchBtn = button('▶ Launch', () => launch());
launchBtn.classList.add('beckon'); newBtn.hidden = true;
function launch() {
  if (held) { held = false; launchBtn.hidden = true; newBtn.hidden = false; if (flight.done) newFlight(); return; }
  if (launched) return; launched = true; launchBtn.classList.remove('beckon'); launchBtn.hidden = true; newBtn.hidden = false;
}
// When a mission completes, mission control holds still so the result stays on screen (owner request).
let held = false;
function holdFlight() {
  if (!launched || held) return;
  held = true; for (const k in keys) press(k, false);
  launchBtn.textContent = flight.done ? '▶ Fly again' : '▶ Resume'; launchBtn.hidden = false; newBtn.hidden = true;
}

T.main.append(el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'Mission control'), el('span', { class: 'pill', id: 'worldPill' }, worldName(real))),
  el('div', { class: 'grid-a' },
    el('div', { class: 'col' }, el('div', { class: 'stage' }, cv), el('div', { class: 'stick' }, bL, bU, bR)),
    el('div', { class: 'col' },
      el('div', { class: 'stat-row four' }, sH, sVy, sVx, sPad),
      gauges,
      el('div', { class: 'pilot-row' }, pilotSeg),
      el('div', { class: 'controls' }, launchBtn, handBtn, newBtn),
      who,
      el('p', { class: 'note', style: { margin: 0 } }, `Keys: ↑ or W burns, ← → or A D push sideways. Touch down on the pad slower than ${L.SAFE_VY} m/s.`)))));

let flight, pilot = 'hand', simAcc = 0, ctrlN = 0, lastA = [0, 0], endT = 0, flightSeed = 1;
let handTime = 0, handedOver = false, handCrashTip = false, handLandings = 0, idleFlights = 0;
const streaks = Array.from({ length: 26 }, () => ({ x: R0() * CW, y: 20 + R0() * (GROUND - 40), v: 0 }));
let boom = [];
function newFlight() {
  flight = L.makeFlight(flightSeed++);
  simAcc = 0; ctrlN = 0; endT = 0; handTime = 0; handedOver = false; boom = [];
  if (pilot === 'hand') paintWho();
}
function setPilot(p, user) {
  if (p === pilot) return;
  const was = pilot; pilot = p; pilotSeg.set(PILOTS.indexOf(p));
  if (was === 'hand' && p !== 'hand' && !flight.done && user) { handedOver = true; for (const k in keys) press(k, false); toast(p === 'auto' ? 'Autopilot has control. Watch it correct.' : 'The learner has control.'); }
  if (held) launch(); else if (flight.done) newFlight();
  handBtn.hidden = p !== 'hand';
  paintWho();
}
function paintWho() {
  who.innerHTML = pilot === 'hand' ? '<b>You are flying.</b> Hold Burn to slow your fall. Too much and you climb away; too little and you crash.'
    : pilot === 'auto' ? '<b>Autopilot:</b> hand-written rules. It wants to fall slower the lower it gets, and steers toward the pad. Every 0.1 s it compares and corrects.'
      : `<b>Learner:</b> the neural controller from below${learner.batches ? `, after ${learner.flights.toLocaleString()} practice flights` : ', untrained so far'}. It trained on ${worldName(trainWorld)}.`;
}
function control(f) {
  if (pilot === 'hand') return [keys.up ? 1 : 0, (keys.right ? 1 : 0) - (keys.left ? 1 : 0)];
  if (pilot === 'auto') return L.autopilot(f, real);
  return L.act(learner.net, f).a;
}
function tickFlight(dt) {
  if (!launched || held) return;
  if (flight.done) {
    endT -= dt;
    if (endT <= 0) newFlight();
  } else {
    simAcc += dt;
    while (simAcc >= L.DT && !flight.done) {
      simAcc -= L.DT;
      if (ctrlN++ % L.CTRL_EVERY === 0) lastA = control(flight);
      if (pilot === 'hand' && (keys.up || keys.left || keys.right)) handTime += L.DT;
      L.physics(flight, lastA, real);
      if (flight.done) onLand();
    }
  }
  const wv = L.windAt(flight, real) * 60;
  for (const s of streaks) { s.v = wv; s.x += (wv + Math.sign(wv) * 20) * dt; if (s.x > CW + 20) s.x = -20; if (s.x < -20) s.x = CW + 20; }
  boom = boom.filter(b => (b.t -= dt) > 0);
  for (const b of boom) { b.x += b.vx * dt; b.y += b.vy * dt; b.vy += 200 * dt; }
}
function onLand() {
  const f = flight, res = f.result;
  endT = res === 'landed' ? 2.6 : 2.2;
  if ((res === 'crashed' || res === 'lost') && !reduced && f.y <= 0) boom = Array.from({ length: 26 }, () => ({ x: px(f.x), y: py(0) - 14, vx: (Math.random() - 0.5) * 220, vy: -Math.random() * 220, t: 0.8 + Math.random() * 0.6 }));
  if (pilot === 'hand' && !handedOver) {
    if (res === 'landed') { handLandings++; toast(handLandings === 1 ? '🧑‍🚀 You landed it by hand! Now try handing over mid-flight.' : 'Another hand landing. Smooth!', 2800); }
    else if (!handCrashTip && res === 'crashed' && handTime > 0) { handCrashTip = true; toast('Ouch! Next time press Hand over before the ground comes up.', 3000); }
    if (handTime === 0 && ++idleFlights === 2 && !done(0)) { setTimeout(() => { if (pilot === 'hand') { setPilot('auto', false); toast('Demo: the autopilot flies until you press a control.', 3000); } }, 2300); }
  }
  if (handedOver && res === 'landed' && handTime >= 0.5 && !done(0)) {
    setTimeout(() => toast('Sense → compare → correct, many times a second: that loop is control.', 3600), 2600);
    T.complete(0);
  }
  if (handedOver && res !== 'landed' && pilot === 'learned' && !learner.batches) toast('The learner is untrained: it has no idea yet. Teach it below.', 2800);
}
function drawFlight() {
  const g = cv.ctx, f = flight;
  drawBack(g, real, streaks);
  drawHud(g, pilot === 'hand' ? 'Pilot: you' : pilot === 'auto' ? 'Pilot: autopilot' : 'Pilot: learner', `t ${f.t.toFixed(1)} s`);
  if (!(f.done && f.result !== 'landed' && f.result !== 'missed' && boom.length)) drawLander(g, f);
  for (const b of boom) { g.fillStyle = Math.random() < 0.5 ? AMBER : PINK; g.globalAlpha = Math.min(1, b.t * 1.5); g.fillRect(b.x - 2, b.y - 2, 4, 4); }
  g.globalAlpha = 1;
  if (!launched || held || (!f.done && f.t < 2.5 && pilot === 'hand' && handTime === 0)) {
    g.font = `600 ${Math.round(20 * Math.min(1.5, kOf(cv)))}px "Fredoka", sans-serif`; g.textAlign = 'center'; g.fillStyle = INK;
    const lines = held ? ['Paused so you can see the result.', `Press ${launchBtn.textContent} to go on.`] : [launched ? 'Hold ▲ Burn to slow down' : 'Press ▶ Launch to start'];
    const k = Math.min(1.5, kOf(cv)), y0 = held && f.done ? 175 + 50 * k : 150; // below the Touchdown banner
    lines.forEach((t, i) => g.fillText(t, CW / 2, y0 + i * 30 * k)); g.textAlign = 'left';
  }
  if (f.done) {
    const txt = { landed: `Touchdown! ${(-f.vy).toFixed(1)} m/s ✓`, missed: 'Soft, but off the pad', crashed: `Crashed at ${f.impact.toFixed(1)} m/s`, lost: 'Lost in space', timeout: 'Out of time' }[f.result];
    const k = Math.min(1.5, kOf(cv));
    g.font = `600 ${Math.round(26 * k)}px "Fredoka", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = 'rgba(10,12,28,.75)'; const w = g.measureText(txt).width + 36; g.beginPath(); g.roundRect(CW / 2 - w / 2, 175 - 25 * k, w, 50 * k, 14); g.fill();
    g.fillStyle = RES_COL[f.result]; g.fillText(txt, CW / 2, 176); g.textAlign = 'left';
  }
  // readouts
  sH.set(`${f.y.toFixed(1)} m`); sVy.set(`${Math.max(0, -f.vy).toFixed(1)}`); sVx.set(`${f.vx >= 0 ? '→' : '←'} ${Math.abs(f.vx).toFixed(1)}`);
  const dx = L.PAD_X - f.x; sPad.set(Math.abs(dx) <= L.PAD_HALF ? 'above ✓' : `${dx > 0 ? '→' : '←'} ${Math.abs(dx).toFixed(0)} m`);
  sVy.classList.toggle('warn', -f.vy > L.SAFE_VY && f.y < 10);
  gMain.style.width = `${f.main * 100}%`; vMain.textContent = pct(f.main);
  const sd = f.side; gSide.style.left = sd >= 0 ? '50%' : `${50 + sd * 50}%`; gSide.style.width = `${Math.abs(sd) * 50}%`; vSide.textContent = Math.abs(sd) < 0.01 ? '0' : `${sd > 0 ? '→' : '←'}${Math.round(Math.abs(sd) * 100)}`;
  const fl = Math.max(0, 1 - f.fuel / L.TANK); gFuel.style.width = `${fl * 100}%`; vFuel.textContent = pct(fl);
}
const isField = t => t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA');
const KEYMAP = { ArrowUp: 'up', w: 'up', W: 'up', ArrowLeft: 'left', a: 'left', A: 'left', ArrowRight: 'right', d: 'right', D: 'right' };
addEventListener('keydown', e => { const k = KEYMAP[e.key]; if (!k || isField(e.target) || e.repeat) { if (k && !isField(e.target)) e.preventDefault(); return; } e.preventDefault(); press(k, true); });
addEventListener('keyup', e => { const k = KEYMAP[e.key]; if (k) press(k, false); });
addEventListener('blur', () => { for (const k in keys) press(k, false); });

/* =====================================================================
   Panel 2: teach a controller
   ===================================================================== */
const tv = makeCanvas(CW, CH, { role: 'img', 'aria-label': 'Practice flights. Each line is one wobbly practice flight of the learning controller: green landed, amber touched down off the pad, pink crashed.' });
const sFl = stat('Flights', '0'), sLand = stat('Landed', '–'), sTouch = stat('Touch m/s', '–'), sFuel = stat('Fuel s', '–');
sLand.title = '20 test flights with no wobble.'; sTouch.title = 'Average falling speed at touchdown (m/s).'; sFuel.title = 'Average fuel used per test flight (seconds of full burn).';
const trainBtn = button('▶ Train', () => (training ? stopTrain() : startTrain()));
const stepBtn = button('Step', () => { stopTrain(); batch(); }, 'ghost');
const resetBtn = button('Reset', () => { resetLearner(); trainBtn.classList.add('beckon'); toast('A fresh controller: it knows nothing again. Press ▶ Train'); }, 'ghost');
const speedSeg = seg(['×1', '×5', 'Max'], i => { speed = i; acc = 0; }, 0);
speedSeg.setAttribute('aria-label', 'Training speed');
const fuelS = slider({ label: 'Fuel cost (per second of burn)', min: 0, max: 40, step: 1, value: rw.fuelCost, format: v => `${v}${v >= 25 ? ' · pricey!' : v === 0 ? ' · free' : ''}`, oninput: v => { rw.fuelCost = v; markReward('fuel'); } });
const softS = slider({ label: 'Soft-landing bonus (points)', min: 0, max: 200, step: 5, value: rw.softBonus, format: v => `+${v}${v === 0 ? ' · any landing will do' : v >= 150 ? ' · feather-light' : ''}`, oninput: v => { rw.softBonus = v; markReward('soft'); } });
const trainCap = el('p', { class: 'cap', 'aria-live': 'polite' }, 'Press ▶ Train. Each practice flight wobbles the throttle a little.');
const trainPill = el('span', { class: 'pill' }, `practises on: ${worldName(trainWorld)}`);
const chartBox = el('div');
T.main.append(T.gate(1, el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'Teach a controller'), trainPill),
  el('div', { class: 'grid-a' },
    el('div', { class: 'col' }, el('div', { class: 'stage' }, tv), legend()),
    el('div', { class: 'col' },
      el('div', { class: 'stat-row four' }, sFl, sLand, sTouch, sFuel),
      el('p', { class: 'note small' }, `Flights: practice flights so far. Landed: share of 20 test flights, with no wobble, that land on the pad (goal ${GOAL * 100}%). Touch: falling speed at touchdown, lower is gentler. Fuel: seconds of full burn per flight.`),
      el('div', { class: 'controls' }, trainBtn, stepBtn, resetBtn),
      el('div', { class: 'speed' }, 'Speed', speedSeg),
      trainCap,
      el('h3', { style: { margin: '4px 0 0', fontSize: '1.05rem' } }, 'What earns points'),
      el('p', { class: 'note', style: { margin: 0 } }, `Landing on the pad: +100. Crashing or drifting away: −100. A small steady hint for getting closer and slower, like Snake’s hint toward food.`),
      fuelS, softS)),
  el('div', { class: 'chart-head' }, el('h3', {}, 'Test landings'), el('span', { class: 'muted small' }, `% of 20 test flights · landed: higher is better`)),
  chartBox)));
T.gate(1, pilotSeg.children[2]);   // the 🧠 Learner pilot only means something once there is a learner to train
const chart = new LineChart(chartBox, { xLabel: 'practice →', series: [{ name: 'landed %', color: MINT }, { name: 'crashed %', color: PINK }, { name: `goal ${GOAL * 100}%`, color: GREY }], yMin: 0, yMax: 100, height: 130, maxPoints: 400 });
let hist = [[0], [100], [GOAL * 100]], trails = [], lastEval = null, rwMark = null, fuelAha = false, tipShown = false, trainT = 0;

function startTrain() { trainBtn.classList.remove('beckon'); training = true; trainBtn.textContent = '⏸ Pause'; trainBtn.classList.add('active'); }
function stopTrain() { training = false; trainBtn.textContent = learner.batches ? '▶ Keep training' : '▶ Train'; trainBtn.classList.remove('active'); }
function batch() {
  const eps = L.trainBatch(learner, trainWorld, rw);
  trails = eps.map(e => ({ path: e.path, result: e.f.result }));
  if (learner.batches % 5 === 0 || learner.batches < 5) evalNow();
  sFl.set(learner.flights.toLocaleString());
}
function evalNow() {
  const e = L.evaluate(learner.net, trainWorld, 20, 5e6, rw);
  lastEval = e;
  hist[0].push(e.landed * 100); hist[1].push(e.crashed * 100); hist[2].push(GOAL * 100);
  chart.set(0, hist[0]); chart.set(1, hist[1]); chart.set(2, hist[2]);
  sLand.set(pct(e.landed)); sTouch.set(e.touch ? `${e.touch.toFixed(1)}` : '–'); sFuel.set(e.fuel.toFixed(1));
  sLand.classList.toggle('hot', e.landed >= GOAL);
  trainCap.innerHTML = e.landed >= GOAL ? `<b>It lands ${pct(e.landed)}</b> of its test flights, touching down at ${e.touch.toFixed(1)} m/s.`
    : e.landed > 0 ? `Getting there: <b>${pct(e.landed)}</b> of test flights land. Wobbles that slowed it near the ground are winning.`
      : e.crashed > 0.6 ? `Mostly crashing so far. Each crash costs −100, so it is learning to burn earlier.` : 'Not landing yet: watch the practice paths.';
  if (!done(1) && e.landed >= GOAL) {
    toast(`Lands ${pct(e.landed)} after ${learner.flights.toLocaleString()} practice flights, from points alone!`, 3600);
    T.complete(1);
  }
  checkReward(e);
  if (pilot === 'learned') paintWho();
  scheduleReal(false);
}
function resetLearner() {
  stopTrain(); seedIx = (seedIx + 1) % SEEDS.length; learner = L.makeLearner(SEEDS[seedIx]);
  hist = [[0], [100], [GOAL * 100]]; chart.set(0, hist[0]); chart.set(1, hist[1]); chart.set(2, hist[2]);
  trails = []; lastEval = null; rwMark = null;
  sFl.set('0'); sLand.set('–'); sTouch.set('–'); sFuel.set('–'); sLand.classList.remove('hot');
  trainCap.textContent = 'Press ▶ Train. Each practice flight wobbles the throttle a little.';
  stopTrain(); paintWho(); scheduleReal(false);
}
// Reward sliders: remember the behaviour before the change, report the difference once it has re-learned.
function markReward(kind) {
  if (!lastEval || lastEval.landed < 0.5) { rwMark = null; return; }
  if (!rwMark) rwMark = { at: learner.batches, before: lastEval, fuel0: null, soft0: null };
  rwMark.at = learner.batches; rwMark.kind = kind;
  if (!training) trainCap.innerHTML = 'Reward changed. <b>Keep training</b> so the controller can adjust to it.';
}
function checkReward(e) {
  if (rwMark && learner.batches - rwMark.at >= 80) {
    const b = rwMark.before; rwMark = null;
    if (e.crashed >= 0.7 && rw.fuelCost >= 20) { /* handled below */ }
    else if (rw.fuelCost >= 25 && e.landed >= 0.5 && !fuelAha) toast('Still lands: it already knew how, so it just trims fuel. Press Reset with fuel this pricey and see what a fresh learner decides.', 5200);
    else if (Math.abs(e.touch - b.touch) >= 0.2 || Math.abs(e.fuel - b.fuel) >= 0.4) toast(`New rewards, new habits: touchdown ${b.touch.toFixed(1)} → ${e.touch.toFixed(1)} m/s, fuel ${b.fuel.toFixed(1)} → ${e.fuel.toFixed(1)}.`, 4200);
    else toast('Same habits as before: that change was too small to matter.', 3000);
  }
  if (!fuelAha && rw.fuelCost >= 20 && learner.batches >= 100 && e.crashed >= 0.7) {
    fuelAha = true; toast('Fuel is so pricey that crashing (−100) looks cheaper than a careful landing. It gave up!', 4600);
  }
}
function drawTrain() {
  const g = tv.ctx;
  drawBack(g, trainWorld, null);
  drawTrails(g, trails);
  drawHud(g, learner.batches ? `Practice round ${learner.batches} · ${trails.length} wobbly flights` : 'Press ▶ Train: practice flights appear here', '');
}

/* =====================================================================
   Panel 3: a different world
   ===================================================================== */
const rv = makeCanvas(CW, CH, { role: 'img', 'aria-label': 'Test flights of the trained controller in the world set by the gravity and wind sliders, with no wobble.' });
const sTrainW = stat('At home', '–'), sRealW = stat('Here', '–'), sAuto = stat('Autopilot', '–');
sTrainW.title = 'Test landings in the world it practised in.'; sRealW.title = 'Test landings in the world set by the sliders.'; sAuto.title = 'The rule-based autopilot is told the gravity and wind, so it adapts.';
const gS = slider({ label: 'Gravity (m/s²)', min: 1, max: 3, step: 0.05, value: real.g, format: v => `${v.toFixed(2)}${Math.abs(v - L.MOON.g) < 0.03 ? ' · Moon' : v > 2.6 ? ' · heavy' : ''}`, oninput: v => { real.g = v; worldChanged(); } });
const wS = slider({ label: 'Wind', min: -1, max: 1, step: 0.05, value: 0, format: v => (Math.abs(v) < 0.03 ? 'calm' : `${v > 0 ? '→' : '←'} ${Math.abs(v).toFixed(2)} + gusts`), oninput: v => { real.wind = v; real.gust = Math.abs(v) * 0.6; worldChanged(); } });
const retrainBtn = button('🔁 Retrain in this world', () => retrainHere());
const moonBtn = button('Back to the Moon', () => { gS.value = L.MOON.g; wS.value = 0; real.g = L.MOON.g; real.wind = 0; real.gust = 0; worldChanged(); }, 'ghost');
const realCap = el('p', { class: 'cap', 'aria-live': 'polite' });
T.main.append(T.gate(2, el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'Same controller, different world'), el('span', { class: 'pill' }, 'sim vs real')),
  el('div', { class: 'grid-a' },
    el('div', { class: 'col' }, el('div', { class: 'stage' }, rv), legend()),
    el('div', { class: 'col' },
      el('div', { class: 'stat-row three' }, sTrainW, sRealW, sAuto),
      el('p', { class: 'note small' }, 'Share of 20 test flights that land. At home: in the world it practised in. Here: in the world set by the sliders. Autopilot: the hand-written rules, which are told the gravity and wind.'),
      gS, wS,
      el('div', { class: 'controls' }, retrainBtn, moonBtn),
      realCap,
      el('p', { class: 'note', style: { margin: 0 } }, 'Mission control (top) also flies in this world. Switch the pilot to 🧠 Learner to watch one flight up close.'))))));
T.main.append(el('p', { class: 'credit' }, 'How it learns: a neural network with 4 inputs (where the pad is, height, sideways and falling speed), 16 hidden neurons and 2 outputs (engine and side push). Policy-gradient learning (the classic method called REINFORCE): 12 wobbly flights per round, then each throttle wobble is nudged up or down by how much better than average its flight scored. All in your browser.'));

let realPaths = [], realProg = 1, realT = 0, realDirty = true, realAnimate = false, realEval = null, trainEval = null;
function worldChanged() {
  document.getElementById('worldPill').textContent = worldName(real);
  scheduleReal(true);
  if (pilot !== 'hand' && !flight.done) { /* keep flying: the world changes under it */ }
}
function scheduleReal(animate) { realDirty = true; realAnimate = realAnimate || animate; realT = 0.12; }
function runReal() {
  realDirty = false;
  realPaths = [];
  realEval = L.evaluate(learner.net, real, 20, 7e6, rw, realPaths);
  trainEval = sameWorld(real, trainWorld) ? realEval : L.evaluate(learner.net, trainWorld, 20, 7e6, rw);
  const ap = L.evaluate(null, real, 20, 7e6, rw, null, f => L.autopilot(f, real));
  sTrainW.set(pct(trainEval.landed)); sRealW.set(pct(realEval.landed)); sAuto.set(pct(ap.landed));
  const gap = trainEval.landed - realEval.landed;
  sRealW.classList.toggle('warn', gap >= 0.3); sRealW.classList.toggle('hot', realEval.landed >= GOAL && !sameWorld(real, trainWorld));
  if (realAnimate) { realProg = 0; realAnimate = false; }
  const crashes = realPaths.filter(p => p.result === 'crashed').length, missed = realPaths.filter(p => p.result === 'missed' || p.result === 'lost').length;
  if (trainEval.landed < 0.5) realCap.innerHTML = 'The controller can’t land well even at home yet. <b>Train it in the panel above</b>, then come back.';
  else if (sameWorld(real, trainWorld)) realCap.innerHTML = `This is the world it practised in: <b>${pct(realEval.landed)}</b> land. Now drag the Gravity or Wind slider.`;
  else if (gap >= 0.3) realCap.innerHTML = `Practice world <b>${pct(trainEval.landed)}</b>, this world <b>${pct(realEval.landed)}</b>. ${crashes >= missed ? 'It brakes as if gravity were weaker, and hits too hard.' : 'It never learned to fight the wind, so it drifts off the pad.'}`;
  else realCap.innerHTML = `Still landing <b>${pct(realEval.landed)}</b> here. Push the sliders further from where it practised.`;
  if (!done(2) && trainEval.landed >= 0.7 && !sameWorld(real, trainWorld) && gap >= 0.5) {
    toast(`Same controller: ${pct(trainEval.landed)} at home, ${pct(realEval.landed)} here. Practice ≠ reality!`, 4200);
    setTimeout(() => toast('Engineers fix this by practising in many varied worlds, or retraining on the real thing.', 4200), 4400);
    T.complete(2);
  }
}
function retrainHere() {
  if (sameWorld(real, trainWorld)) { toast('It already practises in this world. Move the gravity or wind slider first.'); return; }
  trainWorld = { ...real }; L.resetAdam(learner.net);
  trainPill.textContent = `practises on: ${worldName(trainWorld)}`;
  hist = [[hist[0].at(-1)], [hist[1].at(-1)], [GOAL * 100]];
  evalNow(); startTrain();
  toast(`Retraining in this world: ${worldName(trainWorld)}. Watch the landings come back.`, 3200);
}
function drawReal() {
  const g = rv.ctx;
  drawBack(g, real, null);
  drawTrails(g, realPaths, realProg);
  drawHud(g, `Test flights · ${worldName(real)}`, '');
}

/* =====================================================================
   Main loop
   ===================================================================== */
const loop = new Loop(dt => {
  tickFlight(dt); drawFlight();
  if (training) {
    trainT += dt;
    const t0 = performance.now();
    if (RATES[speed] === Infinity) { do batch(); while (performance.now() - t0 < 9); }
    else { acc += dt * RATES[speed]; let n = Math.min(4, Math.floor(acc)); acc -= n; while (n-- > 0 && performance.now() - t0 < 12) batch(); }
    if (!tipShown && trainT > 15 && speed === 0 && !done(1)) { tipShown = true; toast('Tip: ×5 speeds up practice.', 2600); }
  }
  drawTrain();
  if (realDirty) { realT -= dt; if (realT <= 0) runReal(); }
  if (realProg < 1) realProg = reduced ? 1 : Math.min(1, realProg + dt / 1.4);
  drawReal();
});

newFlight(); paintWho(); runReal(); drawTrain();
trainBtn.classList.add('beckon'); // panel 2 waits for ▶ Train too
// Mission 3 begins with the learner's own slider move: practice pauses when it appears, so nothing changes
// until they drag Gravity or Wind.
// When a mission completes, everything that runs pauses: practice and the flight in mission control.
T.onComplete(() => {
  holdFlight();
  if (training) { stopTrain(); trainCap.innerHTML += ' <b>Practice paused</b> so you can see the result. Press ▶ Keep training to go on.'; }
});
T.onStage(st => {
  if (st === 1 && !training) beckon(trainBtn);
  if (st === 2) {
    if (training) { stopTrain(); toast('Practice paused. Read mission 3, then drag the Gravity slider.', 3200); }
    beckon(gS);
  }
});
for (const sl of [gS, wS]) sl.addEventListener('input', () => { unbeckon(gS); unbeckon(wS); });
loop.start();
document.addEventListener('visibilitychange', () => { if (document.hidden) { loop.stop(); for (const k in keys) press(k, false); } else loop.start(); });

window.__lander = {
  get learner() { return learner; }, get flight() { return flight; }, get pilot() { return pilot; }, get eval() { return lastEval; },
  get rwMark() { return rwMark; }, get realEval() { return realEval; }, get trainEval() { return trainEval; }, get rw() { return rw; },
  setSpeed: i => speedSeg.set(i, true), press, setPilot: p => setPilot(p, true),
};
