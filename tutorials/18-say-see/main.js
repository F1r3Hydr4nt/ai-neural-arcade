// Level 18: Say it, see it. Two small encoders, one that listens (Level 17's word pictures) and one that
// looks (Level 4's doodles), learn to put matching words and drawings on ONE map. Then the map is used
// both ways (word → drawings, drawing → word) and to steer Level 16's doodle generator.
import { tutorialPage, el, button, stat, makeCanvas, LineChart, Loop, toast, beckon, unbeckon } from '../../assets/js/arcade.js';
import { loadDoodles, drawDoodle, CATEGORIES, EMOJI } from '../../assets/js/doodles.js';
import { rng } from '../../assets/js/nn.js';
import { pool } from '../04-doodles/recog.js';
import * as F from '../17-audio/features.js';
import { loadDecoder, decode } from '../16-vision/gen.js';
import * as E from './embed.js';
import { makeMic } from './mic.js';

const WORDS = CATEGORIES;                     // bed, bird, cat, dog, house, tree
const GOAL = 0.65;                            // matching score for mission 1
const SEED = 2;
const COL = ['#6FB7FF', '#FFB84D', '#FF6F91', '#5EE6C9', '#B18CFF', '#9BE36B'];
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

const T = tutorialPage(18, {
  intro: 'One model that both hears and sees. A listening network and a looking network learn to put the word “cat” and drawings of cats in the same spot on one map. Then you can talk to pictures.',
  setup: {
    why: 'Level 17’s network only heard and level 4’s only looked. They could not talk to each other. Here two networks learn <b>one shared map</b>, so a sound and a picture of the same thing end up as neighbours. This is how apps find photos from a typed or spoken phrase.',
    steps: [
      ['Two networks, one map.', 'A listening network turns a spoken word into a point. A looking network turns a drawing into a point on the same map.'],
      ['Pull pairs together.', 'Training shows six word–drawing pairs at a time. It pulls each word toward its own drawing and pushes it away from the other five. Nobody tells it where “cat” should go.'],
      ['Use it both ways.', 'Once trained, a word finds the drawings nearest to it, and a drawing finds the nearest spoken word.'],
      ['Steer a generator.', 'Finally, where your word lands tells level 16’s doodle generator what to draw.'],
    ],
    note: 'In short: once two senses share one map, closeness on the map means “same meaning”, whatever the sense.',
  },
  missions: [
    { concept: 'Shared embeddings', title: 'One map, two senses',
      html: '<p>Each network turns its input into a point on the same map: ◆ for spoken words, ● for drawings.</p><p>Training pulls every spoken word toward drawings of the same thing and pushes it away from the rest.</p>',
      try: `Press ▶ Train and let it run until Match passes ${GOAL * 100}%.` },
    { concept: 'Multimodal comprehension', title: 'Say it, find it',
      html: '<p>Your word lands on the map, and the drawings closest to it are its picks.</p><p>It works backwards too: a drawing lands on the map and finds the nearest spoken word.</p>',
      try: 'Tap a word under Say it, find it (or press 🎙 Use my mic) until pick 1 is right, then tap a drawing.' },
    { concept: 'Multimodal generation', title: 'Say it, see it',
      html: '<p>Where your word lands tells Level 16’s generator what to draw. Near the cats it draws a cat; between cats and dogs, a bit of both.</p>',
      try: 'Tap a word under Say it, see it (or press 🎙 Use my mic and say one) and watch it get drawn.' },
  ],
});

