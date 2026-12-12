// Level 3: Evolving Flappy Bird. Fifty copies of Level 2's network fly at once; a score alone (no backprop) improves them.
import { tutorialPage, el, button, slider, toggle, seg, stat, makeCanvas, LineChart, Loop, toast, beckon } from '../../assets/js/arcade.js';
import { rng } from '../../assets/js/nn.js';
import * as F from './flappy.js';

const { W, H, GROUND, BIRD_X, R, PIPE_W, POP, HIDDEN } = F;
const MINT = '#5EE6C9', PINK = '#FF6F91', SKY = '#6FB7FF', INK = '#F6F1E7';
const GOAL_1 = 10, GOAL_3 = 30;        // pipes needed for missions 1/2 and 3
const SPEEDS = [1, 2, 5, 20];

const T = tutorialPage(3, {
  intro: 'Fifty birds, each with its own random brain. Nobody tells them how to fly. The furthest flyers get to have copies, and the flock gets better.',
  missions: [
    { concept: 'Evolutionary optimisation', title: 'Survival of the flappiest',
      html: '<p>Each bird’s brain starts with random weights. When the whole flock has crashed, the furthest flyers are copied, with small random changes called <b>mutations</b>, into the next generation.</p>',
      try: `Press ▶ Evolve and watch the flock until a bird clears ${GOAL_1} pipes. Speed ×5 makes it quicker.` },
    { concept: 'Swarm optimisation', title: 'Follow the leader',
      html: '<p>A <b>swarm</b> works differently. Nobody is copied. Each bird drifts toward its own best settings and toward the best settings any bird has found: the ★ on the map.</p>',
      try: `Flip the Swarm mode switch on, then watch until a bird gets past ${GOAL_1} pipes.` },
    { concept: 'Optimisation as separate from learning', title: 'No teacher, just a score',
      html: '<p>These brains are Level 2’s network. Try backprop and nothing happens: it needs a right answer for every flap to measure an error, and the game only gives a score at the end. Trying settings and keeping the best still works.</p><p>Could backprop copy the best bird instead? Yes: treat its flaps as the right answers, like the Level 1 neuron copying a perfect Pong player. But a copy can only fly as well as its teacher, and that teacher still had to be found by trying and keeping the best.</p>',
      try: `Press “Try backpropagation” under The leader’s brain, then breed a champion that clears ${GOAL_3} pipes.` },
  ],
});

let accent;
const getAccent = () => accent || (accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#FFB84D');

/* ---------- State ---------- */
let swarmMode = false, runSeed = 1, gen = 1, speed = 1, running = false;
let sigma = 0.4, pull = 1.5;
let r, genomes, swarm, game, champIdx = -1;
let bestEver = 0, genBest = 0, bpTried = false, climbArmed = true; // climbArmed: false right after a reset to 15, until a bird climbs up from below 30 again
const race = { evo: null, swarm: null };   // generations needed to reach GOAL_1 since the last reset, per mode
let mapPrev = null, mapNext = null, mapT = 1, mapStar = null, mapStarPrev = null, mapFit = [];
let acc = 0, pauseT = 0;

/* ---------- Stage panel ---------- */
const world = makeCanvas(W, H, { role: 'img', 'aria-label': 'Flappy Bird world. Fifty birds fly right through gaps in the pipes. The gold-ringed bird flies the best settings found so far.' });
const overlay = el('div', { class: 'overlay', 'aria-live': 'polite' });
const sGen = stat('Generation', '1'), sAlive = stat('Alive', String(POP)), sPipes = stat('Pipes', '0'), sBest = stat('Best ever', '0');
const goBtn = button('▶ Evolve', () => (running ? pause() : play()));
const skipBtn = button('Next generation', () => { if (!running) play(); endGeneration(true); }, 'ghost');
const resetBtn = button('Reset', () => { pause(); resetRun(); hint('Fresh random birds. Press ▶ Evolve'); }, 'ghost');
const speedSeg = seg(SPEEDS.map(s => `×${s}`), i => { speed = SPEEDS[i]; }, SPEEDS.indexOf(speed));
speedSeg.setAttribute('aria-label', 'Simulation speed');
const modeSwitch = toggle('Swarm mode', on => setMode(on));
T.main.append(el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'The flock'), T.gate(1, modeSwitch)),
  el('div', { class: 'stage flappy-stage' }, world, overlay),
  el('div', { class: 'legend', 'aria-hidden': 'true' },
    el('span', {}, el('i', { style: { color: 'var(--accent)' } }, '◎'), ' gold ring: the best settings so far'),
    el('span', {}, el('i', { style: { color: INK } }, '┄'), ' dashed line: where the leader is aiming')),
  el('div', { class: 'stat-row', style: { marginTop: '12px' } }, sGen, sAlive, sPipes, sBest),
  el('div', { class: 'controls', style: { marginTop: '12px' } }, goBtn, skipBtn, resetBtn),
  el('div', { class: 'speed-row' }, el('span', { class: 'note' }, 'Speed'), speedSeg),
  el('p', { class: 'note', style: { margin: '6px 0 0' } }, 'Speed only fast-forwards time. The birds learn the same way at every speed.')));

