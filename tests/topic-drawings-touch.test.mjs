// The topic drawings (js/topic-art.js, js/taiwan-art.js) on their stages, in the real app in Chromium:
// on the G Pad both ways round they are the compositions the owner approved; on a phone held
// upright (a stage taller than 1.2 : 1) the balance and the plates slice switch to their tall ones;
// in every case the bear, the grown-ups, the arrows and the peaks are whole on the stage; and the
// stage draws its picture again when it changes shape. The topic photos: the 13 slots the owner
// picked show their photo, loaded, with its own alt text and focus, credited by its 📷; the bear's Did
// You Know keeps its placeholder. The four drawn in v85 (the bear's count bars, Kenting's reef share,
// Migration's seasons, How Animals Fly's day and night): each takes the stage's shape, every part
// whole on it, at phone portrait and the G Pad both ways, and drawn again when the stage changes shape.
//
// Skipped when the browser isn't installed: npx playwright install chromium
// Run: npm run test:browser -- tests/topic-drawings-touch.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setUp } from './fixtures/browser.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
let pw = null;
try { pw = await import('playwright'); } catch { /* not installed */ }
const have = () => { try { return pw && existsSync(pw.chromium.executablePath()); } catch { return false; } };
const skip = !have() && 'chromium not installed';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.webp': 'image/webp' };
let server, url;
before(async () => {
  server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    try {
      const file = path === '/' ? 'index.html' : path.slice(1);
      const body = await readFile(ROOT + file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
      res.end(body);
    } catch { res.writeHead(404); res.end(); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${server.address().port}/`;
});
after(() => server?.close());

const LANDSCAPE = { width: 1280, height: 800 }, PORTRAIT = { width: 800, height: 1280 }, PHONE = { width: 375, height: 812 };

async function open(viewport) {
  const browser = await pw.chromium.launch();
  return setUp(browser, async () => {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: true, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => { speechSynthesis.speak = () => {}; speechSynthesis.cancel = () => {}; });
    await page.goto(url);
    await page.waitForFunction(() => !document.body.classList.contains('is-loading'), null, { timeout: 10000 });
    await page.evaluate(async () => { const s = await import('/js/store.js'); await s.createProfile({ name: 'Test', lang: 'en' }); });
    await page.reload();
    await page.click('.picker__item:not(.picker__item--add)', { timeout: 10000 });
    await page.waitForSelector('main[data-view="binder"]', { timeout: 10000 });
    await page.evaluate(async () => {
      const store = await import('/js/store.js');
      for (const c of store.state.cards) store.state.collected[c.id] = { cardId: c.id };
    });
    const cdp = await ctx.newCDPSession(page);
    const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    const wait = ms => page.waitForTimeout(ms);
    const f = {
      browser, page, errors, wait,
      async card(id) {
        await page.evaluate(i => { location.hash = `#/card/${encodeURIComponent(i)}`; }, id);
        await page.waitForSelector('.viewer .card3d');
        await page.waitForFunction(i => document.querySelector('.viewer__bar') && location.hash.endsWith(i), id);
        await f.rests();
      },
      rests: () => wait(40).then(() => page.waitForFunction(() => {
        const s = document.querySelector('.viewer__stage');
        return s && !s.classList.contains('is-3d');
      }, null, { timeout: 4000 })),
      // A touch in the middle of a heading button.
      async tap(sel) {
        const b = await page.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, sel);
        await send('touchStart', [{ ...b, id: 1 }]);
        await wait(30);
        await send('touchEnd', []);
        await wait(250);
      },
      // What the stage shows: its drawing, the stage's shape, and whether the parts that must not be
      // cut off are whole on it.
      drawing: () => page.evaluate(() => {
        const stage = document.querySelector('.stage'), s = stage.getBoundingClientRect();
        const art = stage.querySelector('.stage-drawing svg');
        const whole = sel => [...stage.querySelectorAll(sel)].map(el => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.left >= s.left - 1 && r.right <= s.right + 1 && r.top >= s.top - 1 && r.bottom <= s.bottom + 1;
        });
        return {
          view: stage.firstElementChild?.className,
          aspect: stage.offsetHeight / stage.offsetWidth,
          dataAspect: stage.querySelector('.stage-drawing')?.dataset.aspect ?? null,
          cls: art?.getAttribute('class') ?? null,
          viewBox: art?.getAttribute('viewBox')?.split(' ').map(Number) ?? null,
          figures: whole('.tart__figure'), push: whole('.tart__push, .art__rise'), peaks: whole('.tart__peak'), flows: whole('.tart__flow'),
          loaded: [...stage.querySelectorAll('image')].map(i => i.getAttribute('href')),
        };
      }),
    };
    return f;
  });
}

