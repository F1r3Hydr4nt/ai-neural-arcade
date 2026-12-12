// Level 5: Doodles with no labels. k-means sorts unlabelled doodles into groups on a map,
// and an autoencoder squeezes each doodle through a narrow bottleneck and redraws it.
import { tutorialPage, el, button, slider, stat, seg, toggle, makeCanvas, LineChart, Loop, toast, beckon } from '../../assets/js/arcade.js';
import { loadDoodles, CATEGORIES, EMOJI } from '../../assets/js/doodles.js';
import { rng } from '../../assets/js/nn.js';
import { pool } from '../04-doodles/recog.js';
import * as A from './ae.js';

const COLS = ['#FFB84D', '#5EE6C9', '#B18CFF', '#FF6F91', '#6FB7FF', '#C8E86A'];
const SKY = '#6FB7FF';
const BOTTLENECKS = [2, 8, 32];
const M2_ERR = 0.38;   // redraw error needed for mission 2 (untrained ≈ 60%)
const M3_ERR = 0.45;   // the autoencoder must be at least this good before morphing counts

const T = tutorialPage(5, {
  intro: 'Most data in the world has no labels: nobody has time to label millions of pictures. Can a machine still find patterns on its own? Here it gets 1,200 doodles with their labels hidden.',
  setup: {
    why: 'In levels 1 to 4 every example came with the right answer. Here there are <b>no answers at all</b>, only the doodles: beds, birds, cats, dogs, houses and trees, all mixed up with their names removed.',
    steps: [
      ['Sort them into piles.', 'A grouping method drops six markers among the doodles. Each doodle joins its nearest marker, each marker moves to the middle of its pile, and that repeats until nothing moves. Nobody tells it what a cat is.'],
      ['Check the piles.', 'Only at the end do we reveal the real labels, to see how well piles that were made without them match the real categories.'],
      ['Squeeze and redraw.', 'A network learns to shrink each doodle to a few numbers and redraw it from them. Its only goal is to copy its input, so it needs no labels either.'],
      ['Explore the code.', 'Those few numbers turn out to describe the doodle. Sliding between a cat’s numbers and a dog’s morphs one drawing into the other.'],
    ],
    note: 'Why it matters: almost all the world’s data (photos, text, recordings) has no labels, because labelling by hand is slow and costly. A network that finds patterns by itself can learn from all of it.',
  },
  missions: [
    { concept: 'Unsupervised learning', title: 'Sort without names',
      html: '<p>Every doodle has lost its label. <b>Unsupervised learning</b> finds structure anyway: here, similar doodles gather into six groups.</p><p>Only at the end do we peek at the real names.</p>',
      try: 'Press ▶ Sort and let the groups settle, then flip “Reveal true labels”.' },
    { concept: 'Reconstruction error', title: 'Squeeze and redraw',
      html: '<p>An <b>autoencoder</b> squeezes 196 pixels into a few numbers, then redraws the doodle from them. The <b>reconstruction error</b> measures how far the redraw is from the original.</p><p>The squeeze is <b>comprehension</b> (input in) and the redraw is <b>generation</b> (output out), joined in one model.</p>',
      try: 'Press ▶ Train in Squeeze and redraw, and cut the Redraw error below 38%.' },
    { concept: 'Learned representations', title: 'Cat into dog',
      html: '<p>The bottleneck numbers are a <b>learned representation</b>: a short code for each doodle. Blend a cat’s code into a dog’s and the redraw morphs between them.</p>',
      try: 'Drag the 🐱 cat → 🐶 dog slider through the cat end, the middle and the dog end.' },
  ],
});

const done = i => T.missions[i].classList.contains('done');
const pct = v => Math.round(v * 100) + '%';
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#B18CFF';

