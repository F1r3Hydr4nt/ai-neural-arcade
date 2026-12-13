// Level 11: Snake by lookahead. A planner imagines every sequence of moves a few steps ahead,
// draws them on the board as a branching tree, and takes the first move of the best one.
// A depth slider trades foresight for thinking time, traps show why foresight matters,
// and a race pits the planner against Level 8's learned snake.
import { tutorialPage, el, button, slider, stat, seg, makeCanvas, LineChart, Loop, toast, beckon as pulse, unbeckon as unpulse } from '../../assets/js/arcade.js';
import * as S from '../08-snake-rl/snake.js';
import { plan, outcome } from './plan.js';

const N = S.N;
const STEP_GOAL = 5;                  // mission 1: Step presses
const ESCAPE_MOVES = 25;              // a trap counts as escaped after this many moves alive
const MS_PER_POS = 2, MIN_MOVE = 0.1, RACE_S = 25, TRAIN_CHUNK = 300, TRAINED = 200, UNTRAINED = 50;
const RATES = [2.5, 8, 30];           // planner moves per second on the main board
const RACE_DEPTHS = [3, 5, 7];
// Positions where a 1-move planner grabbed the food and then got boxed in (found by replaying its crashes).
const TRAPS = [
  { name: 'The pocket', esc: 4, dir: 0, hunger: 2, food: [8, 2], body: [[7, 2], [7, 3], [7, 4], [7, 5], [8, 5], [8, 4], [8, 3], [9, 3], [10, 3], [10, 4], [10, 5], [11, 5], [11, 4], [11, 3], [11, 2], [11, 1], [11, 0], [10, 0], [10, 1], [9, 1], [8, 1], [7, 1], [6, 1], [5, 1], [4, 1], [3, 1], [2, 1]] },
  { name: 'The corner', esc: 5, dir: 1, hunger: 2, food: [11, 1], body: [[11, 2], [10, 2], [9, 2], [9, 1], [9, 0], [8, 0], [7, 0], [6, 0], [6, 1], [6, 2], [6, 3], [6, 4], [6, 5], [6, 6], [6, 7]] },
  { name: 'The gutter', esc: 6, dir: 1, hunger: 5, food: [11, 11], body: [[11, 10], [10, 10], [9, 10], [8, 10], [7, 10], [6, 10], [6, 11], [5, 11], [4, 11], [3, 11], [2, 11], [2, 10], [2, 9], [2, 8], [2, 7], [2, 6], [2, 5], [2, 4], [2, 3], [3, 3]] },
];

const T = tutorialPage(11, {
  intro: 'This snake has never been trained. Before every move it imagines the moves ahead, draws them as a branching tree, and picks the branch that ends best.',
  setup: {
    why: 'This snake never practises. It knows the rules, so it imagines every path a few moves ahead, takes the first step of the best one, and plans again.',
  },
  missions: [
    { concept: 'Search', title: 'Think before you slither',
      html: '<p>Before each move the planner tries every path a few moves ahead: left, straight or right, then again from each of those. Pink branches crash, gold ones reach food. It takes the first step of the best branch.</p>',
      try: `Press Step ${STEP_GOAL} times and read the three choices before each move.` },
    { concept: 'Planning depth', title: 'How far ahead?',
      html: '<p><b>Depth</b> (the Look ahead slider) is how many moves ahead it looks. Shallow planners grab food and walk into dead ends. Each extra move of depth roughly triples the paths to check, so deeper means slower.</p>',
      try: 'Tap a trap (🪤 1, 2 or 3). Set Look ahead to 1 or 2 and watch it crash, then raise Look ahead until it escapes. Then press ▶ Measure in What depth costs to see the price.' },
    { concept: 'Planning versus learning', title: 'The big race',
      html: '<p>The planner needs no training but thinks before every move. Level 8’s learned snake must practise first, then answers instantly from its habit table.</p>',
      try: 'Press 🏁 Race! while the learned snake is untrained. Then press 🧠 Train learned snake +300 and race again.' },
  ],
});

const done = i => T.missions[i].classList.contains('done');
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const ACCENT = css('--accent') || '#B18CFF', LEARN = '#5EE6C9', FOOD = '#FFB84D', BAD = '#FF6F91', INK = '#F6F1E7', SKY = '#6FB7FF';
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const avg = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const fmtTime = ms => (ms < 0.1 ? '<0.1 ms' : ms < 1 ? `${Math.round(ms * 1000)} µs` : ms < 100 ? `${ms.toFixed(1)} ms` : `${Math.round(ms)} ms`);
const fmtN = v => (v >= 10000 ? `${Math.round(v / 1000)}k` : v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v)));

/* =====================================================================
   Drawing helpers (shared by every board on the page)
   ===================================================================== */
