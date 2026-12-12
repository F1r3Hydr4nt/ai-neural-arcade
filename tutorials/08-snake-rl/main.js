// Level 8: Snake by trial and error. A snake learns from rewards alone (tabular Q-learning):
// +10 for food, −10 for crashing. A replay shows credit fading back from each reward,
// a slider sets how often it rolls the dice, and a rival snake turns it into a two-player game.
import { tutorialPage, el, button, slider, toggle, stat, seg, makeCanvas, LineChart, Loop, toast, beckon, unbeckon } from '../../assets/js/arcade.js';
import { rng } from '../../assets/js/nn.js';
import * as S from './snake.js';

const GOAL = 8;                 // mission 1: average food over the last 10 attempts
const STUCK_N = 40, WILD_N = 40, WILD_EPS = 0.3;
const DUEL_N = 50;
const RATES = [8, 40, 400, Infinity];   // moves per second at each speed
const N = S.N;

const T = tutorialPage(8, {
  intro: 'Nobody shows this snake how to play. It only gets points: +10 for food, −10 for crashing. Watch it go from hopeless to hungry over hundreds of attempts.',
  setup: {
    why: 'Up to now, a model learned from examples: recordings, labelled doodles, dinosaur names. Here there are <b>no examples at all</b>. The snake learns by doing, from points it earns or loses. This is <b>reinforcement learning</b>, the way game-playing and robot AIs learn.',
    steps: [
      ['It tries things.', 'At first every move is a guess, so it crashes a lot. Each crash costs −10 and each food earns +10.'],
      ['It keeps a habit table.', 'For every situation it meets (where the danger is, where the food is), it scores each move: turn left, straight, turn right. It picks the best score.'],
      ['Points flow backwards.', 'Food only pays on the last move, but earlier moves helped. The replay shows how each earlier move gets a smaller share.'],
      ['Dice and a rival.', 'Then you set how often it tries a random move, and add a second snake that learns at the same time.'],
    ],
    note: 'Why it matters: when nobody knows the right answer, an AI can still learn from results. This is how AIs learned to beat people at Go and at video games.',
  },
  missions: [
    { concept: 'Reinforcement learning', title: 'Points, not lessons',
      html: '<p>The snake gets no examples, only <b>rewards</b>. It keeps a table of habits: for each situation it has met, a score for each move. After every move it nudges that score toward what actually happened.</p>',
      try: `Press ▶ Train and keep going until the last 10 attempts average ${GOAL} food. Max speed helps!` },
    { concept: 'Delayed reward and credit assignment', title: 'Who gets the credit?',
      html: '<p>The +10 arrives on the move that reaches the food. But the moves before it set that up. Each earlier move gets a share of the credit that shrinks the further back it was.</p>',
      try: 'Press ⏪ Replay last game. When it stops at a food, press ◀ Pass the credit back 5 times and watch each earlier move get a smaller share.' },
    { concept: 'Exploration versus exploitation', title: 'Roll the dice?',
      html: '<p>Sometimes the snake tries a random move (🎲) instead of its best habit. Too little and it gets stuck in a habit it never questions. Too much and it never settles.</p>',
      try: `Drag the Random moves 🎲 slider to 0%, then press Reset snake and watch ${STUCK_N} attempts. Then set it to ${WILD_EPS * 100}% or more for ${WILD_N}.` },
    { concept: 'Multi-agent learning', title: 'Enter the rival',
      html: '<p>A second snake learns on the same board and chases the same food. Each one’s best move now depends on what the other does, so their habits keep shifting.</p>',
      try: `Flip the Rival snake switch on and let them duel for ${DUEL_N} rounds.` },
  ],
});

const done = i => T.missions[i].classList.contains('done');
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const ACCENT = css('--accent') || '#5EE6C9', RIVAL = '#B18CFF', FOOD = '#FFB84D', BAD = '#FF6F91', SKY = '#6FB7FF', INK = '#F6F1E7';
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const avg = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const pct = v => `${Math.round(v * 100)}%`;
const NAMES = ['Slinky', 'Fang'];

/* ---------- State ---------- */
let agents = [S.makeAgent(), S.makeAgent()];
let eps = 0.02, gamma = 0.9, rivalOn = false, speed = 0, training = false; // every level opens at speed ×1
let game, frames = [], gameSeed = 1, attempts = 0, explored = 0, lastMove = null;
let soloScores = [], soloAvg = [], testPts = [], best = 0, firstFood = false;
let lastReplay = null, testSeed = 1e6;
let freshZero = true, zeroCount = 0, wildCount = 0, zeroAvg = [];
let duel = { rounds: 0, food: [[], []], share: [], firstShare: null, snap: null, change: [0, 0] };
let acc = 0, pauseT = 0, stripT = 0, tipShown = false;
const R = rng(5);

/* =====================================================================
   Panel 1: the arena
   ===================================================================== */
