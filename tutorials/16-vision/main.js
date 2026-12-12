// Level 16: Vision. A convolutional doodle classifier, a doodle generator and a stroke-by-stroke sketch finisher.
import { tutorialPage, el, button, slider, stat, seg, makeCanvas, pointerPos, LineChart, Loop, toast, beckon } from '../../assets/js/arcade.js';
import { loadDoodles, drawDoodle, canvasTo784, CATEGORIES, EMOJI } from '../../assets/js/doodles.js';
import { rng } from '../../assets/js/nn.js';
import * as R from '../04-doodles/recog.js';
import * as C from './cnn.js';
import { loadDecoder, decode } from './gen.js';
import * as K from './sketch.js';
import { loadModel, session } from '../13-language/lm.js';

const SKY = '#6FB7FF', INK = '#F6F1E7', BG = '#0a0c1c';
const M1_ACC = 0.76;      // CNN test accuracy that counts as matching Level 4 (its 1-layer net scores ~77%)
const BATCH = 16, LR = 0.003;
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const T = tutorialPage(16, {
  intro: 'Three vision models. One slides tiny filters over doodles to label them. One invents new doodles on request. One finishes your sketch, stroke by stroke.',
  setup: {
    why: 'Level 4’s network looked at every pixel separately, so a cat in the corner and a cat in the middle looked like different things. Vision models instead <b>hunt for small shapes, like edges and corners, anywhere in the picture</b>. Here you meet that idea, then two models that draw.',
    steps: [
      ['Slide a filter.', 'A 3×3 grid of weights slides over a doodle and lights up wherever the pixels match its pattern. You can change its weights by tapping them.'],
      ['Race two networks.', 'A network built from these filters is called a CNN (convolutional neural network: layers of small filters slid across the whole picture). It races Level 4’s network on the same doodles. Watch how few weights the CNN needs.'],
      ['Draw on demand.', 'A generator turns a category plus 8 random numbers into a brand-new doodle, and can morph between two of them.'],
      ['Finish a sketch.', 'A small transformer, like Level 13’s, treats pen moves like words. Draw a start and it predicts the rest, stroke by stroke.'],
    ],
    note: 'Why it matters: filters like these power face unlock, photo search and self-driving cars.',
  },
  missions: [
    { concept: 'Convolution', title: 'Slide a tiny filter',
      html: '<p>A <b>convolution</b> slides a 3×3 filter across the picture. It lights up wherever the pixels match its pattern, such as an edge or a corner.</p><p>The same 9 weights are reused at every spot, so the whole network needs far fewer weights. A network built from layers of these filters is a <b>CNN</b>: a convolutional neural network.</p>',
      try: 'Press ▶ Scan to slide a filter. Then press ▶ Train in the Race panel until CNN test score reaches 76%, as good as Level 4.' },
    { concept: 'Vision generation', title: 'Drawings on demand',
      html: '<p>Level 5’s autoencoder could only redraw a doodle you gave it. This <b>generator</b> takes a category plus 8 random numbers and draws a brand-new doodle.</p>',
      try: 'Press ✨ Draw a new one 3 times, then slide Morph from one end to the other.' },
    { concept: 'Stroke-based generation', title: 'Finish my sketch',
      html: '<p>This model writes a drawing as a list of pen moves, like words in a sentence. Given your start, it predicts the next move, then the next, stroke by stroke.</p>',
      try: 'Draw one stroke on the Finish my sketch pad, then press ✨ Finish it.' },
  ],
});

