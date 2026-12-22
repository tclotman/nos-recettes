import test from 'node:test';
import assert from 'node:assert/strict';
import { toSlug } from '../docs/js/domain/text.js';
import { formatQuantity, QuantitySum } from '../docs/js/domain/units.js';
import { parseIngredientLine, formatIngredientLine } from '../docs/js/domain/ingredientParser.js';
import { Ingredient } from '../docs/js/domain/Ingredient.js';
import { Recipe } from '../docs/js/domain/Recipe.js';
import { MealPlan } from '../docs/js/domain/MealPlan.js';
import { MealPlanner } from '../docs/js/domain/MealPlanner.js';
import { ShoppingList } from '../docs/js/domain/ShoppingList.js';
import { ShoppingItem } from '../docs/js/domain/ShoppingItem.js';
import { currentSeason } from '../docs/js/domain/seasons.js';
import { parseRecipes, exportRecipes, readIngredients, writeIngredients } from '../docs/js/domain/recipeFormat.js';

const line = (text) => { const { name, quantity, unit, note } = parseIngredientLine(text); return [quantity, unit, name, note]; };

test('ingredient names collapse to one id', () => {
  assert.equal(toSlug('Tomates'), toSlug('tomate'));
  assert.equal(toSlug('Pommes de terre'), 'pomme-de-terre');
  assert.equal(toSlug('Œufs'), 'oeuf');
  assert.equal(toSlug('Poireaux'), 'poireau');
  assert.equal(toSlug('riz'), 'riz');
  assert.equal(toSlug('noix'), 'noix');
  assert.equal(Ingredient.fromName('Patates').id, 'pomme-de-terre');
  assert.equal(Ingredient.fromName('Jeunes oignons').id, 'oignon-nouveau');
  assert.equal(Ingredient.fromName('crème fraîche épaisse').id, 'creme-fraiche');
  for (const [name, id] of [['belles tomates bien mûres', 'tomate'], ['épinards frais', 'epinard'], ['fromage frais', 'fromage-frais'], ['petits pois surgelés', 'petit-pois'], ['tomates séchées à l’huile', 'tomate-sechee'],
    ['tofu fumé extra ferme', 'tofu-fume'], ['miel ou sirop d’érable', 'miel'], ['chocolat noir à 70 %', 'chocolat-noir'], ['parmesan finement râpé', 'parmesan'], ['copeaux de parmesan', 'parmesan'], ['petite gousse d’ail', 'ail'],
    ['courgettes râpées', 'courgette'], ['ail en poudre', 'ail-en-poudre'], ['blanc de poulet', 'blanc-de-poulet'], ['kumquats frais', 'kumquat'], ['noix de cajou concassées', 'noix-de-cajou'], ['quinoa cuit', 'quinoa-cuit']]) assert.equal(Ingredient.fromName(name).id, id, name);
});

test('aisles are guessed', () => {
  assert.equal(Ingredient.fromName('potiron').aisle, 'produce');
  assert.equal(Ingredient.fromName('filet de poulet fermier').aisle, 'meat');
  assert.equal(Ingredient.fromName('filet de poulet fermier').meat, true);
  assert.equal(Ingredient.fromName('bouillon de légumes').meat, false);
  assert.equal(Ingredient.fromName('bouillon de poulet').meat, true);
  assert.equal(Ingredient.fromName('truc inconnu').aisle, 'other');
  assert.equal(Ingredient.fromName('huile d’olive').staple, true);
});