const CELL = 30, BW = N * CELL;
const board = makeCanvas(BW, BW, { role: 'img', 'aria-label': 'Snake board, 12 by 12 cells. The green snake learns to reach the gold food. When the rival is on, a striped violet snake competes for the same food.' });
const overlay = el('div', { class: 'overlay', 'aria-live': 'polite' });
const sAtt = stat('Attempt', '1'), sScore = stat('Food', '0'), sAvg = stat('Avg of 10', '–'), sBest = stat('Best', '0');
const trainBtn = button('▶ Train', () => (training ? stopTrain() : startTrain()));
const stepBtn = button('Step', () => { stopTrain(); pauseT = 0; moveOnce(); draw(); paintStrip(); }, 'ghost');
const resetBtn = button('Reset', () => { stopTrain(); resetAll(); beckonTrain(); toast(eps === 0 ? 'Fresh snake, no dice: pure habit from move one. Press ▶ Train' : 'Fresh snake: its habit table is empty again. Press ▶ Train'); }, 'ghost');
const speedSeg = seg(['×1', '×5', '×50', 'Max'], i => { speed = i; acc = 0; }, speed);
speedSeg.setAttribute('aria-label', 'Speed');
const rivalSwitch = toggle('Rival snake', on => setRival(on));
const strip = el('div', { class: 'senses', 'aria-live': 'off' });
const chartBox = el('div');
const boardStage = el('div', { class: 'stage board' }, board, overlay);
const sw = (c, extra = '') => el('span', { class: 'sw' + extra, style: { background: c } });
const boardKey = el('p', { class: 'key' },
  el('span', {}, sw(ACCENT), 'the learner'), el('span', {}, sw(FOOD, ' dot'), 'food: +10'), el('span', {}, sw(BAD, ' ring'), 'crash into wall or body: −10'),
  el('span', { class: 'rival-key', hidden: true }, sw(RIVAL), `striped: ${NAMES[1]}, the rival`));

T.main.append(el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'The arena')),
  el('div', { class: 'grid-2' },
    el('div', { class: 'col' }, boardStage, boardKey),
    el('div', { class: 'col' },
      el('div', { class: 'stat-row' }, sAtt, sScore, sAvg, sBest),
      el('div', { class: 'controls' }, trainBtn, stepBtn, resetBtn),
      el('div', { class: 'speed' }, 'Speed', speedSeg),
      strip,
      el('p', { class: 'hint' }, 'Each score is the points the snake expects if it makes that move here. ★ marks the move it will pick (unless it rolls the dice).'))),
  el('div', { class: 'chart-head' }, el('h3', {}, 'Food per attempt'), el('span', { class: 'muted small' }, `average of the last 10 · higher is better · goal ${GOAL}`)),
  chartBox));
const chart = new LineChart(chartBox, { series: [{ name: 'with dice (training)', color: ACCENT }, { name: 'no-dice test games', color: SKY }, { name: `goal ${GOAL}`, color: '#8D90B8' }], yMin: 0, height: 140, maxPoints: 300, xLabel: 'attempts →' });

/* =====================================================================
   Panel 2: credit replay
   ===================================================================== */
const RW = BW;
const replayCv = makeCanvas(RW, RW, { role: 'img', 'aria-label': 'Replay of the last game. When the snake reaches food, a gold trail fades back along its earlier moves to show how much credit each one gets. Crashes leave a pink trail of blame.' });
const replayCap = el('p', { class: 'cap', 'aria-live': 'polite' }, 'Train a little, then replay a game here.');
const replayBtn = button('⏪ Replay last game', () => startReplay());
const nextBtn = button('Next food ⏭', () => skipToFood(), 'ghost');
// Mission 2 is learner-driven: the replay stops at a food and each press lights one more earlier move.
const PASS_N = 5;
const passBtn = button('◀ Pass the credit back', () => passCredit());
passBtn.disabled = true;
const gammaS = slider({ label: 'How far back credit reaches', min: 0, max: 0.99, step: 0.01, value: gamma,
  format: v => `${v.toFixed(2)} · ${v < 0.05 ? 'last move only' : v < 0.6 ? 'short' : v < 0.93 ? 'medium' : 'long'}`,
  oninput: v => { gamma = v; drawReplay(); } });
T.main.append(T.gate(1, el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'Credit replay'), el('span', { class: 'pill' }, 'delayed reward')),
  el('div', { class: 'grid-2' },
    el('div', { class: 'col' }, el('div', { class: 'stage board' }, replayCv)),
    el('div', { class: 'col' },
      replayCap,
      el('div', { class: 'controls' }, replayBtn, nextBtn, passBtn),
      gammaS,
      el('p', { class: 'note', style: { margin: 0 } }, 'Each step back, the credit is multiplied by this number. At 0 only the final move learns anything, and training gets about 3× slower. The snake learns with this setting too.'))))));

/* =====================================================================
   Panel 3: exploration
   ===================================================================== */
