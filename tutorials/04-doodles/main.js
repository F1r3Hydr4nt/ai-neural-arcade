// Level 4: Doodle recogniser. A small deep network learns to name doodles from six categories.
import { tutorialPage, el, button, slider, stat, seg, makeCanvas, LineChart, Loop, toast, beckon, unbeckon } from '../../assets/js/arcade.js';
import { loadDoodles, drawDoodle, drawingPad, CATEGORIES, EMOJI } from '../../assets/js/doodles.js';
import { rng } from '../../assets/js/nn.js';
import * as R from './recog.js';

const SKY = '#6FB7FF', MINT = '#5EE6C9', PINK = '#FF6F91';
const M1_ACC = 0.70;  // test accuracy needed before a drawing counts for mission 1
const GAP = 0.25;     // train minus test accuracy that counts as overfitting (mission 3)
const DEPTH_WIN = 0.03; // a 2+ layer network must beat the 0-layer score by this much (mission 2)
const D0_BUDGET = 20000; // mission 2: the 0-layer run pauses here, where it has nearly levelled off, so a long run cannot raise the bar

const T = tutorialPage(4, {
  intro: 'Thousands of labelled doodles stream past a network. It learns to name each one. Then you draw, and it gives your doodle the label it thinks fits best.',
  missions: [
    { concept: 'Supervised learning at scale', title: 'Six thousand examples',
      html: '<p>In Pong, the neuron learned from a few recordings. Here it gets <b>6,000 labelled doodles</b>: each picture comes with the right answer.</p><p>Labelling a drawing is <b>comprehension</b>: the model takes an input and works out what it means. Level 2 went the other way, with <b>generation</b>.</p>',
      try: 'Press ▶ Train until Test accuracy hits 70%, then draw anything on the Draw your own pad below.' },
    { concept: 'Deep networks', title: 'Stack the layers',
      html: '<p>A <b>deep network</b> stacks hidden layers. Each layer builds new features from the one before, like strokes into ears into cats.</p>',
      try: 'Drag the Hidden layers slider to 0 and press ▶ Train. It pauses after 20,000 doodles. Then try 2 or more layers and beat the 0-layer score by 3 percentage accuracy points.' },
    { concept: 'Overfitting and test sets', title: 'Memorise or learn?',
      html: '<p>The <b>test set</b> is 1,200 doodles the network never trains on. With too few examples it <b>memorises</b> them: training accuracy soars while test accuracy stalls.</p>',
      try: 'The network has been reset. Set the Training doodles slider to 200, then press ▶ Train and watch until the Gap passes 25 percentage accuracy points.' },
    { concept: 'Inductive reasoning', title: 'One it has never seen',
      html: '<p>Your drawing is not in the training data. Recognising it anyway is <b>generalising</b>: inferring a rule from examples. That is inductive reasoning.</p>',
      try: 'Drag Training doodles to 6,000 (or tap 6k under it) and press ▶ Train, then pick an animal under “I’m drawing a:” and draw it.' },
  ],
});

