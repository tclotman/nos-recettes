import { AISLES } from './catalog.js';
import { Ingredient } from './Ingredient.js';
import { QuantitySum } from './units.js';
import { ShoppingItem } from './ShoppingItem.js';

// Needed by recipes, never bought.
const FREE = new Set(['eau']);

/** Adds up the ingredients of a menu, grouped by supermarket aisle. In each aisle, what is already in the basket goes last. */
export class ShoppingList {
  /**
   * @param {MealPlan} plan
   * @param {{recipe: (id) => Recipe, ingredient: (id) => Ingredient, items: ShoppingItem[]}} source
   */
  constructor(plan, { recipe, ingredient, items = [] }) {
    const lines = new Map();
    this.missingRecipes = 0;
    for (const meal of plan.listCleared ? [] : plan.meals) {
      const found = recipe(meal.recipeId);
      if (!found) { this.missingRecipes += 1; continue; }
      for (const { ingredientId, quantity, unit } of found.scaledIngredients(meal.servings)) {
        if (FREE.has(ingredientId)) continue;
        if (!lines.has(ingredientId)) lines.set(ingredientId, { sum: new QuantitySum(), recipes: new Set() });
        const line = lines.get(ingredientId);
        line.sum.add(quantity, unit);
        line.recipes.add(found.title);
      }
    }

    const ticks = new Map(items.filter((item) => !item.label).map((item) => [item.id, item.checked]));
    const all = [...lines].map(([ingredientId, { sum, recipes }]) => {
      const known = ingredient(ingredientId) ?? new Ingredient({ id: ingredientId, name: ingredientId.replaceAll('-', ' ') });
      const id = ShoppingItem.tickId(plan.id, ingredientId);
      return {
        id, label: known.name, quantity: sum.partsToBuy().join(' + '), recipes: [...recipes],
        group: known.staple ? 'staples' : known.aisle, checked: ticks.get(id) ?? false, manual: false,
      };
    });
    for (const item of items.filter((entry) => entry.label)) {
      all.push({ id: item.id, label: item.label, quantity: '', recipes: [], group: 'manual', checked: item.checked, manual: true });
    }

    const titles = { ...AISLES, manual: 'Ajouté à la main', staples: 'À vérifier dans le placard' };
    this.groups = Object.entries(titles)
      .map(([key, title]) => ({ key, title, lines: all.filter((line) => line.group === key).sort((a, b) => a.checked - b.checked || a.label.localeCompare(b.label, 'fr')) }))
      .filter((group) => group.lines.length);
    this.total = all.length;
    this.remaining = all.filter((line) => !line.checked).length;
  }

  /** Plain text of what is still to buy, for sharing in any messaging app. */
  toText(title) {
    const blocks = this.groups
      .map((group) => ({ ...group, lines: group.lines.filter((line) => !line.checked) }))
      .filter((group) => group.lines.length)
      .map((group) => `${group.title}\n${group.lines.map((line) => `- ${line.label}${line.quantity ? ` : ${line.quantity}` : ''}`).join('\n')}`);
    return [title, ...blocks].join('\n\n');
  }
}
