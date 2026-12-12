// Level 7: Inventing dinosaur names. A next-letter model learns from 1,500 real dinosaur names by
// hiding each next letter and guessing it (self-supervised), then invents names letter by letter.
import { tutorialPage, el, button, slider, stat, seg, makeCanvas, pointerPos, LineChart, Loop, toast, beckon, unbeckon } from '../../assets/js/arcade.js';
import { rng } from '../../assets/js/nn.js';
import { NAMES } from './names.js';
import * as M from './dino.js';

const GOAL = 0.40;            // hit rate on never-seen names for mission 1
const TRAINED = 0.35;         // "trained enough" for the sampling missions
const LR = 0.003, BATCH = 32, MAX_BATCHES = 4000;
const SAFE_T = 0.5, WILD_T = 1.5;

const T = tutorialPage(7, {
  intro: 'Nobody labels anything here. A tiny network reads 1,500 real dinosaur names, plays “guess the next letter” with itself, then makes up new names.',
  setup: {
    why: 'Levels 5 and 6 found patterns in data that had no labels. This level goes one step further: the model <b>makes something new</b>. It is the same trick big chatbots use, shrunk down to single letters.',
    steps: [
      ['Turn names into quizzes.', 'Every real name hides its own answers. After “T R I C” comes “E”. So each letter becomes a question, and nobody has to write the answers.'],
      ['Guess, check, adjust.', 'The model sees the last 4 letters and guesses the next one. Each wrong guess nudges its weights. Watch the hit rate climb on names it never studied.'],
      ['Roll the dice.', 'To invent a name, it scores every letter, picks one at random (likely letters more often), adds it, and repeats until it picks “end”.'],
      ['Turn the heat dial.', 'Temperature changes how bold those dice rolls are, from safe and samey to wild and unsayable.'],
    ],
    note: 'Why it matters: “predict the next piece, then sample” is how text generators work. Chatbots do the same thing with whole words instead of letters.',
  },
  missions: [
    { concept: 'Self-supervised learning', title: 'The data marks its own homework',
      html: '<p>The model guesses the next letter of a real name from the 4 letters before, then checks the real letter. The name itself holds the answer, so no one has to label anything.</p><p>That is <b>self-supervised learning</b>.</p>',
      try: `Press ▶ Train and keep going until it guesses ${Math.round(GOAL * 100)}% of next letters right in names it never studied.` },
    { concept: 'Generation by sampling', title: 'Roll the letter dice',
      html: '<p>To invent a name, the model scores every possible next letter. It then <b>samples</b>: it picks at random, with likelier letters picked more often.</p><p>The bars show those chances. You can tap a bar to pick a letter yourself.</p>',
      try: 'Press ✨ Invent a name until you have 3 brand-new, sayable names.' },
    { concept: 'Temperature', title: 'Turn up the heat',
      html: '<p><b>Temperature</b> reshapes the chances before the dice roll. Low makes the favourite letter win almost every time: safe but samey. High flattens the bars: wild and unpronounceable.</p>',
      try: `Set the Temperature slider to ${SAFE_T} or below and press “Invent 10”. Then do it again at ${WILD_T} or above.` },
  ],
});

const done = i => T.missions[i].classList.contains('done');
const pct = v => Math.round(v * 100) + '%';
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#5EE6C9';
const REAL = new Set(NAMES);
M.setRealNames(NAMES);

/* ---------- Data and model ---------- */
const { train: TRAIN, held: HELD } = M.splitNames(NAMES);
const EX = M.examplesOf(TRAIN), HEX = M.examplesOf(HELD);
let seed = 1, net, trainer;
let training = false, speed = 0, batchAcc = 0;
let hit = null, loss = Math.log(M.V), best = 0, evalPos = 0, evalAcc = { loss: 0, hit: 0 }, evalDirty = true;
const chartPts = [];
const sampR = rng(11);

/* =====================================================================
   Panel 1: guess the next letter (training)
   ===================================================================== */
