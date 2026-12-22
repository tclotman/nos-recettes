// The four kinds of shared objects. The same classes validate them in the forms and before they are shared.
import { Ingredient } from './Ingredient.js';
import { Recipe } from './Recipe.js';
import { MealPlan } from './MealPlan.js';
import { ShoppingItem } from './ShoppingItem.js';

export const KINDS = { ingredient: Ingredient, recipe: Recipe, plan: MealPlan, item: ShoppingItem };

/** Order in which changes are sent: an ingredient must exist before a recipe that uses it. */
export const KIND_ORDER = Object.keys(KINDS);

export const MAX_CHANGES = 200; // per commit

export function toEntity(kind, id, data) {
  return new KINDS[kind]({ ...data, id });
}
