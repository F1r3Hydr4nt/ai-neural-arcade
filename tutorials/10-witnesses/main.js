// Level 10: Unreliable witnesses. The Level 9 mystery, but the evidence is shaky:
// every suspect has a probability bar, each witness has a reliability slider, the engine names the
// most likely explanation (never a proof).
import { tutorialPage, el, button, toggle, seg, slider, LineChart, toast, beckon, unbeckon } from '../../assets/js/arcade.js';
import * as B from './bayes.js';

const T = tutorialPage(10, {
  intro: 'Same stolen cake, but now the clues come from witnesses who get things wrong. No more proofs: the detective weighs each claim and keeps a probability for every pet.',
  setup: {
    why: '<b>In short:</b> Witnesses can be wrong, so the detective keeps a chance for each pet and updates it with every claim. Then a test settles what the claims alone can’t.',
  },
  missions: [
    { concept: 'Probabilistic reasoning', title: 'Bars, not verdicts',
      html: '<p>Each pet gets a probability bar. A witness claim nudges the bars, but nobody drops to zero: the witness might be wrong.</p>',
      try: 'Press Hear next ▸ to let the owl speak, and watch the bars.' },
    { concept: 'Bayesian updating', title: 'How much do you trust them?',
      html: '<p>Belief after = belief before × how well each story fits the claim. A trusted witness moves the bars a lot; a coin-flip witness moves them not at all.</p>',
      try: 'Drag the “How often … is right” slider of a witness you heard down to 50%, then up to 90% or more.' },
    { concept: 'Abductive reasoning', title: 'Best explanation',
      html: '<p>The witnesses disagree, so someone is wrong. The detective picks the story that best explains all the evidence and says how sure it is. That is a best guess, never a proof.</p>',
      try: 'Press Hear next ▸ until all three witnesses and the paw prints are in, then read “The best explanation”.' },
    { concept: 'Causal inference', title: 'Test it',
      html: '<p>Witnesses and found prints only show what goes together, so the cat and the dog are both still possible. An <b>experiment</b> can settle it: make each suspect walk through mud, and compare the prints they cause with the ones by the cake.</p>',
      try: 'In the paw prints card, tap 🐶 Test the dog, then 🐱 Test the cat, and follow what the test revealed.' },
  ],
});

const done = i => T.missions[i].classList.contains('done');
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const ACCENT = css('--accent') || '#B18CFF', PINK = '#FF6F91', INK = '#F6F1E7', INK3 = '#8D90B8', LINE = '#3A4080';
const COL = { cat: '#FFB84D', dog: '#6FB7FF', bird: '#5EE6C9' };
const E = B.EMOJI, W = Object.fromEntries(B.WITNESSES.map(w => [w.id, w]));
const pct = v => `${Math.round(v * 100)}%`;
const pct1 = v => (v < 0.01 && v > 0 ? '<1%' : pct(v));

/* ---------- State ---------- */
const ev = { heard: { owl: false, mouse: false, frog: false }, r: Object.fromEntries(B.WITNESSES.map(w => [w.id, w.r])), prints: 'none', tests: { cat: false, dog: false } };
let probs = B.suspectProbs(B.posterior(ev)), before = { ...probs };
const seenR = Object.fromEntries(B.WITNESSES.map(w => [w.id, { lo: false, hi: false }]));

/* =====================================================================
   Panel 1: the suspects' probability bars
   ===================================================================== */
const bars = Object.fromEntries(B.PETS.map(p => {
  const fill = el('span', { class: 'fill', style: { background: COL[p] } }), gh = el('span', { class: 'ghost', 'aria-hidden': 'true' });
  const pc = el('span', {}, '33%'), dl = el('span', { class: 'delta' }, '');
  const row = el('div', { class: 'pbar' },
    el('span', { class: 'face', 'aria-hidden': 'true' }, E[p]),
    el('div', {}, el('span', { class: 'nm' }, p), el('div', { class: 'track' }, fill, gh)),
    el('div', { class: 'pct' }, pc, dl));
  Object.assign(row, { fill, gh, pc, dl }); return [p, row];
}));
const bubble = el('p', { class: 'bubble', 'aria-live': 'polite' }, 'Three witnesses saw something. Nobody has spoken yet, so every pet is equally likely. Press “Hear next ▸” to hear the first one.');
const hearBtn = button('Hear next ▸', () => hearNext());
const resetBtn = button('Reset', () => resetCase(), 'ghost');
const chartBox = el('div');
T.main.append(el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, '🎂 Who took the cake?'), el('span', { class: 'pill' }, 'probabilities')),
  el('div', { class: 'pbars', role: 'group', 'aria-label': 'Probability that each pet is the thief' }, Object.values(bars)),
  el('p', { class: 'hint' }, 'Chance each pet is the thief; the three add up to 100%. The thin white line marks where the bar was before the last clue, and the small number shows the change.'),
  bubble,
  el('div', { class: 'controls', style: { marginTop: '12px' } }, hearBtn, resetBtn),
  el('p', { class: 'sub', style: { marginTop: '16px' } }, 'Thief chance after each clue (%)'),
  chartBox));
