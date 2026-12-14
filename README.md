# AI: Neural Arcade

Most of today's AI is built from simple artificial neurons, loosely inspired by those in the human brain.

AI: Neural Arcade is a series of 23 interactive tutorials that teach how AI learns, reasons, creates and fails. Each tutorial builds one small working model that trains (or runs) in the learner's browser. Learners use buttons, sliders, drawing and, in one level (18), the microphone. They never write code.

**Play it:** https://f1r3hydr4nt.github.io/ai-neural-arcade/

**Development conversation:** https://claude.ai/code/session_01YGvqVBkUTDdeiX1GE3SGW9 (the Claude Code session where this was planned, built and revised)

## The five parts

| Part | Name | Covers | Tutorials |
| --- | --- | --- | --- |
| 1 | One Neuron Up | Foundations | 1–4 |
| 2 | Ways to Learn | The learning types | 5–8 |
| 3 | Thinking It Through | Reasoning and planning | 9–12 |
| 4 | Out in the World | Applications | 13–21 |
| 5 | Looking Inside | Cross-cutting fields | 22–23 |

Every level has missions (one per concept) that tick themselves off when the learner actually does the thing. Progress is saved in the browser (localStorage), so the hub shows what is done.

## Folder layout

```
index.html              landing page
hub.html                level select (all 23 levels, grouped by part)
404.html                "neuron not found" page for GitHub Pages
assets/
  css/arcade.css        shared styles (colours, buttons, panels, missions)
  js/arcade.js          page scaffold, controls, charts, game loop, confetti
  js/nn.js              tiny neural-network library (MLP, backprop, Adam, seeded RNG)
  js/doodles.js         Quick, Draw! doodle loader and drawing pad
  js/series.js          list of parts and tutorials (titles, concepts, ready flags)
  data/doodles.bin      7,200 Quick, Draw! doodles (6 categories), 4-bit packed
tutorials/NN-slug/      one folder per level: index.html + main.js + its own helpers and small data files
slide/                  the introduction slide (index.html is a standalone preview)
PLAN.md                 the series plan: every tutorial, its concepts and how each is introduced
ralph/                  task list and notes used while building the series
.github/workflows/      GitHub Pages deployment
```

It is a static site: plain HTML, CSS and ES-module JavaScript. There is no build step and no npm dependency. Models that would be too slow to train in a page (the small transformers, the doodle generator) were trained in advance and ship as small JSON files next to the level that uses them.

## Run it locally

ES modules need a web server (opening the files directly will not work):

```sh
python3 -m http.server 8000
```

Then open http://localhost:8000/ in a browser. Any static file server works.

## Deployment

`.github/workflows/pages.yml` runs on every push to `main`. It copies `index.html`, `hub.html`, `404.html`, `assets/`, `tutorials/` and `slide/` into `_site/` and publishes that folder to GitHub Pages.

## Data credits

Each level credits its data in a note at the bottom of the lab. Sources include Google's Quick, Draw! dataset and Speech Commands dataset (CC BY 4.0), TinyStories (CDLA-Sharing-1.0), GloVe word vectors, the UCI Sentiment Labelled Sentences (CC BY 4.0), Seattle Open Data pet licences, the Nottingham Music Database, NOAA and NASA climate series, and CC0 photos from scikit-image.
