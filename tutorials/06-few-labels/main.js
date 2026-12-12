// Level 6: Doodles with 100 labels. A classifier trained on 100 labelled doodles, with and without
// features borrowed from an encoder that studied the 6,000 doodles without labels; then a label-cost curve.
import { tutorialPage, el, button, slider, stat, toggle, makeCanvas, LineChart, Loop, toast, beckon } from '../../assets/js/arcade.js';
import { loadDoodles, CATEGORIES, EMOJI, drawDoodle } from '../../assets/js/doodles.js';
import { rng, argmax } from '../../assets/js/nn.js';
import { pool } from '../04-doodles/recog.js';
import * as S from './ssl.js';

const COLS = ['#FFB84D', '#5EE6C9', '#B18CFF', '#FF6F91', '#6FB7FF', '#C8E86A'];
const SKY = '#6FB7FF';
const SEED = 3;          // which 100 doodles get labels (fixed so every visitor sees the same story)
const N0 = 100;

const T = tutorialPage(6, {
  intro: 'Labels are expensive: a person has to label every doodle by hand. Here you have 6,000 doodles but only 100 of them have labels. Can the 5,900 unlabelled ones still help?',
  setup: {
    why: 'This is the usual situation in real projects: <b>a few labelled examples and a big pile without labels</b>. Level 4 had 6,000 labels. This level has 100, about 17 per category.',
    steps: [
      ['Labels alone.', 'A classifier learns from just the 100 labelled doodles, looking at raw pixels. With so few examples it does poorly on new doodles.'],
      ['Learn from the unlabelled pile.', 'Before you arrived, an encoder studied all 6,000 doodles without any labels. It was shown wobbled copies of the same doodle and learned to give them matching codes, so it learned what makes doodles look alike.'],
      ['Borrow the features.', 'Flip the switch and the classifier trains on the same 100 labels again, but it now looks at the encoder’s codes instead of raw pixels. Compare the two accuracies.'],
      ['Count the cost.', 'Labels take human time. The cost chart shows how many labels you would have to pay for to match what the borrowed features give you for free.'],
    ],
    note: 'In short: unlabelled data teaches what things look like, and a few labels teach what they are called.',
  },
  missions: [
    { concept: 'Semi-supervised learning', title: 'Borrow from the pile',
      html: '<p><b>Semi-supervised learning</b> uses both piles: a few labelled doodles and many unlabelled ones.</p><p>An encoder learned useful features from the 5,900 unlabelled doodles. The classifier borrows them and trains on the 100 labels.</p>',
      try: 'Press ▶ Train and let “Labels alone” finish, then flip the “Borrow features…” switch and let it train again.' },
    { concept: 'Label cost', title: 'What labels cost',
      html: '<p>Each label costs a person about 5 seconds. The <b>label cost</b> curve shows how much accuracy each extra hour of labelling buys, with and without borrowed features.</p>',
      try: 'Drag the Labels slider in What labels cost to 4 sizes, from 100 or fewer up to 2,000 or more.' },
  ],
});

const done = i => T.missions[i].classList.contains('done');
const pct = v => Math.round(v * 100) + '%';
const pct1 = v => (v * 100).toFixed(1) + '%';
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#B18CFF';

/* ---------- 14×14 drawing helper ---------- */
const off14 = Object.assign(document.createElement('canvas'), { width: 14, height: 14 });
const offG = off14.getContext('2d'), offImg = offG.createImageData(14, 14);
function draw14(g, x196, x, y, size, ink = [246, 241, 231]) {
  const d = offImg.data;
  for (let p = 0; p < 196; p++) { d[p * 4] = ink[0]; d[p * 4 + 1] = ink[1]; d[p * 4 + 2] = ink[2]; d[p * 4 + 3] = Math.round(Math.min(1, Math.max(0, (x196[p] - 0.05) * 1.8)) * 255); }
  offG.putImageData(offImg, 0, 0);
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(off14, x, y, size, size);
}
const hexRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

/* =====================================================================
   Panel 1: the 100 labels and the classifier
   ===================================================================== */
