// Level 9: Whodunnit solver. A rule engine (nothing trained) works out which pet stole the cake.
// Step fires one if-then rule and adds one fact; the clues form a web that collapses when a clue is pulled;
// a 6×6 pet Sudoku is solved by the same crossing-out idea.
import { tutorialPage, el, button, toggle, seg, makeCanvas, Loop, toast, beckon, unbeckon } from '../../assets/js/arcade.js';
import { rng } from '../../assets/js/nn.js';
import * as L from './logic.js';

const T = tutorialPage(9, {
  intro: 'Someone stole the cake. The cat, the dog or the bird? This detective has no neural network, just clues and if-then rules. Watch it reason.',
  setup: {
    why: 'Levels 1 to 8 all <b>learned</b> from data or points. This level starts Part 3 with the oldest kind of AI: <b>nothing is trained</b>. It follows rules a person wrote, so you can read every step and check why it is right.',
    steps: [
      ['Start from facts.', 'Four case facts are always true, like “each place had exactly one pet”. Four clues are what was found, like “Feathers were found in the tree”.'],
      ['Fire one rule at a time.', 'Each Step finds a rule whose “if” part matches the facts and writes its “then” part in the notebook as a new fact.'],
      ['Ask why.', 'Every fact remembers which rule and which facts made it, so you can trace any answer back to the clues.'],
      ['Change a clue.', 'Swap or switch off a clue and the conclusions update at once. Then the same crossing-out idea solves a pet Sudoku.'],
    ],
    note: 'Why it matters: rule-based AI is exact and explainable, but only as good as its rules, and real-world facts are rarely certain.',
  },
  missions: [
    { concept: 'Symbolic reasoning', title: 'Rules, not training',
      html: '<p>This detective learned nothing. It holds facts and if-then rules, written as sentences you can read. Change a fact and the answer changes at once.</p>',
      try: 'Press ▶ Start, then Step ▸ to fire one rule at a time, reading each one, until the case closes. Then, in the clue “The 🐱 hates mud”, tap 🐶.' },
    { concept: 'Deduction', title: 'Ask why',
      html: '<p>Each Step fired one rule and wrote one new fact. Every fact remembers the rule that made it and the facts it came from, so any answer can be explained, all the way back to the clues.</p>',
      try: 'Tap a fact in the notebook that a rule wrote (not a 📌 clue), and follow its chain in the box below back to the 📌 clues.' },
    { concept: 'Knowledge graphs', title: 'Pull a thread',
      html: '<p>The clues form a web: pets, places and objects joined by labelled links. Take away one clue and every conclusion that leaned on it falls.</p>',
      try: 'Flip the switch beside a clue to turn it off, and watch which links in the clue web collapse.' },
    { concept: 'Constraint solving', title: 'Cross it out',
      html: '<p>The pet Sudoku is a <b>separate puzzle</b>, solved the same way as the case. Every cell starts with all its options; the solver crosses out what the rules forbid until one option is left. The case’s logic grid was a tiny version of this.</p>',
      try: 'Press Step in Pet Sudoku a few times and read why each option goes, then ▶ Auto to finish the grid.' },
  ],
});

const done = i => T.missions[i].classList.contains('done');
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const ACCENT = css('--accent') || '#B18CFF', PINK = '#FF6F91', MINT = '#5EE6C9', SKY = '#6FB7FF', AMBER = '#FFB84D', INK = '#F6F1E7', INK3 = '#8D90B8', LINE = '#3A4080';
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const E = L.EMOJI, RULE = Object.fromEntries(L.RULES.map(r => [r.id, r]));
const cap = s => s[0].toUpperCase() + s.slice(1);

/* ---------- State ---------- */
const clues = { ...L.DEFAULT_CLUES };
const on = { feathers: true, prints: true, hates: true, sausages: true };
const active = () => Object.fromEntries(Object.entries(clues).map(([k, v]) => [k, on[k] ? v : null]));
let cs = L.makeCase(active());
let autoplay = false, autoT = 0, readCase = false, manual = false, selected = null, lastNew = null;
let lost = [], lostNote = '';
const fireCount = {};

/* =====================================================================
   Panel 1: the case
   ===================================================================== */
const statusPill = el('span', { class: 'pill open' }, 'Case open');
const cards = Object.fromEntries(L.PETS.map(p => {
  const st = el('span', { class: 'st' }, 'suspect');
  const b = el('button', { class: 'suspect', type: 'button', onclick: () => { const k = cs.F.has(`thief:${p}`) ? `thief:${p}` : cs.F.has(`innocent:${p}`) ? `innocent:${p}` : null; if (k) select(k); else toast(`Nothing proven about the ${p} yet.`); } },
    el('span', { class: 'face', 'aria-hidden': 'true' }, E[p]), el('span', { class: 'nm' }, p), st);
  b.st = st; return [p, b];
}));
const lastFact = el('p', { class: 'lastfact', 'aria-live': 'polite' });
// Mission 1 is stepped by hand (owner request): ▶ Start fires the first rule, Step ▸ each next one, Reset starts over.
const runBtn = button('▶ Start', () => {
  unbeckon(runBtn);
  if (cs.status !== 'open' || cs.order.length) newCase();
  manual = true; doStep(true); beckon(stepBtn);
});
function paintRun() {
  // ▶ Start only shows on a fresh notebook in mission 1; after that Step ▸ and Reset do the work.
  runBtn.hidden = T.stage() >= 1 || cs.status !== 'open' || cs.order.length > 0;
}
const stepBtn = button('Step ▸', () => { stopAuto(); doStep(true); });
const solveBtn = button('Solve all', () => { stopAuto(); manual = false; let f; while ((f = L.step(cs))) bump(f); lastNew = null; afterChange(); }, 'ghost');
const resetBtn = button('Reset', () => { stopAuto(); newCase(); manual = true; toast(T.stage() < 1 ? 'Fresh notebook: only the clues. Press ▶ Start.' : 'Fresh notebook: only the clues. Press Step.'); if (T.stage() < 1) beckon(runBtn); }, 'ghost');