const tiles = el('div', { class: 'tiles', role: 'img', 'aria-label': 'A real dinosaur name, one tile per letter. The highlighted tiles are what the model sees; the grey tile is the next letter it must guess. Green: guessed right. Pink: guessed wrong.' });
const realNameEl = el('p', { class: 'real-name' });
const invTiles = el('div', { class: 'tiles', role: 'img', 'aria-label': 'The model’s own invention, from the same first letter: each new letter is its own guess.' });
const realHead = el('div', { class: 'row-head' }, el('span', { class: 'k' }, 'Real name'), el('span', { class: 'score' }));
const invHead = el('div', { class: 'row-head' }, el('span', { class: 'k' }, 'Its turn: same first letter'), el('span', { class: 'score' }));
const invRow = el('div', { class: 'inv-row' }, invHead, invTiles);
const seesLine = el('span', { class: 'mono' });
const guessesBox = el('div', { class: 'guesses', 'aria-live': 'off' });
const verdict = el('p', { class: 'verdict', 'aria-live': 'polite' });
const sStudied = stat('Studied', '0'), sHit = stat('Hit rate', '–'), sChoose = stat('Choices', '27 / 27');
sStudied.title = 'How many letter quizzes the model has practised on so far.';
sHit.title = 'How often its top guess is the real next letter, on 152 names it never trains on.';
sChoose.title = 'On average, how many letters it is still torn between (27 of 27 = no idea).';
const trainBtn = button('▶ Train', () => (training ? stopTrain() : startTrain()));
const stepBtn = button('Step', () => { stopTrain(); trainSteps(1); }, 'ghost');
const resetBtn = button('Reset', () => { stopTrain(); resetModel(); beckon(trainBtn); verdict.textContent = 'Press ▶ Train to start the quiz.'; toast('Fresh model: it knows nothing again. Press ▶ Train'); }, 'ghost');
const SPEEDS = ['×1', '×5', 'Max'];
const speedSeg = seg(SPEEDS, i => { speed = i; }, 0);
speedSeg.setAttribute('aria-label', 'Training speed');
const chartBox = el('div');

T.main.append(el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'Guess the next letter'), el('span', { class: 'pill' }, `${NAMES.length.toLocaleString('en')} real names · no labels`)),
  el('div', { class: 'grid-2' },
    el('div', { class: 'col' },
      el('div', { class: 'quiz' }, realHead, realNameEl, tiles, invRow,
        el('div', { class: 'qline' }, el('span', { class: 'k' }, 'Sees'), seesLine, el('span', { class: 'k' }, 'Guesses'), guessesBox),
        verdict),
      el('p', { class: 'note', style: { margin: 0 } }, 'Each name becomes a quiz: one question per letter, answer included. Then the model takes its own turn: it starts from the same first letter and keeps adding its own guesses until it guesses “end”. Guessing and inventing are the same skill. It studies 1,372 names; 152 are kept back to test it.')),
    el('div', { class: 'col' },
      el('div', { class: 'stat-row' }, sStudied, sHit, sChoose),
      el('p', { class: 'stat-help' }, el('b', {}, 'Hit rate'), ': top guess right on names it never studied (higher is better). ', el('b', {}, 'Choices'), ': letters it is still torn between, out of 27 (lower is better).'),
      el('div', { class: 'controls' }, trainBtn, stepBtn, resetBtn),
      el('div', { class: 'speed' }, 'Speed', speedSeg),
      el('div', { class: 'chart-head' }, el('h3', {}, 'Next letters guessed right'), el('span', { class: 'muted small' }, `% right on names it never studied · higher is better · goal ${pct(GOAL)}`)),
      chartBox))));
const chart = new LineChart(chartBox, { series: [{ name: 'hit rate %', color: accent }, { name: `goal ${pct(GOAL)}`, color: '#8D90B8' }], yMin: 0, yMax: 60, height: 140, maxPoints: 200 });

