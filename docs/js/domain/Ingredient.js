import { toSlug } from './text.js';
import { AISLES, lookup } from './catalog.js';

/**
 * An ingredient exists once in the database. Its id comes from its name, so two people
 * adding "Tomates" and "tomate" on two offline phones still end up with one ingredient.
 */
export class Ingredient {
  constructor({ id, name, aisle, staple, meat }) {
    this.id = id ?? toSlug(name);
    this.name = String(name ?? '').trim();
    this.aisle = aisle in AISLES ? aisle : 'other';
    this.staple = Boolean(staple); // usually already in the cupboard (salt, oil...)
    this.meat = Boolean(meat); // meat, fish or a product made from them
  }

  /** Builds an ingredient from a name, using the built-in catalog to guess its aisle. */
  static fromName(name, aisle) {
    const known = lookup(toSlug(name));
    return new Ingredient({
      id: known.id,
      name: known.name ?? (known.id === toSlug(name) ? String(name).trim().toLowerCase() : known.id.replaceAll('-', ' ')),
      aisle: aisle in AISLES ? aisle : known.aisle,
      staple: known.staple,
      meat: known.meat || aisle === 'meat' || aisle === 'fish',
    });
  }

  validate() {
    const errors = [];
    if (!this.id || !/^[a-z0-9-]{1,80}$/.test(this.id)) errors.push("L'identifiant de l'ingrédient est invalide.");
    if (!this.name || this.name.length > 80) errors.push("Le nom de l'ingrédient doit faire entre 1 et 80 caractères.");
    return errors;
  }

  toJSON() {
    return { name: this.name, aisle: this.aisle, staple: this.staple, meat: this.meat };
  }
}