let accent;
const getAccent = () => accent || (accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#FFB84D');
const done = i => T.missions[i].classList.contains('done');
const pct = v => Math.round(v * 100) + '%';

/* ---------- State ---------- */
let D = null, X = null;             // dataset and pooled 14×14 inputs
let depth = 1, sizeIdx = R.TRAIN_SIZES.length - 1, seed = 1;
let net = R.makeNet(depth, seed), trainIds = [], order = [], cursor = 0;
let seen = 0, training = false, trainAcc = null, testAcc = null;
const best = [null, null, null, null];  // best test accuracy per depth (0–3), from the latest run at that depth
const seenAt = [0, 0, 0, 0];             // doodles seen by the latest run at that depth
const feed = [];                        // recent {k, g} doodles from the stream
let hasDrawing = false;

/* ---------- Lab panel ---------- */
const FW = 372, CELL = 62, FH = 2 * (CELL + 20);
const feedCv = makeCanvas(FW, FH, { role: 'img', 'aria-label': 'The training stream: the latest labelled doodles. Under each one is its label and the network’s guess, with a tick if right and a cross if wrong.' });
const overlay = el('div', { class: 'overlay', 'aria-live': 'polite' }, el('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Loading 7,200 doodles…');
const sSeen = stat('Seen', '0'), sTrain = stat('Train', '–'), sTest = stat('Test', '–'), sGap = stat('Gap', '–');
const trainBtn = button('▶ Train', () => (training ? stopTrain() : startTrain()));
const stepBtn = button('Step', () => { stopTrain(); trainBatch(); evalDirty = true; drawFeed(); }, 'ghost');
const resetBtn = button('Reset', () => { clearBests(); resetNet(true); }, 'ghost');
[trainBtn, stepBtn, resetBtn].forEach(b => { b.disabled = true; });
const depthSlider = slider({ label: 'Hidden layers', min: 0, max: 3, step: 1, value: depth, format: v => (v ? `${v} × ${R.WIDTH} neurons` : '0 (straight to answers)'), oninput: v => setDepth(v) });
const sizeSlider = slider({ label: 'Training doodles', min: 0, max: R.TRAIN_SIZES.length - 1, step: 1, value: sizeIdx, format: v => R.TRAIN_SIZES[v].toLocaleString('en'), oninput: v => setSize(v) });
// Tappable stops under the slider: on a phone the last notch (2,000 → 6,000) is easy to miss with a drag.
const STOP_LABELS = R.TRAIN_SIZES.map(n => (n >= 1000 ? `${n / 1000}k` : `${n}`));
const sizeStops = el('div', { class: 'size-stops', role: 'group', 'aria-label': 'Training doodles: quick picks' },
  STOP_LABELS.map((t, i) => el('button', { type: 'button', class: 'stop', style: { left: `calc(13px + (100% - 26px) * ${i / (STOP_LABELS.length - 1)})` },
    'aria-label': `${R.TRAIN_SIZES[i].toLocaleString('en')} training doodles`, onclick: () => { sizeSlider.value = i; setSize(i); } }, t)));
const paintStops = () => [...sizeStops.children].forEach((b, i) => b.classList.toggle('on', i === sizeIdx));
const archEl = el('p', { class: 'arch mono' });
const boardEl = el('div', { class: 'board', role: 'list', 'aria-label': 'Best test accuracy for each number of hidden layers' });
const chartBox = el('div');
const gapNote = el('p', { class: 'gap-note', 'aria-live': 'polite' });
T.main.append(el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'The training stream'), el('span', { class: 'pill' }, 'labelled doodles in, guesses out')),
  el('div', { class: 'grid-2' },
    el('div', { class: 'feed-col' },
      el('div', { class: 'stage feed-stage' }, feedCv, overlay),
      el('p', { class: 'note small', style: { margin: '-4px 0 0' }, 'aria-hidden': 'true' }, 'Under each doodle: its true label, then ',
        el('b', { style: { color: MINT } }, '✓'), ' if the network labelled it right, ', el('b', { style: { color: PINK } }, '✗'), ' if wrong.'),
      el('div', { class: 'stat-row' }, sSeen, sTrain, sTest, T.gate(2, sGap)),
      el('p', { class: 'note small', style: { margin: '-4px 0 0' } }, 'Train and Test: % of doodles labelled correctly (higher is better).', T.gate(2, el('span', {}, ' Gap: Train minus Test, in percentage accuracy points (pts). A big gap means memorising.'))),
      el('div', { class: 'controls' }, trainBtn, stepBtn, resetBtn)),
    el('div', { class: 'ctl-col' },
      // One wrapper: T.gate() returns only its first element, so the board must live inside it.
      T.gate(1, el('div', { class: 'ctl-col' }, depthSlider, archEl,
        el('div', { class: 'board-head' }, el('span', {}, 'Best test accuracy by depth'), el('span', { class: 'muted' }, 'scale 50–90%')),
        boardEl,
        el('p', { class: 'note small' }, 'The first hidden layer gives the big jump; extra layers add a little more here. Moving a slider starts a fresh network.'))),
      T.gate(2, el('div', { class: 'size-wrap' }, sizeSlider, sizeStops)))),
  el('div', { class: 'chart-head' }, el('h3', {}, 'Training vs test accuracy'), T.gate(2, gapNote)),
  chartBox));
