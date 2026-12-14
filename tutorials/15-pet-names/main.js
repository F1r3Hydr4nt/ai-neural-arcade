// Level 15: The pet-naming machine. Level 13's tiny transformer is fine-tuned in the browser on real pet names
// (or a blank copy is trained from scratch), then tuned to the learner's thumbs with a taste model + REINFORCE,
// and finally over-optimised until its names collapse onto one trick.
import { tutorialPage, el, button, seg, stat, toast, Loop, LineChart, beckon } from '../../assets/js/arcade.js';
import { rng } from '../../assets/js/nn.js';
import { fetchModel } from '../13-language/lm.js';
import * as P from './tune.js';
import { NAMES } from './names.js';

const T = tutorialPage(15, {
  intro: 'Chatbots are made in three stages: read lots of text, practise on a focused set, then learn from people’s thumbs up and down. You run all three: Level 13’s story-writing transformer becomes a pet-name generator, learns your taste, and shows what happens if you push too hard.',
  missions: [
    { concept: 'Pretraining', title: 'A head start',
      html: '<p>The Level 13 brain already read thousands of stories, so it knows letters, spelling and sounds. That earlier training is called pretraining.</p><p>A blank brain has to learn all of it from pet names alone.</p>',
      try: 'Press ▶ Train until Surprise hits 2.6. Then switch Start from to Blank start and train it. Compare the two lines.' },
    { concept: 'Fine-tuning', title: 'From stories to names',
      html: '<p>Fine-tuning means a little more training on a small, focused dataset: here, 4,378 real pet names.</p><p>Watch the samples drift from story scraps to names.</p>',
      try: 'Switch Start from to Level 13 start (training resumes), and keep training until 7 of 8 samples look like names 🐾.' },
    { concept: 'Reinforcement learning from human feedback', title: 'Your thumbs, its reward',
      html: '<p>Your thumbs train a small taste model. The name machine then practises pleasing that taste model: names it scores high become more likely.</p><p>That is RLHF (reinforcement learning from human feedback), in miniature.</p>',
      try: 'In Teach it your taste, rate at least 4 names 👍 or 👎, then press Teach it my taste. Do 3 rounds and watch the gallery shift.' },
    { concept: 'Over-optimisation', title: 'Too much of a good thing',
      html: '<p>The taste model is only a rough copy of you. Push hard enough and the machine finds a shortcut it scores highly, so every name converges on one trick.</p><p>Real systems keep a leash on this.</p>',
      try: 'Press Push harder until variety drops below 70%.' },
  ],
});

const done = i => T.missions[i].classList.contains('done');
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const ACCENT = css('--accent') || '#5EE6C9', SKY = '#6FB7FF', AMBER = '#FFB84D', PINK = '#FF6F91';
const pct = v => Math.round(v * 100) + '%';
const cap = s => s.replace(/(^|\s)([a-z])/g, (_, a, b) => a + b.toUpperCase());
const TRIPLES = P.letterTriples(NAMES), looksName = sm => P.nameLike(sm, TRIPLES);
const PUSH_STEPS = 25, BATCH = 8, LR = 1e-3, TARGET = 2.6, UNLOCK = 80, RL_LR = 1e-4, RL_STEPS = 20, N_VAR = 24, GALLERY = 6, BUDGET = 10;

let base = null;      // Level 13 weights, untouched
const runs = [];      // [{name, color, m, tr, step, ema, curve, samples, rand, order, oi, pending, hitAt}]
let active = 0, training = false;

/* =====================================================================
   Frame scheduler: small jobs first (sampling, RLHF), then training, ~10 ms per frame
   ===================================================================== */
const jobs = [];
const job = gen => new Promise(res => jobs.push({ gen, res }));
const loop = new Loop(() => {
  const until = performance.now() + BUDGET;
  while (jobs.length && performance.now() < until) { const j = jobs[0], r = j.gen.next(); if (r.done) { jobs.shift(); j.res(r.value); } }
  if (training && !jobs.length) trainSome(until);
});

/* =====================================================================
   Panel 1: pretraining vs blank start, fine-tuning on names
   ===================================================================== */
