// Level 21: pure helpers (no DOM). A star with pull GM = 1 at the origin, planets on Kepler orbits.
// Observations = planet positions every DT time units (optionally with telescope noise). From them:
//  - "measured pull" = second difference of positions / DT² (how much the path bends per step),
//  - a tiny neural net that learns pull from position and can fly a "ghost" planet forward,
//  - a search over simple formulas pull = k·f(r) ranked by fit.
import { MLP, rng } from '../../assets/js/nn.js';

export const GM = 1, DT = 0.1, SUB = 20, N_OBS = 110;
// a = average distance, e = how stretched (0 = circle), w = orbit tilt, m = starting angle
export const PLANETS = [
  { name: 'Ember', a: 0.62, e: 0.18, w: 0.4, m: 0.3, color: '#FFB84D' },
  { name: 'Moss', a: 1.0, e: 0.32, w: 2.2, m: 2.0, color: '#5EE6C9' },
  { name: 'Azure', a: 1.15, e: 0.52, w: 4.1, m: 4.4, color: '#6FB7FF' },
  { name: 'Plum', a: 1.42, e: 0.16, w: 5.3, m: 1.1, color: '#B18CFF' },
];
export const period = a => 2 * Math.PI * Math.sqrt(a * a * a / GM);

// Position and velocity at periapsis-relative mean anomaly m (Kepler's equation solved by Newton).
export function orbitState({ a, e, w, m }) {
  let E = m; for (let i = 0; i < 30; i++) E -= (E - e * Math.sin(E) - m) / (1 - e * Math.cos(E));
  const cE = Math.cos(E), sE = Math.sin(E), b = a * Math.sqrt(1 - e * e);
  const x0 = a * (cE - e), y0 = b * sE, n = Math.sqrt(GM / (a * a * a)), Ed = n / (1 - e * cE);
  const vx0 = -a * sE * Ed, vy0 = b * cE * Ed, c = Math.cos(w), s = Math.sin(w);
  return { x: c * x0 - s * y0, y: s * x0 + c * y0, vx: c * vx0 - s * vy0, vy: s * vx0 + c * vy0 };
}
export const trueAcc = (x, y) => { const r2 = x * x + y * y, r = Math.sqrt(r2), k = -GM / (r2 * r); return [k * x, k * y]; };

// Leapfrog (kick-drift-kick) with any acceleration function. Mutates st = {x,y,vx,vy}.
export function advance(st, dt, acc, sub = SUB) {
  const h = dt / sub; let [ax, ay] = acc(st.x, st.y);
  for (let i = 0; i < sub; i++) {
    st.vx += ax * h / 2; st.vy += ay * h / 2; st.x += st.vx * h; st.y += st.vy * h;
    [ax, ay] = acc(st.x, st.y); st.vx += ax * h / 2; st.vy += ay * h / 2;
  }
  return st;
}
// True positions every DT for n snapshots.
export function track(p, n = N_OBS) {
  const st = orbitState(p), out = new Float64Array(n * 2);
  for (let t = 0; t < n; t++) { out[t * 2] = st.x; out[t * 2 + 1] = st.y; advance(st, DT, trueAcc); }
  return out;
}
// Unit-normal noise table so the noise slider changes the same wobble smoothly.
export function noiseTable(n, seed = 5) { const r = rng(seed); return Float64Array.from({ length: n }, () => r.normal()); }

// Observations for a list of planets: tracks + noise sigma. Returns positions and measured pulls.
export function observe(tracks, sigma, normals) {
  const obs = [], X = [], Y = [], R = [], P = [], who = [];
  let k = 0;
  tracks.forEach((tr, pi) => {
    const o = new Float64Array(tr.length);
    for (let i = 0; i < tr.length; i++) o[i] = tr[i] + sigma * normals[(k++) % normals.length];
    obs.push(o);
    const n = o.length / 2;
    for (let t = 1; t < n - 1; t++) {
      const x = o[t * 2], y = o[t * 2 + 1];
      const ax = (o[t * 2 + 2] - 2 * x + o[t * 2 - 2]) / (DT * DT), ay = (o[t * 2 + 3] - 2 * y + o[t * 2 - 1]) / (DT * DT);
      const r = Math.hypot(x, y);
      X.push([x, y]); Y.push([ax, ay]); R.push(r); P.push(-(ax * x + ay * y) / r); who.push(pi);
    }
  });
  return { obs, X, Y, R, P, who };
}

/* ---------- Formula search ---------- */
const sup = { '-4': '⁴', '-3': '³', '-2.5': '².⁵', '-2': '²', '-1.5': '¹.⁵', '-1': '', '-0.5': '⁰.⁵', '0.5': '⁰.⁵', '1': '', '2': '²', '3': '³' };
const pw = p => (p === 0 ? { label: 'k', f: () => 1, cx: 1 }
  : p < 0 ? { label: p === -0.5 ? 'k / √r' : `k / r${sup[p]}`, f: r => Math.pow(r, p), cx: Number.isInteger(p) ? 2 : 3 }
    : { label: p === 0.5 ? 'k · √r' : `k · r${sup[p]}`, f: r => Math.pow(r, p), cx: Number.isInteger(p) ? 2 : 3 });
