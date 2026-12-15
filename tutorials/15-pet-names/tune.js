// Level 15: training for Level 13's tiny transformer, in plain JS (forward + backward + Adam).
// Works on the model objects made by ../13-language/lm.js loadModel(), so lm.js session() can sample from them.
// Sequences are short (pet names), so each one is run as a whole: forward, keep activations, backward.
// Pure module (no DOM): importable from node for calibration.
import { session, probs, sampleFrom } from '../13-language/lm.js';

const NAMES_OF = ['ln1w', 'ln1b', 'qkvW', 'qkvB', 'projW', 'projB', 'ln2w', 'ln2b', 'fcW', 'fcB', 'outW', 'outB'];

// List of [object, key] for every trainable array.
export function paramRefs(m) {
  const r = [[m, 'tok'], [m, 'pos']];
  for (const L of m.layers) for (const k of NAMES_OF) r.push([L, k]);
  r.push([m, 'lnfw'], [m, 'lnfb'], [m, 'headW'], [m, 'headB']);
  return r;
}
export function cloneModel(m) {
  const c = { ...m, layers: m.layers.map(L => ({ ...L })) };
  for (const [o, k] of paramRefs(c)) o[k] = Float32Array.from(o[k]);
  return c;
}
export function countParams(m) { return paramRefs(m).reduce((s, [o, k]) => s + o[k].length, 0); }

// Same shapes as `like`, fresh GPT-style init (weights ~N(0, 0.02), LayerNorm 1/0, biases 0).
export function randomModel(like, rand) {
  const c = cloneModel(like);
  const gauss = () => { let u = 0; while (!u) u = rand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand()); };
  for (const [o, k] of paramRefs(c)) {
    const a = o[k];
    if (/^ln.*w$/.test(k)) a.fill(1);
    else if (/B$|^ln.*b$|headB/.test(k)) a.fill(0);
    else for (let i = 0; i < a.length; i++) a[i] = 0.02 * gauss();
  }
  return c;
}

/* ---------- Building blocks (row-major: W is [nOut][nIn], X is [T][nIn]) ---------- */
function linF(X, W, b, T, nIn, nOut) {
  const Y = new Float64Array(T * nOut);
  for (let t = 0; t < T; t++) {
    const xo = t * nIn, yo = t * nOut;
    for (let o = 0; o < nOut; o++) { let s = b[o]; const wo = o * nIn; for (let i = 0; i < nIn; i++) s += W[wo + i] * X[xo + i]; Y[yo + o] = s; }
  }
  return Y;
}
function linB(dY, X, W, T, nIn, nOut, dW, dB) {
  const dX = new Float64Array(T * nIn);
  for (let t = 0; t < T; t++) {
    const xo = t * nIn, yo = t * nOut;
    for (let o = 0; o < nOut; o++) {
      const g = dY[yo + o]; if (g === 0) continue;
      dB[o] += g; const wo = o * nIn;
      for (let i = 0; i < nIn; i++) { dX[xo + i] += g * W[wo + i]; dW[wo + i] += g * X[xo + i]; }
    }
  }
  return dX;
}
function lnF(X, w, b, T, n) {
  const Y = new Float64Array(T * n), H = new Float64Array(T * n), R = new Float64Array(T);
  for (let t = 0; t < T; t++) {
    const o = t * n; let mu = 0; for (let i = 0; i < n; i++) mu += X[o + i]; mu /= n;
    let v = 0; for (let i = 0; i < n; i++) { const e = X[o + i] - mu; v += e * e; } v /= n;
    const r = 1 / Math.sqrt(v + 1e-5); R[t] = r;
    for (let i = 0; i < n; i++) { const h = (X[o + i] - mu) * r; H[o + i] = h; Y[o + i] = h * w[i] + b[i]; }
  }
  return { Y, H, R };
}
function lnB(dY, c, w, T, n, dw, db) {
  const dX = new Float64Array(T * n);
  for (let t = 0; t < T; t++) {
    const o = t * n; let s1 = 0, s2 = 0;
    for (let i = 0; i < n; i++) { const g = dY[o + i], h = c.H[o + i]; dw[i] += g * h; db[i] += g; const dh = g * w[i]; s1 += dh; s2 += dh * h; }
    s1 /= n; s2 /= n;
    for (let i = 0; i < n; i++) dX[o + i] = c.R[t] * (dY[o + i] * w[i] - s1 - c.H[o + i] * s2);
  }
  return dX;
}
const GC = 0.7978845608, GA = 0.044715;

