// Level 17 helpers (pure, no DOM): sound → spectrogram pictures. Importable from node.
// Everything works on 16 kHz mono samples (Float32 in -1..1). The same code makes the training
// pictures (offline, from the Speech Commands clips) and the pictures of the built-in word clips the learner plays.
export const SR = 16000;
export const NFFT = 512;          // 32 ms window
export const NMEL = 32;           // pitch rows in a word picture
export const NFR = 32;            // time columns in a word picture (1 second)
export const HOP = SR / NFR;      // 500 samples = 31 ms
export const RANGE = 10;          // loudness range kept (natural-log units ≈ 43 dB)
export const FMIN = 60, FMAX = 7000;

/* ---------- FFT (radix-2, in place) ---------- */
const HANN = Float32Array.from({ length: NFFT }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / NFFT));
const COS = new Float32Array(NFFT / 2), SIN = new Float32Array(NFFT / 2);
for (let i = 0; i < NFFT / 2; i++) { COS[i] = Math.cos(-2 * Math.PI * i / NFFT); SIN[i] = Math.sin(-2 * Math.PI * i / NFFT); }
const REV = new Uint16Array(NFFT);
for (let i = 0, b = Math.log2(NFFT); i < NFFT; i++) { let r = 0; for (let k = 0; k < b; k++) r |= ((i >> k) & 1) << (b - 1 - k); REV[i] = r; }
const re = new Float32Array(NFFT), im = new Float32Array(NFFT);
// Power spectrum (NFFT/2+1 bins) of the window starting at `start` (zero outside the signal).
export function power(pcm, start, out = new Float32Array(NFFT / 2 + 1)) {
  for (let i = 0; i < NFFT; i++) { const j = start + i, v = j >= 0 && j < pcm.length ? pcm[j] * HANN[i] : 0; re[REV[i]] = v; im[REV[i]] = 0; }
  for (let size = 2; size <= NFFT; size <<= 1) {
    const half = size >> 1, step = NFFT / size;
    for (let i = 0; i < NFFT; i += size) for (let k = 0; k < half; k++) {
      const c = COS[k * step], s = SIN[k * step], a = i + k, b = a + half;
      const tr = re[b] * c - im[b] * s, ti = re[b] * s + im[b] * c;
      re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
    }
  }
  for (let k = 0; k <= NFFT / 2; k++) out[k] = re[k] * re[k] + im[k] * im[k];
  return out;
}

/* ---------- Mel filterbank: pitch rows spaced the way ears hear them ---------- */
const mel = f => 2595 * Math.log10(1 + f / 700), unmel = m => 700 * (10 ** (m / 2595) - 1);
const banks = new Map();
export function melBank(n) {
  if (banks.has(n)) return banks.get(n);
  const pts = Array.from({ length: n + 2 }, (_, i) => unmel(mel(FMIN) + (mel(FMAX) - mel(FMIN)) * i / (n + 1)) * NFFT / SR);
  const fb = [];
  for (let m = 0; m < n; m++) {
    const lo = pts[m], mid = pts[m + 1], hi = pts[m + 2], w = [];
    for (let k = Math.floor(lo); k <= Math.ceil(hi); k++) {
      const v = k < mid ? (k - lo) / (mid - lo) : (hi - k) / (hi - mid);
      if (v > 0) w.push([k, v]);
    }
    if (!w.length) w.push([Math.round(mid), 1]);
    fb.push(w);
  }
  banks.set(n, fb);
  return fb;
}
// Natural-log mel energies of one window (row 0 = lowest pitch).
const pw = new Float32Array(NFFT / 2 + 1);
export function melColumn(pcm, start, n = NMEL, out = new Float32Array(n)) {
  power(pcm, start, pw);
  const fb = melBank(n);
  for (let m = 0; m < n; m++) { let s = 0; for (const [k, v] of fb[m]) s += pw[k] * v; out[m] = Math.log(s + 1e-6); }
  return out;
}

// Where is the word? Start of the 1-second stretch centred on the loud part (10 ms frames louder
// than 5% of the loudest frame, weighted by energy). Pads with silence outside the recording.
export function wordStart(pcm) {
  const hop = 160, n = Math.floor(pcm.length / hop), e = new Float64Array(n);
  let mx = 0;
  for (let i = 0; i < n; i++) { let s = 0; for (let j = i * hop; j < (i + 1) * hop; j++) s += pcm[j] * pcm[j]; e[i] = s; if (s > mx) mx = s; }
  let w = 0, c = 0;
  for (let i = 0; i < n; i++) if (e[i] > 0.05 * mx) { w += e[i]; c += e[i] * (i + 0.5) * hop; }
  const centre = w > 0 ? c / w : pcm.length / 2;
  return Math.round(centre - SR / 2);
}

// The word picture: NMEL × NFR values in 0..1 (row-major, row 0 = HIGHEST pitch so it draws top-down),
// covering the second that starts at `start`. Loudness is relative to the loudest spot, so a quiet
// recording and a loud one give the same picture.
export function wordPicture(pcm, start = wordStart(pcm)) {
  const raw = new Float32Array(NMEL * NFR), col = new Float32Array(NMEL);
  let mx = -Infinity;
  for (let t = 0; t < NFR; t++) {
    melColumn(pcm, start + t * HOP + HOP / 2 - NFFT / 2, NMEL, col);
    for (let m = 0; m < NMEL; m++) { const v = col[m]; raw[(NMEL - 1 - m) * NFR + t] = v; if (v > mx) mx = v; }
  }
  for (let i = 0; i < raw.length; i++) raw[i] = Math.min(1, Math.max(0, (raw[i] - mx + RANGE) / RANGE));
  return raw;
}

// Simple resampler (any rate → 16 kHz): box-average when shrinking, then linear interpolation.
export function resample(x, from, to = SR) {
  if (from === to) return Float32Array.from(x);
  const ratio = from / to, n = Math.floor(x.length / ratio), y = new Float32Array(n), half = Math.max(0, ratio / 2 - 0.5);
  for (let i = 0; i < n; i++) {
    const c = i * ratio;
    if (ratio > 1) { const a = Math.max(0, Math.ceil(c - half)), b = Math.min(x.length - 1, Math.floor(c + half)); let s = 0; for (let j = a; j <= b; j++) s += x[j]; y[i] = s / (b - a + 1); }
    else { const j = Math.floor(c), f = c - j; y[i] = x[j] * (1 - f) + (x[Math.min(j + 1, x.length - 1)] ?? 0) * f; }
  }
  return y;
}

// μ-law 8-bit codec for the built-in clips (16 KB per second of speech).
export function muDecode(bytes) {
  const out = new Float32Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) { const y = bytes[i] / 127.5 - 1; out[i] = Math.sign(y) * ((256 ** Math.abs(y)) - 1) / 255; }
  return out;
}
export function muEncode(x) {
  const out = new Uint8Array(x.length);
  for (let i = 0; i < x.length; i++) { const v = Math.max(-1, Math.min(1, x[i])); const y = Math.sign(v) * Math.log1p(255 * Math.abs(v)) / Math.log(256); out[i] = Math.round((y + 1) * 127.5); }
  return out;
}
