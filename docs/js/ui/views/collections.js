// "Catalogues": selections of recipes shared inside a household, see domain/Collection.js.
import { h, icon, chip, field, fill, busy } from '../dom.js';
import { Collection } from '../../domain/Collection.js';
import { fold } from '../../domain/text.js';
import { newFilterState, recipeFilter } from '../recipeFilter.js';
import { recipeRow } from './recipes.js';

/** What a new catalogue can start with. */
const STARTS = {
  all: ['Toutes les recettes', {}], vegetarian: ['Toutes les recettes végétariennes', { vegetarian: true }],
  main: ['Tous les plats', { course: 'main' }], mainVegetarian: ['Tous les plats végétariens', { course: 'main', vegetarian: true }],
  complete: ['Tous les repas complets', { completeMeal: true }], lunch: ['Tous les lunchs', { course: 'lunch' }], dessert: ['Tous les desserts', { course: 'dessert' }],
  breakfast: ['Tous les petits-déjeuners', { course: 'breakfast' }], starter: ['Toutes les entrées et apéros', { course: 'starter' }], side: ['Tous les accompagnements', { course: 'side' }],
};

/** The groups above, then one for each person who added recipes: [key, label, recipe => boolean]. */
function starts(app) {
  const { repository } = app;
  const authors = repository.authors();
  const me = app.member?.name;
  const others = authors.length > 1 && me && authors.some(({ name }) => fold(name) === fold(me));
  return [
    ...Object.entries(STARTS).map(([key, [label, criteria]]) => [key, label, (recipe) => recipe.matches(criteria)]),
    ...authors.map(({ name }) => [`by:${fold(name)}`, `Toutes les recettes ajoutées par ${name}`, (recipe) => repository.isBy(recipe.id, name)]),
    ...(others ? [['by-others', 'Toutes les recettes ajoutées par les autres', (recipe) => !repository.isBy(recipe.id, me)]] : []),
    ['none', 'Rien, je choisis une par une', () => false],
  ];
}

export const countRecipes = (count) => `${count} recette${count > 1 ? 's' : ''}`;

/** Choice between all recipes and the catalogues of the household. `refresh` follows changes made on other phones. */
export function collectionSelect(app, { id, value, counts = true, onchange }) {
  const select = h('select', { id, 'aria-label': 'Catalogue', onchange: (event) => { value = event.target.value; onchange(value || null); } });
  let shown;
  const refresh = () => {
    const options = [['', 'Toutes les recettes', app.repository.recipes().length], ...app.repository.collections().map((entry) => [entry.id, entry.name, app.repository.recipesOf(entry.id).length])];
    const key = JSON.stringify(options);
    if (key === shown) return;
    shown = key;
    const current = options.some(([option]) => option === value) ? value : '';
    select.replaceChildren(...options.map(([option, label, count]) => h('option', { value: option, selected: option === current }, counts ? `${label} (${count})` : label)));
  };
  refresh();
  return { node: select, refresh };
}

export function collectionsView(app) {
  const { repository } = app;
  const list = h('section');
  const name = h('input', { id: 'collection-name', type: 'text', maxlength: 40, autocomplete: 'off', placeholder: 'Nos soupers de semaine' });
  const start = h('select', { id: 'collection-start' });

  async function create() {
    if (!name.value.trim()) throw new Error('Donne un nom au catalogue.');
    if (repository.collections().some((entry) => fold(entry.name) === fold(name.value.trim()))) throw new Error('Ton foyer a déjà un catalogue de ce nom.');
    const collection = new Collection({ name: name.value, recipeIds: repository.recipes().filter(starts(app).find(([key]) => key === start.value)[2]).map((recipe) => recipe.id) });
    await repository.save('collection', collection);
    app.toast(collection.recipeIds.length ? `Catalogue créé avec ${countRecipes(collection.recipeIds.length)}.` : 'Catalogue créé.');
    app.navigate(`#catalogue-${collection.id}`);
  }

  function update() {
    const recipes = repository.recipes();
    const collections = repository.collections();
    const choice = start.value || 'all';
    start.replaceChildren(...starts(app).map(([key, label, accepts]) => h('option', { value: key, selected: key === choice }, key === 'none' ? label : `${label} (${recipes.filter(accepts).length})`)));
    fill(list, collections.length
      ? h('ul', { class: 'rows' }, collections.map((collection) => {
        const content = repository.recipesOf(collection.id);
        const vegetarian = content.filter((recipe) => recipe.vegetarian).length;
        return h('li', { class: 'row folder' },
          h('a', { href: `#catalogue-${collection.id}` }, icon('folder'), h('span', { class: 'row-text' }, h('strong', null, collection.name), h('small', null, `${countRecipes(content.length)}${vegetarian ? `, dont ${vegetarian} végétarienne${vegetarian > 1 ? 's' : ''}` : ''}`))),
          h('button', { type: 'button', class: 'round', 'aria-label': `Supprimer ${collection.name}`, onclick: busy(() => app.deleteCollection(collection), app.fail) }, icon('trash')));
      }))
      : h('p', null, "Ton foyer n'a pas encore de catalogue."));
  }
  update();
  return {
    title: 'Catalogues', tab: 'recettes', back: '#recettes', update,
    node: h('div', { class: 'settings' },
      h('p', null, "Un catalogue est une sélection de recettes. Toutes les personnes de ton foyer le voient et peuvent le modifier, les autres foyers non. Tu peux ensuite le choisir pour tirer un menu."),
      list,
      h('section', null, h('h2', null, 'Nouveau catalogue'), field('Nom', name), field('Commencer avec', start, 'Tu pourras ensuite retirer des recettes et en ajouter.'),
        h('button', { type: 'button', class: 'button primary', onclick: busy(create, app.fail) }, 'Créer le catalogue'))),
  };
}

