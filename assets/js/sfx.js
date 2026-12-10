// Sound effects for the whole site, synthesised with the Web Audio API (no audio files).
// One global on/off setting, stored in localStorage, shared by every page and kept in sync across open tabs.
//   play('click' | 'slide' | 'on' | 'off' | 'appear' | 'complete' | 'level' | 'armed' | 'reset', opts)
//   soundToggle() -> a 🔊/🔇 button that flips the global setting.
// Clicks on buttons, slider releases and switch flips are wired up once, globally, by installSfx().

const KEY = 'neural-arcade-sound';
const listeners = new Set();
let ctx = null, master = null;

export const soundOn = () => { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } };
export function setSound(on) {
  try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* private mode: still works for this page */ }
  listeners.forEach(fn => fn(on));
}
window.addEventListener('storage', e => { if (e.key === KEY) listeners.forEach(fn => fn(soundOn())); });

function audio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
    ctx = new AC(); master = ctx.createGain(); master.gain.value = 0.55; master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

// One short note: frequency (Hz, or [from, to] for a glide), start offset, length, wave, peak volume.
function note(f, { at = 0, len = 0.12, type = 'triangle', vol = 0.12 } = {}) {
  const a = audio(); if (!a) return;
  const t = a.currentTime + at, o = a.createOscillator(), g = a.createGain();
  o.type = type;
  if (Array.isArray(f)) { o.frequency.setValueAtTime(f[0], t); o.frequency.exponentialRampToValueAtTime(f[1], t + len); }
  else o.frequency.setValueAtTime(f, t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + len + 0.02);
}

const C5 = 523.25, E5 = 659.25, G5 = 783.99, C6 = 1046.5, E6 = 1318.5, G6 = 1568;
const SOUNDS = {
  click: () => note([1400, 900], { len: 0.045, type: 'sine', vol: 0.07 }),
  // slider release: pitch follows where the thumb ended up (t from 0 to 1)
  slide: ({ t = 0.5 } = {}) => note(380 + 520 * t, { len: 0.07, type: 'triangle', vol: 0.08 }),
  on: () => { note(660, { len: 0.06, type: 'sine', vol: 0.07 }); note(990, { at: 0.05, len: 0.07, type: 'sine', vol: 0.07 }); },
  off: () => { note(990, { len: 0.06, type: 'sine', vol: 0.06 }); note(620, { at: 0.05, len: 0.07, type: 'sine', vol: 0.06 }); },
  appear: () => [C6, E6, G6].forEach((f, i) => note(f, { at: i * 0.06, len: 0.18, type: 'sine', vol: 0.05 })),
  complete: () => { note(G5, { len: 0.16, vol: 0.12 }); note(C6, { at: 0.1, len: 0.34, vol: 0.12 }); },
  level: () => {
    [C5, E5, G5, C6].forEach((f, i) => note(f, { at: i * 0.09, len: 0.22, vol: 0.12 }));
    [C5, E5, G5, C6].forEach(f => note(f, { at: 0.4, len: 0.9, type: 'sine', vol: 0.06 }));
  },
  armed: () => note([300, 240], { len: 0.12, type: 'square', vol: 0.03 }),
  reset: () => note([700, 180], { len: 0.28, type: 'triangle', vol: 0.09 }),
};

export function play(name, opts) {
  if (!soundOn() || !SOUNDS[name]) return;
  try { SOUNDS[name](opts); } catch { /* audio is a nicety; never break the page */ }
}

export function soundToggle() {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'btn small ghost sound-toggle'; b.dataset.sfx = 'none';
  const paint = on => { b.textContent = on ? '🔊' : '🔇'; b.setAttribute('aria-pressed', String(on)); b.setAttribute('aria-label', on ? 'Sound on. Tap to mute' : 'Sound off. Tap to turn on'); b.title = on ? 'Sound on' : 'Sound off'; };
  paint(soundOn()); listeners.add(paint);
  b.addEventListener('click', () => { const on = !soundOn(); setSound(on); if (on) play('on'); });
  return b;
}

let installed = false;
export function installSfx() {
  if (installed) return; installed = true;
  // Buttons and button-like links. A control can opt out (data-sfx="none") or choose its own sound (data-sfx="reset").
  document.addEventListener('click', e => {
    const b = e.target.closest('button, a.btn, [role="button"], a.level, summary');
    if (!b || b.disabled || b.dataset.sfx === 'none' || b.closest('[data-sfx="none"]')) return;
    play(b.dataset.sfx || 'click');
  }, true);
  // Sliders: on release (the 'change' event), not while dragging. Switches: on/off.
  document.addEventListener('change', e => {
    const i = e.target;
    if (!(i instanceof HTMLInputElement) || i.closest('[data-sfx="none"]')) return;
    if (i.type === 'range') { const lo = +i.min || 0, hi = +i.max || 100; play('slide', { t: hi > lo ? (+i.value - lo) / (hi - lo) : 0.5 }); }
    else if (i.type === 'checkbox' || i.type === 'radio') play(i.checked ? 'on' : 'off');
  }, true);
  // Browsers start audio only after a tap: wake the audio engine on the first one so later sounds are instant.
  const wake = () => { if (soundOn()) audio(); };
  document.addEventListener('pointerdown', wake, { once: true, capture: true });
  document.addEventListener('keydown', wake, { once: true, capture: true });
}
