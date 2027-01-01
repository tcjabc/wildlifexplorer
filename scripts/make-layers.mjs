#!/usr/bin/env node
// Makes the Globe's map layers and the home outlines (assets/layers/) from big public datasets.
// Run: node scripts/make-layers.mjs [relief tiles night temp depth forests reefs plates drift volcanoes
// home base elevation seafloor icesheets plants warmwater rain] (no names = all).
//
// Raw downloads go into data-raw/ (git-ignored) and are reused. Only the small processed
// files are committed. Sources and licences: CREDITS.md.
import { existsSync } from 'node:fs';
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { gunzipSync } from 'node:zlib';
import sharp from 'sharp';
import mapshaper from 'mapshaper';
import { DEPTHS } from '../js/layers.js';
import { decodeTopo } from '../js/topo.js';
import { toByte, PLANT_MIN, PLANT_MAX, WARM_MIN, WARM_MAX, RAIN_MIN, RAIN_MAX } from '../js/globe-months.js';
import { CODES } from '../js/countries.js';
import { DRIFT_MAX } from '../js/drift.js';
import { parseRot, absolute } from './lib/rotations.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RAW = path.join(ROOT, 'data-raw');
const OUT = path.join(ROOT, 'assets/layers');
const HOME_SIMPLIFY = '40%'; // of a country's points kept: at the coastline's level of detail
const HOME_QUANTIZATION = 36000; // steps across the map: a hundredth of a degree, like assets/globe.json
const TEMP_YEAR = 2024;    // months shown by the temperature layer

sharp.cache(false);
const big = { limitInputPixels: false };

const SOURCES = {
  relief: 'https://naciscdn.org/naturalearth/50m/raster/NE1_50M_SR_W.zip',
  height: 'https://eoimages.gsfc.nasa.gov/images/imagerecords/73000/73934/gebco_08_rev_elev_21600x10800.png',
  night: 'https://assets.science.nasa.gov/content/dam/science/esd/eo/images/imagerecords/144000/144898/BlackMarble_2016_3km.jpg',
  depth: 'https://naciscdn.org/naturalearth/10m/physical/ne_10m_bathymetry_all.zip',
  reefs: 'https://naciscdn.org/naturalearth/10m/physical/ne_10m_reefs.zip',
  countries: 'https://naciscdn.org/naturalearth/50m/cultural/ne_50m_admin_0_countries.zip',
  forests: 'https://storage.googleapis.com/teow2016/Ecoregions2017.zip',
};
const GIBS = 'https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi';
const TEMP = [
  { layer: 'MODIS_Terra_L3_Land_Surface_Temp_Monthly_Day', colormap: 'MODIS_Land_Surface_Temp', kelvin: true },
  { layer: 'MODIS_Aqua_L3_SST_Thermal_4km_Day_Monthly', colormap: 'MODIS_Sea_Surface_Temperature', kelvin: false },
];

// Plants through the year: MODIS Terra's monthly NDVI (how green the land is), the same year.
const PLANTS = { layer: 'MODIS_Terra_L3_NDVI_Monthly', colormap: 'MODIS_L3_NDVI' };

// ---------- downloads ----------

async function download(url, file) {
  if (existsSync(file)) return file;
  console.log(`  downloading ${url}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  await writeFile(file, Buffer.from(await res.arrayBuffer()));
  return file;
}

// A zip from SOURCES, unpacked into data-raw/<name>/ (tar ships with Windows 10+ too).
async function unpacked(key) {
  const url = SOURCES[key];
  const zip = await download(url, path.join(RAW, path.basename(url)));
  const dir = zip.replace(/\.zip$/, '');
  if (!existsSync(dir)) {
    await mkdir(dir, { recursive: true });
    execFileSync('tar', ['-xf', zip, '-C', dir]);
  }
  return dir;
}

async function find(dir, re) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { const hit = await find(p, re); if (hit) return hit; }
    else if (re.test(e.name)) return p;
  }
  return null;
}

const kb = async file => `${((await readFile(file)).length / 1024).toFixed(0)} KB`;

async function webp(input, name, width, opts = {}) {
  const file = path.join(OUT, name);
  await sharp(input, big).resize(width, width / 2, { kernel: 'lanczos3' }).webp({ quality: 80, effort: 6, ...opts }).toFile(file);
  console.log(`  ${name} ${await kb(file)}`);
}

// Colours and stops from css/tokens.css, so the app and the pictures agree.
async function token(name) {
  const css = await readFile(path.join(ROOT, 'css/tokens.css'), 'utf8');
  const m = css.match(new RegExp(`${name}:\\s*([^;]+);`));
  if (!m) throw new Error(`missing ${name} in tokens.css`);
  return m[1].trim();
}

// ---------- picture layers ----------

// Topography zoom tiles: the same picture at TILE_LEVEL × TILE_LEVEL/2 px, cut into TILE × TILE
// tiles (16 × 8 of them, 22.5° each), assets/layers/relief-tiles/<row>-<col>.webp, row 0 at
// the top (90° N), column 0 at 180° W. The globe fetches only the ones in view once zoomed in
// (js/globegl.js); keep these numbers in step with RELIEF_TILES in js/layers.js.
const TILE_LEVEL = 8192, TILE = 512;
async function tiles() {
  const tif = await find(await unpacked('relief'), /.tif$/i);
  const dir = path.join(OUT, 'relief-tiles');
  await mkdir(dir, { recursive: true });
  const big8k = await sharp(tif, big).resize(TILE_LEVEL, TILE_LEVEL / 2, { kernel: 'lanczos3' }).raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = big8k.info;
  let total = 0;
  for (let row = 0; row < height / TILE; row++) {
    for (let col = 0; col < width / TILE; col++) {
      const file = path.join(dir, `${row}-${col}.webp`);
      await sharp(big8k.data, { raw: { width, height, channels } })
        .extract({ left: col * TILE, top: row * TILE, width: TILE, height: TILE })
        .webp({ quality: 80, effort: 6 }).toFile(file);
      total += (await readFile(file)).length;
    }
  }
  console.log(`  relief-tiles: ${(width / TILE) * (height / TILE)} tiles, ${(total / 1048576).toFixed(1)} MB`);
}

async function relief() {
  const tif = await find(await unpacked('relief'), /\.tif$/i);
  await webp(tif, 'relief-2k.webp', 2048);
  // Height for the bump lighting: grey, sea level 0.
  const png = await download(SOURCES.height, path.join(RAW, path.basename(SOURCES.height)));
  const file = path.join(OUT, 'height-2k.webp');
  await sharp(png, big).resize(2048, 1024, { kernel: 'lanczos3' }).greyscale().webp({ quality: 90 }).toFile(file);
  console.log(`  height-2k.webp ${await kb(file)}`);
}

// City lights as points: the picture (13,500 × 6,750, about 3 km a pixel) in cells of
// LIGHT_CELL × LIGHT_CELL pixels (0.21°); each cell's light is what its pixels have above
// the unlit land (LIGHT_BASE). The brightest LIGHTS cells are kept, each at the
// brightness-weighted middle of its lights, brightest first (the globe shows the first ones
// zoomed out and more as it zooms in). b: 1–99, the cell's light (square root, so small towns
// still show).
const LIGHT_CELL = 8, LIGHT_BASE = 60, LIGHTS = 6000;
async function night() {
  const jpg = await download(SOURCES.night, path.join(RAW, path.basename(SOURCES.night)));
  const { data, info: { width: W, height: H } } = await sharp(jpg, big).greyscale().raw().toBuffer({ resolveWithObject: true });
  const C = LIGHT_CELL, cw = Math.floor(W / C), ch = Math.floor(H / C);
  const sum = new Float64Array(cw * ch), sx = new Float64Array(cw * ch), sy = new Float64Array(cw * ch);
  for (let y = 0; y < ch * C; y++) {
    for (let x = 0; x < cw * C; x++) {
      const v = data[y * W + x] - LIGHT_BASE;
      if (v <= 0) continue;
      const i = ((y / C) | 0) * cw + ((x / C) | 0);
      sum[i] += v; sx[i] += v * (x + 0.5); sy[i] += v * (y + 0.5);
    }
  }
  const cells = [];
  for (let i = 0; i < sum.length; i++) if (sum[i] > 0) cells.push(i);
  cells.sort((a, b) => sum[b] - sum[a]);
  const kept = cells.slice(0, LIGHTS), top = sum[kept[0]];
  const points = [];
  for (const i of kept) {
    const lon = (sx[i] / sum[i] / W) * 360 - 180, lat = 90 - (sy[i] / sum[i] / H) * 180;
    points.push(Math.round(lon * 100), Math.round(lat * 100), Math.max(1, Math.round(99 * Math.sqrt(sum[i] / top))));
  }
  const file = path.join(OUT, 'lights.json');
  await writeFile(file, JSON.stringify({ source: 'NASA Earth Observatory, Black Marble 2016 (public domain)', unit: 0.01, points }) + '\n');
  console.log(`  lights.json ${kept.length} lights (of ${cells.length} lit cells), ${await kb(file)}`);
}

// GIBS colour maps → a lookup (r, g, b) => °C, null for "no data", undefined if unknown.
// LST is in kelvin, SST in °C. Colours that aren't in the map (blended where GIBS scales
// the picture) take the value of the nearest colour, if one is close.
// scientific: also read values written as 9.70e-05, and the open ends ([-INF,0.00), [2.10e-04,+INF))
// as their one finite edge. Off by default, so the maps read before stay exactly as they were.
async function colormap(name, kelvin, { scientific = false } = {}) {
  const file = await download(`https://gibs.earthdata.nasa.gov/colormaps/v1.3/${name}.xml`, path.join(RAW, `${name}.xml`));
  const xml = await readFile(file, 'utf8');
  const key = (r, g, b) => (r << 16) | (g << 8) | b;
  const map = new Map(), entries = [];
  for (const m of xml.matchAll(/<ColorMapEntry rgb="(\d+),(\d+),(\d+)"([^>]*)>/g)) {
    const [r, g, b] = [m[1], m[2], m[3]].map(Number);
    const range = scientific ? m[4].match(/ value="\[([-+\d.eE]+|-INF),([-+\d.eE]+|\+INF)\)"/) : m[4].match(/ value="\[([-\d.]+),([-\d.]+)\)"/);
    if (!range || m[4].includes('nodata="true"')) { map.set(key(r, g, b), null); continue; }
    const lo = Number(range[1]), hi = Number(range[2]);
    const mid = Number.isFinite(lo) && Number.isFinite(hi) ? (lo + hi) / 2 : Number.isFinite(lo) ? lo : hi;
    const v = mid - (kelvin ? 273.15 : 0);
    map.set(key(r, g, b), v);
    entries.push([r, g, b, v]);
  }
  return (r, g, b) => {
    const k = key(r, g, b);
    if (!map.has(k)) {
      let best, d = 30 * 30; // farther than this: leave the pixel out
      for (const [er, eg, eb, v] of entries) {
        const dd = (er - r) ** 2 + (eg - g) ** 2 + (eb - b) ** 2;
        if (dd < d) { d = dd; best = v; }
      }
      map.set(k, best);
    }
    return map.get(k);
  };
}

const hex = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));

// Small holes (a month of clouds over a rainforest) take the average of their
// neighbours, one pixel further in on each pass. Big empty areas (polar night) stay.
function fillGaps(px, W, H, passes) {
  for (let pass = 0; pass < passes; pass++) {
    const src = Buffer.from(px);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      if (src[o + 3]) continue;
      let n = 0, r = 0, g = 0, b = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const yy = y + dy, xx = (x + dx + W) % W;
        if (yy < 0 || yy >= H) continue;
        const q = (yy * W + xx) * 4;
        if (src[q + 3]) { n++; r += src[q]; g += src[q + 1]; b += src[q + 2]; }
      }
      if (n >= 3) { px[o] = r / n; px[o + 1] = g / n; px[o + 2] = b / n; px[o + 3] = 255; }
    }
  }
}