let accent;
const getAccent = () => accent || (accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#FF6F91');
const done = i => T.missions[i].classList.contains('done');
const pct = v => Math.round(v * 100) + '%';
const label = c => `${EMOJI[WORDS[c]]} ${WORDS[c]}`;
const spinner = txt => el('div', { class: 'overlay loading' }, el('span', { class: 'spinner', 'aria-hidden': 'true' }), txt);

/* =====================================================================
   Data: doodles (Level 4), word pictures + voices (Level 17), generator (Level 16)
   ===================================================================== */
let D = null, SP = null, CLIPS = null, dec = null;
const fetchBin = f => fetch(new URL(f, import.meta.url)).then(r => { if (!r.ok) throw new Error(f + ' ' + r.status); return r.arrayBuffer(); });
const specsReady = fetchBin('../17-audio/specs.bin').then(buf => {
  const b = new Uint8Array(buf), n = b.length / 512, X = [], Y = [];
  for (let k = 0; k < n; k++) {
    const x = new Float32Array(1024);
    for (let p = 0; p < 512; p++) { const v = b[k * 512 + p]; x[2 * p] = (v >> 4) / 15; x[2 * p + 1] = (v & 15) / 15; }
    X.push(x); Y.push(k < 1200 ? Math.floor(k / 200) : Math.floor((k - 1200) / 50));
  }
  SP = { byClass: WORDS.map((_, c) => X.slice(0, 1200).filter((__, i) => Y[i] === c)), teX: X.slice(1200), teY: Y.slice(1200) };
});
const doodlesReady = loadDoodles().then(d => {
  const byClass = WORDS.map(() => []), teX = [], teY = [], extra = WORDS.map(() => []);
  for (const k of d.train) byClass[d.labels[k]].push(pool(d.images[k]));
  for (const k of d.test) { const c = d.labels[k], j = k % 1200 - 1000; if (j < 50) { teX.push(pool(d.images[k])); teY.push(c); } else extra[c].push(k); }
  D = { images: d.images, byClass, teX, teY, extra };
});
const clipsReady = fetchBin('../17-audio/clips.bin').then(buf => {
  const b = new Uint8Array(buf); CLIPS = [];
  for (let n = 0; n < b.length / F.SR; n++) { const pcm = F.muDecode(b.subarray(n * F.SR, (n + 1) * F.SR)); CLIPS.push({ c: Math.floor(n / 3), v: n % 3, pcm, x: F.wordPicture(pcm) }); }
});
const decReady = fetch(new URL('../16-vision/gen.json', import.meta.url)).then(r => r.json()).then(j => { dec = loadDecoder(j); });

/* =====================================================================
   Sound: built-in voices and the microphone
   ===================================================================== */
let ac = null;
function getAC() { if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); return ac; }
const voiceOf = [0, 0, 0, 0, 0, 0];
function playPcm(pcm) {
  try {
    const a = getAC(), ab = a.createBuffer(1, pcm.length, F.SR); ab.copyToChannel(pcm, 0);
    const s = a.createBufferSource(), g = a.createGain(); g.gain.value = 0.8; s.buffer = ab; s.connect(g); g.connect(a.destination); s.start();
  } catch {}
  mic.mute(pcm.length / F.SR * 1000 + 400);
}
// Play a built-in voice saying word c, and send what was "heard" to a panel.
function playWord(c, target) {
  if (!CLIPS) { toast('Voices still loading…'); return; }
  const v = voiceOf[c]; voiceOf[c] = (v + 1) % 3;
  const clip = CLIPS[c * 3 + v]; playPcm(clip.pcm);
  setTimeout(() => heard(clip.x, { word: c, voice: v, target }), reduced ? 0 : 450);
}
let micFailed = false, micBusy = false, micWords = 0;
const micBtns = [], meters = [];
const mic = makeMic(getAC, {
  onWord: pcm => { micWords++; const x = F.wordPicture(pcm); if (T.stage() >= 1) heard(x, { word: null, target: 'find' }); if (T.stage() >= 2) heard(x, { word: null, target: 'draw' }); },
  onLevel: v => { for (const m of meters) m.style.width = `${Math.min(100, Math.sqrt(v) * 260)}%`; },
});
async function micToggle() {
  if (mic.on) { mic.stop(); paintMic(); return; }
  micBusy = true; paintMic();
  try { await mic.start(); toast('Mic on. Say bed, bird, cat, dog, house or tree!'); }
  catch { micFailed = true; toast('No microphone here. The built-in voices work just the same.', 3200); }
  micBusy = false; paintMic();
}
function paintMic() {
  for (const b of micBtns) { b.disabled = micBusy; b.textContent = micBusy ? 'Asking…' : mic.on ? '■ Stop mic' : '🎙 Use my mic'; b.classList.toggle('active', mic.on); }
  for (const n of micNotes) n.textContent = mic.on ? 'Listening… say one of the six words.' : micFailed ? 'No mic: tap a built-in voice instead.' : 'Or tap a built-in voice:';
}
const micNotes = [], wordRows = {};
function voiceBar(target) {
  const b = button('🎙 Use my mic', micToggle, 'ghost'); micBtns.push(b);
  const fill = el('span'); meters.push(fill);
  const note = el('p', { class: 'note small vb-note' }, 'Or tap a built-in voice:'); micNotes.push(note);
  const words = WORDS.map((w, c) => el('button', { type: 'button', class: 'wbtn', 'aria-label': `Play a recording of someone saying ${w}`, onclick: () => playWord(c, target) }, el('span', { 'aria-hidden': 'true' }, EMOJI[w]), w));
  const row = wordRows[target] = el('div', { class: 'words', role: 'group', 'aria-label': 'Built-in voices' }, words);
  return el('div', { class: 'voicebar' },
    el('div', { class: 'mic-row' }, b, el('div', { class: 'meter', role: 'meter', 'aria-label': 'Microphone loudness' }, fill)),
    note, row);
}

/* =====================================================================
   Model + training
   ===================================================================== */