/* ---------- Progress panel ---------- */
const chartBox = el('div');
const sigmaSlider = slider({ label: 'Mutation size', min: 0.05, max: 1.5, step: 0.05, value: sigma, format: v => v.toFixed(2), oninput: v => { sigma = v; } });
const pullSlider = slider({ label: 'Pull toward the best', min: 0.2, max: 2.5, step: 0.1, value: pull, format: v => v.toFixed(1), oninput: v => { pull = v; } });
const raceEvo = el('td', {}, '–'), raceSwarm = el('td', {}, '–');
T.main.append(el('section', { class: 'panel' },
  el('h3', {}, 'Generation by generation'),
  chartBox,
  el('div', { class: 'grid-2', style: { marginTop: '12px' } },
    el('div', { class: 'opt-box' }, sigmaSlider, pullSlider, el('p', { class: 'note opt-note' })),
    T.gate(1, el('div', {},
      el('table', { class: 'data race' },
        el('thead', {}, el('tr', {}, el('th', {}, `Race to ${GOAL_1} pipes`), el('th', {}, 'Generations'))),
        el('tbody', {}, el('tr', {}, el('td', {}, '🧬 Evolution'), raceEvo), el('tr', {}, el('td', {}, '🐝 Swarm'), raceSwarm))),
      el('p', { class: 'note', style: { marginTop: '8px' } }, 'Switching mode starts fresh random birds, so the race is fair.'))))));
const chart = new LineChart(chartBox, { series: [{ name: 'best bird: pipes cleared (higher is better)', color: getAccent() }, { name: 'flock average', color: SKY }], yMin: 0, height: 140, maxPoints: 200, xLabel: 'generation →' });
const optNote = T.main.querySelector('.opt-note');

/* ---------- Settings map + brain panel ---------- */
const MW = 340, MH = 230;
const map = makeCanvas(MW, MH, { role: 'img', 'aria-label': 'Settings map. Each dot is one bird’s 25 weights squashed onto a flat map. Brighter dots flew further. The star marks the best settings so far.' });
const BW = 340, BH = 230;
const brain = makeCanvas(BW, BH, { role: 'img', 'aria-label': 'The leading bird’s brain: two inputs (how far the gap is above or below, and its speed), six hidden neurons, and one output that decides whether to flap.' });
const bpSwitch = button('Try backpropagation', () => { paintBp(true); bpBounce(); }, 'ghost');
const bpPill = el('span', { class: 'pill' }, 'Same network as Level 2');
const sGrad = stat('Gradient steps', '0'), sTuned = stat('Weights set by', 'score');
T.main.append(T.gate(1, el('section', { class: 'panel' },
  el('div', { class: 'grid-2' },
    el('div', {},
      el('h3', {}, 'The settings map'),
      el('div', { class: 'canvas-box' }, map),
      el('div', { class: 'legend', 'aria-hidden': 'true' },
        el('span', {}, el('i', { style: { color: 'var(--accent)' } }, '★'), ' best settings so far'),
        el('span', {}, el('i', { style: { color: INK } }, '●'), ' one bird; close dots = similar brains; bright = flew far'),
        el('span', { class: 'swarm-only' }, el('i', { style: { color: SKY } }, '╱'), ' drift toward ★'))),
    T.gate(2, el('div', {},
      el('h3', {}, 'The leader’s brain'),
      el('div', { class: 'canvas-box' }, brain),
      el('div', { class: 'legend', 'aria-hidden': 'true' },
        el('span', {}, el('i', { style: { color: MINT } }, '╱'), ' weight that adds'),
        el('span', {}, el('i', { style: { color: PINK } }, '╱'), ' weight that subtracts'),
        el('span', {}, el('i', { style: { color: INK } }, '●'), ' brighter = more active')),
      el('div', { class: 'bp-row' }, bpSwitch, bpPill),
      el('div', { class: 'stat-row' }, sGrad, sTuned)))))));
