// The heading grid on an open card: eight buttons, the same icon, colour and place on every card, so
// children who can't read yet learn them. Every one is lit on every card: one with nothing of its own
// shows its icon big on the stage, so nothing ever moves or greys out. Topic cards have a set of their own, with where, heart
// and bulb in the same places. Plain data in and out, so it can be tested without a page (tests/headings.test.mjs).
//
// Each heading names the stage views it would like, best first; the first this card can show is
// used. To add one (a Stepper, say):
//   1. a line in VIEW_HAS here: can this card show it?
//   2. a builder of the same name in js/stage-views.js
//   3. its name in the `views` of a heading, or in a card's own "stage": { "<heading>": "<view>" }
// A heading's entry in "stage" can instead be the view's own data, an object (Habitat's picture,
// js/habitat.js): the heading then shows its usual views, and the view reads its data from there.
import { modesFor } from './compare-data.js';
import { habitatOf } from './habitat.js';
import { foodOf } from './food.js';
import { babiesOf, behaviourOf, dykOf, stagePicture } from './stage-pictures.js';
import { DRAWING_NAMES } from './topic-art.js';

const filled = p => p && (p.en || p.zh);
const shown = (p, preview) => filled(p) && (!p.todo || preview);

// icon: its name in js/icon-art.js. slot: the place in the grid, 1–8, and the colour (--head-<slot> in css/tokens.css).
// text: the Fact File section read out and shown under the grid.
export const SPECIES_HEADINGS = [
  { id: 'habitat', slot: 1, icon: 'home', label: 'ff.habitat', text: 'habitat', views: ['habitat', 'placeholder'] },
  { id: 'food', slot: 2, icon: 'food', label: 'ff.foodAndHunting', text: 'foodAndHunting', views: ['food', 'placeholder'] },
  { id: 'babies', slot: 3, icon: 'babies', label: 'heading.babies', text: 'breeding', views: ['babies', 'placeholder'] },
  { id: 'behaviour', slot: 4, icon: 'paw', label: 'ff.behaviour', text: 'behaviour', views: ['profile', 'behaviour', 'placeholder'] },
  { id: 'size', slot: 5, icon: 'ruler', label: 'heading.size', views: ['compare', 'placeholder'] },
  { id: 'where', slot: 6, icon: 'where', label: 'card.where', views: ['map', 'placeholder'] },
  { id: 'status', slot: 7, icon: 'heart', label: 'heading.status', text: 'conservation', views: ['status', 'seal', 'placeholder'] },
  { id: 'dyk', slot: 8, icon: 'bulb', label: 'ff.didYouKnow', text: 'didYouKnow', views: ['dyk', 'placeholder'] },
];

export const TOPIC_HEADINGS = [
  { id: 'what', slot: 1, icon: 'question', label: 'heading.what', views: ['drawing', 'picture', 'placeholder'] },
  { id: 'how', slot: 2, icon: 'gear', label: 'heading.how', views: ['drawing', 'picture', 'placeholder'] },
  { id: 'who', slot: 3, icon: 'eye', label: 'heading.who', views: ['related', 'picture', 'placeholder'] },
  { id: 'when', slot: 4, icon: 'clock', label: 'heading.when', views: ['drawing', 'picture', 'placeholder'] },
  { id: 'wow', slot: 5, icon: 'star', label: 'heading.wow', views: ['drawing', 'picture', 'placeholder'] },
  { id: 'where', slot: 6, icon: 'where', label: 'card.where', views: ['map', 'placeholder'] },
  { id: 'help', slot: 7, icon: 'heart', label: 'heading.help', views: ['drawing', 'picture', 'placeholder'] },
  { id: 'dyk', slot: 8, icon: 'bulb', label: 'ff.didYouKnow', views: ['drawing', 'picture', 'placeholder'] },
];

export const TOPIC_GROUPS = new Set(['behavior', 'world-explorer', 'conservation', 'how-animals-work']);
export const isTopic = card => TOPIC_GROUPS.has(card.group);
export const headingSet = card => (isTopic(card) ? TOPIC_HEADINGS : SPECIES_HEADINGS);

// A topic card's three facts, until it says which heading each belongs to ("factHeadings").
const TOPIC_FACTS = ['what', 'wow', 'dyk'];

// Sounds live in audio/calls/, like the pictures in img/: nothing else is ever played.
export const hasCall = c => /^audio\/calls\/[a-z0-9-]+\.(m4a|mp3|ogg)$/.test(c.call?.file ?? '');