/* ---------- Shared drawing helper: a 14×14 image, smoothly scaled ---------- */
const off14 = Object.assign(document.createElement('canvas'), { width: 14, height: 14 });
const offG = off14.getContext('2d'), offImg = offG.createImageData(14, 14);
function draw14(g, x196, x, y, size, ink = [246, 241, 231]) {
  for (let p = 0; p < 196; p++) {
    const d = offImg.data; d[p * 4] = ink[0]; d[p * 4 + 1] = ink[1]; d[p * 4 + 2] = ink[2];
    d[p * 4 + 3] = Math.round(Math.min(1, Math.max(0, (x196[p] - 0.08) * 1.7)) * 255);
  }
  offG.putImageData(offImg, 0, 0);
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(off14, x, y, size, size);
}
const hexRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

/* =====================================================================
   Panel 1: the doodle map (k-means on 1,200 unlabelled doodles)
   ===================================================================== */
const MW = 372, MH = 290;
const mapCv = makeCanvas(MW, MH, { role: 'img', 'aria-label': 'A map of 1,200 doodles. Six numbered circles show the average doodle of each group; each dot sits closest to the group it resembles most and is coloured by that group.' });
const mapOverlay = el('div', { class: 'overlay' }, el('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Loading doodles…');
const sRound = stat('Round', '0'), sMoved = stat('Switched', '–'), sMatch = stat('Match', '?');
const sortBtn = button('▶ Sort', () => (sorting ? stopSort() : startSort()));
const shuffleBtn = button('Shuffle', () => newGroups(true), 'ghost');
const revealT = toggle('Reveal true labels', on => { revealed = on; drawMap(); paintGroups(); paintMatch(); checkM1(); });
[sortBtn, shuffleBtn].forEach(b => { b.disabled = true; });
revealT.input.disabled = true;
const legend = el('div', { class: 'legend', 'aria-live': 'polite' });
const groupsEl = el('div', { class: 'groups', role: 'list', 'aria-label': 'The six groups: the average doodle of each group and how many doodles it holds.' });
const mapNote = el('p', { class: 'map-note', 'aria-live': 'polite' }, 'Each dot is a doodle, pulled toward the group it most resembles.');
T.main.append(el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'The doodle map'), el('span', { class: 'pill' }, '1,200 doodles · no labels')),
  el('div', { class: 'grid-2 map-grid' },
    el('div', { class: 'col' }, el('div', { class: 'stage' }, mapCv, mapOverlay), legend),
    el('div', { class: 'col' },
      el('div', { class: 'stat-row three' }, sRound, sMoved, sMatch),
      el('div', { class: 'controls' }, sortBtn, shuffleBtn),
      el('p', { class: 'note small', style: { margin: '-4px 0 0' } }, 'Switched: doodles that moved to a closer group this round (0 = settled). Match: share of doodles whose group’s most common real label is their own (random ≈ 17%).'),
      revealT, mapNote,
      el('div', { class: 'groups-head' }, el('span', {}, 'Six groups'), el('span', { class: 'muted' }, 'average doodle of each')),
      groupsEl))));

let D = null, X = null;
let mapIds = [], mapXs = [], mapLabels = [], mapPts = [], fromPts = [], toPts = [], jitter = [], glide = 1;
const ANCHORS = Array.from({ length: 6 }, (_, i) => { const a = -Math.PI / 2 + i * Math.PI / 3; return [MW / 2 + Math.cos(a) * MW * 0.34, MH / 2 + Math.sin(a) * MH * 0.36]; });
let centres = [], assign = null, round = 0, moved = null, settled = false, sorting = false, revealed = false, sortT = 0, kmSeed = 1;

