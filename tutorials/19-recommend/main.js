// Level 19: Recommending and forecasting. Two everyday prediction jobs.
// (1) A matrix-factorisation recommender learns a 2-D taste map from 400 simulated viewers; the learner rates
//     ten films, is placed on the map, and gets predicted stars for films they have not rated.
// (2) A tiny forecaster learns from the visible part of a real chart, predicts the hidden end with a band
//     that widens with distance, then the truth is revealed.
import { tutorialPage, el, button, stat, slider, seg, makeCanvas, pointerPos, LineChart, Loop, toast, beckon, unbeckon } from '../../assets/js/arcade.js';
import * as R from './rec.js';
import * as F from './forecast.js';
import { DATA } from './data.js';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const T = tutorialPage(19, {
  intro: 'Two prediction jobs you meet every day: which film will you enjoy, and what will a chart do next? Both models train in your browser in a few seconds.',
  setup: {
    why: 'Earlier levels labelled what a picture or sound <b>is</b>. Here the models guess what <b>hasn’t happened yet</b>: a rating you haven’t given and a chart value nobody has measured. These are two of the most used kinds of AI: film and shop suggestions, and weather or sales forecasts.',
    steps: [
      ['Find the tastes.', 'A recommender sees only star ratings from 400 pretend viewers. It places viewers and films on a map, so people who agree end up close together.'],
      ['Add yourself.', 'You rate ten films and land on the map. Viewers near you fill in the films you haven’t rated.'],
      ['Hide the future.', 'A forecaster sees a real chart with its end covered. It learns the patterns of the visible past and extends them.'],
      ['Check the guess.', 'It draws a band showing how unsure it is. Then you reveal the truth and see if it stayed inside.'],
    ],
    note: 'In short: both models learn patterns from the past to fill in what is missing, and an honest model also says how sure it is.',
  },
  missions: [
    { concept: 'Recommendation', title: 'Film night',
      html: '<p>400 pretend viewers each rated a few films. The model gives every viewer and every film two numbers, which make a taste map.</p><p>Rate films and you land near viewers who agree with you. Their ratings fill in the films you haven’t seen.</p>',
      try: 'Press ▶ Train on the taste map. Then in Rate ten films, tap the stars for all ten and look at your Top picks.' },
    { concept: 'Forecasting', title: 'Peek past the curtain',
      html: '<p>The model learns only from the visible past, then guesses the hidden end. The shaded band shows how unsure it is, and it widens the further ahead it looks.</p>',
      try: 'Drag the Hide the last slider (or the ⇔ curtain), press 🔮 Forecast, then 👀 Reveal the truth.' },
  ],
});
const done = i => T.missions[i].classList.contains('done');
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const ACC = css('--accent') || '#FF6F91';
const CAMPS = [['cosy comedy', '#FFB84D'], ['thrills & laughs', '#6FB7FF'], ['dark & clever', '#B18CFF'], ['gentle & thoughtful', '#5EE6C9']];
const campOf = u => u % 4;

/* =====================================================================
   Recommender: data + model
   ===================================================================== */
const { viewers, ratings } = R.makeViewers();
const { train, test } = R.split(ratings);
const MAX_EPOCHS = 40, PACE = 0.2;            // one pass every 0.2 s so the map's unfolding is watchable
let model, trainingRec = false, tAcc = 0, recPts = [[], []], baseRmse;
const view = { cx: 0, cy: 0, half: 0.3 };
function resetRec() {
  model = R.makeModel(viewers.length, R.FILMS.length, train, 3);
  baseRmse = R.rmseAvg(model, test);
  recPts = [[R.rmse(model, test)], [baseRmse]];
  view.cx = 0; view.cy = 0; view.half = 0.3; tAcc = 0; bestShown = false;
  recChart.set(0, recPts[0]); recChart.set(1, recPts[1]);
  paintRecStats(); refreshMe();
}
function recEpoch() {
  R.epoch(model, train);
  const e = R.rmse(model, test); recPts[0].push(e); recPts[1].push(baseRmse);
  recChart.set(0, recPts[0]); recChart.set(1, recPts[1]);
  if (!bestShown && e < baseRmse - 0.25) { bestShown = true; toast('Aha! Taste beats “just the average”: the map has found the camps.'); }
  if (model.epochs >= MAX_EPOCHS) { trainingRec = false; paintRecBtn(); }
  paintRecStats(); refreshMe();
}
let bestShown = false;