async function temp() {
  // "-30 #3b2a8f, -15 #2f6fd6, …": °C and colour.
  const stops = (await token('--c-temp-scale')).split(',').map(s => {
    const [v, c] = s.trim().split(/\s+/);
    return { v: Number(v), rgb: hex(c) };
  });
  const paint = v => {
    if (v <= stops[0].v) return stops[0].rgb;
    for (let i = 1; i < stops.length; i++) {
      const a = stops[i - 1], b = stops[i];
      if (v <= b.v) { const t = (v - a.v) / (b.v - a.v); return a.rgb.map((x, k) => Math.round(x + (b.rgb[k] - x) * t)); }
    }
    return stops.at(-1).rgb;
  };
  const maps = await Promise.all(TEMP.map(t => colormap(t.colormap, t.kelvin)));
  const W = 2048, H = 1024;
  for (let month = 1; month <= 12; month++) {
    const mm = String(month).padStart(2, '0');
    const out = Buffer.alloc(W * H * 4);
    let missing = 0;
    // Sea first, then land on top (land has no sea values and the other way round).
    for (const [i, t] of [...TEMP.entries()].reverse()) {
      const q = new URLSearchParams({
        SERVICE: 'WMS', REQUEST: 'GetMap', VERSION: '1.3.0', LAYERS: t.layer, STYLES: '', CRS: 'EPSG:4326',
        BBOX: '-90,-180,90,180', WIDTH: W, HEIGHT: H, FORMAT: 'image/png', TRANSPARENT: 'TRUE', TIME: `${TEMP_YEAR}-${mm}-01`,
      });
      const png = await download(`${GIBS}?${q}`, path.join(RAW, `${t.layer}_${TEMP_YEAR}-${mm}.png`));
      const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      const valueOf = maps[i];
      for (let p = 0, o = 0; p < data.length; p += info.channels, o += 4) {
        if (data[p + 3] < 128) continue;
        const v = valueOf(data[p], data[p + 1], data[p + 2]);
        if (v === null) continue;
        if (v === undefined) { missing++; continue; }
        const [r, g, b] = paint(v);
        out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = 255;
      }
    }
    fillGaps(out, W, H, 4);
    const file = path.join(OUT, `temp-${mm}.webp`);
    await sharp(out, { raw: { width: W, height: H, channels: 4 } }).webp({ quality: 78, alphaQuality: 60, effort: 6 }).toFile(file);
    console.log(`  temp-${mm}.webp ${await kb(file)}${missing ? ` (${missing} pixels with unknown colours skipped)` : ''}`);
  }
}

// ---------- the WebGL base layers (js/globe-base.js) ----------

