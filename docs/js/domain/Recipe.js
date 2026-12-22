import { UNITS } from './units.js';
import { SEASONS } from './seasons.js';

export const COURSES = { starter: 'Entrée ou apéro', main: 'Plat', side: 'Accompagnement', lunch: 'Lunch', dessert: 'Dessert', breakfast: 'Petit-déjeuner' };

const text = (value, max) => String(value ?? '').trim().slice(0, max);
const minutes = (value) => (Number.isFinite(Number(value)) && Number(value) > 0 ? Math.round(Number(value)) : null);

/** A recipe refers to shared ingredients by id; it never copies their name or aisle. */
export class Recipe {
  constructor(data = {}) {
    this.id = data.id ?? crypto.randomUUID();
    this.title = text(data.title, 120);
    this.courses = (data.courses ?? []).filter((course) => course in COURSES);
    this.vegetarian = Boolean(data.vegetarian);
    this.completeMeal = Boolean(data.completeMeal);
    this.seasons = (data.seasons ?? []).filter((season) => season in SEASONS); // empty = all year
    this.servings = Number(data.servings) || 4;
    this.yieldNote = text(data.yieldNote, 120); // what the source says, e.g. "8 rouleaux"
    this.intro = text(data.intro, 600);
    this.prepMinutes = minutes(data.prepMinutes);
    this.cookMinutes = minutes(data.cookMinutes);
    this.restMinutes = minutes(data.restMinutes);
    this.ingredients = (data.ingredients ?? []).map((line) => ({
      ingredientId: line.ingredientId,
      quantity: line.quantity ?? null,
      unit: line.quantity == null ? null : line.unit in UNITS ? line.unit : 'piece',
      note: text(line.note, 120),
      ...(line.label ? { label: text(line.label, 80) } : {}), // wording of the recipe when it differs from the ingredient's name
      ...(line.group ? { group: text(line.group, 60) } : {}), // part of the recipe, such as "Sauce"
    }));
    this.steps = (data.steps ?? []).map((step) => text(step, 2000)).filter(Boolean);
    this.tips = (data.tips ?? []).map((tip) => text(tip, 1000)).filter(Boolean);
    this.notes = (data.notes ?? []).map((note) => text(note, 1000)).filter(Boolean); // remarks to check, kept folded
    this.tags = [...new Set((data.tags ?? []).map((tag) => text(tag, 30).toLowerCase()).filter(Boolean))].slice(0, 12);
    this.sourceUrl = /^https?:\/\//i.test(data.sourceUrl ?? '') ? text(data.sourceUrl, 500) : '';
    this.sourceAuthor = text(data.sourceAuthor, 80);
    this.photoId = data.photoId ?? null;
  }

  get totalMinutes() {
    return (this.prepMinutes ?? 0) + (this.cookMinutes ?? 0) || null;
  }

  isInSeason(season) {
    return this.seasons.length === 0 || this.seasons.includes(season);
  }

  /** True when the recipe meets every criterion given; missing criteria are ignored. */
  matches({ course, vegetarian, completeMeal, season, maxMinutes, tag } = {}) {
    return (!course || this.courses.includes(course))
      && (!vegetarian || this.vegetarian)
      && (!completeMeal || this.completeMeal)
      && (!season || this.isInSeason(season))
      && (!maxMinutes || (this.totalMinutes != null && this.totalMinutes <= maxMinutes))
      && (!tag || this.tags.includes(tag));
  }

  /** Ingredient lines for another number of people. */
  scaledIngredients(servings) {
    const ratio = servings / this.servings;
    return this.ingredients.map((line) => ({ ...line, quantity: line.quantity == null ? null : line.quantity * ratio }));
  }

  validate() {
    const errors = [];
    if (!this.title) errors.push('Donne un titre à la recette.');
    if (!this.courses.length) errors.push('Choisis au moins un type de plat.');
    if (!(this.servings >= 1 && this.servings <= 50)) errors.push('Le nombre de personnes doit être entre 1 et 50.');
    if (!this.ingredients.length) errors.push('Ajoute au moins un ingrédient.');
    if (this.ingredients.length > 100 || this.steps.length > 60) errors.push('La recette est trop longue.');
    for (const line of this.ingredients) {
      if (typeof line.ingredientId !== 'string' || !line.ingredientId) errors.push("Un ingrédient n'a pas de nom.");
      if (line.quantity != null && !(typeof line.quantity === 'number' && line.quantity > 0 && line.quantity < 1e6)) errors.push(`La quantité de « ${line.ingredientId} » est invalide.`);
    }
    if (this.photoId != null && !/^[0-9a-f-]{36}$/.test(this.photoId)) errors.push('La photo est invalide.');
    return errors;
  }

  toJSON() {
    const { id, ...data } = this;
    return data;
  }
}