export function collectionView(app, id) {
  const { repository } = app;
  const first = repository.get('collection', id);
  if (app.state.collection?.id !== id) app.state.collection = { id, adding: first ? !repository.recipesOf(id).length : false, filter: newFilterState() };
  const state = app.state.collection;
  const filter = recipeFilter(app, state.filter, () => update());
  const content = h('div', { class: 'collection' });
  const rows = new Map(); // rows are kept between two updates, so that photos do not flicker
  const name = h('input', { id: 'collection-title', type: 'text', maxlength: 40, autocomplete: 'off', value: first?.name ?? '' });

  const add = (ids) => repository.changeCollection(id, (collection) => collection.with(ids));
  const remove = (ids, remember) => repository.changeCollection(id, (collection) => collection.without(ids, remember));
  const undo = (action) => () => action().catch(app.fail);

  function row(recipe, removed) {
    const key = `${state.adding}/${removed}/${recipe.id}`;
    if (!rows.has(key)) {
      rows.set(key, recipeRow(app, recipe, state.adding
        ? h('button', { type: 'button', class: 'round', 'aria-label': `Ajouter ${recipe.title}`, onclick: busy(() => add([recipe.id]), app.fail) }, icon('plus'))
        : h('button', { type: 'button', class: 'round', 'aria-label': `Retirer ${recipe.title}`, onclick: busy(async () => { await remove([recipe.id]); app.toast(`« ${recipe.title} » retirée.`, 'Annuler', undo(() => add([recipe.id]))); }, app.fail) }, icon('cross')),
      removed && 'Retirée de ce catalogue'));
    }
    return rows.get(key);
  }

  /** Adds or takes out everything the search and the filters show. */
  function bulk(collection, shown) {
    if (state.adding) {
      const fresh = shown.filter((recipe) => !collection.wasRemoved(recipe.id));
      const chosen = (fresh.length ? fresh : shown).map((recipe) => recipe.id);
      if (!chosen.length) return [];
      const left = shown.length - chosen.length;
      return [h('button', { type: 'button', class: 'button primary wide', onclick: busy(async () => { await add(chosen); app.toast(`${countRecipes(chosen.length)} ajoutée${chosen.length > 1 ? 's' : ''}.`, 'Annuler', undo(() => remove(chosen, false))); }, app.fail) }, icon('plus'), chosen.length > 1 ? `Ajouter les ${chosen.length} recettes` : 'Ajouter la recette'),
        left > 0 && h('p', { class: 'hint' }, left > 1 ? `${left} recettes que ton foyer a retirées de ce catalogue ne sont pas comptées.` : "1 recette que ton foyer a retirée de ce catalogue n'est pas comptée.")];
    }
    if (!filter.isActive() || shown.length < 2) return [];
    const chosen = shown.map((recipe) => recipe.id);
    return [h('button', { type: 'button', class: 'button danger wide', onclick: busy(async () => { await remove(chosen); app.toast(`${countRecipes(chosen.length)} retirées.`, 'Annuler', undo(() => add(chosen))); }, app.fail) }, `Retirer ces ${chosen.length} recettes`)];
  }

  function update() {
    const collection = repository.get('collection', id);
    if (!collection) { fill(content, h('div', { class: 'empty' }, h('h2', null, "Ce catalogue n'existe plus"), h('a', { class: 'button', href: '#catalogues' }, 'Voir les catalogues'))); return; }
    const inside = repository.recipesOf(id);
    const present = new Set(inside.map((recipe) => recipe.id));
    const outside = repository.recipes().filter((recipe) => !present.has(recipe.id));
    const shown = filter.apply(state.adding ? outside : inside);
    const mode = (label, adding) => chip(label, state.adding === adding, () => { state.adding = adding; update(); });
    const empty = filter.isActive() ? 'Aucune recette ne correspond à ta recherche.' : state.adding ? 'Toutes les recettes sont dans ce catalogue.' : 'Ce catalogue est vide. Touche « À ajouter » pour le remplir.';
    fill(content,
      h('div', { class: 'chips modes' }, mode(`Choisies (${inside.length})`, false), mode(`À ajouter (${outside.length})`, true)),
      bulk(collection, shown),
      shown.length ? h('ul', { class: 'rows' }, shown.map((recipe) => row(recipe, state.adding && collection.wasRemoved(recipe.id)))) : h('p', null, empty));
  }
  update();
  return {
    title: first?.name ?? 'Catalogue', tab: 'recettes', back: '#catalogues', header: filter.node, update,
    node: h('div', { class: 'settings' }, content, first && h('section', null, h('details', null, h('summary', null, h('strong', null, 'Renommer ou supprimer')), h('div', { class: 'form' }, field('Nom du catalogue', name),
      h('div', { class: 'buttons' },
        h('button', { type: 'button', class: 'button', onclick: busy(async () => { await repository.changeCollection(id, (collection) => new Collection({ ...collection, name: name.value })); app.toast('Catalogue renommé.'); app.render(); }, app.fail) }, 'Enregistrer le nom'),
        h('button', { type: 'button', class: 'button danger', onclick: busy(async () => { if (await app.deleteCollection(repository.get('collection', id))) app.navigate('#catalogues'); }, app.fail) }, 'Supprimer le catalogue')))))),
  };
}
