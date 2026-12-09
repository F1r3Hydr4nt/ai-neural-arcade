// One-neuron Pong: court physics, the perfect player, and the recorded dataset.
import { rng } from '../../assets/js/nn.js';

export const W = 480, H = 300;          // logical court size
export const PX = 456, PH = 64, PW = 10; // paddle x (left edge), height, width
export const R = 7;                      // ball radius
export const PSPEED = 330;               // paddle top speed, px/s
export const VY_MAX = 260;               // used to scale the vy input

export function newBall(r = Math.random) {
  const vx = 230 + r() * 70;
  const vy = (r() < 0.5 ? -1 : 1) * (70 + r() * 170);
  return { x: 60 + r() * 60, y: 40 + r() * (H - 80), vx, vy };
}

// The perfect player aims where the ball will be a moment from now (it leads the ball by LEAD seconds).
export const LEAD = 0.4;
export function expertTarget(b) { return b.y + b.vy * LEAD; }

// Where the ball's centre will cross the paddle face, following its bounces off the top and bottom walls.
export function intercept(b) {
  if (b.vx <= 0) return H / 2;
  const t = (PX - R - b.x) / b.vx, lo = R, span = H - 2 * R;
  let m = (b.y + b.vy * t - lo) % (2 * span); if (m < 0) m += 2 * span;
  return lo + (m <= span ? m : 2 * span - m);
}
// The pro on screen: it follows the simple lead rule, and in the last half-second it locks on to the exact
// meeting point, so it never misses. The recorded moves the neuron learns from use the simple lead rule.
export const LOCK = 0.5;
export function proTarget(b) { const tt = b.vx > 0 ? (PX - R - b.x) / b.vx : Infinity; return tt < LOCK ? intercept(b) : expertTarget(b); }

// Neuron inputs, scaled to roughly -1..1: how far the ball is below the paddle centre, and how fast it moves down.
export function features(b, paddleY) { return [(b.y - paddleY) / (H / 2), b.vy / VY_MAX]; }

// Advance the ball by dt. Returns 'hit', 'miss' or null when it reaches the paddle face.
export function stepBall(b, dt, paddleY) {
  b.x += b.vx * dt; b.y += b.vy * dt;
  if (b.y < R) { b.y = R; b.vy = Math.abs(b.vy); }
  if (b.y > H - R) { b.y = H - R; b.vy = -Math.abs(b.vy); }
  if (b.x < R) { b.x = R; b.vx = Math.abs(b.vx); }
  if (b.vx > 0 && b.x >= PX - R) {
    const off = (b.y - paddleY) / (PH / 2);
    if (Math.abs(off) <= 1 + R / (PH / 2)) {
      b.x = PX - R; b.vx = -Math.min(380, Math.abs(b.vx) * 1.03);
      b.vy = Math.max(-VY_MAX, Math.min(VY_MAX, b.vy * 0.5 + off * 200));
      if (Math.abs(b.vy) < 40) b.vy = (b.vy < 0 ? -1 : 1) * 40;
      return 'hit';
    }
    return 'miss';
  }
  return null;
}

export function movePaddle(y, dir, dt) { return Math.max(PH / 2, Math.min(H - PH / 2, y + dir * PSPEED * dt)); }

// Record the perfect player: snapshots from its games (ball, ball speed, paddle) and the move it chose.
// Returns [{x:[dy, vy], y: 1 (moved down) | 0 (moved up)}]
export function record(n = 300, seed = 42) {
  const r = rng(seed); const out = [];
  while (out.length < n) {
    const b = { x: 0, y: R + r() * (H - 2 * R), vy: (r() < 0.5 ? -1 : 1) * (40 + r() * (VY_MAX - 40)) };
    const py = PH / 2 + r() * (H - PH);
    const d = Math.max(PH / 2, Math.min(H - PH / 2, expertTarget(b))) - py;
    if (Math.abs(d) < 4) continue;
    out.push({ x: features(b, py), y: d > 0 ? 1 : 0 });
  }
  return out;
}

// The single neuron: z = w1*dy + w2*vy + b, p(down) = sigmoid(z)
export const sigmoid = z => 1 / (1 + Math.exp(-z));
export function evaluate(data, w) {
  let loss = 0, wrong = 0; const g = [0, 0, 0];
  for (const s of data) {
    const z = w[0] * s.x[0] + w[1] * s.x[1] + w[2], p = sigmoid(z);
    loss -= s.y ? Math.log(p + 1e-9) : Math.log(1 - p + 1e-9);
    if ((z > 0 ? 1 : 0) !== s.y) wrong++;
    const e = p - s.y; g[0] += e * s.x[0]; g[1] += e * s.x[1]; g[2] += e;
  }
  const n = data.length;
  return { loss: loss / n, wrong, n, grad: g.map(v => v / n) };
}
