// Level 21: Rediscovering gravity. (1) A tiny network sees only planet positions and learns how each path
// bends, so it can fly "ghost" planets forward. (2) A search over simple formulas for the pull at each
// distance puts the inverse-square law on top. (3) A telescope-noise slider shows how noisy data lets
// several wrong formulas fit just as well.
import { tutorialPage, el, button, slider, stat, seg, makeCanvas, pointerPos, LineChart, Loop, toast, beckon } from '../../assets/js/arcade.js';
import { rng } from '../../assets/js/nn.js';
import * as G from './gravity.js';

const GOAL = 0.02;           // mission 1: ghosts within 2% of the orbit size, 10 snapshots ahead
const TIE_GOAL = 3;          // mission 3: formulas that fit as well as the best
const SPEEDS = [8, 40];      // training steps per frame (×1, ×5), time-boxed
const TS = 0.8;              // sky time units per real second

const T = tutorialPage(21, {
  intro: 'Four planets circle a star. The AI only gets dots: where each planet was, ten times a second. Can it predict the sky, and can it find the law behind it?',
  setup: {
    why: 'Until now the goal was a good answer. Scientists want more: a <b>law</b>, a short formula a person can read, check and reuse. This level does what Newton did, but from data: predict first, then find the formula.',
    steps: [
      ['Only dots.', 'The AI is shown where each planet was, ten times a second. Nobody tells it about gravity.'],
      ['Learn to predict.', 'A small network learns how sharply paths bend at each spot. Ghost planets, flown by the network, show how well it predicts.'],
      ['Search for a law.', 'A network can predict but can’t state a rule. So a search tries simple formulas, like k / r², and scores how well each fits the dots.'],
      ['Add noise.', 'Real telescopes wobble. You will see how noisy measurements let wrong formulas fit just as well.'],
    ],
    note: 'In short: a network can predict without understanding; a formula search turns data into a law, if the data is clean enough.',
  },
  missions: [
    { concept: 'AI for science', title: 'Learn the sky from dots',
      html: '<p>The AI sees only dots: where each planet was, every tenth of a second. A small network learns how sharply each path bends at each spot.</p><p>Then it flies hollow <b>ghost</b> planets forward on its own. No physics is built in.</p>',
      try: `Press ▶ Train and let it run until the Ghost gap is under ${GOAL * 100}%.` },
    { concept: 'Discovering laws', title: 'Hunt for the formula',
      html: '<p>The network predicts well, but it can’t tell you a law. So a search tries simple formulas for “pull at distance r” and scores how well each one fits the dots.</p>',
      try: 'Press 🔎 Search formulas in Search for the law and see which law rises to the top.' },
    { concept: 'Noise and evidence', title: 'A wobbly telescope',
      html: '<p>Real measurements wobble. Pull is measured from <i>changes in changes</i> of position, so a wobble you can barely see becomes a big scatter.</p><p>Then several formulas fit equally well, and the data can no longer choose.</p>',
      try: `Drag the Telescope wobble slider up until Fit as well shows ${TIE_GOAL} or more.` },
  ],
});
const done = i => T.missions[i].classList.contains('done');
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const ACC = css('--accent') || '#FF6F91', MINT = '#5EE6C9', AMBER = '#FFB84D', INK = '#F6F1E7', GREY = '#8D90B8';
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const pct = (v, d = 1) => `${(v * 100).toFixed(d)}%`;

/* ---------- Data: true orbits + telescope noise ---------- */
const tracks = G.PLANETS.map(p => G.track(p)), normals = G.noiseTable(4000);
let sigma = 0, data = G.observe(tracks, sigma, normals);

/* =====================================================================
   Panel 1: the sky + the network that learns it
   ===================================================================== */
