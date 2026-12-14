// Level 17: Speech and audio. Sound becomes a picture (spectrogram), Level 16's CNN learns six spoken
// words from those pictures (and from the learner's own voice), and Level 7's next-letter idea writes folk tunes.
import { tutorialPage, el, button, slider, stat, seg, makeCanvas, LineChart, Loop, toast, beckon } from '../../assets/js/arcade.js';
import { CATEGORIES, EMOJI } from '../../assets/js/doodles.js';
import { rng, softmax } from '../../assets/js/nn.js';
import * as C from '../16-vision/cnn.js';
import * as F from './features.js';
import * as M from './music.js';

const WORDS = CATEGORIES;                 // bed, bird, cat, dog, house, tree (also Speech Commands words)
const SR = F.SR;
const REC_GOAL = 0.80;                    // recogniser test accuracy for mission 2
const TUNE_GOAL = 0.30;                   // next-note hit rate for mission 3
const LOW_T = 0.5, HIGH_T = 1.5;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

const T = tutorialPage(17, {
  intro: 'Sound is a wave of pressure travelling through the air. Turn it into a picture, a spectrogram, and Level 16’s vision network can learn to hear six words. Then Level 7’s guess-the-next-letter trick learns folk tunes note by note and writes its own.',
  missions: [
    { concept: 'Spectrograms', title: 'See your voice',
      html: '<p>A <b>spectrogram</b> draws sound as a picture: time runs left to right, pitch runs bottom to top, and brightness is loudness.</p><p>Every word leaves its own shape, so hearing becomes a picture problem.</p>',
      try: 'Turn on the mic and say a word, or tap 3 different built-in words.' },
    { concept: 'Speech comprehension', title: 'A network that listens',
      html: '<p>Level 16’s convolutional network (CNN) learns from 1,200 word pictures, said by 1,200 different people.</p><p>Your voice may sound different from theirs. Add your own recordings and it adapts.</p>',
      try: `Press ▶ Train until Test score hits ${REC_GOAL * 100}%, then say or tap a word in Talk to it.` },
    { concept: 'Audio generation', title: 'Next note, please',
      html: '<p>Level 7 guessed the next letter of a name. This model guesses the next <b>note</b> of a jig, then plays its guesses as a brand-new tune.</p><p>The same temperature slider makes it safe and samey, or wild.</p>',
      try: `Press ▶ Train to reach a ${TUNE_GOAL * 100}% Hit rate, then press 🎵 Make a tune at Temperature ≤ ${LOW_T} and ≥ ${HIGH_T}.` },
  ],
});

let accent;
const getAccent = () => accent || (accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#FF6F91');
const done = i => T.missions[i].classList.contains('done');
const pct = v => Math.round(v * 100) + '%';
const fmtN = n => n.toLocaleString('en');
const spinner = txt => el('div', { class: 'overlay loading' }, el('span', { class: 'spinner', 'aria-hidden': 'true' }), txt);
const label = c => `${EMOJI[WORDS[c]]} ${WORDS[c]}`;

/* ---------- Colour map for spectrograms: dark → violet → pink → amber → cream ---------- */
const LUT = (() => {
  const stops = [[0, [10, 12, 28]], [0.3, [60, 40, 130]], [0.55, [255, 111, 145]], [0.8, [255, 184, 77]], [1, [255, 248, 230]]];
  const out = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i++) {
    const v = i / 255; let k = 0; while (k < stops.length - 2 && v > stops[k + 1][0]) k++;
    const [a, ca] = stops[k], [b, cb] = stops[k + 1], f = Math.min(1, Math.max(0, (v - a) / (b - a)));
    for (let j = 0; j < 3; j++) out[i * 3 + j] = ca[j] + (cb[j] - ca[j]) * f;
  }
  return out;
})();
// Paint a 32×32 word picture into a small canvas (scaled up by CSS, pixelated).
function paintPicture(cv, pic) {
  const g = cv.getContext('2d'), id = g.createImageData(F.NFR, F.NMEL);
  for (let i = 0; i < pic.length; i++) { const v = Math.max(0, Math.min(255, Math.round(pic[i] * 255))) * 3; id.data[i * 4] = LUT[v]; id.data[i * 4 + 1] = LUT[v + 1]; id.data[i * 4 + 2] = LUT[v + 2]; id.data[i * 4 + 3] = 255; }
  g.putImageData(id, 0, 0);
}
const picCanvas = (attrs = {}) => el('canvas', { width: F.NFR, height: F.NMEL, ...attrs });

/* ---------- Data: 18 built-in clips (3 voices per word) and 1,500 word pictures ---------- */
let CLIPS = null, SPECS = null;
const clipsReady = fetch(new URL('clips.bin', import.meta.url)).then(r => { if (!r.ok) throw new Error('clips ' + r.status); return r.arrayBuffer(); }).then(buf => {
  const b = new Uint8Array(buf); CLIPS = WORDS.map(() => []);
  for (let n = 0; n < b.length / SR; n++) CLIPS[Math.floor(n / 3)].push(F.muDecode(b.subarray(n * SR, (n + 1) * SR)));
});
const specsReady = fetch(new URL('specs.bin', import.meta.url)).then(r => { if (!r.ok) throw new Error('specs ' + r.status); return r.arrayBuffer(); }).then(buf => {
  const b = new Uint8Array(buf), n = b.length / 512, X = [], Y = [];
  for (let k = 0; k < n; k++) {
    const x = new Float32Array(1024);
    for (let p = 0; p < 512; p++) { const v = b[k * 512 + p]; x[2 * p] = (v >> 4) / 15; x[2 * p + 1] = (v & 15) / 15; }
    X.push(x); Y.push(k < 1200 ? Math.floor(k / 200) : Math.floor((k - 1200) / 50));
  }
  SPECS = { trX: X.slice(0, 1200), trY: Y.slice(0, 1200), teX: X.slice(1200), teY: Y.slice(1200) };
});

/* =====================================================================
   Audio engine: one 16 kHz stream (silence, a built-in clip, or the microphone)
   ===================================================================== */
let ac = null, master = null;
function ensureAC() {
  if (!ac) { ac = new (window.AudioContext || window.webkitAudioContext)(); master = ac.createGain(); master.gain.value = 0.8; master.connect(ac.destination); }
  if (ac.state === 'suspended') ac.resume();
  return ac;
}
const RING = SR * 4, ring = new Float32Array(RING);
let wTotal = 0;                 // samples written so far (absolute)
let clock0 = performance.now(), clockBase = 0, mode = 'idle';   // idle | mic (no demo plays on arrival)
let playing = null;             // { pcm, start (abs sample index), word, voice, user }
let wfHold = false;             // a mission just completed: the spectrogram stands still until the next sound
const at = i => ring[((i % RING) + RING) % RING];
function copyOut(from, n) { const out = new Float32Array(n); for (let i = 0; i < n; i++) out[i] = from + i >= 0 && from + i < wTotal ? at(from + i) : 0; return out; }