const chart = new LineChart(chartBox, { series: B.PETS.map(p => ({ name: `${E[p]} ${p}`, color: COL[p] })), yMin: 0, yMax: 100, height: 130, maxPoints: 40, xLabel: 'clues heard →' });
const hist = B.PETS.map(() => []);
let lastTag = null;

/* =====================================================================
   Panel 2: the evidence
   ===================================================================== */
const cards = {};
for (const w of B.WITNESSES) {
  const push = el('div', { class: 'push' });
  const tg = toggle(el('span', { class: 'sr-only' }, `Hear the ${w.name}`), v => setHeard(w.id, v, true));
  const sl = slider({ label: `How often the ${w.name.toLowerCase()} is right`, min: 0.5, max: 0.95, step: 0.05, value: w.r, format: pct, oninput: v => setR(w.id, v) });
  const card = el('div', { class: 'card off' },
    el('div', { class: 'top' }, el('span', { class: 'who', 'aria-hidden': 'true' }, w.icon),
      el('div', { class: 'quote' }, `“${w.quote}”`, el('small', {}, `${w.name} · claims ${B.statement(w)}`)), tg),
    T.gate(1, sl), push);
  Object.assign(card, { tg, sl, push }); cards[w.id] = card;
}
const printsSeg = seg(['Not checked', '🔍 Found'], i => setPrints(['none', 'found'][i], true), 0);
printsSeg.setAttribute('aria-label', 'Muddy paw prints by the cake');
const printsNote = el('div', { class: 'push' });
// Mission 4: the paw experiment (an intervention: we make each suspect leave prints and compare).
const TEST_LABEL = { cat: '🐱 Test the cat', dog: '🐶 Test the dog' }, TEST_DONE = { cat: '🐱 ✓ Match', dog: '🐶 ✗ No match' };
const testBtns = Object.fromEntries(['cat', 'dog'].map(p => [p, button(TEST_LABEL[p], () => runTest(p), 'ghost')]));
const testRow = el('div', { class: 'paw-test' }, el('p', { class: 'sub' }, 'Experiment: walk each suspect through mud'), el('div', { class: 'controls' }, testBtns.dog, testBtns.cat));
const printsCard = el('div', { class: 'card off' },
  el('div', { class: 'top' }, el('span', { class: 'who', 'aria-hidden': 'true' }, E.prints),
    el('div', { class: 'quote' }, 'Muddy paw prints next to the cake?', el('small', {}, 'The dog loves mud, the cat dislikes it, the bird has no paws.'))),
  printsSeg, printsNote, T.gate(3, testRow));
T.main.append(el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'The evidence'), el('span', { class: 'pill' }, 'switch on to hear')),
  el('div', { class: 'evid' }, Object.values(cards), T.gate(2, printsCard))));

/* =====================================================================
   Panel 3: best explanation + where was everyone
   ===================================================================== */
const verdict = el('p', { class: 'verdict', 'aria-live': 'polite' });
const explHead = el('p', { class: 'sub' }, 'Top 3 of the 6 possible stories');
const explList = el('ol', { class: 'why-list', 'aria-label': 'The three most likely explanations' });
const whereTable = el('table', { class: 'where', 'aria-label': 'Chance that each pet was in each place' });
T.main.append(T.gate(2, el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'The best explanation'), el('span', { class: 'pill' }, 'abduction')),
  verdict,
  el('div', { class: 'grid-2' },
    el('div', {}, explHead, explList),
    el('div', {}, el('p', { class: 'sub' }, 'Where was everyone? (chance)'), whereTable,
      el('p', { class: 'note', style: { margin: '8px 0 0' } }, 'Level 9 could only tick or cross these cells. With shaky evidence every cell keeps a chance.'))))));

