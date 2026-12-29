#!/usr/bin/env node
// Draws the logo (a paw print in a magnifying glass, in brush ink). Writes the PNG sizes the manifest
// and iOS need to icons/, and every version of the logo to logos/, which is not part of the site.
// The yellow, cream and ink match css/tokens.css.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { ink } from './lib/ink.mjs';
import { ICONS } from './ui-icons.config.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'icons');

const C = { bg: '#ffc93c', lens: '#fff8ec', paw: '#7a4a28', ink: '#22313f' };

// Brush shapes on a 480 grid, centred on 237 237.
const LENS = 'M379 182q7 34 0 69q-7 34-27 63q-21 28-51 45q-31 17-66 21q-35 4-68-6q-34-11-59-34q-26-24-40-56q-14-33-15-68q-1-35 14-67q14-32 40-55q26-24 59-35q33-11 68-6q35 4 66 21q30 17 51 45q21 28 28 63z';
const PAW = 'M192 197q12-3 25 0q12 3 23 11q10 7 19 17q8 9 14 20q6 11 7 24q1 12-6 22q-8 10-21 11q-13 1-25-2q-12-4-25-4q-13 0-25 4q-12 3-24 2q-13-1-20-11q-8-10-6-22q1-13 7-24q6-12 15-21q8-10 19-17q10-7 23-10zM109 157q7-3 15 0q7 3 12 10q4 6 6 14q1 7-1 15q-2 8-8 13q-6 5-13 5q-8-1-14-6q-6-6-9-13q-4-7-4-15q0-8 4-14q4-7 12-9zM165 98q7-3 14 0q7 3 12 10q4 7 5 15q1 8 0 16q-1 8-4 15q-4 7-12 9q-8 2-15 0q-8-2-11-9q-4-7-6-15q-2-8-1-16q1-8 6-15q4-7 12-10zM229 98q7-3 15 0q7 3 12 10q4 6 5 15q0 8-1 16q-2 8-5 15q-4 7-11 10q-8 3-16 1q-8-2-11-9q-4-8-4-16q-1-8 1-16q1-8 5-15q3-8 10-11zM285 158q7-3 15 0q7 3 11 10q4 6 3 14q-1 8-4 16q-3 7-9 12q-7 4-14 5q-8 0-13-5q-6-6-7-13q-2-8 0-16q1-8 6-14q4-7 12-9z';
const RING = 'M315 307q15-4 7 11q-8 14-21 25q-14 10-29 18q-16 7-32 12q-16 4-33 6q-17 1-34 0q-17-2-33-7q-17-5-32-13q-15-8-28-19q-13-11-23-24q-10-14-17-29q-8-16-12-32q-4-17-5-34q-1-17 2-34q2-17 8-33q6-16 15-30q9-15 21-27q11-13 25-23q13-10 28-19q15-9 31-15q15-6 32-9q17-4 34-4q17-1 34 3q16 3 32 10q16 6 30 16q14 9 26 22q11 12 20 26q9 14 16 30q6 16 9 33q2 17 2 34q0 17-3 34q-4 16-10 32q-7 16-16 30q-10 14-22 26q-13 12-27 20q-15 8-26 7q-12-1 0-13q12-12 22-26q9-15 17-30q7-15 11-32q3-17 3-34q-1-17-6-33q-5-16-13-31q-8-15-19-28q-11-13-25-23q-14-10-29-17q-16-8-32-11q-17-3-34-2q-17 1-33 7q-16 5-28 17q-13 11-22 26q-9 14-14 30q-5 16-5 33q-1 17 2 34q3 17 10 33q7 15 17 29q9 14 22 25q13 11 28 19q15 8 32 12q16 4 33 4q17-1 34-5q16-5 31-14q14-9 29-13z';
const HANDLE = 'M316 332q-8 7-2 16q6 8 12 17q5 8 11 17q5 9 11 18q5 9 11 17q6 8 13 16q7 7 15 15q7 7 16 12q9 4 19 3q10-2 19-7q9-6 15-14q5-9 5-19q0-11-6-19q-6-8-14-14q-9-6-17-12q-8-7-16-13q-9-6-17-12q-9-7-17-13q-8-7-15-14q-8-7-15-11q-7-5-14 2q-7 7-14 15z';
// The lens as one solid shape with the paw cut out of it.
const CUT = 'M380 169q6 35-1 70q-7 35-26 65q-20 29-49 49q-30 19-64 26q-35 6-70 0q-35-6-64-26q-30-20-49-49q-19-30-26-65q-7-35 0-69q6-35 26-64q19-30 49-50q29-20 64-26q34-7 69 1q34 7 64 26q30 19 50 48q20 29 27 64zM213 194q-13-2-25 2q-13 4-24 11q-11 7-20 17q-9 9-16 20q-7 11-10 24q-4 12-1 25q3 12 15 19q11 6 24 5q12-2 25-5q13-4 26-3q13 0 26 4q12 3 25 3q13 0 23-8q9-9 10-22q1-13-3-25q-5-13-12-23q-8-11-18-20q-10-9-21-15q-11-7-24-9zM107 149q-8-2-15 1q-7 3-10 10q-4 6-4 14q-1 7 2 15q2 7 7 13q4 6 11 10q6 4 14 3q7-1 13-6q5-5 7-12q2-8 1-15q-1-8-4-15q-3-7-9-12q-6-5-13-6zM171 81q-8-2-15 2q-7 4-11 11q-4 6-5 14q-2 8-1 16q1 8 4 16q2 7 8 13q5 5 13 6q8 0 15-2q7-3 11-10q4-7 5-15q1-8 1-16q-1-8-3-15q-3-8-9-13q-6-6-13-7zM245 81q-8-2-14 2q-7 4-10 12q-4 7-5 15q-2 7-2 15q0 8 2 16q1 8 7 14q5 5 13 6q8 0 15-3q7-4 11-11q4-7 6-15q1-8 2-16q0-8-3-15q-3-8-8-13q-6-6-14-7zM309 150q-8-2-15 1q-7 3-11 10q-5 6-7 13q-2 7-1 15q0 8 3 15q2 7 9 10q7 3 15 2q7-2 13-6q6-5 10-12q3-7 5-14q1-8-1-15q-2-8-7-13q-6-5-13-6z';
const draw = parts => parts.map(([fill, d]) => `<path fill="${fill}" d="${d}"/>`).join('');
const ART = draw([[C.lens, LENS], [C.paw, PAW], [C.ink, RING], [C.ink, HANDLE]]);

