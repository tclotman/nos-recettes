// The kinds of shared objects. The same classes validate them in the forms and before they are shared.
import { Ingredient } from './Ingredient.js';
import { Recipe } from './Recipe.js';
import { MealPlan } from './MealPlan.js';
import { ShoppingItem } from './ShoppingItem.js';
import { CookedMeal } from './CookedMeal.js';
import { House, Resident } from './Household.js';
import { Collection } from './Collection.js';

export const KINDS = { ingredient: Ingredient, recipe: Recipe, plan: MealPlan, item: ShoppingItem, cooked: CookedMeal, house: House, resident: Resident, collection: Collection };

/** Only visible to the people of the same household. Everything else is common to all members. */
export const HOUSEHOLD_KINDS = ['plan', 'item', 'cooked', 'house', 'resident', 'collection'];

/** Among them, what people wrote themselves, as opposed to who they are. */
export const MENU_KINDS = ['plan', 'item', 'cooked', 'collection'];

/** Order in which changes are sent: an ingredient must exist before a recipe that uses it. */
export const KIND_ORDER = Object.keys(KINDS);

export const MAX_CHANGES = 200; // per commit

export function toEntity(kind, id, data) {
  return new KINDS[kind]({ ...data, id });
}