const clueRows = {}, clueToggles = {};
const hatesSeg = seg(L.PETS.map(p => E[p]), i => setHates(L.PETS[i]), L.PETS.indexOf(clues.hates));
hatesSeg.setAttribute('aria-label', 'Which pet hates mud');
hatesSeg.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-label', L.PETS[i]));
function clueRow(key, content) {
  const tg = toggle(el('span', { class: 'sr-only' }, `Use clue: ${key}`), v => setClue(key, v), true);
  clueToggles[key] = tg;
  const row = el('div', { class: 'clue' }, T.gate(2, tg), el('span', { class: 'txt' }, ...content));
  clueRows[key] = row; return row;
}
const cluesHead = el('p', { class: 'sub' }, 'Clues');
const gridTable = el('table', { class: 'grid', 'aria-label': 'Logic grid: where each pet was, and who stole the cake' });

// Order (owner request): case facts, clues, the steps, the logic grid, then the suspects.
T.main.append(el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, '🎂 The case of the missing cake'), statusPill),
  el('div', { class: 'grid-2' },
    el('div', { class: 'col' },
      el('p', { class: 'sub' }, 'Case facts (always true)'),
      el('ul', { class: 'case-facts' }, L.CASE_FACTS.map(f => el('li', {}, el('span', { 'aria-hidden': 'true' }, f.icon), el('span', {}, f.text))))),
    el('div', { class: 'col' },
      cluesHead,
      el('div', { class: 'clues' },
        clueRow('feathers', [`${E.feathers} Feathers were found in the tree ${E.tree}.`]),
        clueRow('prints', [`${E.prints} Muddy paw prints were found on the bed ${E.bed}.`]),
        clueRow('hates', ['The ', hatesSeg, ' hates mud.']),
        clueRow('sausages', [`${E.sausages} The cake was kept in the house ${E.house}.`])))),
  el('p', { class: 'sub', style: { marginTop: '16px' } }, 'Steps'),
  lastFact,
  el('div', { class: 'controls', style: { marginTop: '12px' } }, runBtn, stepBtn, T.gate(1, solveBtn), resetBtn),
  el('p', { class: 'sub', style: { marginTop: '16px' } }, 'Logic grid: ✓ was there · ✗ ruled out'),
  gridTable,
  el('p', { class: 'note', style: { margin: '0 0 16px' } }, '✓ and ✗ come only from the case facts, the clues and the rules. The Sudoku below uses the same crossing out.'),
  el('p', { class: 'sub' }, 'Suspects'),
  el('div', { class: 'suspects' }, Object.values(cards))));

/* =====================================================================
   Panel 2: rule book + notebook
   ===================================================================== */
const ruleEls = Object.fromEntries(L.RULES.map((r, i) => {
  const ct = el('span', { class: 'ct', title: 'Times fired' }, '');
  const li = el('li', { class: 'rule' }, el('span', { class: 'ic', 'aria-hidden': 'true' }, r.icon), el('span', {}, el('b', {}, `${i + 1}. ${r.name}: `), r.text), ct);
  li.ct = ct; return [r.id, li];
}));
const notebook = el('ol', { class: 'notebook', 'aria-label': 'Notebook of facts. Tap one to see why it is true.' });
const whyBox = el('div', { class: 'why', 'aria-live': 'polite' });
const notebookPanel = T.gate(1, el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'Rule book and notebook'), el('span', { class: 'pill' }, 'if-then rules')),
  el('div', { class: 'grid-2' },
    el('div', { class: 'col' },
      el('p', { class: 'sub' }, 'Rules, tried in this order (each follows from the case facts)'),
      el('ol', { class: 'rules' }, Object.values(ruleEls))),
    el('div', { class: 'col' },
      el('p', { class: 'sub' }, 'Notebook · tap a fact to ask why'),
      notebook,
      el('p', { class: 'sub', style: { marginTop: '4px' } }, 'Why is it true?'),
      whyBox))));

/* =====================================================================
   Panel 3: the clue web (knowledge graph)
   ===================================================================== */
