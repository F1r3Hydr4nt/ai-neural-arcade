# Interactive AI tutorial series: plan

Dec 8, 2026 · Freddie Honohan

## Overview

The series teaches the main methods and applications of AI through 23 interactive tutorials in five parts. Each tutorial builds one small working model that trains in the learner's browser.

| Part | Tutorials | Covers |
| --- | --- | --- |
| 1. Foundations | 1 to 4 | Neurons, hidden layers, backpropagation, optimisation |
| 2. The learning types | 5 to 8 | Unsupervised, semi-supervised, self-supervised and reinforcement learning |
| 3. Reasoning and planning | 9 to 12 | Symbolic, probabilistic and causal reasoning, search, neuro-symbolic systems |
| 4. Applications | 13 to 21 | Language, vision, speech, audio, multimodal, decision and action, science |
| 5. Cross-cutting fields | 22 and 23 | Interpretability, safety, fairness, human-AI interaction, generality |

Four design decisions run through the whole series:

- **Controls only.** Learners never write code. Every tutorial uses train, pause, step and reset buttons plus sliders.
- **Six doodle categories.** The drawings are bed, bird, cat, dog, house and tree, because these words appear in both the Quick, Draw! doodle dataset and the Speech Commands audio dataset.
- **Comprehension (input) and Generation (output).** Every model is tagged by direction: comprehension takes an input and works out what it means, generation makes a new output, and some models do both. The pair is introduced on the landing page, with generation first named in tutorial 2 (painting), comprehension in tutorial 4 (naming doodles), and both joined in tutorial 5 (squeeze and redraw). Tutorials 13, 16, 17 and 18 then split their concepts along the same line.
- **A pet whodunnit.** The mystery in tutorials 9, 10 and 12 has the cat, the dog and the bird as suspects and the bed, the house and the tree as locations, so the doodle recogniser can read drawn clues.

Under each tutorial, every new concept is followed by a note in brackets saying how the tutorial introduces it.

Parts 1 and 2 are taken in order. Parts 3 and 4 can follow in either order, except that tutorial 12 needs tutorial 9, and tutorials 14 and 15 need tutorial 13.

## Part 1: Foundations

### 1. One-neuron Pong

A single neuron learns paddle control from recordings of a perfect player, then plays live.

- **Weights and bias** (shown as sliders the learner first sets by hand, trying to make the paddle follow the ball)
- **Error** (a counter of how often the neuron's move disagrees with the recorded player's)
- **Gradient descent** (each press of Step nudges the sliders in the direction that lowers the error, and a loss chart falls as it repeats)
- **Training versus inference** (a switch freezes the sliders and hands the paddle to the neuron for a live game)

### 2. Teaching a network to paint

A network maps canvas coordinates to ink or no ink, aiming at a smiley face.

- **Limits of one neuron** (however long it trains, a single neuron can only ink one side of a straight line)
- **Hidden layers** (a slider adds hidden neurons, each shown as a thumbnail of the one edge it draws, and the edges combine into curves)
- **Backpropagation** (a step-through animation traces the error at one pixel backwards through the network, lighting up each weight by its share of the blame)
- **Learning rate** (a slider where too low makes the picture crawl into shape and too high makes it flicker and never settle)

### 3. Evolving Flappy Bird

A population of birds improves across generations.

- **Evolutionary optimisation** (fifty birds with random weights fly at once, and the ones that get furthest are copied with small mutations into the next generation)
- **Swarm optimisation** (a toggle switches to a swarm in which every bird drifts toward the settings of the best bird so far)
- **Optimisation as separate from learning** (the network from tutorial 2 is reused with backpropagation switched off, and it still improves from a score alone)

### 4. Doodle recogniser

A deep network names drawings from the six categories.

- **Supervised learning at scale** (thousands of labelled doodles replace the handful of recordings, and the learner draws their own to test it)
- **Deep networks** (a layer slider shows accuracy rising as layers are added)
- **Overfitting and test sets** (the chart shows two curves: accuracy on training doodles keeps climbing while accuracy on held-back doodles stalls)
- **Inductive reasoning** (the learner draws a cat the network has never seen and it is still recognised, which is named as generalising from examples)

## Part 2: The learning types

