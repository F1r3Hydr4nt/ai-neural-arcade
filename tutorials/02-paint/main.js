// Level 2: Teaching a network to paint. A tiny network maps (x, y) to ink / no ink, aiming at a smiley face.
import { tutorialPage, el, button, slider, stat, makeCanvas, pointerPos, LineChart, Loop, toast, beckon, unbeckon } from '../../assets/js/arcade.js';
import * as P from './paint.js';

const MINT = '#5EE6C9', PINK = '#FF6F91', INK = '#F6F1E7';
const LR_LOW = 0.003, LR_HIGH = 0.4; // zone edges for the learning-rate slider
const ZONE_SECS = 4;                 // seconds of training needed in each extreme zone for mission 4

const T = tutorialPage(2, {
  intro: 'A network gets a pixel’s position and answers “ink” or “no ink”. Ask it about every pixel and you get a picture. Can it learn to paint a smiley? This is your first taste of generation: a model making an output, here a picture.',
  missions: [
    { concept: 'Limits of one neuron', title: 'One neuron, one line',
      html: '<p>With no hidden neurons, the output neuron sees x and y directly. Whatever it learns, it can only ink one side of a <b>straight line</b>.</p>',
      try: 'Press ▶ Train and watch one neuron train for 300 steps. Does the face ever appear?' },
    { concept: 'Hidden layers', title: 'Edges make curves',
      html: '<p><b>Hidden neurons</b> each draw one soft straight edge. The output neuron mixes their edges, so together they can bend into curves, eyes and a smile.</p>',
      try: 'Drag the Hidden neurons slider to 16 or more, then press ▶ Train until 90% of pixels are right.' },
    { concept: 'Backpropagation', title: 'Follow the blame',
      html: '<p>After a wrong guess, <b>backpropagation</b> passes the error backwards. Each weight gets a share of blame, sized by how much it pushed the answer.</p>',
      try: 'Tap a pixel on the painting (or press Trace ▸), then press Next until the nudge.' },
    { concept: 'Learning rate', title: 'Too slow, too wild',
      html: '<p>The <b>learning rate</b> sets how big each nudge is. Too small and the picture crawls. Too big and it overshoots, flickering without settling.</p>',
      try: 'Press Reset, drag the Learning rate slider, then press ▶ Train. Train for a few seconds in the 🐢 zone and in the 🔥 zone.' },
  ],
});

let accent;
const getAccent = () => accent || (accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#FFB84D');
const hex = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));

/* ---------- State ---------- */
const data = P.dataset();
let hidden = 0, seed = 1, net = P.makeNet(0, seed);
let lr = 0.03, steps = 0, training = false, ev = P.evaluate(net, data), best = 0, dirty = true;
let oneNeuronSteps = 0;
const zone = { low: 0, high: 0 };
const lossHist = [];
let picked = null;          // {k, x, y} training pixel chosen for the backprop trace
let stage = -1, tr = null;  // backprop step-through state

/* ---------- Painting panel ---------- */
const PW = 300;
const paint = makeCanvas(PW, PW, { role: 'img', 'aria-label': 'The network’s painting. Bright means the network says ink. A dashed outline shows the smiley it is aiming for. Tap a pixel to trace backpropagation for it.' });
const RES = 60, off = document.createElement('canvas'); off.width = off.height = RES;
const offCtx = off.getContext('2d'), img = offCtx.createImageData(RES, RES);
const target = makeCanvas(84, 84, { role: 'img', 'aria-label': 'The target smiley face' });
const overlay = el('div', { class: 'overlay', 'aria-live': 'polite' });
const sSteps = stat('Steps', '0'), sAcc = stat('Pixels right', '–'), sLoss = stat('Loss (lower is better)', '–');
const stepBtn = button('Step', () => { stopTrain(); trainSteps(1); }, 'ghost');
const trainBtn = button('▶ Train', () => (training ? stopTrain() : startTrain()));
const resetBtn = button('Reset', () => { stopTrain(); resetNet(true); trainBtn.classList.add('beckon'); flash('Fresh random weights. Press ▶ Train', 1800); }, 'ghost');
const hidSlider = slider({ label: 'Hidden neurons', min: 0, max: 24, step: 1, value: 0, format: v => (v ? String(v) : '0 (one neuron)'), oninput: v => setHidden(v) });
const lrSlider = slider({ label: 'Learning rate', min: -3.5, max: 0.5, step: 0.05, value: Math.log10(lr), format: v => fmtLr(10 ** v), oninput: v => setLr(10 ** v) });
const zoneEl = el('div', { class: 'zone', 'aria-live': 'polite' });
const sWobble = stat('Loss wobble', '–');
const chartBox = el('div');
T.main.append(el('section', { class: 'panel' },
  el('div', { class: 'grid-2 paint-grid' },
    el('div', {},
      el('div', { class: 'stage paint-stage' }, paint, overlay),
      el('div', { class: 'target-row' }, target, el('p', { class: 'note' }, 'Target: ink inside the face, no ink in the eyes or the smile. On the painting, bright = the network says ink, dark = no ink. The dashed outline is the target shape.'))),
    el('div', { class: 'paint-controls' },
      el('div', { class: 'stat-row' }, sSteps, sAcc, sLoss),
      el('div', { class: 'controls' }, trainBtn, stepBtn, resetBtn),
      T.gate(1, hidSlider),
      T.gate(3, el('div', { class: 'lr-box' }, lrSlider, el('div', { class: 'lr-scale', 'aria-hidden': 'true' }, el('span', {}, '🐢 crawl'), el('span', {}, 'sweet spot'), el('span', {}, '🔥 wild')), el('div', { class: 'zone-row' }, zoneEl, sWobble), el('p', { class: 'note', style: { margin: '2px 0 0' } }, 'Wobble: how much the loss jumps from step to step. Calm is good; wild means the nudges overshoot.'))),
      chartBox))));
