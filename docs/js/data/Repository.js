import { KIND_ORDER, toEntity } from '../domain/records.js';
import { Ingredient } from '../domain/Ingredient.js';
import { ShoppingItem } from '../domain/ShoppingItem.js';
import { ShoppingList } from '../domain/ShoppingList.js';

/**
 * The app's single source of truth. Reads come from memory, writes go to memory and to the
 * local store at once, and are marked "dirty" until the server has accepted them.
 */
export class Repository extends EventTarget {
  #records = Object.fromEntries(KIND_ORDER.map((kind) => [kind, new Map()]));
  #entities = Object.fromEntries(KIND_ORDER.map((kind) => [kind, new Map()]));

  constructor(store, memberName = () => '') {
    super();
    this.store = store;
    this.memberName = memberName;
  }

  async load() {
    for (const record of await this.store.allRecords()) this.#index(record);
    this.#changed();
  }

  #index(record) {
    this.#records[record.kind].set(record.id, record);
    if (record.deleted) this.#entities[record.kind].delete(record.id);
    else this.#entities[record.kind].set(record.id, toEntity(record.kind, record.id, record.data));
  }

  #changed() { this.dispatchEvent(new Event('change')); }

  // ---- Reading ----
  get(kind, id) { return this.#entities[kind].get(id); }
  all(kind) { return [...this.#entities[kind].values()]; }
  record(kind, id) { return this.#records[kind].get(id); }
  recipes() { return this.all('recipe').sort((a, b) => a.title.localeCompare(b.title, 'fr')); }
  plans() { return this.all('plan').sort((a, b) => b.date.localeCompare(a.date) || this.record('plan', b.id).createdAt.localeCompare(this.record('plan', a.id).createdAt)); }
  ingredientName(id) { return this.get('ingredient', id)?.name ?? id.replaceAll('-', ' '); }

  shoppingList(plan) {
    return new ShoppingList(plan, {
      recipe: (id) => this.get('recipe', id),
      ingredient: (id) => this.get('ingredient', id),
      items: this.all('item').filter((item) => item.planId === plan.id),
    });
  }

  /** Recipes that appear in a menu of the last days. */
  recentRecipeIds(days, today = new Date()) {
    const limit = new Date(today); limit.setDate(limit.getDate() - days);
    return new Set(this.plans().filter((plan) => new Date(`${plan.date}T12:00`) >= limit).flatMap((plan) => plan.meals.map((meal) => meal.recipeId)));
  }

  /** Words that contradict the "vegetarian" tag, e.g. ["lardon"]. */
  meatIn(recipe) {
    return recipe.ingredients.map((line) => this.get('ingredient', line.ingredientId)).filter((ingredient) => ingredient?.meat).map((ingredient) => ingredient.name);
  }

  // ---- Writing ----
  async save(kind, ...entities) {
    for (const entity of entities) {
      const [error] = entity.validate();
      if (error) throw new Error(error);
    }
    await this.#write(entities.map((entity) => ({ kind, id: entity.id, data: JSON.parse(JSON.stringify(entity)), deleted: false })));
  }

  remove(kind, ...ids) {
    return this.#write(ids.map((id) => ({ kind, id, data: {}, deleted: true })));
  }

  async #write(changes) {
    const now = new Date().toISOString();
    const records = changes.map((change) => {
      const previous = this.record(change.kind, change.id);
      return {
        baseRev: 0, createdBy: this.memberName(), createdAt: now, version: 0, ...previous, ...change,
        updatedBy: this.memberName(), updatedAt: now, dirty: true, error: null, version: (previous?.version ?? 0) + 1,
      };
    });
    await this.store.putRecords(records);
    records.forEach((record) => this.#index(record));
    this.#changed();
    this.dispatchEvent(new Event('write'));
  }

  /** Saves a recipe together with the ingredients that do not exist yet. */
  async saveRecipe(recipe, ingredients = []) {
    const [error] = recipe.validate();
    if (error) throw new Error(error);
    const unknown = new Map(ingredients.filter((ingredient) => !this.get('ingredient', ingredient.id)).map((ingredient) => [ingredient.id, ingredient]));
    for (const { ingredientId } of recipe.ingredients) {
      if (!this.get('ingredient', ingredientId) && !unknown.has(ingredientId)) unknown.set(ingredientId, Ingredient.fromName(ingredientId.replaceAll('-', ' ')));
    }
    if (unknown.size) await this.save('ingredient', ...unknown.values());
    await this.save('recipe', recipe);
  }

  async removePlan(plan) {
    await this.remove('item', ...this.all('item').filter((item) => item.planId === plan.id).map((item) => item.id));
    await this.remove('plan', plan.id);
  }

  toggleItem(line, planId) {
    return this.save('item', new ShoppingItem({ id: line.id, planId, label: line.manual ? line.label : null, checked: !line.checked }));
  }

  // ---- Synchronisation (used by SyncClient) ----
  dirtyRecords() {
    return KIND_ORDER.flatMap((kind) => [...this.#records[kind].values()].filter((record) => record.dirty && !record.error));
  }

  rejectedRecords() {
    return KIND_ORDER.flatMap((kind) => [...this.#records[kind].values()].filter((record) => record.dirty && record.error));
  }

  /** Stores records coming from the server, without triggering a new upload. */
  async apply(records) {
    if (!records.length) return;
    await this.store.putRecords(records);
    records.forEach((record) => this.#index(record));
    this.#changed();
  }
}