// Waterfall columns + voice detection, computed as samples arrive.
const WF_COLS = 125, WF_ROWS = 64, WF_HOP = 256;
const wfData = new Float32Array(WF_COLS * WF_ROWS);
let wfHead = 0, wfNext = 0, wfRef = 6, level = 0;
const frame = new Float32Array(F.NFFT), col = new Float32Array(WF_ROWS);
let vadNext = 0, noise = 1e-4, loudRun = 0, capture = null, refractory = 0;
function push(chunk) {
  for (let i = 0; i < chunk.length; i++) ring[(wTotal + i) % RING] = chunk[i];
  wTotal += chunk.length;
  while (wfNext + F.NFFT <= wTotal) {
    for (let i = 0; i < F.NFFT; i++) frame[i] = at(wfNext + i);
    F.melColumn(frame, 0, WF_ROWS, col);
    let mx = -99; for (let m = 0; m < WF_ROWS; m++) if (col[m] > mx) mx = col[m];
    wfRef = Math.max(mx, wfRef - 0.012, 2);
    const o = wfHead * WF_ROWS;
    for (let m = 0; m < WF_ROWS; m++) wfData[o + m] = Math.max(0, Math.min(1, (col[m] - wfRef + 11) / 11));
    wfHead = (wfHead + 1) % WF_COLS; wfNext += WF_HOP;
  }
  while (vadNext + 160 <= wTotal) {
    let e = 0; for (let i = 0; i < 160; i++) { const v = at(vadNext + i); e += v * v; }
    e /= 160; level = Math.max(level * 0.9, Math.sqrt(e));
    if (mode === 'mic' && !(playing && vadNext < playing.start + SR + 3200)) vad(e, vadNext);
    vadNext += 160;
  }
}
// A word = loud for 40 ms above the noise floor. Grab 0.5 s before it and 1.3 s after it
// (wordPicture then centres the second on the loud part).
function vad(e, pos) {
  if (e < noise) noise = e; else noise *= 1.003;
  noise = Math.max(noise, 1e-7);
  if (refractory > 0) { refractory--; return; }
  if (capture) { if (pos >= capture.end) { const pcm = copyOut(capture.from, capture.end - capture.from); capture = null; refractory = 30; heard(pcm, { source: 'mic' }); } return; }
  const loud = e > Math.max(noise * 12, 2e-5);
  loudRun = loud ? loudRun + 1 : 0;
  if (loudRun >= 4) { const onset = pos - 3 * 160; capture = { from: onset - 8000, end: onset + 20800 }; loudRun = 0; }
}
// Keep the stream flowing in time when the microphone is off (silence, or a clip being played).
function pump() {
  if ((mode === 'mic' || wfHold) && !playing) { clock0 = performance.now(); clockBase = wTotal; return; }
  const target = clockBase + Math.floor((performance.now() - clock0) / 1000 * SR);
  if (target - wTotal > SR / 4) { clockBase += target - wTotal - SR / 4; }
  const want = clockBase + Math.floor((performance.now() - clock0) / 1000 * SR) - wTotal;
  if (want <= 0) return;
  const out = new Float32Array(want);
  if (playing) for (let i = 0; i < want; i++) { const j = wTotal + i - playing.start; out[i] = j >= 0 && j < playing.pcm.length ? playing.pcm[j] : 0; }
  push(out);
  if (playing && wTotal - playing.start > playing.pcm.length + 2400) { const p = playing; playing = null; p.onEnd?.(); }
}

/* ---------- Microphone ---------- */
let micStream = null, micNode = null, micBusy = false, micFailed = false;
const WORKLET = `class Tap extends AudioWorkletProcessor { constructor() { super(); this.b = new Float32Array(1024); this.n = 0; }
  process(inputs) { const ch = inputs[0] && inputs[0][0]; if (ch) for (let i = 0; i < ch.length; i++) { this.b[this.n++] = ch[i]; if (this.n === 1024) { this.port.postMessage(this.b.slice()); this.n = 0; } } return true; } }
registerProcessor('tap', Tap);`;
// Streaming resampler from the device rate to 16 kHz (box average around each output point).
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
async function micOn() {
  if (micStream || micBusy) return;
  micBusy = true; paintMic();
  try {
    ensureAC();
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('no getUserMedia');
    micStream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
    const src = ac.createMediaStreamSource(micStream), rs = makeResampler(ac.sampleRate);
    const sink = ac.createGain(); sink.gain.value = 0; sink.connect(ac.destination);
    const onChunk = x => { if (mode === 'mic' && !playing) push(rs(x)); else rs(x); };
    if (ac.audioWorklet) {
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
      await ac.audioWorklet.addModule(url); URL.revokeObjectURL(url);
      micNode = new AudioWorkletNode(ac, 'tap'); micNode.port.onmessage = e => onChunk(e.data);
    } else {
      micNode = ac.createScriptProcessor(1024, 1, 1); micNode.onaudioprocess = e => onChunk(e.inputBuffer.getChannelData(0).slice());
    }
    src.connect(micNode); micNode.connect(sink);
    mode = 'mic'; noise = 1e-4; demo = null; wfHold = false; started1();
    wfTag('🎙 Live: your microphone', true);
    say.textContent = 'Say a word: bed, bird, cat, dog, house or tree. Try a whistle (a thin bright line) or a hum (low down).';
    toast('Mic on. Say a word!');
  } catch (err) {
    micStream = null; micFailed = true; micBtn1.classList.remove('beckon');
    toast('No microphone here. Use the built-in voices instead.', 3200);
    say.textContent = 'The microphone is off or blocked. Tap the built-in words below: they work the same way.';
  }
  micBusy = false; paintMic();
}
function micOff() {
  micStream?.getTracks().forEach(t => t.stop()); micStream = null;
  try { micNode?.disconnect(); } catch {}
  micNode = null; capture = null; mode = 'idle'; clock0 = performance.now(); clockBase = wTotal;
  wfTag('Mic off', false); paintMic();
}
const micBtns = [];
function paintMic() {
  for (const b of micBtns) {
    b.disabled = micBusy;
    b.textContent = micBusy ? 'Asking for the mic…' : micStream ? '■ Stop the mic' : '🎙 Turn on the mic';
    b.classList.toggle('active', !!micStream);
  }
  listenState.textContent = micStream ? 'Listening… say a word.' : micFailed ? 'No mic: play a built-in voice instead.' : 'Mic off.';
  listenState.classList.toggle('on', !!micStream);
}
const micToggle = () => (micStream ? micOff() : micOn());

/* ---------- Playing built-in clips ---------- */
const voiceOf = [0, 0, 0, 0, 0, 0];
function playClip(c, { user = true, target = 'p1' } = {}) {
  if (!CLIPS) { toast('Voices still loading…'); return; }
  const v = voiceOf[c]; voiceOf[c] = (v + 1) % CLIPS[c].length;
  const pcm = CLIPS[c][v];
  wfHold = false;
  if (user) {
    started1(); ensureAC();
    const ab = ac.createBuffer(1, pcm.length, SR); ab.copyToChannel(pcm, 0);
    const s = ac.createBufferSource(); s.buffer = ab; s.connect(master); s.start();
    if (mode === 'demo') { mode = 'idle'; demo = null; }
    clock0 = performance.now(); clockBase = wTotal;
  }
  playing = { pcm, start: wTotal + 400, word: c, voice: v, user, onEnd: user ? () => heard(pcm, { source: 'clip', word: c, voice: v, target }) : () => heard(pcm, { source: 'demo', word: c }) };
  wfTag(`${user ? '🔊' : '▶'} ${label(c)} · voice ${v + 1}`, false);
}