/* ---------- Gradient buffers + Adam ---------- */
export function makeTrainer(m, { lr = 1e-3, b1 = 0.9, b2 = 0.99, clip = 1 } = {}) {
  const refs = paramRefs(m);
  const G = refs.map(([o, k]) => new Float64Array(o[k].length));
  const M1 = refs.map(([o, k]) => new Float32Array(o[k].length)), M2 = refs.map(([o, k]) => new Float32Array(o[k].length));
  // Gradients by name, mirroring the model's layout.
  const g = { layers: m.layers.map(() => ({})) }; let j = 0;
  g.tok = G[j++]; g.pos = G[j++];
  for (const L of g.layers) for (const k of NAMES_OF) L[k] = G[j++];
  g.lnfw = G[j++]; g.lnfb = G[j++]; g.headW = G[j++]; g.headB = G[j++];
  return { m, refs, G, g, M1, M2, t: 0, lr, b1, b2, clip, zero() { for (const a of G) a.fill(0); } };
}

// Forward + backward for one token sequence. ids[0] is the start mark; the model predicts ids[1..].
// w = weight for every predicted token (a number or an array). Gradients add into tr.g. Returns {loss (sum, nats), lp (sum log-prob)}.
export function accumulate(tr, ids, w = 1) {
  const m = tr.m, g = tr.g, { d, h } = m, dh = d / h, T = ids.length - 1, sc = 1 / Math.sqrt(dh), d4 = 4 * d, d3 = 3 * d;
  if (T < 1) return { loss: 0, lp: 0 };
  let x = new Float64Array(T * d);
  for (let t = 0; t < T; t++) for (let i = 0; i < d; i++) x[t * d + i] = m.tok[ids[t] * d + i] + m.pos[t * d + i];
  const caches = [];
  for (const L of m.layers) {
    const c = { xIn: x };
    c.ln1 = lnF(x, L.ln1w, L.ln1b, T, d);
    c.qkv = linF(c.ln1.Y, L.qkvW, L.qkvB, T, d, d3);
    const att = new Float64Array(h * T * T), y = new Float64Array(T * d), q = c.qkv;
    for (let hd = 0; hd < h; hd++) {
      const off = hd * dh;
      for (let i = 0; i < T; i++) {
        const A = (hd * T + i) * T; let mx = -Infinity;
        for (let j = 0; j <= i; j++) { let s = 0; for (let k = 0; k < dh; k++) s += q[i * d3 + off + k] * q[j * d3 + d + off + k]; s *= sc; att[A + j] = s; if (s > mx) mx = s; }
        let z = 0; for (let j = 0; j <= i; j++) { att[A + j] = Math.exp(att[A + j] - mx); z += att[A + j]; }
        for (let j = 0; j <= i; j++) att[A + j] /= z;
        for (let k = 0; k < dh; k++) { let s = 0; for (let j = 0; j <= i; j++) s += att[A + j] * q[j * d3 + 2 * d + off + k]; y[i * d + off + k] = s; }
      }
    }
    c.att = att; c.y = y;
    const o = linF(y, L.projW, L.projB, T, d, d);
    const x2 = new Float64Array(T * d); for (let i = 0; i < x2.length; i++) x2[i] = x[i] + o[i];
    c.x2 = x2;
    c.ln2 = lnF(x2, L.ln2w, L.ln2b, T, d);
    c.f = linF(c.ln2.Y, L.fcW, L.fcB, T, d, d4);
    c.gl = new Float64Array(T * d4);
    for (let i = 0; i < c.gl.length; i++) { const v = c.f[i]; c.gl[i] = 0.5 * v * (1 + Math.tanh(GC * (v + GA * v * v * v))); }
    const o2 = linF(c.gl, L.outW, L.outB, T, d4, d);
    x = new Float64Array(T * d); for (let i = 0; i < x.length; i++) x[i] = x2[i] + o2[i];
    caches.push(c);
  }
  const lnf = lnF(x, m.lnfw, m.lnfb, T, d);
  const logits = linF(lnf.Y, m.headW, m.headB, T, d, m.V);
  // Softmax cross-entropy.
  const V = m.V, dlog = new Float64Array(T * V); let loss = 0, lp = 0;
  for (let t = 0; t < T; t++) {
    const o = t * V, tgt = ids[t + 1], wt = typeof w === 'number' ? w : w[t];
    let mx = -Infinity; for (let v = 0; v < V; v++) if (logits[o + v] > mx) mx = logits[o + v];
    let z = 0; for (let v = 0; v < V; v++) { const e = Math.exp(logits[o + v] - mx); dlog[o + v] = e; z += e; }
    for (let v = 0; v < V; v++) dlog[o + v] = dlog[o + v] / z * wt;
    dlog[o + tgt] -= wt;
    const l = Math.log(z) + mx - logits[o + tgt]; loss += l; lp -= l;
  }
  // Backward.
  let dx = lnB(linB(dlog, lnf.Y, m.headW, T, d, V, g.headW, g.headB), lnf, m.lnfw, T, d, g.lnfw, g.lnfb);
  for (let l = m.layers.length - 1; l >= 0; l--) {
    const L = m.layers[l], G = g.layers[l], c = caches[l];
    // MLP block (residual: dx flows to x2 unchanged plus through the MLP).
    const dgl = linB(dx, c.gl, L.outW, T, d4, d, G.outW, G.outB);
    for (let i = 0; i < dgl.length; i++) {
      const v = c.f[i], u = Math.tanh(GC * (v + GA * v * v * v));
      dgl[i] *= 0.5 * (1 + u) + 0.5 * v * (1 - u * u) * GC * (1 + 3 * GA * v * v);
    }
    const dln2 = linB(dgl, c.ln2.Y, L.fcW, T, d, d4, G.fcW, G.fcB);
    const dx2 = lnB(dln2, c.ln2, L.ln2w, T, d, G.ln2w, G.ln2b);
    for (let i = 0; i < dx2.length; i++) dx2[i] += dx[i];
    // Attention block.
    const dy = linB(dx2, c.y, L.projW, T, d, d, G.projW, G.projB);
    const q = c.qkv, dq = new Float64Array(T * d3), att = c.att, da = new Float64Array(T);
    for (let hd = 0; hd < h; hd++) {
      const off = hd * dh;
      for (let i = 0; i < T; i++) {
        const A = (hd * T + i) * T; let dot = 0;
        for (let j = 0; j <= i; j++) {
          let s = 0; for (let k = 0; k < dh; k++) { const gy = dy[i * d + off + k]; s += gy * q[j * d3 + 2 * d + off + k]; dq[j * d3 + 2 * d + off + k] += att[A + j] * gy; }
          da[j] = s; dot += att[A + j] * s;
        }
        for (let j = 0; j <= i; j++) {
          const ds = att[A + j] * (da[j] - dot) * sc; if (ds === 0) continue;
          for (let k = 0; k < dh; k++) { dq[i * d3 + off + k] += ds * q[j * d3 + d + off + k]; dq[j * d3 + d + off + k] += ds * q[i * d3 + off + k]; }
        }
      }
    }
    const dln1 = linB(dq, c.ln1.Y, L.qkvW, T, d, d3, G.qkvW, G.qkvB);
    const dxi = lnB(dln1, c.ln1, L.ln1w, T, d, G.ln1w, G.ln1b);
    for (let i = 0; i < dxi.length; i++) dxi[i] += dx2[i];
    dx = dxi;
  }
  for (let t = 0; t < T; t++) for (let i = 0; i < d; i++) { const v = dx[t * d + i]; g.tok[ids[t] * d + i] += v; g.pos[t * d + i] += v; }
  return { loss, lp };
}

