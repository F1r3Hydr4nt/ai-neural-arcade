// Level 20: Lunar lander — pure world + controllers (no DOM). Importable in node for calibration.
// World: a 2-D lander over flat ground with a landing pad. Two continuous actions:
//   main engine throttle 0..1 (pushes up) and side thrusters −1..1 (push left/right).
// Learner: a tiny neural policy (nn.js MLP 4→16→2) trained by policy gradient (REINFORCE):
//   it adds a little random wobble to its throttle amounts, and nudges itself toward wobbles that
//   led to more reward than usual. Same reward idea as Level 8's Snake, but with amounts, not moves.
import { MLP, rng } from '../../assets/js/nn.js';

export const W = 40, H = 30;              // metres
export const PAD_X = 20, PAD_HALF = 3.5;   // landing pad centre and half-width
export const MAIN = 5, SIDE = 1.5;         // max acceleration from main engine / side thrusters (m/s²)
export const DT = 0.05, CTRL_EVERY = 2;    // physics step; the controller decides every 0.1 s
export const MAX_T = 25;                   // seconds before the flight is called off
export const TANK = 10;                    // fuel: seconds of full main-engine burn
export const SAFE_VY = 2, SAFE_VX = 1.2;   // touchdown limits (m/s)
export const MOON = { g: 1.62, wind: 0, gust: 0, name: 'Moon' };

/* ---------- World ---------- */
export function makeFlight(seed = 1, start = null) {
  const r = rng((Math.imul(seed + 1, 2654435761) >>> 0) || 1); r(); r();
  const s = start || { x: 6 + r() * 28, y: 26, vx: (r() - 0.5) * 4, vy: -r() * 2 };
  return { x: s.x, y: s.y, vx: s.vx, vy: s.vy, t: 0, fuel: 0, main: 0, side: 0, phase: r() * 6.28, done: false, result: null, impact: 0 };
}
export const onPad = f => Math.abs(f.x - PAD_X) <= PAD_HALF;
// Wind = steady push + a slow gust that swings back and forth.
export const windAt = (f, w) => (w.wind || 0) + (w.gust || 0) * Math.sin(f.t * 0.9 + f.phase);

// Advance one physics step with throttle amounts a = [main 0..1, side −1..1].
export function physics(f, a, w) {
  if (f.done) return;
  let main = Math.min(1, Math.max(0, a[0])), side = Math.min(1, Math.max(-1, a[1]));
  if (f.fuel >= TANK) { main = 0; side = 0; }
  f.main = main; f.side = side;
  const ax = side * SIDE + windAt(f, w), ay = main * MAIN - w.g;
  f.vx += ax * DT; f.vy += ay * DT; f.x += f.vx * DT; f.y += f.vy * DT; f.t += DT;
  f.fuel += (main + 0.3 * Math.abs(side)) * DT;
  if (f.y <= 0) {
    f.y = 0; f.impact = Math.hypot(f.vx, f.vy);
    const soft = -f.vy <= SAFE_VY && Math.abs(f.vx) <= SAFE_VX;
    f.result = soft ? (onPad(f) ? 'landed' : 'missed') : 'crashed';
    f.done = true;
  } else if (f.x < -2 || f.x > W + 2 || f.y > H + 6) { f.result = 'lost'; f.done = true; }
  else if (f.t >= MAX_T) { f.result = 'timeout'; f.done = true; }
}

/* ---------- Rewards ---------- */
// fuelCost: points lost per second of full burn. softBonus: extra points for a gentle touchdown (0 m/s = all of it).
export const DEFAULT_REWARD = { fuelCost: 3, softBonus: 50 };
export function terminalReward(f, rw) {
  switch (f.result) {
    case 'landed': return 100 + rw.softBonus * Math.max(0, 1 - (-f.vy) / SAFE_VY);
    case 'missed': return 10;
    case 'crashed': return -100;
    default: return -100; // lost or out of time
  }
}
// Shaping: a small, steady hint (closer to the pad and slower = better), the same kind of hint Snake got for food direction.
const potential = f => -(1.5 * Math.abs(f.x - PAD_X) + 0.5 * f.y + 6 * Math.hypot(f.vx, f.vy) * Math.min(1, 1.5 - f.y / H));

/* ---------- Controllers ---------- */
export const sense = f => [(f.x - PAD_X) / 20, f.y / H, f.vx / 4, f.vy / 4];

// The rule-based autopilot: a classic feedback controller. It knows gravity (it was set up for this world).
export function autopilot(f, w) {
  const dx = f.x - PAD_X;
  const overPad = Math.abs(dx) < PAD_HALF * 0.7;
  const vyRef = overPad || f.y > 8 ? -Math.min(4, Math.max(0.7, 0.3 * f.y)) : -0.3;   // hold height until over the pad
  const vxRef = Math.max(-2.5, Math.min(2.5, -0.45 * dx));
  const main = (w.g + 2.2 * (vyRef - f.vy)) / MAIN;
  const side = (2.0 * (vxRef - f.vx) - windAt(f, w)) / SIDE;
  return [main, side];
}