/* =====================================================================
   Panel 1: see your voice (live spectrogram)
   ===================================================================== */
const WFW = 380, WFH = 170;
const wfCv = makeCanvas(WFW, WFH, { role: 'img', 'aria-label': 'Live spectrogram: time runs left to right over the last 2 seconds, pitch bottom to top, brightness is loudness.' });
const wfOff = document.createElement('canvas'); wfOff.width = WF_COLS; wfOff.height = WF_ROWS;
const wfImg = wfOff.getContext('2d').createImageData(WF_COLS, WF_ROWS);
const wfTagEl = el('span', { class: 'wf-tag' }, 'Mic off');
function wfTag(t, live) { wfTagEl.textContent = t; wfTagEl.classList.toggle('live', !!live); }
const wfStage = el('div', { class: 'stage wf-wrap' }, wfCv,
  el('div', { class: 'wf-axis', 'aria-hidden': 'true' }, el('span', {}, '↑ high'), el('span', {}, 'pitch'), el('span', {}, '↓ low')),
  wfTagEl, el('span', { class: 'wf-time', 'aria-hidden': 'true' }, '← 2 seconds →'));
const wfHint = el('div', { class: 'overlay wf-hint' }, 'Tap a word below, or turn on the mic, to start');
const wfLoading = spinner('Loading voices…'); wfStage.append(wfHint, wfLoading);
const micBtn1 = button('🎙 Turn on the mic', micToggle); micBtns.push(micBtn1);
micBtn1.classList.add('beckon');
const meterFill = el('span');
const say = el('p', { class: 'say', 'aria-live': 'polite' }, 'Tap a built-in word below to hear it and see its picture, or turn on the mic and talk.');
const wordBtns = WORDS.map((w, c) => el('button', { type: 'button', class: 'wbtn', 'aria-label': `Play a recording of someone saying ${w}`, onclick: () => { playClip(c); } }, el('span', { 'aria-hidden': 'true' }, EMOJI[w]), w));
const wordsRow1 = el('div', { class: 'words beckon', role: 'group', 'aria-label': 'Built-in voices' }, wordBtns);
// Nothing plays on arrival: the first word tapped (or the mic) starts panel 1.
function started1() { wfHint.remove(); micBtn1.classList.remove('beckon'); wordsRow1.classList.remove('beckon'); }
const snapCv = picCanvas({ role: 'img', 'aria-label': 'The last word as a 32 by 32 picture: what the recogniser sees.' });
const snapCap = el('p', { class: 'cap' }, 'Last word, as the recogniser sees it (1 second, 32×32).');
T.main.append(el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'See your voice'), el('span', { class: 'pill' }, 'spectrogram')),
  el('div', { class: 'p1-grid' },
    el('div', { class: 'col' },
      wfStage,
      el('div', { class: 'wf-key', 'aria-hidden': 'true' }, 'quiet', el('span', { class: 'wf-grad' }), 'loud'),
      el('div', { class: 'mic-row' }, micBtn1, el('div', { class: 'meter', role: 'meter', 'aria-label': 'Loudness' }, meterFill)),
      say,
      el('p', { class: 'note small' }, 'Built-in words (tap one to hear it):'),
      wordsRow1),
    el('div', { class: 'snap' }, snapCv, snapCap))));

function drawWaterfall() {
  const d = wfImg.data;
  for (let x = 0; x < WF_COLS; x++) {
    const c = ((wfHead + x) % WF_COLS) * WF_ROWS;
    for (let m = 0; m < WF_ROWS; m++) {
      const v = Math.round(wfData[c + m] * 255) * 3, p = ((WF_ROWS - 1 - m) * WF_COLS + x) * 4;
      d[p] = LUT[v]; d[p + 1] = LUT[v + 1]; d[p + 2] = LUT[v + 2]; d[p + 3] = 255;
    }
  }
  wfOff.getContext('2d').putImageData(wfImg, 0, 0);
  const g = wfCv.ctx; g.imageSmoothingEnabled = true; g.drawImage(wfOff, 0, 0, WFW, WFH);
  meterFill.style.width = `${Math.min(100, Math.sqrt(level) * 260)}%`;
}

// Demo (unused now: nothing plays until the learner taps a word or turns on the mic).
let demo = null;
function tickDemo(dt) {
  if (!demo || !CLIPS || playing) return;
  demo.wait -= dt;
  if (demo.wait <= 0) { const c = demo.i++ % 6; playClip(c, { user: false }); demo.wait = 1.6; }
}

const playedWords = new Set();
let micWords = 0, lastMic = null;
function heard(pcm, info) {
  const pic = F.wordPicture(pcm);
  paintPicture(snapCv, pic);
  if (info.source === 'demo') { snapCap.textContent = `“${WORDS[info.word]}” as the recogniser sees it (1 second, 32×32).`; return; }
  if (info.source === 'clip') {
    playedWords.add(info.word);
    snapCap.textContent = `“${WORDS[info.word]}”, voice ${info.voice + 1}: 1 second, 32×32.`;
    say.textContent = sayFor(info.word);
    if (!done(0) && playedWords.size >= 3) { toast('Three words, three different pictures. Sound is now an image!', 3400); T.complete(0); }
    else if (!done(0) && info.target === 'p1') toast(`${playedWords.size}/3 different words`);
  } else {
    micWords++;
    snapCap.textContent = `Your word #${micWords}: 1 second, 32×32.`;
    lastMic = { pcm, pic };
    if (!done(0)) { toast('That’s your voice as a picture!', 3000); T.complete(0); }
  }
  recognise(pic, info);
}
function sayFor(c) {
  return {
    bed: '“Bed”: a short burst. The bright bands in the middle are the “e” vowel.',
    bird: '“Bird”: the “ur” sound makes bands that glide close together.',
    cat: '“Cat”: a quick vowel, then a sharp “t” click high up at the end.',
    dog: '“Dog”: a dark, low “o” with bands near the bottom.',
    house: '“House”: a long gliding vowel, then a hissy “s” up top.',
    tree: '“Tree”: a hissy “tr” start, then “ee” with one band rising high.',
  }[WORDS[c]];
}

/* =====================================================================
   Panel 2: train the word recogniser (Level 16's CNN on 32×32 word pictures)
   ===================================================================== */
