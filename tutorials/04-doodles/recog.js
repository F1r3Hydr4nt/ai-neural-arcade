// Level 4 helpers: a small doodle recogniser built on nn.js. Pure functions, importable by later levels (5, 6, 12).
// Doodles are pooled from 28×28 down to 14×14 (196 inputs) so training stays smooth on phones.
import { MLP, softmax, argmax } from '../../assets/js/nn.js';

export const SIDE = 14, INPUTS = SIDE * SIDE, WIDTH = 32, LR = 0.003, BATCH = 32;
export const TRAIN_SIZES = [100, 200, 500, 1000, 2000, 6000];

// 28×28 (784) → 14×14 (196) by averaging 2×2 blocks.
export function pool(img) {
  const out = new Float32Array(INPUTS);
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
    const p = 2 * y * 28 + 2 * x;
    out[y * SIDE + x] = (img[p] + img[p + 1] + img[p + 28] + img[p + 29]) / 4;
  }
  return out;
}

// depth = number of hidden layers (0 = the inputs connect straight to the six outputs).
export function makeNet(depth, seed = 1) {
  return new MLP([INPUTS, ...Array(depth).fill(WIDTH), 6], { act: 'relu', out: 'linear', seed });
}
export const probs = (net, x) => softmax(net.forward(x));
export const guess = (net, x) => argmax(net.forward(x));

// Cosine similarity of a drawing to its closest doodle among `ids` (full 784-pixel images).
export function nearest(images, ids, img) {
  let n0 = 0; for (let p = 0; p < 784; p++) n0 += img[p] * img[p];
  n0 = Math.sqrt(n0) || 1;
  let best = -1, bk = ids[0];
  for (const k of ids) {
    const im = images[k]; let dot = 0, nn = 0;
    for (let p = 0; p < 784; p++) { const v = im[p]; dot += v * img[p]; nn += v * v; }
    const s = dot / (n0 * (Math.sqrt(nn) || 1));
    if (s > best) { best = s; bk = k; }
  }
  return { k: bk, sim: best };
}
