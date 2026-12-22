import { h, icon, stepper, check, fill, busy } from '../dom.js';
import { newFilterState, recipeFilter } from '../recipeFilter.js';
import { collectionSelect, countRecipes } from './collections.js';
import { COURSES, Recipe } from '../../domain/Recipe.js';
import { SEASONS } from '../../domain/seasons.js';
import { formatQuantity } from '../../domain/units.js';
import { capitalize, localDate, readableDate } from '../../domain/text.js';

export function duration(minutes) {
  if (!minutes) return '';
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours ? `${hours}\u00a0h${rest ? `\u00a0${String(rest).padStart(2, '0')}` : ''}` : `${rest}\u00a0min`;
}

export const facts = (recipe) => [recipe.courses.map((course) => COURSES[course]).join(', '), recipe.vegetarian && 'végétarien', recipe.completeMeal && 'repas complet', duration(recipe.totalMinutes)].filter(Boolean).join(', ');

export function recipeRow(app, recipe, extra, remark) {
  const record = app.repository.record('recipe', recipe.id);
  const author = app.repository.authorOf(recipe.id);
  return h('li', { class: 'row' },
    h('a', { href: `#recette-${recipe.id}` }, app.picture(recipe),
      h('span', { class: 'row-text' },
        h('strong', null, recipe.title, app.isNew(record) && h('span', { class: 'badge' }, 'Nouveau')),
        h('small', null, facts(recipe), author && `, par ${author}`), remark && h('small', null, h('strong', { class: 'remark' }, remark)))),
    extra);
}

export function recipesView(app) {
  const state = app.state.recipes ??= newFilterState();
  const chosen = () => { const id = app.preferences.get('recipes-collection'); return app.repository.get('collection', id) ? id : null; };
  const choose = (id) => { app.preferences.set('recipes-collection', id); update(); };
  const filter = recipeFilter(app, state, () => update());
  const list = h('div');
  const select = collectionSelect(app, { id: 'collection', value: chosen() ?? '', counts: false, onchange: choose });
  const all = h('button', { type: 'button', class: 'button', onclick: () => { choose(null); app.render(); } }, 'Chercher dans toutes les recettes');

  function update() {
    select.refresh();
    const total = app.repository.recipes().length;
    const inside = app.repository.recipesOf(chosen());
    const shown = filter.apply(inside);
    fill(list,
      !total ? h('div', { class: 'empty' }, h('h2', null, 'Pas encore de recette'), h('p', null, 'Ajoute la première à la main, depuis un site ou depuis un PDF.'), h('a', { class: 'button primary', href: '#ajouter' }, 'Ajouter une recette'))
        : !shown.length ? h('div', { class: 'empty' }, h('h2', null, 'Aucune recette trouvée'), h('p', null, filter.isActive() ? 'Enlève un filtre ou cherche un autre mot.' : 'Ce catalogue est vide.'), chosen() && all)
          : h('div', null, h('p', { class: 'count' }, countRecipes(shown.length)), h('ul', { class: 'rows' }, shown.map((recipe) => recipeRow(app, recipe)))),
    );
  }
  update();
  return {
    title: 'Recettes', tab: 'recettes', update,
    action: h('a', { class: 'button primary', href: '#ajouter' }, icon('plus'), 'Ajouter'),
    header: filter.node,
    node: h('div', null, h('div', { class: 'scope' }, select.node, h('a', { class: 'button', href: '#catalogues' }, 'Catalogues')), list),
  };
}

export function recipeView(app, id) {
  const node = h('div', { class: 'recipe' });
  let servings = null;
  let sorting = false; // the list of catalogues is open

  function update() {
    const recipe = app.repository.get('recipe', id);
    if (!recipe) { node.replaceChildren(h('div', { class: 'empty' }, h('h2', null, "Cette recette n'existe plus"), h('a', { class: 'button', href: '#recettes' }, 'Voir les recettes'))); return; }
    const record = app.repository.record('recipe', id);
    const collections = app.repository.collections();
    const today = localDate();
    const cookedToday = Boolean(app.repository.get('cooked', `${id}:${today}`));
    const lastEaten = app.repository.lastEaten(id);
    servings ??= recipe.servings;
    const lines = h('ul', { class: 'ingredients' });
    const drawLines = () => {
      let group = '';
      lines.replaceChildren(...recipe.scaledIngredients(servings).flatMap((line) => {
        const heading = (line.group ?? '') !== group && line.group ? [h('li', { class: 'group' }, h('h3', null, line.group))] : [];
        group = line.group ?? '';
        return [...heading, h('li', null, h('span', { class: 'amount' }, formatQuantity(line.quantity, line.unit)),
          h('span', null, line.label || app.repository.ingredientName(line.ingredientId), line.note && h('small', null, ` ${line.note}`)))];
      }));
    };
    drawLines();
    const source = recipe.sourceUrl && new URL(recipe.sourceUrl).hostname.replace(/^www\./, '');
    node.replaceChildren(
      h('div', { class: 'recipe-hero' }, app.picture(recipe, true)),
      h('div', { class: 'recipe-body' },
        h('h1', null, recipe.title),
        recipe.intro && h('p', null, recipe.intro),
        h('p', { class: 'facts' }, capitalize(facts(recipe)), recipe.restMinutes ? `, plus ${duration(recipe.restMinutes)} de repos` : ''),
        h('p', { class: 'facts' }, recipe.seasons.length ? `Saison : ${recipe.seasons.map((season) => SEASONS[season].toLowerCase()).join(', ')}` : "Convient toute l'année"),
        (record.createdBy || recipe.tags.length > 0) && h('p', { class: 'tags' }, record.createdBy && h('span', { class: 'by' }, `Par ${record.createdBy}`), recipe.tags.map((tag) => h('span', null, tag))),
        h('button', { class: 'button primary wide', onclick: () => { app.planner.add(recipe, servings); app.toast('Ajoutée au menu en préparation.', 'Voir le menu', '#menu'); } }, 'Ajouter au menu'),
        h('button', { class: 'button wide', 'aria-pressed': String(cookedToday), onclick: busy(async () => {
          await app.repository.toggleCooked(id, today);
          app.toast(cookedToday ? "Retirée de l'historique de ton foyer." : "Ajoutée à l'historique de ton foyer.");
        }, app.fail) }, cookedToday ? "Cuisinée aujourd'hui, annuler" : "Je l'ai cuisinée"),
        lastEaten && h('p', { class: 'facts' }, `Dernière fois dans ton foyer : ${lastEaten === today ? "aujourd'hui" : readableDate(lastEaten)}`),
        collections.length > 0 && h('details', { class: 'sorting', open: sorting, ontoggle: (event) => { sorting = event.target.open; } },
          h('summary', null, h('span', null, h('strong', null, 'Catalogues'), h('small', null, ` ${collections.filter((entry) => entry.has(id)).map((entry) => entry.name).join(', ') || 'aucun'}`))),
          collections.map((entry) => check(`collection-${entry.id}`, entry.name, entry.has(id), (on) => app.repository.changeCollection(entry.id, (latest) => (on ? latest.with([id]) : latest.without([id]))).catch(app.fail)))),
        h('div', { class: 'section-head' }, h('h2', null, 'Ingrédients'), h('div', { class: 'for' }, h('span', null, 'Personnes'), stepper({ id: 'servings', label: 'personnes', value: servings, min: 1, onchange: (value) => { servings = value; drawLines(); } }))),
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
