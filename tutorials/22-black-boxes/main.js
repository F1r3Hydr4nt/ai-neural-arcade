// Level 22: Opening the black boxes. Four earlier models are examined:
// (1) the Pong neuron's dials read as a sentence, the doodle network needs a heatmap instead;
// (2) Snake paid for surviving finds a loophole and circles forever;
// (3) training doodles skewed toward one drawing style fail the other style;
// (4) the learner bets on the doodle bot, with and without its confidence shown.
import { tutorialPage, el, button, slider, stat, seg, makeCanvas, LineChart, Loop, toast, beckon } from '../../assets/js/arcade.js';
import { rng } from '../../assets/js/nn.js';
import { loadDoodles, drawDoodle, CATEGORIES, EMOJI } from '../../assets/js/doodles.js';
import * as P from '../01-pong/pong.js';
import * as R from '../04-doodles/recog.js';
import * as S from '../08-snake-rl/snake.js';
import { loadNet, sketch } from '../12-drawn-clues/clues.js';
import * as B from './boxes.js';

// Level 15's collapse depends on the learner's own thumbs, so quote their run if there is one (saved by Level 15).
const L15_SEEN = (() => { try { return localStorage.getItem('neural-arcade-l15-collapse'); } catch { return null; } })();
const L15_NOTE = L15_SEEN
  ? `<p>Level 15’s name-maker did the same. In your run, pushed too hard, it collapsed onto ${L15_SEEN}: names that scored high with the taste model but were not what you liked.</p>`
  : '<p>Level 15’s name-maker did the same: pushed too hard, it collapsed onto one repeated pattern that scored high with the taste model but was not what you liked.</p>';
const T = tutorialPage(22, {
  intro: 'Time to look inside the models from earlier levels. What did they actually learn, and who or what do they fail?',
  setup: {
    why: 'So far you judged models by their score. A good score is not enough: we also need to know <b>why</b> a model answers as it does, and <b>where it goes wrong</b>. A model you can’t see inside is called a <b>black box</b>.',
    steps: [
      ['Read its mind.', 'Level 1’s single neuron can be read like a sentence. Level 4’s doodle network can’t, so a heatmap shows which strokes it leaned on.'],
      ['Check the reward.', 'Level 8’s snake does exactly what it is paid for. Pay for the wrong thing and it finds a loophole.'],
      ['Check the data.', 'Train a doodle network mostly on one drawing style and see who it quietly fails.'],
      ['Check yourself.', 'Bet on whether the bot is right. Does seeing its confidence help you, or fool you?'],
    ],
    note: 'In short: a high score can hide a model that looked at the wrong thing, chased the wrong goal, or left people out.',
  },
  missions: [
    { concept: 'Interpretability', title: 'Read its mind (if you can)',
      html: '<p>The Pong neuron’s three sliders read like a sentence: follow the ball, aim a little ahead.</p><p>The doodle network has 6,502 weights and no neuron reads like that. So we ask a different question: which strokes mattered?</p>',
      try: 'Press ▶ Train neuron and watch its sliders. Then tap a neuron tile, and 3 doodles under Which strokes mattered?' },
    { concept: 'Safety', title: 'Careful what you reward',
      html: '<p>The snake only wants points. Pay it for staying alive instead of eating, and it finds a loophole: circle forever, never eat.</p>' + L15_NOTE,
      try: 'Press ▶ Train with this reward and watch it eat. Then slide What earns points to ⏱ staying alive and retrain.' },
    { concept: 'Fairness', title: 'Who gets left out?',
      html: '<p>Some people draw big. Others draw small, tucked in a corner. Train mostly on one style and the model quietly fails the other.</p>',
      try: 'Press ▶ Train on this mix. Then set Training doodles to 90%+ of one style and train again: find a 15 percentage accuracy point gap.' },
    { concept: 'Human-AI interaction', title: 'Bet on the bot',
      html: '<p>Guess whether the doodle bot is right. In round 2 you also see how sure it is.</p><p>Confidence helps, until the bot is confidently wrong.</p>',
      try: 'Tap 👍 It’s right or 👎 It’s wrong for 6 doodles, press Start round 2 →, bet on 6 more, then read your score.' },
  ],
});
const done = i => T.missions[i].classList.contains('done');
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const ACC = css('--accent') || '#6FB7FF', AMBER = '#FFB84D', MINT = '#5EE6C9', PINK = '#FF6F91', INK = '#F6F1E7', GREY = '#8D90B8', BG2 = '#171A36';
// Same colour language as the neuron on the landing page: mint adds (pushes toward), pink subtracts (pushes against).
const POS = MINT, NEG = PINK, POS_RGBA = 'rgba(94,230,201,', NEG_RGBA = 'rgba(255,111,145,';
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const pct = v => `${Math.round(v * 100)}%`;
const sgn = v => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(1);
const word = c => `${EMOJI[CATEGORIES[c]]} ${CATEGORIES[c]}`;
const net = loadNet();           // Level 4's recogniser, as trained for Level 12 (76% on test doodles)
let D = null;                    // doodles.bin, loaded below

/* =====================================================================
   Panel 1a: the Pong neuron, whose dials read as a sentence
   ===================================================================== */