const GW = 372, CELL = 19, GH = 6 * (CELL + 2) + 2;
const galCv = makeCanvas(GW, GH, { role: 'img', 'aria-label': 'The 100 labelled doodles, one row per category: bed, bird, cat, dog, house, tree.' });
const galOverlay = el('div', { class: 'overlay' }, el('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Loading doodles…');
const pileNote = el('p', { class: 'pile' }, el('b', {}, '+ 5,900 more doodles'), ' with no labels at all.');

const borrowT = toggle('Borrow features from the unlabelled doodles', on => { borrow = on; newRun(true); });
borrowT.input.disabled = true;
const featNote = el('span', { class: 'feat-note', 'aria-live': 'polite' }, 'Loading the encoder…');
const pipe = el('div', { class: 'pipe', 'aria-hidden': 'true' });
const sPass = stat('Passes', '0'), sTrain = stat('Train acc', '–'), sTest = stat('Test acc', '–');
const trainBtn = button('▶ Train', () => (training ? stopTrain() : startTrain()));
const stepBtn = button('Step', () => { stopTrain(); if (run.epoch >= run.epochs) newRun(false); S.trainSome(run, Infinity); afterEpoch(); }, 'ghost');
const resetBtn = button('Reset', () => { stopTrain(); newRun(false); trainBtn.classList.add('beckon'); drawPreds(); }, 'ghost');
[trainBtn, stepBtn, resetBtn].forEach(b => { b.disabled = true; });
const barA = compBar('Labels alone', SKY), barB = compBar('+ borrowed features', accent);
const chartBox = el('div');
const predCv = makeCanvas(372, 74, { role: 'img', 'aria-label': 'Twelve test doodles the classifier never saw, each with its current guess. A tick means right, a cross means wrong.' });
const predNote = el('p', { class: 'note small', 'aria-live': 'polite' });

T.main.append(el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'Your 100 labels'), el('span', { class: 'pill' }, '100 labelled · 5,900 unlabelled')),
  el('div', { class: 'grid-2' },
    el('div', { class: 'col' },
      el('div', { class: 'stage gal-stage' }, galCv, galOverlay), pileNote,
      el('div', { class: 'groups-head' }, el('span', {}, 'Guesses on new doodles'), el('span', { class: 'muted' }, 'emoji = its guess, ✓ or ✗')),
      predCv, predNote,
      el('div', { class: 'chart-head' }, el('h3', {}, 'Test accuracy'), el('span', { class: 'muted small' }, 'per pass over the 100 labels')),
      chartBox),
    el('div', { class: 'col' },
      borrowT, featNote, pipe,
      el('div', { class: 'stat-row three' }, sPass, sTrain, sTest),
      el('p', { class: 'note small', style: { margin: '-4px 0 0' } }, 'Passes: trips through the 100 labels. Train acc: % right on those 100. Test acc: % right on 1,200 doodles it never saw (the one that matters).'),
      el('div', { class: 'controls' }, trainBtn, stepBtn, resetBtn),
      el('div', { class: 'groups-head' }, el('span', {}, 'Best test accuracy, 100 labels'), el('span', { class: 'muted' }, '1,200 new doodles')),
      barA, barB))));
const chart = new LineChart(chartBox, { series: [{ name: 'labels alone', color: SKY }, { name: 'borrowed features', color: accent }], yMin: 10, yMax: 70, height: 130, maxPoints: 60, xLabel: '% right, pass by pass →' });

function compBar(label, color) {
  const fill = el('span', { class: 'cfill', style: { background: color } }), v = el('b', { class: 'cv' }, '–');
  const w = el('div', { class: 'cbar' }, el('span', { class: 'cl' }, label), el('span', { class: 'ctrack' }, fill), v);
  w.set = a => { v.textContent = a == null ? '–' : pct1(a); fill.style.width = a == null ? '0%' : `${Math.max(0, Math.min(1, (a - 0.3) / 0.4)) * 100}%`; };
  return w;
}