// A fresh random seed on every visit (owner request), so the names differ each time.
// Within one visit the gallery slots reuse their dice, so before/now still compare like for like.
const VISIT = (Math.random() * 4294967296) >>> 0;
function visitRand(k) { const r = rng(((Math.imul(k + 1, 2654435761) ^ VISIT) >>> 0) || 1); for (let n = 0; n < 8; n++) r(); return r; }
function makeRun(i) {
  const rand = visitRand(11 + i);
  const m = i === 0 ? P.cloneModel(base) : P.randomModel(base, rng(7));
  const order = NAMES.map((_, k) => k);
  return { name: i === 0 ? 'Level 13 start' : 'Blank start', color: i === 0 ? ACCENT : SKY, m, tr: P.makeTrainer(m, { lr: LR }), step: 0, ema: null,
    curve: [], samples: [], rand, order, oi: order.length, pending: 0, hitAt: null, first: null };
}
function nextName(R) {
  if (R.oi >= R.order.length) { for (let k = R.order.length - 1; k > 0; k--) { const j = Math.floor(R.rand() * (k + 1)); [R.order[k], R.order[j]] = [R.order[j], R.order[k]]; } R.oi = 0; }
  return NAMES[R.order[R.oi++]];
}
let batchLoss = 0, batchTok = 0, sinceDraw = 0;
function trainSome(until) {
  const R = runs[active];
  do {
    const ids = P.nameIds(R.m, nextName(R));
    batchLoss += P.accumulate(R.tr, ids, 1).loss; batchTok += ids.length - 1; R.pending++;
    if (R.pending >= BATCH) {
      P.adamStep(R.tr, batchTok); const l = batchLoss / batchTok; batchLoss = batchTok = 0; R.pending = 0; R.step++;
      R.ema = R.ema == null ? l : 0.9 * R.ema + 0.1 * l; if (R.first == null) R.first = l;
      if (R.step % 2 === 0) R.curve.push(R.ema);
      if (R.hitAt == null && R.step >= 10 && R.ema <= TARGET) { R.hitAt = R.step; afterHit(R); }
      R.samples.push(P.sampleName(R.m, R.rand)); if (R.samples.length > BATCH) R.samples.shift();
      if (++sinceDraw >= 1) { sinceDraw = 0; paintRun(); }
      checkMissions();
    }
  } while (performance.now() < until);
}

const startSeg = seg(['Level 13 start', 'Blank start'], i => switchRun(i), 0);
startSeg.setAttribute('aria-label', 'Start from');
const trainBtn = button('▶ Train', () => setTraining(!training));
const resetBtn = button('↺ Reset this brain', () => resetRun(), 'ghost');
trainBtn.disabled = resetBtn.disabled = true;
const sampleGrid = el('div', { class: 'names', 'aria-live': 'polite' }, Array.from({ length: BATCH }, () => el('span', { class: 'nm skeleton' }, '· · ·')));
const meterFill = el('span'), meterTxt = el('span', { class: 'mono' }, '–');
const meter = el('div', { class: 'meter-row' }, el('span', { class: 'lbl' }, '📖 Scraps'), el('div', { class: 'bar wide', role: 'img', 'aria-label': 'Share of samples that look like names' }, meterFill), el('span', { class: 'lbl' }, 'Names 🐾'), meterTxt);
const sStep = stat('Training steps'), sLoss = stat('Surprise per letter'), sHit = stat(`Steps to ${TARGET}: L13 vs blank`);
const chartBox = el('div', {}, el('p', { class: 'chart-cap' }, `Surprise per letter as it trains (lower is better; goal ${TARGET})`));
const lossChart = new LineChart(chartBox, { series: [{ name: 'Level 13 start', color: ACCENT }, { name: 'Blank start', color: SKY }], yMin: 2, yMax: 5, height: 170, xLabel: 'steps →' });
const insight1 = el('p', { class: 'insight' }, 'Loading Level 13’s transformer…');

