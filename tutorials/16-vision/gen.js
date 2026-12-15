// Level 16: the doodle generator's decoder (a conditional VAE trained offline), forward pass only.
// code z (8 numbers) + category (6, one-hot or blended) → 7×7×32 → 14×14×32 → 28×28 ink.
function b64ToInt8(s) {
  const bin = typeof atob === 'function' ? atob(s) : Buffer.from(s, 'base64').toString('binary');
  const out = new Int8Array(bin.length); for (let i = 0; i < bin.length; i++) { const c = bin.charCodeAt(i); out[i] = c > 127 ? c - 256 : c; }
  return out;
}
// {shape, q (int8 base64, one scale per first-axis row), s} or {shape, f}
function tensor(t) {
  if (t.f) return Float32Array.from(t.f);
  const q = b64ToInt8(t.q), cols = q.length / t.shape[0], out = new Float32Array(q.length);
  for (let r = 0; r < t.shape[0]; r++) for (let c = 0; c < cols; c++) out[r * cols + c] = q[r * cols + c] * t.s[r];
  return out;
}
export function loadDecoder(j) { const P = {}; for (const [k, v] of Object.entries(j.t)) P[k] = tensor(v); return { Z: j.Z, P }; }

// Transposed convolution, kernel 4, stride 2, padding 1 (doubles the size), PyTorch weight layout [in][out][4][4].
function convT(x, Cin, H, W, b, Cout) {
  const O = 2 * H, y = new Float32Array(Cout * O * O);
  for (let o = 0; o < Cout; o++) y.fill(b[o], o * O * O, (o + 1) * O * O);
  for (let i = 0; i < Cin; i++) for (let iy = 0; iy < H; iy++) for (let ix = 0; ix < H; ix++) {
    const v = x[(i * H + iy) * H + ix]; if (v === 0) continue;
    for (let o = 0; o < Cout; o++) {
      const wo = (i * Cout + o) * 16, yo = o * O * O;
      for (let ky = 0; ky < 4; ky++) { const oy = 2 * iy - 1 + ky; if (oy < 0 || oy >= O) continue;
        for (let kx = 0; kx < 4; kx++) { const ox = 2 * ix - 1 + kx; if (ox < 0 || ox >= O) continue; y[yo + oy * O + ox] += v * W[wo + ky * 4 + kx]; } }
    }
  }
  return y;
}
const relu = a => { for (let i = 0; i < a.length; i++) if (a[i] < 0) a[i] = 0; return a; };

// z: code (length Z), cls: 6 weights (one-hot, or a blend for morphing). Returns 784 ink values in 0..1.
export function decode(dec, z, cls) {
  const { P, Z } = dec, inp = [...z, ...cls], n = 32 * 49, h = new Float32Array(n);
  for (let o = 0; o < n; o++) { let s = P['fc.bias'][o]; const off = o * (Z + 6); for (let i = 0; i < Z + 6; i++) s += P['fc.weight'][off + i] * inp[i]; h[o] = s; }
  relu(h);
  const h2 = relu(convT(h, 32, 7, P['t1.weight'], P['t1.bias'], 32));
  const y = convT(h2, 32, 14, P['t2.weight'], P['t2.bias'], 1);
  for (let i = 0; i < 784; i++) y[i] = 1 / (1 + Math.exp(-y[i]));
  return y;
}