const epsS = slider({ label: 'Random moves 🎲', min: 0, max: 0.5, step: 0.01, value: eps, format: v => `${Math.round(v * 100)}% · ${epsZone(v)}`, oninput: v => { eps = v; paintZone(); } });
const zoneNote = el('p', { class: 'zone', 'aria-live': 'polite' });
// Reset snake: fresh arena and habit table, jump to ×5 and start training straight away (owner request).
const resetSnakeBtn = button('Reset snake', () => { stopTrain(); resetAll(); speedSeg.set(1, true); startTrain(); T.show(boardStage); toast(eps === 0 ? 'Fresh snake, no dice: pure habit from move one. Training at ×5' : 'Fresh snake: its habit table is empty again. Training at ×5'); }, 'ghost');
const sMet = stat('Situations', '0'), sTest = stat('No dice', '–'), sDice = stat('Dice rolls', '0');
sMet.title = 'How many different situations (danger + food direction + heading) the snake has seen. Its table has a row for each.';
sDice.title = 'Random moves in the current attempt.';
sAvg.title = 'Average food over the last 10 attempts. Higher is better.';
sTest.title = 'Average food in 5 test games played with no dice and no learning.';
T.main.append(T.gate(2, el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'Explore or exploit?'), el('span', { class: 'pill' }, 'trying vs using')),
  el('div', { class: 'grid-2' },
    el('div', { class: 'col' }, epsS, el('div', { class: 'controls' }, resetSnakeBtn), zoneNote),
    el('div', { class: 'col' }, el('div', { class: 'stat-row three' }, sMet, sTest, sDice),
      el('p', { class: 'note', style: { margin: 0 } }, 'At ×1 or ×5 speed, a 🎲 on the board marks each random move.'),
      el('p', { class: 'note', style: { margin: 0 } }, '“No dice” is a test: 5 games using only its best habits, with no learning. The gap to the training score is the price of exploring.'))))));
function epsZone(v) { return v === 0 ? 'pure habit' : v < 0.06 ? 'curious' : v < WILD_EPS ? 'restless' : 'dice-mad'; }

/* =====================================================================
   Panel 4: the rival
   ===================================================================== */
const sRounds = stat('Rounds', '0'), sShare = stat('Food share', '–'), sChg = stat('Flipped', '–');
sShare.title = `Share of the food each snake ate in the last 20 rounds (${NAMES[0]} : ${NAMES[1]}).`;
sChg.title = 'Share of known situations where the best move changed over the last 10 rounds.';
const newRivalBtn = button('New rival', () => { agents[1] = S.makeAgent(); duel.snap = null; if (rivalOn) newGame(); toast(`${NAMES[1]} starts over with an empty habit table.`); }, 'ghost');
const duelBox = el('div');
const duelNote = el('p', { class: 'zone', 'aria-live': 'polite' }, `Switch on “Rival snake” to start a duel. It takes you back up to the arena.`);
T.main.append(T.gate(3, el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'Two learners, one board'), rivalSwitch),
  duelNote,
  el('div', { style: { margin: '0 0 10px' } }, el('span', { class: 'pill' }, `${NAMES[0]} (plain) vs ${NAMES[1]} (striped)`)),
  el('div', { class: 'stat-row three' }, sRounds, sShare, sChg),
  el('p', { class: 'note', style: { margin: '8px 0 0' } }, `Food share: ${NAMES[0]} : ${NAMES[1]} over the last 20 rounds. Flipped: how many situations got a new favourite move in the last 10 rounds.`),
  el('div', { class: 'chart-head' }, el('h3', {}, 'Food per round'), el('span', { class: 'muted small' }, 'average of the last 10 rounds · higher = more food')),
  duelBox,
  el('div', { class: 'controls', style: { marginTop: '10px' } }, newRivalBtn))));
const duelChart = new LineChart(duelBox, { series: [{ name: `${NAMES[0]} (plain)`, color: ACCENT }, { name: `${NAMES[1]} (striped)`, color: RIVAL }], yMin: 0, height: 130, maxPoints: 300, xLabel: 'rounds →' });
duelChart.push([0, 0]);
T.main.append(el('p', { class: 'credit' }, 'How it learns: Q-learning (the Q stands for the “quality” score of each move) with a table of 1,024 situations × 3 moves (turn left, straight, turn right). A situation is 10 yes/no facts: danger ahead/left/right, heading, which way the food is, and whether the rival is nearer to it. All in your browser, no network needed.'));

/* =====================================================================
   Game loop
   ===================================================================== */