let accent;
const getAccent = () => accent || (accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#FF6F91');
const hexRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const done = i => T.missions[i].classList.contains('done');
const pct = v => Math.round(v * 100) + '%';
const fmtN = n => n.toLocaleString('en');
const spinner = txt => el('div', { class: 'overlay loading' }, el('span', { class: 'spinner', 'aria-hidden': 'true' }), txt);

/* =====================================================================
   Panel 1: slide a 3×3 filter over a doodle
   ===================================================================== */
// A built-in house doodle (Quick, Draw!) so the scanner has a doodle before the dataset arrives.
const HOUSE = '0000000000000000000000000000000000000000000005100000000000000000000000008fa0000000000000000000000008fdf100000000000000000000008f82f60000000000000000000009f800cc000000000000000000009f80006f2000000000000000001cf700001f800000000000000004ef5000000ae0000000000000004fc200000004f4000000000000009fffffeeb975ea00000000000000bd677889beffff50000000000000cb00000000026f60000000000000d900000000003f40000000000000e800000000004f20000000000000f700000000006f10000000000001f600000000008f00000000000002f40000000000ad00000000000004f30000000000bb00000000000008f00000000000da0000000000000cb00000000000f80000000000001f600000000000f60000000000006f200000000001f5000000000006ff753200000002f50000000000018efffffda74213f40000000000000002357adffffff400000000000000000000003566700000000000000000000000000000000000';
const PRESETS = [
  { name: '│ edge', k: [1, 0, -1, 1, 0, -1, 1, 0, -1], say: 'lights up on the left side of upright lines and goes negative (blue) on the right side' },
  { name: '─ edge', k: [1, 1, 1, 0, 0, 0, -1, -1, -1], say: 'finds flat lines: bright above them, blue below' },
  { name: '┌ corner', k: [-1, -1, -1, -1, 1, 1, -1, 1, 0], say: 'shines brightest where a line turns a corner down and to the right' },
  { name: '╲ diagonal', k: [2, -1, -1, -1, 2, -1, -1, -1, 2], say: 'picks out slopes running from top-left to bottom-right, like one side of a roof' },
];
const SW = 196; // logical size of each scanner canvas (7 px per doodle pixel)
const scanIn = makeCanvas(SW, SW, { role: 'img', 'aria-label': 'The doodle with the 3×3 filter window sliding across it. Drag to move the window.' });
const scanOut = makeCanvas(SW, SW, { role: 'img', 'aria-label': 'The filter’s response map. Bright pink = strong match, blue = opposite pattern.' });
scanIn.style.touchAction = 'none'; scanIn.style.cursor = 'crosshair';
let scanImg = Float32Array.from(HOUSE, c => parseInt(c, 16) / 15), scanName = 'house';
let kernel = PRESETS[0].k.slice(), kernelName = PRESETS[0].name, scanMap = C.filterMap(scanImg, 28, kernel);
let scanPos = 0, scanning = false, scanStarted = false, scanHold = 0, dragPos = null, scansDone = 0, docIdx = 0;
const presetSeg = seg(PRESETS.map(p => p.name), i => setKernel(PRESETS[i].k, PRESETS[i].name, true), 0);
presetSeg.classList.add('preset-seg');
const kCells = Array.from({ length: 9 }, (_, i) => el('button', { type: 'button', class: 'kcell', 'aria-label': `Filter weight ${Math.floor(i / 3) + 1},${i % 3 + 1}`, onclick: () => cycleCell(i) }));
const kGrid = el('div', { class: 'kgrid' }, kCells);
const scanSay = el('p', { class: 'scan-say', 'aria-live': 'polite' });
const scanRead = el('p', { class: 'scan-read mono' });
const scanBtn = button('▶ Scan', () => setScanning(!scanning), 'ghost');
scanBtn.classList.add('beckon'); // no auto-start: the window waits for ▶ Scan (or a drag)
const nextDoodleBtn = button('Next doodle', () => nextDoodle(), 'ghost');
T.main.append(el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'Slide a filter'), el('span', { class: 'pill' }, '9 weights, used everywhere')),
  el('div', { class: 'scan-row' },
    el('figure', {}, el('div', { class: 'stage' }, scanIn), el('figcaption', {}, 'Doodle + sliding window')),
    el('figure', {}, el('div', { class: 'stage' }, scanOut), el('figcaption', {}, 'What the filter lights up'))),
  el('p', { class: 'scan-key', 'aria-hidden': 'true' }, el('span', {}, el('i', { class: 'pos' }), 'matches the filter'), el('span', {}, el('i', { class: 'neg' }), 'opposite pattern'), el('span', {}, el('i', {}), 'no match')),
  scanRead,
  el('div', { class: 'filter-row' },
    el('div', { class: 'kwrap' }, el('span', { class: 'mini-head' }, 'The filter (tap to change)'), kGrid, el('span', { class: 'kkey' }, 'pink + adds · blue − subtracts')),
    el('div', { class: 'kside' }, presetSeg, scanSay, el('div', { class: 'controls' }, scanBtn, nextDoodleBtn)))));

