// Level 23: How general is it? Earlier models are tested outside their task.
// (1) the doodle network is shown photographs and the Pong neuron is plugged into Snake: both fail;
// (2) a grid of models × tasks is nearly blank, and general AI = one system filling a whole row;
// (3) a human-level line per task, and superintelligence = one system above it in every column.
import { tutorialPage, el, button, stat, seg, toggle, makeCanvas, Loop, toast, beckon, unbeckon } from '../../assets/js/arcade.js';
import { drawDoodle, CATEGORIES, EMOJI } from '../../assets/js/doodles.js';
import * as R from '../04-doodles/recog.js';
import * as S from '../08-snake-rl/snake.js';
import { loadNet } from '../12-drawn-clues/clues.js';
import * as G from './general.js';

const T = tutorialPage(23, {
  intro: 'Every model so far is brilliant at one thing. What happens when we hand it something else?',
  setup: {
    why: 'You often hear about <b>AGI</b> (artificial general intelligence) and <b>superintelligence</b>. This level gives those words a clear meaning, using the models you built. Each one was trained for one task, which makes it <b>narrow</b>.',
    steps: [
      ['Wrong job.', 'Level 1’s Pong neuron tries to play Snake, and Level 4’s doodle network looks at real photos. Neither was trained for this.'],
      ['Fill in the grid.', 'Each row is one model, each column a task. You test which model can do which task. A general AI would fill a whole row.'],
      ['Compare with people.', 'A dashed line in each column marks roughly how well people do. Superintelligence would mean one system above that line in every column.'],
    ],
    note: 'In short: all of today’s models are narrow. General means one system that learns any task; super means beating people at all of them.',
  },
  missions: [
    { concept: 'Narrow AI', title: 'Out of its depth',
      html: '<p>Narrow AI is good at one task and lost outside it. The doodle network has only seen white lines on black, and the Pong neuron only knows “up” or “down”.</p>',
      try: 'Press ▶ Play and let the Pong neuron finish 3 Snake games. Then tap 3 photos.' },
    { concept: 'AGI', title: 'Fill a whole row',
      html: '<p>Each row is one model, each column a task. Artificial general intelligence (AGI) means one system that can do the whole row, the way you can.</p>',
      try: 'Tap 3 model names in the grid, like 🏓 Pong, to test each one on every task.' },
    { concept: 'Superintelligence', title: 'Above the line, everywhere',
      html: '<p>The dashed line in each column is roughly human level. Superintelligence means one system above that line in every single column.</p>',
      try: 'Tap How well? above the grid, then turn on 🧩 Glue all 11 models into one.' },
  ],
});
const done = i => T.missions[i].classList.contains('done');
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const ACC = css('--accent') || '#6FB7FF', MINT = '#5EE6C9', PINK = '#FF6F91', INK = '#F6F1E7', GREY = '#8D90B8';
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const pct = v => `${Math.round(v * 100)}%`;
const word = c => `${EMOJI[CATEGORIES[c]]} ${CATEGORIES[c]}`;

/* =====================================================================
   Panel 1: the Pong neuron plays Snake
   ===================================================================== */