T.main.append(el('p', { class: 'credit' }, 'How it works: Bayes’ rule over the 6 ways the pets could have been spread over the bed, the house and the tree. Each story starts at 1 in 6. A witness who is right r of the time multiplies the stories that match their claim by r and the others by 1 − r; the prints multiply each story by how likely the pet in the house is to leave muddy prints. Then everything is rescaled to add up to 100%.'));

/* =====================================================================
   Updates
   ===================================================================== */
function update(tag, why) {
  const post = B.posterior(ev);
  const next = B.suspectProbs(post);
  if (tag !== lastTag || !hist[0].length) { before = { ...probs }; B.PETS.forEach((p, i) => hist[i].push(next[p] * 100)); }
  else B.PETS.forEach((p, i) => { hist[i][hist[i].length - 1] = next[p] * 100; });
  B.PETS.forEach((p, i) => { if (hist[i].length > 40) hist[i].shift(); chart.set(i, hist[i]); });
  lastTag = tag; probs = next;
  paintBars(); paintCards(); paintExpl(post);
  if (why) { bubble.innerHTML = why; bubble.classList.remove('flash'); void bubble.offsetWidth; bubble.classList.add('flash'); }
}

function paintBars() {
  const top = B.PETS.reduce((a, b) => (probs[a] >= probs[b] ? a : b));
  const sorted = B.PETS.map(p => probs[p]).sort((a, b) => b - a), clear = sorted[0] - sorted[1] > 0.005;
  for (const p of B.PETS) {
    const b = bars[p], v = probs[p], d = Math.round((v - before[p]) * 100);
    b.fill.style.width = `${Math.max(1.5, v * 100)}%`; b.gh.style.left = `calc(${before[p] * 100}% - 1px)`;
    b.gh.hidden = Math.abs(v - before[p]) < 0.005;
    b.pc.textContent = pct1(v); b.dl.textContent = d ? `${d > 0 ? '+' : ''}${d}` : '';
    b.classList.toggle('top', p === top && clear);
    b.setAttribute('aria-label', `${p}: ${pct1(v)} chance of being the thief`);
  }
}

// After the paw test closes the case, any witness whose claim contradicts it is marked unreliable (owner request).
const closedThief = () => (ev.prints === 'found' && ev.tests.cat && ev.tests.dog ? B.PETS.find(p => probs[p] >= 0.995) : null);
const contradicts = (w, thief) => (w.place === 'house') !== (w.pet === thief);
function paintCards() {
  const thief = closedThief();
  for (const w of B.WITNESSES) {
    const c = cards[w.id], on = ev.heard[w.id], r = ev.r[w.id], f = B.oddsFactor(r);
    c.classList.toggle('on', on); c.classList.toggle('off', !on);
    c.push.innerHTML = r <= 0.5 ? 'A coin flip: <b>tells you nothing</b>, bars stay put.'
      : `Stories that match the claim get <b>×${f.toFixed(f < 10 ? 1 : 0)}</b> the weight of stories that don't.`;
    if (!on) c.push.innerHTML += ' <span class="muted">(not heard yet)</span>';
    const liar = !!thief && on && contradicts(w, thief);
    c.classList.toggle('liar', liar);
    if (liar) c.push.innerHTML = `<b class="liar-tag">✗ Unreliable witness:</b> the paw test proved the ${w.name.toLowerCase()}’s claim wrong.`;
  }
  printsCard.classList.toggle('on', ev.prints !== 'none'); printsCard.classList.toggle('off', ev.prints === 'none');
  printsNote.innerHTML = ev.prints === 'found' ? 'Found by the cake: <b>the pet in the house caused them</b>, so they count as evidence.'
    : 'Nobody has looked yet.';
}