const OW = 480, OH = 480, SC = 118, CX = OW / 2, CY = OH / 2;
const sx = x => CX + x * SC, sy = y => CY - y * SC;
const kOf = c => Math.min(1.8, Math.max(1, c.logicalWidth / (c.clientWidth || c.logicalWidth)));
const ov = makeCanvas(OW, OH, { role: 'img', 'aria-label': 'The star and four planets. Small dots are the positions the AI was shown. Solid circles are the real planets, hollow rings are ghosts flown by the network. Tap to launch a test planet.' });
const stage = el('div', { class: 'stage tap' }, ov);
const sSteps = stat('Steps', '0'), sPull = stat('Pull miss', '–'), sGap = stat('Ghost gap', '–');
sPull.title = 'How far the learned pull (how sharply paths bend) is from the true one, on average.'; sGap.title = 'How far ghosts drift from the real planet after 10 snapshots (1 time unit), as a share of the orbit size.';
const trainBtn = button('▶ Train', () => (training ? stopTrain() : startTrain()));
const stepBtn = button('Step', () => { skyOn = true; stopTrain(); trainNow(100); evalNow(); }, 'ghost');
const resetBtn = button('Reset', () => { resetNet(); trainBtn.classList.add('beckon'); toast('A fresh network: it knows nothing again. Press ▶ Train'); }, 'ghost');
const speedSeg = seg(['×1', '×5'], i => { speed = i; }, 0); speedSeg.setAttribute('aria-label', 'Training speed');
const arrowSeg = seg(['Off', 'Learned', 'True'], i => { arrows = i; fieldDirty = true; }, 1); arrowSeg.setAttribute('aria-label', 'Pull arrows');
const skyCap = el('p', { class: 'cap', 'aria-live': 'polite' }, 'The sky waits for you. Press ▶ Train: the ghosts fly with the network, so at first they wander off.');
const chartBox = el('div');
T.main.append(el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'Watch the sky'), el('span', { class: 'pill' }, 'positions only')),
  el('div', { class: 'grid-a' },
    el('div', { class: 'col' }, stage,
      el('div', { class: 'legend' },
        el('span', {}, el('span', { class: 'dot', style: { background: GREY, width: '6px', height: '6px' } }), 'dots: what the AI sees'),
        el('span', {}, el('span', { class: 'dot', style: { background: INK } }), 'real planet'),
        el('span', {}, el('span', { class: 'ring' }), 'ghost (network’s guess)'))),
    el('div', { class: 'col' },
      el('div', { class: 'stat-row three' }, sSteps, sPull, sGap),
      el('p', { class: 'note small' }, 'Pull miss: how far the learned pull is from the true one. Ghost gap: how far a ghost drifts from its planet in 10 snapshots, as a share of the orbit. Lower is better for both.'),
      el('div', { class: 'controls' }, trainBtn, stepBtn, resetBtn),
      el('div', { class: 'speed' }, 'Speed', speedSeg),
      skyCap,
      el('div', { class: 'speed' }, 'Pull arrows', arrowSeg),
      el('p', { class: 'note small' }, 'Arrows show which way, and roughly how hard, paths bend at each spot: the network’s guess (Learned) or Newton’s law (True).'),
      el('p', { class: 'note', style: { margin: 0 } }, 'Each ghost starts where its planet is, then flies one lap using only the network’s pull. Tap the sky to launch a test planet anywhere.'))),
  el('div', { class: 'chart-head' }, el('h3', {}, 'Ghost gap'), el('span', { class: 'muted small' }, `% of the orbit, 10 snapshots ahead · lower is better · goal under ${GOAL * 100}%`)),
  chartBox));
const chart = new LineChart(chartBox, { xLabel: 'training →', series: [{ name: 'gap %', color: ACC }, { name: `goal ${GOAL * 100}%`, color: GREY }], yMin: 0, yMax: 20, height: 120, maxPoints: 400 });

