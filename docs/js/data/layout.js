// How the shared data is laid out in the repository: readable JSON files, with their full history kept by Git.
//   ingredients.json      all ingredients
//   recettes/<id>.json    one file per recipe
//   menus/<id>.json       a menu, its ticks and its extra shopping lines
//   photos/<id>.jpg
export const INGREDIENTS = 'ingredients.json';

export function pathOf(kind, id) {
  switch (kind) {
    case 'ingredient': return INGREDIENTS;
    case 'recipe': return `recettes/${id}.json`;
    case 'plan': return `menus/${id}.json`;
    case 'item': return `menus/${id.split(':')[0]}.json`;
    default: throw new Error(`Unknown kind: ${kind}`);
  }
}

export const isDataPath = (path) => path === INGREDIENTS || /^(recettes|menus)\/[^/]+\.json$/.test(path);
export const photoPath = (id) => `photos/${id}.jpg`;

const order = (a, b) => (a.kind + a.id < b.kind + b.id ? -1 : 1);

export const writeFile = (records) => `${JSON.stringify([...records].sort(order), null, 1)}\n`;

export function readFile(text) {
  const records = JSON.parse(text);
  if (!Array.isArray(records)) throw new Error('Unexpected content');
  return records.filter((record) => record && typeof record.kind === 'string' && typeof record.id === 'string' && Number.isSafeInteger(record.rev));
}