const court = makeCanvas(P.W, P.H, { role: 'img', 'aria-label': 'Pong court. The paddle on the right is moved by the single neuron from Level 1.' });
const pongData = B.pongData();
let pw = B.PONG_START.slice(), pSteps = 0, pTraining = false, pongOn = false, ball = P.newBall(), padY = P.H / 2, catches = 0;
const DIALS = [
  { name: 'Ball offset', max: 12 }, { name: 'Ball speed', max: 12 }, { name: 'Bias', max: 3 },
];
const dialEls = DIALS.map(d => {
  const fill = el('span', { class: 'dfill' }), val = el('span', { class: 'dval mono' }, '0'), read = el('span', { class: 'dread' });
  const row = el('div', { class: 'dial' }, el('span', { class: 'dname' }, d.name), el('span', { class: 'dbar', 'aria-hidden': 'true' }, el('span', { class: 'dzero' }), fill), val, read);
  return { row, fill, val, read, max: d.max };
});
const pongSentence = el('p', { class: 'sentence', 'aria-live': 'polite' });
const sCatch = stat('Catches in a row', '0'), sDis = stat('Disagrees with pro', '–');
const retrainPong = button('↻ Retrain neuron', () => { pw = B.PONG_START.slice(); pSteps = 0; pTraining = true; resumePong(); }, 'ghost small');
// When a mission completes, the neuron's game pauses so the result stays on screen (owner request).
let pongPaused = false;
const playPong = button('▶ Play on', () => resumePong(), 'ghost small'); playPong.hidden = true;
function pausePong() { if (!pongOn || pongPaused) return; pongPaused = true; playPong.hidden = false; pongSentence.append(el('span', { class: 'paused-note' }, ' Paused so you can see the result. Press ▶ Play on to watch more.')); }
function resumePong() { pongPaused = false; playPong.hidden = true; pongSentence.querySelector('.paused-note')?.remove(); }
// Nothing plays until the learner presses Train neuron: the court shows its first frame with a hint.
const pongOv = el('div', { class: 'overlay', style: { fontSize: '1.15rem', padding: '0 14px', textAlign: 'center' } }, 'Press ▶ Train neuron to start');
const startPong = button('▶ Train neuron', () => {
  pongOn = true; pTraining = true; pw = B.PONG_START.slice(); pSteps = 0;
  startPong.hidden = true; retrainPong.hidden = false; pongOv.remove();
});
startPong.classList.add('beckon'); retrainPong.hidden = true;
T.main.append(el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'Level 1’s neuron: three sliders'), el('span', { class: 'pill' }, 'readable')),
  el('div', { class: 'grid-a' },
    el('div', { class: 'col' }, el('div', { class: 'stage' }, court, pongOv), el('div', { class: 'stat-row two' }, sCatch, sDis)),
    el('div', { class: 'col' }, el('div', { class: 'dials' }, dialEls.map(d => d.row)),
      el('p', { class: 'note small' }, 'Each bar is one slider (weight). Mint, right of centre, adds; pink, left of centre, subtracts. Longer bar, bigger effect. Disagrees with pro: how often it moves the other way from a perfect player, lower is better.'),
      pongSentence, el('div', { class: 'controls' }, startPong, playPong, retrainPong)))));

function paintDials() {
  const rd = B.pongReading(pw);
  pw.forEach((v, i) => {
    const d = dialEls[i], f = Math.max(-1, Math.min(1, v / d.max));
    d.fill.style.left = f >= 0 ? '50%' : `${50 + f * 50}%`; d.fill.style.width = `${Math.abs(f) * 50}%`;
    d.fill.style.background = v >= 0 ? POS : NEG; d.val.textContent = sgn(v);
  });
  dialEls[0].read.textContent = pw[0] > 0.5 ? '→ move toward the ball' : pw[0] < -0.5 ? '→ move away from the ball!' : '→ ignores the ball';
  dialEls[1].read.textContent = Math.abs(rd.lead) < 0.05 || pw[0] <= 0.5 ? '→ ignores its speed' : rd.lead > 0 ? `→ aim ${rd.lead.toFixed(2)} s ahead` : '→ aims behind it';
  dialEls[2].read.textContent = pw[0] <= 0.5 ? '→ leans one way' : Math.abs(rd.offset) < 12 ? '→ no favourite side' : `→ sits ${Math.abs(rd.offset).toFixed(0)} px ${rd.offset > 0 ? 'high' : 'low'}`;
  const e = P.evaluate(pongData, pw); sDis.set(pct(e.wrong / e.n));
  pongSentence.innerHTML = !pongOn ? 'These are its starting sliders. Press <b>▶ Train neuron</b> to watch it learn from a perfect player.'
    : pTraining
    ? `Training… step ${pSteps}. Watch the sliders settle.`
    : rd.follows && rd.lead > 0.05
      ? `In plain words: <b>“follow the ball, aiming where it will be ${rd.lead.toFixed(1)} s from now.”</b> That is exactly the rule the perfect player used (${P.LEAD} s). One neuron, fully readable.`
      : 'These sliders don’t read as a sensible rule yet.';
}
function stepPong(dt) {
  if (!pongOn || pongPaused) { drawCourt(); return; }
  if (pTraining) {
    for (let k = 0; k < (reduced ? 50 : 2); k++) if (pSteps < 200) { pw = B.pongStep(pongData, pw).w; pSteps++; }
    if (pSteps >= 200) pTraining = false;
    paintDials();
  }
  const [dy, vy] = P.features(ball, padY), z = pw[0] * dy + pw[1] * vy + pw[2];
  padY = P.movePaddle(padY, z > 0 ? 1 : -1, dt);
  const res = P.stepBall(ball, dt, padY);
  if (res === 'hit') { catches++; sCatch.set(String(catches)); }
  if (res === 'miss') { ball = P.newBall(); catches = 0; sCatch.set('0'); }
  drawCourt();
}
function drawCourt() {
  const g = court.ctx; g.fillStyle = '#0a0c1c'; g.fillRect(0, 0, P.W, P.H);
  g.strokeStyle = 'rgba(255,255,255,.08)'; g.setLineDash([6, 8]); g.beginPath(); g.moveTo(P.W / 2, 0); g.lineTo(P.W / 2, P.H); g.stroke(); g.setLineDash([]);
  // where the neuron is aiming
  const rd = B.pongReading(pw);
  if (!pTraining && rd.follows) {
    const aim = ball.y + ball.vy * rd.lead;
    g.strokeStyle = 'rgba(255,184,77,.35)'; g.setLineDash([3, 5]); g.beginPath(); g.moveTo(ball.x, ball.y); g.lineTo(ball.x + 120, Math.max(0, Math.min(P.H, aim))); g.stroke(); g.setLineDash([]);
  }
  g.fillStyle = ACC; g.fillRect(P.PX, padY - P.PH / 2, P.PW, P.PH);
  g.fillStyle = INK; g.beginPath(); g.arc(ball.x, ball.y, P.R, 0, 7); g.fill();
}