function setKernel(k, name, fromUser) {
  kernel = Array.from(k); kernelName = name; scanMap = C.filterMap(scanImg, 28, kernel);
  if (!reduced) { scanPos = 0; scanHold = 0; }
  paintKernel(); drawScan();
  if (fromUser && !scanning && dragPos == null) setScanning(true);
}
function cycleCell(i) {
  const v = kernel[i]; kernel[i] = v > 0.5 ? 0 : v > -0.5 ? -1 : 1; // cycle +1 → 0 → −1 → +1
  presetSeg.set(-1); kernelName = 'your filter';
  scanMap = C.filterMap(scanImg, 28, kernel); paintKernel(); drawScan();
}
function paintKernel() {
  const m = Math.max(1e-6, ...kernel.map(Math.abs));
  kCells.forEach((b, i) => {
    const v = kernel[i], a = Math.abs(v) / m;
    b.textContent = Math.abs(v - Math.round(v)) < 1e-6 ? (v > 0 ? '+' : '') + v : (v > 0 ? '+' : '') + v.toFixed(1);
    b.style.background = v > 0 ? `color-mix(in srgb, var(--accent) ${Math.round(25 + 60 * a)}%, var(--bg-2))` : v < 0 ? `color-mix(in srgb, ${SKY} ${Math.round(25 + 60 * a)}%, var(--bg-2))` : '';
    b.style.color = Math.abs(v) / m > 0.5 ? '#1a1030' : '';
    b.setAttribute('aria-label', `Filter weight row ${Math.floor(i / 3) + 1}, column ${i % 3 + 1}: ${b.textContent}. Tap to change.`);
  });
  const p = PRESETS.find(p => p.name === kernelName);
  scanSay.innerHTML = p ? `This filter ${p.say}.` : kernelName === 'your filter' ? 'Your own filter. Watch where it lights up.' : `<b>${kernelName}</b>: a filter the CNN invented for itself while training.`;
}
function setScanning(on) {
  if (on && !scanStarted) { scanStarted = true; scanBtn.classList.remove('beckon'); scanPos = 0; scanHold = 0; queueMicrotask(drawScan); }
  scanning = on; dragPos = on ? null : dragPos;
  scanBtn.textContent = on ? '⏸ Pause' : '▶ Scan'; scanBtn.classList.toggle('active', on);
}
function nextDoodle() {
  if (!D) { toast('Loading more doodles…'); return; }
  docIdx++; const c = docIdx % 6, k = D.test.filter(i => D.labels[i] === c)[(docIdx * 7) % 200];
  scanImg = D.images[k]; scanName = CATEGORIES[c]; scanMap = C.filterMap(scanImg, 28, kernel);
  scanPos = 0; scanHold = 0; drawScan(); drawFilters();
}
function drawScan() {
  const P = SW / 28, ac = hexRgb(getAccent()), sky = hexRgb(SKY);
  let g = scanIn.ctx; g.fillStyle = BG; g.fillRect(0, 0, SW, SW);
  drawDoodle(g, scanImg, 0, 0, P);
  const pos = dragPos ?? Math.min(783, Math.floor(scanPos)), shown = dragPos != null || reduced ? 784 : Math.floor(scanPos) + 1;
  const wx = pos % 28, wy = Math.floor(pos / 28);
  g.strokeStyle = getAccent(); g.lineWidth = 2.5; g.strokeRect((wx - 1) * P, (wy - 1) * P, 3 * P, 3 * P);
  g.fillStyle = 'rgba(255,111,145,.18)'; g.fillRect((wx - 1) * P, (wy - 1) * P, 3 * P, 3 * P);
  g = scanOut.ctx; g.fillStyle = BG; g.fillRect(0, 0, SW, SW);
  let m = 1e-6; for (const v of scanMap) m = Math.max(m, Math.abs(v));
  const id = g.createImageData(28, 28);
  for (let p = 0; p < 784; p++) {
    if (p >= shown) { id.data[p * 4 + 3] = 0; continue; }
    const v = scanMap[p] / m, col = v >= 0 ? ac : sky, a = Math.min(1, Math.abs(v) * 1.3);
    id.data[p * 4] = col[0]; id.data[p * 4 + 1] = col[1]; id.data[p * 4 + 2] = col[2]; id.data[p * 4 + 3] = Math.round(a * 255);
  }
  const off = (drawScan._c ||= Object.assign(document.createElement('canvas'), { width: 28, height: 28 }));
  off.getContext('2d').putImageData(id, 0, 0); g.imageSmoothingEnabled = false; g.drawImage(off, 0, 0, SW, SW);
  g.strokeStyle = 'rgba(246,241,231,.85)'; g.lineWidth = 2; g.strokeRect(wx * P, wy * P, P, P);
  if (!scanStarted) { // waiting for the learner: a caption instead of an empty map
    g.fillStyle = '#C9CBE0'; g.font = '700 14px "Nunito Sans", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('Press ▶ Scan to start', SW / 2, SW / 2); g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    scanRead.textContent = 'Press ▶ Scan to slide the filter, or drag the window on the doodle.'; return;
  }
  // Readout: the 9 products for the current window.
  let s = 0, terms = 0; for (let ky = 0; ky < 3; ky++) for (let kx = 0; kx < 3; kx++) { const y = wy + ky - 1, x = wx + kx - 1; if (y < 0 || y > 27 || x < 0 || x > 27) continue; const v = scanImg[y * 28 + x] * kernel[ky * 3 + kx]; s += v; if (Math.abs(v) > 0.05) terms++; }
  const r = s / m;
  scanRead.textContent = `Window at (${wx}, ${wy}): 9 pixels × 9 weights, added up = ${s >= 0 ? '+' : ''}${s.toFixed(2)}  ${r > 0.6 ? '→ strong match ✦' : r < -0.6 ? '→ opposite pattern' : terms ? '→ weak' : '→ blank paper, 0'}`;
}
scanIn.addEventListener('pointerdown', e => { scanIn.setPointerCapture(e.pointerId); scanStarted = true; scanBtn.classList.remove('beckon'); setScanning(false); moveWindow(e); });
scanIn.addEventListener('pointermove', e => { if (scanIn.hasPointerCapture(e.pointerId)) moveWindow(e); });
function moveWindow(e) {
  const p = pointerPos(scanIn, e), x = Math.max(0, Math.min(27, Math.floor(p.x / (SW / 28)))), y = Math.max(0, Math.min(27, Math.floor(p.y / (SW / 28))));
  dragPos = y * 28 + x; drawScan();
}

/* =====================================================================
   Panel 2: the race, CNN vs Level 4's network
   ===================================================================== */
let D = null, X = null, order = [], cursor = 0, seen = 0, training = false, seed = 1;
let cnn = C.makeCNN({ f1: 6, f2: 12, seed }), mlp = R.makeNet(1, seed);
let cnnAcc = null, mlpAcc = null, aheadToasted = false, bestCnn = 0, pausedNote = false; // pausedNote: a mission paused the race
const CNN_W = C.weightCount(cnn), MLP_W = mlp.paramCount();
const sSeen = stat('Doodles seen', '0'), sCnn = stat('CNN test score', '–'), sMlp = stat('Level 4 test score', '–');
sCnn.classList.add('hl');
const trainBtn = button('▶ Train', () => (training ? stopTrain() : startTrain()));
const stepBtn = button('Step', () => { stopTrain(); pausedNote = false; trainBatch(); evalDirty = true; paintStats(); drawFilters(); }, 'ghost');
const resetBtn = button('Reset', () => { stopTrain(); pausedNote = false; resetNets(true); trainBtn.classList.add('beckon'); raceNote.textContent = 'Fresh random weights. Press ▶ Train to race again.'; }, 'ghost');
[trainBtn, stepBtn, resetBtn].forEach(b => { b.disabled = true; });
const raceOverlay = spinner('Loading 7,200 doodles…');
const weightBars = el('div', { class: 'wbars', role: 'img', 'aria-label': `Weights: the CNN has ${fmtN(CNN_W)}, Level 4’s network has ${fmtN(MLP_W)}.` },
  el('div', { class: 'wrow cnn' }, el('span', { class: 'wlab' }, 'CNN'), el('div', { class: 'wbar' }, el('span', { style: { width: `${100 * CNN_W / MLP_W}%` } })), el('span', { class: 'mono' }, fmtN(CNN_W))),
  el('div', { class: 'wrow' }, el('span', { class: 'wlab' }, 'Level 4'), el('div', { class: 'wbar' }, el('span', { style: { width: '100%' } })), el('span', { class: 'mono' }, fmtN(MLP_W))));