function newGame() {
  game = S.makeGame(rivalOn ? 2 : 1, gameSeed++);
  frames = [snapFrame(null)]; explored = 0; lastMove = null; sDice.set('0');
  sScore.set('0'); sAtt.set(String(attempts + 1));
}
function snapFrame(res) {
  return { b: game.snakes.map(s => (s.alive ? s.body.map(p => p.x + p.y * N) : null)), f: game.food ? game.food.x + game.food.y * N : -1, res };
}
function moveOnce() {
  if (pauseT > 0) return;
  const g = game;
  const ks = g.snakes.map((s, i) => (s.alive ? S.stateKey(g, i) : -1));
  const ch = g.snakes.map((s, i) => (s.alive ? S.choose(agents[i], ks[i], eps, R) : null));
  const res = S.step(g, ch.map(c => (c ? c.a : 1)));
  g.snakes.forEach((s, i) => { if (ch[i]) S.learn(agents[i], ks[i], ch[i].a, res[i].reward, res[i].died ? 0 : S.stateKey(g, i), res[i].died, { gamma }); });
  if (ch[0]?.explored) { explored++; }
  lastMove = { ch, res };
  if (frames.length < 4000) frames.push(snapFrame(res.map((r, i) => (ch[i] ? { ...r, x: ch[i].explored } : null))));
  if (res[0].ate) onFood();
  if (S.over(g) || g.steps >= 5000) endGame();
}
function onFood() {
  const sc = game.snakes[0].score; sScore.set(String(sc));
  if (!firstFood) { firstFood = true; toast('First food! +10. It will now lean toward whatever led here.', 2600); }
}
function endGame() {
  const g = game, sc = g.snakes.map(s => s.score);
  attempts++;
  const rec = { frames, n: g.snakes.length, why: lastMove?.res.map(r => r?.why) };
  if (sc[0] > 0 || !lastReplay) lastReplay = rec;
  if (rivalOn) endDuelRound(sc); else endSolo(sc[0]);
  // exploration bookkeeping (mission 3)
  if (eps > 0) freshZero = false;
  if (eps === 0 && freshZero) { zeroCount++; zeroAvg.push(sc[0]); }
  if (eps >= WILD_EPS) wildCount++;
  checkExplore();
  if (speed <= 1 && !reduced) pauseT = 0.45;
  newGame();
  if (!tipShown && attempts === 25 && speed < 3 && !done(0)) { tipShown = true; toast('Tip: Max speed skips through hundreds of attempts.', 2600); }
}
function endSolo(sc) {
  soloScores.push(sc);
  const a10 = avg(soloScores.slice(-10));
  sAvg.set(a10.toFixed(1));
  if (sc > best) { if (best >= 5 && speed <= 2) toast(`New best: ${sc} food in one attempt!`, 1600); best = sc; sBest.set(String(best)); }
  soloAvg.push(a10);
  if (soloScores.length % 10 === 0) runTests();
  chartDirty = true;
  if (!done(0) && soloScores.length >= 10 && a10 >= GOAL) {
    sAvg.classList.add('hot');
    toast(`Average ${a10.toFixed(1)} food after ${soloScores.length} attempts, learned from points alone!`, 3600);
    T.complete(0);
  }
}
function runTests() {
  let t = 0; for (let k = 0; k < 5; k++) t += S.playGame([agents[0]], testSeed++, { eps: 0, learnOn: false })[0];
  const v = t / 5; testPts.push([soloAvg.length - 1, v]); sTest.set(v.toFixed(1));
}

/* ---------- Duel ---------- */
function endDuelRound(sc) {
  duel.rounds++;
  duel.food[0].push(sc[0]); duel.food[1].push(sc[1]);
  const last = k => duel.food[k].slice(-20).reduce((a, b) => a + b, 0);
  const tot = last(0) + last(1), share = tot ? last(0) / tot : 0.5;
  sRounds.set(String(duel.rounds)); sShare.set(tot ? `${Math.round(share * 100)} : ${100 - Math.round(share * 100)}` : '–');
  if (duel.rounds === 10) duel.firstShare = share;
  if (!duel.snap || duel.rounds % 10 === 0) {
    if (duel.snap) { duel.change = [S.habitChange(duel.snap[0], agents[0]), S.habitChange(duel.snap[1], agents[1])]; sChg.set(`${pct(duel.change[0])} · ${pct(duel.change[1])}`); }
    duel.snap = [S.habits(agents[0]), S.habits(agents[1])];
  }
  if (sc[1] > 0 && duel.food[1].reduce((a, b) => a + b, 0) === sc[1]) toast(`${NAMES[1]} grabbed its first food!`, 1800);
  duelDirty = true;
  duelNote.textContent = duel.rounds < DUEL_N ? `Round ${duel.rounds} of ${DUEL_N}. Watch the food share drift as each snake adapts to the other.` : 'Keep them going: neither snake’s best move stays put for long, because the other keeps changing too.';
  if (!done(3) && duel.rounds >= DUEL_N) {
    const from = duel.firstShare ?? 0.5;
    toast(`After ${duel.rounds} rounds the food share went from ${Math.round(from * 100)}:${100 - Math.round(from * 100)} to ${Math.round(share * 100)}:${100 - Math.round(share * 100)}. Each learns from the other.`, 4200);
    T.complete(3);
  }
}
function setRival(on) {
  rivalOn = on; boardKey.querySelector('.rival-key').hidden = !on;
  if (on && !duel.rounds) duelNote.textContent = `Duel on! ${NAMES[1]} starts knowing nothing. Watch the board.`;
  if (on) speedSeg.set(1, true); // the duel runs at ×5 (owner request), like Reset snake
  newGame(); if (!training) startTrain();
  if (on) T.show(boardStage);
  toast(on ? `${NAMES[1]} (striped) joins the board at ×5. Same food, two learners.` : `${NAMES[0]} has the board to itself again.`);
}

