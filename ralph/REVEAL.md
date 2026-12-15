# Step-by-step reveal pass (owner request)

The owner asked: "The task elements should only appear once the previous task has completed. This should also be true for the controls/paired elements, e.g. in Pong gradient descent should only show up after task 2. The final task says switch on Play live but doesn't tell you where that switch is: it should be below gradient descent, only show up for the final task, and when clicked auto-scroll back to the Pong game. Search through all levels for things like this and make improvements."

## What already exists (do not edit shared files)
- `assets/js/arcade.js` `tutorialPage()` now reveals missions one at a time and returns:
  - `T.gate(i, ...els)`: hides elements until mission i is reached (missions 0..i-1 done), then reveals them with an animation, toasts "New controls unlocked" and scrolls them into view. Returns the first element, so you can wrap inline: `T.main.append(T.gate(2, el('section', …)))`.
  - `T.onStage(fn)`: fn(stage) now and on each change (stage = current mission index, = missions.length when all done). Use it for things that must start/stop or change text when a mission begins (e.g. start a demo, enable a mode).
  - `T.show(el)`: smooth-scrolls an element into view. Use it when a control lives far from the thing it affects (e.g. a switch that starts a game: scroll back to the game).
  - `T.complete(i)` for a mission not reached yet is queued and applied when reached, so existing detection code keeps working.
- Reference implementation: `tutorials/01-pong/main.js` (sliders at mission 0; error stats gated at 1; gradient descent panel gated at 2; a new "Play live" panel under gradient descent gated at 3 that scrolls back to the court when switched on).
- Test helper: `node /home/claude/scripts/reveal.js tutorials/<slug>/ <n>` loads the level with progress [], [0], [0,1], [0,1,2] and prints how many missions and which gated elements are visible, plus console errors. Server is on localhost:8765 (do not start another; if it is down, start one with `setsid nohup python3 -m http.server 8765 --directory /home/claude/ai-neural-arcade >/dev/null 2>&1 &`). Run scripts from /home/claude/scripts.

## What to do for each level you are given
1. Read its `main.js` (and helpers) and the mission list. Map every panel/control to the mission that first needs it.
2. Gate each control, panel, stat, chart or toggle to the mission where it is first used. Mission 0's controls stay visible; the core stage (game/canvas) stays visible from the start so something is moving within 2 seconds. Do not gate something an earlier mission needs.
3. Fix "where is it?" problems: every mission's `try` text must name the control the way it is labelled on screen, and that control must be near the thing it affects or scroll there with `T.show`. If a mission refers to a control that appears elsewhere, move it next to the relevant panel or add a T.show. Rename labels/try text so they match exactly (e.g. the button is "▶ Train" → say "Train").
4. Look for other confusions of the same kind: wording that does not match the UI (e.g. "dials" when they are sliders), controls that do nothing until a later mission, missions completable before their controls are visible, things that auto-run and complete a later mission before the learner reads it, missing feedback after an action. Fix them.
5. Make sure every mission can still be completed in order, with detection still firing once its controls are revealed (if detection only checks on an event that already happened, re-check in `T.onStage`).
6. Verify: `node /home/claude/scripts/reveal.js …` for each level (0 errors, missions visible = stage+1, gated items appear at the right stage), plus a quick phone screenshot of the first stage and look at it. If you have a per-level test script in /home/claude/scripts (test-*.js) from earlier, run it too and adapt it if gating broke its assumptions.
7. Do NOT git commit or push (the owner wants changes batched). Do NOT edit files outside your assigned tutorial folders. If you think a shared-file change is needed, describe it in your report instead.

## Report (under 200 words)
Per level: what you gated at which mission, wording fixes, and anything you were unsure about that the owner should decide (phrase each as a short question with your recommended answer; you already applied the recommendation).
