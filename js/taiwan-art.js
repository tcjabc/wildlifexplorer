// Taiwan's main island, for drawings on the cards (js/topic-art.js): the outline in a frame of sea,
// and `at(lat, lng)` to put anything else on it in the same place. The outline is Natural Earth's
// 1:50m land (public domain), its 61 points simplified to 59 and projected as `at` does.
// Coloured by the .twmap__ classes in css/card.css (tokens only).
import { svg } from './dom.js';

// Plain latitude and longitude, x squeezed by cos(23.7°) so the island keeps its shape.
const LNG0 = 119.9, LAT0 = 25.4, K = 60, C = Math.cos((23.7 * Math.PI) / 180);
export const at = (lat, lng) => [(lng - LNG0) * C * K, (LAT0 - lat) * K];

const ISLAND = 'M60.9 166.8L57.5 173.8L54.8 181.3L53.7 188.3L53.8 195.5L53.0 202.0L51.6 208.5L46.3 206.6L43.4 202.0L42.7 194.4L37.4 182.6L31.9 177.5L26.8 174.9L22.9 171.1L23.4 171.5L20.5 166.4L18.3 160.9L13.7 145.5L12.2 141.8L10.1 138.4L9.5 135.0L10.2 131.3L12.2 125.7L13.3 120.1L12.4 112.4L12.8 104.8L14.2 101.5L40.1 55.3L47.1 45.5L51.4 40.6L55.0 35.2L58.5 28.3L62.7 22.0L65.7 20.1L80.5 14.4L85.1 9.1L88.8 7.4L93.0 7.5L95.8 10.1L98.2 13.1L100.7 14.8L107.3 17.7L110.2 20.6L111.5 25.6L107.5 30.3L105.5 34.5L105.1 39.2L105.8 45.6L105.9 51.9L100.9 66.9L95.6 76.2L94.1 80.8L92.5 92.3L89.3 103.9L86.6 118.6L82.3 133.6L79.8 140.0L76.7 146.0L69.3 157.4Z';

// The frame: the island with room for sea on every side (the Strait to the west, the Pacific east).
const BOX = { x: -45, y: -6, w: 202, h: 222 };

// The Central Mountain Range's main ridge, north (near Su'ao) to south (near Eluanbi): lat, lng.
export const RIDGE = [
  [24.55, 121.62], [24.35, 121.42], [24.12, 121.3], [23.88, 121.2], [23.6, 121.1],
  [23.3, 121.0], [23.0, 120.92], [22.7, 120.86], [22.4, 120.82], [22.12, 120.8],
];

export function taiwanMap(cls, ...layers) {
  return svg('svg', {
    class: ['twmap', cls], viewBox: `${BOX.x} ${BOX.y} ${BOX.w} ${BOX.h}`,
    preserveAspectRatio: 'xMidYMid meet', 'aria-hidden': 'true', focusable: 'false',
  },
  // The sea runs on past the frame, so a stage of any shape is all sea round the island.
  svg('rect', { x: BOX.x - 1000, y: BOX.y - 1000, width: BOX.w + 2000, height: BOX.h + 2000, class: 'twmap__sea' }),
  svg('path', { d: ISLAND, class: 'twmap__land' }),
  ...layers);
}
