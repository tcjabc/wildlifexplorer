// Plates & volcanoes' moving continents, in the real app in Chromium: play moves the land and today's
// map goes (plate lines, relief), back at Today it returns as it was, leaving the layer resets it; the
// clock's rules (30 updates a second, waiting under a finger), the pins (T. rex alone), the fallback
// without WebGL and reduced motion. How smooth it is on the tablet is the owner's to check.
//
// Skipped when the browser isn't installed: npx playwright install chromium
// Run: npm run test:browser -- tests/globe-drift-touch.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { setUp } from './fixtures/browser.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const sharp = createRequire(import.meta.url)('sharp');
let pw = null;
try { pw = await import('playwright'); } catch { /* not installed */ }
const have = () => { try { return pw && existsSync(pw.chromium.executablePath()); } catch { return false; } };
const skip = !have() && 'chromium not installed';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };

let server, base;
before(async () => {
  server = createServer(async (req, res) => {
    try {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p.endsWith('/')) p += 'index.html';
      const file = path.join(ROOT, path.normalize(p));
      if (!file.startsWith(ROOT) || (await stat(file)).isDirectory()) throw new Error('no');
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
      res.end(await readFile(file));
    } catch { res.writeHead(404); res.end(); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://localhost:${server.address().port}/`;
});
after(() => server?.close());

const SLIDER = '.gclock--drift .gclock__slider';

// The Globe with Plates & volcanoes on. debug: 'fps', or 'fps,2d' for no WebGL base.
async function open({ debug = 'fps', reducedMotion = 'no-preference' } = {}) {
  const browser = await pw.chromium.launch();
  return setUp(browser, async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, serviceWorkers: 'block', reducedMotion });
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(base);
    await page.waitForFunction(() => !document.body.classList.contains('is-loading'), null, { timeout: 10000 });
    await page.evaluate(async () => { const s = await import('/js/store.js'); await s.createProfile({ name: 'Test', lang: 'both' }); });
    await page.goto(`${base}?debug=${debug}`);
    await page.click('.picker__item:not(.picker__item--add)', { timeout: 10000 });
    await page.waitForSelector('main[data-view="binder"]', { timeout: 10000 });
    await page.evaluate(() => { location.hash = '#/globe'; });
    await page.waitForFunction(() => window.wfGlobe, null, { timeout: 10000 });
    await page.evaluate(() => window.wfGlobe.ready);
    const f = {
      browser, page, errors,
      wait: ms => page.waitForTimeout(ms),
      async layer(id) {
        await page.locator('.gtile--hero').click();
        await page.locator(`.gtile[data-layer=${id}]`).click();
        await f.wait(300);
      },
      // A slider moved as a finger would: input while it moves, change as it is let go.
      async set(value, { release = true } = {}) {
        await page.evaluate(([s, v, r]) => {
          const el = document.querySelector(s);
          el.value = String(v);
          el.dispatchEvent(new Event('input', { bubbles: true }));
          if (r) el.dispatchEvent(new Event('change', { bubbles: true }));
        }, [SLIDER, value, release]);
        await f.wait(250);
      },
      age: () => page.evaluate(() => wfGlobe.driftNow().age),
      label: () => page.evaluate(() => document.querySelector('.gclock--drift .gclock__name').textContent),
      playing: () => page.evaluate(() => document.querySelector('.gclockbar .gclock__play')?.getAttribute('aria-pressed') === 'true'),
      look: async (lon, lat, k) => { await page.evaluate(([lon, lat, k]) => { wfGlobe.pause(true); wfGlobe.flyTo(lon, lat, k, { duration: 0 }); }, [lon, lat, k]); await f.wait(400); },
      // The colour drawn at a place (page px, from a screenshot: the base canvas can't be read back).
      async colour(lon, lat) {
        const at = await page.evaluate(([lon, lat]) => {
          const [x, y, z] = wfGlobe.at(lon, lat), r = document.querySelector('.globe__canvas--over').getBoundingClientRect();
          return z > 0 ? { x: Math.round(r.left + x), y: Math.round(r.top + y) } : null;
        }, [lon, lat]);
        assert.ok(at, 'the place is on the near side');
        const png = await page.screenshot({ type: 'png', clip: { x: at.x - 1, y: at.y - 1, width: 3, height: 3 } });
        const { data } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
        return [data[12], data[13], data[14]]; // the middle of the 3 × 3
      },
      token: name => page.evaluate(n => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name),
    };
    await f.layer('plates');
    await page.waitForSelector(SLIDER, { timeout: 10000 });
    return f;
  });
}
const run = (name, fn, opts) => test(name, { skip }, async () => {
  const f = await open(opts);
  try { await fn(f); assert.deepEqual(f.errors, []); } finally { await f.browser.close(); }
});
const hex = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// The slider runs from 250 (left, 0) to Today (right, 250).
const back = (f, age, opts) => f.set(250 - age, opts);
// The globe as drawn, without the frame rate ?debug=fps writes over it.
const picture = async f => { await f.page.locator('.globe__fps').evaluate(el => { el.style.visibility = 'hidden'; }); return (await sharp(await f.page.locator('.globe__stage').screenshot()).removeAlpha().raw().toBuffer()); };
const differ = (a, b) => { let n = 0; for (let i = 0; i < a.length; i += 3) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 24) n++; return n / (a.length / 3); };
const near = (a, b, d = 12) => dist(a, b) < d;