const pw = G.trainedPong();             // Level 1's neuron, trained exactly as in Level 1 (≈ +8.0, +5.8, +0.3)
const CS = 25, SW = S.N * CS;
const board = makeCanvas(SW, SW, { role: 'img', 'aria-label': 'Snake board. The snake is steered by the Pong neuron, which can only say up or down.' });
const boardOv = el('div', { class: 'overlay', 'aria-live': 'polite' });
const sGames = stat('Games', '0'), sFood = stat('Food, total', '0'), sMoves = stat('Moves/game', '–');
const arrow = el('span', { class: 'arrow', 'aria-hidden': 'true' }, '↑'), sayTxt = el('span', {}, 'The neuron says: up');
const wireOffset = el('b', {}, '–');
const pongCap = el('p', { class: 'cap', 'aria-live': 'polite' }, 'In Pong this neuron returns 45% of balls, as well as the perfect player it copied. Press ▶ Play to let it steer a snake.');
const pauseBtn = button('▶ Play', () => {
  snakeOn = !snakeOn; pongCap.querySelector('.paused-note')?.remove(); pauseBtn.textContent = snakeOn ? '⏸ Pause' : '▶ Play';
  if (!snakeStarted) { snakeStarted = true; pauseBtn.classList.remove('beckon'); boardOv.textContent = ''; pongCap.textContent = 'In Pong this neuron returns 45% of balls, as well as the perfect player it copied. Now it steers a snake…'; }
}, 'ghost');
pauseBtn.classList.add('beckon'); // nothing plays until the learner presses ▶ Play
const fastBtn = button('⏩ Faster', () => { fast = !fast; fastBtn.classList.toggle('active', fast); fastBtn.setAttribute('aria-pressed', String(fast)); }, 'ghost');
fastBtn.setAttribute('aria-pressed', 'false');
T.main.append(el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'Level 1’s Pong neuron plays Snake'), el('span', { class: 'pill' }, 'same 3 sliders')),
  el('div', { class: 'grid-a' },
    el('div', { class: 'col' }, el('div', { class: 'stage sq' }, board, boardOv), el('div', { class: 'stat-row three' }, sGames, sFood, sMoves)),
    el('div', { class: 'col' },
      el('div', { class: 'say' }, arrow, sayTxt),
      el('p', { class: 'note small' }, 'How the neuron is wired into Snake. Top two: what the snake sees, fed into the neuron’s inputs. Bottom two: its paddle output, turned into snake moves.'),
      el('div', { class: 'wires', role: 'list', 'aria-label': 'How the Pong neuron is wired into Snake' },
        el('div', { class: 'wire', role: 'listitem' }, el('span', {}, 'Food above or below the head'), el('span', {}, '→'), el('span', {}, 'ball offset ', wireOffset)),
        el('div', { class: 'wire dead', role: 'listitem' }, el('span', {}, 'Food never moves'), el('span', {}, '→'), el('span', {}, 'ball speed ', el('b', {}, '0'))),
        el('div', { class: 'wire', role: 'listitem' }, el('span', {}, 'Paddle up / down'), el('span', {}, '→'), el('span', {}, 'snake ', el('b', {}, 'up / down'))),
        el('div', { class: 'wire dead', role: 'listitem' }, el('span', {}, 'Nothing'), el('span', {}, '→'), el('span', {}, 'turn ', el('b', {}, 'left / right')))),
      pongCap, el('div', { class: 'controls' }, pauseBtn, fastBtn)))));

