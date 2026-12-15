// Level 13: a tiny character-level transformer (GPT-style), inference only, in plain JS.
// Weights were trained offline (see NOTES.md) and are stored as int8 rows + scales in model.json.
// The model reads lower-case letters; '\n' marks the end of a story.
// Usable from node too: loadModel(jsonObject) takes the parsed file.

export async function fetchModel(href) { const r = await fetch(href); return loadModel(await r.json()); }

function b64ToInt8(s) {
  const bin = typeof atob === 'function' ? atob(s) : Buffer.from(s, 'base64').toString('binary');
  const out = new Int8Array(bin.length);
  for (let i = 0; i < bin.length; i++) { const c = bin.charCodeAt(i); out[i] = c > 127 ? c - 256 : c; }
  return out;
}
function tensor(t) {
  if (t.f) return Float32Array.from(t.f);
  const q = b64ToInt8(t.q), cols = t.shape[1], out = new Float32Array(q.length);
  for (let r = 0; r < t.shape[0]; r++) { const s = t.s[r]; for (let c = 0; c < cols; c++) out[r * cols + c] = q[r * cols + c] * s; }
  return out;
}

export function loadModel(j) {
  const { d, h, L, V, ctx } = j.cfg, P = {};
  for (const [k, v] of Object.entries(j.t)) P[k] = tensor(v);
  const vocab = j.vocab, index = new Map([...vocab].map((c, i) => [c, i]));
  const layers = Array.from({ length: L }, (_, l) => {
    const g = n => P[`blocks.${l}.${n}`];
    return { ln1w: g('ln1.weight'), ln1b: g('ln1.bias'), qkvW: g('qkv.weight'), qkvB: g('qkv.bias'), projW: g('proj.weight'), projB: g('proj.bias'),
      ln2w: g('ln2.weight'), ln2b: g('ln2.bias'), fcW: g('fc.weight'), fcB: g('fc.bias'), outW: g('out.weight'), outB: g('out.bias') };
  });
  return { d, h, L, V, ctx, vocab, index, tok: P['tok.weight'], pos: P['pos.weight'], layers, lnfw: P['lnf.weight'], lnfb: P['lnf.bias'], headW: P['head.weight'], headB: P['head.bias'] };
}

// Text -> token ids (unknown characters are dropped; runs of spaces collapse).
export function encode(m, text) {
  const s = text.toLowerCase().replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[–—]/g, '-').replace(/[:;]/g, ',').replace(/\s+/g, ' ');
  const ids = []; for (const c of s) { const i = m.index.get(c); if (i != null && i !== 0) ids.push(i); }
  return ids;
}
export const decode = (m, ids) => ids.map(i => m.vocab[i]).join('');

function layerNorm(x, w, b, out) {
  const n = x.length; let mu = 0; for (let i = 0; i < n; i++) mu += x[i]; mu /= n;
  let v = 0; for (let i = 0; i < n; i++) { const e = x[i] - mu; v += e * e; } v /= n;
  const r = 1 / Math.sqrt(v + 1e-5); for (let i = 0; i < n; i++) out[i] = (x[i] - mu) * r * w[i] + b[i];
  return out;
}
function matvec(W, b, x, nOut, nIn, out) {
  for (let o = 0; o < nOut; o++) { let s = b[o]; const off = o * nIn; for (let i = 0; i < nIn; i++) s += W[off + i] * x[i]; out[o] = s; }
  return out;
}
const gelu = x => 0.5 * x * (1 + Math.tanh(0.7978845608 * (x + 0.044715 * x * x * x)));