// Adam step with gradient-norm clipping; `scale` divides the accumulated gradient (e.g. token count).
export function adamStep(tr, scale = 1) {
  let n2 = 0; for (const a of tr.G) for (let i = 0; i < a.length; i++) n2 += a[i] * a[i];
  const norm = Math.sqrt(n2) / scale, k = (norm > tr.clip ? tr.clip / norm : 1) / scale;
  tr.t++;
  const { b1, b2, lr } = tr, c1 = 1 - b1 ** tr.t, c2 = 1 - b2 ** tr.t;
  tr.refs.forEach(([o, key], j) => {
    const p = o[key], gr = tr.G[j], m1 = tr.M1[j], m2 = tr.M2[j];
    for (let i = 0; i < p.length; i++) {
      const gi = gr[i] * k; m1[i] = b1 * m1[i] + (1 - b1) * gi; m2[i] = b2 * m2[i] + (1 - b2) * gi * gi;
      p[i] -= lr * (m1[i] / c1) / (Math.sqrt(m2[i] / c2) + 1e-8);
    }
  });
  tr.zero();
  return norm;
}

/* ---------- Names <-> tokens ---------- */
export const MAXLEN = 12;
export function nameIds(m, name) { const ids = [0]; for (const ch of name) { const i = m.index.get(ch); if (i) ids.push(i); } ids.push(0); return ids; }