/* ---------- Panel 1: the taste map ---------- */
const mapCv = makeCanvas(560, 400, { role: 'img', 'aria-label': 'Taste map: dots are viewers, emoji are films, the star is you' });
const recBtn = button('▶ Train', () => { recBtn.classList.remove('beckon'); recNote.hidden = true; if (model.epochs >= MAX_EPOCHS) { resetRec(); } trainingRec = !trainingRec; paintRecBtn(); });
const stepBtn = button('Step', () => { trainingRec = false; paintRecBtn(); recEpoch(); }, 'ghost');
const resetBtn = button('↺ Reset', () => { trainingRec = false; recNote.hidden = true; resetRec(); paintRecBtn(); recBtn.classList.add('beckon'); toast('Fresh taste map. Press ▶ Train to start.'); }, 'ghost');
function paintRecBtn() { recBtn.textContent = trainingRec ? '❚❚ Pause' : model.epochs >= MAX_EPOCHS ? '↺ Train again' : model.epochs ? '▶ Keep training' : '▶ Train'; recBtn.classList.toggle('active', trainingRec); }
const sPass = stat('Passes'), sMiss = stat('Miss'), sBase = stat('Avg only');
function paintRecStats() {
  sPass.set(`${model.epochs}/${MAX_EPOCHS}`);
  const e = recPts[0].at(-1); sMiss.set(`${e.toFixed(2)}★`); sBase.set(`${baseRmse.toFixed(2)}★`);
  sMiss.classList.toggle('hot', e < baseRmse - 0.25);
  recStatus.textContent = trainingRec ? `Learning… pass ${model.epochs}` : model.epochs >= MAX_EPOCHS ? 'Trained' : model.epochs ? 'Paused' : 'Untrained';
}
const recStatus = el('span', { class: 'pill' }, 'Untrained');
const recNote = el('p', { class: 'note small', hidden: true, 'aria-live': 'polite' }, 'Mission done. Training is paused so you can see the result. Press ▶ Keep training to go on.');
const recChartBox = el('div');
const recChart = new LineChart(recChartBox, { series: [{ name: 'Taste model', color: ACC }, { name: 'Guess the film’s average', color: '#8D90B8' }], yMin: 0.5, yMax: 1.3, height: 130, xLabel: 'passes →' });
T.main.append(el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, '🎬 The taste map'), recStatus),
  el('div', { class: 'grid-a' },
    el('div', { class: 'col' },
      el('div', { class: 'stage' }, mapCv),
      el('div', { class: 'legend', 'aria-label': 'Map key' },
        CAMPS.map(([n, c]) => el('span', {}, el('b', { class: 'dot', style: { background: c } }), n + ' fans')),
        el('span', {}, '🐶 = a film'), el('span', {}, el('b', { style: { color: ACC } }, '★'), ' you'))),
    el('div', { class: 'col' },
      el('p', { class: 'note', style: { margin: 0 } }, 'Each pass, every rating nudges its viewer’s and film’s numbers so the guess gets closer. Viewers who like the same films drift together, and films sit in the direction of the fans who love them.'),
      el('div', { class: 'controls' }, recBtn, stepBtn, resetBtn), recNote,
      el('div', { class: 'stat-row three' }, sPass, sMiss, sBase),
      el('p', { class: 'note small' }, 'Miss: how many stars its guesses are off, on ratings it never saw (lower is better). Avg only: the miss if it just guessed each film’s average rating.'),
      el('div', { class: 'chart-head' }, el('h3', {}, 'Miss on ratings it never saw'), el('span', { class: 'muted note small' }, 'stars, lower is better')),
      recChartBox,
      el('p', { class: 'note small' }, 'Colours are the hidden tastes we gave the pretend viewers. The model never sees them: it finds the camps from ratings alone.')))));

