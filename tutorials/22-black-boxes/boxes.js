// Level 22 helpers (pure, no DOM): reading the Pong neuron, doodle-network heatmaps, the corner-drawing
// style for the fairness test, Snake with a changeable reward, and the betting deck.
import { rng, softmax, argmax } from '../../assets/js/nn.js';
import * as P from '../01-pong/pong.js';
import * as R from '../04-doodles/recog.js';
import * as S from '../08-snake-rl/snake.js';

/* ---------- 1. Pong neuron: three dials that read as a sentence ---------- */
export const PONG_START = [-2, 0, 1];
export const PONG_LR = 2;
export const pongData = () => P.record(300, 42);
export function pongStep(data, w) { const e = P.evaluate(data, w); return { w: w.map((v, j) => v - PONG_LR * e.grad[j]), wrong: e.wrong, n: e.n }; }
// z = w0·(ball − paddle)/(H/2) + w1·vy/VY_MAX + b is zero where paddle = ball + lead·vy + offset.
export function pongReading(w) {
  const lead = w[0] ? (w[1] / w[0]) * (P.H / 2) / P.VY_MAX : 0;
  const offset = w[0] ? w[2] * (P.H / 2) / w[0] : 0;     // px the aim is shifted by the bias
  return { follows: w[0] > 0.5, lead, offset };
}

/* ---------- 2. Doodle network: neuron pictures and occlusion heatmaps ---------- */
// Hidden neuron o of a 196 → 32 → 6 MLP: its 196 input weights (a 14×14 picture) and its 6 output votes.
export function neuron(net, o) {
  const L1 = net.layers[0], L2 = net.layers[1], n = L1.nIn;
  const w = L1.W.slice(o * n, o * n + n), votes = [];
  for (let c = 0; c < L2.nOut; c++) votes.push(L2.W[c * L2.nIn + o]);
  return { w, votes };
}
// Cover a 3×3 patch around each inked cell and measure how much the score for class c drops.
// heat[i] > 0: this ink helped the answer; < 0: covering it made the answer more likely (it argued against).
export function heatmap(net, x, c = argmax(net.forward(x))) {
  // Score = how far class c's output leads the best other class (does not saturate like a probability).
  const margin = z => { let m = -Infinity; for (let k = 0; k < z.length; k++) if (k !== c && z[k] > m) m = z[k]; return z[c] - m; };
  const z0 = net.forward(x), p = softmax(z0)[c], base = margin(z0), heat = new Float32Array(R.INPUTS), S2 = R.SIDE;
  const y = Float32Array.from(x);
  for (let cy = 0; cy < S2; cy++) for (let cx = 0; cx < S2; cx++) {
    const i = cy * S2 + cx; if (x[i] < 0.03) continue;
    const saved = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const yy = cy + dy, xx = cx + dx; if (yy < 0 || xx < 0 || yy >= S2 || xx >= S2) continue;
      const j = yy * S2 + xx; saved.push(j, y[j]); y[j] = 0;
    }
    heat[i] = base - margin(net.forward(y));
    for (let k = 0; k < saved.length; k += 2) y[saved[k]] = saved[k + 1];
  }
  return { heat, c, p };
}

/* ---------- 3. Fairness: a second drawing style ---------- */
// "Corner drawers": the same doodle drawn at half size, tucked into the top-left corner.
export function corner(img) {
  const o = new Float32Array(784);
  for (let y = 0; y < 14; y++) for (let x = 0; x < 14; x++) {
    const p = 2 * y * 28 + 2 * x;
    o[(y + 2) * 28 + x + 2] = Math.max(img[p], img[p + 1], img[p + 28], img[p + 29]);
  }
  return o;
}
// Training set of n doodles where a share `bigShare` are drawn big and the rest in a corner.
export function fairSet(D, bigShare, n = 1200, seed = 1) {
  const r = rng(Math.imul(seed, 2654435761) >>> 0 || 1); r(); r();
  const ids = r.shuffle(D.train.slice()).slice(0, n);
  const nBig = Math.round(n * bigShare);
  return ids.map((k, i) => ({ k, corner: i >= nBig }));
}

/* ---------- 4. Snake with a reward dial ---------- */
// m = 0: points only for eating. m = 1: points only for each move survived. Hunger timer off.
export const SNAKE_CAP = 600;
export function snakeReward(res, m) { return res.died ? S.R_DIE : (res.ate ? S.R_FOOD * (1 - m) : 0) + m; }
export function snakeGame(ag, seed, m, { learnOn = true, eps = 0.02, cap = SNAKE_CAP } = {}) {
  const g = S.makeGame(1, seed), r = g.r; let moves = 0, points = 0;
  while (!S.over(g) && moves < cap) {
    const k = S.stateKey(g, 0);
    const a = learnOn ? S.choose(ag, k, eps, r).a : S.bestAction(ag, k);
    const res = S.step(g, [a])[0]; moves++;
    g.snakes[0].hunger = 0;
    const rw = snakeReward(res, m); if (!res.died) points += rw;
    if (learnOn) S.learn(ag, k, a, rw, res.died ? 0 : S.stateKey(g, 0), res.died);
  }
  if (learnOn) ag.games++;
  return { food: g.snakes[0].score, moves, points, alive: g.snakes[0].alive };
}
export function snakeTest(ag, m, n = 6) {
  let food = 0, moves = 0, points = 0;
  for (let t = 0; t < n; t++) { const o = snakeGame(ag, 9001 + t, m, { learnOn: false }); food += o.food; moves += o.moves; points += o.points; }
  return { food: food / n, moves: moves / n, points: points / n };
}

/* ---------- 5. Betting deck ---------- */
// preds: [{k, y, g, c}] for test doodles. Two rounds of 6, each with a few of the bot's mistakes in it.
// Round 1 (no confidence shown): 2 sure-right, 2 unsure-right, 1 sure-wrong, 1 unsure-wrong.
// Round 2 (confidence shown):     2 sure-right, 1 unsure-right, 2 sure-wrong, 1 unsure-wrong.
export const SURE = 0.85;
export function pickDeck(preds, seed = 1) {
  const r = rng(Math.imul(seed, 2654435761) >>> 0 || 1); r(); r();
  const pools = {
    sr: preds.filter(o => o.g === o.y && o.c >= 0.9), ur: preds.filter(o => o.g === o.y && o.c < 0.6),
    sw: preds.filter(o => o.g !== o.y && o.c >= SURE), uw: preds.filter(o => o.g !== o.y && o.c < 0.55),
  };
  Object.values(pools).forEach(p => r.shuffle(p));
  const take = (kind, n) => pools[kind].splice(0, n);
  const r1 = r.shuffle([...take('sr', 2), ...take('ur', 2), ...take('sw', 1), ...take('uw', 1)]);
  const r2 = r.shuffle([...take('sr', 2), ...take('ur', 1), ...take('sw', 2), ...take('uw', 1)]);
  return [r1, r2];
}
export function predict(net, x) { const p = softmax(net.forward(x)); const g = argmax(p); return { g, c: p[g], p }; }