const chart = new LineChart(chartBox, { series: [{ name: 'training doodles (seen in training)', color: getAccent() }, { name: 'test doodles (never trained on)', color: SKY }], yMin: 0, yMax: 100, height: 150, maxPoints: 300, xLabel: '% right, as training goes on →' });
const boardRows = [0, 1, 2, 3].map(d => {
  const fill = el('span'), val = el('span', { class: 'mono' }, '–');
  const row = el('div', { class: 'brow', role: 'listitem' }, el('span', { class: 'blab' }, `${d} layer${d === 1 ? '' : 's'}`), el('div', { class: 'bbar' }, fill), val);
  row.set = a => { val.textContent = a == null ? '–' : pct(a); fill.style.width = a == null ? '0' : `${Math.max(2, Math.min(100, (a - 0.5) / 0.4 * 100))}%`; };
  boardEl.append(row); return row;
});

/* ---------- Drawing panel ---------- */
const pad = drawingPad(280, { lineWidth: 16, onstroke: () => { hasDrawing = true; predictDrawing(true); } });
pad.canvas.setAttribute('aria-label', 'Drawing pad. Draw a doodle with your finger or mouse.');
const targetSeg = seg(CATEGORIES.map(c => `${EMOJI[c]} ${c}`), () => predictDrawing(true), 2);
targetSeg.classList.add('target-seg');
const clearBtn = button('Clear', () => { pad.clear(); hasDrawing = false; predictDrawing(false); }, 'ghost');
const seesCv = makeCanvas(56, 56, { 'aria-hidden': 'true' }), nearCv = makeCanvas(56, 56, { 'aria-hidden': 'true' });
const nearLab = el('span', {}, '–');
const verdict = el('p', { class: 'verdict', 'aria-live': 'polite' }, 'Draw something on the pad.');
const guessRows = CATEGORIES.map(c => {
  const fill = el('span'), v = el('span', { class: 'mono' }, '–');
  const row = el('div', { class: 'grow' }, el('span', { class: 'glab' }, `${EMOJI[c]} ${c}`), el('div', { class: 'bbar' }, fill), v);
  row.set = (p, top) => { v.textContent = p == null ? '–' : pct(p); fill.style.width = p == null ? '0' : `${p * 100}%`; row.classList.toggle('top', !!top); };
  return row;
});
T.main.append(el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'Draw your own'), el('span', { class: 'pill' }, 'never seen before')),
  T.gate(3, el('div', { class: 'draw-target' }, el('span', { class: 'note' }, 'I’m drawing a:'), targetSeg)),
  el('div', { class: 'grid-2' },
    el('div', { class: 'pad-col' }, pad.canvas, el('div', { class: 'controls' }, clearBtn)),
    el('div', { class: 'guess-col' },
      el('div', { class: 'guesses', role: 'list', 'aria-label': 'The network’s guesses' }, guessRows),
      verdict,
      el('div', { class: 'peek' },
        el('figure', {}, seesCv, el('figcaption', {}, 'What it sees (14×14)')),
        el('figure', {}, nearCv, el('figcaption', {}, 'Closest training doodle: ', nearLab)))))));
T.main.append(el('p', { class: 'credit' }, 'Doodles from Google’s Quick, Draw! dataset, shared under the CC BY 4.0 licence (Creative Commons Attribution: free to reuse with credit): 1,000 per category for training and 200 held back for testing. The network: 196 pixel inputs, 0–3 hidden layers of 32 ReLU neurons (rectified linear units: each passes on a positive total and outputs 0 for a negative one), 6 softmax outputs, trained with Adam in your browser.'));

