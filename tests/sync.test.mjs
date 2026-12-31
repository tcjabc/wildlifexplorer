// js/cloud/sync.js against a fake Data API, on the realistic database of tests/fixtures/v3.mjs
// (upgraded on open): the first-sign-in choice, what may leave the device, the order and
// size of uploads, the outbox, and offline, rejected or concurrent changes. Pulling between
// devices: pull.test.mjs.
// Run: npm test
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import * as db from '../js/db.js';
import { createSync, toRow, statusKey, Invalid } from '../js/cloud/sync.js';
import { AuthError } from '../js/cloud/auth.js';
import { createServer, FAMILY, keyOf } from './fixtures/server.mjs';
import { buildV3, ADA, BEN, CAT, DAN } from './fixtures/v3.mjs';

// Exactly the columns each table has (supabase/migrations): nothing else may be sent.
// These records are from before avatar_icon, so it is left out (toRow).
const COLUMNS = {
  profiles: ['id', 'family_id', 'name', 'lang', 'avatar', 'zhuyin', 'rate', 'length_unit', 'temp_unit', 'drop_day',
    'drop_time', 'timeline_epoch', 'timeline_start_at', 'client_updated_at', 'created_at', 'deleted_at',
    'age', 'age_as_of', 'height_cm', 'weight_kg', 'home_country', 'details_at'],
  packs: ['profile_id', 'family_id', 'epoch', 'drop_id', 'seq', 'card_ids', 'due_at', 'granted_at', 'opened_at'],
  collection: ['profile_id', 'family_id', 'epoch', 'card_id', 'collected_at', 'drop_id'],
  badges: ['profile_id', 'family_id', 'epoch', 'badge_id', 'earned_at'],
};

// The fake server (fixtures/server.mjs): records requests, merges upserts like the
// triggers do, and can be offline or refuse rows. Pulls are recorded apart (server.pulls).
const server = createServer();
let user = { signedIn: true, userId: 'user-1', email: 'parent@example.test', needsSignIn: false };
const auth = { state: async () => user, onChange: () => {}, authFetch: server.authFetch };
const noTimers = { setTimeout: () => 0, clearTimeout: () => {} };
const newSync = () => createSync({ db, auth, locks: undefined, timers: noTimers });
let sync;
const uploads = table => server.calls.filter(c => c.table === table && c.method === 'POST');
const outbox = () => db.all('outbox');
const reset = () => { server.calls = []; };

before(async () => {
  await buildV3();
  sync = newSync();
  await db.all('profiles'); // opens (and upgrades) the database
});

test('before the first choice nothing is sent, and the explorers on offer are the ones not deleted', async () => {
  assert.equal(await sync.stage(), 'choose');
  await sync.run();
  assert.deepEqual(server.calls, []);
  assert.deepEqual((await sync.candidates()).map(p => p.name), ['Ada', 'Ben', 'Dan']); // Cat was deleted
});

test('first sign-in: the ticked explorers go up with their progress, profiles first, allow-listed columns only', async () => {
  await sync.setUp([ADA, BEN]); // Dan unticked
  assert.ok(server.lookups.length >= 1 && server.lookups.every(l => l.userId === 'user-1'));
  const tables = server.calls.map(c => c.table);
  assert.deepEqual(tables, ['profiles', 'packs', 'collection', 'badges']);
  for (const c of server.calls) {
    assert.equal(c.search, `?on_conflict=${{ profiles: 'id', packs: 'profile_id,epoch,drop_id', collection: 'profile_id,epoch,card_id', badges: 'profile_id,epoch,badge_id' }[c.table]}`);
    assert.equal(c.prefer, 'resolution=merge-duplicates,return=minimal');
    for (const row of c.body) assert.deepEqual(Object.keys(row).sort(), [...COLUMNS[c.table]].sort(), c.table);
    assert.ok(c.body.every(r => r.family_id === FAMILY));
  }
  const all = JSON.stringify(server.calls);
  for (const secret of ['preview', 'notifiedAt', 'sizes', 'page-1', 'notesInput', 'notesTools']) {
    assert.equal(all.includes(secret), false, secret);
  }
  // The Welcome details go on the explorer's row, and nowhere else.
  for (const c of server.calls.filter(x => x.table !== 'profiles')) {
    for (const detail of ['"age"', 'height_cm', 'weight_kg', 'home_country']) assert.equal(JSON.stringify(c.body).includes(detail), false, detail);
  }
  assert.deepEqual([...server.rows.profiles.keys()].sort(), [ADA, BEN].sort());
  // Ada: only epoch 3 is live (older epochs were marked deleted by version 3's resets).
  assert.deepEqual([...server.rows.packs.values()].filter(r => r.profile_id === ADA).map(r => r.epoch), [3, 3]);
  assert.equal([...server.rows.collection.values()].filter(r => r.profile_id === BEN).length, 5);
  assert.equal([...server.rows.collection.keys()].some(k => k.startsWith('ghost') || k.startsWith(DAN) || k.startsWith(CAT)), false);
  assert.deepEqual(await outbox(), []);
  const cfg = await db.getMeta('sync');
  assert.deepEqual(cfg.localOnly.sort(), [CAT, DAN].sort());
  assert.equal(cfg.familyId, FAMILY);
});

