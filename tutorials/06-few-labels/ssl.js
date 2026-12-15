// Level 6 helpers: borrowed features + a tiny linear classifier trained on a few labels.
// Pure functions (no DOM), importable in node for calibration.
// The encoder (encoder.json) is layer 1 of a 196→128→32 MLP trained with contrastive learning on the
// 6,000 training doodles WITHOUT labels: two random wobbles of the same doodle should get matching codes.
// (Level 5's autoencoder features were measured too: they do not help at 100 labels, see ralph/NOTES.md.)
import { MLP, Dense, rng, argmax } from '../../assets/js/nn.js';

export const LABEL_STEPS = [30, 60, 100, 200, 300, 600, 1000, 2000, 3000, 6000];
export const LR = 0.003, BATCH = 16, SECONDS_PER_LABEL = 5;
export const epochsFor = n => Math.max(3, Math.round(3000 / n));

export function loadEncoder(j) {
  const L = new Dense(j.sizes[0], j.sizes[1], 'relu');
  for (let i = 0; i < L.W.length; i++) L.W[i] = j.W[i] / j.scale;
  for (let i = 0; i < L.b.length; i++) L.b[i] = j.b[i] / j.scale;
  return L;
}
// Standardise features with statistics from the (unlabelled) training pool.
export function standardiser(F, ids) {
  const d = F[ids[0]].length, mu = new Float32Array(d), sd = new Float32Array(d);
  for (const k of ids) for (let i = 0; i < d; i++) mu[i] += F[k][i] / ids.length;
  for (const k of ids) for (let i = 0; i < d; i++) sd[i] += (F[k][i] - mu[i]) ** 2 / ids.length;
  for (let i = 0; i < d; i++) sd[i] = Math.sqrt(sd[i]) + 1e-3;
  return f => { const o = new Float32Array(d); for (let i = 0; i < d; i++) o[i] = (f[i] - mu[i]) / sd[i]; return o; };
}

// A balanced labelled subset of exactly n doodles (n/6 per category, remainder to the first ones), fixed seed.
export function pickLabelled(train, labels, n, seed = 1) {
  const r = rng(seed), ids = [];
  for (let c = 0; c < 6; c++) ids.push(...r.shuffle(train.filter(k => labels[k] === c)).slice(0, Math.floor(n / 6) + (c < n % 6)));
  return ids;
}

// A run: linear classifier (inputs → 6) trained for epochsFor(n) passes over the labelled doodles.
export function makeRun(Xs, labels, ids, seed = 1) {
  return { net: new MLP([Xs[ids[0]].length, 6], { act: 'relu', out: 'linear', seed }), Xs, labels, ids: ids.slice(), r: rng(seed), epoch: 0, pos: 0, epochs: epochsFor(ids.length) };
}
// Train up to `maxBatches` mini-batches. Returns true when an epoch finished.
export function trainSome(run, maxBatches = Infinity, deadline = Infinity, now = () => 0) {
  let b = 0;
  while (run.epoch < run.epochs && b < maxBatches && now() < deadline) {
    if (run.pos === 0) run.r.shuffle(run.ids);
    const bb = run.ids.slice(run.pos, run.pos + BATCH);
    run.net.trainBatch(bb.map(k => run.Xs[k]), bb.map(k => run.labels[k]), { loss: 'xent', lr: LR });
    run.pos += BATCH; b++;
    if (run.pos >= run.ids.length) { run.pos = 0; run.epoch++; return true; }
  }
  return false;
}
export function accuracy(net, Xs, labels, ids) { let ok = 0; for (const k of ids) ok += argmax(net.forward(Xs[k])) === labels[k]; return ok / ids.length; }

// A random "wobble": rotate, scale, shift and sometimes erase a patch of a 28×28 doodle (the encoder's training game).
export function wobble(img, r) {
  const ROT = 0.3, SC = 0.2, TR = 3;
  const a = (r() * 2 - 1) * ROT, s = 1 + (r() * 2 - 1) * SC, tx = (r() * 2 - 1) * TR, ty = (r() * 2 - 1) * TR, ca = Math.cos(a) / s, sa = Math.sin(a) / s;
  const o = new Float32Array(784);
  for (let y = 0; y < 28; y++) for (let x = 0; x < 28; x++) {
    const u = x - 13.5 - tx, v = y - 13.5 - ty, sx = ca * u + sa * v + 13.5, sy = -sa * u + ca * v + 13.5, x0 = Math.floor(sx), y0 = Math.floor(sy);
    if (x0 < 0 || y0 < 0 || x0 > 26 || y0 > 26) continue;
    const fx = sx - x0, fy = sy - y0;
    o[y * 28 + x] = img[y0 * 28 + x0] * (1 - fx) * (1 - fy) + img[y0 * 28 + x0 + 1] * fx * (1 - fy) + img[(y0 + 1) * 28 + x0] * (1 - fx) * fy + img[(y0 + 1) * 28 + x0 + 1] * fx * fy;
  }
  if (r() < 0.5) { const bx = r.int(20), by = r.int(20), w = 6 + r.int(6); for (let y = by; y < Math.min(28, by + w); y++) for (let x = bx; x < Math.min(28, bx + w); x++) o[y * 28 + x] = 0; }
  return o;
}

// Human labelling effort for n labels, as a short string.
export function effort(n) {
  const s = n * SECONDS_PER_LABEL;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  const h = s / 3600;
  return `${h < 10 ? +h.toFixed(1) : Math.round(h)} h`;
}
