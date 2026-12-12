// Level 14: Thinking before answering. A tiny transformer (Level 13's design, trained offline on sums)
// adds two numbers either straight away or by writing one column step at a time (chain-of-thought).
// A budget slider cuts the working short and forces an answer, plotting accuracy against time taken.
import { tutorialPage, el, button, seg, stat, slider, toggle, toast, Loop, beckon } from '../../assets/js/arcade.js';
import { rng } from '../../assets/js/nn.js';
import * as K from './think.js';

const T = tutorialPage(14, {
  intro: 'A tiny transformer adds big numbers. Make it blurt out the answer, or let it write its working first, and see which wins.',
  setup: {
    why: 'Level 13’s transformer wrote one letter at a time and never looked back to check. Here the same kind of model can <b>write notes for itself before it answers</b>, and you measure whether that makes it smarter.',
    steps: [
      ['It learned sums from examples.', 'Nobody taught it the rules of adding. It saw thousands of sums, some with the working written out and some without.'],
      ['Answer at once, or show working.', 'Without working, it must do every column and carry in its head in one go. With working, it writes one column per step, like you would on paper.'],
      ['Race the two ways.', 'Test 40 sums each way and compare how many it gets right.'],
      ['Set a thinking budget.', 'Then cap how many steps it may write before it must answer, and see what extra thinking time buys.'],
    ],
    note: 'Why it matters: today’s “reasoning” chatbots do exactly this, writing hidden working before they reply.',
  },
  missions: [
    { concept: 'Chain-of-thought', title: 'Show your working',
      html: '<p>This tiny transformer learned to add from examples. Answering at once, it must juggle every carry in its head in one go.</p><p>With working on, it writes one column at a time, then reads its own notes.</p>',
      try: 'Press ▶ Test 40 sums, flip the Write the working switch, then test again. Compare the two bars.' },
    { concept: 'Reasoning models', title: 'Buy thinking time',
      html: '<p>Reasoning models write before they answer. Here a budget caps the steps. When it runs out, the model must answer on the spot.</p><p>Every step costs time. Does it buy accuracy?</p>',
      try: 'Press ▶ Test this budget. Then test 4 values of Steps allowed for one Digits size: include 0, and one big enough to finish.' },
  ],
});

const done = i => T.missions[i].classList.contains('done');
const pct = v => Math.round(v * 100) + '%';
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const ACCENT = css('--accent') || '#FF6F91', SKY = '#6FB7FF', MINT = '#5EE6C9', PINK = '#FF6F91';
const N_TEST = 40, FULL = K.DMAX;
let M = null;

/* =====================================================================
   Shared: column view + scratchpad renderers
   ===================================================================== */
// Draw a column sum. text = what the model has written so far (steps, '>' and answer).
let lastKeys = new Set();
function renderSum(box, a, b, text, finished) {
  const sa = String(a), sb = String(b), D = sa.length, W = D + 1, truth = String(a + b).padStart(W, ' ');
  const { steps, answer } = K.parse(text);
  const good = steps.filter(s => !s.bad), working = !text.includes('>');
  const carry = Array(W).fill(''), notes = Array(W).fill('');
  good.forEach((s, j) => { const col = W - 1 - j; if (col >= 0) notes[col] = String(s.s % 10); if (s.s >= 10 && col - 1 >= 0) { carry[col - 1] = '1'; if (j === D - 1) notes[col - 1] = '1'; } });
  const hot = working && !finished ? W - 1 - good.length : -1;
  let ans = notes.map(d => ({ d, cls: 'memo' }));
  if (answer != null && answer !== '' && (finished || !good.length)) {
    // Finished: right-align. Still writing (no notes): the answer grows left to right from where it should start.
    const len = finished ? answer.length : String(a + b).length;
    const shown = (finished ? answer.slice(-W) : answer.slice(0, len).padEnd(len, ' ')).padStart(W, ' ');
    ans = [...shown].map((d, i) => ({ d: d.trim(), cls: !finished ? '' : d === truth[i] ? 'ok' : 'bad' }));
  }
  const keys = new Set(), cell = (txt, cls, key) => { const k = key && txt ? key + txt : null; if (k) keys.add(k); return el('span', { class: `cell ${cls}${k && !lastKeys.has(k) && !reduced ? ' pop' : ''}` }, txt || ' '); };
  const isHot = i => (i === hot ? ' hot' : '');
  const grid = el('div', { class: 'sum', role: 'img', 'aria-label': `${a} plus ${b}` + (finished ? `, model answered ${answer || 'nothing'}` : ''), style: { gridTemplateColumns: `repeat(${W + 1}, auto)` } },
    cell('', 'op'), carry.map((c, i) => cell(c, 'carry', 'c' + i)),
    cell('', 'op'), [...sa.padStart(W, ' ')].map((c, i) => cell(c.trim(), isHot(i))),
    cell('+', 'op'), [...sb.padStart(W, ' ')].map((c, i) => cell(c.trim(), isHot(i))),
    el('span', { class: 'rule' }),
    cell('', 'op'), ans.map((x, i) => cell(x.d, 'ans ' + x.cls, 'a' + x.cls + i)));
  lastKeys = keys;
  box.replaceChildren(box.firstChild, grid);
}