let model = null, next = null, training = false, lossAvg = null, score = null, best = 0, lastChartAt = -1e9, allNear = false;
const scorePts = [[], []];
function resetModel() {
  model = E.makeModel(SEED); next = E.sampler(SP.byClass, D.byClass, SEED);
  lossAvg = null; score = null; best = 0; lastChartAt = -1e9; allNear = false; scorePts[0] = []; scorePts[1] = [];
  ev = { i: 0, sp: [], dp: [] }; pullLines = []; evalAt = -1; tgtA = null;
  for (const a of [posA, posD]) for (const p of a) { p[0] = 0; p[1] = 0; }
  firstFit = true;
  sSteps.set('0'); sScore.set('–'); sLoss.set('–'); chart.set(0, []); chart.set(1, []); paintTrain();
}
function trainOne() {
  const b = next(); const l = E.trainStep(model, b.a, b.d);
  lossAvg = lossAvg == null ? l : lossAvg * 0.97 + l * 0.03;
  pullLines = model.last.ea.map((a, i) => ({ a, d: model.last.ed[i], c: b.cls[i] }));
}
const startTrain = () => { if (!model) return; trainBtn.classList.remove('beckon'); pausedNote = ''; training = true; paintTrain(); };
const stopTrain = () => { training = false; paintTrain(); };
function paintTrain() { trainBtn.textContent = training ? '❚❚ Pause' : model && model.steps ? '▶ Keep training' : '▶ Train'; trainBtn.classList.toggle('active', training); }

// Map positions of the 300 + 300 held-back items, recomputed in small slices every frame.
const posA = Array.from({ length: 300 }, () => [0, 0]), posD = Array.from({ length: 300 }, () => [0, 0]);
let tgtA = null, tgtD = null, cA = null, cD = null, ev = { i: 0, sp: [], dp: [] }, pullLines = [];
let evalAt = -1;
function evalChunk(deadline) {
  if (!model || (ev.i === 0 && evalAt === model.steps && tgtA)) return;
  if (ev.i === 0) evalAt = model.steps;
  while (performance.now() < deadline) {
    if (ev.i < 300) { ev.sp.push(E.embedAudio(model, SP.teX[ev.i])); ev.i++; }
    else if (ev.i < 600) { ev.dp.push(E.embedDoodle(model, D.teX[ev.i - 300])); ev.i++; }
    else { finishEval(); ev = { i: 0, sp: [], dp: [] }; return; }
  }
}
function finishEval() {
  tgtA = ev.sp; tgtD = ev.dp;
  if (!model.steps) for (let i = 0; i < 300; i++) { posA[i] = tgtA[i].slice(); posD[i] = tgtD[i].slice(); } // untrained: show the first frame as is
  cA = E.centres(tgtA, SP.teY); cD = E.centres(tgtD, D.teY);
  score = E.matchScore(tgtA, SP.teY, tgtD, D.teY);
  sScore.set(pct(score.both)); sSteps.set(model.steps.toLocaleString('en')); sLoss.set(lossAvg == null ? '–' : lossAvg.toFixed(2));
  if (model.steps - lastChartAt >= 40 || !scorePts[0].length) {
    lastChartAt = model.steps; scorePts[0].push(score.s2d * 100); scorePts[1].push(score.d2s * 100);
    chart.set(0, scorePts[0]); chart.set(1, scorePts[1]);
  }
  const near = cA.filter((p, c) => E.nearestIdx(p, cD) === c).length;
  mapNote.textContent = `Match ${pct(score.both)}. ${near} of 6 spoken words sit closest to their own drawings.` + (model.steps ? pausedNote : ' Press ▶ Train to start.');
  if (model.steps > 0) {
    for (const m of [0.5, 0.7]) if (best < m && score.both >= m) toast(`New best match: ${pct(score.both)}!`);
    if (near === 6 && !allNear) { allNear = true; toast('Every spoken word now sits beside its own drawings!', 3000); }
    best = Math.max(best, score.both);
    if (!done(0) && score.both >= GOAL) T.complete(0);
  }
  refreshMarks();
  // A word said earlier gets re-picked by the improved map (no mission credit: say it again).
  if (lastFind && !marks.tap && gridItems.length) findHeard(lastFind.x, lastFind.info, true);
}
let pausedNote = '';

/* =====================================================================
   Panel 1: the shared map
   ===================================================================== */