const placeTxt = { bed: 'on the bed', house: 'in the house', tree: 'in the tree' };
function story(x) {
  const parts = B.PETS.map(p => `<b>${E[p]} ${p}</b> ${placeTxt[x.w[p]]}`).join(', ');
  const heardAny = B.WITNESSES.some(w => ev.heard[w.id]);
  const wrong = !heardAny ? '' : x.wrong.length ? `<br><span class="bad">✗ Wrong: ${x.wrong.map(w => `${w.icon} ${w.name.toLowerCase()}`).join(', ')}</span>` : '<br><span class="ok">✓ Every witness right</span>';
  return `${parts}${wrong}`;
}
function paintExpl(post) {
  const ex = B.explanations(ev), best = ex[0], heardAll = B.WITNESSES.every(w => ev.heard[w.id]);
  const anything = B.WITNESSES.some(w => ev.heard[w.id]) || ev.prints === 'found';
  const sp = B.suspectProbs(post), sure = B.PETS.find(p => sp[p] >= 0.995);
  const closed = anything && sure && ev.prints === 'found' && ev.tests.cat && ev.tests.dog;
  explHead.textContent = closed ? 'The solved case' : 'Top 3 of the 6 possible stories';
  if (closed) {
    // The test settles the thief, so every story left has the same thief: show that as one solved line at 100%.
    const wrong = B.WITNESSES.filter(w => ev.heard[w.id] && contradicts(w, sure));
    explList.replaceChildren(el('li', { class: 'expl best' },
      el('div', { class: 'story', html: `<b>${E[sure]} ${sure}</b> in the house took the cake` + (wrong.length ? `<br><span class="bad">✗ Wrong: ${wrong.map(w => `${w.icon} ${w.name.toLowerCase()}`).join(', ')}</span>` : '') }),
      el('div', { class: 'pp' }, '100%'),
      el('div', { class: 'mini', 'aria-hidden': 'true' }, el('span', { style: { width: '100%' } }))),
      el('li', { class: 'note', style: { listStyle: 'none', margin: '6px 0 0' } }, 'Only where the others were is still a guess: see the table.'));
  } else explList.replaceChildren(...ex.slice(0, 3).map((x, i) => el('li', { class: 'expl' + (i === 0 && anything ? ' best' : '') },
    el('div', { class: 'story', html: story(x) }), el('div', { class: 'pp' }, pct1(x.p)),
    el('div', { class: 'mini', 'aria-hidden': 'true' }, el('span', { style: { width: `${x.p * 100}%` } })))));
  if (closed) {
    const wrong = B.WITNESSES.filter(w => ev.heard[w.id] && contradicts(w, sure));
    verdict.innerHTML = `<b>Case closed: the ${E[sure]} ${sure} took them.</b> The paw test showed which pet makes prints like the ones by the cake, so this is no longer a best guess.` +
      (wrong.length ? ` The <b>${wrong.map(w => `${w.icon} ${w.name.toLowerCase()}`).join(' and ')}</b> was the unreliable witness.` : '');
  } else if (!anything) verdict.innerHTML = 'No evidence yet, so all 6 stories are equally likely: <b>17% each</b>. Hear a witness.';
  else if (ex[1].p > best.p - 0.005) {
    const tied = ex.filter(x => x.p > best.p - 0.005);
    verdict.innerHTML = `<b>A tie:</b> ${tied.length} stories explain the evidence equally well (${pct(best.p)} each), with ${[...new Set(tied.map(x => `the ${E[x.thief]} ${x.thief}`))].join(' or ')} as thief. More evidence is needed to choose.`;
  } else {
    const wrong = best.wrong.length ? ` That means the <b>${best.wrong.map(w => `${w.icon} ${w.name.toLowerCase()}`).join(' and ')}</b> got it wrong.` : '';
    verdict.innerHTML = `<b>Best explanation: the ${E[best.thief]} ${best.thief} took them</b>, while the ${B.PETS.filter(p => p !== best.thief).map(p => `${p} was ${placeTxt[best.w[p]]}`).join(' and the ')}.${wrong} ` +
      `<b>${pct(best.p)} sure</b>, so not a proof: ${pct(1 - best.p)} it's another story.` + (heardAll ? '' : ' <span class="muted">Not all evidence heard yet.</span>');
  }
  const g = B.placeProbs(post);
  whereTable.replaceChildren(
    el('tr', {}, el('th', {}, ''), B.PLACES.map(q => el('th', {}, el('span', { class: 'e', 'aria-hidden': 'true' }, E[q]), q))),
    ...B.PETS.map(p => el('tr', {}, el('th', {}, el('span', { class: 'e', 'aria-hidden': 'true' }, E[p]), p),
      B.PLACES.map(q => el('td', { style: { background: `rgba(177,140,255,${(0.06 + g[p][q] * 0.75).toFixed(2)})` } }, pct1(g[p][q]))))));
}

