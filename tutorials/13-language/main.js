// Level 13: Language. Three small language machines: a review reader that learns in the browser,
// a map of word meanings (GloVe vectors) for analogies, and a tiny character-level transformer
// (trained offline on simple children's stories) that writes, shows its attention, and fails at common sense.
import { tutorialPage, el, button, seg, stat, LineChart, Loop, toast, beckon, unbeckon } from '../../assets/js/arcade.js';
import { rng } from '../../assets/js/nn.js';
import { REVIEWS } from './reviews.js';
import { WORDS as ALL_WORDS, VEC as ALL_VEC } from './words.js';
// The word map shows 4 of the 10 word sets in words.js (owner request: fewer sets, so the map is readable):
// people, places, sizes & speeds and actions, with small families that make clean analogies (44 words).
const MAP_WORDS = new Set('man,woman,king,queen,boy,girl,father,mother,son,daughter,france,paris,italy,rome,japan,tokyo,germany,berlin,spain,madrid,england,london,china,beijing,big,bigger,small,smaller,fast,faster,good,better,bad,worse,walk,walked,swim,swam,go,went,eat,ate,fly,flew'.split(','));
const keepIdx = ALL_WORDS.map((w, i) => i).filter(i => MAP_WORDS.has(ALL_WORDS[i].w));
const WORDS = keepIdx.map(i => ALL_WORDS[i]), VEC = keepIdx.map(i => ALL_VEC[i]);
import * as LM from './lm.js';

const T = tutorialPage(13, {
  intro: 'Computers work best with numbers, so before a machine can read, each word, or even each letter, is given its own list of numbers which represent it. Here are three machines built on this idea: a review reader that learns a score for each word it encounters, a map that places words by meaning, and a tiny transformer that writes stories letter by letter. Then you quiz the transformer on what it really knows.',
  missions: [
    { concept: 'Language comprehension', title: 'Read the mood',
      html: '<p>The review reader studied 2,700 real one-line reviews. Every word got a push: mint words push towards happy, pink words towards grumpy.</p><p>It adds up the pushes and swings the meter.</p>',
      try: 'Press ▶ Train, then type a review that scores 85%+ positive, then one that scores 15% or less.' },
    { concept: 'Word embeddings and analogical reasoning', title: 'Meaning has a direction',
      html: '<p>Each word is a list of 50 numbers, learned from how words are used in billions of sentences. Similar words sit close together.</p><p>The step from <i>man</i> to <i>king</i> is a direction. Take the same step from <i>woman</i> and you land near <i>queen</i>.</p>',
      try: 'Tap words on the Word map for A, B and C (or tap a starter pair), then your answer for D. Find 2 analogies the network agrees with.' },
    { concept: 'Transformers and attention', title: 'Who is it looking at?',
      html: '<p>A transformer looks back at every earlier letter at once. <b>Attention</b> decides how much each one matters right now.</p><p>Lines show which earlier words a word draws on. Different layers and heads look for different things.</p>',
      try: 'Tap 3 different words in the Tiny transformer’s story to see what they look back at.' },
    { concept: 'Language generation', title: 'One letter at a time',
      html: '<p>To write, the transformer scores every possible next letter, picks one, then feeds it back in and goes again.</p><p>Nobody wrote its stories. It learned from 20,000 simple stories which letters tend to come next.</p>',
      try: 'Type your own story opening in the box above the story, then press ✍️ Write.' },
    { concept: 'Commonsense reasoning', title: 'Text is not the world',
      html: '<p>The model only knows which letters follow which in stories. It has never felt the sun or dropped a glass.</p><p>So questions any child gets right can trip it up.</p>',
      try: 'Tap an answer in the Common sense check. Find 3 questions the model gets wrong.' },
  ],
});

const done = i => T.missions[i].classList.contains('done');
const pct = v => Math.round(v * 100) + '%';
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const ACCENT = css('--accent') || '#FF6F91', MINT = '#5EE6C9', PINK = '#FF6F91';

/* =====================================================================
   Panel 1: the review reader (bag of words + logistic regression, trained here)
   ===================================================================== */
const tokenize = s => s.toLowerCase().match(/[a-z]+(?:'[a-z]+)?/g) || [];
const order = rng(5).shuffle(REVIEWS.map((_, i) => i));
const TEST = order.slice(0, 300), TRAIN = order.slice(300);
const counts = new Map();
for (const i of TRAIN) for (const w of new Set(tokenize(REVIEWS[i][0]))) counts.set(w, (counts.get(w) || 0) + 1);
const VOCAB = [...counts].filter(([, n]) => n >= 2).map(([w]) => w);
const VI = new Map(VOCAB.map((w, i) => [w, i]));
const enc = s => tokenize(s).map(w => VI.get(w)).filter(i => i != null);
const XTR = TRAIN.map(i => enc(REVIEWS[i][0])), YTR = TRAIN.map(i => REVIEWS[i][1]);
const XTE = TEST.map(i => enc(REVIEWS[i][0])), YTE = TEST.map(i => REVIEWS[i][1]);
const EPOCHS = 14;
let W = new Float32Array(VOCAB.length), B = 0, epoch = 0, revTraining = false, revT = 0, accPts = [], acc = null;
const sig = z => 1 / (1 + Math.exp(-z));
const score = ids => { let z = B; for (const i of ids) z += W[i]; return sig(z); };
function trainEpoch() {
  const r = rng(100 + epoch), ord = r.shuffle(XTR.map((_, i) => i)), lr = 0.1;
  for (const k of ord) {
    const ids = XTR[k], g = score(ids) - YTR[k];
    for (const i of ids) W[i] -= lr * (g + 1e-4 * W[i]);
    B -= lr * g;
  }
  epoch++;
  acc = XTE.reduce((s, ids, k) => s + ((score(ids) > 0.5) === (YTE[k] === 1) ? 1 : 0), 0) / XTE.length;
  accPts.push(acc * 100);
}

const reviewBox = el('textarea', { class: 'review', rows: 2, maxlength: 240, 'aria-label': 'Your review', spellcheck: 'false' });
reviewBox.value = 'The food was great but the service was painfully slow.';
const shaded = el('p', { class: 'shaded', 'aria-hidden': 'true' });
const needle = el('span', { class: 'needle' });
const meterFill = el('span', { class: 'mfill' });
const meterVal = el('span', { class: 'mval', 'aria-live': 'polite' });
const pushes = el('p', { class: 'pushes' });
const typedGoal = el('p', { class: 'goal-line' });
const revPaused = el('p', { class: 'muted small', 'aria-live': 'polite', hidden: true }, 'Mission done. Training is paused so you can see the result. Press ▶ Train to carry on.');
const sStudied = stat('Reviews studied', '0'), sAcc = stat('Test score', '–'), sWords = stat('Words it knows', VOCAB.length.toLocaleString('en'));
sAcc.title = 'How many of 300 reviews it never trained on it labels right (happy or grumpy).';
const revTrainBtn = button('▶ Train', () => (revTraining ? stopRev() : startRev()));
const revResetBtn = button('Reset', () => { stopRev(); resetRev(); revTrainBtn.classList.add('beckon'); toast('Fresh reader: every word pushes 0. Press ▶ Train.'); }, 'ghost');
const revChart = el('div');
const SAMPLES = ['Loved it, the staff were so friendly!', 'Total waste of money. It broke in a day.', 'The movie was not good.', 'Not bad at all.'];
const sampleChips = el('div', { class: 'chips' }, el('span', { class: 'muted small' }, 'Or try:'), SAMPLES.map(s => el('button', { class: 'chip', type: 'button', onclick: () => { reviewBox.value = s; userTyped = false; readReview(); } }, s)));

T.main.append(el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, '1 · Review reader'), el('span', { class: 'pill' }, '3,000 real reviews · learns in your browser')),
  el('div', { class: 'grid-2' },
    el('div', { class: 'col' },
      reviewBox,
      el('div', { class: 'meter', role: 'img', 'aria-label': 'Mood meter from grumpy to happy' },
        el('span', { class: 'end neg' }, '😠 grumpy'), el('span', { class: 'track' }, meterFill, needle), el('span', { class: 'end pos' }, 'happy 😀')),
      meterVal, shaded, pushes, typedGoal, revPaused),
    el('div', { class: 'col' },
      el('div', { class: 'stat-row' }, sStudied, sAcc, sWords),
      el('div', { class: 'controls' }, revTrainBtn, revResetBtn),
      el('div', { class: 'chart-head' }, el('h3', {}, 'Test score'), el('span', { class: 'muted small' }, '300 reviews it never studied')),
      revChart, sampleChips))));