let snakeOn = false, snakeStarted = false, fast = false, sg = null, sT = 0, sWait = 0, games = 0, foodAll = 0, movesAll = 0, curMoves = 0, seed = 1;
function newSnake() { sg = S.makeGame(1, 100 + seed++); curMoves = 0; sWait = 0; boardOv.textContent = ''; }
function stepSnake(dt) {
  if (!snakeOn) return;
  if (S.over(sg)) { sWait += dt; if (sWait > (fast ? 0.3 : 1.1)) newSnake(); return; }
  sT += dt; const rate = fast ? 30 : 6;
  while (sT > 1 / rate && !S.over(sg)) {
    sT -= 1 / rate;
    const res = G.pongSnakeStep(pw, sg);
    if (!res.died) curMoves++;
    if (res.ate) toast('It ate one! The food happened to be straight above or below.', 2600);
    if (S.over(sg)) {
      games++; foodAll += sg.snakes[0].score; movesAll += curMoves;
      boardOv.textContent = res.why === 'wall' ? '💥 Hit the wall' : res.why === 'itself' ? '💥 Bit itself' : '💥 Out';
      sGames.set(String(games)); sFood.set(String(foodAll)); sMoves.set((movesAll / games).toFixed(1));
      sFood.classList.toggle('warn', foodAll === 0);
      pongCap.innerHTML = `In Pong this neuron returns <b>45%</b> of balls, as well as the perfect player. In Snake: <b>${foodAll} food in ${games} game${games > 1 ? 's' : ''}</b>. It can only say up or down, so it never turns toward food, and drives into a wall.`;
      checkMission1();
    }
  }
  paintSay();
}
function paintSay() {
  const down = G.pongWantsDown(pw, sg);
  arrow.textContent = down ? '↓' : '↑'; sayTxt.textContent = `The neuron says: ${down ? 'down' : 'up'}`;
  const h = sg.snakes[0].body[0], f = sg.food || h;
  wireOffset.textContent = f.y === h.y ? 'level' : f.y > h.y ? 'below' : 'above';
}
function drawBoard() {
  const g = board.ctx; g.fillStyle = '#0a0c1c'; g.fillRect(0, 0, SW, SW);
  g.fillStyle = 'rgba(255,255,255,.035)';
  for (let y = 0; y < S.N; y++) for (let x = 0; x < S.N; x++) if ((x + y) % 2) g.fillRect(x * CS, y * CS, CS, CS);
  if (!sg) return;
  const s = sg.snakes[0], h = s.body[0];
  // the only thing the neuron can sense: the food's height compared with the head
  if (sg.food && s.alive) {
    g.strokeStyle = 'rgba(111,183,255,.45)'; g.setLineDash([4, 5]); g.lineWidth = 2; g.beginPath();
    g.moveTo(0, sg.food.y * CS + CS / 2); g.lineTo(SW, sg.food.y * CS + CS / 2); g.stroke(); g.setLineDash([]);
  }
  if (sg.food) {
    const fx = sg.food.x * CS + CS / 2, fy = sg.food.y * CS + CS / 2 + 1;
    g.fillStyle = PINK; g.beginPath(); g.arc(fx, fy, CS * 0.32, 0, 7); g.fill();
    g.fillStyle = MINT; g.beginPath(); g.ellipse(fx + 3, fy - CS * 0.36, 4, 2, -0.5, 0, 7); g.fill();
  }
  s.body.forEach((p, i) => { g.fillStyle = i ? (s.alive ? ACC : GREY) : (s.alive ? INK : PINK); g.globalAlpha = i ? 0.85 : 1; g.fillRect(p.x * CS + 2, p.y * CS + 2, CS - 4, CS - 4); });
  g.globalAlpha = 1;
  // paddle-style arrow on the head
  if (s.alive) {
    const down = G.pongWantsDown(pw, sg), cx = h.x * CS + CS / 2, cy = h.y * CS + CS / 2;
    g.fillStyle = '#0a0c1c'; g.beginPath();
    if (down) { g.moveTo(cx - 6, cy - 3); g.lineTo(cx + 6, cy - 3); g.lineTo(cx, cy + 5); } else { g.moveTo(cx - 6, cy + 3); g.lineTo(cx + 6, cy + 3); g.lineTo(cx, cy - 5); }
    g.fill();
  }
}
newSnake(); paintSay(); boardOv.textContent = 'Press ▶ Play to start';

/* =====================================================================
   Panel 2: the doodle network looks at photographs
   ===================================================================== */
