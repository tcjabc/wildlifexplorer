// Drawings for the stage of a topic card's heading, where a photo can't show the idea: drawn for
// WildFile as SVG built here, coloured by tokens through classes in css/card.css. No words in them:
// the heading's text says it. A card names one in its "stage": { "<heading>": { "drawing": name, … } }.
//   taiwan-spine  Taiwan with the Central Mountain Range down its middle, like a backbone
//   taiwan-rain   the same, rain on the ridge running off west to the Strait and east to the Pacific
//   plates-push   two plates pushing together, the land between them buckling up into mountains
//   balance       an animal on a level balance with copies of a Size figure (js/compare-data.js):
//                 { "animal": card id, "partner": "adult", "count": 3 }
//   count-bars    then and now as two bars of blocks, the animal on each: { "animal", "then", "now", "per" }
//   reef-share    100 squares of sea floor with the reefs' part lit, beside four fish with a quarter lit
//   seasons       autumn (falling leaf) arrow south, spring (new leaves) arrow north, birds on both
//   day-night     day with the sun and a bird, night with the moon, stars, a bat and a moth
import { svg } from './dom.js';
import { at, RIDGE, taiwanMap } from './taiwan-art.js';
import { PARTNERS, compareImage } from './compare-data.js';

const path = (d, cls) => svg('path', { d, class: cls });
export const TALL = 1.2; // height / width: a stage taller than this is a tall one (a phone held upright)
const pt = ([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`;
const ridge = RIDGE.map(([lat, lng]) => at(lat, lng));

// Along the ridge, a fraction of the way from its north end to its south end.
function along(f) {
  const seg = f * (ridge.length - 1), i = Math.min(ridge.length - 2, Math.floor(seg)), k = seg - i;
  const [a, b] = [ridge[i], ridge[i + 1]];
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
}

// The mountains down the ridge: a row of peaks, highest in the middle, snow on the tallest.
function peaks(scale = 1) {
  const n = 11;
  return Array.from({ length: n }, (_, i) => {
    const f = i / (n - 1), [x, y] = along(f);
    const tall = (10 + 9 * Math.sin(Math.PI * Math.min(1, f * 1.15))) * scale, half = 7.5 * scale;
    const top = y - tall * 0.65, base = y + tall * 0.35;
    const peak = svg('path', { d: `M${pt([x - half, base])}L${pt([x, top])}L${pt([x + half, base])}Z`, class: 'tart__peak' });
    // Snow on the tallest: the top third of the peak, with a wavy lower edge.
    const k = 0.34, sx = half * k, sy = top + tall * k;
    const snow = tall > 15 * scale && svg('path', {
      d: `M${pt([x, top])}L${pt([x + sx, sy])}Q${pt([x + sx * 0.5, sy - tall * 0.08])} ${pt([x, sy])}Q${pt([x - sx * 0.5, sy + tall * 0.08])} ${pt([x - sx, sy])}Z`, class: 'tart__snow',
    });
    return [peak, snow];
  });
}

function arrow(from, to, cls) {
  const [x1, y1] = from, [x2, y2] = to, a = Math.atan2(y2 - y1, x2 - x1), s = 6;
  const head = [a + 2.6, a - 2.6].map(b => [x2 + Math.cos(b) * s, y2 + Math.sin(b) * s]);
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2 + (x2 > x1 ? 4 : -4);
  return path(`M${pt(from)}Q${pt([mx, my])} ${pt(to)}M${pt(head[0])}L${pt(to)}L${pt(head[1])}`, cls);
}

const DRAWINGS = {
  'taiwan-spine': () => taiwanMap('tart', path(`M${ridge.map(pt).join('L')}`, 'tart__ridge'), peaks()),

  'taiwan-rain': () => {
    // One cloud over the ridge; its rain lands on the top and runs off both ways, here and all along.
    const flows = [0.18, 0.48, 0.78].flatMap(f => {
      const [x, y] = along(f);
      return [arrow([x - 7, y + 4], [-38, y + 14], 'tart__flow'), arrow([x + 7, y + 4], [150, y + 14], 'tart__flow')];
    });
    const [cx, cy] = along(0.48);
    const cloud = path(`M${pt([cx - 20, cy - 26])}a9 9 0 0 1 6-14a12 12 0 0 1 22-4a10 10 0 0 1 16 8a8 8 0 0 1-2 10Z`, 'tart__cloud');
    const drops = [-10, 0, 10].map(dx => path(`M${pt([cx + dx, cy - 21])}l-2.4 6a2.6 2.6 0 0 0 4.8 0Z`, 'tart__drop'));
    return taiwanMap('tart', peaks(0.8), ...flows, cloud, ...drops);
  },

  // Adapted from the Globe panel's slice (js/globe-art.js sectionCrash), with the same .art__ colours.
  // On a tall stage it stands taller: everything above and below the top of the crust is stretched
  // upward and downward (more sky, deeper sea, taller mountains), the arrows and the snow kept as drawn.
  'plates-push': (card, entry, cards, { aspect = 0.6 } = {}) => {
    const ky = aspect > TALL ? Math.min(1.9, ((200 * aspect) / 120) * 0.8) : 1;
    const Y = y => 68 + (y - 68) * ky;
    const d = str => str.replace(/(-?[\d.]+) (-?[\d.]+)/g, (m, x, y) => `${x} ${+Y(+y).toFixed(1)}`);
    const peak = Y(16), up = Y(62), tip = Y(36), push = Y(76);
    return svg('svg', { class: 'tart tart--slice', viewBox: `0 ${Y(0).toFixed(1)} 200 ${(120 * ky).toFixed(1)}`, 'aria-hidden': 'true', focusable: 'false' },
      // Sky, sea, crust and hot rock run on past the frame, so a stage of any shape is filled.
      svg('rect', { x: -1000, y: -3000, width: 2200, height: 3068, class: 'art__sky' }),
      svg('rect', { x: -1000, y: Y(50), width: 2200, height: 68 - Y(50), class: 'art__sea' }),
      path(d('M-1000 84L58 84C78 82 88 62 100 60C112 62 122 82 142 84L1200 84L1200 1100L-1000 1100Z'), 'art__mantle'),
      // The crust arches up where the two plates meet; the land on it buckles into mountains.
      path(d('M-1000 68L58 68C78 66 88 46 100 44C112 46 122 66 142 68L1200 68L1200 84L142 84C122 82 112 62 100 60C88 62 78 82 58 84L-1000 84Z'), 'art__crust'),
      path(d('M40 68L64 58L80 30L92 42L100 16L110 38L120 26L136 58L160 68C140 66 116 50 100 50C84 50 60 66 40 68Z'), 'tart__land'),
      path(d('M62 64C78 52 90 54 100 38C110 54 122 52 138 64M80 62C88 54 94 56 100 46C106 56 112 54 120 62'), 'tart__fold'),
      path(`M100 ${peak}L${100 + 5 / ky} ${peak + 7}Q${100 + 2.5 / ky} ${peak + 5.5} 100 ${peak + 8}Q${100 - 2.5 / ky} ${peak + 9.5} ${100 - 5 / ky} ${peak + 7}Z`, 'tart__snow'),
      path(`M100 ${up}L100 ${tip}M100 ${tip}L94 ${tip + 6}M100 ${tip}L106 ${tip + 6}`, 'art__rise'),
      path(`M6 ${push}L36 ${push}M36 ${push}L29 ${push - 6}M36 ${push}L29 ${push + 6}`, 'tart__push'),
      path(`M194 ${push}L164 ${push}M164 ${push}L171 ${push - 6}M164 ${push}L171 ${push + 6}`, 'tart__push'));
  },

  // The Size heading's balance (css .cmp-wt), still and level: post, beam, a string down to each pan.
  // On a tall stage the arms are just long enough for the pans and the strings longer, so the
  // figures come out bigger and the balance fills the height.
  balance: (card, { animal, partner = 'adult', count = 1 }, cards = [], { aspect = 0.6 } = {}) => {
    const who = PARTNERS[partner], subject = cards.find(c => c.id === animal);
    const file = subject && compareImage(subject), cm = subject?.compare?.width;
    if (!who?.img || !file || !cm || count < 1) return null;
    // Real sizes, 1 unit = 1 cm: the animal across its silhouette (standing on its pan, whatever its
    // shape), the figure up its height.
    const tall = aspect > TALL;
    const pw = who.cm / who.ratio, ph = who.cm, gap = tall ? 6 : 8;
    const panW = Math.max(cm, count * (pw + gap)) + (tall ? 16 : 30);
    const arm = tall ? panW / 2 + 18 : 200, wide = 2 * arm + panW + 20;
    const beamY = 0;
    const panY = tall ? Math.max(230, wide * aspect * 0.92 - 124) : 230, groundY = panY + 100;
    // The frame: from the beam down on a tall stage; as approved on the others (the beam above it, on
    // the paper, which the svg's visible overflow shows).
    const top = tall ? beamY - 14 : panY - Math.max(ph, cm) - 20;
    const figure = (href, x, w, h) => svg('image', { href, x, y: panY - h, width: w, height: h, preserveAspectRatio: 'xMidYMax meet', class: 'tart__figure' });
    const side = (x, ...things) => [
      path(`M${x} ${beamY}L${x} ${panY}`, 'tart__string'),
      svg('rect', { x: x - panW / 2, y: panY, width: panW, height: 16, rx: 8, class: 'tart__pan' }),
      ...things,
    ];
    return svg('svg', { class: 'tart tart--balance', viewBox: `${-wide / 2} ${top} ${wide} ${groundY + (tall ? 14 : 10) - top}`, 'aria-hidden': 'true', focusable: 'false' },
      path(`M0 ${beamY}L0 ${groundY}`, 'tart__post'),
      svg('rect', { x: -70, y: groundY - 4, width: 140, height: 16, rx: 8, class: 'tart__base' }),
      path(`M${-arm} ${beamY}L${arm} ${beamY}`, 'tart__beam'),
      side(-arm, figure(file, -arm - cm / 2, cm, cm)),
      side(arm, Array.from({ length: count }, (_, i) => figure(who.img, arm + (i - (count - 1) / 2) * (pw + gap) - pw / 2, pw, ph))));
  },

  // Then and now, as two bars of blocks the same width, a block for every `per` animals, the
  // animal's silhouette on top of each; "then" paler. In the card's group colour.
  //   { "animal": card id, "then": 400, "now": 1200, "per": 100 }
  'count-bars': (card, { animal, then, now, per = 100 }, cards = [], { aspect = 0.6 } = {}) => {
    const subject = cards.find(c => c.id === animal), file = subject && compareImage(subject);
    if (!file || !(then > 0) || !(now > 0)) return null;
    const { H, frame } = shaped(aspect, 'tart--bars');
    const n = [Math.max(1, Math.round(then / per)), Math.max(1, Math.round(now / per))], most = Math.max(...n);
    const icon = Math.min(52, H * 0.24), ground = H - 14, room = ground - 10 - icon - 4;
    const block = room / most, width = 58;
    const bar = (cx, count, cls) => {
      const top = ground - count * block;
      return [
        svg('rect', { x: cx - width / 2, y: top, width, height: count * block, rx: 4, class: cls }),
        // A line between every two blocks: the parent can count them.
        ...Array.from({ length: count - 1 }, (_, i) => path(`M${cx - width / 2 + 3} ${ground - (i + 1) * block}L${cx + width / 2 - 3} ${ground - (i + 1) * block}`, 'tart__tick')),
        svg('image', { href: file, x: cx - icon / 2, y: top - icon - 4, width: icon, height: icon, preserveAspectRatio: 'xMidYMax meet', class: 'tart__figure' }),
      ];
    };
    return frame(
      bar(60, n[0], 'tart__bar tart__bar--then'), bar(140, n[1], 'tart__bar'),
      path(`M14 ${ground + 1.5}L186 ${ground + 1.5}`, 'tart__ground'));
  },

  // How much room against how many animals: the sea floor as 100 squares, the reefs' part of it
  // lit (`floor`, a share of one square: under 1% of the floor), and four fish, `animals` of them in
  // the reef's colour (a quarter of the sea's animals). Side by side on a wide stage, stacked on a tall one.
  'reef-share': (card, { floor = 0.7, animals = 1 } = {}, cards, { aspect = 0.6 } = {}) => {
    const { H, frame } = shaped(aspect, 'tart--share');
    const stacked = aspect > 0.95;
    const grid = stacked ? Math.min(150, (H - 40) * 0.56) : Math.min(H - 24, 96);
    const fishSize = stacked ? Math.min(44, 176 / 4) : 40;
    const block = grid + 18 + fishSize * 0.6;
    const gx = stacked ? 100 - grid / 2 : 10, gy = stacked ? (H - block) / 2 : (H - grid) / 2;
    const c = grid / 10, inset = c * 0.08;
    const cells = [];
    for (let r = 0; r < 10; r++) for (let q = 0; q < 10; q++) {
      cells.push(svg('rect', { x: gx + q * c + inset, y: gy + r * c + inset, width: c - 2 * inset, height: c - 2 * inset, rx: c * 0.15, class: 'tart__cell' }));
    }
    // The reefs: part of one square, in the bottom left corner, outlined so the eye finds it.
    const rx = gx + inset, ry = gy + 9 * c + inset, side = c - 2 * inset;
    cells.push(svg('rect', { x: rx, y: ry, width: side * floor, height: side, rx: c * 0.15, class: 'tart__cell tart__cell--reef' }));
    const spots = stacked
      ? [0, 1, 2, 3].map(i => [100 + (i - 1.5) * (fishSize + 4), gy + grid + 18 + fishSize * 0.3])
      : [[132, H / 2 - 24], [176, H / 2 - 24], [132, H / 2 + 24], [176, H / 2 + 24]];
    const fishes = spots.map(([x, y], i) => fish(x, y, fishSize, i < animals ? 'tart__fish tart__fish--reef' : 'tart__fish'));
    return frame(...cells, ...fishes);
  },

  // Two seasons: in autumn (a falling leaf) the birds fly south, the arrow down; in spring (a new
  // leaf on its twig) north, the arrow up. As on a map: north is up.
  seasons: (card, entry, cards, { aspect = 0.6 } = {}) => {
    const { H, frame } = shaped(aspect, 'tart--seasons');
    const leaf = Math.min(64, H * 0.24), top = 10 + leaf + 10, bottom = H - 12, wing = 7 + H * 0.02;
    const column = (cx, down, kind) => {
      const from = down ? top : bottom, to = down ? bottom : top, dir = down ? 1 : -1;
      const head = 14;
      return [
        path(`M${cx} ${from}L${cx} ${to - dir * head}`, `tart__arrow tart__arrow--${kind}`),
        path(`M${cx - 15} ${to - dir * head}L${cx} ${to}L${cx + 15} ${to - dir * head}Z`, `tart__arrowhead tart__arrowhead--${kind}`),
        // Its birds on its outer side, so each pair goes with its own arrow.
        ...[0.3, 0.62].map((f, i) => bird(cx + (down ? -1 : 1) * (16 + wing + i * 6), from + (to - from) * f, wing)),
        kind === 'autumn' ? fallingLeaf(cx, 10 + leaf / 2, leaf) : newLeaves(cx, 10 + leaf / 2, leaf),
      ];
    };
    return frame(column(58, true, 'autumn'), column(142, false, 'spring'));
  },

  // Day and night on one stage: the sun and a bird by day; the moon, stars, a bat and a moth by
  // night. Side by side on a wide stage, day above night on a tall one.
  'day-night': (card, entry, cards, { aspect = 0.6 } = {}) => {
    const { H, frame } = shaped(aspect, 'tart--daynight');
    const stacked = aspect > 0.95;
    // The two halves run on past the frame, so the stage is all day or night.
    const day = stacked ? svg('rect', { x: -1000, y: -1000, width: 2200, height: 1000 + H / 2, class: 'tart__day' })
      : svg('rect', { x: -1000, y: -1000, width: 1100, height: 2000 + H, class: 'tart__day' });
    const night = stacked ? svg('rect', { x: -1000, y: H / 2, width: 2200, height: 1000 + H, class: 'tart__night' })
      : svg('rect', { x: 100, y: -1000, width: 1100, height: 2000 + H, class: 'tart__night' });
    const divide = stacked ? path(`M-1000 ${H / 2}L1200 ${H / 2}`, 'tart__divide') : path(`M100 -1000L100 ${1000 + H}`, 'tart__divide');
    // Where each thing sits: in its own half, as big as the half allows.
    const half = stacked ? { w: 200, h: H / 2 } : { w: 100, h: H };
    const k = Math.min(half.w / 100, half.h / 100);
    const dx = stacked ? 0 : 100, dy = stacked ? H / 2 : 0;
    const P = (x, y, ox = 0, oy = 0) => [ox + (half.w - 100 * k) / 2 + x * k, oy + (half.h - 100 * k) / 2 + y * k];
    const [sx, sy] = P(30, 28), [bx, by] = P(66, 66);
    const [mx, my] = P(58, 34, dx, dy), [tx, ty] = P(30, 72, dx, dy);
    const stars = [[18, 18], [84, 14], [88, 58], [14, 46], [70, 86]].map(([x, y]) => P(x, y, dx, dy))
      .map(([x, y]) => star(x, y, 2.6 * k));
    return frame(day, night,
      sun(sx, sy, 15 * k), bird(bx, by, 16 * k, 'tart__bird tart__bird--day'),
      ...stars, moon(mx, my, 20 * k), bat(mx, my + 2 * k, 24 * k), moth(tx, ty, 14 * k),
      divide);
  },
};

// A frame shaped like the stage (200 wide, as tall as the stage's height / width allows), drawn on paper.
function shaped(aspect, cls) {
  const H = 200 * Math.min(1.45, Math.max(0.62, aspect || 0.6));
  return { H, frame: (...parts) => svg('svg', { class: ['tart', cls], viewBox: `0 0 200 ${H.toFixed(1)}`, 'aria-hidden': 'true', focusable: 'false' }, ...parts) };
}

// A fish, nose to the left, `size` long, centred on x, y.
function fish(x, y, size, cls) {
  const s = size / 40;
  const d = `M${x - 20 * s} ${y}C${x - 12 * s} ${y - 11 * s} ${x + 6 * s} ${y - 11 * s} ${x + 12 * s} ${y}`
    + `C${x + 6 * s} ${y + 11 * s} ${x - 12 * s} ${y + 11 * s} ${x - 20 * s} ${y}Z`
    + `M${x + 10 * s} ${y}L${x + 20 * s} ${y - 8 * s}L${x + 20 * s} ${y + 8 * s}Z`;
  return svg('g', { class: cls }, path(d, 'tart__fishbody'), svg('circle', { cx: x - 12 * s, cy: y - 2 * s, r: 1.8 * s, class: 'tart__fisheye' }));
}

// A bird in flight seen from afar: two curved wings.
const bird = (x, y, w, cls = 'tart__bird') => path(`M${x - w} ${y - w * 0.25}Q${x - w * 0.5} ${y - w * 0.65} ${x} ${y}Q${x + w * 0.5} ${y - w * 0.65} ${x + w} ${y - w * 0.25}`, cls);

// Autumn: a leaf turning in the air, its stalk up, with a little swirl behind it.
function fallingLeaf(x, y, size) {
  const s = size / 40;
  return svg('g', { transform: `rotate(-35 ${x} ${y})` },
    path(`M${x} ${y - 18 * s}C${x + 14 * s} ${y - 10 * s} ${x + 14 * s} ${y + 10 * s} ${x} ${y + 18 * s}C${x - 14 * s} ${y + 10 * s} ${x - 14 * s} ${y - 10 * s} ${x} ${y - 18 * s}Z`, 'tart__leaf tart__leaf--autumn'),
    path(`M${x} ${y - 22 * s}L${x} ${y + 14 * s}`, 'tart__vein'),
    path(`M${x - 18 * s} ${y + 4 * s}q-6 ${-6 * s} 0 ${-12 * s}`, 'tart__swirl'));
}

// Spring: a twig with two new leaves opening at its tip.
function newLeaves(x, y, size) {
  const s = size / 40;
  const leafAt = (dir) => path(`M${x} ${y}C${x + dir * 6 * s} ${y - 14 * s} ${x + dir * 18 * s} ${y - 14 * s} ${x + dir * 20 * s} ${y - 8 * s}C${x + dir * 16 * s} ${y + 2 * s} ${x + dir * 6 * s} ${y + 2 * s} ${x} ${y}Z`, 'tart__leaf tart__leaf--spring');
  return svg('g', null, path(`M${x} ${y + 18 * s}L${x} ${y - 4 * s}`, 'tart__twig'), leafAt(-1), leafAt(1),
    svg('circle', { cx: x, cy: y - 6 * s, r: 3.5 * s, class: 'tart__bud' }));
}

const star = (x, y, r) => path(`M${x} ${y - r * 2}L${x + r * 0.6} ${y - r * 0.6}L${x + r * 2} ${y}L${x + r * 0.6} ${y + r * 0.6}L${x} ${y + r * 2}L${x - r * 0.6} ${y + r * 0.6}L${x - r * 2} ${y}L${x - r * 0.6} ${y - r * 0.6}Z`, 'tart__star');

function sun(x, y, r) {
  const rays = Array.from({ length: 8 }, (_, i) => {
    const a = (i * Math.PI) / 4, c = Math.cos(a), s = Math.sin(a);
    return path(`M${x + c * (r + 4)} ${y + s * (r + 4)}L${x + c * (r + 10)} ${y + s * (r + 10)}`, 'tart__ray');
  });
  return svg('g', null, ...rays, svg('circle', { cx: x, cy: y, r, class: 'tart__sun' }));
}

const moon = (x, y, r) => svg('g', null, svg('circle', { cx: x, cy: y, r, class: 'tart__moon' }),
  svg('circle', { cx: x - r * 0.35, cy: y - r * 0.3, r: r * 0.16, class: 'tart__crater' }),
  svg('circle', { cx: x + r * 0.4, cy: y + r * 0.35, r: r * 0.12, class: 'tart__crater' }));

// A bat in flight, wings spread, seen against the moon.
function bat(x, y, w) {
  const s = w / 24;
  const d = `M${x} ${y - 4 * s}C${x + 3 * s} ${y - 9 * s} ${x + 12 * s} ${y - 10 * s} ${x + 24 * s} ${y - 6 * s}`
    + `C${x + 20 * s} ${y - 2 * s} ${x + 19 * s} ${y + 2 * s} ${x + 20 * s} ${y + 5 * s}C${x + 16 * s} ${y + 2 * s} ${x + 12 * s} ${y + 3 * s} ${x + 10 * s} ${y + 6 * s}`
    + `C${x + 7 * s} ${y + 3 * s} ${x + 4 * s} ${y + 4 * s} ${x} ${y + 7 * s}`
    + `C${x - 4 * s} ${y + 4 * s} ${x - 7 * s} ${y + 3 * s} ${x - 10 * s} ${y + 6 * s}C${x - 12 * s} ${y + 3 * s} ${x - 16 * s} ${y + 2 * s} ${x - 20 * s} ${y + 5 * s}`
    + `C${x - 19 * s} ${y + 2 * s} ${x - 20 * s} ${y - 2 * s} ${x - 24 * s} ${y - 6 * s}C${x - 12 * s} ${y - 10 * s} ${x - 3 * s} ${y - 9 * s} ${x} ${y - 4 * s}Z`
    + `M${x - 2.5 * s} ${y - 5 * s}L${x - 1.5 * s} ${y - 9 * s}L${x} ${y - 6 * s}L${x + 1.5 * s} ${y - 9 * s}L${x + 2.5 * s} ${y - 5 * s}Z`;
  return path(d, 'tart__bat');
}

// A moth, wings open, pale in the dark.
function moth(x, y, w) {
  const s = w / 14;
  const wing = dir => path(`M${x} ${y}C${x + dir * 4 * s} ${y - 12 * s} ${x + dir * 14 * s} ${y - 12 * s} ${x + dir * 14 * s} ${y - 4 * s}`
    + `C${x + dir * 14 * s} ${y + 2 * s} ${x + dir * 8 * s} ${y + 4 * s} ${x} ${y}Z`
    + `M${x} ${y}C${x + dir * 3 * s} ${y + 3 * s} ${x + dir * 10 * s} ${y + 5 * s} ${x + dir * 9 * s} ${y + 10 * s}C${x + dir * 5 * s} ${y + 11 * s} ${x + dir * 2 * s} ${y + 6 * s} ${x} ${y}Z`, 'tart__moth');
  return svg('g', null, wing(-1), wing(1),
    path(`M${x} ${y - 5 * s}L${x} ${y + 7 * s}`, 'tart__mothbody'),
    path(`M${x - 0.5 * s} ${y - 5 * s}q-3 ${-4 * s} -5 ${-5 * s}M${x + 0.5 * s} ${y - 5 * s}q3 ${-4 * s} 5 ${-5 * s}`, 'tart__feeler'));
}

export const DRAWING_NAMES = Object.keys(DRAWINGS);

// The drawing a heading's stage entry names, or null. `cards`: every card (the balance's animal);
// `aspect`: the stage's height / width (a stage taller than TALL gets the tall composition).
export function topicDrawing(card, entry, cards, { aspect } = {}) {
  const draw = DRAWINGS[entry?.drawing];
  return draw ? draw(card, entry, cards, { aspect }) : null;
}