/* ---------- The quiz strip ---------- */
// Each round: quiz the model on a random real name (it guesses every next letter, then sees the real one),
// then let it invent a name from the same first letter using its own guesses. The strip plays while training
// runs; ×1 is a readable pace, ×5 and Max play faster. Training itself runs at the speed setting regardless.
const QUIZ_NAMES = TRAIN.filter(n => n.length >= 5 && n.length <= 12);
const quizR = rng(Date.now() % 100000), stripR = rng(17);
const INV_T = 0.8;  // temperature for the strip's inventions: the "careful" setting, mostly sayable
let quiz = null, drain = false, goalPaused = false; // goalPaused: this model has already stopped once at the hit-rate goal
const pace = () => { const k = reduced ? 1.5 : 1; return { per: [0.7, 0.3, 0.14][speed] * k, hold: [1.8, 0.9, 0.5][speed] * k }; };
function nextQuizName() {
  quiz = { mode: 'quiz', name: QUIZ_NAMES[Math.floor(quizR() * QUIZ_NAMES.length)], pos: 0, phase: 0, t: 0, res: [], inv: '', invPos: 1, invPick: -1, p: null };
}
function guessRows(p, mark) {
  const top = p.map((v, k) => [v, k]).sort((a, b) => b[0] - a[0]).slice(0, 3);
  guessesBox.replaceChildren(...top.map(([v, k], j) => el('div', { class: 'g' + (j ? '' : ' top') + (k === mark ? ' pick' : '') },
    el('span', {}, k ? M.VOCAB[k].toUpperCase() : 'end'),
    el('span', { class: 'gt' }, el('span', { class: 'gf', style: { width: `${Math.round(v * 100)}%` } })),
    el('span', { class: 'gv' }, pct(v)))));
  return top;
}
function seesText(prefix) {
  const ctx = M.ctxOf(prefix);
  seesLine.textContent = ctx.map(k => (k ? M.VOCAB[k].toUpperCase() : '·')).join(' ') + (prefix.length < M.CTX ? '  (· = start)' : '');
  return ctx;
}
function tile(ch, cls, txt) { return el('span', { class: 'tile' + (ch === '.' ? ' end' : '') + cls }, txt ?? (ch === '.' ? 'end' : ch)); }
function paintRealRow() {
  const { name, pos, phase, res, mode } = quiz, seq = [...name, '.'], quizzing = mode === 'quiz';
  const ctxStart = Math.max(0, pos - M.CTX);
  tiles.replaceChildren(...seq.map((ch, i) => {
    if (i < res.length && !(quizzing && i === pos)) return tile(ch, (res[i] ? ' ok' : ' bad') + (quizzing && i >= ctxStart && i < pos ? ' seen' : ''));
    if (!quizzing) return tile(ch, '');
    if (i === pos) return phase === 0 ? tile(ch, ' hide', '?') : tile(ch, quiz.ok ? ' ok' : ' bad');
    return tile(ch, '', '');
  }));
  const right = res.filter(Boolean).length;
  realNameEl.textContent = M.cap(name);
  realHead.lastChild.textContent = res.length ? `${right} of ${res.length} letters guessed` : '';
}
function paintInvRow() {
  const { inv, mode } = quiz, inviting = mode === 'invent', fin = mode === 'hold';
  invRow.classList.toggle('on', inviting || fin);
  if (!inviting && !fin) { invTiles.replaceChildren(); invHead.lastChild.textContent = ''; return; }
  const ctxStart = Math.max(0, inv.length - M.CTX);
  const cells = [...inv].map((ch, i) => tile(ch, (i === 0 ? ' given' : ' mine') + (inviting && i >= ctxStart ? ' seen' : '')));
  if (inviting) cells.push(quiz.phase === 0 ? tile('?', ' hide', '?') : tile(quiz.invPick === M.END ? '.' : M.VOCAB[quiz.invPick], ' mine pick'));
  else cells.push(tile('.', ' mine'));
  invTiles.replaceChildren(...cells);
  invHead.lastChild.textContent = fin ? (REAL.has(inv) ? 'a real one!' : M.looksWeird(inv) ? 'hard to say' : 'brand new') : '';
}
function paintQuiz() {
  if (!quiz) return;
  paintRealRow(); paintInvRow();
  const { mode, phase } = quiz;
  if (mode === 'quiz') {
    const seq = [...quiz.name, '.'], ctx = seesText(quiz.name.slice(0, quiz.pos));
    const p = M.nextProbs(net, ctx, 1), real = M.VOCAB.indexOf(seq[quiz.pos]);
    const top = guessRows(p, phase ? real : -1);
    quiz.ok = top[0][1] === real;
    const ans = seq[quiz.pos] === '.' ? 'the end of the name' : `“${seq[quiz.pos].toUpperCase()}”`;
    verdict.className = 'verdict' + (phase ? (quiz.ok ? ' ok' : ' bad') : '');
    verdict.textContent = phase ? (quiz.ok ? `✓ Right! The name says ${ans}.` : `✗ The name says ${ans}. That mistake nudges the weights.`) : 'Guess the next letter: what comes next?';
  } else if (mode === 'invent') {
    const ctx = seesText(quiz.inv), p = quiz.p || (quiz.p = invProbs());
    guessRows(p, phase ? quiz.invPick : -1);
    verdict.className = 'verdict';
    verdict.textContent = phase ? `It rolls the dice and picks ${quiz.invPick === M.END ? '“end”' : `“${M.VOCAB[quiz.invPick].toUpperCase()}”`} (${pct(p[quiz.invPick])}).` : `Its own guess this time: what comes after “${M.cap(quiz.inv)}”?`;
  } else {
    const s = quiz.inv, tag = REAL.has(s) ? ' That one is a real dinosaur!' : M.looksWeird(s) ? ' Hard to say: it needs more training.' : ' Brand new.';
    verdict.className = 'verdict' + (REAL.has(s) || M.looksWeird(s) ? '' : ' ok');
    verdict.textContent = `It invented “${M.cap(s)}” from “${s[0].toUpperCase()}”, one guess at a time.${tag}`;
  }
}
// The strip's inventions are at least 3 letters long: "end" is off the table for the first two picks.
function invProbs() {
  const p = M.nextProbs(net, M.ctxOf(quiz.inv), INV_T);
  if (quiz.inv.length >= 3) return p;
  const rest = 1 - p[M.END] || 1; return p.map((v, k) => (k === M.END ? 0 : v / rest));
}
function finishInvention() {
  quiz.mode = 'hold'; quiz.t = 0;
  const s = quiz.inv;
  if (!sawSaurus && trainer.seen > 0 && /saurus$/.test(s) && s.length > 6) { sawSaurus = true; toast('It invented “…saurus” on its own. Nobody told it that rule!', 3200); }
}
function tickQuiz(dt) {
  if (!quiz) nextQuizName();
  const { per, hold } = pace();
  quiz.t += dt;
  if (quiz.mode === 'hold') {
    if (quiz.t <= hold) return;
    if (drain && !training) { drain = false; verdict.className = 'verdict'; verdict.textContent = PAUSED_MSG; return; }
    nextQuizName(); paintQuiz(); return;
  }
  if (quiz.phase === 0 && quiz.t > per * 0.55) {
    quiz.phase = 1;
    if (quiz.mode === 'invent') { const p = quiz.p || invProbs(); quiz.p = p; quiz.invPick = quiz.inv.length >= 13 ? M.END : M.pick(p, stripR); }
    paintQuiz(); return;
  }
  if (quiz.t <= per) return;
  quiz.t = 0; quiz.phase = 0;
  if (quiz.mode === 'quiz') {
    quiz.res.push(quiz.ok); quiz.pos++;
    if (quiz.pos > quiz.name.length) { quiz.mode = 'turn'; }
  } else if (quiz.mode === 'invent') {
    if (quiz.invPick === M.END) { quiz.p = null; finishInvention(); paintQuiz(); return; }
    quiz.inv += M.VOCAB[quiz.invPick]; quiz.p = null; quiz.invPick = -1;
  }
  if (quiz.mode === 'turn') { quiz.mode = 'invent'; quiz.inv = quiz.name[0]; quiz.t = -hold * 0.6; } // a beat to read the score first
  paintQuiz();
}

