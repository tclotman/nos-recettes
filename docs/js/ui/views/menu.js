import { h, icon, stepper, check, field, busy } from '../dom.js';
import { COURSES } from '../../domain/Recipe.js';
import { SEASONS, currentSeason } from '../../domain/seasons.js';
import { MealPlan } from '../../domain/MealPlan.js';
import { MealPlanner } from '../../domain/MealPlanner.js';
import { localDate, readableDate } from '../../domain/text.js';
import { facts } from './recipes.js';
import { collectionSelect } from './collections.js';

const RECENT_DAYS = 21;
const DEFAULTS = { count: 4, vegetarianCount: 2, servings: 2, course: 'main', season: 'current', completeMeal: false, avoidRecent: true, collectionId: null };

/** The menu being prepared stays on this phone until it is saved and shared. */
export class MenuDraft {
  constructor(app) {
    this.app = app;
    this.request = { ...DEFAULTS, ...app.preferences.get('menu-request') };
    this.draft = app.preferences.get('menu-draft') ?? null; // {planId, name, date, slots: [{recipeId, vegetarian, servings}], warnings}
  }

  setRequest(change) { Object.assign(this.request, change); this.app.preferences.set('menu-request', this.request); }
  set(draft) { this.draft = draft; if (draft) this.app.preferences.set('menu-draft', draft); else this.app.preferences.remove('menu-draft'); }
  criteria() {
    const { course, season, completeMeal } = this.request;
    return { course: course || null, season: season === 'current' ? currentSeason() : season || null, completeMeal };
  }

  planner() { return new MealPlanner(this.app.repository.recipesOf(this.request.collectionId)); }
  recent() { return this.request.avoidRecent ? this.app.repository.recentRecipeIds(RECENT_DAYS) : new Set(); }

  draw() {
    const { slots, warnings } = this.planner().draw({ count: this.request.count, vegetarianCount: this.request.vegetarianCount, criteria: this.criteria(), recentIds: this.recent() });
    this.set({ slots: slots.map((slot) => ({ ...slot, servings: this.request.servings })), warnings });
  }

  /** Replaces one meal and keeps its constraint: a vegetarian slot stays vegetarian. */
  redraw(index) {
    const { slots } = this.draft;
    const pick = this.planner().pickOne({ vegetarian: slots[index].vegetarian, criteria: this.criteria(), recentIds: this.recent(), excludedIds: new Set(slots.map((slot) => slot.recipeId)) });
    if (!pick) return false;
    slots[index] = { ...slots[index], recipeId: pick.id };
    this.set({ ...this.draft, warnings: [] });
    return true;
  }

  add(recipe, servings) {
    const draft = this.draft ?? { slots: [], warnings: [] };
    this.set({ ...draft, slots: [...draft.slots, { recipeId: recipe.id, vegetarian: recipe.vegetarian, servings }] });
  }

  edit(plan) {
    this.set({ planId: plan.id, name: plan.name, date: plan.date, warnings: [], slots: plan.meals.map((meal) => ({ ...meal, vegetarian: Boolean(this.app.repository.get('recipe', meal.recipeId)?.vegetarian) })) });
  }

  async save() {
    const date = this.draft.date ?? localDate();
    const plan = new MealPlan({ id: this.draft.planId, name: this.draft.name ?? `Menu du ${readableDate(date)}`, date, meals: this.draft.slots });
    await this.app.repository.save('plan', plan);
    this.set(null);
    return plan;
  }
}