function drawBoard(g2, size, game, { color = ACCENT, dim = false } = {}) {
  const C = size / N;
  g2.fillStyle = '#0a0c1c'; g2.fillRect(0, 0, size, size);
  g2.fillStyle = 'rgba(255,255,255,.035)';
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if ((x + y) & 1) g2.fillRect(x * C, y * C, C, C);
  if (game.food) {
    const cx = game.food.x * C + C / 2, cy = game.food.y * C + C / 2 + C * 0.03;
    g2.fillStyle = FOOD; g2.beginPath(); g2.arc(cx, cy, C * 0.32, 0, 7); g2.fill();
    g2.fillStyle = '#5EE6C9'; g2.beginPath(); g2.ellipse(cx + C * 0.13, cy - C * 0.34, C * 0.17, C * 0.09, -0.5, 0, 7); g2.fill();
  }
  const s = game.snakes[0], b = s.body;
  for (let k = b.length - 1; k >= 0; k--) {
    const inset = k ? C * 0.1 : C * 0.05;
    g2.globalAlpha = (k ? 0.95 - 0.45 * k / b.length : 1) * (dim ? 0.45 : 1);
    g2.fillStyle = color; g2.beginPath(); g2.roundRect(b[k].x * C + inset, b[k].y * C + inset, C - 2 * inset, C - 2 * inset, k ? C * 0.2 : C * 0.3); g2.fill();
  }
  g2.globalAlpha = 1;
  const h = b[0], [dx, dy] = S.DIRS[s.dir], px = -dy, py = dx, hx = h.x * C + C / 2, hy = h.y * C + C / 2;
  g2.fillStyle = '#0a0c1c';
  for (const sg of [-1, 1]) { g2.beginPath(); g2.arc(hx + dx * C * 0.17 + px * C * 0.2 * sg, hy + dy * C * 0.17 + py * C * 0.2 * sg, C * 0.1, 0, 7); g2.fill(); }
  if (!s.alive) { g2.strokeStyle = BAD; g2.lineWidth = 3; g2.beginPath(); g2.arc(hx, hy, C * 0.55, 0, 7); g2.stroke(); }
}

// Flatten a search tree into unique board edges (cell → cell), in the order they were imagined.
// Each edge keeps the best outcome reachable through it; crash stubs end at the cell border with an ✕.
function treeEdges(tree, best) {
  const map = new Map(), list = [];
  let order = 0;
  (function walk(node, depth, onBest) {
    let pick = null;                     // the child on the chosen path: the root's best move, then the first best child
    if (onBest && node.kids.length) pick = depth === 0 ? node.kids.find(k => k.a === best) : node.kids.reduce((m, k) => (k.value > m.value ? k : m));
    for (const k of node.kids) {
      const key = ((node.x + 1) * 20 + node.y + 1) * 400 + (k.x + 1) * 20 + (k.y + 1);
      let e = map.get(key);
      if (!e) { e = { x0: node.x, y0: node.y, x1: k.x, y1: k.y, value: k.value, kind: k.kind, depth, order: order++, chosen: false }; map.set(key, e); list.push(e); }
      else if (k.value > e.value) e.value = k.value;
      if (k.kind === 'food') e.kind = 'food';
      if (k === pick) e.chosen = true;
      walk(k, depth + 1, k === pick);
    }
  })(tree, 0, true);
  return list;
}
function drawTree(g2, size, edges, frac = 1) {
  const C = size / N, cc = v => v * C + C / 2, upto = Math.ceil(edges.length * frac);
  g2.lineCap = 'round'; g2.lineJoin = 'round';
  const shown = edges.filter(e => e.order < upto);
  for (const pass of [0, 1]) for (const e of shown) {
    if ((pass === 1) !== e.chosen) continue;
    const o = outcome(e.value), col = e.chosen ? INK : o.kind === 'crash' ? BAD : o.kind === 'food' ? FOOD : SKY;
    const crash = e.kind === 'crash';
    const x1 = crash ? e.x0 + (e.x1 - e.x0) * 0.4 : e.x1, y1 = crash ? e.y0 + (e.y1 - e.y0) * 0.4 : e.y1;
    g2.strokeStyle = col; g2.globalAlpha = e.chosen ? 0.95 : Math.max(0.25, 0.85 - e.depth * 0.08);
    g2.lineWidth = e.chosen ? Math.max(3, C * 0.16) : Math.max(1.2, C * (0.1 - e.depth * 0.008));
    g2.beginPath(); g2.moveTo(cc(e.x0), cc(e.y0)); g2.lineTo(cc(x1), cc(y1)); g2.stroke();
    if (crash) {
      const r = C * 0.13, x = cc(x1), y = cc(y1); g2.strokeStyle = BAD; g2.globalAlpha = 0.95; g2.lineWidth = Math.max(1.5, C * 0.07);
      g2.beginPath(); g2.moveTo(x - r, y - r); g2.lineTo(x + r, y + r); g2.moveTo(x + r, y - r); g2.lineTo(x - r, y + r); g2.stroke();
    }
    else if (!e.chosen) { g2.fillStyle = col; g2.beginPath(); g2.arc(cc(x1), cc(y1), Math.max(1.8, C * (0.11 - e.depth * 0.008)), 0, 7); g2.fill(); }
    if (e.kind === 'food') { g2.strokeStyle = FOOD; g2.globalAlpha = 1; g2.lineWidth = 2.5; g2.beginPath(); g2.arc(cc(e.x1), cc(e.y1), C * 0.45, 0, 7); g2.stroke(); }
  }
  g2.globalAlpha = 1;
}
const describe = v => {
  const o = outcome(v);
  return o.kind === 'crash' ? (o.k <= 1 ? 'crashes at once' : `crash in ${o.k} moves`) : o.kind === 'food' ? (o.k <= 1 ? 'eats now!' : `food in ${o.k} moves`) : `safe · ${o.k} from food`;
};

