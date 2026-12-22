import { h, fill, busy, field } from '../dom.js';
import { AISLES } from '../../domain/catalog.js';
import { Ingredient } from '../../domain/Ingredient.js';
import { exportRecipes } from '../../domain/recipeFormat.js';
import { localDate } from '../../domain/text.js';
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

  update();
  const authors = [...new Set(app.repository.recipes().map((recipe) => app.repository.record('recipe', recipe.id).createdBy).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
  const node = h('div', { class: 'settings' },
    !app.demo && [
      h('section', null, h('h2', null, 'Synchronisation'), status, h('button', { type: 'button', class: 'button', onclick: busy(() => app.sync.sync(), app.fail) }, 'Vérifier maintenant')),
      h('section', null, h('h2', null, 'Inviter quelqu\'un'), h('p', null, "Ce lien donne accès à toutes les recettes, en lecture et en écriture. Envoie-le seulement à des personnes de confiance."),
        h('button', { type: 'button', class: 'button', onclick: () => app.copy(`Rejoins nos recettes : ${app.invitationLink()}`, 'Invitation copiée.') }, "Copier l'invitation"),
        authors.length > 0 && h('p', { class: 'hint' }, `Recettes ajoutées par : ${authors.join(', ')}.`)),
      h('section', null, h('h2', null, 'Copie de sauvegarde'), h('p', null, "Un fichier avec toutes les recettes et leurs photos, que l'app peut relire depuis « Ajouter »."), h('button', { type: 'button', class: 'button', onclick: busy(download, app.fail) }, 'Télécharger une copie')),
    ],
    app.demo && h('section', null, h('h2', null, 'Dans la vraie app'), h('p', null, "Cet écran montre aussi la synchronisation, le lien d'invitation et la copie de sauvegarde.")),
    h('section', null, h('details', { ontoggle: (event) => { if (event.target.open) drawAisles(); } }, h('summary', null, h('strong', null, 'Rayons des ingrédients')), h('p', { class: 'hint' }, "Le rayon choisi vaut pour tout le monde et range la liste de courses."), aisles)),
    !app.demo && h('section', null, h('h2', null, `Ce téléphone (${app.member.name})`), h('button', { type: 'button', class: 'button danger', onclick: busy(async () => {
      const pending = app.repository.dirtyRecords().length;
      if (!await app.confirm('Se déconnecter ?', pending ? `${pending} changement(s) pas encore envoyés seront perdus.` : "Les recettes restent en ligne. Il faudra l'invitation pour revenir.", 'Se déconnecter')) return;
      await app.leave();
    }, app.fail) }, 'Se déconnecter')));
  return { title: 'Réglages', tab: 'reglages', node, update };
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
    field('Dépôt privé des recettes', repo), field('Jeton GitHub', token, "Limité à ce dépôt, avec le droit « Contents : Read and write ».")));
  const button = h('button', { class: 'button primary wide' }, 'Rejoindre');

  const access = () => {
    if (owner.open && (repo.value.trim() || token.value.trim())) {
      const address = repo.value.trim().replace(/^https:\/\/github\.com\//, '').replace(/(\.git)?\/?$/, '');
      if (!isRepo(address)) throw new Error('Écris le dépôt sous la forme compte/nom-du-depot.');
      if (!token.value.trim()) throw new Error('Colle le jeton GitHub.');
      return { repo: address, token: token.value.trim() };
    }
    const found = readInvitation(code.value);
    if (!found) throw new Error("Colle l'invitation complète : le lien ou le code qui commence par NR1.");
    return found;
  };

  // On iPhone the installed app does not share its memory with Safari: the code has to be pasted there.
  const install = invitation && isIphone() && !isInstalled() && h('div', { class: 'notice' }, h('p', null, h('strong', null, "Pour installer l'app sur ton iPhone :")),
    h('ol', { class: 'howto' }, h('li', null, h('button', { type: 'button', class: 'button', onclick: () => app.copy(writeInvitation(invitation), 'Code copié.') }, 'Copier le code')),
      h('li', null, 'Touche Partager, puis « Sur l\'écran d\'accueil ».'), h('li', null, "Ouvre l'app depuis sa nouvelle icône et colle le code.")),
    h('p', null, 'Ou continue simplement dans Safari :'));

  return h('form', { class: 'join form', onsubmit: async (event) => {
    event.preventDefault();
    button.disabled = true;
    error.textContent = '';
    try { await app.join(name.value, access()); } catch (problem) { error.textContent = problem.message; } finally { button.disabled = false; }
  } }, h('h1', null, 'Nos recettes'), h('p', null, 'Les recettes de la bande, le menu de la semaine et les courses, au même endroit.'),
  install, field('Ton prénom', name), field('Invitation', code), owner, error, button);
}
