// Level 16: a tiny convolutional network in plain JS (forward, backward, Adam). Pure; importable from node.
// Input: a 14×14 doodle (Level 4's pooled pixels) by default; makeCNN({ size }) takes any square picture (Level 17 uses 32×32 spectrograms). conv 3×3 (f1 filters) → ReLU → max-pool 2 → conv 3×3 (f2) → ReLU → max-pool 2 → 6 answers.
import { rng, softmax } from '../../assets/js/nn.js';

export const S = 14;
export function makeCNN({ f1 = 8, f2 = 16, seed = 1, size = S } = {}) {
  const r = rng(seed), P = Math.ceil(size / 2), Q = Math.ceil(P / 2); // sizes after the first and second pooling (14→7, 7→4 with a ragged edge)
  const nFlat = Q * Q * f2;
  const he = (n, fanIn) => Float32Array.from({ length: n }, () => r.normal() * Math.sqrt(2 / fanIn));
  const net = {
    f1, f2, S: size, P, Q, nFlat, t: 0,
    w1: he(f1 * 9, 9), b1: new Float32Array(f1),
    w2: he(f2 * f1 * 9, f1 * 9), b2: new Float32Array(f2),
    w3: Float32Array.from({ length: 6 * nFlat }, () => r.normal() * Math.sqrt(1 / nFlat)), b3: new Float32Array(6),
  };
  net.params = ['w1', 'b1', 'w2', 'b2', 'w3', 'b3'];
  for (const k of net.params) { net['g' + k] = new Float32Array(net[k].length); net['m' + k] = new Float32Array(net[k].length); net['v' + k] = new Float32Array(net[k].length); }
  return net;
}
export const weightCount = net => net.params.reduce((s, k) => s + net[k].length, 0);

// 3×3 'same' convolution of a C×H×H stack with F filters (w[f][c][ky][kx]) + bias, then ReLU.
function conv(x, C, H, w, b, F) {
  const y = new Float32Array(F * H * H);
  for (let f = 0; f < F; f++) for (let i = 0; i < H; i++) for (let j = 0; j < H; j++) {
    let s = b[f];
    for (let c = 0; c < C; c++) {
      const wo = (f * C + c) * 9, xo = c * H * H;
      for (let ky = 0; ky < 3; ky++) { const yy = i + ky - 1; if (yy < 0 || yy >= H) continue;
        for (let kx = 0; kx < 3; kx++) { const xx = j + kx - 1; if (xx < 0 || xx >= H) continue; s += w[wo + ky * 3 + kx] * x[xo + yy * H + xx]; } }
    }
    y[(f * H + i) * H + j] = s > 0 ? s : 0;
  }
  return y;
}
// 2×2 max-pool (ceil: a ragged last row/column pools what it has). Returns {y, arg}.
function pool(x, C, H) {
  const O = Math.ceil(H / 2), y = new Float32Array(C * O * O), arg = new Int32Array(C * O * O);
  for (let c = 0; c < C; c++) for (let i = 0; i < O; i++) for (let j = 0; j < O; j++) {
    let best = -1, bi = 0;
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) { const yy = 2 * i + dy, xx = 2 * j + dx; if (yy >= H || xx >= H) continue; const k = c * H * H + yy * H + xx; if (x[k] > best) { best = x[k]; bi = k; } }
    const o = c * O * O + i * O + j; y[o] = best; arg[o] = bi;
  }
  return { y, arg };
}

// Full forward pass; keeps every intermediate map (used for training and for showing feature maps).
export function forward(net, x) {
  const { f1, f2, P, S } = net;
  const a1 = conv(x, 1, S, net.w1, net.b1, f1), p1 = pool(a1, f1, S);
  const a2 = conv(p1.y, f1, P, net.w2, net.b2, f2), p2 = pool(a2, f2, P);
  const z = new Float32Array(6);
  for (let o = 0; o < 6; o++) { let s = net.b3[o]; const off = o * net.nFlat; for (let i = 0; i < net.nFlat; i++) s += net.w3[off + i] * p2.y[i]; z[o] = s; }
  return { x, a1, p1, a2, p2, z };
}
export const probs = (net, x) => softmax(forward(net, x).z);
export function guess(net, x) { const z = forward(net, x).z; let b = 0; for (let i = 1; i < 6; i++) if (z[i] > z[b]) b = i; return b; }