const PICS = [
  ['central-mountain-range', 'what', 'twmap tart'],
  ['central-mountain-range', 'wow', 'twmap tart'],
  ['central-mountain-range', 'how', 'tart tart--slice'],
  ['saving-the-formosan-black-bear', 'wow', 'tart tart--balance'],
];
const allWhole = (list, what, id) => assert.ok(list.every(Boolean), `${id}: every ${what} whole on the stage (${list})`);

// The four new drawings: their class, and the parts that must all be whole on the stage, how many.
const NEW = [
  ['saving-the-formosan-black-bear', 'what', 'tart tart--bars', { '.tart__bar': 2, '.tart__figure': 2 }],
  ['kenting-coral-reefs', 'wow', 'tart tart--share', { '.tart__cell': 101, '.tart__fish': 4, '.tart__fish--reef': 1 }],
  ['migration', 'when', 'tart tart--seasons', { '.tart__arrow': 2, '.tart__arrowhead': 2, '.tart__bird': 4, '.tart__leaf': 3 }],
  ['how-animals-fly', 'when', 'tart tart--daynight', { '.tart__sun': 1, '.tart__bird--day': 1, '.tart__moon': 1, '.tart__bat': 1, '.tart__moth': 2, '.tart__star': 5 }],
];

// Where a part sits on the screen, and whether it is whole on the stage.
const parts = (f, sels) => f.page.evaluate(list => {
  const s = document.querySelector('.stage').getBoundingClientRect();
  return Object.fromEntries(list.map(sel => [sel, [...document.querySelectorAll(`.stage .stage-drawing ${sel}`)].map(el => {
    const r = el.getBoundingClientRect();
    return {
      x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height, top: r.top, bottom: r.bottom,
      // A straight up-and-down arrow has no width, only height.
      whole: (r.width > 0 || r.height > 0) && r.left >= s.left - 1 && r.right <= s.right + 1 && r.top >= s.top - 1 && r.bottom <= s.bottom + 1,
    };
  })]));
}, sels);

