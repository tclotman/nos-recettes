/**
 * Shared state of a shopping list line. The list itself is always computed from the menu;
 * only ticks and manually added lines are stored, one record each, so that two people
 * can tick different lines at the same moment without overwriting each other.
 */
export class ShoppingItem {
  constructor({ id, planId, label, checked } = {}) {
    this.planId = planId;
    this.label = label ? String(label).trim().slice(0, 100) : null; // null = tick on a computed line
    this.checked = Boolean(checked);
    this.id = id ?? `${planId}:${crypto.randomUUID()}`;
  }

  static tickId(planId, ingredientId) {
    return `${planId}:${ingredientId}`;
  }

  validate() {
    return typeof this.planId === 'string' && this.planId ? [] : ["La ligne n'est liée à aucun menu."];
  }

  toJSON() {
    const { id, ...data } = this;
    return data;
  }
}
