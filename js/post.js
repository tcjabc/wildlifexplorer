// Packs as post from the explorers: who sent each card, the clue on the postcard, and how the
// postcard, the envelope and the photo prints are drawn. The names, who sends which group, and each
// pack's clue are in data/post.json; the words are the post.* strings in lang/. js/reveal.js moves them.
import { h, svg } from './dom.js';
import { bi, tx, dateText } from './i18n.js';
import { icon } from './icons.js';
import { state, thumbOf, mainImage } from './store.js';
import { picture } from './components.js';
import { plainPair } from './glossary.js';
import { stagePicture, topicPictures, dykOf } from './stage-pictures.js';

export const senderOf = card => state.post.senders[card.group];
const nameOf = who => state.post.explorers[who];
const portrait = who => icon(`face-${who}`, { cls: 'sender' });
export const stamp = who => h('span', { class: 'stamp', 'aria-hidden': 'true' }, portrait(who));

// A pack's clue: { card, fact, image, who }, or null when none is chosen for it (then there is no
// postcard, only the envelope). "fact" counts from 1; "picture" is the stage picture taped on, for a
// topic card, which has no habitat.
export function clueOf(record) {
  const c = state.post.clues[record.dropId];
  const card = c && record.cardIds.includes(c.card) ? state.byId.get(c.card) : null;
  const fact = card?.facts?.[c.fact - 1];
  if (!fact) return null;
  return { card, fact: plainPair(fact), image: stagePicture(card.stage?.[c.picture ?? 'habitat']), who: senderOf(card) };
}

// The pack's cards in the order they come out: the clue's card last.
export function cardsOf(record) {
  const cards = record.cardIds.map(id => state.byId.get(id)).filter(Boolean);
  const last = clueOf(record)?.card;
  return last ? [...cards.filter(c => c !== last), last] : cards;
}

function postmark(card, due) {
  const text = (y, size, s) => svg('text', { x: 38, y, 'font-size': size }, s);
  const day = dateText(due, { day: 'numeric', month: 'short' }).en.split(' ').reverse().join(' ').toUpperCase();
  return svg('svg', { class: 'postmark', viewBox: '0 0 112 76', 'aria-hidden': 'true' },
    svg('circle', { cx: 38, cy: 38, r: 33 }), svg('circle', { cx: 38, cy: 38, r: 26 }),
    [24, 34, 44, 54].map(y => svg('path', { d: `M72 ${y}q8-6 16 0t16 0` })),
    card.taiwan ? text(35, 9.5, 'TAIWAN') : text(35, 7.8, 'WILDFILE'), text(48, 11, day));
}

// The postcard: a photo of where the animal lives, the clue, and everyone who sent something.
export function postcard(record, clue) {
  const senders = [...new Set([...cardsOf(record)].reverse().map(senderOf))];
  return h('div', { class: 'postcard' },
    clue.image && h('div', { class: 'postcard__photo' },
      h('img', { src: thumbOf(clue.image.file), alt: '', draggable: 'false' }),
      clue.card.scientificName && h('span', { class: 'postcard__lives' }, tx('post.lives'))),
    h('div', { class: 'postcard__post' }, postmark(clue.card, record.dueAt), stamp(clue.who)),
    h('div', { class: 'postcard__text' },
      h('p', null, tx('post.clue', { name: nameOf(clue.who) })),
      h('p', { class: 'postcard__clue' }, bi(clue.fact))),
    h('div', { class: 'postcard__from' }, senders.map(who => h('span', null, portrait(who), bi(nameOf(who))))));
}

// The front of the envelope, under its strip: a stamp from each sender, and the cards' groups.
export function envelopeFront(cards, label) {
  return h('div', { class: 'pack__body' },
    h('span', { class: 'pack__air' }, tx('post.air')),
    h('span', { class: 'pack__stamps' }, cards.map(c => stamp(senderOf(c)))),
    h('span', { class: 'pack__address' }, tx('post.to')),
    h('span', { class: 'pack__groups', 'aria-hidden': 'true' }, cards.map(c => h('span', null, icon(c.group)))),
    label);
}
const chevrons = d => svg('svg', { class: 'pack__arrows', viewBox: '0 0 28 20', 'aria-hidden': 'true' }, svg('path', { d }));
export const envelopeStrip = () => h('div', { class: 'pack__strip' },
  h('span', { class: 'pack__tab' }), chevrons('M12 3L4 10L12 17M24 3L16 10L24 17'), chevrons('M4 3L12 10L4 17M16 3L24 10L16 17'), h('span', { class: 'pack__tab pack__tab--end' }));

// A find: the card as a photo print with its sender's stamp. A topic card has no photo of its own, so
// it borrows one from inside. link: the print opens the card.
export function print(card, { link = false } = {}) {
  const inside = mainImage(card) ? null : dykOf(card) ?? topicPictures(card)[0]?.[1];
  const who = senderOf(card);
  return h(link ? 'a' : 'div', { class: 'print', 'data-group': card.group, href: link ? `#/card/${encodeURIComponent(card.id)}` : null },
    h('span', { class: 'print__tape', 'aria-hidden': 'true' }, icon(card.group)),
    h('span', { class: 'print__photo' }, inside ? picture({ ...card, photo: inside }) : picture(card), stamp(who)),
    h('span', { class: 'print__name' }, bi(card.name), tx('post.from', { name: nameOf(who) }, 'print__from')));
}