/* ---------- Training ---------- */
function resetModel() {
  net = M.makeModel(seed++); trainer = M.makeTrainer(net, EX, seed, { lr: LR, batch: BATCH });
  hit = null; loss = Math.log(M.V); evalPos = 0; evalAcc = { loss: 0, hit: 0 }; evalDirty = true;
  chartPts.length = 0; chart.reset();
  sStudied.set('0'); sHit.set('–'); sChoose.set('27 / 27'); sHit.classList.remove('hot');
  drain = false; goalPaused = false; nextQuizName(); paintBars(); paintQuiz();
}
function trainSteps(n) {
  for (let i = 0; i < n; i++) M.trainBatch(trainer);
  evalDirty = true;
  sStudied.set(trainer.seen.toLocaleString('en'));
}
function startTrain() { drain = false; unbeckon(trainBtn); if (trainer.seen >= MAX_BATCHES * BATCH) resetModel(); training = true; trainBtn.textContent = '⏸ Pause'; trainBtn.classList.add('active'); }
function stopTrain() { training = false; trainBtn.textContent = '▶ Train'; trainBtn.classList.remove('active'); }

// Hit rate on the held-back names, a slice per frame so it never janks.
function evalChunk(deadline) {
  if (!evalDirty && evalPos === 0) return;
  if (evalPos === 0) { evalAcc = { loss: 0, hit: 0 }; evalDirty = false; }
  const sub = M.evaluate; // reuse the same maths on a slice
  while (evalPos < HEX.length && performance.now() < deadline) {
    const end = Math.min(HEX.length, evalPos + 60), r = sub(net, HEX.slice(evalPos, end)), n = end - evalPos;
    evalAcc.loss += r.loss * n; evalAcc.hit += r.hit * n; evalPos = end;
  }
  if (evalPos >= HEX.length) {
    evalPos = 0; hit = evalAcc.hit / HEX.length; loss = evalAcc.loss / HEX.length;
    sHit.set(pct(hit)); sChoose.set(`${Math.exp(loss).toFixed(1)} / 27`);
    chartPts.push(hit * 100); chart.set(0, chartPts); chart.set(1, chartPts.map(() => GOAL * 100));
    if (hit >= GOAL && !done(0)) {
      sHit.classList.add('hot');
      toast(`${pct(hit)} of next letters guessed right, in names it never saw. It learned from the names alone!`, 3600);
      T.complete(0);
    } else if (hit >= GOAL && training && !goalPaused) { // mission already done (a replay): still stop at the goal
      goalPaused = true; stopTrain(); sHit.classList.add('hot');
      verdict.className = 'verdict ok'; verdict.textContent = `Goal reached: ${pct(hit)} of next letters guessed right. Training is paused. Press ▶ Train to teach it more.`;
      toast(`Goal reached: ${pct(hit)}. Training paused.`, 2400);
    } else if (hit > best + 0.03 && hit >= 0.3 && trainer.seen > 0) toast(`New best: ${pct(hit)} of next letters guessed right.`, 1800);
    if (hit > best) best = Math.max(best, hit);
  }
}

