# Clarity sweep (owner request)

The owner asked: "Do a sweep of all components to see if you could upgrade anything to make it more obvious and understandable. Like lessons 5 & 6, are there any from 7 upwards that ought to include prefaces explaining the importance of the new concepts introduced? Do a full sweep for both."

## Tools that exist (do not edit shared files: assets/*, index.html, hub.html)
- `tutorialPage(n, { intro, setup, missions })` in `assets/js/arcade.js`. `setup` adds a "How this level works" card at the top of the lab:
  `setup: { why: '<html>', steps: [['Bold lead.', 'text…'], …], note: '<html>' }`. See `tutorials/05-no-labels/main.js` and `tutorials/06-few-labels/main.js` for the house style: `why` says why the idea matters and how it differs from earlier levels; 3–4 steps walk through what happens and what the learner will do, in order; `note` is a one-line takeaway. Plain words, sentences under 25 words, no jargon without a one-line explanation.
- Missions reveal one at a time; `T.gate(i, …)` reveals controls with mission i; after a mission completes there is now a 4 s pause before the next one appears (tests that chain missions must wait ~4.5 s between them).
- The landing page neuron uses a colour language: inputs sky #6FB7FF, weight that adds mint #5EE6C9, weight that subtracts pink #FF6F91, bias violet #B18CFF, output amber #FFB84D. Reuse it where a level draws neurons/weights, if it doesn't clash with the level's own meaning.

## For each level you are given
1. Preface: for levels 7+, decide whether the level introduces ideas whose purpose isn't obvious from the intro (new learning type, new kind of model, a setup the learner must understand before the controls make sense). If yes, add a `setup` card in the house style. Levels 1–4 are already the gentle start; add one only if something there is genuinely confusing. Report which levels got one and why the others didn't.
2. Component clarity sweep. Look at every panel, chart, canvas, stat and control, at 390px phone and 1366px desktop, and fix what is not obvious, for example:
   - charts without axis meaning/units, or a legend saying what each line is and which way is "good";
   - stats whose label doesn't say what the number means (add units, "lower is better", "out of N");
   - canvases where colours/shapes carry meaning but there is no legend or the legend is far away;
   - controls whose effect isn't visible or explained (add a one-line hint next to it);
   - numbers with too many decimals, jargon labels, tiny text (<12px) on canvases;
   - empty or waiting states that look broken (add "Training…" / "Press X to start").
   Keep changes small and in the level's own style. Don't change mission order, mission detection or what a mission asks unless it is wrong.
3. Verify each level: 0 console errors, no horizontal overflow at 390px and 1366px, missions still completable (run the level's /home/claude/scripts/test-*.js if one exists and update it for the 4 s pause if needed; `node /home/claude/scripts/reveal.js tutorials/<slug>/ <n>` shows stage-by-stage visibility). Look at phone screenshots of what you changed. Run scripts from /home/claude/scripts. The server is on localhost:8765; if it is down start one with `setsid nohup python3 -m http.server 8765 --directory /home/claude/ai-neural-arcade >/dev/null 2>&1 < /dev/null &`.
4. Do NOT git commit or push. Edit only your assigned tutorial folders (and test scripts in /home/claude/scripts). Describe any needed shared-file change in your report instead.

## Report (under 250 words)
Per level, one line: preface added or not (why), and the main clarity fixes. Then anything the owner should decide, as short questions with your recommended answer already applied.
