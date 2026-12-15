// Level 9 logic: a tiny forward-chaining rule engine for the pet whodunnit, plus a 6×6 pet Sudoku
// solved by the same "cross out what's impossible" idea. Pure functions, no DOM: Levels 10 and 12 can import this.

export const PETS = ['cat', 'dog', 'bird'];
export const PLACES = ['bed', 'house', 'tree'];
export const EMOJI = { cat: '🐱', dog: '🐶', bird: '🐦', bed: '🛏️', house: '🏠', tree: '🌳', feathers: '🪶', prints: '🐾', sausages: '🎂' };
export const AT = { bed: 'on the bed', house: 'in the house', tree: 'in the tree' };
const cap = s => s[0].toUpperCase() + s.slice(1);

// The default case. Each clue can be switched off (null) or changed; Level 12 fills these in from drawings.
export const DEFAULT_CLUES = { feathers: 'tree', prints: 'bed', hates: 'cat', sausages: 'house' };

// Clue facts, written as plain sentences.
export function clueFacts(c) {
  const f = [];
  if (c.feathers) f.push({ key: `found:feathers:${c.feathers}`, clue: 'feathers', text: `Feathers were found ${AT[c.feathers]}.` });
  if (c.prints) f.push({ key: `found:prints:${c.prints}`, clue: 'prints', text: `Muddy paw prints were found ${AT[c.prints]}.` });
  if (c.hates) f.push({ key: `hates:${c.hates}`, clue: 'hates', text: `The ${c.hates} hates mud.` });
  if (c.sausages) f.push({ key: `kept:${c.sausages}`, clue: 'sausages', text: `The cake was kept ${AT[c.sausages]}.` });
  return f;
}

export function factText(key) {
  const [k, a, b] = key.split(':');
  if (k === 'in') return `The ${a} was ${AT[b]}.`;
  if (k === 'out') return `The ${a} was not ${AT[b]}.`;
  if (k === 'thief') return `The ${a} stole the cake!`;
  if (k === 'innocent') return `The ${a} did not steal the cake.`;
  return key;
}

// The case facts: always true in this story. Every rule below is only sound because of these, so the page shows them.
export const CASE_FACTS = [
  { icon: '📍', text: 'Each pet was in exactly one place, and each place had exactly one pet.' },
  { icon: '🔎', text: 'Anything found in a place (feathers, paw prints) was left by the pet that was there.' },
  { icon: '🐾', text: 'Only the bird has feathers. Only the cat and the dog have paws. A pet that hates mud never gets muddy paws.' },
  { icon: '🎂', text: 'The thief is the pet that was where the cake was kept.' },
];

// Rules in priority order: Step fires the first rule that can add a new fact.
// Each one is a sound deduction from the case facts above (no "could have been there" gaps).
export const RULES = [
  { id: 'feathers', icon: '🪶', name: 'Feathers', text: 'Feathers in a place were left by the pet there, and only the bird has feathers. So the bird was there.' },
  { id: 'paws', icon: '🐾', name: 'No paws', text: 'Paw prints in a place were left by the pet there. The bird has no paws, so the bird was not there.' },
  { id: 'mud', icon: '🧼', name: 'Mud-hater', text: 'Muddy prints in a place were left by the pet there. A pet that hates mud never gets muddy paws, so it was not there.' },
  { id: 'alibi', icon: '🧾', name: 'Alibi', text: 'The thief was where the cake was kept. So a pet that was not there did not steal it.' },
  { id: 'onethief', icon: '☝️', name: 'One thief', text: 'Only one pet stole it. If two are innocent, it was the third. Once the thief is known, the rest are innocent.' },
  { id: 'chance', icon: '🎂', name: 'Caught there', text: 'The thief was where the cake was kept. So the pet that was there stole it.' },
  { id: 'onespot', icon: '📍', name: 'One spot each', text: 'A pet in one place was not anywhere else, and no other pet was in that place.' },
  { id: 'last', icon: '✂️', name: 'Last option', text: 'If a pet is ruled out of two places, it was in the third. If two pets are ruled out of a place, the third pet was there.' },
];

