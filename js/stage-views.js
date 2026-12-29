// The stage: the large picture side of an open card. It shows one view at a time. Every view is a
// builder here, under the name js/headings.js knows it by (see there for adding one):
//   build(card, ctx, heading) → { el, replay?, stop?, layout? }
//     ctx: { onCredit, onMap, onCall }. heading: the heading that asked for it, or null.
//     replay: run its animation again. stop: it is leaving, stop whatever it started.
//     layout(w, h): the stage has this size now, in card px (when shown, and whenever it changes,
//       as on turning the device). It keeps what the view is showing: no new animation, no reset.
//   A view whose picture takes taps of its own (anywhere, not only on its buttons) marks its element
//   data-taps: on one page a tap on the stage otherwise goes back to the card's photo.
import { h, mount, reducedMotion } from './dom.js';
import { bi, label, plain, tx } from './i18n.js';
import { state, thumbOf } from './store.js';
import { picture, statusBadge } from './components.js';
import { statusSeal } from './status-art.js';
import { topicDrawing } from './topic-art.js';
import { callable, mapButton, relatedItem, relatedOf } from './cardparts.js';
import { comparePanel, partner } from './compare.js';
import { PARTNERS, modesFor, startWith, whoOf } from './compare-data.js';
import { lookalikePanel, lookalikesOf } from './lookalikes.js';
import { hasMap } from './headings.js';
import { icon } from './icons.js';
import { coverBox, findOnBox, habitatOf, isFound } from './habitat.js';
import { foodOf } from './food.js';
import { babiesOf, behaviourOf, dykOf, stagePicture } from './stage-pictures.js';
import { haptic } from './gesture.js';
import { magnifier, featureOf } from './magnifier.js';
import { placeMap, worldMap } from './worldmap.js';

const cssNum = name => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name));

const KINDS = ['photo', 'illustration'];

// The card's pictures, photo first, kept as separate files. With both, two dots at the bottom swap
// them (no swipe: sideways changes card). One small button in the corner gives the credits.
function gallery(card, { onCredit, onCall }) {
  const kinds = KINDS.filter(k => card[k]?.file);
  const frame = callable(card, h('div', { class: 'stage-pic' }), onCall);
  let showing = kinds[0];
  const pick = h('div', { class: 'stage-pic__dots', role: 'radiogroup', 'aria-label': label('card.pictureKind') });
  function show(kind) {
    showing = kind;
    mount(frame, picture(card, { kind }),
      kind && h('button', {
        class: 'cover__credit', type: 'button', 'aria-label': label('card.credit'), onclick: () => onCredit?.(kind),
      }, icon(kind === 'photo' ? 'camera' : 'palette')),
      kinds.length > 1 && pick);
    pick.querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.kind === showing)));
  }
  if (kinds.length > 1) {
    pick.append(...kinds.map(kind => h('button', {
      class: 'stage-pic__dot', type: 'button', role: 'radio', 'data-kind': kind,
      'aria-label': label(`card.${kind}`), onclick: () => show(kind),
    })));
  }
  show(showing);
  return { el: frame };
}

// One stage picture (js/stage-pictures.js) filling the stage, with the credit button in its corner.
// alt: the heading's label key; cls: the view's own class.
// alt: a label key, unless the picture has alt text of its own. Its focus, if it has one, stays in
// view however the stage crops it.
function stagePhoto(pic, alt, cls, onCredit) {
  const img = h('img', {
    class: 'pic', src: pic.file, alt: pic.alt ? plain(pic.alt) : label(alt), decoding: 'async',
    srcset: `${thumbOf(pic.file)} 480w, ${pic.file} 1200w`, sizes: '(min-width: 700px) 600px, 100vw',
    'data-fallback': thumbOf(pic.file),
  });
  if (pic.focus) img.style.setProperty('object-position', `${+(pic.focus.x * 100).toFixed(1)}% ${+(pic.focus.y * 100).toFixed(1)}%`);
  const credit = h('button', { class: 'cover__credit', type: 'button', 'aria-label': label('card.credit'), onclick: onCredit }, icon('camera'));
  return { frame: h('div', { class: ['stage-pic', cls] }, img, credit), img };
}

