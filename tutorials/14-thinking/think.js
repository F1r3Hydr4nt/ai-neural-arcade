// Level 14: a tiny transformer that adds, with or without written working.
// Same architecture and inference code as Level 13 (lm.js); trained offline on sums (see NOTES.md).
// Text format: "\n" a "+" b "=" [one step per column, right to left: "x+y+c=s;"]... ">" answer "\n".
// The '>' mark means "answer now". When the step budget runs out we write '>' for the model.
import { loadModel, session } from '../13-language/lm.js';
export { loadModel };

export const DMAX = 6;
export const ids = (m, s) => [...s].map(c => m.index.get(c));

// Two random D-digit numbers (no leading zeros), from r() in [0, 1).
export function makeSum(D, r) {
  const lo = D > 1 ? 10 ** (D - 1) : 0, n = () => lo + Math.floor(r() * (10 ** D - lo));
  return { a: n(), b: n(), D };
}

// The true column steps (what a careful person writes), right to left.
export function stepsFor(a, b) {
  const sa = String(a), sb = String(b), out = []; let c = 0;
  for (let i = sa.length - 1; i >= 0; i--) { const x = +sa[i], y = +sb[i], s = x + y + c; out.push({ x, y, c, s }); c = s >= 10 ? 1 : 0; }
  return out;
}

// Parse what the model wrote: its steps and its answer.
export function parse(text) {
  const [work, ans = null] = text.split('>');
  const steps = work.split(';').filter(Boolean).map(t => { const m = t.match(/^(\d)\+(\d)\+(\d)=(\d+)$/); return m ? { x: +m[1], y: +m[2], c: +m[3], s: +m[4] } : { bad: t }; });
  return { steps, answer: ans == null ? null : ans.replace(/\n/g, '') };
}

// A solver that writes one character per call to .next(). budget = steps allowed before '>' is forced.
export function solver(m, a, b, budget) {
  const S = session(m), prompt = `\n${a}+${b}=` + (budget === 0 ? '>' : '');
  let logits = null;
  for (const id of ids(m, prompt)) logits = S.step(id);
  const st = { text: budget === 0 ? '>' : '', tokens: 0, steps: 0, done: false, forced: budget === 0, answer: null, a, b, budget };
  st.next = () => {
    if (st.done) return null;
    let best = 0; for (let i = 1; i < logits.length; i++) if (logits[i] > logits[best]) best = i;
    const ch = m.vocab[best]; st.tokens++;
    if (ch === '\n' || S.t >= m.ctx - 1) { st.done = true; st.answer = parse(st.text).answer ?? ''; return ch; }
    st.text += ch; logits = S.step(best);
    if (ch === ';') {
      st.steps++;
      if (st.steps >= budget && !st.text.includes('>') && S.t < m.ctx - 1) { st.text += '>'; st.forced = true; logits = S.step(m.index.get('>')); }
    }
    return ch;
  };
  st.run = () => { while (!st.done) st.next(); return st; };
  st.ok = () => st.answer === String(a + b);
  return st;
}

export const solve = (m, a, b, budget) => solver(m, a, b, budget).run();
