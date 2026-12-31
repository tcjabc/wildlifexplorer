// js/avatars.js: the pictures explorers can choose, and the letter whenever there is none to show.
// Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { AVATAR_GROUPS, pictureOf, initial } from '../js/avatars.js';
import { AVATAR_ICON } from '../js/cloud/merge.js';
import { ICON_ART } from '../js/icon-art.js';

const json = async f => JSON.parse(await readFile(new URL(`../${f}`, import.meta.url), 'utf8'));
const all = AVATAR_GROUPS.flatMap(g => g.icons);

test('no picture, or one this app doesn\'t have, shows the letter', () => {
  for (const avatarIcon of [undefined, null, '', 'narwhal', 'close', 'constructor', 7]) assert.equal(pictureOf({ avatarIcon }), null, String(avatarIcon));
  assert.equal(pictureOf({ avatarIcon: 'face-juno' }), 'face-juno');
  assert.equal(initial(' ada'), 'A');
  assert.equal(initial('小明'), '小');
});

test('every picture on offer is drawn, once, with a name the server accepts', () => {
  assert.equal(new Set(all.map(([name]) => name)).size, all.length);
  for (const [name] of all) {
    assert.ok(ICON_ART[name], name);
    assert.match(name, AVATAR_ICON);
  }
});

test('every picture and heading is called something in both languages', async () => {
  const groups = await json('data/groups.json'), { explorers } = await json('data/post.json');
  for (const f of ['lang/en.json', 'lang/zh-TW.json']) {
    const words = await json(f), side = f.includes('zh') ? 'zh' : 'en';
    for (const g of AVATAR_GROUPS) assert.ok(words[`avatar.group.${g.id}`], `${f}: ${g.id}`);
    for (const [name, key] of all) {
      const text = key ? words[key] : (groups.find(g => g.id === name)?.name ?? explorers[name.replace('face-', '')])?.[side];
      assert.ok(text, `${f}: ${name}`);
    }
  }
});
