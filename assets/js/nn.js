// AI: Neural Arcade — a tiny, dependency-free neural-network library for in-browser training.
// Dense MLPs with backprop, SGD/Adam, plus a seeded RNG. Small and readable on purpose.

/* ---------- Seeded random ---------- */
export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  const r = () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  r.normal = () => { let u = 0, v = 0; while (!u) u = r(); while (!v) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  r.int = n => Math.floor(r() * n);
  r.pick = a => a[Math.floor(r() * a.length)];
  r.shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  return r;
}

/* ---------- Activations ---------- */
export const ACT = {
  linear: { f: x => x, d: (y) => 1 },
  sigmoid: { f: x => 1 / (1 + Math.exp(-x)), d: (y) => y * (1 - y) },
  tanh: { f: x => Math.tanh(x), d: (y) => 1 - y * y },
  relu: { f: x => (x > 0 ? x : 0), d: (y) => (y > 0 ? 1 : 0) },
  leaky: { f: x => (x > 0 ? x : 0.01 * x), d: (y) => (y > 0 ? 1 : 0.01) },
  sin: { f: x => Math.sin(x), d: null }, // derivative needs pre-activation; handled specially
};

export function softmax(z) {
  let m = -Infinity; for (const v of z) if (v > m) m = v;
  const e = z.map(v => Math.exp(v - m)); const s = e.reduce((a, b) => a + b, 0);
  return e.map(v => v / s);
}

/* ---------- Dense layer ---------- */
export class Dense {
  constructor(nIn, nOut, act = 'relu', r = rng(7)) {
    this.nIn = nIn; this.nOut = nOut; this.act = act;
    const scale = act === 'relu' || act === 'leaky' ? Math.sqrt(2 / nIn) : Math.sqrt(1 / nIn);
    this.W = new Float32Array(nIn * nOut).map(() => r.normal() * scale); // row-major [out][in]
    this.b = new Float32Array(nOut);
    this.gW = new Float32Array(nIn * nOut); this.gb = new Float32Array(nOut);
    this.mW = new Float32Array(nIn * nOut); this.vW = new Float32Array(nIn * nOut);
    this.mb = new Float32Array(nOut); this.vb = new Float32Array(nOut);
  }
  forward(x) {
    const { nIn, nOut, W, b } = this, f = ACT[this.act].f;
    const z = new Float32Array(nOut), y = new Float32Array(nOut);
    for (let o = 0; o < nOut; o++) { let s = b[o]; const off = o * nIn; for (let i = 0; i < nIn; i++) s += W[off + i] * x[i]; z[o] = s; y[o] = f(s); }
    this.x = x; this.z = z; this.y = y; return y;
  }
  // dy: gradient wrt output (post-activation). Accumulates grads; returns gradient wrt input.
  backward(dy) {
    const { nIn, nOut, W, x, y, z } = this, d = ACT[this.act].d;
    const dx = new Float32Array(nIn);
    for (let o = 0; o < nOut; o++) {
      const dz = dy[o] * (this.act === 'sin' ? Math.cos(z[o]) : d(y[o]));
      this.gb[o] += dz; const off = o * nIn;
      for (let i = 0; i < nIn; i++) { this.gW[off + i] += dz * x[i]; dx[i] += dz * W[off + i]; }
    }
    return dx;
  }
  zeroGrad() { this.gW.fill(0); this.gb.fill(0); }
}

