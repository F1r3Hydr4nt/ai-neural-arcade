# No level starts on its own (owner request)

The owner said: "Level 5 should not begin automatically. In fact none of them should, so the user can read the context. This change will require inserting the specific way to begin to each."

Already done, and these are the reference examples:
- `tutorials/02-paint/main.js`: nothing trains on arrival. The Train button gets the `beckon` class (a gentle pulse, defined in `assets/css/arcade.css`), a short overlay hint says "Press ▶ Train to start", the class is removed in `startTrain()`, and mission 1's `try` text starts "Press ▶ Train and …". Pressing Reset also stops training and beckons Train again.
- `tutorials/04-doodles/main.js`: when mission 3 begins (`T.onStage(st => st === 2 …)`), training stops, the network resets and Train beckons, so the learner reads before anything runs. The mission's timed check counts only time spent training, not time since the choice.

## The rule
On arrival (and for a returning learner who lands mid-level), nothing the learner is meant to *watch or learn from* may start until they press a control: no training, no game/simulation/agent playing, no auto-stepping reasoning, no model writing text, no benchmark or race, no auto-played audio or demo. Background loading of data/models is fine, as is a static first frame. A tiny decorative idle animation is fine only if it shows nothing the lesson is about; when in doubt, make it wait.
The same applies when a later mission starts a new run on its own (for example an `onStage` handler that kicks off training or a benchmark, or an IntersectionObserver that starts something when scrolled to): make it wait for a press too.

## For each level you are given
1. Find everything that starts by itself (look for "instant hook", `startTrain()`/`play()`/`start…()` calls at the bottom of main.js, `setTimeout` auto-starts, `onStage` handlers, IntersectionObservers, Loop callbacks that advance state without a running flag). The script `node /home/claude/scripts/idle.js <NN>` loads a level, does nothing for 6 s, and lists canvases and stats that changed. After your fix it should report no lesson canvases/stats changing (explain any that still do and why that's fine).
2. Make each one wait for the level's own natural start control (the existing ▶ Train / ▶ Play / Run / Step / Hear button, etc.). If there is no clear control, add one in the level's style next to the thing it starts. Give that control the `beckon` class until it is first pressed, and show a short hint where the level shows hints (overlay/flash/caption/empty-state text), e.g. "Press ▶ Play to start". Empty canvases must not look broken: show the first frame or a "Press ▶ … to start" caption.
3. Update the `try` text of the mission that needs the press so it names the exact control first ("Press ▶ Play, then …"). Keep the house style: plain words, short sentences. Make sure the dock text (which shows `try`) still fits; it no longer truncates, but keep it under ~140 characters.
4. Don't change what a mission detects or the order of missions, unless an auto-complete now depends on the removed auto-start (then make it depend on the learner's press instead).
5. Verify: run the level's `/home/claude/scripts/test-*.js` (update it to press the new start control; button names: use `exact: true` where "Reset" also matches "↺ Reset this level"; there is a 4 s pause between missions), confirm all missions still complete, 0 console errors and no horizontal overflow at 390px and 1366px, and re-run `idle.js` for your levels. Run scripts from /home/claude/scripts. The server is on localhost:8765; if `curl -s localhost:8765/` fails start one with `setsid nohup python3 -m http.server 8765 --directory /home/claude/ai-neural-arcade >/dev/null 2>&1 < /dev/null &`.
6. Do NOT git commit or push. Edit only your assigned tutorial folders and their test scripts in /home/claude/scripts. Do not edit assets/*, index.html, hub.html or other levels; describe any needed shared change in your report.

## Report (under 200 words)
Per level, one line: what used to start on its own, which control now starts it, the new mission text, and test result. Then anything you were unsure about, with what you chose.
