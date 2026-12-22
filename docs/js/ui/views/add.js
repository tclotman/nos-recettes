import { h, field, busy, check } from '../dom.js';
import { Recipe } from '../../domain/Recipe.js';
import { assistantPrompt, parseRecipes } from '../../domain/recipeFormat.js';
import { catalogNames } from '../../domain/catalog.js';
import { fold } from '../../domain/text.js';
import { dataUrlToBlob, shrinkPhoto } from '../photos.js';
import { facts } from './recipes.js';

/** Two ways to add recipes: by hand, or from the answer of an AI assistant. */
export function addView(app) {
  const review = h('div');
  const answer = h('textarea', { id: 'answer', rows: 5, placeholder: 'Colle ici la réponse complète', value: app.preferences.get('answer') ?? '', oninput: (event) => app.preferences.set('answer', event.target.value) });
  const link = h('input', { id: 'link', type: 'url', placeholder: 'https://', autocomplete: 'off', value: app.takeSharedLink() });
  const cleanLink = () => link.value.trim();

  function byHand() {
    if (cleanLink()) app.setDraft({ recipe: new Recipe({ courses: ['main'], sourceUrl: cleanLink() }), ingredients: [], photo: null });
    app.navigate('#nouvelle');
  }

  function copyInstructions() {
    const names = [...new Set([...app.repository.all('ingredient').map((ingredient) => ingredient.name), ...catalogNames()])];
    return app.copy(assistantPrompt(names, cleanLink()), 'Instructions copiées.');
  }

  function readAnswer(text) {
    const titles = new Set(app.repository.recipes().map((recipe) => fold(recipe.title)));
    const entries = parseRecipes(text).map((entry) => {
      const [problem] = entry.recipe.validate();
      const known = titles.has(fold(entry.recipe.title));
      return { ...entry, problem, known, selected: !problem && !known };
    });
    const button = h('button', { type: 'button', class: 'button primary wide', onclick: busy(async () => {
      const chosen = entries.filter((entry) => entry.selected);
      for (const { recipe, ingredients, photo } of chosen) {
        if (photo) {
          recipe.photoId = crypto.randomUUID();
          try { await app.addPhoto(recipe.photoId, await shrinkPhoto(dataUrlToBlob(photo))); } catch { recipe.photoId = null; }
        }
        await app.repository.saveRecipe(recipe, ingredients);
      }
      app.preferences.remove('answer');
      app.navigate(chosen.length === 1 ? `#recette-${chosen[0].recipe.id}` : '#recettes');
      app.toast(chosen.length === 1 ? 'Recette ajoutée. Relis les quantités.' : `${chosen.length} recettes ajoutées.`);
    }, app.fail) });
    const refresh = () => { const count = entries.filter((entry) => entry.selected).length; button.textContent = count ? `Ajouter ${count} recette${count > 1 ? 's' : ''}` : 'Aucune recette choisie'; button.disabled = !count; };
    refresh();
    review.replaceChildren(h('h2', null, `${entries.length} recette${entries.length > 1 ? 's trouvées' : ' trouvée'}`),
      h('ul', { class: 'review' }, entries.map((entry, i) => h('li', null,
        entry.problem ? h('strong', null, entry.recipe.title || 'Sans titre') : check(`pick-${i}`, entry.recipe.title, entry.selected, (value) => { entry.selected = value; refresh(); }),
        h('small', null, entry.problem ?? `${facts(entry.recipe)}, ${entry.recipe.ingredients.length} ingrédients${entry.known ? '. Une recette porte déjà ce titre.' : ''}`)))),
      button);
    review.scrollIntoView({ block: 'nearest' });
  }

  const node = h('div', { class: 'form' },
    field('Lien de la recette', link, 'Facultatif : un site, un réel, une vidéo.'),
    h('section', null, h('h2', null, 'À la main'), h('button', { type: 'button', class: 'button primary', onclick: byHand }, 'Remplir le formulaire')),
    h('section', null, h('h2', null, 'Avec un assistant IA'),
      h('p', null, "Pour un PDF, une photo, un site ou un réel. L'app fonctionne sans, c'est seulement plus rapide."),
      h('ol', { class: 'howto' }, h('li', null, h('button', { type: 'button', class: 'button', onclick: copyInstructions }, 'Copier les instructions')),
        h('li', null, 'Colle-les dans Claude ou un autre assistant, avec le PDF, la photo ou la légende du réel.'),
        h('li', null, 'Copie sa réponse et colle-la ici.')),
      field("Réponse de l'assistant", answer),
      h('div', { class: 'buttons' },
        h('button', { type: 'button', class: 'button', onclick: busy(async () => { if (!answer.value.trim()) throw new Error("Colle d'abord la réponse de l'assistant."); readAnswer(answer.value); }, app.fail) }, 'Lire la réponse'),
        h('label', { class: 'button', for: 'file' }, 'Ouvrir un fichier'),
        h('input', { id: 'file', type: 'file', accept: '.json,application/json,text/plain', class: 'visually-hidden', onchange: async (event) => { try { if (event.target.files[0]) readAnswer(await event.target.files[0].text()); } catch (error) { app.fail(error); } event.target.value = ''; } })),
      review));
  return { title: 'Ajouter', tab: 'recettes', back: '#recettes', node };
}