/* ---------- Panel 2: rate ten films, get picks ---------- */
const mine = new Map();
let me = null, near = [];
const rows = R.FILMS.slice(0, R.RATE_COUNT).map(f => {
  const btns = [1, 2, 3, 4, 5].map(s => el('button', { type: 'button', 'aria-label': `${s} star${s > 1 ? 's' : ''} for ${f.title}`, 'aria-pressed': 'false', onclick: () => rate(f.i, s) }, '★'));
  const row = el('div', { class: 'rate-row' }, el('span', { class: 'em', 'aria-hidden': 'true' }, f.emoji), el('span', { class: 'tt' }, f.title), el('div', { class: 'stars', role: 'group', 'aria-label': `Rate ${f.title}` }, btns));
  row.paint = () => { const v = mine.get(f.i) || 0; btns.forEach((b, k) => { b.classList.toggle('on', k < v); b.setAttribute('aria-pressed', String(k + 1 === v)); }); row.classList.toggle('rated', v > 0); };
  return row;
});
const countEl = el('span', { class: 'count' }, '0/10 rated');
const clearBtn = button('Clear', () => { mine.clear(); rows.forEach(r => r.paint()); refreshMe(true); }, 'ghost small');
const meCv = makeCanvas(400, 280, { role: 'img', 'aria-label': 'Your spot on the taste map with your nearest viewers' });
const whyEl = el('p', { class: 'why' }, 'Rate a film to land on the map.');
const picksEl = el('div', { class: 'picks', 'aria-live': 'polite' });
function rate(i, s) {
  if (mine.get(i) === s) mine.delete(i); else mine.set(i, s);
  rows[i].paint(); refreshMe(true);
  if (mine.size === 1) toast('You’re on the map! Each rating moves your ★.');
}
let lastTop = null;
function refreshMe(fromUser = false) {
  countEl.textContent = `${mine.size}/10 rated`;
  if (!mine.size || !model) { me = null; near = []; picksEl.replaceChildren(el('p', { class: 'note small' }, 'Your picks appear here as soon as you rate a film.')); whyEl.textContent = 'Rate a film to land on the map.'; return; }
  me = R.foldIn(model, mine); near = R.nearest(model, me.p, 5);
  const unseen = R.FILMS.filter(f => !mine.has(f.i)).map(f => ({ f, s: R.predictFor(model, me, f.i) })).sort((a, b) => b.s - a.s);
  const row = (p, cls) => el('div', { class: 'pick ' + cls },
    el('span', { class: 'em', 'aria-hidden': 'true' }, p.f.emoji), el('span', { class: 'tt' }, p.f.title),
    el('span', { class: 'sv' }, p.s.toFixed(1) + '★'),
    el('div', { class: 'bar2', 'aria-hidden': 'true' }, el('span', { style: { width: `${(p.s - 1) / 4 * 100}%` } })));
  picksEl.replaceChildren(el('p', { class: 'sub' }, 'Top picks for you'), ...unseen.slice(0, 5).map((p, k) => row(p, k ? '' : 'top')),
    el('p', { class: 'sub' }, 'Probably skip'), ...unseen.slice(-2).map(p => row(p, 'low')));
  // Who are your neighbours, and what did they think of the top pick?
  const camps = [0, 0, 0, 0]; near.forEach(u => camps[campOf(u)]++);
  const mc = camps.indexOf(Math.max(...camps)), top = unseen[0].f;
  const said = ratings.filter(([u, i]) => i === top.i && near.includes(u)).map(x => x[2]);
  whyEl.replaceChildren('Your 5 nearest viewers: ', el('b', {}, `${camps[mc]} are ${CAMPS[mc][0]} fans`), '. ',
    ...(said.length ? ['Those who saw ', el('b', {}, top.title), ` gave it ${(said.reduce((a, b) => a + b, 0) / said.length).toFixed(1)}★.`] : ['None of them saw ', el('b', {}, top.title), ', so the guess comes from where it sits on the map.']));
  if (mine.size === R.RATE_COUNT && model.epochs >= 15) {
    if (!done(0)) { T.complete(0); setTimeout(() => toast(`Top pick for you: ${top.emoji} ${top.title} (${unseen[0].s.toFixed(1)}★)`, 3200), 2600); }
    else if (fromUser && lastTop != null && lastTop !== top.i) toast(`New top pick: ${top.emoji} ${top.title}`);
  } else if (fromUser && mine.size === R.RATE_COUNT && model.epochs < 15 && !trainingRec) toast('Train the taste map a bit more for good picks.');
  lastTop = top.i;
}
T.main.append(el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, '⭐ Rate ten films'), countEl),
  el('div', { class: 'grid-a' },
    el('div', { class: 'col' },
      el('p', { class: 'note small' }, 'Tap the stars as if you’d seen them (made-up films, so go by the title). Tap a rating again to remove it.'),
      el('div', { class: 'rate-list' }, rows),
      el('div', { class: 'rate-foot' }, el('span', { class: 'note small' }, 'Your ratings stay on this page.'), clearBtn)),
    el('div', { class: 'col' },
      el('div', { class: 'stage' }, meCv), whyEl, picksEl))));