### 5. Doodles with no labels

Clustering plus an autoencoder that redraws its input.

- **Unsupervised learning** (the labels are removed and the doodles sort themselves into groups on a map; revealing the true categories afterwards shows how close the groups came)
- **Reconstruction error** (the network squeezes each doodle through a narrow bottleneck and redraws it, with original and redraw side by side)
- **Learned representations** (a slider moves through the bottleneck values and morphs a cat into a dog)

### 6. Doodles with 100 labels

A classifier that also learns from the unlabeled remainder.

- **Semi-supervised learning** (a toggle lets the classifier borrow the features from tutorial 5, and accuracy jumps compared with using the 100 labels alone)
- **Label cost** (a slider for the number of labels plots accuracy against labelling effort)

### 7. Inventing dinosaur names

A next-character model makes up plausible new names.

- **Self-supervised learning** (the model hides the next letter of each real name and guesses it, so the data supplies its own answers)
- **Generation by sampling** (names appear letter by letter, with bars showing the probability of each possible next letter)
- **Temperature** (a slider running from safe and repetitive names to wild and unpronounceable ones)

### 8. Snake by trial and error

An agent learns Snake from rewards, then meets a rival.

- **Reinforcement learning** (the snake gets no examples, only points for food and a penalty for dying, and improves over hundreds of visible attempts)
- **Delayed reward and credit assignment** (a replay fades a trail backwards from each piece of food, showing which earlier moves receive credit)
- **Exploration versus exploitation** (a slider sets how often the snake tries a random move: too little and it gets stuck in habits, too much and it never settles)
- **Multi-agent learning** (a second snake competes for the same food, and each one's strategy shifts in response to the other's)

## Part 3: Reasoning and planning

### 9. Whodunnit solver

A rule engine works out which pet stole the sausages.

- **Symbolic reasoning** (nothing is trained; the facts and if-then rules are written on screen in plain sentences)
- **Deduction** (each press of Step fires one rule and adds one new fact until a single suspect remains, with every conclusion traceable to its rules)
- **Knowledge graphs** (the clues appear as a web of animals, places and objects joined by labelled links, and switching a clue off shows which conclusions collapse)
- **Constraint solving** (a Sudoku solver applies the same elimination idea, crossing out impossible numbers cell by cell)

### 10. Unreliable witnesses

The same mystery, with testimony that can't be fully trusted.

