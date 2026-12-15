// Level 10 model: the Level 9 mystery as probabilities. Pure functions, no DOM.
// A "world" is one way the pets could have been spread over the places (6 possibilities).
// The cake was kept in the house, so the thief is whichever pet was in the house.
import { PETS, PLACES, EMOJI, AT } from '../09-whodunnit/logic.js';
export { PETS, PLACES, EMOJI, AT };

export const KEPT = 'house';

// All 6 worlds: w[pet] = place.
export const WORLDS = (() => {
  const out = [];
  const perm = (left, acc) => {
    if (!left.length) { out.push(Object.fromEntries(PETS.map((p, i) => [p, acc[i]]))); return; }
    left.forEach((q, i) => perm(left.filter((_, j) => j !== i), [...acc, q]));
  };
  perm(PLACES, []);
  return out;
})();
export const thiefIn = w => PETS.find(p => w[p] === KEPT);

// Witnesses each claim "the <pet> was <place>". Reliability r = how often this witness gets such claims right.
export const WITNESSES = [
  { id: 'owl', icon: '🦉', name: 'Owl', pet: 'bird', place: 'tree', r: 0.8, quote: 'I saw the bird up in the tree all evening.' },
  { id: 'mouse', icon: '🐭', name: 'Mouse', pet: 'cat', place: 'house', r: 0.75, quote: 'The cat was in the house! I hid from it.' },
  { id: 'frog', icon: '🐸', name: 'Frog', pet: 'dog', place: 'house', r: 0.6, quote: 'No, the dog was in the house. I heard it bark.' },
];

// Muddy paw prints next to the cake: how likely they are, depending on who was in the house.
// The bird has no paws; the cat dislikes mud; the dog loves it.
export const PRINTS_LIK = { dog: 0.7, cat: 0.5, bird: 0.02 };

// Likelihood of one witness statement in a world.
export const witnessLik = (wt, r, w) => (w[wt.pet] === wt.place ? r : 1 - r);
// prints: 'none' (not looked at) or 'found' (observed).
// tests: the paw experiment. Walking the cat through mud makes prints that match the ones by the cake, so only
// a cat in the house could have left them; the dog's prints do not match, so the dog cannot have.
export function printsLik(mode, w, tests = {}) {
  if (mode !== 'found') return 1;
  const t = thiefIn(w);
  if (tests.cat) return t === 'cat' ? 1 : 0;
  if (tests.dog && t === 'dog') return 0;
  return PRINTS_LIK[t];
}

// evidence = { heard: {owl: bool, ...}, r: {owl: 0.8, ...}, prints: 'none'|'found', tests: {cat: bool, dog: bool} }
export function posterior(ev) {
  const raw = WORLDS.map(w => {
    let l = 1 / WORLDS.length;
    for (const wt of WITNESSES) if (ev.heard[wt.id]) l *= witnessLik(wt, ev.r[wt.id], w);
    return l * printsLik(ev.prints, w, ev.tests);
  });
  const z = raw.reduce((a, b) => a + b, 0);
  return raw.map(v => v / z);
}
export function suspectProbs(post) {
  const s = Object.fromEntries(PETS.map(p => [p, 0]));
  WORLDS.forEach((w, i) => { s[thiefIn(w)] += post[i]; });
  return s;
}
// P(pet was at place) for the "where was everyone" grid.
export function placeProbs(post) {
  const g = Object.fromEntries(PETS.map(p => [p, Object.fromEntries(PLACES.map(q => [q, 0]))]));
  WORLDS.forEach((w, i) => { for (const p of PETS) g[p][w[p]] += post[i]; });
  return g;
}
// Explanations = worlds ranked by probability, each with the witnesses it says were mistaken.
export function explanations(ev) {
  const post = posterior(ev);
  return WORLDS.map((w, i) => ({
    w, p: post[i], thief: thiefIn(w),
    wrong: WITNESSES.filter(wt => ev.heard[wt.id] && w[wt.pet] !== wt.place),
    right: WITNESSES.filter(wt => ev.heard[wt.id] && w[wt.pet] === wt.place),
  })).sort((a, b) => b.p - a.p);
}
// How strongly one statement pushes: odds multiplier for worlds where it is true.
export const oddsFactor = r => r / (1 - r);
export const statement = wt => `the ${wt.pet} was ${AT[wt.place]}`;