// Every new fact each rule could add right now, as {key, rule, from:[premise keys]}.
function* candidates(F, rule) {
  const has = k => F.has(k);
  const place = kind => PLACES.find(p => has(`found:${kind}:${p}`));
  const kept = PLACES.find(p => has(`kept:${p}`));
  const inOf = x => PLACES.find(p => has(`in:${x}:${p}`));
  switch (rule) {
    case 'feathers': { const p = place('feathers'); if (p) yield { key: `in:bird:${p}`, from: [`found:feathers:${p}`] }; break; }
    case 'paws': { const p = place('prints'); if (p) yield { key: `out:bird:${p}`, from: [`found:prints:${p}`] }; break; }
    case 'mud': { const p = place('prints'); if (p) for (const x of PETS) if (has(`hates:${x}`)) yield { key: `out:${x}:${p}`, from: [`found:prints:${p}`, `hates:${x}`] }; break; }
    case 'alibi': if (kept) for (const x of PETS) if (has(`out:${x}:${kept}`)) yield { key: `innocent:${x}`, from: [`out:${x}:${kept}`, `kept:${kept}`] }; break;
    case 'onethief': {
      const thief = PETS.find(x => has(`thief:${x}`));
      if (thief) { for (const x of PETS) if (x !== thief) yield { key: `innocent:${x}`, from: [`thief:${thief}`] }; break; }
      const left = PETS.filter(x => !has(`innocent:${x}`));
      if (left.length === 1) yield { key: `thief:${left[0]}`, from: PETS.filter(x => x !== left[0]).map(x => `innocent:${x}`) };
      break;
    }
    case 'chance': if (kept) for (const x of PETS) if (has(`in:${x}:${kept}`)) yield { key: `thief:${x}`, from: [`in:${x}:${kept}`, `kept:${kept}`] }; break;
    case 'onespot':
      for (const x of PETS) { const p = inOf(x); if (!p) continue;
        for (const q of PLACES) if (q !== p) yield { key: `out:${x}:${q}`, from: [`in:${x}:${p}`] };
        for (const y of PETS) if (y !== x) yield { key: `out:${y}:${p}`, from: [`in:${x}:${p}`] }; }
      break;
    case 'last':
      for (const x of PETS) { const outs = PLACES.filter(p => has(`out:${x}:${p}`)); if (outs.length === 2) { const p = PLACES.find(q => !outs.includes(q)); yield { key: `in:${x}:${p}`, from: outs.map(q => `out:${x}:${q}`) }; } }
      for (const p of PLACES) { const outs = PETS.filter(x => has(`out:${x}:${p}`)); if (outs.length === 2) { const x = PETS.find(y => !outs.includes(y)); yield { key: `in:${x}:${p}`, from: outs.map(y => `out:${y}:${p}`) }; } }
      break;
  }
}

// The opposite of a fact, used to spot contradictions.
function clash(F, key) {
  const [k, a, b] = key.split(':');
  if (k === 'in') return [`out:${a}:${b}`, ...PLACES.filter(q => q !== b).map(q => `in:${a}:${q}`), ...PETS.filter(y => y !== a).map(y => `in:${y}:${b}`)].find(c => F.has(c));
  if (k === 'out') return F.has(`in:${a}:${b}`) ? `in:${a}:${b}` : undefined;
  if (k === 'thief') return F.has(`innocent:${a}`) ? `innocent:${a}` : PETS.map(y => `thief:${y}`).find(c => c !== key && F.has(c));
  if (k === 'innocent') return F.has(`thief:${a}`) ? `thief:${a}` : undefined;
}

// A case: the facts so far (Map key -> {key, text, rule, from, n}) and its state.
export function makeCase(clues = DEFAULT_CLUES, { full = false } = {}) {
  const F = new Map();
  for (const c of clueFacts(clues)) F.set(c.key, { ...c, rule: null, from: [], n: 0 });
  return { clues: { ...clues }, F, order: [], status: 'open', contradiction: null, full };
}
export const thiefOf = cs => PETS.find(x => cs.F.has(`thief:${x}`)) || null;
export const suspects = cs => PETS.filter(x => !cs.F.has(`innocent:${x}`));
export const closed = cs => !!thiefOf(cs) && suspects(cs).length === 1;

// Fire one rule: adds one new fact and returns it, or null when nothing new follows (or the case is closed).
export function step(cs) {
  if (cs.status !== 'open') return null;
  for (const r of RULES) for (const c of candidates(cs.F, r.id)) {
    if (cs.F.has(c.key)) continue;
    const bad = clash(cs.F, c.key);
    const fact = { key: c.key, text: factText(c.key), rule: r.id, from: c.from, n: cs.order.length + 1 };
    cs.F.set(c.key, fact); cs.order.push(c.key);
    if (bad) { cs.status = 'contradiction'; cs.contradiction = [c.key, bad]; }
    else if (closed(cs) && !cs.full) cs.status = 'closed';
    return fact;
  }
  cs.status = closed(cs) ? 'closed' : 'stuck';
  return null;
}
// full: keep going after the case is closed (every fact that follows), e.g. to compare two sets of clues.
export function solve(clues, opts) { const cs = makeCase(clues, opts); while (step(cs)); return cs; }

// The chain of reasons behind a fact, as a tree {fact, rule, kids}.
export function why(cs, key, seen = new Set()) {
  const f = cs.F.get(key); if (!f) return null;
  if (seen.has(key)) return { fact: f, kids: [] };
  seen.add(key);
  return { fact: f, rule: f.rule, kids: f.from.map(k => why(cs, k, seen)).filter(Boolean) };
}

