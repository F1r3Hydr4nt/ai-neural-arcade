// Level 12: Drawn clues. Level 4's doodle recogniser reads sketched evidence; each reading becomes a fact
// for Level 9's rule engine. A misread sketch flows through the rules into a confident, wrong verdict.
import { tutorialPage, el, button, toggle, seg, stat, makeCanvas, toast, beckon, unbeckon } from '../../assets/js/arcade.js';
import { drawDoodle, drawingPad } from '../../assets/js/doodles.js';
import * as C from './clues.js';

const L = C.L, E = L.EMOJI;
const GUARD = 0.8;   // "double-check" threshold: readings less sure than this are held back

const T = tutorialPage(12, {
  intro: 'Four witnesses sketched what they saw. A neural network reads each sketch, and the rule engine from Level 9 solves the case from what it reads.',
  setup: {
    why: 'Level 4’s network could <b>see</b> doodles but not reason. Level 9’s rules could <b>reason</b> but not see. Here they work as a team, and you watch what happens when the eyes make a mistake.',
    steps: [
      ['The network reads.', 'Each witness sketch goes into the doodle network, which picks a word for it, like “tree” or “bed”, and says how sure it is.'],
      ['The words become facts.', 'Each word fills a blank in a clue, such as “Feathers were found in the ___”. The rules treat that fact as 100% true.'],
      ['The rules solve the case.', 'The rule engine chains the facts, step by step, until one pet is left as the thief.'],
      ['You change a sketch.', 'Draw your own clue, or load a smudged one, and follow how one misread word spreads through every step that rests on it.'],
    ],
    note: 'Why it matters: real systems often join a learned model to hand-written logic, and the logic can only be as right as what the model tells it.',
  },
  missions: [
    { concept: 'Neuro-symbolic systems', title: 'From scribble to fact',
      html: '<p>The network is good at pictures but cannot reason. The rules reason but cannot see. Here the network turns a sketch into a word, and that word becomes a fact the rules can use.</p>',
      try: 'Draw on the ✏️ Draw a clue pad (pick a Clue first if you like), and get the case solved from your sketch.' },
    { concept: 'Error propagation', title: 'One smudge, wrong pet',
      html: '<p>The rules treat every fact as 100% true. If the network misreads one sketch, every step built on it inherits the mistake, and the verdict comes out confident and wrong.</p>',
      try: 'Tap 🌀 Smudged sketch, or draw a sloppy clue, until the wrong pet is blamed.' },
  ],
});
const done = i => T.missions[i].classList.contains('done');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const pct = v => Math.round(v * 100) + '%';
const cap = s => s[0].toUpperCase() + s.slice(1);

/* ---------- State ---------- */
const net = C.loadNet();
const S = {};          // slot id -> { img, src: 'witness'|'smudge'|'you', meant, word, conf, share, opts }
let sel = 'sausages', guard = false, smudgeIdx = 0, result = null, truth = null, lastThief = null;
let padMeant = null, padHasInk = false;

function setSlot(id, img, src, meant) {
  const s = C.SLOTS.find(q => q.id === id);
  S[id] = { img, src, meant, ...C.read(net, img, s.kind) };
}
function witnessAll() { for (const s of C.SLOTS) setSlot(s.id, C.sketch(s.sketch), 'witness', s.truth); }

/* =====================================================================
   Panel 1: the case file
   ===================================================================== */
const statusPill = el('span', { class: 'pill' }, 'Reading…');
const rows = {};
for (const s of C.SLOTS) {
  const cv = makeCanvas(56, 56, { 'aria-hidden': 'true' });
  const thumb = el('div', { class: 'thumb' }, cv);
  const readline = el('div', { class: 'readline' }), sentence = el('div', { class: 'sentence' }), warn = el('div', { class: 'warnline' });
  const b = el('button', { class: 'slot', type: 'button', onclick: () => selectSlot(s.id, true) }, thumb, el('div', { class: 'sbody' }, readline, sentence, warn));
  Object.assign(b, { cv, thumb, readline, sentence, warn });
  rows[s.id] = b;
}
const cards = Object.fromEntries(L.PETS.map(p => {
  const st = el('span', { class: 'st' }, 'suspect');
  const c = el('div', { class: 'suspect' }, el('span', { class: 'face', 'aria-hidden': 'true' }, E[p]), el('span', { class: 'nm' }, p), st);
  c.st = st; return [p, c];
}));
const verdict = el('p', { class: 'verdict', 'aria-live': 'polite' });
const sRules = stat('How sure the rules are', '–'), sChance = stat('Chance every reading is right', '–');
const smudgeBtn = button('🌀 Smudged sketch', () => loadSmudge());
const resetBtn = button('↺ Witness sketches', () => { witnessAll(); solve(); toast('Back to the four clean witness sketches.'); }, 'ghost');
T.main.append(el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, '🎂 The case file'), statusPill),
  el('div', { class: 'flow', 'aria-hidden': 'true' }, el('span', {}, '✏️ sketch'), '→', el('span', { class: 'nn' }, '🧠 network reads it'), '→', el('span', {}, '📝 fact'), '→', el('span', { class: 'sym' }, '⚙️ rules'), '→', el('span', {}, '⚖️ verdict')),
  el('div', { class: 'slots', role: 'group', 'aria-label': 'The four clues. Tap one to redraw it.' }, Object.values(rows)),
  el('div', { class: 'suspects' }, Object.values(cards)),
  verdict,
  el('div', { class: 'stat-row' }, sRules, sChance),
  el('p', { class: 'note small' }, 'The rules are always certain once the case closes. The second number multiplies the network’s confidence in each reading: that is how likely the verdict really is.'),
  el('div', { class: 'controls' }, T.gate(1, smudgeBtn), resetBtn)));

