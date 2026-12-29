#!/usr/bin/env node
// Draws the app's icons in ink: scripts/ui-icons.config.mjs → js/icon-art.js, and the brush mark
// behind the lit tab → assets/ink-mark.svg. Run it after changing a shape: npm run ui-icons
import { writeFile } from 'node:fs/promises';
import { ink } from './lib/ink.mjs';
import { ICONS } from './ui-icons.config.mjs';

const root = new URL('../', import.meta.url);
const art = Object.entries(ICONS).map(([name, parts]) => `  '${name}': ${JSON.stringify(ink(name, parts))},`);
await writeFile(new URL('js/icon-art.js', root), `// Made by scripts/make-ui-icons.mjs; change scripts/ui-icons.config.mjs, not this file.
// name: [[colour, path], …] on a 480 by 480 grid; the last colour, 'line', is the ink.
export const ICON_ART = {
${art.join('\n')}
};
`);
await writeFile(new URL('assets/ink-mark.svg', root), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60" preserveAspectRatio="none"><path fill="#ffd76b" d="M4,13C20,6,60,5,95,8C99,11,97,17,93,19C98,20,100,27,95,32C99,35,98,44,92,48C70,56,25,56,7,52C1,49,2,42,6,39C1,36,0,28,5,24C1,21,1,16,4,13Z"/></svg>
`);
console.log(`${art.length} icons`);