// Scratchpad: the raw text the model wrote, split into steps.
function renderPad(pad, st, typing) {
  const text = st.text, i = text.indexOf('>'), work = i < 0 ? text : text.slice(0, i), ans = i < 0 ? null : text.slice(i + 1);
  const kids = [el('span', { class: 'lbl0' }, 'Wrote')];
  const parts = work.split(';');
  parts.forEach((p, j) => { if (j < parts.length - 1) kids.push(el('span', { class: 'stp' }, p)); else if (p) kids.push(el('span', {}, p)); });
  if (ans != null) {
    if (st.budget === 0) kids.push(el('span', { class: 'muted' }, '(no working) '));
    else if (st.forced && st.steps < String(st.a).length) kids.push(el('span', { class: 'cut' }, '⏱ out of steps → '));
    else kids.push(el('span', {}, '→ '));
    kids.push(el('span', { class: 'an' }, ans));
  }
  if (typing) kids.push(el('span', { class: 'cur', 'aria-hidden': 'true' }));
  pad.replaceChildren(...kids);
}

/* =====================================================================
   Job runner: solves lists of sums in ~9 ms slices per frame (never blocks)
   ===================================================================== */
const jobs = [];
function runJob({ sums, budget, onStep = () => {}, onDone = () => {} }) {
  const job = { sums, budget, i: 0, st: null, ok: 0, letters: 0, ms: 0, first: null, onStep, onDone, cancelled: false };
  jobs.push(job); runner.start(); return job;
}
const runner = new Loop(() => {
  const t0 = performance.now(), end = t0 + 9;
  while (jobs.length && performance.now() < end) {
    const job = jobs[0];
    if (job.cancelled) { jobs.shift(); continue; }
    const s0 = performance.now();
    if (!job.st) { const { a, b } = job.sums[job.i]; job.st = K.solver(M, a, b, job.budget); }
    job.st.next();
    job.ms += performance.now() - s0;
    if (job.st.done) {
      job.ok += job.st.ok(); job.letters += job.st.tokens; if (!job.first) job.first = job.st;
      job.i++; job.st = null; job.onStep(job);
      if (job.i >= job.sums.length) { jobs.shift(); job.onDone(job); }
    }
  }
  if (!jobs.length) runner.stop();
});
const sumsFor = (D, seed) => { const r = rng(seed * 7919 + D * 104729); return Array.from({ length: N_TEST }, () => K.makeSum(D, r)); };

/* =====================================================================
   Panel 1: the adding machine + head-to-head bars (chain-of-thought)
   ===================================================================== */