/* =====================================================================
   Panel 2: draw a clue
   ===================================================================== */
const slotSeg = seg(C.SLOTS.map(s => `${s.icon} ${s.id === 'hates' ? 'mud' : s.id}`), i => selectSlot(C.SLOTS[i].id, false), C.SLOTS.findIndex(s => s.id === sel));
slotSeg.setAttribute('aria-label', 'Which clue to redraw'); slotSeg.classList.add('cols2');
const meantWrap = el('span');
let meantSeg;
const pad = drawingPad(280, { lineWidth: 16, onstroke: () => { padHasInk = true; useDrawing(); } });
pad.canvas.setAttribute('aria-label', 'Drawing pad. Draw the clue with your finger or mouse.');
const clearBtn = button('Clear', () => { pad.clear(); padHasInk = false; paintPad(); }, 'ghost');
const guessBox = el('div', { class: 'guesses', role: 'list', 'aria-label': 'What the network reads' });
const readout = el('p', { class: 'readout', 'aria-live': 'polite' });
const padNote = el('p', { class: 'note small' });
T.main.append(el('section', { class: 'panel', id: 'drawpanel' },
  el('div', { class: 'stage-head' }, el('h3', {}, '✏️ Draw a clue'), el('span', { class: 'pill' }, 'your sketch replaces the witness’s')),
  el('div', { class: 'pick' }, el('span', { class: 'note' }, 'Clue:'), slotSeg),
  el('div', { class: 'pick' }, el('span', { class: 'note' }, 'I’m drawing:'), meantWrap),
  el('div', { class: 'grid-2' },
    el('div', { class: 'pad-col' }, pad.canvas, el('div', { class: 'controls' }, clearBtn)),
    el('div', { class: 'col' }, guessBox, readout, padNote))));

/* =====================================================================
   Panel 3: how the error spreads
   ===================================================================== */
const guardTg = toggle(`Double-check shaky readings (under ${pct(GUARD)} sure)`, v => { guard = v; solve(); if (v) guardToast(); });
guardTg.classList.add('guard');
const spread = el('div', { class: 'spread', 'aria-live': 'polite' });
const notebook = el('ol', { class: 'notebook', 'aria-label': 'Every fact the rules wrote down, with the sketches it rests on' });
T.main.append(T.gate(1, el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, '🔗 How the error spreads'), el('span', { class: 'pill' }, 'the rules’ notebook')),
  spread,
  el('p', { class: 'sub' }, 'Notebook · icons show which sketches each fact rests on'),
  notebook,
  guardTg,
  el('p', { class: 'note small' }, 'Holding back unsure readings stops some errors, but the case may then stay unsolved. And a confident misread still slips through.'))));
T.main.append(el('p', { class: 'credit' }, 'Sketches from Google’s Quick, Draw! dataset (CC BY 4.0: a Creative Commons licence that allows reuse with credit), taken from the test set Level 4 never trained on. The reader is Level 4’s network (196 pixels → 32 → 6 words, 76% test accuracy). The rules are Level 9’s.'));