const accChart = new LineChart(revChart, { series: [{ name: '% of 300 unseen reviews labelled right (higher is better; 50% = coin toss)', color: ACCENT }], yMin: 40, yMax: 100, height: 110, maxPoints: 60, xLabel: 'training rounds →' });
accChart.push(50);

let userTyped = false, typedPos = false, typedNeg = false;
function resetRev() { W = new Float32Array(VOCAB.length); B = 0; epoch = 0; acc = null; accPts = [50]; accChart.set(0, accPts); sStudied.set('0'); sAcc.set('–'); readReview(); }
function startRev() { revTrainBtn.classList.remove('beckon'); revPaused.hidden = true; if (epoch >= EPOCHS) resetRev(); revTraining = true; revTrainBtn.textContent = '⏸ Pause'; revTrainBtn.classList.add('active'); }
function stopRev() { revTraining = false; revTrainBtn.textContent = '▶ Train'; revTrainBtn.classList.remove('active'); }
function tickRev(dt) {
  if (!revTraining) return;
  revT += dt; if (revT < (reduced ? 0.1 : 0.22)) return; revT = 0;
  trainEpoch();
  sStudied.set((epoch * TRAIN.length).toLocaleString('en')); sAcc.set(pct(acc)); accChart.set(0, accPts);
  readReview();
  if (epoch >= EPOCHS) { stopRev(); toast(`Trained: ${pct(acc)} right on reviews it never saw.`, 2200); }
}
function readReview() {
  const text = reviewBox.value, ids = enc(text), p = score(ids);
  meterFill.style.width = `${p * 100}%`; needle.style.left = `${p * 100}%`;
  meterFill.style.background = p >= 0.5 ? MINT : PINK;
  meterVal.textContent = ids.length ? `${pct(p)} happy · ${p >= 0.5 ? 'leans positive' : 'leans negative'}` : 'Type some words it knows…';
  const parts = text.split(/([a-z]+(?:'[a-z]+)?)/i);
  shaded.replaceChildren(...parts.map(s => {
    if (!/^[a-z]/i.test(s)) return s;
    const i = VI.get(s.toLowerCase());
    if (i == null) return el('span', { class: 'w unk', title: 'never seen twice in training: no push' }, s);
    const w = W[i], a = Math.min(1, Math.abs(w) / 2.2);
    return el('span', { class: 'w', title: `push ${w >= 0 ? '+' : ''}${w.toFixed(2)}`, style: { background: `rgba(${w >= 0 ? '94,230,201' : '255,111,145'},${(0.08 + a * 0.62).toFixed(2)})` } }, s);
  }));
  const ranked = [...new Set(tokenize(text))].filter(w => VI.has(w)).map(w => [w, W[VI.get(w)]]).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 3);
  pushes.replaceChildren(...(ranked.length && epoch ? ['Strongest pushes: ', ...ranked.flatMap(([w, v], k) => [k ? ' · ' : '', el('b', { class: v >= 0 ? 'up' : 'down' }, `${w} ${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}`)])] : [epoch ? '' : 'Untrained: every word pushes 0, so the meter sits in the middle. Press ▶ Train to start.']));
  return { p, n: ids.length };
}
let notWarned = false;
reviewBox.addEventListener('input', () => {
  userTyped = true;
  const { p, n } = readReview();
  if (!epoch || n < 2 || (acc ?? 0) < 0.7) { paintTyped(); return; }
  if (p >= 0.85 && !typedPos) { typedPos = true; toast(`${pct(p)} happy! Your review reads as positive.`); }
  if (p <= 0.15 && !typedNeg) { typedNeg = true; toast(`Only ${pct(p)} happy: that review reads as grumpy.`); }
  const neg = /\b(not|never|no|isn't|wasn't|don't|didn't)\s+(\w+\s+)?(good|great|bad|terrible|nice|happy|awful|love|like)/i.test(reviewBox.value);
  if (neg && !notWarned) { notWarned = true; setTimeout(() => toast('Notice: it adds up words one by one, so “not” cannot flip the word after it.', 3800), 800); }
  paintTyped();
  if (typedPos && typedNeg && !done(0)) { toast('Both moods read right. It understood your words, in its simple way.', 3200); T.complete(0); }
});
function paintTyped() { typedGoal.textContent = `Your own reviews: ${typedPos ? '✓' : '○'} 85%+ happy   ${typedNeg ? '✓' : '○'} 15% or less`; }

/* =====================================================================
   Panel 2: the word map (GloVe vectors, t-SNE layout) and analogies
   ===================================================================== */
const N = WORDS.length, D = VEC[0].length;
const vec = VEC.map(r => Float32Array.from(r, v => v / 1000));
const wIdx = new Map(WORDS.map((w, i) => [w.w, i]));
const KEY = [
  ['man', 'king', 'woman', 'queen'], ['man', 'woman', 'king', 'queen'], ['boy', 'girl', 'prince', 'princess'], ['father', 'mother', 'son', 'daughter'],
  ['brother', 'sister', 'uncle', 'aunt'], ['husband', 'wife', 'father', 'mother'], ['he', 'she', 'king', 'queen'], ['actor', 'actress', 'man', 'woman'],
  ['man', 'woman', 'boy', 'girl'], ['man', 'woman', 'brother', 'sister'], ['man', 'woman', 'father', 'mother'], ['man', 'woman', 'son', 'daughter'], ['man', 'woman', 'husband', 'wife'],
  ['france', 'paris', 'italy', 'rome'], ['france', 'paris', 'japan', 'tokyo'], ['germany', 'berlin', 'spain', 'madrid'], ['china', 'beijing', 'russia', 'moscow'],
  ['egypt', 'cairo', 'greece', 'athens'], ['england', 'london', 'ireland', 'dublin'], ['italy', 'rome', 'canada', 'ottawa'], ['france', 'paris', 'india', 'delhi'],
  ['france', 'paris', 'england', 'london'], ['france', 'paris', 'germany', 'berlin'], ['france', 'paris', 'spain', 'madrid'], ['france', 'paris', 'china', 'beijing'], ['france', 'paris', 'russia', 'moscow'],
  ['france', 'paris', 'egypt', 'cairo'], ['france', 'paris', 'greece', 'athens'], ['france', 'paris', 'ireland', 'dublin'], ['france', 'paris', 'canada', 'ottawa'],
  ['france', 'french', 'italy', 'italian'], ['germany', 'german', 'spain', 'spanish'], ['japan', 'japanese', 'china', 'chinese'], ['england', 'english', 'ireland', 'irish'],
  ['france', 'french', 'germany', 'german'], ['france', 'french', 'spain', 'spanish'], ['france', 'french', 'japan', 'japanese'], ['france', 'french', 'russia', 'russian'], ['france', 'french', 'greece', 'greek'],
  ['big', 'bigger', 'small', 'smaller'], ['big', 'biggest', 'small', 'smallest'], ['good', 'better', 'bad', 'worse'], ['good', 'best', 'bad', 'worst'],
  ['fast', 'faster', 'slow', 'slower'], ['tall', 'taller', 'old', 'older'], ['young', 'younger', 'old', 'older'], ['big', 'bigger', 'fast', 'faster'], ['big', 'bigger', 'tall', 'taller'],
  ['walk', 'walked', 'run', 'ran'], ['swim', 'swam', 'eat', 'ate'], ['go', 'went', 'see', 'saw'], ['sing', 'sang', 'fly', 'flew'], ['sleep', 'slept', 'write', 'wrote'],
  ['walk', 'walked', 'swim', 'swam'], ['walk', 'walked', 'go', 'went'], ['walk', 'walked', 'eat', 'ate'], ['walk', 'walked', 'sleep', 'slept'], ['walk', 'walked', 'fly', 'flew'],
  ['cat', 'cats', 'dog', 'dogs'], ['cat', 'kitten', 'dog', 'puppy'], ['dog', 'puppy', 'cat', 'kitten'], ['tree', 'trees', 'house', 'houses'], ['bird', 'birds', 'tree', 'trees'],
  ['bed', 'beds', 'house', 'houses'], ['dog', 'dogs', 'bird', 'birds'], ['hot', 'cold', 'summer', 'winter'], ['day', 'night', 'sun', 'moon'], ['happy', 'sad', 'good', 'bad'],
  ['paris', 'france', 'tokyo', 'japan'], ['one', 'two', 'three', 'four'], ['bird', 'fly', 'fish', 'swim'], ['up', 'down', 'hot', 'cold'],
].filter(k => k.every(w => MAP_WORDS.has(w)));
// Map layout: the saved layout was made for all 162 words, so the 44 shown here are stretched to fill the
// sheet and nudged apart until no two dots crowd each other. Neighbours stay neighbours; every word gets room for its label.
const BASE = (() => {
  const xs = WORDS.map(w => w.x), ys = WORDS.map(w => w.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const P = WORDS.map(w => ({ x: (w.x - x0) / (x1 - x0), y: (w.y - y0) / (y1 - y0) }));
  const MIN = 0.11;
  for (let it = 0; it < 300; it++) {
    for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
      let dx = P[j].x - P[i].x, dy = P[j].y - P[i].y; const d = Math.hypot(dx, dy) || 1e-6;
      if (d < MIN) { const f = (MIN - d) / 2 / d; if (d < 1e-5) { dx = 1e-3 * (j - i); dy = 0; } P[i].x -= dx * f; P[i].y -= dy * f; P[j].x += dx * f; P[j].y += dy * f; }
    }
    for (const p of P) { p.x = Math.min(1, Math.max(0, p.x)); p.y = Math.min(1, Math.max(0, p.y)); }
  }
  return P;
})();
const keyOf = (a, b, c) => KEY.find(k => k[0] === a && k[1] === b && k[2] === c)?.[3];
const STARTERS = [['man', 'king'], ['france', 'paris'], ['big', 'bigger'], ['walk', 'walked']];
const GROUP_COL = { pets: '#FFB84D', things: '#5EE6C9', people: '#FF6F91', places: '#6FB7FF', languages: '#B18CFF', sizes: '#F6F1E7', verbs: '#9FE870', opposites: '#FFD98A', colours: '#F08CFF', numbers: '#8FD3FF' };

function solveAnalogy(a, b, c) {
  const t = new Float32Array(D); for (let i = 0; i < D; i++) t[i] = vec[b][i] - vec[a][i] + vec[c][i];
  let n = 0; for (const v of t) n += v * v; n = Math.sqrt(n);
  const sims = vec.map((v, j) => { let s = 0; for (let i = 0; i < D; i++) s += v[i] * t[i]; return [j, s / n]; });
  return { t, top: sims.filter(([j]) => j !== a && j !== b && j !== c).sort((x, y) => y[1] - x[1]).slice(0, 4) };
}
// "Analogy view": flatten every word onto the flat sheet through A, B and C (exact for A, B, C and the target).
function lensPositions(a, b, c, t) {
  const u = vec[b].map((v, i) => v - vec[a][i]), w = vec[c].map((v, i) => v - vec[a][i]);
  const dot = (p, q) => p.reduce((s, v, i) => s + v * q[i], 0);
  const nu = Math.sqrt(dot(u, u)); const e1 = u.map(v => v / nu);
  const pw = dot(w, e1); let e2 = w.map((v, i) => v - pw * e1[i]); const n2 = Math.sqrt(dot(e2, e2)); e2 = e2.map(v => v / n2);
  const P = vec.map(v => { const r = v.map((x, i) => x - vec[a][i]); return { x: dot(r, e1), y: -dot(r, e2) }; });
  const tr = Array.from(t, (x, i) => x - vec[a][i]);
  return { P, target: { x: dot(tr, e1), y: -dot(tr, e2) } };
}

const mapWrap = el('div', { class: 'stage map-stage' });
const mapCv = el('canvas', { role: 'img', 'aria-label': 'Map of 44 words. Words with similar meanings sit close together. Tap a word to pick it.' });
const zoomBtn = button('− Zoom out', () => { setView(1); }, 'ghost small zoom-out');
zoomBtn.hidden = true;
mapWrap.append(mapCv, zoomBtn);
// You pick all four words: A → B as C → D (your guess). The network then does B − A + C and says which word it lands on.
const slotEls = ['A', 'B', 'C', 'D'].map((k, i) => el('button', { class: 'slot', type: 'button', 'aria-label': `Word ${k}`, onclick: () => { active = i; paintSlots(); } }, el('i', {}, k), el('b', {}, '…')));
const netEl = el('span', { class: 'slot answer', title: 'Where the network’s sum B − A + C lands' }, el('i', {}, '🤖'), el('b', {}, '…'));
const analogyLine = el('div', { class: 'analogy' }, slotEls[0], el('span', { class: 'arrow', 'aria-label': 'is to' }, '→'), slotEls[1], el('span', { class: 'arrow' }, 'as'), slotEls[2], el('span', { class: 'arrow', 'aria-label': 'is to' }, '→'), slotEls[3], el('span', { class: 'arrow' }, 'network:'), netEl);
const viewSeg = seg(['Map', 'Analogy view'], i => { lensOn = i === 1; animateTo(); paintSlots(); }, 0);
viewSeg.setAttribute('aria-label', 'Map view');
const verdictEl = el('p', { class: 'verdict', 'aria-live': 'polite' });
const topList = el('div', { class: 'toplist' });
const anaCount = el('span', { class: 'muted small' }, 'agreed: 0/2');
const starterChips = el('div', { class: 'chips' }, el('span', { class: 'muted small' }, 'Starter pairs:'),
  STARTERS.map(([a, b]) => el('button', { class: 'chip', type: 'button', onclick: () => starter(a, b) }, `${a} → ${b}`)));
const clearBtn = button('Clear', () => { unbeckon(viewSeg); picks = [null, null, null, null]; active = 0; result = null; lensOn = false; viewSeg.set(0); verdictEl.textContent = ''; topList.replaceChildren(topEmpty()); paintSlots(); animateTo(); }, 'ghost small');
const surpriseBtn = button('🎲 Surprise me', () => { unbeckon(viewSeg); const k = KEY[rng(Date.now() % 1e6)() * KEY.length | 0]; picks = [...k.slice(0, 3).map(w => wIdx.get(w)), null]; active = 3; result = null; lensOn = false; viewSeg.set(0); verdictEl.textContent = ''; topList.replaceChildren(topEmpty()); paintSlots(); animateTo(); toast(`${k[0]} → ${k[1]} as ${k[2]} → ? Tap your answer for D.`, 2800); }, 'ghost small');
const mapHint = el('p', { class: 'hint' });
const GROUP_NAME = { pets: 'animals', things: 'things & food', people: 'people', places: 'places', languages: 'languages', sizes: 'sizes & speeds', verbs: 'actions', opposites: 'opposites', colours: 'colours', numbers: 'numbers' };
const mapKey = el('div', { class: 'map-key', 'aria-hidden': 'true' }, Object.entries(GROUP_COL).filter(([g]) => WORDS.some(w => w.g === g)).map(([g, c]) => el('span', {}, el('i', { style: { background: c } }), GROUP_NAME[g] || g)));
const topEmpty = () => el('p', { class: 'muted small', style: { margin: 0 } }, 'Pick all four words (or start from a starter pair) to see where the network’s sum lands.');

T.main.append(T.gate(1, el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, '2 · Word map'), el('span', { class: 'pill' }, `${N} words · 50 numbers each`)),
  analogyLine,
  el('div', { class: 'map-tools' }, viewSeg, el('span', { class: 'spacer' }), surpriseBtn, clearBtn),
  mapWrap, mapKey, mapHint,
  el('div', { class: 'grid-2' }, el('div', { class: 'col' }, starterChips), el('div', { class: 'col' }, el('div', { class: 'chips-head' }, el('span', {}, 'Closest to the target'), anaCount), el('p', { class: 'muted small', style: { margin: 0 } }, 'Closeness: 1.00 means pointing the exact same way as the target.'), topList, verdictEl)))));