/* ---------- Data ---------- */
let D = null, X = null, F = null, encoder = null, featReady = false;
let labelled = [], predIds = [];
let borrow = false, run = null, training = false, epT = 0, curves = [[], []], best = [null, null], finished = [false, false];

function paintPipe() {
  const box = (t, cls = '') => el('span', { class: 'pb ' + cls }, t), arr = () => el('span', { class: 'pa' }, '→');
  pipe.replaceChildren(...(borrow
    ? [box('doodle'), arr(), box('encoder', 'enc'), arr(), box('128 features', 'narrow'), arr(), box('classifier'), arr(), box('6 names')]
    : [box('doodle'), arr(), box('196 pixels', 'narrow'), arr(), box('classifier'), arr(), box('6 names')]));
}
function drawGallery() {
  const g = galCv.ctx; g.fillStyle = '#0a0c1c'; g.fillRect(0, 0, GW, GH);
  if (!D) return;
  const rows = CATEGORIES.map((_, c) => labelled.filter(k => D.labels[k] === c));
  g.font = '15px system-ui, sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'center';
  rows.forEach((ids, c) => {
    const y = 2 + c * (CELL + 2);
    g.fillStyle = COLS[c]; g.fillRect(0, y, 3, CELL);
    g.fillText(EMOJI[CATEGORIES[c]], 15, y + CELL / 2 + 1);
    const step = (GW - 28) / 17;
    ids.forEach((k, i) => { const x = 28 + i * step; g.fillStyle = '#171A36'; g.fillRect(x, y, step - 1, CELL); draw14(g, X[k], x + (step - 1 - CELL) / 2, y, CELL); });
  });
}
function newRun(auto) {
  if (!D) return;
  const i = borrow ? 1 : 0;
  run = S.makeRun(borrow ? F : X, D.labels, labelled, SEED);
  curves[i] = [S.accuracy(run.net, run.Xs, D.labels, D.test)]; chart.set(i, curves[i].map(v => v * 100));
  finished[i] = false; epT = 0;
  paintPipe(); paintRun(); drawPreds();
  if (auto) startTrain();
}
function afterEpoch() {
  const i = borrow ? 1 : 0, acc = S.accuracy(run.net, run.Xs, D.labels, D.test);
  curves[i].push(acc); chart.set(i, curves[i].map(v => Math.max(10, v * 100)));
  if (run.epoch >= run.epochs) {
    stopTrain();
    finished[i] = true;
    if (best[i] == null || acc > best[i]) best[i] = acc;
    (i ? barB : barA).set(best[i]);
    if (i === 0 && !borrow) toast(done(0) ? `Labels alone: ${pct1(acc)}.` : `Labels alone: ${pct1(acc)}. Now flip “Borrow features”!`, 3200);
    if (i === 0 && !done(0) && !finished[1]) beckon(borrowT);
    checkM1();
  }
  paintRun(); drawPreds();
}
function checkM1() {
  if (done(0)) return;
  if (finished[1] && !finished[0]) { toast('Now flip “Borrow features” off and let labels alone finish, to compare.', 3400); return; }
  if (!finished[0] || !finished[1]) return;
  const gain = best[1] - best[0];
  if (gain > 0) {
    toast(`+${(gain * 100).toFixed(1)} percentage accuracy points from the same 100 labels, thanks to the unlabelled pile.`, 3800);
    barB.classList.add('win');
    T.complete(0);
  }
}
function paintRun() {
  sPass.set(`${run ? run.epoch : 0}/${run ? run.epochs : S.epochsFor(N0)}`);
  if (!run) return;
  sTrain.set(pct(S.accuracy(run.net, run.Xs, D.labels, labelled)));
  sTest.set(pct(curves[borrow ? 1 : 0].at(-1)));
}
function drawPreds() {
  const g = predCv.ctx, W = 372, H = 74; g.fillStyle = '#0a0c1c'; g.fillRect(0, 0, W, H);
  if (!run) return;
  const n = predIds.length, cw = W / n, s = Math.min(cw - 4, 28);
  let right = 0;
  predIds.forEach((k, i) => {
    const x = i * cw + (cw - s) / 2, guess = argmax(run.net.forward(run.Xs[k])), ok = guess === D.labels[k]; right += ok;
    g.fillStyle = '#171A36'; g.fillRect(x, 4, s, s); draw14(g, X[k], x, 4, s);
    g.font = '15px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(EMOJI[CATEGORIES[guess]], x + s / 2, s + 16);
    g.fillStyle = ok ? '#5EE6C9' : '#FF6F91'; g.font = '800 13px "Nunito Sans", sans-serif';
    g.fillText(ok ? '✓' : '✗', x + s / 2, s + 34);
  });
  predNote.textContent = run.epoch === 0 ? (training ? 'Untrained: the guesses are random.' : 'Untrained: the guesses are random. Press ▶ Train to start.') : `${right} of ${n} right on this row.`;
}
function startTrain() { if (!D || (borrow && !featReady)) return; trainBtn.classList.remove('beckon'); if (run.epoch >= run.epochs) newRun(false); training = true; trainBtn.textContent = '⏸ Pause'; trainBtn.classList.add('active'); }
function stopTrain() { training = false; trainBtn.textContent = '▶ Train'; trainBtn.classList.remove('active'); }

