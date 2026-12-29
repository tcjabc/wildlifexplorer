// The ink icons: every one asked for exists, and js/icon-art.js is up to date with its shapes.
// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { ICON_ART } from '../js/icon-art.js';
import { SPECIES_HEADINGS, TOPIC_HEADINGS } from '../js/headings.js';
import { LAYERS } from '../js/layers.js';
import { ink } from '../scripts/lib/ink.mjs';
import { ICONS } from '../scripts/ui-icons.config.mjs';

const root = new URL('../', import.meta.url);
const read = f => readFile(new URL(f, root), 'utf8');

test('js/icon-art.js is what scripts/make-ui-icons.mjs draws', () => {
  assert.deepEqual(ICON_ART, Object.fromEntries(Object.entries(ICONS).map(([n, parts]) => [n, ink(n, parts)])));
});

test('every icon the app names exists', async () => {
  const files = (await readdir(new URL('js/', root), { recursive: true })).filter(f => f.endsWith('.js'));
  const names = new Set([...SPECIES_HEADINGS, ...TOPIC_HEADINGS].map(x => x.icon));
  for (const g of JSON.parse(await read('data/groups.json'))) names.add(g.id);
  for (const l of LAYERS) names.add(l.id);
  for (const f of files) for (const [, n] of (await read(`js/${f.replaceAll('\\', '/')}`)).matchAll(/\bicon\('([\w-]+)'/g)) names.add(n);
  for (const n of names) assert.ok(ICON_ART[n], n);
});

test('every colour in the icons has its token and its rule', async () => {
  const tokens = await read('css/tokens.css'), css = await read('css/app.css');
  for (const c of new Set(Object.values(ICON_ART).flat().map(([c]) => c))) {
    assert.match(tokens, new RegExp(`--ink-${c}:`), c);
    assert.match(css, new RegExp(`\\.ink-${c}\\b`), c);
  }
});
