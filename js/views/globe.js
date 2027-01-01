// Globe tab: every collected card as a round photo pin on a spinning Earth (js/globe.js).
//
// Where a card's pin goes, first match wins:
//   card.pin {lat, lng}         your own spot, for any card
//   card.fossilSite {lat, lng}  Prehistoric: a famous fossil site
//   card.place {lat, lng}       World Explorer: the place itself
//   card.range                  species: the middle of its range shape
// Cards with none of these (topics, most microscopic life) are not on the globe.
//
// Pins that overlap merge into a stack with a count; tapping a stack zooms in and fans
// the pins out. Tapping a pin lights up that species' range and opens its card sheet.
//
// #/globe/<card id> (from a card's map): that animal's range lit up and in view, and a
// "Back to card" button (Esc, or the device's back button, does the same) that returns to
// the card as it was (js/card-return.js). #/globe on its own is the Globe tab as always.
// Opened from a card, the pins are on, and that card's own pin shows even when a filter would
// leave it out, until the filters change or another pin is picked.
//
// The paw button beside the filters hides every animal pin (map layers stay). The filters wait,
// dimmed, with their selection kept.
import { h, mount, reducedMotion } from '../dom.js';
import { bi, t, tx, label, plain, dateText } from '../i18n.js';
import { state, isVisible, groupById, thumbOf, mainImage, debugOn, updateProfile } from '../store.js';
import { INFO, panelMode } from '../globe-info.js';
import { ART, animal, tree, plateKey, currentKey, paw } from '../globe-art.js';
import { picture, groupTitle, cardNo } from '../components.js';
import { createGlobe, toVec, rangeFit, nightShade } from '../globe.js';
import { cameFromMap } from '../card-return.js';
import { loadRange, rangePolygons } from '../worldmap.js';
import { track, haptic } from '../gesture.js';
import { nameBi } from '../zhuyin.js';
import { LAYERS, tempStops, sunAt, sunVector } from '../layers.js';
import { rampBytes } from '../globe-base.js';
import { TEMP_BANDS, MORPH_MS, PLAY_MS, bandSteps, nearestMonth, wrapPos, sliderPos } from '../globe-months.js';
import { clockLoop, clockBar, SEA_ICE, SEA_MS, seaDepthAt, seaPhaseOf, DRIFT_MS, DRIFT_REST, DRIFT_DINOS, driftAgeAt, driftTimeOf } from '../globe-clock.js';
import { DRIFT_MAX, driftFade, plateAt, placeAt } from '../drift.js';
import { pinShown, pinHint, noFilters, filterCount, optionCount, onGlobe } from '../globe-filter.js';
import { tempText, seaText, millionsText } from '../units.js';
import { countryName } from '../countries.js';
import { icon } from '../icons.js';

const NEAR_SIDE = 0.06;   // pins this close to the rim fade out
const TOUCH = 0.8;        // pins closer than this many pin widths stack up
const FAN_MS = 300;
const JUMP = 0.6;         // months: a slider move this big is a tap on the track, not a scrub
const ARROWS = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }; // a slider's keys, a step each
const DAY_MS = 20000;     // Day & night: a whole day while it plays
const DAY_STEP_MS = DAY_MS / 24; // without WebGL a redraw costs too much to play smoothly: an hour at a time
const CLOCK_FPS = 30;     // a layer clock's changes (the sun, the sea level) sent to the globe at most this often
const SEA_STEP = 10;      // Topography's sea level: m a key press, and a step at a time without WebGL
const SEA_STEP_MS = SEA_MS / 24;
const DRIFT_STEP = 10;     // Plates & volcanoes' moving continents: million years a key press, and a step at a time without WebGL
const DRIFT_STEP_MS = ((DRIFT_MS - 2 * DRIFT_REST) * DRIFT_STEP) / DRIFT_MAX;
const TREX = { card: 'tyrannosaurus-rex', from: 72, to: 62 }; // the one pin shown long ago, and when
const FLOW_PX_S = 18;      // Ocean depth: how fast the currents' dashes move, px a second
const FLOW_STEP_MS = 250;  // and without WebGL, a step this often (under half a dash each, so it reads as forward)
const whenIdle = fn => (window.requestIdleCallback ?? (f => setTimeout(f, 300)))(fn, { timeout: 4000 });

let globe = null;
let sheet = null;          // { el, scrim, pin }
// The map layer and month, kept while visiting other tabs.
let shownLayer = null;
let shownFilter = noFilters(); // js/globe-filter.js: only show the pins that match
let pinsHidden = false;    // the paw button: no animal pins at all
let tempMonth = new Date().getMonth() + 1;
let monthPos = tempMonth;  // where in the year (js/globe-months.js): tempMonth is the month nearest it
// Day & night's clock: the real time (live: "Now", as the layer opens), or an hour of its own (UTC,
// 0–24) on a day of the month the year is at (monthPos, shared with Temperature).
let dayClock = { live: true, hour: 0, day: 21 };
const wrap24 = x => ((x % 24) + 24) % 24;
const utcHourOf = d => d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600;
// The hour slider runs through the explorer's own day (this device's clock), from 6 in the morning
// (☀️, the day first) to 6 the next morning (🌙, then the night).
const tzHours = () => -new Date().getTimezoneOffset() / 60;
const toSlider = utc => { const l = wrap24(utc + tzHours()); return l < 6 ? l + 24 : l; };
const fromSlider = v => wrap24(v - tzHours());
let goBack = null;         // "Back to card", while the globe was opened from a card
let closePanel = null;     // folds the info panel back when it is open over the globe
let closeVolc = null;      // closes a volcano's card, while one is open
let closeCurrent = null;   // closes a current's name, while it shows
let closeDrawer = null;    // closes the filter drawer, while it is open
let closePicker = null;    // closes the layer picker, while it is open
let closeWhen = null;      // closes Day & night's months (above the clock bar), while they are open

// ---------- where pins go ----------

const ll = p => (Number.isFinite(p?.lat) && Number.isFinite(p?.lng) ? [p.lng, p.lat] : null);

// Shoelace area and centroid of a ring in degrees (fine at range-map scale).
function ringStats(ring) {
  let a = 0, x = 0, y = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    const f = xj * yi - xi * yj;
    a += f; x += (xj + xi) * f; y += (yj + yi) * f;
  }
  return a ? { area: Math.abs(a / 2), x: x / (3 * a), y: y / (3 * a) } : { area: 0, x: ring[0][0], y: ring[0][1] };
}

function inside(rings, x, y) {
  let hit = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
    }
  }
  return hit;
}

// The middle of the biggest part of a range. If that falls outside the shape (a crescent,
// a ring of coast), the nearest point inside it instead.
function rangeCentre(polys) {
  let best = null;
  for (const rings of polys) {
    const s = ringStats(rings[0]);
    if (!best || s.area > best.s.area) best = { rings, s };
  }
  if (!best) return null;
  const { rings, s } = best;
  if (inside(rings, s.x, s.y)) return [s.x, s.y];
  const xs = rings[0].map(p => p[0]), ys = rings[0].map(p => p[1]);
  const [w, e, so, n] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  let pick = rings[0][0], d = Infinity;
  for (let i = 0; i <= 24; i++) for (let j = 0; j <= 24; j++) {
    const x = w + ((e - w) * i) / 24, y = so + ((n - so) * j) / 24;
    const dd = (x - s.x) ** 2 + (y - s.y) ** 2;
    if (dd < d && inside(rings, x, y)) { d = dd; pick = [x, y]; }
  }
  return pick;
}

async function placeOf(card) {
  const fixed = ll(card.pin) ?? ll(card.fossilSite) ?? ll(card.place);
  if (fixed) return fixed;
  if (!card.range) return null;
  return rangeCentre(rangePolygons(await loadRange(card.range)));
}

// ---------- pins ----------

function pinEl(card, onTap) {
  const img = mainImage(card);
  return h('button', {
    class: 'gpin', type: 'button', 'data-group': card.group, 'aria-label': plain(card.name), onclick: onTap,
  },
  img?.file
    ? h('img', { class: 'gpin__img', src: thumbOf(img.file), alt: '', decoding: 'async', draggable: 'false' })
    : h('span', { class: 'gpin__emoji', 'aria-hidden': 'true' }, groupById(card.group)?.emoji),
  h('span', { class: 'gpin__count', 'aria-hidden': 'true' }));
}