let sawSaurus = false;

/* =====================================================================
   Panel 2: invent names (sampling and temperature)
   ===================================================================== */
const BW = 372, BH = 180, PAD = { l: 6, r: 6, t: 32, b: 26 }, bw = (BW - PAD.l - PAD.r) / M.V;
const barsCv = makeCanvas(BW, BH, { role: 'img', 'aria-label': 'Bar chart of the chance of each next letter, a to z, plus the end of the name. Tap a bar to pick that letter.' });
const made = el('p', { class: 'made', 'aria-live': 'polite' });
const madeTag = el('p', { class: 'made-tag' });
const tempS = slider({ label: 'Temperature', min: 0.1, max: 2.5, step: 0.05, value: 0.8, format: v => `${v.toFixed(2)} · ${zoneName(v)}`, oninput: () => { paintBars(); } });
const zoneNote = el('p', { class: 'zone', 'aria-live': 'polite' });
const inventBtn = button('✨ Invent a name', () => { startName(true); });
const letterBtn = button('Next letter', () => { if (gen.done) startName(false); gen.auto = false; if (!gen.flash) stepLetter(); }, 'ghost');
const batchBtn = button('Invent 10', () => inventBatch(), 'ghost');
const chips = el('div', { class: 'chips', 'aria-live': 'polite' });
const chipsHead = el('span', {}, 'Your inventions');
const summary = el('p', { class: 'summary', 'aria-live': 'polite' });
const newCount = el('span', { class: 'muted' }, 'brand-new & sayable: 0/3');

