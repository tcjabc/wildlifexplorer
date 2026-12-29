// Packs as post (data/post.json, js/post.js): every group has a sender, no pack has the same one
// twice, and every pack that can arrive has a clue that works and doesn't give its card away.
// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { ICON_ART } from '../js/icon-art.js';
import { stagePicture } from '../js/stage-pictures.js';

const url = f => new URL(`../${f}`, import.meta.url);
const json = f => JSON.parse(readFileSync(url(f), 'utf8'));
const post = json('data/post.json'), { drops } = json('data/drops.json');
const byId = new Map(json('data/animals.json').map(c => [c.id, c]));

test('every group is sent by an explorer with both names and a face', () => {
  for (const g of json('data/groups.json')) assert.ok(post.explorers[post.senders[g.id]], g.id);
  for (const [id, name] of Object.entries(post.explorers)) {
    assert.ok(name.en && name.zh, id);
    assert.ok(ICON_ART[`face-${id}`], id);
  }
});

test('no pack in the plan has two cards from the same explorer', () => {
  for (const d of drops) assert.equal(new Set(d.cards.map(c => post.senders[c.group])).size, d.cards.length, d.id);
});

test('every frozen pack has a clue', () => {
  assert.deepEqual(drops.filter(d => d.frozen && !post.clues[d.id]).map(d => d.id), [], 'choose one in data/post.json');
});

test('a clue is a fact of a card in its pack, in both languages, that doesn\'t name it, with a photo', () => {
  for (const [id, { card, fact, picture = 'habitat' }] of Object.entries(post.clues)) {
    assert.ok(drops.find(d => d.id === id)?.cards.some(c => c.id === card), `${id}: ${card} is not in this pack`);
    const c = byId.get(card), f = c?.facts?.[fact - 1];
    assert.ok(f?.en && f?.zh, `${id}: ${card} has no fact ${fact}`);
    assert.ok(!f.en.toLowerCase().includes(c.name.en.toLowerCase()) && !f.zh.includes(c.name.zh), `${id}: the fact names the card`);
    const pic = stagePicture(c.stage?.[picture]);
    assert.ok(pic, `${id}: ${card} has no ${picture} picture`);
    assert.ok(existsSync(url(`img/thumbs/${pic.file.split('/').pop()}`)), `${id}: no thumbnail`);
  }
});