const net = loadNet();          // Level 4's recogniser (as trained for Level 12, 76% on unseen doodles)
const PHOTOS = [
  { id: 'cat', src: 'photos/cat.jpg', y: 2, alt: 'Photo of a tabby cat’s face' },
  { id: 'bird', src: 'photos/bird.jpg', y: 1, alt: 'Photo of an eagle on a perch' },
  { id: 'coffee', src: 'photos/coffee.jpg', y: null, what: 'a cup of coffee', alt: 'Photo of a cup of coffee' },
  { id: 'camera', src: 'photos/camera.jpg', y: null, what: 'a person with a camera', alt: 'Photo of a person holding a camera' },
];
const PS = 240;
const photoC = makeCanvas(PS, PS, { role: 'img', 'aria-label': 'The photograph being tested' });
const seesC = makeCanvas(168, 168, { role: 'img', 'aria-label': 'What the doodle network sees: the photo squeezed into its 28 by 28 ink picture', class: 'px' });
const photoBox = el('div', { class: 'pbox' }, el('span', { class: 'lbl' }, 'Photo'), el('div', { class: 'loading' }, el('span', { class: 'spin', 'aria-hidden': 'true' }), 'Loading…'));
const viewSeg = seg(['Brightness', 'Outlines'], i => { mode = i ? 'edges' : 'light'; runPhoto(true); }, 1);
viewSeg.setAttribute('aria-label', 'How the photo becomes ink');
const verdict = el('p', { class: 'verdict', 'aria-live': 'polite' }, '…');
const probsBox = el('div', { class: 'probs' });
const photoCap = el('p', { class: 'cap' });
const tally = el('p', { class: 'note', style: { margin: 0 } }, 'On unseen doodles it is right 76% of the time.');
const thumbs = el('div', { class: 'pthumbs', role: 'group', 'aria-label': 'Choose a photo' });
const fileIn = el('input', { type: 'file', accept: 'image/*', 'aria-label': 'Use your own photo' });
const upBtn = el('label', { class: 'pthumb upload' }, el('div', {}, el('span', { 'aria-hidden': 'true' }, '📷'), 'Your photo'), fileIn);
T.main.append(el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'Level 4’s doodle network meets photos'), viewSeg),
  el('div', { class: 'grid-a' },
    el('div', { class: 'col' },
      el('div', { class: 'photo-pair' }, photoBox, el('div', { class: 'pbox' }, el('span', { class: 'lbl' }, 'What it sees'), seesC)),
      thumbs),
    el('div', { class: 'col' }, verdict, probsBox, photoCap, tally)),
  el('p', { class: 'credit' }, 'Photos: Chelsea the cat (Stefan van der Walt), golden eagle (Dayane Machado), coffee (Rachel Michetti), camera (Lav Varshney); all CC0 (Creative Commons Zero: given to the public domain, free to use for anything), from the scikit-image sample data. The doodle network is Level 12’s, trained on Google’s Quick, Draw! dataset (CC BY 4.0, Creative Commons Attribution: free to reuse with credit). Your own photo never leaves this page.')));