const BATCH = 16, LR = 0.003, EVAL_EVERY = 320;
const REC_PAUSED = 'Mission done. Training is paused so you can see the result. Press ▶ Train to carry on.';
let cnn, seed = 1, seen = 0, acc = null, best = 0, training = false, accum = 0, order = [], cursor = 0, burst = null;
const mine = [];                                   // learner's own recordings: { x, y }
const accPts = [];
const sSeen = stat('Clips heard', '0'), sAcc = stat('Test score', '–'), sMine = stat('Your clips', '0');
sAcc.title = 'Share of 300 recordings by people it never trained on that it names right.';
const trainBtn = button('▶ Train', () => (training ? stopTrain() : startTrain()));
const stepBtn = button('Step', () => { stopTrain(); stepOnce(); }, 'ghost');
const resetBtn = button('Reset', () => { stopTrain(); resetCnn(true); trainBtn.classList.add('beckon'); toast('Fresh network: it knows nothing again. Press ▶ Train.'); }, 'ghost');
trainBtn.classList.add('beckon');
const chartBox = el('div', { class: 'chart-wrap' });
const recLoading = spinner('Loading 1,500 word pictures…');
chartBox.append(recLoading);
const recNote = el('p', { class: 'note small', 'aria-live': 'polite' }, 'Six words, so random guessing scores about 17%.');
T.main.append(T.gate(1, el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'Train the word recogniser'), el('span', { class: 'pill' }, '1,200 voices · 6 words')),
  el('div', { class: 'col' },
    el('div', { class: 'stat-row three' }, sSeen, sAcc, sMine),
    el('div', { class: 'controls' }, trainBtn, stepBtn, resetBtn),
    el('div', { class: 'chart-head' }, el('h3', {}, 'Words labelled right'), el('span', { class: 'muted small' }, `300 recordings by new people · goal ${REC_GOAL * 100}%`)),
    chartBox, recNote))));
const chart = new LineChart(chartBox, { series: [{ name: 'test score % (higher is better)', color: getAccent() }, { name: `goal ${REC_GOAL * 100}%`, color: '#8D90B8' }], yMin: 0, yMax: 100, height: 140, maxPoints: 200, xLabel: 'training →' });
chartBox.style.position = 'relative';

function resetCnn(newSeed) {
  if (newSeed) seed++;
  cnn = C.makeCNN({ f1: 6, f2: 12, size: 32, seed });
  seen = 0; acc = null; accum = 0; cursor = 0; best = 0; evalList = null;
  if (SPECS) order = rng(seed).shuffle(SPECS.trX.map((_, i) => i));
  accPts.length = 0; accPts.push(100 / 6); chart.set(0, accPts); chart.set(1, accPts.map(() => REC_GOAL * 100));
  sSeen.set('0'); sAcc.set('–'); sAcc.classList.remove('hot');
  if (lastPic) recognise(lastPic.pic, lastPic.info, true);
}
function startTrain() { if (!SPECS) { toast('Loading the recordings…'); return; } trainBtn.classList.remove('beckon'); training = true; trainBtn.textContent = '⏸ Pause'; trainBtn.classList.add('active'); }
function stopTrain() { training = false; burst = null; trainBtn.textContent = '▶ Train'; trainBtn.classList.remove('active'); }
// One training example: usually from the dataset; sometimes one of the learner's clips, shifted a little in time.
const augR = rng(99);
function example() {
  if (mine.length && augR() < Math.min(0.3, 0.06 * mine.length + 0.1)) {
    const m = mine[augR.int(mine.length)], sh = augR.int(7) - 3, x = new Float32Array(1024);
    for (let r = 0; r < 32; r++) for (let t = 0; t < 32; t++) { const s = t - sh; if (s >= 0 && s < 32) x[r * 32 + t] = m.x[r * 32 + s]; }
    return [x, m.y];
  }
  if (cursor >= order.length) { rng(seed + seen).shuffle(order); cursor = 0; }
  const k = order[cursor++]; return [SPECS.trX[k], SPECS.trY[k]];
}
function trainOne() {
  const [x, y] = example(); C.accumulate(cnn, x, y);
  if (++accum >= BATCH) { C.applyAdam(cnn, accum, LR); accum = 0; seen += BATCH; if (seen % EVAL_EVERY === 0 && !evalList) evalStart(); if (burst) { burst.left -= BATCH; if (burst.left <= 0) { const b = burst; burst = null; if (b.stop) { stopTrain(); if (done(1)) recNote.textContent = REC_PAUSED; } afterBurst(); } } }
}
function stepOnce() { if (!SPECS) return; for (let i = 0; i < BATCH; i++) trainOne(); while (accum) trainOne(); evalStart(); sSeen.set(fmtN(seen)); }
let evalList = null, evalPos = 0, evalOk = 0;
function evalStart() { evalList = SPECS.teX; evalPos = 0; evalOk = 0; }
function evalChunk(deadline) {
  if (!evalList) return;
  while (evalPos < evalList.length && performance.now() < deadline) { if (C.guess(cnn, evalList[evalPos]) === SPECS.teY[evalPos]) evalOk++; evalPos++; }
  if (evalPos >= evalList.length) {
    evalList = null; acc = evalOk / SPECS.teX.length;
    accPts.push(acc * 100); chart.set(0, accPts); chart.set(1, accPts.map(() => REC_GOAL * 100));
    sAcc.set(pct(acc));
    if (acc >= REC_GOAL && !sAcc.classList.contains('hot')) { sAcc.classList.add('hot'); toast(`${pct(acc)} on voices it never heard. Now talk to it!`, 3200); if (T.stage() === 1) setTimeout(() => T.show(talkPanel), 4000); }
    if (acc > best + 0.05 && acc < REC_GOAL && seen > 0) toast(`New best: ${pct(acc)} of words labelled right.`, 1600);
    best = Math.max(best, acc);
    recNote.textContent = acc >= REC_GOAL ? 'Trained! Now use Talk to it, just below.' : 'Six words, so random guessing scores about 17%.';
    if (done(1) && !training) recNote.textContent = REC_PAUSED;
    if (lastPic) recognise(lastPic.pic, lastPic.info, true);
  }
}

/* =====================================================================
   Panel 3: talk to it (recognise + teach your own voice)
   ===================================================================== */
const micBtn2 = button('🎙 Turn on the mic', micToggle); micBtns.push(micBtn2);
const listenState = el('p', { class: 'note small', 'aria-live': 'polite' }, 'Mic off.');
const playBtns = WORDS.map((w, c) => el('button', { type: 'button', class: 'wbtn', 'aria-label': `Play a built-in recording of ${w} to the recogniser`, onclick: () => playClip(c, { target: 'p3' }) }, el('span', { 'aria-hidden': 'true' }, EMOJI[w]), w));
const lisCv = picCanvas({ role: 'img', 'aria-label': 'The word picture the recogniser is looking at.' });
const lisCap = el('p', { class: 'cap' }, 'Nothing heard yet');
const pRows = WORDS.map(w => { const f = el('span', { class: 'pf' }), v = el('span', { class: 'pv' }, '–'); const r = el('div', { class: 'prow' }, el('span', { class: 'pl' }, `${EMOJI[w]} ${w}`), el('span', { class: 'pt' }, f), v); r.f = f; r.v = v; return r; });
const verdict = el('p', { class: 'verdict', 'aria-live': 'polite' }, 'Say a word, or play a built-in one.');
const teachBtns = WORDS.map((w, c) => el('button', { type: 'button', class: 'wbtn', 'aria-label': `I said ${w}: add my recording`, onclick: () => teach(c) }, el('span', { 'aria-hidden': 'true' }, EMOJI[w]), w));
const mineBox = el('div', { class: 'mine', 'aria-live': 'polite' }, el('span', { class: 'muted small' }, 'Your recordings appear here.'));
const teachBox = el('div', { class: 'teach' }, el('p', { class: 'teach-head' }, 'What did you say? Tap it to add your recording, then it retrains.'), el('div', { class: 'words', role: 'group', 'aria-label': 'Tell it which word you said' }, teachBtns), mineBox);
teachBox.hidden = true;
const talkPanel = T.main.appendChild(T.gate(1, el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'Talk to it'), el('span', { class: 'pill' }, 'your voice')),
  el('div', { class: 'col' },
    el('div', { class: 'mic-row' }, micBtn2, listenState),
    el('div', { class: 'listen-grid' },
      el('div', { class: 'pic' }, lisCv, lisCap),
      el('div', { class: 'col' }, verdict, el('div', { class: 'pbars' }, pRows))),
    el('p', { class: 'note small' }, 'Or play a built-in voice (people it never trained on):'),
    el('div', { class: 'words', role: 'group', 'aria-label': 'Built-in voices for the recogniser' }, playBtns),
    teachBox))));

