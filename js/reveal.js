// Opening a pack: post from the explorers (js/post.js). Packs open oldest first, one at a time, and
// only when the child chooses.
// 1. The postcard, with a clue about one of the cards. It is skipped when the pack has no clue.
// 2. The envelope. Swipe across its strip, either way, and the strip peels off under the finger. Far
//    enough and it comes away; stop early and it closes up again. The pack's cards are collected at
//    this moment.
// 3. The first card, a photo print, slides up out of the envelope with a shine.
// 4. Flick the card up: it flies to its group tab in the binder, which bumps and counts up,
//    and the next card rises. Repeat for every card in the pack; the clue's card comes last.
// 5. Any badges earned, then a summary of the pack's cards.
// Buttons ("Tap to open", "Next card") do the same for small children.
import { h, mount, reducedMotion } from './dom.js';
import { tx } from './i18n.js';
import { state, openPack as claimPack, unopenedPacks, progress, dropById } from './store.js';
import { celebrate } from './celebrate.js';
import { cardsOf, clueOf, envelopeFront, envelopeStrip, postcard, print } from './post.js';
import { confetti, chimeReveal, chimeGood } from './fx.js';
import { track, spring, tween, clamp, lerp, haptic } from './gesture.js';

const cssNum = name => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name));
const wait = ms => new Promise(r => setTimeout(r, reducedMotion() ? 0 : ms));

let running = false;

function overlay() {
  const scrim = h('div', { class: 'reveal__scrim reveal__scrim--desk' });
  const el = h('div', { class: 'reveal', role: 'dialog', 'aria-modal': 'true' }, scrim);
  document.body.append(el);
  requestAnimationFrame(() => el.classList.add('is-open'));
  return { el, scrim };
}

// A hidden page has no layout (every size is 0), so wait until the page is shown and the
// pack has a size before measuring it.
async function laidOut(el) {
  while (document.hidden || !el.offsetWidth) {
    await new Promise(r => (document.hidden
      ? document.addEventListener('visibilitychange', r, { once: true })
      : requestAnimationFrame(r)));
  }
}

function scene(ui, ...children) {
  const el = h('div', { class: 'reveal__scene' }, children);
  ui.el.querySelector('.reveal__scene')?.remove();
  ui.el.append(el);
  return el;
}

// Where the card should fly: its group tab if it's on screen, otherwise the Binder button.
function binderTarget(groupId) {
  const tab = document.querySelector(`.tab[data-group="${groupId}"]`);
  if (tab) {
    tab.scrollIntoView({ block: 'nearest', inline: 'center' });
    const r = tab.getBoundingClientRect();
    if (r.width && r.bottom > 0 && r.top < innerHeight) return { el: tab, rect: r };
  }
  const nav = document.querySelector('.nav__item[href="#/binder"]');
  return nav ? { el: nav, rect: nav.getBoundingClientRect() } : null;
}

function bump(target, groupId) {
  if (!target) return;
  const count = target.el.querySelector('.tab__count');
  if (count) {
    const p = progress(groupId);
    count.textContent = `${p.n}/${p.total}`;
  }
  target.el.classList.remove('is-bumping');
  void target.el.offsetWidth; // restart the animation
  target.el.classList.add('is-bumping');
  target.el.addEventListener('animationend', () => target.el.classList.remove('is-bumping'), { once: true });
}

// Series and week of a pack, for its label.
function seriesWeek(record) {
  const drop = dropById(record.dropId);
  return drop ? { series: drop.series, week: drop.week }
    : { series: Math.floor(record.seq / state.seriesDrops) + 1, week: (record.seq % state.seriesDrops) + 1 };
}

