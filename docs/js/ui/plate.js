// Draws a plate from the recipe's own ingredients: every recipe is recognisable even without a photo.
import { s } from './dom.js';

const COLORS = {
  potiron: '#f28a1c', potimarron: '#ee7424', 'tofu-fume': '#c9955a', tofu: '#f3e6c4', 'beurre-de-cacahuete': '#c98a45', cacahuete: '#d6a05e', burrata: '#f8f5ea', asperge: '#8fb84a', skyr: '#f8f6f0', amande: '#d9b07a', noisette: '#a9723f', chocolat: '#4b2a1c', banane: '#f5dd6a', lentille: '#8a7a45', quinoa: '#e6d3a0', gnocchi: '#f0dc9c', pasteque: '#ee4f5f', melon: '#f7a953', 'graine-de-chia': '#5b5560', carotte: '#f0791e', 'patate-douce': '#e8762c', butternut: '#f0a03c', orange: '#f58b1f', tomate: '#e23b2e', 'tomate-cerise': '#e23b2e',
  'tomate-pelee': '#d93a2b', passata: '#cf3325', 'poivron-rouge': '#d62f2f', poivron: '#e5b92b', fraise: '#e1304a', framboise: '#c92250', betterave: '#8e1f4f',
  epinard: '#3f8f3a', brocoli: '#4a9a3f', courgette: '#6fae3f', 'petit-pois': '#7dbb45', 'haricot-vert': '#4f9c43', salade: '#8fc651', avocat: '#a6c34c', basilic: '#3f8f3a',
  persil: '#3f8f3a', coriandre: '#3f8f3a', poireau: '#a3c765', concombre: '#8cc26a', chicon: '#e6e2a0', oignon: '#e9d3e2', 'oignon-rouge': '#a24a86', ail: '#f0e8d6', champignon: '#b08a63', aubergine: '#5a2d6d',
  citron: '#f7d33c', mais: '#f5c931', oeuf: '#f7bf2f', fromage: '#f3c64e', parmesan: '#f3d98a', mozzarella: '#f6f2e6', feta: '#f6f2e6', 'creme-liquide': '#f6f0e0', 'creme-fraiche': '#f6f0e0', chevre: '#f6f2e6', halloumi: '#ecd9a8',
  'lentille-corail': '#ef8f4a', 'lentille-verte': '#6d6a3a', 'pois-chiche': '#e3bd72', 'haricot-rouge': '#8d2f2f', riz: '#f4eedf', 'riz-arborio': '#f4eedf', pate: '#f0d58c', spaghetti: '#f0d58c', orzo: '#f0d58c',
  'pomme-de-terre': '#ecd07c', pomme: '#d8493a', poire: '#c9cf5a', 'chocolat-noir': '#4b2a1c', cacao: '#4b2a1c', speculoos: '#b5713a', mascarpone: '#f6f0e0', saumon: '#f58f76', crevette: '#f59c84', poulet: '#e2b277', boeuf: '#8a4630',
  'hache-de-boeuf': '#8a4630', hache: '#8a4630', lardon: '#d9776f', jambon: '#ee9c9c', 'lait-de-coco': '#f6f2e6', noix: '#a8743f', myrtille: '#3f4aa0', curry: '#e6a91f', chou: '#a9cc6b', 'chou-fleur': '#f1ead2', panais: '#efe3bb',
};
const BY_AISLE = { produce: '#7fb547', meat: '#b05c42', fish: '#f0957c', dairy: '#f5ecd2', bakery: '#d9a35b', dry: '#ecd592', canned: '#d5673a', baking: '#e8cfa0', frozen: '#7dbb45', other: '#cbb28a' };

function generator(text) {
  let state = 2166136261;
  for (const char of text) state = Math.imul(state ^ char.codePointAt(0), 16777619);
  return () => { state = Math.imul(state ^ (state >>> 15), 2246822507) + 0x6d2b79f5 | 0; return ((state ^ (state >>> 13)) >>> 0) / 4294967296; };
}

export function plate(recipe, ingredientOf) {
  const random = generator(recipe.id);
  const colors = recipe.ingredients
    .map((line) => ({ id: line.ingredientId, ingredient: ingredientOf(line.ingredientId) }))
    .filter(({ ingredient }) => !ingredient?.staple && ingredient?.aisle !== 'spices' && ingredient?.aisle !== 'drinks')
    .map(({ id, ingredient }) => COLORS[id] ?? BY_AISLE[ingredient?.aisle] ?? BY_AISLE.other)
    .slice(0, 6);
  if (!colors.length) colors.push(BY_AISLE.other);

  const pieces = [];
  for (let i = 0; i < 26; i += 1) {
    // Points spread evenly over a disc (sunflower layout), then nudged.
    const angle = i * 2.39996 + random() * 0.5;
    const radius = 25 * Math.sqrt((i + 0.4) / 26);
    const x = 50 + Math.cos(angle) * radius;
    const y = 50 + Math.sin(angle) * radius;
    const fill = colors[i % colors.length];
    const turn = Math.round(random() * 180);
    const kind = colors.indexOf(fill) % 3;
    if (kind === 0) pieces.push(s('rect', { x: x - 5, y: y - 4, width: 10, height: 8, rx: 2.5, fill, transform: `rotate(${turn} ${x} ${y})` }));
    else if (kind === 1) pieces.push(s('circle', { cx: x, cy: y, r: 3.6 + random() * 1.6, fill }));
    else pieces.push(s('path', { d: `M${x - 6} ${y}q6-6 12 0q-6 6-12 0z`, fill, transform: `rotate(${turn} ${x} ${y})` }));
  }
  return s('svg', { viewBox: '0 0 100 100', class: 'plate', 'aria-hidden': 'true' },
    s('circle', { cx: 50, cy: 50, r: 47, class: 'plate-body' }),
    s('circle', { cx: 50, cy: 50, r: 47, class: 'plate-rim' }),
    s('circle', { cx: 50, cy: 50, r: 34, class: 'plate-well' }),
    s('circle', { cx: 50, cy: 50, r: 28, fill: colors[0], opacity: 0.35 }),
    pieces);
}
