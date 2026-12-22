import { h, chips, check, field, stepper, busy } from '../dom.js';
import { COURSES, Recipe } from '../../domain/Recipe.js';
import { SEASONS } from '../../domain/seasons.js';
import { AISLES } from '../../domain/catalog.js';
import { readIngredients, writeIngredients } from '../../domain/recipeFormat.js';
import { formatQuantity } from '../../domain/units.js';
import { shrinkPhoto } from '../photos.js';

/** Add or edit a recipe. `draft` holds what an import found: {recipe, ingredients, photo}. */
export function recipeFormView(app, id) {
  const existing = id ? app.repository.get('recipe', id) : null;
  if (id && !existing) return { title: 'Modifier', back: '#recettes', node: h('div', { class: 'empty' }, h('h2', null, "Cette recette n'existe plus")) };
  if (id && !app.repository.isMine(id)) return { title: 'Modifier', back: `#recette-${id}`, node: h('div', { class: 'empty' }, h('h2', null, 'Seule la personne qui a ajouté cette recette peut la corriger'), h('p', null, 'Tu peux en créer ta version depuis la fiche.')) };
  const key = `form:${id ?? 'new'}`;
  const imported = id ? null : app.takeDraft();
  const saved = imported ? null : app.preferences.get(key);
  const start = existing ?? imported?.recipe ?? new Recipe({ courses: ['main'] });
  const nameOf = (ingredientId) => imported?.ingredients.find((ingredient) => ingredient.id === ingredientId)?.name ?? app.repository.ingredientName(ingredientId);

  const values = saved ?? {
    title: start.title, courses: start.courses, vegetarian: start.vegetarian, completeMeal: start.completeMeal, seasons: start.seasons, servings: start.servings,
    prepMinutes: start.prepMinutes ?? '', cookMinutes: start.cookMinutes ?? '', restMinutes: start.restMinutes ?? '', tips: start.tips.join('\n'), yieldNote: start.yieldNote, sourceUrl: start.sourceUrl, tags: start.tags.join(', '),
    ingredients: writeIngredients(start.ingredients, nameOf), steps: start.steps.join('\n'),
    aisles: Object.fromEntries((imported?.ingredients ?? []).map((ingredient) => [ingredient.id, ingredient.aisle])),
  };
  // Phones close apps in the background: the text being typed is kept until it is saved.
  const keep = () => app.preferences.set(key, values);
  const bind = (name) => ({ value: values[name], oninput: (event) => { values[name] = event.target.value; keep(); refresh(); } });

  let photo = imported?.photo ?? null; // Blob
  let photoId = start.photoId;
  const preview = h('div', { class: 'parsed', 'aria-live': 'polite' });
  const warning = h('p', { class: 'warning', hidden: true });
  const errors = h('div', { class: 'errors', role: 'alert' });
  const picture = h('div', { class: 'photo-field' });

  async function drawPhoto() {
    const url = photo ? URL.createObjectURL(photo) : photoId ? await app.photoUrl(photoId).catch(() => null) : null;
    picture.replaceChildren(
      ...(url ? [h('img', { src: url, alt: 'Photo de la recette' })] : []),
      h('label', { class: 'button', for: 'photo' }, url || photoId ? 'Changer la photo' : 'Ajouter une photo'),
      h('input', { type: 'file', id: 'photo', accept: 'image/*', class: 'visually-hidden', onchange: async (event) => {
        const [file] = event.target.files;
        if (!file) return;
        try { photo = await shrinkPhoto(file); drawPhoto(); } catch (error) { app.fail(error); }
      } }),
      ...(url || photoId ? [h('button', { type: 'button', class: 'button', onclick: () => { photo = null; photoId = null; drawPhoto(); } }, 'Enlever')] : []),
    );
  }

  const parse = () => {
    const result = readIngredients(values.ingredients.split('\n'));
    // Known ingredients keep the aisle stored in the database; new ones use the one chosen here.
    result.ingredients = result.ingredients.map((ingredient) => {
      const known = app.repository.get('ingredient', ingredient.id);
      if (known) return known;
      if (values.aisles[ingredient.id]) ingredient.aisle = values.aisles[ingredient.id];
      if (ingredient.aisle === 'meat' || ingredient.aisle === 'fish') ingredient.meat = true;
      return ingredient;
    });
    return result;
  };

  function refresh() {
    const { lines, ingredients } = parse();
    const meat = ingredients.filter((ingredient) => ingredient.meat).map((ingredient) => ingredient.name);
    warning.hidden = !(values.vegetarian && meat.length);
    warning.textContent = `Marquée végétarienne, mais contient : ${meat.join(', ')}.`;
    if (document.activeElement?.closest?.('.parsed')) return;
    preview.replaceChildren(...(lines.length ? [h('p', { class: 'hint' }, "Ce que l'app a compris :"), h('ul', null, lines.map((line, i) => {
      const ingredient = ingredients[i];
      const isNew = !app.repository.get('ingredient', ingredient.id);
      return h('li', null, h('span', { class: 'amount' }, formatQuantity(line.quantity, line.unit)), h('span', null, ingredient.name, line.group && h('small', null, ` ${line.group}`)),
        isNew ? h('select', { 'aria-label': `Rayon de ${ingredient.name}`, id: `aisle-${ingredient.id}`, onchange: (event) => { values.aisles[ingredient.id] = event.target.value; keep(); event.target.blur(); refresh(); } },
          Object.entries(AISLES).map(([value, label]) => h('option', { value, selected: value === ingredient.aisle }, label)))
          : h('small', null, AISLES[ingredient.aisle]));
    }))] : []));
  }

  async function submit(event) {
    event.preventDefault();
    const button = event.submitter ?? node.querySelector('[type=submit]');
    const { lines, ingredients } = parse();
    const recipe = new Recipe({
      ...start.toJSON(), ...values, id: start.id, tips: values.tips.split('\n'), ingredients: lines, steps: values.steps.split('\n'), tags: values.tags.split(','), photoId: photo ? crypto.randomUUID() : photoId,
    });
    const problems = recipe.validate();
    if (values.sourceUrl.trim() && !recipe.sourceUrl) problems.push('Le lien doit commencer par https://.');
    errors.replaceChildren(...problems.map((problem) => h('p', null, problem)));
    if (problems.length) { errors.scrollIntoView({ block: 'center' }); return; }
    button.disabled = true;
    try {
      if (photo) await app.addPhoto(recipe.photoId, photo);
      await app.repository.saveRecipe(recipe, ingredients);
      app.preferences.remove(key);
      app.navigate(`#recette-${recipe.id}`, true);
      app.toast('Recette enregistrée.');
    } catch (error) { app.fail(error); button.disabled = false; }
  }

  const node = h('form', { class: 'form', novalidate: true, onsubmit: submit },
    saved && h('p', { class: 'notice' }, 'Ton brouillon a été retrouvé. ', h('button', { type: 'button', class: 'link', onclick: () => { app.preferences.remove(key); app.render(); } }, 'Repartir de zéro')),
    field('Titre', h('input', { id: 'title', type: 'text', maxlength: 120, autocomplete: 'off', ...bind('title') })),
    picture,
    h('fieldset', null, h('legend', null, 'Type'), chips(COURSES, values.courses, (selected) => { values.courses = selected; keep(); })),
    h('fieldset', null, h('legend', null, 'Caractéristiques'),
      check('vegetarian', 'Végétarienne', values.vegetarian, (value) => { values.vegetarian = value; keep(); refresh(); }),
      check('complete', 'Repas complet', values.completeMeal, (value) => { values.completeMeal = value; keep(); }), warning),
    h('fieldset', null, h('legend', null, 'Saisons'), h('p', { class: 'hint' }, "Ne choisis rien si elle convient toute l'année."), chips(SEASONS, values.seasons, (selected) => { values.seasons = selected; keep(); })),
    h('div', { class: 'triple' },
      h('div', { class: 'field' }, h('span', { class: 'label' }, 'Personnes'), stepper({ id: 'form-servings', label: 'personnes', value: values.servings, min: 1, onchange: (value) => { values.servings = value; values.yieldNote = ''; keep(); } })),
      field('Préparation (min)', h('input', { id: 'prep', type: 'number', inputmode: 'numeric', min: 0, ...bind('prepMinutes') })),
      field('Cuisson (min)', h('input', { id: 'cook', type: 'number', inputmode: 'numeric', min: 0, ...bind('cookMinutes') })),
      field('Repos (min)', h('input', { id: 'rest', type: 'number', inputmode: 'numeric', min: 0, ...bind('restMinutes') }))),
    field('Ingrédients', h('textarea', { id: 'ingredients', rows: 8, placeholder: "800 g de potiron (en cubes)\n2 càs d'huile d'olive\n1 oignon\nsel", ...bind('ingredients') }), 'Un par ligne, avec la quantité en premier. Une ligne comme « Sauce : » commence une partie.'),
    preview,
    field('Préparation', h('textarea', { id: 'steps', rows: 8, ...bind('steps') }), 'Une étape par ligne.'),
    field('Astuces', h('textarea', { id: 'tips', rows: 3, ...bind('tips') }), 'Une par ligne, facultatif.'),
    field('Étiquettes', h('input', { id: 'tags', type: 'text', placeholder: 'rapide, enfants, barbecue', autocomplete: 'off', ...bind('tags') }), 'Libres, séparées par des virgules.'),
    field('Lien de la source', h('input', { id: 'source', type: 'url', placeholder: 'https://', autocomplete: 'off', ...bind('sourceUrl') })),
    errors,
    h('div', { class: 'buttons sticky' }, h('button', { type: 'submit', class: 'button primary wide' }, 'Enregistrer la recette')));
  drawPhoto();
  refresh();
  if (imported) keep();
  return { title: existing ? 'Modifier la recette' : 'Nouvelle recette', tab: 'recettes', back: existing ? `#recette-${id}` : '#ajouter', node };
}
