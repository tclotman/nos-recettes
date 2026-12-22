// How the shared data is laid out in the repository, with its full history kept by Git.
//   ingredients.json                 all ingredients                          readable by every member
//   recettes/<id>.json               one file per recipe                      readable by every member
//   photos/<id>.jpg                                                           readable by every member
//   foyers/<household>/<menu>.json   a menu, its ticks and extra lines        encrypted
//   foyers/<household>/cuisine.json  recipes cooked outside a menu            encrypted
import { HOUSEHOLD_KINDS } from '../domain/records.js';

export const INGREDIENTS = 'ingredients.json';
export const isPrivateKind = (kind) => HOUSEHOLD_KINDS.includes(kind);
export const isPrivatePath = (path) => path.startsWith('foyers/');
/** Menus of the first version, which every member could read. */
export const isOldMenuPath = (path) => path.startsWith('menus/');

export function pathOf(kind, id, householdId) {
  switch (kind) {
    case 'ingredient': return INGREDIENTS;
    case 'recipe': return `recettes/${id}.json`;
    case 'plan': return `foyers/${householdId}/${id}.json`;
    case 'item': return `foyers/${householdId}/${id.split(':')[0]}.json`;
    case 'cooked': return `foyers/${householdId}/cuisine.json`;
    default: throw new Error(`Unknown kind: ${kind}`);
  }
}

/** Files this phone reads: the shared ones and those of its own household. */
export const isDataPath = (path, householdId) => path === INGREDIENTS || /^recettes\/[^/]+\.json$/.test(path)
  || (Boolean(householdId) && path.startsWith(`foyers/${householdId}/`));
export const photoPath = (id) => `photos/${id}.jpg`;

const order = (a, b) => (a.kind + a.id < b.kind + b.id ? -1 : 1);

export const writeFile = (records) => `${JSON.stringify([...records].sort(order), null, 1)}\n`;

export function readFile(text) {
  const records = JSON.parse(text);
  if (!Array.isArray(records)) throw new Error('Unexpected content');
  return records.filter((record) => record && typeof record.kind === 'string' && typeof record.id === 'string' && Number.isSafeInteger(record.rev));
}