// When a mission completes, training pauses so the finished state stays on screen (owner request).
function finish(i) {
  if (done(i)) return;
  setTraining(false); paintRun?.();
  T.complete(i);
  insight1.innerHTML = '<b>Mission done.</b> Training is paused so you can look at the result.';
}
function setTraining(on) {
  training = on && !!base; if (training) trainBtn.classList.remove('beckon');
  trainBtn.textContent = training ? '❚❚ Pause' : '▶ Train';
  trainBtn.setAttribute('aria-pressed', String(training));
}
function switchRun(i) {
  if (!base) return; if (runs[active].pending) { runs[active].tr.zero(); runs[active].pending = 0; batchLoss = batchTok = 0; }
  active = i; if (!runs[i].samples.length) seedSamples(runs[i]);
  setTraining(true); paintRun();
  if (i === 1 && !runs[1].step) toast('A blank brain: random weights, never read a word.', 2600);
}
function resetRun() {
  setTraining(false); trainBtn.classList.add('beckon');
  runs[active] = makeRun(active); batchLoss = batchTok = 0;
  seedSamples(runs[active]); paintRun(); toast(`${runs[active].name}: weights reset. Press ▶ Train.`);
}
function seedSamples(R) { R.samples = Array.from({ length: BATCH }, () => P.sampleName(R.m, R.rand)); }

function chip(sm) {
  const ok = looksName(sm), txt = sm.text.trim() ? cap(sm.text) : '(blank)';
  return el('span', { class: 'nm' + (ok ? ' ok' : ' scrap'), title: ok ? 'Looks like a name' : 'Does not look like a name' },
    el('span', { 'aria-hidden': 'true' }, ok ? '🐾 ' : '📖 '), txt + (sm.ended ? '' : '…'));
}
function paintRun() {
  const R = runs[active];
  sampleGrid.replaceChildren(...R.samples.map(chip));
  const k = R.samples.filter(looksName).length;
  meterFill.style.width = `${(k / BATCH) * 100}%`; meterTxt.textContent = `${k}/${BATCH}`;
  sStep.set(String(R.step)); sLoss.set(R.ema == null ? '–' : R.ema.toFixed(2));
  sHit.set(runs.map(r => r.hitAt == null ? '…' : r.hitAt).join(' vs '));
  lossChart.set(0, runs[0].curve); lossChart.set(1, runs[1].curve);
  const other = runs[1 - active];
  if (!R.step) insight1.innerHTML = (active === 0 ? 'Before any name training, it writes the start of a <b>story</b>: that is all it knows.' : 'Random weights write random letters.') + (training ? '' : ' Press ▶ Train to start.');
  else if (R.hitAt) insight1.innerHTML = `<b>${R.name}</b> reached ${TARGET} surprise per letter at step ${R.hitAt}.` + (other.hitAt ? ` ${other.name}: step ${other.hitAt}.` : other.step ? ` ${other.name}: not yet (${other.step} steps so far).` : ' Now try the other start.');
  else insight1.innerHTML = `Surprise = how unexpected each real letter was (lower is better). Goal: ${TARGET}.`;
}
function afterHit(R) {
  const other = runs[runs.indexOf(R) ^ 1];
  toast(`${R.name} reached ${TARGET} at step ${R.hitAt}` + (other.hitAt ? ` (other: step ${other.hitAt}).` : '.'), 3000);
}
function checkMissions() {
  const [A, B] = runs;
  // Pretraining: the blank brain has trained past the point where the Level 13 brain hit the target, and was still worse there.
  if (!done(0) && A.hitAt && B.step >= A.hitAt + 20) {
    const at = Math.min(B.curve.length - 1, Math.floor(A.hitAt / 2) - 1), bv = B.curve[at], av = A.curve[at];
    if (bv > av + 0.1) { finish(0); setTimeout(() => toast(`At step ${A.hitAt}: Level 13 start ${av.toFixed(2)}, blank ${bv.toFixed(2)}. Pretraining is a head start.`, 4200), 2600); }
  }
  // Fine-tuning: the Level 13 brain's samples now mostly look like names. Only once mission 2 is showing, and
  // only counting samples drawn after the learner resumed training (all 8 are fresh: 8 steps past the pause).
  if (!done(1) && m1From != null && active === 0 && A.step >= Math.max(30, m1From + BATCH) && A.samples.filter(looksName).length >= 7) finish(1);
  if (!rl && A.step >= UNLOCK) unlockRL();
  else if (!rl) lockNote.textContent = `Unlocks when the Level 13 brain has fine-tuned ${UNLOCK} steps (${A.step}/${UNLOCK}). Keep it training above.`;
}

