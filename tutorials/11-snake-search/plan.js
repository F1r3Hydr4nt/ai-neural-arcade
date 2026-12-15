// Level 11 helpers: a lookahead planner for Level 8's Snake world.
// Pure functions (no DOM). The planner tries every sequence of moves up to `depth` moves ahead
// (turn left / straight / turn right each time), scores where each one ends up, and takes the
// first move of the best sequence. Nothing is learned: it only imagines.
import { DIRS, hungerLimit } from '../08-snake-rl/snake.js';

export const V_DIE = -1000, V_FOOD = 100;
const turn = (d, a) => (d + a + 3) % 4;
const ORDER = [1, 0, 2];

// Search tree from the current position of snake i.
// Returns { best, value, nodes, tree } where tree = { x, y, kids: [{ a, x, y, kind, value, kids }] } (crash cells may be off the board).
// kind: 'crash' (this move dies), 'food' (this move eats), 'safe'. Leaf values: crash = V_DIE + steps survived,
// food = V_FOOD − step it was eaten at, otherwise −(distance to food). A node's value is its best child's.
export function plan(g, i = 0, depth = 3, { keepTree = true } = {}) {
  const n = g.n, s = g.snakes[i], L = s.body.length, food = g.food;
  const fc = food ? food.x + food.y * n : -1;
  // freeAt[c] = the move number from which cell c is free again (0 = free now). The tail is free for move 1.
  // Eating delays every cell by one move, so a cell blocks move t when freeAt[c] + grown > t.
  const freeAt = new Int16Array(n * n);
  s.body.forEach((p, k) => { freeAt[p.x + p.y * n] = L - k; });
  for (const o of g.snakes) if (o !== s && o.alive) for (const p of o.body) freeAt[p.x + p.y * n] = 9999;  // rivals: walls
  const hungerLeft = hungerLimit(s) - s.hunger;
  let nodes = 0;
  const dist = c => (fc < 0 ? 0 : Math.abs((c % n) - food.x) + Math.abs(((c / n) | 0) - food.y));

  // At `cell` heading `dir` after t moves; grown = 1 once the food is eaten on this path; ateV = its score.
  function go(cell, dir, t, grown, ateV) {
    const kids = keepTree ? [] : null;
    let best = -Infinity, bestA = 1;
    for (const a of ORDER) {                 // straight first, so ties keep going straight
      nodes++;
      const d = turn(dir, a), [dx, dy] = DIRS[d];
      const x = (cell % n) + dx, y = ((cell / n) | 0) + dy, c = x + y * n, t1 = t + 1;
      let v, kind, sub = [];
      if (x < 0 || y < 0 || x >= n || y >= n || freeAt[c] + grown > t1 || (!grown && t1 > hungerLeft)) {
        v = V_DIE + t1; kind = 'crash';
      } else {
        const eats = !grown && c === fc, g1 = grown || +eats, v1 = eats ? V_FOOD - t1 : ateV;
        kind = eats ? 'food' : 'safe';
        if (t1 >= depth) v = g1 ? v1 : -dist(c);
        else {
          const keep = freeAt[c];
          freeAt[c] = t1 + L;                // our body covers this cell until the tail passes
          const r = go(c, d, t1, g1, v1);
          freeAt[c] = keep;
          v = r.value; if (keepTree) sub = r.kids;
        }
      }
      if (keepTree) kids.push({ a, x, y, kind, value: v, kids: sub });
      if (v > best) { best = v; bestA = a; }
    }
    return { value: best, a: bestA, kids };
  }
  const h = s.body[0], hc = h.x + h.y * n;
  const r = go(hc, s.dir, 0, 0, 0);
  return { best: r.a, value: r.value, nodes, tree: keepTree ? { x: h.x, y: h.y, kids: r.kids } : null };
}

// Plain-words reading of a value: { kind: 'crash'|'food'|'safe', k } (crash in k moves, food in k moves, k cells from food).
export function outcome(v) {
  if (v <= V_DIE / 2) return { kind: 'crash', k: v - V_DIE };
  if (v > 0) return { kind: 'food', k: V_FOOD - v };
  return { kind: 'safe', k: -v };
}

// The learned snake from Level 8: Q-learning on the 10-fact situation key. One table lookup per move.
export { makeAgent, bestAction, stateKey, playGame } from '../08-snake-rl/snake.js';