const chartBox = el('div');
const raceNote = el('p', { class: 'race-note', 'aria-live': 'polite' }, 'Both networks see exactly the same doodles in the same order.');
const filtersEl = el('div', { class: 'filters', role: 'list', 'aria-label': 'The CNN’s six learned filters and what each lights up on the scanner doodle. Tap one to scan with it.' });
const filterCvs = Array.from({ length: 6 }, (_, f) => {
  const cv = makeCanvas(60, 128, { 'aria-hidden': 'true' });
  const b = el('button', { type: 'button', class: 'fbtn', role: 'listitem', 'aria-label': `Learned filter ${f + 1}: scan with it`, onclick: () => { setKernel(cnn.w1.slice(f * 9, f * 9 + 9), `Learned filter ${f + 1}`, true); presetSeg.set(-1); scanIn.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' }); toast(`Scanning with learned filter ${f + 1}`); } }, cv);
  filtersEl.append(b); return cv;
});
T.main.append(el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'Race: CNN vs Level 4’s network'), el('span', { class: 'pill' }, 'same doodles, fewer weights')),
  el('p', { class: 'race-intro' }, 'CNN = convolutional neural network: it stacks small filters like the one above and slides them over the whole doodle. Level 4’s network instead gives every pixel its own weight.'),
  el('div', { class: 'grid-2' },
    el('div', { class: 'col' },
      el('div', { class: 'stat-row three' }, sSeen, sCnn, sMlp),
      el('div', { class: 'mini-head' }, 'Weights to learn'), weightBars,
      el('p', { class: 'arch mono' }, `CNN: 14×14 → 6 filters 3×3 → pool → 12 filters 3×3 → pool → 6 answers`),
      el('p', { class: 'arch mono' }, `Level 4: 196 pixels → 32 neurons → 6 answers`),
      el('div', { class: 'controls' }, trainBtn, stepBtn, resetBtn)),
    el('div', { class: 'col' },
      el('div', { class: 'mini-head' }, '% right on doodles never trained on (higher is better)'),
      el('div', { class: 'chart-wrap' }, chartBox, raceOverlay), raceNote)),
  el('div', { class: 'mini-head filters-head' }, el('span', {}, 'The CNN’s own 6 filters (top) and what they light up (bottom)'), el('span', { class: 'muted' }, 'pink adds, blue subtracts · tap one to scan with it')),
  filtersEl));
const chart = new LineChart(chartBox, { series: [{ name: 'CNN', color: getAccent() }, { name: 'Level 4 network', color: SKY }], yMin: 0, yMax: 100, height: 150, maxPoints: 300, xLabel: 'training →' });

function startTrain() { if (!D) return; trainBtn.classList.remove('beckon'); pausedNote = false; training = true; trainBtn.textContent = '⏸ Pause'; trainBtn.classList.add('active'); }
function stopTrain() { training = false; trainBtn.textContent = '▶ Train'; trainBtn.classList.remove('active'); }
function resetNets(newSeed) {
  if (newSeed) seed++;
  cnn = C.makeCNN({ f1: 6, f2: 12, seed }); mlp = R.makeNet(1, seed);
  seen = 0; cnnAcc = mlpAcc = null; aheadToasted = false; cursor = 0;
  if (D) order = rng(seed).shuffle(D.train.slice());
  chart.reset(); chart.push([100 / 6, 100 / 6]); evalList = []; evalDirty = true; evalSeen = -1;
  paintStats(); drawFilters();
}
function trainBatch() {
  const xs = [], ys = [];
  for (let i = 0; i < BATCH; i++) {
    if (cursor >= order.length) { rng(seed + seen).shuffle(order); cursor = 0; }
    const k = order[cursor++]; xs.push(X[k]); ys.push(D.labels[k]);
  }
  C.trainBatch(cnn, xs, ys, LR);
  mlp.trainBatch(xs, ys, { loss: 'xent', lr: R.LR });
  seen += BATCH;
}
let evalList = [], evalPos = 0, evalOk = [0, 0], evalDirty = false, evalSeen = -1;
function evalStart() { evalList = D.test; evalPos = 0; evalOk = [0, 0]; evalSeen = seen; evalDirty = false; }
function evalChunk(deadline) {
  if (!evalList.length) return;
  while (evalPos < evalList.length && performance.now() < deadline) {
    for (let i = 0; i < 10 && evalPos < evalList.length; i++, evalPos++) {
      const k = evalList[evalPos];
      if (C.guess(cnn, X[k]) === D.labels[k]) evalOk[0]++;
      if (R.guess(mlp, X[k]) === D.labels[k]) evalOk[1]++;
    }
  }
  if (evalPos >= evalList.length) {
    cnnAcc = evalOk[0] / evalList.length; mlpAcc = evalOk[1] / evalList.length; evalList = [];
    chart.push([cnnAcc * 100, mlpAcc * 100]); paintStats(); checkRace();
  }
}
function paintStats() {
  sSeen.set(seen >= 10000 ? (seen / 1000).toFixed(1) + 'k' : fmtN(seen));
  sCnn.set(cnnAcc == null || !seen ? '–' : pct(cnnAcc)); sMlp.set(mlpAcc == null || !seen ? '–' : pct(mlpAcc));
}
function checkRace() {
  if (!seen) return;
  bestCnn = Math.max(bestCnn, cnnAcc);
  const ratio = (MLP_W / CNN_W).toFixed(1);
  if (cnnAcc >= mlpAcc && seen >= 1500) raceNote.textContent = `CNN leads, ${pct(cnnAcc)} vs ${pct(mlpAcc)}, with ${ratio}× fewer weights.`;
  else raceNote.textContent = `Level 4’s network leads for now, ${pct(mlpAcc)} vs ${pct(cnnAcc)}. Keep training.`;
  if (pausedNote && !training) raceNote.textContent += ' Mission done: the race is paused so you can see the result. Press ▶ Train to carry on.';
  if (!aheadToasted && seen >= 1500 && cnnAcc > mlpAcc) { aheadToasted = true; toast(`CNN ahead: ${pct(cnnAcc)} with ${ratio}× fewer weights!`, 3000); }
  if (cnnAcc >= M1_ACC && !done(0)) { toast(`${pct(cnnAcc)}: Level 4’s accuracy with ${fmtN(CNN_W)} weights instead of ${fmtN(MLP_W)}.`, 3600); T.complete(0); }
  refreshChecks();
}
// Learned first-layer filters, each with its feature map on the scanner doodle (pooled to 14×14).
function drawFilters() {
  const x = R.pool(scanImg), c = C.forward(cnn, x), ac = getAccent();
  filterCvs.forEach((cv, f) => {
    const g = cv.ctx; g.clearRect(0, 0, 60, 128);
    const w = cnn.w1.slice(f * 9, f * 9 + 9), m = Math.max(1e-6, ...w.map(Math.abs));
    for (let i = 0; i < 9; i++) {
      const v = w[i] / m; g.fillStyle = v >= 0 ? ac : SKY; g.globalAlpha = 0.15 + 0.85 * Math.abs(v);
      g.fillRect(3 + (i % 3) * 18, 3 + Math.floor(i / 3) * 18, 17, 17);
    }
    g.globalAlpha = 1; g.fillStyle = BG; g.fillRect(2, 64, 56, 56);
    let mx = 1e-6; for (let p = 0; p < 196; p++) mx = Math.max(mx, c.a1[f * 196 + p]);
    g.fillStyle = INK;
    for (let p = 0; p < 196; p++) { const v = c.a1[f * 196 + p] / mx; if (v > 0.04) { g.globalAlpha = Math.min(1, v * 1.2); g.fillRect(2 + (p % 14) * 4, 64 + Math.floor(p / 14) * 4, 4, 4); } }
    g.globalAlpha = 1;
  });
}