/* ---------- Training ---------- */
function setupTrainIds() {
  const n = R.TRAIN_SIZES[sizeIdx], r = rng(11);
  // Balanced subset: the same number of each category.
  const per = Math.floor(n / 6), byCls = CATEGORIES.map((_, c) => r.shuffle(D.train.filter(k => D.labels[k] === c)));
  trainIds = byCls.flatMap(a => a.slice(0, per));
  order = rng(seed).shuffle(trainIds.slice()); cursor = 0;
}
function trainBatch() {
  const xs = [], ys = [];
  for (let i = 0; i < R.BATCH; i++) {
    if (cursor >= order.length) { rng(seed + seen).shuffle(order); cursor = 0; }
    const k = order[cursor++]; xs.push(X[k]); ys.push(D.labels[k]);
  }
  net.trainBatch(xs, ys, { loss: 'xent', lr: R.LR });
  seen += R.BATCH;
  const k = order[(cursor + order.length - 1) % order.length];
  feed.push({ k, g: R.guess(net, X[k]) }); if (feed.length > 12) feed.shift();
}
let pausedNote = false; // set when a mission completes and pauses training; cleared by the next ▶ Train
function startTrain() {
  if (!D) return;
  if (T.stage() === 1 && depth === 0 && !done(1) && seen >= D0_BUDGET) { beckon(depthSlider); flash('0 layers has had its 20,000 doodles. Drag Hidden layers to 2 or more', 2600); return; }
  pausedNote = false; trainBtn.classList.remove('beckon'); clearTimeout(flashT); overlay.replaceChildren(); training = true; trainBtn.textContent = '⏸ Pause'; trainBtn.classList.add('active'); }
function stopTrain() { training = false; trainBtn.textContent = '▶ Train'; trainBtn.classList.remove('active'); }
// The board keeps each depth's best from its latest run: a fresh network at a depth clears that depth's row,
// and Reset clears every row.
function clearBest(d) { best[d] = null; seenAt[d] = 0; boardRows[d].set(null); }
function clearBests() { [0, 1, 2, 3].forEach(clearBest); }
function resetNet(newSeed) {
  if (newSeed) seed++;
  net = R.makeNet(depth, seed); seen = 0; trainAcc = testAcc = null; feed.length = 0;
  clearBest(depth);
  if (D) setupTrainIds();
  chart.reset(); evalStart(); evalDirty = true;
  archEl.textContent = `196 pixels → ${Array(depth).fill(R.WIDTH).join(' → ')}${depth ? ' → ' : ''}6 answers`;
  boardRows.forEach((r, d) => r.classList.toggle('cur', d === depth));
  paintStats(); drawFeed(); predictDrawing(false);
}
function setDepth(v) {
  if (v === depth) return; depth = v; resetNet(false); unbeckon(depthSlider);
  const cue = T.stage() === 1 && !training ? '. Press ▶ Train' : '';
  if (cue) beckon(trainBtn);
  flash((v ? `${v} hidden layer${v > 1 ? 's' : ''}: fresh network` : 'No hidden layers: fresh network') + cue, cue ? 2200 : 1100);
}
// Mission 3 only counts after the learner has picked a small training set themselves (which restarts the network).
let smallChosen = false, smallWatch = 0; const WATCH_MS = 6000; // ms of training on the small set, so the two curves visibly split before it counts
function setSize(v) {
  if (v === sizeIdx) return; sizeIdx = v; paintStops(); smallChosen = T.stage() >= 2 && R.TRAIN_SIZES[v] <= 200; smallWatch = 0; resetNet(false); unbeckon(sizeSlider);
  const cue = T.stage() === 3 && fullSet() && !training ? '. Press ▶ Train' : '';
  if (cue) beckon(trainBtn);
  flash(`${R.TRAIN_SIZES[v].toLocaleString('en')} training doodles${cue}`, cue ? 2200 : 1100);
}
const fullSet = () => sizeIdx === R.TRAIN_SIZES.length - 1;