let mode = 'edges', cur = null; const imgs = [], tried = new Set(), rightSet = new Set();
let userPhoto = null;
PHOTOS.forEach((p, i) => {
  const im = new Image(); im.alt = p.alt; im.src = p.src; imgs[i] = im;
  const b = el('button', { class: 'pthumb', type: 'button', 'aria-label': p.alt, 'aria-pressed': 'false', onclick: () => pick(i) }, im);
  im.addEventListener('load', () => { if (i === 0 && !cur) pick(0, true); }, { once: true });
  thumbs.append(b);
});
thumbs.append(upBtn);
fileIn.addEventListener('change', () => {
  const f = fileIn.files?.[0]; if (!f) return;
  const im = new Image(); const u = URL.createObjectURL(f);
  im.onload = () => { userPhoto = im; pick('you'); URL.revokeObjectURL(u); };
  im.onerror = () => { toast('That file could not be opened as a picture.'); URL.revokeObjectURL(u); };
  im.src = u;
});
function pick(i, auto = false) {
  cur = i;
  [...thumbs.querySelectorAll('button.pthumb')].forEach((b, j) => b.setAttribute('aria-pressed', String(j === i)));
  upBtn.classList.toggle('on', i === 'you');
  const im = i === 'you' ? userPhoto : imgs[i];
  if (!im.complete || !im.naturalWidth) { im.addEventListener('load', () => pick(i, auto), { once: true }); return; }
  if (photoBox.lastChild !== photoC) photoBox.replaceChild(photoC, photoBox.lastChild);
  const g = photoC.ctx, s = Math.min(im.naturalWidth, im.naturalHeight);
  g.drawImage(im, (im.naturalWidth - s) / 2, (im.naturalHeight - s) / 2, s, s, 0, 0, PS, PS);
  runPhoto(auto);
}
// Read the photo's pixels at a fixed size so built-in and uploaded photos are treated the same way.
const work = Object.assign(document.createElement('canvas'), { width: PS, height: PS });
function runPhoto(auto = false) {
  if (cur == null) return;
  const im = cur === 'you' ? userPhoto : imgs[cur];
  const g = work.getContext('2d', { willReadFrequently: true }), s = Math.min(im.naturalWidth, im.naturalHeight);
  g.drawImage(im, (im.naturalWidth - s) / 2, (im.naturalHeight - s) / 2, s, s, 0, 0, PS, PS);
  const ink = G.photoToInk(g.getImageData(0, 0, PS, PS).data, PS, mode);
  const sg2 = seesC.ctx; sg2.fillStyle = '#0a0c1c'; sg2.fillRect(0, 0, 168, 168); drawDoodle(sg2, ink, 0, 0, 6);
  const p = R.probs(net, R.pool(ink)), order = [...p].map((v, c) => [v, c]).sort((a, b) => b[0] - a[0]);
  const top = order[0][1], conf = order[0][0], info = cur === 'you' ? null : PHOTOS[cur];
  const right = info && info.y === top;
  verdict.className = 'verdict ' + (info ? (right ? 'good' : 'bad') : '');
  verdict.textContent = `It says ${word(top)}, ${pct(conf)} sure.`;
  probsBox.replaceChildren(...order.map(([v, c]) => el('div', { class: 'prob' }, el('span', {}, word(c)), el('span', { class: 'pbar' }, el('span', { style: { width: pct(v) } })), el('span', { class: 'mono' }, pct(v)))));
  if (!info) photoCap.innerHTML = `Was it a ${CATEGORIES[top]}? Whatever you show it, it must answer one of its six words: bed, bird, cat, dog, house or tree.`;
  else if (info.y == null) photoCap.innerHTML = `It’s ${info.what}. There is no “none of these” answer, so it confidently picks one of its six words anyway.`;
  else if (right) photoCap.innerHTML = `Right this time, but only ${pct(conf)} sure. Try the other view: one change and it falls apart.`;
  else photoCap.innerHTML = `It’s a <b>${word(info.y)}</b>. Fur, feathers and shadows look nothing like the white pen lines it learned from.`;
  if (!auto) {
    tried.add(cur === 'you' ? 'you' + Date.now() : cur + mode);
    if (info && info.y != null) { if (right) rightSet.add(cur + mode); }
    const n = new Set([...tried].map(k => k.replace(/light|edges/, ''))).size;
    tally.innerHTML = `On unseen doodles it is right 76% of the time. Photos you tested: <b>${n}</b>.`;
    checkMission1();
  }
}
function photosTried() { return new Set([...tried].map(k => k.replace(/light|edges/, ''))).size; }
function checkMission1() {
  if (done(0)) return;
  if (photosTried() >= 3 && games >= 3) { toast('Brilliant at one thing, lost at anything else. That’s narrow AI.', 3800); T.complete(0); }
}

/* =====================================================================
   Panel 3: the grid of models × tasks
   ===================================================================== */
const TK = G.TASKS, MD = G.MODELS;
const tested = new Set(); let nameBeckon = false, youTested = false, howMode = false, gluedOn = false, selRow = null, selCol = null;
const mtx = el('div', { class: 'mtx', role: 'table', 'aria-label': 'Models against tasks' });
const detail = el('p', { class: 'detail', 'aria-live': 'polite' }, 'Tap a model’s name to test it on all eight tasks. Tap a task icon (or its column) to read what it measures.');
const modeSeg = T.gate(2, seg(['Can it?', 'How well?'], i => { howMode = i === 1; render(); explainMode(); checkMission3(); if (howMode && !gluedOn && !done(2)) beckon(glueTg); }, 0));
modeSeg.setAttribute('aria-label', 'Grid view');
const glueTg = T.gate(2, toggle('🧩 Glue all 11 models into one', v => { gluedOn = v; unbeckon(glueTg); render(); explainGlue(); checkMission3(); }));
const testAllBtn = button('Test every model', () => { MD.forEach((_, r) => testRow(r, true)); }, 'ghost small');
const keyRow = el('div', { class: 'keyrow' });
T.main.append(T.gate(1, el('section', { class: 'panel' },
  el('div', { class: 'stage-head' }, el('h3', {}, 'Which model can do which task?'), modeSeg),
  mtx, detail,
  el('div', { class: 'controls grid-ctl', style: { marginTop: '10px' } }, glueTg, testAllBtn),
  keyRow,
  el('p', { class: 'note', style: { margin: '8px 0 0' } }, 'Scores come from earlier levels. Snake RL is Level 8’s reinforcement-learning snake (RL: it learned from rewards). Human lines are rough guesses, except whodunnit, adding and the common-sense quiz, which people get (nearly) all right.'))));

