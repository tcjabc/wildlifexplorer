// The Globe's map layers: what each chip shows, and where its files are. Files live in
// assets/layers/ (made by scripts/make-layers.mjs) and are only fetched when a layer is first
// switched on; the service worker keeps them after that.
//
// layer.load({ col, month }) resolves to a spec for globe.setLayer() (see js/globe.js).
import { prepare, toVec, prepareLines, coastRuns } from './globe.js';
import { RELIEF_TILES } from './globe-tiles.js';
import { TEMP_BANDS, PLANT_FILES, PLANT_MIN, PLANT_MAX, WARM_FILES, WARM_MIN, WARM_MAX, RAIN_FILES, RAIN_MIN, RAIN_MAX } from './globe-months.js';
import { decodeTopo } from './topo.js';
import { decodeDrift } from './drift.js';

const DIR = 'assets/layers/';
const FLOOR = `${DIR}elevation-2k.webp`;
const ZONES = `${DIR}depth-2k.webp`; // the ocean's zones, a number a pixel (scripts/make-layers.mjs depthMap)
const SEA_FLOOR = `${DIR}seafloor-2k.webp`; // the sea floor's shading, 128 flat (scripts/make-layers.mjs seafloor)
const ICE = `${DIR}icesheets-2k.webp`; // the Ice Age's ice: the drop each place needs, m (scripts/make-layers.mjs icesheets)
export const SEA_HILL = 0.6; // how strongly it shades Topography's blue: 0.6 is 40% to 160% of it
const DEG = Math.PI / 180;

const jsonCache = new Map();
function getJson(url) {
  if (!jsonCache.has(url)) {
    const p = fetch(url).then(r => { if (!r.ok) throw new Error(`${r.status} ${url}`); return r.json(); });
    p.catch(() => jsonCache.delete(url)); // try again next time (e.g. back online)
    jsonCache.set(url, p);
  }
  return jsonCache.get(url);
}

// Where the sun is overhead right now, as a unit vector (accurate to a fraction of a
// degree, plenty for drawing day and night).
export function sunVector(date = new Date()) {
  const d = date.getTime() / 86400000 - 10957.5; // days since 2000-01-01 12:00 UTC
  const g = (357.529 + 0.98560028 * d) * DEG;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * DEG;
  const e = (23.439 - 0.00000036 * d) * DEG;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = (((18.697374558 + 24.06570982441908 * d) % 24) + 24) % 24 * 15 * DEG;
  return toVec((ra - gmst) / DEG, dec / DEG);
}

// Where the sun is overhead in a month (1–12) at an hour of the day in UTC (0–24), this year, by
// sunVector's maths: the month gives the declination (the 21st: the solstices, and the equinoxes
// to within a day), the hour where on the Earth it is noon. day: another day of the month (the
// real one, for Day & night's "Now").
export function sunAt(month, utcHour, { day = 21, year = new Date().getUTCFullYear() } = {}) {
  return sunVector(new Date(Date.UTC(year, month - 1, day) + utcHour * 3600000));
}

