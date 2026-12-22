// Text helpers used to recognise the same ingredient under different spellings.

// Words ending in "s" or "x" that are already singular.
const INVARIABLE = new Set([
  'ananas', 'anis', 'brebis', 'cassis', 'couscous', 'frais', 'epais', 'gras', 'gros', 'jus', 'mais',
  'noix', 'pois', 'radis', 'riz', 'houmous', 'hummus', 'panais', 'creux', 'doux', 'pastis',
  'maquis', 'chips', 'bis', 'sans', 'dans', 'sous', 'roux', 'anchois', 'tapas',
]);

/** Lowercase text without accents or ligatures: "Œufs Entiers" -> "oeufs entiers". */
export function fold(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .replace(/[’`´]/g, "'")
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function singular(word) {
  if (word.length <= 3 || INVARIABLE.has(word)) return word;
  if (word.endsWith('eaux')) return word.slice(0, -1);
  if (word.endsWith('oux')) return word.slice(0, -1);
  if (word.endsWith('ss')) return word;
  return /[sx]$/.test(word) ? word.slice(0, -1) : word;
}

/** Stable identifier of an ingredient name: "Pommes de terre" -> "pomme-de-terre". */
export function toSlug(name) {
  return fold(name)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .map(singular)
    .join('-')
    .slice(0, 80);
}

export function capitalize(text) {
  return text ? text[0].toUpperCase() + text.slice(1) : '';
}

/** Local calendar date as YYYY-MM-DD. */
export function localDate(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** "2026-12-22" -> "22 décembre". */
export const readableDate = (date) => new Intl.DateTimeFormat('fr-BE', { day: 'numeric', month: 'long' }).format(new Date(`${date}T12:00`));