/* ---------- Exploration mission ---------- */
function paintZone() {
  const low = Math.min(zeroCount, STUCK_N), high = Math.min(wildCount, WILD_N);
  let hint = '';
  if (eps === 0 && !freshZero && !done(2)) hint = ' Habits it already has will stick. Press “Reset snake” to see a brand-new snake with no dice.';
  zoneNote.textContent = `${low >= STUCK_N ? '✓' : '○'} 0% from a fresh start: ${low}/${STUCK_N} attempts   ${high >= WILD_N ? '✓' : '○'} ${WILD_EPS * 100}%+: ${high}/${WILD_N} attempts.${hint}`;
}
let stuckToast = false, wildToast = false;
function checkExplore() {
  if (zeroCount >= STUCK_N && !stuckToast) { stuckToast = true; toast(`Stuck in a habit: ${avg(zeroAvg).toFixed(1)} food per attempt, only ${S.discovered(agents[0])} situations ever seen. Add a little dice to break out!`, 4200); }
  if (wildCount >= WILD_N && !wildToast) { wildToast = true; const tr = avg(soloScores.slice(-20)); toast(`Never settles: ${tr.toFixed(1)} food per attempt while its best habits score ${sTest.querySelector('.v').textContent}. Too many dice rolls.`, 4200); }
  paintZone();
  if (!done(2) && zeroCount >= STUCK_N && wildCount >= WILD_N) {
    setTimeout(() => toast('The sweet spot is a little dice: about 1–5% here.', 3400), 4400);
    T.complete(2);
  }
}

/* ---------- Training controls ---------- */
function beckonTrain() { beckon(trainBtn); overlay.textContent = 'Press ▶ Train to start'; }
function startTrain() { unbeckon(trainBtn); overlay.textContent = ''; training = true; trainBtn.textContent = '⏸ Pause'; trainBtn.classList.add('active'); }
function stopTrain() { training = false; trainBtn.textContent = '▶ Train'; trainBtn.classList.remove('active'); }
function resetAll() {
  agents = [S.makeAgent(), S.makeAgent()];
  attempts = 0; soloScores = []; soloAvg = []; testPts = []; best = 0; firstFood = false; lastReplay = null;
  freshZero = eps === 0; zeroCount = 0; zeroAvg = [];
  duel = { rounds: 0, food: [[], []], share: [], firstShare: null, snap: null, change: [0, 0] };
  sAvg.set('–'); sBest.set('0'); sTest.set('–'); sMet.set('0'); sAvg.classList.remove('hot');
  sRounds.set('0'); sShare.set('–'); sChg.set('–'); duelChart.reset(); duelChart.push([0, 0]);
  chartDirty = true; newGame(); paintZone(); draw(); paintStrip();
}

/* =====================================================================
   Drawing
   ===================================================================== */