// A running session: feed one token at a time; keys/values are cached so each step is cheap.
// step(id) returns next-token logits and records attention (per layer, per head) for that position.
export function session(m) {
  const { d, h, L, V, ctx } = m, dh = d / h;
  const K = Array.from({ length: L }, () => new Float32Array(ctx * d)), Vc = Array.from({ length: L }, () => new Float32Array(ctx * d));
  const x = new Float32Array(d), hbuf = new Float32Array(d), qkv = new Float32Array(3 * d), y = new Float32Array(d), tmp = new Float32Array(d), ff = new Float32Array(4 * d), logits = new Float32Array(V);
  const S = { t: 0, ids: [], att: [] }; // att[t][l][head] = Float32Array(t+1)
  S.step = id => {
    if (S.t >= ctx) throw new Error('context full');
    const t = S.t, attT = [];
    for (let i = 0; i < d; i++) x[i] = m.tok[id * d + i] + m.pos[t * d + i];
    for (let l = 0; l < L; l++) {
      const Ly = m.layers[l];
      layerNorm(x, Ly.ln1w, Ly.ln1b, hbuf); matvec(Ly.qkvW, Ly.qkvB, hbuf, 3 * d, d, qkv);
      K[l].set(qkv.subarray(d, 2 * d), t * d); Vc[l].set(qkv.subarray(2 * d, 3 * d), t * d);
      const heads = [];
      for (let hd = 0; hd < h; hd++) {
        const a = new Float32Array(t + 1), off = hd * dh; let mx = -Infinity;
        for (let j = 0; j <= t; j++) { let s = 0; for (let i = 0; i < dh; i++) s += qkv[off + i] * K[l][j * d + off + i]; s /= Math.sqrt(dh); a[j] = s; if (s > mx) mx = s; }
        let z = 0; for (let j = 0; j <= t; j++) { a[j] = Math.exp(a[j] - mx); z += a[j]; }
        for (let j = 0; j <= t; j++) a[j] /= z;
        for (let i = 0; i < dh; i++) { let s = 0; for (let j = 0; j <= t; j++) s += a[j] * Vc[l][j * d + off + i]; y[off + i] = s; }
        heads.push(a);
      }
      attT.push(heads);
      matvec(Ly.projW, Ly.projB, y, d, d, tmp); for (let i = 0; i < d; i++) x[i] += tmp[i];
      layerNorm(x, Ly.ln2w, Ly.ln2b, hbuf); matvec(Ly.fcW, Ly.fcB, hbuf, 4 * d, d, ff);
      for (let i = 0; i < 4 * d; i++) ff[i] = gelu(ff[i]);
      matvec(Ly.outW, Ly.outB, ff, d, 4 * d, tmp); for (let i = 0; i < d; i++) x[i] += tmp[i];
    }
    layerNorm(x, m.lnfw, m.lnfb, hbuf); matvec(m.headW, m.headB, hbuf, V, d, logits);
    S.ids.push(id); S.att.push(attT); S.t++;
    return logits.slice();
  };
  return S;
}

export function probs(logits, temp = 1) {
  let mx = -Infinity; for (const v of logits) if (v > mx) mx = v;
  const p = new Float32Array(logits.length); let z = 0;
  for (let i = 0; i < p.length; i++) { p[i] = Math.exp((logits[i] - mx) / temp); z += p[i]; }
  for (let i = 0; i < p.length; i++) p[i] /= z;
  return p;
}
export function sampleFrom(p, r = Math.random) { let u = r(), i = 0; for (; i < p.length - 1; i++) { u -= p[i]; if (u <= 0) break; } return i; }

// Feed a whole text (after a story-start mark); returns {sess, logits} ready to continue.
// Keeps the last (ctx - room) tokens; sess.offset = how many leading tokens of [start, ...ids] were dropped.
export function prime(m, ids, room = 32) {
  const all = [0, ...ids], keep = all.slice(-(m.ctx - room)); const s = session(m); let lg = null;
  s.offset = all.length - keep.length; for (const id of keep) lg = s.step(id);
  return { sess: s, logits: lg };
}

// Log-probability (natural log) of `cont` following `prompt`.
export function scoreContinuation(m, prompt, cont) {
  const p = encode(m, prompt), c = encode(m, cont);
  let { sess, logits } = prime(m, p, c.length + 1), lp = 0;
  for (const id of c) { const pr = probs(logits); lp += Math.log(Math.max(pr[id], 1e-12)); logits = sess.step(id); }
  return lp;
}