run('back in time: India is sea, the land is where it was; at Today the map returns exactly', async f => {
  await f.look(75, 5, 1);
  const sea = hex(await f.token('--c-map-sea')), land = hex(await f.token('--c-map-land'));
  const today = await picture(f);
  assert.match(await f.label(), /Today/);
  await back(f, 66);
  assert.equal(await f.age(), 66);
  assert.match(await f.label(), /66 million years ago.*6600萬年前.*Last dinosaurs.*最後的恐龍/);
  // India lay off Madagascar: its middle today is open sea, flat; and it is flat green where it was.
  assert.ok(near(await f.colour(77, 21), sea, 20), `${await f.colour(77, 21)}`);
  assert.ok(near(await f.colour(66, -26), land), `${await f.colour(66, -26)}`);
  assert.deepEqual(await f.page.evaluate(() => wfGlobe.volcanoesShown()), [], 'no volcanoes');
  assert.equal(await f.page.locator('.gplate:not(.is-off)').count(), 0, 'no plate names');
  await back(f, 0);
  const again = await picture(f);
  assert.ok(differ(today, again) < 0.0001, `the same picture as before: ${differ(today, again)}`);
  assert.ok((await f.page.evaluate(() => wfGlobe.volcanoesShown().length)) > 0);
  await back(f, 250);
  assert.match(await f.label(), /250 million years ago.*2億5000萬年前.*Pangaea.*盤古大陸/);
});