// A heading with nothing of its own yet: its icon, big on the paper (docs/stage-gaps.md).
function placeholder(card, ctx, heading) {
  return {
    el: h('div', { class: 'stage-pic stage-placeholder' },
      h('div', { class: 'stage-emoji', role: 'img', 'aria-label': heading ? label(heading.label) : '' },
        heading && icon(heading.icon)))
  };
}

// Its young: one photo, nothing to do but look.
function babies(card, { onCredit }) {
  return { el: stagePhoto(babiesOf(card), 'heading.babies', 'stage-babies', () => onCredit?.('babies')).frame };
}

// What it does: one photo of the behaviour its text names. The Profile magnifier, where a card has
// one, comes first (js/headings.js).
function behaviour(card, { onCredit }) {
  return { el: stagePhoto(behaviourOf(card), 'ff.behaviour', 'stage-behaviour', () => onCredit?.('behaviour')).frame };
}

// Did you know: one photo of the card's fact.
function dyk(card, { onCredit }) {
  return { el: stagePhoto(dykOf(card), 'ff.didYouKnow', 'stage-dyk', () => onCredit?.('dyk')).frame };
}

// Where it lives: a photo of its real home. When the animal is in it (find), a tap on the animal
// rings it, buzzes once and shows its silhouette; a tap anywhere else does nothing. No timer, no
// score, no words. The picture is cropped to the stage around the animal, so it is always in view.
function habitat(card, { onCredit }) {
  const hab = habitatOf(card);
  const { find } = hab;
  const { frame, img } = stagePhoto(hab, 'ff.habitat', 'stage-habitat', () => onCredit?.('habitat'));
  if (find) img.style.setProperty('object-position', `${find.x * 100}% ${find.y * 100}%`);
  if (!find) return { el: frame };

  const sil = card.silhouette?.file;
  const ring = h('span', { class: 'habitat__ring', 'aria-hidden': 'true' });
  const found = h('span', { class: 'habitat__found', 'aria-hidden': 'true' },
    sil ? h('img', { class: 'habitat__shape', src: sil, alt: '' }) : icon('tick'));
  let lit = false;
  // The picture's box on the card (card px, before the card is scaled to the screen).
  const box = () => (img.naturalWidth ? coverBox(img.naturalWidth, img.naturalHeight, img.offsetWidth, img.offsetHeight, find.x, find.y) : null);
  const place = () => {
    const b = box();
    if (!lit || !b) return;
    const c = findOnBox(find, b);
    ring.style.setProperty('left', `${c.x}px`);
    ring.style.setProperty('top', `${c.y}px`);
    ring.style.setProperty('width', `${2 * c.r}px`);
  };
  frame.dataset.taps = ''; // a tap that finds nothing stays here (js/card-open.js)
  frame.addEventListener('click', e => {
    if (e.target.closest('button')) return;
    const b = box();
    const r = img.getBoundingClientRect();
    if (!b || !r.width) return;
    const k = img.offsetWidth / r.width;
    if (!isFound(find, b, (e.clientX - r.left) * k, (e.clientY - r.top) * k)) return;
    haptic(40);
    lit = true;
    place();
    // Again on every find: the ring and the silhouette pop in once more.
    for (const el of [ring, found]) { el.remove(); frame.append(el); }
    frame.classList.add('is-found');
  });
  return { el: frame, layout: place };
}