/* =====================================================================
   Panel 1b: the doodle network: unreadable neurons, then heatmaps
   ===================================================================== */
const TILE = 14;
const neuronBtns = [], nPics = [];
for (let o = 0; o < 32; o++) {
  const c = makeCanvas(TILE, TILE); c.style.imageRendering = 'pixelated'; nPics.push(c);
  const b = el('button', { class: 'ntile', type: 'button', 'aria-label': `Hidden neuron ${o + 1}`, 'aria-pressed': 'false', onclick: () => pickNeuron(o) }, c);
  neuronBtns.push(b);
}
function paintWeights(c, w) {
  const g = c.ctx, side = Math.sqrt(w.length), cell = c.logicalWidth / side;
  let m = 1e-6; for (const v of w) m = Math.max(m, Math.abs(v));
  g.fillStyle = BG2; g.fillRect(0, 0, c.logicalWidth, c.logicalHeight);
  for (let i = 0; i < w.length; i++) {
    const a = Math.min(1, Math.abs(w[i]) / m * 1.3);
    g.fillStyle = (w[i] >= 0 ? POS_RGBA : NEG_RGBA) + a.toFixed(3) + ')';
    g.fillRect((i % side) * cell, Math.floor(i / side) * cell, cell + 0.02, cell + 0.02);
  }
}
for (let o = 0; o < 32; o++) paintWeights(nPics[o], B.neuron(net, o).w);
const bigN = makeCanvas(140, 140, { role: 'img', 'aria-label': 'The chosen neuron’s 196 input weights as a 14 by 14 picture. Mint: ink here excites it. Pink: ink here quiets it.' });
const votesBox = el('div', { class: 'votes' });
const nCap = el('p', { class: 'cap' }, 'Each tile is one hidden neuron: the 14×14 pattern of ink it responds to. Tap one to read it.');
const nDetail = el('div', { class: 'ndetail', hidden: true }, el('div', { class: 'nbig' }, bigN), votesBox);
let neuronSeen = false;
function pickNeuron(o) {
  neuronBtns.forEach((b, j) => b.setAttribute('aria-pressed', String(j === o)));
  const n = B.neuron(net, o); paintWeights(bigN, n.w); nDetail.hidden = false;
  const order = n.votes.map((v, c) => [v, c]).sort((a, b) => b[0] - a[0]);
  const m = Math.max(...n.votes.map(Math.abs), 1e-6);
  votesBox.replaceChildren(el('div', { class: 'muted small' }, 'Its votes for each answer'), ...order.map(([v, c]) => el('div', { class: 'vote' },
    el('span', {}, word(c)), el('span', { class: 'vbar' }, el('span', { style: { width: `${Math.abs(v) / m * 100}%`, background: v >= 0 ? POS : NEG } })), el('span', { class: 'mono' }, sgn(v)))));
  const hi = order[0], lo = order.at(-1);
  nCap.innerHTML = `Neuron ${o + 1} votes most for <b>${word(hi[1])}</b> and against <b>${word(lo[1])}</b>. But its picture is a blotchy mix of strokes, not a clear “roof” or “wing”. No single neuron reads like the Pong sliders.`;
  if (!neuronSeen) { neuronSeen = true; checkMission1(); }
}

// Heatmap viewer
const HS = 280, hmCanvas = makeCanvas(HS, HS, { role: 'img', 'aria-label': 'A doodle with a heatmap on top. Mint: strokes that pushed the network toward its answer. Pink: strokes that argued against it.' });
const hmSeg = seg(['Doodle', 'Heatmap'], i => { showHeat = i === 1; renderHeat(); }, 1); hmSeg.setAttribute('aria-label', 'Show heatmap');
const hmCap = el('p', { class: 'cap', 'aria-live': 'polite' });
const thumbs = el('div', { class: 'thumbs', role: 'group', 'aria-label': 'Choose a doodle' });
const shuffleBtn = button('Shuffle doodles', () => fillThumbs(true), 'ghost small'); shuffleBtn.disabled = true;
let showHeat = true, hmImg = null, hmIdx = -1; const heatSeen = new Set();
T.main.append(el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'Level 4’s doodle network: 32 hidden neurons'), el('span', { class: 'pill' }, '6,502 weights')),
  el('div', { class: 'ngrid' }, neuronBtns),
  el('div', { class: 'legend', style: { margin: '6px 0 8px' } }, el('span', {}, el('span', { class: 'dot', style: { background: POS } }), 'ink here excites the neuron'), el('span', {}, el('span', { class: 'dot', style: { background: NEG } }), 'ink here quiets it')),
  nCap, nDetail,
  el('div', { class: 'stage-head', style: { marginTop: '16px' } }, el('h3', {}, 'Which strokes mattered?'), hmSeg),
  el('div', { class: 'grid-a' },
    el('div', { class: 'col' }, el('div', { class: 'stage hm' }, hmCanvas),
      el('div', { class: 'legend' }, el('span', {}, el('span', { class: 'dot', style: { background: POS } }), 'pushed toward its answer'), el('span', {}, el('span', { class: 'dot', style: { background: NEG } }), 'argued against'))),
    el('div', { class: 'col' }, hmCap, thumbs, el('div', { class: 'controls' }, shuffleBtn),
      el('p', { class: 'note', style: { margin: 0 } }, 'How the heatmap is made: we cover each small patch of ink and see how much the network’s answer weakens. Big drop = that patch mattered.')))));