function buildMap() {
  const r = rng(5);
  mapIds = []; for (let c = 0; c < 6; c++) mapIds.push(...r.shuffle(D.train.filter(k => D.labels[k] === c)).slice(0, 200));
  r.shuffle(mapIds);
  mapXs = mapIds.map(k => X[k]); mapLabels = mapIds.map(k => D.labels[k]);
  jitter = mapIds.map(() => { const a = r() * 7, d = Math.sqrt(r()) * 15; return [Math.cos(a) * d, Math.sin(a) * d]; });
  mapPts = mapIds.map(() => [MW / 2, MH / 2]);
}
// Recompute where every doodle sits, and glide the dots there.
function relayout() {
  fromPts = mapPts.map(p => p.slice());
  toPts = A.groupMap(mapXs, centres, ANCHORS, jitter, [MW / 2, MH / 2], 0.7); glide = reduced ? 1 : 0;
  if (reduced) mapPts = toPts;
}
function newGroups(user) {
  if (!D) return;
  if (user) kmSeed++;
  centres = A.kmInit(mapXs, A.K, rng(kmSeed * 31 + 7)); assign = null; round = 0; moved = null; settled = false; sortT = 0;
  relayout();
  if (user) { startSort(); }
  paintKm(); drawMap(); paintGroups();
}
function kmRound() {
  const s = A.kmStep(mapXs, centres, assign);
  centres = s.centres; assign = s.assign; round++; moved = s.moved; relayout();
  if (round > 1 && moved === 0) {
    settled = true; stopSort();
    toast(revealed ? `Settled after ${round} rounds.` : `Settled after ${round} rounds. Now reveal the labels!`, 2600);
  }
  paintKm(); drawMap(); paintGroups(); checkM1();
}
function startSort() { if (!D) return; sortBtn.classList.remove('beckon'); if (mapOverlay.textContent.startsWith('Press')) mapOverlay.replaceChildren(); if (settled) newGroups(true); sorting = true; sortBtn.textContent = '⏸ Pause'; sortBtn.classList.add('active'); }
function stopSort() { sorting = false; sortBtn.textContent = settled ? '▶ Sort again' : '▶ Sort'; sortBtn.classList.remove('active'); }
function paintKm() {
  sRound.set(String(round)); sMoved.set(moved == null ? '–' : String(moved));
  mapNote.textContent = !assign ? 'Each dot is a doodle, pulled toward the group it most resembles.' : settled ? `✓ Settled: no doodle switched group in round ${round}.` : `Round ${round}: ${moved} doodles switched to a closer group.`;
  mapNote.className = 'map-note' + (settled ? ' good' : '');
  paintMatch();
}
function paintMatch() {
  if (!assign) { sMatch.set('?'); return; }
  sMatch.set(revealed ? pct(A.purity(assign, mapLabels).score) : '?');
}
function checkM1() {
  if (!done(0) && settled && revealed && assign) {
    const p = A.purity(assign, mapLabels).score;
    toast(`Groups match the real labels ${pct(p)} of the time. Random would be 17%.`, 3600);
    T.complete(0);
  }
}

function drawMap() {
  const g = mapCv.ctx;
  g.fillStyle = '#0a0c1c'; g.fillRect(0, 0, MW, MH);
  if (!mapPts.length) return;
  for (let j = 0; j < mapPts.length; j++) {
    const [x, y] = mapPts[j];
    g.fillStyle = revealed ? COLS[mapLabels[j]] : assign ? COLS[assign[j]] : '#8D90B8';
    g.globalAlpha = assign || revealed ? 0.8 : 0.6;
    g.beginPath(); g.arc(x, y, 2.3, 0, 7); g.fill();
  }
  g.globalAlpha = 1;
  // Group centres: the average doodle of each group, pinned around the ring.
  centres.forEach((c, i) => {
    const [x, y] = ANCHORS[i], R = 19;
    g.fillStyle = 'rgba(10,12,28,.9)'; g.beginPath(); g.arc(x, y, R, 0, 7); g.fill();
    g.lineWidth = 3; g.strokeStyle = COLS[i]; g.stroke();
    g.save(); g.beginPath(); g.arc(x, y, R - 2, 0, 7); g.clip(); draw14(g, c, x - R + 2, y - R + 2, 2 * R - 4); g.restore();
    g.fillStyle = COLS[i]; g.beginPath(); g.arc(x + R - 2, y - R + 2, 9, 0, 7); g.fill();
    g.fillStyle = '#10121f'; g.font = '800 13px "Nunito Sans", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(String(i + 1), x + R - 2, y - R + 2.5);
  });
}

