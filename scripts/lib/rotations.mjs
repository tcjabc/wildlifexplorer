// Plate rotations from a GPlates rotation file (.rot), for scripts/make-layers.mjs drift.
//
// A line says: at this age, this plate is turned by angle about a pole (lat, lon) from where it is
// today, measured against another plate (its fixed plate), which has lines of its own, and so on to
// the root (000). At some ages a plate starts being measured against another one (a crossover): the
// file then has two lines for that age, one against each. A time between two lines is only worked
// out between lines against the same fixed plate, so the two are never mixed.
//
// Rotations are unit quaternions [w, x, y, z], turning today's position into the one at that age.
import { mul, slerp } from '../../js/drift.js';

const DEG = Math.PI / 180;

// A turn of angle° about the pole at lat, lon.
export function aboutPole(lat, lon, angle) {
  const a = (angle * DEG) / 2, s = Math.sin(a), c = Math.cos(lat * DEG);
  return [Math.cos(a), s * c * Math.cos(lon * DEG), s * c * Math.sin(lon * DEG), s * Math.sin(lat * DEG)];
}

// The file → Map(plate → [{ age, fixed, q }] in the file's order, youngest first). Plate 999 is the
// format's way of writing a comment.
export function parseRot(text) {
  const plates = new Map();
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(\d+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(\d+)/);
    if (!m || Number(m[1]) === 999) continue;
    const [plate, age, lat, lon, angle, fixed] = m.slice(1).map(Number);
    if (!plates.has(plate)) plates.set(plate, []);
    plates.get(plate).push({ age, fixed, q: aboutPole(lat, lon, angle) });
  }
  // Youngest first; lines of one age keep the file's order (the younger sequence's end, then the
  // older one's start).
  for (const rows of plates.values()) rows.sort((a, b) => a.age - b.age);
  return plates;
}

// A plate against its fixed plate at an age: { fixed, q }, or null when the file doesn't reach it.
export function relative(rows, age) {
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].age === age) return rows[i];
    const a = rows[i], b = rows[i + 1];
    if (b && a.fixed === b.fixed && a.age < age && age < b.age) return { fixed: a.fixed, q: slerp(a.q, b.q, (age - a.age) / (b.age - a.age)) };
  }
  return null;
}

// A plate against the root at an age, its whole chain followed; null when a link is missing.
export function absolute(plates, plate, age, root = 0) {
  let q = [1, 0, 0, 0], at = plate;
  for (let n = 0; at !== root; n++) {
    if (n > 60) throw new Error(`plate ${plate} at ${age}: its chain never reaches ${root}`);
    const r = plates.has(at) && relative(plates.get(at), age);
    if (!r) return null;
    q = mul(r.q, q);
    at = r.fixed;
  }
  return q;
}