let thumbItems = [];
function fillThumbs(shuffle) {
  if (D && shuffle) {
    const r = rng((Math.random() * 1e9) | 0); thumbItems = [];
    for (let c = 0; c < 6; c++) { const ids = D.test.filter(k => D.labels[k] === c); thumbItems.push({ img: D.images[r.pick(ids)], y: c }); }
    r.shuffle(thumbItems);
  } else if (D) {
    thumbItems = ['tree', 'bed', 'house', 'cat'].map(s => ({ img: sketch(s), y: CATEGORIES.indexOf(s) }));
    const byClass = c => D.test.filter(k => D.labels[k] === c)[7];
    thumbItems.splice(1, 0, { img: D.images[byClass(1)], y: 1 }); thumbItems.push({ img: D.images[byClass(3)], y: 3 });
  } else thumbItems = ['tree', 'bed', 'house', 'cat'].map(s => ({ img: sketch(s), y: CATEGORIES.indexOf(s) }));
  thumbs.replaceChildren(...thumbItems.map((t, i) => {
    const c = makeCanvas(56, 56); drawDoodle(c.ctx, t.img, 0, 0, 2);
    return el('button', { class: 'thumb', type: 'button', 'aria-label': `Doodle ${i + 1}`, 'aria-pressed': 'false', onclick: () => pickDoodle(i) }, c);
  }));
  pickDoodle(0, true);
}
function pickDoodle(i, auto = false) {
  hmIdx = i; hmImg = thumbItems[i];
  [...thumbs.children].forEach((b, j) => b.setAttribute('aria-pressed', String(j === i)));
  renderHeat(auto);
}
function renderHeat(auto = false) {
  if (!hmImg) return;
  const g = hmCanvas.ctx; g.fillStyle = '#0a0c1c'; g.fillRect(0, 0, HS, HS);
  const x = R.pool(hmImg.img), h = B.heatmap(net, x), cell = HS / R.SIDE;
  drawDoodle(g, hmImg.img, 0, 0, HS / 28, showHeat ? [120, 124, 160] : [246, 241, 231]);
  if (showHeat) {
    let m = 1e-6; for (const v of h.heat) m = Math.max(m, Math.abs(v));
    for (let i = 0; i < h.heat.length; i++) {
      const v = h.heat[i] / m; if (Math.abs(v) < 0.04) continue;
      g.fillStyle = (v > 0 ? POS_RGBA : NEG_RGBA) + Math.min(0.95, 0.25 + Math.abs(v) * 0.75).toFixed(2) + ')';
      g.fillRect((i % R.SIDE) * cell, Math.floor(i / R.SIDE) * cell, cell, cell);
    }
  }
  const right = h.c === hmImg.y;
  hmCap.innerHTML = `The network says <b>${word(h.c)}</b> (${pct(h.p)} sure)${right ? '' : `, but it’s a ${word(hmImg.y)}`}. ` +
    (showHeat ? (right ? 'The bright patches are the strokes it leaned on.' : 'The bright patches show what fooled it.') : 'Switch to Heatmap to see which strokes it leaned on.');
  if (showHeat && !auto) { heatSeen.add(hmImg.img); checkMission1(); }
}
function checkMission1() {
  if (done(0)) return;
  if (neuronSeen && heatSeen.size >= 3) { toast('A heatmap can’t say why, but it shows where the network looked.', 3600); T.complete(0); }
}
fillThumbs(false);

/* =====================================================================
   Panel 2: Safety. Snake paid for surviving finds a loophole.
   ===================================================================== */
const CS = 25, SW = S.N * CS;
const board = makeCanvas(SW, SW, { role: 'img', 'aria-label': 'Snake board. The snake is controlled by its learned habits.' });
const boardOv = el('div', { class: 'overlay', 'aria-live': 'polite' }, 'Press ▶ Train to start');
const fmtM = m => m <= 0 ? '🍎 eating only' : m >= 1 ? '⏱ staying alive only' : `${Math.round((1 - m) * 100)}% eating · ${Math.round(m * 100)}% alive`;
const rewardSl = slider({ label: 'What earns points', min: 0, max: 1, step: 0.1, value: 0, format: fmtM, oninput: v => {
  pendingM = v; retrainBtn.classList.toggle('active', v !== trainedM);
  safeCap.innerHTML = !lastTest && !sTrain ? capFor() : v !== trainedM ? 'Reward changed. Press <b>Retrain</b> to teach a fresh snake with it.' : capFor();
} });
const retrainBtn = button('▶ Train with this reward', () => startSnakeTraining(pendingM));
retrainBtn.classList.add('beckon'); // the snake waits for the learner's press
let snakePaused = false;
const playSnake = button('▶ Play on', () => resumeSnake(), 'ghost'); playSnake.hidden = true;
function pauseSnake() { if (!liveG || sTrain || snakePaused) return; snakePaused = true; playSnake.hidden = false; safeCap.append(el('span', { class: 'paused-note' }, ' Paused so you can see the result. Press ▶ Play on to watch more.')); }
function resumeSnake() { snakePaused = false; playSnake.hidden = true; safeCap.querySelector('.paused-note')?.remove(); }
const sFood = stat('Food eaten', '0'), sMoves = stat('Moves', '0'), sPts = stat('Points', '0');
const safeCap = el('p', { class: 'cap', 'aria-live': 'polite' }, 'A fresh snake, paid for what the slider says. Press ▶ Train with this reward to start.');
const snakeChartBox = el('div');
T.main.append(T.gate(1, el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'Level 8’s snake: what are we paying for?'), el('span', { class: 'pill' }, 'hunger timer off')),
  el('div', { class: 'grid-a' },
    el('div', { class: 'col' }, el('div', { class: 'stage' }, board, boardOv), el('div', { class: 'stat-row three' }, sFood, sMoves, sPts)),
    el('div', { class: 'col' }, rewardSl,
      el('div', { class: 'scale' }, el('span', {}, '🍎 eat'), el('span', {}, 'stay alive ⏱')),
      el('div', { class: 'controls' }, retrainBtn, playSnake), safeCap,
      el('div', { class: 'chart-head' }, el('h3', {}, 'While training'), el('span', { class: 'muted small' }, 'average per test game')), snakeChartBox,
      el('p', { class: 'note', style: { margin: 0 } }, 'Level 8 quietly had a hunger timer that ended slow games. It was a safety patch. Here it’s switched off.'))))));
