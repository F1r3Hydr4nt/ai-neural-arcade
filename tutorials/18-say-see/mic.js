// Level 18: a small microphone listener (same approach as Level 17). It resamples the mic to 16 kHz,
// waits for a burst of sound louder than the background, and hands ~1.8 s around it to onWord(pcm).
const SR = 16000;
const WORKLET = `class Tap extends AudioWorkletProcessor { constructor() { super(); this.b = new Float32Array(1024); this.n = 0; }
  process(inputs) { const ch = inputs[0] && inputs[0][0]; if (ch) for (let i = 0; i < ch.length; i++) { this.b[this.n++] = ch[i]; if (this.n === 1024) { this.port.postMessage(this.b.slice()); this.n = 0; } } return true; } }
registerProcessor('tap', Tap);`;

function makeResampler(from) {
  const ratio = from / SR, half = Math.max(0, ratio / 2 - 0.5); let buf = new Float32Array(0), pos = 0;
  return x => {
    const nb = new Float32Array(buf.length + x.length); nb.set(buf); nb.set(x, buf.length); buf = nb;
    const out = [];
    while (pos + half + 1 < buf.length) {
      const a = Math.max(0, Math.ceil(pos - half)), b = Math.min(buf.length - 1, Math.floor(pos + half));
      if (ratio > 1) { let s = 0; for (let j = a; j <= b; j++) s += buf[j]; out.push(s / (b - a + 1)); }
      else { const j = Math.floor(pos), f = pos - j; out.push(buf[j] * (1 - f) + buf[j + 1] * f); }
      pos += ratio;
    }
    const drop = Math.max(0, Math.floor(pos - half) - 1); buf = buf.slice(drop); pos -= drop;
    return Float32Array.from(out);
  };
}

// const mic = makeMic(getAudioContext, { onWord(pcm), onLevel(v) }); await mic.start(); mic.stop(); mic.on
export function makeMic(getAC, { onWord = () => {}, onLevel = () => {} } = {}) {
  const RING = SR * 4, ring = new Float32Array(RING);
  let total = 0, vadAt = 0, noise = 1e-4, loudRun = 0, capture = null, refractory = 0, level = 0, muteUntil = 0;
  let stream = null, node = null;
  const at = i => ring[((i % RING) + RING) % RING];
  const copy = (from, n) => { const o = new Float32Array(n); for (let i = 0; i < n; i++) { const j = from + i; o[i] = j >= 0 && j < total && j > total - RING ? at(j) : 0; } return o; };
  function push(x) {
    for (let i = 0; i < x.length; i++) ring[(total + i) % RING] = x[i];
    total += x.length;
    while (vadAt + 160 <= total) {
      let e = 0; for (let i = 0; i < 160; i++) { const v = at(vadAt + i); e += v * v; }
      e /= 160; level = Math.max(level * 0.9, Math.sqrt(e)); onLevel(level);
      if (performance.now() >= muteUntil) vad(e, vadAt);
      vadAt += 160;
    }
  }
  function vad(e, pos) {
    if (e < noise) noise = e; else noise *= 1.003;
    noise = Math.max(noise, 1e-7);
    if (refractory > 0) { refractory--; return; }
    if (capture) { if (pos >= capture.end) { const pcm = copy(capture.from, capture.end - capture.from); capture = null; refractory = 30; onWord(pcm); } return; }
    loudRun = e > Math.max(noise * 12, 2e-5) ? loudRun + 1 : 0;
    if (loudRun >= 4) { const onset = pos - 3 * 160; capture = { from: onset - 8000, end: onset + 20800 }; loudRun = 0; }
  }
  return {
    get on() { return !!stream; },
    // Ignore the mic for a while (e.g. while the page itself plays a voice through the speakers).
    mute(ms) { muteUntil = Math.max(muteUntil, performance.now() + ms); capture = null; loudRun = 0; },
    async start() {
      if (stream) return;
      const ac = getAC();
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('no getUserMedia');
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
      try {
        const src = ac.createMediaStreamSource(stream), rs = makeResampler(ac.sampleRate);
        const sink = ac.createGain(); sink.gain.value = 0; sink.connect(ac.destination);
        if (ac.audioWorklet) {
          const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
          await ac.audioWorklet.addModule(url); URL.revokeObjectURL(url);
          node = new AudioWorkletNode(ac, 'tap'); node.port.onmessage = e => { if (stream) push(rs(e.data)); };
        } else {
          node = ac.createScriptProcessor(1024, 1, 1); node.onaudioprocess = e => { if (stream) push(rs(e.inputBuffer.getChannelData(0).slice())); };
        }
        src.connect(node); node.connect(sink);
        noise = 1e-4; capture = null;
      } catch (err) { this.stop(); throw err; }
    },
    stop() {
      stream?.getTracks().forEach(t => t.stop()); stream = null;
      try { node?.disconnect(); } catch {}
      node = null; capture = null; level = 0; onLevel(0);
    },
  };
}