test('the choice is remembered: not asked again, also after a restart', async () => {
  assert.equal(await sync.stage(), 'on');
  assert.equal(await newSync().stage(), 'on');
  reset();
  await sync.setUp([DAN]); // already chosen: nothing changes
  assert.deepEqual(server.calls, []);
  assert.deepEqual((await db.getMeta('sync')).localOnly.sort(), [CAT, DAN].sort());
});

test('an unticked explorer stays on this device: its changes are never sent', async () => {
  reset();
  const dan = await db.get('profiles', DAN);
  await db.put('profiles', { ...dan, name: 'Danny' });
  await db.put('collection', { id: `${DAN}:2:red-fox`, profileId: DAN, epoch: 2, cardId: 'red-fox', collectedAt: new Date().toISOString(), packId: null, dropId: null });
  assert.equal((await outbox()).length, 2);
  await sync.run();
  assert.deepEqual(server.calls, []);
  assert.deepEqual(await outbox(), []);
  assert.deepEqual((await sync.status()).localOnly.map(p => p.name), ['Danny']);
});

test('a change after the first sync sends just that record', async () => {
  reset();
  const at = new Date().toISOString();
  await db.put('collection', { id: `${BEN}:1:emu`, profileId: BEN, epoch: 1, cardId: 'emu', collectedAt: at, packId: `${BEN}:1:s1-w03`, dropId: 's1-w03' });
  await sync.run();
  assert.equal(server.calls.length, 1);
  assert.deepEqual(server.calls[0].body, [{ profile_id: BEN, family_id: FAMILY, epoch: 1, card_id: 'emu', collected_at: at, drop_id: 's1-w03' }]);
});

test('a deletion after the first sync goes up', async () => {
  reset();
  const ben = await db.get('profiles', BEN);
  const at = new Date().toISOString();
  await db.put('profiles', { ...ben, deletedAt: at, updatedAt: at });
  await sync.run();
  assert.equal(Date.parse(server.rows.profiles.get(BEN).deleted_at), Date.parse(at));
  // Deletions stick: undeleting here doesn't bring Ben back, and the pull deletes him again.
  await db.put('profiles', ben);
  await sync.run();
  assert.equal(Date.parse(server.rows.profiles.get(BEN).deleted_at), Date.parse(at));
  assert.equal((await db.get('profiles', BEN)).deletedAt, at);
  assert.deepEqual(await outbox(), []);
});

test('many records go up in batches of 500', async () => {
  reset();
  const at = new Date().toISOString();
  await db.tx(['collection'], 'readwrite', async a => {
    for (let i = 0; i < 1200; i++) await a.put('collection', { id: `${ADA}:3:card-${i}`, profileId: ADA, epoch: 3, cardId: `card-${i}`, collectedAt: at, packId: null, dropId: null });
  });
  await sync.run();
  assert.deepEqual(uploads('collection').map(c => c.body.length), [500, 500, 200]);
  assert.deepEqual(await outbox(), []);
});

