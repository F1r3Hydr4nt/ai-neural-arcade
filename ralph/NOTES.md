# Notes for future iterations
- Shared toolkit lives in assets/js. Paths: tutorials import from '../../assets/js/…'.
- doodles.bin: 7200 doodles, 4-bit packed, labels = floor(index/1200); last 200 of each class are the test set (D.test).
- Tutorial 1 (01-pong): sim + dataset in tutorials/01-pong/pong.js (pure functions, importable in node for calibration by copying assets next to it). Dataset = random snapshots labelled by the expert (target = ball.y + vy*0.4); game-derived recordings were dominated by steady-state tracking and made the neuron learn nonsense, so snapshots are better for tiny models.
- Pages expose a harmless test hook (window.__pong) for Playwright; test script pattern in /home/claude/scripts/test-pong.js (sets sliders via input events, clicks buttons, polls .mission.done).
- LineChart colours are canvas colours: pass a real hex (read --accent via getComputedStyle after tutorialPage()), not 'var(--accent)'. Push an initial point so the chart is never empty.
- Missions complete fine out of order; use T.missions[i].classList.contains('done') to avoid repeat toasts.
- Scaffold adds a docked 'current mission' bar on screens <1080px (shows mission.try). Keep 'try' text short (<90 chars). Keep stage canvases no taller than ~60% of a phone screen so controls are visible without scrolling far.