export function makePolicy(seed = 1) {
  const net = new MLP([4, 16, 2], { act: 'tanh', out: 'linear', seed });
  const L = net.layers[1]; for (let i = 0; i < L.W.length; i++) L.W[i] *= 0.3;
  L.b[0] = -1.6; // starts with a weak engine: it falls and crashes, like a beginner
  return net;
}
const sig = z => 1 / (1 + Math.exp(-z));
// Raw outputs → throttle amounts.
export const squash = m => [sig(m[0]), Math.tanh(m[1])];
export function act(net, f, noise = 0, r = null) {
  const m = net.forward(sense(f));
  if (!noise) return { a: squash(m), m, e: null };
  const e = [r.normal(), r.normal()];
  return { a: squash([m[0] + noise * e[0], m[1] + noise * e[1]]), m, e };
}

// Fly one whole flight. ctrl(f) → {a, e?}. Records decisions for learning when rec is true,
// and the flight path (x, y pairs, one per decision) when path is an array.
export function fly(f, w, ctrl, rw = DEFAULT_REWARD, rec = false, path = null) {
  const steps = []; let total = 0, a = [0, 0];
  while (!f.done) {
    if (path) path.push(f.x, f.y);
    const phi0 = potential(f), fuel0 = f.fuel;
    const d = ctrl(f); a = d.a;
    const x = rec ? sense(f) : null;
    for (let k = 0; k < CTRL_EVERY && !f.done; k++) physics(f, a, w);
    let r = potential(f) - phi0 - rw.fuelCost * (f.fuel - fuel0);
    if (f.done) r += terminalReward(f, rw);
    total += r;
    if (rec) steps.push({ x, e: d.e, r });
  }
  if (path) path.push(f.x, f.y);
  return { f, steps, total, path };
}

/* ---------- Learner: policy gradient ---------- */
// Fresh optimiser state (used when retraining in a new world).
export function resetAdam(net) { net.t = 0; for (const L of net.layers) { L.mW.fill(0); L.vW.fill(0); L.mb.fill(0); L.vb.fill(0); } }
export function makeLearner(seed = 1, opts = {}) {
  return { net: makePolicy(seed), r: rng(seed * 7919 + 3), batch: opts.batch || 12, lr: opts.lr || 0.004, noise: opts.noise || 0.5, gamma: 0.99, flights: 0, batches: 0, seed: 1000 + seed * 100000 };
}
// One batch: fly `batch` noisy flights in world w, then nudge the network toward the wobbles that paid off.
export function trainBatch(L, w, rw = DEFAULT_REWARD, worldFor = null) {
  const eps = [];
  for (let k = 0; k < L.batch; k++) {
    const ww = worldFor ? worldFor(L.r) : w;
    const ep = fly(makeFlight(L.seed++), ww, f => act(L.net, f, L.noise, L.r), rw, true, []);
    let G = 0; for (let i = ep.steps.length - 1; i >= 0; i--) { G = ep.steps[i].r + L.gamma * G; ep.steps[i].G = G; }
    eps.push(ep);
  }
  // advantage = return minus the batch average at the same moment in the flight
  const maxN = Math.max(...eps.map(e => e.steps.length));
  const base = new Float64Array(maxN), cnt = new Float64Array(maxN);
  for (const e of eps) e.steps.forEach((s, i) => { base[i] += s.G; cnt[i]++; });
  for (let i = 0; i < maxN; i++) base[i] /= cnt[i];
  let n = 0, ss = 0; for (const e of eps) for (const [i, s] of e.steps.entries()) { s.A = s.G - base[i]; ss += s.A * s.A; n++; }
  const sd = Math.sqrt(ss / Math.max(1, n)) + 1e-6;
  // gradient of log-prob for a Gaussian wobble on the raw outputs is e / noise; ascend A · that
  for (const e of eps) for (const s of e.steps) {
    L.net.forward(s.x);
    const k = -(s.A / sd) / L.noise;
    L.net.backward([k * s.e[0], k * s.e[1]]);
  }
  L.net.step({ lr: L.lr, method: 'adam', batch: n / 4, clip: 5 });
  L.flights += eps.length; L.batches++;
  return eps.map(e => ({ result: e.f.result, total: e.total, path: e.path, f: e.f }));
}

// Test with no wobble: share landed, average touchdown speed and fuel.
// ctrl defaults to the network with no wobble; pass a function (f => throttle amounts) to test another pilot.
// paths: optional array that receives {path, result} per flight.
export function evaluate(net, w, n = 20, seed0 = 5e6, rw = DEFAULT_REWARD, paths = null, ctrl = null) {
  let landed = 0, imp = 0, nImp = 0, fuel = 0, crashed = 0, total = 0;
  for (let k = 0; k < n; k++) {
    const ep = fly(makeFlight(seed0 + k), w, ctrl ? f => ({ a: ctrl(f) }) : f => act(net, f), rw, false, paths ? [] : null);
    if (paths) paths.push({ path: ep.path, result: ep.f.result });
    if (ep.f.result === 'landed') landed++;
    if (ep.f.result === 'crashed') crashed++;
    if (ep.f.y <= 0) { imp += -ep.f.vy; nImp++; }
    fuel += ep.f.fuel; total += ep.total;
  }
  return { landed: landed / n, crashed: crashed / n, touch: nImp ? imp / nImp : 0, fuel: fuel / n, total: total / n };
}
