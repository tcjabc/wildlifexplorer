// Plates & volcanoes' clock: the continents from Pangaea (DRIFT_MAX million years ago) to today.
// The land is rigid pieces, each stored once, where it is today (assets/layers/drift.json, from
// scripts/make-layers.mjs drift), with its plate's turn from today every few million years. In
// between, a turn is worked out by slerp. Plain, so it can be tested without a page.
//
// A turn is a unit quaternion [w, x, y, z]. Ages are millions of years ago.
export const DRIFT_MAX = 250;

// How much of each map shows at an age. land: the moving land, in over the first million and a half
// years, while today's land is still under it; bare: today's land and relief gone, after that;
// lines: today's coast, plates, names, volcanoes, home outline and pins, out over FADE in all. At 0
// it is today's map alone.
const FADE_IN = 1.5, FADE = 4;
const share = x => Math.max(0, Math.min(1, x));
export const driftFade = age => ({ land: share(age / FADE_IN), bare: share((age - FADE_IN) / (FADE - FADE_IN)), lines: 1 - share(age / FADE) });

export const mul = (a, b) => [
  a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
  a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
  a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
  a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
];

// From turn a to turn b, t of the way, at an even speed and the shorter way round.
export function slerp(a, b, t) {
  let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const sign = dot < 0 ? -1 : 1;
  dot = Math.min(1, dot * sign);
  const angle = Math.acos(dot), s = Math.sin(angle);
  const u = s < 1e-9 ? 1 - t : Math.sin((1 - t) * angle) / s, w = (s < 1e-9 ? t : Math.sin(t * angle) / s) * sign;
  const q = a.map((x, i) => x * u + b[i] * w), m = Math.hypot(...q) || 1;
  return q.map(x => x / m);
}

// A turn as a 3 × 3 matrix (rows), which is quicker for many points.
export function matrix([w, x, y, z]) {
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y),
    2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
    2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y),
  ];
}
// Points (unit vectors, 3 numbers each) turned into out.
export function turn(m, v, out = new Float32Array(v.length)) {
  for (let i = 0; i < v.length; i += 3) {
    const x = v[i], y = v[i + 1], z = v[i + 2];
    out[i] = m[0] * x + m[1] * y + m[2] * z;
    out[i + 1] = m[3] * x + m[4] * y + m[5] * z;
    out[i + 2] = m[6] * x + m[7] * y + m[8] * z;
  }
  return out;
}

// The turns of a plate (x, y, z × q each step) as quaternions. w is never negative in the file.
export const turnsOf = (flat, q) => Array.from({ length: flat.length / 3 }, (_, i) => {
  const [x, y, z] = [0, 1, 2].map(k => flat[i * 3 + k] / q);
  return [Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z)), x, y, z];
});
// A plate's turn at an age, or null where its turns don't go back that far.
export function turnAt(turns, step, age) {
  const i = Math.min(turns.length - 1, Math.floor(age / step)), t = age / step - i;
  if (t <= 0) return turns[i];
  return turns[i + 1] ? slerp(turns[i], turns[i + 1], t) : null;
}

const DEG = Math.PI / 180;
// drift.json, ready to draw: { step, plates: [turns], shapes: [{ plate, from, ll, rings, now, c, r }] }.
//   ll:    its outlines as [lon, lat], today;  rings: the same as unit vectors, the first point again
//          at the end;  now: those at the age last asked for (landAt)
//   c0, r: a bounding cap (its middle today, and how far it reaches);  c: the middle at that age
export function decodeDrift(d) {
  const shapes = d.shapes.map(([plate, from, ...flats]) => {
    const ll = flats.map(f => {
      let x = f[0], y = f[1];
      const out = [[x * d.unit, y * d.unit]];
      for (let i = 2; i < f.length; i += 2) { x += f[i]; y += f[i + 1]; out.push([x * d.unit, y * d.unit]); }
      return out;
    });
    const rings = ll.map(r => Float32Array.from([...r, r[0]].flatMap(([lon, lat]) => {
      const c = Math.cos(lat * DEG);
      return [c * Math.cos(lon * DEG), c * Math.sin(lon * DEG), Math.sin(lat * DEG)];
    })));
    const c0 = [0, 0, 0], o = rings[0];
    for (let i = 0; i < o.length; i++) c0[i % 3] += o[i];
    const m = Math.hypot(...c0) || 1;
    c0.forEach((x, i) => { c0[i] = x / m; });
    let least = 1;
    for (let i = 0; i < o.length; i += 3) least = Math.min(least, o[i] * c0[0] + o[i + 1] * c0[1] + o[i + 2] * c0[2]);
    return { plate, from, ll, rings, now: rings.map(r => new Float32Array(r)), c0, c: c0, r: Math.acos(Math.max(-1, least)) };
  });
  return { step: d.step, plates: d.turns.map(t => turnsOf(t, d.q)), shapes };
}

// The land there was at an age, each piece turned to where it lay (into its own now and c).
export function landAt(land, age) {
  const ms = land.plates.map(t => { const q = turnAt(t, land.step, age); return q && matrix(q); });
  return land.shapes.filter(s => {
    const m = ms[s.plate];
    if (s.from < age || !m) return false;
    s.rings.forEach((r, i) => turn(m, r, s.now[i]));
    s.c = turn(m, s.c0, [0, 0, 0]);
    return true;
  });
}

// The plate under a place on today's land (lon, lat), or -1.
export function plateAt(land, lon, lat) {
  const inside = (ring, x) => {
    let hit = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > lat) !== (yj > lat) && x < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  };
  return land.shapes.find(s => [lon, lon + 360].some(x => inside(s.ll[0], x)))?.plate ?? -1;
}
// Where a place (unit vector) on a plate lay at an age.
export function placeAt(land, plate, v, age) {
  const q = land.plates[plate] && turnAt(land.plates[plate], land.step, age);
  return q ? turn(matrix(q), v, [0, 0, 0]) : null;
}