// A heading's recorded narration, if the card has one: "narration": { "habitat": { "en": file, "zh":
// file } }. The files to play, in order, for the language mode; none means nothing plays.
const NARRATION = /^audio\/narration\/[a-z0-9-]+\.(m4a|mp3|ogg)$/;
export function narrationFiles(card, heading, mode = 'both') {
  const n = card.narration?.[heading] ?? {};
  return (mode === 'zh' ? [n.zh] : mode === 'en' ? [n.en] : [n.en, n.zh]).filter(f => NARRATION.test(f ?? ''));
}

export const hasMap = c => Boolean(c.map?.areas?.length || c.range || c.mapBounds);

// Can this card show a view? ctx: { preview, lookalikes, related } (how many it has to show); the
// heading that asks, for a view that depends on it (a drawing).
// `placeholder` always can: the heading's own icon, big on the paper, until the card has something
// of its own to show there (docs/stage-gaps.md). `gallery` and `photo` (the same) are the card's
// pictures, when no heading is lit.
export const VIEW_HAS = {
  gallery: () => true,
  habitat: c => Boolean(habitatOf(c)),
  photo: () => true,
  placeholder: () => true,
  food: c => foodOf(c).length > 0,
  babies: c => Boolean(babiesOf(c)),
  behaviour: c => Boolean(behaviourOf(c)),
  dyk: c => Boolean(dykOf(c)),
  profile: c => Boolean(c.profile?.callouts?.length && c[c.profile.image ?? 'photo']?.file),
  compare: (c, { lookalikes = 0 }) => {
    const m = modesFor(c);
    return m.length || m.weight || m.lifespan || lookalikes > 0;
  },
  map: c => hasMap(c) || Boolean(c.continents?.length || c.place),
  status: c => Boolean(c.status),
  // No Red List rating: its Status seal (js/status-art.js), a hand-kept "statusSeal" on the card.
  seal: c => !c.status && Boolean(c.statusSeal),
  // A drawing a topic card names for this heading (js/topic-art.js): "stage": { "<heading>": { "drawing": … } }.
  drawing: (c, ctx, heading) => DRAWING_NAMES.includes(c.stage?.[heading?.id]?.drawing),
  // A photo a topic card has for this heading (js/stage-pictures.js): "stage": { "<heading>": { image, … } }.
  picture: (c, ctx, heading) => Boolean(stagePicture(c.stage?.[heading?.id])),
  related: (c, { related = 0 }) => related > 0,
};

// The text under a heading: a list of pairs (glossary marks and all; todo text for grown-ups only).
export function textOf(card, heading, { preview = false } = {}) {
  if (isTopic(card)) {
    const map = card.factHeadings ?? TOPIC_FACTS;
    return (card.facts ?? []).filter((f, i) => map[i] === heading.id && shown(f, preview));
  }
  return heading.text ? (card.factFile?.[heading.text] ?? []).filter(p => shown(p, preview)) : [];
}

// The back of the card, the Fact File for readers: the headings that have something to read, in the
// grid's order, with nothing greyed out (it is for reading, not for learning places). Size has no
// text: its numbers are in the back's statistics block. Where reads out the continents, Status its
// badge, Who to look for the animals' names.
const BACK_EXTRA = {
  where: c => Boolean(c.continents?.length || c.taiwan),
  status: c => Boolean(c.status),
  who: (c, { related = 0 }) => related > 0,
};
export const backSections = (card, ctx = {}) => headingsFor(card, ctx)
  .filter(x => x.id !== 'size' && (x.text.length > 0 || Boolean(BACK_EXTRA[x.id]?.(card, ctx))));

// Which view a heading shows on this card: the card's own choice if it can, else the first it can.
export function viewFor(card, heading, ctx = {}) {
  const can = id => Boolean(VIEW_HAS[id]?.(card, ctx, heading));
  const own = card.stage?.[heading.id];
  return typeof own === 'string' && can(own) ? own : heading.views.find(can) ?? null;
}

// The grid for a card: every heading in its place, with what it shows. Every one is lit and can be
// tapped: a heading with nothing of its own shows its placeholder; with no text, the back has no
// section to bring into view.
export function headingsFor(card, ctx = {}) {
  return headingSet(card).map(heading => {
    const view = viewFor(card, heading, ctx);
    const text = textOf(card, heading, ctx);
    return { ...heading, view, text };
  });
}