test('offline: everything stays queued, and goes up once back online', async () => {
  reset();
  server.offline = true;
  const ada = await db.get('profiles', ADA);
  await db.put('profiles', { ...ada, avatar: 5, settingsAt: new Date().toISOString() });
  await sync.run();
  assert.equal((await outbox()).length, 1);
  assert.equal((await sync.status()).problem, 'offline');
  server.offline = false;
  await sync.run();
  assert.deepEqual(await outbox(), []);
  assert.equal(server.rows.profiles.get(ADA).avatar, 5);
  assert.equal((await sync.status()).problem, null);
});

test('a change made while its record is being sent is sent again', async () => {
  reset();
  const ada = await db.get('profiles', ADA);
  const t = Date.now();
  await db.put('profiles', { ...ada, name: 'Ada L.', settingsAt: new Date(t).toISOString() });
  // Lands mid-request (newer settings, as updateProfile stamps them).
  server.during = () => db.put('profiles', { ...ada, name: 'Ada Lovelace', settingsAt: new Date(t + 1).toISOString() });
  await sync.run();
  assert.equal(server.rows.profiles.get(ADA).name, 'Ada L.');
  assert.equal((await outbox()).length, 1); // the newer change is still queued
  await sync.run();
  assert.equal(server.rows.profiles.get(ADA).name, 'Ada Lovelace');
  assert.deepEqual(await outbox(), []);
});

test('a record the server refuses is held back; the rest still go', async () => {
  reset();
  server.refuse = (table, r) => table === 'collection' && r.card_id === 'tiger';
  const at = new Date().toISOString();
  await db.tx(['collection'], 'readwrite', async a => {
    for (const cardId of ['tiger', 'koala', 'orca', 'emu']) {
      await a.put('collection', { id: `${ADA}:3:${cardId}`, profileId: ADA, epoch: 3, cardId, collectedAt: at, packId: null, dropId: null });
    }
  });
  await sync.run();
  for (const c of ['koala', 'orca', 'emu']) assert.ok(server.rows.collection.has(`${ADA}:3:${c}`), c);
  assert.equal(server.rows.collection.has(`${ADA}:3:tiger`), false);
  const held = await outbox();
  assert.equal(held.length, 1);
  assert.equal(held[0].error, '409 23505');
  assert.equal((await sync.status()).held, 1);
  reset();
  await sync.run(); // held back: not sent again on its own
  assert.deepEqual(server.calls, []);
  server.refuse = () => false;
  await db.put('collection', { id: `${ADA}:3:tiger`, profileId: ADA, epoch: 3, cardId: 'tiger', collectedAt: at, packId: null, dropId: null });
  await sync.run(); // it changed: tried again
  assert.ok(server.rows.collection.has(`${ADA}:3:tiger`));
  assert.deepEqual(await outbox(), []);
});

test('a record the server would refuse anyway is held back without sending it', async () => {
  reset();
  const ada = await db.get('profiles', ADA);
  await db.put('profiles', { ...ada, name: '' });
  await sync.run();
  assert.deepEqual(server.calls, []);
  assert.equal((await outbox())[0].error, 'invalid name');
  await db.put('profiles', ada);
  await sync.run();
  assert.deepEqual(await outbox(), []);
});

test('another account signed in on this device sends nothing', async () => {
  reset();
  user = { ...user, userId: 'user-2', email: 'someone@example.test' };
  const ada = await db.get('profiles', ADA);
  await db.put('profiles', { ...ada, name: 'Ada 2' });
  assert.equal(await sync.stage(), 'other-account');
  await sync.run();
  assert.deepEqual(server.calls, []);
  const s = await sync.status();
  assert.equal(s.stage, 'other-account');
  assert.equal(s.email, 'parent@example.test');
  user = { ...user, userId: 'user-1', email: 'parent@example.test' };
  await sync.run(); // the right account again: it goes up
  assert.equal(server.rows.profiles.get(ADA).name, 'Ada 2');
});

test('signed out: nothing is sent and changes wait', async () => {
  reset();
  user = { signedIn: false, userId: null, email: 'parent@example.test', needsSignIn: false };
  const ada = await db.get('profiles', ADA);
  await db.put('profiles', { ...ada, name: 'Ada 3' });
  await sync.run();
  assert.deepEqual(server.calls, []);
  assert.equal((await outbox()).length, 1);
  user = { signedIn: true, userId: 'user-1', email: 'parent@example.test', needsSignIn: false };
});