// The interactive of the two cards that have one so far: numbered labels on the picture. Tap one to
// ring it, see it through the magnifier and read about it in the box underneath; tap it again, or
// the picture, to close.
function profile(card) {
  const kind = card.profile.image ?? 'photo';
  const callouts = card.profile.callouts;
  const filled = p => p && (p.en || p.zh);
  const pic = h('div', { class: 'profile__pic' }, picture(card, { kind }));
  const loupe = magnifier(pic, card[kind].file, callouts);

  const marks = callouts.map((c, i) => {
    const f = featureOf(c);
    const btn = h('button', {
      class: 'profile__mark', type: 'button', 'aria-pressed': 'false',
      'aria-label': `${label('card.feature', { n: i + 1 })}: ${[c.en, c.zh].filter(Boolean).join(' / ')}`,
      onclick: e => { e.stopPropagation(); pick(i); },
    }, String(i + 1));
    btn.style.setProperty('left', `${f.x * 100}%`);
    btn.style.setProperty('top', `${f.y * 100}%`);
    return btn;
  });
  pic.append(h('div', { class: 'profile__marks' }, marks));

  const detail = h('div', { class: 'profile__detail', 'aria-live': 'polite' });
  const showDetail = i => mount(detail, i == null
    ? h('p', { class: 'stat__hint' }, tx('card.profileHint'))
    : [h('p', { class: 'profile__detail-name' }, h('span', { class: 'callouts__no', 'aria-hidden': 'true' }, String(i + 1)), bi(callouts[i])),
      filled(callouts[i].detail) && h('p', { class: 'profile__detail-text' }, bi(callouts[i].detail))]);
  const pick = i => {
    loupe.show(i);
    const on = loupe.current();
    marks.forEach((m, n) => { m.classList.toggle('is-lit', n === on); m.setAttribute('aria-pressed', String(n === on)); });
    showDetail(on);
  };
  pic.addEventListener('click', () => pick(null));
  showDetail(null);
  return { el: h('div', { class: 'stage-profile', 'data-taps': '' }, pic, detail) };
}

// What it eats, one food at a time (js/food.js): its photo filling the stage, prey always alive, or
// its emoji big on the paper when it has no photo. Under it, where the gallery's dots sit, one emoji
// per food; the lit one is showing. It opens on the first; nothing moves by itself, and the photo
// takes no swipe (sideways still changes card). The camera gives the credit of the photo showing. A tap on
// the photo stays on the food, on one page too (data-taps, js/card-open.js).
function food(card, { onCredit }) {
  const items = foodOf(card);
  const frame = h('div', { class: 'stage-pic stage-food', 'data-taps': '' });
  const credit = h('button', { class: 'cover__credit', type: 'button', 'aria-label': label('card.credit') }, icon('camera'));
  const pick = h('div', { class: 'stage-pic__dots food-pick', role: 'radiogroup', 'aria-label': label('ff.foodAndHunting') },
    items.map((item, i) => h('button', {
      class: 'food-pick__btn', type: 'button', role: 'radio', 'aria-checked': 'false',
      'aria-label': `${label('ff.foodAndHunting')} ${i + 1}`, onclick: () => show(i),
    }, h('span', { 'aria-hidden': 'true' }, item.icon))));
  let on = 0;
  credit.addEventListener('click', () => onCredit?.('food', items[on].pic));
  function show(i) {
    on = i;
    const { icon: emoji, pic } = items[i];
    mount(frame,
      pic
        ? h('img', {
          class: 'pic', src: pic.file, alt: label('ff.foodAndHunting'), decoding: 'async',
          srcset: `${thumbOf(pic.file)} 480w, ${pic.file} 1200w`, sizes: '(min-width: 700px) 600px, 100vw',
          'data-fallback': thumbOf(pic.file),
        })
        : h('div', { class: 'stage-emoji' }, h('span', { 'aria-hidden': 'true' }, emoji)),
      pic && credit, pick);
    pick.querySelectorAll('button').forEach((b, n) => b.setAttribute('aria-checked', String(n === i)));
  }
  show(0);
  return { el: frame };
}

const MODES = [['length', 'ruler', 'card.length'], ['weight', 'scales', 'card.weight'], ['lifespan', 'hourglass', 'card.lifespan']];
const whoChoice = id => (id === 'you' ? ['you', icon('explorer'), 'compare.you'] : [id, PARTNERS[id].icon, `compare.partner.${id}`]);