const cellsOf = {}; // key → array of cell elements
function cell(cls = '') { return el('div', { class: 'cell ' + cls, role: 'cell' }); }
function headRow() {
  const hs = TK.map((t, c) => el('button', { class: 'h', type: 'button', role: 'columnheader', 'aria-label': t.name, 'aria-pressed': String(selCol === c), title: t.name, onclick: () => pickCol(c) }, t.icon));
  return [el('div', { class: 'corner', role: 'columnheader' }, 'model ↓ task →'), ...hs, el('div', { class: 'corner', role: 'columnheader', style: { textAlign: 'center' } }, howMode ? '≥ 👤' : 'can')];
}
function rowName(label, lv, onclick, cls = '', pressed = false) {
  return el('button', { class: 'rowname ' + cls, type: 'button', role: 'rowheader', 'aria-pressed': String(pressed), onclick },
    el('span', { class: 'nm' }, label), lv ? el('span', { class: 'lv' }, lv) : null);
}
// Paint one row of cells. vals: task id → score (or undefined = can't). known: whether can't-cells are revealed.
// Every cell also selects its task column: on phones the icon buttons are only ~24px wide, so the whole
// column (44px+ tall per row) is the tap target.
function rowCells(vals, known, opts) {
  return rowCells0(vals, known, opts).map((c, ci) => { c.addEventListener('click', () => pickCol(ci)); c.style.cursor = 'pointer'; return c; });
}
function rowCells0(vals, known, { dashed = false, you = false, super_ = false } = {}) {
  return TK.map(t => {
    const v = vals?.[t.id];
    if (!howMode) {
      if (dashed) return cell('dash');
      if (v != null) return cell('yes');
      return cell(known ? 'no' : 'unk');
    }
    const c = cell(dashed ? 'dash' : '');
    const hl = el('span', { class: 'hl', style: { bottom: `${t.human / t.max * 100}%` } });
    if (super_) { c.append(el('span', { class: 'lvl up', style: { height: `${Math.min(100, t.human / t.max * 100 + 14)}%`, opacity: 0.35 } }), hl, el('span', { class: 'mk' }, '?')); return c; }
    if (you) { c.append(el('span', { class: 'lvl', style: { height: `${t.human / t.max * 100}%`, opacity: 0.35 } }), hl); return c; }
    if (v == null) { c.append(hl); return c; }
    const up = G.atHuman(t, v);
    c.append(el('span', { class: 'lvl' + (up ? ' up' : ''), style: { height: `${Math.max(3, v / t.max * 100)}%` } }), hl, el('span', { class: 'mk' }, up ? '▲' : ''));
    c.setAttribute('aria-label', `${t.name}: ${v} ${t.unit}${up ? ', at or above human level' : ', below human level'}`);
    return c;
  });
}
function countCell(vals, known, { you = false } = {}) {
  if (you) return el('div', { class: 'count full', role: 'cell' }, howMode ? '=' : '8/8');
  const n = Object.keys(vals || {}).length;
  if (howMode) { const a = TK.filter(t => G.atHuman(t, vals?.[t.id])).length; return el('div', { class: 'count' + (a === TK.length ? ' full' : ''), role: 'cell' }, `${a}/8`); }
  return el('div', { class: 'count' + (n === TK.length ? ' full' : ''), role: 'cell' }, known ? `${n}/8` : '?');
}
function render() {
  mtx.classList.toggle('how', howMode);
  const kids = [...headRow()];
  MD.forEach((m, r) => {
    const known = tested.has(r) || howMode;
    const cs = rowCells(m.can, known);
    cellsOf[r] = cs;
    kids.push(rowName(`${m.icon} ${m.short}`, `L${m.n}`, () => testRow(r), tested.has(r) ? 'tested' : nameBeckon && r === 0 && !tested.size ? 'beckon' : '', selRow === r), ...cs, countCell(m.can, known));
  });
  kids.push(el('div', { class: 'sep', 'aria-hidden': 'true' }));
  if (gluedOn) {
    const gv = G.glued(MD);
    kids.push(rowName('🧩 All glued', '', () => explainGlue(), 'tested', selRow === 'glue'), ...rowCells(gv, true), countCell(gv, true));
  }
  kids.push(rowName(`${G.YOU.icon} ${G.YOU.name}`, '', () => testYou(), youTested ? 'tested' : '', selRow === 'you'),
    ...(youTested || howMode ? rowCells(Object.fromEntries(TK.map(t => [t.id, t.human])), true, { you: howMode }) : rowCells({}, false)),
    youTested || howMode ? countCell({}, true, { you: true }) : el('div', { class: 'count', role: 'cell' }, '?'));
  if (!howMode) kids.push(rowName('✨ AGI?', '', () => explainAGI(), 'special', selRow === 'agi'), ...rowCells({}, true, { dashed: true }), el('div', { class: 'count', role: 'cell' }, 'all'));
  else kids.push(rowName('🚀 Super?', '', () => explainSuper(), 'special', selRow === 'super'), ...rowCells({}, true, { dashed: true, super_: true }), el('div', { class: 'count', role: 'cell' }, 'all'));
  mtx.replaceChildren(...kids);
  keyRow.replaceChildren(...(howMode
    ? [el('span', {}, el('span', { class: 'sw', style: { background: MINT } }), '▲ at or above human'), el('span', {}, el('span', { class: 'sw', style: { background: GREY } }), 'below human'), el('span', {}, el('span', { class: 'ln' }), 'rough human level'), el('span', {}, '≥ 👤 = tasks at or above human, out of 8')]
    : [el('span', {}, el('span', { class: 'sw', style: { background: ACC } }), '✓ can do it'), el('span', {}, el('span', { class: 'sw', style: { background: 'var(--bg-2)', boxShadow: 'inset 0 0 0 1px var(--line)' } }), '✗ can’t even read the input'), el('span', {}, '? not tested yet')]));
}
function rowSummary(m) {
  const n = Object.keys(m.can).length, list = Object.entries(m.can).map(([id, v]) => { const t = TK.find(t => t.id === id); return `${t.icon} ${t.name.toLowerCase()} (${v} ${t.unit})`; });
  return `<b>${m.icon} ${m.name}</b> (Level ${m.n}): <b>${n} of 8</b>. ${howMode ? 'Scores: ' + list.join(', ') + '. ' : ''}Everywhere else: ${m.why}`;
}
function testRow(r, quiet = false) {
  selRow = r; selCol = null;
  const fresh = !tested.has(r); tested.add(r);
  render();
  if (fresh && !howMode && !reduced) {
    // reveal the row cell by cell
    cellsOf[r].forEach((c, k) => { const cls = c.className; c.className = 'cell unk'; setTimeout(() => { c.className = cls + ' flip'; }, 70 * (k + 1)); });
  }
  if (!quiet) detail.innerHTML = rowSummary(MD[r]);
  else detail.innerHTML = 'Every model tested. Most rows have a single ✓. The best manage two, and those are two models glued together.';
  checkMission2();
}
function testYou() {
  selRow = 'you'; const fresh = !youTested; youTested = true; render();
  detail.innerHTML = howMode
    ? '<b>🧑 You</b> are the yardstick: the dashed line in each column is roughly where people score.'
    : '<b>🧑 You: 8 of 8.</b> You could learn every one of these tasks with the same brain. Not perfectly, but you can. That’s what “general” means.';
  if (fresh && !howMode) toast('A whole row filled by one system: you.', 3000);
}
function explainAGI() {
  selRow = 'agi'; render();
  detail.innerHTML = '<b>✨ General AI (AGI)</b> would be one system that fills this whole row: it could learn any of these tasks, and new ones, the way you can. None of our models comes close.';
}
function explainSuper() {
  selRow = 'super'; render();
  detail.innerHTML = '<b>🚀 Superintelligence</b> would be one system above the dashed line in <b>every</b> column, and in every column we haven’t thought of. Beating people at one task (like adding) is not it.';
}
function explainGlue() {
  if (!gluedOn) { detail.innerHTML = 'Unglued. Each model is back on its own.'; selRow = null; render(); return; }
  selRow = 'glue'; render();
  const gv = G.glued(MD), up = TK.filter(t => G.atHuman(t, gv[t.id])), down = TK.filter(t => !G.atHuman(t, gv[t.id]));
  detail.innerHTML = howMode
    ? `<b>🧩 All glued:</b> above the line in <b>${up.length} of 8</b> columns. Still below people at ${down.map(t => t.icon + ' ' + t.name.toLowerCase()).join(', ')}. Not superintelligent. And it’s 11 separate programs with a switchboard, not one mind.`
    : '<b>🧩 All glued</b> fills the row! But it’s 11 separate programs, and a person has to pick which one to use. Give it a ninth task and that column is blank again. AGI means one system that learns the new task itself.';
}
function explainMode() {
  if (howMode) detail.innerHTML = 'Bars show each model’s score, the dashed line is roughly human level. ▲ marks a score at or above it.';
  else detail.innerHTML = 'Tap a model’s name to test it on all eight tasks.';
}
function pickCol(c) {
  selCol = c; const t = TK[c];
  const best = MD.filter(m => m.can[t.id] != null).sort((a, b) => b.can[t.id] - a.can[t.id]);
  render();
  detail.innerHTML = `<b>${t.icon} ${t.name}</b>, scored as ${t.unit}. Rough human level: <b>${t.human}</b>. ` +
    (best.length ? `Best model: ${best[0].icon} ${best[0].name} with ${best[0].can[t.id]}.` : 'No model here can do it.');
}
function checkMission2() {
  if (done(1)) return;
  if (tested.size >= 3) { toast('Nearly all blank. AGI would be one system filling a whole row.', 3800); T.complete(1); }
}
function checkMission3() {
  if (done(2)) return;
  if (howMode && gluedOn) { toast('Even glued together: above people in 5 of 8. Superintelligence needs all of them, in one system.', 4200); T.complete(2); }
}
render();
// When a mission completes, the Pong neuron's Snake games pause so the result stays on screen (owner request).
T.onComplete(() => {
  if (!snakeOn) return;
  snakeOn = false; pauseBtn.textContent = '▶ Play';
  pongCap.append(el('span', { class: 'paused-note' }, ' Paused so you can see the result. Press ▶ Play to watch more.'));
});
// Missions 2 and 3 start with the learner's tap: a model name pulses, then the How well? switch.
T.onStage(st => {
  if (st === 1 && !tested.size) { nameBeckon = true; render(); detail.innerHTML = 'Tap a model’s name, like 🏓 Pong, to test it on all eight tasks.'; }
  if (st === 2 && !howMode) { beckon(modeSeg); detail.innerHTML = 'Tap <b>How well?</b> above the grid to compare each model with people.'; }
});

/* ---------- loop ---------- */
const loop = new Loop(dt => { stepSnake(dt); drawBoard(); });
loop.start();
document.addEventListener('visibilitychange', () => { if (document.hidden) loop.stop(); else loop.start(); });

// Test hook for Playwright (harmless).
window.__general = { pick, testRow, get games() { return games; }, get snakeOn() { return snakeOn; }, photosTried, setFast: v => { fast = v; } };