/* =====================================================================
   6×6 pet Sudoku: rows, columns and 2×3 boxes each hold every symbol once.
   ===================================================================== */
export const SYM = ['🛏️', '🐦', '🐱', '🐶', '🏠', '🌳'];
export const SYM_NAME = ['bed', 'bird', 'cat', 'dog', 'house', 'tree'];
const S6 = 6;
export const rowOf = i => (i / S6) | 0, colOf = i => i % S6, boxOf = i => ((rowOf(i) / 2) | 0) * 2 + ((colOf(i) / 3) | 0);
export const UNITS = [];
for (let r = 0; r < 6; r++) UNITS.push({ kind: 'row', n: r, cells: [0, 1, 2, 3, 4, 5].map(c => r * 6 + c) });
for (let c = 0; c < 6; c++) UNITS.push({ kind: 'column', n: c, cells: [0, 1, 2, 3, 4, 5].map(r => r * 6 + c) });
for (let b = 0; b < 6; b++) { const r0 = ((b / 2) | 0) * 2, c0 = (b % 2) * 3; const cells = []; for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) cells.push((r0 + r) * 6 + c0 + c); UNITS.push({ kind: 'box', n: b, cells }); }
export const PEERS = Array.from({ length: 36 }, (_, i) => [...new Set(UNITS.filter(u => u.cells.includes(i)).flatMap(u => u.cells))].filter(j => j !== i));
const unitName = u => (u.kind === 'box' ? 'this box' : `${u.kind} ${u.n + 1}`);

function shuffle(a, R) { for (let i = a.length - 1; i > 0; i--) { const j = (R() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; }
function fill(g, R, i = 0) {
  if (i === 36) return true;
  for (const v of shuffle([0, 1, 2, 3, 4, 5], R)) if (!PEERS[i].some(j => g[j] === v)) { g[i] = v; if (fill(g, R, i + 1)) return true; }
  g[i] = -1; return false;
}

// Board: value per cell (-1 empty), candidate bitmask per cell, which cells were given.
export function makeBoard(givens) {
  const b = { val: givens.slice(), given: givens.map(v => v >= 0), cand: givens.map(v => (v >= 0 ? 0 : 63)), crossed: 0, filled: 0 };
  return b;
}
export const solvedBoard = b => b.val.every(v => v >= 0);
const bits = m => [0, 1, 2, 3, 4, 5].filter(v => m & (1 << v));

// One move of the elimination solver. Returns a description of what it did, or null if stuck/solved.
// Order: place a cell with one option left, else cross one option out, else place a symbol with one spot left in a unit.
export function sudokuStep(b) {
  for (let i = 0; i < 36; i++) if (b.val[i] < 0 && bits(b.cand[i]).length === 1) {
    const v = bits(b.cand[i])[0]; b.val[i] = v; b.cand[i] = 0; b.filled++;
    return { type: 'fill', cell: i, v, text: `Only ${SYM[v]} is still possible in this cell, so it is decided: place it big.` };
  }
  for (let i = 0; i < 36; i++) if (b.val[i] >= 0) for (const j of PEERS[i]) {
    if (b.val[j] < 0 && b.cand[j] & (1 << b.val[i])) {
      b.cand[j] &= ~(1 << b.val[i]); b.crossed++;
      const u = UNITS.find(u => u.cells.includes(i) && u.cells.includes(j));
      return { type: 'cross', cell: j, v: b.val[i], src: i, unit: u, text: `${cap(unitName(u))} already has ${SYM[b.val[i]]} (blue), so ${SYM[b.val[i]]} can’t go in this cell: cross it out.` };
    }
  }
  for (const u of UNITS) for (let v = 0; v < 6; v++) {
    if (u.cells.some(i => b.val[i] === v)) continue;
    const spots = u.cells.filter(i => b.val[i] < 0 && b.cand[i] & (1 << v));
    if (spots.length === 1) { const i = spots[0]; b.val[i] = v; b.cand[i] = 0; b.filled++; return { type: 'only', cell: i, v, unit: u, text: `${SYM[v]} fits in only one cell of ${unitName(u)}, so it must go there.` }; }
  }
  return null;
}

// A puzzle with a unique answer that the elimination solver finishes on its own.
export function makePuzzle(R, keep = 14) {
  const sol = new Array(36).fill(-1); fill(sol, R);
  let giv = sol.slice();
  for (const i of shuffle([...Array(36).keys()], R)) {
    if (giv.filter(v => v >= 0).length <= keep) break;
    const t = giv.slice(); t[i] = -1;
    const b = makeBoard(t); let n = 0; while (sudokuStep(b) && n < 2000) n++;
    if (solvedBoard(b) && b.val.every((v, k) => v === sol[k])) giv = t;
  }
  return { givens: giv, solution: sol };
}