let net, rTrain, steps = 0, training = false, speed = 0, hist, evalT = 0, lastGap = null, lastPull = null;
function resetNet(seed = 1 + Math.floor(Math.random() * 1000)) {
  stopTrain(); net = G.makeNet(seed); rTrain = rng(seed * 7 + 3); steps = 0;
  hist = [[], []]; evalNow(); fieldDirty = true; relaunchAll();
  skyCap.textContent = skyOn ? 'The ghosts fly with an untrained network, so they wander off. Press ▶ Train.' : 'The sky waits for you. Press ▶ Train: the ghosts fly with the network, so at first they wander off.';
}
function startTrain() { skyOn = true; trainBtn.classList.remove('beckon'); training = true; trainBtn.textContent = '⏸ Pause'; trainBtn.classList.add('active'); }
function stopTrain() { training = false; trainBtn.textContent = steps ? '▶ Keep training' : '▶ Train'; trainBtn.classList.remove('active'); }
const lrNow = () => Math.max(0.001, 0.01 * Math.pow(0.6, steps / 1000));
function trainNow(n) { G.trainSteps(net, data, n, rTrain, { lr: lrNow() }); steps += n; sSteps.set(steps.toLocaleString()); fieldDirty = true; }
function evalNow() {
  lastGap = G.aheadGap(net); lastPull = G.pullError(net, data);
  hist[0].push(Math.min(20, lastGap * 100)); hist[1].push(GOAL * 100);
  if (hist[0].length > 400) { hist[0].shift(); hist[1].shift(); }
  chart.set(0, hist[0]); chart.set(1, hist[1]);
  sGap.set(lastGap > 0.5 ? '> 50%' : pct(lastGap)); sPull.set(lastPull > 2 ? '> 200%' : pct(lastPull, 0));
  sGap.classList.toggle('hot', lastGap < GOAL);
  if (!steps) return;
  if (lastGap < GOAL) skyCap.innerHTML = `<b>Ghosts stay within ${pct(lastGap)}</b> of their planets after 10 snapshots. It learned to predict the sky from dots alone. Over a whole lap, small errors still add up.`;
  else if (lastGap < 0.1) skyCap.innerHTML = `Close: ghosts drift <b>${pct(lastGap)}</b> of an orbit in 10 snapshots. The arrows now point at the star.`;
  else skyCap.innerHTML = `Learning which way paths bend. Ghosts still drift <b>${pct(lastGap, 0)}</b> of an orbit in 10 snapshots.`;
  if (!done(0) && lastGap < GOAL) {
    toast(`Ghosts within ${pct(lastGap)} after ${steps.toLocaleString()} steps. Predicted from positions alone!`, 3600);
    T.complete(0);
  }
}