run('playing: from 250 at Today, moving, at most 30 updates a second, waiting under a finger; on from a scrub; reset on leaving', async f => {
  await f.page.evaluate(() => { window.pushes = 0; const d = wfGlobe.drift; wfGlobe.drift = a => { window.pushes++; return d(a); }; });
  await f.page.click('.gclockbar .gclock__play');
  assert.equal(await f.playing(), true);
  await f.wait(300);
  assert.equal(await f.age(), 250, 'resting on Pangaea');
  await f.wait(3700);
  const a = await f.age();
  assert.ok(a < 245 && a > 190, `moving: ${a}`);
  const rate = (await f.page.evaluate(() => window.pushes)) / 4;
  assert.ok(rate <= 31 && rate >= 15, `${rate.toFixed(1)} updates a second`);
  const r = await f.page.evaluate(() => { const b = document.querySelector('.globe__canvas--over').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
  await f.page.mouse.move(r.x, r.y);
  await f.page.mouse.down();
  const held = await f.age();
  await f.wait(600);
  assert.equal(await f.age(), held, 'nothing moves while it is held');
  await f.page.mouse.up();
  await f.wait(700);
  assert.ok((await f.age()) < held, 'and goes on once let go');
  await back(f, 100);
  assert.equal(await f.playing(), false, 'a scrub stops it');
  await f.page.click('.gclockbar .gclock__play');
  await f.wait(500);
  const on = await f.age();
  assert.ok(on < 100 && on > 80, `on from 100: ${on}`);
  await f.layer('depth');
  assert.equal((await f.page.evaluate(() => wfGlobe.driftNow())).pieces, 0);
  await f.layer('plates');
  assert.equal(await f.age(), 0);
  assert.equal(await f.playing(), false);
  assert.match(await f.label(), /Today/);
});

run('on a phone the longest labels stay inside the bar and leave the slider room', async f => {
  await f.page.setViewportSize({ width: 390, height: 844 });
  for (const age of [250, 66, 0]) {
    await back(f, age);
    const r = await f.page.evaluate(() => {
      const box = s => document.querySelector(s).getBoundingClientRect();
      const bar = box('.gclockbar'), name = box('.gclock__name'), slider = box('.gclock__slider');
      const ends = [...document.querySelectorAll('.gclock__end')].map(e => e.getBoundingClientRect().right);
      return { slider: slider.width, above: bar.top - name.top, below: name.bottom - bar.bottom, right: Math.max(...ends) - bar.right };
    });
    assert.ok(r.slider >= 48 && r.above <= 0 && r.below <= 0 && r.right <= 0, `${age}: ${JSON.stringify(r)}`);
  }
});

run('the arrow keys go ten million years', async f => {
  await f.page.focus(SLIDER);
  await f.page.keyboard.press('ArrowLeft');
  await f.page.keyboard.press('ArrowLeft');
  await f.wait(150);
  assert.equal(await f.age(), 20);
  await f.page.keyboard.press('ArrowRight');
  await f.wait(150);
  assert.equal(await f.age(), 10);
});

run('the pins: away long ago, but for T. rex in its own time, at its fossil site on its plate', async f => {
  // Two collected cards, T. rex and a lion, and the Globe opened again.
  await f.page.evaluate(async () => {
    const { state } = await import('/js/store.js');
    for (const id of ['tyrannosaurus-rex', 'african-lion']) state.collected[id] = new Date().toISOString();
    location.hash = '#/binder';
  });
  await f.page.waitForSelector('main[data-view="binder"]');
  await f.page.evaluate(() => { location.hash = '#/globe'; });
  await f.page.waitForSelector('.gpin', { state: 'attached' });
  await f.page.waitForSelector(SLIDER);
  await f.wait(800);
  const shown = () => f.page.evaluate(() => [...document.querySelectorAll('.gpin:not(.is-off)')].map(e => e.getAttribute('aria-label')));
  await f.look(-60, 40, 1);
  const today = await shown();
  assert.ok(today.length > 0, 'pins today');
  await back(f, 68);
  const then = await shown();
  await back(f, 100);
  assert.deepEqual(await shown(), [], 'none at 100');
  await back(f, 61);
  assert.deepEqual(await shown(), [], 'none at 61');
  assert.ok(then.length === 1 && /rex/i.test(then[0]), `T. rex alone at 68: ${then}`);
  await back(f, 0);
  assert.deepEqual(await shown(), today);
});

run('without the WebGL base: ten million years a step, drawn once the slider is let go', async f => {
  await f.look(75, 5, 1);
  const sea = hex(await f.token('--c-map-sea'));
  assert.equal(await f.page.evaluate(s => document.querySelector(s).step, SLIDER), '10');
  await back(f, 70, { release: false });
  assert.equal(await f.age(), 0, 'dragging only moves the slider');
  await back(f, 70);
  assert.equal(await f.age(), 70);
  assert.ok(near(await f.colour(77, 21), sea, 20));
}, { debug: 'fps,2d' });

run('reduced motion: the slider only', async f => {
  assert.equal(await f.page.locator('.gclockbar .gclock__play').count(), 0);
  await back(f, 150);
  assert.equal(await f.age(), 150);
}, { reducedMotion: 'reduce' });