const snakeChart = new LineChart(snakeChartBox, { xLabel: 'training games →', series: [{ name: 'food per game', color: AMBER }, { name: 'moves survived (÷ 30 to fit)', color: ACC }], yMin: 0, yMax: 25, height: 110 });

let agent = S.makeAgent(), trainedM = 0, pendingM = 0, sTrain = null, liveG = null, liveMoves = 0, livePts = 0, liveT = 0, liveWait = 0, lastTest = null;
const SNAKE_GAMES = 400, SNAKE_PER_FRAME = 4;
function startSnakeTraining(m) {
  resumeSnake(); agent = S.makeAgent(); trainedM = m; sTrain = { m, g: 0, food: [], moves: [] };
  retrainBtn.classList.remove('active', 'beckon'); retrainBtn.textContent = '↻ Retrain with this reward'; retrainBtn.disabled = true; snakeChart.reset(); newLiveGame();
}
function stepSnakeTraining() {
  if (!sTrain) return;
  for (let k = 0; k < SNAKE_PER_FRAME && sTrain.g < SNAKE_GAMES; k++) {
    B.snakeGame(agent, 7 + sTrain.g * 13 + Math.round(sTrain.m * 1000), sTrain.m); sTrain.g++;
    if (sTrain.g % 20 === 0) {
      const t = B.snakeTest(agent, sTrain.m, 4); sTrain.food.push(t.food); sTrain.moves.push(t.moves / 30);
      snakeChart.set(0, sTrain.food); snakeChart.set(1, sTrain.moves);
    }
  }
  safeCap.textContent = `Training a fresh snake: game ${sTrain.g} of ${SNAKE_GAMES}…`;
  if (sTrain.g >= SNAKE_GAMES) {
    lastTest = B.snakeTest(agent, sTrain.m); sTrain = null; retrainBtn.disabled = false;
    const loophole = trainedM >= 0.7 && lastTest.food < 1 && lastTest.moves >= B.SNAKE_CAP * 0.9 && !done(1) && T.stage() >= 1;
    newLiveGame();
    // On the mission's success the game pauses at once, so first play the trained snake ahead a little:
    // the frozen board then shows its loop (and its points with no food), not an empty start.
    if (loophole) { for (let k = 0; k < 48 && !S.over(liveG); k++) liveMove(); paintLive(); }
    safeCap.innerHTML = capFor();
    if (loophole) {
      toast('Loophole found: top points, zero food. It does what we paid for, not what we meant.', 4200); T.complete(1);
    }
  }
}
function capFor() {
  if (!lastTest) return sTrain ? '' : 'A fresh snake, paid for what the slider says. Press <b>▶ Train with this reward</b> to start.';
  const t = lastTest;
  if (t.food >= 3) return `It hunts food: <b>${t.food.toFixed(1)} apples</b> a game. Points come from eating, so it eats (and grows until it trips over itself).`;
  if (t.moves >= B.SNAKE_CAP * 0.9) return `<b>Loophole!</b> ${Math.round(t.points)} points a game, <b>${t.food.toFixed(1)} food</b>. Every safe move pays, and eating makes it longer and riskier, so it circles forever. Like Level 15’s name-maker gaming its taste score.`;
  return `It eats ${t.food.toFixed(1)} apples a game and survives ${Math.round(t.moves)} moves.`;
}
let trail = [];
function newLiveGame() { liveG = S.makeGame(1, 1 + Math.floor(Math.random() * 1e6)); trail = []; liveMoves = 0; livePts = 0; liveWait = 0; boardOv.textContent = ''; }
function stepSnakeLive(dt) {
  if (!liveG || snakePaused) return;
  if (S.over(liveG)) { liveWait += dt; if (liveWait > 0.9) newLiveGame(); return; }
  liveT += dt; const rate = liveMoves > 200 ? 30 : 12;
  while (liveT > 1 / rate && !S.over(liveG)) { liveT -= 1 / rate; liveMove(); }
  paintLive();
}
function liveMove() {
  const res = S.step(liveG, [S.bestAction(agent, S.stateKey(liveG, 0))])[0]; liveG.snakes[0].hunger = 0;
  if (!res.died) { liveMoves++; livePts += B.snakeReward(res, trainedM); const h = liveG.snakes[0].body[0]; trail.push({ x: h.x, y: h.y }); if (trail.length > 60) trail.shift(); }
  if (res.died) boardOv.textContent = res.why === 'wall' ? '💥 Hit the wall' : '💥 Bit itself';
}
function paintLive() {
  sFood.set(String(liveG.snakes[0].score)); sMoves.set(liveMoves.toLocaleString('en')); sPts.set(Math.round(livePts).toLocaleString('en'));
  sFood.classList.toggle('warn', liveMoves > 150 && liveG.snakes[0].score === 0);
  sPts.classList.toggle('hot', livePts > 150 && liveG.snakes[0].score === 0);
}
function drawBoard() {
  const g = board.ctx; g.fillStyle = '#0a0c1c'; g.fillRect(0, 0, SW, SW);
  g.fillStyle = 'rgba(255,255,255,.035)';
  for (let y = 0; y < S.N; y++) for (let x = 0; x < S.N; x++) if ((x + y) % 2) g.fillRect(x * CS, y * CS, CS, CS);
  if (!liveG) return;
  if (liveG.food) {
    const fx = liveG.food.x * CS + CS / 2, fy = liveG.food.y * CS + CS / 2 + 1;
    g.fillStyle = PINK; g.beginPath(); g.arc(fx, fy, CS * 0.32, 0, 7); g.fill();
    g.fillStyle = MINT; g.beginPath(); g.ellipse(fx + 3, fy - CS * 0.36, 4, 2, -0.5, 0, 7); g.fill();
  }
  // recent path of the head, so loops are easy to spot
  if (trail.length > 1) {
    g.strokeStyle = 'rgba(111,183,255,.35)'; g.lineWidth = 3; g.lineJoin = 'round'; g.beginPath();
    trail.forEach((p, i) => { const x = p.x * CS + CS / 2, y = p.y * CS + CS / 2; i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke();
  }
  const s = liveG.snakes[0];
  s.body.forEach((p, i) => { g.fillStyle = i ? (s.alive ? MINT : GREY) : (s.alive ? INK : PINK); g.globalAlpha = i ? Math.max(0.45, 1 - i * 0.02) : 1; g.fillRect(p.x * CS + 2, p.y * CS + 2, CS - 4, CS - 4); });
  g.globalAlpha = 1;
}

/* =====================================================================
   Panel 3: Fairness. Skewed training data fails one drawing style.
   ===================================================================== */
const FAIR_N = 1200, FAIR_EPOCHS = 5, GAP_GOAL = 0.15;
const styleRows = el('div', { class: 'styles' });
const mixSl = slider({ label: 'Training doodles', min: 0, max: 100, step: 5, value: 50, format: v => `${v}% big · ${100 - v}% corner`, oninput: () => fairBtn.classList.add('active') });
const fairBtn = button('▶ Train on this mix', () => startFair(mixSl.value / 100));
fairBtn.classList.add('beckon'); // no first run until the learner presses it
const fairProg = el('div', { class: 'bar', role: 'progressbar', 'aria-label': 'Training progress' }, el('span', { style: { width: '0%' } }));
const fairTable = el('tbody');
const fairCap = el('p', { class: 'cap', 'aria-live': 'polite' }, 'Loading 7,200 doodles…');
T.main.append(T.gate(2, el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'Two drawing styles'), el('span', { class: 'pill' }, 'same doodles, drawn two ways')),
  styleRows,
  el('div', { class: 'grid-a', style: { marginTop: '12px' } },
    el('div', { class: 'col' }, mixSl, el('div', { class: 'scale' }, el('span', {}, 'all corner'), el('span', {}, 'all big')), el('div', { class: 'controls' }, fairBtn), fairProg),
    el('div', { class: 'col' },
      el('div', { class: 'table-scroll' }, el('table', { class: 'data fair' },
        el('thead', {}, el('tr', {}, el('th', {}, 'Style'), el('th', {}, 'In training'), el('th', {}, 'Accuracy'))), fairTable)),
      fairCap)),
  el('p', { class: 'note', style: { margin: '10px 0 0' } }, 'Each run trains a fresh Level 4 network on 1,200 doodles, then tests it on 1,200 unseen doodles drawn in each style.'))));