/* ---------- Animated sky ---------- */
let skyOn = false; // the sky stays still until the learner first presses Train, Step or taps it
let simT = 0, arrows = 1, fieldDirty = true, field = [];
const N_TRAIL = 70;
// Real planets move exactly on their orbits; ghosts are flown with the network's pull.
const bodies = G.PLANETS.map(p => ({ p, n: Math.sqrt(G.GM / (p.a * p.a * p.a)), ghost: null, flown: 0, trail: [] }));
const realState = (b, t) => G.orbitState({ ...b.p, m: b.p.m + b.n * t });
function relaunch(b) { b.ghost = realState(b, simT); b.flown = 0; b.trail = []; b.lost = false; }
function relaunchAll() { bodies.forEach(relaunch); if (test) { test.real = { ...test.real0 }; test.ghost = { ...test.real0 }; test.t = 0; test.rTrail = []; test.gTrail = []; } }
let test = null, tapHint = true, closeTip = false;
stage.addEventListener('pointerdown', e => {
  const q = pointerPos(ov, e), x = (q.x - CX) / SC, y = (CY - q.y) / SC, r = Math.hypot(x, y);
  if (r < 0.2 || r > 2.2) { toast(r < 0.2 ? 'Too close to the star: it would fall in.' : 'Too far out: tap inside the sky.'); return; }
  const v = Math.sqrt(G.GM / r), st = { x, y, vx: -y / r * v, vy: x / r * v };
  test = { real: { ...st }, real0: { ...st }, ghost: { ...st }, t: 0, life: G.period(r) * 1.1, rTrail: [], gTrail: [], r };
  tapHint = false; skyOn = true;
  if (r < 0.42 && steps >= 1000 && !closeTip) { closeTip = true; setTimeout(() => toast('Closer than any planet it watched: the network is guessing here. Watch the ghost.', 3800), 700); }
});
function stepSky(dt) {
  if (!skyOn) return;
  const h = dt * TS; simT += h;
  const acc = G.netAcc(net);
  for (const b of bodies) {
    if (!b.ghost) relaunch(b);
    if (!b.lost) {
      G.advance(b.ghost, h, acc, 4); b.flown += h;
      const r = Math.hypot(b.ghost.x, b.ghost.y);
      if (r > 3 || r < 0.08 || !Number.isFinite(r)) { b.lost = true; b.flown = Math.max(b.flown, G.period(b.p.a) - 0.6); }
      else { b.trail.push(b.ghost.x, b.ghost.y); if (b.trail.length > N_TRAIL * 2) b.trail.splice(0, 2); }
    } else b.flown += h;
    if (b.flown >= G.period(b.p.a)) relaunch(b);
  }
  if (test) {
    test.t += h;
    G.advance(test.real, h, G.trueAcc, 10); G.advance(test.ghost, h, acc, 4);
    test.rTrail.push(test.real.x, test.real.y); test.gTrail.push(test.ghost.x, test.ghost.y);
    if (test.rTrail.length > 400) { test.rTrail.splice(0, 2); test.gTrail.splice(0, 2); }
    if (test.t > test.life) test = null;
  }
}
function computeField() {
  fieldDirty = false; field = [];
  if (!arrows) return;
  const acc = arrows === 1 ? G.netAcc(net) : G.trueAcc;
  for (let i = -7; i <= 7; i++) for (let j = -7; j <= 7; j++) {
    const x = i * 0.27, y = j * 0.27, r = Math.hypot(x, y);
    if (r < 0.3 || r > 2.0) continue;
    const [ax, ay] = acc(x, y); field.push([x, y, ax, ay]);
  }
}
function arrow(g, x0, y0, x1, y1) {
  const a = Math.atan2(y1 - y0, x1 - x0), L = Math.hypot(x1 - x0, y1 - y0), hs = Math.min(5, L * 0.45);
  g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1);
  g.moveTo(x1, y1); g.lineTo(x1 - hs * Math.cos(a - 0.5), y1 - hs * Math.sin(a - 0.5));
  g.moveTo(x1, y1); g.lineTo(x1 - hs * Math.cos(a + 0.5), y1 - hs * Math.sin(a + 0.5)); g.stroke();
}
function trailPath(g, tr) { g.beginPath(); for (let i = 0; i < tr.length; i += 2) { const X = sx(tr[i]), Y = sy(tr[i + 1]); i ? g.lineTo(X, Y) : g.moveTo(X, Y); } g.stroke(); }
function drawSky() {
  const g = ov.ctx, k = kOf(ov);
  g.fillStyle = '#0a0c1c'; g.fillRect(0, 0, OW, OH);
  // pull arrows
  if (arrows && field.length) {
    g.strokeStyle = arrows === 1 ? 'rgba(255,111,145,.45)' : 'rgba(246,241,231,.35)'; g.lineWidth = 1.4;
    for (const [x, y, ax, ay] of field) {
      const m = Math.hypot(ax, ay); if (!(m > 1e-6)) continue;
      const L = Math.min(22, 7 + 6 * Math.log1p(m * 2));
      arrow(g, sx(x), sy(y), sx(x) + ax / m * L, sy(y) - ay / m * L);
    }
  }
  // observations (what the AI sees)
  data.obs.forEach((o, pi) => {
    g.fillStyle = G.PLANETS[pi].color; g.globalAlpha = 0.5;
    for (let i = 0; i < o.length; i += 2) { g.beginPath(); g.arc(sx(o[i]), sy(o[i + 1]), 1.7, 0, 7); g.fill(); }
  });
  g.globalAlpha = 1;
  // star
  const grd = g.createRadialGradient(CX, CY, 2, CX, CY, 26); grd.addColorStop(0, '#fff6d8'); grd.addColorStop(0.35, AMBER); grd.addColorStop(1, 'rgba(255,184,77,0)');
  g.fillStyle = grd; g.beginPath(); g.arc(CX, CY, 26, 0, 7); g.fill();
  // ghosts + real planets
  for (const b of bodies) {
    const c = b.p.color, R = realState(b, simT);
    g.strokeStyle = c; g.lineWidth = 2; g.setLineDash([4, 4]); g.globalAlpha = 0.8;
    if (b.trail.length > 2) trailPath(g, b.trail);
    g.setLineDash([]); g.globalAlpha = 1;
    if (!b.lost) {
      g.strokeStyle = 'rgba(246,241,231,.45)'; g.lineWidth = 1; g.beginPath(); g.moveTo(sx(R.x), sy(R.y)); g.lineTo(sx(b.ghost.x), sy(b.ghost.y)); g.stroke();
      g.strokeStyle = c; g.lineWidth = 2.5; g.beginPath(); g.arc(sx(b.ghost.x), sy(b.ghost.y), 8, 0, 7); g.stroke();
    }
    g.fillStyle = c; g.beginPath(); g.arc(sx(R.x), sy(R.y), 6.5, 0, 7); g.fill();
    g.strokeStyle = '#0a0c1c'; g.lineWidth = 1.5; g.stroke();
  }
  if (test) {
    const a = Math.min(1, (test.life - test.t) * 2);
    g.globalAlpha = a; g.strokeStyle = INK; g.lineWidth = 1.5; trailPath(g, test.rTrail);
    g.setLineDash([4, 4]); g.strokeStyle = ACC; g.lineWidth = 2; trailPath(g, test.gTrail); g.setLineDash([]);
    g.fillStyle = INK; g.beginPath(); g.arc(sx(test.real.x), sy(test.real.y), 6, 0, 7); g.fill();
    g.strokeStyle = ACC; g.lineWidth = 2.5; g.beginPath(); g.arc(sx(test.ghost.x), sy(test.ghost.y), 8, 0, 7); g.stroke();
    g.globalAlpha = 1;
  }
  g.font = `700 ${Math.round(12 * k)}px "Nunito Sans", sans-serif`; g.textBaseline = 'top'; g.fillStyle = 'rgba(246,241,231,.75)';
  g.textAlign = 'left'; g.fillText(steps ? `Network after ${steps.toLocaleString()} steps` : 'Network: untrained', 10, 8);
  g.textAlign = 'right'; g.fillText(arrows === 1 ? 'arrows: learned pull' : arrows === 2 ? 'arrows: true pull' : '', OW - 10, 8);
  if (!skyOn) {
    g.font = `800 ${Math.round(17 * k)}px "Nunito Sans", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    const txt = 'Press ▶ Train to start', w = g.measureText(txt).width + 28, h = 34 * k;
    g.fillStyle = 'rgba(10,12,28,.85)'; g.beginPath(); g.roundRect ? g.roundRect(OW / 2 - w / 2, OH - 22 - h, w, h, h / 2) : g.rect(OW / 2 - w / 2, OH - 22 - h, w, h); g.fill();
    g.fillStyle = INK; g.fillText(txt, OW / 2, OH - 22 - h / 2);
  } else if (tapHint) { g.textAlign = 'center'; g.textBaseline = 'bottom'; g.fillText('Tap the sky to launch a test planet', OW / 2, OH - 8); }
  g.textAlign = 'left';
}

/* =====================================================================
   Panel 2: search for the law (+ telescope noise)
   ===================================================================== */
const phone = matchMedia('(max-width: 560px)').matches;
const PW = phone ? 380 : 560, PH = phone ? 290 : 330;
const pv = makeCanvas(PW, PH, { role: 'img', 'aria-label': 'Scatter plot of measured pull toward the star against distance from the star, one dot per observation, with the curves of the best formulas.' });
const boardEl = el('ol', { class: 'board', 'aria-live': 'polite' });
const boardEmpty = el('p', { class: 'board-empty' }, `${G.FORMULAS.length} candidate formulas are waiting. Press 🔎 Search formulas to start.`);
const searchBtn = button('🔎 Search formulas', () => startSearch());
const sTies = stat('Fit as well', '–'), sK = stat('Best', '–'), sTried = stat('Tried', `0/${G.FORMULAS.length}`);
sTies.title = 'Formulas whose fit is within what noise alone could explain, compared with the best.';
const noiseS = slider({ label: 'Telescope wobble', min: 0, max: 0.01, step: 0.0005, value: 0, format: v => (v === 0 ? 'perfect' : `± ${(v * 100).toFixed(2)}% of an orbit`), oninput: v => setNoise(v) });
const guessS = slider({ label: 'Your guess: pull = k / rⁿ', min: 0, max: 4, step: 0.1, value: 1, format: v => `n = ${v.toFixed(1)}`, oninput: () => { guessOn = true; paintGuess(); } });
const guessCap = el('p', { class: 'note', style: { margin: 0 } }, 'Drag to fit a curve yourself (white).');
const lawCap = el('p', { class: 'cap', 'aria-live': 'polite' }, 'Each dot is one snapshot: how far the planet was from the star, and how hard its path bent toward it.');
T.main.append(T.gate(1, el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'Search for the law'), el('span', { class: 'pill' }, 'pull = k · f(r)')),
  el('div', { class: 'grid-a' },
    el('div', { class: 'col' }, el('div', { class: 'stage' }, pv), lawCap, T.gate(2, noiseS), guessS, guessCap),
    el('div', { class: 'col' },
      el('div', { class: 'stat-row three' }, sTried, sK, sTies),
      el('p', { class: 'note small' }, 'Tried: formulas scored so far. Best: the top formula, with its fitted k. Fit as well: how many formulas the data can’t tell apart from the best (1 means a clear winner).'),
      el('div', { class: 'controls' }, searchBtn),
      el('div', { class: 'board-key' }, el('span', {}, 'Bar = how much worse than the best'), el('span', {}, el('b', {}, '≈'), ' fits as well, given the noise')),
      boardEmpty, boardEl)))));
T.main.append(el('p', { class: 'credit' }, 'How it works: the planets are simulated with Newton’s law (pull = 1/r²), then only their positions are kept. The network has 2 inputs (x, y), three layers of 16 neurons and 2 outputs (the bend), trained with Adam. The search fits k for each formula by least squares. The “≈ as good” rule: within two standard deviations of what pure noise would change the fit. All in your browser.'));

let rows = [], tried = 0, searching = false, searchT = 0, searched = false, guessOn = false, guessRow = null, guessTip = false, wrongTip = false, newIx = -1;
const tieRule = n => 1 + 2 * Math.sqrt(2 / n);
function rankTried() {
  const list = G.FORMULAS.slice(0, tried);
  rows = list.length ? G.rank(data.R, data.P, list) : [];
  if (rows.length) { const tol = tieRule(data.R.length); rows.forEach(r => { r.tie = r.ratio < tol; }); }
}
function startSearch() {
  if (searching) return;
  searching = true; tried = 0; searchT = 0; rows = []; searchBtn.disabled = true; searchBtn.textContent = '🔎 Searching…';
  lawCap.textContent = 'Trying formulas, simplest first. Each one gets its best k, then a score for how far it misses the dots.';
  paintBoard();
}
function searchTick(dt) {
  searchT += dt;
  if (searchT < (reduced ? 0.12 : 0.22)) return;
  searchT = 0; tried++; newIx = tried - 1; rankTried(); paintBoard();
  if (tried >= G.FORMULAS.length) finishSearch();
}
function finishSearch() {
  searching = false; searched = true; searchBtn.disabled = false; searchBtn.textContent = '🔎 Search again';
  const top = rows[0];
  if (top.fm.id === G.WINNER && countTies() <= 1) {
    lawCap.innerHTML = `<b>Winner: pull = ${top.k.toFixed(2)} / r²</b>. Twice as far, a quarter of the pull. That is Newton’s inverse-square law, found from positions alone.`;
    if (!done(1)) { toast('k / r² wins: the inverse-square law, rediscovered!', 3600); T.complete(1); }
  } else if (top.fm.id === G.WINNER) {
    lawCap.innerHTML = `k / r² is on top, but ${countTies()} formulas fit about as well. The noisy data can’t pick a clear winner.`;
    if (!done(1)) { toast('k / r² comes first. Lower the wobble to see how clearly it wins.', 3600); T.complete(1); }
  } else lawCap.innerHTML = `With this much wobble, <b>${top.fm.label}</b> came first, a wrong law. Lower the telescope wobble and search again.`;
  checkTies();
}
const countTies = () => rows.filter(r => r.tie).length;
function setNoise(v) {
  sigma = v; data = G.observe(tracks, sigma, normals);
  if (!searching) { tried = G.FORMULAS.length; rankTried(); paintBoard(); checkTies(); }
  else rankTried();
  paintGuess();
}
function checkTies() {
  const n = countTies(), top = rows[0];
  if (!rows.length) return;
  sTies.set(String(n)); sTies.classList.toggle('warn', n >= TIE_GOAL);
  if (!searching && sigma > 0) {
    if (n >= TIE_GOAL) lawCap.innerHTML = `<b>${n} formulas fit as well as the best.</b> The wobble hides the difference between them, so the evidence can’t choose. ${top.fm.id === G.WINNER ? '' : `Now ${top.fm.label} even sneaks into first place.`}`;
    else if (n === 2) lawCap.innerHTML = 'One rival already fits as well as k / r². More wobble blurs the rest.';
    else lawCap.innerHTML = `k / r² still wins clearly. Pull is a change of a change of position, so even this small wobble scatters the dots.`;
  } else if (!searching && sigma === 0 && top.fm.id === G.WINNER) lawCap.innerHTML = `<b>Winner: pull = ${top.k.toFixed(2)} / r²</b>, by a mile. Twice as far, a quarter of the pull: Newton’s inverse-square law, found from positions alone.`;
  if (sigma > 0 && n >= TIE_GOAL && !done(2)) {
    toast(`${n} formulas now fit equally well. Noisy data is weak evidence.`, 3600); T.complete(2);
  }
  if (sigma > 0 && top.fm.id !== G.WINNER && !wrongTip) { wrongTip = true; setTimeout(() => toast(`Too much noise: a wrong law (${top.fm.label}) now scores best!`, 3600), 1200); }
}
function paintBoard() {
  sTried.set(`${tried}/${G.FORMULAS.length}`);
  boardEmpty.hidden = rows.length > 0;
  if (!rows.length) { boardEl.replaceChildren(); sK.set('–'); sTies.set('–'); return; }
  const top = rows[0]; sK.set(top.fm.label.replace(/^k/, top.k.toFixed(2)));
  sK.classList.toggle('hot', top.fm.id === G.WINNER && sigma === 0);
  const show = rows.slice(0, phone ? 6 : 8), maxL = Math.log10(Math.max(10, rows.at(-1).ratio));
  const items = show.map((r, i) => {
    const w = r.ratio <= 1.0000001 ? 3 : Math.max(3, Math.min(100, 100 * Math.log10(r.ratio) / maxL + 3));
    const sc = i === 0 ? 'best' : r.tie ? `≈ ×${r.ratio.toFixed(3)}` : r.ratio < 10 ? `×${r.ratio.toFixed(2)}` : `×${Math.round(r.ratio).toLocaleString()}`;
    return el('li', { class: [i === 0 ? 'best' : '', r.tie && i ? 'tie' : '', G.FORMULAS.indexOf(r.fm) === newIx && searching ? 'new' : ''].join(' ') },
      el('span', { class: 'rk' }, `${i + 1}`), el('span', { class: 'fx' }, r.fm.label),
      el('span', { class: 'bt' }, el('span', { class: 'bf', style: { width: `${w}%` } })), el('span', { class: 'sc' }, sc));
  });
  if (rows.length > show.length) items.push(el('li', { class: 'more' }, `+ ${rows.length - show.length} more formulas`));
  boardEl.replaceChildren(...items);
  if (!searching) checkTies();
}
function paintGuess() {
  const n = guessS.value, fm = { id: 'guess', label: `k / r^${n}`, f: r => Math.pow(r, -n) };
  const f = G.fit(fm, data.R, data.P), all = G.rank(data.R, data.P);
  const ratio = f.sse / Math.max(all[0].sse, 1e-12), place = all.filter(r => r.sse < f.sse - 1e-12).length + 1;
  guessRow = { fm, k: f.k };
  if (!guessOn) return;
  guessCap.innerHTML = ratio < tieRule(data.R.length) ? `Your curve fits <b>as well as the best formula</b> (k = ${f.k.toFixed(2)}).` : `Your curve would rank <b>#${place}</b> of ${all.length + 1}: ×${ratio < 10 ? ratio.toFixed(2) : Math.round(ratio).toLocaleString()} worse than the best.`;
  if (Math.abs(n - 2) < 0.05 && sigma < 0.002 && !guessTip) { guessTip = true; toast('n = 2: the inverse-square law. Newton published it in 1687.', 3400); }
}
function drawPlot() {
  const g = pv.ctx, k = kOf(pv);
  const pad = { l: 44 * Math.min(k, 1.3), r: 12, t: 14, b: 34 * Math.min(k, 1.3) };
  const x0 = 0.4, x1 = 1.85;
  const ys = data.P.slice().sort((a, b) => a - b), q = p => ys[Math.floor(p * (ys.length - 1))];
  const y0 = Math.min(0, q(0.02)), y1 = Math.max(4.5, q(0.98));
  const X = v => pad.l + (PW - pad.l - pad.r) * (v - x0) / (x1 - x0), Y = v => PH - pad.b - (PH - pad.t - pad.b) * (v - y0) / (y1 - y0);
  g.fillStyle = '#0a0c1c'; g.fillRect(0, 0, PW, PH);
  g.font = `600 ${Math.round(11 * k)}px "JetBrains Mono", monospace`; g.fillStyle = GREY; g.strokeStyle = 'rgba(255,255,255,.07)'; g.lineWidth = 1;
  const yStep = y1 - y0 > 9 ? 4 : y1 - y0 > 5 ? 2 : 1;
  g.textAlign = 'right'; g.textBaseline = 'middle';
  for (let v = Math.ceil(y0 / yStep) * yStep; v <= y1; v += yStep) { g.beginPath(); g.moveTo(pad.l, Y(v)); g.lineTo(PW - pad.r, Y(v)); g.stroke(); g.fillText(String(v), pad.l - 5, Y(v)); }
  g.textAlign = 'center'; g.textBaseline = 'top';
  for (const v of [0.5, 1, 1.5]) { g.beginPath(); g.moveTo(X(v), pad.t); g.lineTo(X(v), PH - pad.b); g.stroke(); g.fillText(String(v), X(v), PH - pad.b + 4); }
  g.fillStyle = 'rgba(246,241,231,.75)'; g.font = `700 ${Math.round(11 * k)}px "Nunito Sans", sans-serif`;
  g.textAlign = 'right'; g.textBaseline = 'bottom'; g.fillText('distance from star r →', PW - pad.r, PH - 2);
  g.textAlign = 'left'; g.textBaseline = 'top'; g.fillText('↑ pull toward star', pad.l + 6, pad.t);
  g.save(); g.beginPath(); g.rect(pad.l, pad.t, PW - pad.l - pad.r, PH - pad.t - pad.b); g.clip();
  // dots
  for (let i = 0; i < data.R.length; i++) {
    g.fillStyle = G.PLANETS[data.who[i]].color; g.globalAlpha = 0.65;
    g.beginPath(); g.arc(X(data.R[i]), Y(Math.min(y1 + 1, Math.max(y0 - 1, data.P[i]))), 2.4, 0, 7); g.fill();
  }
  g.globalAlpha = 1;
  const curve = (fm, kk, col, w, dash) => {
    g.strokeStyle = col; g.lineWidth = w; g.setLineDash(dash || []); g.beginPath();
    for (let j = 0; j <= 80; j++) { const r = x0 + (x1 - x0) * j / 80, v = kk * fm.f(r); const yy = Y(Math.max(y0 - 2, Math.min(y1 + 2, v))); j ? g.lineTo(X(r), yy) : g.moveTo(X(r), yy); }
    g.stroke(); g.setLineDash([]);
  };
  if (rows.length) {
    for (let i = Math.min(2, rows.length - 1); i >= 1; i--) curve(rows[i].fm, rows[i].k, rows[i].tie ? AMBER : GREY, 1.8, [5, 4]);
    if (searching && newIx >= 0) { const cur = rows.find(r => r.fm === G.FORMULAS[newIx]); if (cur && cur !== rows[0]) curve(cur.fm, cur.k, INK, 2, [2, 3]); }
    curve(rows[0].fm, rows[0].k, ACC, 3);
  }
  if (guessOn && guessRow) curve(guessRow.fm, guessRow.k, 'rgba(246,241,231,.9)', 2);
  g.restore();
  if (rows.length) {
    g.font = `700 ${Math.round(12 * k)}px "JetBrains Mono", monospace`; g.textAlign = 'right'; g.textBaseline = 'top';
    g.fillStyle = ACC; g.fillText(`best: ${rows[0].fm.label}`, PW - pad.r - 4, pad.t + 2);
    if (searching && newIx >= 0) { g.fillStyle = INK; g.fillText(`trying: ${G.FORMULAS[newIx].label}`, PW - pad.r - 4, pad.t + 4 + 15 * k); }
  }
  g.textAlign = 'left';
}

/* =====================================================================
   Main loop
   ===================================================================== */
resetNet(1);
trainBtn.classList.add('beckon'); // no auto-start: the sky and training wait for ▶ Train
// When a mission completes, training pauses so the result stays put (owner request). The sky keeps turning:
// it shows what the paused network predicts, and nothing in it learns.
T.onComplete(() => {
  if (!training) return;
  stopTrain();
  skyCap.innerHTML += ' <b>Training paused</b> so you can see the result. Press ▶ Keep training to go on.';
});
// Missions 2 and 3 start with the learner's own press or drag: the search waits for its button, the wobble for its slider.
T.onStage(st => {
  if (st === 1 && !searched && !searching) beckon(searchBtn);
  if (st === 2 && sigma === 0) {
    beckon(noiseS);
    if (!searching) lawCap.innerHTML += ' Real telescopes wobble: <b>drag the Telescope wobble slider</b> to see what that does.';
  }
});
const loop = new Loop(dt => {
  if (training) {
    const t0 = performance.now(), n = SPEEDS[speed];
    let did = 0; while (did < n && performance.now() - t0 < 9) { trainNow(4); did += 4; }
    evalT += dt; if (evalT > 0.35) { evalT = 0; evalNow(); }
  }
  if (searching) searchTick(dt);
  if (fieldDirty && (!training || Math.random() < 0.15)) computeField();
  stepSky(dt);
  drawSky(); drawPlot();
});
loop.start();
document.addEventListener('visibilitychange', () => { if (document.hidden) loop.stop(); else loop.start(); });

window.__grav = {
  get steps() { return steps; }, get gap() { return lastGap; }, get pull() { return lastPull; }, get rows() { return rows; },
  get sigma() { return sigma; }, get searching() { return searching; }, get test() { return test; },
  ties: countTies, trainNow, evalNow, startTrain, stopTrain, setNoise,
};
