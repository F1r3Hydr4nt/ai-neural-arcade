// Level 19 recommender: pure helpers, no DOM (importable in node for calibration).
// Films are made up and so are the 400 viewers: each viewer has a hidden taste (two numbers) and rates the
// films they happened to watch. The model never sees the hidden tastes. It learns its own two numbers per
// viewer and per film (matrix factorisation) so that  rating ≈ average + viewer bias + film bias + taste · film.
import { rng } from '../../assets/js/nn.js';

// [emoji, title, hidden x (cosy −1 … thrilling +1), hidden y (silly −1 … thoughtful +1), quality]
export const FILMS = [
  ['🐶', 'The Dog Who Sneezed', -0.8, -0.9, 0.2],
  ['👻', 'The Creaking Kennel', 0.9, 0.3, 0.0],
  ['🐦', 'Secret Life of Birds', -0.6, 0.9, 0.3],
  ['🚀', 'Rocket Raccoons', 0.8, -0.7, 0.2],
  ['🕵️', 'The Missing Sausages', 0.4, 0.7, 0.3],
  ['🤖', 'Tiny Robot, Big Day', -0.5, -0.6, 0.4],
  ['🧛', 'Night of the Moth', 1.0, 0.6, -0.2],
  ['💌', 'Letters from the Lighthouse', -0.9, 0.5, 0.1],
  ['🏎️', 'Turbo Tortoise', 0.6, -1.0, -0.1],
  ['🌌', 'Beyond the Black Moon', 0.7, 0.9, 0.2],
  // Not on the rating list: the model predicts these for you.
  ['🐧', 'Penguins on Holiday', -0.7, -0.7, 0.0],
  ['🌳', 'The Old Oak Tree', -0.8, 0.8, 0.0],
  ['🦖', 'Dino Disco Rampage', 0.7, -0.8, 0.1],
  ['🐱', 'Cat Detective', 0.1, 0.4, 0.3],
  ['🍰', 'Cake Wars', -0.4, -0.9, -0.2],
  ['🎻', 'The Last Violin', -0.6, 1.0, 0.1],
  ['🏴‍☠️', 'Pirates of the Bathtub', 0.3, -0.8, 0.0],
  ['🌋', 'Volcano Island', 0.9, -0.2, -0.1],
  ['🧙', 'The Wizard’s Apprentice', 0.2, -0.1, 0.4],
  ['🏚️', 'House on Hollow Hill', 1.0, 0.1, -0.3],
  ['⛄', 'Snow Day', -0.9, -0.3, 0.1],
  ['🐉', 'Dragon Library', 0.3, 0.6, 0.2],
  ['🎪', 'Circus of Stars', -0.2, -0.4, -0.3],
  ['🔭', 'How Far Are Stars?', -0.2, 1.0, 0.0],
].map(([emoji, title, x, y, q], i) => ({ i, emoji, title, x, y, q }));
export const RATE_COUNT = 10;                  // the learner rates films 0..9

// Simulated viewers in four taste camps (plus some in between). Each rates 7-12 random films, 1-5 stars.
export function makeViewers({ n = 400, seed = 5, noise = 0.55 } = {}) {
  const r = rng(seed), camps = [[-0.7, -0.6], [0.7, -0.5], [0.6, 0.7], [-0.6, 0.7]];
  const viewers = [], ratings = [];
  for (let u = 0; u < n; u++) {
    const c = camps[u % 4], spread = u % 5 === 4 ? 0.8 : 0.35;
    const tx = Math.max(-1.2, Math.min(1.2, c[0] + r.normal() * spread)), ty = Math.max(-1.2, Math.min(1.2, c[1] + r.normal() * spread));
    const bias = r.normal() * 0.35;
    viewers.push({ tx, ty, bias });
    const films = r.shuffle(FILMS.map(f => f.i)).slice(0, 7 + r.int(6));
    for (const i of films) {
      const f = FILMS[i], raw = 3.1 + bias + f.q + 1.5 * (tx * f.x + ty * f.y) + r.normal() * noise;
      ratings.push([u, i, Math.max(1, Math.min(5, Math.round(raw)))]);
    }
  }
  return { viewers, ratings };
}