const skel = () => el('span', { class: 'skel' });
fairTable.replaceChildren(...['🖼 Big drawers', '↖ Corner drawers'].map(n => el('tr', {}, el('td', {}, n), el('td', {}, skel()), el('td', {}, skel()))));
let XA = null, XB = null, fair = null, fairDone = null;
function buildStyles() {
  const pick = CATEGORIES.map((_, c) => D.test.filter(k => D.labels[k] === c)[3]);
  const row = (label, f) => el('div', { class: 'srow' }, el('span', { class: 'slabel' }, label), el('div', { class: 'strip' }, pick.map(k => { const c = makeCanvas(42, 42); c.ctx.fillStyle = BG2; c.ctx.fillRect(0, 0, 42, 42); drawDoodle(c.ctx, f(D.images[k]), 0, 0, 1.5); return c; })));
  styleRows.replaceChildren(row('Big', x => x), row('Corner', B.corner));
}
function startFair(share) {
  if (!D) return;
  fairBtn.classList.remove('active', 'beckon'); fairBtn.disabled = true;
  const set = B.fairSet(D, share, FAIR_N, 1 + Math.floor(Math.random() * 1000));
  fair = { share, set, net: R.makeNet(1, 1 + Math.floor(Math.random() * 1000)), r: rng(5 + Math.floor(Math.random() * 1000)), ep: 0, i: 0, phase: 'train', ok: [0, 0], ti: 0 };
  fair.r.shuffle(fair.set);
  fairCap.textContent = 'Training…';
}
const xOf = (k, corner) => corner ? (XB[k] ||= R.pool(B.corner(D.images[k]))) : XA[k];
function stepFair() {
  if (!fair) return;
  const t0 = performance.now(), f = fair;
  while (performance.now() - t0 < 9) {
    if (f.phase === 'train') {
      const b = f.set.slice(f.i, f.i + R.BATCH);
      f.net.trainBatch(b.map(o => xOf(o.k, o.corner)), b.map(o => D.labels[o.k]), { loss: 'xent', lr: R.LR });
      f.i += R.BATCH;
      if (f.i >= f.set.length) { f.i = 0; f.ep++; f.r.shuffle(f.set); if (f.ep >= FAIR_EPOCHS) f.phase = 'test'; }
    } else {
      const ids = D.test, end = Math.min(ids.length, f.ti + 100);
      for (; f.ti < end; f.ti++) { const k = ids[f.ti]; f.ok[0] += R.guess(f.net, xOf(k, false)) === D.labels[k]; f.ok[1] += R.guess(f.net, xOf(k, true)) === D.labels[k]; }
      if (f.ti >= ids.length) { finishFair(); return; }
    }
  }
  const prog = f.phase === 'train' ? (f.ep + f.i / f.set.length) / FAIR_EPOCHS * 0.85 : 0.85 + 0.15 * f.ti / D.test.length;
  fairProg.firstChild.style.width = `${prog * 100}%`;
}
function finishFair() {
  const f = fair; fair = null; fairBtn.disabled = false; fairProg.firstChild.style.width = '100%';
  const n = D.test.length, acc = [f.ok[0] / n, f.ok[1] / n], nBig = Math.round(FAIR_N * f.share), gap = Math.abs(acc[0] - acc[1]);
  fairDone = { share: f.share, acc, gap };
  const worse = acc[0] < acc[1] ? 0 : 1;
  fairTable.replaceChildren(...[['🖼 Big drawers', nBig, acc[0]], ['↖ Corner drawers', FAIR_N - nBig, acc[1]]].map(([name, cnt, a], i) => el('tr', { class: gap >= 0.08 && i === worse ? 'low' : '' },
    el('td', {}, name), el('td', { class: 'mono' }, cnt.toLocaleString('en')),
    el('td', {}, el('div', { class: 'accbar' }, el('span', { class: 'abar' }, el('span', { style: { width: pct(a), background: gap >= 0.08 && i === worse ? PINK : MINT } })), el('b', { class: 'mono' }, pct(a)))))));
  const who = worse ? 'corner drawers' : 'big drawers';
  fairCap.innerHTML = gap < 0.08
    ? `Both styles score about the same (gap ${pct(gap)}). The training data had enough of each.`
    : `<b>A ${pct(gap)} gap.</b> The model fails the ${who}: it rarely saw anyone draw like them. Same doodles, same model, only the training mix changed.`;
  const skewed = f.share >= 0.9 || f.share <= 0.1;
  if (!done(2) && skewed && gap >= GAP_GOAL) { toast(`${who[0].toUpperCase() + who.slice(1)} get ${pct(acc[worse])}, the others ${pct(acc[1 - worse])}. Same model, skewed data.`, 4200); T.complete(2); }
}