const chart = new LineChart(chartBox, { series: [{ name: 'loss (lower is better)', color: getAccent() }], yMin: 0, height: 120, maxPoints: 300, xLabel: 'training →' });

/* ---------- Hidden neurons panel ---------- */
const thumbsEl = el('div', { class: 'thumbs' });
const thumbNote = el('p', { class: 'note' });
// "How they connect": a live wiring diagram of inputs → hidden neurons → output, revealed on demand.
const connWrap = el('div', { class: 'conn-wrap', hidden: true });
const connNote = el('p', { class: 'note', style: { margin: '8px 0 0' } }, 'Every hidden neuron is wired to both inputs (x and y) and to the output. Line thickness is the weight’s size: mint lines add, pink lines subtract. The number by each neuron is its weight into the output.');
let conn = null, showConn = false;
const connBtn = button('🔗 Show how they connect', () => {
  showConn = !showConn; connWrap.hidden = !showConn;
  connBtn.textContent = showConn ? '✕ Hide the connections' : '🔗 Show how they connect';
  if (showConn) { buildConn(); drawConn(); T.show(connWrap, 'nearest'); }
}, 'ghost small');
T.main.append(T.gate(1, el('section', { class: 'panel' },
  el('h3', {}, 'The hidden neurons'),
  thumbNote,
  thumbsEl,
  el('div', { class: 'controls', style: { margin: '6px 0' } }, connBtn),
  connWrap,
  el('div', { class: 'legend', 'aria-hidden': 'true' },
    el('span', {}, el('i', { style: { color: MINT } }, '■'), ' + adds ink on its bright side'),
    el('span', {}, el('i', { style: { color: PINK } }, '■'), ' − erases ink on its bright side')))));
let thumbs = [];
const TH = 40;
function buildThumbs() {
  thumbsEl.replaceChildren(); thumbs = [];
  for (let j = 0; j < hidden; j++) {
    const c = makeCanvas(TH, TH, { 'aria-hidden': 'true' });
    const lab = el('span', { class: 'sign' }), bar = el('span', { class: 'blame' }, el('span'));
    const card = el('div', { class: 'thumb', role: 'img' }, c, lab, bar);
    thumbs.push({ c, lab, bar, card }); thumbsEl.append(card);
  }
  if (showConn) buildConn();
  thumbNote.textContent = hidden
    ? `${hidden} hidden neuron${hidden > 1 ? 's' : ''}. Each one can only draw a single soft straight edge. The output neuron adds and subtracts them into a face.`
    : 'No hidden neurons yet. The output neuron sees x and y directly, so it can only draw one straight edge. Move the Hidden neurons slider to add some.';
}