test('an explorer unticked at first sign-in can be added later: everything they have goes up once', async () => {
  // Dan was unticked. While only on this device he got a pack, its card and a badge (and
  // earlier, in the "stays on this device" test, a card with no pack).
  const at = new Date().toISOString();
  await db.tx(['packs', 'collection', 'badges'], 'readwrite', async a => {
    await a.put('packs', { id: `${DAN}:2:s1-w01`, profileId: DAN, epoch: 2, seq: 0, dropId: 's1-w01', cardIds: ['barn-owl'], dueAt: at, grantedAt: at, notifiedAt: at, openedAt: at });
    await a.put('collection', { id: `${DAN}:2:barn-owl`, profileId: DAN, epoch: 2, cardId: 'barn-owl', collectedAt: at, packId: `${DAN}:2:s1-w01`, dropId: 's1-w01' });
    await a.put('badges', { id: `${DAN}:2:continent:asia:bronze`, profileId: DAN, epoch: 2, badgeId: 'continent:asia:bronze', earnedAt: at });
  });
  await sync.run();
  reset();
  assert.deepEqual((await sync.status()).localOnly.map(p => p.id), [DAN]);

  await sync.addToFamily(DAN);
  const sent = server.calls.filter(c => c.method === 'POST').flatMap(c => c.body.map(r => `${c.table}:${keyOf(c.table, r)}`));
  assert.deepEqual(sent.sort(), [
    `profiles:${DAN}`,
    `packs:${DAN}:2:s1-w01`,
    `collection:${DAN}:2:barn-owl`, `collection:${DAN}:2:red-fox`, // not panda: deleted at a version 3 reset
    `badges:${DAN}:2:continent:asia:bronze`,
  ].sort());
  assert.deepEqual(server.calls.filter(c => c.method === 'POST').map(c => c.table), ['profiles', 'packs', 'collection', 'badges']);
  assert.equal(server.rows.profiles.get(DAN).name, 'Danny');
  assert.deepEqual((await db.getMeta('sync')).localOnly, [CAT]);
  assert.deepEqual((await sync.status()).localOnly, []);
  assert.deepEqual(await outbox(), []);

  reset();
  await sync.run(); // once: nothing left to send
  await sync.addToFamily(DAN); // already added: nothing happens
  assert.deepEqual(server.calls, []);
  const dan = await db.get('profiles', DAN);
  await db.put('profiles', { ...dan, name: 'Dan', settingsAt: new Date().toISOString() });
  await sync.run(); // and from now on like everyone else
  assert.equal(server.rows.profiles.get(DAN).name, 'Dan');
});

test('an explorer deleted before the first sync can\'t be added later', async () => {
  reset();
  await sync.addToFamily(CAT);
  assert.deepEqual(server.calls, []);
  assert.deepEqual((await db.getMeta('sync')).localOnly, [CAT]);
});