// `scale` sizes the artwork, so the handle survives maskable-icon cropping.
const svg = ({ rounded, scale }) => `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="480">
  <rect width="480" height="480" rx="${rounded ? 105 : 0}" fill="${C.bg}"/>
  <g transform="translate(240 240) scale(${scale}) translate(-237 -237)">${ART}</g>
</svg>`;

await mkdir(OUT, { recursive: true });
const jobs = [
  ['icon-192.png', 192, { rounded: true, scale: 0.9 }],
  ['icon-512.png', 512, { rounded: true, scale: 0.9 }],
  ['icon-maskable-512.png', 512, { rounded: false, scale: 0.62 }],
  ['apple-touch-icon.png', 180, { rounded: false, scale: 0.86 }],
];
for (const [name, size, opts] of jobs) {
  await sharp(Buffer.from(svg(opts)), { density: 144 }).resize(size, size).png().toFile(path.join(OUT, name));
  console.log('wrote icons/' + name);
}

// The logo library. Detailed is drawn like the app's icons, from the same paw.
const TINT = { green: '#b5d49a', brown: '#d9b992', cream: '#fffdf6', line: C.ink };
const circle = r => `M20.4,${20.4 - r}A${r},${r},0,1,1,20.39,${20.4 - r}Z`;
const small = d => d.replace(/([\d.]+),([\d.]+)/g, (_, x, y) => `${(20.4 + (x - 24) * 0.44).toFixed(2)},${(20.7 + (y - 23.7) * 0.44).toFixed(2)}`);
const detailed = ink('logo', [
  { t: 'b', c: 'brown', d: 'M30,34L34,30L45,40Q46,45,41,46Z' },
  { t: 'b', c: 'green', d: circle(18) },
  { t: 'b', c: 'cream', d: circle(13.6), k: 1 },
  ...ICONS.paw.map(p => ({ ...p, k: 1, d: small(p.d) })),
]);
const solid = c => draw([[c, RING], [c, HANDLE], [c, PAW]]);
const negative = c => draw([[c, CUT], [c, HANDLE]]);
const logos = {
  simple: ART,
  'solid-black': solid('#000'), 'solid-white': solid('#fff'),
  'negative-black': negative('#000'), 'negative-white': negative('#fff'),
  detailed: draw(detailed.map(([c, d]) => [TINT[c], d])),
};
await mkdir(path.join(ROOT, 'logos'), { recursive: true });
for (const [name, art] of Object.entries(logos)) {
  await writeFile(path.join(ROOT, 'logos', `${name}.svg`), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 480">${art}</svg>\n`);
  console.log(`wrote logos/${name}.svg`);
}