const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a.toFixed(3)}, expected ${b.toFixed(3)}`);

async function checkNew(f, where) {
  for (const [id, heading, cls, want] of NEW) {
    await f.card(id);
    await f.tap(`.hbtn[data-heading="${heading}"]`);
    const d = await f.drawing(), key = `${id}/${heading} (${where})`;
    assert.equal(d.view, 'stage-drawing', key);
    assert.equal(d.cls, cls, key);
    // The frame takes the stage's shape: 200 wide, as tall as the stage allows.
    assert.equal(d.viewBox[2], 200, key);
    near(d.viewBox[3], 200 * Math.min(1.45, Math.max(0.62, d.aspect)), 1.5, `${key}: frame height`);
    const got = await parts(f, [...Object.keys(want), '.tart__arrowhead--autumn', '.tart__arrowhead--spring', '.tart__cell--reef']);
    for (const [sel, n] of Object.entries(want)) {
      assert.equal(got[sel].length, n, `${key}: ${n} x ${sel}`);
      assert.ok(got[sel].every(x => x.whole), `${key}: every ${sel} whole on the stage`);
    }
    const stacked = d.aspect > 0.95;
    if (heading === 'what') {
      // Two bars the same width, standing on one ground; then is 4 blocks, now 12; the bear on each.
      const [then, now] = got['.tart__bar'], [a, b] = got['.tart__figure'];
      near(then.w, now.w, 0.5, `${key}: the same width`);
      near(then.bottom, now.bottom, 0.5, `${key}: on one ground`);
      near(then.h / now.h, 400 / 1200, 0.01, `${key}: heights in proportion`);
      assert.ok(a.bottom <= then.top + 1 && b.bottom <= now.top + 1, `${key}: the bear on top of each bar`);
      assert.deepEqual(d.loaded, ['img/silhouettes/formosan-black-bear-1b3f8e.svg', 'img/silhouettes/formosan-black-bear-1b3f8e.svg']);
    } else if (id === 'kenting-coral-reefs') {
      // The reefs: 0.7 of one square of the hundred; one fish in four in the reef's colour.
      const [reef] = got['.tart__cell--reef'], cell = got['.tart__cell'][0];
      near(reef.w / cell.w, 0.7, 0.02, `${key}: the reefs' part of one square`);
      const fish = got['.tart__fish'], grid = got['.tart__cell'];
      const below = Math.min(...fish.map(x => x.top)) >= Math.max(...grid.map(x => x.bottom)) - 1;
      const beside = Math.min(...fish.map(x => x.x)) > Math.max(...grid.map(x => x.x));
      assert.ok(stacked ? below : beside, `${key}: the fish ${stacked ? 'under' : 'beside'} the floor`);
    } else if (id === 'migration') {
      // Autumn's arrow points down (south), spring's up (north).
      const [autumn] = got['.tart__arrowhead--autumn'], [spring] = got['.tart__arrowhead--spring'];
      const arrows = got['.tart__arrow'], mid = (arrows[0].top + arrows[0].bottom) / 2;
      assert.ok(autumn.y > mid && spring.y < mid, `${key}: autumn down, spring up`);
      assert.ok(autumn.x < spring.x, `${key}: autumn on the left`);
    } else {
      // The sun and the bird on the day side; the moon, the bat and the moth on the night side.
      const [sun] = got['.tart__sun'], [bird] = got['.tart__bird--day'], [moon] = got['.tart__moon'], [bat] = got['.tart__bat'];
      const axis = stacked ? 'y' : 'x';
      for (const night of [moon, bat, ...got['.tart__moth']]) {
        for (const day of [sun, bird]) assert.ok(day[axis] < night[axis], `${key}: day ${stacked ? 'above' : 'left of'} night`);
      }
    }
  }
}

async function check(f, where, tall) {
  const got = {};
  for (const [id, heading, cls] of PICS) {
    await f.card(id);
    await f.tap(`.hbtn[data-heading="${heading}"]`);
    const d = await f.drawing();
    const key = `${id}/${heading}`;
    assert.equal(d.view, 'stage-drawing', key);
    assert.equal(d.cls, cls, key);
    assert.equal(d.aspect > 1.2, tall, `${key}: ${where}'s stage is ${d.aspect.toFixed(2)} : 1`);
    allWhole(d.peaks, 'peak', key);
    allWhole(d.flows, 'arrow', key);
    allWhole(d.push, 'arrow', key);
    allWhole(d.figures, 'figure', key);
    got[key] = d;
  }
  const bear = got['saving-the-formosan-black-bear/wow'], slice = got['central-mountain-range/how'];
  assert.equal(bear.figures.length, 4, 'the bear and 3 grown-ups');
  assert.deepEqual(bear.loaded, ['img/silhouettes/formosan-black-bear-1b3f8e.svg', 'assets/grown-up.svg', 'assets/grown-up.svg', 'assets/grown-up.svg']);
  assert.equal(got['central-mountain-range/what'].peaks.length, 11, 'the peaks down the ridge');
  assert.equal(got['central-mountain-range/wow'].flows.length, 6, 'three ways west, three east');
  assert.equal(slice.push.length, 3, 'two push arrows and the rise');
  return { bear, slice };
}