/* =====================================================================
   Panel 3: the generator, drawings on demand
   ===================================================================== */
let dec = null, gens = 0, genCat = 4, genT = 0;
const gallery = []; // {z, c, img}
const GW = 168;
const genCv = makeCanvas(GW, GW, { role: 'img', 'aria-label': 'The newest doodle the generator drew' });
const genStage = el('div', { class: 'stage' }, genCv, spinner('Loading the generator…'));
const genSeg = seg(CATEGORIES.map(c => `${EMOJI[c]} ${c}`), i => { genCat = i; }, genCat);
genSeg.classList.add('cat-seg');
const genBtn = button('✨ Draw a new one', () => generate(genCat, true));
const genCap = el('p', { class: 'gen-cap', 'aria-live': 'polite' }, ' ');
const galEl = el('div', { class: 'gallery', 'aria-label': 'Earlier drawings' });
const MW = 76;
const mA = makeCanvas(MW, MW, { 'aria-hidden': 'true' }), mB = makeCanvas(MW, MW, { 'aria-hidden': 'true' });
const mMid = makeCanvas(GW, GW, { role: 'img', 'aria-label': 'The morph: a blend of the two codes, drawn by the generator' });
const mALab = el('figcaption'), mBLab = el('figcaption');
const morphNote = el('p', { class: 'zone-note', 'aria-live': 'polite' });
let mix = 0; const visited = { lo: false, mid: false, hi: false };
const mixSlider = slider({ label: 'Morph', min: 0, max: 1, step: 0.01, value: 0, format: v => `${Math.round(v * 100)}%`, oninput: v => { mix = v; drawMorph(); trackMix(); } });
T.main.append(T.gate(1, el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'Drawings on demand'), el('span', { class: 'pill' }, 'category + 8 random numbers → doodle')),
  el('div', { class: 'gen-pick' }, genSeg),
  el('div', { class: 'grid-2' },
    el('div', { class: 'col center' }, genStage, genCap, el('div', { class: 'controls' }, genBtn), galEl),
    el('div', { class: 'col' },
      el('div', { class: 'mini-head' }, 'Morph between your last two drawings'),
      el('div', { class: 'morph-row' },
        el('figure', {}, mA, mALab),
        el('figure', { class: 'big' }, mMid),
        el('figure', {}, mB, mBLab)),
      mixSlider, morphNote,
      el('p', { class: 'note small' }, 'Sliding blends both the 8 numbers and the category. Every point along the way is a new drawing, not two pictures faded together.'))))));

