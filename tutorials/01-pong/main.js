// Level 1: One-neuron Pong. A single neuron (two weights and a bias) learns paddle moves from a perfect player.
import { tutorialPage, el, button, slider, toggle, stat, makeCanvas, LineChart, Loop, toast, beckon, unbeckon } from '../../assets/js/arcade.js';
import * as P from './pong.js';

const { W, H, PX, PH, PW, R } = P;
const START = [-2, 0, 1];          // deliberately clueless starting dials
const LR = 2;                      // gradient-descent step size
const MINT = '#5EE6C9', PINK = '#FF6F91';

const T = tutorialPage(1, {
  intro: 'One artificial neuron, three sliders. Tune it by hand, then let a training technique called gradient descent tune it towards a perfect Pong player, then let it play.',
  missions: [
    { concept: 'Weights and bias', title: 'Steer by hand',
      html: '<p>The dashed paddle is the neuron. It multiplies what it sees by two <b>weights</b>, adds a <b>bias</b>, and moves down if the total is positive, up if negative.</p>',
      try: 'Press ▶ Play, then move the sliders until the dashed paddle would catch 3 balls in a row.' },
    { concept: 'Error', title: 'Count the mistakes',
      html: '<p>We recorded 300 moves by a perfect player. The <b>error</b> counter shows how often the neuron picks the other direction.</p><p>The speed slider lets it aim where the ball is heading.</p>',
      try: 'The sliders are back at the start. Drag Weight 1, Weight 2 and Bias until disagreements are 12% or less.' },
    { concept: 'Gradient descent', title: 'Let maths move the sliders',
      html: '<p>Each <b>Step</b> works out which way each slider lowers the error, then nudges it a little that way. Repeat, and the loss chart slides downhill.</p>',
      try: 'The sliders are back at the start. Press Step (or ▶ Train) until disagreements are 3% or less.' },
    { concept: 'Training versus inference', title: 'Hand over the paddle',
      html: '<p><b>Training</b> changes the sliders. <b>Inference</b> just uses them. Flip the switch to freeze the sliders and let the neuron play for real.</p>',
      try: 'Press ▶ Train until disagreements are 2 or fewer, then flip the Play live switch on. Watch for a rally of 5 returns.' },
  ],
});

/* ---------- State ---------- */
const data = P.record(300, 42);
let w = START.slice();
let live = false, playing = false, training = false, steps = 0, firstLoss = null;
let tuned = false; // mission 1 counts only after the learner has moved a slider
let ball = P.newBall(), proY = H / 2, neuronY = H / 2;
let streak = 0, bestStreak = 0, rally = 0, bestRally = 0;
let flash = null; // {x, y, ok, t}
let ev = P.evaluate(data, w);