// Split ratings: a slice is kept back to check the model on ratings it never trained on.
export function split(ratings, frac = 0.15, seed = 9) {
  const r = rng(seed), train = [], test = [];
  for (const x of ratings) (r() < frac ? test : train).push(x);
  return { train, test };
}

// Matrix factorisation with K = 2 so the learned viewer numbers ARE the taste map.
export function makeModel(nUsers, nItems, train, seed = 3) {
  const r = rng(seed), K = 2;
  let mu = 0; for (const x of train) mu += x[2]; mu /= train.length;
  const init = n => Float64Array.from({ length: n * K }, () => r.normal() * 0.05);
  const itemMean = new Float64Array(nItems), cnt = new Float64Array(nItems);
  for (const [, i, y] of train) { itemMean[i] += y; cnt[i]++; }
  for (let i = 0; i < nItems; i++) itemMean[i] = cnt[i] ? itemMean[i] / cnt[i] : mu;
  return { K, mu, P: init(nUsers), Q: init(nItems), bu: new Float64Array(nUsers), bi: new Float64Array(nItems), itemMean, epochs: 0, order: train.map((_, k) => k), r };
}
export const predict = (m, u, i) => m.mu + m.bu[u] + m.bi[i] + m.P[2 * u] * m.Q[2 * i] + m.P[2 * u + 1] * m.Q[2 * i + 1];
const clamp = v => Math.max(1, Math.min(5, v));

// One pass of stochastic gradient descent over every training rating.
export function epoch(m, train, { lr = 0.03, reg = 0.04 } = {}) {
  m.r.shuffle(m.order);
  for (const k of m.order) {
    const [u, i, y] = train[k], e = y - predict(m, u, i);
    m.bu[u] += lr * (e - reg * m.bu[u]); m.bi[i] += lr * (e - reg * m.bi[i]);
    for (let f = 0; f < 2; f++) {
      const p = m.P[2 * u + f], q = m.Q[2 * i + f];
      m.P[2 * u + f] += lr * (e * q - reg * p); m.Q[2 * i + f] += lr * (e * p - reg * q);
    }
  }
  m.epochs++;
}

// Typical miss in stars (root mean square error).
export function rmse(m, set) { let s = 0; for (const [u, i, y] of set) { const e = y - clamp(predict(m, u, i)); s += e * e; } return Math.sqrt(s / set.length); }
// The no-taste comparison: always guess the film's average star rating.
export function rmseAvg(m, set) { let s = 0; for (const [, i, y] of set) { const e = y - m.itemMean[i]; s += e * e; } return Math.sqrt(s / set.length); }

// Place a NEW viewer (you) from a few ratings without retraining: solve a tiny ridge regression for
// your taste (2 numbers) and your bias with the film numbers held fixed. mine = Map(filmIndex → stars).
export function foldIn(m, mine, reg = 0.6) {
  const A = [[reg, 0, 0], [0, reg, 0], [0, 0, reg * 2]], b = [0, 0, 0];
  for (const [i, y] of mine) {
    const x = [m.Q[2 * i], m.Q[2 * i + 1], 1], t = y - m.mu - m.bi[i];
    for (let a = 0; a < 3; a++) { b[a] += x[a] * t; for (let c = 0; c < 3; c++) A[a][c] += x[a] * x[c]; }
  }
  const s = solve3(A, b);
  return { p: [s[0], s[1]], bias: s[2] };
}
export const predictFor = (m, me, i) => clamp(m.mu + me.bias + m.bi[i] + me.p[0] * m.Q[2 * i] + me.p[1] * m.Q[2 * i + 1]);

function solve3(A, b) {
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < 3; c++) {
    let piv = c; for (let r = c + 1; r < 3; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = 0; r < 3; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k < 4; k++) M[r][k] -= f * M[c][k]; }
  }
  return [M[0][3] / M[0][0], M[1][3] / M[1][1], M[2][3] / M[2][2]];
}

// The viewers whose learned taste sits closest to a point on the map.
export function nearest(m, p, k = 5) {
  const n = m.P.length / 2, d = [];
  for (let u = 0; u < n; u++) d.push([(m.P[2 * u] - p[0]) ** 2 + (m.P[2 * u + 1] - p[1]) ** 2, u]);
  return d.sort((a, b) => a[0] - b[0]).slice(0, k).map(x => x[1]);
}
