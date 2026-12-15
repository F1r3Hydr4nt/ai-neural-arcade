# AI: Neural Arcade

Most of today's AI is built from simple artificial neurons, loosely inspired by those in the human brain.

AI: Neural Arcade is a series of 23 interactive tutorials that teach how AI learns, reasons, creates and fails. Each tutorial builds one small working model that trains (or runs) in the learner's browser. Learners use buttons, sliders and drawing. They never write code.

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

## The 23 levels

| # | Level | Concepts (one mission each) |
| --- | --- | --- |
| 1 | 🏓 One-neuron Pong | Weights and bias, Error, Gradient descent, Training versus inference |
| 2 | 🎨 Teaching a network to paint | Limits of one neuron, Hidden layers, Backpropagation, Learning rate |
| 3 | 🐤 Evolving Flappy Bird | Evolutionary optimisation, Swarm optimisation, Optimisation as separate from learning |
| 4 | ✏️ Doodle recogniser | Supervised learning at scale, Deep networks, Overfitting and test sets, Inductive reasoning |
| 5 | 🧩 Doodles with no labels | Unsupervised learning, Reconstruction error, Learned representations |
| 6 | 🏷️ Doodles with 100 labels | Semi-supervised learning, Label cost |
| 7 | 🦕 Inventing dinosaur names | Self-supervised learning, Generation by sampling, Temperature |
| 8 | 🐍 Snake by trial and error | Reinforcement learning, Delayed reward and credit assignment, Exploration versus exploitation, Multi-agent learning |
| 9 | 🔍 Whodunnit solver | Symbolic reasoning, Deduction, Knowledge graphs |
| 10 | 🕵️ Unreliable witnesses | Probabilistic reasoning, Bayesian updating, Abductive reasoning, Causal inference |
| 11 | 🌳 Snake by lookahead | Search, Planning depth, Planning versus learning |
| 12 | 🖍️ Drawn clues | Neuro-symbolic systems, Error propagation |
| 13 | 💬 Language | Language comprehension, Word embeddings and analogical reasoning, Transformers and attention, Language generation, Commonsense reasoning |
| 14 | 🧮 Thinking before answering | Chain-of-thought, Reasoning models |
| 15 | 🐾 The pet-naming machine | Pretraining, Fine-tuning, Reinforcement learning from human feedback, Over-optimisation |
| 16 | 👁️ Vision | Convolution, Vision generation, Stroke-based generation |
| 17 | 🔊 Speech and audio | Spectrograms, Speech comprehension, Audio generation |
| 18 | 🗣️ Play it, see it | Shared embeddings, Multimodal comprehension, Multimodal generation |
| 19 | 🎬 Recommending and forecasting | Recommendation, Forecasting |
| 20 | 🚀 Lunar lander | Control, Learning continuous actions, The gap between simulation and reality |
| 21 | 🪐 Rediscovering gravity | AI for science, Discovering laws, Noise and evidence |
| 22 | 🔦 Opening the black boxes | Interpretability, Safety, Fairness, Human-AI interaction |
| 23 | 🌐 How general is it? | Narrow AI, AGI, Superintelligence |

## How a level works

- **Intro:** each level opens with a short explanation under its title.
- **Missions:** one per concept, unlocked one at a time. A mission ticks itself off when the learner actually does the thing, not when they press "next". A "✨ New mission unlocked" popup and a bar at the bottom of the screen show what to do next.
- **Getting started:** the first control to use pulses, with a "👇 Tap here to start" hint, and nothing trains or plays until the learner presses it.
- **Seeing the result:** when a mission completes, whatever was running pauses so the result stays on screen. Follow-up popups get extra reading time before the next mission appears.
- **Progress:** saved in the browser (localStorage), so the hub shows which levels and missions are done.
- **No microphone:** the sound levels (17 and 18) use built-in recordings.
- **Private:** everything trains and runs in the browser. Nothing is sent to a server, including a photo the learner tries in Level 23.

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