/* ---------- Actions ---------- */
function setHeard(id, v, byHand) {
  ev.heard[id] = v; cards[id].tg.checked = v;
  if (v) unbeckon(hearBtn);
  const w = W[id];
  update(`heard:${id}:${v}`, v ? `${w.icon} <b>${w.name}:</b> “${w.quote}” <span class="muted">(right ${pct(ev.r[id])} of the time)</span>` : `${w.icon} The ${w.name.toLowerCase()}'s claim is set aside. The bars go back.`);
  if (v) { const s = seenR[id]; s.lo = s.hi = false; }
  if (byHand && v && !done(0)) {
    const lowest = Math.min(...B.PETS.map(p => probs[p]));
    if (lowest > 0) { T.complete(0); toast(`Bars moved, but nobody hit zero (lowest ${pct1(lowest)}).`, 2600); }
  }
  checkAll();
}
function setR(id, v) {
  ev.r[id] = v;
  update(`r:${id}`, null);
  if (!ev.heard[id]) { bubble.innerHTML = `The ${W[id].name.toLowerCase()} hasn't spoken yet, so trust doesn't matter. Switch it on first.`; return; }
  const s = seenR[id], hadLo = s.lo, hadHi = s.hi;
  if (v <= 0.55) s.lo = true;
  if (v >= 0.9) s.hi = true;
  const f = B.oddsFactor(v);
  bubble.innerHTML = v <= 0.5 ? `${W[id].icon} At 50% the ${W[id].name.toLowerCase()} is a coin flip. <b>Their claim moves nothing.</b>`
    : `${W[id].icon} Trusting the ${W[id].name.toLowerCase()} ${pct(v)}: stories where ${B.statement(W[id])} get <b>×${f.toFixed(f < 10 ? 1 : 0)}</b> weight.`;
  if (!done(1)) {
    if (s.lo && s.hi) T.complete(1);
    else if ((s.lo && !hadLo) || (s.hi && !hadHi)) toast(s.lo ? 'Coin-flip witness: bars barely move. Now slide up to 90%+.' : 'Trusted witness: big shift! Now slide down to 50%.', 2600);
  }
}
function setPrints(mode, byHand) {
  ev.prints = mode; printsSeg.set(['none', 'found'].indexOf(mode));
  const msg = mode === 'found' ? `${E.prints} <b>Muddy prints found by the cake.</b> The bird has no paws, and the dog loves mud.`
    : `${E.prints} Paw prints set aside.`;
  update(`prints:${mode}`, msg);
  checkAll();
}
function runTest(p) {
  if (p === 'cat' && !ev.tests.dog) return toast('Test the dog first.', 1800);
  if (ev.prints !== 'found') setPrints('found', false);
  ev.tests[p] = true;
  testBtns[p].textContent = TEST_DONE[p]; testBtns[p].disabled = true; unbeckon(testBtns[p]);
  update(`test:${p}`, p === 'cat'
    ? '🐱 The cat walks through mud: <b>small round prints, no claw marks. They match the prints by the cake.</b> A cat made them.'
    : '🐶 The dog walks through mud: <b>big prints with claw marks. Not a match:</b> the dog did not make the prints by the cake. The bird has no paws, so that leaves the cat. Test it to be sure.');
  if (p === 'dog') { testBtns.cat.disabled = false; testBtns.cat.title = ''; beckon(testBtns.cat); toast('Not the dog. Now test the 🐱 cat.', 2200); }
  else if (T.stage() >= 3) tour();
}
// After the cat test: walk the learner through what happened (prints, bars, the unreliable witness, the verdict),
// then mark the mission done.
let tourT, tourOn = false;
function tour() {
  const thief = closedThief(); if (!thief) return;
  const liars = B.WITNESSES.filter(w => ev.heard[w.id] && contradicts(w, thief));
  const names = liars.map(w => `${w.icon} ${w.name.toLowerCase()}`).join(' and ');
  const steps = [
    [printsCard, `🔍 The prints match the ${E[thief]} ${thief}, not the 🐶 dog.`],
    [bars[thief].closest('.panel'), `📊 So the ${E[thief]} ${thief} jumps to 100%. Everyone else drops to 0%.`],
    ...liars.map(w => [cards[w.id], `${w.icon} The ${w.name.toLowerCase()} claimed ${B.statement(w)}. The test proved that wrong: <b>the ${w.name.toLowerCase()} was the unreliable witness.</b>`]),
    [verdict.closest('.panel'), `✅ Case closed: the ${E[thief]} ${thief} took the cake${names ? `, and the ${names} got it wrong` : ''}.`],
  ];
  tourOn = true; let i = 0;
  const next = () => {
    if (!tourOn) return;
    if (i >= steps.length) {
      tourOn = false;
      if (!done(3)) { T.complete(3); setTimeout(() => toast(`Case closed by an experiment: the ${thief} did it${names ? ` and the ${names} was the unreliable witness` : ''}. Watching alone could not prove it.`, 4200), 3800); }
      return;
    }
    const [target, msg] = steps[i++];
    T.show(target, 'center'); spot(target); toastHtml(msg, 3000);
    tourT = setTimeout(next, 3300);
  };
  next();
}
function spot(e) { e.classList.remove('tour-spot'); void e.offsetWidth; e.classList.add('tour-spot'); setTimeout(() => e.classList.remove('tour-spot'), 3000); }
function toastHtml(msg, ms) { const tmp = el('div', { html: msg }); toast(tmp.textContent, ms); }
// The dog is tested first; the cat (the answer) unlocks only after that.
function resetTests() {
  clearTimeout(tourT); tourOn = false;
  for (const p of ['cat', 'dog']) { ev.tests[p] = false; testBtns[p].textContent = TEST_LABEL[p]; testBtns[p].disabled = p === 'cat'; }
  testBtns.cat.title = 'Test the dog first';
}
function checkAll() {
  const all = B.WITNESSES.every(w => ev.heard[w.id]) && ev.prints !== 'none';
  if (all && !done(2) && T.stage() >= 2) {
    const best = B.explanations(ev)[0];
    T.complete(2);
    setTimeout(() => toast(`Best guess: the ${best.thief}, ${pct(best.p)} sure. Not a proof!`, 3000), 2600);
  }
}
function hearNext(auto = false) {
  const w = B.WITNESSES.find(x => !ev.heard[x.id]);
  if (w) return setHeard(w.id, true, !auto);
  if (ev.prints === 'none') {
    if (T.stage() < 2) return toast('All three witnesses have spoken. Try the trust sliders on their cards.', 2600);
    return setPrints('found', true);
  }
  toast('All the evidence is in. Try the trust sliders.');
}
function resetCase() {
  for (const w of B.WITNESSES) { ev.heard[w.id] = false; cards[w.id].tg.checked = false; }
  ev.prints = 'none'; printsSeg.set(0); resetTests();
  update('reset', 'Back to square one: no evidence, every pet 33%. Press “Hear next ▸” to start again.');
  beckon(hearBtn);
}