// Land as a mask, from the very outlines the coastline is drawn from, so the two line up.
async function landMask(W, H) {
  const d = JSON.parse(await readFile(path.join(ROOT, 'assets/globe.json'), 'utf8'));
  const x = lon => (((lon * d.unit + 180) / 360) * W).toFixed(2), y = lat => (((90 - lat * d.unit) / 180) * H).toFixed(2);
  const ring = f => { let p = ''; for (let i = 0; i < f.length; i += 2) p += `${i ? 'L' : 'M'}${x(f[i])} ${y(f[i + 1])}`; return `${p}Z`; };
  const paths = d.near.map(rings => `<path fill-rule="evenodd" d="${rings.map(ring).join('')}"/>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#000"/><g fill="#fff">${paths}</g></svg>`;
  return sharp(Buffer.from(svg)).extractChannel(0).raw().toBuffer();
}

// shade-2k.webp: red is the hillshade (128 is flat, so the sea changes nothing), green the land
// mask. The hillshade is Natural Earth's shaded relief in grey with its broad tints taken out
// (all but what changes within a few pixels), which leaves the mountains and not the deserts.
const SHADE_BLUR = 10, SHADE_GAIN = 2.2;
async function shade(W, H) {
  const tif = await find(await unpacked('relief'), /\.tif$/i);
  // extractChannel: raw output is otherwise three channels, whatever went in.
  const sharpGrey = await sharp(tif, big).resize(W, H, { kernel: 'lanczos3' }).greyscale().extractChannel(0).raw().toBuffer();
  const soft = await sharp(sharpGrey, { raw: { width: W, height: H, channels: 1 } }).blur(SHADE_BLUR).extractChannel(0).raw().toBuffer();
  const mask = await landMask(W, H);
  const out = Buffer.alloc(W * H * 3);
  for (let i = 0; i < W * H; i++) {
    const land = mask[i] / 255;
    out[i * 3] = Math.max(0, Math.min(255, Math.round(128 + (sharpGrey[i] - soft[i]) * SHADE_GAIN * land)));
    out[i * 3 + 1] = mask[i];
  }
  const file = path.join(OUT, 'shade-2k.webp');
  await sharp(out, { raw: { width: W, height: H, channels: 3 } }).webp({ nearLossless: true, quality: 40, effort: 6 }).toFile(file);
  console.log(`  shade-2k.webp ${await kb(file)}`);
}

// Polygons ([[ [lon, lat]… ]…]) as an SVG path on a W × H map.
const svgPath = (polys, W, H) => polys.map(rings => rings.map(r => `M${r.map(([lon, lat]) => `${(((lon + 180) / 360) * W).toFixed(2)} ${(((90 - lat) / 180) * H).toFixed(2)}`).join('L')}Z`).join('')).join('');
const topoShapes = async name => decodeTopo(JSON.parse(await readFile(path.join(OUT, `${name}.topo.json`), 'utf8')));
const painted = (W, H, back, parts) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="${back}"/>${parts}</svg>`));

// forests-2k.webp: how much of each pixel is each kind of forest, one kind to a channel.
async function forestMask(W, H) {
  const shapes = await topoShapes('forests');
  const part = (kind, fill) => `<path fill="${fill}" fill-rule="evenodd" d="${svgPath(shapes.filter(f => f.props.kind === kind).flatMap(f => f.polys), W, H)}"/>`;
  const file = path.join(OUT, 'forests-2k.webp');
  await painted(W, H, '#000', part('tropical', '#f00') + part('temperate', '#0f0') + part('boreal', '#00f')).webp({ lossless: true, effort: 6 }).toFile(file);
  console.log(`  forests-2k.webp ${await kb(file)}`);
}

// depth-2k.webp: the ocean zone, as a number: the middle of its fifth of the scale, so the shader's
// five bands draw the edges where the zones meet, smooth at any zoom.
async function depthMap(W, H) {
  const shapes = await topoShapes('depth');
  const grey = z => { const b = 1 + Math.round(((z + 0.5) / 5) * 254); return `rgb(${b},${b},${b})`; };
  const parts = DEPTHS.map((d, i) => `<path fill="${grey(i + 1)}" fill-rule="evenodd" d="${svgPath(shapes.filter(f => f.props.depth === d).flatMap(f => f.polys), W, H)}"/>`).join('');
  const data = await painted(W, H, grey(0), parts).extractChannel(0).raw().toBuffer();
  const file = path.join(OUT, 'depth-2k.webp');
  await sharp(data, { raw: { width: W, height: H, channels: 1 } }).webp({ lossless: true, effort: 6 }).toFile(file);
  console.log(`  depth-2k.webp ${await kb(file)}`);
}

// temp-months-1…3.webp: the twelve months as numbers, not colours, one to a channel, four to a file
// (js/globe-months.js), so the shader can mix two months and colour them after. They are read back
// through the colour scale, since the raw files are big and not kept, and small enough to fetch in
// idle time. Places with no reading in a month (sea ice in its winter) take the nearest reading, so a
// month never has a hole to fall through while it morphs.
const MONTH_W = 720, MONTH_H = 360;
async function tempMonths() {
  const stops = (await token('--c-temp-scale')).split(',').map(s => { const [v, c] = s.trim().split(/\s+/); return { v: Number(v), rgb: hex(c) }; });
  const scale = [];
  for (let v = stops[0].v; v <= stops.at(-1).v; v += 0.5) {
    const i = Math.max(1, stops.findIndex(st => v <= st.v)), a = stops[i - 1], b = stops[i], t = (v - a.v) / (b.v - a.v);
    scale.push({ v, rgb: a.rgb.map((x, k) => x + (b.rgb[k] - x) * t) });
  }
  // Every colour to its place on the scale, at 6 bits a channel.
  const table = new Float32Array(64 ** 3).fill(NaN);
  const valueOf = (r, g, b) => {
    const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    if (Number.isNaN(table[key])) {
      let best = Infinity;
      for (const st of scale) {
        const d = (st.rgb[0] - r) ** 2 + (st.rgb[1] - g) ** 2 + (st.rgb[2] - b) ** 2;
        if (d < best) { best = d; table[key] = st.v; }
      }
    }
    return table[key];
  };
  const N = MONTH_W * MONTH_H, out = [0, 1, 2].map(() => Buffer.alloc(N * 4));
  for (let month = 1; month <= 12; month++) {
    const { data, info: { width: W, height: H } } = await sharp(path.join(OUT, `temp-${String(month).padStart(2, '0')}.webp`)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const sum = new Float32Array(N), n = new Uint16Array(N);
    for (let y = 0; y < H; y++) {
      const cy = Math.min(MONTH_H - 1, Math.floor((y * MONTH_H) / H));
      for (let x = 0; x < W; x++) {
        const p = (y * W + x) * 4;
        if (data[p + 3] < 128) continue;
        const c = cy * MONTH_W + Math.min(MONTH_W - 1, Math.floor((x * MONTH_W) / W));
        sum[c] += valueOf(data[p], data[p + 1], data[p + 2]);
        n[c]++;
      }
    }
    const v = Float32Array.from(sum, (t, i) => (n[i] ? t / n[i] : NaN));
    // Gaps fill inwards from their edges, the map wrapping round at 180°.
    for (let gaps = true; gaps;) {
      gaps = false;
      const next = v.slice();
      for (let y = 0; y < MONTH_H; y++) {
        for (let x = 0; x < MONTH_W; x++) {
          const i = y * MONTH_W + x;
          if (!Number.isNaN(v[i])) continue;
          let t = 0, k = 0;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const yy = y + dy;
            if (yy < 0 || yy >= MONTH_H) continue;
            const u = v[yy * MONTH_W + ((x + dx + MONTH_W) % MONTH_W)];
            if (!Number.isNaN(u)) { t += u; k++; }
          }
          if (k) next[i] = t / k; else gaps = true;
        }
      }
      v.set(next);
    }
    const file = out[Math.floor((month - 1) / 4)], ch = (month - 1) % 4;
    for (let i = 0; i < N; i++) file[i * 4 + ch] = toByte(v[i]);
  }
  for (const [i, data] of out.entries()) {
    const file = path.join(OUT, `temp-months-${i + 1}.webp`);
    await sharp(data, { raw: { width: MONTH_W, height: MONTH_H, channels: 4 } }).webp({ lossless: true, effort: 6 }).toFile(file);
    console.log(`  temp-months-${i + 1}.webp ${await kb(file)}`);
  }
}

// elevation-2k.webp: how deep the sea is today, for Topography's sea level (js/globe-base.js,
// js/globegl.js): one byte a pixel, metres below today's sea (1 to 254; 255 is deeper), and 0 for
// the land in the mask (the one the coastline is drawn from). Sea that ETOPO has above the sea is
// 1, so 0 is only ever land. Sea not joined to the oceans (the Black Sea, the Caspian: lakes in the
// Ice Age) is 255: its level was its own, so it never empties.
//
// From ETOPO 2022 bedrock at 60 arc-seconds (NOAA NCEI, CC0), read through its OPeNDAP server:
// every SEA_STRIDE-th sample (5 arc-minutes), SEA_BAND rows of them a request, so the 478 MB file
// is never fetched (about 37 MB in all, kept in data-raw/etopo2022/). Each pixel is the mean of the
// samples in it, about four. Its rows run south to north, the texture's north to south.
const ETOPO = 'https://www.ngdc.noaa.gov/thredds/dodsC/global/ETOPO2022/60s/60s_bed_elev_netcdf/ETOPO_2022_v1_60s_N90W180_bed.nc';
const ETOPO_W = 21600, ETOPO_H = 10800, SEA_STRIDE = 5, SEA_BAND = 180;
// One band from the .dods answer: a text header, "Data:\n", the count twice, then big-endian floats.
function dodsFloats(buf, n) {
  const at = buf.indexOf('\nData:\n');
  if (at < 0) throw new Error(`not an OPeNDAP answer: ${buf.subarray(0, 200).toString()}`);
  const start = at + 7 + 8;
  if (buf.length < start + n * 4) throw new Error(`short OPeNDAP answer (${buf.length} bytes)`);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = buf.readFloatBE(start + i * 4);
  return out;
}
// The mean height (m) in each pixel of a W × H map, north row first, from the cached bands.
async function etopoMean(W, H) {
  const dir = path.join(RAW, 'etopo2022');
  await mkdir(dir, { recursive: true });
  const rows = ETOPO_H / SEA_STRIDE, cols = ETOPO_W / SEA_STRIDE;
  const sum = new Float64Array(W * H), count = new Uint16Array(W * H);
  for (let r0 = 0; r0 < rows; r0 += SEA_BAND) {
    const n = Math.min(SEA_BAND, rows - r0);
    const a = r0 * SEA_STRIDE, b = (r0 + n - 1) * SEA_STRIDE;
    const file = await download(`${ETOPO}.dods?z.z[${a}:${SEA_STRIDE}:${b}][0:${SEA_STRIDE}:${ETOPO_W - 1}]`, path.join(dir, `bed-${SEA_STRIDE}-${r0}.dods`));
    const z = dodsFloats(await readFile(file), n * cols);
    for (let i = 0; i < n; i++) {
      const lat = -90 + ((r0 + i) * SEA_STRIDE + 0.5) / 60;
      const y = Math.min(H - 1, Math.floor(((90 - lat) / 180) * H));
      for (let j = 0; j < cols; j++) {
        const lon = -180 + (j * SEA_STRIDE + 0.5) / 60;
        const k = y * W + Math.min(W - 1, Math.floor(((lon + 180) / 360) * W));
        sum[k] += z[i * cols + j];
        count[k]++;
      }
    }
  }
  for (let k = 0; k < W * H; k++) {
    if (!count[k]) throw new Error(`no sample in pixel ${k % W}, ${Math.floor(k / W)}`);
    sum[k] /= count[k];
  }
  return sum;
}
async function elevation(W = 2048, H = 1024) {
  const mean = await etopoMean(W, H);
  const mask = await landMask(W, H);
  // The seas joined to the biggest (the oceans), corner to corner too, across the map's edge at 180°.
  const part = new Int32Array(W * H).fill(-1), sizes = [];
  for (let s = 0; s < W * H; s++) {
    if (mask[s] >= 128 || part[s] >= 0) continue;
    const id = sizes.length, stack = [s];
    part[s] = id;
    let size = 0;
    while (stack.length) {
      const p = stack.pop(), x = p % W, y = (p - x) / W;
      size++;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const yy = y + dy;
        if (yy < 0 || yy >= H) continue;
        const q = yy * W + ((x + dx + W) % W);
        if (mask[q] < 128 && part[q] < 0) { part[q] = id; stack.push(q); }
      }
    }
    sizes.push(size);
  }
  const ocean = sizes.indexOf(Math.max(...sizes));
  const out = Buffer.alloc(W * H);
  for (let k = 0; k < W * H; k++) {
    if (mask[k] >= 128) continue; // 0: land
    out[k] = part[k] === ocean ? Math.max(1, Math.min(255, Math.round(-mean[k]))) : 255;
  }
  const cut = sizes.map((n, id) => ({ n, id })).filter(c => c.id !== ocean && c.n >= 50).sort((p, q) => q.n - p.n);
  for (const c of cut) {
    const k = part.indexOf(c.id);
    console.log(`  not joined to the oceans: ${c.n} px near ${(((k % W) + 0.5) / W * 360 - 180).toFixed(1)}°, ${(90 - (Math.floor(k / W) + 0.5) / H * 180).toFixed(1)}°`);
  }
  const file = path.join(OUT, 'elevation-2k.webp');
  await sharp(out, { raw: { width: W, height: H, channels: 1 } }).webp({ lossless: true, effort: 6 }).toFile(file);
  console.log(`  elevation-2k.webp ${await kb(file)}`);
}

// seafloor-2k.webp: the sea floor's shape, for Topography's sea (js/globe-base.js, js/globegl.js):
// a hillshade of the same ETOPO 2022 heights, lit from the north-west 45° up like the land's
// (shade-2k.webp), one byte a pixel, 128 flat. The sea floor is gentle, so it is drawn taller, at
// two scales added together:
//   exaggeration: the detail, the ridges' rough crests, fracture zones, seamounts, trench walls;
//   broad:        the shape smoothed over broadBlur px, this many times taller, so a whole ridge
//                 rises out of its basins and a shelf stands above the deep (broadGain: its share).
// The detail is partly measured against the shading around it (local contrast over about window
// px: contrast 0 is none, 1 makes every area as strong as the next), so the low ridges read beside
// the trenches without flattening the rough ridge against the smooth plains. Heights above the sea
// count as 0, so the coast is the floor's edge and not a cliff; the land in the mask is 128. Near
// the poles, where the map's columns crowd together, it fades to flat (from SEA_POLE_FADE°).
// Other levels, to compare: SEA_RELIEF='{"exaggeration":30}' node scripts/make-layers.mjs seafloor
// (SEA_SIZE=4096 for a 4096 × 2048 file, seafloor-4k.webp, not used by the app).
const SEA_POLE_FADE = [78, 86];
export const SEA_RELIEF = { exaggeration: 20, broad: 150, broadBlur: 6, broadGain: 0.9, window: 32, contrast: 0.3, gain: 1.4 };
// A box blur over r px each side, three times (about a Gaussian), round the map's edge at 180°.
function blur3(src, W, H, r) {
  let a = Float32Array.from(src), b = new Float32Array(W * H);
  const n = 2 * r + 1;
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < H; y++) {
      let s = 0;
      for (let d = -r; d <= r; d++) s += a[y * W + ((d + W) % W)];
      for (let x = 0; x < W; x++) {
        b[y * W + x] = s / n;
        s += a[y * W + ((x + r + 1) % W)] - a[y * W + ((x - r + W) % W)];
      }
    }
    for (let x = 0; x < W; x++) {
      let s = 0;
      for (let d = -r; d <= r; d++) s += b[Math.min(H - 1, Math.max(0, d)) * W + x];
      for (let y = 0; y < H; y++) {
        a[y * W + x] = s / n;
        s += b[Math.min(H - 1, y + r + 1) * W + x] - b[Math.max(0, y - r) * W + x];
      }
    }
  }
  return a;
}
// How each place on a W × H map of heights z (m, north row first) is lit, with heights e times
// taller: 0 flat, more towards the light, less away.
function hillshade(z, W, H, e) {
  const R = 6371000, dy = (Math.PI * R) / H;
  const L = [-0.5, 0.5, Math.SQRT1_2]; // towards the light: north-west, 45° up (x east, y north)
  const s = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    // East–west over m pixels each side, as wide on the ground as a pixel is tall: near the poles a
    // pixel is far narrower than tall, and its neighbours' noise would draw streaks to the pole.
    const lat = 90 - ((y + 0.5) * 180) / H, c = Math.max(0.01, Math.cos((lat * Math.PI) / 180));
    const m = Math.min(W / 8, Math.max(1, Math.round(1 / (2 * c)))), dx = (2 * Math.PI * R * c * m) / W;
    const n = Math.max(0, y - 1) * W, so = Math.min(H - 1, y + 1) * W;
    for (let x = 0; x < W; x++) {
      const gx = (z[y * W + ((x + m) % W)] - z[y * W + ((x - m + W) % W)]) / (2 * dx);
      const gy = (z[n + x] - z[so + x]) / (2 * dy);
      const nx = -e * gx, ny = -e * gy;
      s[y * W + x] = (nx * L[0] + ny * L[1] + L[2]) / Math.hypot(nx, ny, 1) - L[2];
    }
  }
  return s;
}
// Each row smoothed east–west to as fine as the map is north–south there: towards the poles a row's
// pixels are far narrower than tall, and that finer detail would shade as streaks to the pole.
function evenRows(z, W, H) {
  const out = Float32Array.from(z);
  for (let y = 0; y < H; y++) {
    const lat = 90 - ((y + 0.5) * 180) / H, r = Math.min(W / 4, Math.round(1 / (2 * Math.max(0.005, Math.cos((lat * Math.PI) / 180))) - 0.5));
    if (r < 1) continue;
    let s = 0;
    for (let d = -r; d <= r; d++) s += z[y * W + ((d + W) % W)];
    for (let x = 0; x < W; x++) {
      out[y * W + x] = s / (2 * r + 1);
      s += z[y * W + ((x + r + 1) % W)] - z[y * W + ((x - r + W) % W)];
    }
  }
  return out;
}
const rmsOf = a => { let t = 0; for (const v of a) t += v * v; return Math.sqrt(t / a.length); };
async function seafloor() {
  const relief = { ...SEA_RELIEF, ...(process.env.SEA_RELIEF ? JSON.parse(process.env.SEA_RELIEF) : {}) };
  const W = Number(process.env.SEA_SIZE ?? 2048), H = W / 2, k2 = W / 2048; // pixel sizes are for 2048 wide
  const z = evenRows((await etopoMean(W, H)).map(v => Math.min(0, v)), W, H);
  const detail = hillshade(z, W, H, relief.exaggeration);
  const broad = hillshade(blur3(z, W, H, Math.max(1, Math.round(relief.broadBlur * k2))), W, H, relief.broad);
  const local = blur3(detail.map(v => v * v), W, H, Math.max(1, Math.round((relief.window * k2) / 2)));
  const ref = rmsOf(detail), refB = rmsOf(broad);
  const mask = await landMask(W, H);
  const out = Buffer.alloc(W * H, 128);
  for (let k = 0; k < W * H; k++) {
    if (mask[k] >= 128) continue;
    const near = Math.sqrt(local[k]) + ref * 0.05;
    const v = (relief.gain * detail[k]) / (near ** relief.contrast * ref ** (1 - relief.contrast)) + (relief.broadGain * broad[k]) / refB;
    const lat = Math.abs(90 - ((Math.floor(k / W) + 0.5) * 180) / H);
    const keep = 1 - Math.min(1, Math.max(0, (lat - SEA_POLE_FADE[0]) / (SEA_POLE_FADE[1] - SEA_POLE_FADE[0])));
    out[k] = Math.round(128 + 127 * Math.tanh(v / 2.5) * keep);
  }
  const file = path.join(OUT, `seafloor-${W === 2048 ? '2k' : `${W / 1024}k`}.webp`);
  await sharp(out, { raw: { width: W, height: H, channels: 1 } }).webp({ quality: 80, effort: 6 }).toFile(file);
  console.log(`  ${path.basename(file)} ${await kb(file)} ${JSON.stringify(relief)}`);
}

// icesheets-2k.webp: the ice sheets of the last Ice Age, for Topography's sea level (js/globe-base.js,
// js/globegl.js): one byte a pixel, how far the sea must have gone down (m, the slider's 0 to 120)
// for that place to be under ice, 255 never. From PaleoMIST 1.0 (Gowan et al. 2021, CC BY 4.0): its
// ice margins every 2,500 years from 20,000 years ago, each at the sea level its own ice volumes give
// (volume_sorted.txt, all four regions together), scaled so 20,000 years ago is the slider's -120 m.
// So the ice grows and shrinks with the sea the way it went. Today's ice (its 0 ka margins: Greenland,
// Antarctica, the ice caps) is 255: the picture already shows it. Just outside the 20,000-year edge
// the number goes on up (ICE_RIM m a px), and the whole is smoothed a little, so the edge is soft.
// The files are read out of the 3.5 GB archive with byte ranges (about 13 MB, in data-raw/paleomist/).
const PALEOMIST = 'https://hs.pangaea.de/Maps/Global_Ice_Sheets/Gowan_ice_reconstruction.zip';
const ICE_REGIONS = ['North_America', 'Eurasia', 'Patagonia', 'Antarctica'];
const ICE_TIMES = [20000, 17500, 15000, 12500, 10000, 7500]; // years ago; later ones are about today's
const ICE_RIM = 4, ICE_SLIDER = 120;
// A remote zip's entries ({ name, method, csize, off }), from its central directory (ZIP64 too).
async function zipEntries(url) {
  const range = async (a, b) => {
    const r = await fetch(url, { headers: { Range: `bytes=${a}-${b}` } });
    if (r.status !== 206) throw new Error(`range ${a}-${b}: ${r.status}`);
    return Buffer.from(await r.arrayBuffer());
  };
  const size = Number((await fetch(url, { method: 'HEAD' })).headers.get('content-length'));
  const tail = await range(size - 65536, size - 1);
  const loc = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 0x06, 0x07]));
  if (loc < 0) throw new Error('no ZIP64 locator');
  const z64 = Number(tail.readBigUInt64LE(loc + 8)), z = await range(z64, z64 + 55);
  const cdSize = Number(z.readBigUInt64LE(40)), cdOff = Number(z.readBigUInt64LE(48)), cd = await range(cdOff, cdOff + cdSize - 1);
  const entries = new Map();
  for (let p = 0; p < cd.length;) {
    if (cd.readUInt32LE(p) !== 0x02014b50) break;
    let csize = cd.readUInt32LE(p + 20), usize = cd.readUInt32LE(p + 24), off = cd.readUInt32LE(p + 42);
    const method = cd.readUInt16LE(p + 10), nlen = cd.readUInt16LE(p + 28), xlen = cd.readUInt16LE(p + 30), clen = cd.readUInt16LE(p + 32);
    const name = cd.subarray(p + 46, p + 46 + nlen).toString();
    for (let x = p + 46 + nlen; x < p + 46 + nlen + xlen;) {
      const id = cd.readUInt16LE(x), len = cd.readUInt16LE(x + 2);
      if (id === 1) {
        let q = x + 4;
        if (usize === 0xffffffff) { usize = Number(cd.readBigUInt64LE(q)); q += 8; }
        if (csize === 0xffffffff) { csize = Number(cd.readBigUInt64LE(q)); q += 8; }
        if (off === 0xffffffff) off = Number(cd.readBigUInt64LE(q));
      }
      x += 4 + len;
    }
    entries.set(name, { name, method, csize, off, range });
    p += 46 + nlen + xlen + clen;
  }
  return entries;
}
// One entry of the archive, cached in data-raw/paleomist/.
async function paleomist(name, entries) {
  const file = path.join(RAW, 'paleomist', name);
  if (existsSync(file)) return readFile(file);
  entries.list ??= await zipEntries(PALEOMIST);
  const e = entries.list.get(name);
  if (!e) throw new Error(`not in the archive: ${name}`);
  console.log(`  fetching ${name}`);
  const head = await e.range(e.off, e.off + 29);
  const start = e.off + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
  const raw = await e.range(start, start + e.csize - 1);
  const data = e.method === 8 ? (await import('node:zlib')).inflateRawSync(raw) : raw;
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, data);
  return data;
}
// GMT text polygons (OGR's format): '>' starts a feature, '# @P' an outer ring, '# @H' a hole.
function gmtPolys(text) {
  const polys = [];
  let poly = null, ring = null;
  for (const line of text.split('\n')) {
    if (line.startsWith('>')) { poly = null; ring = null; continue; }
    if (line.startsWith('# @P')) { poly = [ring = []]; polys.push(poly); continue; }
    if (line.startsWith('# @H')) { if (poly) poly.push(ring = []); continue; }
    if (line.startsWith('#') || !ring) continue;
    const [lon, lat] = line.trim().split(/\s+/).map(Number);
    if (Number.isFinite(lon) && Number.isFinite(lat)) ring.push([lon, lat]);
  }
  return polys.filter(p => p[0].length > 2);
}
async function icesheets(W = 2048, H = 1024) {
  const entries = {};
  const base = 'ice_reconstruction/';
  // Each time's ice-equivalent sea level (m), all regions together, from the 4th column.
  const esl = new Map();
  for (const r of ICE_REGIONS) {
    for (const line of (await paleomist(`${base}ice_reconstruction_files/${r}/volume_sorted.txt`, entries)).toString().trim().split('\n')) {
      const [t, , , m] = line.trim().split(/\s+/).map(Number);
      esl.set(t, (esl.get(t) ?? 0) + m);
    }
  }
  const drop = t => (ICE_SLIDER * (esl.get(t) - esl.get(0))) / (esl.get(ICE_TIMES[0]) - esl.get(0));
  const mask = async t => {
    const polys = [];
    for (const r of ICE_REGIONS) polys.push(...gmtPolys((await paleomist(`${base}margins/${r}/${t}.gmt`, entries)).toString()));
    return painted(W, H, '#000', `<path fill="#fff" fill-rule="evenodd" d="${svgPath(polys, W, H)}"/>`).extractChannel(0).raw().toBuffer();
  };
  const need = new Float32Array(W * H).fill(255);
  for (const t of ICE_TIMES) {
    const m = await mask(t), d = drop(t);
    console.log(`  ${t} years ago: ${d.toFixed(1)} m on the slider`);
    for (let k = 0; k < W * H; k++) if (m[k] >= 128) need[k] = Math.min(need[k], d);
  }
  // Just outside the 20,000-year edge: on up, ICE_RIM m a px (a two-pass chamfer distance).
  const dist = new Float32Array(W * H).map((_, k) => (need[k] < 255 ? 0 : 1e9));
  for (let pass = 0; pass < 2; pass++) {
    const ys = pass ? [...Array(H).keys()].reverse() : [...Array(H).keys()], s = pass ? -1 : 1;
    for (const y of ys) for (let i = 0; i < W; i++) {
      const x = pass ? W - 1 - i : i, k = y * W + x;
      const a = y - s >= 0 && y - s < H ? dist[(y - s) * W + x] + 1 : 1e9, b = dist[y * W + ((x - s + W) % W)] + 1;
      dist[k] = Math.min(dist[k], a, b, (y - s >= 0 && y - s < H ? dist[(y - s) * W + ((x - s + W) % W)] : 1e9) + Math.SQRT2);
    }
  }
  for (let k = 0; k < W * H; k++) if (need[k] === 255 && dist[k] < 30) need[k] = Math.min(254, ICE_SLIDER + ICE_RIM * dist[k]);
  const soft = blur3(need, W, H, 1);
  const today = await mask(0);
  const out = Buffer.alloc(W * H, 255);
  for (let k = 0; k < W * H; k++) if (today[k] < 128) out[k] = Math.max(1, Math.min(255, Math.round(soft[k])));
  const file = path.join(OUT, 'icesheets-2k.webp');
  await sharp(out, { raw: { width: W, height: H, channels: 1 } }).webp({ lossless: true, effort: 6 }).toFile(file);
  console.log(`  icesheets-2k.webp ${await kb(file)}`);
}

// Plants through the year (js/layers.js plants): MODIS Terra's monthly NDVI for TEMP_YEAR from GIBS,
// its colours read back to NDVI through the GIBS colour map, then
//   plants-01…12.webp:        2048×1024 pictures on --c-plant-scale, for when there is no base renderer;
//   plants-months-1…3.webp:   the months as numbers (PLANT_MIN to PLANT_MAX), one to a channel, four to a
//                             file at MONTH_W × MONTH_H, as Temperature's are, so the shader can mix them.
// A month's small holes (clouds) take their neighbours' average. Land with no reading at all (snow,
// the polar night) counts as bare: no green plants to see. The sea is filled from the coast, so the
// coast doesn't darken where the shader mixes texels; the shader draws plants on the land only.
async function plants() {
  const stops = (await token('--c-plant-scale')).split(',').map(s => { const [v, c] = s.trim().split(/\s+/); return { v: Number(v), rgb: hex(c) }; });
  const paint = v => {
    if (v <= stops[0].v) return stops[0].rgb;
    for (let i = 1; i < stops.length; i++) {
      const a = stops[i - 1], b = stops[i];
      if (v <= b.v) { const t = (v - a.v) / (b.v - a.v); return a.rgb.map((x, k) => Math.round(x + (b.rgb[k] - x) * t)); }
    }
    return stops.at(-1).rgb;
  };
  const valueOf = await colormap(PLANTS.colormap, false);
  const W = 2048, H = 1024, N = MONTH_W * MONTH_H, packed = [0, 1, 2].map(() => Buffer.alloc(N * 4));
  const land = await landMask(MONTH_W, MONTH_H), landPic = await landMask(W, H);
  for (let month = 1; month <= 12; month++) {
    const mm = String(month).padStart(2, '0');
    const q = new URLSearchParams({
      SERVICE: 'WMS', REQUEST: 'GetMap', VERSION: '1.3.0', LAYERS: PLANTS.layer, STYLES: '', CRS: 'EPSG:4326',
      BBOX: '-90,-180,90,180', WIDTH: W, HEIGHT: H, FORMAT: 'image/png', TRANSPARENT: 'TRUE', TIME: `${TEMP_YEAR}-${mm}-01`,
    });
    const png = await download(`${GIBS}?${q}`, path.join(RAW, `${PLANTS.layer}_${TEMP_YEAR}-${mm}.png`));
    const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const pic = Buffer.alloc(W * H * 4), sum = new Float32Array(N), n = new Uint16Array(N);
    for (let y = 0; y < H; y++) {
      const cy = Math.min(MONTH_H - 1, Math.floor((y * MONTH_H) / H));
      for (let x = 0; x < W; x++) {
        const p = (y * W + x) * info.channels, o = (y * W + x) * 4;
        if (data[p + 3] < 128) continue;
        const v = valueOf(data[p], data[p + 1], data[p + 2]);
        if (v == null || v < PLANT_MIN) continue;
        const [r, g, b] = paint(v);
        pic[o] = r; pic[o + 1] = g; pic[o + 2] = b; pic[o + 3] = 255;
        const c = cy * MONTH_W + Math.min(MONTH_W - 1, Math.floor((x * MONTH_W) / W));
        sum[c] += v; n[c]++;
      }
    }
    fillGaps(pic, W, H, 4);
    // Land still with no reading is bare, as the shader has it (not the plain map's green showing through).
    const bareRgb = paint(PLANT_MIN);
    for (let k = 0; k < W * H; k++) if (!pic[k * 4 + 3] && landPic[k] >= 128) { pic.set(bareRgb, k * 4); pic[k * 4 + 3] = 255; }
    const file = path.join(OUT, `plants-${mm}.webp`);
    await sharp(pic, { raw: { width: W, height: H, channels: 4 } }).webp({ quality: 78, alphaQuality: 60, effort: 6 }).toFile(file);
    const v = Float32Array.from(sum, (t, i) => (n[i] ? t / n[i] : NaN));
    // Small holes: the neighbours' average, three cells in at most.
    for (let pass = 0; pass < 3; pass++) {
      const next = v.slice();
      for (let i = 0; i < N; i++) {
        if (!Number.isNaN(v[i])) continue;
        const x = i % MONTH_W, y = (i - x) / MONTH_W;
        let t = 0, k = 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const yy = y + dy;
          if (yy < 0 || yy >= MONTH_H) continue;
          const u = v[yy * MONTH_W + ((x + dx + MONTH_W) % MONTH_W)];
          if (!Number.isNaN(u)) { t += u; k++; }
        }
        if (k >= 2) next[i] = t / k;
      }
      v.set(next);
    }
    let bare = 0;
    for (let i = 0; i < N; i++) if (Number.isNaN(v[i]) && land[i] >= 128) { v[i] = PLANT_MIN; bare++; }
    // The sea, from the coast inwards (the map wrapping round at 180°).
    for (let gaps = true; gaps;) {
      gaps = false;
      const next = v.slice();
      for (let i = 0; i < N; i++) {
        if (!Number.isNaN(v[i])) continue;
        const x = i % MONTH_W, y = (i - x) / MONTH_W;
        let t = 0, k = 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const yy = y + dy;
          if (yy < 0 || yy >= MONTH_H) continue;
          const u = v[yy * MONTH_W + ((x + dx + MONTH_W) % MONTH_W)];
          if (!Number.isNaN(u)) { t += u; k++; }
        }
        if (k) next[i] = t / k; else gaps = true;
      }
      v.set(next);
    }
    const into = packed[Math.floor((month - 1) / 4)], ch = (month - 1) % 4;
    for (let i = 0; i < N; i++) into[i * 4 + ch] = toByte(v[i], PLANT_MIN, PLANT_MAX);
    console.log(`  plants-${mm}.webp ${await kb(file)} (land with no reading, counted bare: ${((bare / N) * 100).toFixed(1)}% of the map)`);
  }
  for (const [i, d] of packed.entries()) {
    const file = path.join(OUT, `plants-months-${i + 1}.webp`);
    await sharp(d, { raw: { width: MONTH_W, height: MONTH_H, channels: 4 } }).webp({ lossless: true, effort: 6 }).toFile(file);
    console.log(`  plants-months-${i + 1}.webp ${await kb(file)}`);
  }
}

// Coral reefs' warm water (js/layers.js reefs): NOAA OISST v2.1's 1991–2020 monthly climatology (the
// sea's surface temperature, °C, a long-term mean for each month), read through NOAA PSL's OPeNDAP
// server every other point (0.5°, about 1 MB a month, kept in data-raw/oisst/), then, as
// Temperature's months are:
//   warm-months-1…3.webp: the months as numbers (WARM_MIN to WARM_MAX °C), one to a channel, four to a
//                         file at MONTH_W × MONTH_H, for the shader to mix and colour on --c-warm-scale;
//   warm-01…12.webp:      2048×1024 pictures for when there is no base renderer: the warm water only
//                         (--c-warm-scale's colours from 20 °C), clear elsewhere, so the plain map shows.
// The sea only: land and sea ice have no reading, and are filled from the sea nearby so the coast
// doesn't change colour where the shader mixes texels; the shader draws it on the sea only.
const OISST = 'https://psl.noaa.gov/thredds/dodsC/Datasets/noaa.oisst.v2.highres/sst.mon.ltm.1991-2020.nc';
async function warmwater() {
  const dir = path.join(RAW, 'oisst');
  await mkdir(dir, { recursive: true });
  const stops = (await token('--c-warm-scale')).split(',').map(s => { const [v, c] = s.trim().split(/\s+/); return { v: Number(v), rgb: hex(c) }; });
  const warmFrom = stops.find((s, i) => i && s.rgb.join() !== stops[0].rgb.join()).v; // the first shaded value (20 °C)
  const paint = v => { let c = stops[0].rgb; for (const s of stops) if (v >= s.v) c = s.rgb; return c; };
  const N = MONTH_W * MONTH_H, packed = [0, 1, 2].map(() => Buffer.alloc(N * 4));
  const W = 2048, H = 1024, sea = await landMask(W, H);
  for (let month = 1; month <= 12; month++) {
    const file = await download(`${OISST}.dods?sst.sst[${month - 1}:1:${month - 1}][0:2:719][0:2:1439]`, path.join(dir, `sst-ltm-${month}.dods`));
    const z = dodsFloats(await readFile(file), N);
    // Rows south to north from 89.875° S, columns east from 0.125° E: to north first, from 180° W.
    const v = new Float32Array(N);
    for (let r = 0; r < MONTH_H; r++) for (let c = 0; c < MONTH_W; c++) {
      const t = z[r * MONTH_W + c];
      v[(MONTH_H - 1 - r) * MONTH_W + ((c + MONTH_W / 2) % MONTH_W)] = t > WARM_MIN - 5 && t < WARM_MAX + 10 ? t : NaN;
    }
    // Where there is no reading: from the sea nearby, inwards (the map wrapping round at 180°).
    for (let gaps = true; gaps;) {
      gaps = false;
      const next = v.slice();
      for (let i = 0; i < N; i++) {
        if (!Number.isNaN(v[i])) continue;
        const x = i % MONTH_W, y = (i - x) / MONTH_W;
        let t = 0, k = 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const yy = y + dy;
          if (yy < 0 || yy >= MONTH_H) continue;
          const u = v[yy * MONTH_W + ((x + dx + MONTH_W) % MONTH_W)];
          if (!Number.isNaN(u)) { t += u; k++; }
        }
        if (k) next[i] = t / k; else gaps = true;
      }
      v.set(next);
    }
    const into = packed[Math.floor((month - 1) / 4)], ch = (month - 1) % 4;
    for (let i = 0; i < N; i++) into[i * 4 + ch] = toByte(v[i], WARM_MIN, WARM_MAX);
    // The picture: the values at 2048 × 1024 (bilinear, cell centres), the warm water only, on the sea.
    const pic = Buffer.alloc(W * H * 4);
    for (let y = 0; y < H; y++) {
      const fy = Math.min(MONTH_H - 1.001, Math.max(0, ((y + 0.5) * MONTH_H) / H - 0.5)), y0 = Math.floor(fy), ty = fy - y0;
      for (let x = 0; x < W; x++) {
        const k = y * W + x;
        if (sea[k] >= 128) continue;
        const fx = ((x + 0.5) * MONTH_W) / W - 0.5, x0 = Math.floor(fx), tx = fx - x0;
        const at = (xx, yy) => v[yy * MONTH_W + ((xx + MONTH_W) % MONTH_W)];
        const t = (at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx) * (1 - ty) + (at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx) * ty;
        if (!(t >= warmFrom)) continue;
        pic.set(paint(t), k * 4);
        pic[k * 4 + 3] = 255;
      }
    }
    const out = path.join(OUT, `warm-${String(month).padStart(2, '0')}.webp`);
    await sharp(pic, { raw: { width: W, height: H, channels: 4 } }).webp({ quality: 80, alphaQuality: 80, effort: 6 }).toFile(out);
    console.log(`  ${path.basename(out)} ${await kb(out)}`);
  }
  for (const [i, d] of packed.entries()) {
    const out = path.join(OUT, `warm-months-${i + 1}.webp`);
    await sharp(d, { raw: { width: MONTH_W, height: MONTH_H, channels: 4 } }).webp({ lossless: true, effort: 6 }).toFile(out);
    console.log(`  warm-months-${i + 1}.webp ${await kb(out)}`);
  }
}

// Rain (js/layers.js rain): NASA MERRA-2's bias-corrected monthly precipitation (GMAO, M2TMNXFLX,
// CC0) from GIBS's ready-made tiles (WMTS level 0: the world in two 512 px tiles at 0.5625° a pixel,
// about MERRA-2's own grid; far quicker than asking WMS to draw each month), each month the mean of
// RAIN_YEARS (a 1991–2020 climatology: 30 years, 720 tiles in all, kept in data-raw/merra2/), its
// colours read back to kg/m²/s through the GIBS colour map and turned into mm a day, then sampled at
// MONTH_W × MONTH_H. Then, as Temperature's months are:
//   rain-months-1…3.webp: the months as numbers (RAIN_MIN to RAIN_MAX mm a day), one to a channel,
//                         four to a file, for the shader to mix and colour on --c-rain-scale;
//   rain-01…12.webp:      2048×1024 pictures on --c-rain-scale, for when there is no base renderer;
//                         see-through where it is dry, so the plain map shows there, on land and sea.
const RAIN = { layer: 'MERRA2_Precipitation_Bias_Corrected_Monthly', colormap: 'MERRA2_Precipitation_Bias_Corrected_Monthly' };
const RAIN_TILES = 'https://gibs.earthdata.nasa.gov/wmts/epsg4326/best';
const RAIN_DEG = 0.5625, RAIN_W = 360 / RAIN_DEG, RAIN_H = 180 / RAIN_DEG; // level 0's pixels, and the world in them (640 × 320)
const RAIN_YEARS = [1991, 2020];
async function rain() {
  const dir = path.join(RAW, 'merra2');
  await mkdir(dir, { recursive: true });
  // "0 #9ecae100, …": mm a day and colour, with its alpha (#rrggbbaa; plain #rrggbb is opaque).
  const stops = (await token('--c-rain-scale')).split(',').map(s => {
    const [v, c] = s.trim().split(/\s+/);
    return { v: Number(v), rgba: [1, 3, 5, 7].map(i => (i < c.length ? parseInt(c.slice(i, i + 2), 16) : 255)) };
  });
  const paint = v => {
    if (v <= stops[0].v) return stops[0].rgba;
    for (let i = 1; i < stops.length; i++) {
      const a = stops[i - 1], b = stops[i];
      if (v <= b.v) { const t = (v - a.v) / (b.v - a.v); return a.rgba.map((x, k) => Math.round(x + (b.rgba[k] - x) * t)); }
    }
    return stops.at(-1).rgba;
  };
  const valueOf = await colormap(RAIN.colormap, false, { scientific: true });
  const N = MONTH_W * MONTH_H, packed = [0, 1, 2].map(() => Buffer.alloc(N * 4));
  const W = 2048, H = 1024;
  for (let month = 1; month <= 12; month++) {
    const mm = String(month).padStart(2, '0'), sum = new Float64Array(N), n = new Uint16Array(N);
    for (let year = RAIN_YEARS[0]; year <= RAIN_YEARS[1]; year++) {
      // The two tiles: column 0 from 180° W, column 1 from 108° E (only its first 128 px are the map).
      const tiles = [];
      for (const c of [0, 1]) {
        const png = await download(`${RAIN_TILES}/${RAIN.layer}/default/${year}-${mm}-01/2km/0/0/${c}.png`, path.join(dir, `${year}-${mm}-${c}.png`));
        tiles.push(await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true }));
      }
      for (let y = 0; y < MONTH_H; y++) {
        const ty = Math.min(RAIN_H - 1, Math.floor(((y + 0.5) / MONTH_H) * RAIN_H));
        for (let x = 0; x < MONTH_W; x++) {
          const tx = Math.min(RAIN_W - 1, Math.floor(((x + 0.5) / MONTH_W) * RAIN_W)), c = tx < 512 ? 0 : 1;
          const { data, info } = tiles[c], p = (ty * info.width + (tx - c * 512)) * info.channels;
          if (data[p + 3] < 128) continue;
          const v = valueOf(data[p], data[p + 1], data[p + 2]);
          if (v == null) continue;
          sum[y * MONTH_W + x] += Math.max(0, v) * 86400; // kg/m²/s of water is mm a second
          n[y * MONTH_W + x]++;
        }
      }
    }
    const v = Float32Array.from(sum, (t, i) => (n[i] ? t / n[i] : NaN));
    let missing = 0;
    for (let i = 0; i < N; i++) if (Number.isNaN(v[i])) { missing++; v[i] = 0; }
    const into = packed[Math.floor((month - 1) / 4)], ch = (month - 1) % 4;
    for (let i = 0; i < N; i++) into[i * 4 + ch] = toByte(v[i], RAIN_MIN, RAIN_MAX);
    // The picture: the values at 2048 × 1024 (bilinear, cell centres), on the scale, land and sea.
    const pic = Buffer.alloc(W * H * 4);
    for (let y = 0; y < H; y++) {
      const fy = Math.min(MONTH_H - 1.001, Math.max(0, ((y + 0.5) * MONTH_H) / H - 0.5)), y0 = Math.floor(fy), ty = fy - y0;
      for (let x = 0; x < W; x++) {
        const fx = ((x + 0.5) * MONTH_W) / W - 0.5, x0 = Math.floor(fx), tx = fx - x0;
        const at = (xx, yy) => v[yy * MONTH_W + ((xx + MONTH_W) % MONTH_W)];
        const t = (at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx) * (1 - ty) + (at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx) * ty;
        pic.set(paint(t), (y * W + x) * 4);
      }
    }
    const out = path.join(OUT, `rain-${mm}.webp`);
    await sharp(pic, { raw: { width: W, height: H, channels: 4 } }).webp({ quality: 80, alphaQuality: 80, effort: 6 }).toFile(out);
    console.log(`  ${path.basename(out)} ${await kb(out)}${missing ? ` (${missing} cells with no reading, counted dry)` : ''}`);
  }
  for (const [i, d] of packed.entries()) {
    const out = path.join(OUT, `rain-months-${i + 1}.webp`);
    await sharp(d, { raw: { width: MONTH_W, height: MONTH_H, channels: 4 } }).webp({ lossless: true, effort: 6 }).toFile(out);
    console.log(`  rain-months-${i + 1}.webp ${await kb(out)}`);
  }
}

async function base() {
  await shade(2048, 1024);
  await forestMask(2048, 1024);
  await depthMap(2048, 1024);
  await tempMonths();
}

// ---------- shapes (mapshaper) ----------

async function ms(commands) {
  await mapshaper.runCommands(commands);
}

async function depth() {
  const dir = await unpacked('depth');
  // Natural Earth has a polygon layer per depth (0, 200, 1000 … 10000 m), each covering
  // everything at least that deep. These four are where the ocean's zones meet (NOAA /
  // National Weather Service JetStream, Layers of the Ocean): sunlight 0–200 m, twilight
  // 200–1,000 m, midnight 1,000–4,000 m, the abyss 4,000–6,000 m, trenches below 6,000 m.
  const keep = [200, 1000, 4000, 6000];
  const files = [];
  for (const d of keep) files.push(await find(dir, new RegExp(`_${d}\\.shp$`)));
  // Two levels of detail, like assets/globe.json: "far" while the whole globe shows. The
  // source has no stair-steps (it is drawn from contours, every segment under 0.5°), so it goes
  // straight to mapshaper's weighted simplification, kept at the forests' density: near about
  // 0.23° between points (99% of segments under 1°, none over 2°), far about 0.7° (none over
  // 4°). Keeping fewer points left long straight edges across the oceans; tests/layers.test.mjs
  // holds the files to these numbers.
  const out = path.join(OUT, 'depth.topo.json'), far = path.join(OUT, 'depth-far.topo.json');
  await ms(`-i combine-files ${files.map(f => `"${f}"`).join(' ')} -merge-layers force name=depth ` +
    `-filter-fields depth -simplify 12% keep-shapes -filter-islands min-area=8000km2 -filter-slivers min-area=8000km2 ` +
    `-filter remove-empty -o "${out}" format=topojson quantization=8000 ` +
    `-simplify 2% keep-shapes -filter-islands min-area=60000km2 -filter-slivers min-area=60000km2 -filter remove-empty -o "${far}" format=topojson quantization=4000`);
  console.log(`  depth.topo.json ${await kb(out)}, depth-far.topo.json ${await kb(far)}`);
}

async function forests() {
  const shp = await find(await unpacked('forests'), /Ecoregions2017\.shp$/);
  // RESOLVE biomes: 1–3 tropical & subtropical forests, 14 mangroves, 4–5 temperate
  // forests, 6 boreal forest (taiga). These are where forests grow naturally.
  const out = path.join(OUT, 'forests.topo.json'), far = path.join(OUT, 'forests-far.topo.json');
  await ms(`-i "${shp}" -filter "[1,2,3,4,5,6,14].includes(BIOME_NUM)" ` +
    `-each "kind = BIOME_NUM <= 3 || BIOME_NUM == 14 ? 'tropical' : BIOME_NUM <= 5 ? 'temperate' : 'boreal'" ` +
    `-dissolve2 kind -simplify 1.2% keep-shapes -filter-islands min-area=3000km2 -filter-slivers min-area=3000km2 ` +
    `-filter remove-empty -o "${out}" format=topojson quantization=8000 ` +
    `-simplify 0.1% keep-shapes -filter-islands min-area=30000km2 -filter-slivers min-area=30000km2 -filter remove-empty -o "${far}" format=topojson quantization=4000`);
  console.log(`  forests.topo.json ${await kb(out)}, forests-far.topo.json ${await kb(far)}`);
}

// Natural Earth's reefs are lines along each reef. As areas: everything within REEF_NEAR of a
// line, joined where they touch (so the Great Barrier Reef reads as one long chain of reefs),
// then simplified. The far file (the whole globe) uses REEF_FAR, so reefs still show as a band
// at that size.
const REEF_NEAR = 8000, REEF_FAR = 25000; // m
async function reefs() {
  const shp = await find(await unpacked('reefs'), /ne_10m_reefs.shp$/);
  const out = path.join(OUT, 'reefs.topo.json'), far = path.join(OUT, 'reefs-far.topo.json');
  for (const [radius, file, keep, q] of [[REEF_NEAR, out, '10%', 8000], [REEF_FAR, far, '4%', 4000]]) {
    await ms(`-i "${shp}" -buffer radius=${radius} -dissolve2 -each "kind = 'reef'" -filter-fields kind ` +
      `-simplify ${keep} keep-shapes -o "${file}" format=topojson quantization=${q}`);
  }
  console.log(`  reefs.topo.json ${await kb(out)}, reefs-far.topo.json ${await kb(far)}`);
}

// ---------- plates (PB2002) ----------

// Peter Bird's PB2002 (GIS version by Hugo Ahlenius, Nordpil; ODC-By 1.0) and Bird's plate
// motion poles. Steps (about 45 km each) are joined into runs of one boundary and one kind:
//   apart: spreading ridges and rifts (OSR, CRB); crash: subduction and collision (SUB, OCB,
//   CCB); slide: transforms (OTF, CTF).
// side (crash only): which side of the run, walking along it, the plate that stays on top is
// on: 1 left, -1 right, 0 both (a collision with no plate diving). In PB2002's names "A/B" means
// B dives under A, "A\B" that A dives under B.
const PB = 'https://raw.githubusercontent.com/fraxen/tectonicplates/master/GeoJSON/';
const POLES = 'http://peterbird.name/oldFTP/PB2002/PB2002_poles.dat.txt';
const KIND = { OSR: 'apart', CRB: 'apart', SUB: 'crash', OCB: 'crash', CCB: 'crash', OTF: 'slide', CTF: 'slide' };
// The major plates that get a name and an arrow. Eurasia's pieces next to Taiwan (Yangtze,
// Sunda) are named as the Eurasian Plate too (Bird splits them off; school maps don't).
const MAJOR = ['PA', 'NA', 'EU', 'AF', 'AN', 'IN', 'AU', 'SA', 'NZ', 'PS', 'AR', 'CA', 'CO', 'SC', 'JF', 'SO'];
const LABEL_AS = { YA: 'EU', SU: 'EU' };
const PLATES_FAR_TOL = 0.6; // degrees: the far file, for the whole globe

// Point in polygon (rings of [lon, lat]), even-odd.
function inRings(rings, lon, lat) {
  let inside = false;
  for (const r of rings) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i], [xj, yj] = r[j];
      if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}
const ringsOf = g => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).flat();

// Douglas-Peucker on [lon, lat] points (degrees), keeping both ends.
function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = pts[a], [bx, by] = pts[b], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1e-9;
    let worst = -1, at = -1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / L; if (d > worst) { worst = d; at = i; } }
    if (worst > tol) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  // No segment longer than LONGEST: on the globe a straight segment between two far points
  // would cut the corner.
  const LONGEST = 3;
  // Walking along, keep a point whenever skipping it would make the segment from the last
  // kept point to the next one too long.
  const far = (a, b) => Math.hypot(pts[b][0] - pts[a][0], pts[b][1] - pts[a][1]) > LONGEST;
  let last = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    if (!keep[i] && far(last, i + 1)) keep[i] = 1;
    if (keep[i]) last = i;
  }
  return pts.filter((_, i) => keep[i]);
}

async function plates() {
  const get = async name => JSON.parse(await readFile(await download(`${PB}${name}.json`, path.join(RAW, `${name}.json`)), 'utf8'));
  const steps = await get('PB2002_steps'), platesGeo = await get('PB2002_plates');
  const shapes = new Map();
  for (const f of platesGeo.features) shapes.set(f.properties.Code, [...(shapes.get(f.properties.Code) ?? []), ...ringsOf(f.geometry)]);
  const inPlate = (code, lon, lat) => inRings(shapes.get(code) ?? [], lon, lat);

  // Runs: consecutive steps of one boundary and kind that join up.
  const runs = [];
  let run = null;
  for (const { properties: p } of steps.features) {
    const kind = KIND[p.STEPCLASS];
    if (!kind) throw new Error(`unknown step class ${p.STEPCLASS}`);
    const a = [p.STARTLONG, p.STARTLAT], b = [p.FINALLONG, p.FINALLAT];
    const joins = run && run.name === p.PLATEBOUND && run.kind === kind
      && Math.abs(run.pts.at(-1)[0] - a[0]) < 1e-3 && Math.abs(run.pts.at(-1)[1] - a[1]) < 1e-3;
    if (!joins) { run = { name: p.PLATEBOUND, kind, pts: [a] }; runs.push(run); }
    if (Math.abs(a[0] - b[0]) > 180) {
      // Across 180°: end the run on the line and go on from the other side.
      const e = a[0] > 0 ? 180 : -180, bx = b[0] + (a[0] > 0 ? 360 : -360);
      const lat = a[1] + ((b[1] - a[1]) * (e - a[0])) / (bx - a[0]);
      run.pts.push([e, lat]);
      run = { name: p.PLATEBOUND, kind, pts: [[-e, lat]] }; runs.push(run);
    }
    run.pts.push(b);
  }
  // Which side the plate on top is on, from the plate shapes a little off the run's middle.
  for (const r of runs) {
    r.side = 0;
    if (r.kind !== 'crash' || r.name[2] === '-') continue;
    const top = r.name[2] === '/' ? r.name.slice(0, 2) : r.name.slice(3, 5);
    // The plate on top, or else the one diving under it on the other side; tried at the
    // middle segment first, then others (the plate shapes are cut at 180°).
    const under = r.name[2] === '/' ? r.name.slice(3, 5) : r.name.slice(0, 2);
    const n = r.pts.length - 1, tries = [...new Set([n >> 1, n >> 2, (3 * n) >> 2, 0, n - 1])];
    for (const m of tries) {
      const [x0, y0] = r.pts[m], [x1, y1] = r.pts[m + 1];
      const L = Math.hypot(x1 - x0, y1 - y0) || 1e-9, nx = -(y1 - y0) / L, ny = (x1 - x0) / L; // to the left
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      for (const d of [0.25, 0.5, 1, 2]) {
        if (inPlate(top, cx + nx * d, cy + ny * d) || inPlate(under, cx - nx * d, cy - ny * d)) { r.side = 1; break; }
        if (inPlate(top, cx - nx * d, cy - ny * d) || inPlate(under, cx + nx * d, cy + ny * d)) { r.side = -1; break; }
      }
      if (r.side) break;
    }
    if (!r.side) console.warn(`  plates: no side found for ${r.name}`);
  }
  // Points in 0.01°, each after the first as the step from the one before (smaller numbers).
  const flat = pts => {
    const q = pts.map(([x, y]) => [Math.round(x * 100), Math.round(y * 100)]);
    return q.flatMap(([x, y], i) => (i ? [x - q[i - 1][0], y - q[i - 1][1]] : [x, y]));
  };
  const K = { apart: 'a', crash: 'c', slide: 's' };
  const write = async (name, list) => {
    const file = path.join(OUT, name);
    await writeFile(file, JSON.stringify({ source: 'PB2002, Bird (2003), GIS by Ahlenius / Nordpil (ODC-By 1.0)', unit: 0.01, delta: true, kinds: { a: 'apart', c: 'crash', s: 'slide' }, lines: list }) + '\n');
    return kb(file);
  };
  const near = await write('plates.json', runs.map(r => [K[r.kind], r.side, ...flat(r.pts)]));
  const far = await write('plates-far.json', runs.map(r => [K[r.kind], r.side, ...flat(simplify(r.pts, PLATES_FAR_TOL))]));

  // Plate motion with no net rotation: Bird's poles are relative to the Pacific; the net
  // rotation of the whole shell, (3 / 8 pi) sum of the integral of (w - r (r.w)) dA over every
  // plate, is taken off.
  const DEG = Math.PI / 180;
  const poleText = await readFile(await download(POLES, path.join(RAW, 'PB2002_poles.dat.txt')), 'latin1');
  const omega = new Map();
  for (const line of poleText.split(/\r?\n/)) {
    const m = line.match(/^([A-Z]{2})\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)/);
    if (!m) continue;
    const [lat, lon, rate] = [Number(m[2]), Number(m[3]), (Number(m[4]) * DEG) / 1e6]; // rad/yr
    omega.set(m[1], [rate * Math.cos(lat * DEG) * Math.cos(lon * DEG), rate * Math.cos(lat * DEG) * Math.sin(lon * DEG), rate * Math.sin(lat * DEG)]);
  }
  const G = 0.5, cellOf = new Map(); // the plate of each 0.5° cell
  const net = [0, 0, 0];
  let area = 0;
  for (let lat = -90 + G / 2; lat < 90; lat += G) {
    const dA = Math.cos(lat * DEG) * (G * DEG) ** 2;
    for (let lon = -180 + G / 2; lon < 180; lon += G) {
      let code = null;
      for (const [c] of shapes) if (inPlate(c, lon, lat)) { code = c; break; }
      if (!code || !omega.has(code)) continue;
      cellOf.set(`${lon},${lat}`, code);
      const r = [Math.cos(lat * DEG) * Math.cos(lon * DEG), Math.cos(lat * DEG) * Math.sin(lon * DEG), Math.sin(lat * DEG)];
      const w = omega.get(code), d = w[0] * r[0] + w[1] * r[1] + w[2] * r[2];
      for (let k = 0; k < 3; k++) net[k] += (w[k] - r[k] * d) * dA;
      area += dA;
    }
  }
  console.log(`  plates: cells cover ${((area / (4 * Math.PI)) * 100).toFixed(1)} % of the sphere`);
  for (let k = 0; k < 3; k++) net[k] *= 3 / (8 * Math.PI);
  const nnr = code => omega.get(code).map((w, k) => w - net[k]);
  // Each major plate's label: the cell deepest inside it (farthest from its edge).
  const R = 6371e6; // mm
  const motion = [];
  for (const code of [...MAJOR, ...Object.keys(LABEL_AS)]) {
    const cells = [...cellOf].filter(([, c]) => c === code).map(([k]) => k.split(',').map(Number));
    const edge = cells.filter(([lon, lat]) => [[G, 0], [-G, 0], [0, G], [0, -G]].some(([dx, dy]) => cellOf.get(`${lon + dx},${lat + dy}`) !== code));
    let best = null;
    for (const [lon, lat] of cells) {
      if (Math.abs(lat) > 75) continue;
      let d = Infinity;
      for (const [ex, ey] of edge) {
        const c = Math.sin(lat * DEG) * Math.sin(ey * DEG) + Math.cos(lat * DEG) * Math.cos(ey * DEG) * Math.cos((lon - ex) * DEG);
        d = Math.min(d, Math.acos(Math.min(1, c)));
        if (best && d < best.d) break;
      }
      if (!best || d > best.d) best = { lon, lat, d };
    }
    const w = nnr(code), { lon, lat } = best;
    const r = [Math.cos(lat * DEG) * Math.cos(lon * DEG), Math.cos(lat * DEG) * Math.sin(lon * DEG), Math.sin(lat * DEG)];
    const v = [w[1] * r[2] - w[2] * r[1], w[2] * r[0] - w[0] * r[2], w[0] * r[1] - w[1] * r[0]].map(x => x * R);
    const east = [-Math.sin(lon * DEG), Math.cos(lon * DEG), 0];
    const north = [-Math.sin(lat * DEG) * Math.cos(lon * DEG), -Math.sin(lat * DEG) * Math.sin(lon * DEG), Math.cos(lat * DEG)];
    const ve = v[0] * east[0] + v[1] * east[1], vn = v[0] * north[0] + v[1] * north[1] + v[2] * north[2];
    motion.push({ code, name: LABEL_AS[code] ?? code, lon, lat, reach: Math.round((best.d / DEG) * 10) / 10, east: Math.round(ve * 10) / 10, north: Math.round(vn * 10) / 10 });
  }
  const mfile = path.join(OUT, 'plates-motion.json');
  await writeFile(mfile, JSON.stringify({ source: 'PB2002 poles (Bird 2003), turned into a no-net-rotation frame here; label points deepest inside each plate', unit: 'mm/yr', plates: motion }) + '\n');
  for (const m of motion) console.log(`  ${m.code} ${m.lon},${m.lat} reach ${m.reach}° ${Math.hypot(m.east, m.north).toFixed(0)} mm/yr toward ${((Math.atan2(m.east, m.north) / DEG + 360) % 360).toFixed(0)}°`);
  console.log(`  plates.json ${await near}, plates-far.json ${await far}, plates-motion.json ${await kb(mfile)}, ${runs.length} runs`);
}

// ---------- drift (Merdith et al. 2021) ----------
//
// The continents from 250 million years ago to today, for the Plates & volcanoes clock: Merdith
// et al.'s plate model v1.2.4 (CC BY 4.0). Its coastlines are today's land cut into some 2,000 pieces
// of old rock, each on a plate and from an age; its rotation file says how every plate has turned
// (scripts/lib/rotations.mjs). Here plates that always move as one (within DRIFT_SAME) become one,
// their pieces are joined and simplified, and tiny islands are dropped. One frame throughout: the
// model's own (palaeomagnetic, root 000), the one the GPlates Web Service answers in.
// drift.json: { unit, step, q, plates, turns: [per plate: x, y, z of its quaternion × q at 0, step,
// 2 × step …, with w ≥ 0 worked out from them], shapes: [plate, from age, ring, ring…] }, a ring as
// [lon, lat, then steps from the point before] in unit°. A plate's turns may stop early: its land is
// no older than that.
const DRIFT_ZIP = 'https://zenodo.org/api/records/13635864/files/Merdith_etal_2021_ESR_v1.2.4.zip/content';
const DRIFT_STEP = 5, DRIFT_Q = 10000, DRIFT_UNIT = 0.02;
const DRIFT_SAME = 0.6;     // degrees: plates never further apart than this are one
const DRIFT_KEEP = '9%';    // of the points
const DRIFT_MIN = 9000;     // km²: smaller pieces are left out
async function drift() {
  const dir = path.join(RAW, 'merdith2021');
  if (!existsSync(dir)) {
    const zip = await download(DRIFT_ZIP, path.join(RAW, 'Merdith_etal_2021_ESR_v1.2.4.zip'));
    await mkdir(dir, { recursive: true });
    execFileSync('tar', ['-xf', zip, '-C', dir]);
  }
  const rot = parseRot(await readFile(await find(dir, /^1000_0_rotfile.*\.rot$/), 'latin1'));
  const xml = gunzipSync(await readFile(await find(dir, /^shapes_coastlines.*\.gpmlz$/))).toString('utf8');
  const ages = Array.from({ length: DRIFT_MAX / DRIFT_STEP + 1 }, (_, i) => i * DRIFT_STEP);

  // The pieces there are today, each ring kept whole (longitudes run on past 180°).
  const pieces = [];
  for (const f of xml.split('<gml:featureMember>').slice(1)) {
    const [from, to] = [...f.matchAll(/<gml:timePosition[^>]*>([^<]*)</g)].map(m => (/Past/.test(m[1]) ? Infinity : /Future/.test(m[1]) ? 0 : Number(m[1])));
    if (to > 0 || from < DRIFT_STEP) continue;
    const plate = Number(f.match(/reconstructionPlateId>[\s\S]*?<gpml:value>(\d+)/)[1]);
    // A feature may have several polygons, each its own outline and holes.
    for (const poly of f.split('<gml:Polygon>').slice(1)) {
      const rings = [...poly.matchAll(/<gml:posList[^>]*>([^<]*)</g)].map(m => {
        const n = m[1].trim().split(/\s+/).map(Number), out = [];
        for (let i = 0; i < n.length; i += 2) {
          const lon = i ? n[i + 1] - 360 * Math.round((n[i + 1] - out.at(-1)[0]) / 360) : n[i + 1];
          out.push([lon, n[i]]);
        }
        return out;
      }).filter(r => r.length > 3);
      if (rings.length) pieces.push({ plate, from, rings, area: ringKm2(rings[0]) });
    }
  }

  // Each plate's turns, as far back as the file goes; then the plates that move as one.
  const size = new Map();
  for (const p of pieces) size.set(p.plate, (size.get(p.plate) ?? 0) + p.area);
  const apart = (a, b) => (2 * Math.acos(Math.min(1, Math.abs(a.reduce((s, x, i) => s + x * b[i], 0)))) * 180) / Math.PI;
  const groups = [], groupOf = new Map();
  for (const [plate] of [...size].sort((a, b) => b[1] - a[1])) {
    const turns = [];
    for (const age of ages) { const q = absolute(rot, plate, age); if (!q) break; turns.push(q); }
    if (!turns.length) throw new Error(`drift: no rotations for plate ${plate}`);
    let g = groups.find(x => x.turns.length >= turns.length && turns.every((q, i) => apart(q, x.turns[i]) <= DRIFT_SAME));
    if (!g) { g = { id: plate, turns }; groups.push(g); }
    groupOf.set(plate, { i: groups.indexOf(g), oldest: (turns.length - 1) * DRIFT_STEP });
  }

  // Joined by plate and age, then simplified. Antarctica is joined on a map seen from the South
  // Pole, where longitudes meet; the rest on longitude and latitude, cut at no piece.
  const features = { north: [], south: [] };
  const polar = ([lon, lat]) => { const r = 90 + lat, a = (lon * Math.PI) / 180; return [r * Math.sin(a), r * Math.cos(a)]; };
  const unpolar = ([x, y]) => [(Math.atan2(x, y) * 180) / Math.PI, Math.hypot(x, y) - 90];
  const mean = (r, i) => r.reduce((s, q) => s + q[i], 0) / r.length;
  for (const p of pieces) {
    const { i, oldest } = groupOf.get(p.plate);
    const south = mean(p.rings[0], 1) < -60, mid = mean(p.rings[0], 0), shift = mid < -169 ? 360 : mid > 191 ? -360 : 0;
    features[south ? 'south' : 'north'].push({
      type: 'Feature', properties: { key: `${i}|${Math.min(DRIFT_MAX, oldest, p.from)}` },
      geometry: { type: 'Polygon', coordinates: p.rings.map(r => r.map(q => (south ? polar(q) : [q[0] + shift, q[1]]))) },
    });
  }
  const shapes = [];
  for (const [side, list] of Object.entries(features)) {
    const out = (await mapshaper.applyCommands(`-i in.json snap-interval=0.01 -dissolve2 key -simplify ${side === 'south' ? 'planar ' : ''}${DRIFT_KEEP} keep-shapes -clean -explode -o out.json format=geojson`,
      { 'in.json': JSON.stringify({ type: 'FeatureCollection', features: list }) }))['out.json'];
    for (const { geometry, properties } of JSON.parse(out).features) {
      if (!geometry) continue;
      const all = geometry.coordinates.map(r => r.slice(0, -1).map(q => (side === 'south' ? unpolar(q) : q)));
      if (ringKm2(all[0]) < DRIFT_MIN) continue;
      const [group, from] = properties.key.split('|').map(Number);
      // Every outline the same way round and its holes the other, so overlapping pieces fill as one.
      shapes.push({ group, from, rings: all.filter(r => ringKm2(r) >= DRIFT_MIN).map((r, i) => (signedKm2(r) > 0 === (i === 0) ? r : r.reverse())) });
    }
  }

  // Only the plates still carrying something, biggest first.
  const used = [...new Set(shapes.map(s => s.group))].sort((a, b) => a - b);
  const turns = used.map(i => groups[i].turns.flatMap(q => { const s = q[0] < 0 ? -DRIFT_Q : DRIFT_Q; return q.slice(1).map(x => Math.round(x * s) || 0); }));
  const flat = r => {
    const q = r.map(([x, y]) => [Math.round(x / DRIFT_UNIT), Math.round(y / DRIFT_UNIT)]).filter((p, i, all) => !i || p[0] !== all[i - 1][0] || p[1] !== all[i - 1][1]);
    return q.flatMap(([x, y], i) => (i ? [x - q[i - 1][0], y - q[i - 1][1]] : [x, y]));
  };
  const file = path.join(OUT, 'drift.json');
  await writeFile(file, JSON.stringify({
    source: 'Merdith et al. (2021) plate model v1.2.4, doi:10.5281/zenodo.13635864 (CC BY 4.0): coastlines joined and simplified, rotations every 5 million years',
    unit: DRIFT_UNIT, q: DRIFT_Q, step: DRIFT_STEP, plates: used.map(i => groups[i].id), turns,
    shapes: shapes.sort((a, b) => a.group - b.group).map(s => [used.indexOf(s.group), s.from, ...s.rings.map(flat)]),
  }) + '\n');
  console.log(`  drift.json ${await kb(file)}: ${shapes.length} shapes, ${shapes.reduce((n, s) => n + s.rings.reduce((m, r) => m + r.length, 0), 0)} points, ${used.length} plates (of ${groups.length})`);
}
// A ring's area on the globe, km² (signed: positive clockwise).
const ringKm2 = r => Math.abs(signedKm2(r));
function signedKm2(r) {
  let s = 0;
  for (let i = 0; i < r.length; i++) {
    const [x0, y0] = r[i], [x1, y1] = r[(i + 1) % r.length], d = x1 - x0 - 360 * Math.round((x1 - x0) / 360);
    s += ((d * Math.PI) / 180) * (2 + Math.sin((y0 * Math.PI) / 180) + Math.sin((y1 * Math.PI) / 180));
  }
  return (s / 2) * 6371 ** 2;
}

// ---------- volcanoes (NOAA NCEI) ----------

// NOAA NCEI's Volcano Locations Database (public domain in the US; obtained from the
// Smithsonian Global Volcanism Program), from its HazEL API, 200 a page. Its last-eruption
// codes (GVP's): D1 1964 or later, D2 1900-1963, D3 1800-1899, D4 1700-1799, D5 1500-1699,
// D6 1-1499 CE, D7 BCE (Holocene), U undated but probably Holocene, ? uncertain Holocene,
// Q Quaternary with only hot springs and fumaroles since. zh names: Wikidata (CC0), by GVP
// volcano number (P1886), zh-tw or else zh-hant labels only (never Simplified).
// data/volcano-overrides.json (hand-written, with sources) wins over both.
const NCEI = 'https://www.ngdc.noaa.gov/hazel/hazard-service/api/v1/volcanolocs';
const WIKIDATA = 'https://query.wikidata.org/sparql';
const LAST = { D1: 'D1', D2: 'D2', D3: 'D3', D4: 'D4', D5: 'D5', D6: 'D6', D7: 'D7', '?': 'maybe', Q: 'Q' }; // anything else: 'U'
// NCEI's country names as ISO 3166 codes (their names come from the browser, js/countries.js),
// or a sea (strings volcano.sea.*). A volcano NCEI places in Taiwan is shown in Taiwan.
const PLACE = {
  Germany: 'DE', France: 'FR', Spain: 'ES', Italy: 'IT', Greece: 'GR', Turkey: 'TR', Russia: 'RU', Georgia: 'GE', Armenia: 'AM',
  Yemen: 'YE', Eritrea: 'ER', Ethiopia: 'ET', Kenya: 'KE', Tanzania: 'TZ', 'Congo, DRC': 'CD', Rwanda: 'RW', Uganda: 'UG',
  Cameroon: 'CM', Nigeria: 'NG', Libya: 'LY', Chad: 'TD', Sudan: 'SD', Syria: 'SY', 'Saudi Arabia': 'SA', Iran: 'IR',
  Afghanistan: 'AF', Comoros: 'KM', Reunion: 'RE', Antarctica: 'AQ', 'Heard I. & McDonald Is.': 'HM',
  'French Southern & Antarctic Lands': 'TF', 'South Africa': 'ZA', 'New Zealand': 'NZ', Tonga: 'TO', 'United States': 'US',
  'American Samoa': 'AS', Samoa: 'WS', 'Wallis & Futuna': 'WF', Fiji: 'FJ', 'Papua New Guinea': 'PG', 'Solomon Is.': 'SB',
  Vanuatu: 'VU', Australia: 'AU', India: 'IN', Indonesia: 'ID', Malaysia: 'MY', Philippines: 'PH', China: 'CN', Vietnam: 'VN',
  Myanmar: 'MM', Taiwan: 'TW', Japan: 'JP', Mongolia: 'MN', 'North Korea': 'KP', 'South Korea': 'KR', Canada: 'CA', Mexico: 'MX',
  Guatemala: 'GT', 'El Salvador': 'SV', Honduras: 'HN', Nicaragua: 'NI', 'Costa Rica': 'CR', Panama: 'PA', Colombia: 'CO',
  Ecuador: 'EC', Peru: 'PE', Chile: 'CL', Bolivia: 'BO', Argentina: 'AR', Netherlands: 'NL', 'St. Kitts & Nevis': 'KN',
  Montserrat: 'MS', Guadeloupe: 'GP', Dominica: 'DM', Martinique: 'MQ', 'St. Lucia': 'LC', 'St. Vincent & the Grenadines': 'VC',
  Grenada: 'GD', Trinidad: 'TT', Iceland: 'IS', 'Jan Mayen': 'SJ', Portugal: 'PT', 'Cape Verde': 'CV', 'Bouvet I.': 'BV',
  Djibouti: 'DJ', 'Sao Tome & Principe': 'ST', 'Equatorial Guinea': 'GQ', Mali: 'ML', Algeria: 'DZ', Madagascar: 'MG',
  'United Kingdom': 'GB',
  'Pacific Ocean': 'sea:pacific', 'Atlantic Ocean': 'sea:atlantic', 'Indian Ocean': 'sea:indian', 'Arctic Ocean': 'sea:arctic',
};

async function volcanoes() {
  const cache = path.join(RAW, 'ncei-volcanolocs.json');
  if (!existsSync(cache)) {
    const all = [];
    for (let page = 1, pages = 1; page <= pages; page++) {
      const res = await fetch(`${NCEI}?itemsPerPage=200&page=${page}`);
      if (!res.ok) throw new Error(`${res.status} ${NCEI}`);
      const d = await res.json();
      all.push(...d.items);
      pages = d.totalPages;
    }
    await writeFile(cache, JSON.stringify(all));
  }
  const locs = JSON.parse(await readFile(cache, 'utf8'));
  const wdCache = path.join(RAW, 'wikidata-volcanoes.json');
  if (!existsSync(wdCache)) {
    const q = 'SELECT ?id ?tw ?hant WHERE { ?v wdt:P1886 ?id . OPTIONAL { ?v rdfs:label ?tw FILTER(LANG(?tw) = "zh-tw") } OPTIONAL { ?v rdfs:label ?hant FILTER(LANG(?hant) = "zh-hant") } }';
    const res = await fetch(`${WIKIDATA}?format=json&query=${encodeURIComponent(q)}`, { headers: { 'User-Agent': 'WildFile-build/1.0 (educational app build script)', Accept: 'application/sparql-results+json' } });
    if (!res.ok) throw new Error(`${res.status} Wikidata`);
    await writeFile(wdCache, JSON.stringify((await res.json()).results.bindings));
  }
  const zhOf = new Map();
  for (const b of JSON.parse(await readFile(wdCache, 'utf8'))) { const zh = b.tw?.value ?? b.hant?.value; if (zh && !zhOf.has(b.id.value)) zhOf.set(b.id.value, zh); }
  const overrides = JSON.parse(await readFile(path.join(ROOT, 'data/volcano-overrides.json'), 'utf8'));
  const list = [], unknownPlace = new Set();
  for (const v of locs) {
    if (/not volcanic/i.test(v.morphology ?? '')) continue;
    const num = v.newNum ? String(v.newNum) : null, o = (num && overrides[num]) || {};
    const place = o.place ?? (v.location === 'Taiwan' ? 'TW' : PLACE[v.country]);
    if (!place) unknownPlace.add(v.country);
    const last = o.last ?? LAST[v.timeErupt] ?? 'U';
    // NCEI writes some names back to front for sorting ("Fournaise, Piton de la"): turned round.
    const en = o.name?.en ?? (/^unnamed$/i.test(v.name) ? '' : v.name.replace(/^([^,]+), ([^,]+)$/, '$2 $1'));
    const zh = o.name?.zh ?? (num && zhOf.get(num)) ?? '';
    const notable = o.notable ?? last === 'D1';
    list.push([Math.round(v.longitude * 100), Math.round(v.latitude * 100), notable ? 1 : 0, last, place ?? '', en, zh]);
  }
  if (unknownPlace.size) throw new Error(`volcanoes: no place for ${[...unknownPlace].join(', ')}`);
  list.sort((a, b) => b[2] - a[2]); // the notable ones first
  const file = path.join(OUT, 'volcanoes.json');
  await writeFile(file, JSON.stringify({ source: 'NOAA NCEI Volcano Locations Database (public domain); zh names from Wikidata (CC0); data/volcano-overrides.json', unit: 0.01, fields: ['lon', 'lat', 'notable', 'last', 'place', 'en', 'zh'], v: list }) + '\n');
  // The zh names shown on the whole globe, for checking (Wikidata names can be odd).
  const review = list.filter(v => v[2] && v[6]).map(v => `| ${v[5]} | ${v[6]} | ${v[4]} |`);
  await writeFile(path.join(ROOT, 'data/volcano-names-review.md'), `# Volcano names to check (zh)\n\nThe notable volcanoes' Chinese names, from Wikidata (zh-tw, else zh-hant) or data/volcano-overrides.json. Made by \`node scripts/make-layers.mjs volcanoes\`; fix a name in data/volcano-overrides.json.\n\n| English | 中文 | Place |\n|---|---|---|\n${review.join('\n')}\n`);
  console.log(`  volcanoes.json ${list.length} volcanoes (${list.filter(v => v[2]).length} notable, ${list.filter(v => v[6]).length} with a zh name), ${await kb(file)}`);
}

