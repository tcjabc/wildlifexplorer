// Stage pictures: a heading's own photos in a card's "stage" in data/animals.json, each { image,
// credit: { author, license, licenseUrl, sourceUrl } } with image a WebP in our own img/. Habitat
// (js/habitat.js) and Food (js/food.js) build on this; Babies, Behaviour and Did You Know are one
// static photo each: "stage": { "babies" | "behaviour" | "dyk": { image, credit } }. Plain data,
// tested in tests/stage-pictures.test.mjs.

const FILE = /^img\/[a-z0-9-]+\.webp$/;

// A stage picture as a picture record like card.photo: { file, author, license, licenseUrl,
// sourceUrl }, plus, where the entry has them, its own alt text { en, zh } and its focus { x, y }
// (what must stay in view when the stage crops it, as fractions of the width and height). Null when
// it isn't one it can show.
const fraction = v => typeof v === 'number' && v >= 0 && v <= 1;
export function stagePicture(entry) {
  if (!entry || typeof entry !== 'object' || !FILE.test(entry.image ?? '')) return null;
  const pic = { file: entry.image, ...(entry.credit ?? {}) };
  if (entry.alt?.en || entry.alt?.zh) pic.alt = entry.alt;
  if (fraction(entry.focus?.x) && fraction(entry.focus?.y)) pic.focus = entry.focus;
  return pic;
}

// A topic card's photos under its own headings (js/headings.js TOPIC_HEADINGS): "stage": { "<heading>":
// { image, credit, alt, focus, place } }. Did You Know is the dyk entry, as on species cards (dykOf);
// these are the others, as [heading, picture] pairs in the grid's order. place: where it was taken,
// for the record (nothing shows it yet).
export const TOPIC_PICTURE_HEADINGS = ['what', 'how', 'who', 'when', 'wow', 'help'];
export const topicPictures = card => TOPIC_PICTURE_HEADINGS
  .map(id => [id, stagePicture(card?.stage?.[id])]).filter(([, pic]) => pic);

// The card's photo of its young, or null.
export const babiesOf = card => stagePicture(card?.stage?.babies);

// The card's photo of the behaviour its text names, or null.
export const behaviourOf = card => stagePicture(card?.stage?.behaviour);

// The card's photo of its Did You Know fact, or null.
export const dykOf = card => stagePicture(card?.stage?.dyk);