const groupCards = Array.from({ length: A.K }, (_, i) => {
  const cv = makeCanvas(44, 44, { 'aria-hidden': 'true' });
  const n = el('span', { class: 'gn' }), what = el('span', { class: 'gw' });
  const card = el('div', { class: 'gcard', role: 'listitem' }, el('span', { class: 'gnum' }, String(i + 1)), cv, el('div', { class: 'gtxt' }, n, what));
  card.style.setProperty('--c', COLS[i]); // custom properties need setProperty (el()'s style object skips them)
  card.cv = cv; card.n = n; card.what = what; groupsEl.append(card); return card;
});
function paintGroups() {
  const pur = assign ? A.purity(assign, mapLabels) : null;
  groupCards.forEach((c, i) => {
    const g = c.cv.ctx; g.fillStyle = '#0a0c1c'; g.fillRect(0, 0, 44, 44);
    if (centres[i]) draw14(g, centres[i], 1, 1, 42);
    const cnt = pur ? pur.tab[i].reduce((a, b) => a + b, 0) : null;
    c.n.textContent = cnt == null ? '–' : `${cnt} doodles`;
    if (revealed && pur && cnt) { const t = pur.top[i]; c.what.textContent = `${EMOJI[CATEGORIES[t]]} ${pct(pur.tab[i][t] / cnt)} ${CATEGORIES[t]}`; }
    else c.what.textContent = revealed ? '–' : '??';
  });
  legend.replaceChildren(...(revealed
    ? CATEGORIES.map((c, i) => el('span', {}, el('i', { style: { background: COLS[i] } }), `${EMOJI[c]} ${c}`))
    : [el('span', { class: 'muted' }, assign ? 'Dot colour = group number (labels hidden)' : 'Grey dots: not sorted yet')]));
}

/* =====================================================================
   Panel 2: the autoencoder (squeeze and redraw)
   ===================================================================== */
let bnIdx = 1, aeSeed = 1, net = A.makeAE(BOTTLENECKS[bnIdx], aeSeed), seen = 0, training = false, err = null, bestErr = 1;
let trainOrder = [], cur = 0, showIds = [], evalIds = [];
const SW = 372, CELL = 52, SH = 2 * CELL + 34;
const stripCv = makeCanvas(SW, SH, { role: 'img', 'aria-label': 'Six doodles the autoencoder never trained on. Top row: the originals. Bottom row: the autoencoder’s redraws.' });
const stripOverlay = el('div', { class: 'overlay' });
const sSeen = stat('Doodles seen', '0'), sErr = stat('Redraw error', '–');
const trainBtn = button('▶ Train', () => (training ? stopTrain() : startTrain()));
const stepBtn = button('Step', () => { stopTrain(); clearPaused(); aeBatch(); evalAll(); paintAE(true); }, 'ghost');
const resetBtn = button('Reset', () => { stopTrain(); resetAE(true); trainBtn.classList.add('beckon'); }, 'ghost');
[trainBtn, stepBtn, resetBtn].forEach(b => { b.disabled = true; });
const bnSeg = seg(BOTTLENECKS.map(b => `${b} number${b > 1 ? 's' : ''}`), i => { bnIdx = i; resetAE(false); toast(i === 0 ? 'Only 2 numbers per doodle: expect blurry redraws.' : i === 2 ? '32 numbers: a roomier squeeze, sharper redraws.' : '8 numbers per doodle.', 2200); }, bnIdx);
bnSeg.setAttribute('aria-label', 'Bottleneck size');
const pipe = el('div', { class: 'pipe', 'aria-hidden': 'true' });
const chartBox = el('div');
T.main.append(T.gate(1, el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'Squeeze and redraw'), el('span', { class: 'pill' }, 'autoencoder')),
  pipe,
  el('div', { class: 'grid-2' },
    el('div', { class: 'col' },
      el('div', { class: 'stage strip-stage' }, stripCv, stripOverlay),
      el('div', { class: 'stat-row' }, sSeen, sErr),
      el('div', { class: 'controls' }, trainBtn, stepBtn, resetBtn)),
    el('div', { class: 'col' },
      el('div', { class: 'bn-row' }, el('span', { class: 'note' }, 'Bottleneck:'), bnSeg),
      el('p', { class: 'note small' }, 'The doodles go in with no labels. The only goal is to copy the input back out, through the narrow middle.'),
      el('div', { class: 'chart-head' }, el('h3', {}, 'Redraw error'), el('span', { class: 'muted small' }, 'lower is better')),
      chartBox)))));