const rgb = c => {
  const m = c.match(/^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  return m ? m.slice(1).map(x => parseInt(x, 16) / 255) : [0, 0, 0];
};

// A scale token ("-30 #3b2a8f, -15 #2f6fd6, …") as [{ v, colour }]: Temperature's (°C) and Plants' (NDVI).
export const scaleStops = (col, token) => col(token).split(',').map(s => {
  const [v, colour] = s.trim().split(/\s+/);
  return { v: Number(v), colour };
});
export const tempStops = col => scaleStops(col, '--c-temp-scale');
export const plantStops = col => scaleStops(col, '--c-plant-scale');
export const warmStops = col => scaleStops(col, '--c-warm-scale');
export const rainStops = col => scaleStops(col, '--c-rain-scale');

// <name>-far.topo.json and <name>.topo.json, split by a property into one fill each:
// [{ polys (far), near, fill, curve, edge }] for globe.setLayer(). curve > 0 draws the outlines
// as gentle curves (js/globe.js traceRing); edge: an outline colour.
async function shapesBy(name, prop, values, fill, { curve = 0, nearK, edge } = {}) {
  const [far, near] = (await Promise.all([`${DIR}${name}-far.topo.json`, `${DIR}${name}.topo.json`].map(getJson))).map(t => decodeTopo(t));
  const pick = (shapes, v) => prepare(shapes.filter(s => s.props[prop] === v).flatMap(s => s.polys), { edges: curve > 0 });
  return values.map((v, i) => ({ polys: pick(far, v), near: pick(near, v), fill: fill(v, i), curve, nearK, edge }));
}
// The depth bands' curves: light, a third of each segment at a corner. Their detailed file
// (four times the points of the far one) only from zoom 5: before that the far one's curves
// look the same and cost far less to draw.
export const DEPTH_CURVE = 0.33;
export const DEPTH_NEAR_K = 5;

// Where each layer's data comes from, for the Credits page (CREDITS.md has the details).
const NE = { license: 'Public domain', licenseUrl: 'https://www.naturalearthdata.com/about/terms-of-use/' };
const NASA = { license: 'CC0 / public domain (NASA)', licenseUrl: 'https://www.earthdata.nasa.gov/learn/use-data/data-use-policy' };
export const LAYER_CREDITS = [
  { layer: 'relief', author: 'Natural Earth (Tom Patterson), Natural Earth I with Shaded Relief and Water', ...NE,
    sourceUrl: 'https://www.naturalearthdata.com/downloads/50m-raster-data/50m-natural-earth-1/' },
  { layer: 'relief', author: 'Jesse Allen, NASA Earth Observatory, using GEBCO data (British Oceanographic Data Centre): height for the bumps',
    license: 'Public domain (NASA, GEBCO)', licenseUrl: 'https://www.gebco.net/data_and_products/gridded_bathymetry_data/',
    sourceUrl: 'https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/topography-bathymetry-maps' },
  { layer: 'relief', author: 'NOAA National Centers for Environmental Information (NCEI), ETOPO 2022 Global Relief Model, 60 arc-second bedrock (doi:10.25921/fd45-gt74): the sea floor\'s shading and the sea in the Ice Age',
    license: 'CC0 1.0 (public domain)', licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
    sourceUrl: 'https://www.ncei.noaa.gov/products/etopo-global-relief-model' },
  { layer: 'relief', author: 'Evan J. Gowan et al. (2021), PaleoMIST 1.0, a global ice sheet reconstruction for the past 80,000 years (Nature Communications 12, 1199; Eurasian margins after DATED-1, Hughes et al. 2016): the ice sheets in the Ice Age',
    license: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/', sourceUrl: 'https://doi.org/10.1594/PANGAEA.905800' },
  { layer: 'forests', author: 'Dinerstein et al. 2017, RESOLVE Ecoregions 2017 (simplified, grouped into three forest types)',
    license: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/', sourceUrl: 'https://ecoregions.appspot.com/' },
  { layer: 'reefs', author: 'Natural Earth, 1:10m Reefs (shown as areas: 8 km around each reef, joined)', ...NE,
    sourceUrl: 'https://www.naturalearthdata.com/downloads/10m-physical-vectors/10m-reefs/' },
  { layer: 'reefs', author: 'NOAA OISST v2.1, 1991–2020 monthly climatology of sea surface temperature (NOAA/NCEI); data provided by the NOAA PSL, Boulder, Colorado, USA, from their website at https://psl.noaa.gov: the warm water',
    license: 'Public domain (US government work, no restrictions on use)', licenseUrl: 'https://www.ncei.noaa.gov/metadata/geoportal/rest/metadata/item/gov.noaa.ncdc:C01606/html',
    sourceUrl: 'https://psl.noaa.gov/data/gridded/data.noaa.oisst.v2.highres.html' },
  { layer: 'night', author: 'NASA Earth Observatory (Joshua Stevens), Black Marble 2016, Suomi NPP VIIRS (city lights as points)', ...NASA,
    sourceUrl: 'https://visibleearth.nasa.gov/images/144898/earth-at-night-black-marble-2016-color-maps' },
  { layer: 'temp', author: 'NASA EOSDIS GIBS: MODIS Terra land surface temperature and MODIS Aqua sea surface temperature, monthly 2024 (recoloured)', ...NASA,
    sourceUrl: 'https://worldview.earthdata.nasa.gov/' },
  { layer: 'forests', author: 'NASA EOSDIS GIBS: MODIS Terra NDVI, monthly 2024 (recoloured): how green the land is each month', ...NASA,
    sourceUrl: 'https://worldview.earthdata.nasa.gov/' },
  { layer: 'rain', author: 'NASA GMAO, MERRA-2 bias-corrected monthly precipitation (M2TMNXFLX, doi:10.5067/0JRLVL8YV2Y4), averaged over 1991–2020, from NASA EOSDIS GIBS (recoloured)', ...NASA,
    sourceUrl: 'https://disc.gsfc.nasa.gov/datasets/M2TMNXFLX_5.12.4/summary' },
  { layer: 'depth', author: 'Natural Earth, 1:10m Bathymetry', ...NE,
    sourceUrl: 'https://www.naturalearthdata.com/downloads/10m-physical-vectors/10m-bathymetry/' },
  { layer: 'plates', author: 'Peter Bird (2003), PB2002 plate boundaries (doi:10.1029/2001GC000252), GIS version by Hugo Ahlenius, Nordpil; plate motion from its poles', license: 'ODC-By 1.0', licenseUrl: 'https://opendatacommons.org/licenses/by/1-0/',
    sourceUrl: 'https://github.com/fraxen/tectonicplates' },
  { layer: 'plates', author: 'NOAA National Centers for Environmental Information (NCEI), Volcano Locations Database (from the Smithsonian Global Volcanism Program); Chinese names from Wikidata (CC0)',
    license: 'Public domain (US government work)', licenseUrl: 'https://www.ncei.noaa.gov/access/metadata/landing-page/bin/iso?id=gov.noaa.ngdc.mgg.hazards:G02135',
    sourceUrl: 'https://www.ncei.noaa.gov/products/natural-hazards/tsunamis-earthquakes-volcanoes/volcanoes' },
  { layer: 'plates', author: 'Andrew S. Merdith, Simon E. Williams, Alan S. Collins, Michael G. Tetley, Jacob A. Mulder, Morgan L. Blades, Alexander Young, Sheree E. Armistead, John Cannon, Sabin Zahirovic and R. Dietmar Müller (2021), plate model v1.2.4, "Extending full-plate tectonic models into deep time" (doi:10.5281/zenodo.13635864): the moving continents (coastlines joined and simplified, small islands left out)',
    license: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/', sourceUrl: 'https://zenodo.org/records/13635864' },
  { layer: 'home', author: 'Natural Earth, 1:50m Admin 0 countries (home outline)', ...NE,
    sourceUrl: 'https://www.naturalearthdata.com/downloads/50m-cultural-vectors/50m-admin-0-countries-2/' },
];

// Where the ocean's zones meet (NOAA / NWS JetStream, Layers of the Ocean): sunlight to 200 m,
// twilight to 1,000 m, midnight to 4,000 m, the abyss to 6,000 m, then the trenches.
export const DEPTHS = [200, 1000, 4000, 6000];
// The zones' colours, lightest first, and as a scale for the base renderer: each colour holds across its fifth.
export const depthZones = col => ['--c-map-sea', ...DEPTHS.map((d, i) => `--c-depth-${i + 1}`)].map(col);
export function depthStops(col) {
  const zone = depthZones(col);
  return [{ v: 0, colour: zone[0] }, ...zone.map((colour, i) => ({ v: (i + 0.5) / 5, colour })), { v: 1, colour: zone[4] }];
}
const FORESTS = ['tropical', 'temperate', 'boreal'];

// What each layer's info panel says is in js/globe-info.js.
// gpu({ col, month }): what the layer shows on the base renderer (js/globe-base.js). load() is for
// when that isn't there; a layer with no gpu() always uses load(), over the plain map.
export const LAYERS = [
  {
    id: 'relief',
    // Its clock is the sea level (js/views/globe.js seaBar): the floor is the sea's depth today
    // (scripts/make-layers.mjs elevation), and what a lower sea leaves dry is the green lowlands.
    // As the sea goes down, the ice sheets of the last Ice Age grow over it all (icesheets-2k.webp,
    // scripts/make-layers.mjs icesheets), as far as the sea has fallen.
    // The sea is one blue shaded by the sea floor (seafloor-2k.webp, scripts/make-layers.mjs seafloor),
    // like the land's relief, so the ridges, trenches, seamounts and shelves show; a lower sea never
    // moves it.
    gpu: ({ col }) => ({ base: { kind: 'picture', tex: `${DIR}relief-2k.webp`, hill: 0.25, tiles: RELIEF_TILES, floor: { tex: FLOOR, dry: col('--c-relief-low') }, sea: { tex: SEA_FLOOR, colour: col('--c-relief-sea'), hill: SEA_HILL }, ice: { tex: ICE, colour: col('--c-ice-sheet') } } }),
    async load({ col }) {
      return { raster: { mode: 'relief', tex: `${DIR}relief-2k.webp`, aux: `${DIR}height-2k.webp`, bump: 5, tiles: RELIEF_TILES, floor: { tex: FLOOR, dry: rgb(col('--c-relief-low')) }, sea: { tex: SEA_FLOOR, colour: rgb(col('--c-relief-sea')), hill: SEA_HILL }, ice: { tex: ICE, colour: rgb(col('--c-ice-sheet')) } } };
    },
  },
  {
    id: 'forests', months: true,
    // How green the land is each month (MODIS NDVI, scripts/make-layers.mjs plants), on the year clock
    // and Temperature's month: brown, pale green, deep green, smoothly between months on the base
    // renderer and a picture a month without it; the land only. On top, where the three kinds of forest
    // grow naturally (RESOLVE, scripts/make-layers.mjs forests) as thin lines in their colours on a
    // light halo (js/globe.js drawOutlines), above the relief, below the coastline, home and pins.
    pictures: Array.from({ length: 12 }, (_, i) => `${DIR}plants-${String(i + 1).padStart(2, '0')}.webp`),
    async gpu({ col, month }) {
      return {
        base: { kind: 'months', files: PLANT_FILES, range: [PLANT_MIN, PLANT_MAX], land: true, stops: plantStops(col), bands: 0, hill: 0.35, pos: month, tiles: RELIEF_TILES },
        outlines: await forestOutlines(col),
      };
    },
    async load({ col, month }) {
      return { raster: { mode: 'picture', tex: `${DIR}plants-${String(month).padStart(2, '0')}.webp` }, outlines: await forestOutlines(col) };
    },
  },
  {
    id: 'reefs', months: true,
    // Areas (scripts/make-layers.mjs reefs): a translucent coral fill with a darker edge, on the
    // sea, under the land, fixed. Under them the warm water by month on the year clock (NOAA OISST's
    // 1991–2020 climatology, scripts/make-layers.mjs warmwater): from 20 °C, stronger from 26 °C, the
    // sea only; smoothly between months on the base renderer, a picture a month without it.
    pictures: Array.from({ length: 12 }, (_, i) => `${DIR}warm-${String(i + 1).padStart(2, '0')}.webp`),
    async gpu({ col, month }) {
      return {
        base: { kind: 'months', files: WARM_FILES, range: [WARM_MIN, WARM_MAX], sea: true, stops: warmStops(col), bands: 0, hill: 0.5, pos: month },
        sea: await reefShapes(col),
      };
    },
    async load({ col, month }) {
      return { raster: { mode: 'picture', tex: `${DIR}warm-${String(month).padStart(2, '0')}.webp` }, sea: await reefShapes(col) };
    },
  },
  {
    id: 'night', live: true,
    // The shade is the shader's (js/globe-base.js), or without it drawNight's in js/globe.js. The city
    // lights are drawn by drawNight on top, either way.
    async gpu({ col }) {
      const sun = sunVector();
      return {
        base: { kind: 'flat', hill: 0.5, night: { sun, shade: col('--c-night'), twilight: col('--c-twilight') } },
        night: { sun, lights: await cityLights(), light: col('--c-city-lights'), lightsOnly: true },
      };
    },
    async load({ col }) {
      const rgb255 = c => rgb(c).map(x => Math.round(x * 255));
      return { night: { sun: sunVector(), lights: await cityLights(), shade: rgb255(col('--c-night')), twilight: rgb255(col('--c-twilight')), light: col('--c-city-lights') } };
    },
    tick: () => ({ sun: sunVector() }),
  },
  {
    id: 'temp', months: true,
    // The months as pictures, for when there is no base renderer.
    pictures: Array.from({ length: 12 }, (_, i) => `${DIR}temp-${String(i + 1).padStart(2, '0')}.webp`),
    gpu: ({ col, month }) => ({ base: { kind: 'months', stops: tempStops(col), bands: TEMP_BANDS, hill: 0.35, pos: month } }),
    async load({ month }) {
      return { raster: { mode: 'picture', tex: `${DIR}temp-${String(month).padStart(2, '0')}.webp` } };
    },
  },
  {
    id: 'rain', months: true,
    // How much rain falls each month (NASA MERRA-2, a 1991–2020 climatology, scripts/make-layers.mjs
    // rain), on the year clock and Temperature's month: see-through where it is dry, then pale to
    // deep blue; land and sea. Smoothly between months on the base renderer, a picture a month without.
    pictures: Array.from({ length: 12 }, (_, i) => `${DIR}rain-${String(i + 1).padStart(2, '0')}.webp`),
    gpu: ({ col, month }) => ({ base: { kind: 'months', files: RAIN_FILES, range: [RAIN_MIN, RAIN_MAX], stops: rainStops(col), bands: 0, hill: 0.35, pos: month } }),
    async load({ month }) {
      return { raster: { mode: 'picture', tex: `${DIR}rain-${String(month).padStart(2, '0')}.webp` } };
    },
  },
  {
    id: 'depth',
    // The zones as five bands of one scale: each colour holds across its fifth. Over them the
    // currents (currents.json), drawn by js/globe.js drawCurrents on either renderer; its clock
    // moves their dashes (js/views/globe.js loopBar).
    gpu: async ({ col }) => ({ base: { kind: 'ramp', tex: ZONES, stops: depthStops(col), bands: 5, sea: true, hill: 0.5, tiles: RELIEF_TILES }, currents: await currents(col) }),
    async load({ col }) {
      const [sea, flow] = await Promise.all([shapesBy('depth', 'depth', DEPTHS, (d, i) => col(`--c-depth-${i + 1}`), { curve: DEPTH_CURVE, nearK: DEPTH_NEAR_K }), currents(col)]);
      return { sea, currents: flow };
    },
  },
  {
    id: 'plates',
    // scripts/make-layers.mjs plates: PB2002 boundaries (far and near) and each major plate's
    // motion; drawn by js/globe.js (drawPlates), the names by js/views/globe.js. Its clock moves the
    // continents (drift.json, scripts/make-layers.mjs drift; js/drift.js, drawDrift).
    async load({ col }) {
      const [far, near, motion, volc, drift] = await Promise.all(['plates-far.json', 'plates.json', 'plates-motion.json', 'volcanoes.json', 'drift.json'].map(f => getJson(`${DIR}${f}`)));
      return {
        plates: { far: plateLines(far), near: plateLines(near), motion: plateMotion(motion), colour: col('--c-plate'), halo: col('--c-plate-halo'), gap: col('--c-plate-gap'), arrow: col('--c-plate-arrow'), arrowEdge: col('--c-plate-arrow-edge') },
        volcanoes: { list: volcanoList(volc), fill: col('--c-volcano'), edge: col('--c-volcano-edge') },
        drift: decodeDrift(drift),
      };
    },
  },
];

// Ocean currents (currents.json, traced by hand): each one smoothed through its points (a
// Catmull-Rom curve) and cut to about CURRENT_STEP° pieces, so it is a gentle curve at any zoom.
export const CURRENT_STEP = 0.5;
export function currentPoints(pts, step = CURRENT_STEP) {
  const at = i => pts[Math.max(0, Math.min(pts.length - 1, i))], out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    const n = Math.max(1, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map(j => 0.5 * (2 * p1[j] + (p2[j] - p0[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * t3)));
    }
  }
  out.push(pts.at(-1));
  return out;
}
// The lines for js/globe.js drawCurrents: { id, name, warm, line, c, r, arc }. arc: how far along
// the current each point is (radians on the globe), so its dashes keep their place as it turns.
export function currentLines(d) {
  return d.currents.map(cur => {
    const [p] = prepareLines([currentPoints(cur.pts)]);
    const v = p.line, arc = new Float32Array(v.length / 3);
    for (let i = 3, k = 1; i < v.length; i += 3, k++) {
      const dot = v[i] * v[i - 3] + v[i + 1] * v[i - 2] + v[i + 2] * v[i - 1];
      arc[k] = arc[k - 1] + Math.acos(Math.min(1, dot));
    }
    return { ...p, id: cur.id, name: cur.name, warm: cur.warm, arc };
  });
}

// The reefs, made once: without the base renderer the layer is asked for again each month.
let reefList = null;
async function reefShapes(col) {
  reefList ??= await shapesBy('reefs', 'kind', ['reef'], () => col('--c-reef-fill'), { edge: col('--c-reef-edge') });
  return reefList;
}

// The currents for a layer spec, their lines made once.
// The forest kinds' outlines (forests-far and forests.topo.json) as lines, made once: each ring of
// each kind without its stretches along the map's frame, where the shapes are cut (coastRuns).
// { lines: { far, near }, colour, halo } for js/globe.js drawOutlines, one to a kind.
let forestLines = null;
async function forestOutlines(col) {
  forestLines ??= Promise.all([`${DIR}forests-far.topo.json`, `${DIR}forests.topo.json`].map(getJson)).then(files => {
    const [far, near] = files.map(t => decodeTopo(t));
    const lines = (shapes, k) => prepareLines(shapes.filter(s => s.props.kind === k).flatMap(s => s.polys).flatMap(rings => rings.flatMap(coastRuns)));
    return FORESTS.map(k => ({ kind: k, far: lines(far, k), near: lines(near, k) }));
  });
  forestLines.catch(() => { forestLines = null; });
  return (await forestLines).map(l => ({ lines: { far: l.far, near: l.near }, colour: col(`--c-forest-${l.kind}`), halo: col('--c-forest-halo') }));
}

let currentList = null;
async function currents(col) {
  currentList ??= currentLines(await getJson(`${DIR}currents.json`));
  return { list: currentList, warm: col('--c-current-warm'), cold: col('--c-current-cold'), halo: col('--c-current-halo'), phase: 0 };
}

// City lights from lights.json (scripts/make-layers.mjs): [lon, lat, b (1–99)] in 0.01°, brightest first.
async function cityLights() {
  const d = await getJson(`${DIR}lights.json`);
  const n = d.points.length / 3, vecs = new Float32Array(n * 3), b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    vecs.set(toVec(d.points[i * 3] * d.unit, d.points[i * 3 + 1] * d.unit), i * 3);
    b[i] = d.points[i * 3 + 2] / 99;
  }
  return { vecs, b };
}

// plates.json: [kind letter, side, lon, lat, then steps from the point before] in 0.01°.
export function plateLines(d) {
  const runs = [], meta = [];
  for (const l of d.lines) {
    const pts = [];
    let x = l[2], y = l[3];
    pts.push([x * d.unit, y * d.unit]);
    for (let i = 4; i < l.length; i += 2) { x += l[i]; y += l[i + 1]; pts.push([x * d.unit, y * d.unit]); }
    runs.push(pts);
    meta.push({ kind: d.kinds[l[0]], side: l[1] });
  }
  return prepareLines(runs).map((p, i) => ({ ...p, ...meta[i] }));
}
// volcanoes.json (scripts/make-layers.mjs volcanoes): [lon, lat, notable, last, place, en, zh],
// the notable ones (erupted since 1964, and Taiwan's) first.
export function volcanoList(d) {
  return d.v.map(([lon, lat, notable, last, place, en, zh]) => ({ v: toVec(lon * d.unit, lat * d.unit), lon: lon * d.unit, lat: lat * d.unit, notable: notable === 1, last, place, name: { en, zh } }));
}
// plates-motion.json: each major plate's label point and its motion (mm/yr east, north).
export function plateMotion(d) {
  return d.plates.map(m => {
    const v = toVec(m.lon, m.lat), l = m.lon * DEG, p = m.lat * DEG, speed = Math.hypot(m.east, m.north);
    const e = [-Math.sin(l), Math.cos(l), 0], n = [-Math.sin(p) * Math.cos(l), -Math.sin(p) * Math.sin(l), Math.cos(p)];
    // A point a little ahead along the motion, to find its direction on screen.
    const a = v.map((c, k) => c + 0.01 * (e[k] * m.east + n[k] * m.north) / (speed || 1));
    const len = Math.hypot(...a);
    return { ...m, v, ahead: a.map(c => c / len), speed };
  });
}