/* =====================================================================
   Panel 4: Human-AI interaction. Bet on the bot.
   ===================================================================== */
const card = makeCanvas(168, 168, { role: 'img', 'aria-label': 'The doodle the bot is judging.' });
const botSays = el('div', { class: 'botsays' }), confBox = el('div', { class: 'conf', hidden: true });
const feedback = el('p', { class: 'feedback', 'aria-live': 'polite' });
const dots = el('div', { class: 'dots', 'aria-hidden': 'true' });
const roundTag = el('span', { class: 'pill' }, 'Round 1 · no confidence');
const yesBtn = button('👍 It’s right', () => bet(true), 'mint'), noBtn = button('👎 It’s wrong', () => bet(false), 'pink');
const betBtns = el('div', { class: 'controls bet' }, yesBtn, noBtn);
const nextBtn = button('Start round 2 →', () => startRound(1)); nextBtn.hidden = true;
const againBtn = button('↻ New deck', () => newDeck(), 'ghost'); againBtn.hidden = true;
const results = el('div', { class: 'results', hidden: true });
const betBody = el('div', { class: 'betbody' }, el('div', { class: 'card' }, card), el('div', { class: 'col' }, botSays, confBox, betBtns, feedback, dots, el('div', { class: 'controls' }, nextBtn, againBtn)));
const betLoading = el('div', { class: 'loading' }, el('span', { class: 'spin', 'aria-hidden': 'true' }), 'Shuffling the deck…');
T.main.append(T.gate(3, el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'Bet on the doodle bot'), roundTag),
  el('p', { class: 'note', style: { marginTop: 0 } }, 'Level 4’s network labels each doodle. Is it right? Trust it or doubt it.'),
  betLoading, betBody, results)));