const chart = new LineChart(chartBox, { series: [{ name: 'redraw error on doodles it never trained on (%)', color: accent }], yMin: 0, yMax: 70, height: 140, maxPoints: 240, xLabel: 'training →' });

function paintPipe() {
  const b = BOTTLENECKS[bnIdx];
  pipe.replaceChildren(
    el('span', { class: 'pb' }, '196 px'), el('span', { class: 'pa' }, '→'), el('span', { class: 'pb' }, '64'), el('span', { class: 'pa' }, '→'),
    el('span', { class: 'pb narrow' }, `${b}`), el('span', { class: 'pa' }, '→'), el('span', { class: 'pb' }, '64'), el('span', { class: 'pa' }, '→'), el('span', { class: 'pb' }, '196 px'));
}
function setupAE() {
  const r = rng(9);
  trainOrder = r.shuffle(D.train.slice()); cur = 0;
  showIds = [2, 3, 1, 5, 4, 0].map(c => D.test.filter(k => D.labels[k] === c)[7]); // cat dog bird tree house bed
  evalIds = rng(4).shuffle(D.test.slice()).slice(0, 300);
}
function aeBatch() {
  const xs = [];
  for (let i = 0; i < A.BATCH; i++) { if (cur >= trainOrder.length) { rng(seen + 3).shuffle(trainOrder); cur = 0; } xs.push(X[trainOrder[cur++]]); }
  A.trainAE(net, xs); seen += A.BATCH;
}
function evalAll() { let s = 0; for (const k of evalIds) s += A.reconErr(net, X[k]); err = s / evalIds.length; afterEval(); }
// Evaluation spread over frames so it never janks.
let evPos = 0, evSum = 0, evDirty = false;
function evalChunk(deadline) {
  if (!evDirty) return;
  while (evPos < evalIds.length && performance.now() < deadline) { evSum += A.reconErr(net, X[evalIds[evPos++]]); }
  if (evPos >= evalIds.length) { err = evSum / evalIds.length; evPos = 0; evSum = 0; evDirty = false; afterEval(); }
}
function afterEval() {
  chart.push(err * 100); paintAE(false);
  if (err < bestErr - 0.005) {
    if (bestErr >= 0.47 && err < 0.47) toast('The redraws start to look like doodles!', 2200);
    bestErr = err;
  }
  if (!done(1) && seen > 0 && err < M2_ERR) { toast(`Redraw error ${pct(err)}: ${BOTTLENECKS[bnIdx]} numbers capture most of a doodle.`, 3200); T.complete(1); }
  morphReady();
}
function startTrain() { if (!D) return; trainBtn.classList.remove('beckon'); clearPaused(); training = true; trainBtn.textContent = '⏸ Pause'; trainBtn.classList.add('active'); }
function clearPaused() { if (stripOverlay.textContent.startsWith('Paused')) stripOverlay.replaceChildren(); }
function stopTrain() { training = false; trainBtn.textContent = '▶ Train'; trainBtn.classList.remove('active'); }
function resetAE(newSeed) {
  if (newSeed) aeSeed++;
  clearPaused(); net = A.makeAE(BOTTLENECKS[bnIdx], aeSeed); seen = 0; err = null; bestErr = 1; evPos = 0; evSum = 0;
  chart.reset(); paintPipe();
  if (D) { evalAll(); }
  paintAE(true); buildCodes(); renderMorph();
}
function paintAE(strip) {
  sSeen.set(seen >= 10000 ? (seen / 1000).toFixed(1) + 'k' : seen.toLocaleString('en'));
  sErr.set(err == null ? '–' : pct(err));
  sErr.classList.toggle('good', err != null && err < M2_ERR);
  if (strip) drawStrip();
}
function drawStrip() {
  const g = stripCv.ctx; g.fillStyle = '#0a0c1c'; g.fillRect(0, 0, SW, SH);
  const gap = (SW - 6 * CELL) / 7;
  g.font = '700 12px "Nunito Sans", sans-serif'; g.textAlign = 'left'; g.textBaseline = 'top'; g.fillStyle = '#8D90B8';
  g.fillText('ORIGINAL (never trained on)', gap, 3); g.fillText('REDRAW from the bottleneck numbers', gap, CELL + 20);
  if (!D) return;
  showIds.forEach((k, i) => {
    const x = gap + i * (CELL + gap);
    g.fillStyle = '#171A36'; g.fillRect(x, 17, CELL, CELL); g.fillRect(x, CELL + 34 - 0, CELL, CELL - 0);
    draw14(g, X[k], x, 17, CELL);
    const y = net.forward(X[k]);
    draw14(g, y, x, CELL + 34, CELL, hexRgb(accent));
  });
  if (seen === 0) { // waiting state: the noise is expected, say so
    g.fillStyle = 'rgba(10,12,28,.72)'; g.fillRect(0, CELL + 34, SW, CELL);
    g.fillStyle = '#F6F1E7'; g.font = '700 14px "Nunito Sans", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('Untrained: just noise. Press ▶ Train.', SW / 2, CELL + 34 + CELL / 2);
  }
}