T.main.append(T.gate(1, el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'Invent a name'), el('span', { class: 'pill' }, 'one letter at a time')),
  el('div', { class: 'grid-2' },
    el('div', { class: 'col' },
      made, madeTag,
      el('div', { class: 'stage bars-stage' }, barsCv),
      el('p', { class: 'hint' }, 'Chance (%) of each next letter. Tallest bar = its favourite; pink “■” ends the name. Tap a bar to choose it yourself.')),
    el('div', { class: 'col' },
      el('div', { class: 'controls' }, inventBtn, letterBtn, T.gate(2, batchBtn)),
      T.gate(2, tempS), T.gate(2, el('p', { class: 'hint' }, 'Left: the favourite letter almost always wins (safe, samey). Right: the bars even out (wild). Watch the bars change as you slide.')), T.gate(2, zoneNote),
      el('div', { class: 'chips-head' }, chipsHead, newCount),
      chips, summary)))));
T.main.append(el('p', { class: 'credit' }, `Names: ${NAMES.length.toLocaleString('en')} dinosaur genus names (scientific names, public facts), from the list used in many character-level language-model exercises. Model: last 4 letters (one-hot) → 64 tanh units → 27 scores, trained with Adam in your browser.`));

function zoneName(v) { return v <= SAFE_T ? 'safe' : v >= WILD_T ? 'wild' : v < 0.85 ? 'careful' : v <= 1.15 ? 'as learned' : 'adventurous'; }

let gen = { s: '', done: true, auto: false, flash: 0, chosen: -1, p: null, wait: 0 };
let collection = [], sayable = new Set(), batches = { safe: false, wild: false };

function curProbs() { return M.nextProbs(net, M.ctxOf(gen.done ? '' : gen.s), tempS.value); }
function paintMade() {
  made.classList.toggle('fin', gen.done && gen.s.length > 0);
  made.replaceChildren(M.cap(gen.s), el('span', { class: 'cur', 'aria-hidden': 'true' }));
}
function startName(auto) { gen = { s: '', done: false, auto, flash: 0, chosen: -1, p: null, wait: auto ? 0.25 : 0 }; madeTag.textContent = 'Rolling the letter dice…'; paintMade(); paintBars(); }
function stepLetter(forced) {
  const p = curProbs(), k = forced ?? M.pick(p, sampR);
  gen.p = p; gen.chosen = k; gen.flash = reduced ? 0.15 : 0.25;
  if (k === M.END || gen.s.length >= 24) finishName();
  else { gen.s += M.VOCAB[k]; paintMade(); }
  paintBars();
}
function finishName() {
  gen.done = true; gen.auto = false; paintMade();
  const s = gen.s, kind = classify(s, collection.map(c => c.s));
  madeTag.textContent = s.length < 3 ? 'Too short to count. Try again!' : { new: '✓ Brand new and sayable!', real: '🦖 That one is a real dinosaur!', weird: '?! Hard to say out loud.', rep: 'Already invented that one.' }[kind];
  collection.unshift({ s, kind }); collection = collection.slice(0, 14);
  if (kind === 'new' && s.length >= 4) sayable.add(s);
  paintChips('Your inventions'); summary.textContent = '';
  newCount.textContent = `brand-new & sayable: ${Math.min(3, sayable.size)}/3`;
  if (!done(1) && sayable.size >= 3) {
    toast(`3 new dinosaurs: ${[...sayable].slice(0, 3).map(M.cap).join(', ')}. Each letter was a dice roll!`, 3800);
    T.complete(1);
  } else if (kind === 'new' && sayable.size < 3) toast(`${M.cap(s)}: brand new! ${3 - sayable.size} more to go.`, 1600);
  else if (kind === 'weird' && (hit ?? 0) < TRAINED && !done(1)) toast('Gibberish? Train the model more in the panel above.', 2400);
}
function classify(s, before) {
  if (REAL.has(s)) return 'real';
  if (before.includes(s)) return 'rep';
  if (M.looksWeird(s)) return 'weird';
  return 'new';
}
const TAG = { new: 'new', real: 'real', weird: 'weird', rep: 'repeat' };
function paintChips(head) {
  chipsHead.textContent = head;
  chips.replaceChildren(...collection.map(c => el('span', { class: 'chip ' + c.kind }, M.cap(c.s) || '(empty)', el('i', {}, TAG[c.kind]))));
}
function inventBatch() {
  const t = tempS.value, out = [];
  for (let i = 0; i < 10; i++) { const s = M.sample(net, t, sampR); out.push({ s, kind: classify(s, out.map(o => o.s)) }); }
  collection = out;
  paintChips(`10 names at temperature ${t.toFixed(2)}`);
  const c = k => out.filter(o => o.kind === k).length;
  const same = M.commonEnding(out.map(o => o.s));
  summary.textContent = `${c('new')} new & sayable · ${c('real')} copied real names · ${c('rep')} repeats · ${c('weird')} hard to say` + (same.count >= 2 ? ` · ${same.count} end in “-${same.end}”` : '');
  out.filter(o => o.kind === 'new' && o.s.length >= 4).forEach(o => sayable.add(o.s));
  newCount.textContent = `brand-new & sayable: ${Math.min(3, sayable.size)}/3`;
  if ((hit ?? 0) < TRAINED) { toast(`Train the model first (to ${pct(TRAINED)} hit rate): untrained, every temperature is gibberish.`, 3200); paintZone(); return; }
  if (t <= SAFE_T && !batches.safe) { batches.safe = true; toast(`Safe and samey: ${same.count >= 3 ? `${same.count} of 10 end in “-${same.end}”` : `${c('rep') + c('real')} of 10 are repeats or copies`}. Now try ${WILD_T}+!`, 3400); }
  else if (t >= WILD_T && !batches.wild) { batches.wild = true; toast(`Wild: ${c('weird')} of 10 are hard to say. Now try ${SAFE_T} or lower!`, 3400); }
  paintZone();
  if (!done(2) && batches.safe && batches.wild) {
    setTimeout(() => toast('Temperature trades safe for surprising. Around 0.7–1 gives the best new names.', 4000), 2600);
    T.complete(2);
  }
}
function paintZone() {
  zoneNote.textContent = `${batches.safe ? '✓' : '○'} batch at ${SAFE_T} or below   ${batches.wild ? '✓' : '○'} batch at ${WILD_T} or above`;
}

