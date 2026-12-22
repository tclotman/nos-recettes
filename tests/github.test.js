// Several phones share one repository, through the real synchronisation code.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeGitHub } from './fake-github.js';
import { GitHubStore } from '../docs/js/data/GitHubStore.js';
import { MemoryStore } from '../docs/js/data/LocalStore.js';
import { Repository } from '../docs/js/data/Repository.js';
import { SyncClient } from '../docs/js/data/SyncClient.js';
import { createHousehold } from '../docs/js/data/household.js';
import { createDevice } from '../docs/js/data/relay.js';
import { House, Resident } from '../docs/js/domain/Household.js';
import { MENU_KINDS } from '../docs/js/domain/records.js';
import { readInvitation, writeInvitation } from '../docs/js/data/invitation.js';
import { Recipe } from '../docs/js/domain/Recipe.js';
import { Ingredient } from '../docs/js/domain/Ingredient.js';
import { MealPlan } from '../docs/js/domain/MealPlan.js';
import { ShoppingItem } from '../docs/js/domain/ShoppingItem.js';

const good = { repo: 'theo/donnees', token: 'github_pat_good' };

const home = createHousehold('Maison');

async function phone(github, name, household = home) {
  const device = { offline: false };
  const store = new MemoryStore();
  const api = new GitHubStore({ fetcher: (...args) => (device.offline ? Promise.reject(new TypeError('offline')) : github.fetch(...args)), pause: () => Promise.resolve() });
  await api.attach(store);
  await api.connect(good);
  await api.setHousehold(household);
  const repository = new Repository(store, () => name);
  const client = new SyncClient(repository, api);
  return Object.assign(device, { store, api, repository, client, sync: async () => { await client.sync(); return client.status; }, titles: () => repository.recipes().map((recipe) => recipe.title) });
}
const recipe = (title, extra = {}) => new Recipe({ title, courses: ['main'], servings: 4, ingredients: [{ ingredientId: 'carotte', quantity: 1, unit: 'kg' }], ...extra });

test('a recipe added on one phone appears on the other', async () => {
  const github = new FakeGitHub();
  const [theo, lea] = [await phone(github, 'Théo'), await phone(github, 'Léa')];
  let news = [];
  await lea.repository.saveRecipe(recipe('Purée')); assert.equal(await lea.sync(), 'synced');
  lea.client.addEventListener('news', (event) => { news = event.recipes; });
  await theo.sync();
  await theo.repository.saveRecipe(recipe('Soupe')); assert.equal(await theo.sync(), 'synced');
  assert.equal(await lea.sync(), 'synced');
  assert.deepEqual(lea.titles(), ['Purée', 'Soupe']);
  assert.equal(news[0].createdBy, 'Théo');
  assert.equal(lea.repository.dirtyRecords().length, 0);
  assert.match(github.commits.get(github.head).message, /Théo : Soupe/);
});

test('checking for news costs a single light request', async () => {
  const github = new FakeGitHub();
  const theo = await phone(github, 'Théo');
  await theo.repository.saveRecipe(recipe('Soupe')); await theo.sync();
  github.log.length = 0;
  await theo.sync();
  assert.deepEqual(github.log, ['GET /repos/theo/donnees/git/ref/heads/main']);
});

test('two phones writing at the same instant both succeed', async () => {
  const github = new FakeGitHub();
  const phones = await Promise.all(['A', 'B', 'C', 'D'].map((name) => phone(github, name)));
  for (const [i, device] of phones.entries()) await device.repository.saveRecipe(recipe(`Plat ${i}`));
  assert.deepEqual(await Promise.all(phones.map((device) => device.sync())), ['synced', 'synced', 'synced', 'synced']);
  for (const device of phones) { await device.sync(); assert.deepEqual(device.titles(), ['Plat 0', 'Plat 1', 'Plat 2', 'Plat 3']); }
  const revisions = [...github.files()].filter(([path]) => path.startsWith('recettes/')).map(([path]) => JSON.parse(github.read(path))[0].rev);
  assert.equal(new Set(revisions).size, 4);
});

