// Level 12 helpers: Level 4's recogniser reads sketched clues, Level 9's rule engine solves the case from them.
// Pure functions (no DOM), so they can be checked in node.
import { MLP } from '../../assets/js/nn.js';
import * as R from '../04-doodles/recog.js';
import * as L from '../09-whodunnit/logic.js';
import { CATEGORIES } from '../../assets/js/doodles.js';
import { NET, SKETCHES } from './data.js';

// The four clue slots (name is what the learner sees; id is the Level 9 rule key). Each blank in the sentence is a drawing; the rules only accept a place or a pet there.
export const SLOTS = [
  { id: 'feathers', name: 'feathers', icon: '🪶', kind: 'place', truth: 'tree', before: 'Feathers were found', after: '', sketch: 'tree', smudge: 'smudgeFeathers' },
  { id: 'prints', name: 'prints', icon: '🐾', kind: 'place', truth: 'bed', before: 'Muddy paw prints were found', after: '', sketch: 'bed', smudge: 'smudgePrints' },
  { id: 'hates', name: 'mud', icon: '🧼', kind: 'pet', truth: 'cat', before: 'The', after: 'hates mud.', sketch: 'cat', smudge: 'smudgeHates' },
  { id: 'sausages', name: 'cake', icon: '🎂', kind: 'place', truth: 'house', before: 'The cake was kept', after: '', sketch: 'house', smudge: 'smudgeSausages' },
];
export const OPTIONS = { place: L.PLACES, pet: L.PETS };
// Order the smudged presets are offered in (each one makes the rules blame the wrong pet).
export const SMUDGE_ORDER = ['prints', 'hates', 'sausages', 'feathers'];

export function loadNet() {
  const net = R.makeNet(1);
  net.setParams(NET.q.map(v => v / 1000));
  return net;
}
export const sketch = name => Float32Array.from(SKETCHES[name], c => parseInt(c, 16) / 15);

// The network reads a 28×28 sketch for a slot. It scores all six doodle words, but the slot only takes
// a place (or a pet), so the reading is the most likely allowed word, with its share among the allowed ones.
export function read(net, img, kind) {
  const p = R.probs(net, R.pool(img));
  const opts = OPTIONS[kind], raw = opts.map(o => p[CATEGORIES.indexOf(o)]);
  const sum = raw.reduce((a, b) => a + b, 0) || 1, share = raw.map(v => v / sum);
  let best = 0; share.forEach((v, i) => { if (v > share[best]) best = i; });
  return { all: p, opts, share, word: opts[best], conf: share[best] };
}

// Clue values from the slots' readings (or what the drawer meant). unsure: readings below this are held back.
export function cluesFrom(slots, key = 'word', minConf = 0) {
  const c = {};
  for (const s of SLOTS) { const v = slots[s.id]; c[s.id] = key === 'word' && v.conf < minConf ? null : v[key]; }
  return c;
}

// Solve and work out which slots every fact rests on.
export function solveWithRoots(clues) {
  const cs = L.solve(clues);
  const roots = new Map();
  const rootsOf = key => {
    if (roots.has(key)) return roots.get(key);
    const f = cs.F.get(key); let r;
    if (!f) r = new Set();
    else if (f.clue) r = new Set([f.clue]);
    else { r = new Set(); for (const k of f.from) for (const x of rootsOf(k)) r.add(x); }
    roots.set(key, r); return r;
  };
  for (const k of cs.F.keys()) rootsOf(k);
  return { cs, roots, thief: L.thiefOf(cs) };
}
export { L };