let D1 = 5, work = true, demo = null, demoAcc = 0, demoR = rng(42), demoArmed = false; // demoArmed: the learner has pressed something, so the paper may write
const H2H = {}; // H2H[D] = [direct result, working result]
const paper = el('div', { class: 'paper', 'aria-live': 'off' }, el('span', { class: 'think-tag' }, 'Working'), el('span', { class: 'skeleton' }, 'Loading the adding machine…'));
const pad = el('p', { class: 'pad' }, el('span', { class: 'skeleton' }, 'Loading…'));
const verdict = el('p', { class: 'verdict', 'aria-live': 'polite' });
const digits1 = seg(['2', '3', '4', '5', '6'], i => { D1 = i + 2; newSum(); paintBars(); }, D1 - 2);
digits1.setAttribute('aria-label', 'Digits per number');
const workToggle = toggle('Write the working', v => { work = v; paper.firstChild.textContent = v ? 'Working' : 'No working'; paintBars(); if (demo) startDemo(demo.a, demo.b); }, true);
const newBtn = button('New sum', () => newSum(), 'ghost');
const testBtn = button('▶ Test 40 sums', () => testMode());
newBtn.disabled = testBtn.disabled = true;

function bar(cls, name) {
  const fill = el('span', { class: 'fill' }), pc = el('div', { class: 'pc' }, '–'), sub = el('div', { class: 'sub' }, 'not tested');
  const root = el('div', { class: 'vb ' + cls }, pc, el('div', { class: 'tube', 'aria-hidden': 'true' }, fill), el('div', { class: 'nm' }, name), sub);
  return { root, fill, pc, sub };
}
const bDirect = bar('direct', 'Straight answer'), bWork = bar('work', 'Written working');
const barsCap = el('p', { class: 'bars-cap' });
const bars = el('div', { class: 'bars', role: 'group', 'aria-label': 'Accuracy, straight answer versus written working' }, el('p', { class: 'bars-cap bars-title' }, `Share of ${N_TEST} test sums right (taller is better)`), bDirect.root, bWork.root, barsCap);
let testing = null;

function paintBars() {
  const r = H2H[D1] || [];
  [bDirect, bWork].forEach((b, k) => {
    const x = r[k];
    b.root.classList.toggle('on', (k === 1) === work);
    if (testing && testing.mode === k && testing.D === D1) { const j = testing.job; b.fill.style.height = pct(j.i ? j.ok / j.i : 0); b.pc.textContent = j.i ? pct(j.ok / j.i) : '…'; b.sub.textContent = `testing ${j.i}/${N_TEST}`; return; }
    b.fill.style.height = x ? pct(x.acc) : '0%'; b.pc.textContent = x ? pct(x.acc) : '–';
    b.sub.textContent = x ? `${x.letters.toFixed(0)} letters per sum` : 'not tested';
  });
  barsCap.textContent = `Same ${N_TEST} random ${D1}-digit sums for both. Toggle picks which one the test button runs.`;
}

function newSum() { if (!M) return; const { a, b } = K.makeSum(D1, demoR); startDemo(a, b); }
function startDemo(a, b, play = true) {
  demo = K.solver(M, a, b, work ? FULL : 0); demoAcc = 0; lastKeys = new Set();
  verdict.textContent = ''; verdict.className = 'verdict';
  if (!play) { renderSum(paper, a, b, '', false); pad.replaceChildren(el('span', { class: 'muted' }, 'Press ▶ Test 40 sums to start.')); return; }
  demoArmed = true;
  if (reduced) { demo.run(); }
  drawDemo(); demoLoop.start();
}
function drawDemo() {
  renderSum(paper, demo.a, demo.b, demo.text, demo.done);
  renderPad(pad, demo, !demo.done);
  if (demo.done) {
    const ok = demo.ok();
    verdict.className = 'verdict ' + (ok ? 'ok' : 'bad');
    verdict.textContent = ok ? `✓ Right! ${demo.a} + ${demo.b} = ${demo.answer}. It wrote ${demo.tokens} letters.`
      : `✗ Wrong: it said ${demo.answer || 'nothing'}, the answer is ${demo.a + demo.b}. It wrote ${demo.tokens} letters.`;
  }
}
const demoLoop = new Loop(dt => {
  if (!demo || demo.done) { demoLoop.stop(); return; }
  demoAcc += dt * 26;
  let n = 0; while (demoAcc >= 1 && !demo.done) { demo.next(); demoAcc--; n++; }
  if (n) drawDemo();
});