topList.replaceChildren(topEmpty());

let picks = [null, null, null, null], active = 0, result = null, lensOn = false, solvedRight = new Set();
let view = { zoom: 1, cx: 0.5, cy: 0.5 };
let pos = BASE.map(p => ({ ...p })), from = pos, to = pos, anim = 1, mapDirty = true;
let lensTarget = null, labelBoxes = [];

function paintSlots() {
  slotEls.forEach((s, i) => { s.querySelector('b').textContent = picks[i] != null ? WORDS[picks[i]].w : (i === active ? 'tap map' : '…'); s.classList.toggle('sel', i === active); });
  netEl.querySelector('b').textContent = result ? WORDS[result.top[0][0]].w : '…';
  netEl.classList.toggle('got', !!result);
  const [a, b, c] = picks.map(i => (i == null ? '…' : WORDS[i].w));
  mapHint.textContent = active < 3 ? `Tap a word on the map for ${'ABC'[active]}.`
    : active === 3 ? `${a} is to ${b} as ${c} is to what? Tap your answer on the map for D.`
    : result ? `The network did ${b} − ${a} + ${c} and landed nearest “${WORDS[result.top[0][0]].w}”. ${lensOn ? 'The ? marks where that sum lands.' : 'Tap Analogy view to see the sum as arrows.'} Tap a slot to change a word.`
    : 'Tap a slot to change it, or Clear to start again.';
  mapDirty = true;
}
function starter(a, b) { unbeckon(viewSeg); picks = [wIdx.get(a), wIdx.get(b), null, null]; active = 2; result = null; lensOn = false; viewSeg.set(0); verdictEl.textContent = ''; topList.replaceChildren(topEmpty()); paintSlots(); animateTo(); toast(`Now tap a word for C. What is to it as ${b} is to ${a}?`, 2600); }
function pick(j) {
  if (active > 3) active = picks.findIndex(p => p == null); if (active < 0) active = 3;
  picks[active] = j;
  const nx = picks.findIndex(p => p == null);
  active = nx < 0 ? 4 : nx;
  result = null; paintSlots();
  if (active === 4) solveNow(true);
}
function solveNow(byHand) {
  const [a, b, c, d] = picks;
  if (new Set(picks).size < 4) { verdictEl.className = 'verdict'; verdictEl.textContent = 'Pick four different words.'; return; }
  result = solveAnalogy(a, b, c); paintSlots();
  const ans = result.top[0][0];
  topList.replaceChildren(...result.top.map(([j, s], k) => el('div', { class: 'g' + (k ? '' : ' top') + (j === d ? ' yours' : '') },
    el('span', {}, WORDS[j].w + (j === d ? ' (yours)' : '')), el('span', { class: 'gt' }, el('span', { class: 'gf', style: { width: `${Math.max(0, s) * 100}%` } })), el('span', { class: 'gv' }, s.toFixed(2)))));
  const yours = `${WORDS[a].w} → ${WORDS[b].w} as ${WORDS[c].w} → ${WORDS[d].w}`;
  // Each analogy where the network's arithmetic lands on your word counts towards the mission.
  const ok = ans === d;
  verdictEl.className = 'verdict ' + (ok ? 'ok' : 'bad');
  verdictEl.textContent = ok ? `✓ The network agrees: ${yours}. It got there by adding and subtracting word positions!`
    : `✗ You said ${WORDS[d].w}; the network's sum lands nearest ${WORDS[ans].w}. Its arrows are only roughly parallel, or the analogy is a stretch.`;
  if (ok) { solvedRight.add(`${a},${b},${c},${d}`); anaCount.textContent = `agreed: ${Math.min(2, solvedRight.size)}/2`; }
  if (ok && solvedRight.size >= 2 && !done(1)) { toast('Two analogies the network agrees with, solved by adding and subtracting word positions!', 3200); T.complete(1); }
  else if (ok) toast(`✓ The network agrees: ${yours}`, 2200);
  // Stay on the map (the answer word lights up there); Analogy view is one tap away and pulses.
  lensTarget = lensPositions(a, b, c, result.t); if (lensOn) animateTo(); else { mapDirty = true; beckon(viewSeg); }
  paintSlots();
}

