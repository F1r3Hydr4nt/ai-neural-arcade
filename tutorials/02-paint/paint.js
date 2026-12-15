// Level 2 helpers: the smiley target, the training grid and fast forward passes for drawing.
// Pure functions (no DOM), so they can be imported in node for calibration.
import { MLP } from '../../assets/js/nn.js';

export const N = 24;        // training grid is N×N pixels
export const S = 3;         // coordinates in [-1, 1] are scaled by S before entering the network (sharper first edges)

// The target: a filled face with two eye holes and a smile cut out. 1 = ink, 0 = no ink.
export const FACE_R = 0.82, EYE_X = 0.32, EYE_Y = -0.28, EYE_R = 0.14, MOUTH_CY = -0.02, MOUTH_R0 = 0.38, MOUTH_R1 = 0.56, MOUTH_Y = 0.12;
export function ink(x, y) {
  if (Math.hypot(x, y) > FACE_R) return 0;
  for (const ex of [-EYE_X, EYE_X]) if (Math.hypot(x - ex, y - EYE_Y) < EYE_R) return 0;
  const m = Math.hypot(x, y - MOUTH_CY);
  if (m > MOUTH_R0 && m < MOUTH_R1 && y > MOUTH_Y) return 0;
  return 1;
}

// Training set: centre of every grid pixel.
export function dataset() {
  const X = [], Y = [], P = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = -1 + (i + 0.5) * 2 / N, y = -1 + (j + 0.5) * 2 / N;
    P.push([x, y]); X.push([x * S, y * S]); Y.push([ink(x, y)]);
  }
  return { X, Y, P };
}

// hidden = 0 means a single neuron: x, y -> ink.
export function makeNet(hidden, seed = 1, from = null) {
  const net = new MLP(hidden ? [2, hidden, 1] : [2, 1], { act: 'tanh', out: 'sigmoid', seed });
  // Keep the neurons that already existed so adding one does not wipe the picture.
  if (from && hidden && from.sizes.length === 3) {
    const [A, B] = net.layers, [a, b] = from.layers, k = Math.min(hidden, from.sizes[1]);
    for (let j = 0; j < k; j++) { A.W[2 * j] = a.W[2 * j]; A.W[2 * j + 1] = a.W[2 * j + 1]; A.b[j] = a.b[j]; B.W[j] = b.W[j]; }
    if (hidden > from.sizes[1]) for (let j = k; j < hidden; j++) B.W[j] *= 0.3; // newcomers start quiet
    B.b[0] = b.b[0];
  }
  return net;
}

const sig = z => 1 / (1 + Math.exp(-z));
// Fast forward pass from canvas coordinates (x, y in [-1, 1]); returns ink probability. Fills h if given.
export function predict(net, x, y, h) {
  const L = net.layers;
  x *= S; y *= S;
  if (L.length === 1) return sig(L[0].W[0] * x + L[0].W[1] * y + L[0].b[0]);
  const A = L[0], B = L[1], H = A.nOut; let z = B.b[0];
  for (let j = 0; j < H; j++) { const v = Math.tanh(A.W[2 * j] * x + A.W[2 * j + 1] * y + A.b[j]); if (h) h[j] = v; z += B.W[j] * v; }
  return sig(z);
}

export function evaluate(net, data) {
  let right = 0, loss = 0;
  for (let k = 0; k < data.P.length; k++) {
    const p = Math.min(1 - 1e-7, Math.max(1e-7, predict(net, data.P[k][0], data.P[k][1]))), t = data.Y[k][0];
    if ((p > 0.5 ? 1 : 0) === t) right++;
    loss -= t * Math.log(p) + (1 - t) * Math.log(1 - p);
  }
  return { acc: right / data.P.length, loss: loss / data.P.length };
}

// Backprop for one pixel, spelled out. Returns every number the step-through shows.
export function trace(net, x, y, t) {
  // Pick a small step: the largest that moves this pixel no more than about half of its error.
  let r;
  for (let eta = 0.4; eta > 1e-4; eta /= 2) { r = traceStep(net, x, y, t, eta); if (Math.abs(r.o2 - r.o) <= 0.5 * Math.abs(r.err) + 1e-6) break; }
  return r;
}
function traceStep(net, x, y, t, eta) {
  const L = net.layers, H = L.length === 1 ? 0 : L[0].nOut;
  const xi = [x * S, y * S];
  const h = new Float32Array(H);
  const o = predict(net, x, y, h);
  const err = o - t;                                   // dLoss/dz at the output (sigmoid + cross-entropy)
  if (!H) {
    const gIn = [err * xi[0], err * xi[1]];
    const W = L[0].W, b = L[0].b;
    const o2 = sig((W[0] - eta * gIn[0]) * xi[0] + (W[1] - eta * gIn[1]) * xi[1] + b[0] - eta * err);
    return { H, xi, h, o, t, err, gOut: [], dHid: [], gIn: [gIn], o2 };
  }
  const A = L[0], B = L[1];
  const gOut = Array.from(h, v => err * v);            // blame for hidden -> output weights
  const dHid = Array.from(h, (v, j) => err * B.W[j] * (1 - v * v)); // blame arriving at each hidden neuron
  const gIn = dHid.map(d => [d * xi[0], d * xi[1]]);    // blame for input -> hidden weights
  // What one nudge (on this pixel alone) would do, computed on a copy.
  let z = B.b[0] - eta * err;
  for (let j = 0; j < H; j++) {
    const w0 = A.W[2 * j] - eta * gIn[j][0], w1 = A.W[2 * j + 1] - eta * gIn[j][1], bj = A.b[j] - eta * dHid[j];
    z += (B.W[j] - eta * gOut[j]) * Math.tanh(w0 * xi[0] + w1 * xi[1] + bj);
  }
  return { H, xi, h, o, t, err, gOut, dHid, gIn, o2: sig(z) };
}