let lastPic = null, teachFor = null;
function recognise(pic, info, quiet = false) {
  if (!cnn) return;
  lastPic = { pic, info };
  paintPicture(lisCv, pic);
  const p = softmax(C.forward(cnn, pic).z); let top = 0; for (let i = 1; i < 6; i++) if (p[i] > p[top]) top = i;
  pRows.forEach((r, i) => { r.classList.toggle('top', i === top); r.f.style.width = `${Math.round(p[i] * 100)}%`; r.v.textContent = pct(p[i]); });
  const fromMic = info.source === 'mic';
  lisCap.textContent = fromMic ? `Your word #${micWords}` : info.source === 'demo' ? `Demo: “${WORDS[info.word]}”` : `Built-in voice: “${WORDS[info.word]}”`;
  if (!seen) { verdict.className = 'verdict'; verdict.textContent = `Untrained, so it’s guessing: ${label(top)}? Train it first.`; }
  else if (fromMic) { verdict.className = 'verdict'; verdict.textContent = `I heard: ${label(top)} (${pct(p[top])} sure)`; }
  else { const ok = top === info.word; verdict.className = 'verdict ' + (ok ? 'ok' : 'bad'); verdict.textContent = ok ? `✓ ${label(top)}, ${pct(p[top])} sure` : `✗ It thinks ${label(top)}. It was ${WORDS[info.word]}.`; }
  if (fromMic && !quiet) { teachFor = { x: pic }; teachBox.hidden = false; }
  if (quiet) return;
  if (info.source === 'clip' && seen && acc != null && acc >= REC_GOAL && top === info.word && !done(1)) { toast('It understood a voice it never heard before!', 3400); T.complete(1); }
  else if (info.source === 'clip' && seen && (acc == null || acc < REC_GOAL) && !done(1) && info.target === 'p3') toast(`Train it to ${REC_GOAL * 100}% first (now ${acc == null ? '–' : pct(acc)}).`);
}
let retest = null;
function teach(c) {
  if (!teachFor) return;
  mine.push({ x: teachFor.x, y: c });
  const p = softmax(C.forward(cnn, teachFor.x).z); let top = 0; for (let i = 1; i < 6; i++) if (p[i] > p[top]) top = i;
  retest = { x: teachFor.x, y: c, before: p[c] };
  teachFor = null;
  sMine.set(String(mine.length));
  const cv = picCanvas({ 'aria-hidden': 'true' }); paintPicture(cv, mine[mine.length - 1].x);
  if (mine.length === 1) mineBox.replaceChildren();
  mineBox.append(el('span', { class: 'chip' }, cv, label(c)));
  if (!SPECS) return;
  const completing = acc != null && acc >= REC_GOAL && !done(1);
  if (!completing) toast(top === c ? `Right! Added your “${WORDS[c]}”. Retraining…` : `Added your “${WORDS[c]}”. Retraining with your voice…`, 2600);
  // A short retrain on the new clip; if this completes the mission, training stops when the retrain ends.
  burst = { left: 640, stop: !training || completing }; if (!training) { training = true; trainBtn.classList.remove('beckon'); trainBtn.textContent = '⏸ Pause'; trainBtn.classList.add('active'); }
  verdict.className = 'verdict'; verdict.textContent = `Retraining with your ${mine.length} clip${mine.length > 1 ? 's' : ''}…`;
  if (completing) { toast(top === c ? 'It understood you! Your clip is added too.' : `It misheard, so your “${WORDS[c]}” goes into training.`, 3400); T.complete(1); }
}
function afterBurst() {
  if (!retest) return;
  const p = softmax(C.forward(cnn, retest.x).z), now = p[retest.y];
  let top = 0; for (let i = 1; i < 6; i++) if (p[i] > p[top]) top = i;
  verdict.className = 'verdict ' + (top === retest.y ? 'ok' : 'bad');
  verdict.textContent = `After retraining, your “${WORDS[retest.y]}”: ${pct(retest.before)} → ${pct(now)} sure.`;
  if (now > retest.before + 0.05) toast(`Adapted to your voice: ${pct(retest.before)} → ${pct(now)}`, 3000);
  retest = null;
}

/* =====================================================================
   Panels 4–5: folk tunes, one next note at a time
   ===================================================================== */
const { train: TTRAIN, held: THELD } = M.split();
const TEX = M.examplesOf(TTRAIN), THEX = M.examplesOf(THELD);
const SIX = 60 / 116 / 6;                 // one sixteenth at 116 dotted-quarter beats per minute
const HOME_HZ = 293.66;                   // home note = D
const PMIN = -13, PMAX = 24;
let tnet, tr, tseed = 1, tTraining = false, tSpeed = 0, tHit = null, tBest = 0, tEvalPos = 0, tEval = { hit: 0 }, tEvalDirty = true;
const tPts = [];
const sNotes = stat('Notes studied', '0'), sTHit = stat('Hit rate', '–'), sTunes = stat('Jigs to learn', String(TTRAIN.length));
sTHit.title = `How often its top guess is the real next note, in ${THELD.length} jigs it never studied.`;
const tTrainBtn = button('▶ Train', () => (tTraining ? tStop() : tStart()));
const tStepBtn = button('Step', () => { tStop(); tTrain(1); }, 'ghost');
const tResetBtn = button('Reset', () => { tStop(); tReset(); tTrainBtn.classList.add('beckon'); toast('Fresh model: it knows no tunes. Press ▶ Train.'); }, 'ghost');
tTrainBtn.classList.add('beckon');
const tSpeedSeg = seg(['×1', '×5', 'Max'], i => { tSpeed = i; }, 0); tSpeedSeg.setAttribute('aria-label', 'Training speed');
const QW = 380, QH = 150;
const quizCv = makeCanvas(QW, QH, { role: 'img', 'aria-label': 'Quiz: the last notes of a real jig as bars on a piano roll, and the model’s top three guesses for the next note.' });
const quizNote = el('p', { class: 'roll-cap', 'aria-live': 'off' });
const tChartBox = el('div');
T.main.append(T.gate(2, el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'Learn the jigs'), el('span', { class: 'pill' }, `${M.ALL.length} folk jigs · ${fmtN(TEX.length + THEX.length)} notes`)),
  el('div', { class: 'grid-2' },
    el('div', { class: 'col' },
      el('div', { class: 'stage' }, quizCv), quizNote,
      el('p', { class: 'note small' }, 'Just like Level 7’s letters: it sees the last 6 notes (and where the bar is up to) and guesses the next one. The green “home” band is the tune’s home note, where jigs like to start and end.')),
    el('div', { class: 'col' },
      el('div', { class: 'stat-row three' }, sNotes, sTHit, sTunes),
      el('div', { class: 'controls' }, tTrainBtn, tStepBtn, tResetBtn),
      el('div', { class: 'speed' }, 'Speed', tSpeedSeg),
      el('div', { class: 'chart-head' }, el('h3', {}, 'Next notes guessed right'), el('span', { class: 'muted small' }, `jigs it never studied · goal ${TUNE_GOAL * 100}%`)),
      tChartBox)))));
