import { h, chip } from './dom.js';
import { currentSeason } from '../domain/seasons.js';
import { fold } from '../domain/text.js';

const FILTERS = {
  main: { label: 'Plats', criteria: { course: 'main' } },
  dessert: { label: 'Desserts', criteria: { course: 'dessert' } }, lunch: { label: 'Lunch', criteria: { course: 'lunch' } },
  breakfast: { label: 'Petit-déjeuner', criteria: { course: 'breakfast' } }, starter: { label: 'Entrées et apéro', criteria: { course: 'starter' } }, side: { label: 'Accompagnements', criteria: { course: 'side' } },
  vegetarian: { label: 'Végétarien', criteria: { vegetarian: true } }, complete: { label: 'Repas complet', criteria: { completeMeal: true } },
  season: { label: 'De saison', criteria: { season: currentSeason() } }, quick: { label: '30 min max', criteria: { maxMinutes: 30 } },
};

export const newFilterState = () => ({ query: '', filters: new Set(), authors: new Set() });

/** Search field and filter buttons above a list of recipes. The state is kept by the caller between two visits. */
export function recipeFilter(app, state, onchange) {
  const search = h('input', { type: 'search', id: 'search', placeholder: 'Titre, ingrédient ou étiquette', 'aria-label': 'Chercher une recette', value: state.query, oninput: (event) => { state.query = event.target.value; onchange(); } });
  const buttons = h('div', { class: 'chips scroll' }, Object.entries(FILTERS).map(([key, { label }]) => {
    const button = chip(label, state.filters.has(key), () => {
      if (state.filters.has(key)) state.filters.delete(key); else state.filters.add(key);
      button.setAttribute('aria-pressed', String(state.filters.has(key)));
      onchange();
    });
    return button;
  }), app.repository.authors().map(({ name }) => {
    const key = fold(name);
    const button = chip(`Par ${name}`, state.authors.has(key), () => {
      if (state.authors.has(key)) state.authors.delete(key); else state.authors.add(key);
      button.setAttribute('aria-pressed', String(state.authors.has(key)));
      onchange();
    });
    return button;
  }));
  return {
    node: h('div', { class: 'head-tools' }, search, buttons),
    isActive: () => Boolean(fold(state.query).trim() || state.filters.size || state.authors.size),
    apply(recipes) {
      const words = fold(state.query).split(' ').filter(Boolean);
      const courses = [...state.filters].filter((key) => FILTERS[key].criteria.course);
      const others = [...state.filters].filter((key) => !FILTERS[key].criteria.course);
      return recipes.filter((recipe) => {
        const content = words.length ? fold([recipe.title, ...recipe.tags, ...recipe.ingredients.map((line) => app.repository.ingredientName(line.ingredientId))].join(' ')) : '';
        return (!state.authors.size || state.authors.has(fold(app.repository.authorOf(recipe.id))))
          && words.every((word) => content.includes(word))
          && (!courses.length || courses.some((key) => recipe.matches(FILTERS[key].criteria)))
          && others.every((key) => recipe.matches(FILTERS[key].criteria));
      });
    },
  };
}
