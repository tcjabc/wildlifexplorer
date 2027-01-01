// Plates & volcanoes' moving continents: the land and its turns (js/drift.js, assets/layers/drift.json
// from scripts/make-layers.mjs drift), checked against the GPlates Web Service; the rotation file's
// reader (scripts/lib/rotations.mjs); the clock's rests and loop; the words and the credit.
// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { DRIFT_MAX, slerp, turnAt, decodeDrift, landAt, plateAt, placeAt, driftFade } from '../js/drift.js';
import { DRIFT_MS, DRIFT_REST, DRIFT_DINOS, DRIFT_LOOP, driftAgeAt, driftTimeOf } from '../js/globe-clock.js';
import { parseRot, absolute, aboutPole } from '../scripts/lib/rotations.mjs';
import { millionsText } from '../js/units.js';
import { LAYER_CREDITS } from '../js/layers.js';
import { INFO } from '../js/globe-info.js';

const url = p => new URL(`../${p}`, import.meta.url), src = p => readFileSync(url(p), 'utf8');
const land = decodeDrift(JSON.parse(src('assets/layers/drift.json')));
const en = JSON.parse(src('lang/en.json')), zh = JSON.parse(src('lang/zh-TW.json'));
const DEG = Math.PI / 180;
const vec = (lon, lat) => [Math.cos(lat * DEG) * Math.cos(lon * DEG), Math.cos(lat * DEG) * Math.sin(lon * DEG), Math.sin(lat * DEG)];
const apart = (a, b) => Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) / DEG;
const at = (lon, lat, age) => placeAt(land, plateAt(land, lon, lat), vec(lon, lat), age);
const latOf = v => Math.asin(v[2]) / DEG;

test('today nothing has moved: every turn at 0 is none, every outline where it is', () => {
  for (const t of land.plates) assert.deepEqual(t[0], [1, 0, 0, 0]);
  const shown = landAt(land, 0);
  assert.equal(shown.length, land.shapes.length);
  for (const s of shown) s.now.forEach((r, i) => assert.deepEqual(r, s.rings[i]));
});

test('halfway between two steps is halfway', () => {
  const a = aboutPole(90, 0, 10), b = aboutPole(90, 0, 50);
  slerp(a, b, 0.5).forEach((x, i) => assert.ok(Math.abs(x - aboutPole(90, 0, 30)[i]) < 1e-9));
  for (const t of land.plates) {
    for (let i = 0; i + 1 < t.length; i++) {
      const mid = turnAt(t, land.step, (i + 0.5) * land.step);
      const angle = q => Math.acos(Math.min(1, Math.abs(q.reduce((s, x, k) => s + x * mid[k], 0))));
      assert.ok(Math.abs(angle(t[i]) - angle(t[i + 1])) < 1e-4);
    }
  }
});

// gws.gplates.org reconstruct_points, model MERDITH2021: [lon, lat] today → at that age.
const GPLATES = [
  [[78, 20], { 50: [72.2919, -5.3174], 100: [53.6813, -37.2809], 250: [48.4683, -49.0516] }],
  [[133, -25], { 50: [137.8449, -45.8564], 100: [131.9486, -58.383], 250: [116.1563, -59.9384] }],
  [[-60, -15], { 50: [-45.0269, -21.8717], 100: [-25.3585, -16.4488], 250: [-25.3185, -26.2659] }],
  [[20, 5], { 50: [19.8394, -9.7911], 100: [19.1112, -10.4618], 250: [12.3695, -28.558] }],
  [[121, 23.7], { 50: [121.2659, 29.2611], 100: [135.9448, 28.7757], 250: [108.8805, 15.7638] }],
  [[-106.3, 47.6], { 50: [-75.2332, 50.9234], 66: [-66.9644, 54.3088], 250: [-26.1619, 23.1086] }],
];
test('places lie where the GPlates Web Service puts them', () => {
  for (const [[lon, lat], ages] of GPLATES) for (const [age, [x, y]] of Object.entries(ages)) {
    const d = apart(at(lon, lat, Number(age)), vec(x, y));
    assert.ok(d < 1, `${lon}, ${lat} at ${age}: ${d.toFixed(2)}° off`);
  }
});

test('Pangaea: South America against Africa; India and Australia by Antarctica in the south', () => {
  // Brazil's corner and the Gulf of Guinea: an ocean apart today.
  const gap = age => apart(at(-36, -8, age), at(10.5, 3, age));
  assert.ok(gap(0) > 40 && gap(250) < 12, `${gap(0).toFixed(0)}° today, ${gap(250).toFixed(0)}° then`);
  for (const [name, lon, lat] of [['India', 80, 15], ['Australia', 125, -32]]) {
    const v = at(lon, lat, 250);
    assert.ok(latOf(v) < -35, `${name} in the south: ${latOf(v).toFixed(0)}°`);
    const near = Math.min(...[[60, -70], [90, -68], [110, -68], [130, -68]].map(([x, y]) => apart(v, at(x, y, 250))));
    assert.ok(near < 20, `${name} ${near.toFixed(0)}° from Antarctica's coast`);
  }
});

