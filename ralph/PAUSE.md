# Pause on mission complete + spell out acronyms (owner requests)

The owner said: "For level 15 when missions complete the machine should pause." and "In l16 the race does not pause when the mission completes, it should." Apply to **every** level where something keeps running after a mission completes.
And: "In level 16 the term CNN is not explained, is it Convolutional Neural Network?" Sweep for unexplained acronyms.

## Shared toolkit (do not edit shared files: assets/*, index.html, hub.html)
- New: `T.onComplete(fn)` calls `fn(i)` the moment mission i completes (before the 4 s pause, before the next mission appears). Use it to pause what is running.
- Reference: `tutorials/15-pet-names/main.js` (`finish(i)`: `setTraining(false)` then `T.complete(i)`, plus an insight line "Mission done. Training is paused so you can look at the result."). Using `T.onComplete` is the preferred way for new code.
- Rules from earlier passes still hold (ralph/NOSTART.md, ralph/MISSIONSTART.md): nothing starts by itself; when the next mission appears, its start control beckons (`beckon(el)`), and its try text names the control first. Missions can't complete before they appear.

## Part 1: pause on complete (for each assigned level)
1. Find everything that can still be running when each mission completes: training loops, games/agents playing, races, autoplay, samplers, generation, playback, timers that advance state. (Look at `T.complete(` calls and the running flags / Loop callbacks.)
2. With `T.onComplete(i => …)`, pause it: use the level's own pause/stop function so the buttons show the paused state (e.g. ▶ Train again). Don't reset anything; the finished state must stay on screen. Show a short note where the level shows hints, like "Paused so you can see the result."
3. Purely decorative idle animation can keep going. A run the learner deliberately keeps going in the *final* mission can also pause (the level is over; the learner can press ▶ again).
4. Make sure the next mission still starts cleanly with the learner's press: if the next mission's start relied on the run still going, beckon the control that resumes it and name it in the try text.
5. Watch for detectors that need continued running to unlock something for the next mission (Level 15 had an unlock that needed 80 training steps; it now unlocks when mission 3 appears). Fix any such dependency.

## Part 2: acronyms (for each assigned level)
Find acronyms and initialisms in learner-visible text (intro, setup card, missions, labels, captions, stats, chart legends, credits): e.g. CNN, MLP, RNN, GAN, VAE, LLM, RL, RLHF, AGI, GPU, AI is fine to leave. On the **first** use in that level, spell it out with a short plain gloss, e.g. "CNN (convolutional neural network: a network that slides small filters across the picture)". Later uses can stay short. Keep labels short: if a stat or legend label is the first use, expand it in nearby text instead (e.g. the panel intro), not in the tiny label.

## Verify (each level)
- Run the level's `/home/claude/scripts/test-*.js` (update it where the pause changes the flow, e.g. press ▶ Train again to continue). All missions must still complete; 0 console errors; no horizontal overflow at 390px and 1366px.
- Add a check that, right after each mission completes, the level's running flag is off (or canvases stop changing over ~3 s) until the learner presses something.
- Run scripts from /home/claude/scripts. Server: localhost:8765; if `curl -s localhost:8765/` fails, start one with `setsid nohup python3 -m http.server 8765 --directory /home/claude/ai-neural-arcade >/dev/null 2>&1 < /dev/null &`.
- Do NOT git commit or push. Edit only your assigned tutorial folders and their test scripts.

## Report (under 200 words)
Per level, one line: what now pauses on which missions (or "nothing keeps running"), and acronyms expanded. Then test results and anything you were unsure about, with what you chose.