const NS = 'http://www.w3.org/2000/svg';
const svg = document.createElementNS(NS, 'svg');
svg.setAttribute('viewBox', '0 0 400 350'); svg.setAttribute('class', 'web'); svg.setAttribute('role', 'img');
svg.setAttribute('aria-label', 'Clue web: pets on top, places in the middle, objects at the bottom, joined by labelled links. Purple links are conclusions, pink dashed links have collapsed.');
const collapseList = el('ul', { class: 'collapse', 'aria-live': 'polite' });
T.main.append(T.gate(2, el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'The clue web'), el('span', { class: 'pill' }, 'knowledge graph')),
  svg,
  el('p', { class: 'note', style: { margin: '10px 0 6px' } }, 'Grey lines are clues. Dotted lines are common knowledge (birds have feathers). Purple lines are what the rules worked out; pink “stole” is the verdict. Switch a clue off above and fallen conclusions turn pink and dashed.'),
  collapseList)), notebookPanel);
const POS = { cat: [70, 48], dog: [200, 48], bird: [330, 48], bed: [70, 185], house: [200, 185], tree: [330, 185], prints: [70, 295], sausages: [200, 295], feathers: [330, 295] };
const NODE_LABEL = { prints: 'muddy prints', feathers: 'feathers', sausages: 'cake' };
const prevEdges = new Set();

function edgesNow() {
  const E2 = [];
  const add = (a, b, label, kind, id) => E2.push({ a, b, label, kind, id: id || `${a}>${b}>${label}` });
  add('bird', 'feathers', 'has', 'bg');
  for (const [k, place, obj, lab] of [['feathers', clues.feathers, 'feathers', 'found in'], ['prints', clues.prints, 'prints', 'found on'], ['sausages', clues.sausages, 'sausages', 'kept in']])
    add(obj, place, lab, on[k] ? 'clue' : 'off');
  add(clues.hates, 'prints', 'hates mud', on.hates ? 'clue' : 'off');
  for (const k of cs.F.keys()) {
    const [t, a, b] = k.split(':');
    if (t === 'in') add(a, b, 'was in', 'fact', k);
    if (t === 'thief') add(a, 'sausages', 'stole', 'thief', k);
  }
  for (const k of lost) {
    const [t, a, b] = k.split(':');
    if (t === 'in' && !cs.F.has(k)) add(a, b, '✗ was in', 'lost', 'lost' + k);
    if (t === 'thief' && !cs.F.has(k)) add(a, 'sausages', '✗ stole', 'lost', 'lost' + k);
  }
  return E2;
}
// Bend a link sideways if a straight line would run through another node.
let LF = 1;   // label font scale: bigger when the picture is shrunk to phone width
const labelW = t => ([...t].length * 6.3 + 4) * LF;   // bold label width in picture units (rough)
const boxDist = (p, q) => Math.hypot(Math.max(0, p[0] - q[2], q[0] - p[2]), Math.max(0, p[1] - q[3], q[1] - p[3]));
// Boxes of the node names (places: to the right; pets: above; objects: below), so link labels avoid them.
let NAME_BOXES = [];
const nameBoxes = () => Object.entries(POS).map(([k, [x, y]]) => {
  const w = labelW(NODE_LABEL[k] || k) + 20;
  return L.PLACES.includes(k) ? [x + 28, y - 8, x + 28 + w, y + 8] : y > 250 ? [x - w / 2, y + 28, x + w / 2, y + 46] : [x - w / 2, y - 42, x + w / 2, y - 24];
});
function curve(a, b, placed = [], label = '') {
  const [x1, y1] = POS[a], [x2, y2] = POS[b];
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len;
  const away = o => -Math.abs(mx + nx * o * 2 - 200);   // prefer bending outward, away from the centre
  const offs = [0, ...[46, -46].sort((p, q) => away(p) - away(q)), ...[80, -80].sort((p, q) => away(p) - away(q))];
  for (const off of offs) {
    const cx = mx + nx * off * 2, cy = my + ny * off * 2;
    let ok = cx > -40 && cx < 440;
    for (const [k, [px, py]] of Object.entries(POS)) {
      if (k === a || k === b || !ok) continue;
      for (let t = 0.1; t < 0.95; t += 0.05) {
        const qx = (1 - t) ** 2 * x1 + 2 * (1 - t) * t * cx + t * t * x2, qy = (1 - t) ** 2 * y1 + 2 * (1 - t) * t * cy + t * t * y2;
        if (Math.hypot(qx - px, qy - py) < 30) { ok = false; break; }
      }
    }
    if (ok) {
      // Label at the point of the curve farthest from every node, node name and earlier label (measured
      // from the label's box, not its centre, so long labels keep clear too), kept inside the picture.
      let best = null; const hw = labelW(label) / 2;
      for (let t = 0.2; t <= 0.81; t += 0.025) {
        const qx = Math.max(hw + 3, Math.min(397 - hw, (1 - t) ** 2 * x1 + 2 * (1 - t) * t * cx + t * t * x2)), qy = (1 - t) ** 2 * y1 + 2 * (1 - t) * t * cy + t * t * y2;
        const box = [qx - hw, qy - 7 * LF, qx + hw, qy + 7 * LF];
        const clear = Math.min(...Object.values(POS).map(([px, py]) => boxDist(box, [px, py, px, py]) - 24),
          ...NAME_BOXES.map(nb => boxDist(box, nb) * 1.4), ...placed.map(pb => boxDist(box, pb) * 1.4));
        if (!best || clear > best.c + 0.5) best = { c: clear, x: qx, y: qy, box };
      }
      return { d: `M${x1},${y1} Q${cx},${cy} ${x2},${y2}`, lx: best.x, ly: best.y, box: best.box };
    }
  }
  const hw = labelW(label) / 2;
  return { d: `M${x1},${y1} L${x2},${y2}`, lx: mx, ly: my, box: [mx - hw, my - 7, mx + hw, my + 7] };
}
const svgEl = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text != null) e.textContent = text; return e; };
const STYLE = { bg: [LINE, '3 4', INK3], clue: [INK3, '', INK3], off: ['#2a2f5e', '4 5', '#4a4f80'], fact: [ACCENT, '', ACCENT], thief: [PINK, '', PINK], lost: [PINK, '5 5', PINK] };
function drawWeb() {
  svg.replaceChildren();
  LF = svg.clientWidth && svg.clientWidth < 420 ? 1.2 : 1; NAME_BOXES = nameBoxes();
  const edges = edgesNow();
  const gE = svgEl('g', {}), gL = svgEl('g', {}), gN = svgEl('g', {});
  const placed = [];
  for (const e of edges) {
    const { d, lx, ly, box } = curve(e.a, e.b, placed, e.label); placed.push(box);
    const [col, dash, lc] = STYLE[e.kind];
    const fresh = !prevEdges.has(e.id) && (e.kind === 'fact' || e.kind === 'thief') && !reduced;
    const p = svgEl('path', { d, class: 'edge' + (fresh ? ' new' : '') + (e.kind === 'lost' ? ' lost' : ''), stroke: col, 'stroke-width': e.kind === 'thief' ? 3.5 : e.kind === 'fact' ? 2.8 : 2 });
    if (dash) p.setAttribute('stroke-dasharray', dash);
    gE.append(p);
    gL.append(svgEl('text', { x: lx, y: ly + 4 * LF, 'text-anchor': 'middle', class: 'elabel', fill: lc, 'font-size': 11 * LF }, e.label));
  }
  prevEdges.clear(); edges.forEach(e => prevEdges.add(e.id));
  for (const [k, [x, y]] of Object.entries(POS)) {
    const isPet = L.PETS.includes(k), thief = cs.F.has(`thief:${k}`), clear = cs.F.has(`innocent:${k}`);
    const ring = thief ? PINK : isPet ? (clear ? MINT : SKY) : L.PLACES.includes(k) ? AMBER : INK3;
    gN.append(svgEl('circle', { cx: x, cy: y, r: 24, fill: '#171A36', stroke: ring, 'stroke-width': thief ? 4 : 2.5, opacity: clear ? 0.6 : 1 }));
    gN.append(svgEl('text', { x, y: y + 8, 'text-anchor': 'middle', 'font-size': 22 }, E[k]));
    const lab = (NODE_LABEL[k] || k) + (thief ? ' · thief!' : clear ? ' ✓' : '');
    const side = L.PLACES.includes(k);   // places: label to the right, clear of the links below
    gN.append(svgEl('text', { x: side ? x + 30 : x, y: side ? y + 4 : y > 250 ? y + 41 : y - 30, 'text-anchor': side ? 'start' : 'middle', class: 'elabel', fill: thief ? PINK : INK, 'font-size': 12 * LF }, lab));
  }
  svg.append(gE, gL, gN);
}