// Returns 'next' (open the next pack), 'done', 'see' (a card was tapped) or 'gone' (the
// pack had already been opened, e.g. in another tab).
async function openOne(ui, record) {
  const clue = clueOf(record);
  const cards = cardsOf(record);
  // The first card sits on top of the stack inside the envelope.
  const slots = cards.map(card => ({ card, el: h('div', { class: 'pack__card' }, print(card)) }));
  const strip = envelopeStrip();
  const curl = h('div', { class: 'pack__curl', hidden: true });
  const rip = h('div', { class: 'pack__rip' }, strip, curl); // turned round for a swipe to the left
  const pack = h('div', { class: 'pack' }, h('div', { class: 'pack__inside' }), [...slots].reverse().map(s => s.el),
    envelopeFront(cards, h('span', { class: 'pack__group' }, tx('pack.label', seriesWeek(record)))), rip, h('span', { class: 'pack__hand', 'aria-hidden': 'true' }));
  const letter = clue && postcard(record, clue);
  const post = h('div', { class: ['post', letter && 'is-reading'] }, letter, h('div', { class: 'post__envelope' }, pack));
  const title = h('p', { class: 'reveal__title' }, tx(letter ? 'post.title' : 'reveal.title'));
  const help = h('p', { class: 'reveal__help' }, tx('pack.cut'));
  const openBtn = h('button', { class: 'btn btn--accent btn--big', type: 'button' }, tx('post.open'));
  const tapBtn = h('button', { class: 'btn btn--soft pack__tap', type: 'button' }, tx('reveal.tap'));
  const next = h('button', { class: 'btn btn--accent btn--big', type: 'button' }, tx('reveal.next'));
  const actions = h('div', { class: 'reveal__actions', hidden: true }, next);
  const counter = h('p', { class: 'reveal__more', hidden: true });
  scene(ui, title, post, help, openBtn, tapBtn, actions, counter);
  await laidOut(pack);

  // Size the cards inside the envelope. offsetWidth/Height ignore the transforms around it.
  const W = pack.offsetWidth, H = pack.offsetHeight;
  const stripH = H * (cssNum('--pack-strip') / 100);
  const cardW = Math.round(W * 0.86), cardH = Math.round(cardW * 1.25);
  const topNow = Math.round(stripH * 0.5);
  for (const s of slots) {
    for (const [k, v] of Object.entries({ width: cardW, height: cardH, left: (W - cardW) / 2, top: topNow })) s.el.style.setProperty(k, `${v}px`);
  }

  // ---- 1. read the postcard ----
  openBtn.hidden = !letter;
  help.hidden = tapBtn.hidden = Boolean(letter);
  if (letter) {
    await new Promise(resolve => {
      openBtn.addEventListener('click', resolve, { once: true });
      post.addEventListener('click', resolve, { once: true }); // or a tap on either of them
    });
    openBtn.hidden = true;
    help.hidden = tapBtn.hidden = false;
    mount(title, tx('reveal.title'));
    post.classList.remove('is-reading');
  }

  // ---- 2. peel the strip ----
  await new Promise(resolve => {
    let dir = 1, torn = 0, done = false, closing = false, lastTick = 0, cancel = null;
    const tab = strip.firstElementChild.offsetWidth;
    // Peeled as far as x: from the left, or from the right with the strip turned round (dir -1).
    const peel = x => {
      torn = x;
      const on = x > 1, len = Math.min(x, tab + x * 0.34);
      curl.hidden = !on;
      if (!on) { strip.style.removeProperty('clip-path'); return; }
      strip.style.setProperty('clip-path', `inset(-4px ${-tab}px -4px ${x}px)`);
      curl.style.setProperty('left', `${x - len}px`);
      curl.style.setProperty('width', `${len}px`);
      curl.style.setProperty('transform', `rotate(${Math.min(38, 12 + x * 0.12)}deg)`);
    };
    const begin = d => {
      cancel?.(); // a finger takes over from the button's own swipe
      dir = d;
      if (dir < 0) rip.style.setProperty('transform', 'scaleX(-1)'); else rip.style.removeProperty('transform');
      pack.classList.add('is-cutting');
    };
    const finish = () => {
      if (done) return;
      done = true;
      cancel?.();
      tween({ from: torn, to: W, duration: 160, onUpdate: peel, onDone: () => { haptic(20); chimeReveal(); resolve(); } });
    };
    // Not far enough: the strip closes up again.
    const closeUp = () => {
      if (done) return;
      closing = true;
      cancel = tween({ from: torn, to: 0, duration: 260, onUpdate: peel, onDone: () => { closing = false; pack.classList.remove('is-cutting'); } });
    };
    track(pack, {
      start: ({ y }) => !done && !closing && !post.classList.contains('is-reading') && y - pack.getBoundingClientRect().top < stripH * 2.4,
      lock: ({ axis, dx }) => {
        if (axis !== 'x') return false;
        lastTick = 0;
        begin(dx < 0 ? -1 : 1);
        return true;
      },
      move: ({ dx }) => {
        if (done) return;
        peel(clamp(dx * dir, 0, W));
        if (torn / W - lastTick > 0.15) { lastTick = torn / W; haptic(5); }
        if (torn > W * 0.7) finish();
      },
      end: closeUp,
      cancel: closeUp, // the browser took the finger over
    });
    tapBtn.addEventListener('click', () => {
      if (done || closing || torn) return;
      begin(1);
      cancel = tween({ from: 0, to: W * 0.75, duration: 650, ease: t => t, onUpdate: peel, onDone: finish });
    });
  });

  // The pack is open: its cards are collected now, whatever happens next.
  const badges = await claimPack(record.id);
  if (!badges) return 'gone';

  // ---- 3. the strip flies off ----
  tapBtn.hidden = true;
  help.hidden = true;
  pack.classList.add('is-cut');
  strip.hidden = true;
  if (!reducedMotion()) {
    curl.animate([{ opacity: 1 }, { transform: 'translate(25%, -260%) rotate(78deg)', opacity: 0 }],
      { duration: 460, easing: 'cubic-bezier(.4,0,.8,.6)', fill: 'forwards' });
  } else {
    curl.hidden = true;
  }
  await wait(220);

  // ---- 4. one card at a time: rise, then flick into the binder ----
  const centered = (H - cardH) / 2 - topNow;
  for (const [i, { card, el }] of slots.entries()) {
    const last = i === slots.length - 1;
    const pose = { x: 0, y: 0, r: 0, s: 1 };
    // While moving the card uses a transform; at rest it has none, so it isn't drawn as a bitmap.
    const place = () => {
      if (!pose.x && !pose.y && !pose.r && pose.s === 1) el.style.removeProperty('transform');
      else el.style.setProperty('transform', `translate(${pose.x}px, ${pose.y}px) rotate(${pose.r}deg) scale(${pose.s})`);
    };

    // Rise out of the pack…
    await new Promise(r => spring({ from: 0, to: -H * 0.55, stiffness: 120, damping: 16, onUpdate: y => { pose.y = y; place(); }, onDone: r }));
    el.classList.add('is-out', 'is-shining');
    if (last) pack.classList.add('is-empty');
    if (clue?.card === card) el.querySelector('.print__photo').append(h('span', { class: 'print__told' }, tx('post.told')));
    // …then come forward, centred (the empty pack drops away under the last one).
    await new Promise(r => tween({ from: 0, to: 1, duration: 420, onUpdate: u => { pose.y = lerp(-H * 0.55, centered, u); place(); }, onDone: r }));
    // Settle: move the resting position into top (a whole pixel) and drop the transform.
    el.style.setProperty('top', `${Math.round(topNow + pose.y)}px`);
    pose.y = 0;
    place();
    confetti(ui.el, last ? 48 : 24);
    mount(next, tx(last ? 'reveal.done' : 'reveal.next'));
    mount(counter, tx('pack.count', { n: i + 1, total: slots.length }));
    mount(help, tx('pack.flick'));
    actions.hidden = false;
    counter.hidden = false;
    help.hidden = false;

    await new Promise(resolve => {
      let flown = false, cancel = null;
      const fly = () => {
        if (flown) return;
        flown = true;
        cancel?.();
        next.removeEventListener('click', fly);
        actions.hidden = true;
        help.hidden = true;
        ui.scrim.classList.add('is-faint');
        const target = binderTarget(card.group);
        const from = el.getBoundingClientRect();
        const start = { ...pose };
        const dx = target ? target.rect.left + target.rect.width / 2 - (from.left + from.width / 2) : 0;
        const dy = target ? target.rect.top + target.rect.height / 2 - (from.top + from.height / 2) : -innerHeight;
        const endScale = target ? Math.max(0.08, (target.rect.height / from.height) * start.s) : 0.1;
        haptic(15);
        tween({
          from: 0, to: 1, duration: 560, ease: t => t * t * (3 - 2 * t),
          onUpdate: u => {
            pose.x = start.x + dx * u;
            pose.y = start.y + dy * u - Math.sin(Math.PI * u) * 60; // a little arc
            pose.r = start.r + 20 * u;
            pose.s = lerp(start.s, endScale, u);
            place();
            el.style.setProperty('opacity', String(1 - clamp((u - 0.85) / 0.15)));
          },
          onDone: () => {
            el.hidden = true;
            bump(target, card.group);
            haptic(25);
            chimeGood();
            ui.scrim.classList.remove('is-faint');
            resolve();
          },
        });
      };
      const rest = { ...pose };
      track(el, {
        start: () => !flown,
        lock: () => { cancel?.(); return true; },
        move: ({ dx, dy }) => { pose.x = rest.x + dx; pose.y = rest.y + dy; pose.r = dx * 0.06; place(); },
        end: ({ dy, vy }) => {
          if ((dy < -90 && vy < -150) || vy < -900 || dy < -220) { fly(); return; }
          // Not a flick: spring back to the middle.
          const start = { ...pose };
          cancel = spring({ from: 1, to: 0, velocity: 0, onUpdate: k => {
            pose.x = lerp(rest.x, start.x, k); pose.y = lerp(rest.y, start.y, k); pose.r = start.r * k;
            if (k === 0) { pose.x = 0; pose.y = 0; pose.r = 0; }
            place();
          } });
        },
      });
      next.addEventListener('click', fly);
    });
  }

  // ---- 5. badges, then the summary ----
  await celebrate(badges, ui);
  return summary(ui, cards);
}