test('the same recipe corrected on two devices of its author is kept in both versions', async () => {
  const github = new FakeGitHub();
  const [theo, lea] = [await phone(github, 'Théo'), await phone(github, 'theo')];
  const soup = recipe('Soupe');
  await theo.repository.saveRecipe(soup); await theo.sync(); await lea.sync();
  theo.offline = true; lea.offline = true;
  for (const [device, title] of [[theo, 'Soupe épicée'], [lea, 'Soupe douce']]) await device.repository.save('recipe', new Recipe({ ...device.repository.get('recipe', soup.id), title }));
  assert.equal(await theo.sync(), 'offline');
  assert.equal(theo.repository.dirtyRecords().length, 1);
  theo.offline = false; lea.offline = false;
  await theo.sync(); await lea.sync(); await theo.sync();
  for (const device of [theo, lea]) assert.deepEqual(device.titles(), ['Soupe douce (version de theo)', 'Soupe épicée']);
});

test('a commit whose answer was lost is not duplicated', async () => {
  const github = new FakeGitHub();
  const theo = await phone(github, 'Théo');
  await theo.repository.saveRecipe(recipe('Soupe'));
  const { fetcher } = theo.api;
  theo.api.fetcher = async (url, options) => { const response = await fetcher(url, options); if (options.method === 'PATCH') throw new TypeError('lost'); return response; };
  assert.equal(await theo.sync(), 'offline');
  theo.api.fetcher = fetcher;
  assert.equal(await theo.sync(), 'synced');
  assert.deepEqual(theo.titles(), ['Soupe']);
  assert.equal(theo.repository.dirtyRecords().length, 0);
});

test('two people tick different lines of the same list', async () => {
  const github = new FakeGitHub();
  const [theo, lea] = [await phone(github, 'Théo'), await phone(github, 'Léa')];
  const soup = recipe('Soupe', { ingredients: [{ ingredientId: 'carotte', quantity: 1, unit: 'kg' }, { ingredientId: 'oignon', quantity: 1, unit: 'piece' }] });
  await theo.repository.saveRecipe(soup);
  const plan = new MealPlan({ name: 'Semaine', date: '2026-12-22', meals: [{ recipeId: soup.id, servings: 4 }] });
  await theo.repository.save('plan', plan); await theo.sync(); await lea.sync();
  for (const [device, i] of [[theo, 0], [lea, 1]]) await device.repository.toggleItem(device.repository.shoppingList(plan).groups[0].lines[i], plan.id);
  await lea.repository.save('item', new ShoppingItem({ planId: plan.id, label: 'Pain' }));
  await Promise.all([theo.sync(), lea.sync()]); await theo.sync(); await lea.sync();
  for (const device of [theo, lea]) { const list = device.repository.shoppingList(plan); assert.equal(list.total, 3); assert.equal(list.remaining, 1); }
  await theo.repository.removePlan(plan); await theo.sync(); await lea.sync();
  assert.equal(lea.repository.plans().length, 0);
  assert.equal(lea.repository.all('item').length, 0);
});

test('an aisle corrected by someone is not undone by an older phone', async () => {
  const github = new FakeGitHub();
  const [theo, lea] = [await phone(github, 'Théo'), await phone(github, 'Léa')];
  await theo.repository.saveRecipe(recipe('Soupe')); await theo.sync();
  await theo.repository.save('ingredient', new Ingredient({ ...theo.repository.get('ingredient', 'carotte'), aisle: 'frozen' })); await theo.sync();
  await lea.repository.saveRecipe(recipe('Purée')); await lea.sync();
  assert.equal(lea.repository.get('ingredient', 'carotte').aisle, 'frozen');
  assert.deepEqual(lea.titles(), ['Purée', 'Soupe']);
});

test('large first download, with and without grouped reading', async () => {
  for (const graphql of [true, false]) {
    const github = new FakeGitHub({ graphql });
    const theo = await phone(github, 'Théo');
    for (let i = 0; i < 230; i += 1) await theo.repository.saveRecipe(recipe(`Plat ${i}`));
    await theo.sync();
    const lea = await phone(github, 'Léa');
    github.log.length = 0;
    await lea.sync();
    assert.equal(lea.titles().length, 230);
    if (graphql) assert.ok(github.log.length <= 6, github.log.join());
  }
});

