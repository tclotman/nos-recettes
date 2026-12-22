// Exchange format: how recipes enter and leave the app as text (file, website, any AI assistant).
import { COURSES, Recipe } from './Recipe.js';
import { SEASONS } from './seasons.js';
import { AISLES, isDescription, lookup } from './catalog.js';
import { UNITS } from './units.js';
import { Ingredient } from './Ingredient.js';
import { formatIngredientLine, parseIngredientLine } from './ingredientParser.js';
import { toSlug } from './text.js';

export const FORMAT = 'nos-recettes/1';

const known = (name) => !isDescription(toSlug(name)) && Boolean(lookup(toSlug(name)).name);

/** "sel, poivre et muscade" is three ingredients; "oignon, émincé" is one with a remark. */
function splitNames(parsed, isText) {
  if (parsed.quantity != null) return [parsed];
  const whole = isText && parsed.note ? `${parsed.name}, ${parsed.note}` : parsed.name;
  if (CATALOG_PHRASE.test(whole)) return [parsed];
  const parts = whole.split(/,| et (?:de |d')?/).map((part) => part.trim()).filter(Boolean);
  return parts.length > 1 && parts.every(known) ? parts.map((name) => ({ ...parsed, name, note: '' })) : [parsed];
}
const CATALOG_PHRASE = /ail et fines herbes/i;

/** Turns ingredient texts or {name, quantity, unit, note, aisle, group} objects into recipe lines and ingredients. */
export function readIngredients(list) {
  const lines = [];
  const ingredients = [];
  let heading = '';
  for (const entry of list ?? []) {
    const isText = typeof entry === 'string';
    if (isText && /^\s*[^\d\s].{0,58}:\s*$/.test(entry)) { heading = entry.replace(/\s*:\s*$/, '').trim(); continue; } // "Sauce :"
    const parsed = isText ? parseIngredientLine(entry) : entry?.name ? {
      name: String(entry.name),
      quantity: entry.quantity == null || entry.quantity === '' ? null : Number(String(entry.quantity).replace(',', '.')),
      unit: entry.unit ?? 'piece',
      note: entry.note ?? '',
    } : null;
    if (!parsed) continue;
    for (const { name, quantity, unit, note } of splitNames(parsed, isText)) {
      const ingredient = Ingredient.fromName(name, entry?.aisle);
      if (!ingredient.id) continue;
      ingredients.push(ingredient);
      lines.push({ ingredientId: ingredient.id, quantity, unit, note, label: name.toLowerCase() === ingredient.name.toLowerCase() ? '' : name, group: isText ? heading : entry.group ?? '' });
    }
  }
  return { lines, ingredients };
}

/** Text of the ingredient field in the form; readIngredients reads it back identically. */
export function writeIngredients(lines, nameOf) {
  let heading = '';
  return lines.flatMap((line) => {
    const text = formatIngredientLine(line, line.label || nameOf(line.ingredientId));
    const isNew = (line.group ?? '') !== heading;
    heading = line.group ?? '';
    return isNew && heading ? [`${heading} :`, text] : [text];
  }).join('\n');
}

function fromEntry(entry) {
  const { lines, ingredients } = readIngredients(entry.ingredients);
  const recipe = new Recipe({
    title: entry.title, courses: [entry.courses ?? entry.course ?? []].flat(), vegetarian: entry.vegetarian, completeMeal: entry.complete_meal,
    seasons: entry.seasons, servings: entry.servings, prepMinutes: entry.prep_minutes, cookMinutes: entry.cook_minutes, restMinutes: entry.rest_minutes,
    yieldNote: entry.yield_note, intro: entry.intro, tips: entry.tips, notes: entry.notes, sourceAuthor: entry.source_author,
    ingredients: lines, steps: entry.steps, tags: entry.tags, sourceUrl: entry.source_url,
  });
  return { recipe, ingredients, photo: /^data:image\/(jpeg|png|webp);base64,/.test(entry.photo ?? '') ? entry.photo : null };
}

/** Reads recipes from text; tolerates the prose and code fences an AI assistant puts around JSON. */
export function parseRecipes(source) {
  const start = source.search(/[[{]/);
  const end = Math.max(source.lastIndexOf('}'), source.lastIndexOf(']'));
  if (start < 0 || end < start) throw new Error("Ce texte ne contient pas de recette au bon format. Copie d'abord les instructions, puis colle la réponse complète de l'assistant.");
  let data;
  try {
    data = JSON.parse(source.slice(start, end + 1));
  } catch {
    throw new Error("Le texte est incomplet ou abîmé. Copie toute la réponse de l'assistant, du premier au dernier caractère.");
  }
  const entries = Array.isArray(data) ? data : data.recipes ?? [data];
  if (!Array.isArray(entries) || !entries.length) throw new Error("Aucune recette n'a été trouvée dans ce texte.");
  return entries.map(fromEntry);
}

/** Readable, self-contained copy of the recipes, with ingredient names instead of ids. */
export function exportRecipes(recipes, ingredientOf, photoOf = () => undefined) {
  return {
    format: FORMAT,
    recipes: recipes.map((recipe) => ({
      title: recipe.title, courses: recipe.courses, vegetarian: recipe.vegetarian, complete_meal: recipe.completeMeal, seasons: recipe.seasons,
      servings: recipe.servings, yield_note: recipe.yieldNote, prep_minutes: recipe.prepMinutes, cook_minutes: recipe.cookMinutes, rest_minutes: recipe.restMinutes, intro: recipe.intro,
      ingredients: recipe.ingredients.map((line) => {
        const ingredient = ingredientOf(line.ingredientId);
        return { name: line.label || (ingredient?.name ?? line.ingredientId.replaceAll('-', ' ')), quantity: line.quantity, unit: line.unit, note: line.note, group: line.group, aisle: ingredient?.aisle };
      }),
      steps: recipe.steps, tips: recipe.tips, notes: recipe.notes, tags: recipe.tags, source_url: recipe.sourceUrl, source_author: recipe.sourceAuthor, photo: photoOf(recipe),
    })),
  };
}

/** Instructions to paste in any AI assistant, together with a PDF, a photo or a caption. */
export function assistantPrompt(knownNames, link = '') {
  const example = {
    format: FORMAT,
    recipes: [{
      title: 'Risotto au potiron', courses: ['main'], vegetarian: true, complete_meal: true, seasons: ['autumn', 'winter'], servings: 4, prep_minutes: 15, cook_minutes: 30,
      ingredients: [{ name: 'potiron', quantity: 800, unit: 'g', note: 'en cubes', aisle: 'produce' }, { name: 'sel', quantity: null, unit: null, note: '', aisle: 'spices' }],
      steps: ['Faire revenir le potiron 10 minutes.', '...'], tips: ['Se congèle bien.'], tags: ['rapide'], source_url: '', source_author: '',
    }],
  };
  return `Convertis la ou les recettes que je te donne (PDF, photo, texte ou lien) en JSON, sans rien ajouter autour.${link ? `\nLien de la recette, à recopier dans "source_url" : ${link}` : ''}

Règles :
- Textes en français, quantités en unités métriques.
- "courses" : une ou plusieurs valeurs parmi ${Object.entries(COURSES).map(([key, label]) => `"${key}" (${label.toLowerCase()})`).join(', ')}.
- "vegetarian" : true seulement s'il n'y a ni viande ni poisson.
- "complete_meal" : true si le plat suffit comme repas (féculent, légumes et protéines).
- "seasons" : valeurs parmi ${Object.keys(SEASONS).map((key) => `"${key}"`).join(', ')}, d'après les légumes et fruits utilisés. Liste vide si la recette convient toute l'année.
- "unit" : une valeur parmi ${Object.keys(UNITS).map((key) => `"${key}"`).join(', ')}, ou null sans quantité.
- "name" : le nom simple de l'ingrédient au singulier ; mets la préparation (« en cubes ») dans "note". Reprends un de ces noms quand il convient : ${knownNames.join(', ')}.
- "aisle" : une valeur parmi ${Object.keys(AISLES).map((key) => `"${key}"`).join(', ')}.
- Si le nombre de personnes ou une quantité manque, estime-la et signale-le dans "notes" (liste de phrases).
- "group" (facultatif) : la partie de la recette à laquelle l'ingrédient appartient, par exemple "Sauce".

Exemple du format attendu :
${JSON.stringify(example, null, 2)}`;
}
