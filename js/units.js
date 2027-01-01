// Numbers with units, in the active profile's units (a parent setting). Everything is
// stored metric; imperial and °F are only for showing.
import { t } from './i18n.js';
import { state } from './store.js';

const CM_PER_IN = 2.54;
const KG_PER_LB = 0.45359237;

export const imperial = () => state.profile?.parent.length === 'imperial';
export const fahrenheit = () => state.profile?.parent.temp === 'F';

const round = v => (v < 10 ? Math.round(v * 10) / 10 : Math.round(v));
const num = v => round(v).toLocaleString('en');
const span = (lo, hi, f) => (hi == null || lo === hi ? f(lo) : `${f(lo)}–${f(hi)}`);
const pair = (text, unitKey) => {
  const u = t(`unit.${unitKey}`);
  return { en: `${text} ${u.en}`, zh: `${text} ${u.zh}` };
};

const mm = v => { const x = v * 10; return String(x < 0.1 ? Math.round(x * 100) / 100 : Math.round(x * 10) / 10); };

// Lengths as { en, zh }. Under 1 cm in millimetres, also for imperial: an inch means nothing at this
// size. Imperial: inches below 3 ft, feet above.
export function lengthText(cm, cmMax = null) {
  if ((cmMax ?? cm) < 1) return pair(span(cm, cmMax, mm), 'mm');
  if (!imperial()) return pair(span(cm, cmMax, num), 'cm');
  const big = (cmMax ?? cm) >= 3 * 12 * CM_PER_IN;
  const f = big ? v => num(v / CM_PER_IN / 12) : v => num(v / CM_PER_IN);
  return pair(span(cm, cmMax, f), big ? 'ft' : 'in');
}

// Weights as { en, zh }. Under 1 kg (or 1 lb) in grams (or ounces), so a small bird isn't "0.1 kg".
export function weightText(kg, kgMax = null) {
  const top = kgMax ?? kg;
  if (!imperial()) return top < 1 ? pair(span(kg, kgMax, v => num(v * 1000)), 'g') : pair(span(kg, kgMax, num), 'kg');
  return top < KG_PER_LB ? pair(span(kg, kgMax, v => num((v / KG_PER_LB) * 16)), 'oz') : pair(span(kg, kgMax, v => num(v / KG_PER_LB)), 'lb');
}

// Heights and depths of the sea as { en, zh }, whole metres (or feet), with a true minus sign.
export function seaText(m) {
  const v = Math.round(imperial() ? m / 0.3048 : m), text = `${v < 0 ? '−' : ''}${Math.abs(v).toLocaleString('en')}`;
  return pair(text, imperial() ? 'ft' : 'm');
}

// Millions of years as { en, zh }, whole ones: 250 and 2億5000萬 (Chinese counts in 萬, ten
// thousands, and 億, hundred millions).
export function millionsText(n) {
  const v = Math.round(n), yi = Math.floor(v / 100), wan = (v % 100) * 100;
  return { en: String(v), zh: `${yi ? `${yi}億` : ''}${wan ? `${wan}萬` : ''}` || '0' };
}

export const tempText = c => (fahrenheit() ? `${Math.round(c * 9 / 5 + 32)}°F` : `${c}°C`);

// The Welcome form takes height in ft + in and weight in lb when imperial.
export const cmFromFtIn = (ft, inch) => ((ft ?? 0) * 12 + (inch ?? 0)) * CM_PER_IN;
export const ftInFromCm = cm => {
  const total = Math.round(cm / CM_PER_IN);
  return { ft: Math.floor(total / 12), inch: total % 12 };
};
export const kgFromLb = lb => lb * KG_PER_LB;
export const lbFromKg = kg => Math.round(kg / KG_PER_LB);