// Candidates in the order a simple grammar would generate them (simplest first).
export const FORMULAS = [
  { id: 'c', ...pw(0) }, { id: 'r1', ...pw(1) }, { id: 'rm1', ...pw(-1) }, { id: 'r2', ...pw(2) }, { id: 'rm2', ...pw(-2) },
  { id: 'r3', ...pw(3) }, { id: 'rm3', ...pw(-3) }, { id: 'exp', label: 'k · e⁻ʳ', f: r => Math.exp(-r), cx: 3 },
  { id: 'log', label: 'k · ln r', f: r => Math.log(r), cx: 3 }, { id: 'inv1', label: 'k / (1 + r)', f: r => 1 / (1 + r), cx: 3 },
  { id: 'rh', ...pw(0.5) }, { id: 'rmh', ...pw(-0.5) }, { id: 'rm15', ...pw(-1.5) }, { id: 'rm25', ...pw(-2.5) },
  { id: 'rm4', ...pw(-4) }, { id: 'exp2', label: 'k · e⁻²ʳ', f: r => Math.exp(-2 * r), cx: 3 },
  { id: 'inv2', label: 'k / (1 + r)²', f: r => 1 / ((1 + r) * (1 + r)), cx: 4 }, { id: 'invq', label: 'k / (1 + r²)', f: r => 1 / (1 + r * r), cx: 4 },
];
export const WINNER = 'rm2';
// Least-squares k for pull ≈ k·f(r); returns {k, sse, rmse}.
export function fit(fm, R, P) {
  let sfp = 0, sff = 0;
  for (let i = 0; i < R.length; i++) { const f = fm.f(R[i]); sfp += f * P[i]; sff += f * f; }
  const k = sff > 0 ? sfp / sff : 0; let sse = 0;
  for (let i = 0; i < R.length; i++) { const e = k * fm.f(R[i]) - P[i]; sse += e * e; }
  return { k, sse, rmse: Math.sqrt(sse / R.length) };
}
// Score every formula; `tie` = fits as well as the best within the scatter that noise alone would cause.
// Rule: SSE ratio to the best below 1 + 2·√(2/n) (two standard deviations of a noise-only SSE).
export function rank(R, P, list = FORMULAS) {
  const n = R.length, tol = 1 + 2 * Math.sqrt(2 / n);
  const rows = list.map(fm => ({ fm, ...fit(fm, R, P) })).sort((a, b) => a.sse - b.sse);
  const best = rows[0].sse;
  rows.forEach(r => { r.ratio = r.sse / Math.max(best, 1e-12); r.tie = r.ratio < tol; });
  return rows;
}

/* ---------- Neural net that learns the pull ---------- */
export const IN_S = 1 / 1.5, OUT_S = 1 / 2;
export const makeNet = (seed = 1) => new MLP([2, 24, 24, 2], { act: 'tanh', out: 'linear', seed });
export function netAcc(net) {
  return (x, y) => { const o = net.forward([x * IN_S, y * IN_S]); return [o[0] / OUT_S, o[1] / OUT_S]; };
}
export function trainSteps(net, data, steps, r, { batch = 32, lr = 0.01 } = {}) {
  let loss = 0; const n = data.X.length;
  for (let s = 0; s < steps; s++) {
    const Xb = [], Yb = [];
    for (let b = 0; b < batch; b++) { const i = r.int(n); const [x, y] = data.X[i], [ax, ay] = data.Y[i]; Xb.push([x * IN_S, y * IN_S]); Yb.push([ax * OUT_S, ay * OUT_S]); }
    loss = net.trainBatch(Xb, Yb, { lr });
  }
  return loss;
}
// Average error of the learned pull over all observations, as a share of the true pull there.
export function pullError(net, data) {
  const acc = netAcc(net); let e = 0, s = 0;
  for (const [x, y] of data.X) { const [px, py] = acc(x, y), [tx, ty] = trueAcc(x, y); e += Math.hypot(px - tx, py - ty); s += Math.hypot(tx, ty); }
  return e / s;
}
// Fly each planet one full lap from its true start with the learned pull; mean gap / orbit size.
export function lapGap(net, planets = PLANETS, sub = 8) {
  const acc = netAcc(net); let tot = 0;
  for (const p of planets) {
    const a = orbitState(p), b = { ...a }, steps = Math.ceil(period(p.a) / DT); let g = 0;
    for (let t = 0; t < steps; t++) { advance(a, DT, trueAcc, sub); advance(b, DT, acc, sub); g += Math.hypot(a.x - b.x, a.y - b.y); }
    tot += g / steps / p.a;
  }
  return tot / planets.length;
}
// Prediction test: from many points along each true orbit, fly `ahead` snapshots with the learned pull.
// Returns the mean gap at the end as a share of the orbit size (0.02 = off by 2% of the orbit).
export function aheadGap(net, ahead = 10, planets = PLANETS, every = 6, sub = 6) {
  const acc = netAcc(net); let tot = 0, cnt = 0;
  for (const p of planets) {
    const st = orbitState(p), steps = Math.ceil(period(p.a) / DT);
    for (let t = 0; t < steps; t += every) {
      const a = { ...st }, b = { ...st };
      for (let k = 0; k < ahead; k++) { advance(a, DT, trueAcc, sub); advance(b, DT, acc, sub); }
      tot += Math.hypot(a.x - b.x, a.y - b.y) / p.a; cnt++;
      advance(st, DT * every, trueAcc, sub * every);
    }
  }
  return tot / cnt;
}