function buildConn() {
  const H = Math.max(1, hidden), CH = Math.max(200, 40 + H * 36);
  conn = makeCanvas(360, CH, { role: 'img', 'aria-label': `Wiring diagram: inputs x and y connect to each of the ${hidden} hidden neurons, and each hidden neuron connects to the output painting.` });
  connWrap.replaceChildren(conn, connNote);
}
function drawConn() {
  if (!showConn || !conn) return;
  const g = conn.ctx, CW = conn.logicalWidth, CH = conn.logicalHeight, H = hidden;
  g.clearRect(0, 0, CW, CH);
  const inX = 30, hidX = 180, outX = 312, inY = [CH * 0.36, CH * 0.64], outY = CH / 2, OS = 64;
  const step = H > 1 ? (CH - 48) / H : CH, sz = Math.max(12, Math.min(26, step - 8));
  const hy = j => H <= 1 ? CH / 2 : 16 + sz / 2 + (CH - 40 - sz) * j / (H - 1);
  const wire = (x0, y0, x1, y1, w) => {
    g.strokeStyle = w >= 0 ? MINT : PINK; g.globalAlpha = Math.min(0.9, 0.2 + Math.abs(w) / 4);
    g.lineWidth = Math.min(5, 0.5 + Math.abs(w) * 0.7); g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); g.globalAlpha = 1;
  };
  g.font = '600 12px "JetBrains Mono", monospace'; g.textBaseline = 'middle';
  if (!H) {
    const W = net.layers[0].W; inY.forEach((y, i) => wire(inX, y, outX - OS / 2, outY, W[i]));
  } else {
    const A = net.layers[0], B = net.layers[1];
    for (let j = 0; j < H; j++) { inY.forEach((y, i) => wire(inX, y, hidX - sz / 2, hy(j), A.W[2 * j + i])); wire(hidX + sz / 2, hy(j), outX - OS / 2, outY, B.W[j]); }
    for (let j = 0; j < H; j++) {
      const t = thumbs[j]; if (!t) continue;
      g.fillStyle = '#0a0c1c'; g.fillRect(hidX - sz / 2 - 2, hy(j) - sz / 2 - 2, sz + 4, sz + 4);
      g.drawImage(t.c, hidX - sz / 2, hy(j) - sz / 2, sz, sz);
      if (H <= 12) { const w = B.W[j], txt = (w >= 0 ? '+' : '−') + Math.abs(w).toFixed(1), lx = hidX + sz / 2 + 6, tw = g.measureText(txt).width; g.fillStyle = 'rgba(23,26,54,.92)'; g.fillRect(lx - 3, hy(j) - 8, tw + 6, 16); g.fillStyle = w >= 0 ? MINT : PINK; g.textAlign = 'left'; g.fillText(txt, lx, hy(j)); }
    }
  }
  ['x', 'y'].forEach((nm, i) => { g.fillStyle = '#2C3163'; g.strokeStyle = '#8D90B8'; g.lineWidth = 1.5; g.beginPath(); g.arc(inX, inY[i], 15, 0, 7); g.fill(); g.stroke(); g.fillStyle = INK; g.textAlign = 'center'; g.font = '700 13px "Nunito Sans", sans-serif'; g.fillText(nm, inX, inY[i] + 0.5); });
  g.fillStyle = '#0a0c1c'; g.fillRect(outX - OS / 2 - 2, outY - OS / 2 - 2, OS + 4, OS + 4);
  g.drawImage(paint, outX - OS / 2, outY - OS / 2, OS, OS);
  g.strokeStyle = '#8D90B8'; g.lineWidth = 1.5; g.strokeRect(outX - OS / 2, outY - OS / 2, OS, OS);
  g.fillStyle = '#8D90B8'; g.font = '12px "Nunito Sans", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.fillText('inputs', inX, CH - 4); if (H) g.fillText(`${H} hidden`, hidX, CH - 4); g.fillText('output', outX, CH - 4);
}

/* ---------- Backprop panel ---------- */
const DW = 360, DH = 250;
const diagram = makeCanvas(DW, DH, { role: 'img', 'aria-label': 'Network diagram: inputs x and y on the left, hidden neurons in the middle, the output on the right. During the trace, lines glow in proportion to their share of the blame.' });
const stageEl = el('div', { class: 'stage-text', 'aria-live': 'polite' });
const nextBtn = button('Next ▸', nextStage);
const againBtn = button('Start over', () => startTrace(), 'ghost');
const dots = el('div', { class: 'dots', 'aria-hidden': 'true' }, [0, 1, 2, 3, 4, 5].map(() => el('span')));
const tracePanel = el('section', { class: 'panel' },
  el('h3', {}, 'Backpropagation, one pixel at a time'),
  el('p', { class: 'note' }, 'Tap any pixel on the painting (training pauses), then step through how its error flows backwards.'),
  el('div', { class: 'grid-2' },
    el('div', { class: 'diagram-wrap' }, diagram),
    el('div', { class: 'trace-side' }, dots, stageEl, el('div', { class: 'controls' }, nextBtn, againBtn))));
T.main.append(T.gate(2, tracePanel));
T.main.append(el('p', { class: 'credit' }, 'The network: 2 inputs (x, y), one hidden layer of tanh neurons, one sigmoid output, trained with the Adam optimiser on a 24×24 grid. All training runs in your browser.'));