T.main.append(el('p', { class: 'credit' }, `Each brain: 2 inputs, ${HIDDEN} tanh hidden neurons and a sigmoid output (flap if over 50%), built with Level 2’s code. All birds in a generation fly the same course. Evolution keeps the top 4 and mutates copies of the top 10; the swarm is particle swarm optimisation. Everything runs in your browser.`));

/* ---------- Population ---------- */
const swarmEls = [...document.querySelectorAll('.swarm-only')];
function resetRun(msg) {
  runSeed++; gen = 1; bestEver = 0; r = rng(runSeed * 31 + 7);
  race[swarmMode ? 'swarm' : 'evo'] = null;
  genomes = Array.from({ length: POP }, (_, i) => F.newGenome(runSeed * 1000 + i + 1));
  swarm = swarmMode ? new F.Swarm(POP, runSeed) : null; if (swarm) genomes = swarm.x;
  champIdx = -1; mapPrev = mapNext = null; mapStar = mapStarPrev = null; mapFit = [];
  chart.reset(); chart.push([0, 0]); startGeneration(); paintRace(); paintMode();
  if (msg) flash(msg, 1300);
}
function startGeneration() {
  const list = genomes.slice();
  if (swarm && Number.isFinite(swarm.gf)) { list.push(swarm.gb); champIdx = POP; }
  game = new F.Game(list, runSeed * 100003 + gen * 17);
  genBest = 0; sGen.set(String(gen)); sAlive.set(String(game.alive)); sPipes.set('0');
  projectMap();
}
function endGeneration(skipped) {
  const pipes = game.birds.map(b => b.pipes), best = Math.max(...pipes), avg = pipes.slice(0, POP).reduce((a, b) => a + b, 0) / POP;
  chart.push([best, avg]);
  mapFit = game.birds.slice(0, POP).map(b => b.fit);
  if (swarm) { swarm.update(mapFit, { pull }); genomes = swarm.x; }
  else { const ev = F.evolve(game.birds, r, sigma); genomes = ev.genomes; champIdx = 0; }
  flash(`Generation ${gen}: best ${best} pipe${best === 1 ? '' : 's'}${skipped ? ' (skipped)' : ''}`, 1100);
  gen++; startGeneration(); pauseT = speed > 2 ? 0.15 : 0.5;
}
function setMode(on) {
  swarmMode = on;
  resetRun(on ? '🐝 Swarm mode: 50 fresh birds' : '🧬 Evolution mode: 50 fresh birds');
  if (!running) play();
}
function paintMode() {
  sigmaSlider.hidden = swarmMode; pullSlider.hidden = !swarmMode;
  swarmEls.forEach(e => { e.hidden = !swarmMode; });
  optNote.textContent = swarmMode
    ? 'Swarm: every bird keeps flying, but its weights drift toward its own best and the flock’s best (★). Higher pull = faster, but they may all bunch up too soon.'
    : 'Evolution: the top 4 birds pass on unchanged; the rest are mutated copies of the top 10. Bigger mutations explore more but break good brains more often.';
}
function paintRace() {
  raceEvo.textContent = race.evo ? `${race.evo}` : swarmMode ? '–' : 'racing…';
  raceSwarm.textContent = race.swarm ? `${race.swarm}` : swarmMode ? 'racing…' : '–';
}

