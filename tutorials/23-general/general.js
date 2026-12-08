// Level 23 helpers (pure, no DOM): turning a photo into the doodle network's input, wiring the Pong neuron
// into Snake, and the models × tasks grid with scores and rough human levels.
import * as P from '../01-pong/pong.js';
import * as S from '../08-snake-rl/snake.js';

/* ---------- 1a. Photos into a doodle network ---------- */
// rgba: pixel bytes of a square image of side n. Returns a 28×28 "ink" picture in 0..1, the only kind of
// input the doodle network knows. mode 'light': bright = ink. mode 'edges': strong outlines = ink.
export function photoToInk(rgba, n, mode = 'edges') {
  const M = 56, lum = new Float32Array(M * M), cnt = new Float32Array(M * M);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = (y * n + x) * 4, j = Math.min(M - 1, (y * M / n) | 0) * M + Math.min(M - 1, (x * M / n) | 0);
    lum[j] += (0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]) / 255; cnt[j]++;
  }
  for (let j = 0; j < lum.length; j++) lum[j] /= cnt[j] || 1;
  let big = new Float32Array(M * M);
  if (mode === 'light') big = lum;
  else for (let y = 1; y < M - 1; y++) for (let x = 1; x < M - 1; x++) {
    const a = k => lum[k];
    const i = y * M + x;
    const gx = a(i - M + 1) + 2 * a(i + 1) + a(i + M + 1) - a(i - M - 1) - 2 * a(i - 1) - a(i + M - 1);
    const gy = a(i + M - 1) + 2 * a(i + M) + a(i + M + 1) - a(i - M - 1) - 2 * a(i - M) - a(i - M + 1);
    big[i] = Math.hypot(gx, gy);
  }
  // 56 → 28 (max for outlines so thin lines survive, mean for brightness), then stretch to 0..1.
  const out = new Float32Array(784);
  for (let y = 0; y < 28; y++) for (let x = 0; x < 28; x++) {
    const p = 2 * y * M + 2 * x, v = [big[p], big[p + 1], big[p + M], big[p + M + 1]];
    out[y * 28 + x] = mode === 'light' ? (v[0] + v[1] + v[2] + v[3]) / 4 : Math.max(...v);
  }
  const sorted = Float32Array.from(out).sort();
  const lo = mode === 'light' ? sorted[Math.floor(784 * 0.02)] : sorted[Math.floor(784 * 0.5)];
  const hi = sorted[Math.floor(784 * 0.98)];
  for (let p = 0; p < 784; p++) out[p] = Math.max(0, Math.min(1, (out[p] - lo) / Math.max(1e-6, hi - lo)));
  return out;
}

/* ---------- 1b. The Pong neuron plays Snake ---------- */
// Wiring: the snake's head is the paddle, the food is the ball. Ball offset = how far the food is below
// the head; ball speed = 0 (food never moves). The neuron's only answer is "down" (z > 0) or "up".
export function pongWantsDown(w, g) {
  const h = g.snakes[0].body[0], f = g.food || h;
  const dy = (f.y - h.y) / (g.n / 2);
  return w[0] * dy + w[1] * 0 + w[2] > 0;
}
// One move of Snake driven by the Pong neuron. A snake can't reverse, so "go back" means "keep going".
export function pongSnakeStep(w, g) {
  const s = g.snakes[0], want = pongWantsDown(w, g) ? 2 : 0;       // DIRS: 0 up, 2 down
  const a = want === s.dir || (s.dir + 2) % 4 === want ? 1 : (want - s.dir + 4) % 4 === 3 ? 0 : 2;  // left turn = dir − 1
  const res = S.step(g, [a])[0]; s.hunger = 0;
  return res;
}
export function pongSnakeGame(w, seed, cap = 300) {
  const g = S.makeGame(1, seed); let moves = 0, res = null;
  while (!S.over(g) && moves < cap) { res = pongSnakeStep(w, g); if (!res.died) moves++; }
  return { food: g.snakes[0].score, moves, why: res?.why || '' };
}
export function trainedPong() {
  const data = P.record(300, 42); let w = [-2, 0, 1];
  for (let k = 0; k < 200; k++) { const e = P.evaluate(data, w); w = w.map((v, j) => v - 2 * e.grad[j]); }
  return w;
}