function draw28(g, img, x, y, s, ink = INK) {
  // Gentle contrast so soft generator output reads like pen strokes.
  const c = hexRgb(ink), id = new ImageData(28, 28);
  for (let i = 0; i < 784; i++) { const v = Math.max(0, Math.min(1, (img[i] - 0.2) / 0.4)); id.data[i * 4] = c[0]; id.data[i * 4 + 1] = c[1]; id.data[i * 4 + 2] = c[2]; id.data[i * 4 + 3] = Math.round(v * 255); }
  const off = (draw28._c ||= Object.assign(document.createElement('canvas'), { width: 28, height: 28 }));
  off.getContext('2d').putImageData(id, 0, 0);
  g.fillStyle = BG; g.fillRect(x, y, 28 * s, 28 * s);
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(off, x, y, 28 * s, 28 * s);
}
function generate(c, byUser) {
  if (!dec) return;
  const r = rng((Math.imul(++genT, 2654435761) ^ 0x5bd1e995) >>> 0); r(); r();
  const z = Array.from({ length: dec.Z }, () => r.normal() * 0.65), cls = CATEGORIES.map((_, i) => (i === c ? 1 : 0));
  const img = decode(dec, z, cls);
  gallery.push({ z, c, img }); if (gallery.length > 7) gallery.shift();
  draw28(genCv.ctx, img, 0, 0, GW / 28, getAccent());
  if (byUser) gens++;
  paintGallery(); checkGen(); mixSlider.value = mix = 0; drawMorph(); trackMix(true);
  if (byUser && gens === 3 && !done(1)) toast('Three new doodles. Now slide the morph!');
}
function checkGen() {
  const g = gallery.at(-1); if (!g) return;
  const name = `${EMOJI[CATEGORIES[g.c]]} ${CATEGORIES[g.c]}`;
  if (cnnAcc != null && seen && cnnAcc >= 0.6) {
    const p = C.probs(cnn, R.pool(g.img)); let top = 0; p.forEach((v, i) => { if (v > p[top]) top = i; });
    genCap.innerHTML = top === g.c ? `A new ${name}. Your CNN agrees: <b>${CATEGORIES[top]} ${pct(p[top])}</b>.` : `A new ${name}. Your CNN reads it as <b>${CATEGORIES[top]}</b> (${pct(p[top])}). Generators make mistakes too.`;
  } else genCap.innerHTML = `A new ${name}, drawn from scratch.${gens ? '' : ' Train the CNN above and it will check each one.'}`;
}
function paintGallery() {
  galEl.replaceChildren(...gallery.slice(0, -1).reverse().slice(0, 6).map(g => { const cv = makeCanvas(40, 40, { role: 'img', 'aria-label': `Earlier ${CATEGORIES[g.c]}` }); draw28(cv.ctx, g.img, 0, 0, 40 / 28); return cv; }));
}
function drawMorph() {
  if (gallery.length < 2) return;
  const A = gallery.at(-2), B = gallery.at(-1);
  draw28(mA.ctx, A.img, 0, 0, MW / 28); draw28(mB.ctx, B.img, 0, 0, MW / 28);
  mALab.textContent = `${EMOJI[CATEGORIES[A.c]]} ${CATEGORIES[A.c]}`; mBLab.textContent = `${EMOJI[CATEGORIES[B.c]]} ${CATEGORIES[B.c]}`;
  const z = A.z.map((v, i) => v + (B.z[i] - v) * mix), cls = CATEGORIES.map((_, i) => (i === A.c ? 1 - mix : 0) + (i === B.c ? mix : 0));
  draw28(mMid.ctx, decode(dec, z, cls), 0, 0, GW / 28, getAccent());
}
function trackMix(resetOnly) {
  if (gallery.length < 2) return;
  if (resetOnly) { visited.lo = visited.mid = visited.hi = false; }
  if (mix <= 0.1) visited.lo = true; if (mix >= 0.9) visited.hi = true; if (mix >= 0.35 && mix <= 0.65) visited.mid = true;
  const A = CATEGORIES[gallery.at(-2).c], B = CATEGORIES[gallery.at(-1).c];
  const marks = [[`${A} end`, visited.lo], ['middle', visited.mid], [`${B} end`, visited.hi]].map(([t, v]) => `${v ? '✓' : '○'} ${t}`).join('   ');
  morphNote.textContent = mix > 0.35 && mix < 0.65 ? `${A === B ? `Between two ${A}s` : `Half ${A}, half ${B}`}: a drawing nobody made.   ${marks}` : marks;
  if (!resetOnly && !done(1) && gens >= 3 && visited.lo && visited.mid && visited.hi) { toast('Drawings on demand, and every step between them too.', 3400); T.complete(1); }
}

/* =====================================================================
   Panel 4: finish my sketch, stroke by stroke
   ===================================================================== */
const PW = 280;
let sk = null, skCat = 2, strokes = [], cur = null, run = null, finishes = 0;
const padCv = makeCanvas(PW, PW, { role: 'img', 'aria-label': 'Sketch pad. Draw with your finger or mouse; the model’s strokes appear in pink.' });
padCv.style.touchAction = 'none'; padCv.style.cursor = 'crosshair';
const padStage = el('div', { class: 'stage pad-stage' }, padCv, spinner('Loading the sketch model…'));
const skSeg = seg(CATEGORIES.map(c => `${EMOJI[c]} ${c}`), i => { skCat = i; skStatus(); }, skCat);
skSeg.classList.add('cat-seg');
const finishBtn = button('✨ Finish it', () => finish(false));
const againBtn = button('Another ending', () => finish(true), 'ghost');
const clearBtn = button('Clear', () => { stopRun(); strokes = []; drawPad(); skStatus(); }, 'ghost');
const skInfo = el('p', { class: 'sk-info', 'aria-live': 'polite' });
const tokEl = el('p', { class: 'tok-strip mono', 'aria-label': 'The drawing as the model reads it: a list of grid cells' });
[finishBtn, againBtn].forEach(b => { b.disabled = true; });
T.main.append(T.gate(2, el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'Finish my sketch'), el('span', { class: 'pill' }, 'pen moves, predicted one at a time')),
  el('div', { class: 'gen-pick' }, el('span', { class: 'note' }, 'I’m drawing a:'), skSeg),
  el('div', { class: 'grid-2' },
    el('div', { class: 'col center' }, padStage,
      el('div', { class: 'legend' }, el('span', {}, el('i', { class: 'dot you' }), 'your strokes'), el('span', {}, el('i', { class: 'dot model' }), 'the model’s strokes'))),
    el('div', { class: 'col' },
      el('div', { class: 'controls' }, finishBtn, againBtn, clearBtn),
      skInfo,
      el('div', { class: 'mini-head' }, 'What the model reads and writes'),
      tokEl,
      el('p', { class: 'note small' }, 'Each pen position is snapped to a 24×24 grid (the faint dots) and becomes one token. “lift” starts a new stroke, “end” says the drawing is done. A small transformer, like Level 13’s, learned to predict the next token from 160,000 real sketches.'))))));