/* =====================================================================
   Panel 2: where the borrowed features come from (the encoder's game)
   ===================================================================== */
const WS = 80;
const wobCvs = [0, 1, 2, 3].map(i => makeCanvas(WS, WS, { role: 'img', 'aria-label': i ? `Random wobble ${i} of the same doodle` : 'The original doodle' }));
let wobK = 0, wobR = rng(21), wobN = 0;
const wobBtn = button('Wobble another', () => { wobN++; drawWobbles(); }, 'ghost');
T.main.append(el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'Where the borrowed features come from'), el('span', { class: 'pill' }, 'no labels used')),
  el('p', { class: 'note' }, 'Before you arrived, an encoder studied all 6,000 doodles without their labels. Its game: give these wobbled copies matching codes, and different doodles different codes. Like Level 5, it learned from the doodles alone.'),
  el('div', { class: 'wob-row' },
    el('figure', {}, wobCvs[0], el('figcaption', {}, 'original')),
    ...wobCvs.slice(1).map((c, i) => el('figure', {}, c, el('figcaption', {}, `wobble ${i + 1}`)))),
  el('div', { class: 'controls' }, wobBtn)));
function drawWobbles() {
  if (!D) return;
  const pickFrom = D.train; wobK = pickFrom[(wobN * 977 + 131) % pickFrom.length];
  wobCvs.forEach((c, i) => {
    const g = c.ctx; g.fillStyle = '#0a0c1c'; g.fillRect(0, 0, WS, WS);
    const img = i ? S.wobble(D.images[wobK], wobR) : D.images[wobK];
    drawDoodle(g, img, 4, 4, (WS - 8) / 28, i ? hexRgb(accent) : undefined);
  });
}

/* =====================================================================
   Panel 3: label cost (accuracy against labelling effort)
   ===================================================================== */
