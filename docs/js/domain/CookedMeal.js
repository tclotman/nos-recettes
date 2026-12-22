const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A recipe cooked on a given day without being part of a menu. One per recipe and day. */
export class CookedMeal {
  constructor({ id, recipeId, date } = {}) {
    this.recipeId = recipeId;
    this.date = date;
    this.id = id ?? `${recipeId}:${date}`;
  }

  validate() {
    return typeof this.recipeId === 'string' && this.recipeId && DATE.test(this.date ?? '') ? [] : ['La recette cuisinée est invalide.'];
  }

  toJSON() {
    const { id, ...data } = this;
    return data;
  }
}