const toPad = t => K.cellXY(t, PW);
function drawPad() {
  const g = padCv.ctx; g.fillStyle = BG; g.fillRect(0, 0, PW, PW);
  g.fillStyle = 'rgba(141,144,184,.22)';
  for (let y = 0; y < K.G; y++) for (let x = 0; x < K.G; x++) g.fillRect((x + 0.5) * PW / K.G - 0.75, (y + 0.5) * PW / K.G - 0.75, 1.5, 1.5);
  g.lineCap = 'round'; g.lineJoin = 'round';
  const all = cur ? [...strokes, cur] : strokes;
  for (const s of all) {
    g.strokeStyle = s.who === 'model' ? getAccent() : INK; g.fillStyle = g.strokeStyle; g.lineWidth = s.who === 'model' ? 5 : 6;
    const p = s.pts;
    if (p.length === 1) { g.beginPath(); g.arc(p[0][0], p[0][1], g.lineWidth / 2, 0, 7); g.fill(); continue; }
    g.beginPath(); g.moveTo(p[0][0], p[0][1]);
    for (let i = 1; i < p.length; i++) g.lineTo(p[i][0], p[i][1]);
    g.stroke();
  }
  if (run && !run.ended && run.pen) { const [x, y] = run.pen; g.strokeStyle = getAccent(); g.lineWidth = 2; g.beginPath(); g.arc(x, y, 9, 0, 7); g.stroke(); }
}
padCv.addEventListener('pointerdown', e => {
  if (!sk) return;
  padCv.setPointerCapture(e.pointerId); run = null; // drawing again: the model's strokes so far become part of the sketch
  const p = pointerPos(padCv, e); cur = { who: 'you', pts: [[p.x, p.y]] }; drawPad();
});
padCv.addEventListener('pointermove', e => { if (!cur) return; const p = pointerPos(padCv, e), l = cur.pts.at(-1); if (Math.hypot(p.x - l[0], p.y - l[1]) > 2) { cur.pts.push([p.x, p.y]); drawPad(); } });
const endStroke = () => { if (!cur) return; strokes.push(cur); cur = null; drawPad(); skStatus(); if (T.stage() === 2 && !done(2) && sk) beckon(finishBtn); };
padCv.addEventListener('pointerup', endStroke); padCv.addEventListener('pointercancel', endStroke);

function tokensOf(list) { return K.strokesToTokens(list.map(s => s.pts), PW); }
const tokName = t => t === K.UP ? 'lift' : t === K.END ? 'end' : t >= K.CAT0 ? CATEGORIES[t - K.CAT0] : `${t % K.G},${Math.floor(t / K.G)}`;
function skStatus(msg) {
  const you = strokes.filter(s => s.who === 'you').length, model = strokes.filter(s => s.who === 'model').length;
  finishBtn.disabled = !sk || (run && !run.ended); againBtn.disabled = !sk || !run || !run.ended;
  skInfo.innerHTML = msg || (!strokes.length ? `Draw the start of a ${EMOJI[CATEGORIES[skCat]]} ${CATEGORIES[skCat]}: an outline, a roof, a head. Then press <b>Finish it</b>.`
    : `You: ${you} stroke${you === 1 ? '' : 's'}${model ? ` · Model: ${model}` : ''}. Press <b>Finish it</b> and watch it continue.`);
  const toks = [K.CAT0 + skCat, ...tokensOf(strokes)], show = toks.slice(-18);
  tokEl.textContent = (toks.length > show.length ? '… ' : '') + show.map(tokName).join(' · ') + (run && run.ended ? '' : ' · ?');
}
function stopRun() { run = null; skStatus(); }
// Start (or restart) the model from the learner's strokes. again = drop the last ending and sample a new one.
function finish(again) {
  if (!sk) return;
  if (again && run) strokes = strokes.slice(0, run.base);
  const base = strokes.length, toks = [K.CAT0 + skCat, ...tokensOf(strokes)];
  if (toks.length > sk.ctx - 8) { skStatus('That sketch is already very detailed. Clear it, or let the model draw from scratch.'); return; }
  const S = session(sk); let logits = null; for (const t of toks) logits = S.step(t);
  const r = rng((Math.imul(++finishes, 2654435761) ^ 0x9e3779b9) >>> 0); r(); r();
  const last = strokes.at(-1)?.pts.at(-1);
  run = { S, logits, r, base, added: 0, ended: false, t: 0, wait: 0.15, pen: last ? [...last] : null, stroke: null, lifted: !last, youStrokes: strokes.filter(s => s.who === 'you').length };
  if (!strokes.length) toast('Blank pad: the model draws a whole one from scratch.');
  skStatus(); drawPad();
}
function runStep() {
  const t = K.pickToken(run.logits, 0.75, run.r);
  if (t === K.END || run.S.t >= sk.ctx) return endRun();
  run.logits = run.S.step(t);
  if (t === K.UP) { run.lifted = true; run.stroke = null; run.wait = 0.28; return; }
  const p = toPad(t);
  if (!run.stroke) {
    // First point after a lift starts a new stroke; otherwise the model carries on from the last pen position.
    run.stroke = { who: 'model', pts: run.lifted || !run.pen ? [p] : [run.pen, p] }; strokes.push(run.stroke); run.added++; run.lifted = false;
  } else run.stroke.pts.push(p);
  run.pen = p; run.wait = 0.05;
}
function endRun() {
  run.ended = true; run.pen = null;
  const n = run.added;
  skStatus(n ? `Done: the model added <b>${n} stroke${n === 1 ? '' : 's'}</b> and then wrote “end”.${readSketch()} Try <b>Another ending</b>.` : 'The model wrote “end” straight away: it thinks your drawing is finished. Try a smaller start.');
  drawPad();
  if (n && run.youStrokes >= 1 && !done(2)) { toast('It finished your sketch, one predicted pen move at a time.', 3400); T.complete(2); }
}
function readSketch() {
  if (cnnAcc == null || !seen || cnnAcc < 0.6) return '';
  const off = (readSketch._c ||= Object.assign(document.createElement('canvas'), { width: PW, height: PW })), g = off.getContext('2d');
  g.clearRect(0, 0, PW, PW); g.strokeStyle = INK; g.lineWidth = 16; g.lineCap = 'round'; g.lineJoin = 'round';
  for (const s of strokes) { g.beginPath(); s.pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); if (s.pts.length === 1) g.lineTo(s.pts[0][0] + 0.1, s.pts[0][1]); g.stroke(); }
  const p = C.probs(cnn, R.pool(canvasTo784(off))); let top = 0; p.forEach((v, i) => { if (v > p[top]) top = i; });
  return ` Your CNN reads the result as <b>${CATEGORIES[top]}</b> (${pct(p[top])}).`;
}

