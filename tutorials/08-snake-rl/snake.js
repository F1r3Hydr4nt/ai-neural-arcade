// Level 8 helpers: a Snake world for one or two snakes, plus a tabular Q-learning agent.
// Pure functions (no DOM) so Level 11 can import the world and race a learned snake against its planner.
import { rng } from '../../assets/js/nn.js';

export const N = 12;                       // board is N × N cells
export const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // up, right, down, left (clockwise)
export const ACTIONS = ['turn left', 'straight', 'turn right'];
export const R_FOOD = 10, R_DIE = -10, R_HUNGER = 0; // running out of time ends the attempt with no penalty
export const NSTATE = 1 << 10;
const turn = (d, a) => (d + a + 3) % 4;    // a: 0 left, 1 straight, 2 right

/* ---------- World ---------- */
// game = { n, snakes: [{ body: [{x,y}] head first, dir, alive, score, hunger, id }], food: {x,y}, steps, r }
export function makeGame(nSnakes = 1, seed = 1, n = N) {
  const r = rng(seed), g = { n, r, steps: 0, snakes: [], food: null };
  const starts = nSnakes === 1 ? [{ x: n >> 1, y: n >> 1, dir: r.int(4) }]
    : [{ x: 2, y: n - 3, dir: 0 }, { x: n - 3, y: 2, dir: 2 }];
  starts.forEach((s, id) => {
    const [dx, dy] = DIRS[s.dir];
    g.snakes.push({ id, body: [{ x: s.x, y: s.y }, { x: s.x - dx, y: s.y - dy }, { x: s.x - 2 * dx, y: s.y - 2 * dy }], dir: s.dir, alive: true, score: 0, hunger: 0 });
  });
  placeFood(g);
  return g;
}
export function occupied(g, x, y, ignoreTails = true) {
  for (const s of g.snakes) {
    if (!s.alive) continue;
    const L = s.body.length - (ignoreTails ? 1 : 0);   // the tail moves away this step
    for (let i = 0; i < L; i++) if (s.body[i].x === x && s.body[i].y === y) return true;
  }
  return false;
}
const outside = (g, x, y) => x < 0 || y < 0 || x >= g.n || y >= g.n;
export const blocked = (g, x, y) => outside(g, x, y) || occupied(g, x, y);
function placeFood(g) {
  const free = [];
  for (let y = 0; y < g.n; y++) for (let x = 0; x < g.n; x++) if (!occupied(g, x, y, false)) free.push({ x, y });
  g.food = free.length ? g.r.pick(free) : null;
}
export const hungerLimit = s => 60 + 6 * s.body.length;

// What snake i "sees": 10 yes/no facts packed into a number (0..1023).
// bits: danger straight / left / right, heading (2 bits), food ahead / left / right / behind, rival nearer the food.
export function senses(g, i) {
  const s = g.snakes[i], h = s.body[0], d = s.dir, f = g.food || h;
  const look = a => { const [dx, dy] = DIRS[turn(d, a)]; return blocked(g, h.x + dx, h.y + dy) ? 1 : 0; };
  const [fx, fy] = DIRS[d], [lx, ly] = DIRS[turn(d, 0)];
  const vx = f.x - h.x, vy = f.y - h.y, ahead = vx * fx + vy * fy, left = vx * lx + vy * ly;
  let rival = 0;
  for (const o of g.snakes) if (o !== s && o.alive) {
    const od = Math.abs(o.body[0].x - f.x) + Math.abs(o.body[0].y - f.y), md = Math.abs(vx) + Math.abs(vy);
    if (od < md) rival = 1;
  }
  return { danger: [look(1), look(0), look(2)], food: [ahead > 0, left > 0, left < 0, ahead < 0].map(Number), heading: d, rival };
}
export function stateKey(g, i) {
  const v = senses(g, i);
  return v.danger[0] | v.danger[1] << 1 | v.danger[2] << 2 | v.heading << 3 | v.food[0] << 5 | v.food[1] << 6 | v.food[2] << 7 | v.food[3] << 8 | v.rival << 9;
}