/* ---------- Drawing ---------- */
const slotDef = id => C.SLOTS.find(s => s.id === id);
function buildMeant() {
  const s = slotDef(sel), opts = C.OPTIONS[s.kind];
  if (!opts.includes(padMeant)) padMeant = S[sel].src === 'you' ? S[sel].meant : s.truth;
  meantSeg = seg(opts.map(o => `${E[o]} ${o}`), i => {
    padMeant = opts[i];
    if (S[sel].src === 'you') { S[sel].meant = padMeant; solve(); }
    paintPad();
  }, opts.indexOf(padMeant));
  meantSeg.setAttribute('aria-label', 'What you are drawing');
  meantWrap.replaceChildren(meantSeg);
}
function selectSlot(id, fromRow) {
  if (id !== sel) { sel = id; padMeant = null; pad.clear(); padHasInk = false; }
  slotSeg.set(C.SLOTS.findIndex(s => s.id === id));
  buildMeant(); paintSlots(false); paintPad();
  if (fromRow) {
    const p = document.getElementById('drawpanel'), r = p.getBoundingClientRect();
    if (r.top > innerHeight * 0.6 || r.bottom < 80) p.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  }
}
function useDrawing() {
  const img = pad.toVector();
  setSlot(sel, img, 'you', padMeant);
  solve(sel); paintPad();
}
function paintPad() {
  const s = slotDef(sel), opts = C.OPTIONS[s.kind];
  const r = S[sel];
  guessBox.replaceChildren(...opts.map((o, i) => {
    const v = r ? r.share[i] : null, fill = el('span');
    fill.style.width = v == null ? '0' : `${v * 100}%`;
    return el('div', { class: 'grow' + (r && r.word === o ? ' top' : ''), role: 'listitem' },
      el('span', { class: 'glab' }, `${E[o]} ${o}`), el('div', { class: 'bbar' }, fill), el('span', { class: 'mono' }, v == null ? '–' : pct(v)));
  }));
  padNote.textContent = `This blank needs a ${s.kind}, so the network only chooses between ${opts.join(', ')}.`;
  const ok = r.word === r.meant;
  if (!padHasInk) {
    readout.innerHTML = `The ${SRC[r.src]} now reads <b>${E[r.word]} ${r.word}</b> (${pct(r.conf)})${ok ? '' : `, but it meant ${r.meant}`}. Draw ${s.kind === 'pet' ? 'a' : 'the'} ${padMeant} to replace it.`;
    readout.className = 'readout' + (ok ? '' : ' bad'); return;
  }
  readout.innerHTML = ok
    ? `Reads <b>${E[r.word]} ${r.word}</b> (${pct(r.conf)}). New fact: “${factText(s, r.word)}”`
    : `Reads <b>${E[r.word]} ${r.word}</b>, not ${r.meant}! The rules now believe “${factText(s, r.word)}”`;
  readout.className = 'readout ' + (ok ? 'good' : 'bad');
}
const factText = (s, w) => s.kind === 'pet' ? `The ${w} ${E[w]} hates mud.` : `${s.before} ${L.AT[w]} ${E[w]}.`;

/* ---------- Smudged presets ---------- */
function loadSmudge() {
  const id = C.SMUDGE_ORDER[smudgeIdx++ % C.SMUDGE_ORDER.length], s = slotDef(id);
  witnessAll();
  setSlot(id, C.sketch(s.smudge), 'smudge', s.truth);
  if (sel !== id) selectSlot(id, false);
  solve(id);
  const r = S[id];
  if (!guard) toast(`A smudged ${s.truth} sketch: the network reads “${r.word}” (${pct(r.conf)} sure).`, 3000);
  else guardToast();
}
function guardToast() {
  const held = C.SLOTS.filter(s => S[s.id].conf < GUARD);
  if (held.length) toast(`Held back: ${held.map(s => `${s.icon} ${pct(S[s.id].conf)}`).join(', ')}. The case waits for clearer sketches.`, 3200);
  else if (C.SLOTS.some(s => S[s.id].word !== S[s.id].meant)) toast('The misread is confident, so the double-check lets it through.', 3200);
}

/* ---------- Solve and paint ---------- */
function solve(changed = null) {
  result = C.solveWithRoots(C.cluesFrom(S, 'word', guard ? GUARD : 0));
  truth = C.solveWithRoots(C.cluesFrom(S, 'meant'));
  paintSlots(changed); paintCase(); paintSpread(changed);
  checkMissions(changed);
}
const misread = id => S[id].word !== S[id].meant;
const heldBack = id => guard && S[id].conf < GUARD;
const SRC = { witness: 'witness sketch', smudge: 'smudged sketch', you: 'your sketch' };