/* ---------- Training ---------- */
function fmtLr(v) { return v >= 0.1 ? v.toFixed(2) : v >= 0.01 ? v.toFixed(3) : v.toPrecision(2); }
function lrZone() { return lr < LR_LOW ? 'low' : lr > LR_HIGH ? 'high' : 'ok'; }
function trainSteps(n) {
  for (let i = 0; i < n; i++) {
    const l = net.trainBatch(data.X, data.Y, { loss: 'bce', lr });
    steps++; lossHist.push(l); if (lossHist.length > 40) lossHist.shift();
    if (!hidden) oneNeuronSteps++;
  }
  dirty = true;
  if (stage >= 0) endTrace();
}
function afterTraining() {
  ev = P.evaluate(net, data);
  sSteps.set(String(steps)); sAcc.set(Math.round(ev.acc * 100) + '%'); sLoss.set(ev.loss.toFixed(3));
  chart.push(ev.loss);
  let wob = 0; for (let i = 1; i < lossHist.length; i++) wob += Math.abs(lossHist[i] - lossHist[i - 1]);
  wob = lossHist.length > 1 ? wob / (lossHist.length - 1) : 0;
  sWobble.set(lossHist.length > 5 ? (wob < 0.002 ? 'calm' : wob < 0.01 ? 'shaky' : 'wild!') : '–');
  checkMissions(); zoneText();
}
function checkMissions() {
  const done = i => T.missions[i].classList.contains('done');
  if (!hidden && oneNeuronSteps >= 300 && !done(0)) { toast(`Stuck at ${Math.round(ev.acc * 100)}%: one neuron = one straight line.`, 3000); flash('No face. Just one straight cut.', 2600); T.complete(0); }
  if (hidden && ev.acc > best + 0.0049 && ev.acc >= 0.85 && steps > 20) {
    best = ev.acc; const pct = Math.round(best * 100);
    if (pct >= 90 && !done(1)) { toast(`${pct}% right! ${hidden} straight edges combined into curves.`, 3000); T.complete(1); }
    else if ([95, 97, 99].includes(pct)) toast(`New best: ${pct}% of pixels right!`);
  }
  if (zone.low >= ZONE_SECS && zone.high >= ZONE_SECS && !done(3)) { toast('Felt both: the crawl and the wobble.', 3000); T.complete(3); }
}
function startTrain() { trainBtn.classList.remove('beckon'); training = true; trainBtn.textContent = '⏸ Pause'; trainBtn.classList.add('active'); }
function stopTrain() { training = false; trainBtn.textContent = '▶ Train'; trainBtn.classList.remove('active'); }
function resetNet(newSeed) {
  if (newSeed) seed++;
  net = P.makeNet(hidden, seed); steps = 0; best = 0; lossHist.length = 0; zone.low = zone.high = 0;
  chart.reset(); ev = P.evaluate(net, data); chart.push(ev.loss); afterTraining(); dirty = true; endTrace();
  flash('Fresh random weights');
}
function setHidden(v) {
  if (v === hidden) return;
  net = P.makeNet(v, seed + v, v && hidden ? net : null);
  hidden = v; best = 0; lossHist.length = 0; buildThumbs(); endTrace();
  ev = P.evaluate(net, data); afterTraining(); dirty = true;
  unbeckon(hidSlider);
  if (T.stage() === 1 && !training) { beckon(trainBtn); flash('Now press ▶ Train', 1600); }
}
function setLr(v) {
  lr = v; const z = lrZone();
  zoneEl.className = 'zone ' + z;
  zoneText();
}
function zoneText() {
  const z = lrZone(), secs = z !== 'ok' && hidden && !T.missions[3].classList.contains('done') ? ` (${Math.min(ZONE_SECS, zone[z]).toFixed(1)}/${ZONE_SECS} s)` : '';
  zoneEl.textContent = (z === 'low' ? '🐢 Too low: slow crawl' : z === 'high' ? '🔥 Too high: overshoots' : '✓ Sweet spot') + secs;
}
let flashT;
function flash(msg, ms = 1000) { overlay.textContent = msg; clearTimeout(flashT); flashT = setTimeout(() => { overlay.textContent = ''; }, ms); }

