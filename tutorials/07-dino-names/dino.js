// Level 7 helpers (pure, no DOM): a next-letter model for dinosaur names.
// The model reads the last CTX letters (one-hot) and outputs a score for each of 27 symbols:
// a–z plus '.', which means "the name ends here". Training pairs come straight from the names.
import { MLP, rng, softmax, argmax } from '../../assets/js/nn.js';

export const VOCAB = '.abcdefghijklmnopqrstuvwxyz';
export const V = VOCAB.length;   // 27
export const END = 0;
export const CTX = 4;            // letters the model can see
export const HIDDEN = 64;

const idx = ch => VOCAB.indexOf(ch);

// Split the names into a study set and a held-back set the model never trains on.
export function splitNames(names, seed = 7, heldFrac = 0.1) {
  const r = rng(seed), all = r.shuffle(names.slice());
  const nh = Math.round(all.length * heldFrac);
  return { held: all.slice(0, nh), train: all.slice(nh) };
}

// Every (previous CTX letters -> next letter) pair in a name, including the final "end" symbol.
export function pairs(name) {
  const out = [], seq = [...name].map(idx).concat(END);
  const ctx = new Array(CTX).fill(END);
  for (const y of seq) { out.push({ ctx: ctx.slice(), y }); ctx.shift(); ctx.push(y); }
  return out;
}
export const examplesOf = names => names.flatMap(pairs);

export function oneHot(ctx) {
  const x = new Float32Array(V * CTX);
  ctx.forEach((c, i) => { x[i * V + c] = 1; });
  return x;
}
// Context for "the letters so far" (string), padded with start markers.
export function ctxOf(prefix) {
  const ctx = new Array(CTX).fill(END);
  for (const ch of prefix) { ctx.shift(); ctx.push(idx(ch)); }
  return ctx;
}

export function makeModel(seed = 1) { return new MLP([V * CTX, HIDDEN, V], { act: 'tanh', out: 'linear', seed }); }

// Probabilities for the next symbol at a temperature (scores divided by temp before softmax).
export function nextProbs(net, ctx, temp = 1) {
  const z = net.forward(oneHot(ctx));
  return softmax(Array.from(z, v => v / Math.max(temp, 1e-3)));
}
export function pick(p, r) {
  let u = r(), k = 0;
  for (; k < p.length - 1; k++) { u -= p[k]; if (u <= 0) break; }
  return k;
}
// Make up a whole name. Returns the string (without the end marker).
export function sample(net, temp, r, maxLen = 24) {
  let s = '';
  while (s.length < maxLen) { const k = pick(nextProbs(net, ctxOf(s), temp), r); if (k === END) break; s += VOCAB[k]; }
  return s;
}

// A training state that walks shuffled pairs in mini-batches.
export function makeTrainer(net, examples, seed = 3, { batch = 32, lr = 0.01 } = {}) {
  const r = rng(seed);
  const X = examples.map(e => oneHot(e.ctx)), Y = examples.map(e => e.y);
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

// Average surprise (nats per letter) and how often the top guess is the hidden letter.
export function evaluate(net, examples) {
  let loss = 0, hit = 0;
  for (const e of examples) {
    const p = softmax(Array.from(net.forward(oneHot(e.ctx))));
    loss += -Math.log(Math.max(p[e.y], 1e-9)); hit += argmax(p) === e.y;
  }
  return { loss: loss / examples.length, hit: hit / examples.length };
}

// "Hard to say" check for an invented name: too long, no vowels, a long consonant run, or a
// letter pair no real name has, or three 3-letter chunks no real name has (start and end included).
let TRI = null, BI = null;
export function setRealNames(names) {
  TRI = new Set(); BI = new Set();
  for (const n of names) { const s = `^${n}$`; for (let i = 0; i + 2 <= s.length; i++) { BI.add(s.slice(i, i + 2)); if (i + 3 <= s.length) TRI.add(s.slice(i, i + 3)); } }
}
export function looksWeird(s) {
  if (s.length < 3 || s.length > 18 || !/[aeiouy]/.test(s)) return true;
  if (/[^aeiouy]{4,}/.test(s) || /[aeiou]{4,}/.test(s)) return true;
  if (TRI) {
    const t = `^${s}$`; let odd = 0;
    for (let i = 0; i + 2 <= t.length; i++) { if (!BI.has(t.slice(i, i + 2))) return true; if (i + 3 <= t.length && !TRI.has(t.slice(i, i + 3))) odd++; }
    if (odd >= 3) return true;
  }
  return false;
}
// Most common ending among some names, e.g. { end: 'saurus', count: 7 }.
export function commonEnding(names, len = 5) {
  const c = new Map(); for (const n of names) if (n.length > len) { const e = n.slice(-len); c.set(e, (c.get(e) || 0) + 1); }
  let best = { end: '', count: 0 }; for (const [end, count] of c) if (count > best.count) best = { end, count };
  return best;
}
export const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
