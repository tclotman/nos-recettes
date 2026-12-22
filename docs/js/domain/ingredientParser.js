// Reads one ingredient line as people write it: "2 càs d'huile d'olive", "800 g de potiron (en cubes)", "sel".
import { fold } from './text.js';
import { UNITS, formatNumber } from './units.js';

// Pattern (on folded text) -> [unit, conversion factor]
const UNIT_PATTERNS = [
  ['kilogrammes?|kilos?|kgs?', 'kg'], ['grammes?|grams?|gr|g', 'g'], ['millilitres?|ml', 'ml'], ['centilitres?|cl', 'cl'],
  ['decilitres?|dl', 'dl'], ['litres?|l', 'l'],
  ["cuill?eres? a soupe|cuill?\\.? a soupe|c\\.? ?a\\.? ?s(?:oupe)?\\.?|cas|cs|tbsp|tablespoons?", 'tbsp'],
  ["cuill?eres? a cafe|cuill?\\.? a cafe|c\\.? ?a\\.? ?c(?:afe)?\\.?|cac|cc|tsp|teaspoons?", 'tsp'],
  ['cups?', 'ml', 240], ['ounces?|oz', 'g', 28.35], ['pounds?|lbs?', 'g', 453.6],
  ['gousses?|cloves?', 'clove'], ['tranches?|slices?', 'slice'], ['bottes?|bouquets?|bunch(?:es)?', 'bunch'], ['brins?|sprigs?', 'sprig'],
  ['branches?', 'stalk'], ['feuilles?', 'leaf'], ['poignees?|handfuls?', 'handful'], ['pincees?|pinch(?:es)?', 'pinch'],
  ['boites?|conserves?|cans?', 'can'], ['sachets?|paquets?|packets?', 'packet'], ['pieces?', 'piece'], ['tetes?', 'head'], ['cm', 'cm'], ['carres?', 'square'], ['blocs?', 'block'], ['morceaux?', 'chunk'], ['verres?', 'glass'], ['pots?', 'pot'], ['noix(?= de beurre)', 'knob'],
].map(([pattern, unit, factor = 1]) => ({ regex: new RegExp(`^(?:(?:petite?|grosse?|grande?)s? (?=\\w+ d))?(?:${pattern})(?=$|[\\s,.)])\\.?\\s*`), unit, factor }));

const FRACTIONS = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125 };
const WORDS = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, demi: 0.5 };
const NUMBER = '(?:\\d+\\s+\\d+/\\d+|\\d+/\\d+|\\d+(?:[.,]\\d+)?\\s?[½¼¾⅓⅔⅛]?|[½¼¾⅓⅔⅛])';

function toNumber(text) {
  let total = 0;
  for (const part of text.replace(/([½¼¾⅓⅔⅛])/g, ' $1').trim().split(/\s+/)) {
    if (part in FRACTIONS) total += FRACTIONS[part];
    else if (part.includes('/')) total += part.split('/').reduce((a, b) => a / b);
    else total += Number(part.replace(',', '.'));
  }
  return Number.isFinite(total) ? total : null;
}

/** Keeps the original text and its folded twin aligned: folding here never changes the length. */
function foldSameLength(text) {
  return [...text].map((char) => { const f = fold(char); return f.length === 1 ? f : char.toLowerCase(); }).join('');
}

function readUnit(text) {
  const folded = foldSameLength(text);
  for (const { regex, unit, factor } of UNIT_PATTERNS) {
    const match = folded.match(regex);
    if (match) return { unit, factor, rest: text.slice(match[0].length) };
  }
  return { unit: null, factor: 1, rest: text };
}

export function parseIngredientLine(line) {
  let text = String(line).normalize('NFC').replace(/[’`´]/g, "'").replace(/œ/g, 'oe').replace(/Œ/g, 'Oe').replace(/\u00a0|\u202f/g, ' ')
    .replace(/⁄/g, '/').replace(/^[\s\-–•*·▢☐]+/, '').replace(/\s+/g, ' ').trim();
  if (!text) return null;

  const notes = [];
  text = text.replace(/\(([^)]*)\)/g, (_, note) => { if (note.trim()) notes.push(note.trim()); return ' '; }).replace(/\s+/g, ' ').trim();

  let quantity = null;
  let unit = null;
  const leading = text.match(new RegExp(`^(?:environ |env\\.? |±\\s?)?(${NUMBER})(?:\\s?(?:-|–|à|a|to)\\s?(${NUMBER}))?\\s*`, 'i'));
  const word = text.match(/^(un|une|deux|trois|quatre|cinq|six|demi)\s+/i);
  const trailing = text.match(new RegExp(`^(.+?)\\s*(?::|\\s)\\s*(${NUMBER})\\s*([a-zA-Zàéè. ]*)$`));

  if (leading) {
    // For "2-3 carrots" keep the larger number, so nobody runs short.
    quantity = toNumber(leading[2] ?? leading[1]);
    const found = readUnit(text.slice(leading[0].length));
    unit = found.unit ?? 'piece';
    quantity = quantity == null ? null : quantity * found.factor;
    text = found.rest;
  } else if (word) {
    const found = readUnit(text.slice(word[0].length));
    quantity = WORDS[word[1].toLowerCase()];
    unit = found.unit ?? 'piece';
    text = found.rest;
  } else if (trailing) {
    const found = readUnit(trailing[3].trim());
    if (!found.rest.trim()) {
      quantity = toNumber(trailing[2]) * found.factor;
      unit = found.unit ?? 'piece';
      text = trailing[1];
    }
  }

  text = text.replace(/^(?:de la |de l'|du |des |de |d'|of )/i, '').replace(/\s*[:.]\s*$/, '');
  const comma = text.indexOf(',');
  if (comma > 0) { notes.unshift(text.slice(comma + 1).trim()); text = text.slice(0, comma); }
  text = text.replace(/\s+(?:au goût|à volonté|selon le goût)$/i, '').trim();
  text = text.replace(/(^|\s|')(b?)oeuf/gi, (_, before, b) => `${before}${b}œuf`);
  if (!text) return null;
  if (quantity != null) quantity = Math.round(quantity * 1000) / 1000;
  return { name: text.slice(0, 80), quantity, unit: quantity == null ? null : unit, note: notes.filter(Boolean).join(', ').slice(0, 120) };
}

/** Inverse of parseIngredientLine, used to fill the edit form. */
export function formatIngredientLine({ quantity, unit, note }, name) {
  const def = UNITS[unit];
  const amount = quantity == null ? '' : `${def && (def.dimension === 'mass' || def.dimension === 'volume') ? String(quantity).replace('.', ',') : formatNumber(quantity)} ${def?.label ? `${def.label} ` : ''}`;
  return `${amount}${name}${note ? ` (${note})` : ''}`;
}