/* =====================================================================
   Panel 3: morph a cat into a dog through the bottleneck
   ===================================================================== */
const MC = 132;
const fromCv = makeCanvas(84, 84, { role: 'img', 'aria-label': 'The starting cat doodle' });
const toCv = makeCanvas(84, 84, { role: 'img', 'aria-label': 'The target dog doodle' });
const morphCv = makeCanvas(MC, MC, { role: 'img', 'aria-label': 'The autoencoder’s redraw of the blended code' });
const fadeCv = makeCanvas(MC, MC, { role: 'img', 'aria-label': 'The two doodles simply faded over each other, for comparison' });
const codeCv = makeCanvas(360, 70, { role: 'img', 'aria-label': 'The bottleneck numbers for the blended code, shown as bars' });
let mix = 0, visited = { lo: false, mid: false, hi: false }, codeA = null, codeB = null, pairN = 0, catId = 0, dogId = 0;
const zoneEl = el('p', { class: 'zone-note', 'aria-live': 'polite' });
const mixSlider = slider({ label: '🐱 cat → 🐶 dog', min: 0, max: 1, step: 0.01, value: 0, format: v => `${Math.round(v * 100)}% dog`, oninput: v => { mix = v; renderMorph(); trackMix(); } });
const pairBtn = button('New pair', () => { pairN++; buildCodes(); renderMorph(); }, 'ghost');
const morphLock = el('p', { class: 'lock' }, 'Train the autoencoder above first: an untrained bottleneck holds no useful code.');
T.main.append(T.gate(2, el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'Cat into dog'), el('span', { class: 'pill' }, 'walking through the bottleneck')),
  el('div', { class: 'morph-row' },
    el('figure', {}, fromCv, el('figcaption', {}, '🐱 start')),
    el('figure', { class: 'big' }, morphCv, el('figcaption', {}, el('b', {}, 'Blended code, redrawn'))),
    el('figure', {}, toCv, el('figcaption', {}, '🐶 end'))),
  mixSlider, zoneEl, morphLock,
  el('div', { class: 'grid-2 morph-extra' },
    el('div', { class: 'col' }, el('div', { class: 'groups-head' }, el('span', {}, 'The bottleneck numbers'), el('span', { class: 'muted' }, 'bar = blend · grey tick = cat · white tick = dog')), codeCv),
    el('div', { class: 'col fade-col' }, el('figure', {}, fadeCv, el('figcaption', {}, 'For comparison: just fading the pixels. Two ghosts, not one animal.')))),
  el('div', { class: 'controls' }, pairBtn))));