function drawBoard(g2, bodies, food, { trail = null, dead = [] } = {}) {
  g2.fillStyle = '#0a0c1c'; g2.fillRect(0, 0, BW, BW);
  g2.fillStyle = 'rgba(255,255,255,.035)';
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if ((x + y) & 1) g2.fillRect(x * CELL, y * CELL, CELL, CELL);
  if (food >= 0) {
    const x = food % N, y = (food / N) | 0, cx = x * CELL + CELL / 2, cy = y * CELL + CELL / 2 + 1;
    g2.fillStyle = FOOD; g2.beginPath(); g2.arc(cx, cy, CELL * 0.32, 0, 7); g2.fill();
    g2.fillStyle = '#5EE6C9'; g2.beginPath(); g2.ellipse(cx + 4, cy - CELL * 0.34, 5, 2.6, -0.5, 0, 7); g2.fill();
  }
  bodies.forEach((b, i) => {
    if (!b) return;
    const col = i ? RIVAL : ACCENT;
    for (let k = b.length - 1; k >= 0; k--) {
      const x = b[k] % N, y = (b[k] / N) | 0, inset = k ? 3 : 1.5;
      g2.fillStyle = col; g2.globalAlpha = (k ? 0.95 - 0.4 * k / b.length : 1) * (trail ? 0.35 : 1);
      g2.beginPath(); g2.roundRect(x * CELL + inset, y * CELL + inset, CELL - 2 * inset, CELL - 2 * inset, k ? 6 : 9); g2.fill();
      if (i && k && k % 2) { g2.fillStyle = 'rgba(10,12,28,.45)'; g2.fillRect(x * CELL + inset + 4, y * CELL + CELL / 2 - 2, CELL - 2 * inset - 8, 4); }
      g2.globalAlpha = 1;
    }
    // eyes on the head, facing its direction
    const h = b[0], hx = (h % N) * CELL + CELL / 2, hy = ((h / N) | 0) * CELL + CELL / 2;
    let dx = 0, dy = -1;
    if (b.length > 1) { const nx = b[1] % N, ny = (b[1] / N) | 0; dx = Math.sign((h % N) - nx); dy = Math.sign(((h / N) | 0) - ny); }
    const px = -dy, py = dx;
    g2.fillStyle = '#0a0c1c';
    for (const s of [-1, 1]) { g2.beginPath(); g2.arc(hx + dx * 5 + px * 6 * s, hy + dy * 5 + py * 6 * s, 3.2, 0, 7); g2.fill(); }
    if (dead.includes(i)) { g2.strokeStyle = BAD; g2.lineWidth = 3; g2.beginPath(); g2.arc(hx, hy, CELL * 0.55, 0, 7); g2.stroke(); }
  });
  if (trail) for (const t of trail) {
    const x = t.c % N, y = (t.c / N) | 0;
    g2.fillStyle = t.col; g2.globalAlpha = 0.2 + 0.75 * Math.min(1, Math.abs(t.v) / 10);
    g2.beginPath(); g2.roundRect(x * CELL + 2, y * CELL + 2, CELL - 4, CELL - 4, 6); g2.fill(); g2.globalAlpha = 1;
    if (t.label) { g2.fillStyle = '#0a0c1c'; g2.font = '700 12px "JetBrains Mono", monospace'; g2.textAlign = 'center'; g2.textBaseline = 'middle'; g2.fillText(t.label, x * CELL + CELL / 2, y * CELL + CELL / 2 + 0.5); }
  }
}
function draw() {
  const b = game.snakes.map(s => (s.alive ? s.body.map(p => p.x + p.y * N) : null));
  drawBoard(board.ctx, b, game.food ? game.food.x + game.food.y * N : -1);
  const g2 = board.ctx;
  if (lastMove?.ch[0]?.explored && game.snakes[0].alive && speed <= 1) {
    const h = game.snakes[0].body[0]; g2.font = '16px sans-serif'; g2.textAlign = 'center'; g2.textBaseline = 'middle';
    g2.fillText('🎲', Math.min(BW - 10, h.x * CELL + CELL), Math.max(10, h.y * CELL - 2));
  }
  g2.textAlign = 'left'; g2.textBaseline = 'top'; g2.font = '700 12px "Nunito Sans", sans-serif'; g2.fillStyle = 'rgba(246,241,231,.75)';
  g2.fillText(`Attempt ${attempts + 1}${rivalOn ? ' · duel' : ''}`, 8, 7);
}
function paintStrip() {
  const g = game, s = g.snakes[0];
  if (!s.alive) return;
  const v = S.senses(g, 0), key = S.stateKey(g, 0), q = agents[0].Q, o = key * 3, bestA = S.bestAction(agents[0], key);
  const chip = (txt, bad) => el('span', { class: 'chip' + (bad ? ' bad' : ' ok') }, bad ? `⚠ ${txt}` : `✓ ${txt}`);
  const foodDirs = ['ahead', 'left', 'right', 'behind'].filter((_, k) => v.food[k]);
  const max = Math.max(10, ...[0, 1, 2].map(a => Math.abs(q[o + a])));
  strip.replaceChildren(
    el('div', { class: 'sense-row' }, el('span', { class: 'k' }, 'Sees'), chip('ahead', v.danger[0]), chip('left', v.danger[1]), chip('right', v.danger[2]),
      el('span', { class: 'chip food' }, `food ${foodDirs.join(' + ') || 'here'}`), rivalOn ? el('span', { class: 'chip' + (v.rival ? ' bad' : '') }, v.rival ? 'rival nearer' : 'I’m nearer') : null),
    el('div', { class: 'k' }, `Habit scores for this situation`),
    ...[0, 1, 2].map(a => {
      const val = q[o + a], w = Math.abs(val) / max * 50;
      return el('div', { class: 'qrow' + (a === bestA ? ' best' : '') },
        el('span', { class: 'qa' }, S.ACTIONS[a]),
        el('span', { class: 'qt' }, el('span', { class: 'qf ' + (val < 0 ? 'neg' : 'pos'), style: { width: `${w}%`, [val < 0 ? 'right' : 'left']: '50%' } })),
        el('span', { class: 'qv' }, (val >= 0 ? '+' : '') + val.toFixed(1)));
    }));
  sMet.set(String(S.discovered(agents[0])));
  sDice.set(String(explored));
}
let chartDirty = true, duelDirty = false;
function paintCharts() {
  if (chartDirty) {
    chartDirty = false;
    const n = soloAvg.length, stride = Math.max(1, Math.ceil(n / 300));
    const pts = [0], test = [0];
    let ti = 0, lastT = 0;
    for (let i = 0; i < n; i += stride) {
      pts.push(soloAvg[i]);
      while (ti < testPts.length && testPts[ti][0] <= i) lastT = testPts[ti++][1];
      test.push(lastT);
    }
    chart.set(0, pts); chart.set(1, test); chart.set(2, pts.map(() => GOAL));
  }
  if (duelDirty) {
    duelDirty = false;
    const sm = k => duel.food[k].map((_, i) => avg(duel.food[k].slice(Math.max(0, i - 9), i + 1)));
    const a = sm(0), b = sm(1), stride = Math.max(1, Math.ceil(a.length / 300));
    duelChart.set(0, [0, ...a.filter((_, i) => i % stride === 0)]); duelChart.set(1, [0, ...b.filter((_, i) => i % stride === 0)]);
  }
}

/* =====================================================================
   Credit replay
   ===================================================================== */