/* ---------- Drawing ---------- */
function drawPaint() {
  const [ar, ag, ab] = hex(getAccent()), d = img.data;
  for (let j = 0; j < RES; j++) for (let i = 0; i < RES; i++) {
    const p = P.predict(net, -1 + (i + 0.5) * 2 / RES, -1 + (j + 0.5) * 2 / RES), k = 4 * (j * RES + i);
    d[k] = 10 + (ar - 10) * p; d[k + 1] = 12 + (ag - 12) * p; d[k + 2] = 28 + (ab - 28) * p; d[k + 3] = 255;
  }
  offCtx.putImageData(img, 0, 0);
  const g = paint.ctx; g.imageSmoothingEnabled = true; g.drawImage(off, 0, 0, PW, PW);
  outline(g, PW, 'rgba(255,255,255,.55)', [5, 5]);
  if (!hidden) drawOneLine(g);
  if (picked) {
    const x = toPx(picked.x), y = toPx(picked.y), r = PW / P.N / 2 + 3;
    g.save(); g.lineWidth = 3; g.strokeStyle = '#0a0c1c'; g.strokeRect(x - r, y - r, 2 * r, 2 * r);
    g.lineWidth = 2; g.strokeStyle = INK; g.strokeRect(x - r, y - r, 2 * r, 2 * r); g.restore();
  }
}
const toPx = v => (v + 1) / 2 * PW;
// The one straight line a lone neuron can draw (where it is 50% sure). When training pushes that line off
// the canvas (the best a lone neuron can do here is paint everything the same), keep a dashed copy on the
// canvas with arrows pointing to where the real edge went, so the "one straight cut" stays visible.
function drawOneLine(g) {
  const L = net.layers[0], a = L.W[0], b = L.W[1], t = -L.b[0] / P.S, R = Math.abs(a) + Math.abs(b);
  if (R < 1e-6) return;
  const off = Math.abs(t) > 0.92 * R, tt = off ? Math.sign(t) * 0.55 * R : t, c = -tt;
  g.save(); g.strokeStyle = INK; g.lineWidth = 2.5; g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 4;
  if (off) g.setLineDash([10, 8]);
  g.beginPath();
  if (Math.abs(b) > Math.abs(a)) { g.moveTo(0, toPx(-(a * -1 + c) / b)); g.lineTo(PW, toPx(-(a * 1 + c) / b)); }
  else { g.moveTo(toPx(-(b * -1 + c) / a), 0); g.lineTo(toPx(-(b * 1 + c) / a), PW); }
  g.stroke();
  if (off) { // arrows toward the real edge, off the canvas
    const n2 = Math.hypot(a, b), nx = Math.sign(t) * a / n2, ny = Math.sign(t) * b / n2, ux = -ny, uy = nx;
    const x0 = tt * a / (n2 * n2), y0 = tt * b / (n2 * n2);
    g.setLineDash([]); g.fillStyle = INK; g.lineWidth = 2;
    for (const k of [-0.45, 0, 0.45]) {
      const sx = x0 + ux * k, sy = y0 + uy * k, ex = sx + nx * 0.16, ey = sy + ny * 0.16;
      if (Math.abs(sx) > 0.95 || Math.abs(sy) > 0.95) continue;
      g.beginPath(); g.moveTo(toPx(sx), toPx(sy)); g.lineTo(toPx(ex), toPx(ey)); g.stroke();
      const hx = toPx(ex), hy = toPx(ey), s = 7;
      g.beginPath(); g.moveTo(hx + nx * s, hy + ny * s); g.lineTo(hx - ux * s, hy - uy * s); g.lineTo(hx + ux * s, hy + uy * s); g.closePath(); g.fill();
    }
    g.font = '700 13px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const lx = Math.max(-0.6, Math.min(0.6, x0 - nx * 0.14)), ly = Math.max(-0.85, Math.min(0.85, y0 - ny * 0.14));
    g.fillText('its edge, pushed off the canvas', toPx(lx), toPx(ly));
  }
  g.restore();
}
function outline(g, size, color, dash) {
  const s = v => (v + 1) / 2 * size, r = v => v / 2 * size;
  g.save(); g.strokeStyle = color; g.lineWidth = size > 150 ? 1.5 : 1; g.setLineDash(dash);
  g.beginPath(); g.arc(s(0), s(0), r(P.FACE_R), 0, 7); g.stroke();
  for (const ex of [-P.EYE_X, P.EYE_X]) { g.beginPath(); g.arc(s(ex), s(P.EYE_Y), r(P.EYE_R), 0, 7); g.stroke(); }
  const a0 = Math.asin((P.MOUTH_Y - P.MOUTH_CY) / P.MOUTH_R1), a1 = Math.asin((P.MOUTH_Y - P.MOUTH_CY) / P.MOUTH_R0);
  g.beginPath(); g.arc(s(0), s(P.MOUTH_CY), r(P.MOUTH_R1), a0, Math.PI - a0); g.arc(s(0), s(P.MOUTH_CY), r(P.MOUTH_R0), Math.PI - a1, a1, true); g.closePath(); g.stroke();
  g.restore();
}
function drawTarget() {
  const g = target.ctx, n = 42, c = 84 / n;
  g.fillStyle = '#0a0c1c'; g.fillRect(0, 0, 84, 84); g.fillStyle = getAccent();
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (P.ink(-1 + (i + 0.5) * 2 / n, -1 + (j + 0.5) * 2 / n)) g.fillRect(i * c, j * c, c + 0.5, c + 0.5);
}
function drawThumbs() {
  if (!hidden) return;
  const A = net.layers[0], B = net.layers[1], n = 20, c = TH / n;
  let maxBlame = 1e-9; if (tr && stage >= 3) tr.dHid.forEach(v => { maxBlame = Math.max(maxBlame, Math.abs(v)); });
  thumbs.forEach((t, j) => {
    const g = t.c.ctx, w0 = A.W[2 * j], w1 = A.W[2 * j + 1], b = A.b[j], out = B.W[j], pos = out >= 0;
    const [r, gg, bb] = hex(pos ? MINT : PINK), strength = Math.min(1, 0.35 + Math.abs(out) / 4);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const h = Math.tanh((w0 * (-1 + (x + 0.5) * 2 / n) + w1 * (-1 + (y + 0.5) * 2 / n)) * P.S + b), v = (h + 1) / 2 * strength;
      g.fillStyle = `rgb(${10 + (r - 10) * v | 0},${12 + (gg - 12) * v | 0},${28 + (bb - 28) * v | 0})`; g.fillRect(x * c, y * c, c + 0.3, c + 0.3);
    }
    if (picked) { g.strokeStyle = INK; g.lineWidth = 1.5; g.strokeRect((picked.x + 1) / 2 * TH - 2.5, (picked.y + 1) / 2 * TH - 2.5, 5, 5); }
    t.lab.textContent = (pos ? '+' : '−') + Math.abs(out).toFixed(1);
    t.lab.style.color = pos ? MINT : PINK;
    t.card.setAttribute('aria-label', `Hidden neuron ${j + 1}: a straight edge that ${pos ? 'adds' : 'erases'} ink with strength ${Math.abs(out).toFixed(1)}`);
    const share = tr && stage >= 3 ? Math.abs(tr.dHid[j]) / maxBlame : 0;
    t.bar.firstChild.style.width = (share * 100).toFixed(0) + '%';
    t.card.style.setProperty('--blame', share.toFixed(2));
    t.card.classList.toggle('lit', share > 0);
  });
}

