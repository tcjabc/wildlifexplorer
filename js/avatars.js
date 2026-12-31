// An explorer's picture: the letter of their name on their colour, or an ink icon they chose
// (profile.avatarIcon). "Choose your picture" is opened by the pencil on the picker (js/profiles.js),
// with no sum: it can change nothing else about them.
import { h, mount, reducedMotion } from './dom.js';
import { t, tx, bi, label, plain } from './i18n.js';
import { state, onChange, updateProfile, groupById } from './store.js';
import { icon } from './icons.js';

// The icons on offer. To add one: a line here, its name in js/icon-art.js and what it is called, a
// string key (a card group's icon and an explorer's face have names already: groups.json, post.json).
// Taking one out is safe: whoever has it gets their letter back.
export const AVATAR_GROUPS = [
  { id: 'animals', icons: [
    ['mammals'],
    ['birds'],
    ['reptiles'],
    ['fish'],
    ['invertebrates'],
    ['prehistoric'],
    ['microscopic'],
    ['chick', 'avatar.chick'],
    ['babies', 'heading.babies'],
    ['paw', 'avatar.paw'],
  ] },
  { id: 'explorers', icons: [
    ['face-juno'],
    ['face-wren'],
    ['face-tully'],
    ['face-slate'],
    ['face-pip'],
    ['explorer', 'avatar.explorer'],
  ] },
  { id: 'nature', icons: [
    ['plants'],
    ['conservation'],
    ['forests', 'layer.forests'],
    ['reefs', 'layer.reefs'],
    ['relief', 'layer.relief'],
    ['plates', 'layer.plates'],
    ['sun', 'avatar.sun'],
    ['night', 'info.night.key.night'],
    ['star', 'avatar.star'],
    ['rain', 'layer.rain'],
    ['ice', 'avatar.ice'],
    ['cloud', 'avatar.cloud'],
  ] },
  { id: 'kit', icons: [
    ['binder', 'nav.binder'],
    ['notes', 'nav.notes'],
    ['globe', 'nav.globe'],
    ['world-explorer'],
    ['camera', 'avatar.camera'],
    ['pencil', 'notes.tool.pencil'],
    ['palette', 'avatar.palette'],
    ['ruler', 'notes.tool.ruler'],
    ['hourglass', 'avatar.hourglass'],
    ['packs', 'nav.packs'],
    ['badges', 'nav.badges'],
    ['quiz', 'nav.quiz'],
    ['home', 'avatar.home'],
    ['bulb', 'avatar.bulb'],
    ['heart', 'avatar.heart'],
  ] },
];
const OFFERED = new Set(AVATAR_GROUPS.flatMap(g => g.icons.map(([name]) => name)));
const nameOf = ([name, key]) => (key ? t(key) : groupById(name)?.name ?? state.post.explorers[name.replace('face-', '')]);

export function initial(name) {
  const s = (name ?? '').trim();
  const first = typeof Intl.Segmenter === 'function'
    ? [...new Intl.Segmenter().segment(s)][0]?.segment
    : [...s][0];
  return (first ?? '?').toLocaleUpperCase();
}

// The icon to show for an explorer, or null for the letter: also for a name this app doesn't have
// (chosen on a device with a newer one).
export const pictureOf = p => (OFFERED.has(p.avatarIcon) ? p.avatarIcon : null);

export function avatar(p, cls = '') {
  const name = pictureOf(p);
  return h('span', { class: ['avatar', name && 'avatar--icon', cls].filter(Boolean).join(' '), 'data-avatar': p.avatar, 'aria-hidden': 'true' },
    name ? icon(name) : initial(p.name));
}

// The sheet. One tap picks and saves; Done, Escape or a deleted explorer closes it. Resolves then.
export function choosePicture(id) {
  const find = () => state.profiles.find(p => p.id === id);
  const p = find();
  if (!p) return Promise.resolve();
  return new Promise(resolve => {
    const now = h('div', { class: 'avpick__now' });
    const options = new Map(); // icon name, or null for the letter -> its button
    const option = (name, face, text) => {
      const btn = h('button', {
        class: 'avpick__option', type: 'button', 'data-icon-choice': name ?? 'letter', 'aria-label': text,
        onclick: () => updateProfile(id, { avatarIcon: name }),
      }, face);
      options.set(name, btn);
      return btn;
    };
    const letter = option(null, [avatar({ ...p, avatarIcon: null }), tx('avatar.letter')], null);
    letter.classList.add('avpick__option--letter');
    const groups = AVATAR_GROUPS.map(g => {
      const heading = h('h3', { class: 'avpick__heading', id: `avpick-${g.id}`, tabindex: -1 }, tx(`avatar.group.${g.id}`));
      const section = h('section', { 'aria-labelledby': heading.id }, heading,
        h('div', { class: 'avpick__grid' }, g.icons.map(entry =>
          option(entry[0], avatar({ ...p, avatarIcon: entry[0] }), plain(nameOf(entry))))));
      return { ...g, heading, section };
    });
    const scroller = h('div', { class: 'avpick__scroll' }, letter, groups.map(g => g.section));
    const jump = g => {
      scroller.scrollTo({ top: g.section.offsetTop - scroller.offsetTop, behavior: reducedMotion() ? 'auto' : 'smooth' });
      g.heading.focus({ preventScroll: true });
    };
    const jumps = h('nav', { class: 'avpick__jumps', 'aria-label': label('avatar.jump') }, groups.map(g =>
      h('button', { class: 'avpick__jump', type: 'button', onclick: () => jump(g) }, icon(g.icons[0][0]), tx(`avatar.group.${g.id}`))));

    const finish = () => { stop(); dialog.close(); dialog.remove(); resolve(); };
    const dialog = h('dialog', { class: 'sheet avpick', 'aria-labelledby': 'avpick-title' },
      h('div', { class: 'avpick__top' }, now, h('h2', { class: 'avpick__title', id: 'avpick-title' }, tx('avatar.title'))),
      jumps, scroller,
      h('button', { class: 'btn btn--primary btn--big avpick__done', type: 'button', onclick: finish }, tx('pack.done')));
    // What is chosen comes from the store, so a change from another device shows here too.
    const draw = () => {
      const cur = find();
      if (!cur) { finish(); return; }
      mount(now, avatar(cur, 'avatar--big'), h('span', { class: 'avpick__name' }, bi({ en: cur.name, zh: cur.name })));
      for (const [name, btn] of options) btn.setAttribute('aria-pressed', String(name === pictureOf(cur)));
    };
    const stop = onChange('profiles', draw);
    dialog.addEventListener('cancel', e => { e.preventDefault(); finish(); });
    document.body.append(dialog);
    draw();
    dialog.showModal();
    // Start on the picture they have now, in view.
    const chosen = options.get(pictureOf(p));
    chosen.focus({ preventScroll: true });
    if (chosen !== letter) scroller.scrollTop = chosen.offsetTop - scroller.offsetTop - scroller.clientHeight / 2;
  });
}