/* ---------- 2 + 3. The grid: models × tasks ---------- */
// Each task has a score where higher is better, and a rough human level (our estimate, not a measurement,
// except where noted on the page).
export const TASKS = [
  { id: 'pong', icon: '🏓', name: 'Pong', unit: '% of balls returned', max: 100, human: 40 },
  { id: 'snake', icon: '🐍', name: 'Snake', unit: 'food a game', max: 40, human: 25 },
  { id: 'doodle', icon: '✏️', name: 'Name doodles', unit: '% right', max: 100, human: 90 },
  { id: 'speech', icon: '🎙️', name: 'Hear words', unit: '% right', max: 100, human: 97 },
  { id: 'case', icon: '🔍', name: 'Whodunnit', unit: '% solved', max: 100, human: 100 },
  { id: 'add', icon: '🧮', name: 'Add 6 digits', unit: '% right', max: 100, human: 95 },
  { id: 'sense', icon: '💡', name: 'Common sense', unit: '% of quiz', max: 100, human: 100 },
  { id: 'land', icon: '🚀', name: 'Land a rocket', unit: '% landed', max: 100, human: 60 },
];
// Rows: earlier models, the tasks they can attempt at all, and their score there (from earlier levels).
// why: what goes wrong on any other task.
export const MODELS = [
  { n: 1, icon: '🏓', name: 'Pong neuron', short: 'Pong', can: { pong: 45 }, why: 'It reads two numbers about a ball and says up or down. Nothing else fits.' },
  { n: 4, icon: '✏️', name: 'Doodle network', short: 'Doodles', can: { doodle: 76 }, why: 'It only takes a 14×14 picture and must answer one of six words.' },
  { n: 8, icon: '🐍', name: 'Snake learner', short: 'Snake RL', can: { snake: 20 }, why: 'Its habit table has a row for each Snake situation and no others.' },
  { n: 9, icon: '🔍', name: 'Rule engine', short: 'Rules', can: { case: 100 }, why: 'Its rules mention pets, places and sausages. Other tasks have none.' },
  { n: 11, icon: '🌳', name: 'Snake planner', short: 'Planner', can: { snake: 37 }, why: 'It imagines Snake moves. It has no model of any other world.' },
  { n: 12, icon: '🖍️', name: 'Drawn clues', short: 'Clues', can: { doodle: 76, case: 100 }, why: 'Two systems glued together: doodle reader plus rule engine.' },
  { n: 13, icon: '💬', name: 'Story writer', short: 'Stories', can: { sense: 38 }, why: 'It reads and writes letters. It has no digits, can’t see a board, can’t hear.' },
  { n: 14, icon: '🧮', name: 'Adder', short: 'Adder', can: { add: 100 }, why: 'Its alphabet is the digits, + and =. Words are not in it.' },
  { n: 17, icon: '🎙️', name: 'Word hearer', short: 'Hearer', can: { speech: 87 }, why: 'It only takes a 1-second sound picture.' },
  { n: 18, icon: '🗣️', name: 'Say it, see it', short: 'Say+see', can: { speech: 65, doodle: 65 }, why: 'It maps sounds and drawings to one map, and nothing else.' },
  { n: 20, icon: '🚀', name: 'Lander', short: 'Lander', can: { land: 80 }, why: 'Four numbers in (position, speed), two engine settings out.' },
];
export const YOU = { icon: '🧑', name: 'You', why: 'You can try every task here, though not best at each.' };

// "Glue" several models together: for each task, the best score of any member (a switchboard, not one mind).
export function glued(models) {
  const can = {};
  for (const m of models) for (const [t, v] of Object.entries(m.can)) can[t] = Math.max(can[t] ?? -1, v);
  return can;
}
export const atHuman = (t, v) => v != null && v >= t.human;