function testMode() {
  if (!M || testing) return;
  testBtn.classList.remove('beckon');
  if (!demoArmed && demo) startDemo(demo.a, demo.b); // the waiting sum on the paper writes its working while the test runs
  const mode = work ? 1 : 0, D = D1, job = runJob({
    sums: sumsFor(D, 1), budget: mode ? FULL : 0,
    onStep: () => paintBars(),
    onDone: j => {
      testing = null; testBtn.disabled = false; testBtn.textContent = '▶ Test 40 sums';
      (H2H[D] ||= [])[mode] = { acc: j.ok / N_TEST, letters: j.letters / N_TEST, ms: j.ms / N_TEST };
      paintBars(); afterTest(D, mode);
    },
  });
  testing = { mode, D, job }; testBtn.disabled = true; testBtn.textContent = 'Testing…'; paintBars();
}
function afterTest(D, mode) {
  const r = H2H[D];
  if (!r[0] || !r[1]) { toast(mode ? 'Now switch the working off and test again.' : 'Now switch the working on and test again.', 3200); return; }
  const gap = r[1].acc - r[0].acc;
  if (gap >= 0.3) {
    if (!done(0)) T.complete(0);
    else toast(`Working wins by ${Math.round(gap * 100)} percentage accuracy points at ${D} digits.`);
  } else toast(`Close race at ${D} digits. Try more digits: the gap grows.`, 3200);
}

T.main.append(el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, '🧮 The adding machine'), el('div', { class: 'row' }, el('span', { class: 'lbl' }, 'Digits'), digits1)),
  el('p', { class: 'lead-note' }, 'A 158,000-number transformer, like Level 13’s, that only ever saw sums. Highlighted column = the one it is working on.'),
  el('div', { class: 'duo' },
    el('div', { class: 'col' }, paper, pad, el('p', { class: 'pad-key' }, 'Each step reads: top digit + bottom digit + carry = column total.'), verdict,
      el('div', { class: 'controls' }, workToggle, newBtn)),
    el('div', { class: 'col' }, bars, el('div', { class: 'controls' }, testBtn)))));

/* =====================================================================
   Panel 2: thinking budget (reasoning models): accuracy against time
   ===================================================================== */
let D2 = 6, budget = 2, running2 = null, debounce = 0;
const POINTS = {}; // POINTS[D] = Map(budget -> {acc, letters, ms})
const digits2 = seg(['3', '4', '5', '6'], i => { D2 = i + 3; drawPlot(); paintStats(); queueRun(); }, D2 - 3);
digits2.setAttribute('aria-label', 'Digits per number');
const budgetSlider = slider({ label: 'Steps allowed before answering', min: 0, max: FULL, step: 1, value: budget,
  format: v => (v === 0 ? '0 (answer at once)' : `${v} step${v > 1 ? 's' : ''}`),
  oninput: v => { budget = v; drawPlot(); queueRun(); } });
const sAcc = stat('Sums right', '–'), sTime = stat('Letters per sum', '–'), sMs = stat('Time per sum', '–');
sTime.title = 'Time taken: letters the model wrote per sum. Each letter is one full run of the transformer.';
const prog = el('div', { class: 'prog', 'aria-hidden': 'true' }, el('span'));
const plot = el('canvas', { class: 'plot', role: 'img', 'aria-label': 'Accuracy against time taken, one dot per step budget' });
const insight = el('p', { class: 'insight', 'aria-live': 'polite' }, 'Press ▶ Test this budget, or move the slider: each budget is tested on the same 40 sums.');
const pad2 = el('p', { class: 'pad' }, el('span', { class: 'skeleton' }, 'Loading…'));
const runBtn = button('▶ Test this budget', () => runBudget(true));
runBtn.disabled = true;

