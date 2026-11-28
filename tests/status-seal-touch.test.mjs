// The Status seal (js/status-art.js) on the five cards off the Red List scale, in the real app in
// Chromium at the baseline tablet's size, both ways round: the Status heading shows the card's seal
// (its kind, its words), whole on the stage; a card with a rating keeps the scale; the cover and the
// back stay as they were.
//
// Skipped when the browser isn't installed: npx playwright install chromium
// Run: npm run test:browser -- tests/status-seal-touch.test.mjs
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
      // What the Status stage shows, and whether the seal's picture and words are whole on it.
      status: () => page.evaluate(() => {
        const stage = document.querySelector('.stage'), s = stage.getBoundingClientRect();
        const inside = el => { if (!el) return null; const r = el.getBoundingClientRect(); return r.width > 40 && r.left >= s.left - 1 && r.right <= s.right + 1 && r.top >= s.top - 1 && r.bottom <= s.bottom + 1; };
        const seal = stage.querySelector('.seal');
        return {
          view: stage.firstElementChild?.className,
          kind: seal?.dataset.status ?? null,
          words: seal?.querySelector('.seal__words .t-en, .seal__words .t-any')?.textContent ?? null,
          zh: seal?.querySelector('.seal__words .t-zh')?.textContent ?? null,
          scale: Boolean(stage.querySelector('.stage-status__scale')),
          artWhole: inside(seal?.querySelector('.seal__art')),
          wordsWhole: inside(seal?.querySelector('.seal__words')),
          artW: seal?.querySelector('.seal__art').getBoundingClientRect().width ?? 0,
          coverBadge: Boolean(document.querySelector('.card3d--front .badge--iucn')),
          sealsElsewhere: document.querySelectorAll('.seal').length - (seal ? 1 : 0),
        };
      }),
    };
    return f;
  });
}

const LAYOUTS = [['portrait', PORTRAIT], ['landscape', LANDSCAPE]];
const SEALS = [
  ['formosan-landlocked-salmon', 'treasure', 'National Treasure Fish', '國寶魚'],
  ['atlas-moth', 'ne', 'Not Evaluated', '未評估'],
  ['tardigrade-water-bear', 'ne', 'Not Evaluated', '未評估'],
  ['taiwan-cherry', 'ne', 'Not Evaluated', '未評估'],
  ['tyrannosaurus-rex', 'ex', 'Extinct', '滅絕'],
];

for (const [where, viewport] of LAYOUTS) {
  test(`the five cards off the Red List scale show their seal, whole on the stage (${where})`, { skip }, async () => {
    const f = await open(viewport);
    try {
      for (const [id, kind, en, zh] of SEALS) {
        await f.card(id);
        await f.tap('.hbtn[data-heading="status"]');
        const got = await f.status();
        assert.equal(got.view, 'stage-status', id);
        assert.equal(got.kind, kind, id);
        assert.deepEqual([got.words, got.zh], [en, zh], `${id}: its words, both languages`);
        assert.equal(got.scale, false, `${id}: no Red List scale`);
        assert.equal(got.artWhole, true, `${id}: the picture is whole on the stage`);
        assert.equal(got.wordsWhole, true, `${id}: and its words`);
        assert.ok(got.artW >= (where === 'portrait' ? 300 : 180), `${id}: big (${got.artW} px across)`);
        assert.equal(got.coverBadge, false, `${id}: the cover has no status badge, as before`);
        assert.equal(got.sealsElsewhere, 0, `${id}: the seal is only on the stage, not on the back`);
      }
      assert.deepEqual(f.errors, []);
    } finally { await f.browser.close(); }
  });
}

test('a card with a Red List rating keeps its scale and has no seal', { skip }, async () => {
  const f = await open(PORTRAIT);
  try {
    await f.card('eurasian-otter');
    await f.tap('.hbtn[data-heading="status"]');
    const got = await f.status();
    assert.equal(got.view, 'stage-status');
    assert.equal(got.scale, true);
    assert.equal(got.kind, null);
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});