/* ---------- Evaluation (spread over frames) ---------- */
// Measures accuracy on the 1,200 test doodles and on up to 600 of the training doodles in use.
let evalList = [], evalPos = 0, evalOk = [0, 0], evalN = [0, 0], evalDirty = false, evalSeen = 0;
function evalStart() {
  if (!D) return;
  const trS = trainIds.length > 600 ? rng(3).shuffle(trainIds.slice()).slice(0, 600) : trainIds;
  evalList = [...D.test.map(k => [k, 1]), ...trS.map(k => [k, 0])];
  evalPos = 0; evalOk = [0, 0]; evalN = [0, 0]; evalSeen = seen; evalDirty = false;
}
function evalChunk(deadline) {
  if (!evalList.length) return;
  while (evalPos < evalList.length && performance.now() < deadline) {
    for (let i = 0; i < 25 && evalPos < evalList.length; i++, evalPos++) {
      const [k, isTest] = evalList[evalPos];
      evalN[isTest]++; if (R.guess(net, X[k]) === D.labels[k]) evalOk[isTest]++;
    }
  }
  if (evalPos >= evalList.length) {
    trainAcc = evalOk[0] / evalN[0]; testAcc = evalOk[1] / evalN[1];
    chart.push([trainAcc * 100, testAcc * 100]);
    if (evalSeen > 0 && (best[depth] == null || testAcc > best[depth])) { best[depth] = testAcc; boardRows[depth].set(testAcc); }
    seenAt[depth] = Math.max(seenAt[depth], evalSeen);
    paintStats(); checkMissions(); if (hasDrawing) predictDrawing(false);
    evalList = [];
  }
}

const fmtSeen = n => (n >= 10000 ? (n / 1000).toFixed(n >= 100000 ? 0 : 1) + 'k' : n.toLocaleString('en'));
function paintStats() {
  sSeen.set(fmtSeen(seen));
  sTrain.set(trainAcc == null ? '–' : pct(trainAcc)); sTest.set(testAcc == null ? '–' : pct(testAcc));
  const gap = trainAcc == null ? null : trainAcc - testAcc;
  sGap.set(gap == null ? '–' : `${Math.round(gap * 100)} pts`);
  sGap.classList.toggle('warn', gap != null && gap >= 0.15);
  gapNote.textContent = gap == null || seen === 0 ? '' : gap >= 0.15 ? `⚠ ${Math.round(gap * 100)} percentage accuracy points apart: memorising, not learning` : gap >= 0.06 ? 'A small gap is normal.' : '✓ Test keeps up with training';
  gapNote.className = 'gap-note' + (gap >= 0.15 ? ' warn' : '');
}

let lastBestToast = 0;
function checkMissions() {
  if (testAcc >= M1_ACC && !done(0) && hasDrawing) { toast(`${pct(testAcc)} on doodles it never trained on. Now it guesses yours.`, 3000); T.complete(0); }
  else if (testAcc >= M1_ACC && !done(0) && lastBestToast < M1_ACC) { lastBestToast = M1_ACC; toast(`${pct(testAcc)} test accuracy! Now draw something below.`, 3000); }
  const deep = Math.max(...[2, 3].map(d => best[d] ?? 0));
  if (best[0] != null && seenAt[0] >= 3000 && deep >= best[0] + DEPTH_WIN && !done(1)) { toast(`Deep beats shallow: ${pct(deep)} vs ${pct(best[0])}.`, 3000); T.complete(1); }
  if (smallChosen && smallWatch >= WATCH_MS && T.stage() >= 2 && trainAcc != null && trainAcc >= 0.9 && trainAcc - testAcc >= GAP && !done(2)) { toast(`Memorised! ${pct(trainAcc)} on training, only ${pct(testAcc)} on new doodles.`, 3500); T.complete(2); }
}