function paintBars() {
  if (!net) return;
  const g = barsCv.ctx, H = BH - PAD.t - PAD.b;
  const flashing = gen.flash > 0 && gen.p;
  const p = flashing ? gen.p : curProbs();
  const top = Math.max(...p);
  const scale = Math.max(0.25, top);           // auto-zoom a little so small chances stay visible
  g.fillStyle = '#0a0c1c'; g.fillRect(0, 0, BW, BH);
  g.strokeStyle = 'rgba(255,255,255,.07)'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(PAD.l, PAD.t + H + .5); g.lineTo(BW - PAD.r, PAD.t + H + .5); g.stroke();
  g.textAlign = 'center';
  for (let k = 0; k < M.V; k++) {
    const x = PAD.l + k * bw, h = Math.max(1, H * p[k] / scale), y = PAD.t + H - h;
    const chosen = flashing && k === gen.chosen;
    g.fillStyle = chosen ? '#F6F1E7' : k === M.END ? '#FF6F91' : p[k] === top ? accent : '#6FB7FF';
    g.globalAlpha = chosen || !flashing ? 1 : 0.45;
    g.beginPath(); g.roundRect ? g.roundRect(x + 1.5, y, bw - 3, h, [3, 3, 0, 0]) : g.rect(x + 1.5, y, bw - 3, h); g.fill();
    g.globalAlpha = 1;
    g.fillStyle = chosen ? '#F6F1E7' : '#C9CBE0'; g.font = (chosen ? '800 ' : '600 ') + '12px "JetBrains Mono", monospace'; g.textBaseline = 'top';
    g.fillText(k === M.END ? '■' : M.VOCAB[k], x + bw / 2, PAD.t + H + 6);
    if (p[k] >= 0.07) { g.font = '600 11px "JetBrains Mono", monospace'; g.textBaseline = 'bottom'; g.fillStyle = '#C9CBE0'; g.fillText(Math.round(p[k] * 100), x + bw / 2, y - 2); }
  }
  g.textAlign = 'left'; g.textBaseline = 'top'; g.font = '700 12px "Nunito Sans", sans-serif'; g.fillStyle = '#8D90B8';
  const sofar = gen.done ? '' : M.cap(gen.s);
  g.fillText(flashing ? `rolled: ${gen.chosen === M.END ? 'end' : M.VOCAB[gen.chosen].toUpperCase()}` : sofar ? `chance of the next letter after “${sofar}” (%)` : 'chance of the first letter (%)', PAD.l + 2, 6);
}
barsCv.addEventListener('pointerdown', e => {
  if (!net) return;
  const { x } = pointerPos(barsCv, e), k = Math.floor((x - PAD.l) / bw);
  if (k < 0 || k >= M.V) return;
  if (gen.done) { if (k === M.END) return; startName(false); }
  gen.auto = false; stepLetter(k);
});

