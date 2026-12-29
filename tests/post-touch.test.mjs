// A pack opened by touch (js/reveal.js, js/post.js), in the real app in Chromium at the baseline
// tablet's size: the postcard, the strip half peeled and closed again, a full swipe to the left, a
// card flicked into the binder, and the clue's card last. How it feels on the tablet can't be tested here.
//
// Skipped when the browser isn't installed: npx playwright install chromium
// Run: npm run test:browser -- tests/post-touch.test.mjs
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

// A new explorer in parent preview (so pack 1 has arrived), with that pack's postcard showing.
async function openPack() {
  const browser = await pw.chromium.launch();
  return setUp(browser, async () => {
    const ctx = await browser.newContext({ viewport: { width: 800, height: 1280 }, deviceScaleFactor: 1, hasTouch: true, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(url);
    await page.waitForFunction(() => !document.body.classList.contains('is-loading'), null, { timeout: 10000 });
    await page.evaluate(async () => {
      const store = await import('/js/store.js');
      const p = await store.createProfile({ name: 'Test', lang: 'en' });
      await store.updateProfile(p.id, { parent: { preview: true } });
    });
    await page.reload();
    await page.click('.picker__item:not(.picker__item--add)', { timeout: 10000 });
    await page.waitForSelector('main[data-view="binder"]', { timeout: 10000 });
    await page.click('.notice .btn--accent');
    await page.waitForSelector('.post.is-reading .postcard');
    const cdp = await ctx.newCDPSession(page);
    const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    const box = sel => page.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }, sel);
    return {
      browser, page, errors, box, send,
      wait: ms => page.waitForTimeout(ms),
      async drag(from, to, { lift = true, steps = 8 } = {}) {
        await send('touchStart', [{ ...from, id: 1 }]);
        for (let i = 1; i <= steps; i++) {
          await send('touchMove', [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps, id: 1 }]);
          await page.waitForTimeout(16);
        }
        if (lift) await send('touchEnd', []);
      },
      collected: () => page.evaluate(async () => Object.keys((await import('/js/store.js')).state.collected)),
      // Card n (from 1) is out, at rest, with its button.
      card: n => page.waitForFunction(k => document.querySelectorAll('.pack__card.is-out').length === k && !document.querySelector('.reveal__actions').hidden, n, { timeout: 8000 }),
      // The names on the prints that are out and still here.
      out: () => page.evaluate(() => [...document.querySelectorAll('.pack__card.is-out')].filter(e => !e.hidden).map(e => e.querySelector('.print__name .t-en').textContent)),
    };
  });
}

test('pack 1 by touch: postcard, half a swipe, a swipe to the left, a flick, and the clue\'s card last', { skip }, async () => {
  const f = await openPack();
  try {
    // The postcard: the clue, with its sender's face the size of a stamp, and nothing collected yet.
    assert.match(await f.page.textContent('.postcard__clue'), /white V-shaped mark/);
    const card = await f.box('.postcard'), face = await f.box('.postcard .stamp .sender');
    assert.ok(face.w < card.w / 4, `the stamp's face is ${face.w} px of ${card.w}`);
    await f.wait(300);
    const button = await f.box('.reveal__scene > .btn--big');
    await f.drag({ x: button.x + button.w / 2, y: button.y + button.h / 2 }, { x: button.x + button.w / 2, y: button.y + button.h / 2 }, { steps: 1 });
    await f.page.waitForSelector('.post:not(.is-reading)');
    await f.wait(900); // the envelope settles

    // Half a swipe peels the strip under the finger, and it closes up again.
    const p = await f.box('.pack'), y = p.y + p.h * 0.075;
    await f.drag({ x: p.x + 6, y }, { x: p.x + 6 + p.w * 0.5, y }, { lift: false });
    assert.equal(await f.page.evaluate(() => document.querySelector('.pack__curl').hidden), false, 'the strip peels');
    await f.send('touchEnd', []);
    await f.page.waitForFunction(() => document.querySelector('.pack__curl').hidden && !document.querySelector('.pack.is-cutting'), null, { timeout: 3000 });
    assert.deepEqual(await f.collected(), [], 'still sealed');

    // All the way, to the left.
    await f.drag({ x: p.x + p.w - 6, y }, { x: p.x + p.w * 0.1, y });
    await f.page.waitForSelector('.pack.is-cut', { timeout: 3000 });
    assert.equal((await f.collected()).length, 3, 'collected as it opens');

    // A flick up sends the first card to the binder; a small drag wouldn't.
    await f.card(1);
    const c = await f.box('.pack__card.is-out'), mid = { x: c.x + c.w / 2, y: c.y + c.h / 2 };
    await f.drag(mid, { x: mid.x, y: mid.y - 40 }, { steps: 12 });
    await f.wait(700);
    assert.equal((await f.out()).length, 1, 'it springs back');
    await f.drag(mid, { x: mid.x, y: mid.y - 300 }, { steps: 6 });
    await f.card(2);
    assert.equal(await f.page.evaluate(() => document.querySelector('.print__told')), null, 'not the clue\'s card yet');

    // The clue's card is the last one, and says so.
    await f.page.click('.reveal__actions .btn');
    await f.card(3);
    assert.deepEqual(await f.out(), ['Formosan Black Bear']);
    assert.match(await f.page.textContent('.print__told'), /postcard/);
    assert.deepEqual(f.errors, []);
  } finally { await f.browser.close(); }
});