// A row of choices, one of them on. onPick(value). items: [value, icon or emoji, label key].
function chooser(items, on, onPick, { cls, words = true, name }) {
  const el = h('div', { class: ['cmp-toggle', cls], role: 'radiogroup', 'aria-label': label(name) },
    items.map(([value, face, key]) => h('button', {
      type: 'button', role: 'radio', class: 'cmp-toggle__btn', 'data-value': value,
      'aria-checked': String(value === on), 'aria-label': words ? null : label(key),
      onclick: () => { set(value); onPick(value); },
    }, h('span', { 'aria-hidden': 'true' }, face), words && tx(key))));
  const set = value => el.querySelectorAll('[data-value]').forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === value)));
  return el;
}

// The creature comparison, on the whole stage. You: the animal beside the child, or a grown-up, a
// cat or a car. Animal (with lookalikes): the animal beside its lookalikes.
function compare(card) {
  const modes = MODES.filter(([m]) => modesFor(card)[m]);
  const looks = lookalikesOf(card);
  const others = looks.length ? lookalikePanel(card, looks) : null;
  const panel = comparePanel(card);
  let mode = modes[0]?.[0] ?? null;
  let who = startWith(mode, state.profile, whoOf(card));
  let view = mode ? 'you' : 'animal';

  const whoRow = chooser(whoOf(card).map(whoChoice), who, value => { who = value; draw(); }, { cls: 'stage-cmp__who', name: 'compare.with' });
  function draw() {
    // A car has no birthdays: lifespans are the child's. Lookalikes need no partner.
    whoRow.hidden = mode === 'lifespan' || view === 'animal';
    if (view === 'animal') { others.show(); return; }
    panel.show(mode, partner(mode === 'lifespan' ? 'you' : who));
  }

  const you = mode && h('div', { class: 'stage-cmp__body' }, panel.el);
  const animal = others && h('div', { class: 'stage-cmp__body stage-cmp__body--scroll', 'data-scroll': '' }, others.el);
  const setView = value => {
    view = value;
    if (you) you.hidden = view !== 'you';
    if (animal) animal.hidden = view !== 'animal';
    if (view !== 'animal') others?.stop();
    draw();
  };
  const top = h('div', { class: 'stage-cmp__top' },
    you && animal && chooser([['you', icon('explorer'), 'compare.you'], ['animal', icon('paw'), 'compare.animal']], view, setView, { name: 'compare.with' }),
    modes.length > 1 && chooser(modes.map(([m, name, key]) => [m, icon(name), key]), mode, value => { mode = value; draw(); }, { words: false, name: 'heading.size' }),
    // The partners share the row when there's room, so a short stage keeps its room for the scene.
    mode && whoRow);
  if (you && animal) animal.hidden = true;

  let drawn = '';
  const el = h('div', { class: 'stage-cmp' }, top.childElementCount > 0 && top, you, animal);
  return {
    el,
    // The scenes are measured from the stage, so they are drawn once it is there; after that a
    // new size only fits the scene to it, keeping the mode and the partner.
    layout(w, height) {
      const size = `${w}x${height}`;
      if (drawn === size) return;
      const first = !drawn;
      drawn = size;
      // A stage too short for the scene and its partners (a phone on its side): the scene and its
      // modes only.
      el.dataset.short = String(el.getBoundingClientRect().height < cssNum('--stage-short'));
      if (first) draw(); else panel.resize();
    },
    replay: draw,
    stop() { panel.stop(); others?.stop(); },
  };
}

// Where it lives, as big as the stage: its range, or its continent lit up, or a pin on its place.
function map(card, { onMap }) {
  const el = h('div', { class: 'stage-map' });
  let shape = 0;
  return {
    el,
    layout(w, height) {
      const aspect = w / height;
      if (Math.abs(aspect - shape) < 0.01) return;
      shape = aspect;
      const where = label('card.where');
      const drawn = hasMap(card) ? worldMap(card, { detail: true, aspect, label: where }) : placeMap(card, { aspect, label: where });
      mount(el, mapButton(card, drawn, onMap, 'stage-map__open') ?? drawn);
    },
  };
}

