# Ralph loop prompt: AI: Neural Arcade

You are one iteration of a Ralph loop. Every iteration gets this same prompt. Do ONE unit of work, leave the repo better, record what you did, and stop.

Repo: /home/claude/ai-neural-arcade (branch `claude/project-thread-onwp9u`). It is a static site for GitHub Pages: plain HTML, CSS and ES-module JavaScript, no build step, no npm dependencies.

## Each iteration

1. Read `ralph/TODO.md` and `ralph/NOTES.md` (learnings left by earlier iterations). Pick the FIRST unchecked task.
2. Read the matching section of `PLAN.md` for that tutorial. The plan is the spec: every concept bullet must become something the learner can see and do, exactly as the bracketed note describes.
3. Read the shared toolkit before writing code: `assets/js/arcade.js` (page scaffold, controls, charts, loop, confetti), `assets/js/nn.js` (MLP + backprop + Adam + seeded RNG), `assets/js/doodles.js` (6×1200 Quick, Draw! doodles, drawing pad), `assets/js/series.js`, `assets/css/arcade.css`. Look at an already-built tutorial for the house style. Reuse; do not duplicate. You may extend the shared files in a backward-compatible way (note it in NOTES.md).
4. Build `tutorials/<slug>/index.html` (+ optional `main.js`, small data files in the same folder). Then set `ready: true` for it in `assets/js/series.js`.
5. Verify with Playwright (Chromium is pre-installed: `require('playwright')` works from any dir; run node scripts from /home/claude/scripts, NOT inside the repo). Serve with `python3 -m http.server 8765 --directory /home/claude/ai-neural-arcade` (background, reuse if already running). Check BOTH a 390×844 phone viewport (isMobile, hasTouch) and a 1366×900 desktop: zero console errors, no horizontal overflow (`document.documentElement.scrollWidth <= innerWidth`), training actually improves the metric when you click Train/Step for a few seconds, every mission can be completed. Look at the screenshots yourself (deviceScaleFactor 1) and fix anything ugly or cramped.
6. Tick the task in `ralph/TODO.md`, add short learnings to `ralph/NOTES.md`, and `git add -A && git commit` with a message like `Add tutorial 5: Doodles with no labels` ending with the lines:
   Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
   Claude-Session: https://claude.ai/code/session_01YGvqVDNhKbACkV3obDjvFF
   Do NOT push. Do not touch other tutorials' folders except to fix a bug you find (note it).
7. Reply with: task done, files changed, verification results, any known issues. Keep it under 150 words.

## Page structure (house style)

```html
<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>…</title><meta name="theme-color" content="#0E1024">
<link rel="stylesheet" href="../../assets/css/arcade.css"></head>
<body><script type="module" src="main.js"></script></body></html>
```
`main.js` calls `tutorialPage(n, { intro, missions: [...] })` from `../../assets/js/arcade.js`; it returns `{ main, side, complete(i), focus(i) }`. Put the lab (stage canvas, controls, stats, charts) in `main` as `.panel`s. One mission per PLAN concept, in order, each with `concept`, `title` (catchy, short), `html` (1–3 short sentences explaining the idea in plain words) and `try` (one concrete action). Call `complete(i)` automatically when the learner actually does the thing (e.g. loss falls below X, switch flipped, slider moved into the "too high" zone) — never a bare "Got it" button unless there is truly nothing to detect.

## UX, UI and attention rules (the owner asked for best practice)

- Instant hook: something is moving or playable within 2 seconds of load, before any reading. Data loads show a skeleton/spinner, never a blank box.
- Learn by doing: every concept is a visible, manipulable thing. Show cause → effect immediately (sliders update live, charts animate).
- Short copy. Plain words, no jargon without a one-line explanation. Sentences under 25 words. Max 3 sentences per mission.
- Missions give progressive goals with automatic detection, progress meter and a celebration on completion (built into the scaffold). Add small "aha" moments: a toast or highlighted stat when something notable happens (e.g. "New best: 12 bounces!").
- Clear primary action per panel (one accent-coloured button; secondary ones `.ghost`). Train/Pause/Step/Reset where training exists. Sensible defaults that work well first time.
- Mobile first: works one-handed at 390px wide. Tap targets ≥44px. Canvases scale to width (use `makeCanvas` or CSS width:100%) and use pointer events (touch + mouse). No hover-only interactions. Stack panels vertically on phones; lab-side missions appear below the lab on phones (scaffold handles this).
- Performance: training must stay smooth on a phone. Train in small chunks per animation frame (time-box ~8–12 ms per frame), never block the main thread for >100 ms. Keep models tiny. Pause loops when the tab is hidden.
- Accessible: real <button>/<label>, aria-labels on canvases, colour is never the only signal, respects prefers-reduced-motion.
- Consistent: use the CSS variables and components (.btn, .panel, .stat, slider(), toggle(), seg(), LineChart). The accent colour comes from the part automatically (`var(--accent)`).

## Content and data rules

- Learners never write code. Buttons, sliders, toggles, drawing and (where the plan says) microphone only.
- Six doodle categories everywhere: bed, bird, cat, dog, house, tree (`assets/js/doodles.js`).
- Whodunnit (9, 10, 12): suspects cat, dog, bird; locations bed, house, tree; the stolen item is the sausages.
- Cross-tutorial reuse (e.g. 12 reuses 4's recogniser and 9's rules; 15 reuses 13's model) should be done by importing shared code from the earlier tutorial's folder or by retraining quickly in-page; do not require the learner to have visited the earlier level. If you pretrain weights offline, commit them as small JSON (<1 MB) and note how in NOTES.md.
- No external runtime dependencies except optionally TensorFlow.js from jsDelivr (`https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4/dist/tf.min.js`) for tutorials where plain JS would be too slow (transformers, convnets, audio). Prefer plain JS + nn.js where feasible. Any new data must be small (<2 MB per tutorial), license-compatible and credited in the page footer note.
- Network is available for fetching source data at build time (e.g. Quick, Draw! simplified strokes from storage.googleapis.com/quickdraw_dataset, public-domain text lists). Put fetch scripts in /home/claude/scripts, not the repo.
- Microphone features must degrade gracefully: if permission is denied or unavailable, offer built-in synthesized/recorded samples so the level is still completable.