let rp = null;   // { rec, i, t, hold, trail }
function startReplay() {
  if (!lastReplay) { toast('Nothing to replay yet: press Train first.'); return; }
  if (!firstFood) toast('No food eaten yet: this replay will only show blame for the crash.', 2600);
  rp = { rec: lastReplay, i: 0, t: 0, hold: 0, ev: null, shown: null }; endPass();
  replayCap.textContent = 'Replaying… gold trails show credit, pink shows blame.';
  drawReplay();
}
function skipToFood() {
  if (!rp || rp.stop) { startReplay(); if (!rp) return; }
  const f = rp.rec.frames;
  rp.shown = null; endPass();
  for (let j = rp.i + 1; j < f.length; j++) if (f[j].res?.[0]?.ate || j === f.length - 1) { rp.i = j - 1; rp.t = 1; rp.hold = 0; return; }
}
function endPass() { passBtn.disabled = true; unbeckon(passBtn); }
function passCredit() {
  if (!rp || rp.shown == null) return;
  const ev = eventTrail(rp.rec, rp.i), goal = Math.min(PASS_N, ev.out.length - 1);
  rp.shown = Math.min(rp.shown + 1, ev.out.length);
  drawReplay();
  if (rp.shown - 1 >= goal && !done(1)) {
    endPass();
    setTimeout(() => toast('The final move gets most of the credit. Older moves get less, but they still learn.', 3600), 600);
    T.complete(1);
  }
}
function eventTrail(rec, j) {
  // The cells each earlier move was made from, back to the previous food (or the start), with their credit.
  // back = 0 is the final move (full reward); each step further back is multiplied by gamma once more.
  const f = rec.frames, r = f[j].res[0], R0 = r.ate ? S.R_FOOD : r.died && r.why !== 'hunger' ? S.R_DIE : 0;
  let first = 0;
  for (let k = j - 1; k > 0; k--) if (f[k].res?.[0]?.ate) { first = k; break; }
  const out = [];
  for (let back = 0, k = j - 1; k >= first && back <= 40; k--, back++) {
    const b = f[k].b[0]; if (!b) break;
    const v = R0 * Math.pow(gamma, back);
    out.push({ c: b[0], v, col: R0 >= 0 ? FOOD : BAD, label: back < 4 && Math.abs(v) >= 0.05 ? (v > 0 ? '+' : '−') + (Math.abs(v) >= 0.95 ? Math.round(Math.abs(v)) : Math.abs(v).toFixed(1).slice(1)) : '' });
  }
  return { R0, out, j, why: r.why };
}
function drawReplay() {
  if (!rp) {
    const g2 = replayCv.ctx; drawBoard(g2, [], -1);
    g2.fillStyle = 'rgba(246,241,231,.7)'; g2.font = '700 15px "Nunito Sans", sans-serif'; g2.textAlign = 'center'; g2.textBaseline = 'middle';
    g2.fillText('Press “Replay last game”', BW / 2, BW / 2); return;
  }
  const fr = rp.rec.frames[rp.i];
  const ev = rp.hold > 0 ? eventTrail(rp.rec, rp.i) : null;
  const dead = fr.res ? fr.res.map((r, k) => (r?.died ? k : -1)).filter(k => k >= 0) : [];
  // A dead snake's body is gone from this frame: draw it from the frame before so the crash is visible.
  const bodies = fr.b.map((b, k) => b || (dead.includes(k) && rp.i > 0 ? rp.rec.frames[rp.i - 1].b[k] : null));
  drawBoard(replayCv.ctx, bodies, fr.f, { trail: ev ? (rp.shown != null ? ev.out.slice(0, rp.shown) : ev.out) : null, dead });
  const g2 = replayCv.ctx;
  if (ev && ev.R0 > 0 && fr.b[0]) {   // ring the cell where the food was eaten
    const h = fr.b[0][0], x = (h % N) * CELL + CELL / 2, y = ((h / N) | 0) * CELL + CELL / 2;
    g2.strokeStyle = FOOD; g2.lineWidth = 3; g2.beginPath(); g2.arc(x, y, CELL * 0.6, 0, 7); g2.stroke();
  }
  g2.textAlign = 'left'; g2.textBaseline = 'top'; g2.font = '700 12px "Nunito Sans", sans-serif'; g2.fillStyle = 'rgba(246,241,231,.75)';
  g2.fillText(`Replay · move ${rp.i} of ${rp.rec.frames.length - 1}`, 8, 7);
  if (ev) {
    if (ev.R0 > 0 && rp.shown != null) {
      const back = rp.shown - 1, v = ev.out[back].v, left = Math.min(PASS_N, ev.out.length - 1) - back;
      replayCap.innerHTML = back === 0
        ? `<b>+10 for food</b> on move ${rp.i}. But the moves before set it up. Press <b>◀ Pass the credit back</b> to see what the move before gets.`
        : `${back} move${back > 1 ? 's' : ''} back: <b>+${v.toFixed(v >= 1 ? 1 : 2)}</b>. Each step back, the credit is multiplied by ${gamma.toFixed(2)}.${left > 0 ? ` ${left} more.` : ''}`;
    } else if (ev.R0 > 0) {
      const tail = ev.out.length - 1, lastV = ev.out.at(-1)?.v ?? 0;
      replayCap.innerHTML = `<b>+10 for food</b> on move ${rp.i}. The move before it gets <b>${(10 * gamma).toFixed(1)}</b>, the one before that <b>${(10 * gamma * gamma).toFixed(1)}</b>… ${tail} moves back: ${lastV.toFixed(2)}.`;
    } else if (ev.R0 < 0) replayCap.innerHTML = `<b>−10 for crashing</b> (${ev.why === 'rival' ? 'into the rival' : ev.why === 'head-on' ? 'head-on' : ev.why === 'itself' ? 'into itself' : 'into the wall'}). The blame fades back the same way: ${(-10 * gamma).toFixed(1)}, ${(-10 * gamma * gamma).toFixed(1)}…`;
    else replayCap.innerHTML = '<b>Time’s up:</b> no food for too long ends the attempt. No points either way.';
  }
}
function tickReplay(dt) {
  if (!rp) return;
  const f = rp.rec.frames;
  if (rp.hold > 0) {
    rp.hold -= dt;
    if (rp.hold <= 0) { if (rp.i >= f.length - 1) { rp.stop = true; replayCap.append(' Replay over.'); drawReplay(); } }
    return;
  }
  if (rp.stop) return;
  rp.t += dt * (reduced ? 6 : 9);
  while (rp.t >= 1 && rp.i < f.length - 1) {
    rp.t -= 1; rp.i++;
    const r = f[rp.i].res?.[0];
    if (r?.ate || rp.i === f.length - 1) {
      rp.hold = r?.ate ? 2.4 : 3; rp.t = 0;
      // Mission 2: stop at a food with a few moves behind it, and let the learner pass the credit back.
      if (r?.ate && !done(1) && T.stage() >= 1 && eventTrail(rp.rec, rp.i).out.length >= 4) {
        rp.hold = Infinity; rp.shown = 1; passBtn.disabled = false; beckon(passBtn);
      }
      drawReplay();
      return;
    }
  }
  drawReplay();
}

