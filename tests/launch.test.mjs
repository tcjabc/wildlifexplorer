// The launch day (js/schedule.js): no pack before it, then one a week with nothing piled up.
// The clock is set by the test, so it doesn't matter when it runs.
// Run: npm test
import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import 'fake-indexeddb/auto';
import { dueAt, LAUNCH } from '../js/schedule.js';

globalThis.fetch = async url => ({ json: async () => JSON.parse(readFileSync(new URL(`../${url}`, import.meta.url), 'utf8')) });

const [Y, M, D] = LAUNCH.split('-').map(Number);
const day = (n, hh = 9, mm = 0) => new Date(Y, M - 1, D + n, hh, mm); // n days after the launch day
const goTo = date => mock.timers.setTime(date.getTime());

let store;
before(async () => {
  mock.timers.enable({ apis: ['Date'], now: day(-60, 12) });
  store = await import('../js/store.js');
  await store.init();
});
after(() => mock.timers.reset());

const packs = () => store.state.packs.map(p => p.dropId);
const add = async (name, parent) => {
  const p = await store.createProfile({ name });
  await store.updateProfile(p.id, { parent: { dropDay: day(0).getDay(), dropTime: '09:00', ...parent } });
  await store.selectProfile(p.id);
  await store.grantDue();
  return p.id;
};

test('a due time before the launch day moves to it; a later one, or no launch day, is unchanged', () => {
  const s = { startAt: day(-60).toISOString(), parent: { dropDay: 6, dropTime: '16:30' }, seriesDrops: 29 };
  assert.deepEqual(dueAt(0, null, { ...s, launch: LAUNCH }), day(0, 16, 30));
  assert.deepEqual(dueAt(0, null, s), day(-60));
  assert.deepEqual(dueAt(0, null, { ...s, startAt: day(3).toISOString(), launch: LAUNCH }), day(3));
});

test('a new explorer waits for Week 1 until the launch day, then gets one pack a week', async () => {
  goTo(day(-60, 12));
  await add('New');
  assert.deepEqual(packs(), []);
  assert.deepEqual(store.nextDrop(), { due: day(0), waiting: false });
  goTo(day(0, 8, 59)); await store.grantDue();
  assert.deepEqual(packs(), []);
  goTo(day(0)); await store.grantDue();
  assert.deepEqual(packs(), ['s1-w01']);
  goTo(day(7)); await store.grantDue();
  assert.deepEqual(packs(), ['s1-w01', 's1-w02']);
});

test('an explorer who already has Week 1 keeps it and gets only Week 2 on the launch day', async () => {
  goTo(day(-60, 12));
  const id = await add('Early', { preview: true }); // preview ignores the launch day
  assert.deepEqual(packs(), ['s1-w01']);
  await store.updateProfile(id, { parent: { preview: false } });
  goTo(day(-1)); await store.grantDue();
  assert.deepEqual(packs(), ['s1-w01']);
  goTo(day(0)); await store.grantDue();
  assert.deepEqual(packs(), ['s1-w01', 's1-w02']);
  assert.deepEqual(store.nextDrop().due, day(7));
});

test('in preview packs come weekly before the launch day', async () => {
  goTo(day(-60, 12));
  await add('Test', { preview: true });
  goTo(day(-45)); await store.grantDue();
  assert.ok(packs().length >= 2, packs().join());
});
