// Level 18 helpers (pure, no DOM): two small encoders, one for spoken-word pictures (Level 17) and
// one for doodles (Level 4), that both output a point on the same 2-D map. Trained CLIP-style:
// each batch holds one (spoken word, doodle) pair per category, and every spoken word must find its
// own doodle among the six (and every doodle its own spoken word).
import { MLP, rng } from '../../assets/js/nn.js';

export const AUDIO_IN = 1024, DOODLE_IN = 196, HIDDEN = 32;
export const TAU = 1;          // softness of "which one is closest?"
export const SHRINK = 0.01;    // gentle pull toward the middle so the map stays a sensible size

export function makeModel(seed = 1) {
  return {
    audio: new MLP([AUDIO_IN, HIDDEN, 2], { act: 'relu', out: 'linear', seed: seed * 7 + 1 }),
    doodle: new MLP([DOODLE_IN, HIDDEN, 2], { act: 'relu', out: 'linear', seed: seed * 7 + 2 }),
    steps: 0,
  };
}
export const embedAudio = (m, x) => Array.from(m.audio.forward(x));
export const embedDoodle = (m, x) => Array.from(m.doodle.forward(x));

const softmaxRow = r => { const mx = Math.max(...r), e = r.map(v => Math.exp(v - mx)), s = e.reduce((a, b) => a + b, 0); return e.map(v => v / s); };

// One training step on B pairs (A[i] spoken, D[i] doodle, same word; different words across i).
// Returns the loss (lower = pairs are easier to match up).
export function trainStep(m, A, D, { lr = 0.003 } = {}) {
  const B = A.length;
  const ea = A.map(x => embedAudio(m, x)), ed = D.map(x => embedDoodle(m, x));
  const s = ea.map(a => ed.map(d => -((a[0] - d[0]) ** 2 + (a[1] - d[1]) ** 2) / TAU));
  const pr = s.map(softmaxRow);                                         // spoken → which doodle?
  const pc = ed.map((_, j) => softmaxRow(s.map(r => r[j])));            // doodle → which spoken word?
  let loss = 0;
  const ga = ea.map(() => [0, 0]), gd = ed.map(() => [0, 0]);
  for (let i = 0; i < B; i++) {
    loss -= Math.log(Math.max(pr[i][i], 1e-9)) + Math.log(Math.max(pc[i][i], 1e-9));
    for (let j = 0; j < B; j++) {
      const g = ((pr[i][j] - (i === j)) + (pc[j][i] - (i === j))) / (2 * B);   // dLoss/ds_ij
      for (let k = 0; k < 2; k++) { const diff = ea[i][k] - ed[j][k]; ga[i][k] += g * -2 * diff / TAU; gd[j][k] += g * 2 * diff / TAU; }
    }
  }
  for (let i = 0; i < B; i++) {
    for (let k = 0; k < 2; k++) { ga[i][k] += SHRINK * ea[i][k] / B; gd[i][k] += SHRINK * ed[i][k] / B; }
    m.audio.forward(A[i]); m.audio.backward(Float32Array.from(ga[i]));
    m.doodle.forward(D[i]); m.doodle.backward(Float32Array.from(gd[i]));
  }
  m.audio.step({ lr, batch: 1 }); m.doodle.step({ lr, batch: 1 });
  m.steps++; m.last = { ea, ed };
  return loss / (2 * B);
}

// Centre of each category's points.
export function centres(points, labels, k = 6) {
  const c = Array.from({ length: k }, () => [0, 0, 0]);
  points.forEach((p, i) => { const q = c[labels[i]]; q[0] += p[0]; q[1] += p[1]; q[2]++; });
  return c.map(q => [q[0] / (q[2] || 1), q[1] / (q[2] || 1)]);
}
export const dist2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
export function nearestIdx(p, list) { let bi = 0, bd = Infinity; list.forEach((q, i) => { const d = dist2(p, q); if (d < bd) { bd = d; bi = i; } }); return bi; }
// Soft category weights for a point: closeness to each doodle centre (used to steer the generator).
export function blend(p, cs, sharp = 1) { const s = cs.map(c => -dist2(p, c) * sharp); return softmaxRow(s); }

// Matching score: share of spoken words whose nearest doodle-centre is the right word, and the reverse.
export function matchScore(sp, spY, dp, dpY) {
  const cd = centres(dp, dpY), cs = centres(sp, spY);
  let a = 0, b = 0;
  sp.forEach((p, i) => { if (nearestIdx(p, cd) === spY[i]) a++; });
  dp.forEach((p, i) => { if (nearestIdx(p, cs) === dpY[i]) b++; });
  return { s2d: a / sp.length, d2s: b / dp.length, both: (a / sp.length + b / dp.length) / 2 };
}

// Batch sampler: one random spoken word and one random doodle for each of the 6 words, shuffled.
export function sampler(spByClass, dpByClass, seed = 1) {
  const r = rng(seed);
  return () => { const cls = r.shuffle([0, 1, 2, 3, 4, 5]); return { cls, a: cls.map(c => r.pick(spByClass[c])), d: cls.map(c => r.pick(dpByClass[c])) }; };
}
