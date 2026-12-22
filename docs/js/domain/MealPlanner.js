/** Picks meals at random within the constraints of a request. No AI involved. */
export class MealPlanner {
  /** @param {Recipe[]} recipes @param {() => number} random returns a number in [0, 1) */
  constructor(recipes, random = Math.random) {
    this.recipes = recipes;
    this.random = random;
  }

  /**
   * @param {object} request
   * @param {number} request.count            number of meals
   * @param {number} request.vegetarianCount  how many of them must be vegetarian (at least)
   * @param {object} request.criteria         see Recipe.matches
   * @param {Set<string>} request.recentIds   recipes to avoid when possible
   * @returns {{slots: {recipeId: string, vegetarian: boolean}[], warnings: string[]}}
   */
  draw({ count, vegetarianCount = 0, criteria = {}, recentIds = new Set() }) {
    const chosen = new Set();
    const slots = [];
    let repeated = 0;
    const required = Math.min(vegetarianCount, count);
    for (let i = 0; i < count; i += 1) {
      const vegetarian = i < required;
      const pick = this.pickOne({ vegetarian, criteria, recentIds, excludedIds: chosen });
      if (!pick) continue;
      if (recentIds.has(pick.id)) repeated += 1;
      chosen.add(pick.id);
      slots.push({ recipeId: pick.id, vegetarian });
    }

    const warnings = [];
    const vegetarianFound = slots.filter((slot) => slot.vegetarian).length;
    if (vegetarianFound < required) warnings.push(`Seulement ${vegetarianFound} recette${vegetarianFound > 1 ? 's' : ''} végétarienne${vegetarianFound > 1 ? 's' : ''} sur ${required} ${required > 1 ? 'demandées' : 'demandée'}.`);
    if (slots.length < count) warnings.push(`Il n'y a que ${slots.length} recette${slots.length > 1 ? 's' : ''} qui ${slots.length > 1 ? 'correspondent' : 'correspond'} : élargis les critères ou ajoute des recettes.`);
    if (repeated) warnings.push(`${repeated} recette${repeated > 1 ? 's ont' : ' a'} déjà été mangée${repeated > 1 ? 's' : ''} récemment, faute d'autre choix.`);
    return { slots: this.#shuffle(slots), warnings };
  }

  /** One random recipe, avoiding recent ones when there is another choice. */
  pickOne({ vegetarian = false, criteria = {}, recentIds = new Set(), excludedIds = new Set() }) {
    const pool = this.recipes.filter((recipe) => !excludedIds.has(recipe.id) && recipe.matches({ ...criteria, vegetarian: vegetarian || criteria.vegetarian }));
    const fresh = pool.filter((recipe) => !recentIds.has(recipe.id));
    const from = fresh.length ? fresh : pool;
    return from.length ? from[Math.floor(this.random() * from.length)] : null;
  }

  #shuffle(list) {
    const result = [...list];
    for (let i = result.length - 1; i > 0; i -= 1) {
      const j = Math.floor(this.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }
}
