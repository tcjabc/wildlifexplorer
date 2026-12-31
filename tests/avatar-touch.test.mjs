// "Choose your picture" by touch (js/avatars.js, js/profiles.js), in the real app in Chromium at phone
// size: the pencil opens it with no grown-up sum, one tap saves, and nothing else about the explorer
// can be changed there.
//
// Skipped when the browser isn't installed: npx playwright install chromium
// Run: npm run test:browser -- tests/avatar-touch.test.mjs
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

// The picker, with two explorers. size: the screen.
async function openPicker(size = { width: 390, height: 844 }) {
  const browser = await pw.chromium.launch();
  return setUp(browser, async () => {
    const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: 1, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(url);
    await page.waitForFunction(() => !document.body.classList.contains('is-loading'), null, { timeout: 10000 });
    await page.evaluate(async () => {
      const store = await import('/js/store.js');
      await store.createProfile({ name: 'Ada', lang: 'en', age: 8, heightCm: 130, weightKg: 28, homeCountry: 'TW' });
      await store.createProfile({ name: 'Ben', lang: 'en' });
    });
    await page.reload();
    await page.waitForSelector('.picker.is-open .picker__edit', { timeout: 10000 });
    const stored = name => page.evaluate(async n => (await (await import('/js/db.js')).all('profiles')).find(p => p.name === n), name);
    return { browser, page, errors, stored };
  });
}

test('an explorer changes their picture by touch: no sum, one tap saves, nothing else can change', { skip }, async () => {
  const { browser, page, errors, stored } = await openPicker();
  try {
    const before = await stored('Ada');
    const pencil = page.locator('.picker__edit').first();
    const box = await pencil.boundingBox();
    assert.ok(box.width >= 56 && box.height >= 56, 'a full-size tap target');
    assert.equal(await page.locator('.picker__item .picker__edit').count(), 0, 'beside the picture\'s button, not in it');
    await pencil.tap();
    await page.waitForSelector('.avpick[open]');
    assert.equal(await page.locator('.gate').count(), 0, 'no sum');
    assert.equal(await page.locator('.avpick :is(input, select, textarea, form, a)').count(), 0, 'no name or details');
    assert.equal(await page.locator('.avpick .avpick__option').count(), 44);
    assert.equal(await page.locator('[aria-pressed="true"]').getAttribute('data-icon-choice'), 'letter');

    // A heading's button brings its group into view, and one tap picks.
    await page.locator('.avpick__jump').nth(1).tap();
    const juno = page.locator('[data-icon-choice="face-juno"]');
    await page.waitForFunction(() => {
      const a = document.querySelector('[data-icon-choice="face-juno"]').getBoundingClientRect(), s = document.querySelector('.avpick__scroll').getBoundingClientRect();
      return a.top >= s.top && a.bottom <= s.bottom;
    });
    assert.equal(await page.evaluate(() => document.activeElement.id), 'avpick-explorers');
    await juno.tap();
    await page.waitForSelector('.avpick__now [data-icon="face-juno"]');
    assert.equal(await juno.getAttribute('aria-pressed'), 'true');
    assert.equal(await juno.getAttribute('aria-label'), 'Juno / 茱諾');
    const small = await page.evaluate(() => [...document.querySelectorAll('.avpick button')].filter(b => { const r = b.getBoundingClientRect(); return r.width < 56 || r.height < 56; }).length);
    assert.equal(small, 0, 'big tap targets');
    await page.locator('.avpick__done').tap();
    assert.equal(await page.locator('.avpick').count(), 0);
    assert.match(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), /^Change Ada’s picture/);

    const { avatarIcon, settingsAt, updatedAt, ...rest } = await stored('Ada');
    assert.equal(avatarIcon, 'face-juno');
    const { avatarIcon: a, settingsAt: s, updatedAt: u, ...restBefore } = before;
    assert.deepEqual(rest, restBefore, 'only the picture changed');

    // Tapping the picture still picks the explorer, and the header shows it. Adding one still asks.
    await page.locator('.picker__item--add').tap();
    await page.waitForSelector('.gate');
    await page.keyboard.press('Escape');
    await page.locator('.picker__item').first().tap();
    await page.waitForSelector('.avatar-btn [data-icon="face-juno"]');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('by keyboard, sideways: back to the letter, and an unknown picture is the letter too', { skip }, async () => {
  const { browser, page, errors, stored } = await openPicker({ width: 740, height: 360 });
  try {
    await page.evaluate(async () => {
      const store = await import('/js/store.js');
      await store.updateProfile(store.state.profiles[0].id, { avatarIcon: 'heart' });
      await store.updateProfile(store.state.profiles[1].id, { avatarIcon: 'from-a-newer-app' });
    });
    assert.equal(await page.locator('.picker__item .avatar').nth(1).textContent(), 'B');
    await page.locator('.picker__edit').first().focus();
    await page.keyboard.press('Enter');
    await page.waitForSelector('.avpick[open]');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.iconChoice), 'heart', 'starts on the one they have');
    const fits = await page.evaluate(() => ['.avpick', '.avpick__now', '.avpick__title', '.avpick__done', '[data-icon-choice="heart"]'].filter(q => {
      const r = document.querySelector(q).getBoundingClientRect();
      return r.top < 0 || r.left < 0 || r.bottom > innerHeight || r.right > innerWidth;
    }));
    assert.deepEqual(fits, [], 'all on the screen');
    // In both languages, the longest: the title stays clear of Done.
    assert.ok(await page.evaluate(() => document.querySelector('.avpick__title').getBoundingClientRect().bottom <= document.querySelector('.avpick__done').getBoundingClientRect().top));
    await page.locator('[data-icon-choice="letter"]').focus();
    await page.keyboard.press('Space');
    await page.waitForFunction(() => document.querySelector('.avpick__now .avatar').textContent === 'A');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.avpick').count(), 0);
    assert.equal((await stored('Ada')).avatarIcon, null);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