/* ---------- MLP ---------- */
// const net = new MLP([2, 16, 16, 1], { act: 'tanh', out: 'sigmoid', seed: 1 });
export class MLP {
  constructor(sizes, { act = 'relu', out = 'linear', seed = 1 } = {}) {
    const r = rng(seed); this.sizes = sizes; this.t = 0;
    this.layers = sizes.slice(1).map((n, i) => new Dense(sizes[i], n, i === sizes.length - 2 ? out : act, r));
  }
  forward(x) { let h = x; for (const L of this.layers) h = L.forward(h); return h; }
  predict(x) { return this.forward(x); }
  backward(dOut) { let g = dOut; for (let i = this.layers.length - 1; i >= 0; i--) g = this.layers[i].backward(g); return g; }
  zeroGrad() { this.layers.forEach(L => L.zeroGrad()); }
  // opt: {lr, method:'sgd'|'adam', batch (divides grads)}
  step({ lr = 0.01, method = 'adam', batch = 1, b1 = 0.9, b2 = 0.999, eps = 1e-8, clip = 5 } = {}) {
    this.t++;
    const c1 = 1 - Math.pow(b1, this.t), c2 = 1 - Math.pow(b2, this.t);
    for (const L of this.layers) {
      for (const [P, G, M, V] of [[L.W, L.gW, L.mW, L.vW], [L.b, L.gb, L.mb, L.vb]]) {
        for (let i = 0; i < P.length; i++) {
          let g = G[i] / batch; if (g > clip) g = clip; else if (g < -clip) g = -clip;
          if (method === 'sgd') P[i] -= lr * g;
          else { M[i] = b1 * M[i] + (1 - b1) * g; V[i] = b2 * V[i] + (1 - b2) * g * g; P[i] -= lr * (M[i] / c1) / (Math.sqrt(V[i] / c2) + eps); }
        }
      }
    }
    this.zeroGrad();
  }
  // Train one mini-batch. loss: 'mse' | 'bce' (sigmoid outputs) | 'xent' (softmax over linear outputs, y = class index)
  trainBatch(X, Y, { loss = 'mse', lr = 0.01, method = 'adam' } = {}) {
    let total = 0;
    for (let k = 0; k < X.length; k++) {
      const out = this.forward(X[k]); const y = Y[k]; let d;
      if (loss === 'xent') {
        const p = softmax(out); total += -Math.log(Math.max(p[y], 1e-9));
        d = p.map((v, i) => v - (i === y ? 1 : 0));
        // softmax+xent gradient is wrt logits; last layer must be linear
      } else if (loss === 'bce') {
        const yy = typeof y === 'number' ? [y] : y; d = new Float32Array(out.length);
        for (let i = 0; i < out.length; i++) { const o = Math.min(Math.max(out[i], 1e-7), 1 - 1e-7); total += -(yy[i] * Math.log(o) + (1 - yy[i]) * Math.log(1 - o)); d[i] = (o - yy[i]) / (o * (1 - o)); }
      } else {
        const yy = typeof y === 'number' ? [y] : y; d = new Float32Array(out.length);
        for (let i = 0; i < out.length; i++) { const e = out[i] - yy[i]; total += e * e / 2; d[i] = e; }
      }
      this.backward(d);
    }
    this.step({ lr, method, batch: X.length });
    return total / X.length;
  }
  paramCount() { return this.layers.reduce((s, L) => s + L.W.length + L.b.length, 0); }
  getParams() { const out = []; for (const L of this.layers) out.push(...L.W, ...L.b); return Float32Array.from(out); }
  setParams(p) { let k = 0; for (const L of this.layers) { for (let i = 0; i < L.W.length; i++) L.W[i] = p[k++]; for (let i = 0; i < L.b.length; i++) L.b[i] = p[k++]; } }
  clone() { const m = new MLP(this.sizes, { act: this.layers[0].act, out: this.layers.at(-1).act }); m.layers.forEach((L, i) => { L.act = this.layers[i].act; }); m.setParams(this.getParams()); return m; }
  toJSON() { return { sizes: this.sizes, acts: this.layers.map(L => L.act), params: Array.from(this.getParams()) }; }
  static fromJSON(j) { const m = new MLP(j.sizes); m.layers.forEach((L, i) => { L.act = j.acts[i]; }); m.setParams(j.params); return m; }
}

export const argmax = a => { let bi = 0; for (let i = 1; i < a.length; i++) if (a[i] > a[bi]) bi = i; return bi; };