/* ---------- Go: nothing is heard until the learner presses “Hear next” ---------- */
resetTests();
update('start', null);
paintCards();
beckon(hearBtn);   // no auto-start: the learner presses Hear next to let the first witness speak
// Each later mission starts with the learner's own press (nothing left over from earlier counts).
T.onStage(s => {
  if (s === 1) {
    const w = B.WITNESSES.find(x => ev.heard[x.id]);
    if (!w) return;   // a returning learner hears a witness first (Hear next ▸ still pulses)
    unbeckon(hearBtn); beckon(cards[w.id].sl);
    for (const k in seenR) seenR[k].lo = seenR[k].hi = false;
    bubble.innerHTML = `Drag the <b>How often the ${w.name.toLowerCase()} is right</b> slider on its card down to 50%.`;
  }
  if (s >= 2) Object.values(cards).forEach(c => unbeckon(c.sl));
  if (s === 2) { beckon(hearBtn); bubble.innerHTML = 'Press <b>Hear next ▸</b> to bring in the rest of the evidence.'; }
  if (s === 3) {
    unbeckon(hearBtn); resetTests(); beckon(testBtns.dog);
    bubble.innerHTML = 'The cat and the dog are both still possible. Run an experiment: tap <b>🐶 Test the dog</b> in the paw prints card, then the cat.';
  }
});

window.__wit = {
  get probs() { return { ...probs }; }, get ev() { return JSON.parse(JSON.stringify(ev)); },
  best: () => { const b = B.explanations(ev)[0]; return { thief: b.thief, p: b.p, wrong: b.wrong.map(w => w.id) }; },
};