/* ---------- Missions ---------- */
const done = i => T.missions[i].classList.contains('done');
function onScore(s) {
  if (!climbArmed) { if (s < GOAL_3) climbArmed = true; else return; }
  if (s > bestEver) {
    bestEver = s; sBest.set(String(s));
    if (s >= 15 && s % 5 === 0 && s !== GOAL_3) toast(`New record: ${s} pipes!`);
  }
  if (s >= GOAL_1) {
    const k = swarmMode ? 'swarm' : 'evo';
    if (!race[k]) { race[k] = gen; paintRace(); }
    if (!swarmMode && !done(0)) { toast(`Generation ${gen} cleared ${GOAL_1} pipes. Nobody taught it: copying the best did.`, 3200); T.complete(0); }
    if (swarmMode && !done(1)) { toast(`The swarm got there in ${gen} generation${gen > 1 ? 's' : ''}, with no copying at all.`, 3200); T.complete(1); }
  }
  if (s >= GOAL_3 && bpTried && T.stage() >= 2 && !done(2)) { toast(`${s} pipes with 0 gradient steps. A score was enough.`, 3400); T.complete(2); }
}
let bpT;
function bpBounce() {
  if (T.stage() >= 2) bpTried = true;
  // Start the climb to 30 from a visible point, so the learner watches the score alone do the work.
  if (bpTried && !done(2) && bestEver > 20) { bestEver = 15; climbArmed = false; sBest.set('15'); setTimeout(() => toast('Best reset to 15. Watch the score alone take it back to 30.', 3000), 6400); }
  toast('Backprop needs a right answer for every flap to measure its error. Flappy only gives a score at the end, so it has nothing to learn from: 0 gradient steps. Copying the best bird would only match it, never beat it. Evolution carries on.', 6000);
  if (T.stage() === 2 && !done(2) && !running) { clearTimeout(flashT); overlay.textContent = ''; play(); } // the flip starts mission 3's climb
}
// A button, not a switch (owner request: a switch that stays on and does nothing felt dead). Pressing it tries
// backprop once: there is no right answer to measure an error against, so Gradient steps stays 0, and the
// mission's climb to 30 starts from there.
function paintBp(tried) {
  bpPill.textContent = tried ? 'Nothing to learn from: no right answers, just a score' : 'Same network as Level 2';
  bpPill.classList.toggle('warn', tried);
  bpSwitch.textContent = tried ? '↻ Try backpropagation again' : 'Try backpropagation';
}

/* ---------- Play / pause ---------- */
function play() {
  if (goBtn.classList.contains('beckon')) { goBtn.classList.remove('beckon'); if (gen === 1) flash('Generation 1: random brains', 1400); else overlay.textContent = ''; }
  else if (overlay.textContent.startsWith('Paused so')) overlay.textContent = '';
  running = true; goBtn.textContent = '⏸ Pause'; goBtn.classList.add('active'); }
function pause() { running = false; goBtn.textContent = '▶ Evolve'; goBtn.classList.remove('active'); }
let flashT;
function hint(msg) { clearTimeout(flashT); overlay.textContent = msg; goBtn.classList.add('beckon'); } // stays until ▶ Evolve is pressed
function flash(msg, ms = 1000) { overlay.textContent = msg; clearTimeout(flashT); flashT = setTimeout(() => { overlay.textContent = ''; }, ms); }