const tChart = new LineChart(tChartBox, { series: [{ name: 'hit rate % (higher is better)', color: getAccent() }, { name: `goal ${TUNE_GOAL * 100}%`, color: '#8D90B8' }], yMin: 0, yMax: 40, height: 130, maxPoints: 200, xLabel: 'training →' });

function tReset() {
  tnet = M.makeModel(tseed++); tr = M.makeTrainer(tnet, TEX, tseed, { lr: 0.003, batch: 32 });
  tHit = null; tEvalPos = 0; tEvalDirty = true; tPts.length = 0; tChart.reset();
  sNotes.set('0'); sTHit.set('–'); sTHit.classList.remove('hot'); tBest = 0; newQuiz(); paintChecks();
}
function tStart() { tTrainBtn.classList.remove('beckon'); tTraining = true; tTrainBtn.textContent = '⏸ Pause'; tTrainBtn.classList.add('active'); }
function tStop() { tTraining = false; tTrainBtn.textContent = '▶ Train'; tTrainBtn.classList.remove('active'); }
function tTrain(n) { for (let i = 0; i < n; i++) M.trainBatch(tr); tEvalDirty = true; sNotes.set(fmtN(tr.seen)); }
function tEvalChunk(deadline) {
  if (!tEvalDirty && tEvalPos === 0) return;
  if (tEvalPos === 0) { tEval = { hit: 0 }; tEvalDirty = false; }
  while (tEvalPos < THEX.length && performance.now() < deadline) {
    const end = Math.min(THEX.length, tEvalPos + 80); tEval.hit += M.evaluate(tnet, THEX.slice(tEvalPos, end)).hit * (end - tEvalPos); tEvalPos = end;
  }
  if (tEvalPos >= THEX.length) {
    tEvalPos = 0; tHit = tEval.hit / THEX.length; sTHit.set(pct(tHit));
    tPts.push(tHit * 100); tChart.set(0, tPts); tChart.set(1, tPts.map(() => TUNE_GOAL * 100));
    if (tHit >= TUNE_GOAL && !sTHit.classList.contains('hot')) { sTHit.classList.add('hot'); toast(`${pct(tHit)} of next notes guessed in jigs it never heard. Make a tune!`, 3200); }
    else if (tHit > tBest + 0.04 && tr.seen > 0 && tHit < TUNE_GOAL) toast(`New best: ${pct(tHit)} of next notes.`, 1500);
    tBest = Math.max(tBest, tHit); paintChecks();
  }
}

/* ---------- Piano roll drawing ---------- */
// Pitch range shown: the notes' own range plus a little room (always including the home note).
function rollGeom(W, H, ps = [], pad = 2, home = true) {
  const v = ps.filter(p => p != null); let lo = Math.min(...(home ? [0] : []), ...v) - pad, hi = Math.max(...(home ? [12] : []), ...v) + pad;
  if (hi - lo < 10) { const m = (hi + lo) / 2; lo = Math.floor(m - 5); hi = Math.ceil(m + 5); }
  lo = Math.max(PMIN, lo); hi = Math.min(PMAX, hi);
  return { x0: 36, x1: W - 6, y0: 8, y1: H - 14, pmin: lo, pmax: hi, rows: hi - lo + 1 };
}
const yOf = (g, p) => g.y0 + (g.pmax - p) / g.rows * (g.y1 - g.y0);
function rollFrame(cv, W, H, g, t0, t1, bars = true) {
  const c = cv.ctx; c.clearRect(0, 0, W, H); c.fillStyle = '#0a0c1c'; c.fillRect(0, 0, W, H);
  c.font = '700 12px "Nunito Sans", Arial, sans-serif'; c.textBaseline = 'middle';
  for (const p of [-12, 0, 12, 24]) {
    if (p < g.pmin || p > g.pmax) continue;
    const y = yOf(g, p) + (g.y1 - g.y0) / g.rows / 2;
    c.fillStyle = 'rgba(94,230,201,.10)'; c.fillRect(g.x0, y - (g.y1 - g.y0) / g.rows / 2, g.x1 - g.x0, (g.y1 - g.y0) / g.rows);
    c.fillStyle = '#5EE6C9'; c.fillText('home', 2, y);
  }
  if (bars) {
    c.strokeStyle = 'rgba(255,255,255,.12)'; c.lineWidth = 1;
    for (let t = Math.ceil(t0 / M.BAR) * M.BAR; t <= t1; t += M.BAR) { const x = g.x0 + (t - t0) / (t1 - t0) * (g.x1 - g.x0); c.beginPath(); c.moveTo(x, g.y0); c.lineTo(x, g.y1); c.stroke(); }
  }
}
function noteBox(c, g, t0, t1, n, fill, alpha = 1) {
  const x = g.x0 + (n.t - t0) / (t1 - t0) * (g.x1 - g.x0), w = n.len / (t1 - t0) * (g.x1 - g.x0) - 1.5;
  const h = Math.max(4, (g.y1 - g.y0) / g.rows), y = yOf(g, Math.max(g.pmin, Math.min(g.pmax, n.p)));
  c.globalAlpha = alpha; c.fillStyle = fill; c.beginPath(); c.roundRect ? c.roundRect(x, y, Math.max(2, w), h, 2) : c.rect(x, y, Math.max(2, w), h); c.fill(); c.globalAlpha = 1;
  return { x, y, w, h };
}