const CW = 372, CH = 230;
const costCv = makeCanvas(CW, CH, { role: 'img', 'aria-label': 'Accuracy on 1,200 new doodles against the number of labels, on a log scale. Blue: labels alone. Accent colour: with borrowed features.' });
const costIdx = S.LABEL_STEPS.indexOf(N0);
const labSlider = slider({ label: 'Labels', min: 0, max: S.LABEL_STEPS.length - 1, step: 1, value: costIdx, format: i => `${S.LABEL_STEPS[i].toLocaleString('en')} · ≈ ${S.effort(S.LABEL_STEPS[i])}`, oninput: i => { if (!measured.has(N0) && job?.n !== N0 && !queue.includes(N0)) queue.push(N0); requestMeasure(S.LABEL_STEPS[i]); } });
labSlider.input.disabled = true;
const sCostA = stat('Alone', '–'), sCostB = stat('Borrowed', '–'), sEffort = stat('Time', S.effort(N0));
const costNote = el('p', { class: 'map-note', 'aria-live': 'polite' }, 'Each dot trains two fresh classifiers on that many labels.');
const sizesNote = el('p', { class: 'zone-note' });
T.main.append(T.gate(1, el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'What labels cost'), el('span', { class: 'pill' }, `≈ ${S.SECONDS_PER_LABEL} s of human time per label`)),
  el('div', { class: 'grid-2' },
    el('div', { class: 'col' }, el('div', { class: 'stage' }, costCv),
      el('div', { class: 'legend' }, el('span', { class: 'muted' }, 'Accuracy on new doodles (higher is better):'), el('span', {}, el('i', { style: { background: SKY } }), 'labels alone'), el('span', {}, el('i', { style: { background: accent } }), 'with borrowed features'))),
    el('div', { class: 'col' }, labSlider,
      el('div', { class: 'stat-row three' }, sCostA, sCostB, sEffort),
      costNote, sizesNote)))));
T.main.append(el('p', { class: 'credit' }, 'Doodles from Google’s Quick, Draw! dataset, shared under the CC BY 4.0 licence (Creative Commons Attribution: free to reuse with credit), pooled to 14×14. Classifier: one layer (inputs → 6), Adam, trained in your browser. Encoder: 196 → 128, trained in advance by contrastive learning on the 6,000 training doodles without labels (wobbled copies should match). Test accuracy is on 1,200 held-back doodles.'));

