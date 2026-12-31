// The app's own icons, drawn in ink (js/icon-art.js), for buttons, menus and headings. Emoji are only
// for things shown as content (foods, stamps, medals). Profile pictures are these icons too (js/avatars.js).
import { svg } from './dom.js';
import { ICON_ART } from './icon-art.js';

// icon('globe'): as tall as 1.25 of the text it sits in. patch: on a piece of paper, for any ground
// darker than cream.
export function icon(name, { patch = false, cls } = {}) {
  return svg('svg', { class: ['icon', patch && 'icon--patch', cls], viewBox: '0 0 480 480', 'aria-hidden': 'true', focusable: 'false', 'data-icon': name },
    (ICON_ART[name] ?? []).map(([colour, d]) => svg('path', { class: `ink-${colour}`, d })));
}