/* =====================================================================
   Panel 4: pet Sudoku
   ===================================================================== */
const SR = rng(9);
const CELL = 60, SW = CELL * 6;
const sudoCv = makeCanvas(SW, SW, { role: 'img', 'aria-label': 'A 6 by 6 Sudoku with bed, bird, cat, dog, house and tree pictures. Small pictures in a cell are the options still possible there; the solver crosses them out one by one.' });
const sudoCap = el('p', { class: 'cap', 'aria-live': 'polite' }, 'Small pictures in a cell are the options still open. Press Step: each press crosses one out or places one, and says why here.');
const sCross = stat3('Crossed', '0'), sFill = stat3('Cells filled', '0'), sLeft = stat3('Left to fill', '–');
function stat3(k, v) { const vEl = el('div', { class: 'v' }, v); const s = el('div', { class: 'stat' }, el('div', { class: 'k' }, k), vEl); s.set = x => { vEl.textContent = x; }; return s; }
let puzzle, board, lastMove = null, sudoAuto = false, sudoAcc = 0, moveAge = 0;
const autoBtn = button('▶ Auto', () => setSudoAuto(!sudoAuto));
const sStepBtn = button('Step', () => { setSudoAuto(false); sudoMove(); }, 'ghost');
const nextCellBtn = button('Next cell', () => { setSudoAuto(false); let m; do { m = sudoMove(); } while (m && m.type === 'cross'); }, 'ghost');
const newPuzBtn = button('New puzzle', () => { setSudoAuto(false); newPuzzle(); toast('New puzzle: same rules, new givens.'); }, 'ghost');
T.main.append(T.gate(3, el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'Pet Sudoku'), el('span', { class: 'pill' }, 'constraint solving')),
  el('div', { class: 'sudo-how' },
        el('p', {}, el('b', {}, 'The rule: '), 'every row, column and 2×3 box holds each of the six pictures exactly once. That one rule is all the solver knows.'),
        el('p', {}, el('b', {}, 'Reading a cell: '), 'one ', el('b', {}, 'big'), ' picture means the cell is decided. A cluster of ', el('b', {}, 'small'), ' pictures means it is still open: those are the pictures that could still go there.'),
        el('p', {}, el('b', {}, 'Each Step '), 'does one of two things. It ', el('b', { style: { color: PINK } }, 'crosses out'), ' a small picture that already appears in the same row, column or box. Or, when a cell has one small picture left (or a picture fits only one cell), it ', el('b', { style: { color: MINT } }, 'places'), ' it big.'),
        el('p', {}, el('b', {}, 'Link to the case: '), 'the case’s logic grid is a 3×3 Sudoku: each pet in one place, one pet per place. Its rules ', el('i', {}, 'One spot each'), ' and ', el('i', {}, 'Last option'), ' are these same two moves.')),
  el('div', { class: 'grid-2', style: { marginTop: '12px' } },
    el('div', { class: 'col' }, el('div', { class: 'stage sudoku' }, sudoCv)),
    el('div', { class: 'col' },
      el('div', { class: 'stat-row' }, sCross, sFill, sLeft),
      el('div', { class: 'controls' }, autoBtn, sStepBtn, nextCellBtn, newPuzBtn),
      sudoCap,
      el('p', { class: 'key' },
        el('span', {}, el('span', { class: 'sw', style: { background: '#232750', boxShadow: 'inset 0 0 0 1px #3A4080' } }), 'big on dark: given at the start'),
        el('span', {}, el('span', { class: 'sw line', style: { background: MINT } }), 'big with a mint line: placed by the solver'),
        el('span', {}, el('span', { class: 'sw', style: { fontSize: '9px', lineHeight: '12px', width: 'auto' } }, '🐱🐶'), 'small: options still open'),
        el('span', {}, el('span', { class: 'sw box', style: { boxShadow: `inset 0 0 0 2px ${PINK}` } }), 'the cell where an option was just crossed out'),
        el('span', {}, el('span', { class: 'sw box', style: { boxShadow: `inset 0 0 0 2px ${SKY}` } }), 'the picture that rules it out')))))));