function layoutPositions() {
  if (lensOn && lensTarget) return lensTarget.P.map(p => ({ ...p }));
  return BASE.map(p => ({ ...p }));
}
function animateTo() { from = pos.map(p => ({ ...p })); to = layoutPositions(); anim = reduced ? 1 : 0; if (lensOn) view = { zoom: 1, cx: 0.5, cy: 0.5 }; zoomBtn.hidden = view.zoom === 1; mapDirty = true; }
function setView(z, cx = 0.5, cy = 0.5) { view = { zoom: z, cx, cy }; zoomBtn.hidden = z === 1; paintSlots(); }

// Map frame: which data rectangle is visible.
function frame() {
  const Wd = mapCv.clientWidth, Hd = mapCv.clientHeight;
  let x0, x1, y0, y1;
  if (lensOn && lensTarget && anim >= 1) {
    const [a, b, c, d] = picks, ids = [a, b, c, ...(d != null ? [d] : []), ...(result?.top.slice(0, 3).map(t => t[0]) || [])];
    const xs = ids.map(i => pos[i].x).concat(lensTarget.target.x), ys = ids.map(i => pos[i].y).concat(lensTarget.target.y);
    x0 = Math.min(...xs); x1 = Math.max(...xs); y0 = Math.min(...ys); y1 = Math.max(...ys);
    const m = Math.max(x1 - x0, y1 - y0) * 0.22 + 0.05; x0 -= m; x1 += m; y0 -= m; y1 += m;
  } else if (lensOn && lensTarget) {
    const xs = to.map(p => p.x), ys = to.map(p => p.y); x0 = Math.min(...xs); x1 = Math.max(...xs); y0 = Math.min(...ys); y1 = Math.max(...ys);
  } else {
    const half = 0.5 / view.zoom, pad = 0.06 / view.zoom;
    x0 = view.cx - half - pad; x1 = view.cx + half + pad; y0 = view.cy - half - pad; y1 = view.cy + half + pad;
  }
  // keep aspect ratio
  const sx = Wd / (x1 - x0), sy = Hd / (y1 - y0), s = Math.min(sx, sy);
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  return { s, ox: Wd / 2 - mx * s, oy: Hd / 2 - my * s };
}
function drawMap() {
  const dpr = Math.min(devicePixelRatio || 1, 2), Wd = mapCv.clientWidth, Hd = mapCv.clientHeight;
  if (!Wd) return;
  if (mapCv.width !== Math.round(Wd * dpr) || mapCv.height !== Math.round(Hd * dpr)) { mapCv.width = Math.round(Wd * dpr); mapCv.height = Math.round(Hd * dpr); }
  const g = mapCv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, Wd, Hd);
  const F = frame(), sp = p => ({ x: F.ox + p.x * F.s, y: F.oy + p.y * F.s });
  const chosen = new Set(picks.filter(p => p != null)), ans = result && anim >= 1 ? result.top[0][0] : null;
  const near = new Set(result && lensOn ? result.top.map(t => t[0]) : []);
  const fs = Wd < 500 ? 13 : 14.5;
  // analogy arrows
  if (lensOn && lensTarget && anim >= 1) {
    const [a, b, c] = picks.map(i => sp(pos[i])), tg = sp(lensTarget.target);
    g.setLineDash([4, 5]); g.strokeStyle = 'rgba(201,203,224,.35)'; g.lineWidth = 1.5;
    line(g, a, c); line(g, b, tg); g.setLineDash([]);
    arrow(g, a, b, ACCENT, 3); arrow(g, c, tg, ACCENT, 3, true);
    g.fillStyle = 'rgba(255,111,145,.18)'; g.beginPath(); g.arc(tg.x, tg.y, 15, 0, 7); g.fill();
    g.strokeStyle = ACCENT; g.lineWidth = 2; g.stroke();
    g.fillStyle = ACCENT; g.font = `700 ${fs + 1}px "Nunito Sans", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('?', tg.x, tg.y);
  }
  labelBoxes = [];
  const orderIdx = [...WORDS.keys()].sort((i, j) => (rank(j) - rank(i)));
  function rank(i) { return chosen.has(i) ? 5 : i === ans ? 4 : near.has(i) ? 3 : ['pets', 'things'].includes(WORDS[i].g) ? 1 : 0; }
  // Every word gets a label (owner request). Each label tries spots around its dot (above, below, right, left,
  // then further out with a thin leader line) and takes the first one that doesn't cover another label or dot.
  const placed = [], dots = [];
  for (const i of orderIdx) { const p = sp(pos[i]); dots.push({ x: p.x - 4, y: p.y - 4, w: 8, h: 8 }); }
  const hit = (b, q) => b.x < q.x + q.w && q.x < b.x + b.w && b.y < q.y + q.h && q.y < b.y + b.h;
  const area = (b, q) => Math.max(0, Math.min(b.x + b.w, q.x + q.w) - Math.max(b.x, q.x)) * Math.max(0, Math.min(b.y + b.h, q.y + q.h) - Math.max(b.y, q.y));
  g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const i of orderIdx) {
    const p = sp(pos[i]); if (p.x < -20 || p.y < -20 || p.x > Wd + 20 || p.y > Hd + 20) continue;
    const hot = chosen.has(i) || i === ans, faint = lensOn && anim >= 1 && !hot && !near.has(i);
    const col = GROUP_COL[WORDS[i].g] || '#C9CBE0';
    g.globalAlpha = faint ? 0.3 : 1;
    g.fillStyle = hot ? ACCENT : col; g.beginPath(); g.arc(p.x, p.y, hot ? 6 : 4, 0, 7); g.fill();
    g.font = `${hot ? 800 : 600} ${hot ? fs + 1.5 : fs}px "Nunito Sans", sans-serif`;
    const w = g.measureText(WORDS[i].w).width + 4, h = fs + 3, sx = w / 2 + 6;
    const spots = [[0, -13], [0, 14], [sx, 0], [-sx, 0], [sx - 4, -13], [-sx + 4, -13], [sx - 4, 14], [-sx + 4, 14], [0, -28], [0, 29], [sx + 12, 0], [-sx - 12, 0], [0, -43], [0, 44]];
    let best = null, bestCost = Infinity;
    for (const [dx, dy] of spots) {
      const box = { x: p.x + dx - w / 2, y: p.y + dy - h / 2, w, h };
      const out = box.x < 0 || box.y < 0 || box.x + w > Wd || box.y + h > Hd;
      let cost = out ? 1e5 : 0;
      for (const q of placed) cost += area(box, q) * 10;
      for (const q of dots) cost += area(box, q);
      if (cost < bestCost) { bestCost = cost; best = { box, dx, dy }; }
      if (cost === 0) break;
    }
    // Analogy view: the faded background words keep a label only where it fits cleanly.
    if (faint && bestCost > 0) { labelBoxes.push({ i, x: p.x, y: p.y, box: { x: p.x - 4, y: p.y - 4, w: 8, h: 8 } }); g.globalAlpha = 1; continue; }
    const { box, dx, dy } = best, lx = p.x + dx, ly = p.y + dy;
    if (Math.hypot(dx, dy) > 16) { g.strokeStyle = 'rgba(201,203,224,.35)'; g.lineWidth = 1; line(g, p, { x: lx - Math.sign(dx) * (w / 2) * (Math.abs(dx) > Math.abs(dy) ? 1 : 0), y: ly - Math.sign(dy) * (h / 2) * (Math.abs(dy) >= Math.abs(dx) ? 1 : 0) }); }
    if (hot) { g.fillStyle = 'rgba(10,12,28,.85)'; g.fillRect(box.x - 2, box.y, box.w + 4, box.h); }
    g.fillStyle = hot ? '#F6F1E7' : faint ? '#8D90B8' : '#C9CBE0'; g.fillText(WORDS[i].w, lx, ly + 0.5);
    placed.push(box);
    if (hot) { const k = picks.indexOf(i); if (k >= 0) { g.fillStyle = ACCENT; g.font = `800 ${fs - 1}px "Nunito Sans", sans-serif`; g.fillText('ABCD'[k], box.x - 8, ly + 0.5); } }
    labelBoxes.push({ i, x: p.x, y: p.y, box });
    g.globalAlpha = 1;
  }
  if (lensOn && anim >= 1) { g.fillStyle = '#8D90B8'; g.font = '600 11px "Nunito Sans", sans-serif'; g.textAlign = 'left'; g.textBaseline = 'top'; g.fillText('? = where B − A + C lands. The nearest word is the answer.', 10, 8); }
}
function line(g, a, b) { g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); }
function arrow(g, a, b, col, w, dashed) {
  const ang = Math.atan2(b.y - a.y, b.x - a.x), len = Math.hypot(b.x - a.x, b.y - a.y), back = Math.min(10, len * 0.3);
  const e = { x: b.x - Math.cos(ang) * 6, y: b.y - Math.sin(ang) * 6 };
  g.strokeStyle = col; g.fillStyle = col; g.lineWidth = w; if (dashed) g.setLineDash([7, 5]); line(g, a, e); g.setLineDash([]);
  g.beginPath(); g.moveTo(e.x + Math.cos(ang) * 4, e.y + Math.sin(ang) * 4);
  g.lineTo(e.x - Math.cos(ang - 0.45) * back, e.y - Math.sin(ang - 0.45) * back); g.lineTo(e.x - Math.cos(ang + 0.45) * back, e.y - Math.sin(ang + 0.45) * back); g.closePath(); g.fill();
}
let drag = null;
mapCv.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, cx: view.cx, cy: view.cy, moved: false }; if (view.zoom > 1 && !lensOn) mapCv.setPointerCapture(e.pointerId); });
mapCv.addEventListener('pointermove', e => {
  if (!drag || view.zoom === 1 || lensOn) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.hypot(dx, dy) > 6) drag.moved = true;
  if (drag.moved) { const s = frame().s; view.cx = clamp(drag.cx - dx / s, 0, 1); view.cy = clamp(drag.cy - dy / s, 0, 1); mapDirty = true; }
});
mapCv.addEventListener('pointerup', e => {
  const d = drag; drag = null; if (!d || d.moved) return;
  const r = mapCv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  let best = null, bd = 1e9;
  for (const b of labelBoxes) {
    const q = b.box, inLabel = x >= q.x - 3 && x <= q.x + q.w + 3 && y >= q.y - 3 && y <= q.y + q.h + 3;
    const dd = inLabel ? 0 : Math.min(Math.hypot(b.x - x, b.y - y), Math.hypot(q.x + q.w / 2 - x, q.y + q.h / 2 - y));
    if (dd < bd) { bd = dd; best = b; }
  }
  if (best && bd < 22) pick(best.i);
});
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
new ResizeObserver(() => { mapDirty = true; }).observe(mapCv);
function tickMap(dt) {
  if (anim < 1) {
    anim = Math.min(1, anim + dt / 0.7); const e = 1 - Math.pow(1 - anim, 3);
    pos = from.map((p, i) => ({ x: p.x + (to[i].x - p.x) * e, y: p.y + (to[i].y - p.y) * e })); mapDirty = true;
  }
  if (mapDirty) { mapDirty = false; drawMap(); }
}

/* =====================================================================
   Panel 3: the tiny transformer (writing + attention)
   ===================================================================== */
const PROMPTS = ['once upon a time, a little cat named tom', 'the dog was very hungry, so he', 'lily went to the park and saw a big', 'the bird sat in the tree. it'];
const promptIn = el('input', { class: 'prompt', type: 'text', maxlength: 70, value: PROMPTS[0], 'aria-label': 'Story opening', spellcheck: 'false', autocomplete: 'off' });
const writeBtn = button('✍️ Write', () => (writing ? stopWrite() : startWrite()));
writeBtn.disabled = true;
const promptChips = el('div', { class: 'chips' }, el('span', { class: 'muted small' }, 'Openings:'), PROMPTS.slice(1).map(p => el('button', { class: 'chip', type: 'button', onclick: () => { promptIn.value = p; promptTyped = false; startWrite(); } }, p)));
const storyBox = el('div', { class: 'story', 'aria-live': 'off' });
const storySvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
storySvg.setAttribute('class', 'att-lines'); storySvg.setAttribute('aria-hidden', 'true');
const storyText = el('p', { class: 'story-text' }, el('span', { class: 'skeleton' }, 'Loading the tiny transformer…'));
storyBox.append(storySvg, storyText);
const nextBars = el('div', { class: 'nextbars', 'aria-hidden': 'true' });
const layerSeg = seg(['Layer 1', 'Layer 2', 'Layer 3'], i => { attLayer = i; paintAttention(); }, 2);
const headSeg = seg(['All heads', '1', '2', '3', '4'], i => { attHead = i - 1; paintAttention(); }, 0);
layerSeg.setAttribute('aria-label', 'Attention layer'); headSeg.setAttribute('aria-label', 'Attention head');
const attNote = el('p', { class: 'att-note', 'aria-live': 'polite' }, 'Tap any word in the story to see which earlier words it draws on.');
const attCount = el('span', { class: 'muted small' }, 'words tapped: 0/3');

// Mission 3 reads the story the model already wrote; your own opening and the Write button arrive with mission 4.
T.main.append(T.gate(2, el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, '3 · Tiny transformer'), el('span', { class: 'pill' }, '3 layers × 4 heads · 355k numbers')),
  T.gate(3, el('div', { class: 'prompt-row' }, promptIn, writeBtn), promptChips),
  storyBox, nextBars,
  el('div', { class: 'att-tools' }, layerSeg, headSeg),
  el('p', { class: 'hint' }, 'The model reads in 3 layers, one after another. Each layer has 4 heads that each look for a different pattern. “All heads” averages them.'),
  el('div', { class: 'chips-head' }, attNote, attCount),
  el('p', { class: 'hint' }, 'This tiny model mostly looks at nearby words. Big models learn to link “she” far back to “Lily”.'))));

let model = null, sess = null, ids = [], promptLen = 0, writing = false, writeT = 0, logits = null, selWord = -1, attLayer = 2, attHead = -1;
let promptTyped = false, wroteOwn = false, tapped = new Set();
const genR = rng((Date.now() % 1e9) + 1);
promptIn.addEventListener('input', () => { promptTyped = true; if (T.stage() === 3 && !done(3)) beckon(writeBtn); });
promptIn.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); startWrite(); } });

function startWrite() {
  if (!model) return;
  writeBtn.classList.remove('beckon');
  const p = LM.encode(model, promptIn.value.trim());
  if (!p.length) { toast('Type a few words first.'); return; }
  ids = p.slice(0, 70); promptLen = ids.length;
  const r = LM.prime(model, ids, model.ctx - ids.length - 1); sess = r.sess; logits = r.logits;
  writing = true; writeT = 0; selWord = -1; writeBtn.textContent = '⏸ Stop'; writeBtn.classList.add('active');
  ownRun = promptTyped; paintStory();
}
let ownRun = false;
function stopWrite(finished) {
  writing = false; writeBtn.textContent = '✍️ Write'; writeBtn.classList.remove('active'); nextBars.replaceChildren();
  const gen = ids.length - promptLen;
  if (finished && ownRun && gen >= 30 && !done(3)) { toast('Your opening, continued letter by letter. Every letter was a fresh guess.', 3400); T.complete(3); }
  else if (ownRun && gen >= 30 && !done(3)) T.complete(3);
  paintStory();
}
function writeLetter() {
  const p = LM.probs(logits, 0.7), id = LM.sampleFrom(p, genR);
  const top = [...p].map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]).slice(0, 5);
  nextBars.replaceChildren(el('span', { class: 'muted small' }, 'next letter:'), ...top.map(([v, i]) => el('span', { class: 'nb' + (i === id ? ' on' : '') }, el('b', {}, show(model.vocab[i])), `${Math.round(v * 100)}%`)));
  const gen = ids.length - promptLen;
  if (id === 0 || sess.t >= model.ctx - 1 || (sess.t >= model.ctx - 16 && model.vocab[id] === ' ') || (gen >= 60 && /[.!?]/.test(model.vocab[ids.at(-1)]) && model.vocab[id] === ' ')) { stopWrite(true); return; }
  ids.push(id); logits = sess.step(id); paintStory();
}
const show = c => c === ' ' ? '␣' : c === '\n' ? 'end' : c;

// Words of the current text, with their token positions (session position = 1 + text index; 0 is the story start).
function words() {
  const s = LM.decode(model, ids), out = []; let i = 0;
  while (i < s.length) {
    if (s[i] === ' ') { i++; continue; }
    let j = i; while (j < s.length && s[j] !== ' ') j++;
    out.push({ text: s.slice(i, j), a: i, b: j - 1, gen: i >= promptLen }); i = j;
  }
  return out;
}
let wordEls = [];
function paintStory() {
  if (!model) return;
  const ws = words();
  wordEls = ws.map((w, k) => el('button', { type: 'button', class: 'tw' + (w.gen ? ' gen' : '') + (k === selWord ? ' sel' : ''), onclick: () => tapWord(k) }, w.text));
  const kids = []; wordEls.forEach((e, k) => { if (k) kids.push(' '); kids.push(e); });
  if (writing) kids.push(el('span', { class: 'cur', 'aria-hidden': 'true' }));
  storyText.replaceChildren(el('span', { class: 'start-tag', title: 'the story-start mark the model reads first' }, '▸'), ' ', ...kids);
  paintAttention();
}
function tapWord(k) {
  if (writing) stopWrite();
  selWord = selWord === k ? -1 : k; paintStory();
  if (selWord < 0) return;
  const w = words()[k]; tapped.add(`${w.a}:${w.text}`);
  attCount.textContent = `words tapped: ${Math.min(3, tapped.size)}/3`;
  if (tapped.size >= 3 && !done(2)) { toast('Each word mixes in information from the earlier words it attends to.', 3200); T.complete(2); }
}
function attRow(posn) {
  const A = sess.att[posn][attLayer];
  if (attHead >= 0) return A[attHead];
  const out = new Float32Array(A[0].length); for (const h of A) for (let j = 0; j < h.length; j++) out[j] += h[j] / A.length; return out;
}
function paintAttention() {
  while (storySvg.firstChild) storySvg.firstChild.remove();
  wordEls.forEach(e => { e.style.background = ''; e.removeAttribute('data-pct'); });
  const startTag = storyText.querySelector('.start-tag'); if (startTag) { startTag.style.background = ''; startTag.removeAttribute('data-pct'); }
  if (selWord < 0 || !sess || selWord >= wordEls.length) return;
  const ws = words(), w = ws[selWord], qpos = w.b + 1;
  if (qpos >= sess.att.length) return;
  const a = attRow(qpos);
  const share = ws.map(x => { let s = 0; for (let j = x.a; j <= Math.min(x.b + 1, qpos); j++) s += a[j + 1] || 0; return s; }); // word + the space after it
  const startShare = a[0];
  const box = storyBox.getBoundingClientRect(), R = e => { const r = e.getBoundingClientRect(); return { x: r.left - box.left + r.width / 2, y: r.top - box.top, w: r.width, h: r.height }; };
  storySvg.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
  const q = R(wordEls[selWord]);
  const targets = ws.map((x, k) => ({ k, s: share[k], e: wordEls[k] })).filter(t => t.k <= selWord);
  if (startTag) targets.push({ k: -1, s: startShare, e: startTag });
  const ranked = targets.slice().sort((x, y) => y.s - x.s);
  ranked.forEach((t, r) => {
    const tint = Math.min(1, t.s * 2.2);
    if (t.k !== selWord) t.e.style.background = `rgba(255,111,145,${(tint * 0.75).toFixed(2)})`;
    if (r < 3 && t.s >= 0.05) t.e.setAttribute('data-pct', Math.round(t.s * 100) + '%');
    if (t.k === selWord || t.s < 0.04) return;
    const p = R(t.e), lift = 16 + Math.min(40, Math.abs(p.x - q.x) * 0.15);
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', `M${q.x},${q.y + 2} Q${(q.x + p.x) / 2},${Math.min(q.y, p.y) - lift} ${p.x},${p.y + 2}`);
    path.setAttribute('stroke', ACCENT); path.setAttribute('fill', 'none'); path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-width', (1 + t.s * 10).toFixed(1)); path.setAttribute('opacity', (0.35 + Math.min(0.65, t.s * 1.5)).toFixed(2));
    storySvg.append(path);
  });
  const best = ranked.find(t => t.k !== selWord);
  const own = share[selWord];
  attNote.textContent = `“${w.text}” (layer ${attLayer + 1}, ${attHead < 0 ? 'all heads' : 'head ' + (attHead + 1)}): ${Math.round(own * 100)}% on itself` + (best && best.s >= 0.04 ? `, most on “${best.k < 0 ? 'story start' : ws[best.k].text}” (${Math.round(best.s * 100)}%).` : '.');
}
new ResizeObserver(() => paintAttention()).observe(storyBox);
function tickWrite(dt) {
  if (!writing) return;
  writeT += dt; const per = reduced ? 0.01 : 0.04;
  let n = 0; while (writeT >= per && writing && n < 6) { writeT -= per; writeLetter(); n++; }
}

/* =====================================================================
   Panel 4: common sense quiz (the model scores two endings; it picks the likelier letters)
   ===================================================================== */
const QUIZ = [ // calibrated offline: the model gets 8 of these 13 wrong, most of them confidently
  ['the ice cream was left in the hot sun, so it', 'melted', 'froze'],
  ['tom dropped the glass on the floor and it', 'broke', 'smiled'],
  ['a cat has four', 'legs', 'wings'],
  ['it was raining, so lily took her', 'umbrella', 'sunglasses'],
  ['after the big dinner, max was', 'full', 'hungry'],
  ['the snow melted because the sun was', 'warm', 'cold'],
  ['fish live in the', 'water', 'trees'],
  ['the sun comes up in the', 'morning', 'night'],
  ['the balloon popped when it touched the', 'pin', 'pillow'],
  ['ben was thirsty, so he drank some', 'water', 'sand'],
  ['the egg fell off the table and', 'cracked', 'bounced'],
  ['he was three, and next year he will be', 'four', 'two'],
  ['the plant died because nobody gave it', 'water', 'toys'],
];
let qi = 0, answered = new Map(), wrongFound = new Set(), qOrder = QUIZ.map((_, i) => i);
const qText = el('p', { class: 'q-text' });
const qOpts = el('div', { class: 'q-opts' });
const qResult = el('div', { class: 'q-result', 'aria-live': 'polite' });
const qNext = button('Next question →', () => { qi = (qi + 1) % QUIZ.length; paintQuiz(); }, 'ghost');
const qDots = el('div', { class: 'q-dots', 'aria-hidden': 'true' });
const qCount = el('span', { class: 'muted small' }, 'wrong answers found: 0/3');
T.main.append(T.gate(4, el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, '4 · Common sense check'), el('span', { class: 'pill' }, 'same tiny transformer')),
  el('div', { class: 'quiz' }, qText, qOpts, qResult),
  el('div', { class: 'controls' }, qNext, el('span', { class: 'spacer' }), qDots),
  el('div', { class: 'chips-head' }, el('span', { class: 'note' }, 'The model scores each ending by how likely its letters are after the question.'), qCount))));

T.main.append(el('p', { class: 'credit' }, 'Reviews: “Sentiment Labelled Sentences” (Kotzias et al. 2015, UCI Machine Learning Repository, CC BY 4.0). Word vectors: GloVe (Global Vectors), the 50-number version learned from 6 billion words (Pennington, Socher & Manning 2014, Public Domain Dedication and License). Stories: TinyStories (Eldan & Li 2023, CDLA-Sharing-1.0). The transformer was trained offline for about 20 minutes on 18 million letters of those stories; your browser only runs it.'));

function paintQuiz() {
  const k = qOrder[qi], [q, good, bad] = QUIZ[k], swap = (k * 7) % 2 === 1;
  qText.replaceChildren(q + ' ', el('span', { class: 'blank' }, '____'));
  const opts = swap ? [bad, good] : [good, bad];
  qOpts.replaceChildren(...opts.map(o => button(o, () => answer(k, o), 'ghost big-opt')));
  const prev = answered.get(k);
  if (prev) reveal(k, prev); else qResult.replaceChildren(el('p', { class: 'muted' }, 'Which ending makes sense? Tap it, then see what the model thinks.'));
  qDots.replaceChildren(...qOrder.map((j, n) => el('span', { class: 'qd' + (n === qi ? ' cur' : '') + (answered.has(j) ? (scoreQ(j).modelRight ? ' ok' : ' bad') : '') }, answered.has(j) ? (scoreQ(j).modelRight ? '✓' : '✗') : '')));
}
const qCache = new Map();
function scoreQ(k) {
  if (qCache.has(k)) return qCache.get(k);
  const [q, good, bad] = QUIZ[k];
  const lg = LM.scoreContinuation(model, q, ' ' + good + '.'), lb = LM.scoreContinuation(model, q, ' ' + bad + '.');
  const pGood = 1 / (1 + Math.exp(lb - lg));
  const r = { pGood, modelRight: pGood > 0.5 }; qCache.set(k, r); return r;
}
function answer(k, choice) {
  if (!model) return;
  answered.set(k, choice); reveal(k, choice);
  const r = scoreQ(k);
  if (!r.modelRight) wrongFound.add(k);
  qCount.textContent = `wrong answers found: ${Math.min(3, wrongFound.size)}/3`;
  paintQuizDots();
  if (wrongFound.size >= 3 && !done(4)) { toast('Patterns in text are not the same as knowing how the world works.', 3600); T.complete(4); }
  else if (!r.modelRight && wrongFound.size < 3) toast(`Caught one! ${3 - wrongFound.size} more to find.`, 1800);
}
function paintQuizDots() { qDots.querySelectorAll('.qd').forEach((d, n) => { const j = qOrder[n]; d.className = 'qd' + (n === qi ? ' cur' : '') + (answered.has(j) ? (scoreQ(j).modelRight ? ' ok' : ' bad') : ''); d.textContent = answered.has(j) ? (scoreQ(j).modelRight ? '✓' : '✗') : ''; }); }
function reveal(k, choice) {
  const [, good, bad] = QUIZ[k], r = scoreQ(k), you = choice === good;
  qOpts.querySelectorAll('button').forEach(b => { b.disabled = true; b.classList.toggle('picked', b.textContent === choice); });
  const bar = (label, p, top) => el('div', { class: 'g' + (top ? ' top' : '') }, el('span', {}, label), el('span', { class: 'gt' }, el('span', { class: 'gf', style: { width: `${p * 100}%` } })), el('span', { class: 'gv' }, pct(p)));
  qResult.replaceChildren(
    el('p', { class: 'small-k' }, 'The model’s chances'),
    bar(good, r.pGood, r.pGood > 0.5), bar(bad, 1 - r.pGood, r.pGood <= 0.5),
    el('p', { class: 'verdict ' + (r.modelRight ? 'ok' : 'bad') }, r.modelRight
      ? `✓ The model agrees${you ? ' with you' : ''}: “${good}”. Stories often say that.`
      : `✗ The model picks “${bad}”. ${you ? 'You were right; ' : ''}its letters just look likelier after these words.`));
}

/* ---------- Loop ---------- */
const loop = new Loop(dt => { tickRev(dt); tickMap(dt); tickWrite(dt); });
resetRev(); paintTyped(); paintSlots();
loop.start(); revTrainBtn.classList.add('beckon'); // no auto-start: the learner presses ▶ Train to begin mission 1
document.addEventListener('visibilitychange', () => { if (document.hidden) loop.stop(); else loop.start(); });

LM.fetchModel(new URL('model.json', import.meta.url)).then(m => {
  model = m; writeBtn.disabled = false; paintQuiz();
  // A finished story to read in mission 3, written in one go (no live writing on arrival); watching it write waits for ✍️ Write.
  startWrite(); while (writing) writeLetter(); unbeckon(writeBtn); // mission 4 beckons the opening box first, then ✍️ Write
}).catch(() => { storyText.textContent = 'Could not load the transformer. Check your connection and reload.'; });

// When a mission completes, anything still running pauses so the finished state stays on screen (owner request).
T.onComplete(i => {
  if (i === 0 && revTraining) { stopRev(); revPaused.hidden = false; }
  if (writing) stopWrite();
});

// Each mission waits for the learner's own first move: beckon the control it starts with.
T.onStage(s => {
  if (s === 1) beckon(mapWrap);
  if (s === 2) beckon(storyBox);
  if (s === 3) { if (writing) stopWrite(); beckon(promptIn); }
  if (s === 4) { if (writing) stopWrite(); beckon(qOpts); }
});

window.__lang = {
  get acc() { return acc; }, get epoch() { return epoch; }, get revTraining() { return revTraining; }, get model() { return !!model; }, get writing() { return writing; },
  get text() { return model ? LM.decode(model, ids) : ''; }, get picks() { return picks.map(p => p == null ? null : WORDS[p].w); },
  get result() { return result ? WORDS[result.top[0][0]].w : null; }, quiz: () => QUIZ.map((_, k) => ({ k, q: QUIZ[k][0], ...scoreQ(k) })),
  pickWord: w => pick(wIdx.get(w)), starter, wordCount: () => wordEls.length, tapWord,
  quizGo: k => { qi = qOrder.indexOf(k); paintQuiz(); }, answer: k => answer(k, QUIZ[k][1]),
};
window.__langBoxes = () => labelBoxes.map(b => ({ w: WORDS[b.i].w, x: b.x, y: b.y }));
