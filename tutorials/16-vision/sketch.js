// Level 16: drawings as token sequences for the stroke model (a tiny GPT, run with Level 13's lm.js).
// Each point of a drawing is snapped to a G×G grid; one token = "pen at this cell".
// UP lifts the pen (the next point starts a new stroke), END says the drawing is finished, CAT0+c starts a drawing of category c.
export const G = 24, UP = G * G, END = UP + 1, CAT0 = UP + 2;

// Ramer–Douglas–Peucker: drop points that sit (nearly) on the line between their neighbours.
export function rdp(pts, eps) {
  if (pts.length < 3) return pts;
  const [ax, ay] = pts[0], [bx, by] = pts[pts.length - 1], dx = bx - ax, dy = by - ay, n = Math.hypot(dx, dy);
  let best = -1, bi = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i];
    const d = n === 0 ? Math.hypot(px - ax, py - ay) : Math.abs(dx * (ay - py) - dy * (ax - px)) / n;
    if (d > best) { best = d; bi = i; }
  }
  if (best > eps) return [...rdp(pts.slice(0, bi + 1), eps).slice(0, -1), ...rdp(pts.slice(bi), eps)];
  return [pts[0], pts[pts.length - 1]];
}

// strokes: [[[x, y], ...], ...] in a size×size frame → tokens (no category or END).
export function strokesToTokens(strokes, size) {
  const out = [];
  for (const s of strokes) {
    const cells = [];
    for (const [x, y] of s) {
      const c = [Math.min(G - 1, Math.max(0, Math.floor(x / size * G))), Math.min(G - 1, Math.max(0, Math.floor(y / size * G)))];
      const l = cells[cells.length - 1]; if (!l || l[0] !== c[0] || l[1] !== c[1]) cells.push(c);
    }
    if (!cells.length) continue;
    if (out.length) out.push(UP);
    for (const [x, y] of rdp(cells, 0.6)) out.push(y * G + x);
  }
  return out;
}
// Cell token → centre of the cell in a size×size frame.
export const cellXY = (t, size) => [((t % G) + 0.5) * size / G, (Math.floor(t / G) + 0.5) * size / G];

// Sample the next token from logits with temperature; never a category token (those only start drawings).
export function pickToken(logits, temp, rand) {
  let mx = -Infinity; for (let i = 0; i < CAT0; i++) if (logits[i] > mx) mx = logits[i];
  const p = new Float64Array(CAT0); let z = 0;
  for (let i = 0; i < CAT0; i++) { p[i] = Math.exp((logits[i] - mx) / temp); z += p[i]; }
  let u = rand() * z; for (let i = 0; i < CAT0; i++) { u -= p[i]; if (u <= 0) return i; }
  return END;
}
