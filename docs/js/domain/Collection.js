/**
 * A selection of recipes made by a household, called "catalogue" in the interface
 * (catalog.js is something else: what the app knows about ingredients).
 * It remembers the recipes taken out by hand, so that adding a whole group again does not bring them back.
 */
export class Collection {
  static MAX = 5000;

  constructor({ id, name, recipeIds, removedIds } = {}) {
    this.id = id ?? crypto.randomUUID();
    this.name = String(name ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
    this.recipeIds = [...new Set(recipeIds ?? [])];
    this.removedIds = [...new Set(removedIds ?? [])];
  }

  has(recipeId) { return this.recipeIds.includes(recipeId); }
  wasRemoved(recipeId) { return this.removedIds.includes(recipeId); }

  /** Copy of this collection with more recipes. */
  with(ids) {
    const added = new Set(ids);
    return new Collection({ ...this, recipeIds: [...this.recipeIds, ...added], removedIds: this.removedIds.filter((id) => !added.has(id)) });
  }

  /** Copy without some recipes. `remember` is false when an addition is merely undone. */
  without(ids, remember = true) {
    const out = new Set(ids);
    return new Collection({ ...this, recipeIds: this.recipeIds.filter((id) => !out.has(id)), removedIds: remember ? [...this.removedIds, ...out] : this.removedIds });
  }

  validate() {
    const errors = [];
    if (!this.name) errors.push('Donne un nom au catalogue.');
    if (this.recipeIds.length > Collection.MAX || this.removedIds.length > Collection.MAX) errors.push('Ce catalogue contient trop de recettes.');
    if ([...this.recipeIds, ...this.removedIds].some((id) => typeof id !== 'string' || !id)) errors.push('Une recette du catalogue est invalide.');
    return errors;
  }

  toJSON() {
    const { id, ...data } = this;
    return data;
  }
}