test('ingredient lines are read as people write them', () => {
  assert.deepEqual(line('800 g de potiron (en cubes)'), [800, 'g', 'potiron', 'en cubes']);
  assert.deepEqual(line("2 càs d'huile d'olive"), [2, 'tbsp', "huile d'olive", '']);
  assert.deepEqual(line("2 c. à soupe d’huile d’olive"), [2, 'tbsp', "huile d'olive", '']);
  assert.deepEqual(line('1 cuillère à café de cumin'), [1, 'tsp', 'cumin', '']);
  assert.deepEqual(line('1/2 oignon'), [0.5, 'piece', 'oignon', '']);
  assert.deepEqual(line('1 ½ l d’eau'), [1.5, 'l', 'eau', '']);
  assert.deepEqual(line('1,5 kg de carottes'), [1.5, 'kg', 'carottes', '']);
  assert.deepEqual(line('3 œufs'), [3, 'piece', 'œufs', '']);
  assert.deepEqual(line('2-3 carottes, pelées'), [3, 'piece', 'carottes', 'pelées']);
  assert.deepEqual(line('2 gousses d’ail'), [2, 'clove', 'ail', '']);
  assert.deepEqual(line('une pincée de sel'), [1, 'pinch', 'sel', '']);
  assert.deepEqual(line('sel'), [null, null, 'sel', '']);
  assert.deepEqual(line('farine : 200 g'), [200, 'g', 'farine', '']);
  assert.deepEqual(line('- 200g farine'), [200, 'g', 'farine', '']);
  assert.deepEqual(line('1 boîte de tomates pelées (400 g)'), [1, 'can', 'tomates pelées', '400 g']);
  assert.deepEqual(line('4 lasagnes'), [4, 'piece', 'lasagnes', '']);
  assert.deepEqual(line('2 citrons'), [2, 'piece', 'citrons', '']);
  assert.deepEqual(line('1 cl de rhum'), [1, 'cl', 'rhum', '']);
  assert.equal(parseIngredientLine('   '), null);
});

test('ingredient lines survive a round trip through the edit form', () => {
  for (const [quantity, unit, name, note] of [[800, 'g', 'potiron', 'en cubes'], [2, 'tbsp', 'miel', ''], [0.5, 'piece', 'oignon', ''], [null, null, 'sel', ''], [1.25, 'kg', 'moules', ''], [2, 'clove', 'ail', ''], [1.5, 'l', 'eau', ''], [1.5, 'can', 'maïs', '']]) {
    assert.deepEqual(line(formatIngredientLine({ quantity, unit, note }, name)), [quantity, unit, name, note]);
  }
});

test('quantities are readable and add up', () => {
  assert.equal(formatQuantity(1500, 'g'), '1,5 kg');
  assert.equal(formatQuantity(0.5, 'piece'), '½');
  assert.equal(formatQuantity(25, 'cl'), '250 ml');
  assert.equal(formatQuantity(2, 'clove'), '2 gousses');
  assert.deepEqual(new QuantitySum().add(200, 'g').add(1, 'kg').add(2, 'piece').parts(), ['1,2 kg', '2']);
  assert.deepEqual(new QuantitySum().add(2, 'tbsp').add(3, 'tsp').parts(), ['3 càs']);
});

const make = (id, options = {}) => new Recipe({ id, title: id, courses: ['main'], servings: 4, ingredients: [{ ingredientId: 'riz', quantity: 200, unit: 'g' }], ...options });

test('shopping quantities are rounded up to what can be bought', () => {
  assert.deepEqual(new QuantitySum().add(4 / 3, 'clove').add(266.7, 'g').add(0.5, 'piece').partsToBuy(), ['2 gousses', '270 g', '1']);
  assert.deepEqual(new QuantitySum().add(200 / 3 * 3, 'g').partsToBuy(), ['200 g']);
});

test('planner respects constraints over many draws', () => {
  const recipes = [
    ...Array.from({ length: 6 }, (_, i) => make(`veg${i}`, { vegetarian: true, seasons: i < 4 ? ['winter'] : ['summer'] })),
    ...Array.from({ length: 6 }, (_, i) => make(`meat${i}`, { seasons: i < 4 ? [] : ['summer'] })),
    make('cake', { courses: ['dessert'], vegetarian: true }),
  ];
  const byId = new Map(recipes.map((recipe) => [recipe.id, recipe]));
  for (let i = 0; i < 500; i += 1) {
    const { slots, warnings } = new MealPlanner(recipes).draw({ count: 4, vegetarianCount: 2, criteria: { course: 'main', season: 'winter' }, recentIds: new Set(['veg0']) });
    const picked = slots.map((slot) => byId.get(slot.recipeId));
    assert.equal(new Set(picked).size, 4);
    assert.ok(picked.filter((recipe) => recipe.vegetarian).length >= 2);
    assert.ok(picked.every((recipe) => recipe.isInSeason('winter') && recipe.courses.includes('main') && recipe.id !== 'veg0'));
    assert.deepEqual(warnings, []);
  }
});

test('planner explains what it could not satisfy', () => {
  const { slots, warnings } = new MealPlanner([make('a'), make('b', { vegetarian: true })]).draw({ count: 4, vegetarianCount: 2 });
  assert.equal(slots.length, 2);
  assert.equal(warnings.length, 2);
  const recent = new MealPlanner([make('a')]).draw({ count: 1, recentIds: new Set(['a']) });
  assert.equal(recent.slots.length, 1);
  assert.equal(recent.warnings.length, 1);
});