/* =====================================================================
   Panel 1: the planner
   ===================================================================== */
const CELL = 30, BW = N * CELL;
const board = makeCanvas(BW, BW, { role: 'img', 'aria-label': 'Snake board, 12 by 12 cells. Lines fan out from the snake’s head: every path it imagined. Pink lines end in a cross where a path crashes, gold lines reach the food, blue lines are safe, and the thick white line is the path it chose.' });
const overlay = el('div', { class: 'overlay', 'aria-live': 'polite' });
const sFood = stat('Food', '0'), sBest = stat('Best', '0'), sPos = stat('Paths', '–'), sTime = stat('Think time', '–');
sPos.title = 'Moves the planner imagined before this move (every branch of the tree).';
sTime.title = 'Real time this device took to search before this move.';
let playing = false, speed = 0, depth = 3, game, pending, edges = [], acc = 0, pauseT = 0, steps = 0, games = 0, best = 0, seed = 1;
let trap = -1, trapMoves = 0, trapLog = TRAPS.map(() => ({ crash: false, escape: false })), thinkMs = 0;
const playBtn = button('▶ Play', () => (playing ? stop() : play()));
const stepBtn = button('Step', () => { stop(); unbeckon(); stepOnce(true); }, 'ghost');
const newBtn = button('New game', () => { stop(); trap = -1; trapSeg.set(-1); newGame(); beckon(); toast('Fresh board. Same planner, no training needed.'); }, 'ghost');
// Nothing moves until the learner presses: Step in mission 1, ▶ Play after that.
const START_HINT = () => (T.stage() < 1 ? 'Press Step to start' : 'Press ▶ Play to start');
function beckon() { (T.stage() < 1 ? stepBtn : playBtn).classList.add('beckon'); overlay.textContent = START_HINT(); }
function unbeckon() { stepBtn.classList.remove('beckon'); playBtn.classList.remove('beckon'); if (overlay.textContent.startsWith('Press')) overlay.textContent = ''; }
const speedSeg = seg(['×1', '×3', '×12'], i => { speed = i; acc = 0; }, speed); speedSeg.setAttribute('aria-label', 'Speed');
const depthS = slider({ label: 'Look ahead', min: 1, max: 9, step: 1, value: depth,
  format: v => `${v} move${v > 1 ? 's' : ''} · up to ${fmtN(3 ** v)} paths`, oninput: v => { depth = v; rethink(); paintTrapNote(); } });
const trapSeg = seg(TRAPS.map((t, i) => `🪤 ${i + 1}`), i => { loadTrap(i); play(); }, -1); trapSeg.setAttribute('aria-label', 'Load a trap');
const choices = el('div', { class: 'choices', 'aria-live': 'off' });
const trapNote = el('p', { class: 'zone', 'aria-live': 'polite' });
T.main.append(el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'The planner'), el('span', { class: 'pill' }, '0 training games')),
  el('div', { class: 'grid-2' },
    el('div', { class: 'col' }, el('div', { class: 'stage board' }, board, overlay),
      el('div', { class: 'legend' }, el('span', { class: 'lg ink' }, 'chosen'), el('span', { class: 'lg food' }, 'reaches food'), el('span', { class: 'lg sky' }, 'safe'), el('span', { class: 'lg bad' }, '✕ crash'))),
    el('div', { class: 'col' },
      el('div', { class: 'stat-row' }, sFood, sBest, sPos, sTime),
      el('div', { class: 'controls' }, playBtn, stepBtn, newBtn),
      el('div', { class: 'speed' }, 'Speed', speedSeg),
      T.gate(1, depthS),
      choices,
      T.gate(1, el('div', { class: 'traps' }, el('span', { class: 'k' }, 'Traps'), trapSeg)),
      T.gate(1, trapNote)))));

/* =====================================================================
   Panel 2: what depth costs
   ===================================================================== */
const DMAX = 9, BENCH_GAMES = 20;
const bench = Array.from({ length: DMAX }, () => ({ games: 0, food: 0, moves: 0, nodes: 0, ms: 0 }));
const benchRows = el('div', { class: 'bench' });
const benchNote = el('p', { class: 'note', style: { margin: '8px 0 0' } }, 'Press ▶ Measure to time each depth on 20 practice games.');
const measureBtn = button('▶ Measure', () => startBench());
T.main.append(T.gate(1, el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'What depth costs'), el('span', { class: 'pill' }, 'foresight vs effort')),
  el('div', { class: 'bench-head' }, el('span', {}, 'Depth'), el('span', {}, 'Paths per move'), el('span', {}, 'Food per game')),
  benchRows, el('div', { class: 'controls', style: { marginTop: '10px' } }, measureBtn), benchNote,
  el('p', { class: 'hint' }, 'Pink: paths checked for each move (longer = slower). Amber: average food per game, over 20 practice games (higher is better). “…” means still measuring.'))));
