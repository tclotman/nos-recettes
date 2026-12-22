import { h, icon, chip, stepper, busy } from '../dom.js';
import { COURSES, Recipe } from '../../domain/Recipe.js';
import { SEASONS, currentSeason } from '../../domain/seasons.js';
import { formatQuantity } from '../../domain/units.js';
import { fold, capitalize, localDate, readableDate } from '../../domain/text.js';

export function duration(minutes) {
  if (!minutes) return '';
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours ? `${hours}\u00a0h${rest ? `\u00a0${String(rest).padStart(2, '0')}` : ''}` : `${rest}\u00a0min`;
}

export const facts = (recipe) => [recipe.courses.map((course) => COURSES[course]).join(', '), recipe.vegetarian && 'végétarien', recipe.completeMeal && 'repas complet', duration(recipe.totalMinutes)].filter(Boolean).join(', ');

export function recipeRow(app, recipe, extra) {
  const record = app.repository.record('recipe', recipe.id);
  return h('li', { class: 'row' },
    h('a', { href: `#recette-${recipe.id}` }, app.picture(recipe),
      h('span', { class: 'row-text' },
        h('strong', null, recipe.title, app.isNew(record) && h('span', { class: 'badge' }, 'Nouveau')),
        h('small', null, facts(recipe)))),
    extra);
}

const FILTERS = {
  main: { label: 'Plats', criteria: { course: 'main' } },
  dessert: { label: 'Desserts', criteria: { course: 'dessert' } }, lunch: { label: 'Lunch', criteria: { course: 'lunch' } },
  breakfast: { label: 'Petit-déjeuner', criteria: { course: 'breakfast' } }, starter: { label: 'Entrées et apéro', criteria: { course: 'starter' } }, side: { label: 'Accompagnements', criteria: { course: 'side' } },
  vegetarian: { label: 'Végétarien', criteria: { vegetarian: true } }, complete: { label: 'Repas complet', criteria: { completeMeal: true } },
  season: { label: 'De saison', criteria: { season: currentSeason() } }, quick: { label: '30 min max', criteria: { maxMinutes: 30 } },
};

export function recipesView(app) {
  const state = app.state.recipes ??= { query: '', filters: new Set() };
  const list = h('div');

  function update() {
    const words = fold(state.query).split(' ').filter(Boolean);
    const all = app.repository.recipes();
    const courses = [...state.filters].filter((key) => FILTERS[key].criteria.course);
    const others = [...state.filters].filter((key) => !FILTERS[key].criteria.course);
    const shown = all.filter((recipe) => {
      const content = fold([recipe.title, ...recipe.tags, ...recipe.ingredients.map((line) => app.repository.ingredientName(line.ingredientId))].join(' '));
      return words.every((word) => content.includes(word))
        && (!courses.length || courses.some((key) => recipe.matches(FILTERS[key].criteria)))
        && others.every((key) => recipe.matches(FILTERS[key].criteria));
    });
    list.replaceChildren(
      !all.length ? h('div', { class: 'empty' }, h('h2', null, 'Pas encore de recette'), h('p', null, 'Ajoute la première à la main, depuis un site ou depuis un PDF.'), h('a', { class: 'button primary', href: '#ajouter' }, 'Ajouter une recette'))
        : !shown.length ? h('div', { class: 'empty' }, h('h2', null, 'Aucune recette trouvée'), h('p', null, 'Enlève un filtre ou cherche un autre mot.'))
          : h('div', null, h('p', { class: 'count' }, `${shown.length} recette${shown.length > 1 ? 's' : ''}`), h('ul', { class: 'rows' }, shown.map((recipe) => recipeRow(app, recipe)))),
    );
  }

  const search = h('input', { type: 'search', id: 'search', placeholder: 'Titre, ingrédient ou étiquette', 'aria-label': 'Chercher une recette', value: state.query, oninput: (event) => { state.query = event.target.value; update(); } });
  const filters = h('div', { class: 'chips scroll' }, Object.entries(FILTERS).map(([key, { label }]) => {
    const button = chip(label, state.filters.has(key), () => {
      if (state.filters.has(key)) state.filters.delete(key); else state.filters.add(key);
      button.setAttribute('aria-pressed', String(state.filters.has(key)));
      update();
    });
    return button;
  }));
  update();
  return {
    title: 'Recettes', tab: 'recettes', update,
    action: h('a', { class: 'button primary', href: '#ajouter' }, icon('plus'), 'Ajouter'),
    header: h('div', { class: 'head-tools' }, search, filters),
    node: list,
  };
}

