// Who to look for on the topic cards, in the real app in Chromium at the baseline tablet's size,
// both ways round: on the three cards with the owner's picks the 👀 stage lists those cards, in the
// owner's order, each a link to its card; Kenting and Migration have no picks yet, so the stage shows the
// placeholder and the back has their line to read.
//
// Skipped when the browser isn't installed: npx playwright install chromium
// Run: npm run test:browser -- tests/topic-who-touch.test.mjs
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

const LANDSCAPE = { width: 1280, height: 800 }, PORTRAIT = { width: 800, height: 1280 };

async function open(viewport, reducedMotion = 'no-preference') {
  const browser = await pw.chromium.launch();
  return setUp(browser, async () => {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: true, serviceWorkers: 'block', reducedMotion });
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
    const box = sel => page.evaluate(s => { const r = document.querySelector(s)?.getBoundingClientRect(); return r && { x: r.x, y: r.y, w: r.width, h: r.height }; }, sel);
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
      async tap(sel) {
        const b = await box(sel);
        await send('touchStart', [{ x: b.x + b.w / 2, y: b.y + b.h / 2, id: 1 }]);
        await wait(30);
        await send('touchEnd', []);
        await wait(200);
      },
      // What the Who stage shows, and the line under Who on the back.
      who: () => page.evaluate(() => {
        const stage = document.querySelector('.stage'), s = stage.getBoundingClientRect();
        const links = [...stage.querySelectorAll('.related a.related__item')];
        const first = links[0]?.getBoundingClientRect();
        return {
          view: stage.firstElementChild?.className,
          emoji: stage.querySelector('.stage-emoji')?.textContent ?? null,
          ids: links.map(a => decodeURIComponent(a.getAttribute('href').split('/').pop())),
          names: links.map(a => a.querySelector('.related__name .t-en, .related__name .t-any')?.textContent),
          firstOnStage: Boolean(first && first.height > 0 && first.top >= s.top - 1 && first.bottom <= s.bottom + 1),
          back: document.querySelector('.ff__section[data-heading="who"]')?.textContent ?? null,
        };
      }),
    };
    return f;
  });
}

const LAYOUTS = [['portrait', PORTRAIT], ['landscape', LANDSCAPE]];
const PICKS = [
  ['central-mountain-range', ['formosan-black-bear', 'taiwan-serow', 'mikado-pheasant', 'formosan-sambar-deer', 'formosan-landlocked-salmon'],
    ['Formosan Black Bear', 'Taiwan Serow', 'Mikado Pheasant', 'Formosan Sambar Deer', 'Formosan Landlocked Salmon'], /Mikado pheasants/],
  ['how-animals-fly', ['formosan-flying-fox', 'taiwan-blue-magpie', 'taiwan-barbet', 'atlas-moth'],
    ['Formosan Flying Fox', 'Taiwan Blue Magpie', 'Taiwan Barbet', 'Atlas Moth'], /a bat, a bird and a moth/],
  ['saving-the-formosan-black-bear', ['formosan-black-bear', 'leopard-cat', 'eurasian-otter', 'chinese-pangolin', 'formosan-landlocked-salmon'],
    ['Formosan Black Bear', 'Leopard Cat', 'Eurasian Otter', 'Chinese Pangolin', 'Formosan Landlocked Salmon'], /leopard cat and the otter/],
];
const TEXT_ONLY = [['kenting-coral-reefs', /sea turtles/], ['migration', /black-faced spoonbills/]];

for (const [where, viewport] of LAYOUTS) {
  test(`Who to look for: the picked cards on three topic cards, the placeholder on two (${where})`, { skip }, async () => {
    const f = await open(viewport);
    try {
      for (const [id, ids, names, line] of PICKS) {
        await f.card(id);
        await f.tap('.hbtn[data-heading="who"]');
        const got = await f.who();
        assert.match(got.view, /stage-related/, id);
        assert.deepEqual(got.ids, ids, `${id}: the owner's picks, in that order`);
        assert.deepEqual(got.names, names, id);
        assert.ok(got.firstOnStage, `${id}: the first one shows on the stage`);
        assert.match(got.back ?? '', line, `${id}: its line on the back`);
      }
      for (const [id, line] of TEXT_ONLY) {
        await f.card(id);
        await f.tap('.hbtn[data-heading="who"]');
        const got = await f.who();
        assert.match(got.view, /stage-placeholder/, `${id}: no picks yet`);
        assert.equal(got.emoji, '👀', id);
        assert.deepEqual(got.ids, [], id);
        assert.match(got.back ?? '', line, `${id}: its line on the back`);
      }
      assert.deepEqual(f.errors, []);
    } finally { await f.browser.close(); }
  });
}

test('a picked card on the Who stage opens that card', { skip }, async () => {
  const f = await open(PORTRAIT);
  try {
    await f.card('how-animals-fly');
    await f.tap('.hbtn[data-heading="who"]');
    await f.tap('.stage .related a.related__item');
    await f.page.waitForFunction(() => location.hash.endsWith('formosan-flying-fox'), null, { timeout: 4000 });
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});
