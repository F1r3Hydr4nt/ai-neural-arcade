// Level 17 helpers (pure, no DOM): a next-note model for folk jigs. Level 7's next-letter idea,
// with notes for letters. The model reads the last CTX notes (pitch and length, one-hot) plus the spot
// in the bar where the next note starts, and scores every possible next note.
import { MLP, rng, softmax, argmax } from '../../assets/js/nn.js';
import { CODE, NOTES, TUNES } from './tunes.js';

export { NOTES, TUNES };
export const V = NOTES.length;           // possible next notes (pitch + length pairs)
export const CTX = 6;                    // notes the model can see (one bar of quavers)
export const BAR = 12;                   // a 6/8 bar = 12 sixteenths
export const HIDDEN = 64;
const PITCHES = [...new Set(NOTES.map(n => n[0]))], LENS = [...new Set(NOTES.map(n => n[1]))];
const NP = PITCHES.length + 1, NL = LENS.length + 1;   // +1 = "before the tune starts"
export const NIN = CTX * (NP + NL) + BAR;

// Decode a tune string into [{k: note index, pos}].
const DEC = new Map([...CODE].map((c, i) => [c, i]));
export const decode = s => { const out = []; for (let i = 0; i < s.length; i += 2) out.push({ k: DEC.get(s[i]), pos: DEC.get(s[i + 1]) }); return out; };
export const ALL = TUNES.map(([title, s]) => ({ title, notes: decode(s) }));

export function split(seed = 17, heldFrac = 0.1) {
  const r = rng(seed), all = r.shuffle(ALL.slice()), nh = Math.round(all.length * heldFrac);
  return { held: all.slice(0, nh), train: all.slice(nh) };
}

export function encode(ctx, pos) {
  const x = new Float32Array(NIN);
  ctx.forEach((k, i) => {
    const o = i * (NP + NL);
    if (k < 0) { x[o + NP - 1] = 1; x[o + NP + NL - 1] = 1; }
    else { const [p, l] = NOTES[k]; x[o + PITCHES.indexOf(p)] = 1; x[o + NP + LENS.indexOf(l)] = 1; }
  });
  x[CTX * (NP + NL) + (pos % BAR)] = 1;
  return x;
}
// Every (last CTX notes + spot in bar → next note) example in a tune.
export function pairs(tune) {
  const out = [], ctx = new Array(CTX).fill(-1);
  for (const n of tune.notes) { out.push({ ctx: ctx.slice(), pos: n.pos, y: n.k }); ctx.shift(); ctx.push(n.k); }
  return out;
}
export const examplesOf = tunes => tunes.flatMap(pairs);

export function makeModel(seed = 1) { return new MLP([NIN, HIDDEN, V], { act: 'tanh', out: 'linear', seed }); }

export function nextProbs(net, ctx, pos, temp = 1) {
  const z = net.forward(encode(ctx, pos));
  return softmax(Array.from(z, v => v / Math.max(temp, 1e-3)));
}
export function pick(p, r) { let u = r(), k = 0; for (; k < p.length - 1; k++) { u -= p[k]; if (u <= 0) break; } return k; }

// Make up `bars` bars of tune. Returns [{k, p (semitones or null), len (16ths), t (start, 16ths)}].
export function compose(net, temp, r, bars = 8) {
  const ctx = new Array(CTX).fill(-1), out = [], total = bars * BAR;
  let t = 0;
  while (t < total) {
    const k = pick(nextProbs(net, ctx, t, temp), r);
    const [p, l] = NOTES[k], len = Math.min(l, total - t);
    out.push({ k, p, len, t }); t += len; ctx.shift(); ctx.push(k);
  }
  return out;
}
// A real tune in the same shape (first `bars` bars, starting at its first full bar).
export function excerpt(tune, bars = 8) {
  const out = []; let t = 0, started = false;
  for (const n of tune.notes) {
    if (!started && n.pos !== 0) continue; started = true;
    const [p, l] = NOTES[n.k]; if (t >= bars * BAR) break;
    out.push({ k: n.k, p, len: Math.min(l, bars * BAR - t), t }); t += l;
  }
  return out;
}

export function makeTrainer(net, examples, seed = 3, { batch = 32, lr = 0.003 } = {}) {
  const r = rng(seed);
  const X = examples.map(e => encode(e.ctx, e.pos)), Y = examples.map(e => e.y);
  const order = r.shuffle(examples.map((_, i) => i));
  return { net, X, Y, order, pos: 0, batch, lr, r, seen: 0, epoch: 0, lastLoss: Math.log(V) };
}
export function trainBatch(T) {
  const bx = [], by = [];
  for (let i = 0; i < T.batch; i++) {
    if (T.pos >= T.order.length) { T.pos = 0; T.epoch++; T.r.shuffle(T.order); }
    const k = T.order[T.pos++]; bx.push(T.X[k]); by.push(T.Y[k]);
  }
  T.lastLoss = T.net.trainBatch(bx, by, { loss: 'xent', lr: T.lr });
  T.seen += T.batch;
  return T.lastLoss;
}
export function evaluate(net, examples) {
  let loss = 0, hit = 0;
  for (const e of examples) {
    const p = softmax(Array.from(net.forward(encode(e.ctx, e.pos))));
    loss += -Math.log(Math.max(p[e.y], 1e-9)); hit += argmax(p) === e.y;
  }
  return { loss: loss / examples.length, hit: hit / examples.length };
}

// How "tune-like" a made-up tune is: share of notes in the home key's scale, and how many
// leaps bigger than an octave. Used for honest feedback under the piano roll.
const SCALE = new Set([0, 2, 4, 5, 7, 9, 11]);
export function describe(notes) {
  const ps = notes.filter(n => n.p != null);
  const inKey = ps.filter(n => SCALE.has(((n.p % 12) + 12) % 12)).length / Math.max(1, ps.length);
  let leaps = 0; for (let i = 1; i < ps.length; i++) if (Math.abs(ps[i].p - ps[i - 1].p) > 12) leaps++;
  const homeEnd = ps.length && ((ps[ps.length - 1].p % 12) + 12) % 12 === 0;
  const distinct = new Set(ps.map(n => n.p)).size;
  return { inKey, leaps, homeEnd, distinct, n: notes.length };
}