// Every country's outline in one file, so that fetching it says nothing about where an explorer is
// from: one shape a country, under the ISO code the profile forms use (js/countries.js). ISO_A2_EH,
// not ISO_A2: that one says -99 for France, Norway and others. Natural Earth at this scale has no
// shape of its own for some territories (tests/home-outlines.test.mjs lists them), and has shapes
// the forms don't offer, left out here: Kosovo, Somaliland, Northern Cyprus, Siachen Glacier.
// (Run this from PowerShell on Windows: Git Bash's tar can't unpack to a C:\ path.)
async function home() {
  const shp = await find(await unpacked('countries'), /ne_50m_admin_0_countries\.shp$/);
  const out = path.join(OUT, 'home.topo.json');
  await ms(`-i "${shp}" encoding=utf8 -simplify ${HOME_SIMPLIFY} keep-shapes ` +
    `-filter '/^(${CODES.join('|')})$/.test(ISO_A2_EH)' -rename-fields code=ISO_A2_EH -filter-fields code -dissolve code ` +
    `-o "${out}" format=topojson quantization=${HOME_QUANTIZATION}`);
  console.log(`  home.topo.json ${await kb(out)}`);
}

// ---------- main ----------

const STEPS = { relief, tiles, night, temp, depth, forests, reefs, plates, drift, volcanoes, home, base, elevation, seafloor, icesheets, plants, warmwater, rain };
const wanted = process.argv.slice(2);
for (const w of wanted) if (!STEPS[w]) throw new Error(`Unknown layer "${w}" (have: ${Object.keys(STEPS).join(', ')})`);
await mkdir(RAW, { recursive: true });
await mkdir(OUT, { recursive: true });
for (const [name, step] of Object.entries(STEPS)) {
  if (wanted.length && !wanted.includes(name)) continue;
  console.log(name);
  await step();
}