/* ---------- Backprop step-through ---------- */
const STAGES = [
  t => `<b>1. Forward.</b> Pixel at (${t.xi[0].toFixed(1)}, ${t.xi[1].toFixed(1)}) goes in. The network says <b>${pct(t.o)} ink</b>. The target is <b>${t.t ? 'ink' : 'no ink'}</b>.`,
  t => `<b>2. Error.</b> Guess minus target: ${t.o.toFixed(2)} − ${t.t} = <b>${t.err >= 0 ? '+' : '−'}${Math.abs(t.err).toFixed(2)}</b>. ${Math.abs(t.err) < 0.1 ? 'Small error, so little blame to share.' : t.err > 0 ? 'Too much ink here.' : 'Not enough ink here.'}`,
  t => t.H ? `<b>3. Blame the last weights.</b> Each line into the output gets error × the hidden neuron’s value. Bright lines pushed hardest.` : `<b>3. Blame the weights.</b> Each input weight gets error × its input. With no hidden layer, that is the whole story.`,
  t => t.H ? `<b>4. Pass blame back.</b> Each hidden neuron gets error × its output weight × its slope. See the bars on the hidden neuron cards.` : `<b>4. Nothing to pass back.</b> There is no hidden layer, so the blame stops here. Add hidden neurons to see it travel.`,
  t => t.H ? `<b>5. Blame the first weights.</b> Each input line gets its neuron’s blame × the input value. The error has now reached every weight.` : `<b>5. Every weight has its blame.</b> Only two weights and a bias: one straight line.`,
  t => `<b>6. Nudge.</b> Move every weight a little against its blame. On this pixel alone, ink goes <b>${pct(t.o)} → ${pct(t.o2)}</b>. Training does this for all 576 pixels at once.`,
];
const pct = v => Math.round(v * 100) + '%';
function pickPixel(x, y) {
  const i = Math.max(0, Math.min(P.N - 1, Math.floor((x + 1) / 2 * P.N))), j = Math.max(0, Math.min(P.N - 1, Math.floor((y + 1) / 2 * P.N)));
  const k = j * P.N + i; picked = { k, x: data.P[k][0], y: data.P[k][1] };
  stopTrain(); startTrace(); dirty = true;
}
function defaultPixel() { // a pixel the network gets most wrong
  let bk = 0, be = -1;
  data.P.forEach((p, k) => { const e = Math.abs(P.predict(net, p[0], p[1]) - data.Y[k][0]); if (e > be) { be = e; bk = k; } });
  picked = { k: bk, x: data.P[bk][0], y: data.P[bk][1] };
}
function startTrace() {
  stopTrain(); unbeckon(nextBtn); unbeckon(paint.parentElement); if (!picked) defaultPixel();
  tr = P.trace(net, picked.x, picked.y, data.Y[picked.k][0]); stage = 0; showStage(); dirty = true;
}
function nextStage() {
  if (stage < 0 || !tr) { startTrace(); return; }
  if (stage < STAGES.length - 1) stage++;
  showStage(); dirty = true;
  if (stage === STAGES.length - 1) {
    if (tr.H) { if (!T.missions[2].classList.contains('done')) toast('That is backprop: blame flows back, weights get nudged.', 3000); T.complete(2); }
    else toast('Add hidden neurons to watch blame travel back through a layer.', 3000);
  }
}
function endTrace() { stage = -1; tr = null; showStage(); }
function showStage() {
  [...dots.children].forEach((d, i) => d.classList.toggle('on', i <= stage));
  if (stage < 0) {
    stageEl.innerHTML = 'Pick a pixel to trace. Press <b>Trace</b> to start with the pixel the network gets most wrong.';
    nextBtn.textContent = 'Trace ▸';
  } else { stageEl.innerHTML = STAGES[stage](tr); nextBtn.textContent = stage === STAGES.length - 1 ? 'Done ✓' : 'Next ▸'; }
  nextBtn.disabled = stage === STAGES.length - 1;
  againBtn.hidden = stage < 0;
}
function drawDiagram() {
  const g = diagram.ctx; g.clearRect(0, 0, DW, DH);
  const L = net.layers, H = hidden, acc = getAccent();
  const inX = 40, hidX = 185, outX = 322, inY = [DH * 0.33, DH * 0.67], outY = DH / 2;
  const hy = j => H === 1 ? DH / 2 : 14 + (DH - 40) * j / (H - 1);
  const hr = Math.max(4, Math.min(11, (DH - 32) / Math.max(1, H) / 2 - 1));
  const s = stage, t = tr;
  const line = (x0, y0, x1, y1, w, lit, share) => {
    g.strokeStyle = lit ? acc : w >= 0 ? 'rgba(94,230,201,.35)' : 'rgba(255,111,145,.35)';
    g.globalAlpha = lit ? 0.12 + 0.88 * share : 1;
    g.lineWidth = lit ? 0.8 + 5 * share : Math.min(3, 0.4 + Math.abs(w) * 0.4);
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); g.globalAlpha = 1;
  };
  const node = (x, y, r, val, label, glow) => {
    if (glow > 0) { g.fillStyle = acc; g.globalAlpha = 0.25 + 0.5 * glow; g.beginPath(); g.arc(x, y, r + 5, 0, 7); g.fill(); g.globalAlpha = 1; }
    g.fillStyle = val == null ? '#2C3163' : `rgba(246,241,231,${0.15 + 0.8 * (val + 1) / 2})`;
    g.strokeStyle = '#8D90B8'; g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.stroke();
    if (label) { g.fillStyle = val != null && val > 0.2 ? '#1a1030' : INK; g.font = `700 ${r > 12 ? 15 : 12}px "Nunito Sans", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(label, x, y + 0.5); }
  };
  if (!H) {
    const W = L[0].W, gi = t ? t.gIn[0] : [0, 0], m = Math.max(1e-9, Math.abs(gi[0]), Math.abs(gi[1]));
    inY.forEach((y, i) => line(inX, y, outX, outY, W[i], s >= 2, Math.abs(gi[i]) / m));
  } else {
    const A = L[0], B = L[1];
    let mIn = 1e-9, mOut = 1e-9;
    if (t) { t.gIn.forEach(v => { mIn = Math.max(mIn, Math.abs(v[0]), Math.abs(v[1])); }); t.gOut.forEach(v => { mOut = Math.max(mOut, Math.abs(v)); }); }
    for (let j = 0; j < H; j++) for (let i = 0; i < 2; i++) line(inX, inY[i], hidX, hy(j), A.W[2 * j + i], s >= 4, t ? Math.abs(t.gIn[j][i]) / mIn : 0);
    for (let j = 0; j < H; j++) line(hidX, hy(j), outX, outY, B.W[j], s >= 2, t ? Math.abs(t.gOut[j]) / mOut : 0);
    let mH = 1e-9; if (t) t.dHid.forEach(v => { mH = Math.max(mH, Math.abs(v)); });
    for (let j = 0; j < H; j++) node(hidX, hy(j), hr, t ? t.h[j] : null, '', s >= 3 && t ? Math.abs(t.dHid[j]) / mH : 0);
  }
  ['x', 'y'].forEach((nm, i) => node(inX, inY[i], 16, null, nm, 0));
  node(outX, outY, 20, t ? 2 * t.o - 1 : null, t ? pct(s >= 5 ? t.o2 : t.o) : 'ink?', s >= 1 ? 1 : 0);
  g.fillStyle = '#8D90B8'; g.font = '15px "Nunito Sans", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.fillText('inputs', inX, DH - 4); g.fillText(H ? 'hidden' : '', hidX, DH - 4); g.fillText('output', outX, DH - 4);
  if (t) { g.fillStyle = '#C9CBE0'; g.font = '600 15px "JetBrains Mono", monospace'; inY.forEach((y, i) => g.fillText((t.xi[i] / P.S).toFixed(2), inX, y + 34)); }
  if (t && s >= 1) { g.fillStyle = t.err < 0 ? MINT : PINK; g.font = '700 15px "JetBrains Mono", monospace'; g.textAlign = 'right'; g.fillText(`error ${t.err >= 0 ? '+' : '−'}${Math.abs(t.err).toFixed(2)}`, DW - 4, outY - 34); }
}

/* ---------- Input ---------- */
paint.addEventListener('pointerdown', e => {
  if (T.stage() < 2) { flash(T.stage() < 1 ? 'Press ▶ Train first' : 'Pixel tracing unlocks in mission 3', 1100); return; }
  const p = pointerPos(paint, e); pickPixel(p.x / PW * 2 - 1, p.y / PW * 2 - 1);
  flash('Pixel picked: tracing', 900);
  T.show(tracePanel);
});

/* ---------- Loop ---------- */
let frame = 0;
const loop = new Loop(dt => {
  frame++;
  if (training) {
    const t0 = performance.now(); let n = 0;
    do { trainSteps(1); n++; } while (performance.now() - t0 < 9 && n < (hidden ? 4 : 2)); // capped so the change is watchable
    if (hidden) { const z = lrZone(); if (z !== 'ok') zone[z] += dt; }
    afterTraining();
  }
  if (dirty) { drawPaint(); if (!training || frame % 3 === 0) { drawThumbs(); drawConn(); } drawDiagram(); if (!training) dirty = false; }
});

/* ---------- Go ---------- */
drawTarget(); buildThumbs(); setLr(lr); showStage();
chart.push(ev.loss); afterTraining();
loop.start();
trainBtn.classList.add('beckon'); // no auto-start: the learner presses Train to begin mission 1
setTimeout(() => { if (!steps && !training) flash('Press ▶ Train to start', 1800); }, 500);
document.addEventListener('visibilitychange', () => { if (document.hidden) loop.stop(); else loop.start(); });
// Each later mission waits for the learner (owner rule): training pauses when it appears and the
// control that starts it pulses.
let arrived = false;
T.onStage(st => {
  if (st < 1 || st > 3) return;
  stopTrain();
  if (st === 1) { beckon(hidSlider); if (arrived) flash('Paused. Drag the Hidden neurons slider', 2600); }
  if (st === 2) { beckon(nextBtn); beckon(paint.parentElement); if (arrived) flash('Paused. Tap a pixel to trace it', 2600); }
  if (st === 3) { zone.low = zone.high = 0; zoneText(); beckon(resetBtn); if (arrived) flash('Paused. Press Reset to start fresh', 2600); }
});
arrived = true;
// When a mission completes, training pauses at once so the finished painting stays on screen (owner request).
// Nothing resets; ▶ Train carries on from here.
T.onComplete(i => {
  if (!training) return;
  stopTrain();
  flash(i === 3 ? 'Paused so you can see the result. ▶ Train keeps going' : 'Paused so you can see the result', 3800);
});
window.__paint = { get ev() { return ev; }, get steps() { return steps; }, get hidden() { return hidden; }, get lr() { return lr; }, get zone() { return zone; }, get stage() { return stage; }, get training() { return training; }, get wobble() { return sWobble.textContent; } };
