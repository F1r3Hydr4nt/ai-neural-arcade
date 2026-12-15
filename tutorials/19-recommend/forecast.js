// Level 19 forecaster: pure helpers, no DOM (importable in node for calibration).
// The model looks at the last few CHANGES and predicts the next change. For monthly data a change is
// "this month minus the same month last year", so the yearly wiggle repeats for free and the model only
// has to learn how fast things grow; for yearly data it is simply this year minus last year. Uncertainty comes from replaying the model many times with the
// kinds of mistakes it made on the past (bootstrapped residuals), so the band widens the further out it goes.
import { rng } from '../../assets/js/nn.js';

export const SERIES = {
  co2: { name: 'CO₂ in the air', short: 'CO₂', unit: 'ppm', period: 12, lags: [1, 2, 3], log: false, drift: false, dec: 1, hide: 72,
         blurb: 'Monthly carbon dioxide (CO₂) measured on Mauna Loa, Hawaii, since 2000, in ppm (parts per million).' },
  air: { name: 'Airline passengers', short: 'Flyers', unit: 'k', period: 12, lags: [1, 2, 3], log: true, dec: 0, hide: 24,
         blurb: 'Monthly airline passengers (thousands), 1949 to 1960.' },
  temp: { name: 'World temperature', short: 'Temp', unit: '°C', period: 1, lags: [1, 2, 3], log: false, dec: 2, hide: 27,
          blurb: 'Yearly global temperature compared with the 1951–1980 average.' },
};

// Build the training table from the visible part: x = lagged changes, y = next change (both scaled).
export function makeFit(values, spec) {
  const v = spec.log ? values.map(Math.log) : values.slice();
  const P = spec.period, d = []; for (let t = P; t < v.length; t++) d.push(v[t] - v[t - P]);
  let s = 0; for (const x of d) s += x * x; const scale = Math.sqrt(s / d.length) || 1;
  const L = spec.lags, maxLag = Math.max(...L), X = [], Y = [];
  for (let t = maxLag; t < d.length; t++) { X.push(L.map(l => d[t - l] / scale)); Y.push(d[t] / scale); }
  const w = new Float64Array(L.length), m = new Float64Array(L.length + 1), q = new Float64Array(L.length + 1);
  const fit = { v, d, scale, X, Y, w, b: 0, t: 0, loss: null, spec };
  // One full-batch Adam step on mean squared error. Returns the loss (in scaled units).
  fit.step = (lr = 0.03) => {
    const n = X.length, g = new Float64Array(L.length + 1); let loss = 0;
    for (let i = 0; i < n; i++) {
      const x = X[i]; let p = fit.b; for (let k = 0; k < L.length; k++) p += w[k] * x[k];
      const e = p - Y[i]; loss += e * e;
      for (let k = 0; k < L.length; k++) g[k] += 2 * e * x[k] / n; g[L.length] += 2 * e / n;
    }
    fit.t++;
    const c1 = 1 - 0.9 ** fit.t, c2 = 1 - 0.999 ** fit.t;
    for (let k = 0; k <= L.length; k++) {
      m[k] = 0.9 * m[k] + 0.1 * g[k]; q[k] = 0.999 * q[k] + 0.001 * g[k] * g[k];
      const u = lr * (m[k] / c1) / (Math.sqrt(q[k] / c2) + 1e-8);
      if (k < L.length) w[k] -= u; else if (spec.drift !== false) fit.b -= u;
    }
    return (fit.loss = loss / n);
  };
  fit.predictChange = hist => { let p = fit.b; for (let k = 0; k < L.length; k++) p += w[k] * hist[hist.length - L[k]] / scale; return p * scale; };
  // In-sample one-step mistakes (in real change units), used to replay realistic noise.
  fit.residuals = () => {
    const r = [];
    for (let t = maxLag; t < d.length; t++) r.push(d[t] - fit.predictChange(d.slice(0, t)));
    return r;
  };
  return fit;
}

// Roll the model forward h steps. Returns mean path and a band (lo/hi quantiles) in original units.
export function forecast(fit, h, { paths = 200, seed = 1, lo = 0.1, hi = 0.9 } = {}) {
  const { spec } = fit, back = x => spec.log ? Math.exp(x) : x;
  const res = fit.residuals(), r = rng(seed);
  const roll = noise => {
    const d = fit.d.slice(), lev = fit.v.slice(-spec.period), out = [];
    for (let k = 0; k < h; k++) {
      let c = fit.predictChange(d); if (noise) c += res[r.int(res.length)];
      d.push(c); const y = lev[lev.length - spec.period] + c; lev.push(y); out.push(y);
    }
    return out;
  };
  const mean = roll(false).map(back);
  const sims = Array.from({ length: paths }, () => roll(true));
  const band = { lo: [], hi: [] };
  for (let k = 0; k < h; k++) {
    const col = sims.map(s => s[k]).sort((a, b) => a - b);
    band.lo.push(back(col[Math.floor(lo * (paths - 1))])); band.hi.push(back(col[Math.ceil(hi * (paths - 1))]));
  }
  return { mean, ...band };
}

// How did the forecast do against the hidden truth?
export function score(fc, truth) {
  let inside = 0, err = 0;
  truth.forEach((y, k) => { if (y >= fc.lo[k] && y <= fc.hi[k]) inside++; err += Math.abs(y - fc.mean[k]); });
  return { inside: inside / truth.length, mae: err / truth.length };
}

// A no-learning comparison: "it stays where it is now".
export function naiveMae(values, hide) {
  const last = values[values.length - hide - 1]; let e = 0;
  for (let k = values.length - hide; k < values.length; k++) e += Math.abs(values[k] - last);
  return e / hide;
}