test('a file damaged by hand does not block the others', async () => {
  const github = new FakeGitHub();
  const theo = await phone(github, 'Théo');
  const soup = recipe('Soupe');
  await theo.repository.saveRecipe(soup); await theo.sync();
  github.write(`recettes/${soup.id}.json`, '[{ oops');
  await theo.repository.saveRecipe(recipe('Purée'));
  assert.equal(await theo.sync(), 'synced');
  assert.deepEqual(theo.titles(), ['Purée', 'Soupe']);
});

test('photos travel too, once', async () => {
  const github = new FakeGitHub();
  const [theo, lea] = [await phone(github, 'Théo'), await phone(github, 'Léa')];
  const id = crypto.randomUUID();
  const bytes = new Uint8Array(100_000).map((_, i) => i % 251);
  await theo.store.putPhoto(id, new Blob([bytes], { type: 'image/jpeg' }));
  assert.equal(await theo.sync(), 'synced');
  assert.equal((await theo.store.pendingPhotos()).length, 0);
  await theo.api.putPhoto(id, new Blob([bytes]));
  assert.deepEqual(new Uint8Array(await (await lea.api.getPhoto(id)).arrayBuffer()), bytes);
});

test('wrong, read-only or public access is explained', async () => {
  const connect = (options, access = good) => { const api = new GitHubStore({ fetcher: new FakeGitHub(options).fetch }); return api.connect(access); };
  await assert.rejects(connect({}, { ...good, token: 'bad' }), { status: 401 });
  await assert.rejects(connect({}, { ...good, repo: 'theo/autre' }), { status: 404 });
  await assert.rejects(connect({ readOnly: true }), /Read and write/);
  await assert.rejects(connect({ isPrivate: false }), /privé/);
});

test('a revoked token signs the phone out without losing its work', async () => {
  const github = new FakeGitHub();
  const theo = await phone(github, 'Théo');
  await theo.repository.saveRecipe(recipe('Soupe'));
  github.token = 'github_pat_new';
  assert.equal(await theo.sync(), 'signed-out');
  await theo.api.connect({ ...good, token: 'github_pat_new' });
  assert.equal(await theo.sync(), 'synced');
  assert.ok([...github.files().keys()].some((path) => path.startsWith('recettes/')));
});

const files = (github, folder) => [...github.files().keys()].filter((path) => path.startsWith(folder));
const plan = (name, recipeId = 'x') => new MealPlan({ name, date: '2026-12-22', meals: [{ recipeId, servings: 4 }] });

test('menus are shared inside a household and unreadable outside', async () => {
  const github = new FakeGitHub();
  const other = createHousehold('Voisins');
  const [theo, lea, sam] = [await phone(github, 'Théo'), await phone(github, 'Léa'), await phone(github, 'Sam', other)];
  await theo.repository.save('plan', plan('Raclette surprise'));
  await theo.repository.toggleCooked('recette-secrete', '2026-12-20');
  await theo.sync(); await lea.sync(); await sam.sync();
  assert.deepEqual(lea.repository.plans().map(({ name }) => name), ['Raclette surprise']);
  assert.equal(lea.repository.lastEaten('recette-secrete'), '2026-12-20');
  assert.equal(sam.repository.plans().length, 0);
  assert.equal(sam.repository.all('cooked').length, 0);
  const everything = [...github.files().keys()].map((path) => path + github.read(path)).join() + [...github.commits.values()].map(({ message }) => message).join();
  for (const secret of ['Raclette', 'recette-secrete', '2026-12-2', 'Maison', home.key]) assert.ok(!everything.includes(secret), secret);
  assert.equal(github.commits.get(github.head).message, "Mise à jour d'un foyer");
  // Even knowing where the files are, another key does not open them.
  const spy = await phone(github, 'Sam', { ...other, id: home.id });
  await spy.sync();
  assert.equal(spy.repository.plans().length, 0);
});