- **Probabilistic reasoning** (each suspect has a probability bar, and testimony moves the bars without ruling anyone out)
- **Bayesian updating** (a reliability slider per witness controls how far that witness's statement moves the bars)
- **Abductive reasoning** (the engine reports the most likely explanation for all the evidence and how sure it is, never a proof)
- **Causal inference** (the learner compares finding muddy paw prints with planting them, and sees that planted evidence says nothing about the suspect)

### 11. Snake by lookahead

A planner that searches paths, raced against the learned snake.

- **Search** (before each move, the candidate paths are drawn on the board as a branching tree)
- **Planning depth** (a slider sets how many moves ahead to look: deeper avoids traps but takes longer per move)
- **Planning versus learning** (a race shows the planner playing well with no training but thinking slowly, and the learned snake needing training but then moving instantly)

### 12. Drawn clues

The doodle recogniser reads sketched evidence for the whodunnit solver.

- **Neuro-symbolic systems** (the learner sketches a clue, the network from tutorial 4 names it, and the name enters the rule engine from tutorial 9 as a fact)
- **Error propagation** (a deliberately ambiguous sketch gets misread, and the rule engine confidently deduces the wrong culprit from it)

## Part 4: Applications

### 13. Language

A review classifier, a word map, and a small transformer that writes.

- **Language comprehension** (the learner types a review and a meter swings positive or negative, with each word shaded by how much it pushed)
- **Word embeddings and analogical reasoning** (words sit on a map, and the learner picks three for the model to complete the analogy by arithmetic on their positions)
- **Transformers and attention** (hovering over a word draws lines to the earlier words the model is drawing on)
- **Language generation** (the model continues a typed prompt letter by letter)
- **Commonsense reasoning** (preset questions with obvious answers that the small model gets wrong, showing what patterns in text alone miss)

### 14. Thinking before answering

The transformer does addition with and without written steps.

- **Chain-of-thought** (a toggle compares a model that answers directly with one that writes out each carry, with accuracy bars side by side)
- **Reasoning models** (a slider sets how many steps the model may write before answering, plotting accuracy against time taken)

### 15. The pet-naming machine

The text model becomes a name generator tuned to the learner's taste.

- **Pretraining** (a toggle compares starting from tutorial 13's weights with starting from scratch, which takes far longer)
- **Fine-tuning** (as training on real pet names proceeds, a live sample panel drifts from prose to names)
- **Reinforcement learning from human feedback** (the learner gives thumbs up or down to batches of names, and a before-and-after gallery plus an approval chart show the shift)
- **Over-optimisation** (rewarding one style repeatedly makes a variety meter drop as the names converge)

### 16. Vision

A convolutional doodle classifier and a model that draws new doodles.

- **Convolution** (a small filter slides across a doodle and lights up on edges and corners, matching tutorial 4's accuracy with far fewer weights)
- **Vision generation** (the learner picks a category and the model draws a new example, with tutorial 5's morph slider now producing drawings on demand)
- **Stroke-based generation** (the learner starts a drawing and a pretrained model finishes it stroke by stroke)

### 17. Speech and audio

A six-word recogniser and a melody generator.

- **Spectrograms** (the learner speaks into the microphone and sees their voice as a picture of pitch over time, which turns sound into an image problem)
- **Speech comprehension** (the network type from tutorial 16 is trained on those pictures; the learner says "cat" and can add their own recordings and retrain)
- **Audio generation** (a next-note model trained on folk tunes, presented as tutorial 7's next-letter idea applied to music, with the same temperature slider)

### 18. Say it, see it

Spoken words and doodles in one model.

- **Shared embeddings** (spoken words and doodles sit on one map, and training visibly pulls each word toward its matching drawings)
- **Multimodal comprehension** (the learner says a word and the app picks the matching doodles from a grid, then the reverse)
- **Multimodal generation** (a spoken word is placed on the map and handed to tutorial 16's generator, which draws it)

### 19. Recommending and forecasting

A film recommender and a time-series forecaster.

- **Recommendation** (the learner rates ten films, is placed on a taste map near similar viewers, and gets predicted ratings for unseen films)
- **Forecasting** (the learner hides the end of a series, the model predicts it with a widening uncertainty band, and the truth is then revealed)

### 20. Lunar lander

A controller learns to touch down without crashing.

- **Control** (the learner flies the lander by hand first, then hands over to the controller)
- **Learning continuous actions** (the reward idea from Snake is reused, but with throttle amounts in place of four moves, and sliders for how much fuel and soft landings are rewarded)
- **The gap between simulation and reality** (a gravity and wind slider is changed after training, and the controller tuned for one world struggles in another)

### 21. Rediscovering gravity

A model recovers the law of gravitation from simulated orbits.

- **AI for science** (the model is given only planet positions over time and learns to predict the next ones)
- **Discovering laws** (a search over simple formulas ranks candidates by fit, with the inverse-square law rising to the top)
- **Noise and evidence** (a measurement-noise slider shows that with noisy data several wrong formulas fit equally well)

## Part 5: Cross-cutting fields

### 22. Opening the black boxes

The earlier models are examined for what they learned and how they fail.

- **Interpretability** (the Pong neuron's sliders read directly as "follow the ball", then the doodle network shows no such readable neuron and needs a heatmap of which pixels mattered)
- **Safety** (a reward slider on Snake switches from eating to surviving, the snake circles forever, and this is linked back to the collapsed names in tutorial 15)
- **Fairness** (a slider skews the training doodles toward one drawing style, and an accuracy table by style shows who the model now fails)
- **Human-AI interaction** (the learner bets on whether the classifier is right, with and without its confidence shown, and the score reveals over-trust in confident mistakes)

### 23. How general is it?

Every earlier model is tested outside its task.

- **Narrow AI** (the doodle recogniser is shown photographs and the Pong neuron is given Snake, and both fail)
- **AGI** (a grid of models against tasks is nearly all blank, and generality is defined as one system filling a whole row)
- **Superintelligence** (the grid gains a human-level line for each task, and the term is defined as one system above that line in every column)
