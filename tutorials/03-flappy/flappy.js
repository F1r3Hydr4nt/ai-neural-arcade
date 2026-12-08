// Level 3 helpers: the Flappy world, the bird brains and the two optimisers (evolution and swarm).
// Pure functions (no DOM), so they can be imported in node for calibration.
import { rng } from '../../assets/js/nn.js';
import { makeNet } from '../02-paint/paint.js'; // the very same network as Level 2: 2 inputs, tanh hidden layer, sigmoid output

export const W = 360, H = 440, GROUND = 408, BIRD_X = 90, R = 11;
export const GRAV = 1500, FLAP_V = -430, MAX_FALL = 620, DT = 1 / 60;
export const PIPE_W = 56, SPACING = 180, SPEED = 165, FIRST_PIPE = 320;
// The course gets harder as you go: gaps shrink and jump further apart.
export const gapSize = k => Math.max(86, 150 - 2.2 * k);
export const gapJump = k => Math.min(300, 140 + 6 * k);
export const HIDDEN = 6, POP = 50, MAX_PIPES = 100;

/* ---------- Brains ---------- */
// A genome is the network's flattened weights (MLP.getParams layout). No gradients anywhere.
export const newGenome = seed => Float64Array.from(makeNet(HIDDEN, seed).getParams());
export function brainNet(g) { const net = makeNet(HIDDEN, 1); net.setParams(g); return net; }
// Inputs: how far the gap's centre is above/below the bird, and how fast the bird is moving.
export const senses = (b, gapY) => [(gapY - b.y) / 100, b.vy / 400];
// Fast forward pass with the same layout as MLP: W0[h][2], b0[h], W1[h], b1.
export function think(p, a, c, hid) {
  const h = HIDDEN; let o = p[4 * h];
  for (let j = 0; j < h; j++) { const z = Math.tanh(p[2 * j] * a + p[2 * j + 1] * c + p[2 * h + j]); if (hid) hid[j] = z; o += p[3 * h + j] * z; }
  return 1 / (1 + Math.exp(-o));
}

/* ---------- The world ---------- */
// Every bird of a generation flies the same course, so scores are fair.
export class Game {
  constructor(genomes, seed) {
    this.r = rng(seed); this.t = 0; this.score = 0; this.pipes = []; this.lastGap = (GROUND) / 2;
    this.birds = genomes.map((g, i) => ({ g, i, y: GROUND / 2 - 30, vy: 0, alive: true, pipes: 0, fit: 0, out: 0, flap: 0 }));
    this.alive = this.birds.length;
    this.addPipe(FIRST_PIPE);
  }
  addPipe(x) {
    const k = this.made = (this.made || 0) + 1, size = gapSize(k), j = gapJump(k);
    const lo = size / 2 + 34, hi = GROUND - size / 2 - 34;
    let gap = lo + this.r() * (hi - lo);
    gap = Math.max(this.lastGap - j, Math.min(this.lastGap + j, gap));
    this.pipes.push({ x, gap, size, passed: false }); this.lastGap = gap;
  }
  nextPipe() { for (const p of this.pipes) if (p.x + PIPE_W > BIRD_X - R) return p; return this.pipes[this.pipes.length - 1]; }
  get over() { return this.alive === 0 || this.score >= MAX_PIPES; }
  step() {
    this.t += DT;
    for (const p of this.pipes) p.x -= SPEED * DT;
    if (this.pipes[0].x + PIPE_W < -4) this.pipes.shift();
    const last = this.pipes[this.pipes.length - 1]; if (last.x < W - SPACING + 10) this.addPipe(last.x + SPACING);
    for (const p of this.pipes) if (!p.passed && p.x + PIPE_W < BIRD_X - R) { p.passed = true; this.score++; }
    const p = this.nextPipe();
    for (const b of this.birds) {
      if (!b.alive) continue;
      const [a, c] = senses(b, p.gap);
      b.out = think(b.g, a, c);
      if (b.out > 0.5) { b.vy = FLAP_V; b.flap = 0.15; }
      b.flap = Math.max(0, b.flap - DT);
      b.vy = Math.min(MAX_FALL, b.vy + GRAV * DT); b.y += b.vy * DT;
      b.pipes = this.score;
      let dead = b.y - R < 0 || b.y + R > GROUND;
      if (!dead && BIRD_X + R > p.x && BIRD_X - R < p.x + PIPE_W && (b.y - R < p.gap - p.size / 2 || b.y + R > p.gap + p.size / 2)) dead = true;
      // Fitness: distance flown, plus a little credit for dying close to the gap.
      b.fit = this.t * SPEED + (dead ? 60 * (1 - Math.min(1, Math.abs(p.gap - b.y) / GROUND)) : 60);
      if (dead) { b.alive = false; this.alive--; }
    }
  }
}

/* ---------- Optimiser 1: evolution ---------- */
// Keep the best few unchanged; fill the rest with mutated copies of good parents.
export function evolve(birds, r, sigma = 0.4, elite = 4) {
  const ranked = birds.slice().sort((a, b) => b.fit - a.fit);
  const out = ranked.slice(0, elite).map(b => Float64Array.from(b.g));
  const pool = Math.max(elite, Math.round(birds.length * 0.2));
  while (out.length < birds.length) {
    const parent = ranked[Math.floor(r() * r() * pool)].g;
    out.push(parent.map(w => (r() < 0.35 ? w + r.normal() * sigma : w)));
  }
  return { genomes: out, best: ranked[0] };
}

/* ---------- Optimiser 2: particle swarm ---------- */
// Each bird remembers its own best settings; all of them drift toward the best settings any bird has found.
export class Swarm {
  constructor(n, seed) {
    const r = this.r = rng(seed * 7919 + 3);
    this.x = Array.from({ length: n }, (_, i) => newGenome(seed * 1000 + i + 1));
    this.v = this.x.map(g => g.map(() => r.normal() * 0.1));
    this.pb = this.x.map(g => Float64Array.from(g)); this.pf = this.x.map(() => -Infinity);
    this.gb = Float64Array.from(this.x[0]); this.gf = -Infinity;
  }
  update(fits, { inertia = 0.72, pull = 1.5, vmax = 0.6 } = {}) {
    const r = this.r;
    fits.forEach((f, i) => { if (f > this.pf[i]) { this.pf[i] = f; this.pb[i] = Float64Array.from(this.x[i]); } if (f > this.gf) { this.gf = f; this.gb = Float64Array.from(this.x[i]); } });
    // Courses change every round, so old records fade a little and lucky flukes do not rule forever.
    this.pf = this.pf.map(f => f * 0.97); this.gf *= 0.97;
    this.x.forEach((x, i) => {
      const v = this.v[i], pb = this.pb[i];
      for (let k = 0; k < x.length; k++) {
        v[k] = inertia * v[k] + pull * r() * (pb[k] - x[k]) + pull * r() * (this.gb[k] - x[k]);
        v[k] = Math.max(-vmax, Math.min(vmax, v[k])); x[k] += v[k];
      }
    });
  }
}