// Every card from the pack. Tapping one opens it; more packs can be opened from here.
function summary(ui, cards) {
  ui.scrim.classList.remove('is-faint'); // a badge flying to its tab leaves it faint
  const left = unopenedPacks().length;
  return new Promise(resolve => {
    const done = h('button', { class: ['btn btn--big', left ? 'btn--soft' : 'btn--accent'], type: 'button', onclick: () => resolve('done') }, tx('pack.done'));
    const more = left > 0 && h('button', { class: 'btn btn--accent btn--big', type: 'button', onclick: () => resolve('next') }, tx('pack.openNext', { n: left }));
    const tiles = cards.map(card => print(card, { link: true }));
    tiles.forEach(t => t.addEventListener('click', () => resolve('see')));
    scene(ui,
      h('p', { class: 'reveal__title' }, tx('pack.summary', { n: cards.length })),
      h('div', { class: 'reveal__cards' }, tiles),
      h('div', { class: 'reveal__actions' }, done, more));
  });
}

// Open the oldest unopened pack, and more if the child asks for them.
export async function openPacks(onDone) {
  if (running || !unopenedPacks().length) return;
  running = true;
  const ui = overlay();
  try {
    for (let pack = unopenedPacks()[0]; pack; pack = unopenedPacks()[0]) {
      ui.scrim.classList.remove('is-faint');
      const act = await openOne(ui, pack);
      if (act !== 'next' && act !== 'gone') break;
      await wait(250);
    }
  } finally {
    ui.el.classList.remove('is-open');
    setTimeout(() => ui.el.remove(), 250);
    running = false;
    onDone?.();
  }
}

export const revealing = () => running;