export function menuView(app) {
  const { planner } = app;
  const { request } = planner;
  const node = h('div', { class: 'menu' });
  const result = h('section', { class: 'table', 'aria-live': 'polite' });
  const history = h('section');

  const vegetarian = stepper({ id: 'veg-count', label: 'repas végétariens', value: Math.min(request.vegetarianCount, request.count), min: 0, max: request.count, onchange: (value) => planner.setRequest({ vegetarianCount: value }) });
  const select = (id, label, options, value, onchange) => field(label, h('select', { id, onchange: (event) => onchange(event.target.value) }, Object.entries(options).map(([key, text]) => h('option', { value: key, selected: key === value }, text))));
  const line = (label, control) => h('div', { class: 'line' }, h('span', null, label), control);

  const collection = collectionSelect(app, { id: 'menu-collection', value: request.collectionId ?? '', onchange: (id) => planner.setRequest({ collectionId: id }) });

  const form = h('section', { class: 'request' },
    field('Tirer dans', collection.node), h('a', { class: 'manage', href: '#catalogues' }, 'Créer ou modifier un catalogue'),
    line('Nombre de repas', stepper({ id: 'meal-count', label: 'repas', value: request.count, min: 1, max: 21, onchange: (value) => { planner.setRequest({ count: value }); vegetarian.setLimit(value); } })),
    line('dont végétariens, au moins', vegetarian),
    line('Personnes', stepper({ id: 'people', label: 'personnes', value: request.servings, min: 1, onchange: (value) => planner.setRequest({ servings: value }) })),
    h('div', { class: 'double' },
      select('course', 'Type', { ...COURSES, '': 'Tous les types' }, request.course, (value) => planner.setRequest({ course: value })),
      select('season', 'Saison', { current: `Actuelle (${SEASONS[currentSeason()].toLowerCase()})`, ...SEASONS, '': 'Toutes les saisons' }, request.season, (value) => planner.setRequest({ season: value }))),
    check('complete-only', 'Seulement des repas complets', request.completeMeal, (value) => planner.setRequest({ completeMeal: value })),
    check('avoid-recent', 'Éviter les recettes des 3 dernières semaines', request.avoidRecent, (value) => planner.setRequest({ avoidRecent: value })),
    h('button', { type: 'button', class: 'button primary wide', onclick: async () => {
      if (planner.draft?.planId && !await app.confirm('Remplacer le menu en cours de modification ?', 'Le menu enregistré ne changera pas.', 'Tirer de nouveaux repas')) return;
      planner.draw(); update(); result.scrollIntoView({ block: 'start', behavior: 'smooth' });
    } }, icon('shuffle'), 'Tirer les repas'));

  function drawResult() {
    const { draft } = planner;
    result.hidden = !draft;
    if (!draft) return;
    const slots = draft.slots.map((slot, i) => {
      const recipe = app.repository.get('recipe', slot.recipeId);
      return h('li', { class: 'meal' },
        recipe ? app.picture(recipe) : h('span', { class: 'plate' }),
        h('div', { class: 'meal-text' }, recipe ? h('a', { href: `#recette-${recipe.id}` }, recipe.title) : h('span', null, 'Recette supprimée'), recipe && h('small', null, facts(recipe)),
          h('div', { class: 'meal-tools' },
            stepper({ id: `meal-${i}`, label: 'personnes', value: slot.servings, min: 1, onchange: (value) => { slot.servings = value; planner.set(draft); } }),
            h('button', { type: 'button', class: 'round', 'aria-label': `Remplacer ${recipe?.title ?? 'ce repas'}`, onclick: () => { if (planner.redraw(i)) update(); else app.toast('Aucune autre recette ne correspond à ces critères.'); } }, icon('shuffle')),
            h('button', { type: 'button', class: 'round', 'aria-label': `Retirer ${recipe?.title ?? 'ce repas'}`, onclick: () => { draft.slots.splice(i, 1); planner.set(draft.slots.length ? { ...draft, warnings: [] } : null); update(); } }, icon('cross')))));
    });
    result.replaceChildren(
      h('h2', null, draft.name ?? 'Menu en préparation'),
      ...(draft.warnings ?? []).map((warning) => h('p', { class: 'warning' }, warning)),
      h('ul', { class: 'meals' }, slots),
      h('div', { class: 'buttons' },
        slots.length > 0 && h('button', { type: 'button', class: 'button primary', onclick: busy(async () => { const plan = await planner.save(); app.state.planId = plan.id; app.navigate('#courses'); app.toast('Menu enregistré pour ton foyer.'); }, app.fail) }, 'Enregistrer et voir les courses'),
        h('button', { type: 'button', class: 'button', onclick: () => { planner.set(null); update(); } }, 'Annuler')));
  }

  function drawHistory() {
    const plans = app.repository.plans().slice(0, 12);
    history.replaceChildren(...(plans.length ? [h('h2', null, app.demo ? 'Menus enregistrés' : `Menus de « ${app.api.household.name} »`), ...plans.map((plan) => h('div', { class: 'plan' }, h('details', null,
      h('summary', null, h('span', { class: 'row-text' }, h('strong', null, plan.name), h('small', null, `${plan.meals.length} repas${app.repository.record('plan', plan.id).createdBy ? `, par ${app.repository.record('plan', plan.id).createdBy}` : ''}`))),
      h('ul', null, plan.meals.map((meal) => { const recipe = app.repository.get('recipe', meal.recipeId); return h('li', null, recipe ? h('a', { href: `#recette-${recipe.id}` }, recipe.title) : 'Recette supprimée', h('small', null, ` ${meal.servings} pers.`)); })),
      h('div', { class: 'buttons' },
        h('button', { type: 'button', class: 'button', onclick: () => { app.state.planId = plan.id; app.navigate('#courses'); } }, 'Courses'),
        h('button', { type: 'button', class: 'button', onclick: () => { planner.edit(plan); update(); result.scrollIntoView({ block: 'start' }); } }, 'Modifier'))),
    h('button', { type: 'button', class: 'round', 'aria-label': `Supprimer ${plan.name}`, onclick: busy(async () => { if (await app.deletePlan(plan)) drawHistory(); }, app.fail) }, icon('trash'))))] : []));
  }

  function update() {
    collection.refresh();
    drawResult();
    if (!history.querySelector('details[open]')) drawHistory();
  }
  update();
  node.append(form, result, history);
  return { title: 'Menu', tab: 'menu', node, update };
}