test('a busy household does not hide recipes from the others, nor the reverse', async () => {
  const github = new FakeGitHub();
  const [theo, sam] = [await phone(github, 'Théo'), await phone(github, 'Sam', createHousehold('Voisins'))];
  await theo.repository.saveRecipe(recipe('Soupe')); await theo.sync(); await sam.sync();
  for (let i = 0; i < 15; i += 1) { await theo.repository.save('plan', plan(`Menu ${i}`)); await theo.sync(); }
  await sam.repository.saveRecipe(recipe('Purée')); await sam.sync(); await theo.sync();
  assert.deepEqual(theo.titles(), ['Purée', 'Soupe']);
  for (let i = 0; i < 20; i += 1) { await sam.repository.saveRecipe(recipe(`Plat ${i}`)); await sam.sync(); }
  const lea = await phone(github, 'Léa'); await lea.sync();
  await lea.repository.save('plan', plan('Menu de Léa')); await lea.sync(); await theo.sync();
  assert.equal(theo.repository.plans().length, 16);
  assert.equal(theo.titles().length, 22);
});

test('switching household forgets the previous menus and finds them again', async () => {
  const github = new FakeGitHub();
  const other = createHousehold('Voisins');
  const [theo, sam] = [await phone(github, 'Théo'), await phone(github, 'Sam', other)];
  await theo.repository.save('plan', plan('Chez moi')); await sam.repository.save('plan', plan('Chez Sam'));
  await theo.repository.saveRecipe(recipe('Soupe'));
  await theo.sync(); await sam.sync();
  const use = async (household) => { await theo.client.exclusive(async () => { await theo.repository.resetHousehold(); await theo.api.setHousehold(household); }); assert.equal(await theo.sync(), 'synced'); return theo.repository.plans().map(({ name }) => name); };
  assert.deepEqual(await use(other), ['Chez Sam']);
  assert.deepEqual((await theo.store.allRecords()).filter(({ kind }) => kind === 'plan').map(({ data }) => data.name), ['Chez Sam']);
  assert.deepEqual(await use(home), ['Chez moi']);
  assert.deepEqual(theo.titles(), ['Soupe']);
  assert.equal(files(github, 'foyers/').length, 2);
});

test('recipes cannot be deleted, and only their author corrects them', async () => {
  const github = new FakeGitHub();
  const [theo, lea] = [await phone(github, 'Théo'), await phone(github, 'Léa')];
  const soup = recipe('Soupe');
  await theo.repository.saveRecipe(soup); await theo.sync(); await lea.sync();
  assert.throws(() => theo.repository.remove('recipe', soup.id), /supprimée/);
  assert.equal(theo.repository.isMine(soup.id), true);
  assert.equal(lea.repository.isMine(soup.id), false);
  // A deletion left over from the first version is undone.
  await theo.repository.apply([{ ...theo.repository.record('recipe', soup.id), deleted: true, dirty: true, data: {} }]);
  assert.deepEqual(theo.titles(), []);
  await theo.sync();
  assert.deepEqual(theo.titles(), ['Soupe']);
  await theo.repository.save('recipe', new Recipe({ ...theo.repository.get('recipe', soup.id), title: 'Soupe corrigée' }));
  await lea.repository.save('recipe', new Recipe({ ...lea.repository.get('recipe', soup.id), title: 'Vide' }));
  await theo.sync(); await lea.sync(); await theo.sync();
  assert.deepEqual(theo.titles(), ['Soupe corrigée', 'Vide (version de Léa)']);
});

test('menus left in the open by the first version are removed', async () => {
  const github = new FakeGitHub();
  const theo = await phone(github, 'Théo');
  await theo.sync();
  github.write('menus/abc.json', JSON.stringify([{ kind: 'plan', id: 'abc', rev: 9, data: { name: 'Ancien' } }]));
  assert.equal(await theo.sync(), 'synced');
  assert.equal(files(github, 'menus/').length, 0);
  assert.equal(theo.repository.plans().length, 0);
  github.log.length = 0;
  await theo.sync();
  assert.equal(github.log.length, 1);
});