test('India travels north towards Asia between 100 and 50 million years ago', () => {
  let last = -90;
  for (let age = 100; age >= 50; age -= 10) { const y = latOf(at(78, 20, age)); assert.ok(y > last, `${age}: ${y}`); last = y; }
  assert.ok(last - latOf(at(78, 20, 100)) > 25);
});

test('Taiwan is there all the way back; a small file', () => {
  for (let age = 0; age <= DRIFT_MAX; age += 10) {
    const p = plateAt(land, 120.9, 23.7);
    assert.ok(landAt(land, age).some(s => s.plate === p && s.ll[0].every(([x, y]) => x > 119 && x < 123 && y > 21 && y < 26)), `${age}`);
  }
  assert.ok(statSync(url('assets/layers/drift.json')).size < 150 * 1024);
});

test('a rotation file: the chain to the root, and a plate that changes what it is measured against', () => {
  // 1 turns with 2 until 10, then is measured against 3; both are turned about the pole.
  const plates = parseRot(['1 0 90 0 0 2 !', '1 10 90 0 5 2 !', '1 10 90 0 -5 3 ! crossover', '1 20 90 0 15 3 !', '999 0 90 0 0 999 ! a comment',
    '2 0 90 0 0 0 !', '2 20 90 0 20 0 !', '3 0 90 0 0 0 !', '3 20 90 0 40 0 !'].join('\n'));
  const turned = age => (2 * Math.atan2(absolute(plates, 1, age)[3], absolute(plates, 1, age)[0])) / DEG;
  assert.ok(Math.abs(turned(5) - 7.5) < 1e-9, 'against 2');
  assert.ok(Math.abs(turned(10) - 15) < 1e-9, 'the same either way at the crossover');
  assert.ok(Math.abs(turned(15) - 35) < 1e-9, 'against 3, never mixed with 2');
  assert.equal(absolute(plates, 1, 30), null, 'older than the file');
  assert.equal(plates.has(999), false);
});

test('the clock: 250 → Today in 20 s, resting 2 s at 250, 66 and Today, then again', () => {
  assert.equal(DRIFT_MS, 20000);
  assert.equal(DRIFT_REST, 2000);
  assert.equal(driftAgeAt(0), 250);
  assert.equal(driftAgeAt(2000), 250);
  const rest = age => { let n = 0; for (let t = 0; t < DRIFT_LOOP; t += 10) if (driftAgeAt(t) === age) n += 10; return n; };
  for (const age of [DRIFT_MAX, DRIFT_DINOS, 0]) assert.ok(Math.abs(rest(age) - 2000) <= 20, `${age}: ${rest(age)} ms`);
  assert.ok(driftAgeAt(DRIFT_MS - 50) > 0 && driftAgeAt(DRIFT_MS + 1) === 0);
  assert.equal(driftAgeAt(DRIFT_LOOP), 250, 'and again');
  for (let t = 10; t < DRIFT_LOOP; t += 10) assert.ok(driftAgeAt(t) <= driftAgeAt(t - 10), 'only ever towards today');
});

test('the clock: on from a scrub; from 250 at Today', () => {
  for (const age of [249, 100, 67, 66, 65, 1]) assert.ok(Math.abs(driftAgeAt(driftTimeOf(age)) - age) < 1e-6, `${age}`);
  assert.equal(driftAgeAt(driftTimeOf(0)), 250);
});

test('the fade: today\'s map alone at 0, the moving land alone a few million years on, never neither', () => {
  assert.deepEqual(driftFade(0), { land: 0, bare: 0, lines: 1 });
  assert.deepEqual(driftFade(5), { land: 1, bare: 1, lines: 0 });
  for (let a = 0; a < 5; a += 0.1) { const f = driftFade(a); assert.ok(f.land === 1 || f.bare === 0, `${a}`); }
});

test('its words in both languages, listed for checking; credited', () => {
  assert.equal(INFO.plates.clock, 'drift');
  const review = src('data/zh-ui-review.md');
  for (const k of ['ago', 'pangaea', 'dinosaurs', 'when', 'play', 'pause'].map(x => `layer.plates.${x}`).concat('info.plates.what.3', 'info.plates.more.drift')) {
    assert.ok(en[k] && zh[k], k);
    assert.ok(review.includes(`| \`${k}\` |`), `${k} listed`);
  }
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort());
  for (const [n, text] of [[250, '2億5000萬'], [66, '6600萬'], [100, '1億'], [201, '2億100萬'], [1, '100萬']]) assert.deepEqual(millionsText(n), { en: String(n), zh: text });
  const c = LAYER_CREDITS.find(x => x.layer === 'plates' && /Merdith/.test(x.author));
  assert.equal(c.license, 'CC BY 4.0');
  assert.equal(c.sourceUrl, 'https://zenodo.org/records/13635864');
  assert.match(src('CREDITS.md'), /zenodo\.org\/records\/13635864.*CC BY 4\.0/);
});