const measured = new Map(); // n -> [pixAcc, featAcc]
let queue = [], job = null, cur = N0, ahaShown = false, measPaused = false;
function requestMeasure(n) {
  cur = n; measPaused = false; sEffort.set(S.effort(n));
  paintCost();
  if (!measured.has(n) && !queue.includes(n) && job?.n !== n) queue.push(n);
}
function startJob(n) {
  const ids = S.pickLabelled(D.train, D.labels, n, SEED);
  job = { n, a: S.makeRun(X, D.labels, ids, SEED), b: S.makeRun(F, D.labels, ids, SEED), stage: 0, ev: [0, 0], evPos: 0 };
}
function jobChunk(deadline) {
  if (measPaused) return;
  if (!job) { if (!queue.length || !featReady) return; startJob(queue.shift()); }
  const now = () => performance.now();
  while (now() < deadline && job) {
    if (job.stage === 0) { S.trainSome(job.a, 4); if (job.a.epoch >= job.a.epochs) job.stage = 1; }
    else if (job.stage === 1) { S.trainSome(job.b, 4); if (job.b.epoch >= job.b.epochs) job.stage = 2; }
    else {
      // evaluate both on the test set, a slice at a time
      const end = Math.min(D.test.length, job.evPos + 200);
      for (let j = job.evPos; j < end; j++) { const k = D.test[j]; job.ev[0] += argmax(job.a.net.forward(X[k])) === D.labels[k]; job.ev[1] += argmax(job.b.net.forward(F[k])) === D.labels[k]; }
      job.evPos = end;
      if (end >= D.test.length) { measured.set(job.n, [job.ev[0] / D.test.length, job.ev[1] / D.test.length]); const n = job.n; job = null; afterMeasure(n); }
    }
  }
  paintCost();
}
function afterMeasure(n) {
  const [a, b] = measured.get(n);
  if (n !== N0 || measured.size > 1) toast(`${n.toLocaleString('en')} labels: ${pct(a)} alone, ${pct(b)} with borrowed features.`, 2200);
  // Aha: borrowed features with far fewer labels match labels-alone with many more.
  if (!ahaShown) {
    const ns = [...measured.keys()].sort((x, y) => x - y);
    for (const big of ns.slice().reverse()) {
      const small = ns.find(m => m * 2 <= big && measured.get(m)[1] >= measured.get(big)[0]);
      if (small) { ahaShown = true; setTimeout(() => toast(`Borrowed features with ${small.toLocaleString('en')} labels beat labels alone with ${big.toLocaleString('en')}: ${Math.round(big / small)}× less labelling!`, 4200), 2300); break; }
    }
  }
  checkM2();
}
function checkM2() {
  const ns = [...measured.keys()];
  sizesNote.textContent = `Sizes measured: ${ns.length}/4 ${ns.some(n => n <= 100) ? '✓' : '○'} 100 or fewer ${ns.some(n => n >= 2000) ? '✓' : '○'} 2,000 or more`;
  if (!done(1) && ns.length >= 4 && ns.some(n => n <= 100) && ns.some(n => n >= 2000)) {
    toast('That curve is the price list of labels. Borrowed features shift the whole curve up.', 3800);
    T.complete(1);
  }
}
function paintCost() {
  const g = costCv.ctx, pad = { l: 40, r: 12, t: 12, b: 34 }, W = CW - pad.l - pad.r, H = CH - pad.t - pad.b;
  const lo = Math.log(S.LABEL_STEPS[0]), hi = Math.log(S.LABEL_STEPS.at(-1)), yLo = 0.45, yHi = 0.8;
  const px = n => pad.l + W * (Math.log(n) - lo) / (hi - lo), py = a => pad.t + H * (1 - (a - yLo) / (yHi - yLo));
  g.fillStyle = '#0a0c1c'; g.fillRect(0, 0, CW, CH);
  g.font = '12px "JetBrains Mono", monospace'; g.lineWidth = 1;
  for (let a = 0.5; a <= 0.8001; a += 0.1) { const y = py(a); g.strokeStyle = 'rgba(255,255,255,.07)'; g.beginPath(); g.moveTo(pad.l, y); g.lineTo(CW - pad.r, y); g.stroke(); g.fillStyle = '#8D90B8'; g.textAlign = 'right'; g.textBaseline = 'middle'; g.fillText(Math.round(a * 100) + '%', pad.l - 6, y); }
  g.textAlign = 'center'; g.textBaseline = 'top';
  for (const n of [30, 100, 300, 1000, 3000, 6000]) { const x = px(n); g.strokeStyle = 'rgba(255,255,255,.05)'; g.beginPath(); g.moveTo(x, pad.t); g.lineTo(x, pad.t + H); g.stroke(); g.fillStyle = '#8D90B8'; g.fillText(n >= 1000 ? n / 1000 + 'k' : String(n), x, pad.t + H + 5); }
  g.fillText('labels (log scale) →', pad.l + W / 2, pad.t + H + 19);
  // current position
  const cx = px(cur); g.strokeStyle = 'rgba(246,241,231,.35)'; g.setLineDash([3, 4]); g.beginPath(); g.moveTo(cx, pad.t); g.lineTo(cx, pad.t + H); g.stroke(); g.setLineDash([]);
  const ns = [...measured.keys()].sort((a, b) => a - b);
  [[0, SKY], [1, accent]].forEach(([i, col]) => {
    g.strokeStyle = col; g.lineWidth = 2.5; g.lineJoin = 'round'; g.beginPath();
    ns.forEach((n, j) => { const x = px(n), y = py(measured.get(n)[i]); j ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke();
    ns.forEach(n => { const x = px(n), y = py(measured.get(n)[i]); g.fillStyle = col; g.beginPath(); if (i) g.arc(x, y, 4.5, 0, 7); else g.rect(x - 4, y - 4, 8, 8); g.fill(); });
  });
  if (job || queue.length) { g.fillStyle = 'rgba(246,241,231,.8)'; g.textAlign = 'left'; g.textBaseline = 'top'; g.font = '700 12px "Nunito Sans", sans-serif'; g.fillText(measPaused ? 'Paused' : `Training on ${(job?.n ?? queue[0]).toLocaleString('en')} labels…`, pad.l + 6, pad.t + 4); }
  const m = measured.get(cur), idle = !measured.size && !job && !queue.length;
  if (idle && featReady) { g.fillStyle = 'rgba(246,241,231,.8)'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 14px "Nunito Sans", sans-serif'; g.fillText('Drag the Labels slider to start', pad.l + W / 2, pad.t + H / 2); }
  sCostA.set(m ? pct(m[0]) : idle ? '–' : '…'); sCostB.set(m ? pct(m[1]) : idle ? '–' : '…');
  costNote.textContent = measPaused ? 'Mission done. Measuring is paused so you can see the result. Drag the Labels slider to carry on.' : !featReady ? 'Loading…' : idle ? 'Drag the Labels slider to start. Each size trains two fresh classifiers on that many labels.' : m ? `${cur.toLocaleString('en')} labels ≈ ${S.effort(cur)} of labelling doodles. Semi-supervised learning with borrowed features improves accuracy by ${Math.round((m[1] - m[0]) * 100)}%.` : `Training two fresh classifiers on ${cur.toLocaleString('en')} labels…`;
}

/* ---------- Loop ---------- */
const loop = new Loop(dt => {
  if (!D) return;
  const t0 = performance.now();
  if (training && run) {
    epT += dt;
    // one pass over the 100 labels every ~0.1 s, so the climb is watchable
    if (epT >= (reduced ? 0.05 : 0.1)) { epT = 0; S.trainSome(run); afterEpoch(); }
  }
  if (!featReady && encoder) featChunk(t0 + 10);
  else jobChunk(t0 + 10);
});

/* ---------- Features: run every doodle through the encoder, a chunk per frame ---------- */
let featPos = 0, H = [];
function featChunk(deadline) {
  while (featPos < X.length && performance.now() < deadline) { H.push(encoder.forward(X[featPos]).slice()); featPos++; }
  featNote.textContent = `Computing borrowed features… ${Math.round(100 * featPos / X.length)}%`;
  if (featPos >= X.length) {
    const st = S.standardiser(H, D.train); F = H.map(st); H = null; featReady = true;
    borrowT.input.disabled = false; labSlider.input.disabled = false;
    featNote.textContent = 'Ready: 128 features per doodle, learned without labels.';
    paintCost(); // the cost curve waits for the learner to drag the Labels slider
  }
}

/* ---------- Go ---------- */
paintPipe(); paintCost(); drawGallery();
loop.start();
document.addEventListener('visibilitychange', () => { if (document.hidden) loop.stop(); else loop.start(); });
const encP = fetch(new URL('encoder.json', import.meta.url)).then(r => { if (!r.ok) throw new Error('encoder ' + r.status); return r.json(); });
loadDoodles().then(d => {
  D = d; X = D.images.map(pool);
  labelled = S.pickLabelled(D.train, D.labels, N0, SEED);
  predIds = [2, 3, 1, 5, 4, 0, 2, 3, 1, 5, 4, 0].map((c, i) => D.test.filter(k => D.labels[k] === c)[11 + i * 13]);
  galOverlay.replaceChildren();
  [trainBtn, stepBtn, resetBtn].forEach(b => { b.disabled = false; });
  drawGallery(); drawWobbles();
  newRun(false); trainBtn.classList.add('beckon'); drawPreds(); // nothing trains until ▶ Train is pressed
  encP.then(j => { encoder = S.loadEncoder(j); }).catch(e => { featNote.textContent = 'Could not load the encoder. Please reload.'; console.warn(e); });
}).catch(e => { galOverlay.replaceChildren('Could not load the doodles. Please reload.'); console.warn(e); });

// Mission 2 waits for the learner (owner rule): nothing measures until the Labels slider moves, and it pulses.
T.onStage(st => { if (st === 1) { stopTrain(); beckon(labSlider); } });
// When a mission completes, training and measuring pause at once so the result stays on screen
// (owner request). Nothing resets: ▶ Train or the Labels slider carries on from here.
T.onComplete(i => {
  stopTrain();
  if (i === 1 && (job || queue.length)) { measPaused = true; paintCost(); }
});
window.__fewlabels = {
  get ready() { return !!D && featReady; }, get best() { return best.slice(); }, get finished() { return finished.slice(); },
  get measured() { return Object.fromEntries(measured); }, get training() { return training; }, get measuring() { return !measPaused && !!(job || queue.length); },
};