export function render(main, [cardId] = []) {
  const from = cardId && state.byId.get(cardId);
  const card = from && isVisible(from) ? from : null;
  if (card) pinsHidden = false; // the card's animal has to be there to see
  let keepPin = card;       // this card's pin shows whatever the filters say
  const layer = h('div', { class: 'globe__pins' });
  // Messages only (no cards yet, nothing in this filter): how to use the globe is in the panel.
  const hint = h('p', { class: 'globe__hint', hidden: true });
  const say = content => { hint.hidden = !content; mount(hint, content); };
  const stage = h('div', { class: 'globe__stage' }, layer);
  // Along the top of the globe: the filter button and the active filters.
  const topRow = h('div', { class: 'gtop' });
  // The toolbar (the info panel, js/globe-info.js): the layer in use, its key, and "What am I
  // looking at?" and more when open; the button to open it stays at the bottom.
  const hero = h('button', { class: 'gtile gtile--hero', type: 'button', 'aria-expanded': 'false', 'aria-haspopup': 'dialog', onclick: () => openPicker(!closePicker) });
  const panelBody = h('div', { class: 'gpanel__body', 'data-scroll': '' });
  const panelToggle = h('button', { class: 'gpanel__toggle', type: 'button', onclick: () => setPanel(panel.dataset.state !== 'expanded') });
  const panel = h('aside', { class: 'gpanel', 'aria-label': label('info.what') }, hero, panelBody, panelToggle);
  const picker = h('div', { class: 'gpick', role: 'dialog', 'aria-label': label('globe.layers'), hidden: true });
  // The clock bar (drawBar): the globe's own, along its bottom, for a layer with a clock.
  const clockEl = h('div', { class: 'gclockbar', role: 'group', hidden: true });
  // The filter drawer: places, habitats and groups, each option with what it would show.
  const drawerBody = h('div', { class: 'gdrawer__body', 'data-scroll': '' });
  const clearAll = h('button', { class: 'btn btn--soft', type: 'button', onclick: () => clearFilters() }, tx('globe.filter.clear'));
  const drawer = h('aside', { class: 'gdrawer', 'aria-label': label('globe.filter.title') },
    h('div', { class: 'gdrawer__head' },
      h('h2', { class: 'gdrawer__title' }, tx('globe.filter.title')),
      h('button', { class: 'btn btn--icon', type: 'button', 'aria-label': label('card.close'), onclick: () => openDrawer(false) },
        icon('close'))),
    drawerBody,
    h('div', { class: 'gdrawer__foot' }, clearAll));
  // Back to the card: in history when the globe was opened from it, else to its address.
  goBack = card ? () => { if (cameFromMap(card.id)) history.back(); else location.hash = `#/card/${encodeURIComponent(card.id)}`; } : null;
  const back = card && h('button', { class: 'btn btn--primary globe__back', type: 'button', onclick: () => goBack?.() },
    h('span', { 'aria-hidden': 'true' }, '‹ '), tx('globe.backToCard'));
  // The first time, the land has to come from the internet.
  const offline = h('div', { class: 'globe__offline', role: 'status', hidden: true },
    h('p', null, icon('cloud'), ' ', tx('globe.offline')),
    h('button', { class: 'btn btn--soft', type: 'button', onclick: () => globe?.retry() }, tx('globe.retry')));
  const view = h('section', { class: ['globe', card && 'has-back', pinsHidden && 'pins-off'], 'aria-label': label('nav.globe') },
    stage, back, topRow, panel, clockEl, picker, drawer, offline, h('div', { class: 'globe__foot' }, hint));
  mount(main, view);
  // Any touch on this screen stops the slow turn, not only one on the globe; one outside the clock
  // bar closes Day & night's months.
  view.addEventListener('pointerdown', e => {
    globe?.noteTouch();
    if (closeWhen && !clockEl.contains(e.target)) closeWhen();
  }, { capture: true });

  // What is keeping the globe from turning by itself: a card sheet, the drawer, a held view.
  const holds = new Set();
  const hold = (why, on) => { if (on) holds.add(why); else holds.delete(why); globe.pause(holds.size > 0); };

  const pins = [];          // { card, lon, lat, v, el, x, y, z, stack }
  let pinSize = 44;
  let fan = null;           // { members, start }
  let fanNext = null;       // pins to fan out if they still overlap after zooming in
  let selected = null;

  const measure = () => { pinSize = parseFloat(getComputedStyle(view).getPropertyValue('--gpin')) || pinSize; };
  measure();

  // Plates & volcanoes: a tap on a volcano (within its 44 px target, js/globe.js volcanoAt)
  // opens a little card with its name, country and last eruption; a tap anywhere else, Esc or
  // another layer closes it. A drag that starts on a volcano still turns the globe (the
  // triangles are drawn on the globe's canvas; js/gesture.js tells a tap from a drag).
  const volcCard = h('div', { class: 'gvolc', role: 'status', hidden: true });
  let volcOpen = null;
  function tapVolcano(at) {
    const v = at && !driftAge && globe?.volcanoAt(at.x, at.y);
    if (!v) { closeVolcano(); return; }
    volcOpen = v;
    const place = v.place.startsWith('sea:') ? t(`volcano.sea.${v.place.slice(4)}`) : countryName(v.place);
    mount(volcCard,
      h('button', { class: 'gvolc__close', type: 'button', 'aria-label': label('volcano.close'), onclick: closeVolcano }, icon('close')),
      h('p', { class: 'gvolc__name' }, icon('plates'), ' ', v.name.en || v.name.zh ? bi(v.name) : tx('volcano.unnamed')),
      place && h('p', { class: 'gvolc__place' }, bi(place)),
      h('p', { class: 'gvolc__last' }, h('span', { class: 'gvolc__label' }, tx('volcano.last')), ' ', tx(`volcano.last.${v.last}`)));
    volcCard.hidden = false;
    closeVolc = closeVolcano;
    globe.redraw();
  }
  function closeVolcano() { volcOpen = null; volcCard.hidden = true; closeVolc = null; }
  layer.append(volcCard);

  // Ocean depth: a tap on a current (within a 44 px target, js/globe.js currentAt) shows its name in
  // a small label there, which goes with the globe; a tap anywhere else, Esc or another layer
  // takes it away. A drag still turns the globe.
  const currentTag = h('div', { class: 'gcurrent', role: 'status', hidden: true });
  let currentOpen = null;   // { name, v }
  function tapCurrent(at) {
    const c = at && shownLayer === 'depth' && globe?.currentAt(at.x, at.y);
    if (!c) { hideCurrent(); return; }
    currentOpen = { name: c.name, v: toVec(c.lon, c.lat) };
    mount(currentTag, tx(`current.${c.name}`));
    currentTag.hidden = false;
    closeCurrent = hideCurrent;
    globe.redraw();
  }
  function hideCurrent() { currentOpen = null; currentTag.hidden = true; closeCurrent = null; }
  layer.append(currentTag);
  function placeCurrent(project) {
    if (!currentOpen) return;
    const [x, y, z] = project(currentOpen.v);
    if (z < 0.05) { currentTag.style.setProperty('visibility', 'hidden'); return; }
    currentTag.style.removeProperty('visibility');
    currentTag.style.setProperty('transform', `translate3d(${(x - currentTag.offsetWidth / 2).toFixed(1)}px, ${(y - currentTag.offsetHeight - 10).toFixed(1)}px, 0)`);
  }
  function placeVolcano(project) {
    if (!volcOpen) return;
    const [x, y, z] = project(volcOpen.v);
    if (z < 0.05) { volcCard.style.setProperty('visibility', 'hidden'); return; }
    volcCard.style.removeProperty('visibility');
    volcCard.style.setProperty('transform', `translate3d(${(x - volcCard.offsetWidth / 2).toFixed(1)}px, ${(y - volcCard.offsetHeight - 14).toFixed(1)}px, 0)`);
  }

  // Plates & volcanoes: the major plates' names, where each plate is widest (plates-motion.json),
  // only when the name fits inside its plate and never on top of a pin.
  let plateLabels = [];
  function setPlateLabels(motion) {
    for (const l of plateLabels) l.el.remove();
    plateLabels = (motion ?? []).map(m => ({ m, el: h('span', { class: 'gplate', 'aria-hidden': 'true' }, tx(`plate.${m.name}`)), w: 0, h: 0 }));
    for (const l of plateLabels) layer.append(l.el);
  }
  function layoutPlateLabels(project, radius) {
    const { lines } = driftFade(driftAge);
    const shown = pins.filter(p => !p.el.classList.contains('is-off'));
    for (const l of plateLabels) {
      const [x, y, z] = project(l.m.v);
      if (!l.w) { l.w = l.el.offsetWidth; l.h = l.el.offsetHeight; }
      const room = radius * (l.m.reach * Math.PI / 180) * z; // px from the name's point to the plate's edge, about
      const clash = shown.some(p => Math.abs(p.x - x) < (l.w + pinSize) / 2 && Math.abs(p.y - y) < (l.h + pinSize) / 2);
      const on = lines > 0 && z > 0.3 && room > l.w / 2 + 8 && !clash;
      l.el.classList.toggle('is-off', !on);
      l.el.style.setProperty('opacity', lines.toFixed(2));
      if (on) l.el.style.setProperty('transform', `translate3d(${(x - l.w / 2).toFixed(1)}px, ${(y - l.h / 2).toFixed(1)}px, 0)`);
    }
  }

  // Long ago (Plates & volcanoes' clock) the animals' pins go: away, once today's map has faded. Only
  // T. rex has one then (then), around its own time, where its fossil site lay.
  let driftAge = 0;        // million years ago: 0 Today
  let driftLand = null;    // js/drift.js's land, while the layer shows
  function driftPin(p, left) {
    p.then = false;
    const trex = p.card.id === TREX.card && driftLand && driftAge <= TREX.from && driftAge >= TREX.to;
    if (trex) {
      p.home ??= { lon: p.lon, lat: p.lat, v: p.v };
      p.plate ??= plateAt(driftLand, p.home.lon, p.home.lat);
      const v = placeAt(driftLand, p.plate, p.home.v, driftAge);
      if (v) { p.then = true; p.v = v; p.lon = (Math.atan2(v[1], v[0]) * 180) / Math.PI; p.lat = (Math.asin(v[2]) * 180) / Math.PI; }
    } else if (p.home) { Object.assign(p, p.home); p.home = null; }
    p.away = !p.then && left <= 0;
  }

  // Lay the pins out over the globe: hide the far side, stack the ones that overlap.
  function layout({ project, ctx, radius, k }) {
    const D = pinSize * TOUCH, pinsLeft = driftFade(driftAge).lines;
    const stacks = [];
    for (const p of pins) {
      driftPin(p, pinsLeft);
      [p.x, p.y, p.z] = project(p.v);
      p.stack = null;
      if (p.z < NEAR_SIDE || p.off || p.away || fan?.members.includes(p)) continue;
      const s = stacks.find(st => (st.x - p.x) ** 2 + (st.y - p.y) ** 2 < D * D);
      if (s) { s.members.push(p); p.stack = s; } else { p.stack = { x: p.x, y: p.y, members: [p] }; stacks.push(p.stack); }
    }

    // After zooming in on a stack: fan its pins out if they still sit on top of each other.
    if (fanNext) {
      const still = fanNext.filter(p => p.stack && p.stack === fanNext[0].stack);
      if (still.length > 1) fan = { members: fanNext, start: performance.now() };
      fanNext = null;
      if (fan) { globe.redraw(); return; }
    }

    let fanning = false;
    if (fan) {
      const n = fan.members.length;
      const cx = fan.members.reduce((s, p) => s + p.x, 0) / n, cy = fan.members.reduce((s, p) => s + p.y, 0) / n;
      const t = reducedMotion() ? 1 : Math.min(1, (performance.now() - fan.start) / FAN_MS);
      const e = 1 - (1 - t) ** 3;
      const radius = Math.max(pinSize * 0.95, (n * pinSize * 1.15) / (2 * Math.PI));
      fanning = t < 1;
      ctx.strokeStyle = getComputedStyle(view).getPropertyValue('--c-surface');
      ctx.lineWidth = 2;
      fan.members.forEach((p, i) => {
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
        p.fx = cx + Math.cos(a) * radius * e;
        p.fy = cy + Math.sin(a) * radius * e;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(p.fx, p.fy); ctx.stroke();
      });
      ctx.beginPath(); ctx.arc(cx, cy, 4, 0, Math.PI * 2); ctx.fillStyle = ctx.strokeStyle; ctx.fill();
    }

    for (const p of pins) {
      const fanned = fan?.members.includes(p);
      const lead = fanned || (p.stack && p.stack.members[0] === p);
      if (p.off || p.away || !lead || (!fanned && p.z < NEAR_SIDE)) { p.el.classList.add('is-off'); continue; }
      const x = fanned ? p.fx : p.x, y = fanned ? p.fy : p.y;
      const depth = fanned ? 1 : Math.min(1, (p.z - NEAR_SIDE) / 0.25);
      const count = fanned ? 1 : p.stack.members.length;
      p.el.classList.remove('is-off');
      p.el.classList.toggle('is-stack', count > 1);
      p.el.lastChild.textContent = count > 1 ? String(count) : '';
      p.el.style.setProperty('transform', `translate3d(${(x - pinSize / 2).toFixed(1)}px, ${(y - pinSize / 2).toFixed(1)}px, 0) scale(${(0.55 + 0.45 * depth).toFixed(3)})`);
      p.el.style.setProperty('opacity', (depth * (p.then ? 1 : pinsLeft)).toFixed(2));
    }
    if (plateLabels.length) layoutPlateLabels(project, radius);
    checkTaiwan(project, k);
    placeVolcano(project);
    placeCurrent(project);
    if (fanning) globe.redraw();
  }

  const debug = debugOn('fps');
  globe = createGlobe(stage, {
    debug,
    noBase: debugOn('2d'),
    homeCountry: state.profile?.homeCountry ?? null,
    onBase: () => { if (globe) choose(shownLayer); },
    onLand: ok => { offline.hidden = ok; },
    onFrame: layout,
    onInteract: () => {
      if (fan) { fan = null; globe.redraw(); }
      hold('card', false); // touched: it may turn by itself again
    },
    onTap: (ll, at) => { fan = null; select(null); closePanel?.(); closeDrawer?.(); closePicker?.(); tapVolcano(at); tapCurrent(at); },
  });

  // Tapping a stack zooms in far enough to pull its pins apart (and fans them if needed).
  function openStack(stack) {
    haptic(6);
    const members = stack.members;
    let x = 0, y = 0, z = 0;
    for (const p of members) { x += p.v[0]; y += p.v[1]; z += p.v[2]; }
    const lon = Math.atan2(y, x) * 180 / Math.PI, lat = Math.atan2(z, Math.hypot(x, y)) * 180 / Math.PI;
    let gap = Math.PI;
    for (let i = 0; i < members.length; i++) for (let j = i + 1; j < members.length; j++) {
      const a = members[i].v, b = members[j].v;
      gap = Math.min(gap, Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
    }
    const need = (pinSize * 1.3) / (globe.radius * Math.max(gap, 1e-6));
    const k = Math.max(globe.k * 1.8, need);
    globe.flyTo(lon, lat, k, { duration: 650, onDone: () => { fanNext = members; globe.redraw(); } });
  }

  function tapPin(p) {
    if (!fan?.members.includes(p) && p.stack?.members.length > 1) { openStack(p.stack); return; }
    driftPlay(false); // the pin stays where it is while its card shows
    select(p);
    openSheet(p);
  }

  // Light up a pin's range in its group colour.
  function select(p) {
    selected?.el.classList.remove('is-selected');
    selected = p;
    globe.setRange(null);
    if (!p) return;
    if (keepPin && p.card !== keepPin) { keepPin = null; showFiltered(); }
    p.el.classList.add('is-selected');
    if (p.card.range) {
      loadRange(p.card.range).then(geo => { if (selected === p) globe.setRange(rangePolygons(geo), p.card.group); });
    }
  }

  // ---------- card sheet ----------
  function openSheet(p) {
    closeSheet({ animate: false });
    closeDrawer?.();
    closePicker?.();
    const card = p.card;
    const g = groupById(card.group);
    const fact = (card.facts ?? []).find(f => f?.en || f?.zh);
    const close = h('button', { class: 'btn btn--icon gsheet__close', type: 'button', 'aria-label': label('card.close'), onclick: () => closeSheet() },
      icon('close'));
    const el = h('div', { class: 'gsheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': plain(card.name), tabindex: '-1', 'data-group': card.group },
      h('span', { class: 'gsheet__grip', 'aria-hidden': 'true' }),
      close,
      h('div', { class: 'gsheet__pic' }, picture(card)),
      h('div', { class: 'gsheet__body' },
        h('p', { class: 'gsheet__meta' },
          h('span', { class: 'gsheet__no' }, tx('card.number', { n: cardNo(card.number) })),
          g && groupTitle(g)),
        h('h2', { class: 'gsheet__name' }, nameBi(card.name)),
        fact && h('p', { class: 'gsheet__fact' }, bi(fact)),
        h('a', { class: 'btn btn--primary btn--big gsheet__open', href: `#/card/${encodeURIComponent(card.id)}` },
          icon('binder', { patch: true }), tx('globe.openInBinder'))));
    const scrim = h('div', { class: 'gsheet__scrim', onclick: () => closeSheet() });
    view.append(scrim, el);
    sheet = { el, scrim, pin: p };
    hold('sheet', true);
    globe.setOffset(Math.min(el.offsetHeight, view.clientHeight * 0.6));
    globe.flyTo(p.lon, p.lat);

    // Grow out of the pin.
    if (!reducedMotion()) {
      const a = p.el.getBoundingClientRect(), b = el.getBoundingClientRect();
      el.animate([
        { transform: `translate(${a.left + a.width / 2 - (b.left + b.width / 2)}px, ${a.top + a.height / 2 - (b.top + b.height / 2)}px) scale(${a.width / b.width})`, opacity: 0.4 },
        { transform: 'none', opacity: 1 },
      ], { duration: 360, easing: 'cubic-bezier(.2,.8,.2,1)' });
      scrim.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 250 });
    }
    el.focus({ preventScroll: true });

    // Swipe down to close.
    track(el, {
      start: ({ target }) => !target.closest('a, button'),
      lock: ({ axis, dy }) => axis === 'y' && dy > 0,
      move: ({ dy }) => el.style.setProperty('transform', `translateY(${Math.max(0, dy)}px)`),
      end: ({ dy, vy }) => {
        if (dy > 90 || vy > 600) closeSheet({ from: dy });
        else el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 200, easing: 'ease-out' })
          .finished.then(() => el.style.removeProperty('transform'));
      },
    });
  }

  function closeSheet({ animate = true, from = 0 } = {}) {
    if (!sheet) return;
    const { el, scrim, pin } = sheet;
    sheet = null;
    hold('sheet', false);
    globe.setOffset(0);
    fitGlobe();
    if (animate && !reducedMotion()) {
      scrim.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: 'forwards' });
      el.animate([{ transform: `translateY(${from}px)` }, { transform: 'translateY(110%)' }], { duration: 240, easing: 'ease-in', fill: 'forwards' })
        .finished.then(() => { el.remove(); scrim.remove(); });
    } else { el.remove(); scrim.remove(); }
    if (pin.el.isConnected) pin.el.focus({ preventScroll: true });
  }

  // ---------- the cards ----------
  const cards = state.cards.filter(isVisible);
  let placed = 0;
  let pinsReady = false;    // every card has been placed (or has no place)
  Promise.all(cards.map(async card => {
    const at = await placeOf(card).catch(() => null);
    if (!at || !globe) return;
    const p = { card, lon: at[0], lat: at[1], v: toVec(at[0], at[1]), x: 0, y: 0, z: -1, stack: null };
    p.el = pinEl(card, () => tapPin(p));
    p.off = pinOff(card);
    p.el.classList.add('is-off');
    pins.push(p);
    layer.append(p.el);
    placed++;
    globe.redraw();
  })).then(() => {
    pinsReady = true;
    pins.sort((a, b) => a.card.number - b.card.number);
    // From a card: its pin is the selected one (its range is already lit).
    const own = card && pins.find(p => p.card === card);
    if (own && !selected) { selected = own; own.el.classList.add('is-selected'); }
    if (placed) showFiltered(); else drawHint();
  });

  // From a card's map: light up its range and turn to it, zoomed to fit (js/globe.js rangeFit),
  // and stay there (no slow turning away) until the child touches the globe.
  if (card?.range) {
    hold('card', true);
    loadRange(card.range).then(geo => {
      const polys = rangePolygons(geo);
      const fit = rangeFit(polys);
      if (!globe || !fit) return;
      globe.setRange(polys, card.group);
      globe.flyTo(fit.lon, fit.lat, fit.k, { duration: 900 });
    });
  }

  // ---------- filters: places, habitats and groups (js/globe-filter.js) ----------
  function pinOff(c) { return !pinShown(c, shownFilter, { hidden: pinsHidden, keep: keepPin }); }
  // Groups with nothing that can have a pin (topics, say) are left out.
  const FILTERS = [
    { key: 'continents', title: 'globe.filter.places', options: state.regions.continents },
    { key: 'biomes', title: 'badge.biomes', options: state.regions.biomes },
    { key: 'groups', title: 'globe.filter.groups', options: state.groups.filter(g => state.cards.some(c => c.group === g.id && onGlobe(c))) },
  ];
  // A card group has its icon; the places and habitats are content, so they keep their emoji.
  const face = (key, o) => (key === 'groups' ? icon(o.id) : o.emoji);
  const filterBtn = h('button', {
    class: 'glayer glayer--filter', type: 'button', 'aria-expanded': 'false', 'aria-haspopup': 'dialog',
    onclick: () => openDrawer(!closeDrawer),
  });
  // Icon only: its name, which says what a tap will do, is for screen readers.
  const pawBtn = h('button', { class: 'glayer glayer--paw', type: 'button', onclick: () => hidePins(!pinsHidden) }, paw());
  const activeChips = h('div', { class: 'gactive' });
  const options = []; // { key, id, name, el, count }
  mount(drawerBody, FILTERS.map(({ key, title, options: list }) => h('section', { class: 'gdrawer__section' },
    h('h3', { class: 'gdrawer__heading' }, tx(title)),
    h('div', { class: 'gdrawer__options' }, list.map(o => {
      const count = h('span', { class: 'gopt__count', 'aria-hidden': 'true' });
      const el = h('button', { class: 'gopt', type: 'button', 'aria-pressed': 'false', onclick: () => toggleFilter(key, o.id) },
        h('span', { class: 'gopt__emoji', 'aria-hidden': 'true' }, face(key, o)), bi(o.name), count);
      options.push({ key, id: o.id, name: o.name, el, count });
      return el;
    })))));

  // Each option: chosen or not, and what it would show given the other sections. One that
  // would show nothing is greyed out, so the globe can't be filtered empty; one already
  // chosen can always be taken off.
  function drawOptions() {
    const shownCards = pins.map(p => p.card);
    for (const o of options) {
      const on = shownFilter[o.key].has(o.id);
      const n = optionCount(shownCards, shownFilter, o.key, o.id);
      o.count.textContent = String(n);
      o.el.setAttribute('aria-pressed', String(on));
      o.el.setAttribute('aria-label', `${plain(o.name)}: ${n}`);
      o.el.disabled = !n && !on;
    }
    clearAll.disabled = !filterCount(shownFilter);
  }
  function drawFilters() {
    const n = filterCount(shownFilter);
    filterBtn.setAttribute('aria-pressed', String(n > 0));
    filterBtn.disabled = pinsHidden;
    mount(filterBtn, h('span', { class: 'glayer__emoji', 'aria-hidden': 'true' }, icon('search')),
      tx(n === 0 ? 'globe.filterAll' : n === 1 ? 'globe.filters.one' : 'globe.filters.many', { n }));
    mount(activeChips, FILTERS.flatMap(({ key, options: list }) => list.filter(o => shownFilter[key].has(o.id)).map(o => h('button', {
      class: 'gchip', type: 'button', disabled: pinsHidden, 'aria-label': label('globe.filter.remove', { name: o.name }), onclick: () => toggleFilter(key, o.id),
    }, h('span', { 'aria-hidden': 'true' }, face(key, o)), bi(o.name), h('span', { class: 'gchip__x', 'aria-hidden': 'true' }, icon('close'))))));
    drawOptions();
  }
  function openDrawer(open) {
    const was = Boolean(closeDrawer);
    if (open) closePicker?.();
    drawer.classList.toggle('is-open', open);
    filterBtn.setAttribute('aria-expanded', String(open));
    closeDrawer = open ? () => openDrawer(false) : null;
    hold('drawer', open);
    if (open) drawOptions();
    if (was && !open) filterBtn.focus({ preventScroll: true });
  }
  function drawHint() {
    const key = pinHint({ hidden: pinsHidden, ready: pinsReady, placed: pins.length, shown: pins.some(p => !p.off) });
    say(key && tx(key));
  }
  // Show only the pins that should be on the globe.
  function showFiltered() {
    for (const p of pins) p.off = pinOff(p.card);
    drawHint();
    drawFilters();
    globe.redraw();
  }
  function changedFilters() {
    fan = null;
    keepPin = null;
    select(null);
    showFiltered();
  }
  function drawPaw() {
    pawBtn.classList.toggle('is-crossed', pinsHidden);
    pawBtn.setAttribute('aria-label', label(pinsHidden ? 'globe.pins.show' : 'globe.pins.hide'));
  }
  function hidePins(on) {
    closeDrawer?.();
    pinsHidden = on;
    if (on) { fan = null; select(null); }
    view.classList.toggle('pins-off', on);
    drawPaw();
    showFiltered();
    pawBtn.focus({ preventScroll: true });
  }
  function toggleFilter(key, id) {
    const set = shownFilter[key];
    if (set.has(id)) set.delete(id); else set.add(id);
    changedFilters();
    // One place chosen: turn the globe towards it.
    const place = key === 'continents' && set.size === 1 && FILTERS[0].options.find(r => set.has(r.id));
    if (place?.center) globe.flyTo(place.center[0], place.center[1], globe.k, { duration: 650 });
  }
  function clearFilters() {
    shownFilter = noFilters();
    changedFilters();
  }
  drawPaw();
  drawFilters();
  topRow.append(pawBtn, filterBtn, activeChips);

  // ---------- map layers ----------
  const col = name => getComputedStyle(view).getPropertyValue(name).trim();
  let ticker = 0;
  let wanted = null;
  // The layer picker: a tile for each layer, and the plain map.
  const tiles = [null, ...LAYERS].map(L => h('button', {
    class: 'gtile', type: 'button', 'aria-pressed': 'false', 'data-layer': L?.id ?? 'none',
    onclick: () => { openPicker(false); if ((L?.id ?? null) !== shownLayer) choose(L?.id ?? null); },
  }, h('span', { class: 'gtile__emoji', 'aria-hidden': 'true' }, icon(L?.id ?? 'globe')), tx(L ? `layer.${L.id}` : INFO.everywhere.title)));
  mount(picker, tiles);
  function openPicker(open) {
    const was = Boolean(closePicker);
    if (open) closeDrawer?.();
    picker.hidden = !open;
    hero.setAttribute('aria-expanded', String(open));
    closePicker = open ? () => openPicker(false) : null;
    hold('picker', open);
    if (open) tiles.find(el => el.getAttribute('aria-pressed') === 'true')?.focus({ preventScroll: true });
    else if (was) hero.focus({ preventScroll: true });
  }

  // ---------- the info panel ----------
  // Tablets: a card of one fixed width at the top left, as tall as what it shows: in landscape
  // the globe sits beside it, in portrait it floats over the globe's corner. Phone: a strip that
  // opens over the lower half. Collapsed it shows the key only; open, also "What am I looking
  // at?" and more. Open or not is kept per explorer on this device (globePanel). A phone always
  // starts as the strip, and portrait starts collapsed until it has been left open.
  let panelLayer = null, panelFailed = false, peek = 0;
  // A key swatch in the colour the map shows (globe-info.js: token, paint), with its mark or
  // tree inside.
  const rgbOf = hex => (hex.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i)?.slice(1) ?? ['0', '0', '0']).map(x => parseInt(x, 16));
  // The land under the night overlay with the sun at deg below the horizon (js/globe.js).
  function landAtNight(deg) {
    const { alpha, dark } = nightShade(Math.sin((-deg * Math.PI) / 180));
    const land = rgbOf(col('--c-map-land')), tw = rgbOf(col('--c-twilight')), night = rgbOf(col('--c-night'));
    const c = land.map((l, i) => Math.round(l + (tw[i] + (night[i] - tw[i]) * dark - l) * alpha));
    return `rgb(${c.join(' ')})`;
  }
  const paints = { dusk: () => landAtNight(6), night: () => landAtNight(18), lights: () => landAtNight(18) };
  const swatch = k => h('span', {
    class: ['gkey__sw', k.paint && `gkey__sw--${k.paint}`],
    style: { '--sw': paints[k.paint]?.() ?? `var(${k.token})` }, 'aria-hidden': 'true',
  }, k.mark && h('span', { class: 'gkey__mark' }, k.mark), k.tree && tree(k.tree));
  const keyIcon = kind => h('span', { class: `gkey__icon gkey__icon--${kind}`, 'aria-hidden': 'true' }, kind === 'stack' ? '3' : kind === 'filter' && icon('search'));
  function animalChip(a) {
    const c = state.byId.get(a.card);
    const inner = [h('span', { class: 'gzone__art', 'aria-hidden': 'true' }, animal(a.art)), h('span', { class: 'gzone__animal-name' }, tx(a.name))];
    return c && isVisible(c)
      ? h('a', { class: 'gzone__animal', href: `#/card/${encodeURIComponent(c.id)}` }, inner)
      : h('span', { class: 'gzone__animal' }, inner);
  }
  const keyItem = (k, zone) => h('li', { class: ['gkey__item', k.animals && 'gkey__item--animals'] },
    k.icon ? keyIcon(k.icon) : k.line ? h('span', { class: 'gkey__line', 'aria-hidden': 'true' }, plateKey(k.line))
      : k.current ? h('span', { class: 'gkey__line', 'aria-hidden': 'true' }, currentKey(k.current)) : swatch(k),
    k.short && h('span', { class: 'gkey__short', 'aria-hidden': 'true' }, k.short),
    h('span', { class: 'gkey__label' }, tx(k.label, k.temp != null ? { t: tempText(k.temp) } : undefined), zone && h('span', { class: 'gkey__sci' }, sciName(k, zone))),
    zone && animalChip(zone.animal));
  // A zone's scientific name, leaving out a language where it only repeats the kid name after
  // the depth (4,000–6,000 公尺 · 深淵帶 and 深淵帶): there, nothing more is shown.
  function sciName(k, zone) {
    const kid = t(k.label), sci = t(zone.sci);
    const same = lang => sci[lang] === kid[lang].split(' · ').pop();
    if (!same('en') && !same('zh')) return tx(zone.sci);
    return h('span', { class: 'bi' }, ['en', 'zh'].filter(l => !same(l)).map(l =>
      h('span', { class: `t-${l}`, lang: l === 'en' ? 'en' : 'zh-Hant-TW' }, sci[l])));
  }
  // ---------- Temperature's year ----------
  const tempLayer = LAYERS.find(l => l.id === 'temp');
  // The layer on the year clock just now (Temperature, Plants), or null. They share the month.
  const yearLayer = () => LAYERS.find(l => l.id === shownLayer && l.months) ?? null;
  let monthUi = null;      // its clockBar (js/globe-clock.js) in the clock bar, while it shows
  // To a place in the year. morph: a change of month, not a scrub.
  function toMonth(pos, { morph = false } = {}) {
    monthPos = pos;
    const m = nearestMonth(pos), changed = m !== tempMonth;
    tempMonth = m;
    if (monthUi) {
      if (changed) mount(monthUi.name, tx(`month.${m}`));
      monthUi.slider.value = String(sliderPos(pos));
      monthUi.slider.setAttribute('aria-valuetext', label(`month.${m}`));
    }
    const L = yearLayer();
    if (!L || !globe) return;
    if (globe.usesBase) globe.month(pos, morph ? MORPH_MS : 0);
    else if (changed) show(L);
  }
  // The year going round, a month a second. Like every layer clock it waits while the globe is
  // moved or moves by itself, and keeps it from turning by itself while it plays.
  // At most CLOCK_FPS times a second; without WebGL a month at a time.
  let year = null;
  function play(on) {
    if (on === Boolean(year?.on)) return;
    if (on) {
      const stepped = noBaseNow();
      year = clockLoop({
        advance: ms => toMonth(stepped ? wrapPos(Math.round(monthPos) + 1) : wrapPos(monthPos + ms / PLAY_MS)),
        fps: CLOCK_FPS, stepMs: stepped ? PLAY_MS : 0,
        held: () => Boolean(globe?.moving),
        tick: () => globe?.noteTouch(),
      });
      year.start();
    } else year?.stop();
    monthUi?.setPlaying(on);
  }

  // The year clock (Temperature, Plants): ▶/⏸, the month, and the year as a slider. Its words are
  // Temperature's (layer.temp.*): "Month", "Play the year".
  function yearBar() {
    monthUi = clockBar({
      cls: 'gclock--year',
      name: tx(`month.${tempMonth}`),
      slider: {
        min: 1, max: 12, step: globe?.usesBase === false ? 1 : 0.01, value: sliderPos(monthPos),
        label: 'layer.temp.month', valuetext: label(`month.${tempMonth}`),
        oninput: pos => {
          play(false);
          const jump = Math.abs(pos - monthPos) > JUMP;
          toMonth(jump ? Math.round(pos) : pos, { morph: jump });
        },
        // The keyboard goes month by month, not by the slider's small steps.
        onkeydown: e => {
          const by = ARROWS[e.key];
          if (!by) return;
          e.preventDefault();
          play(false);
          toMonth(Math.max(1, Math.min(12, Math.round(monthPos) + by)), { morph: true });
        },
      },
      play: !reducedMotion() && { playing: Boolean(year?.on), onToggle: () => play(!year?.on), labels: ['layer.temp.play', 'layer.temp.pause'] },
    });
    return monthUi.el;
  }
  // Temperature: hot at the top, cold at the bottom (its month is in the clock bar).
  function tempKey() {
    const stops = tempStops(col);
    const lo = stops[0].v, hi = stops.at(-1).v;
    // The bar as the map shows it: in bands, or smooth on the pictures of the fallback.
    const px = rampBytes(stops), colourAt = at => { const i = Math.round(at * 255) * 4; return `rgb(${px[i]} ${px[i + 1]} ${px[i + 2]})`; };
    const grad = globe?.usesBase === false
      ? stops.map(s => `${s.colour} ${(((s.v - lo) / (hi - lo)) * 100).toFixed(1)}%`).join(', ')
      : bandSteps(TEMP_BANDS).map(b => `${colourAt(b.at)} ${(b.from * 100).toFixed(1)}% ${(b.to * 100).toFixed(1)}%`).join(', ');
    return h('div', { class: 'gtemp' },
      h('div', { class: 'gtemp__scale' },
        h('div', { class: 'gtemp__bar', style: { '--gtemp-v': `linear-gradient(to top, ${grad})`, '--gtemp-h': `linear-gradient(to left, ${grad})` }, 'aria-hidden': 'true' }),
        h('div', { class: 'gtemp__ticks' },
          h('span', null, h('span', { 'aria-hidden': 'true' }, '🔥 '), tempText(hi)), h('span', null, tempText(0)),
          h('span', null, h('span', { 'aria-hidden': 'true' }, '❄️ '), tempText(lo)))));
  }
  // ---------- Day & night's day ----------
  let dayUi = null;        // its clockBar in the clock bar, while it shows
  let dayLoop = null;      // clockLoop while the day plays
  const dayMonth = () => nearestMonth(monthPos);
  // What the sun is drawn for: now, or the clock's own day and hour.
  function dayMoment() {
    const now = new Date();
    return dayClock.live ? now : new Date(Date.UTC(now.getUTCFullYear(), dayMonth() - 1, dayClock.day) + dayClock.hour * 3600000);
  }
  const daySun = () => (dayClock.live ? sunVector() : sunAt(dayMonth(), dayClock.hour, { day: dayClock.day }));
  const noBaseNow = () => globe?.usesBase === false; // the 2D fallback is drawing
  // The sun to the globe, at most CLOCK_FPS times a second (a slider being dragged sends more).
  let sunFrame = 0, sunLast = -Infinity;
  function pushSun() {
    if (sunFrame || shownLayer !== 'night' || !globe) return;
    const go = now => {
      if (now - sunLast < 1000 / CLOCK_FPS - 2) { sunFrame = requestAnimationFrame(go); return; }
      sunFrame = 0;
      sunLast = now;
      globe?.updateLayer({ sun: daySun() });
    };
    sunFrame = requestAnimationFrame(go);
  }
  // A month's short name in both languages (Nov, 11月).
  const shortMonth = m => dateText(new Date(2000, m - 1, 15), { month: 'short' });
  // The label: the time on this device's clock, 24-hour (14:00), and the month under it.
  function drawDay() {
    if (!dayUi) return;
    const at = new Date(Math.round(dayMoment() / 900000) * 900000); // to the quarter hour
    const text = dateText(at, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const m = dayMonth();
    mount(dayUi.name,
      h('span', { class: 'gclock__time' }, bi(text)),
      h('span', { class: 'gclock__month' }, bi(shortMonth(m))),
      h('span', { class: 'gclock__more', 'aria-hidden': 'true' }));
    dayUi.slider.value = String(toSlider(dayClock.live ? utcHourOf(new Date()) : dayClock.hour));
    dayUi.slider.setAttribute('aria-valuetext', `${plain(text)}, ${label(`month.${m}`)}`);
    dayUi.el.dataset.month = String(m);
  }
  // Now: the real time and this month again (the year's month too).
  function dayNow({ push = true } = {}) {
    dayPlay(false);
    const now = new Date();
    dayClock = { live: true, hour: utcHourOf(now), day: now.getUTCDate() };
    toMonth(now.getMonth() + 1);
    drawDay();
    if (push) globe?.updateLayer({ sun: daySun() });
  }
  // Leaving the real time: the clock starts from where it is.
  function ownTime() {
    if (!dayClock.live) return;
    const now = new Date();
    dayClock = { live: false, hour: utcHourOf(now), day: now.getUTCDate() };
  }
  function toHour(utc, { push = true } = {}) {
    ownTime();
    dayClock.hour = wrap24(utc);
    drawDay();
    if (push) pushSun();
  }
  function toDayMonth(m) {
    ownTime();
    dayClock.day = 21;
    toMonth(m);
    drawDay();
    pushSun();
  }
  // The day going round in DAY_MS, the month kept. It waits while the globe is moved or moves by
  // itself, and keeps it from turning by itself meanwhile. Without WebGL it goes an hour at a time.
  function dayPlay(on) {
    if (on === Boolean(dayLoop?.on)) return;
    if (on) {
      ownTime();
      const stepped = noBaseNow();
      dayLoop = clockLoop({
        advance: ms => {
          dayClock.hour = wrap24(stepped ? Math.floor(dayClock.hour + 1e-6) + 1 : dayClock.hour + (24 * ms) / DAY_MS);
          drawDay();
          globe?.updateLayer({ sun: daySun() });
        },
        fps: CLOCK_FPS, stepMs: stepped ? DAY_STEP_MS : 0,
        held: () => Boolean(globe?.moving),
        tick: () => globe?.noteTouch(),
      });
      dayLoop.start();
    } else dayLoop?.stop();
    dayUi?.setPlaying(on);
  }
  // The label opens the twelve months and Now, just above the bar.
  function openWhen(open) {
    if (!dayUi) return;
    clockEl.querySelector('.gwhen')?.remove();
    closeWhen = null;
    dayUi.name.setAttribute('aria-expanded', String(open));
    if (!open) return;
    const m = dayMonth();
    clockEl.append(h('div', { class: 'gwhen', role: 'dialog', 'aria-label': label('layer.night.month') },
      h('div', { class: 'gwhen__months' }, Array.from({ length: 12 }, (_, i) => h('button', {
        class: 'gwhen__month', type: 'button', 'aria-pressed': String(i + 1 === m), 'aria-label': label(`month.${i + 1}`),
        onclick: () => { toDayMonth(i + 1); openWhen(false); },
      }, bi(shortMonth(i + 1))))),
      h('button', { class: 'btn btn--soft gwhen__now', type: 'button', onclick: () => { dayNow(); openWhen(false); } }, tx('layer.night.now'))));
    closeWhen = () => openWhen(false);
  }
  // Day & night's clock: ▶/⏸, the time and month (a tap: the months and Now), the day from the sun to the moon.
  function dayBar() {
    dayUi = clockBar({
      cls: 'gclock--day',
      onName: { onclick: () => openWhen(!closeWhen), label: 'layer.night.month' },
      slider: {
        min: 6, max: 30, step: 0.01, value: 12, label: 'layer.night.hour', valuetext: '',
        // Without WebGL, dragging only moves the slider: the globe is drawn again when it is let go.
        oninput: v => { dayPlay(false); toHour(fromSlider(v), { push: !noBaseNow() }); },
        onchange: v => { if (noBaseNow()) { toHour(fromSlider(v), { push: false }); globe?.updateLayer({ sun: daySun() }); } },
        // The keyboard goes an hour at a time.
        onkeydown: e => {
          const by = ARROWS[e.key];
          if (!by) return;
          e.preventDefault();
          dayPlay(false);
          toHour((dayClock.live ? utcHourOf(new Date()) : dayClock.hour) + by);
        },
      },
      play: !reducedMotion() && { playing: Boolean(dayLoop?.on), onToggle: () => dayPlay(!dayLoop?.on), labels: ['layer.night.play', 'layer.night.pause'] },
      ends: [icon('sun'), icon('night')],
    });
    drawDay();
    return dayUi.el;
  }
  function stopDay() {
    dayPlay(false);
    openWhen(false);
    dayUi = null;
    cancelAnimationFrame(sunFrame);
    sunFrame = 0;
  }
  // ---------- Topography's sea level ----------
  // From Today down to the Ice Age (js/globe-clock.js): the sea it leaves is land, today's coast a
  // dashed line (js/globe.js). It opens on Today, every time.
  let seaUi = null;        // its clockBar in the clock bar, while it shows
  let seaLoop = null;      // clockLoop while it plays
  let seaDepth = 0;        // m below today's sea: 0 Today, SEA_ICE the Ice Age
  let seaPhase = 0;        // where the loop is: 0 Today, 0.5 the Ice Age
  let seaSaid = null;      // what the label says, so it is only built again when that changes
  // The label: Today, Ice Age, or the sea level in between (−60 m).
  function drawSea() {
    if (!seaUi) return;
    const d = Math.round(seaDepth), level = seaText(-d);
    const end = d <= 0 ? 'today' : d >= SEA_ICE ? 'iceAge' : null;
    const said = end ?? level.en;
    if (said !== seaSaid) {
      seaSaid = said;
      mount(seaUi.name, end ? tx(`layer.relief.${end}`) : bi(level));
      const text = label('layer.relief.levelText', { n: level });
      seaUi.slider.setAttribute('aria-valuetext', end === 'iceAge' ? `${label('layer.relief.iceAge')}, ${label('layer.relief.iceAgeWhen')}, ${text}`
        : end ? `${label('layer.relief.today')}, ${text}` : text);
    }
    seaUi.slider.value = String(seaDepth);
  }
  // The sea level to the globe, at most CLOCK_FPS times a second (a slider being dragged sends more).
  let seaFrame = 0, seaLast = -Infinity;
  function pushSea() {
    if (seaFrame || shownLayer !== 'relief' || !globe) return;
    const go = now => {
      if (now - seaLast < 1000 / CLOCK_FPS - 2) { seaFrame = requestAnimationFrame(go); return; }
      seaFrame = 0;
      seaLast = now;
      globe?.seaLevel(-seaDepth);
    };
    seaFrame = requestAnimationFrame(go);
  }
  function toSea(depth, { push = true } = {}) {
    seaDepth = Math.max(0, Math.min(SEA_ICE, depth));
    seaPhase = seaPhaseOf(seaDepth, seaPhase);
    drawSea();
    if (push) pushSea();
  }
  // Today → Ice Age → Today in SEA_MS, again and again. It waits while the globe is moved or moves by
  // itself, and keeps it from turning by itself meanwhile. Without WebGL it goes SEA_STEP m at a time.
  function seaPlay(on) {
    if (on === Boolean(seaLoop?.on)) return;
    if (on) {
      const stepped = noBaseNow();
      seaLoop = clockLoop({
        advance: ms => {
          seaPhase = (seaPhase + ms / SEA_MS) % 1;
          const d = seaDepthAt(seaPhase);
          seaDepth = stepped ? Math.round(d / SEA_STEP) * SEA_STEP : d;
          drawSea();
          globe?.seaLevel(-seaDepth);
        },
        fps: CLOCK_FPS, stepMs: stepped ? SEA_STEP_MS : 0,
        held: () => Boolean(globe?.moving),
        tick: () => globe?.noteTouch(),
      });
      seaLoop.start();
    } else seaLoop?.stop();
    seaUi?.setPlaying(on);
  }
  // Topography's clock: ▶/⏸, the sea level, and a slider from Today (the sea) to the Ice Age (the ice).
  function seaBar() {
    seaSaid = null;
    seaUi = clockBar({
      cls: 'gclock--sea',
      slider: {
        min: 0, max: SEA_ICE, step: noBaseNow() ? SEA_STEP : 1, value: seaDepth, label: 'layer.relief.level', valuetext: '',
        // Without WebGL, dragging only moves the slider: the globe is drawn again when it is let go.
        oninput: v => { seaPlay(false); toSea(v, { push: !noBaseNow() }); },
        onchange: v => { if (noBaseNow()) { toSea(v, { push: false }); globe?.seaLevel(-seaDepth); } },
        // The keyboard goes SEA_STEP m at a time.
        onkeydown: e => {
          const by = ARROWS[e.key];
          if (!by) return;
          e.preventDefault();
          seaPlay(false);
          toSea(Math.round(seaDepth / SEA_STEP) * SEA_STEP + by * SEA_STEP);
        },
      },
      play: !reducedMotion() && { playing: Boolean(seaLoop?.on), onToggle: () => seaPlay(!seaLoop?.on), labels: ['layer.relief.play', 'layer.relief.pause'] },
      ends: [icon('depth'), icon('ice')],
    });
    drawSea();
    return seaUi.el;
  }
  // Leaving Topography: it stops, and opens on Today next time.
  function stopSea() {
    seaPlay(false);
    seaUi = null;
    cancelAnimationFrame(seaFrame);
    seaFrame = 0;
    seaDepth = 0;
    seaPhase = 0;
  }
  // ---------- Plates & volcanoes' moving continents ----------
  // From Pangaea, DRIFT_MAX million years ago, to Today (js/globe-clock.js driftAgeAt); today's map
  // fades out and the land moves (js/drift.js, js/globe.js drawDrift). It opens on Today, every time.
  let driftUi = null;      // its clockBar in the clock bar, while it shows
  let driftLoop = null;    // clockLoop while it plays
  let driftTime = 0;       // where the loop is, ms
  let driftSaid = null;    // what the label says, so it is only built again when that changes
  // The label: Today, or how many million years ago, with Pangaea or the last dinosaurs under it.
  function drawDriftBar() {
    if (!driftUi) return;
    const n = Math.round(driftAge);
    if (n !== driftSaid) {
      driftSaid = n;
      const ago = { n: millionsText(n) }, what = n === DRIFT_MAX ? 'pangaea' : n === DRIFT_DINOS ? 'dinosaurs' : null;
      mount(driftUi.name, n ? tx('layer.plates.ago', ago) : tx('layer.relief.today'),
        what && h('span', { class: 'gclock__month' }, tx(`layer.plates.${what}`)));
      driftUi.slider.setAttribute('aria-valuetext', !n ? label('layer.relief.today')
        : `${label('layer.plates.ago', ago)}${what ? `, ${label(`layer.plates.${what}`)}` : ''}`);
    }
    driftUi.slider.value = String(DRIFT_MAX - driftAge);
  }
  // To an age, and the globe with it. Leaving Today: an open volcano or a fan of pins goes.
  function setAge(age, { push = true } = {}) {
    if (!driftAge && age > 0) { closeVolcano(); fan = null; }
    driftAge = age;
    drawDriftBar();
    if (push) globe?.drift(driftAge);
  }
  // At most CLOCK_FPS times a second (a slider being dragged sends more).
  let driftFrame = 0, driftLast = -Infinity;
  function pushDrift() {
    if (driftFrame || shownLayer !== 'plates' || !globe) return;
    const go = now => {
      if (now - driftLast < 1000 / CLOCK_FPS - 2) { driftFrame = requestAnimationFrame(go); return; }
      driftFrame = 0;
      driftLast = now;
      globe?.drift(driftAge);
    };
    driftFrame = requestAnimationFrame(go);
  }
  function toAge(age, { push = true } = {}) {
    setAge(Math.max(0, Math.min(DRIFT_MAX, age)), { push: false });
    driftTime = driftTimeOf(driftAge);
    if (push) pushDrift();
  }
  // 250 million years ago → Today, again and again; from where it is after a scrub, from 250 at
  // Today. It waits and holds the globe still as the other clocks do. Without WebGL it goes
  // DRIFT_STEP million years at a time (and rests at the last dinosaurs all the same).
  function driftPlay(on) {
    if (on === Boolean(driftLoop?.on)) return;
    if (on) {
      const stepped = noBaseNow();
      if (!driftAge) { driftTime = 0; setAge(DRIFT_MAX); }
      driftLoop = clockLoop({
        advance: ms => {
          driftTime += ms;
          const age = driftAgeAt(driftTime);
          setAge(stepped && age !== DRIFT_DINOS ? Math.round(age / DRIFT_STEP) * DRIFT_STEP : age);
        },
        fps: CLOCK_FPS, stepMs: stepped ? DRIFT_STEP_MS : 0,
        held: () => Boolean(globe?.moving),
        tick: () => globe?.noteTouch(),
      });
      driftLoop.start();
    } else driftLoop?.stop();
    driftUi?.setPlaying(on);
  }
  // Its clock: ▶/⏸, how long ago, and a slider from Pangaea (the dinosaur) to Today (the globe).
  function driftBar() {
    driftSaid = null;
    driftUi = clockBar({
      cls: 'gclock--drift',
      slider: {
        min: 0, max: DRIFT_MAX, step: noBaseNow() ? DRIFT_STEP : 1, value: DRIFT_MAX - driftAge, label: 'layer.plates.when', valuetext: '',
        // Without WebGL, dragging only moves the slider: the globe is drawn again when it is let go.
        oninput: v => { driftPlay(false); toAge(DRIFT_MAX - v, { push: !noBaseNow() }); },
        onchange: v => { if (noBaseNow()) { toAge(DRIFT_MAX - v, { push: false }); globe?.drift(driftAge); } },
        // The keyboard goes DRIFT_STEP million years at a time, right towards Today.
        onkeydown: e => {
          const by = ARROWS[e.key];
          if (!by) return;
          e.preventDefault();
          driftPlay(false);
          toAge(Math.round(driftAge / DRIFT_STEP) * DRIFT_STEP - by * DRIFT_STEP);
        },
      },
      play: !reducedMotion() && { playing: Boolean(driftLoop?.on), onToggle: () => driftPlay(!driftLoop?.on), labels: ['layer.plates.play', 'layer.plates.pause'] },
      ends: [icon('prehistoric'), icon('globe')],
    });
    drawDriftBar();
    return driftUi.el;
  }
  // Leaving the layer: it stops, and opens on Today next time.
  function stopDrift() {
    driftPlay(false);
    driftUi = null;
    cancelAnimationFrame(driftFrame);
    driftFrame = 0;
    driftAge = 0;
    driftTime = 0;
    driftLand = null;
  }
  // ---------- Ocean depth's currents ----------
  // ▶/⏸ only: playing, the currents' dashes move the way the water flows (js/globe.js drawCurrents).
  // Paused, and with reduced motion (no bar at all), they stand still, their arrowheads showing the way.
  let flowUi = null;       // its clockBar, while it shows
  let flowLoop = null;     // clockLoop while it plays
  let flowPhase = 0;       // how far the dashes have moved, px
  function flowPlay(on) {
    if (on === Boolean(flowLoop?.on)) return;
    if (on) {
      flowLoop = clockLoop({
        advance: ms => { flowPhase += (ms * FLOW_PX_S) / 1000; globe?.updateLayer({ phase: flowPhase }); },
        fps: CLOCK_FPS, stepMs: noBaseNow() ? FLOW_STEP_MS : 0,
        held: () => Boolean(globe?.moving),
        tick: () => globe?.noteTouch(),
      });
      flowLoop.start();
    } else flowLoop?.stop();
    flowUi?.setPlaying(on);
  }
  function loopBar() {
    flowUi = clockBar({
      cls: 'gclock--loop', label: false,
      play: { playing: Boolean(flowLoop?.on), onToggle: () => flowPlay(!flowLoop?.on), labels: ['layer.depth.play', 'layer.depth.pause'] },
    });
    return flowUi.el;
  }
  // Leaving Ocean depth: it stops, and a current's name goes.
  function stopFlow() {
    flowPlay(false);
    flowUi = null;
    flowPhase = 0;
    hideCurrent();
  }
  // From a card: the animal and where it lives (its habitats), above the key.
  function cardNote() {
    if (!card) return null;
    const places = (card.biomes ?? []).map(id => state.regions.biomes.find(r => r.id === id)).filter(Boolean);
    return h('div', { class: 'gpanel__card' },
      h('p', { class: 'gpanel__name' }, nameBi(card.name)),
      places.length > 0 && h('p', { class: 'gpanel__habitat' },
        h('span', { class: 'gpanel__habitat-label' }, tx('info.habitat')), ' ',
        h('span', { 'aria-hidden': 'true' }, places.map(r => r.emoji).join(' ')), ' ',
        bi({ en: places.map(r => r.name.en).join(', '), zh: places.map(r => r.name.zh || r.name.en).join('、') })));
  }
  function drawPanel(L = panelLayer, failed = panelFailed) {
    panelLayer = L; panelFailed = failed;
    const info = INFO[L?.id ?? 'everywhere'];
    panel.dataset.layer = L?.id ?? 'everywhere';
    mount(hero, h('span', { class: 'gtile__emoji', 'aria-hidden': 'true' }, icon(L?.id ?? 'globe')),
      tx(L ? `layer.${L.id}` : info.title));
    mount(panelBody,
      cardNote(),
      info.key === 'temp' ? tempKey() : h('ul', { class: 'gkey' }, info.key.map((k, i) => keyItem(k, info.zones?.[i]))),
      h('section', { class: 'gpanel__what' },
        h('h3', { class: 'gpanel__heading' }, tx('info.what')),
        failed ? h('p', null, tx('layer.failed')) : info.what.map(k => h('p', null, tx(k))),
        !failed && h('div', { class: 'gpanel__art' }, ART[info.art]?.())),
      !failed && info.taiwan && !nearTaiwan && taiwanNote(info.taiwan),
      !failed && info.bounds && h('section', { class: 'gpanel__bounds' },
        h('h3', { class: 'gpanel__heading' }, tx('info.plates.bounds')),
        info.bounds.map(b => h('div', { class: 'gbound' },
          h('div', { class: 'gbound__art' }, ART[b.art]?.()),
          h('p', { class: 'gbound__name' }, tx(b.name)),
          h('p', { class: 'gbound__term' }, tx(b.term)),
          h('p', null, tx(b.text))))),
      !failed && h('section', { class: 'gpanel__more' },
        h('h3', { class: 'gpanel__heading' }, tx('info.more')),
        info.more.map(k => h('p', null, tx(k, { year: 2024 })))));
    // Zoomed in on Taiwan: its note comes first, above the key, marked.
    if (!failed && info.taiwan && nearTaiwan) panelBody.querySelector('.gkey, .gtemp').before(taiwanNote(info.taiwan));
    layoutPanel();
  }
  // The clock bar: for a layer with a clock (globe-info.js clock), along the bottom of the globe,
  // the panel open or not; hidden for the others, and for a layer that failed to load.
  function drawBar(L, failed = false) {
    // Reduced motion: a clock that is only ▶/⏸ has nothing left to show.
    const clock = !failed && INFO[L?.id]?.clock, kind = clock === 'loop' && reducedMotion() ? null : clock;
    closeWhen?.();
    monthUi = null;
    dayUi = null;
    seaUi = null;
    driftUi = null;
    flowUi = null;
    mount(clockEl, kind === 'year' ? yearBar() : kind === 'day' ? dayBar() : kind === 'sea-level' ? seaBar() : kind === 'drift' ? driftBar() : kind === 'loop' ? loopBar() : null);
    clockEl.classList.toggle('gclockbar--loop', kind === 'loop');
    clockEl.hidden = !kind;
    view.classList.toggle('has-clock', Boolean(kind));
    if (kind) clockEl.setAttribute('aria-label', label(`layer.${L.id}`));
    fitGlobe();
  }
  // Taiwan's note (Plates & volcanoes): why it has tall mountains, earthquakes and hot springs,
  // and the Tatun volcanoes. In the open panel (collapsed, the panel is the key only).
  const taiwanNote = n => h('section', { class: ['gpanel__taiwan', nearTaiwan && 'is-here'] },
    h('h3', { class: 'gpanel__heading' }, icon('where'), ' ', tx('info.plates.taiwan')),
    n.lines.map(k => h('p', null, tx(k))),
    h('p', { class: 'gpanel__aside' }, tx(n.more)));
  let nearTaiwan = false;
  function checkTaiwan(project, k) {
    const n = INFO[panelLayer?.id]?.taiwan;
    const near = Boolean(n) && k >= n.near && project(toVec(...n.at))[2] > 0.985; // within about 10° of the middle
    if (near !== nearTaiwan) { nearTaiwan = near; drawPanel(); }
  }
  function setPanel(open, { remember = true } = {}) {
    panel.dataset.state = open ? 'expanded' : 'collapsed';
    panelToggle.setAttribute('aria-expanded', String(open));
    panelToggle.setAttribute('aria-label', label(open ? 'info.collapse' : 'info.expand'));
    // The way it will move: a card grows down, a phone's strip grows up.
    const up = open === (panel.dataset.mode === 'side');
    mount(panelToggle, h('span', { class: 'gpanel__chevron', 'data-dir': up ? 'up' : 'down', 'aria-hidden': 'true' }));
    if (remember && panel.dataset.mode !== 'strip' && state.profile) updateProfile(state.profile.id, { globePanel: open ? 'expanded' : 'collapsed' }).catch(() => {});
    layoutPanel();
  }
  // Where the panel sits, and the room it leaves the globe.
  function layoutPanel() {
    const mode = panelMode(view.clientWidth);
    const over = mode === 'side' && view.clientWidth < view.clientHeight; // it floats over the globe
    panel.dataset.over = String(over);
    if (panel.dataset.mode !== mode) {
      panel.dataset.mode = mode;
      // A phone starts with the strip; a tablet as this explorer left it, portrait collapsed.
      const left = state.profile?.globePanel;
      setPanel(mode === 'strip' ? false : over ? left === 'expanded' : left !== 'collapsed', { remember: false });
      return;
    }
    closePanel = panel.dataset.state === 'expanded' && (mode !== 'side' || over) ? () => setPanel(false) : null;
    fitGlobe();
  }
  // The globe moves into the space the top row and the toolbar leave (and shrinks if it must).
  function fitGlobe() {
    if (!globe || sheet) return;
    const vb = view.getBoundingClientRect();
    const css = n => parseFloat(getComputedStyle(view).getPropertyValue(n)) || 0;
    const side = panel.dataset.mode === 'side';
    // The top row and the picker sit just right of the toolbar. The globe does too in
    // landscape; in portrait the toolbar floats over its corner and it keeps its full size.
    const room = side ? css('--gpanel-w') + 2 * css('--s-3') : 0;
    const left = panel.dataset.over === 'true' ? 0 : room;
    view.style.setProperty('--gtool-room', `${Math.round(room)}px`);
    view.style.setProperty('--gtool-top', `${Math.round(back ? back.getBoundingClientRect().bottom - vb.top : 0)}px`);
    const top = topRow.getBoundingClientRect().bottom - vb.top;
    view.style.setProperty('--gpanel-top', `${Math.round(top)}px`);
    // The clock bar: right of the toolbar where the globe is, the width of the screen where the
    // toolbar floats over it. The globe keeps clear of it, and so does a phone's strip.
    view.style.setProperty('--gclock-left', `${Math.round(left)}px`);
    const bar = clockEl.hidden ? 0 : vb.bottom - clockEl.getBoundingClientRect().top + css('--s-2');
    view.style.setProperty('--gclock-room', `${Math.round(bar)}px`);
    if (side) { globe.setRoom(top, bar, left); return; }
    // Phones: the globe keeps clear of the collapsed strip (above the clock bar); open, it goes over it.
    if (panel.dataset.state !== 'expanded') peek = vb.bottom - panel.getBoundingClientRect().top;
    globe.setRoom(top, peek, 0);
  }

  // Load a layer's data and show it on the globe (also used when the month changes).
  async function show(L) {
    wanted = L;
    hero.classList.add('is-loading');
    try {
      const spec = await (L.gpu && globe.usesBase ? L.gpu({ col, month: monthPos }) : L.load({ col, month: tempMonth }));
      if (wanted !== L || !globe) return;
      await globe.setLayer(spec);
      setPlateLabels(spec.plates?.motion);
      driftLand = spec.drift ?? null;
      if (driftAge) globe.drift(driftAge); // scrubbed while it loaded
      // The sun's own place at once (the layer was made for now), then once a minute while it is now.
      if (L.id === 'night') globe.updateLayer({ sun: daySun() });
      if (L.tick && !ticker) {
        ticker = setInterval(() => {
          if (L.id === 'night' && !dayClock.live) return;
          globe?.updateLayer(L.tick());
          if (L.id === 'night') drawDay();
        }, 60000);
      }
    } catch {
      if (wanted !== L || !globe) return;
      hero.classList.add('is-failed');
      stopDay();
      stopSea();
      stopDrift();
      stopFlow();
      play(false);
      drawPanel(L, true);
      drawBar(L, true);
      globe.setLayer(null).catch(() => {});
    } finally {
      if (wanted === L) hero.classList.remove('is-loading');
    }
  }

  function choose(id) {
    play(false);
    stopDay();
    stopSea();
    stopDrift();
    stopFlow();
    // Day & night opens on now.
    if (id === 'night') dayNow({ push: false });
    monthUi = null;
    shownLayer = id;
    clearInterval(ticker);
    ticker = 0;
    view.classList.toggle('has-layer', Boolean(id));
    tiles.forEach(el => el.setAttribute('aria-pressed', String(el.dataset.layer === (id ?? 'none'))));
    hero.classList.remove('is-failed', 'is-loading');
    const L = LAYERS.find(l => l.id === id);
    setPlateLabels(null);
    closeVolcano();
    if (!L) { wanted = null; drawPanel(null, false); drawBar(null); globe.setLayer(null).catch(() => {}); return; }
    drawPanel(L, false);
    drawBar(L);
    // Without the base renderer a year layer shows one picture a month: fetch the others in idle time.
    if (L.pictures && L !== tempLayer && globe.usesBase === false) whenIdle(() => import('../globegl.js').then(m => m.preloadPictures(L.pictures)).catch(() => {}));
    show(L);
  }
  if (shownLayer) choose(shownLayer); else drawPanel(null, false);
  // Once the globe is open and drawn: the home outlines, then the months, so Temperature is ready
  // when it is picked. The service worker keeps them for offline use.
  globe.ready.then(() => whenIdle(() => {
    if (!globe) return;
    globe.loadHome();
    if (globe.usesBase) globe.loadMonths(tempMonth);
    else import('../globegl.js').then(m => m.preloadPictures(tempLayer.pictures)).catch(() => {});
  })).catch(() => {});

  // ?debug=fps: the globe on window too, to put it at an exact view for comparing pictures.
  if (debug) window.wfGlobe = globe;
  const onResize = () => { measure(); layoutPanel(); };
  const onOnline = () => globe?.retry();
  window.addEventListener('resize', onResize);
  window.addEventListener('online', onOnline);
  return () => {
    play(false);
    stopDay();
    stopSea();
    stopDrift();
    stopFlow();
    clearInterval(ticker);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('online', onOnline);
    goBack = null;
    closePanel = null;
    closeVolc = null;
    closeCurrent = null;
    closeDrawer = null;
    closePicker = null;
    closeWhen = null;
    closeSheet({ animate: false });
    globe.destroy();
    globe = null;
    if (debug) delete window.wfGlobe;
  };
}