test('toRow: settingsAt decides the settings\' time, the Welcome details are sent, and device-only fields never appear', () => {
  const p = {
    id: ADA, name: 'Ada', lang: 'both', avatar: 1, zhuyin: true, rate: 'slow', age: 7, ageAsOf: '2026-08-01T00:00:00.000Z', heightCm: 120.5, weightKg: 22,
    homeCountry: 'TW', detailsAt: '2026-09-15T00:00:00.000Z', notesInput: 'pen', notesTools: { ink: 'red', stampCard: 'emu' }, notesPanel: 'expanded', globePanel: 'collapsed', parent: { dropDay: 6, dropTime: '09:00', length: 'metric', temp: 'C', preview: true },
    timeline: { epoch: 2, startAt: '2026-09-01T00:00:00.000Z' }, createdAt: '2026-08-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z', settingsAt: '2026-10-01T00:00:00.000Z', deletedAt: null,
  };
  const row = toRow('profiles', p, FAMILY);
  assert.equal(row.client_updated_at, '2026-10-01T00:00:00.000Z');
  assert.deepEqual(Object.keys(row).sort(), [...COLUMNS.profiles].sort());
  assert.deepEqual([row.age, row.age_as_of, row.height_cm, row.weight_kg, row.home_country, row.details_at],
    [7, p.ageAsOf, 120.5, 22, 'TW', p.detailsAt]);
  // The chosen picture: null (the letter) is sent, and a record without the field leaves the column out.
  assert.equal(toRow('profiles', { ...p, avatarIcon: 'paw' }, FAMILY).avatar_icon, 'paw');
  assert.equal(toRow('profiles', { ...p, avatarIcon: null }, FAMILY).avatar_icon, null);
  assert.throws(() => toRow('profiles', { ...p, avatarIcon: 'Paw 1' }, FAMILY), Invalid);
  // From before details were synced: the last write stands in. With none at all, no time.
  assert.equal(toRow('profiles', { ...p, detailsAt: undefined }, FAMILY).details_at, p.updatedAt);
  const none = toRow('profiles', { ...p, age: null, ageAsOf: null, heightCm: null, weightKg: null, homeCountry: null, detailsAt: undefined }, FAMILY);
  assert.deepEqual([none.age, none.height_cm, none.weight_kg, none.home_country, none.details_at], [null, null, null, null, null]);
  // Held back rather than refused by the server.
  for (const bad of [{ age: 200 }, { age: 7.5 }, { heightCm: 10 }, { weightKg: 900 }, { homeCountry: 'japan' }]) {
    assert.throws(() => toRow('profiles', { ...p, ...bad }, FAMILY), Invalid, JSON.stringify(bad));
  }
  assert.equal(toRow('profiles', { ...p, settingsAt: undefined }, FAMILY).client_updated_at, p.updatedAt);
  assert.equal(toRow('collection', { profileId: ADA, epoch: 1, cardId: 'emu', collectedAt: p.createdAt, deletedAt: p.updatedAt }, FAMILY), null);
});

test('statusKey: "saved" only once set up and a push went through, with nothing waiting, held or wrong', () => {
  const on = { stage: 'on', busy: false, savedAt: '2026-11-03T17:00:00.000Z', problem: null, waiting: 0, held: 0 };
  assert.equal(statusKey(on), 'sync.saved');
  assert.equal(statusKey({ ...on, savedAt: null }), 'sync.saving'); // no push yet in this window
  assert.equal(statusKey({ ...on, busy: true }), 'sync.saving');
  assert.equal(statusKey({ ...on, problem: 'offline' }), 'sync.offline');
  assert.equal(statusKey({ ...on, savedAt: null, problem: 'offline' }), 'sync.offline');
  assert.equal(statusKey({ ...on, problem: 'server' }), 'sync.retry');
  assert.equal(statusKey({ ...on, waiting: 2 }), 'sync.waiting');
  assert.equal(statusKey({ ...on, held: 1 }), 'sync.held');
  for (const stage of ['choose', 'signed-out', 'needs-sign-in']) assert.equal(statusKey({ ...on, stage }), null, stage);
  assert.equal(statusKey({ ...on, stage: 'other-account' }), 'sync.otherAccount');
});

test('status: set up but not pushed yet in this window is not "saved"; after a push it is', async () => {
  const fresh = newSync(); // a new window: nothing pushed yet
  assert.equal(statusKey(await fresh.status()), 'sync.saving');
  await fresh.run();
  assert.equal(statusKey(await fresh.status()), 'sync.saved');
});

test('setUp fails without a family lookup: nothing is saved, and the stage stays "choose"', async () => {
  const lonely = createSync({
    db, locks: undefined, timers: noTimers,
    auth: { ...auth, state: async () => ({ signedIn: true, userId: 'user-9', email: 'x@example.test' }), authFetch: async () => { throw new AuthError('offline'); } },
  });
  const cfg = await db.getMeta('sync');
  await db.remove('meta', 'sync');
  try {
    assert.equal(await lonely.stage(), 'choose');
    await assert.rejects(lonely.setUp([]), { code: 'offline' });
    assert.equal(await lonely.stage(), 'choose');
    assert.equal(statusKey(await lonely.status()), null);
  } finally {
    await db.setMeta('sync', cfg);
  }
});