// Supervised step on a batch of names (mean loss per letter). Returns mean loss in nats.
export function trainNames(tr, names) {
  let loss = 0, n = 0;
  for (const s of names) { const ids = nameIds(tr.m, s); loss += accumulate(tr, ids, 1).loss; n += ids.length - 1; }
  adamStep(tr, n);
  return loss / n;
}

// Sample one "name": start mark, then letters until the end mark or MAXLEN letters. ended=false means it ran on.
export function sampleName(m, rand, temp = 1) {
  const s = session(m); let lg = s.step(0), out = '';
  for (let k = 0; k < MAXLEN; k++) {
    const id = sampleFrom(probs(lg, temp), rand);
    if (id === 0) return { text: out, ended: true };
    out += m.vocab[id]; lg = s.step(id);
  }
  return { text: out, ended: false };
}

// Every three-letter run (with ^ start and $ end) that occurs in a list of names.
export function letterTriples(names) { const s = new Set(); for (const n of names) { const t = '^' + n + '$'; for (let i = 0; i < t.length - 2; i++) s.add(t.slice(i, i + 3)); } return s; }
// Looks like a pet name: ended by itself, 2-11 letters, one or two words, has a vowel,
// and (if `triples` is given) at most one three-letter run that no real name has.
export function nameLike(sm, triples) {
  const t = sm.text;
  if (!(sm.ended && /^[a-z]{2,11}( [a-z]{2,8})?$/.test(t) && t.length <= 11 && /[aeiouy]/.test(t))) return false;
  if (triples) { const u = '^' + t + '$'; let odd = 0; for (let i = 0; i < u.length - 2; i++) if (!triples.has(u.slice(i, i + 3)) && ++odd > 1) return false; }
  return true;
}

// Token ids for a sampled name (end mark only if it ended by itself).
export function sampleIds(m, sm) { const ids = [0]; for (const c of sm.text) ids.push(m.index.get(c)); if (sm.ended) ids.push(0); return ids; }