function refreshChecks() { if (gallery.length && !genCap.innerHTML.includes('CNN')) checkGen(); }

T.main.append(el('p', { class: 'credit' }, 'Doodles and sketches from Google’s Quick, Draw! dataset (CC BY 4.0). The CNN and Level 4’s network train in your browser on 6,000 doodles. The generator (a conditional variational autoencoder, 40k weights) and the sketch model (a 3-layer transformer, 460k weights, trained on 160,000 stroke sequences) were trained in advance and run in your browser.'));

/* =====================================================================
   Loop
   ===================================================================== */
let filterT = 0;
const loop = new Loop(dt => {
  const t0 = performance.now();
  // Scanner
  if (scanning && !reduced) {
    if (scanPos < 784) { scanPos += dt * 150; if (scanPos >= 784) { scanPos = 784; scansDone++; } drawScan(); }
    else if ((scanHold += dt) > 1.4) { scanHold = 0; scanPos = 0; }
  }
  // Race
  if (D) {
    if (training) { do trainBatch(); while (performance.now() - t0 < 7); evalDirty = true; }
    if (!evalList.length && evalDirty && seen !== evalSeen) evalStart();
    evalChunk(t0 + 11);
    if (training && (filterT += dt) > 0.4) { filterT = 0; drawFilters(); paintStats(); }
  }
  // Sketch
  if (run && !run.ended) {
    run.t += dt; let n = 0;
    while (run && !run.ended && run.t >= run.wait && n++ < 4) { run.t -= run.wait; runStep(); }
    drawPad(); if (!run.ended) skStatus(`Drawing… the model has added ${run.added} stroke${run.added === 1 ? '' : 's'} so far.`);
  }
});

/* ---------- Go ---------- */
paintKernel(); drawScan(); drawPad(); skStatus(); resetNets(false);
loop.start();
document.addEventListener('visibilitychange', () => { if (document.hidden) loop.stop(); else loop.start(); });
loadDoodles().then(d => {
  D = d; X = D.images.map(R.pool);
  [trainBtn, stepBtn, resetBtn].forEach(b => { b.disabled = false; });
  raceOverlay.remove(); resetNets(false);
  trainBtn.classList.add('beckon'); raceNote.textContent = 'Press ▶ Train to start the race. Both networks see the same doodles in the same order.';
}).catch(e => { raceOverlay.replaceChildren('Could not load the doodles. Please reload.'); console.warn(e); });
fetch(new URL('gen.json', import.meta.url)).then(r => r.json()).then(j => {
  dec = loadDecoder(j); genStage.querySelector('.overlay')?.remove();
  generate(5, false); generate(4, false); drawMorph(); trackMix(true);
  genCap.innerHTML = 'A new 🏠 house, drawn from 8 random numbers. Pick a category and press <b>Draw a new one</b>.';
}).catch(e => { genStage.querySelector('.overlay').replaceChildren('Could not load the generator.'); console.warn(e); });
fetch(new URL('sketch.json', import.meta.url)).then(r => r.json()).then(j => {
  sk = loadModel(j); padStage.querySelector('.overlay')?.remove(); skStatus();
}).catch(e => { padStage.querySelector('.overlay').replaceChildren('Could not load the sketch model.'); console.warn(e); });

// When a mission completes, the race and the scanner pause so the finished state stays on screen (owner request).
// The last test score is still measured, then shown with a note. ▶ Train or ▶ Scan carries on.
T.onComplete(() => {
  if (scanning) setScanning(false);
  if (training) { stopTrain(); pausedNote = true; raceNote.textContent += ' Mission done: the race is paused so you can see the result. Press ▶ Train to carry on.'; }
});

// Each later mission waits for the learner's first move: beckon the control it starts with.
T.onStage(s => {
  if (s === 1) beckon(genBtn);
  if (s === 2) beckon(padStage);
});

window.__vision = {
  get seen() { return seen; }, get training() { return training; }, get scanning() { return scanning; }, get cnnAcc() { return cnnAcc; }, get mlpAcc() { return mlpAcc; }, get gens() { return gens; },
  get ready() { return !!(D && dec && sk); }, get run() { return run && { ended: run.ended, added: run.added }; }, get strokes() { return strokes.length; },
  weights: { cnn: CNN_W, mlp: MLP_W },
};