function paintSlots(changed) {
  C.SLOTS.forEach((s, i) => {
    const r = S[s.id], row = rows[s.id], held = heldBack(s.id), bad = misread(s.id) && !held;
    const g = row.cv.ctx; g.fillStyle = '#0a0c1c'; g.fillRect(0, 0, 56, 56); drawDoodle(g, r.img, 0, 0, 2);
    row.classList.toggle('sel', s.id === sel); row.classList.toggle('bad', bad);
    row.setAttribute('aria-pressed', String(s.id === sel));
    row.setAttribute('aria-label', `${s.icon} clue: ${SRC[r.src]}, read as ${r.word}, ${pct(r.conf)} sure${bad ? `, but it meant ${r.meant}` : ''}. Tap to redraw.`);
    row.readline.replaceChildren(
      el('span', { class: 'chip' + (held ? ' held' : '') }, `${E[r.word]} ${r.word}`),
      el('span', { class: 'conf' + (r.conf < GUARD ? ' low' : '') }, `${pct(r.conf)} sure`),
      el('span', { class: 'src' }, SRC[r.src]));
    row.sentence.replaceChildren(s.icon + ' ', ...(s.kind === 'pet'
      ? ['The ', el('b', {}, `${r.word} ${E[r.word]}`), ' hates mud.']
      : [`${s.before} `, el('b', {}, `${L.AT[r.word]} ${E[r.word]}`), '.']));
    row.sentence.classList.toggle('off', held);
    row.warn.textContent = held ? `Held back: not sure enough` : bad ? `⚠ Misread: the sketch meant ${r.meant}` : '';
    if (changed === s.id || changed === 'all') {
      const d = changed === 'all' ? `${0.25 + i * 0.35}s` : '0s';
      for (const e of [row.thumb, row.readline, row.sentence]) { e.classList.remove('scan', 'reveal'); void e.offsetWidth; e.style.setProperty('--d', e === row.thumb ? d : `calc(${d} + .5s)`); }
      if (!reduced) { row.thumb.classList.add('scan'); row.readline.classList.add('reveal'); row.sentence.classList.add('reveal'); }
    }
  });
}

function paintCase() {
  const { cs, thief } = result, real = truth.thief, wrong = cs.status === 'closed' && real && thief !== real;
  for (const p of L.PETS) {
    const c = cards[p], isT = thief === p, clear = cs.F.has(`innocent:${p}`), isReal = wrong && real === p;
    c.className = 'suspect' + (isT ? ' thief' : clear && !isReal ? ' cleared' : '') + (isReal ? ' real' : '');
    c.st.textContent = isT ? (wrong ? 'blamed!' : 'thief!') : isReal ? 'really did it' : clear ? 'innocent' : 'suspect';
  }
  const pill = cs.status === 'closed' ? (wrong ? ['wrong', 'Closed · wrong pet'] : ['closed', 'Case closed']) : cs.status === 'contradiction' ? ['contradiction', 'Contradiction'] : ['stuck', 'Stuck'];
  statusPill.className = 'pill ' + pill[0]; statusPill.textContent = pill[1];
  if (cs.status === 'closed') {
    verdict.innerHTML = `Case closed: the <b>${E[thief]} ${thief}</b> stole the cake.` +
      (wrong ? ` <span class="wr">✗ Wrong pet!</span> The sketches really showed the ${E[real]} ${real} did it.` : real === thief ? ' ✓ That matches what the sketches really show.' : '');
    verdict.className = 'verdict ' + (wrong ? 'wrong' : 'good');
    if (!wrong && T.stage() === 1 && !done(1)) verdict.innerHTML += ' Now tap <b>🌀 Smudged sketch</b> below.';
  } else if (cs.status === 'contradiction') {
    const [a, b] = cs.contradiction;
    verdict.innerHTML = `The rules hit a contradiction: <b>${L.factText(a)}</b> clashes with <b>${L.factText(b)}</b> The clues can’t all be true.`;
    verdict.className = 'verdict wrong';
  } else {
    verdict.innerHTML = `Stuck: the facts the rules trust don’t point to one pet. ${guard ? 'Redraw the held-back clue more clearly.' : 'A clue is missing or unhelpful.'}`;
    verdict.className = 'verdict';
  }
  sRules.set(cs.status === 'closed' ? '100% sure' : cs.status === 'stuck' ? 'undecided' : 'confused');
  const used = C.SLOTS.filter(s => !heldBack(s.id));
  const chance = used.reduce((a, s) => a * S[s.id].conf, 1);
  sChance.set(pct(chance)); sChance.classList.toggle('warn', chance < 0.8);
  if (cs.status === 'closed' && lastThief && thief !== lastThief && wrong) statusPill.animate?.([{ transform: 'scale(1.25)' }, { transform: 'scale(1)' }], { duration: 400 });
  lastThief = cs.status === 'closed' ? thief : null;
}