rows.forEach(r => r.paint());

/* ---------- Map drawing (shared by both canvases) ---------- */
function updateView(dt) {
  // Viewers: ignore the 1% most extreme on each side. Films and you: always in view.
  const n = viewers.length, xs = [], ys = [];
  for (let u = 0; u < n; u++) { xs.push(model.P[2 * u]); ys.push(model.P[2 * u + 1]); }
  const q = (a, p) => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor(p * (s.length - 1))]; };
  let x0 = q(xs, 0.01), x1 = q(xs, 0.99), y0 = q(ys, 0.01), y1 = q(ys, 0.99);
  const keep = (x, y) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); };
  for (let i = 0; i < R.FILMS.length; i++) keep(model.Q[2 * i], model.Q[2 * i + 1]);
  if (me) keep(me.p[0], me.p[1]);
  const tgt = { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, half: Math.max(0.3, (x1 - x0) / 2, (y1 - y0) / 2) * 1.18 };
  const k = reduced ? 1 : 1 - Math.exp(-dt * 4);
  for (const key of ['cx', 'cy', 'half']) view[key] += (tgt[key] - view[key]) * k;
}
function drawMap(cv, { zoomMe = false } = {}) {
  const g = cv.ctx, W = cv.logicalWidth, H = cv.logicalHeight;
  g.clearRect(0, 0, W, H);
  let { cx, cy, half } = view;
  if (zoomMe && me) { cx = me.p[0]; cy = me.p[1]; half = view.half * 0.6; }
  const s = Math.min(W, H) / 2 / half;
  const X = x => W / 2 + (x - cx) * s, Y = y => H / 2 - (y - cy) * s;
  g.strokeStyle = 'rgba(255,255,255,.06)'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(X(0), 0); g.lineTo(X(0), H); g.moveTo(0, Y(0)); g.lineTo(W, Y(0)); g.stroke();
  for (let u = 0; u < viewers.length; u++) {
    g.fillStyle = CAMPS[campOf(u)][1]; g.globalAlpha = near.includes(u) ? 1 : 0.55;
    g.beginPath(); g.arc(X(model.P[2 * u]), Y(model.P[2 * u + 1]), near.includes(u) ? 4.5 : 2.6, 0, 7); g.fill();
  }
  g.globalAlpha = 1;
  const fs = zoomMe ? 22 : 19;
  g.font = `${fs}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const f of R.FILMS) {
    const x = X(model.Q[2 * f.i]), y = Y(model.Q[2 * f.i + 1]);
    if (x < -20 || x > W + 20 || y < -20 || y > H + 20) continue;
    g.fillStyle = 'rgba(10,12,28,.7)'; g.beginPath(); g.arc(x, y, fs * 0.66, 0, 7); g.fill();
    g.globalAlpha = mine.has(f.i) ? 0.45 : 1; g.fillText(f.emoji, x, y + 1); g.globalAlpha = 1;
  }
  if (me) {
    const mx = X(me.p[0]), my = Y(me.p[1]);
    g.strokeStyle = 'rgba(246,241,231,.55)'; g.lineWidth = 1.5; g.setLineDash([4, 4]);
    for (const u of near) { g.beginPath(); g.moveTo(mx, my); g.lineTo(X(model.P[2 * u]), Y(model.P[2 * u + 1])); g.stroke(); }
    g.setLineDash([]);
    g.font = '800 30px system-ui, sans-serif'; g.lineWidth = 4; g.strokeStyle = '#0a0c1c';
    g.strokeText('★', mx, my + 1); g.fillStyle = ACC; g.fillText('★', mx, my + 1);
    g.font = '800 14px "Nunito Sans", sans-serif'; g.fillStyle = '#F6F1E7'; g.fillText('you', mx, my + 24);
  } else if (zoomMe) {
    g.fillStyle = '#C9CBE0'; g.font = '600 15px "Nunito Sans", sans-serif'; g.fillText('Rate a film to appear here ★', W / 2, H - 22);
  }
  if (!zoomMe && !model.epochs && !trainingRec) { // nothing has trained yet: say how to begin
    g.font = '800 17px "Nunito Sans", sans-serif'; const txt = 'Press ▶ Train to start', w = g.measureText(txt).width + 28;
    g.fillStyle = 'rgba(10,12,28,.85)'; g.beginPath(); g.roundRect ? g.roundRect(W / 2 - w / 2, H - 52, w, 34, 17) : g.rect(W / 2 - w / 2, H - 52, w, 34); g.fill();
    g.fillStyle = '#F6F1E7'; g.fillText(txt, W / 2, H - 34);
  }
}

/* =====================================================================
   Forecaster
   ===================================================================== */
const KEYS = ['co2', 'air', 'temp'];
let key = 'co2', hide = F.SERIES.co2.hide, fit = null, fc = null, fcState = 'idle', fcT = 0, revealT = 0, revealed = false, steps = 0;
const FW = innerWidth < 600 ? 380 : 640, FH = innerWidth < 600 ? 250 : 300;
const fcCv = makeCanvas(FW, FH, { role: 'img', 'aria-label': 'Chart with the end hidden, the forecast and its uncertainty band' });
const fcStage = el('div', { class: 'stage fc-stage' }, fcCv);
const blurb = el('p', { class: 'note small' });
const hideSl = slider({ label: 'Hide the last', min: 5, max: 100, step: 1, value: hide, format: v => unitText(v), oninput: v => { hide = v; clearFc(); nextBeckon(); } });
const pickSeg = seg(['🌍 CO₂', '✈️ Flyers', '🌡️ Temperature'], i => { key = KEYS[i]; setSeries(); });
const fcBtn = button('🔮 Forecast', startFc);
const revBtn = button('👀 Reveal the truth', reveal, 'mint');
const sWidth = stat('Band'), sIn = stat('In band'), sMae = stat('Miss');
const verdict = el('p', { class: 'verdict', 'aria-live': 'polite' });
function unitText(v) { const per = DATA[key].per; if (per === 1) return `${v} years`; return v % 12 === 0 ? `${v / 12} yr` : v >= 12 ? `${v} months (${(v / 12).toFixed(1)} yr)` : `${v} months`; }
function setSeries() {
  const spec = F.SERIES[key], n = DATA[key].v.length;
  hideSl.input.min = 5; hideSl.input.max = Math.floor(n * 0.45); hide = spec.hide; hideSl.value = hide;
  blurb.textContent = spec.blurb; clearFc();
}
function clearFc() { fit = null; fc = null; fcState = 'idle'; revealed = false; steps = 0; paintFc(); }
function paintFc() {
  fcBtn.disabled = fcState === 'training';
  fcBtn.textContent = fcState === 'training' ? 'Learning the past…' : fc ? '🔮 Forecast again' : '🔮 Forecast';
  revBtn.disabled = !(fcState === 'ready' && !revealed);
  fcBtn.classList.toggle('ghost', !!fc && !revealed);
  const spec = F.SERIES[key], u = spec.unit === 'k' ? 'k' : ' ' + spec.unit;
  sWidth.set(fc && fcState === 'ready' ? `±${((fc.hi.at(-1) - fc.lo.at(-1)) / 2).toFixed(spec.dec)}${u}` : '–');
  if (revealed && fc) {
    const truth = DATA[key].v.slice(-hide), sc = F.score(fc, truth), naive = F.naiveMae(DATA[key].v, hide);
    sIn.set(Math.round(sc.inside * 100) + '%'); sMae.set(sc.mae.toFixed(spec.dec) + u);
    sIn.classList.toggle('hot', sc.inside >= 0.75); sIn.classList.toggle('cold', sc.inside < 0.5);
    verdict.className = 'verdict ' + (sc.inside >= 0.75 ? 'ok' : sc.inside < 0.5 ? 'bad' : '');
    verdict.textContent = (sc.inside >= 0.75 ? 'The truth stayed inside the band. ' : sc.inside < 0.5 ? 'The truth escaped the band: the past didn’t warn of this change. ' : 'Mostly inside the band, with some surprises. ')
      + (naive > sc.mae ? `“Stays the same” would have missed by ${naive.toFixed(spec.dec)}${u}.` : '');
  } else {
    sIn.set('?'); sMae.set('?'); sIn.classList.remove('hot', 'cold'); verdict.className = 'verdict';
    verdict.textContent = fcState === 'training' ? 'Learning patterns from the visible past…' : fc ? 'The band covers the middle 80% of 200 imagined futures.' : 'Drag the Hide the last slider or the ⇔ curtain, then press 🔮 Forecast.';
  }
}
function startFc() {
  const all = DATA[key].v; fit = F.makeFit(all.slice(0, all.length - hide), F.SERIES[key]);
  fc = null; revealed = false; fcState = 'training'; steps = 0; fcT = 0; paintFc();
  unbeckon(hideSl); unbeckon(fcBtn);
}
// Mission 2 starts with the learner choosing how much to hide: the slider pulses, then Forecast, then Reveal.
function nextBeckon() { if (T.stage() === 1 && !done(1) && fcState === 'idle') { unbeckon(hideSl); beckon(fcBtn); } }
function reveal() {
  if (fcState !== 'ready' || revealed) return;
  revealed = true; revealT = 0; paintFc(); unbeckon(revBtn);
  const sc = F.score(fc, DATA[key].v.slice(-hide));
  if (!done(1)) T.complete(1);
  else if (sc.inside >= 0.75) toast(`Nice: ${Math.round(sc.inside * 100)}% of the truth landed in the band.`);
}
// Drag on the chart to move the curtain.
let dragging = false;
function dragTo(e) {
  const n = DATA[key].v.length, p = pointerPos(fcCv, e), L = fcLayout();
  const idx = Math.round((p.x - L.l) / L.w * (n - 1));
  const h = Math.max(+hideSl.input.min, Math.min(+hideSl.input.max, n - idx));
  if (h !== hide) { hide = h; hideSl.value = h; clearFc(); nextBeckon(); }
}
fcCv.addEventListener('pointerdown', e => { dragging = true; dragTo(e); });
fcCv.addEventListener('pointermove', e => { if (dragging) dragTo(e); });
for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) fcCv.addEventListener(ev, () => { dragging = false; });

const fcLayout = () => ({ l: 40, r: 10, t: 24, b: 24, w: FW - 50, h: FH - 48 });
function drawFc() {
  const g = fcCv.ctx, W = FW, H = FH, L = fcLayout(), all = DATA[key].v, n = all.length, cut = n - hide, spec = F.SERIES[key];
  g.clearRect(0, 0, W, H);
  // y range: the data, plus the band (limited so a wild band doesn't squash the chart)
  let lo = Math.min(...all), hi = Math.max(...all); const span = hi - lo;
  if (fc && fcState === 'ready') { lo = Math.min(lo, Math.max(lo - span * 0.35, Math.min(...fc.lo))); hi = Math.max(hi, Math.min(hi + span * 0.35, Math.max(...fc.hi))); }
  const pad = (hi - lo) * 0.06; lo -= pad; hi += pad;
  const X = i => L.l + L.w * i / (n - 1), Y = v => L.t + L.h * (1 - (Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo));
  // grid + labels
  g.font = `${FW < 600 ? 13 : 11}px "JetBrains Mono", monospace`; g.fillStyle = '#8D90B8'; g.strokeStyle = 'rgba(255,255,255,.07)'; g.lineWidth = 1; g.textAlign = 'right'; g.textBaseline = 'middle';
  for (let k = 0; k <= 4; k++) { const v = lo + (hi - lo) * k / 4, y = Y(v); g.beginPath(); g.moveTo(L.l, y); g.lineTo(W - L.r, y); g.stroke(); g.fillText(v.toFixed(spec.dec === 2 ? 1 : 0), L.l - 6, y); }
  const per = DATA[key].per, y0 = DATA[key].start[0], every = per === 1 ? 20 : n / per > 20 ? 5 : 2;
  g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  for (let i = 0; i < n; i += per) { const yr = y0 + i / per; if (yr % every) continue; g.fillText(String(yr), X(i), H - 8); }
  // the hidden region
  const xc = X(cut - 0.5);
  g.fillStyle = 'rgba(177,140,255,.10)'; g.fillRect(xc, L.t, W - L.r - xc, L.h);
  g.save(); g.beginPath(); g.rect(xc, L.t, W - L.r - xc, L.h); g.clip();
  g.strokeStyle = 'rgba(177,140,255,.13)'; g.lineWidth = 6;
  for (let x = xc - L.h; x < W; x += 18) { g.beginPath(); g.moveTo(x, L.t + L.h); g.lineTo(x + L.h, L.t); g.stroke(); }
  g.restore();
  // visible past
  g.strokeStyle = '#F6F1E7'; g.lineWidth = 2; g.lineJoin = 'round'; g.beginPath();
  for (let i = 0; i < cut; i++) i ? g.lineTo(X(i), Y(all[i])) : g.moveTo(X(i), Y(all[i])); g.stroke();
  // forecast: band then mean
  const showN = fc ? Math.min(hide, Math.ceil(hide * (fcState === 'ready' ? Math.min(1, fcT / 0.7) : 1))) : 0;
  if (fc && fcState === 'ready' && showN) {
    g.fillStyle = ACC; g.globalAlpha = 0.25; g.beginPath(); g.moveTo(X(cut - 1), Y(all[cut - 1]));
    for (let k = 0; k < showN; k++) g.lineTo(X(cut + k), Y(fc.hi[k]));
    for (let k = showN - 1; k >= 0; k--) g.lineTo(X(cut + k), Y(fc.lo[k]));
    g.closePath(); g.fill(); g.globalAlpha = 1;
  }
  if (fc) {
    g.strokeStyle = ACC; g.lineWidth = 2.5; g.setLineDash([6, 4]); g.beginPath(); g.moveTo(X(cut - 1), Y(all[cut - 1]));
    for (let k = 0; k < showN; k++) g.lineTo(X(cut + k), Y(fc.mean[k])); g.stroke(); g.setLineDash([]);
  }
  // the truth
  if (revealed) {
    const m = Math.min(hide, Math.ceil(hide * (reduced ? 1 : Math.min(1, revealT / 0.9))));
    g.strokeStyle = '#5EE6C9'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(X(cut - 1), Y(all[cut - 1]));
    for (let k = 0; k < m; k++) g.lineTo(X(cut + k), Y(all[cut + k])); g.stroke();
    for (let k = 0; k < m; k++) { // misses outside the band get a pink dot
      const y = all[cut + k]; if (y < fc.lo[k] || y > fc.hi[k]) { g.fillStyle = '#FFB84D'; g.beginPath(); g.arc(X(cut + k), Y(y), 3, 0, 7); g.fill(); }
    }
  }
  // curtain handle
  g.strokeStyle = '#B18CFF'; g.lineWidth = 2; g.beginPath(); g.moveTo(xc, L.t); g.lineTo(xc, L.t + L.h); g.stroke();
  g.fillStyle = '#B18CFF'; g.beginPath(); g.roundRect(xc - 9, L.t + L.h / 2 - 18, 18, 36, 9); g.fill();
  g.fillStyle = '#1a1030'; g.font = '800 12px "Nunito Sans", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('⇔', xc, L.t + L.h / 2);
  g.fillStyle = '#C9CBE0'; g.font = `700 ${FW < 600 ? 14 : 12}px "Nunito Sans", sans-serif`;
  g.textAlign = 'left'; g.fillText('past: the model sees this', L.l + 10, L.t - 11);
  g.fillStyle = '#8D90B8'; g.font = '12px "JetBrains Mono", monospace'; g.fillText(spec.unit === 'k' ? '1000s' : spec.unit, 7, L.t - 11);
  g.fillStyle = '#C9CBE0'; g.font = `700 ${FW < 600 ? 14 : 12}px "Nunito Sans", sans-serif`;
  g.textAlign = 'right'; g.fillText(revealed ? 'truth revealed' : 'hidden', W - L.r - 2, L.t - 11);
}
T.main.append(T.gate(1, el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, '📈 Forecast the hidden end'), pickSeg),
  blurb, fcStage,
  el('div', { class: 'legend', style: { marginTop: '8px' } },
    el('span', {}, el('b', { class: 'dot', style: { background: '#F6F1E7' } }), 'past'),
    el('span', {}, el('b', { class: 'dot', style: { background: ACC } }), 'forecast (dashed) + 80% band'),
    el('span', {}, el('b', { class: 'dot', style: { background: '#5EE6C9' } }), 'truth'),
    el('span', {}, el('b', { class: 'dot', style: { background: '#FFB84D' } }), 'truth outside the band')),
  el('div', { class: 'grid-a', style: { marginTop: '10px' } },
    el('div', { class: 'col' }, hideSl, el('div', { class: 'controls' }, fcBtn, revBtn)),
    el('div', { class: 'col' }, el('div', { class: 'stat-row three' }, sWidth, sIn, sMae),
      el('p', { class: 'note small' }, 'Band: how far up or down the model is unsure at the far end. In band: share of the truth inside the band (higher is better). Miss: average gap from the truth (lower is better).'),
      verdict)))));
T.main.append(el('p', { class: 'credit' }, 'Films and viewers are made up: each pretend viewer has a hidden taste and rates the films they happened to watch. Charts: Mauna Loa CO₂ (from NOAA GML, the US National Oceanic and Atmospheric Administration’s Global Monitoring Laboratory) and GISTEMP world temperature (the GISS Surface Temperature analysis from NASA GISS, the Goddard Institute for Space Studies), both public domain via the datasets project on GitHub; airline passengers from Box & Jenkins (1976), via R’s datasets package.'));

/* =====================================================================
   Main loop
   ===================================================================== */
const loop = new Loop(dt => {
  if (trainingRec) { tAcc += dt; while (tAcc >= PACE && trainingRec) { tAcc -= PACE; recEpoch(); } }
  updateView(dt);
  drawMap(mapCv); drawMap(meCv, { zoomMe: true });
  if (fcState === 'training') {
    const t0 = performance.now();
    for (let k = 0; k < 3; k++) { fit.step(); steps++; }
    fc = F.forecast(fit, hide, { paths: 1 }); // mean path only while it learns (cheap)
    if (steps >= 150 || performance.now() - t0 > 30) {
      fc = F.forecast(fit, hide, { paths: 200, seed: 7 }); fcState = 'ready'; fcT = 0; paintFc();
      if (!done(1) && T.stage() === 1) beckon(revBtn);
    }
  } else if (fcState === 'ready') fcT += reduced ? 1 : dt;
  if (revealed) revealT += dt;
  drawFc();
});
document.addEventListener('visibilitychange', () => { if (document.hidden) loop.stop(); else loop.start(); });

// Start: nothing trains until the learner presses ▶ Train; the forecaster shows CO₂ with the last 3 years hidden.
const recChartReady = () => { resetRec(); trainingRec = false; paintRecBtn(); recBtn.classList.add('beckon'); };
recChartReady(); updateView(10); setSeries(); loop.start();
T.onStage(st => { if (st === 1 && fcState === 'idle') beckon(hideSl); });
// When a mission completes, taste-map training pauses so the finished map and picks stay on screen (owner request).
T.onComplete(() => {
  if (!trainingRec) return;
  trainingRec = false; paintRecBtn(); paintRecStats();
  recNote.hidden = false;
}); // updateView(10): the first frame starts already framed, so nothing moves until ▶ Train

// Harmless test hook for automated checks.
window.__rec = {
  get model() { return model; }, get me() { return me; }, mine, rate, R, F,
  get fc() { return fc; }, get fcState() { return fcState; }, get hide() { return hide; },
  setHide(h) { hide = h; hideSl.value = h; clearFc(); }, pick(i) { pickSeg.set(i, true); },
  missionDone: i => done(i),
};
