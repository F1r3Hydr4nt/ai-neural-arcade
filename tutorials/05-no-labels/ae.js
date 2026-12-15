// Level 5 helpers: k-means clustering, a group map and a small autoencoder, all on 14×14 doodles.
// Pure functions (no DOM), importable by later levels (6 reuses the autoencoder's features).
import { MLP } from '../../assets/js/nn.js';

export const K = 6;

/* ---------- Map: each doodle sits between the group centres, pulled hardest by the nearest ---------- */
// anchors: one map point per group; dots go `reach` of the way from the map centre toward them. Returns [x, y] per doodle.
export function groupMap(xs, centres, anchors, jitter, centre = [0, 0], reach = 0.72) {
  const d = xs.map(x => centres.map(c => dist2(x, c)));
  // Temperature from the data: the typical gap between the nearest and second-nearest centre.
  const gaps = d.map(r => { const s = r.slice().sort((a, b) => a - b); return s[1] - s[0]; }).sort((a, b) => a - b);
  const tau = Math.max(1e-6, gaps[gaps.length >> 1]) * 0.3;
  return d.map((r, j) => {
    const m = Math.min(...r), w = r.map(v => Math.exp(-(v - m) / tau)), s = w.reduce((a, b) => a + b, 0);
    let x = 0, y = 0; w.forEach((v, c) => { x += v * anchors[c][0]; y += v * anchors[c][1]; });
    return [centre[0] + (x / s - centre[0]) * reach + jitter[j][0], centre[1] + (y / s - centre[1]) * reach + jitter[j][1]];
  });
}

/* ---------- k-means ---------- */
const dist2 = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) { const e = a[i] - b[i]; s += e * e; } return s; };
// k-means++ style start: spread-out seeds picked from the data.
export function kmInit(xs, k, r) {
  const cs = [Float32Array.from(xs[r.int(xs.length)])];
  while (cs.length < k) {
    const d = xs.map(x => Math.min(...cs.map(c => dist2(x, c))));
    let t = r() * d.reduce((a, b) => a + b, 0), i = 0;
    while (t > d[i] && i < d.length - 1) t -= d[i++];
    cs.push(Float32Array.from(xs[i]));
  }
  return cs;
}
// One round: assign every point to its nearest centre, then move each centre to the mean of its points.
// Returns { assign, centres, moved } where moved = how many points changed group.
export function kmStep(xs, centres, prev) {
  const k = centres.length, d = xs[0].length;
  const assign = xs.map(x => { let b = 0, bd = Infinity; for (let c = 0; c < k; c++) { const e = dist2(x, centres[c]); if (e < bd) { bd = e; b = c; } } return b; });
  const sums = centres.map(() => new Float32Array(d)), cnt = new Array(k).fill(0);
  xs.forEach((x, j) => { const c = assign[j]; cnt[c]++; for (let i = 0; i < d; i++) sums[c][i] += x[i]; });
  const next = sums.map((s, c) => (cnt[c] ? s.map(v => v / cnt[c]) : centres[c]));
  const moved = prev ? assign.reduce((m, a, j) => m + (a !== prev[j]), 0) : xs.length;
  return { assign, centres: next, moved };
}
// How well groups match the hidden labels: each group votes for its most common label.
export function purity(assign, labels, k = K, nCls = 6) {
  const tab = Array.from({ length: k }, () => new Array(nCls).fill(0));
  assign.forEach((a, j) => tab[a][labels[j]]++);
  const top = tab.map(row => row.indexOf(Math.max(...row)));
  const score = tab.reduce((s, row) => s + Math.max(...row), 0) / assign.length;
  return { tab, top, score };
}

/* ---------- Autoencoder: 196 → 64 → bottleneck → 64 → 196 ---------- */
export const HID = 64, LR = 0.003, BATCH = 16;
export function makeAE(bottleneck, seed = 1) {
  const net = new MLP([196, HID, bottleneck, HID, 196], { act: 'relu', out: 'sigmoid', seed });
  net.layers[1].act = 'linear'; // the bottleneck is a plain list of numbers
  return net;
}
export function encode(net, x) { return net.layers[1].forward(net.layers[0].forward(x)); }
export function decode(net, z) { return net.layers[3].forward(net.layers[2].forward(Float32Array.from(z))); }
export function trainAE(net, xs, lr = LR) { return net.trainBatch(xs, xs, { loss: 'bce', lr }); }
// Redraw error: ink in the wrong place as a share of all ink, 0 = perfect copy, 1 = a blank page (or no overlap).
export function inkErr(x, y) { let d = 0, s = 0; for (let i = 0; i < x.length; i++) { d += Math.abs(y[i] - x[i]); s += x[i] + y[i]; } return s ? d / s : 0; }
export const reconErr = (net, x) => inkErr(x, net.forward(x));