// Move every living snake one cell. acts[i] in {0,1,2}. Returns per-snake { reward, ate, died, why }.
export function step(g, acts) {
  g.steps++;
  const out = g.snakes.map(() => ({ reward: 0, ate: false, died: false, why: '' }));
  const live = g.snakes.filter(s => s.alive);
  const next = live.map(s => { s.dir = turn(s.dir, acts[s.id] ?? 1); const [dx, dy] = DIRS[s.dir]; return { x: s.body[0].x + dx, y: s.body[0].y + dy }; });
  const eats = next.map(p => g.food && p.x === g.food.x && p.y === g.food.y);
  // Decide deaths against the board before anyone moves (tails that are not growing move away).
  const dies = live.map((s, k) => {
    const p = next[k];
    if (outside(g, p.x, p.y)) return 'wall';
    for (const o of g.snakes) {
      if (!o.alive) continue;
      const growing = eats[live.indexOf(o)];
      const L = o.body.length - (growing ? 0 : 1);
      for (let i = 0; i < L; i++) if (o.body[i].x === p.x && o.body[i].y === p.y) return o === s ? 'itself' : 'rival';
    }
    for (let j = 0; j < live.length; j++) if (j !== k && next[j].x === p.x && next[j].y === p.y) return 'head-on';
    if (s.hunger + 1 > hungerLimit(s)) return 'hunger';
    return '';
  });
  // Two heads reaching the food together: nobody eats it.
  const eaters = live.filter((s, k) => eats[k] && !dies[k]);
  live.forEach((s, k) => {
    const o = out[s.id];
    if (dies[k]) { s.alive = false; o.died = true; o.why = dies[k]; o.reward = dies[k] === 'hunger' ? R_HUNGER : R_DIE; return; }
    s.body.unshift(next[k]);
    if (eats[k] && eaters.length === 1) { s.score++; s.hunger = 0; o.ate = true; o.reward = R_FOOD; }
    else { s.body.pop(); s.hunger++; }
  });
  if (out.some(o => o.ate)) placeFood(g);
  return out;
}
export const over = g => g.snakes.every(s => !s.alive) || !g.food;

/* ---------- Agent: a table of habits (Q-learning) ---------- */
// Q[state*3 + action] = how good that move has turned out in that situation, counting future food.
export function makeAgent() { return { Q: new Float32Array(NSTATE * 3), seen: new Uint8Array(NSTATE), games: 0 }; }
export function bestAction(ag, s) {
  const q = ag.Q, o = s * 3; let b = 1;               // ties go to "straight"
  if (q[o] > q[o + b]) b = 0;
  if (q[o + 2] > q[o + b]) b = 2;
  return b;
}
// Pick a move: usually the best-known one, sometimes (eps) a random one. Returns { a, explored }.
export function choose(ag, s, eps, r) {
  ag.seen[s] = 1;
  if (r() < eps) return { a: r.int(3), explored: true };
  return { a: bestAction(ag, s), explored: false };
}
// One Q-learning update: nudge Q(s,a) toward reward + gamma × best future value.
export function learn(ag, s, a, reward, s2, done, { alpha = 0.2, gamma = 0.9 } = {}) {
  const q = ag.Q, o2 = s2 * 3;
  const future = done ? 0 : Math.max(q[o2], q[o2 + 1], q[o2 + 2]);
  q[s * 3 + a] += alpha * (reward + gamma * future - q[s * 3 + a]);
}
export const discovered = ag => ag.seen.reduce((a, b) => a + b, 0);
// Snapshot of habits (best move per situation) to measure how many change.
export const habits = ag => { const h = new Int8Array(NSTATE).fill(-1); for (let s = 0; s < NSTATE; s++) if (ag.seen[s]) h[s] = bestAction(ag, s); return h; };
export function habitChange(prev, ag) {
  let n = 0, c = 0;
  for (let s = 0; s < NSTATE; s++) if (prev[s] >= 0 && ag.seen[s]) { n++; if (bestAction(ag, s) !== prev[s]) c++; }
  return n ? c / n : 0;
}

/* ---------- Headless trainer (used by calibration, Level 11 and the page's fast mode) ---------- */
// Plays one whole game with learning on. agents[i] drives snake i. Returns scores.
export function playGame(agents, seed, { eps = 0.05, alpha = 0.2, gamma = 0.9, learnOn = true, record = null } = {}) {
  const g = makeGame(agents.length, seed), r = g.r;
  while (!over(g) && g.steps < 5000) {
    const ks = g.snakes.map((s, i) => (s.alive ? stateKey(g, i) : -1));
    const ch = g.snakes.map((s, i) => (!s.alive ? null : learnOn ? choose(agents[i], ks[i], eps, r)
      : r() < eps ? { a: r.int(3), explored: true } : { a: bestAction(agents[i], ks[i]), explored: false }));
    if (record) record(g, ch);
    const res = step(g, ch.map(c => (c ? c.a : 1)));
    if (learnOn) g.snakes.forEach((s, i) => { if (ch[i]) learn(agents[i], ks[i], ch[i].a, res[i].reward, res[i].died ? 0 : stateKey(g, i), res[i].died, { alpha, gamma }); });
  }
  if (learnOn) agents.forEach(a => a.games++);
  return g.snakes.map(s => s.score);
}