// REINFORCE: push up log-prob of samples with reward above the batch mean, down below it.
// samples: [{text, ended}], rewards: numbers. Returns the mean reward. (The page does the same in frame-sized pieces.)
export function reinforce(tr, samples, rewards) {
  const mean = rewards.reduce((a, b) => a + b, 0) / rewards.length; let n = 0;
  samples.forEach((sm, i) => { const ids = sampleIds(tr.m, sm), adv = rewards[i] - mean; n += ids.length - 1; if (adv !== 0) accumulate(tr, ids, adv); });
  adamStep(tr, Math.max(1, n));
  return mean;
}
// Reward for a sample: the taste model's score, but only for a finished, non-blank name.
export const reward = (ts, sm) => (sm.ended && sm.text ? tasteScore(ts, sm.text) : 0);

/* ---------- Taste model ("reward model") ---------- */
// Logistic regression on hand-picked spelling features of a name, learned from thumbs up/down.
const VOW = 'aeiouy';
export function features(name) {
  const f = new Map(), add = (k, v = 1) => f.set(k, (f.get(k) || 0) + v);
  const s = name.replace(/ /g, '_');
  add('bias'); if (!s) { add('blank'); return f; }
  add('first:' + s[0]); add('last:' + s[s.length - 1]); if (s.length > 1) add('end2:' + s.slice(-2));
  add('len:' + Math.min(9, s.length)); if (s.length <= 4) add('short'); if (s.length >= 8) add('long');
  if (name.includes(' ')) add('two-words');
  for (const ch of s) add('has:' + ch, 1 / s.length * 3);
  let vw = 0; for (const ch of s) if (VOW.includes(ch)) vw++; add('vowels', vw / s.length * 2);
  if (/(.)\1/.test(s)) add('double');
  return f;
}
export function makeTaste() { return { w: new Map(), ex: [] }; }
export function tasteScore(ts, name) { let z = 0; for (const [k, v] of features(name)) z += (ts.w.get(k) || 0) * v; return 1 / (1 + Math.exp(-z)); }
export function tasteFit(ts, epochs = 60, lr = 0.3, l2 = 0.01) {
  const ex = ts.ex.map(e => ({ f: features(e.name), y: e.like ? 1 : 0 }));
  for (let ep = 0; ep < epochs; ep++) for (const e of ex) {
    let z = 0; for (const [k, v] of e.f) z += (ts.w.get(k) || 0) * v;
    const p = 1 / (1 + Math.exp(-z)), gr = p - e.y;
    for (const [k, v] of e.f) { const w = ts.w.get(k) || 0; ts.w.set(k, w - lr * (gr * v + l2 * w)); }
  }
}
// Biggest likes and dislikes, for "what it thinks you like".
export function tasteTop(ts, k = 3) {
  const arr = [...ts.w].filter(([n]) => n !== 'bias' && !n.startsWith('has:') && n !== 'vowels').sort((a, b) => b[1] - a[1]);
  return { likes: arr.slice(0, k).filter(x => x[1] > 0.15), dislikes: arr.slice(-k).reverse().filter(x => x[1] < -0.15) };
}

/* ---------- Variety ---------- */
// Mean pairwise difference between names (1 - overlap of their letter pairs), 0..1.
export function variety(names) {
  const sets = names.map(n => { const s = new Set(), t = '^' + n + '$'; for (let i = 0; i < t.length - 1; i++) s.add(t.slice(i, i + 2)); return s; });
  let tot = 0, n = 0;
  for (let i = 0; i < sets.length; i++) for (let j = i + 1; j < sets.length; j++) {
    let inter = 0; for (const x of sets[i]) if (sets[j].has(x)) inter++;
    tot += 1 - inter / (sets[i].size + sets[j].size - inter); n++;
  }
  return n ? tot / n : 1;
}