let benchJob = null;
function startBench() {
  if (benchJob?.paused) { benchJob.paused = false; measureBtn.disabled = true; measureBtn.textContent = 'Measuring…'; benchNote.textContent = 'Measuring each depth on 20 practice games…'; return; }
  if (benchJob) return; benchJob = { d: 0, k: 0, g: null };
  measureBtn.disabled = true; measureBtn.textContent = 'Measuring…';
  benchNote.textContent = 'Measuring each depth on 20 practice games…';
}
function benchSome(deadline) {
  const j = benchJob; if (!j || j.paused || j.d >= DMAX) return;
  while (performance.now() < deadline && j.d < DMAX) {
    if (!j.g) j.g = S.makeGame(1, 100 + j.k);
    const g = j.g, b = bench[j.d];
    const t0 = performance.now(), p = plan(g, 0, j.d + 1, { keepTree: false }); b.ms += performance.now() - t0;
    b.nodes += p.nodes; b.moves++;
    S.step(g, [p.best]);
    if (S.over(g) || g.steps > 3000) { b.games++; b.food += g.snakes[0].score; j.g = null; if (++j.k >= BENCH_GAMES) { j.k = 0; j.d++; } }
  }
  paintBench();
  if (j.d >= DMAX) {
    const f1 = bench[0].food / bench[0].games, f9 = bench[DMAX - 1].food / bench[DMAX - 1].games;
    measureBtn.textContent = '✓ Measured';
    benchNote.replaceChildren(`Looking 9 moves ahead eats ${(f9 / f1).toFixed(1)}× more food than looking 1 ahead, but checks ${fmtN(bench[DMAX - 1].nodes / bench[DMAX - 1].moves)} paths per move instead of 3.`, el('span', { class: 'wide' }, ' Real time on this device is in grey.'));
    chartDirty = true;
    benchFinished();
  }
}
const benchFood = d => (bench[d - 1].games ? bench[d - 1].food / bench[d - 1].games : 0);
function paintBench() {
  const maxLog = Math.log10(3 ** DMAX * 1.4), maxF = Math.max(30, ...bench.map(b => (b.games ? b.food / b.games : 0)));
  benchRows.replaceChildren(...bench.map((b, i) => {
    const pos = b.moves ? b.nodes / b.moves : 0, food = b.games ? b.food / b.games : 0;
    return el('div', { class: 'brow' + (i + 1 === depth ? ' cur' : '') },
      el('span', { class: 'bd' }, String(i + 1)),
      el('span', { class: 'bcell' }, el('span', { class: 'btrack' }, el('span', { class: 'bfill cost', style: { width: `${pos ? 100 * Math.log10(pos * 1.4) / maxLog : 0}%` } })),
        el('span', { class: 'bv' }, b.moves ? fmtN(pos) : '…', b.moves ? el('small', {}, ` ${fmtTime(b.ms / b.moves)}`) : null)),
      el('span', { class: 'bcell' }, el('span', { class: 'btrack' }, el('span', { class: 'bfill food', style: { width: `${100 * food / maxF}%` } })),
        el('span', { class: 'bv' }, b.games ? food.toFixed(1) : '…')));
  }));
}
paintBench();

/* =====================================================================
   Panel 3: the race
   ===================================================================== */
const RS = 240;
const mkRacer = (kind) => ({ kind, cv: makeCanvas(RS, RS, { role: 'img', 'aria-label': kind === 'plan' ? 'Race board for the planner. Its imagined paths grow while it thinks.' : 'Race board for the learned snake. It moves straight from its habit table.' }),
  title: el('div', { class: 'rtitle' }), line: el('div', { class: 'rline' }), fill: el('span'), game: null, wait: 0, total: 0, p: null, edges: [], food: 0, crashes: 0, moves: 0, think: 0, respawn: 0 });