/* ---------- Quiz strip: hidden next note of a real jig ---------- */
const quizR = rng(8);
let quiz = null;
function newQuiz() {
  const tune = THELD[quizR.int(THELD.length)], i = 6 + quizR.int(Math.max(1, tune.notes.length - 7));
  const notes = []; let t = 0;
  const start = Math.max(0, i - 6);
  for (let j = start; j <= i; j++) { const [p, len] = M.NOTES[tune.notes[j].k]; notes.push({ p, len, t, k: tune.notes[j].k }); t += len; }
  const ctx = []; for (let j = i - M.CTX; j < i; j++) ctx.push(j >= 0 ? tune.notes[j].k : -1);
  quiz = { tune, notes, ctx, pos: tune.notes[i].pos, ans: tune.notes[i].k, phase: 0, t: 0 };
  paintQuiz();
}
function paintQuiz() {
  const q = quiz, span = q.notes[q.notes.length - 1].t + 13, c = quizCv.ctx;
  const p = M.nextProbs(tnet, q.ctx, q.pos, 1), top = p.map((v, k) => [v, k]).sort((a, b) => b[0] - a[0]).slice(0, 3);
  const g = rollGeom(QW, QH, [...q.notes.map(n => n.p), ...top.map(([, k]) => M.NOTES[k][0])], 1, false);
  rollFrame(quizCv, QW, QH, g, 0, span, false);
  const last = q.notes[q.notes.length - 1];
  q.notes.slice(0, -1).forEach(n => { if (n.p != null) noteBox(c, g, 0, span, n, '#C9CBE0'); });
  top.forEach(([v, k], j) => {
    const [pp] = M.NOTES[k]; if (pp == null) return;
    const b = noteBox(c, g, 0, span, { p: pp, len: 3, t: last.t }, j ? '#6FB7FF' : getAccent(), 0.35 + 0.65 * Math.min(1, v * 2));
    c.fillStyle = j ? '#6FB7FF' : getAccent(); c.font = '700 12px "JetBrains Mono", monospace'; c.fillText(pct(v), b.x + b.w + 4 + j * 38, b.y + b.h / 2);
  });
  if (q.phase === 1 && last.p != null) {
    const b = noteBox(c, g, 0, span, last, 'rgba(0,0,0,0)');
    c.strokeStyle = q.ok ? '#5EE6C9' : '#FF6F91'; c.lineWidth = 2; c.strokeRect(b.x - 1, b.y - 1, Math.max(4, b.w) + 2, b.h + 2);
  }
  c.fillStyle = '#8D90B8'; c.font = '700 12px "Nunito Sans", Arial, sans-serif'; c.fillText('?', g.x0 + (last.t + 1) / span * (g.x1 - g.x0), QH - 6);
  q.ok = top[0][1] === q.ans;
  const ans = M.NOTES[q.ans];
  quizNote.textContent = q.phase ? (q.ok ? `✓ Right! The jig “${q.tune.title}” goes there next.` : `✗ The real note is the outlined one${ans[0] == null ? ' (a rest)' : ''}. That nudges the weights.`) : `Grey: the last notes of “${q.tune.title}”. Coloured: its top 3 guesses.${tr.seen ? '' : ' Press ▶ Train to start.'}`;
}
function tickQuiz(dt) {
  if (!quiz || !tTraining) return; quiz.t += dt; // the quiz strip only moves while the jigs train
  const per = reduced ? 2.2 : 1.4;
  if (quiz.phase === 0 && quiz.t > per * 0.55) { quiz.phase = 1; paintQuiz(); }
  else if (quiz.t > per) newQuiz();
}

/* ---------- Panel 5: make a tune ---------- */
// Phones get a smaller, taller logical canvas so 8 bars of notes still read as bars, not specks.
const NARROW = Math.min(innerWidth, screen.width || innerWidth) < 600;
const RW = NARROW ? 300 : 380, RH = NARROW ? 260 : 200;
const rollCv = makeCanvas(RW, RH, { role: 'img', 'aria-label': 'Piano roll of the tune: time left to right over 8 bars, pitch bottom to top. The green band is the home note.' });
const tempS = slider({ label: 'Temperature', min: 0.1, max: 2.5, step: 0.05, value: 0.8, format: v => `${v.toFixed(2)} · ${zoneName(v)}`, oninput: () => paintZone() });
const zoneNote = el('p', { class: 'temp-zone', 'aria-live': 'polite' });
const makeBtn = button('🎵 Make a tune', () => makeTune());
const realBtn = button('▶ Play a real jig', () => playReal(), 'ghost');
const stopBtn = button('■ Stop', () => stopTune(), 'ghost'); stopBtn.disabled = true;
const rollCap = el('p', { class: 'roll-cap', 'aria-live': 'polite' }, 'A real jig is shown. Press Make a tune to hear the model’s own.');
const checks = { trained: el('li', {}, `Model guesses ${TUNE_GOAL * 100}% of next notes`), low: el('li', {}, `A tune at temperature ≤ ${LOW_T}`), high: el('li', {}, `A tune at temperature ≥ ${HIGH_T}`) };
T.main.append(T.gate(2, el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'Make a tune'), el('span', { class: 'pill' }, 'one note at a time')),
  el('div', { class: 'grid-2' },
    el('div', { class: 'col' }, el('div', { class: 'stage roll-wrap' }, rollCv), rollCap),
    el('div', { class: 'col' },
      el('div', { class: 'controls' }, makeBtn, realBtn, stopBtn),
      tempS, zoneNote,
      el('ul', { class: 'checks', 'aria-label': 'Mission checklist' }, Object.values(checks)))))));
T.main.append(el('p', { class: 'credit' }, 'Voices: 1,500 one-second clips of “bed”, “bird”, “cat”, “dog”, “house” and “tree” from Google’s Speech Commands dataset (Warden 2018, CC BY 4.0), each turned into a 32×32 picture by this page’s own code. Tunes: 210 jigs from the Nottingham Music Database (traditional folk tunes written in ABC, a plain-text music notation, cleaned by Jukedeck). Both models train in your browser; nothing you say leaves your device.'));