function queueRun() { clearTimeout(debounce); debounce = setTimeout(() => runBudget(false), 250); }
function runBudget(force) {
  if (!M) return;
  runBtn.classList.remove('beckon');
  const D = D2, k = budget, have = POINTS[D]?.get(k);
  if (have && !force) { paintStats(); showInsight(D, k); return; }
  if (running2) { running2.job.cancelled = true; running2 = null; }
  const job = runJob({
    sums: sumsFor(D, 2), budget: k,
    onStep: j => { prog.firstChild.style.width = pct(j.i / N_TEST); },
    onDone: j => {
      running2 = null; prog.firstChild.style.width = '0%';
      const map = (POINTS[D] ||= new Map()), prev = [...map].filter(([b]) => b < k).sort((x, y) => y[0] - x[0])[0];
      const r = { acc: j.ok / N_TEST, letters: j.letters / N_TEST, ms: j.ms / N_TEST, sample: j.first };
      map.set(k, r);
      if (D === D2) { drawPlot(); paintStats(); showInsight(D, k); }
      if (prev && r.acc - prev[1].acc >= 0.5) toast(`Big jump: ${prev[0]} → ${k} steps took it from ${pct(prev[1].acc)} to ${pct(r.acc)}!`, 3200);
      else if (k > D && map.has(D) && !toastedFree) { toastedFree = true; toast(`It only needs ${D} steps, so it stops by itself. Spare budget costs nothing.`, 3600); }
      checkMission2();
    },
  });
  running2 = { job, D, k }; sAcc.set('…'); drawPlot(); pad2.replaceChildren(el('span', { class: 'muted' }, 'Testing…'));
}
let toastedFree = false;

function paintStats() {
  const r = POINTS[D2]?.get(budget);
  sAcc.set(r ? pct(r.acc) : '–'); sTime.set(r ? r.letters.toFixed(0) : '–'); sMs.set(r ? `${r.ms.toFixed(1)} ms` : '–');
  if (r) renderPad(pad2, r.sample, false); else pad2.replaceChildren(el('span', { class: 'muted' }, running2 ? 'Testing…' : 'Press ▶ Test this budget to start.'));
}
function showInsight(D, k) {
  const r = POINTS[D]?.get(k); if (!r) return;
  const left = D - k, a = `<b>${pct(r.acc)}</b> right`;
  insight.innerHTML = k === 0 ? `No working: all ${D} columns and their carries done in its head at once. ${a}${r.acc >= 0.8 ? ': short sums are fine' : ''}.`
    : left > 1 ? `Cut off after ${k} step${k > 1 ? 's' : ''}, it must do the other ${left} columns in its head. ${a}: ${r.acc >= 0.8 ? 'few enough to juggle' : 'too many to juggle'}.`
    : left === 1 ? `Only the last column is left to do in its head, and that one is easy. ${a}.`
    : `It wrote all ${D} steps, then answered by itself${k > D ? ', leaving spare budget unused' : ''}. ${a}.`;
}
function checkMission2() {
  for (const [D, map] of Object.entries(POINTS)) {
    if (+D >= 3 && map.size >= 4 && map.has(0) && [...map.values()].some(r => r.acc >= 0.9)) { T.complete(1); return; }
  }
}

function drawPlot() {
  const c = plot, dpr = Math.min(devicePixelRatio || 1, 2), W = c.clientWidth, H = c.clientHeight; if (!W) return;
  if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
  const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  const P = { l: 44, r: 16, t: 20, b: 38 }, xMax = Math.ceil((10 * D2 + 8) / 10) * 10;
  const X = v => P.l + (W - P.l - P.r) * v / xMax, Y = v => P.t + (H - P.t - P.b) * (1 - v);
  g.font = '11px "JetBrains Mono", monospace'; g.lineWidth = 1;
  for (let k = 0; k <= 4; k++) { const y = Y(k / 4); g.strokeStyle = 'rgba(255,255,255,.07)'; g.beginPath(); g.moveTo(P.l, y); g.lineTo(W - P.r, y); g.stroke(); g.fillStyle = '#8D90B8'; g.fillText(`${k * 25}%`, 4, y + 4); }
  const tick = xMax > 50 ? 20 : 10;
  for (let v = 0; v <= xMax; v += tick) { g.fillStyle = '#8D90B8'; const s = String(v); g.fillText(s, X(v) - g.measureText(s).width / 2, H - P.b + 15); }
  g.fillStyle = '#C9CBE0'; g.font = '600 12px "Nunito Sans", sans-serif';
  const xl = 'Time taken (letters written per sum) →'; g.fillText(xl, Math.max(P.l, W - P.r - g.measureText(xl).width), H - 6);
  g.fillText('Accuracy ↑', P.l + 4, P.t + 16);
  const pts = [...(POINTS[D2] || new Map())].sort((a, b) => a[0] - b[0]);
  if (!pts.length) { g.fillStyle = '#8D90B8'; g.font = '600 13px "Nunito Sans", sans-serif'; const s = running2 ? 'Testing…' : 'Press ▶ Test this budget to start'; g.fillText(s, (W - g.measureText(s).width) / 2, H / 2); return; }
  g.strokeStyle = ACCENT; g.lineWidth = 2.5; g.lineJoin = 'round'; g.beginPath();
  pts.forEach(([, r], i) => (i ? g.lineTo(X(r.letters), Y(r.acc)) : g.moveTo(X(r.letters), Y(r.acc)))); g.stroke();
  g.font = '700 11px "Nunito Sans", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const [k, r] of [...pts.filter(p => p[0] !== budget), ...pts.filter(p => p[0] === budget)]) {
    const x = X(r.letters), y = Y(r.acc), cur = k === budget;
    g.beginPath(); g.arc(x, y, cur ? 11 : 9, 0, 7); g.fillStyle = cur ? ACCENT : '#2C3163'; g.fill();
    g.lineWidth = 2; g.strokeStyle = cur ? '#F6F1E7' : ACCENT; g.stroke();
    g.fillStyle = cur ? '#1a1030' : '#F6F1E7'; g.fillText(String(k), x, y + 0.5);
  }
  g.textAlign = 'left'; g.textBaseline = 'alphabetic';
}
new ResizeObserver(() => drawPlot()).observe(plot);