const racers = [mkRacer('plan'), mkRacer('learn')];
let raceDepth = 5, race = null, raceLog = { untrained: false, trained: false }, raceSeed = 9000;
const agent = S.makeAgent();
const train = { games: 0, todo: 0, scores: [], curve: [0], seed: 20000, paused: false };
const raceBtn = button('🏁 Race!', () => { startBench(); startRace(); });   // the chart's planner line needs the depth measurements
const TRAIN_LABEL = `🧠 Train learned snake +${TRAIN_CHUNK}`;
const trainBtn = button(TRAIN_LABEL, () => { startBench(); if (train.paused) { train.paused = false; raceNote.textContent = raceNote.textContent.replace(/\nTraining is paused.*$/, ''); } else train.todo += TRAIN_CHUNK; trainBtn.textContent = TRAIN_LABEL; trainBtn.disabled = true; }, 'ghost');
const forgetBtn = button('Forget training', () => { agent.Q.fill(0); agent.seen.fill(0); train.games = 0; train.scores = []; train.curve = [0]; chartDirty = true; paintRacers(); toast('The learned snake forgot everything. Its table is empty.'); }, 'ghost small');
const rdSeg = seg(RACE_DEPTHS.map(d => `depth ${d}`), i => { raceDepth = RACE_DEPTHS[i]; paintRacers(); chartDirty = true; }, 1); rdSeg.setAttribute('aria-label', 'Planner depth in the race');
const clock = el('div', { class: 'clock', 'aria-live': 'off' }, `${RACE_S}.0 s`);
const sTrain = stat('Training games', '0'), sTrainAvg = stat('Its food / game', '–');
const raceNote = el('p', { class: 'zone', 'aria-live': 'polite' });
const chartBox = el('div');
T.main.append(T.gate(2, el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'Planner vs learner'), el('span', { class: 'pill' }, `${RACE_S}-second race`)),
  el('div', { class: 'race' }, ...racers.map(r => el('div', { class: 'racer ' + r.kind }, r.title, el('div', { class: 'stage' }, r.cv), el('div', { class: 'bar think', title: 'Thinking before the next move' }, r.fill), r.line))),
  el('div', { class: 'race-ctl' }, clock, el('div', { class: 'controls' }, raceBtn), el('div', { class: 'speed' }, 'Planner', rdSeg)),
  el('div', { class: 'grid-2', style: { marginTop: '14px' } },
    el('div', { class: 'col' },
      el('div', { class: 'stat-row three' }, sTrain, sTrainAvg),
      el('div', { class: 'controls' }, trainBtn, forgetBtn),
      raceNote),
    el('div', { class: 'col' },
      el('div', { class: 'chart-head' }, el('h3', {}, 'Food per game'), el('span', { class: 'muted small' }, 'higher is better')), chartBox)),
  el('p', { class: 'note', style: { margin: '10px 0 0' } }, `Under each board: 🍎 food eaten, 💥 crashes, and a bar that fills while that snake thinks. To make thinking visible, the race charges ${MS_PER_POS} ms for every path a snake imagines (at least ${MIN_MOVE * 1000} ms per move). The learned snake imagines nothing: it looks up one row of its table.`))));
const chart = new LineChart(chartBox, { series: [{ name: 'learned snake (no dice)', color: LEARN }, { name: 'planner, no training', color: ACCENT }], yMin: 0, height: 130, maxPoints: 200, xLabel: 'training games →' });
chart.push([0, 0]);
T.main.append(el('p', { class: 'credit' }, 'How it plans: depth-limited search. From the head it tries turn left, straight and turn right, then again from each new square, up to the depth you set. A path scores best for eating soonest, worst for crashing soonest, otherwise by distance to food. The learned snake is Level 8’s Q-learning table (Q for the “quality” score of each move), trained right here.'));

/* =====================================================================
   Planner board logic
   ===================================================================== */