/* =====================================================================
   Main loop
   ===================================================================== */
const loop = new Loop(dt => {
  const t0 = performance.now();
  if (pauseT > 0) pauseT -= dt;
  if (training && pauseT <= 0) {
    // `training` is re-checked each move: a mission that completes mid-frame pauses at once.
    if (RATES[speed] === Infinity) { while (training && performance.now() - t0 < 9) moveOnce(); }
    else {
      acc += dt * RATES[speed];
      let n = Math.min(400, Math.floor(acc)); acc -= n;
      while (n-- > 0 && training && pauseT <= 0) moveOnce();
      if (pauseT > 0) acc = 0;
    }
  }
  draw();
  stripT += dt;
  if (stripT > (speed <= 1 ? 0 : 0.15)) { stripT = 0; paintStrip(); }
  paintCharts();
  tickReplay(dt);
});

/* ---------- Go ---------- */
newGame(); paintZone(); draw(); paintStrip(); drawReplay();
loop.start(); beckonTrain();    // no auto-start: the learner presses Train to begin mission 1
// Each later mission starts with the learner's own press: the arena pauses when it appears.
T.onStage(st => {
  if (st < 1 || st > 3) return;
  stopTrain();
  if (st === 1 && !lastReplay) return;   // a returning learner has no game to replay yet: ▶ Train (pulsing) comes first
  unbeckon(trainBtn); unbeckon(replayBtn); unbeckon(epsS);
  if (st === 1) {
    beckon(replayBtn); replayCap.textContent = 'Press ⏪ Replay last game to watch where the credit goes.';
    overlay.textContent = 'Paused: read mission 2';
  }
  if (st === 2) {
    zeroCount = 0; wildCount = 0; zeroAvg = []; freshZero = false; stuckToast = wildToast = false; paintZone();   // counted from this mission on
    beckon(epsS); overlay.textContent = 'Paused: read mission 3';
  }
  if (st === 3) { beckon(rivalSwitch); overlay.textContent = 'Paused: flip the Rival snake switch'; duelNote.textContent = 'Flip the Rival snake switch on to start a duel. It takes you back up to the arena.'; }
});
// Pause on mission complete (owner request): the arena stops so the finished result stays on screen,
// and a credit replay holds on the food that completed mission 2.
T.onComplete(i => {
  if (training) { stopTrain(); overlay.textContent = 'Paused so you can see the result'; }
  if (i === 3) duelNote.textContent = 'Paused so you can see the result. Press ▶ Train to keep them going: neither snake’s best move stays put for long.';
  if (i === 1 && rp && !rp.stop) { rp.hold = Infinity; replayCap.append(' Paused here so you can see the credit. Press Next food ⏭ to carry on.'); }
});
document.addEventListener('visibilitychange', () => { if (document.hidden) loop.stop(); else loop.start(); });

window.__snake = {
  get attempts() { return attempts; }, get avg10() { return avg(soloScores.slice(-10)); }, get best() { return best; },
  get zero() { return zeroCount; }, get wild() { return wildCount; }, get duel() { return duel.rounds; }, get met() { return S.discovered(agents[0]); },
  get test() { return sTest.querySelector('.v').textContent; }, get training() { return training; }, get replay() { return rp ? rp.i : -1; }, setSpeed: i => speedSeg.set(i, true),
};