export function onKey(e) {
  if (!globe) return;
  if (e.key === 'Escape' && sheet) { e.preventDefault(); sheet.el.querySelector('.gsheet__close')?.click(); return; }
  if (e.key === 'Escape' && closeWhen) { e.preventDefault(); closeWhen(); return; }
  if (e.key === 'Escape' && closePicker) { e.preventDefault(); closePicker(); return; }
  if (e.key === 'Escape' && closeDrawer) { e.preventDefault(); closeDrawer(); return; }
  if (e.key === 'Escape' && closeVolc) { e.preventDefault(); closeVolc(); return; }
  if (e.key === 'Escape' && closeCurrent) { e.preventDefault(); closeCurrent(); return; }
  if (e.key === 'Escape' && closePanel) { e.preventDefault(); closePanel(); return; }
  if (e.key === 'Escape' && goBack) { e.preventDefault(); goBack(); return; }
  if (sheet) return;
  const moves = { ArrowLeft: [-15, 0], ArrowRight: [15, 0], ArrowUp: [0, 10], ArrowDown: [0, -10] };
  if (moves[e.key]) { e.preventDefault(); globe.spinBy(...moves[e.key]); }
  else if (e.key === '+' || e.key === '=') globe.zoomBy(1.6);
  else if (e.key === '-') globe.zoomBy(1 / 1.6);
}