function newGame() {
  game = S.makeGame(1, seed++); trapMoves = 0;
  overlay.textContent = ''; sFood.set('0'); rethink();
}
function loadTrap(i) {
  trap = i; trapMoves = 0;
  const t = TRAPS[i], g = S.makeGame(1, 7), s = g.snakes[0];
  s.body = t.body.map(([x, y]) => ({ x, y })); s.dir = t.dir; s.hunger = t.hunger; g.food = { x: t.food[0], y: t.food[1] };
  game = g; overlay.textContent = ''; sFood.set('0'); rethink(); paintTrapNote();
  pauseT = 1.2;      // let the learner see the tree first
  toast(`${t.name}: food in a dead end. Can it eat and get out?`, 2400);
}
function rethink() {
  if (!game.snakes[0].alive) { pending = null; edges = []; paintChoices(); return; }
  const t0 = performance.now();
  pending = plan(game, 0, depth);
  thinkMs = performance.now() - t0;
  edges = treeEdges(pending.tree, pending.best);
  sPos.set(fmtN(pending.nodes)); sTime.set(fmtTime(thinkMs));
  paintChoices(); paintBenchCur();
}
let lastCur = -1;
function paintBenchCur() { if (lastCur !== depth) { lastCur = depth; [...benchRows.children].forEach((r, i) => r.classList.toggle('cur', i + 1 === depth)); } }
function paintChoices() {
  if (!pending) { choices.replaceChildren(el('div', { class: 'k' }, trap >= 0 ? 'Trapped! Press Play to try this trap again (change the depth first?).' : 'Crashed. A new game starts in a moment.')); return; }
  const kids = [...pending.tree.kids].sort((a, b) => a.a - b.a);
  choices.replaceChildren(el('div', { class: 'k' }, `Best ending of each first move (${depth} ahead)`),
    ...kids.map(k => {
      const o = outcome(k.value);
      return el('div', { class: `crow ${o.kind}` + (k.a === pending.best ? ' best' : '') },
        el('span', { class: 'ca' }, S.ACTIONS[k.a]), el('span', { class: 'cv' }, (o.kind === 'crash' ? '✕ ' : o.kind === 'food' ? '● ' : '✓ ') + describe(k.value)));
    }));
}
function stepOnce(manual = false) {
  const s = game.snakes[0];
  if (!s.alive || S.over(game)) { endOf(); return; }
  if (!pending) rethink();
  const r = S.step(game, [pending.best])[0];
  trapMoves++;
  if (r.ate) { sFood.set(String(s.score)); if (s.score > best) { best = s.score; sBest.set(String(best)); if (best >= 20 && best % 10 === 0) toast(`New best: ${best} food, with zero training!`, 1800); } }
  if (manual) {
    steps++;
    if (!done(0)) {
      if (steps === 1) toast('It imagined every branch, then took the first step of the best one.', 2800);
      if (steps >= STEP_GOAL) { toast(`${pending.nodes} paths checked for that one move. That is search.`, 3200); T.complete(0); }
    }
  }
  if (r.died) { overlay.textContent = '💥'; pending = null; edges = []; paintChoices(); onCrash(r.why); return; }
  if (trap >= 0 && trapMoves >= ESCAPE_MOVES) { onEscape(); }
  rethink();
}
function onCrash(why) {
  games++;
  if (trap >= 0) {
    const t = trapLog[trap];
    if (depth <= 2) t.crash = true;
    toast(`Trapped after ${trapMoves} moves at depth ${depth}. ${depth < TRAPS[trap].esc ? 'It saw the food, not the dead end.' : ''}`, 3000);
    stop(); checkTraps(); paintTrapNote();
  } else { pauseT = reduced ? 0.4 : 0.9; }
}
function onEscape() {
  const t = trapLog[trap]; t.escape = true;
  overlay.textContent = '🎉';
  toast(`Escaped ${TRAPS[trap].name.toLowerCase()} at depth ${depth}, checking ${fmtN(pending?.nodes || 0)} paths a move.`, 3200);
  stop(); checkTraps(); paintTrapNote();
}
function checkTraps() {
  if (done(1)) return;
  const i = trapLog.findIndex(t => t.crash && t.escape);
  if (i < 0) return;
  // Mission 2 also needs the cost: once it has escaped, the learner is sent to ▶ Measure (owner request).
  if (benchDone()) { setTimeout(() => toast('Deeper saw the dead end in time. The price: many more paths per move.', 3400), 3300); T.complete(1); return; }
  if (askedMeasure) return; askedMeasure = true;
  setTimeout(() => {
    if (done(1) || benchDone()) return;
    pulse(measureBtn); T.show(measureBtn.closest('.panel'), 'center');
    toast('Deeper saw the dead end in time. What does it cost? Press ▶ Measure to find out.', 4500);
  }, 3300);
}
let askedMeasure = false;
const benchDone = () => !!benchJob && benchJob.d >= DMAX;
function benchFinished() {
  if (T.stage() !== 1 || done(1) || !trapLog.some(t => t.crash && t.escape)) return;
  T.complete(1);
  toast(`The price of foresight: depth 9 checks ${fmtN(bench[DMAX - 1].nodes / bench[DMAX - 1].moves)} paths per move, depth 1 only 3.`, 4000);
}
function paintTrapNote() {
  if (trap < 0) { trapNote.textContent = 'Each trap puts food at the end of a dead end. Pick one to test the depth.'; return; }
  const t = trapLog[trap], tr = TRAPS[trap];
  trapNote.textContent = `${tr.name}: ${t.crash ? '✓' : '○'} crash at depth 1–2   ${t.escape ? '✓' : '○'} escape (${ESCAPE_MOVES} moves alive)${!t.escape && t.crash && depth < tr.esc ? ' · try deeper' : ''}`;
}
function endOf() {
  if (trap >= 0) loadTrap(trap); else newGame();
}
function play() {
  if (!game.snakes[0].alive || (trap >= 0 && trapMoves >= ESCAPE_MOVES)) endOf();
  unbeckon(); playing = true; playBtn.textContent = '⏸ Pause'; playBtn.classList.add('active');
}
function stop() { playing = false; playBtn.textContent = '▶ Play'; playBtn.classList.remove('active'); }
function draw() {
  const g2 = board.ctx;
  drawBoard(g2, BW, game);
  if (edges.length) drawTree(g2, BW, edges);
  g2.textAlign = 'left'; g2.textBaseline = 'top'; g2.font = '700 12px "Nunito Sans", sans-serif'; g2.fillStyle = 'rgba(246,241,231,.75)';
  g2.fillText(trap >= 0 ? `${TRAPS[trap].name} · move ${trapMoves}` : `Game ${games + 1}`, 8, 7);
}

/* =====================================================================
   Race logic
   ===================================================================== */
