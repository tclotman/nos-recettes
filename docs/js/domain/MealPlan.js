const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A saved menu: an ordered list of recipes, each with its own number of people. */
export class MealPlan {
  constructor({ id, name, date, meals, listCleared } = {}) {
    this.id = id ?? crypto.randomUUID();
    this.name = String(name ?? '').trim().slice(0, 80);
    this.date = date;
    this.meals = (meals ?? []).map((meal) => ({ recipeId: meal.recipeId, servings: Number(meal.servings) || 4 }));
    this.listCleared = Boolean(listCleared); // the shopping list was emptied by hand
  }

  validate() {
    const errors = [];
    if (!this.name) errors.push('Donne un nom au menu.');
    if (!DATE.test(this.date ?? '')) errors.push('La date du menu est invalide.');
    if (this.meals.length > 40) errors.push('Un menu contient au maximum 40 repas.');
    if (this.meals.some((meal) => typeof meal.recipeId !== 'string' || !(meal.servings >= 1 && meal.servings <= 50))) errors.push('Un repas du menu est invalide.');
    return errors;
  }

  toJSON() {
    const { id, ...data } = this;
    return data;
  }
}