/* ---------- Loop ---------- */
const loop = new Loop(dt => {
  const t0 = performance.now();
  if (training) {
    if (speed === 2) { while (performance.now() - t0 < 8) trainSteps(1); }
    else {
      batchAcc += dt * (speed === 0 ? 6 : 30); // ×1 is slow enough to watch a few quiz rounds before mission 1 is done
      const n = Math.floor(batchAcc); batchAcc -= n; if (n) trainSteps(n);
    }
    if (trainer.seen >= MAX_BATCHES * BATCH) { stopTrain(); toast(`Training finished: ${hit != null ? pct(hit) : ''} hit rate. Reset to start over.`, 2600); }
  }
  evalChunk(performance.now() + 4);
  if (training || drain) tickQuiz(dt);   // the quiz strip plays while the model trains (and finishes its round after a mission pause)
  if (gen.flash > 0) { gen.flash -= dt; if (gen.flash <= 0) { gen.flash = 0; paintBars(); } }
  else if (gen.auto && !gen.done) { gen.wait -= dt; if (gen.wait <= 0) { gen.wait = reduced ? 0.08 : 0.12; stepLetter(); } }
  else if (training) paintBars();   // weights are changing: keep the bars live
});

/* ---------- Go ---------- */
resetModel(); paintZone(); paintMade();
madeTag.textContent = 'Press “Invent a name” to watch one appear.';
loop.start();
beckon(trainBtn); // no auto-start: the learner presses Train to begin mission 1
verdict.textContent = 'Press ▶ Train to start the quiz.';
// Missions 2 and 3 start with the learner's own press: training pauses so the bars hold still while they read.
T.onStage(st => {
  if (st === 1) {
    if (training) { stopTrain(); verdict.textContent = 'Training paused. Press ▶ Train any time to teach it more.'; }
    if ((hit ?? 0) < TRAINED) return;   // a returning learner's fresh model: ▶ Train (still pulsing) comes first
    unbeckon(trainBtn); beckon(inventBtn);
    madeTag.textContent = 'Press ✨ Invent a name to roll the first letter.';
  }
  if (st === 2) { if (training) stopTrain(); unbeckon(inventBtn); if ((hit ?? 0) < TRAINED) return; beckon(tempS); zoneNote.textContent = `Drag the Temperature slider to ${SAFE_T} or below, then press Invent 10.`; }
});
// Pause on mission complete (owner request): training stops so the finished result stays on screen.
const PAUSED_MSG = 'Mission done. Training is paused so you can see the result. Press ▶ Train to teach it more.';
T.onComplete(() => {
  if (!training) return;
  stopTrain(); goalPaused = true; // everything stops at once, the strip included (owner request)
  verdict.className = 'verdict ok'; verdict.textContent = PAUSED_MSG;
});
document.addEventListener('visibilitychange', () => { if (document.hidden) loop.stop(); else loop.start(); });

window.__dino = {
  get hit() { return hit; }, get seen() { return trainer.seen; }, get training() { return training; },
  get sayable() { return [...sayable]; }, get batches() { return { ...batches }; }, setSpeed: i => speedSeg.set(i, true),
};