let accent;
function getAccent() { return accent || (accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#FFB84D'); }
const neuron = (b, y) => { const [dy, vy] = P.features(b, y); return w[0] * dy + w[1] * vy + w[2]; };

/* ---------- Court panel ---------- */
const court = makeCanvas(W, H, { role: 'img', 'aria-label': 'Pong court. The ball bounces off the walls; paddles on the right.' });
const overlay = el('div', { class: 'overlay', 'aria-live': 'polite' });
const sStreak = stat('Neuron catches in a row', '0'), sBest = stat('Best', '0');
let courtLegend;
const liveSwitch = toggle('Play live (freeze sliders)', on => setLive(on));
const frozenNote = el('p', { class: 'frozen-note', hidden: true }, '❄ Sliders frozen. The neuron is only using them now, not learning.');
const courtStage = el('div', { class: 'stage' }, court, overlay);
const playBtn = button('▶ Play', () => (playing ? pauseCourt() : playCourt()));
playBtn.classList.add('beckon');
T.main.append(el('section', { class: 'panel' },
  el('div', { class: 'court-head' }, el('h3', {}, 'The court'), playBtn),
  courtStage,
  el('p', { class: 'credit', style: { margin: '8px 2px 0' } }, 'The pro is a scripted paddle that never misses. Its rule of thumb is to aim where the ball will be 0.2 s from now, and in the last half-second it locks on to the exact spot. The 300 recorded moves follow that rule of thumb. All training runs in your browser.'),
  el('div', { class: 'stat-row', style: { marginTop: '12px' } }, sStreak, sBest),
  frozenNote,
  courtLegend = el('div', { class: 'legend', 'aria-hidden': 'true' },
    el('span', {}, el('i', { style: { color: 'var(--ink)' } }, '▮'), ' Perfect player (recording)'),
    el('span', {}, el('i', { style: { color: 'var(--accent)' } }, '┆'), ' Neuron (dashed)'),
    el('span', {}, el('i', { style: { color: 'var(--accent)' } }, '▼'), ' Neuron’s choice: up or down (brighter = surer)'))));

/* ---------- Neuron panel: dials, formula, error ---------- */
const fmt = v => (v >= 0 ? '+' : '') + v.toFixed(1);
const dials = [
  slider({ label: 'Weight 1: ball offset', min: -10, max: 10, step: 0.1, value: w[0], format: fmt, oninput: v => byHand(0, v) }),
  slider({ label: 'Weight 2: ball speed', min: -10, max: 10, step: 0.1, value: w[1], format: fmt, oninput: v => byHand(1, v) }),
  slider({ label: 'Bias', min: -5, max: 5, step: 0.1, value: w[2], format: fmt, oninput: v => byHand(2, v) }),
];
const formula = el('div', { class: 'formula', 'aria-live': 'off' });
const sErr = stat('Disagrees with the pro (lower is better)', '–');
const scatter = makeCanvas(300, 220, { role: 'img', 'aria-label': 'Each recorded move as a triangle: pointing down for a down move, up for an up move. The shading shows what the neuron would do. Ringed triangles are disagreements.' });
T.main.append(el('section', { class: 'panel' },
  el('h3', {}, 'The neuron'),
  el('div', { class: 'grid-2' },
    el('div', { class: 'dials' }, dials, formula),
    T.gate(1, el('div', { class: 'scatter-wrap' }, sErr, el('div', { style: { height: '10px' } }), scatter,
      el('div', { class: 'legend' },
        el('span', {}, el('i', { style: { color: MINT } }, '▼'), ' pro moved down'),
        el('span', {}, el('i', { style: { color: PINK } }, '▲'), ' pro moved up'),
        el('span', {}, el('i', {}, '◯'), ' neuron disagrees'),
        el('span', {}, el('i', { style: { color: MINT, opacity: 0.6 } }, '■'), el('i', { style: { color: PINK, opacity: 0.6 } }, '■'), ' shading: where the neuron would move down / up')))))));

/* ---------- Gradient descent panel ---------- */
const stepBtn = button('Step', () => { stopTrain(); gdPaused.hidden = true; gdStep(); });
const trainBtn = button('▶ Train', () => (training ? stopTrain() : startTrain()), 'ghost');
const resetBtn = button('Reset sliders', resetDials, 'ghost');
const sSteps = stat('Steps', '0'), sLoss = stat('Loss', '–');
const nudge = el('p', { class: 'nudge', 'aria-live': 'polite' });
const gdPaused = el('p', { class: 'note', hidden: true, 'aria-live': 'polite', style: { margin: '6px 0 0' } });
const gdSay = msg => { gdPaused.textContent = msg; gdPaused.hidden = false; };
const chartBox = el('div');
T.main.append(T.gate(2, el('section', { class: 'panel' },
  el('h3', {}, 'Gradient descent'),
  el('p', { class: 'note' }, 'Loss is a smooth version of the error: it also counts how confident the wrong answers were. Lower is better.'),
  el('div', { class: 'controls' }, stepBtn, trainBtn, resetBtn),
  gdPaused,
  nudge,
  el('div', { class: 'stat-row', style: { margin: '8px 0 12px' } }, sSteps, sLoss),
  chartBox)));
T.main.append(T.gate(3, el('section', { class: 'panel live-panel' },
  el('h3', {}, 'Play live'),
  el('p', { class: 'note' }, 'Freeze the sliders and give the neuron the real paddle. Turning this on takes you back up to the court.'),
  liveSwitch)));
const chart = new LineChart(chartBox, { series: [{ name: 'loss on the 300 recorded moves (lower is better)', color: getAccent() }], yMin: 0, height: 150, xLabel: 'steps →' });

/* ---------- Neuron updates ---------- */
function refresh() {
  ev = P.evaluate(data, w);
  const pct = Math.round(100 * ev.wrong / ev.n);
  sErr.querySelector('.v').innerHTML = `${ev.wrong}<small> / ${ev.n} (${pct}%)</small>`;
  sLoss.set(ev.loss.toFixed(3));
  formula.innerHTML = `total = <b>${w[0].toFixed(1)}</b> × offset ${w[1] < 0 ? '−' : '+'} <b>${Math.abs(w[1]).toFixed(1)}</b> × speed ${w[2] < 0 ? '−' : '+'} <b>${Math.abs(w[2]).toFixed(1)}</b><br>total &gt; 0 → move down, else up`;
  const g = ev.grad, names = ['weight 1', 'weight 2', 'bias'];
  nudge.innerHTML = live ? '' : 'Next step nudges: ' + names.map((nm, i) => `${nm} <b>${-g[i] > 0 ? '▲ up' : '▼ down'}</b>`).join(', ');
  drawScatter();
}
function setDials() { dials.forEach((d, i) => { d.value = w[i]; }); }
function byHand(i, v) {
  w[i] = v; tuned = true; dials.forEach(unbeckon); refresh();
  if (ev.wrong / ev.n <= 0.12) T.complete(1);
}
function gdStep() {
  if (live) return;
  const g = P.evaluate(data, w).grad;
  w = w.map((v, i) => { const lim = i === 2 ? 5 : 10; return Math.max(-lim, Math.min(lim, v - LR * g[i])); });
  steps++; setDials(); refresh();
  if (firstLoss == null) firstLoss = ev.loss;
  sSteps.set(String(steps)); chart.push(ev.loss);
  if (steps >= 5 && ev.wrong / ev.n <= 0.03) {
    if (!T.missions[2].classList.contains('done')) toast(`Down to ${ev.wrong} disagreements after ${steps} steps!`);
    T.complete(2);
  }
  // Mission 4: a neuron that only just met mission 3's goal rallies poorly, so the learner trains it a little
  // further first. Once it is sharp, training pauses and the Play live switch takes over.
  if (T.stage() === 3 && !sharpCued && ev.wrong <= SHARP) { sharpCued = true; stopTrain(); beckon(liveSwitch); gdSay(`✓ Sharp enough: ${ev.wrong} disagreements. Training paused. Now flip the Play live switch below.`); }
}
const SHARP = 2; let sharpCued = false;
let trainAcc = 0;
function startTrain() { if (live) return; gdPaused.hidden = true; training = true; trainBtn.textContent = '⏸ Pause'; trainBtn.classList.add('active'); }
function stopTrain() { training = false; trainBtn.textContent = '▶ Train'; trainBtn.classList.remove('active'); }
function resetDials() { stopTrain(); w = START.slice(); steps = 0; firstLoss = null; sSteps.set('0'); chart.reset(); setDials(); refresh(); chart.push(ev.loss); }

function setLive(on) {
  live = on; stopTrain();
  dials.forEach(d => { d.input.disabled = on; });
  [stepBtn, trainBtn, resetBtn].forEach(b => { b.disabled = on; });
  frozenNote.hidden = !on; courtLegend.hidden = on;
  sStreak.querySelector('.k').textContent = on ? 'Rally (live)' : 'Neuron catches in a row';
  sBest.querySelector('.k').textContent = on ? 'Best rally' : 'Best';
  rally = 0; streak = 0; sStreak.set('0'); sBest.set(String(on ? bestRally : bestStreak));
  ball = P.newBall(); neuronY = H / 2; proY = H / 2;
  showOverlay(on ? 'Live! The neuron plays.' : 'Back to training');
  if (on) { T.show(courtStage); playCourt(); }
  refresh();
}
let overlayT;
function playCourt() { playing = true; playBtn.classList.remove('beckon'); playBtn.textContent = '⏸ Pause'; playBtn.classList.add('active'); if (/^(Press|Paused)/.test(overlay.textContent)) overlay.textContent = ''; }
function pauseCourt() { playing = false; playBtn.textContent = '▶ Play'; playBtn.classList.remove('active'); }
function showOverlay(msg, ms = 1100) { overlay.textContent = msg; clearTimeout(overlayT); overlayT = setTimeout(() => { overlay.textContent = ''; }, ms); }

/* ---------- Game loop ---------- */
const loop = new Loop(dt => {
  // Training runs in small time-boxed chunks: ~10 steps per second so the dials visibly move.
  if (training) { trainAcc += dt; while (training && trainAcc > 0.1) { trainAcc -= 0.1; gdStep(); } if (steps >= 400) stopTrain(); }

  const z = neuron(ball, neuronY), p = P.sigmoid(z);
  if (!playing) { drawCourt(p); return; } // court waits for ▶ Play: a still first frame
  neuronY = P.movePaddle(neuronY, 2 * p - 1, dt);
  if (!live) { const d = P.proTarget(ball) - proY; proY = P.movePaddle(proY, Math.abs(d) < 3 ? 0 : Math.sign(d), dt); }
  const before = { y: ball.y };
  const res = P.stepBall(ball, dt, live ? neuronY : proY);
  if (res) {
    if (live) {
      if (res === 'hit') {
        rally++; sStreak.set(String(rally)); flash = { y: ball.y, ok: true, t: 0.5 };
        if (rally > bestRally) { bestRally = rally; sBest.set(String(bestRally)); if ([5, 10, 20, 50].includes(rally)) toast(`New best rally: ${rally}!`); }
        if (rally >= 5) T.complete(3);
      } else {
        flash = { y: before.y, ok: false, t: 0.8 }; showOverlay(rally ? `Missed! Rally ${rally}` : 'Missed!');
        rally = 0; sStreak.set('0'); ball = P.newBall();
      }
    } else {
      const caught = Math.abs(ball.y - neuronY) <= PH / 2 + R;
      flash = { y: ball.y, ok: caught, t: 0.6 };
      streak = caught ? streak + 1 : 0; sStreak.set(String(streak));
      if (streak > bestStreak) { bestStreak = streak; sBest.set(String(bestStreak)); }
      if (streak >= 3 && tuned) { if (!T.missions[0].classList.contains('done')) toast('The neuron would have caught 3 in a row!'); T.complete(0); }
      if (Math.random() < 0.2) ball = P.newBall(); // fresh serve now and then for variety
    }
  }
  if (flash) flash.t -= dt;
  drawCourt(p);
});

function paddle(g, x, y, style) {
  g.save();
  if (style === 'pro') { g.fillStyle = '#F6F1E7'; g.fillRect(x, y - PH / 2, PW, PH); }
  else {
    g.strokeStyle = getAccent(); g.lineWidth = 3;
    if (style === 'ghost') g.setLineDash([6, 5]); else { g.fillStyle = getAccent(); g.fillRect(x, y - PH / 2, PW, PH); }
    g.strokeRect(x + 1.5, y - PH / 2 + 1.5, PW - 3, PH - 3);
  }
  g.restore();
}

function drawCourt(p) {
  const g = court.ctx;
  g.fillStyle = '#0a0c1c'; g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(255,255,255,.08)'; g.lineWidth = 2; g.setLineDash([8, 10]);
  g.beginPath(); g.moveTo(W / 2, 0); g.lineTo(W / 2, H); g.stroke(); g.setLineDash([]);
  g.fillStyle = 'rgba(255,255,255,.14)'; g.fillRect(0, 0, 4, H);
  if (live) paddle(g, PX, neuronY, 'live');
  else { paddle(g, PX, proY, 'pro'); paddle(g, PX - 24, neuronY, 'ghost'); }
  // neuron's decision arrow
  const nx = live ? PX - 16 : PX - 40, dir = p > 0.5 ? 1 : -1, strength = Math.abs(2 * p - 1);
  g.fillStyle = getAccent(); g.globalAlpha = 0.35 + 0.65 * strength;
  g.beginPath(); g.moveTo(nx - 7, neuronY - dir * 4); g.lineTo(nx + 7, neuronY - dir * 4); g.lineTo(nx, neuronY + dir * 9); g.closePath(); g.fill();
  g.globalAlpha = 1;
  // ball
  g.fillStyle = '#F6F1E7'; g.beginPath(); g.arc(ball.x, ball.y, R, 0, 7); g.fill();
  if (flash && flash.t > 0) {
    g.font = '600 22px Fredoka, sans-serif'; g.textAlign = 'center';
    g.fillStyle = flash.ok ? MINT : PINK; g.globalAlpha = Math.min(1, flash.t * 2);
    g.fillText(flash.ok ? '✓' : '✗', live ? PX - 30 : PX - 56, flash.y + 7); g.globalAlpha = 1;
  }
  const fs = Math.max(11, Math.min(16, Math.round(12 * W / (court.clientWidth || W))));
  g.font = `700 ${fs}px "Nunito Sans", sans-serif`; g.fillStyle = 'rgba(255,255,255,.45)'; g.textAlign = 'right';
  g.fillText(live ? 'NEURON PLAYING' : 'TRAINING: PRO PLAYS, NEURON SHADOWS', W - 8, fs + 5);
}

/* ---------- Decision map ---------- */
const XR = 1.8, YR = 1.1; // offset range, speed range
function drawScatter() {
  const g = scatter.ctx, SW = 300, SH = 220, pad = 18;
  const sx = x => pad + (x + XR) / (2 * XR) * (SW - 2 * pad), sy = y => pad + (y + YR) / (2 * YR) * (SH - 2 * pad);
  g.clearRect(0, 0, SW, SH);
  const cell = 6;
  for (let px = pad; px < SW - pad; px += cell) for (let py = pad; py < SH - pad; py += cell) {
    const x = ((px + cell / 2 - pad) / (SW - 2 * pad)) * 2 * XR - XR, y = ((py + cell / 2 - pad) / (SH - 2 * pad)) * 2 * YR - YR;
    const down = w[0] * x + w[1] * y + w[2] > 0;
    g.fillStyle = down ? 'rgba(94,230,201,.10)' : 'rgba(255,111,145,.10)'; g.fillRect(px, py, cell, cell);
  }
  g.strokeStyle = 'rgba(255,255,255,.15)'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(sx(0), pad); g.lineTo(sx(0), SH - pad); g.moveTo(pad, sy(0)); g.lineTo(SW - pad, sy(0)); g.stroke();
  for (const s of data) {
    const x = sx(s.x[0]), y = sy(s.x[1]), d = s.y ? 1 : -1;
    const wrong = ((w[0] * s.x[0] + w[1] * s.x[1] + w[2] > 0) ? 1 : 0) !== s.y;
    g.fillStyle = s.y ? MINT : PINK;
    g.beginPath(); g.moveTo(x - 3.5, y - d * 3); g.lineTo(x + 3.5, y - d * 3); g.lineTo(x, y + d * 3.5); g.closePath(); g.fill();
    if (wrong) { g.strokeStyle = '#F6F1E7'; g.lineWidth = 1.2; g.beginPath(); g.arc(x, y, 6, 0, 7); g.stroke(); }
  }
  g.fillStyle = '#8D90B8'; g.font = '11px "Nunito Sans", sans-serif';
  g.textAlign = 'left'; g.fillText('← ball above paddle', pad, sy(0) - 4);
  g.textAlign = 'right'; g.fillText('ball below →', SW - pad, sy(0) - 4);
  g.textAlign = 'center'; g.fillText('↑ ball moving up', sx(0), 12);
  g.fillText('↓ ball moving down', sx(0), SH - 5);
}

/* ---------- Go ---------- */
refresh();
overlay.textContent = 'Press ▶ Play to start';
chart.push(ev.loss); // starting point, so the chart is never empty
loop.start();
document.addEventListener('visibilitychange', () => { if (document.hidden) { loop.stop(); } else loop.start(); });
// Each mission starts with the learner's own move (owner rule). Missions 2 and 3 begin from the
// clueless starting sliders: sliders tuned in the mission before would already meet, or nearly meet, their goals.
let arrived = false;
const later = (msg, ms = 2600) => { if (arrived) setTimeout(() => toast(msg, 3000), ms); };
T.onStage(st => {
  if (st === 1) { resetDials(); dials.forEach(beckon); later('Sliders reset to the start. Drag them and watch the error count.'); }
  if (st === 2) { resetDials(); beckon(stepBtn); later('Sliders reset to the start. Press Step to let maths move them.'); }
  if (st === 3) {
    if (ev.wrong <= SHARP) { sharpCued = true; beckon(liveSwitch); }
    else { beckon(trainBtn); later('Press ▶ Train to sharpen the neuron, then flip the Play live switch.'); }
  }
});
arrived = true;
// When a mission completes, the court and training pause at once, so the finished state stays on
// screen (owner request). Nothing resets; ▶ Play / ▶ Train carry on from here.
T.onComplete(i => {
  const wasPlaying = playing, wasTraining = training;
  stopTrain(); pauseCourt();
  if (wasPlaying) { clearTimeout(overlayT); overlay.textContent = i === 3 ? 'Paused so you can see the result. ▶ Play keeps going' : 'Paused so you can see the result'; }
  if (wasTraining || i === 2) gdSay('⏸ Mission done. Training is paused so you can see the result.');
});
// Test hook (harmless for learners): lets automated checks read the state.
window.__pong = { get w() { return w; }, get ev() { return ev; }, get steps() { return steps; }, get training() { return training; }, get live() { return live; }, get playing() { return playing; }, get rally() { return rally; }, get streak() { return streak; } };
