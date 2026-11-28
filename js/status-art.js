// The Status seal: a big round badge for a card the Red List scale doesn't cover, read from its
// picture and colour first, its words second. One frame for every kind (a thick-outlined disc in
// the kind's colour, the picture in the middle, the words on a pill under it); the kinds differ
// only in colour and picture. Drawn for WildFile as SVG built here, coloured by the .seal__ classes
// in css/card.css (tokens only). Nothing to fetch.
//   treasure  gold medal, a fish with a crown: Taiwan's national treasure fish (the salmon)
//   ne        white, a magnifier with a "?": nobody has rated it yet (Not Evaluated)
//   ex        black, a bone: gone long ago, only bones are left (Extinct)
import { h, svg } from './dom.js';
import { tx } from './i18n.js';

const path = (d, cls) => svg('path', { d, class: cls });
const circle = (cx, cy, r, cls) => svg('circle', { cx, cy, r, class: cls });

// A shape outlined as one piece: the same parts drawn twice, first fat in the outline colour,
// then filled on top, so the lines where the parts overlap don't show.
const outlined = (parts, cls) => [
  svg('g', { class: 'seal__under' }, parts()),
  svg('g', { class: cls }, parts()),
];

// The medal's scalloped edge: 16 bumps round the disc.
function scallops(cx, cy, r, bumps = 16, depth = 7) {
  const pts = Array.from({ length: bumps * 2 }, (_, i) => {
    const a = (i * Math.PI) / bumps - Math.PI / 2, rr = i % 2 ? r - depth : r;
    return [cx + Math.cos(a) * rr, cy + Math.sin(a) * rr];
  });
  // Round bumps: a curve through every outer point, with the inner points as its controls.
  let d = `M${((pts.at(-1)[0] + pts[0][0]) / 2).toFixed(1)} ${((pts.at(-1)[1] + pts[0][1]) / 2).toFixed(1)}`;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    d += `Q${p[0].toFixed(1)} ${p[1].toFixed(1)} ${((p[0] + q[0]) / 2).toFixed(1)} ${((p[1] + q[1]) / 2).toFixed(1)}`;
  }
  return d + 'Z';
}

const ART = {
  treasure: () => [
    // Ribbon tails behind the medal.
    path('M70 150L52 196L72 186L84 202L98 156Z', 'seal__ribbon'),
    path('M130 150L148 196L128 186L116 202L102 156Z', 'seal__ribbon'),
    path(scallops(100, 96, 86), 'seal__disc'),
    circle(100, 96, 64, 'seal__field'),
    // The fish, its tail and gill, and its crown.
    ...outlined(() => [
      path('M50 116C64 94 110 92 130 114C110 136 66 138 50 116Z'),
      path('M127 114L146 100L142 114L146 128Z'),
    ], 'seal__fish'),
    path('M80 104C85 110 85 120 80 126', 'seal__gill'),
    circle(64, 112, 4.5, 'seal__eye'),
    path('M56 101L52 71L64 83L72 61L80 83L92 71L88 101Z', 'seal__crown'),
    circle(72, 91, 5.5, 'seal__jewel'),
    // Sparkles.
    path('M124 50L128 60L138 64L128 68L124 78L120 68L110 64L120 60Z', 'seal__spark'),
    path('M142 76L144 81L149 83L144 85L142 90L140 85L135 83L140 81Z', 'seal__spark'),
  ],
  ne: () => [
    circle(100, 100, 86, 'seal__disc'),
    circle(100, 100, 70, 'seal__ring'),
    // The magnifier: rim and handle as one, the glass inside, a question mark in the glass.
    ...outlined(() => [
      circle(90, 90, 44),
      svg('rect', { x: 117, y: 108, width: 22, height: 44, rx: 11, transform: 'rotate(-45 128 130)' }),
    ], 'seal__handle'),
    circle(90, 90, 32, 'seal__glass'),
    path('M76 80C76 64 104 62 104 78C104 90 90 90 90 102', 'seal__mark'),
    circle(90, 116, 5.5, 'seal__dot'),
  ],
  ex: () => [
    circle(100, 100, 86, 'seal__disc'),
    circle(100, 100, 70, 'seal__ring'),
    // A big old bone, lying across.
    svg('g', { transform: 'rotate(-35 100 100)' }, outlined(() => [
      svg('rect', { x: 64, y: 89, width: 72, height: 22, rx: 4 }),
      circle(60, 88, 15), circle(60, 112, 15), circle(140, 88, 15), circle(140, 112, 15),
    ], 'seal__bone')),
  ],
};

// The words under the picture: the Red List's own words where it has some.
const WORDS = { treasure: 'status.treasure', ne: 'status.NE', ex: 'status.EX' };

export const SEAL_KINDS = Object.keys(ART);

export function statusSeal(kind) {
  if (!ART[kind]) return null;
  return h('figure', { class: 'seal', 'data-status': kind },
    svg('svg', { class: 'seal__art', viewBox: '0 0 200 206', 'aria-hidden': 'true', focusable: 'false' }, ART[kind]()),
    h('figcaption', { class: 'badge seal__words' }, tx(WORDS[kind])));
}