const RULE = Object.fromEntries(L.RULES.map(r => [r.id, r]));
function paintSpread(changed) {
  const { cs, roots } = result;
  const bad = C.SLOTS.filter(s => misread(s.id) && !heldBack(s.id)).map(s => s.id);
  const keys = [...cs.F.keys()];
  const tainted = k => bad.some(id => roots.get(k)?.has(id));
  const nT = keys.filter(tainted).length;
  const meter = el('div', { class: 'meter', 'aria-hidden': 'true' }, keys.map(k => el('i', { class: tainted(k) ? 't' : '' })));
  if (bad.length) {
    const names = bad.map(id => `${slotDef(id).icon} ${slotDef(id).id === 'hates' ? 'mud' : id}`).join(' and ');
    spread.innerHTML = `<b>${nT} of ${keys.length} facts</b> rest on the misread ${names} sketch. Each one is wrong or unproven, yet the rules used it without doubt.`;
    spread.className = 'spread bad';
  } else {
    spread.innerHTML = `Every reading matches its sketch, so all <b>${keys.length} facts</b> are sound.`;
    spread.className = 'spread';
  }
  spread.append(meter, el('div', { class: 'mkey', 'aria-hidden': 'true' }, el('span', {}, el('i', {}), 'sound fact'), el('span', {}, el('i', { class: 't' }), 'rests on a misread')));
  const thiefKey = keys.find(k => k.startsWith('thief:'));
  const stagger = changed && !reduced;
  notebook.replaceChildren(...keys.map((k, i) => {
    const f = cs.F.get(k), t = tainted(k), isClue = !!f.clue;
    const icons = C.SLOTS.filter(s => roots.get(k)?.has(s.id)).map(s => s.icon).join('');
    const li = el('li', { class: (isClue ? 'clue-f' : '') + (t ? ' taint' : '') + (k === thiefKey ? ' big' + (t ? '' : ' ok') : '') + (stagger ? ' reveal' : '') },
      el('span', { class: 'n' }, isClue ? '✏️' : String(f.n)),
      el('span', {}, f.text, el('span', { class: 'r' }, isClue ? `read from a sketch${t ? ' · ⚠ misread' : ''}` : `${RULE[f.rule].icon} ${RULE[f.rule].name}${t ? ' · ⚠ built on a misread' : ''}`)),
      el('span', { class: 'roots', title: 'Rests on these sketches' }, icons));
    if (stagger) li.style.setProperty('--d', `${(changed === 'all' ? 1.2 : 0.2) + i * 0.06}s`);
    return li;
  }));
}

/* ---------- Missions ---------- */
function checkMissions(changed) {
  const { cs, thief } = result;
  if (changed && changed !== 'all' && S[changed]?.src === 'you' && !misread(changed) && cs.status === 'closed' && !done(0)) {
    toast(`Your ${S[changed].word} sketch became a fact, and the rules closed the case.`, 3200); T.complete(0);
  }
  // Mission 2 only counts once it is showing, so a sloppy first drawing doesn't skip it unread.
  const wrong = T.stage() >= 1 && cs.status === 'closed' && truth.thief && thief !== truth.thief && C.SLOTS.some(s => misread(s.id) && !heldBack(s.id));
  if (wrong && !done(1)) {
    const id = C.SLOTS.find(s => misread(s.id)).id;
    setTimeout(() => { toast(`One ${pct(S[id].conf)} guess, and the rules blame the ${thief} with total certainty.`, 3500); T.complete(1); }, reduced ? 0 : 900);
  }
}

/* ---------- Go ---------- */
witnessAll();
buildMeant();
solve('all');
paintPad();
beckon(pad.canvas);   // mission 1 starts with the learner's first stroke
// Mission 2 starts with the learner's own press: a wrong verdict left over from mission 1 is put back first.
T.onStage(s => {
  if (s !== 1) return;
  unbeckon(pad.canvas);
  if (C.SLOTS.some(q => misread(q.id))) { witnessAll(); pad.clear(); padHasInk = false; solve('all'); paintPad(); }
  beckon(smudgeBtn); paintCase();
});

window.__drawn = {
  get S() { return S; }, get status() { return result.cs.status; }, get thief() { return result.thief; }, get truth() { return truth.thief; },
  get sel() { return sel; },
  // test helper: draw a dataset-style sketch onto the pad (as if drawn by hand)
  drawSketch(name) { const g = pad.canvas.getContext('2d'); pad.clear(); const img = C.sketch(name); g.fillStyle = '#F6F1E7'; for (let p = 0; p < 784; p++) if (img[p] > 0.3) g.fillRect((p % 28) * 10, Math.floor(p / 28) * 10, 10, 10); padHasInk = true; useDrawing(); },
};