// Gradient of a C×H×H conv layer given dy (wrt ReLU output); accumulates gw, gb; returns dx (or null).
function convBack(x, C, H, w, F, y, dy, gw, gb, needDx) {
  const dx = needDx ? new Float32Array(C * H * H) : null;
  for (let f = 0; f < F; f++) for (let i = 0; i < H; i++) for (let j = 0; j < H; j++) {
    const o = (f * H + i) * H + j; if (y[o] <= 0) continue; const d = dy[o]; if (d === 0) continue;
    gb[f] += d;
    for (let c = 0; c < C; c++) {
      const wo = (f * C + c) * 9, xo = c * H * H;
      for (let ky = 0; ky < 3; ky++) { const yy = i + ky - 1; if (yy < 0 || yy >= H) continue;
        for (let kx = 0; kx < 3; kx++) { const xx = j + kx - 1; if (xx < 0 || xx >= H) continue;
          gw[wo + ky * 3 + kx] += d * x[xo + yy * H + xx]; if (dx) dx[xo + yy * H + xx] += d * w[wo + ky * 3 + kx]; } }
    }
  }
  return dx;
}
function backward(net, c, label) {
  const { f1, f2, P, S } = net, p = softmax(c.z);
  const dz = p.map((v, i) => v - (i === label ? 1 : 0));
  const dflat = new Float32Array(net.nFlat);
  for (let o = 0; o < 6; o++) { net.gb3[o] += dz[o]; const off = o * net.nFlat; for (let i = 0; i < net.nFlat; i++) { net.gw3[off + i] += dz[o] * c.p2.y[i]; dflat[i] += dz[o] * net.w3[off + i]; } }
  const da2 = new Float32Array(c.a2.length); for (let i = 0; i < dflat.length; i++) da2[c.p2.arg[i]] += dflat[i];
  const dp1 = convBack(c.p1.y, f1, P, net.w2, f2, c.a2, da2, net.gw2, net.gb2, true);
  const da1 = new Float32Array(c.a1.length); for (let i = 0; i < dp1.length; i++) da1[c.p1.arg[i]] += dp1[i];
  convBack(c.x, 1, S, net.w1, f1, c.a1, da1, net.gw1, net.gb1, false);
  return -Math.log(Math.max(p[label], 1e-9));
}
// One mini-batch of Adam. Returns mean loss.
export function trainBatch(net, xs, ys, lr = 0.003) {
  let loss = 0; for (let k = 0; k < xs.length; k++) loss += accumulate(net, xs[k], ys[k]);
  applyAdam(net, xs.length, lr);
  return loss / xs.length;
}
// The same in two halves, so a page can spread one batch over several animation frames:
// accumulate() adds one example's gradient (returns its loss); applyAdam() takes the step for n examples.
export const accumulate = (net, x, y) => backward(net, forward(net, x), y);
export function applyAdam(net, n, lr = 0.003) {
  net.t++; const b1 = 0.9, b2 = 0.999, c1 = 1 - b1 ** net.t, c2 = 1 - b2 ** net.t;
  for (const k of net.params) {
    const P = net[k], G = net['g' + k], M = net['m' + k], V = net['v' + k];
    for (let i = 0; i < P.length; i++) { const g = G[i] / n; M[i] = b1 * M[i] + (1 - b1) * g; V[i] = b2 * V[i] + (1 - b2) * g * g; P[i] -= lr * (M[i] / c1) / (Math.sqrt(V[i] / c2) + 1e-8); G[i] = 0; }
  }
}

// Slide one 3×3 filter over a W×W image ('same' padding, no ReLU): the raw response map.
export function filterMap(img, W, k) {
  const out = new Float32Array(W * W);
  for (let i = 0; i < W; i++) for (let j = 0; j < W; j++) {
    let s = 0;
    for (let ky = 0; ky < 3; ky++) { const yy = i + ky - 1; if (yy < 0 || yy >= W) continue; for (let kx = 0; kx < 3; kx++) { const xx = j + kx - 1; if (xx < 0 || xx >= W) continue; s += k[ky * 3 + kx] * img[yy * W + xx]; } }
    out[i * W + j] = s;
  }
  return out;
}