/* ---------- Drawing ---------- */
function drawFeed() {
  const g = feedCv.ctx; g.clearRect(0, 0, FW, FH);
  const cols = 6, gapX = (FW - cols * CELL) / (cols + 1);
  for (let i = 0; i < 12; i++) {
    const f = feed[feed.length - 1 - i], col = i % cols, row = Math.floor(i / cols);
    const x = gapX + col * (CELL + gapX), y = 6 + row * (CELL + 20);
    g.fillStyle = '#171A36'; g.fillRect(x, y, CELL, CELL);
    if (!f) continue;
    const ok = f.g === D.labels[f.k];
    drawDoodle(g, D.images[f.k], x + 3, y + 3, (CELL - 6) / 28);
    g.strokeStyle = ok ? MINT : PINK; g.lineWidth = 2; g.strokeRect(x + 1, y + 1, CELL - 2, CELL - 2);
    g.font = '600 13px "Nunito Sans", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'top';
    g.fillStyle = '#C9CBE0'; g.fillText(`${CATEGORIES[D.labels[f.k]]}`, x + CELL / 2 - 6, y + CELL + 3);
    g.fillStyle = ok ? MINT : PINK; g.font = '700 14px "Nunito Sans", sans-serif'; g.fillText(ok ? '✓' : '✗', x + CELL - 5, y + CELL + 2);
  }
}
function predictDrawing(fromStroke) {
  const empty = !hasDrawing || !D;
  if (empty) {
    guessRows.forEach(r => r.set(null)); nearLab.textContent = '–';
    seesCv.ctx.clearRect(0, 0, 56, 56); nearCv.ctx.clearRect(0, 0, 56, 56);
    verdict.textContent = D ? 'Draw something on the pad.' : 'Loading doodles…'; verdict.className = 'verdict';
    return;
  }
  const img = pad.toVector(), x = R.pool(img), p = R.probs(net, x);
  let top = 0; p.forEach((v, i) => { if (v > p[top]) top = i; });
  guessRows.forEach((r, i) => r.set(p[i], i === top));
  // What the network sees, upscaled.
  const g = seesCv.ctx; g.fillStyle = '#0a0c1c'; g.fillRect(0, 0, 56, 56);
  for (let i = 0; i < R.INPUTS; i++) { const v = x[i]; if (v > 0.02) { g.fillStyle = `rgba(246,241,231,${Math.min(1, v * 1.4)})`; g.fillRect((i % 14) * 4, Math.floor(i / 14) * 4, 4, 4); } }
  if (fromStroke) {
    const nb = R.nearest(D.images, trainIds, img);
    drawDoodle(nearCv.ctx, D.images[nb.k], 0, 0, 2, [246, 241, 231], '#0a0c1c');
    nearLab.textContent = `${pct(Math.max(0, nb.sim))} alike`;
  }
  const target = targetSeg.index, name = CATEGORIES[top], tail = pausedNote ? ' Training is paused so you can see the result.' : '';
  if (seen === 0) { verdict.textContent = 'Untrained: these guesses are random. Press Train first.'; verdict.className = 'verdict'; return; }
  if (T.stage() < 3) { // no target picker yet: just report the guess
    verdict.innerHTML = `It says <b>${EMOJI[name]} ${name}</b> (${pct(p[top])}).${testAcc != null && testAcc < M1_ACC ? ' Still learning: keep training.' : ''}${tail}`; verdict.className = 'verdict';
    if (fromStroke) checkMissions();
    return;
  }
  if (top === target) {
    verdict.innerHTML = `It says <b>${EMOJI[name]} ${name}</b> (${pct(p[top])}). It never saw your drawing, yet it got it.${tail}`; verdict.className = 'verdict good';
    if (fromStroke && seen >= 3000 && fullSet() && !done(3)) { toast(`It recognised your ${name}: a rule learned from examples.`, 3200); T.complete(3); }
  } else {
    verdict.innerHTML = `It says <b>${EMOJI[name]} ${name}</b>, not ${CATEGORIES[target]}. ${testAcc != null && testAcc < M1_ACC ? 'Train longer,' : 'Try bolder, simpler strokes,'} then draw again.`; verdict.className = 'verdict';
  }
  if (fromStroke) checkMissions();
}

let flashT;
function flash(msg, ms = 1100) { overlay.replaceChildren(msg); clearTimeout(flashT); flashT = setTimeout(() => { overlay.replaceChildren(); }, ms); }