T.main.append(el('p', { class: 'credit' }, 'Doodles from Google’s Quick, Draw! dataset, shared under the CC BY 4.0 licence (Creative Commons Attribution: free to reuse with credit), pooled to 14×14. Grouping: k-means on 1,200 doodles; map: each dot sits nearest the group centre it most resembles. Autoencoder: 196 → 64 → 2/8/32 → 64 → 196, trained with Adam in your browser.'));

function buildCodes() {
  if (!D) return;
  const cats = D.test.filter(k => D.labels[k] === 2), dogs = D.test.filter(k => D.labels[k] === 3);
  catId = cats[(3 + pairN * 7) % cats.length]; dogId = dogs[(5 + pairN * 11) % dogs.length];
  codeA = A.encode(net, X[catId]).slice(); codeB = A.encode(net, X[dogId]).slice();
  for (const [cv, k] of [[fromCv, catId], [toCv, dogId]]) { const g = cv.ctx; g.fillStyle = '#0a0c1c'; g.fillRect(0, 0, 84, 84); draw14(g, X[k], 2, 2, 80); }
}
function renderMorph() {
  if (!D || !codeA) return;
  const z = codeA.map((a, i) => a + (codeB[i] - a) * mix);
  const y = A.decode(net, z);
  let g = morphCv.ctx; g.fillStyle = '#0a0c1c'; g.fillRect(0, 0, MC, MC); draw14(g, y, 2, 2, MC - 4, hexRgb(accent));
  const fade = X[catId].map((a, i) => a + (X[dogId][i] - a) * mix);
  g = fadeCv.ctx; g.fillStyle = '#0a0c1c'; g.fillRect(0, 0, MC, MC); draw14(g, fade, 2, 2, MC - 4);
  // Code bars: grey ticks = cat, white ticks = dog, coloured bar = the blend.
  g = codeCv.ctx; const W = 360, H = 70, n = z.length, bw = W / n;
  g.clearRect(0, 0, W, H); g.fillStyle = '#171A36'; g.fillRect(0, 0, W, H);
  let m = 1e-6; for (let i = 0; i < n; i++) m = Math.max(m, Math.abs(codeA[i]), Math.abs(codeB[i]));
  const mid = H / 2, sc = (H / 2 - 5) / m;
  g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(0, mid, W, 1);
  for (let i = 0; i < n; i++) {
    const x = i * bw + bw * 0.18, w = Math.max(2, bw * 0.64);
    g.fillStyle = accent; const h = z[i] * sc; g.fillRect(x, h > 0 ? mid - h : mid, w, Math.max(1, Math.abs(h)));
    g.fillStyle = '#8D90B8'; g.fillRect(x - 1, mid - codeA[i] * sc - 1, w + 2, 2);
    g.fillStyle = '#F6F1E7'; g.fillRect(x - 1, mid - codeB[i] * sc - 1, w + 2, 2);
  }
}
function morphReady() {
  const ok = err != null && err < M3_ERR;
  morphLock.hidden = ok;
  return ok;
}
function trackMix() {
  if (!morphReady()) { zoneEl.textContent = 'The code is still noise. Train the autoencoder first.'; return; }
  if (mix <= 0.1) visited.lo = true; if (mix >= 0.9) visited.hi = true; if (mix >= 0.35 && mix <= 0.65) visited.mid = true;
  const marks = [['cat end', visited.lo], ['middle', visited.mid], ['dog end', visited.hi]].map(([t, v]) => `${v ? '✓' : '○'} ${t}`).join('   ');
  zoneEl.textContent = mix > 0.35 && mix < 0.65 ? `Half cat, half dog: one new doodle, not two ghosts.   ${marks}` : marks;
  if (!done(2) && visited.lo && visited.mid && visited.hi) { toast('A smooth walk from cat to dog: the code captured what a doodle looks like.', 3400); T.complete(2); }
}