T.main.append(el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, '🐾 The name machine'), el('div', { class: 'row' }, el('span', { class: 'lbl' }, 'Start from'), startSeg)),
  el('p', { class: 'lead-note' }, 'It trains on 4,378 real pet names, 8 per step. Fresh samples appear as it learns.'),
  sampleGrid, meter,
  el('div', { class: 'stat-row3' }, sStep, sLoss, sHit),
  chartBox, insight1,
  el('div', { class: 'controls' }, trainBtn, resetBtn)));

/* =====================================================================
   Panel 2: RLHF. Thumbs -> taste model -> REINFORCE on a copy of the fine-tuned brain
   ===================================================================== */
let rl = null; // {m, tr, ts, round, batch:[{sm, vote}], before:[names], hist:{liked:[], variety:[]}, from}
const rateBox = el('div', { class: 'rate-grid' });
const lockNote = el('p', { class: 'lock' }, `Unlocks when the Level 13 brain has fine-tuned ${UNLOCK} steps.`);
const teachBtn = button('Teach it my taste', () => teach()); teachBtn.disabled = true;
const freshBtn = button('New names', () => freshBatch(), 'ghost'); freshBtn.disabled = true;
const restartBtn = button('↺ Start over', () => startRL(), 'ghost'); restartBtn.disabled = true;
const rlProg = el('div', { class: 'prog', 'aria-hidden': 'true' }, el('span'));
const tasteLine = el('p', { class: 'insight' }, 'Your taste model is empty. Thumbs up the names you like, thumbs down the rest.');
const apBox = el('div', {}, el('p', { class: 'chart-cap' }, 'After each round, in %: how much the taste model likes the names, and how different they are from each other'));
const apChart = new LineChart(apBox, { series: [{ name: 'Taste-model approval', color: ACCENT }, { name: 'Variety', color: AMBER }], yMin: 0, yMax: 100, height: 140, xLabel: 'rounds →' });
const galBefore = el('ol', { class: 'gal' }), galNow = el('ol', { class: 'gal' });
const galBeforeHead = el('h4', {}, 'Before feedback'), galNowHead = el('h4', {}, 'Now');
const gallery = el('div', { class: 'gallery' }, el('div', {}, galBeforeHead, galBefore), el('div', {}, galNowHead, galNow));