export function recipeView(app, id) {
  const node = h('div', { class: 'recipe' });
  let servings = null;

  function update() {
    const recipe = app.repository.get('recipe', id);
    if (!recipe) { node.replaceChildren(h('div', { class: 'empty' }, h('h2', null, "Cette recette n'existe plus"), h('a', { class: 'button', href: '#recettes' }, 'Voir les recettes'))); return; }
    const record = app.repository.record('recipe', id);
    const today = localDate();
    const cookedToday = Boolean(app.repository.get('cooked', `${id}:${today}`));
    const lastEaten = app.repository.lastEaten(id);
    servings ??= recipe.servings;
    const lines = h('ul', { class: 'ingredients' });
    const fill = () => {
      let group = '';
      lines.replaceChildren(...recipe.scaledIngredients(servings).flatMap((line) => {
        const heading = (line.group ?? '') !== group && line.group ? [h('li', { class: 'group' }, h('h3', null, line.group))] : [];
        group = line.group ?? '';
        return [...heading, h('li', null, h('span', { class: 'amount' }, formatQuantity(line.quantity, line.unit)),
          h('span', null, line.label || app.repository.ingredientName(line.ingredientId), line.note && h('small', null, ` ${line.note}`)))];
      }));
    };
    fill();
    const source = recipe.sourceUrl && new URL(recipe.sourceUrl).hostname.replace(/^www\./, '');
    node.replaceChildren(
      h('div', { class: 'recipe-hero' }, app.picture(recipe, true)),
      h('div', { class: 'recipe-body' },
        h('h1', null, recipe.title),
        recipe.intro && h('p', null, recipe.intro),
        h('p', { class: 'facts' }, capitalize(facts(recipe)), recipe.restMinutes ? `, plus ${duration(recipe.restMinutes)} de repos` : ''),
        h('p', { class: 'facts' }, recipe.seasons.length ? `Saison : ${recipe.seasons.map((season) => SEASONS[season].toLowerCase()).join(', ')}` : "Convient toute l'année"),
        recipe.tags.length > 0 && h('p', { class: 'tags' }, recipe.tags.map((tag) => h('span', null, tag))),
        h('button', { class: 'button primary wide', onclick: () => { app.planner.add(recipe, servings); app.toast('Ajoutée au menu en préparation.', 'Voir le menu', '#menu'); } }, 'Ajouter au menu'),
        h('button', { class: 'button wide', 'aria-pressed': String(cookedToday), onclick: busy(async () => {
          await app.repository.toggleCooked(id, today);
          app.toast(cookedToday ? "Retirée de l'historique de ton foyer." : "Ajoutée à l'historique de ton foyer.");
        }, app.fail) }, cookedToday ? "Cuisinée aujourd'hui, annuler" : "Je l'ai cuisinée"),
        lastEaten && h('p', { class: 'facts' }, `Dernière fois dans ton foyer : ${lastEaten === today ? "aujourd'hui" : readableDate(lastEaten)}`),
        h('div', { class: 'section-head' }, h('h2', null, 'Ingrédients'), h('div', { class: 'for' }, h('span', null, 'Personnes'), stepper({ id: 'servings', label: 'personnes', value: servings, min: 1, onchange: (value) => { servings = value; fill(); } }))),
        recipe.yieldNote && h('p', { class: 'facts' }, `Recette d'origine : ${recipe.yieldNote}`),
        lines,
        recipe.steps.length > 0 && [h('h2', null, 'Préparation'), h('ol', { class: 'steps' }, recipe.steps.map((step) => (/^.{1,60}:$/.test(step) ? h('li', { class: 'group' }, h('h3', null, step.replace(/\s*:$/, ''))) : h('li', null, step))))],
        recipe.tips.length > 0 && [h('h2', null, 'Astuces'), h('ul', { class: 'tips' }, recipe.tips.map((tip) => h('li', null, tip)))],
        h('p', { class: 'origin' }, `Ajoutée par ${record.createdBy || 'toi'}`, record.updatedAt !== record.createdAt && record.updatedBy ? `, modifiée par ${record.updatedBy}` : '',
          source && ['. ', h('a', { href: recipe.sourceUrl, target: '_blank', rel: 'noopener noreferrer' }, `Voir la source (${recipe.sourceAuthor || source})`)]),
        recipe.notes.length > 0 && h('details', { class: 'notes' }, h('summary', null, 'Remarques sur cette fiche'), h('ul', { class: 'tips' }, recipe.notes.map((note) => h('li', null, note)))),
        h('div', { class: 'buttons' },
          app.repository.isMine(id)
            ? h('a', { class: 'button', href: `#modifier-${id}` }, 'Corriger ma recette')
            : h('button', { class: 'button', onclick: () => { app.setDraft({ recipe: new Recipe({ ...recipe.toJSON(), title: `${recipe.title} (ma version)` }), ingredients: [], photo: null }); app.navigate('#nouvelle'); } }, 'Créer ma version'))),
    );
  }
  update();
  return { title: '', tab: 'recettes', back: '#recettes', node, update };
}
