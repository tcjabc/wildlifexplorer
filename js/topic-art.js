// Drawings for the stage of a topic card's heading, where a photo can't show the idea: drawn for
// WildFile as SVG built here, coloured by tokens through classes in css/card.css. No words in them:
// the heading's text says it. A card names one in its "stage": { "<heading>": { "drawing": name, … } }.
//   taiwan-spine  Taiwan with the Central Mountain Range down its middle, like a backbone
//   taiwan-rain   the same, rain on the ridge running off west to the Strait and east to the Pacific
//   plates-push   two plates pushing together, the land between them buckling up into mountains
//   balance       an animal on a level balance with copies of a Size figure (js/compare-data.js):
//                 { "animal": card id, "partner": "adult", "count": 3 }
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
};

export const DRAWING_NAMES = Object.keys(DRAWINGS);

// The drawing a heading's stage entry names, or null. `cards`: every card (the balance's animal);
// `aspect`: the stage's height / width (a stage taller than TALL gets the tall composition).
export function topicDrawing(card, entry, cards, { aspect } = {}) {
  const draw = DRAWINGS[entry?.drawing];
  return draw ? draw(card, entry, cards, { aspect }) : null;
}