function startRace() {
  if (train.todo > 0) { toast(train.paused ? 'Training is paused: press ▶ Resume training and let it finish first.' : 'Wait for training to finish first.'); return; }
  const s0 = raceSeed; raceSeed += 10;
  race = { t: RACE_S, trained: train.games, depth: raceDepth, seeds: [s0, s0] };
  racers.forEach((r, i) => { Object.assign(r, { food: 0, crashes: 0, moves: 0, think: 0, respawn: 0, edges: [], p: null, games: 0 }); spawn(r, i); });
  raceBtn.disabled = true; raceBtn.textContent = '🏁 Racing…';
  raceNote.textContent = train.games < UNTRAINED ? 'The learned snake has had no practice. Watch.' : `The learned snake has ${train.games} games of practice.`;
}
function spawn(r, i) {
  r.game = S.makeGame(1, race.seeds[i]++); r.games++;
  r.respawn = 0; prepMove(r);
}
function prepMove(r) {
  if (r.kind === 'plan') {
    r.p = plan(r.game, 0, race.depth); r.edges = treeEdges(r.p.tree, r.p.best);
    r.total = Math.max(MIN_MOVE, r.p.nodes * MS_PER_POS / 1000);
    r.think += r.p.nodes * MS_PER_POS;
  } else { r.total = MIN_MOVE; r.think += MS_PER_POS; }
  r.wait = r.total;
}
function raceTick(dt) {
  if (!race) return;
  race.t = Math.max(0, race.t - dt);
  racers.forEach((r, i) => {
    if (race.t <= 0) return;
    if (r.respawn > 0) { r.respawn -= dt; if (r.respawn <= 0) spawn(r, i); return; }
    r.wait -= dt;
    if (r.wait > 0) return;
    const a = r.kind === 'plan' ? r.p.best : S.bestAction(agent, S.stateKey(r.game, 0));
    const res = S.step(r.game, [a])[0]; r.moves++;
    if (res.ate) r.food++;
    if (res.died || S.over(r.game)) { r.crashes += res.died ? 1 : 0; r.respawn = 0.6; r.edges = []; return; }
    prepMove(r);
  });
  clock.textContent = `${race.t.toFixed(1)} s`;
  if (race.t <= 0) endRace();
}
function endRace() {
  const [P, L] = racers, trained = race.trained;
  const pMs = P.moves ? P.think / P.moves : 0;
  raceBtn.disabled = false; raceBtn.textContent = '🏁 Race again';
  if (trained < UNTRAINED) raceLog.untrained = true;
  if (trained >= TRAINED) raceLog.trained = true;
  const winner = P.food === L.food ? 'A draw' : P.food > L.food ? 'The planner wins' : 'The learned snake wins';
  const msg = trained < UNTRAINED
    ? `${winner}: ${P.food} to ${L.food}. With no practice the learned snake just crashes. The planner needed none.`
    : `${winner}: ${P.food} to ${L.food}. Planner thought ${fmtTime(pMs)} per move; the learner ${MS_PER_POS} ms, after ${trained} games of practice.`;
  toast(msg, 4600);
  paintRaceNote(msg);
  race = null; clock.textContent = `${RACE_S}.0 s`;
  if (!done(2) && raceLog.untrained && raceLog.trained) {
    setTimeout(() => toast('Planning: no training, slow moves. Learning: slow training, instant moves.', 4000), 4800);
    T.complete(2);
  }
}
function paintRaceNote(prefix = '') {
  raceNote.textContent = `${prefix ? prefix + '\n' : ''}${raceLog.untrained ? '✓' : '○'} race it untrained   ${raceLog.trained ? '✓' : '○'} race it after ${TRAINED}+ games`;
}
function paintRacers() {
  const [P, L] = racers;
  P.title.replaceChildren(el('b', {}, '🌳 Planner'), el('span', {}, `depth ${race ? race.depth : raceDepth} · no training`));
  L.title.replaceChildren(el('b', {}, '🧠 Learned'), el('span', {}, `${train.games} training games`));
  for (const r of racers) {
    const per = r.moves ? (r.kind === 'plan' ? r.think / Math.max(1, r.moves + (r.wait > 0 ? 1 : 0)) : MS_PER_POS) : null;
    r.line.textContent = `🍎 ${r.food} · 💥 ${r.crashes}${per != null ? ` · ${fmtTime(per)}/move` : ''}`;
    r.fill.style.width = race && r.respawn <= 0 && r.total > MIN_MOVE ? `${100 * (1 - Math.max(0, r.wait) / r.total)}%` : '0%';
  }
}
function drawRacers() {
  racers.forEach((r, i) => {
    const g2 = r.cv.ctx;
    if (!r.game) { r.game = S.makeGame(1, raceSeed); }
    drawBoard(g2, RS, r.game, { color: r.kind === 'plan' ? ACCENT : LEARN, dim: r.respawn > 0 });
    if (race && r.kind === 'plan' && r.edges.length && r.respawn <= 0) drawTree(g2, RS, r.edges, r.total > MIN_MOVE ? 1 - Math.max(0, r.wait) / r.total : 1);
    if (race && r.kind === 'plan' && r.wait > 0 && r.total > MIN_MOVE + 0.05 && r.respawn <= 0) {
      g2.font = '700 13px "Nunito Sans", sans-serif'; g2.textAlign = 'right'; g2.textBaseline = 'top'; g2.fillStyle = INK; g2.fillText('💭 thinking…', RS - 6, 6);
    }
    if (r.respawn > 0) { g2.font = '28px sans-serif'; g2.textAlign = 'center'; g2.textBaseline = 'middle'; g2.fillText('💥', RS / 2, RS / 2); }
  });
}