/* ---------- Drawing: world ---------- */
function leader() {
  if (champIdx >= 0 && game.birds[champIdx]?.alive) return game.birds[champIdx];
  return game.birds.find(b => b.alive) || null;
}
function drawWorld() {
  const g = world.ctx, a = getAccent();
  const sky = g.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, '#141838'); sky.addColorStop(1, '#0a0c1c');
  g.fillStyle = sky; g.fillRect(0, 0, W, H);
  // pipes
  for (const p of game.pipes) {
    const top = p.gap - p.size / 2, bot = p.gap + p.size / 2;
    g.fillStyle = a; g.globalAlpha = 0.9;
    roundRect(g, p.x, -10, PIPE_W, top + 10, 8); roundRect(g, p.x, bot, PIPE_W, GROUND - bot + 10, 8);
    g.globalAlpha = 1; g.fillStyle = 'rgba(0,0,0,.25)';
    g.fillRect(p.x - 4, top - 14, PIPE_W + 8, 14); g.fillRect(p.x - 4, bot, PIPE_W + 8, 14);
    g.fillStyle = a; g.fillRect(p.x - 4, top - 14, PIPE_W + 8, 12); g.fillRect(p.x - 4, bot + 2, PIPE_W + 8, 12);
  }
  // ground
  g.fillStyle = '#232750'; g.fillRect(0, GROUND, W, H - GROUND);
  g.fillStyle = '#3A4080'; const off = (game.t * F.SPEED) % 24;
  for (let x = -off; x < W; x += 24) g.fillRect(x, GROUND, 12, 4);
  // the leader's view: a dashed line to the centre of the gap it is aiming for
  const L = leader(), np = game.nextPipe();
  if (L) {
    g.save(); g.setLineDash([4, 4]); g.strokeStyle = 'rgba(246,241,231,.5)'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(BIRD_X, L.y); g.lineTo(np.x + PIPE_W / 2, np.gap); g.stroke(); g.restore();
    g.fillStyle = INK; g.beginPath(); g.arc(np.x + PIPE_W / 2, np.gap, 3, 0, 7); g.fill();
  }
  // birds (dead ones are not drawn); the champion last, on top
  for (const b of game.birds) if (b.alive && b.i !== champIdx) bird(g, b, 'rgba(246,241,231,.55)', false);
  if (champIdx >= 0 && game.birds[champIdx]?.alive) bird(g, game.birds[champIdx], a, true);
  // score
  g.fillStyle = INK; g.font = '600 34px Fredoka, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'top';
  g.lineWidth = 5; g.strokeStyle = '#0a0c1c'; g.lineJoin = 'round'; g.strokeText(String(game.score), W / 2, 12);
  g.fillText(String(game.score), W / 2, 12);
  g.font = '700 14px "Nunito Sans", sans-serif'; g.fillStyle = '#C9CBE0'; g.textAlign = 'left';
  g.fillText(`${game.alive} alive`, 10, GROUND + 10);
  g.textAlign = 'right'; g.fillText(swarmMode ? '🐝 swarm' : '🧬 evolution', W - 10, GROUND + 10);
}
function bird(g, b, color, champ) {
  const tilt = Math.max(-0.5, Math.min(1.1, b.vy / 500));
  g.save(); g.translate(BIRD_X, b.y); g.rotate(tilt);
  if (champ) { g.strokeStyle = color; g.lineWidth = 3; g.beginPath(); g.arc(0, 0, R + 5, 0, 7); g.stroke(); }
  g.fillStyle = color; g.beginPath(); g.ellipse(0, 0, R + 1, R, 0, 0, 7); g.fill();
  g.fillStyle = champ ? '#1a1030' : 'rgba(10,12,28,.8)';
  g.beginPath(); g.ellipse(-3, b.flap > 0 ? -5 : 3, 6, 3.5, b.flap > 0 ? -0.6 : 0.4, 0, 7); g.fill(); // wing
  g.fillStyle = '#fff'; g.beginPath(); g.arc(5, -4, 3.6, 0, 7); g.fill();
  g.fillStyle = '#0a0c1c'; g.beginPath(); g.arc(6, -4, 1.7, 0, 7); g.fill();
  g.fillStyle = PINK; g.beginPath(); g.moveTo(R - 1, 0); g.lineTo(R + 7, 2); g.lineTo(R - 1, 5); g.fill();
  g.restore();
}
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); g.fill(); }