function zoneName(v) { return v <= LOW_T ? 'safe' : v >= HIGH_T ? 'wild' : v <= 1.15 ? 'as learned' : 'adventurous'; }
function paintZone() {
  const v = tempS.value;
  zoneNote.textContent = v <= LOW_T ? 'Safe: the favourite next note wins almost every time. Expect repeats.' : v >= HIGH_T ? 'Wild: unlikely notes get a real chance. Expect surprises.' : 'Middle: notes picked roughly as often as the jigs use them.';
}
let tune = null, tuneTitle = '', tuneStart = 0, tuneVoices = [], made = { low: false, high: false };
function makeTune() {
  const temp = tempS.value;
  const notes = M.compose(tnet, temp, rng((Date.now() ^ 0x5bd1e995) >>> 0));
  const d = M.describe(notes);
  const trained = tHit != null && tHit >= TUNE_GOAL;
  playTune(notes, `Made up at temperature ${temp.toFixed(2)}`);
  let msg = `${notes.length} notes, ${d.distinct} different pitches, ${pct(d.inKey)} in the home key${d.leaps ? `, ${d.leaps} giant leap${d.leaps > 1 ? 's' : ''}` : ''}${d.homeEnd ? ', ends at home' : ''}.`;
  if (!tr.seen) msg = `Untrained: random notes. ${msg} Train it first!`;
  else if (!trained) msg += ` Still learning (${tHit == null ? '–' : pct(tHit)} of ${TUNE_GOAL * 100}%).`;
  rollCap.textContent = msg;
  if (trained) {
    if (temp <= LOW_T && !made.low) { made.low = true; toast('Safe tune: hear how it loops on favourite phrases.', 2600); }
    if (temp >= HIGH_T && !made.high) { made.high = true; toast('Wild tune: more surprising jumps and odd notes.', 2600); }
    paintChecks();
    // Final mission: let the tune play to its end before completing (owner request), so the level-complete
    // celebration doesn't talk over it. Stopping the tune early completes it at once.
    if (made.low && made.high && !done(2)) afterTune(() => { if (!done(2)) { toast('Two tunes nobody ever wrote, from one next-note model!', 3400); T.complete(2); } });
  }
}
function playReal() {
  const t = THELD[quizR.int(THELD.length)];
  playTune(M.excerpt(t), `Real jig: “${t.title}”`);
  rollCap.textContent = `A real jig the model never studied: “${t.title}” (first 8 bars).`;
}
function playTune(notes, title) {
  ensureAC(); const pending = tuneEndFn; tuneEndFn = null; stopTune();   // a new tune carries a pending completion over
  tune = notes; tuneTitle = title; tuneStart = ac.currentTime + 0.08; stopBtn.disabled = false;
  for (const n of notes) {
    if (n.p == null) continue;
    const t = tuneStart + n.t * SIX, d = n.len * SIX, f = HOME_HZ * 2 ** (n.p / 12);
    const o = ac.createOscillator(), o2 = ac.createOscillator(), g = ac.createGain();
    o.type = 'triangle'; o.frequency.value = f; o2.type = 'sine'; o2.frequency.value = f * 2;
    const g2 = ac.createGain(); g2.gain.value = 0.25;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.32, t + 0.01); g.gain.exponentialRampToValueAtTime(0.12, t + Math.max(0.03, d * 0.8)); g.gain.exponentialRampToValueAtTime(0.0005, t + d + 0.06);
    o.connect(g); o2.connect(g2); g2.connect(g); g.connect(master);
    o.start(t); o2.start(t); o.stop(t + d + 0.08); o2.stop(t + d + 0.08);
    tuneVoices.push(o, o2);
  }
  if (pending) afterTune(pending);
}
let tuneEndT = null, tuneEndFn = null;
function afterTune(fn) {
  tuneEndFn = fn; clearTimeout(tuneEndT);
  const end = tune && !tune.stopped ? Math.max(0, ...tune.map(n => n.t + n.len)) * SIX + 0.4 : 0;
  const left = ac && tune && !tune.stopped ? Math.max(0, tuneStart + end - ac.currentTime) : 0;
  tuneEndT = setTimeout(fireTuneEnd, left * 1000);
}
function fireTuneEnd() { clearTimeout(tuneEndT); const fn = tuneEndFn; tuneEndFn = null; fn?.(); }
function stopTune() {
  if (tuneEndFn) fireTuneEnd();   // stopped (or replaced) before its end: the mission still counts
  for (const o of tuneVoices) { try { o.stop(); } catch {} }
  tuneVoices = []; if (tune) { tune.stopped = true; } stopBtn.disabled = true;
}
function drawRoll() {
  const g = rollGeom(RW, RH, tune ? tune.map(n => n.p) : []), span = 8 * M.BAR, c = rollCv.ctx;
  rollFrame(rollCv, RW, RH, g, 0, span);
  if (!tune) return;
  const now = ac && !tune.stopped ? (ac.currentTime - tuneStart) / SIX : span + 1;
  const ac2 = getAccent();
  for (const n of tune) {
    if (n.p == null) continue;
    const on = now >= n.t && now < n.t + n.len;
    noteBox(c, g, 0, span, n, on ? '#FFF6E0' : n.t <= now ? ac2 : 'rgba(201,203,224,.18)');
  }
  if (now >= 0 && now <= span) { const x = g.x0 + now / span * (g.x1 - g.x0); c.strokeStyle = '#F6F1E7'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(x, 4); c.lineTo(x, RH - 4); c.stroke(); }
  else if (now > span && stopBtn.disabled === false && !tune.stopped) { stopBtn.disabled = true; }
  c.fillStyle = '#8D90B8'; c.font = '700 12px "Nunito Sans", Arial, sans-serif'; c.fillText(tuneTitle, g.x0 + 4, RH - 6);
}
function paintChecks() {
  checks.trained.classList.toggle('ok', tHit != null && tHit >= TUNE_GOAL);
  checks.low.classList.toggle('ok', made.low); checks.high.classList.toggle('ok', made.high);
}

/* =====================================================================
   Main loop
   ===================================================================== */
const loop = new Loop(dt => {
  const t0 = performance.now();
  tickDemo(dt); pump(); drawWaterfall();
  if (training && cnn && SPECS) {
    const deadline = t0 + 9;
    while (performance.now() < deadline) trainOne();
    sSeen.set(fmtN(seen));
  }
  if (cnn && SPECS) evalChunk(performance.now() + 3);
  if (tTraining) {
    if (tSpeed === 2) { const dl = performance.now() + 6; while (performance.now() < dl) tTrain(1); }
    else { tr.acc = (tr.acc || 0) + dt * (tSpeed ? 200 : 40); const n = Math.floor(tr.acc); tr.acc -= n; if (n) tTrain(n); }
  }
  tEvalChunk(performance.now() + 2);
  tickQuiz(dt);
  drawRoll();
});
document.addEventListener('visibilitychange', () => { if (document.hidden) loop.stop(); else { clock0 = performance.now(); clockBase = wTotal; loop.start(); } });

tReset();
tune = M.excerpt(THELD[0]); tune.stopped = true; tuneTitle = `Real jig: “${THELD[0].title}”`;
paintZone(); paintMic();
loop.start();
clipsReady.then(() => { wfLoading.remove(); }).catch(() => { wfLoading.textContent = 'Could not load the voices. Try reloading.'; });
specsReady.then(() => { recLoading.remove(); resetCnn(false); }).catch(() => { recLoading.textContent = 'Could not load the recordings. Try reloading.'; });

// When a mission completes, what is running pauses so the finished state stays on screen (owner request):
// the mic and the scrolling spectrogram, and whichever network is training. A tune just made plays to its end
// (hearing it is the result). The talk panel still scrolls into view 4 s after the test score hits the goal.
T.onComplete(i => {
  const was = [];
  if (micStream) { micOff(); was.push('mic'); }
  wfHold = true; level = 0;
  if (training && burst) { burst.stop = true; was.push('retrain'); }   // a retrain on your clip finishes, then stops
  else if (training) { stopTrain(); was.push('training'); }
  if (tTraining) { tStop(); was.push('training'); }
  const note = `Mission done. ${was.includes('retrain') ? 'Training pauses once it has learned your clip,' : was.includes('training') ? 'Training is paused' : 'Paused'} so you can see the result.`;
  if (i === 0) say.textContent = `${note} ${micFailed ? 'Tap a word' : 'Tap a word or turn on the mic'} to carry on.`;
  else if (i === 1) recNote.textContent = was.includes('retrain') ? note : REC_PAUSED;
  else rollCap.textContent += ` ${note}`;
});

// Each later mission waits for its ▶ Train: nothing trains on its own; beckon the button when the mission appears.
T.onStage(s => {
  if (s === 1 && !training) { beckon(trainBtn); recNote.textContent = 'Press ▶ Train to start. Six words, so random guessing scores about 17%.'; }
  if (s === 2 && !tTraining) beckon(tTrainBtn);
});

// Harmless test hook for automated checks.
window.__audio = {
  get acc() { return acc; }, get seen() { return seen; }, get tHit() { return tHit; }, get training() { return training; }, get tTraining() { return tTraining; }, get wfHold() { return wfHold; }, get tseen() { return tr.seen; }, get mic() { return !!micStream; }, get micWords() { return micWords; },
  get mine() { return mine.length; }, get level() { return level; }, get mode() { return mode; },
  playClip, teach, recognise: () => lastPic, makeTune, tuneSecs: () => (tune ? +(Math.max(0, ...tune.map(n => n.t + n.len)) * SIX).toFixed(1) : null), setTemp: v => { tempS.value = v; paintZone(); },
};