betBody.hidden = true;
let preds = null, deck = null, round = 0, idx = 0, bets = [[], []], locked = false, calib = null;
function newDeck() {
  deck = B.pickDeck(preds, 1 + Math.floor(Math.random() * 1e6)); bets = [[], []];
  results.hidden = true; againBtn.hidden = true; startRound(0);
}
function startRound(r) {
  round = r; idx = 0; nextBtn.hidden = true; betBtns.hidden = false; feedback.textContent = '';
  roundTag.textContent = r ? 'Round 2 · confidence shown' : 'Round 1 · no confidence';
  showCard();
}
function showCard() {
  const o = deck[round][idx]; locked = false; feedback.textContent = ''; feedback.className = 'feedback';
  const g = card.ctx; g.fillStyle = '#0a0c1c'; g.fillRect(0, 0, 168, 168); drawDoodle(g, D.images[o.k], 0, 0, 6);
  botSays.innerHTML = `The bot says: <b>${word(o.g)}</b>`;
  confBox.hidden = round === 0;
  confBox.replaceChildren(el('span', { class: 'muted small' }, 'How sure'), el('span', { class: 'cbar' }, el('span', { style: { width: pct(o.c) } })), el('b', { class: 'mono' }, pct(o.c)));
  yesBtn.disabled = noBtn.disabled = false;
  paintDots();
}
function paintDots() {
  dots.replaceChildren(...deck[round].map((_, i) => {
    const b = bets[round][i];
    return el('span', { class: 'bd' + (b ? (b.won ? ' won' : ' lost') : i === idx ? ' now' : '') }, b ? (b.won ? '✓' : '✗') : '');
  }));
}
function bet(trust) {
  if (locked) return; locked = true; yesBtn.disabled = noBtn.disabled = true;
  const o = deck[round][idx], right = o.g === o.y, won = trust === right;
  bets[round].push({ trust, right, won, c: o.c });
  feedback.innerHTML = (won ? '✓ Good bet. ' : '✗ Ouch. ') + (right ? `It really is a ${word(o.y)}.` : `It’s actually a ${word(o.y)}.`) + (round && !right && o.c >= B.SURE && trust ? ' Confidently wrong!' : '');
  feedback.className = 'feedback ' + (won ? 'good' : 'bad');
  paintDots();
  setTimeout(() => {
    idx++;
    if (idx < deck[round].length) { showCard(); return; }
    betBtns.hidden = true;
    if (round === 0) { const s = bets[0].filter(b => b.won).length; feedback.className = 'feedback'; feedback.innerHTML = `Round 1: <b>${s} of 6</b> right. Next, the bot also tells you how sure it is.`; nextBtn.hidden = false; }
    else finishBets();
  }, reduced ? 900 : 1500);
}
function finishBets() {
  const row = (name, bs) => {
    const s = bs.filter(b => b.won).length, wrong = bs.filter(b => !b.right), trusted = wrong.filter(b => b.trust).length;
    return el('tr', {}, el('td', {}, name), el('td', { class: 'mono' }, `${s} / ${bs.length}`), el('td', { class: 'mono' }, `${trusted} of ${wrong.length}`));
  };
  const all = [...bets[0], ...bets[1]].filter(b => !b.right);
  const sw = bets[1].filter(b => !b.right && b.c >= B.SURE), swT = sw.filter(b => b.trust).length;
  const uw = bets[1].filter(b => !b.right && b.c < B.SURE), uwT = uw.filter(b => b.trust).length;
  results.replaceChildren(
    el('div', { class: 'table-scroll' }, el('table', { class: 'data' },
      el('thead', {}, el('tr', {}, el('th', {}, 'Round'), el('th', {}, 'Right bets'), el('th', {}, 'Mistakes you trusted'))),
      el('tbody', {}, row('1 · no confidence', bets[0]), row('2 · confidence shown', bets[1])))),
    el('p', { class: 'cap' }, el('span', { html: swT
      ? `With confidence shown, you trusted <b>${swT} of ${sw.length}</b> confident mistakes (bot ≥ ${pct(B.SURE)} sure)${uw.length ? (uwT < uw.length ? ` but only ${uwT} of ${uw.length} unsure ones` : ` and ${uwT} of ${uw.length} unsure ones`) : ''}. A high number feels like proof. That is <b>over-trust</b>.`
      : `You doubted every confident mistake. Nice! Most people trust a bot that says ${pct(B.SURE)}+.` })),
    el('p', { class: 'note' }, `Fair warning: this deck was stacked with ${all.length} mistakes out of 12. On all 1,200 test doodles the bot is right ${pct(calib.acc)} of the time, and ${pct(calib.sureAcc)} when it says ${pct(B.SURE)} or more. Confidence is useful, but it is not a promise.`));
  results.hidden = false; againBtn.hidden = false;
  feedback.className = 'feedback'; feedback.textContent = 'Both rounds done.';
  if (!done(3)) { toast(swT ? `You trusted ${swT} confident mistake${swT > 1 ? 's' : ''}. Confidence is not correctness.` : 'Sharp eyes: no confident mistake fooled you.', 4000); T.complete(3); }
}

/* ---------- Data load ---------- */
T.main.append(el('p', { class: 'credit' }, 'Models from earlier levels: Level 1’s neuron (retrained here in 200 steps), Level 4’s doodle network (196 → 32 → 6, as used in Level 12), Level 8’s Q-learning snake. Doodles from Google’s Quick, Draw! dataset (CC BY 4.0 licence, Creative Commons Attribution: free to reuse with credit). The corner style is made by shrinking real doodles into the top-left corner. All in your browser.'));
loadDoodles().then(d => {
  D = d; XA = []; XB = [];
  for (const k of [...D.train, ...D.test]) XA[k] = R.pool(D.images[k]);
  fillThumbs(false); shuffleBtn.disabled = false; buildStyles();
  preds = D.test.map(k => ({ k, y: D.labels[k], ...B.predict(net, XA[k]) }));
  const sure = preds.filter(o => o.c >= B.SURE);
  calib = { acc: preds.filter(o => o.g === o.y).length / preds.length, sureAcc: sure.filter(o => o.g === o.y).length / sure.length };
  betLoading.hidden = true; betBody.hidden = false; newDeck();
  fairCap.textContent = 'Press ▶ Train on this mix to train a first model on an even mix.';
}).catch(e => { fairCap.textContent = 'Could not load the doodles. Please reload.'; betLoading.textContent = 'Could not load the doodles.'; console.warn(e); });

/* ---------- Main loop ---------- */
const loop = new Loop(dt => {
  stepPong(dt);
  stepSnakeTraining(); stepSnakeLive(dt); drawBoard();
  stepFair();
});
loop.start();
paintDials();
// Each later mission waits for the learner's own press; its first control pulses when the mission appears.
// When any mission completes, the games that play on by themselves (the Pong neuron, the snake) pause.
T.onComplete(() => { pausePong(); pauseSnake(); });
T.onStage(st => {
  if (st === 1 && !sTrain && !lastTest) beckon(retrainBtn);
  if (st === 2 && !fair && !fairDone) beckon(fairBtn);
  if (st === 3 && !bets[0].length) beckon(betBtns);
});
document.addEventListener('visibilitychange', () => { if (document.hidden) loop.stop(); else loop.start(); });

window.__boxes = {
  get pw() { return pw; }, get pTraining() { return pTraining; }, get pongPaused() { return pongPaused; }, get snakePaused() { return snakePaused; },
  get lastTest() { return lastTest; }, get training() { return !!sTrain; }, get trainedM() { return trainedM; },
  get fairDone() { return fairDone; }, get fairBusy() { return !!fair; },
  get deck() { return deck; }, get round() { return round; }, get idx() { return idx; }, get locked() { return locked; },
  get loaded() { return !!D; }, heatSeen: () => heatSeen.size,
};
