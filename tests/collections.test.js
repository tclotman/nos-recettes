// Catalogues of recipes: the rules, then how they travel between the phones of a household.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeGitHub } from './fake-github.js';
import { GitHubStore } from '../docs/js/data/GitHubStore.js';
import { MemoryStore } from '../docs/js/data/LocalStore.js';
import { Repository } from '../docs/js/data/Repository.js';
import { SyncClient } from '../docs/js/data/SyncClient.js';
import { createHousehold } from '../docs/js/data/household.js';
import { createDevice } from '../docs/js/data/relay.js';
import { labelOf, writeFile } from '../docs/js/data/layout.js';
import { Collection } from '../docs/js/domain/Collection.js';
import { House, Resident } from '../docs/js/domain/Household.js';
import { Recipe } from '../docs/js/domain/Recipe.js';

const home = createHousehold('Maison');
const recipe = (title, extra = {}) => new Recipe({ title, courses: ['main'], servings: 4, ingredients: [{ ingredientId: 'carotte', quantity: 1, unit: 'kg' }], ...extra });

async function phone(github, name, household = home) {
  const store = new MemoryStore();
  const api = new GitHubStore({ fetcher: (...args) => github.fetch(...args), pause: () => Promise.resolve() });
  await api.attach(store);
  api.device = await createDevice();
  await api.connect({ repo: 'theo/donnees', token: 'github_pat_good' });
  await api.setHousehold(household);
  const repository = new Repository(store, () => name);
  const client = new SyncClient(repository, api);
  return { store, api, repository, client, sync: async () => { await client.sync(); assert.equal(client.status, 'synced', client.message); } };
}

test('a recipe taken out by hand is remembered, until it is chosen again', () => {
  let collection = new Collection({ name: ' Semaine ', recipeIds: ['a', 'b', 'b', 'c'] });
  assert.equal(collection.name, 'Semaine');
  collection = collection.without(['b']);
  assert.deepEqual([collection.recipeIds, collection.wasRemoved('b')], [['a', 'c'], true]);
  collection = collection.with(['b', 'd']);
  assert.deepEqual([collection.recipeIds, collection.removedIds], [['a', 'c', 'b', 'd'], []]);
  assert.deepEqual(collection.without(['d'], false).removedIds, []);
  assert.equal(new Collection({ name: '  ' }).validate().length, 1);
});

test('catalogues are shared inside a household and unreadable outside', async () => {
  const github = new FakeGitHub();
  const [theo, lea, zoe] = [await phone(github, 'Théo'), await phone(github, 'Léa'), await phone(github, 'Zoé', createHousehold('Ailleurs'))];
  const [soup, stew] = [recipe('Soupe', { vegetarian: true }), recipe('Ragoût')];
  await theo.repository.saveRecipe(soup); await theo.repository.saveRecipe(stew);
  const collection = new Collection({ name: 'Végé', recipeIds: [soup.id] });
  await theo.repository.save('collection', collection);
  for (const device of [theo, lea, zoe]) await device.sync();
  assert.deepEqual(lea.repository.recipesOf(collection.id).map((entry) => entry.title), ['Soupe']);
  assert.equal(zoe.repository.collections().length, 0);
  assert.equal(zoe.repository.recipesOf(collection.id).length, 2); // unknown catalogue: all recipes
  assert.ok(![...github.files().keys()].some((path) => github.read(path).includes('Végé')));
  await lea.repository.remove('collection', collection.id); await lea.sync(); await theo.sync();
  assert.equal(theo.repository.collections().length, 0);
  assert.equal(theo.repository.recipes().length, 2);
});

test('quick taps on several recipes are all kept', async () => {
  const github = new FakeGitHub();
  const theo = await phone(github, 'Théo');
  const collection = new Collection({ name: 'Tout', recipeIds: ['a', 'b', 'c', 'd'] });
  await theo.repository.save('collection', collection);
  await Promise.all(['a', 'b', 'c'].map((id) => theo.repository.changeCollection(collection.id, (latest) => latest.without([id]))));
  assert.deepEqual(theo.repository.get('collection', collection.id).recipeIds, ['d']);
  await assert.rejects(theo.repository.changeCollection(collection.id, (latest) => new Collection({ ...latest, name: '' })), /nom/);
  await theo.repository.changeCollection(collection.id, (latest) => latest.with(['a'])); // an error does not block what follows
  assert.equal(theo.repository.get('collection', collection.id).recipeIds.length, 2);
});

test('catalogues survive the removal of a person', async () => {
  const github = new FakeGitHub();
  const theo = await phone(github, 'Théo'); const lea = await phone(github, 'Léa');
  await theo.repository.save('house', new House({ manager: 'Théo', name: 'Maison' }));
  for (const [device, name] of [[theo, 'Théo'], [lea, 'Léa']]) await device.repository.save('resident', new Resident({ id: device.api.device.id, name, publicKey: device.api.device.publicKey }));
  await theo.repository.save('collection', new Collection({ name: 'Semaine', recipeIds: ['a'] }));
  await theo.sync(); await lea.sync(); await theo.sync();
  const next = await theo.api.replaceHousehold([lea.api.device.id]);
  const again = await phone(github, 'Théo', next); await again.sync();
  assert.deepEqual(again.repository.collections().map((entry) => entry.name), ['Semaine']);
});

test('recipes added to the repository by hand arrive, whatever their revision number', async () => {
  const github = new FakeGitHub();
  const theo = await phone(github, 'Théo');
  for (const title of ['A', 'B', 'C']) await theo.repository.saveRecipe(recipe(title));
  await theo.sync();
  const byHand = recipe('Ajoutée à la main'); const { id, ...data } = JSON.parse(JSON.stringify({ ...byHand }));
  github.write(`recettes/${id}.json`, writeFile([{ kind: 'recipe', id, rev: 1, deleted: false, createdBy: 'Théo', updatedBy: 'Théo', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', data }]));
  await theo.sync();
  assert.ok(theo.repository.recipes().some((entry) => entry.title === 'Ajoutée à la main'));
});

test('the file of catalogues carries its own label, so that older apps skip it', () => {
  assert.notEqual(labelOf('foyers/x/catalogues.json'), 'foyers/x/catalogues.json');
});

test('recipes are grouped by the person who added them, however the name is written', async () => {
  const github = new FakeGitHub();
  const [theo, lea] = [await phone(github, 'Théo'), await phone(github, 'Léa')];
  await theo.repository.saveRecipe(recipe('Soupe')); await theo.repository.saveRecipe(recipe('Purée')); await theo.sync();
  await lea.sync(); await lea.repository.saveRecipe(recipe('Ragoût')); await lea.sync(); await theo.sync();
  assert.deepEqual(theo.repository.authors(), [{ name: 'Théo', count: 2 }, { name: 'Léa', count: 1 }]);
  assert.deepEqual(theo.repository.recipes().filter(({ id }) => theo.repository.isBy(id, 'lea')).map(({ title }) => title), ['Ragoût']);
});
