// Doodle dataset: 1,200 drawings for each of six categories from Google's Quick, Draw! dataset (CC BY 4.0),
// as 28x28 greyscale bitmaps packed 4 bits per pixel. Order: bed, bird, cat, dog, house, tree.
// const D = await loadDoodles();  D.images[i] is a Float32Array(784) in 0..1, D.labels[i] in 0..5.
export const CATEGORIES = ['bed', 'bird', 'cat', 'dog', 'house', 'tree'];
export const EMOJI = { bed: '🛏️', bird: '🐦', cat: '🐱', dog: '🐶', house: '🏠', tree: '🌳' };
export const PER_CLASS = 1200;
export const SIZE = 28;

let cache;
export function loadDoodles() {
  if (cache) return cache;
  cache = fetch(new URL('../data/doodles.bin', import.meta.url)).then(r => { if (!r.ok) throw new Error('doodles.bin ' + r.status); return r.arrayBuffer(); }).then(buf => {
    const b = new Uint8Array(buf), n = b.length * 2 / 784;
    const images = [], labels = [];
    for (let k = 0; k < n; k++) {
      const img = new Float32Array(784);
      for (let p = 0; p < 784; p++) { const idx = k * 784 + p, byte = b[idx >> 1]; img[p] = ((idx & 1) ? (byte & 15) : (byte >> 4)) / 15; }
      images.push(img); labels.push(Math.floor(k / PER_CLASS));
    }
    // Deterministic split: the last 200 of each class are held back as a test set.
    const train = [], test = [];
    for (let k = 0; k < n; k++) ((k % PER_CLASS) < PER_CLASS - 200 ? train : test).push(k);
    return { images, labels, train, test, categories: CATEGORIES };
  });
  return cache;
}

// Draw a 784-vector into a canvas context at (x, y) with pixel size s. ink colour optional.
export function drawDoodle(ctx, img, x = 0, y = 0, s = 4, ink = [246, 241, 231], bg = null) {
  const id = ctx.createImageData(SIZE, SIZE);
  for (let p = 0; p < 784; p++) { const v = img[p]; id.data[p * 4] = ink[0]; id.data[p * 4 + 1] = ink[1]; id.data[p * 4 + 2] = ink[2]; id.data[p * 4 + 3] = Math.round(v * 255); }
  const off = (drawDoodle._c ||= Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE }));
  off.getContext('2d').putImageData(id, 0, 0);
  if (bg) { ctx.fillStyle = bg; ctx.fillRect(x, y, SIZE * s, SIZE * s); }
  ctx.imageSmoothingEnabled = s < 3; ctx.drawImage(off, x, y, SIZE * s, SIZE * s);
}

// Convert a user's drawing canvas into a centred 28x28 vector in the same style as Quick, Draw! bitmaps.
export function canvasTo784(canvas) {
  const W = canvas.width, H = canvas.height, d = canvas.getContext('2d').getImageData(0, 0, W, H).data;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (d[(y * W + x) * 4 + 3] > 20) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const out = new Float32Array(784); if (x1 < 0) return out;
  const side = Math.max(x1 - x0, y1 - y0) + 1, pad = side * 0.08, s = side + 2 * pad;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const tmp = Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE }), g = tmp.getContext('2d');
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(canvas, cx - s / 2, cy - s / 2, s, s, 0, 0, SIZE, SIZE);
  const t = g.getImageData(0, 0, SIZE, SIZE).data;
  for (let p = 0; p < 784; p++) out[p] = Math.min(1, t[p * 4 + 3] / 255 * 1.6);
  return out;
}

// A drawing pad: returns {canvas, clear(), toVector(), onchange}
export function drawingPad(size = 280, { lineWidth = 14, onstroke = () => {} } = {}) {
  const c = document.createElement('canvas'); c.width = size; c.height = size;
  c.style.width = '100%'; c.style.maxWidth = size + 'px'; c.style.aspectRatio = '1'; c.style.touchAction = 'none';
  c.style.background = '#0a0c1c'; c.style.borderRadius = '14px'; c.style.boxShadow = 'inset 0 0 0 2px #3A4080'; c.style.cursor = 'crosshair';
  const g = c.getContext('2d'); g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#F6F1E7'; g.lineWidth = lineWidth;
  let drawing = false, last;
  const pos = e => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * size / r.width, (e.clientY - r.top) * size / r.height]; };
  c.addEventListener('pointerdown', e => { drawing = true; last = pos(e); c.setPointerCapture(e.pointerId); g.beginPath(); g.arc(last[0], last[1], lineWidth / 2, 0, 7); g.fillStyle = '#F6F1E7'; g.fill(); });
  c.addEventListener('pointermove', e => { if (!drawing) return; const p = pos(e); g.beginPath(); g.moveTo(...last); g.lineTo(...p); g.stroke(); last = p; });
  const end = () => { if (drawing) { drawing = false; onstroke(); } };
  c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
  return { canvas: c, clear() { g.clearRect(0, 0, size, size); }, toVector: () => canvasTo784(c) };
}