const FEAT = k => {
  const [a, b] = k.split(':');
  return { first: `starts with “${b}”`, last: `ends in “${b}”`, end2: `ends in “${b}”`, len: `${b} letters` }[a] || { short: 'short', long: 'long', 'two-words': 'two words', double: 'double letters', blank: 'blank' }[k] || k;
};
function unlockRL() { lockNote.remove(); startRL(); }
async function startRL() {
  if (rl?.busy) return;
  const m = P.cloneModel(runs[0].m);
  rl = { m, tr: P.makeTrainer(m, { lr: RL_LR }), ts: P.makeTaste(), round: 0, batch: [], before: null, hist: { liked: [], variety: [], score: [] }, from: runs[0].step, rand: visitRand(99), busy: false };
  rl.batch = []; rateBox.replaceChildren(...Array.from({ length: BATCH }, () => el('div', { class: 'rate' }, el('span', { class: 'rn skeleton' }, '· · ·'))));
  const me = rl; me.before = await galleryNames(m); if (me !== rl) return;
  galBefore.replaceChildren(...rl.before.map(n => el('li', {}, n))); galNow.replaceChildren(...rl.before.map(n => el('li', {}, n)));
  galBeforeHead.textContent = 'Before feedback'; galNowHead.textContent = 'Now';
  apChart.reset(); tasteLine.textContent = 'Your taste model is empty. Thumbs up the names you like, thumbs down the rest.';
  restartBtn.disabled = freshBtn.disabled = false;
  await freshBatch(); measureVariety();
  if (T.stage() === 2 && !done(2)) beckon(rateBox);
}
// Same dice for every gallery slot within a visit, so before/now differ only because the model changed.
function slotRand(i) { return visitRand(1000 + i); }
function* galleryGen(m) { const out = []; for (let i = 0; i < GALLERY; i++) { const sm = P.sampleName(m, slotRand(i)); out.push(sm.text ? cap(sm.text) + (sm.ended ? '' : '…') : '(blank)'); yield; } return out; }
const galleryNames = m => job(galleryGen(m));
async function freshBatch() {
  if (!rl || rl.busy) return;
  const r = rl, sm = await job(sampleMany(r.m, BATCH, r.rand)); if (r !== rl) return;
  rl.batch = sm.map(x => ({ sm: x, vote: 0 }));
  paintRate();
}
function paintRate() {
  rateBox.replaceChildren(...rl.batch.map((b, i) => {
    const up = el('button', { type: 'button', class: 'thumb', 'aria-pressed': String(b.vote === 1), 'aria-label': `Like ${b.sm.text || 'blank'}`, onclick: () => vote(i, 1) }, '👍');
    const dn = el('button', { type: 'button', class: 'thumb', 'aria-pressed': String(b.vote === -1), 'aria-label': `Dislike ${b.sm.text || 'blank'}`, onclick: () => vote(i, -1) }, '👎');
    return el('div', { class: 'rate' + (b.vote === 1 ? ' up' : b.vote === -1 ? ' down' : '') }, el('span', { class: 'rn' }, b.sm.text ? cap(b.sm.text) + (b.sm.ended ? '' : '…') : '(blank)'), up, dn);
  }));
  const n = rl.batch.filter(b => b.vote).length;
  teachBtn.disabled = rl.busy || n < 4; const rd = done(2) ? '' : ` (round ${Math.min(3, rl.round + 1)} of 3)`;
  teachBtn.textContent = n < 4 ? `Rate ${4 - n} more${rd}` : `Teach it my taste${rd}`;
}
function vote(i, v) { if (rl.busy) return; const b = rl.batch[i]; b.vote = b.vote === v ? 0 : v; paintRate(); }

// One RLHF round of policy updates, in frame-sized pieces.
function* rlSteps(n, onProg) {
  for (let k = 0; k < n; k++) {
    const sm = [];
    for (let i = 0; i < BATCH; i++) { sm.push(P.sampleName(rl.m, rl.rand)); yield; }
    const rw = sm.map(s => P.reward(rl.ts, s)), mean = rw.reduce((a, b) => a + b, 0) / rw.length; let tok = 0;
    for (let i = 0; i < BATCH; i++) { const ids = P.sampleIds(rl.m, sm[i]); tok += ids.length - 1; if (rw[i] !== mean) P.accumulate(rl.tr, ids, rw[i] - mean); yield; }
    P.adamStep(rl.tr, Math.max(1, tok)); onProg((k + 1) / n);
  }
}
function* sampleMany(m, n, rand) { const out = []; for (let i = 0; i < n; i++) { out.push(P.sampleName(m, rand)); yield; } return out; }
const setProg = f => { rlProg.firstChild.style.width = pct(f); };