/* ---------- Drawing: settings map ---------- */
// Two fixed random directions through the 25-number weight space give each bird a spot on a flat map.
const DIM = genomeLength();
function genomeLength() { return F.newGenome(1).length; }
const proj = (() => {
  const q = rng(4242), u = Array.from({ length: DIM }, () => q.normal()), v = Array.from({ length: DIM }, () => q.normal());
  const nu = Math.hypot(...u); u.forEach((x, i) => { u[i] = x / nu; });
  const d = u.reduce((s, x, i) => s + x * v[i], 0); v.forEach((x, i) => { v[i] = x - d * u[i]; });
  const nv = Math.hypot(...v); v.forEach((x, i) => { v[i] = x / nv; });
  return gnm => { let a = 0, b = 0; for (let i = 0; i < DIM; i++) { a += gnm[i] * u[i]; b += gnm[i] * v[i]; } return [a, b]; };
})();
let view = { cx: 0, cy: 0, s: 0.01 };
function projectMap() {
  const pts = genomes.map(proj);
  const star = swarm ? (Number.isFinite(swarm.gf) ? proj(swarm.gb) : null) : champIdx >= 0 ? proj(genomes[0]) : null;
  mapPrev = mapNext && mapNext.length === pts.length ? mapCurrent() : pts;
  mapStarPrev = mapStar; mapNext = pts; mapStar = star; mapT = 0;
  const all = star ? [...pts, star] : pts;
  const cx = all.reduce((s, p) => s + p[0], 0) / all.length, cy = all.reduce((s, p) => s + p[1], 0) / all.length;
  const ex = Math.max(0.1, ...all.map(p => Math.abs(p[0] - cx))), ey = Math.max(0.1, ...all.map(p => Math.abs(p[1] - cy)));
  view.target = { cx, cy, s: Math.max(ex / (MW / 2 - 18), ey / (MH / 2 - 26)) }; // weight units per pixel
  if (!mapPrev || mapPrev === pts) Object.assign(view, view.target);
}
function mapCurrent() {
  const e = ease(mapT); return mapNext.map((p, i) => { const q = mapPrev[i] || p; return [q[0] + (p[0] - q[0]) * e, q[1] + (p[1] - q[1]) * e]; });
}
const ease = t => 1 - Math.pow(1 - Math.min(1, t), 3);
function drawMap(dt) {
  if (!mapNext) return;
  mapT = Math.min(1, mapT + dt / 0.7);
  if (view.target) { const k = Math.min(1, dt * 3); for (const key of ['cx', 'cy', 's']) view[key] += (view.target[key] - view[key]) * k; }
  const g = map.ctx, a = getAccent(); g.clearRect(0, 0, MW, MH);
  g.fillStyle = '#171A36'; g.fillRect(0, 0, MW, MH);
  g.strokeStyle = 'rgba(255,255,255,.05)'; g.lineWidth = 1;
  for (let k = 1; k < 4; k++) { g.beginPath(); g.moveTo(MW * k / 4, 0); g.lineTo(MW * k / 4, MH); g.stroke(); g.beginPath(); g.moveTo(0, MH * k / 4); g.lineTo(MW, MH * k / 4); g.stroke(); }
  const X = p => MW / 2 + (p[0] - view.cx) / view.s, Y = p => MH / 2 - 8 + (p[1] - view.cy) / view.s;
  const pts = mapCurrent(), e = ease(mapT);
  const star = mapStar && mapStarPrev ? [mapStarPrev[0] + (mapStar[0] - mapStarPrev[0]) * e, mapStarPrev[1] + (mapStar[1] - mapStarPrev[1]) * e] : mapStar;
  if (swarm && star) {
    g.strokeStyle = 'rgba(111,183,255,.28)'; g.lineWidth = 1;
    for (const p of pts) { g.beginPath(); g.moveTo(X(p), Y(p)); g.lineTo(X(star), Y(star)); g.stroke(); }
  }
  const fmax = Math.max(1, ...mapFit);
  pts.forEach((p, i) => {
    const f = mapFit.length ? Math.max(0, mapFit[i] || 0) / fmax : 0.3;
    g.fillStyle = `rgba(246,241,231,${0.25 + 0.7 * f})`; g.beginPath(); g.arc(X(p), Y(p), 3 + 2.5 * f, 0, 7); g.fill();
  });
  if (star) { g.fillStyle = a; g.font = '20px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('★', X(star), Y(star)); }
  g.fillStyle = '#8D90B8'; g.font = '12px "Nunito Sans", sans-serif'; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  g.fillText(`generation ${gen} · ${POP} birds · ${DIM} weights each`, 8, MH - 8);
}

/* ---------- Drawing: brain ---------- */
const hid = new Float64Array(HIDDEN);
function drawBrain() {
  const g = brain.ctx, a = getAccent(); g.clearRect(0, 0, BW, BH);
  const L = leader(), p = L ? L.g : genomes[0], np = game.nextPipe();
  let ins = [0, 0], out = 0;
  if (L) { ins = F.senses(L, np.gap); out = F.think(p, ins[0], ins[1], hid); } else hid.fill(0);
  const inX = 56, hX = 178, oX = 290, inY = [BH * 0.33, BH * 0.67], oY = BH / 2, hy = j => 22 + (BH - 52) * j / (HIDDEN - 1);
  const line = (x0, y0, x1, y1, w) => { g.strokeStyle = w >= 0 ? 'rgba(94,230,201,.55)' : 'rgba(255,111,145,.55)'; g.lineWidth = Math.min(4, 0.4 + Math.abs(w) * 0.9); g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
  for (let j = 0; j < HIDDEN; j++) { for (let i = 0; i < 2; i++) line(inX, inY[i], hX, hy(j), p[2 * j + i]); line(hX, hy(j), oX, oY, p[3 * HIDDEN + j]); }
  const node = (x, y, r, v, label, lit) => {
    if (lit) { g.fillStyle = a; g.globalAlpha = 0.35; g.beginPath(); g.arc(x, y, r + 6, 0, 7); g.fill(); g.globalAlpha = 1; }
    g.fillStyle = `rgba(246,241,231,${0.12 + 0.8 * Math.max(0, Math.min(1, v))})`; g.strokeStyle = '#8D90B8'; g.lineWidth = 1.5;
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.stroke();
    if (label) { g.fillStyle = v > 0.55 ? '#1a1030' : INK; g.font = '700 12px "Nunito Sans", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(label, x, y + 0.5); }
  };
  for (let j = 0; j < HIDDEN; j++) node(hX, hy(j), 9, (hid[j] + 1) / 2, '', false);
  node(inX, inY[0], 17, 0.5 + ins[0] / 4, (ins[0] >= 0 ? '+' : '') + ins[0].toFixed(1), false);
  node(inX, inY[1], 17, 0.5 + ins[1] / 4, (ins[1] >= 0 ? '+' : '') + ins[1].toFixed(1), false);
  node(oX, oY, 22, out, Math.round(out * 100) + '%', out > 0.5);
  g.fillStyle = '#C9CBE0'; g.font = '600 13px "Nunito Sans", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.fillText('gap ↕ (+ below)', inX, inY[0] - 24); g.fillText('fall speed', inX, inY[1] + 32);
  g.fillText(out > 0.5 ? 'FLAP!' : 'flap?', oX, oY - 30);
  g.fillStyle = '#8D90B8'; g.fillText(L ? (L.i === champIdx ? 'champion’s settings' : `bird #${L.i + 1}`) : 'everyone crashed', hX, BH - 4);
}

/* ---------- Loop ---------- */
const loop = new Loop(dt => {
  if (running) {
    if (pauseT > 0) pauseT -= dt;
    else {
      acc += dt * speed; const t0 = performance.now();
      while (acc >= F.DT && performance.now() - t0 < 10) {
        acc -= F.DT; game.step();
        if (game.score > genBest) { genBest = game.score; sPipes.set(String(genBest)); onScore(genBest); }
        if (game.over) { endGeneration(false); acc = 0; break; }
        if (!running) { acc = 0; break; } // a mission just completed: freeze on this frame
      }
      if (acc > 0.5) acc = 0; // slow device: drop time instead of spiralling
      sAlive.set(String(game.alive));
    }
  }
  drawWorld(); drawMap(dt); drawBrain();
});

/* ---------- Go ---------- */
runSeed = 0; resetRun();
loop.start();
hint('Press ▶ Evolve to start'); // nothing flies until the learner presses ▶ Evolve
document.addEventListener('visibilitychange', () => { if (document.hidden) loop.stop(); else loop.start(); });
// Each later mission waits for the learner (owner rule): the flock pauses when it appears and the
// switch that starts it pulses. Mission 2 resumes when Swarm mode is switched on, mission 3 when the
// “Try backpropagation” button is pressed.
let arrived = false;
function waitFor(ctrl, msg) { pause(); beckon(ctrl); if (arrived) { clearTimeout(flashT); overlay.textContent = msg; } }
T.onStage(st => {
  if (st === 1) waitFor(modeSwitch, 'Paused. Switch on Swarm mode');
  if (st === 2 && !done(2)) waitFor(bpSwitch, 'Paused. Press “Try backpropagation”');
});
arrived = true;
// When a mission completes, the flock freezes mid-flight so the winning run stays on screen (owner request).
// Nothing resets: the next mission's switch (or ▶ Evolve) carries on from here.
T.onComplete(i => {
  pause(); clearTimeout(flashT);
  overlay.textContent = i === 2 ? 'Paused so you can see the result. ▶ Evolve keeps going' : 'Paused so you can see the result';
});
window.__flappy = { get gen() { return gen; }, get best() { return bestEver; }, get swarm() { return swarmMode; }, get alive() { return game.alive; }, get running() { return running; }, get race() { return race; }, setSpeed(s) { speed = s; } };