/* ---------- Loop ---------- */
let feedT = 0;
const loop = new Loop(dt => {
  if (!D) return;
  const t0 = performance.now();
  if (training) {
    if (smallChosen) smallWatch += dt * 1000;
    const capped = T.stage() === 1 && depth === 0 && !done(1);
    do trainBatch(); while (performance.now() - t0 < 8 && !(capped && seen >= D0_BUDGET));
    if (capped && seen >= D0_BUDGET) {
      stopTrain(); beckon(depthSlider);
      flash(`20,000 doodles: 0 layers has nearly levelled off${best[0] != null ? ` at ${pct(best[0])}` : ''}. Now drag Hidden layers to 2 or more`, 4200);
    }
    if (!evalList.length) evalDirty = true;
  }
  if (!evalList.length && evalDirty && seen !== evalSeen) evalStart();
  evalChunk(t0 + 11);
  feedT += dt;
  if (training && feedT > 0.15) { feedT = 0; drawFeed(); sSeen.set(fmtSeen(seen)); }
});

/* ---------- Go ---------- */
resetNet(false);
boardRows.forEach(r => r.set(null));
paintStops();
loop.start();
document.addEventListener('visibilitychange', () => { if (document.hidden) loop.stop(); else loop.start(); });
loadDoodles().then(d => {
  D = d; X = D.images.map(R.pool);
  [trainBtn, stepBtn, resetBtn].forEach(b => { b.disabled = false; });
  resetNet(false); overlay.replaceChildren();
  // Nothing trains on arrival (owner rule): the learner reads, then presses ▶ Train (or the control their mission names).
  waitForTrain();
  const hint = ['Press ▶ Train to start', 'Drag Hidden layers to 0, then press ▶ Train', null, fullSet() ? 'Press ▶ Train to start' : 'Drag Training doodles to 6,000'][T.stage()];
  if (hint) overlay.replaceChildren(hint);
}).catch(e => { overlay.replaceChildren('Could not load the doodles. Please reload.'); console.warn(e); });

window.__doodles = {
  get seen() { return seen; }, get trainAcc() { return trainAcc; }, get testAcc() { return testAcc; }, get best() { return best; }, get depth() { return depth; },
  get ready() { return !!D; }, get training() { return training; }, get size() { return R.TRAIN_SIZES[sizeIdx]; },
  // test helper: paint a test-set doodle onto the pad (as if drawn)
  drawTest(k) { const g = pad.canvas.getContext('2d'); pad.clear(); const img = D.images[k]; g.fillStyle = '#F6F1E7'; for (let p = 0; p < 784; p++) if (img[p] > 0.3) g.fillRect((p % 28) * 10, Math.floor(p / 28) * 10, 10, 10); hasDrawing = true; predictDrawing(true); },
};

// When the overfitting mission starts, begin from the full 6,000 doodles so the learner makes the cut themselves.
// Training stops and the network resets, so the learner reads the mission and presses Train themselves.
function waitForTrain() { stopTrain(); trainBtn.classList.add('beckon'); }
// Missions 2 and 4 also start with the learner's move: training pauses and the slider the mission names pulses.
T.onStage(st => {
  if (st === 1) { stopTrain(); beckon(depthSlider); if (D) flash('Paused. Drag Hidden layers to 0', 2600); return; }
  if (st === 3) {
    stopTrain();
    if (fullSet()) { if (D) { resetNet(true); flash('Network reset. Press ▶ Train', 2600); } beckon(trainBtn); } // a network already trained on 6,000 would skip the step
    else { beckon(sizeSlider); if (D) flash('Paused. Drag Training doodles to 6,000', 2600); }
    return;
  }
  if (st !== 2) return;
  if (R.TRAIN_SIZES[sizeIdx] <= 200) { sizeSlider.value = R.TRAIN_SIZES.length - 1; setSize(R.TRAIN_SIZES.length - 1); }
  waitForTrain();
  if (D) { resetNet(true); flash('Network reset. Read mission 3, then press ▶ Train', 2600); }
});
// When a mission completes, training pauses at once so the result stays on screen (owner request).
// Nothing resets; ▶ Train carries on from here.
T.onComplete(i => {
  if (!training) return;
  stopTrain();
  flash(i === 3 ? 'Paused so you can see the result. ▶ Train keeps going' : 'Paused so you can see the result', 3800);
  pausedNote = true;
  if (i === 0 || i === 3) verdict.append(' Training is paused so you can see the result.');
});