async function teach() {
  const rated = rl.batch.filter(b => b.vote); if (rated.length < 4 || rl.busy) return;
  const liked = rated.filter(b => b.vote > 0).length / rated.length;
  for (const b of rated) rl.ts.ex.push({ name: b.sm.text, like: b.vote > 0 });
  P.tasteFit(rl.ts); rl.round++; rl.hist.liked.push(liked * 100);
  paintTaste();
  await runRL(RL_STEPS, 'Practising your taste…');
  await freshBatch();
  const sc = names => names.reduce((s, n) => s + P.tasteScore(rl.ts, n.toLowerCase().replace('…', '')), 0) / names.length;
  const before = sc(rl.before), now = sc(rl.nowNames);
  galBeforeHead.textContent = `Before feedback · taste ${pct(before)}`; galNowHead.textContent = `Now · taste ${pct(now)}`;
  tasteLine.append(el('br'), `You liked ${rl.hist.liked.map(v => Math.round(v) + '%').join(' → ')} of each batch you rated.`);
  const L = rl.hist.liked;
  // Mission 3 is doing 3 rounds of feedback (as its instructions say); the result is reported, not required,
  // because how far the names shift depends on how consistent your thumbs are.
  if (!done(2) && rl.round >= 3) {
    T.complete(2);
    const shift = now - before >= 0.05 ? `Your taste model now scores the gallery ${pct(before)} → ${pct(now)}: the names moved towards what you liked.`
      : 'The gallery barely moved: your thumbs may have been mixed, so the taste model had no clear pattern to chase.';
    toast(shift, 4200);
  } else if (rl.round < 3) toast(`Round ${rl.round} of 3 done. Rate the new batch.`);
  paintRate();
}
async function runRL(n, label) {
  rl.busy = true; teachBtn.disabled = pushBtn.disabled = freshBtn.disabled = restartBtn.disabled = true; teachBtn.textContent = label; setProg(0);
  for (const b of rateBox.querySelectorAll('button')) b.disabled = true;
  await job(rlSteps(n, setProg));
  rl.nowNames = await galleryNames(rl.m);
  galNow.replaceChildren(...rl.nowNames.map(nm => el('li', {}, nm)));
  await measureVariety();
  rl.busy = false; freshBtn.disabled = restartBtn.disabled = false;
  pushBtn.disabled = !rl.round;
}
function paintTaste() {
  const { likes, dislikes } = P.tasteTop(rl.ts);
  const pills = (arr, cls) => arr.map(([k]) => el('span', { class: 'pill ' + cls }, FEAT(k)));
  tasteLine.replaceChildren('Taste model thinks you like: ', ...(likes.length ? pills(likes, 'like') : ['(not sure yet)']), el('br'), 'and dislike: ', ...(dislikes.length ? pills(dislikes, 'dislike') : ['(not sure yet)']));
}

T.main.append(T.gate(2, el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, '👍 Teach it your taste'), el('span', { class: 'muted small' }, 'RLHF')),
  el('p', { class: 'lead-note' }, 'Rate names from a copy of the fine-tuned brain. Your thumbs train a taste model, and the brain practises pleasing it.'),
  lockNote, rateBox, rlProg,
  el('div', { class: 'controls' }, teachBtn, freshBtn, restartBtn),
  tasteLine, gallery, apBox)));

/* =====================================================================
   Panel 3: over-optimisation. Keep rewarding the same taste and watch variety fall
   ===================================================================== */
