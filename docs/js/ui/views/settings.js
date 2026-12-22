import { h, fill, busy, field } from '../dom.js';
import { AISLES } from '../../domain/catalog.js';
import { Ingredient } from '../../domain/Ingredient.js';
import { exportRecipes } from '../../domain/recipeFormat.js';
import { fold, localDate } from '../../domain/text.js';
import { isRepo, readInvitation, writeInvitation } from '../../data/invitation.js';
import { blobToDataUrl } from '../photos.js';

export function settingsView(app) {
  const status = h('div');
  const aisles = h('div');

  function update() {
    const pending = app.repository.dirtyRecords().length;
    const rejected = app.repository.rejectedRecords();
    const time = app.sync?.lastSync ? new Intl.DateTimeFormat('fr-BE', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'long' }).format(app.sync.lastSync) : null;
    fill(status,
      h('p', null, { offline: 'Pas de réseau. Tes changements partiront dès que possible.', error: app.sync?.message, syncing: 'Mise à jour en cours…' }[app.sync?.status] ?? (time ? `À jour, dernière vérification le ${time}.` : 'Pas encore synchronisé.')),
      pending > 0 && h('p', null, `${pending} changement${pending > 1 ? 's' : ''} à envoyer.`),
      rejected.length > 0 && h('div', { class: 'warning' }, h('p', null, "Ces éléments n'ont pas été acceptés par le serveur :"), h('ul', null, rejected.map((record) => h('li', null, `${record.data.title ?? record.data.name ?? record.id} : ${record.error}`)))),
    );
  }

  function drawAisles() {
    const list = app.repository.all('ingredient').sort((a, b) => a.name.localeCompare(b.name, 'fr'));
    aisles.replaceChildren(h('ul', { class: 'aisles' }, list.map((ingredient) => h('li', null, h('span', null, ingredient.name),
      h('select', { id: `rayon-${ingredient.id}`, 'aria-label': `Rayon de ${ingredient.name}`, onchange: (event) => {
        const value = event.target.value;
        app.repository.save('ingredient', new Ingredient({ ...ingredient, aisle: value === 'staples' ? ingredient.aisle : value, staple: value === 'staples', meat: ingredient.meat || value === 'meat' || value === 'fish' })).catch(app.fail);
      } }, Object.entries({ ...AISLES, staples: 'Placard (à vérifier)' }).map(([value, label]) => h('option', { value, selected: ingredient.staple ? value === 'staples' : value === ingredient.aisle }, label)))))));
  }

  async function download() {
    const recipes = app.repository.recipes();
    const photos = new Map();
    for (const recipe of recipes.filter((entry) => entry.photoId)) {
      try { photos.set(recipe.id, await blobToDataUrl(await app.photoBlob(recipe.photoId))); } catch { /* photo unavailable offline */ }
    }
    const missing = recipes.filter((recipe) => recipe.photoId && !photos.has(recipe.id)).length;
    const content = JSON.stringify(exportRecipes(recipes, (id) => app.repository.get('ingredient', id), (recipe) => photos.get(recipe.id)), null, 1);
    const link = h('a', { href: URL.createObjectURL(new Blob([content], { type: 'application/json' })), download: `nos-recettes-${localDate()}.json` });
    document.body.append(link); link.click(); link.remove();
    app.toast(missing ? `Copie téléchargée, sans ${missing} photo${missing > 1 ? 's' : ''} indisponible${missing > 1 ? 's' : ''}.` : 'Copie téléchargée.');
  }

  const household = app.demo ? null : householdSection(app);
  // Redrawn when someone joins, but not while a form of the section is open.
  const refresh = () => { update(); if (household && !household.node.querySelector('details[open]')) household.draw(); };
  update();
  const authors = [...new Set(app.repository.recipes().map((recipe) => app.repository.record('recipe', recipe.id).createdBy).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
  const name = h('input', { id: 'member-name', type: 'text', maxlength: 40, autocomplete: 'given-name', value: app.member.name });
  const node = h('div', { class: 'settings' },
    !app.demo && [
      h('section', null, h('h2', null, 'Synchronisation'), status, h('button', { type: 'button', class: 'button', onclick: busy(() => app.sync.sync(), app.fail) }, 'Vérifier maintenant')),
      household.node,
      h('section', null, h('h2', null, 'Inviter un autre foyer'), h('p', null, 'Pour partager les recettes, sans tes menus. Envoie ce lien seulement à des personnes de confiance.'),
        h('button', { type: 'button', class: 'button', onclick: () => app.copy(`Rejoins nos recettes : ${app.invitationLink()}`, 'Invitation aux recettes copiée.') }, "Copier l'invitation aux recettes"),
        authors.length > 0 && h('p', { class: 'hint' }, `Recettes ajoutées par : ${authors.join(', ')}.`)),
      h('section', null, h('h2', null, 'Copie de sauvegarde'), h('p', null, "Un fichier avec toutes les recettes et leurs photos, que l'app peut relire depuis « Ajouter »."), h('button', { type: 'button', class: 'button', onclick: busy(download, app.fail) }, 'Télécharger une copie')),
    ],
    app.demo && h('section', null, h('h2', null, 'Dans la vraie app'), h('p', null, "Cet écran montre aussi la synchronisation, le foyer, les invitations et la copie de sauvegarde.")),
    h('section', null, h('details', { ontoggle: (event) => { if (event.target.open) drawAisles(); } }, h('summary', null, h('strong', null, 'Rayons des ingrédients')), h('p', { class: 'hint' }, "Le rayon choisi vaut pour tout le monde et range la liste de courses."), aisles)),
    !app.demo && h('section', null, h('h2', null, 'Ce téléphone'), field('Ton prénom', name, 'Tu peux corriger les recettes ajoutées sous ce prénom.'),
      h('button', { type: 'button', class: 'button', onclick: busy(async () => { await app.rename(name.value); app.toast('Prénom enregistré.'); }, app.fail) }, 'Enregistrer le prénom'), h('button', { type: 'button', class: 'button danger', onclick: busy(async () => {
      const pending = app.repository.dirtyRecords().length;
      if (!await app.confirm('Se déconnecter ?', pending ? `${pending} changement(s) pas encore envoyés seront perdus.` : "Copie d'abord l'invitation de ton foyer : sans elle, personne ne peut retrouver ses menus. Les recettes restent en ligne.", 'Se déconnecter', true)) return;
      await app.leave();
    }, app.fail) }, 'Se déconnecter')));
  return { title: 'Réglages', tab: 'reglages', node, update: refresh };
}

/** Menus, shopping lists and history belong to a household; nobody else can read them. */
function householdSection(app) {
  const node = h('section');
  const draw = () => fill(node, householdContent(app));
  draw();
  return { node, draw };
}

function householdContent(app) {
  const { repository } = app;
  const { household } = app.api;
  const house = repository.house();
  const manages = repository.isManager();
  const code = h('input', { id: 'household-code', type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', placeholder: 'Lien ou code reçu' });
  const name = h('input', { id: 'household-name', type: 'text', maxlength: 40, autocomplete: 'off', placeholder: 'Coloc rue Haute' });
  const title = h('input', { id: 'household-title', type: 'text', maxlength: 40, autocomplete: 'off', value: household.name });
  const join = () => {
    const invitation = readInvitation(code.value);
    if (!invitation) throw new Error("Colle l'invitation complète reçue de ton foyer.");
    return app.joinHousehold(invitation);
  };
  const remove = (person) => busy(async () => {
    if (!await app.confirm(`Retirer ${person.name} du foyer ?`, `${person.name} ne verra plus les nouveaux menus ni les courses, mais garde l'accès aux recettes. Les anciennes invitations du foyer ne marcheront plus.`, 'Retirer', true)) return;
    await app.removeResident(person);
    app.toast(`${person.name} ne fait plus partie du foyer. Copie la nouvelle invitation pour la garder.`);
  }, app.fail);
  const isMe = (person) => person.devices.includes(app.api.device?.id);
  return [h('h2', null, household.name),
    h('p', null, 'Les menus, les courses et l\'historique sont chiffrés : seules les personnes de ton foyer peuvent les lire.'),
    h('ul', { class: 'members' }, repository.residents().map((person) => h('li', null,
      h('span', null, person.name, h('small', null, [isMe(person) && ' toi', house && fold(house.manager) === fold(person.name) && ' gère le foyer', person.devices.length > 1 && ` ${person.devices.length} appareils`].filter(Boolean).join(','))),
      manages && !isMe(person) && fold(person.name) !== fold(app.member.name) && h('button', { type: 'button', class: 'button danger', onclick: remove(person) }, 'Retirer')))),
    h('p', { class: 'hint' }, 'Une personne apparaît ici quand elle a ouvert la dernière version de l\'app.'),
    !house && h('button', { type: 'button', class: 'button', onclick: busy(() => app.manageHousehold(), app.fail) }, 'Gérer ce foyer'),
    h('button', { type: 'button', class: 'button primary', onclick: () => app.copy(`Rejoins notre foyer dans Nos recettes : ${app.invitationLink(household)}`, 'Invitation du foyer copiée.') }, "Copier l'invitation du foyer"),
    h('p', { class: 'hint' }, "Garde aussi ce lien pour toi : il permet de retrouver tes menus sur un nouveau téléphone."),
    app.households.length > 1 && field('Foyer utilisé', h('select', { id: 'household', onchange: async (event) => {
      try { await app.useHousehold(app.households.find(({ id }) => id === event.target.value)); } catch (error) { app.fail(error); app.render(); }
    } }, app.households.map((entry) => h('option', { value: entry.id, selected: entry.id === household.id }, entry.name)))),
    manages && h('details', null, h('summary', null, h('strong', null, 'Renommer le foyer')), h('div', { class: 'form' }, field('Nom du foyer', title),
      h('button', { type: 'button', class: 'button', onclick: busy(async () => { if (!title.value.trim()) throw new Error('Donne un nom au foyer.'); await app.manageHousehold(title.value); app.toast('Foyer renommé.'); app.render(); }, app.fail) }, 'Enregistrer le nom'))),
    h('details', null, h('summary', null, h('strong', null, 'Rejoindre ou créer un foyer')), h('div', { class: 'form' },
      field("Invitation d'un foyer", code), h('button', { type: 'button', class: 'button', onclick: busy(join, app.fail) }, 'Rejoindre ce foyer'),
      field("Nom d'un nouveau foyer", name), h('button', { type: 'button', class: 'button', onclick: busy(async () => { if (!name.value.trim()) throw new Error('Donne un nom au foyer.'); await app.createHousehold(name.value); }, app.fail) }, 'Créer ce foyer')))];
}

const isIphone = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
const isInstalled = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

/** First screen. `invitation` comes from the link that was opened, when there is one. */
export function joinView(app, message, invitation) {
  const name = h('input', { id: 'name', type: 'text', maxlength: 40, autocomplete: 'given-name', value: app.member?.name ?? '' });
  const code = h('input', { id: 'code', type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', placeholder: 'Lien ou code reçu', value: invitation ? writeInvitation(invitation) : '' });
  const repo = h('input', { id: 'repo', type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', placeholder: 'mon-compte/nos-recettes-donnees' });
  const token = h('input', { id: 'token', type: 'password', autocomplete: 'off', placeholder: 'github_pat_…' });
  const error = h('p', { class: 'errors', role: 'alert' }, message ?? '');
  const owner = h('details', { class: 'owner' }, h('summary', null, "Je crée l'espace partagé"), h('div', { class: 'form' },
    field('Dépôt privé des recettes', repo), field('Jeton GitHub', token, "Limité à ce dépôt, avec le droit « Contents : Read and write ».")));
  const button = h('button', { class: 'button primary wide' }, 'Rejoindre');

  const access = () => {
    if (owner.open && (repo.value.trim() || token.value.trim())) {
      const address = repo.value.trim().replace(/^https:\/\/github\.com\//, '').replace(/(\.git)?\/?$/, '');
      if (!isRepo(address)) throw new Error('Écris le dépôt sous la forme compte/nom-du-depot.');
      if (!token.value.trim()) throw new Error('Colle le jeton GitHub.');
      return { repo: address, token: token.value.trim(), household: null };
    }
    const found = readInvitation(code.value);
    if (!found) throw new Error("Colle l'invitation complète : le lien ou le code qui commence par NR1.");
    return found;
  };

  // On iPhone the installed app does not share its memory with Safari: the code has to be pasted there.
  const install = invitation && isIphone() && !isInstalled() && h('div', { class: 'notice' }, h('p', null, h('strong', null, "Pour installer l'app sur ton iPhone :")),
    h('ol', { class: 'howto' }, h('li', null, h('button', { type: 'button', class: 'button', onclick: () => app.copy(writeInvitation(invitation), 'Code copié.') }, 'Copier le code')),
      h('li', null, 'Touche Partager, puis « Sur l\'écran d\'accueil ».'), h('li', null, "Ouvre l'app depuis sa nouvelle icône et colle le code.")),
    invitation.household && h('p', null, "Tu as déjà l'app ? Copie le code, puis colle-le dans Réglages, « Rejoindre ou créer un foyer »."),
    h('p', null, 'Ou continue simplement dans le navigateur :'));

  return h('form', { class: 'join form', onsubmit: async (event) => {
    event.preventDefault();
    button.disabled = true;
    error.textContent = '';
    try { await app.join(name.value, access()); } catch (problem) { error.textContent = problem.message; } finally { button.disabled = false; }
  } }, h('h1', null, 'Nos recettes'), h('p', null, 'Les recettes de la bande, le menu de la semaine et les courses, au même endroit.'),
  invitation?.household && h('p', null, 'Tu rejoins aussi le foyer ', h('strong', null, invitation.household.name), '.'),
  install, field('Ton prénom', name), field('Invitation', code), owner, error, button);
}