T.main.append(el('p', { class: 'credit' }, 'How it works: forward chaining. The engine tries the rules in order and fires the first one that adds a fact the notebook does not have yet. The Sudoku solver crosses out options that clash with a filled cell, places any cell with one option left, and otherwise places a picture that has only one spot in a row, column or box. Nothing is trained, nothing is random.'));

function newPuzzle() { puzzle = L.makePuzzle(SR); board = L.makeBoard(puzzle.givens); lastMove = null; paintSudoStats(); drawSudoku(); sudoCap.textContent = 'Small pictures in a cell are the options still open. Press Step: each press crosses one out or places one, and says why here.'; }
function setSudoAuto(v) { sudoAuto = v && !L.solvedBoard(board); autoBtn.textContent = sudoAuto ? '⏸ Pause' : '▶ Auto'; sudoAcc = 0; }
function sudoMove() {
  const m = L.sudokuStep(board);
  if (!m) { setSudoAuto(false); return null; }
  lastMove = m; moveAge = 0;
  sudoCap.innerHTML = `<b style="color:${m.type === 'cross' ? PINK : MINT}">${m.type === 'cross' ? '✗ Cross out' : '✓ Place'}:</b> ${m.text}`;
  paintSudoStats(); drawSudoku();
  if (L.solvedBoard(board)) {
    setSudoAuto(false);
    sudoCap.innerHTML = `<b>Solved!</b> ${board.crossed} options crossed out, ${board.filled} cells filled, no guessing.`;
    if (!done(3)) T.complete(3); else toast('Solved by crossing out alone.');
  }
  return m;
}
function paintSudoStats() { sCross.set(String(board.crossed)); sFill.set(String(board.filled)); sLeft.set(String(board.val.filter(v => v < 0).length)); }
const EMOJI_FONT = '"Noto Color Emoji", "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
function drawSudoku() {
  const g = sudoCv.ctx; g.clearRect(0, 0, SW, SW);
  const m = lastMove, fade = Math.max(0, 1 - moveAge / 1.2);
  if (m && m.unit) { g.fillStyle = `rgba(111,183,255,${0.10 + 0.08 * fade})`; for (const i of m.unit.cells) g.fillRect(L.colOf(i) * CELL, L.rowOf(i) * CELL, CELL, CELL); }
  for (let i = 0; i < 36; i++) {
    const x = L.colOf(i) * CELL, y = L.rowOf(i) * CELL;
    if (board.given[i]) { g.fillStyle = '#232750'; g.fillRect(x, y, CELL, CELL); }
    if (board.val[i] >= 0) {
      g.font = `30px ${EMOJI_FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.globalAlpha = board.given[i] ? 1 : 0.95; g.fillText(L.SYM[board.val[i]], x + CELL / 2, y + CELL / 2 + 2); g.globalAlpha = 1;
      if (!board.given[i]) { g.strokeStyle = MINT; g.lineWidth = 2; g.beginPath(); g.moveTo(x + 8, y + CELL - 7); g.lineTo(x + CELL - 8, y + CELL - 7); g.stroke(); }
    } else {
      g.font = `12px ${EMOJI_FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      for (let v = 0; v < 6; v++) {
        const cx = x + 12 + (v % 3) * 18, cy = y + 19 + ((v / 3) | 0) * 22;
        const has = board.cand[i] & (1 << v), justCrossed = m && m.type === 'cross' && m.cell === i && m.v === v;
        if (has) g.fillText(L.SYM[v], cx, cy);
        else if (justCrossed && fade > 0) {
          g.globalAlpha = 0.35 + 0.65 * fade; g.fillText(L.SYM[v], cx, cy); g.globalAlpha = 1;
          g.strokeStyle = PINK; g.lineWidth = 3; g.beginPath(); g.moveTo(cx - 8, cy - 8); g.lineTo(cx + 8, cy + 8); g.moveTo(cx + 8, cy - 8); g.lineTo(cx - 8, cy + 8); g.stroke();
        }
      }
    }
  }
  g.strokeStyle = LINE; g.lineWidth = 1;
  for (let k = 1; k < 6; k++) { g.beginPath(); g.moveTo(k * CELL, 0); g.lineTo(k * CELL, SW); g.moveTo(0, k * CELL); g.lineTo(SW, k * CELL); g.stroke(); }
  g.strokeStyle = INK3; g.lineWidth = 3;
  g.beginPath(); g.moveTo(3 * CELL, 0); g.lineTo(3 * CELL, SW); for (const r of [2, 4]) { g.moveTo(0, r * CELL); g.lineTo(SW, r * CELL); } g.stroke();
  if (m) {
    if (m.src != null) { g.strokeStyle = SKY; g.lineWidth = 3; g.strokeRect(L.colOf(m.src) * CELL + 2, L.rowOf(m.src) * CELL + 2, CELL - 4, CELL - 4); }
    g.strokeStyle = m.type === 'cross' ? PINK : MINT; g.lineWidth = 3.5; g.strokeRect(L.colOf(m.cell) * CELL + 2, L.rowOf(m.cell) * CELL + 2, CELL - 4, CELL - 4);
  }
}

/* =====================================================================
   Whodunnit engine wiring
   ===================================================================== */
function newCase() { cs = L.makeCase(active()); lastNew = null; selected = null; lost = []; lostNote = ''; for (const k in fireCount) delete fireCount[k]; afterChange(); }
function bump(f) { fireCount[f.rule] = (fireCount[f.rule] || 0) + 1; }
function doStep(byHand) {
  const f = L.step(cs);
  if (!f) { afterChange(); if (byHand) toast(cs.status === 'closed' ? 'Case closed. Press Reset to run it again.' : 'No rule can add anything new.'); return null; }
  if (!byHand) manual = false;
  bump(f); lastNew = f; selected = null;
  const r = ruleEls[f.rule]; r.classList.remove('fired'); void r.offsetWidth; r.classList.add('fired');
  lastFact.classList.remove('flash'); void lastFact.offsetWidth; lastFact.classList.add('flash');
  afterChange();
  if (cs.status === 'closed') {
    const t = L.thiefOf(cs);
    toast(`Case closed: the ${t} did it, in ${cs.order.length} steps!`, 2600);
    readCase = true;   // mission 1 counts the verdict flip only after the learner has read the case through
  }
  return f;
}

function verdictText() {
  const t = L.thiefOf(cs), sus = L.suspects(cs);
  if (cs.status === 'contradiction') { const [a, b] = cs.contradiction; return `<b>Contradiction!</b> “${L.factText(a)}” clashes with “${cs.F.get(b)?.text || L.factText(b)}”. The clues can't all be true.`; }
  if (cs.status === 'closed') return `<b>${E[t]} The ${t} stole the cake.</b> ${cs.order.length} rules fired.` + (T.stage() >= 1 ? ` Tap the ${t} or a fact in the notebook to see why.` : '');
  if (cs.status === 'stuck') return `<b>Stuck.</b> No rule adds anything new. Still suspected: ${sus.map(p => E[p] + ' ' + p).join(', ')}. Not enough clues to decide.`;
  if (lastNew) { const r = RULE[lastNew.rule]; return `<span class="rl">Step ${lastNew.n} · ${r.icon} ${r.name}</span><br><b>${lastNew.text}</b>` + (T.stage() < 1 && cs.status === 'open' ? '<br>Read it, then press <b>Step ▸</b> for the next rule.' : ''); }
  return T.stage() < 1 ? 'Only the clues so far. Press <b>▶ Start</b> to fire the first rule, then <b>Step ▸</b> for each next one, at your own pace.' : 'Only the clues so far. Press <b>Step</b> to fire the first rule that applies.';
}

function afterChange() {
  // suspects
  for (const p of L.PETS) {
    const c = cards[p], th = cs.F.has(`thief:${p}`), cl = cs.F.has(`innocent:${p}`);
    c.classList.toggle('thief', th); c.classList.toggle('cleared', cl);
    c.st.textContent = th ? 'thief!' : cl ? 'cleared ✓' : 'suspect';
    c.setAttribute('aria-label', `${p}: ${c.st.textContent}`);
  }
  statusPill.className = `pill ${cs.status}`;
  statusPill.textContent = { open: 'Case open', closed: 'Case closed', stuck: 'Stuck', contradiction: 'Contradiction' }[cs.status];
  let txt = verdictText();
  if (cs.status !== 'open' && lastNew) { const r = RULE[lastNew.rule]; txt = `<span class="rl">Step ${lastNew.n} · ${r.icon} ${r.name}:</span> ${lastNew.text}<br>` + txt; }
  lastFact.innerHTML = txt;
  // rules
  for (const r of L.RULES) { const e = ruleEls[r.id]; const n = fireCount[r.id] || 0; e.ct.textContent = n ? `×${n}` : ''; e.classList.toggle('used', n > 0); if (!lastNew || lastNew.rule !== r.id) e.classList.remove('fired'); }
  paintGrid(); paintNotebook(); drawWeb(); paintCollapse();
  if (cs.status === 'closed' && !selected) select(`thief:${L.thiefOf(cs)}`, false);
  else paintWhy();
  stepBtn.disabled = cs.status !== 'open' || (T.stage() < 1 && cs.order.length === 0); // mission 1: ▶ Start comes first
  paintRun();
}

function paintGrid() {
  const has = k => cs.F.has(k), isNew = k => lastNew && lastNew.key === k;
  gridTable.replaceChildren(
    el('tr', {}, el('th', {}, ''), L.PLACES.map(p => el('th', {}, el('span', { class: 'e', 'aria-hidden': 'true' }, E[p]), p)), el('th', {}, el('span', { class: 'e', 'aria-hidden': 'true' }, E.sausages), 'stole?')),
    ...L.PETS.map(x => el('tr', {},
      el('th', {}, el('span', { class: 'e', 'aria-hidden': 'true' }, E[x]), x),
      L.PLACES.map(p => { const y = has(`in:${x}:${p}`), n = has(`out:${x}:${p}`); return el('td', { class: (y ? 'yes' : n ? 'no' : '') + (isNew(`in:${x}:${p}`) || isNew(`out:${x}:${p}`) ? ' pop' : '') }, y ? '✓' : n ? '✗' : ''); }),
      (() => { const t = has(`thief:${x}`), i = has(`innocent:${x}`); return el('td', { class: (t ? 'thief' : i ? 'no' : '') + (isNew(`thief:${x}`) || isNew(`innocent:${x}`) ? ' pop' : '') }, t ? 'YES' : i ? '✗' : '?'); })())));
}

function paintNotebook() {
  const items = [...cs.F.values()].sort((a, b) => a.n - b.n);
  const prem = selected ? new Set(cs.F.get(selected)?.from || []) : new Set();
  notebook.replaceChildren(...items.map(f => {
    const cls = [f.rule ? '' : 'clue-f', f.key === selected ? 'sel' : '', prem.has(f.key) ? 'premise' : '', f.key.startsWith('thief') ? 'big' : '', lastNew && f.key === lastNew.key ? 'new' : ''].join(' ');
    return el('li', { class: cls }, el('button', { type: 'button', onclick: () => select(f.key) },
      el('span', { class: 'n' }, f.rule ? String(f.n) : '📌'),
      el('span', {}, f.text, el('span', { class: 'r' }, f.rule ? `by rule ${L.RULES.findIndex(r => r.id === f.rule) + 1} · ${RULE[f.rule].name}` : 'clue'))));
  }));
  if (lastNew) { const li = notebook.querySelector('li.new'); if (li) notebook.scrollTop = li.offsetTop - notebook.offsetTop - 120; }
}

// Mission 2: the learner taps a fact a rule wrote and reads its chain back to the clues.
const chainOf = t => { let rules = 0, clues = 0; const walk = n => { if (n.rule) rules++; else clues++; n.kids.forEach(walk); }; if (t) walk(t); return { rules, clues }; };
function select(key, user = true) {
  selected = key; paintNotebook(); paintWhy();
  if (user) { const li = notebook.querySelector('li.sel'); li?.scrollIntoView({ block: 'nearest' }); }
  if (user && T.stage() >= 1 && !done(1)) {
    const { rules, clues } = chainOf(L.why(cs, key));
    if (rules >= 2) {
      unbeckon(notebook); whyBox.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      setTimeout(() => toast(`Explained: ${rules} rules, back to ${clues} clue${clues === 1 ? '' : 's'}. A trained network can’t show its working like this.`, 4000), 2600); // after the mission-done toast
      T.complete(1);
    } else toast(rules ? 'That fact took just one rule. Try one further down the notebook for a longer chain.' : 'That one is a 📌 clue: it was given, not worked out. Tap a fact a rule wrote.', 2800);
  }
}
function paintWhy() {
  if (!selected || !cs.F.has(selected)) { whyBox.innerHTML = '<span class="muted">Tap a fact in the notebook (or a cleared suspect) to see the chain of rules and clues behind it.</span>'; return; }
  const tree = L.why(cs, selected);
  const render = n => el('li', {},
    el('span', { class: 'f' }, n.fact.text), ' ',
    n.rule ? el('span', { class: 'by' }, `← ${RULE[n.rule].icon} ${RULE[n.rule].name}`) : el('span', { class: 'cl' }, '📌 clue'),
    n.kids.length ? el('ul', {}, n.kids.map(render)) : null);
  whyBox.replaceChildren(el('ul', {}, render(tree)));
}

function paintCollapse() {
  if (!lostNote) { collapseList.replaceChildren(); return; }
  collapseList.replaceChildren(el('li', { class: 'ok' }, lostNote), ...lost.map(k => el('li', {}, `✗ ${L.factText(k)}`)));
}

// Clue changes re-run the whole case at once and compare what can still be proven.
const POSITIVE = k => /^(in|thief|innocent):/.test(k);
function rerun(why) {
  stopAuto();
  const before = L.solve(prevActive), after = L.solve(active());
  const bAll = L.solve(prevActive, { full: true }), aAll = L.solve(active(), { full: true });
  prevActive = active();
  // Lost: shown before, no longer provable at all. Gained: shown now, not provable before.
  lost = [...before.F.keys()].filter(k => POSITIVE(k) && !aAll.F.has(k));
  const gained = [...after.F.keys()].filter(k => POSITIVE(k) && !bAll.F.has(k));
  cs = after; manual = false; lastNew = null; selected = null;
  for (const k in fireCount) delete fireCount[k];
  cs.order.forEach(k => bump(cs.F.get(k)));
  lostNote = lost.length ? `${why}: ${lost.length} conclusion${lost.length > 1 ? 's' : ''} collapsed.` : gained.length ? `${why}: nothing collapsed, ${gained.length} new conclusion${gained.length > 1 ? 's' : ''}.` : `${why}: nothing changed.`;
  afterChange();
  return { before, after };
}
let prevActive = active();
function setClue(key, v) {
  on[key] = v; clueRows[key].classList.toggle('off', !v);
  if (key === 'hates') hatesSeg.querySelectorAll('button').forEach(b => { b.disabled = !v; });
  const { before, after } = rerun(v ? 'Clue back on' : 'Clue switched off');
  if (!v && lost.length) {
    toast(`${lost.length} conclusion${lost.length > 1 ? 's' : ''} fell with that clue.`);
    if (!done(2)) T.complete(2);
  } else if (v && L.thiefOf(after) && !L.thiefOf(before)) toast(`Clue restored: the ${L.thiefOf(after)} is caught again.`);
}
function setHates(p) {
  clues.hates = p;
  const { before, after } = rerun(`Now the ${p} hates mud`);
  const t0 = L.thiefOf(before), t1 = L.thiefOf(after);
  if (t1 && t1 !== t0) {
    toast(`New verdict: the ${t1}! No retraining, just one changed sentence.`, 3000);
    if (!done(0) && readCase) T.complete(0);
    else if (!done(0)) toast('First read the case: put the 🐱 back, press Reset, then ▶ Start and Step ▸ until it closes.', 3600);
  } else if (!t1) toast(`Now nobody can be pinned down. Still suspected: ${L.suspects(after).join(', ')}.`, 2800);
}

/* ---------- Loop: autoplay the case on arrival, animate the Sudoku ---------- */
function setAuto(v) { autoplay = v; autoT = 0; paintRun(); }
function stopAuto() { if (autoplay) setAuto(false); }
const AUTO_DT = 7, SUDO_RATE = 14;   // seconds between detective steps: time to read each one
let shownSec = 0;
const loop = new Loop(dt => {
  if (autoplay) {
    autoT += dt;
    if (autoT >= AUTO_DT) { autoT = 0; if (!doStep(false) || cs.status !== 'open') setAuto(false); }
    const sec = Math.ceil(AUTO_DT - autoT); if (sec !== shownSec) { shownSec = sec; paintRun(); }
  }
  if (sudoAuto) {
    sudoAcc += dt * SUDO_RATE;
    while (sudoAcc >= 1 && sudoAuto) { sudoAcc -= 1; sudoMove(); }
  }
  if (lastMove && moveAge < 1.3) { moveAge += dt; drawSudoku(); }
});

/* ---------- Go ---------- */
newPuzzle();
afterChange();
beckon(runBtn);   // no auto-start: the learner presses ▶ Start, then Step ▸ for each rule
// Each later mission starts with the learner's own press: autoplay stops and that mission's control pulses.
T.onStage(s => {
  cluesHead.textContent = s >= 2 ? 'Clues (switch one off to remove it)' : 'Clues';
  if (s >= 1) { stopAuto(); setSudoAuto(false); unbeckon(runBtn); runBtn.hidden = true; }   // from mission 2, Step ▸ takes over
  if (s === 1) beckon(notebook);   // mission 2: tap a fact and trace it back
  if (s === 2) { unbeckon(notebook); beckon(clueToggles.feathers); }
  if (s === 3) { unbeckon(clueToggles.feathers); beckon(sStepBtn); }
  afterChange();   // refresh hints, and redraw the web at its real width once it is on screen
});
// Pause on mission complete (owner request): ▶ Run's timed steps and Sudoku ▶ Auto stop, so the result stays put.
T.onComplete(() => {
  const was = autoplay || sudoAuto;
  stopAuto(); setSudoAuto(false);
  if (was) lastFact.append(el('span', { class: 'muted' }, ' Paused so you can see the result.'));
});
loop.start();
document.addEventListener('visibilitychange', () => { if (document.hidden) loop.stop(); else loop.start(); });

window.__whod = {
  get status() { return cs.status; }, get thief() { return L.thiefOf(cs); }, get steps() { return cs.order.length; },
  get solved() { return L.solvedBoard(board); }, get running() { return autoplay || sudoAuto; }, get crossed() { return board.crossed; }, get lost() { return lost.slice(); },
};