test('cooked recipes count as recent, and can be taken back', async () => {
  const theo = await phone(new FakeGitHub(), 'Théo');
  const today = new Date(2026, 11, 22, 18);
  await theo.repository.toggleCooked('a', '2026-12-22'); await theo.repository.toggleCooked('b', '2026-11-20');
  assert.deepEqual([...theo.repository.recentRecipeIds(21, today)], ['a']);
  await theo.repository.toggleCooked('a', '2026-12-22');
  assert.equal(theo.repository.recentRecipeIds(21, today).size, 0);
  assert.equal(theo.repository.lastEaten('b'), '2026-11-20');
});

/** A phone that is signed in the list of its household, and follows it when it moves. */
async function resident(github, name, household) {
  const device = await phone(github, name, household);
  device.api.device = await createDevice();
  device.client.relocate = async (next) => {
    device.moved = next;
    await device.repository.resetHousehold((record) => next && record.dirty && MENU_KINDS.includes(record.kind));
    await device.api.setHousehold(next ?? createHousehold('Seul'));
  };
  await device.sync();
  if (!device.repository.house()) await device.repository.save('house', new House({ manager: name, name: household.name }));
  await device.repository.save('resident', new Resident({ id: device.api.device.id, name, publicKey: device.api.device.publicKey }));
  await device.sync();
  device.menus = () => device.repository.plans().map((entry) => entry.name).sort();
  device.expel = async (person) => {
    await device.client.exclusive(async () => {
      const next = await device.api.replaceHousehold(device.repository.residents().find((entry) => entry.name === person).devices);
      await device.repository.resetHousehold((record) => record.dirty && MENU_KINDS.includes(record.kind));
      await device.api.setHousehold(next);
    });
    assert.equal(await device.sync(), 'synced');
  };
  return device;
}

test('removing someone changes the key and everyone else follows by themselves', async () => {
  const github = new FakeGitHub();
  const house = createHousehold('Coloc');
  const [theo, lea, zoe] = [await resident(github, 'Théo', house), await resident(github, 'Léa', house), await resident(github, 'Zoé', house)];
  await theo.repository.save('plan', plan('Avant')); await theo.sync(); await lea.sync(); await zoe.sync();
  assert.deepEqual(theo.repository.residents().map(({ name }) => name), ['Léa', 'Théo', 'Zoé']);
  assert.equal(theo.repository.isManager(), true);
  assert.equal(lea.repository.isManager(), false);

  await theo.expel('Léa');
  await theo.repository.save('plan', plan('Après')); await theo.sync();
  await zoe.repository.save('plan', plan('De Zoé')); // written before Zoé hears about the change
  assert.equal(await zoe.sync(), 'synced');
  assert.equal(await lea.sync(), 'synced');
  await theo.sync();
  for (const device of [theo, zoe]) {
    assert.deepEqual(device.menus(), ['Après', 'Avant', 'De Zoé']);
    assert.deepEqual(device.repository.residents().map(({ name }) => name), ['Théo', 'Zoé']);
    assert.equal(device.repository.house().manager, 'Théo');
  }
  assert.equal(lea.moved, null);
  assert.deepEqual(lea.menus(), []);
  assert.equal(theo.api.household.id, zoe.api.household.id);
  assert.notEqual(theo.api.household.key, house.key);
  // Nothing readable with the old key is left, and an old invitation leads nowhere.
  assert.deepEqual(files(github, `foyers/${house.id}/`), [`foyers/${house.id}/suite.json`]);
  const late = await phone(github, 'Léa', house);
  late.api.device = await createDevice();
  late.client.relocate = async (next) => { late.moved = next; await late.api.setHousehold(createHousehold('Seul')); };
  await late.sync();
  assert.equal(late.moved, null);
});