/* ---------- Loop ---------- */
let stripT = 0, redrawCodesT = 0;
const loop = new Loop(dt => {
  if (!D) return;
  const t0 = performance.now();
  if (glide < 1) {
    glide = Math.min(1, glide + dt / (round ? 0.3 : 1.1));
    const e = 1 - Math.pow(1 - glide, 3);
    mapPts = fromPts.map((p, j) => [p[0] + (toPts[j][0] - p[0]) * e, p[1] + (toPts[j][1] - p[1]) * e]);
    drawMap();
  } else if (sorting) { sortT += dt; if (sortT > 0.12 + 0.3 * Math.min(1, (moved ?? 100) / 100)) { sortT = 0; kmRound(); } }
  if (training) {
    do aeBatch(); while (performance.now() - t0 < 8);
    evDirty = true;
    stripT += dt; redrawCodesT += dt;
    if (stripT > 0.25) { stripT = 0; paintAE(true); }
    if (redrawCodesT > 0.5) { redrawCodesT = 0; buildCodes(); renderMorph(); }
  }
  evalChunk(t0 + 11);
});

/* ---------- Go ---------- */
paintPipe(); drawStrip(); paintGroups();
stripOverlay.replaceChildren(el('span', { class: 'spinner', 'aria-hidden': 'true' }));
loop.start();
document.addEventListener('visibilitychange', () => { if (document.hidden) loop.stop(); else loop.start(); });
loadDoodles().then(d => {
  D = d; X = D.images.map(pool);
  buildMap(); setupAE();
  [sortBtn, shuffleBtn, trainBtn, stepBtn, resetBtn].forEach(b => { b.disabled = false; });
  revealT.input.disabled = false;
  mapOverlay.replaceChildren(); stripOverlay.replaceChildren();
  newGroups(false); resetAE(false);
  glide = 1; mapPts = toPts; drawMap(); // a still first frame: nothing sorts until ▶ Sort is pressed
  sortBtn.classList.add('beckon'); trainBtn.classList.add('beckon');
  if (!settled) mapOverlay.replaceChildren('Press ▶ Sort to start');
  if (!done(0)) mapNote.textContent = 'Press ▶ Sort and watch the doodles sort themselves into six groups.';
}).catch(e => { mapOverlay.replaceChildren('Could not load the doodles. Please reload.'); console.warn(e); });

// Each later mission waits for the learner (owner rule). Mission 2: nothing runs until ▶ Train.
// Mission 3: autoencoder training pauses so the code holds still, and the morph slider pulses.
T.onStage(st => {
  if (st === 1) beckon(trainBtn);
  if (st === 2) {
    const was = training; stopTrain(); visited = { lo: false, mid: false, hi: false }; beckon(mixSlider);
    zoneEl.textContent = (was || seen ? 'Training is paused, so the code holds still. ' : '') + 'Drag the slider from cat to dog.';
  }
});
// When a mission completes, sorting and training pause at once so the result stays on screen
// (owner request). Nothing resets; ▶ Sort / ▶ Train carry on from here.
T.onComplete(i => {
  if (sorting) stopSort();
  if (!training) return;
  stopTrain(); paintAE(true);
  stripOverlay.replaceChildren(i === 2 ? 'Paused so you can see the result. ▶ Train keeps going' : 'Paused so you can see the result');
});
window.__nolabels = {
  get ready() { return !!D; }, get settled() { return settled; }, get round() { return round; }, get err() { return err; }, get seen() { return seen; }, get training() { return training; }, get sorting() { return sorting; }, get mix() { return mix; },
  get purity() { return assign ? A.purity(assign, mapLabels).score : null; },
};
