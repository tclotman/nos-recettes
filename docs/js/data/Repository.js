import { HOUSEHOLD_KINDS, KIND_ORDER, toEntity } from '../domain/records.js';
import { CookedMeal } from '../domain/CookedMeal.js';
import { MealPlan } from '../domain/MealPlan.js';
import { House } from '../domain/Household.js';
import { Ingredient } from '../domain/Ingredient.js';
import { ShoppingItem } from '../domain/ShoppingItem.js';
import { ShoppingList } from '../domain/ShoppingList.js';
import { fold } from '../domain/text.js';

/**
 * The app's single source of truth. Reads come from memory, writes go to memory and to the
 * local store at once, and are marked "dirty" until the server has accepted them.
 */
export class Repository extends EventTarget {
  #records = Object.fromEntries(KIND_ORDER.map((kind) => [kind, new Map()]));
  #entities = Object.fromEntries(KIND_ORDER.map((kind) => [kind, new Map()]));
  #editing = Promise.resolve(); // changes to collections, one after the other

  constructor(store, memberName = () => '') {
    super();
    this.store = store;
    this.memberName = memberName;
  }

  async load() {
    for (const record of await this.store.allRecords()) if (record.kind in this.#records) this.#index(record);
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
  collections() { return this.all('collection').sort((a, b) => a.name.localeCompare(b.name, 'fr')); }

  /** Recipes of a collection, or all of them when there is none (any more) with this id. */
  recipesOf(collectionId) {
    const collection = collectionId && this.get('collection', collectionId);
    if (!collection) return this.recipes();
    const chosen = new Set(collection.recipeIds);
    return this.recipes().filter((recipe) => chosen.has(recipe.id));
  }

  ingredientName(id) { return this.get('ingredient', id)?.name ?? id.replaceAll('-', ' '); }

  shoppingList(plan) {
    return new ShoppingList(plan, {
      recipe: (id) => this.get('recipe', id),
      ingredient: (id) => this.get('ingredient', id),
      items: this.all('item').filter((item) => item.planId === plan.id),
    });
  }

  /** What the household ate: meals of its saved menus and recipes marked as cooked. */
  #eaten() {
    return [...this.plans().flatMap((plan) => plan.meals.map((meal) => ({ recipeId: meal.recipeId, date: plan.date }))), ...this.all('cooked')];
  }

  recentRecipeIds(days, today = new Date()) {
    const limit = new Date(today); limit.setDate(limit.getDate() - days);
    return new Set(this.#eaten().filter(({ date }) => new Date(`${date}T12:00`) >= limit).map(({ recipeId }) => recipeId));
  }

  /** Last day the recipe was cooked or on a menu, as YYYY-MM-DD. */
  lastEaten(recipeId) {
    return this.#eaten().filter((meal) => meal.recipeId === recipeId).map(({ date }) => date).sort().at(-1) ?? null;
  }

  /** Name of the person who added the recipe. It is also what a batch imported for someone is labelled with. */
  authorOf(recipeId) { return this.record('recipe', recipeId)?.createdBy?.trim() ?? ''; }

  isBy(recipeId, name) { return fold(this.authorOf(recipeId)) === fold(name); }

  /** Everyone who added recipes, the most generous first: [{name, count}]. */
  authors() {
    const people = new Map();
    for (const { id } of this.all('recipe')) {
      const name = this.authorOf(id);
      if (!name) continue;
      if (!people.has(fold(name))) people.set(fold(name), { name, count: 0 });
      people.get(fold(name)).count += 1;
    }
    return [...people.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'fr'));
  }

  /** Recipes can only be corrected by the person who added them. */
  isMine(recipeId) {
    const author = this.record('recipe', recipeId)?.createdBy;
    return author != null && fold(author) === fold(this.memberName());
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

  /** Menus and shopping lines can be removed; recipes are there to stay. */
  remove(kind, ...ids) {
    if (!HOUSEHOLD_KINDS.includes(kind)) throw new Error('Une recette ne peut pas être supprimée.');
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

  /** Empties the shopping list in one go. The menu itself stays, with its place in the history. */
  async clearShopping(plan) {
    await this.save('plan', new MealPlan({ ...plan, listCleared: true }));
    const ids = this.all('item').filter((item) => item.planId === plan.id).map((item) => item.id);
    if (ids.length) await this.remove('item', ...ids);
  }

  restoreShopping(plan) { return this.save('plan', new MealPlan({ ...plan, listCleared: false })); }

  /** Applies a change to the latest state of a collection, so that quick taps never undo each other. */
  changeCollection(id, change) {
    const run = this.#editing.then(() => {
      const collection = this.get('collection', id);
      if (!collection) throw new Error("Ce catalogue n'existe plus.");
      return this.save('collection', change(collection));
    });
    this.#editing = run.catch(() => {});
    return run;
  }

  toggleItem(line, planId) {
    return this.save('item', new ShoppingItem({ id: line.id, planId, label: line.manual ? line.label : null, checked: !line.checked }));
  }

  // ---- Household ----
  house() { return this.get('house', House.ID) ?? null; }

  /** People of the household, with the devices of each. */
  residents() {
    const people = new Map();
    for (const { id, name } of this.all('resident')) {
      const key = fold(name);
      if (!people.has(key)) people.set(key, { name, devices: [] });
      people.get(key).devices.push(id);
    }
    return [...people.values()].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  }

  isManager() { const house = this.house(); return Boolean(house) && fold(house.manager) === fold(this.memberName()); }

  /** Marks a recipe as cooked on a day, or takes it back. */
  toggleCooked(recipeId, date) {
    const meal = new CookedMeal({ recipeId, date });
    return this.get('cooked', meal.id) ? this.remove('cooked', meal.id) : this.save('cooked', meal);
  }

  /**
   * Forgets the menus, shopping lists and history on this phone, before it opens another household.
   * The records chosen by `keep` stay and will be sent to the new household.
   */
  async resetHousehold(keep = () => false) {
    const records = HOUSEHOLD_KINDS.flatMap((kind) => [...this.#records[kind].values()]);
    const kept = records.filter(keep).map((record) => ({ ...record, rev: 0, baseRev: 0, dirty: true, error: null }));
    await this.store.removeRecords(records);
    for (const kind of HOUSEHOLD_KINDS) { this.#records[kind].clear(); this.#entities[kind].clear(); }
    if (kept.length) await this.store.putRecords(kept);
    kept.forEach((record) => this.#index(record));
    this.#changed();
  }

  // ---- Synchronisation (used by SyncClient) ----
  dirtyRecords() {
    return KIND_ORDER.flatMap((kind) => [...this.#records[kind].values()].filter((record) => record.dirty && !record.error));
  }

  rejectedRecords() {
    return KIND_ORDER.flatMap((kind) => [...this.#records[kind].values()].filter((record) => record.dirty && record.error));
  }

  /** Stores records coming from the server, without triggering a new upload. */
  async apply(received) {
    const records = received.filter((record) => record.kind in this.#records); // a newer version may know more kinds
    if (!records.length) return;
    await this.store.putRecords(records);
    records.forEach((record) => this.#index(record));
    this.#changed();
  }
}