test('a phone switched off during several removals catches up', async () => {
  const github = new FakeGitHub();
  const house = createHousehold('Coloc');
  const [theo, lea, sam, zoe] = [await resident(github, 'Théo', house), await resident(github, 'Léa', house), await resident(github, 'Sam', house), await resident(github, 'Zoé', house)];
  await theo.sync(); await zoe.sync();
  zoe.offline = true;
  await zoe.repository.save('plan', plan('Hors ligne'));
  await theo.expel('Léa'); await theo.expel('Sam');
  zoe.offline = false;
  assert.equal(await zoe.sync(), 'synced');
  await theo.sync();
  assert.deepEqual(theo.menus(), ['Hors ligne']);
  assert.equal(zoe.api.household.id, theo.api.household.id);
  await lea.sync(); await sam.sync();
  assert.equal(lea.moved, null); assert.equal(sam.moved, null);
});

test('someone who does not manage the household cannot lead the others elsewhere', async () => {
  const github = new FakeGitHub();
  const house = createHousehold('Coloc');
  const [theo, lea, zoe] = [await resident(github, 'Théo', house), await resident(github, 'Léa', house), await resident(github, 'Zoé', house)];
  await theo.sync(); await lea.sync(); await zoe.sync();
  await lea.expel('Théo');
  await zoe.sync();
  assert.equal(zoe.moved, null);
  assert.notEqual(zoe.api.household.id, lea.api.household.id);
});

test('a removal succeeds while others are writing', async () => {
  const github = new FakeGitHub();
  const house = createHousehold('Coloc');
  const [theo, , zoe] = [await resident(github, 'Théo', house), await resident(github, 'Léa', house), await resident(github, 'Zoé', house)];
  await theo.sync(); await zoe.sync();
  for (let i = 0; i < 5; i += 1) await zoe.repository.save('plan', plan(`Zoé ${i}`));
  await Promise.all([theo.expel('Léa'), zoe.sync()]);
  await zoe.sync(); await theo.sync();
  assert.equal(theo.menus().length, 5);
  assert.deepEqual(zoe.menus(), theo.menus());
});

test('a shopping list is emptied in one go, for everyone, and can come back', async () => {
  const github = new FakeGitHub();
  const [theo, lea] = [await phone(github, 'Théo'), await phone(github, 'Léa')];
  const soup = recipe('Soupe', { ingredients: ['carotte', 'navet', 'oignon'].map((ingredientId) => ({ ingredientId, quantity: 1, unit: 'kg' })) });
  await theo.repository.saveRecipe(soup);
  const menu = plan('Semaine', soup.id);
  await theo.repository.save('plan', menu);
  await theo.repository.save('item', new ShoppingItem({ planId: menu.id, label: 'Pain' }));
  const list = (device) => device.repository.shoppingList(device.repository.get('plan', menu.id));
  const labels = (device) => list(device).groups[0].lines.map(({ label }) => label);
  await theo.repository.toggleItem(list(theo).groups[0].lines[0], menu.id);
  assert.deepEqual(labels(theo), ['navet', 'oignon', 'carotte']);
  await theo.sync(); await lea.sync();
  assert.deepEqual(labels(lea), ['navet', 'oignon', 'carotte']);
  await lea.repository.clearShopping(lea.repository.get('plan', menu.id)); await lea.sync(); await theo.sync();
  assert.equal(list(theo).total, 0);
  assert.equal(theo.repository.plans().length, 1);
  await theo.repository.restoreShopping(theo.repository.get('plan', menu.id)); await theo.sync(); await lea.sync();
  assert.deepEqual(labels(lea), ['carotte', 'navet', 'oignon']);
  assert.equal(list(lea).total, 3);
});

test('invitations', () => {
  const code = writeInvitation(good);
  assert.deepEqual(readInvitation(code), { ...good, household: null });
  assert.deepEqual(readInvitation(`Rejoins : https://a.b/#${writeInvitation({ ...good, household: home })}. À demain`), { ...good, household: home });
  assert.equal(readInvitation(writeInvitation({ ...good, household: { ...home, key: 'abc' } })), null);
  assert.deepEqual(readInvitation(`Rejoins-nous : https://theo.github.io/nos-recettes/#${code} !`), { ...good, household: null });
  assert.equal(readInvitation('bonjour'), null);
  assert.equal(readInvitation('NR1-abc'), null);
});