test('shopping list scales, merges, groups and keeps ticks', () => {
  const recipes = new Map([
    ['a', make('a', { servings: 4, ingredients: [{ ingredientId: 'riz', quantity: 200, unit: 'g' }, { ingredientId: 'sel', quantity: null }] })],
    ['b', make('b', { servings: 2, ingredients: [{ ingredientId: 'riz', quantity: 0.1, unit: 'kg' }, { ingredientId: 'potiron', quantity: 1, unit: 'piece' }] })],
  ]);
  const plan = new MealPlan({ id: 'p', name: 'Test', date: '2026-12-22', meals: [{ recipeId: 'a', servings: 2 }, { recipeId: 'b', servings: 4 }, { recipeId: 'gone', servings: 4 }] });
  const items = [new ShoppingItem({ id: 'p:riz', planId: 'p', checked: true }), new ShoppingItem({ planId: 'p', label: 'essuie-tout' })];
  const list = new ShoppingList(plan, { recipe: (id) => recipes.get(id), ingredient: (id) => Ingredient.fromName(id), items });
  const flat = Object.fromEntries(list.groups.flatMap((group) => group.lines.map((entry) => [entry.label, { ...entry, group: group.key }])));
  assert.equal(flat.riz.quantity, '300 g');
  assert.equal(flat.riz.checked, true);
  assert.equal(flat.potiron.quantity, '2');
  assert.equal(flat.sel.group, 'staples');
  assert.equal(flat['essuie-tout'].group, 'manual');
  assert.equal(list.remaining, 3);
  assert.equal(list.missingRecipes, 1);
  assert.ok(!list.toText('Courses').includes('riz'));
});

test('groups, wording and combined seasonings survive the edit form', () => {
  const nameOf = (id) => Ingredient.fromName(id.replaceAll('-', ' ')).name;
  const text = '2 càs de miel\nsel, poivre et muscade\nSauce :\n125 g de yaourts à la grecque (au lait entier)\n1 oignon, émincé\nfromage ail et fines herbes';
  const { lines } = readIngredients(text.split('\n'));
  assert.deepEqual(lines.map((entry) => [entry.ingredientId, entry.group]), [['miel', ''], ['sel', ''], ['poivre', ''], ['muscade', ''], ['yaourt', 'Sauce'], ['oignon', 'Sauce'], ['boursin', 'Sauce']]);
  assert.deepEqual(readIngredients(['persil, haché', 'thym, laurier']).lines.map((entry) => entry.ingredientId), ['persil', 'thym', 'laurier']);
  assert.equal(lines[4].label, 'yaourts à la grecque');
  assert.equal(lines[5].note, 'émincé');
  assert.deepEqual(readIngredients(writeIngredients(lines, nameOf).split('\n')).lines, lines);
});

test('exchange format survives AI prose and a round trip', () => {
  const [first] = parseRecipes('Voici :\n```json\n{"recipes":[{"title":"Soupe","courses":["starter"],"vegetarian":true,"servings":2,"ingredients":["500 g de carottes",{"name":"Oignon","quantity":"1","unit":"piece"}],"steps":["Cuire."]}]}\n```');
  assert.deepEqual(first.recipe.validate(), []);
  assert.deepEqual(first.recipe.ingredients.map((entry) => entry.ingredientId), ['carotte', 'oignon']);
  const again = parseRecipes(JSON.stringify(exportRecipes([first.recipe], (id) => Ingredient.fromName(id))))[0];
  assert.deepEqual({ ...again.recipe, id: 0 }, { ...first.recipe, id: 0 });
  assert.throws(() => parseRecipes('rien'), /format/);
  assert.throws(() => parseRecipes('{"recipes":['), /incomplet|format/);
});

test('validation rejects broken recipes', () => {
  assert.ok(new Recipe({}).validate().length >= 3);
  assert.ok(make('x', { ingredients: [{ ingredientId: 'riz', quantity: -1, unit: 'g' }] }).validate().length);
  assert.equal(new Recipe({ sourceUrl: 'javascript:alert(1)' }).sourceUrl, '');
  assert.equal(readIngredients(['', '???']).lines.length, 0);
});

test('seasons', () => {
  assert.equal(currentSeason(new Date(2026, 11, 22)), 'winter');
  assert.equal(currentSeason(new Date(2026, 6, 1)), 'summer');
});
