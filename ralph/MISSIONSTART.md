# Every mission starts with the learner's input (owner request)

The owner said: "Perhaps it's best for each mission to require some user input to begin? Otherwise the learnings might be lost."
This extends the finished "no level starts on its own" pass (see ralph/NOSTART.md) from the first mission to **every** mission.

## What already changed in the shared toolkit (do not edit shared files)
- `T.complete(i)` for a mission that has not appeared yet is now **ignored** (it used to be queued and applied 0.9 s after the mission appeared, which auto-passed missions). Every mission must now be achieved after it appears. If your level relied on that queue, make the check run again once the mission is current (e.g. from `T.onStage`), and only after the learner's own action in that mission.
- New helper exported from `assets/js/arcade.js`: `beckon(el)` makes any control (button, `.slider`, `.toggle`, `.seg`, or any element) pulse until the learner first touches it (pointerdown/keydown/change); `unbeckon(el)` stops it. Prefer it over hand-adding the `beckon` class.
- There is a 4 s pause after a mission completes before the next one appears (`T.onStage(fn)` fires when it appears). A soft sound plays when a mission appears.

## Reference: Level 4 mission 3 (`tutorials/04-doodles/main.js`, the `T.onStage(st => st === 2 …)` block)
When the mission appears: training stops, the network resets, Train beckons, an overlay says "Network reset. Read mission 3, then press ▶ Train", and the mission's `try` text names the control: "The network has been reset. Set the Training doodles slider to 200, then press ▶ Train …". The timed check counts only time spent training after that press.

## The rule, for each mission from the second one on (the first mission was handled in the previous pass, but re-check it)
1. When the mission appears, nothing that the mission is about may already be running towards its goal. If something is running (training, a game, an agent, a race, playback, a sampler), **pause it** (and reset it if the mission is about watching it from the start, or if its current state would make the goal already true). Use judgement: if the mission is about continuing the same run with a new control, pausing is enough; the learner's press resumes it.
2. Exactly one clear first action starts the mission: the control it needs (a button, slider, switch, seg control, a canvas to tap). `beckon()` that control when the mission appears, and show a short hint where the level shows hints (overlay/flash/caption).
3. The mission's `try` text begins with that action, naming the exact control as it is labelled on screen ("Press ▶ Train …", "Drag the Hidden layers slider to 0, then …", "Flip the Backpropagation switch …", "Tap a pixel on the painting …"). Keep it under about 140 characters, plain words.
4. The mission must not complete without that action: check that the detector can't be satisfied by state left over from earlier missions (e.g. a best score already above the target, a counter already past it, a flag already set). Reset or re-baseline such state when the mission appears (see Flappy mission 3: the best score is pulled back to 15 when the switch flips).
5. If a mission already starts with the learner's own action and nothing runs towards it by itself, leave its logic alone, but still beckon the control and make sure the try text names it first.
6. Don't reorder missions or change what they teach. Keep each level's look and wording style.

## Verify (for every level you are given)
- Run the level's `/home/claude/scripts/test-*.js` (update it to press the new controls; use `exact: true` for "Reset" since "↺ Reset this level" also matches; wait ~4.5 s between missions). All missions must still complete, 0 console errors, no horizontal overflow at 390px and 1366px.
- Add a check to the test (or a small extra script) that, for each mission, waits ~6 s after the mission appears **without acting** and confirms it is not done and nothing it is about is running; then do the action and confirm it completes.
- Look at a phone screenshot of at least one mission start per level.
- Run scripts from /home/claude/scripts. Server: localhost:8765; if `curl -s localhost:8765/` fails, start one with `setsid nohup python3 -m http.server 8765 --directory /home/claude/ai-neural-arcade >/dev/null 2>&1 < /dev/null &`.
- Do NOT git commit or push. Edit only your assigned tutorial folders and their test scripts. Do not edit assets/*, index.html, hub.html or other levels; describe any needed shared change in your report.

## Report (under 220 words)
Per level, one line per mission that changed: what used to run or auto-pass, the action that now starts it, and the new try text (shortened). Then test results, then anything you were unsure about with what you chose.