const STATUS_SCALE = ['LC', 'NT', 'VU', 'EN', 'CR', 'EW', 'EX'];

// How safe the animal is: the Red List as a row of steps, with a heart on this one. Data Deficient
// and Not Evaluated aren't on the scale: just the name.
function status(card) {
  const on = STATUS_SCALE.includes(card.status);
  return {
    el: h('div', { class: 'stage-status' },
      on && h('ol', { class: 'stage-status__scale' }, STATUS_SCALE.map(code => h('li', {
        class: ['stage-status__step', code === card.status && 'is-on'], 'data-status': code.toLowerCase(),
      }, code === card.status && h('span', { class: 'stage-status__heart', 'aria-hidden': 'true' }, icon('heart')), code))),
      statusBadge(card.status)),
  };
}

// A card the scale doesn't cover (Taiwan's treasure, Not Evaluated, Extinct): its seal, big.
function seal(card) {
  return { el: h('div', { class: 'stage-status' }, statusSeal(card.statusSeal)) };
}

// A topic card's photo for its heading: one photo, nothing to do but look. The camera credits it.
function topicPicture(card, { onCredit }, heading) {
  const pic = stagePicture(card.stage?.[heading?.id]);
  return { el: stagePhoto(pic, heading.label, 'stage-picture', () => onCredit?.(heading.id, pic)).frame };
}

// A drawing for a topic card's heading (js/topic-art.js), drawn again whenever the stage changes
// shape: a tall stage (a phone held upright) gets its tall composition.
function drawing(card, ctx, heading) {
  const el = h('div', { class: 'stage-drawing', role: 'img', 'aria-label': heading ? label(heading.label) : '' });
  const entry = card.stage?.[heading?.id];
  let shape = 0;
  return {
    el,
    layout(w, height) {
      const aspect = height / w;
      if (Math.abs(aspect - shape) < 0.01) return;
      shape = aspect;
      el.dataset.aspect = aspect.toFixed(2);
      mount(el, topicDrawing(card, entry, state.cards, { aspect }));
    },
  };
}

// The animals a topic card is about.
function related(card) {
  return { el: h('div', { class: 'stage-related', 'data-scroll': '' }, h('ul', { class: 'related' }, relatedOf(card).map(relatedItem))) };
}

export const STAGE_VIEWS = {
  gallery,
  photo: gallery,
  habitat,
  profile,
  food,
  babies,
  behaviour,
  dyk,
  placeholder,
  compare,
  map,
  status,
  seal,
  drawing,
  picture: topicPicture,
  related,
};

// The stage of one card.
export function stageFor(card, ctx) {
  const el = h('div', { class: 'stage', 'data-group': card.group });
  let view = null, id = null;
  const layout = () => { if (el.offsetWidth && el.offsetHeight) view?.layout?.(el.offsetWidth, el.offsetHeight); };
  // Whenever the stage itself changes size (the device turns, the notebook opens), the view fits it.
  const watch = typeof ResizeObserver === 'function' ? new ResizeObserver(() => layout()) : null;
  watch?.observe(el);
  return {
    el,
    layout,
    show(next, heading) {
      const known = STAGE_VIEWS[next] ? next : 'gallery';
      // A placeholder, a drawing or a topic photo is the heading's own: one to the next shows the new one.
      const name = ['placeholder', 'drawing', 'picture'].includes(known) ? `${known}:${heading?.id ?? ''}` : known;
      // A picture stays put from one heading to the next.
      if (name === id || (STAGE_VIEWS[known] === STAGE_VIEWS[id] && STAGE_VIEWS[known] === gallery)) { id = name; return; }
      view?.stop?.();
      id = name;
      view = STAGE_VIEWS[known](card, ctx, heading);
      mount(el, view.el);
      layout();
      if (!reducedMotion()) view.el.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
    },
    replay: () => view?.replay?.(),
    destroy: () => { watch?.disconnect(); view?.stop?.(); },
  };
}