const MW = 480, MH = 330;
const mapCv = makeCanvas(MW, MH, { role: 'img', 'aria-label': 'Shared map: spoken words (diamonds) and drawings (dots) of six things, coloured by word. Matching words and drawings move together as training runs.' });
const mapStage = el('div', { class: 'stage map-stage' }, mapCv);
const mapLoading = spinner('Loading 6,000 doodles and 1,500 spoken words…'); mapStage.append(mapLoading);
const sSteps = stat('Steps', '0'), sScore = stat('Match', '–'), sLoss = stat('Loss', '–');
sScore.title = 'Held-back words that sit nearest their own drawings (and drawings nearest their own words). Chance: 17%.';
sLoss.title = 'How hard it is to pair each spoken word with its own drawing in a batch of six. Lower is better.';
const trainBtn = button('▶ Train', () => (training ? stopTrain() : startTrain()));
const stepBtn = button('Step', () => { if (!model) return; stopTrain(); for (let i = 0; i < 20; i++) trainOne(); }, 'ghost');
stepBtn.title = 'Train on 20 batches of six pairs';
const resetBtn = button('Reset', () => { if (!SP || !D) return; stopTrain(); resetModel(); trainBtn.classList.add('beckon'); mapNote.textContent = 'Fresh networks: the map is scrambled again. Press ▶ Train to start.'; toast('Fresh networks: the map is scrambled again. Press ▶ Train'); }, 'ghost');
const mapNote = el('p', { class: 'note small', 'aria-live': 'polite' }, 'Two networks, one map. Random at first. Press ▶ Train to start.');
const legend = el('div', { class: 'legend' },
  el('span', {}, el('b', { class: 'dot', 'aria-hidden': 'true' }), 'drawing'),
  el('span', {}, el('b', { class: 'dia', 'aria-hidden': 'true' }), 'spoken word'),
  el('span', {}, el('b', { class: 'gap', 'aria-hidden': 'true' }), 'gap between a word and its drawings'),
  el('span', {}, el('b', { class: 'star', 'aria-hidden': 'true' }, '★'), 'what you said'));
const chartBox = el('div');
T.main.append(el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'One map for words and drawings'), el('span', { class: 'pill' }, '2 networks · 1 map')),
  el('div', { class: 'col' },
    el('div', { class: 'p1-grid' },
      el('div', { class: 'stat-row three' }, sSteps, sScore, sLoss),
      el('div', { class: 'controls' }, trainBtn, stepBtn, resetBtn)),
    el('p', { class: 'note small' }, 'Match: how often a new word and its own drawings find each other first (chance is 17%, higher is better). Loss: the training error, lower is better.'),
    mapStage, legend, mapNote,
    el('div', { class: 'chart-head' }, el('h3', {}, 'Matching up'), el('span', { class: 'muted small' }, `% found correctly, higher is better · goal ${GOAL * 100}%`)),
    chartBox,
    el('p', { class: 'note small' }, 'Tested on 300 voices and 300 drawings the networks never trained on. A new point is added every 40 steps.'))));
const chart = new LineChart(chartBox, { xLabel: 'training →', series: [{ name: 'word → drawing %', color: getAccent() }, { name: 'drawing → word %', color: '#6FB7FF' }], yMin: 0, yMax: 100, height: 120, maxPoints: 300 });