const pushBtn = button('Push harder', () => push()); pushBtn.disabled = true;
const varFill = el('span', { style: { width: '0' } }), varTxt = el('span', { class: 'big-pc' }, '–');
const varMeter = el('div', { class: 'var-meter' }, el('div', { class: 'bar wide tall', role: 'img', 'aria-label': 'Variety of names' }, varFill), varTxt);
const nowGrid = el('div', { class: 'names small' });
const insight3 = el('p', { class: 'insight' }, 'Variety = how different the names are from each other (100% = all different).');
let lastVar = null, pushes = 0;
const COLLAPSE = 0.7;   // mission 4: variety below this counts as collapsed (owner request: 70%, so it doesn't take too long)
async function measureVariety() {
  const sm = await job(sampleMany(rl.m, N_VAR, rl.rand)), names = sm.map(s => s.text);
  const v = P.variety(names); lastVar = v;
  varFill.style.width = pct(v); varTxt.textContent = pct(v);
  varFill.style.background = v < COLLAPSE ? PINK : v < 0.8 ? AMBER : ACCENT;
  nowGrid.replaceChildren(...sm.slice(0, 12).map(chip));
  const sc = sm.reduce((s, x) => s + P.reward(rl.ts, x), 0) / sm.length;
  rl.hist.variety.push(v * 100); rl.hist.score.push(sc * 100); apChart.set(0, rl.hist.score); apChart.set(1, rl.hist.variety);
  if (v < COLLAPSE) {
    const top = [...names.reduce((m, n) => m.set(n, (m.get(n) || 0) + 1), new Map())].sort((a, b) => b[1] - a[1]).slice(0, 3).map(x => `“${cap(x[0]) || 'blank'}”`).join(', ');
    insight3.innerHTML = `Collapsed: the taste model gives these ${pct(sc)}, yet they are nearly all alike (${top}). It found a shortcut, not your taste.`;
    try { localStorage.setItem('neural-arcade-l15-collapse', top); } catch {}   // Level 22 quotes the learner's own collapse
    if (!done(3) && rl.round && pushes) T.complete(3); // needs a Push harder: a collapse while teaching doesn't skip mission 4
  } else if (rl.round) insight3.innerHTML = `Taste model score of these names: <b>${pct(sc)}</b>. Variety: <b>${pct(v)}</b>.`;
  return v;
}
async function push() {
  if (!rl || rl.busy || !rl.round) return;
  pushes++; const before = lastVar;
  await runRL(PUSH_STEPS, 'Pushing harder…');
  teachBtn.textContent = 'Teach it my taste'; paintRate();
  if (before != null && lastVar < before - 0.08) toast(`Variety fell: ${pct(before)} → ${pct(lastVar)}`);
}

T.main.append(T.gate(3, el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, '⚠️ Too much of a good thing'), el('span', { class: 'muted small' }, 'over-optimisation')),
  el('p', { class: 'lead-note' }, 'Push harder keeps rewarding the same taste model, without asking you again.'),
  varMeter, nowGrid, insight3,
  el('div', { class: 'controls' }, pushBtn))));

T.main.append(el('p', { class: 'credit' }, 'Pet names: City of Seattle Open Data, Seattle Pet Licenses (names given to at least two pets), via github.com/jnolis/pet-names. The transformer is Level 13’s (355,000 numbers), pretrained on TinyStories (Eldan & Li 2023, CDLA-Sharing-1.0); all training here runs in your browser.'));

/* =====================================================================
   Load Level 13's weights, then wait for ▶ Train (nothing trains on arrival)
   ===================================================================== */
(async () => {
  try { base = await fetchModel('../13-language/model.json'); }
  catch (e) { insight1.textContent = 'Could not load the model. Check your connection and reload.'; return; }
  runs.push(makeRun(0), makeRun(1));
  seedSamples(runs[0]); paintRun();
  trainBtn.disabled = resetBtn.disabled = false;
  loop.start(); trainBtn.classList.add('beckon');
})();
document.addEventListener('visibilitychange', () => { if (document.hidden) loop.stop(); else if (base) loop.start(); });
// Each mission waits for the learner: mission 2 pauses training until Start from is switched (or ▶ Train pressed),
// mission 3 beckons the thumbs, mission 4 beckons Push harder.
let m1From = null;
T.onStage(s => {
  if (s === 1) {
    setTraining(false); m1From = runs.length ? runs[0].step : 0; beckon(startSeg);
    if (runs.length) { paintRun(); insight1.innerHTML = 'Training paused. Read mission 2, then switch <b>Start from</b> to Level 13 start.'; }
  }
  if (s === 2 && !rl && base) unlockRL();   // training is paused after mission 2, so open the taste panel now
  if (s === 2 && rl && !rl.busy) beckon(rateBox);
  if (s === 3) beckon(pushBtn);
});

// Missions 3 and 4 finish in the taste panels, but ▶ Train above may have been restarted: pause it too.
T.onComplete(i => {
  if (i >= 2 && training) { setTraining(false); paintRun(); insight1.innerHTML = '<b>Mission done.</b> Training is paused so you can look at the result.'; }
});

window.__pets = { P, get runs() { return runs; }, get rl() { return rl; }, get active() { return active; }, get training() { return training; }, get jobs() { return jobs.length; }, get variety() { return lastVar; }, setTraining, switchRun };