for (const [where, viewport] of [['G Pad portrait', PORTRAIT], ['G Pad landscape', LANDSCAPE]]) {
  test(`${where}: the approved compositions, nothing cut off`, { skip }, async () => {
    const f = await open(viewport);
    try {
      const { bear, slice } = await check(f, where, false);
      assert.deepEqual(slice.viewBox, [0, 0, 200, 120], 'the slice as approved');
      assert.deepEqual(bear.viewBox, [-327, 40, 654, 300], 'the balance as approved');
      await checkNew(f, where);
      assert.deepEqual(f.errors, []);
    } finally { await f.browser.close(); }
  });
}

test('phone held upright: the balance and the slice switch to their tall compositions, nothing cut off', { skip }, async () => {
  const f = await open(PHONE);
  try {
    const { bear, slice } = await check(f, 'phone portrait', true);
    assert.ok(slice.viewBox[3] > 120 * 1.5, `the slice stands taller: ${slice.viewBox}`);
    assert.ok(bear.viewBox[2] < 654 * 0.8, `the balance is narrower, so its figures are bigger: ${bear.viewBox}`);
    assert.ok(bear.viewBox[3] > 300, `and taller, filling the stage: ${bear.viewBox}`);
    await checkNew(f, 'phone portrait');
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

test('the stage draws its picture again when it changes shape, and each heading shows its own', { skip }, async () => {
  const f = await open(PORTRAIT);
  try {
    await f.card('saving-the-formosan-black-bear');
    await f.tap('.hbtn[data-heading="wow"]');
    const before = await f.drawing();
    assert.equal(before.aspect > 1.2, false);
    await f.page.setViewportSize(PHONE);
    await f.page.waitForFunction(was => {
      const d = document.querySelector('.stage .stage-drawing');
      return d && d.dataset.aspect !== was;
    }, before.dataAspect, { timeout: 4000 });
    const after = await f.drawing();
    assert.ok(after.aspect > 1.2, `a phone's stage now: ${after.aspect.toFixed(2)} : 1`);
    assert.ok(after.viewBox[2] < before.viewBox[2], `the tall balance: ${before.viewBox} → ${after.viewBox}`);
    allWhole(after.figures, 'figure', 'after the change');
    await f.page.setViewportSize(PORTRAIT);
    await f.page.waitForFunction(was => document.querySelector('.stage .stage-drawing')?.dataset.aspect !== was, after.dataAspect, { timeout: 4000 });
    assert.deepEqual((await f.drawing()).viewBox, before.viewBox, 'and back as it was');
    // One card, three drawings: each heading shows its own; a heading with a photo, its photo.
    await f.card('central-mountain-range');
    const shown = [];
    for (const heading of ['what', 'wow', 'how']) {
      await f.tap(`.hbtn[data-heading="${heading}"]`);
      shown.push((await f.drawing()).cls);
    }
    assert.deepEqual(shown, ['twmap tart', 'twmap tart', 'tart tart--slice']);
    await f.tap('.hbtn[data-heading="when"]');
    assert.match((await f.drawing()).view, /stage-picture/, 'When: its photo');
    await f.tap('.hbtn[data-heading="wow"]');
    assert.equal((await f.drawing()).flows.length, 6, 'the rain map again, drawn for Wow');
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

test('the four new drawings are drawn again when the stage changes shape, every part still whole', { skip }, async () => {
  const f = await open(PORTRAIT);
  try {
    for (const [id, heading, cls, want] of NEW) {
      await f.page.setViewportSize(PORTRAIT);
      await f.card(id);
      await f.tap(`.hbtn[data-heading="${heading}"]`);
      const before = await f.drawing(), key = `${id}/${heading}`;
      assert.equal(before.cls, cls, key);
      await f.page.setViewportSize(PHONE);
      await f.page.waitForFunction(was => {
        const d = document.querySelector('.stage .stage-drawing');
        return d && d.dataset.aspect !== was;
      }, before.dataAspect, { timeout: 4000 });
      const after = await f.drawing();
      assert.ok(after.viewBox[3] > before.viewBox[3] + 20, `${key}: the frame stands taller on the phone: ${before.viewBox} -> ${after.viewBox}`);
      const got = await parts(f, Object.keys(want));
      for (const [sel, n] of Object.entries(want)) {
        assert.equal(got[sel].length, n, `${key}: still ${n} x ${sel}`);
        assert.ok(got[sel].every(x => x.whole), `${key}: every ${sel} still whole`);
      }
      await f.page.setViewportSize(PORTRAIT);
      await f.page.waitForFunction(was => document.querySelector('.stage .stage-drawing')?.dataset.aspect !== was, after.dataAspect, { timeout: 4000 });
      assert.deepEqual((await f.drawing()).viewBox, before.viewBox, `${key}: and back as it was`);
    }
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});

const PHOTOS = [
  ['how-animals-fly', 'wow'], ['how-animals-fly', 'dyk'], ['how-animals-fly', 'help'],
  ['migration', 'who'], ['migration', 'wow'], ['migration', 'dyk'], ['migration', 'what'], ['migration', 'help'],
  ['kenting-coral-reefs', 'what'], ['kenting-coral-reefs', 'who'],
  ['central-mountain-range', 'when'], ['central-mountain-range', 'help'], ['central-mountain-range', 'dyk'],
];

for (const [where, viewport] of [['phone portrait', PHONE], ['G Pad portrait', PORTRAIT], ['G Pad landscape', LANDSCAPE]]) {
  test(`the 13 topic photos show, loaded, with their alt text and focus; the bear's Did You Know keeps its bulb (${where})`, { skip }, async () => {
    const f = await open(viewport);
    try {
      const cards = await f.page.evaluate(() => fetch('/data/animals.json').then(r => r.json()));
      for (const [id, heading] of PHOTOS) {
        const entry = cards.find(c => c.id === id).stage[heading];
        await f.card(id);
        await f.tap(`.hbtn[data-heading="${heading}"]`);
        const got = await f.page.evaluate(async () => {
          const img = document.querySelector('.stage .stage-picture img.pic');
          if (img && !img.complete) await new Promise(r => { img.onload = img.onerror = r; });
          return img && { view: document.querySelector('.stage').firstElementChild.className, src: img.getAttribute('src'), alt: img.alt, w: img.naturalWidth, pos: img.style.objectPosition, fit: getComputedStyle(img).objectFit };
        });
        const key = `${id}/${heading}`;
        assert.ok(got, `${key}: a photo on the stage`);
        assert.match(got.view, /stage-picture/, key);
        assert.equal(got.src, entry.image, key);
        assert.ok(got.w > 0, `${key}: loaded`);
        assert.equal(got.alt, entry.alt.en, `${key}: its own alt text (an English profile)`);
        assert.equal(got.pos, `${+(entry.focus.x * 100).toFixed(1)}% ${+(entry.focus.y * 100).toFixed(1)}%`, `${key}: its focus`);
        assert.equal(got.fit, 'cover', `${key}: fills the stage`);
      }
      // The 📷 credits the photo showing, under its heading's name.
      await f.page.click('.stage .stage-picture .cover__credit');
      const sheet = await f.page.evaluate(() => document.querySelector('dialog[open] .card-credits')?.textContent ?? '');
      assert.match(sheet, /Did You Know photo/);
      assert.match(sheet, /CHONG HSI CHE/);
      assert.match(sheet, /CC BY-SA 4\.0/);
      await f.page.keyboard.press('Escape');
      await f.card('saving-the-formosan-black-bear');
      await f.tap('.hbtn[data-heading="dyk"]');
      assert.equal(await f.page.evaluate(() => document.querySelector('.stage .stage-emoji .icon')?.dataset.icon), 'bulb', 'the bear\'s Did You Know: still its placeholder');
      assert.deepEqual(f.errors, []);
    } finally { await f.browser.close(); }
  });
}