T.main.append(T.gate(1, el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, '⏱ Thinking budget'), el('div', { class: 'row' }, el('span', { class: 'lbl' }, 'Digits'), digits2)),
  el('p', { class: 'lead-note' }, 'Each dot is one budget (the number inside), tested on 40 sums. Higher = more sums right; further right = more time spent. When the budget runs out, we write “answer now” for it.'),
  budgetSlider,
  el('div', { class: 'stat-row3' }, sAcc, sTime, sMs),
  prog, plot, insight, pad2,
  el('div', { class: 'controls' }, runBtn))));

T.main.append(el('p', { class: 'credit' }, 'The transformer has the same design as Level 13’s (3 layers, 4 attention heads). It was trained offline for about 20 minutes on random sums of 1 to 6 digits, some with working and some without; your browser only runs it.'));

/* =====================================================================
   Load the model, then wait: nothing writes or tests until the learner presses a button
   ===================================================================== */
(async () => {
  try {
    const r = await fetch('model.json'); M = K.loadModel(await r.json());
  } catch (e) { pad.textContent = 'Could not load the model. Check your connection and reload.'; return; }
  newBtn.disabled = testBtn.disabled = runBtn.disabled = false;
  testBtn.classList.add('beckon'); runBtn.classList.add('beckon');
  const { a, b } = K.makeSum(D1, demoR); startDemo(a, b, false); // a static sum waits for ▶ Test 40 sums
  drawPlot(); paintStats();
})();
// The budget panel waits for ▶ Test this budget (or the slider) when mission 2 begins; nothing tests on its own.
T.onStage(s => { if (s === 1) beckon(runBtn); });
// When a mission completes, nothing keeps writing or testing (owner request): the sum on the paper jumps to its
// finished answer, and a budget test still queued from the slider is called off.
T.onComplete(i => {
  if (demo && !demo.done) { demoLoop.stop(); demo.run(); drawDemo(); }
  clearTimeout(debounce);
  if (running2) { running2.job.cancelled = true; running2 = null; prog.firstChild.style.width = '0%'; paintStats(); drawPlot(); }
  const note = 'Mission done. Nothing is running now, so you can look at the result.';
  if (i === 0) barsCap.textContent = note; else insight.append(' ', el('b', {}, note));
});
document.addEventListener('visibilitychange', () => { if (document.hidden) { demoLoop.stop(); } else if (demo && !demo.done && demoArmed) demoLoop.start(); });

window.__think = { get M() { return M; }, K, H2H, POINTS, get demo() { return demo; }, get jobs() { return jobs.length; }, get demoRunning() { return demoLoop.running; }, set budget(v) { budgetSlider.value = v; budget = v; drawPlot(); queueRun(); } };