// View: eased to fit the points.
let view = { cx: 0, cy: 0, s: 60 }, firstFit = true;
function fitView(dt) {
  if (!tgtA) return;
  const xs = [], ys = [];
  for (const p of tgtA.concat(tgtD)) { xs.push(p[0]); ys.push(p[1]); }
  xs.sort((a, b) => a - b); ys.sort((a, b) => a - b);
  const q = (a, f) => a[Math.floor(f * (a.length - 1))];
  const x0 = q(xs, 0.02), x1 = q(xs, 0.98), y0 = q(ys, 0.02), y1 = q(ys, 0.98);
  const want = { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, s: Math.min((MW - 70) / Math.max(x1 - x0, 0.2), (MH - 60) / Math.max(y1 - y0, 0.2)) };
  const k = firstFit ? 1 : 1 - Math.exp(-dt * 2.5); firstFit = false;
  view.cx += (want.cx - view.cx) * k; view.cy += (want.cy - view.cy) * k; view.s += (want.s - view.s) * k;
}
const toX = p => MW / 2 + (p[0] - view.cx) * view.s, toY = p => MH / 2 - (p[1] - view.cy) * view.s;
function easePoints(dt) {
  if (!tgtA) return;
  const k = reduced ? 1 : 1 - Math.exp(-dt * 6);
  for (let i = 0; i < 300; i++) { posA[i][0] += (tgtA[i][0] - posA[i][0]) * k; posA[i][1] += (tgtA[i][1] - posA[i][1]) * k; posD[i][0] += (tgtD[i][0] - posD[i][0]) * k; posD[i][1] += (tgtD[i][1] - posD[i][1]) * k; }
}
function drawMap(t) {
  const g = mapCv.ctx; g.clearRect(0, 0, MW, MH);
  g.strokeStyle = 'rgba(255,255,255,.05)'; g.lineWidth = 1;
  for (let x = 0; x <= MW; x += 40) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, MH); g.stroke(); }
  for (let y = 0; y <= MH; y += 30) { g.beginPath(); g.moveTo(0, y); g.lineTo(MW, y); g.stroke(); }
  if (!tgtA) return;
  const mA = E.centres(posA, SP.teY), mD = E.centres(posD, D.teY);
  // Gaps: each word's spoken centre to its drawings' centre.
  g.setLineDash([5, 5]); g.lineWidth = 2;
  for (let c = 0; c < 6; c++) { g.strokeStyle = COL[c]; g.globalAlpha = 0.8; g.beginPath(); g.moveTo(toX(mA[c]), toY(mA[c])); g.lineTo(toX(mD[c]), toY(mD[c])); g.stroke(); }
  g.setLineDash([]); g.globalAlpha = 1;
  // The latest training batch: six pairs being pulled together.
  if (training && pullLines.length) {
    g.lineWidth = 1.5;
    for (const p of pullLines) { g.strokeStyle = COL[p.c]; g.globalAlpha = 0.5; g.beginPath(); g.moveTo(toX(p.a), toY(p.a)); g.lineTo(toX(p.d), toY(p.d)); g.stroke(); }
    g.globalAlpha = 1;
  }
  g.globalAlpha = 0.8;
  for (let i = 0; i < 300; i++) { const p = posD[i]; g.fillStyle = COL[D.teY[i]]; g.beginPath(); g.arc(toX(p), toY(p), 2.6, 0, 7); g.fill(); }
  g.lineWidth = 1.4; g.globalAlpha = 0.9;
  for (let i = 0; i < 300; i++) { const p = posA[i], x = toX(p), y = toY(p); g.strokeStyle = COL[SP.teY[i]]; g.beginPath(); g.moveTo(x, y - 3.6); g.lineTo(x + 3.6, y); g.lineTo(x, y + 3.6); g.lineTo(x - 3.6, y); g.closePath(); g.stroke(); }
  g.globalAlpha = 1;
  // Word labels at each drawing centre (clamped inside the canvas).
  // Keep labels readable when the canvas is shrunk to a phone's width.
  const fs = Math.round(Math.max(12, Math.min(16, 12 * MW / (mapCv.clientWidth || MW)))), lh = fs + 8;
  g.font = `700 ${fs}px "Nunito Sans", Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  // Labels avoid each other and the markers: try the spot, then a row below/above, two rows, …
  const placed = [marks.find, marks.draw, marks.tap].filter(m => m && m.pos).map(m => ({ x: toX(m.pos), y: toY(m.pos), w: 28 }));
  for (let c = 0; c < 6; c++) {
    const txt = `${EMOJI[WORDS[c]]} ${WORDS[c]}`, w = g.measureText(txt).width + 14;
    const x = Math.max(w / 2 + 2, Math.min(MW - w / 2 - 2, toX(mD[c]))), y0 = toY(mD[c]);
    let y = Math.max(lh / 2 + 2, Math.min(MH - lh / 2 - 2, y0));
    for (const off of [0, 1, -1, 2, -2, 3, -3]) {
      const yy = Math.max(lh / 2 + 2, Math.min(MH - lh / 2 - 2, y0 + off * (lh + 3)));
      if (!placed.some(q => Math.abs(q.x - x) < (q.w + w) / 2 + 2 && Math.abs(q.y - yy) < lh + 2)) { y = yy; break; }
    }
    placed.push({ x, y, w });
    g.fillStyle = 'rgba(10,12,28,.82)'; g.beginPath(); g.roundRect ? g.roundRect(x - w / 2, y - lh / 2, w, lh, lh / 2) : g.rect(x - w / 2, y - lh / 2, w, lh); g.fill();
    g.strokeStyle = COL[c]; g.lineWidth = 1.5; g.stroke(); g.fillStyle = '#F6F1E7'; g.fillText(txt, x, y + 1);
  }
  // Marks: what the learner said (star) and the drawing they tapped (square).
  for (const m of [marks.find, marks.draw, marks.tap]) {
    if (!m || !m.pos) continue;
    const x = Math.max(10, Math.min(MW - 10, toX(m.pos))), y = Math.max(10, Math.min(MH - 10, toY(m.pos)));
    const pulse = reduced ? 0 : Math.sin(t / 220) * 2;
    g.fillStyle = 'rgba(10,12,28,.6)'; g.beginPath(); g.arc(x, y, 13 + pulse, 0, 7); g.fill();
    g.strokeStyle = '#F6F1E7'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 11 + pulse, 0, 7); g.stroke();
    g.fillStyle = '#FFF6E0'; g.font = '700 15px Arial, sans-serif'; g.fillText(m.kind === 'tap' ? '▣' : '★', x, y + 1);
  }
  g.textAlign = 'start'; g.textBaseline = 'alphabetic';
}

/* ---------- Marks on the map follow the model as it trains ---------- */
const marks = { find: null, draw: null, tap: null };
function refreshMarks() {
  for (const m of Object.values(marks)) if (m) m.pos = m.kind === 'tap' ? E.embedDoodle(model, m.x) : E.embedAudio(model, m.x);
}

/* =====================================================================
   Panel 2: say it, find it (and the reverse)
   ===================================================================== */
const grid = el('div', { class: 'dgrid', role: 'group', 'aria-label': 'Twelve drawings to pick from' });
let gridItems = [];
const findVerdict = el('p', { class: 'verdict', 'aria-live': 'polite' }, 'Tap a word above (or use your mic) to start: the map picks the drawings closest to it.');
const checks = { fwd: el('li', {}, 'A word finds a right drawing'), rev: el('li', {}, 'A drawing finds its spoken word') };
const newGridBtn = button('New drawings', () => newGrid(), 'ghost small');
T.main.append(T.gate(1, el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'Say it, find it'), el('span', { class: 'pill' }, 'word ⇄ drawing')),
  el('div', { class: 'col' },
    voiceBar('find'),
    grid,
    el('div', { class: 'find-foot' }, findVerdict, newGridBtn),
    el('ul', { class: 'checks' }, checks.fwd, checks.rev),
    el('p', { class: 'note small' }, 'Tap any drawing to go the other way: it finds the closest of 18 built-in voices and plays it.')))));
const gR = rng(5);
function newGrid() {
  if (!D) return;
  const ks = gR.shuffle(WORDS.flatMap((_, c) => gR.shuffle(D.extra[c].slice()).slice(0, 2)));
  gridItems = ks.map(k => {
    const cv = makeCanvas(56, 56); drawDoodle(cv.ctx, D.images[k], 0, 0, 2);
    const badge = el('span', { class: 'badge', 'aria-hidden': 'true' });
    const c = Math.floor(k / 1200);
    const btn = el('button', { type: 'button', class: 'dcell', 'aria-label': `Drawing of a ${WORDS[c]}: find its spoken word`, onclick: () => reverse(item) }, cv, badge);
    const item = { k, c, x: pool(D.images[k]), btn, badge };
    return item;
  });
  grid.replaceChildren(...gridItems.map(i => i.btn));
  if (marks.find && lastFind) findHeard(lastFind.x, lastFind.info, true);
}
function rankGrid() {
  const p = marks.find.pos, order = gridItems.map((it, i) => ({ i, d: E.dist2(p, E.embedDoodle(model, it.x)) })).sort((a, b) => a.d - b.d);
  gridItems.forEach(it => { it.btn.classList.remove('pick', 'ok', 'bad', 'tapped'); it.badge.textContent = ''; });
  return order.slice(0, 3).map((o, r) => { const it = gridItems[o.i]; it.btn.classList.add('pick'); it.badge.textContent = r + 1; return it; });
}
let fwdDone = false, revDone = false;
function paintChecks() { checks.fwd.classList.toggle('ok', fwdDone); checks.rev.classList.toggle('ok', revDone); }
const untrainedHint = () => (!score || score.both < 0.5 ? ' (Train the map first for better picks.)' : '');
let lastFind = null;
function findHeard(x, info, quiet = false) {
  if (!quiet) marks.tap = null;
  marks.find = { kind: 'word', x, pos: E.embedAudio(model, x) }; lastFind = { x, info };
  const picks = rankGrid();
  const em = picks.map(p => EMOJI[WORDS[p.c]]).join(' ');
  if (info.word != null) {
    const right = picks.filter(p => p.c === info.word).length;
    picks.forEach(p => p.btn.classList.add(p.c === info.word ? 'ok' : 'bad'));
    findVerdict.className = 'verdict ' + (picks[0].c === info.word ? 'ok' : 'bad');
    findVerdict.textContent = `Heard “${WORDS[info.word]}” → picks ${em}: ${right} of 3 right.` + (picks[0].c === info.word ? '' : untrainedHint());
    if (picks[0].c === info.word && !fwdDone && !quiet) { fwdDone = true; toast('Your word found its drawing!'); }
  } else {
    const guess = E.nearestIdx(marks.find.pos, cD);
    findVerdict.className = 'verdict';
    findVerdict.textContent = `Heard you → picks ${em}. The map thinks you said “${WORDS[guess]}”.` + untrainedHint();
    if (!fwdDone && !quiet && score && score.both >= 0.5) { fwdDone = true; toast('Your own voice found drawings!'); }
  }
  paintChecks(); checkFind();
}
function reverse(it) {
  if (!model || !CLIPS) { toast('Still loading…'); return; }
  const p = E.embedDoodle(model, it.x);
  let bi = 0, bd = Infinity; CLIPS.forEach((cl, i) => { const d = E.dist2(p, E.embedAudio(model, cl.x)); if (d < bd) { bd = d; bi = i; } });
  const cl = CLIPS[bi]; playPcm(cl.pcm);
  marks.tap = { kind: 'tap', x: it.x, pos: p }; lastFind = null; marks.find = null;
  gridItems.forEach(g => { g.btn.classList.remove('pick', 'ok', 'bad', 'tapped'); g.badge.textContent = ''; });
  it.btn.classList.add('tapped', cl.c === it.c ? 'ok' : 'bad');
  findVerdict.className = 'verdict ' + (cl.c === it.c ? 'ok' : 'bad');
  findVerdict.textContent = `This ${EMOJI[WORDS[it.c]]} → closest voice says “${WORDS[cl.c]}” (voice ${cl.v + 1}).` + (cl.c === it.c ? ' ✓' : untrainedHint());
  if (cl.c === it.c && !revDone) { revDone = true; toast('A drawing found its spoken word!'); }
  paintChecks(); checkFind();
}
function checkFind() { if (fwdDone && revDone && !done(1)) T.complete(1); }

/* =====================================================================
   Panel 3: say it, see it (the map steers Level 16's generator)
   ===================================================================== */
const GS = 3, GSZ = 28 * 3;
const genCvs = [0, 1, 2].map(i => makeCanvas(GSZ, GSZ, { role: 'img', 'aria-label': `Generated drawing ${i + 1}` }));
const genStage = el('div', { class: 'gens' }, genCvs);
const genLoading = spinner('Loading the generator…'); genStage.append(genLoading);
const bars = WORDS.map((w, c) => {
  const f = el('span', { class: 'pf' }); f.style.background = COL[c];
  const v = el('span', { class: 'pv' }, '–');
  const row = el('div', { class: 'prow' }, el('span', { class: 'pl' }, label(c)), el('span', { class: 'pt' }, f), v);
  return { row, f, v };
});
const genCap = el('p', { class: 'verdict', 'aria-live': 'polite' }, 'Say or play a word. Where it lands on the map decides what gets drawn.');
let lastDraw = null;
const againBtn = button('✏️ Draw it again', () => { if (lastDraw) generate(lastDraw, true); }, 'ghost'); againBtn.disabled = true;
T.main.append(T.gate(2, el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'Say it, see it'), el('span', { class: 'pill' }, 'voice → map → generator')),
  el('div', { class: 'col' },
    voiceBar('draw'),
    el('div', { class: 'p3-grid' },
      el('div', { class: 'col' }, el('p', { class: 'teach-head' }, 'Where it landed: closeness to each word’s drawings'), el('div', { class: 'pbars' }, bars.map(b => b.row))),
      el('div', { class: 'col' }, el('p', { class: 'teach-head' }, 'Level 16’s generator draws:'), genStage)),
    genCap,
    el('div', { class: 'controls' }, againBtn)))));
T.main.append(el('p', { class: 'credit' }, 'Drawings: Google’s Quick, Draw! dataset (CC BY 4.0 licence, Creative Commons Attribution: free to reuse with credit). Voices: Google’s Speech Commands dataset (Warden 2018, CC BY 4.0), turned into 32×32 word pictures by Level 17’s code. The generator is Level 16’s. Both encoders train in your browser; nothing you say leaves your device.'));

let sharp = 4;
function drawHeard(x, info) {
  marks.draw = { kind: 'word', x, pos: E.embedAudio(model, x) };
  // How sharply to blend: about 3 "units of surprise" between neighbouring word groups.
  const nn = cD.map((p, i) => Math.min(...cD.filter((_, j) => j !== i).map(q => E.dist2(p, q)))).sort((a, b) => a - b);
  sharp = 2 / Math.max(nn[2], 1e-3);
  lastDraw = { ...info, x }; againBtn.disabled = false;
  generate(lastDraw, false);
}
let reveal = null, genSeed = 1;
function generate(info, again) {
  if (!dec) { genCap.textContent = 'The generator is still loading…'; return; }
  const p = E.embedAudio(model, info.x);
  marks.draw = { kind: 'word', x: info.x, pos: p };
  const w = E.blend(p, cD, sharp), top = w.indexOf(Math.max(...w));
  bars.forEach((b, c) => { b.f.style.width = pct(w[c]); b.v.textContent = pct(w[c]); b.row.classList.toggle('top', c === top); });
  const r = rng(Math.imul(genSeed++, 2654435761) >>> 0); r(); r();
  const imgs = genCvs.map(() => decode(dec, Array.from({ length: dec.Z }, () => r.normal() * 0.65), w));
  reveal = { imgs, t: 0 };
  const mix = w.map((v, c) => [v, c]).sort((a, b) => b[0] - a[0]);
  const desc = mix[1][0] > 0.2 ? `mostly ${WORDS[mix[0][1]]}, a bit ${WORDS[mix[1][1]]}` : WORDS[top];
  const who = info.word != null ? `“${WORDS[info.word]}”` : 'Your word';
  const ok = info.word == null || top === info.word;
  genCap.className = 'verdict ' + (info.word == null ? '' : ok ? 'ok' : 'bad');
  genCap.textContent = `${who} landed near the ${WORDS[top]} drawings, so it draws: ${desc}.` + (ok ? '' : untrainedHint());
  if (!again && ok && !done(2) && (info.word != null || (score && score.both >= 0.5))) { T.complete(2); }
  else if (!again && ok && info.word != null && done(2)) toast(`${EMOJI[WORDS[top]]} Drawn from a voice!`);
}
function drawReveal(dt) {
  if (!reveal) return;
  reveal.t = Math.min(1, reveal.t + (reduced ? 1 : dt / 0.6));
  const rows = Math.ceil(reveal.t * 28);
  genCvs.forEach((cv, i) => {
    const img = reveal.imgs[i], part = new Float32Array(784);
    for (let p = 0; p < rows * 28; p++) part[p] = img[p];
    cv.ctx.clearRect(0, 0, GSZ, GSZ); drawDoodle(cv.ctx, part, 0, 0, GS, [246, 241, 231], '#0a0c1c');
  });
  if (reveal.t >= 1) reveal = null;
}

/* ---------- Routing what was heard ---------- */
function heard(x, info) {
  if (!model) { toast('The map is still loading…'); return; }
  if (info.target === 'find') findHeard(x, info);
  else drawHeard(x, info);
}

/* =====================================================================
   Main loop
   ===================================================================== */
const loop = new Loop(dt => {
  const t0 = performance.now();
  if (training && model) {
    const dl = t0 + 8; let n = 0;
    while (performance.now() < dl && n < 6) { trainOne(); n++; }
  }
  if (model) evalChunk(performance.now() + 3);
  fitView(dt); easePoints(dt); drawMap(t0); drawReveal(dt);
});
document.addEventListener('visibilitychange', () => { if (document.hidden) loop.stop(); else loop.start(); });
loop.start(); paintMic(); paintChecks();
trainBtn.classList.add('beckon'); // no auto-start: the learner presses Train to begin mission 1

// Missions 2 and 3 start with the learner's own word: nothing listens or draws until they tap one.
// The mic is switched off when mission 3 appears, so a stray sound can't draw (and pass it) by itself.
// When a mission completes, training (and the mic) pause so the finished map stays on screen (owner request).
T.onComplete(i => {
  if (training) {
    stopTrain();
    pausedNote = ' Paused so you can see the result. Press ▶ Keep training to go on.';
    if (score) mapNote.textContent = mapNote.textContent.replace(/ Paused so.*$/, '') + pausedNote;
  }
  if (mic.on) { mic.stop(); paintMic(); }
});
T.onStage(st => {
  if (st === 1) beckon(wordRows.find);
  if (st === 2) {
    if (mic.on) { mic.stop(); paintMic(); }
    unbeckon(wordRows.find); beckon(wordRows.draw);
    genCap.className = 'verdict'; genCap.textContent = 'Tap a word above (or press 🎙 Use my mic) to start. Where it lands on the map decides what gets drawn.';
  }
});

Promise.all([specsReady, doodlesReady]).then(() => { mapLoading.remove(); resetModel(); newGrid(); })
  .catch(() => { mapLoading.textContent = 'Could not load the data. Try reloading.'; });
decReady.then(() => genLoading.remove()).catch(() => { genLoading.textContent = 'Could not load the generator.'; });
clipsReady.catch(() => toast('Could not load the built-in voices.'));

// Harmless test hook for automated checks.
window.__saysee = {
  get ready() { return !!(model && CLIPS && dec); }, get score() { return score; }, get steps() { return model?.steps ?? 0; },
  get training() { return training; }, get micWords() { return micWords; }, get mic() { return mic.on; },
  get grid() { return gridItems.map(i => i.c); }, get fwd() { return fwdDone; }, get rev() { return revDone; },
  playWord, tapGrid: i => reverse(gridItems[i]), train: startTrain, stop: stopTrain,
  bestTap() { // index of a grid drawing whose nearest voice is right, if any
    return gridItems.findIndex(it => { const p = E.embedDoodle(model, it.x); let bi = 0, bd = Infinity; CLIPS.forEach((cl, i) => { const d = E.dist2(p, E.embedAudio(model, cl.x)); if (d < bd) { bd = d; bi = i; } }); return CLIPS[bi].c === it.c; });
  },
};