/* ---------- Training the learned snake ---------- */
let chartDirty = true;
function trainSome(deadline) {
  if (train.todo <= 0 || train.paused) return;
  let n = 0;
  while (train.todo > 0 && n < 4 && performance.now() < deadline) {   // ~4 games a frame keeps the climb watchable
    S.playGame([agent], train.seed++, { eps: 0.02 }); train.games++; train.todo--; n++;
    if (train.games % 25 === 0) {
      let f = 0; for (let k = 0; k < 4; k++) f += S.playGame([agent], 40000 + k, { eps: 0, learnOn: false })[0];
      train.scores.push(f / 4); train.curve.push(avg(train.scores.slice(-3))); chartDirty = true;
      sTrainAvg.set(train.curve.at(-1).toFixed(1));
    }
  }
  sTrain.set(String(train.games));
  if (train.todo <= 0) {
    trainBtn.disabled = false;
    toast(`${train.games} practice games done. It now moves without thinking ahead.`, 2600);
    if (!done(2)) paintRaceNote();
  }
  paintRacers();
}
function paintChart() {
  if (!chartDirty) return; chartDirty = false;
  chart.set(0, train.curve); chart.set(1, Array(Math.max(2, train.curve.length)).fill(benchFood(raceDepth)));
}

/* =====================================================================
   Main loop
   ===================================================================== */
const loop = new Loop(dt => {
  const t0 = performance.now();
  if (pauseT > 0) pauseT -= dt;
  if (playing && pauseT <= 0) {
    acc += dt * RATES[speed];
    let n = Math.min(4, Math.floor(acc)); acc -= n;
    while (n-- > 0 && playing && pauseT <= 0 && performance.now() - t0 < 10) {
      if (!game.snakes[0].alive) { endOf(); break; }
      stepOnce();
    }
    if (pauseT > 0 || !playing) acc = 0;
  }
  draw();
  raceTick(dt);
  if (race || train.todo > 0 || !racers[0].title.childNodes.length) paintRacers();
  drawRacers();
  trainSome(t0 + 9);
  if (benchJob) benchSome(t0 + 8);
  paintChart();
});

/* ---------- Go ---------- */
newGame(); paintTrapNote(); paintRaceNote(); paintRacers(); draw(); drawRacers();
beckon(); loop.start();      // no auto-start: the first frame shows the tree; the learner presses Step to move
// Each later mission starts with the learner's own press: the planner board pauses when it appears.
T.onStage(st => {
  if (st < 1 || st > 2) return;
  stop(); unbeckon();
  if (st === 1) { pulse(trapSeg); overlay.textContent = 'Tap a trap 🪤 to start'; }
  if (st === 2) { unpulse(trapSeg); pulse(raceBtn); overlay.textContent = ''; paintRaceNote('Press 🏁 Race! to start the first race.'); }
});
// Pause on mission complete (owner request): the planner board, the depth measurements and the
// learned snake's training all stop, so the finished result stays on screen until the learner presses again.
T.onComplete(i => {
  const was = playing; stop();
  if (was) overlay.textContent = 'Paused so you can see the result';
  if (benchJob && !benchJob.paused && benchJob.d < DMAX) {
    benchJob.paused = true; measureBtn.disabled = false; measureBtn.textContent = '▶ Resume measuring';
    benchNote.textContent = 'Paused so you can see the result. Press ▶ Resume measuring to finish the other depths.';
  }
  if (train.todo > 0 && !train.paused) {
    train.paused = true; trainBtn.disabled = false; trainBtn.textContent = `▶ Resume training (${train.todo} games left)`;
    if (i === 2) raceNote.textContent += '\nTraining is paused so you can see the result.';
  }
});
document.addEventListener('visibilitychange', () => { if (document.hidden) loop.stop(); else loop.start(); });

window.__look = {
  get steps() { return steps; }, get depth() { return depth; }, get best() { return best; }, get trapLog() { return trapLog; },
  get train() { return train.games; }, get playing() { return playing; }, get benchBusy() { return !!benchJob && !benchJob.paused && benchJob.d < DMAX; }, get training() { return train.todo > 0 && !train.paused; }, get race() { return race ? race.t : -1; }, get raceLog() { return raceLog; },
  get bench() { return bench.map(b => [b.games, b.moves ? b.nodes / b.moves : 0, b.games ? b.food / b.games : 0]); },
  setSpeed: i => speedSeg.set(i, true), racers: () => racers.map(r => [r.food, r.crashes, r.moves]),
};
