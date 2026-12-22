import { GitHubStore } from './data/GitHubStore.js';
import { createHousehold } from './data/household.js';
import { createDevice } from './data/relay.js';
import { readInvitation, writeInvitation } from './data/invitation.js';
import { LocalStore, MemoryStore } from './data/LocalStore.js';
import { Repository } from './data/Repository.js';
import { SyncClient } from './data/SyncClient.js';
import { House, Resident } from './domain/Household.js';
import { MENU_KINDS } from './domain/records.js';
import { fold } from './domain/text.js';
import { h, icon } from './ui/dom.js';
import { plate } from './ui/plate.js';
import { recipesView, recipeView } from './ui/views/recipes.js';
import { collectionsView, collectionView } from './ui/views/collections.js';
import { recipeFormView } from './ui/views/recipeForm.js';
import { addView } from './ui/views/add.js';
import { MenuDraft, menuView } from './ui/views/menu.js';
import { shoppingView } from './ui/views/shopping.js';
import { joinView, settingsView } from './ui/views/settings.js';

const TABS = { recettes: ['Recettes', 'book'], menu: ['Menu', 'menu'], courses: ['Courses', 'cart'], reglages: ['Réglages', 'gear'] };
const ROUTES = [
  [/^recette-(.+)$/, recipeView], [/^modifier-(.+)$/, recipeFormView], [/^nouvelle$/, recipeFormView], [/^ajouter$/, addView],
  [/^catalogues$/, collectionsView], [/^catalogue-(.+)$/, collectionView], [/^menu$/, menuView], [/^courses$/, shoppingView], [/^reglages$/, settingsView], [/^/, recipesView],
];
const SYNC_EVERY = 60_000;
const SYNC_AFTER_CHANGE = 2_500; // groups several ticks into one commit
const PHOTO_CACHE = 'nos-recettes-photos';

/** Small conveniences of this phone only: drafts and last choices. */
class Preferences {
  constructor(prefix) { this.prefix = prefix; this.memory = new Map(); }
  get(key) { try { return JSON.parse(localStorage.getItem(this.prefix + key)) ?? this.memory.get(key); } catch { return this.memory.get(key); } }
  set(key, value) { this.memory.set(key, value); try { localStorage.setItem(this.prefix + key, JSON.stringify(value)); } catch { /* kept in memory */ } }
  remove(key) { this.memory.delete(key); try { localStorage.removeItem(this.prefix + key); } catch { /* nothing to do */ } }
  clear() { this.memory.clear(); try { for (const key of Object.keys(localStorage)) if (key.startsWith(this.prefix)) localStorage.removeItem(key); } catch { /* nothing to do */ } }
}

export class App {
  state = {};
  member = null;
  households = []; // every household this phone knows; the one in use is api.household
  #photos = new Map(); // photo id -> address usable by the page
  #loading = new Map();
  #draft = null;
  #sharedLink = '';
  #view = null;

  constructor({ demo = false } = {}) {
    this.demo = demo;
    this.preferences = new Preferences(demo ? 'demo:' : 'app:');
    this.api = new GitHubStore();
    this.main = document.getElementById('view');
    this.header = document.getElementById('header');
    this.tabs = document.getElementById('tabs');
    this.fail = (error) => { console.error(error); this.toast(error.message || 'Une erreur est survenue.'); };
  }

  // ---- Start ----
  async start(seed) {
    const store = this.demo ? new MemoryStore() : await LocalStore.open();
    this.repository = new Repository(store, () => this.member?.name ?? '');
    await seed?.(this);
    await this.repository.load();
    for (const photo of await store.pendingPhotos()) this.#rememberPhoto(photo.id, new Blob([photo.bytes], { type: photo.type }));
    this.planner = new MenuDraft(this);
    this.repository.addEventListener('change', () => this.#view?.update?.());
    addEventListener('hashchange', () => {
      const invitation = this.demo ? null : readInvitation(location.hash);
      if (invitation && !this.member) { this.#showJoin(); return; }
      this.#forgetInvitationLink();
      this.render();
      if (invitation) this.#receive(invitation);
    });
    if (this.demo) { this.render(); return; }

    this.#readSharedLink();
    this.sync = new SyncClient(this.repository, this.api);
    this.sync.relocate = (next) => this.#relocate(next);
    this.sync.addEventListener('status', () => { this.#onStatus(); if (this.sync.status === 'synced') this.sync.exclusive(() => this.#introduce()).catch(this.fail); });
    this.sync.addEventListener('news', ({ recipes }) => this.toast(recipes.length === 1 ? `${recipes[0].createdBy} a ajouté « ${recipes[0].data.title} ».` : `${recipes.length} nouvelles recettes ajoutées par les autres.`));
    this.sync.addEventListener('conflict', ({ title }) => this.toast(`« ${title} » a été modifiée ailleurs entre-temps. Les deux versions sont gardées.`));
    let timer;
    this.repository.addEventListener('write', () => { clearTimeout(timer); timer = setTimeout(() => this.#synchronise(), SYNC_AFTER_CHANGE); });
    addEventListener('online', () => this.#synchronise());
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' || this.repository.dirtyRecords().length) this.#synchronise(); });
    setInterval(() => { if (document.visibilityState === 'visible') this.#synchronise(); }, SYNC_EVERY);
    this.#registerWorker();
    navigator.storage?.persist?.();

    await this.api.attach(store);
    this.member = (await store.getMeta('member')) ?? null;
    this.lastVisit = (await store.getMeta('lastVisit')) ?? new Date().toISOString();
    if (!this.member || !this.api.access) { this.#showJoin(); return; }
    const invitation = readInvitation(location.hash);
    this.#forgetInvitationLink();
    await store.setMeta('lastVisit', new Date().toISOString());
    await this.#prepareHousehold();
    this.render();
    this.#synchronise();
    if (invitation) this.#receive(invitation);
  }

  #synchronise() { return this.member && this.api.access && this.api.household ? this.sync.sync() : null; }

  /** @param {{repo: string, token: string, household: object|null}} invitation */
  async join(name, { household, ...access }) {
    const member = { name: String(name).trim().replace(/\s+/g, ' ').slice(0, 40) };
    if (!member.name) throw new Error('Indique ton prénom.');
    const { store } = this.repository;
    const previous = this.api.access?.repo;
    await this.api.connect(access);
    if (previous && previous !== access.repo) { // another shared space: start from an empty phone
      const kept = this.api.access;
      await store.clear();
      await store.setMeta('access', kept);
      await store.setMeta('member', member);
      if (household) { await store.setMeta('households', [household]); await store.setMeta('household', household); }
      location.replace('./');
      return;
    }
    this.member = member;
    await store.setMeta('member', member);
    this.lastVisit = new Date().toISOString();
    this.#forgetInvitationLink();
    await this.#prepareHousehold(household);
    this.render();
    await this.#synchronise();
    if (household && household.id !== this.api.household.id) await this.useHousehold(household);
  }

  // ---- Household ----
  /** Everyone starts with a household of their own, so menus are private from the first one. */
  async #prepareHousehold(invited) {
    const { store } = this.repository;
    this.households = (await store.getMeta('households')) ?? [];
    if (!this.api.device) { this.api.device = await createDevice(); await store.setMeta('device', this.api.device); }
    if (this.api.household) return;
    const household = invited ?? createHousehold(`Foyer de ${this.member.name}`);
    // The first version showed menus to everyone: keep the ones made by this person, forget the others.
    const mine = new Set(this.repository.all('plan').map((plan) => plan.id).filter((id) => fold(this.repository.record('plan', id).createdBy) === fold(this.member.name)));
    await this.repository.resetHousehold((record) => !record.deleted && mine.has(record.kind === 'plan' ? record.id : record.data.planId));
    await this.#remember(household);
    await this.api.setHousehold(household);
  }

  async #remember(household, replacedId = household.id) {
    this.households = [...this.households.filter(({ id }) => id !== household.id && id !== replacedId), household];
    await this.repository.store.setMeta('households', this.households);
  }

  /** Opens another household. The menus of the previous one stay there, and can be opened again later. */
  async useHousehold(household) {
    if (household.id === this.api.household.id) return;
    await this.sync.sync();
    if (this.repository.dirtyRecords().some((record) => MENU_KINDS.includes(record.kind))) throw new Error('Des changements de ton foyer actuel attendent encore du réseau. Réessaie dans un instant.');
    await this.sync.exclusive(async () => {
      await this.#remember(household);
      await this.repository.resetHousehold();
      await this.api.setHousehold(household);
    });
    this.planner.set(null);
    this.state.planId = null;
    this.render();
    await this.#synchronise();
    this.toast(`Tu utilises maintenant « ${household.name} ».`);
  }

  async createHousehold(name) {
    const household = createHousehold(name);
    await this.useHousehold(household);
    await this.manageHousehold(household.name);
  }

  /** Makes this person the manager of the household, or changes its name. */
  async manageHousehold(name = this.api.household.name) {
    const house = new House({ manager: this.member.name, name });
    await this.repository.save('house', house);
    await this.#rename(house.name);
  }

  async #rename(name) {
    if (name === this.api.household.name) return;
    const household = { ...this.api.household, name };
    await this.api.renameHousehold(name);
    this.households = this.households.map((entry) => (entry.id === household.id ? household : entry));
    await this.repository.store.setMeta('households', this.households);
  }

  /** Signs this phone in the list of the household, and takes over a name changed by someone else. */
  async #introduce() {
    const { device, household } = this.api;
    const house = this.repository.house();
    if (house) await this.#rename(house.name);
    else if (fold(household.name) === fold(`Foyer de ${this.member.name}`)) await this.repository.save('house', new House({ manager: this.member.name, name: household.name }));
    if (this.repository.get('resident', device.id)?.name !== this.member.name) await this.repository.save('resident', new Resident({ id: device.id, name: this.member.name, publicKey: device.publicKey }));
  }

  /** Removes a person: the household gets a new key, passed on to everyone else. */
  async removeResident(person) {
    if (!this.repository.isManager()) throw new Error('Seule la personne qui gère le foyer peut retirer quelqu\'un.');
    await this.sync.sync();
    if (this.sync.status !== 'synced') throw new Error('Il faut du réseau pour retirer quelqu\'un. Réessaie dans un instant.');
    await this.sync.exclusive(async () => {
      const old = this.api.household;
      await this.#open(await this.api.replaceHousehold(person.devices), old.id);
    });
    this.render();
    await this.#synchronise();
  }

  /** Same menus under a new key: only what was not sent yet has to be kept. */
  async #open(next, replacedId) {
    await this.#remember(next, replacedId);
    await this.repository.resetHousehold((record) => record.dirty && MENU_KINDS.includes(record.kind));
    await this.api.setHousehold(next);
  }

  /** Called during a synchronisation, when the household in use was moved by its manager. */
  async #relocate(next) {
    const old = this.api.household;
    if (next) { await this.#open(next, old.id); return; }
    const other = this.households.filter(({ id }) => id !== old.id).at(-1) ?? createHousehold(`Foyer de ${this.member.name}`);
    await this.#remember(other, old.id);
    await this.repository.resetHousehold();
    await this.api.setHousehold(other);
    this.planner.set(null);
    this.state.planId = null;
    this.render();
    this.toast(`Tu n'as plus accès à « ${old.name} ». Tu utilises maintenant « ${other.name} ».`);
  }

  /** Joins the household of an invitation, from a link or from the settings. */
  async joinHousehold({ repo, household }) {
    if (repo !== this.api.access.repo) throw new Error("Cette invitation vient d'un autre groupe de recettes.");
    if (!household) throw new Error("Cette invitation donne accès aux recettes, pas à un foyer. Demande « Copier l'invitation du foyer ».");
    if (household.id === this.api.household.id) { this.toast('Tu fais déjà partie de ce foyer.'); return; }
    if (await this.confirm(`Rejoindre « ${household.name} » ?`, `Tu verras ses menus et ses courses à la place de ceux de « ${this.api.household.name} », qui resteront disponibles dans les réglages.`, 'Rejoindre')) await this.useHousehold(household);
  }

  #receive(invitation) { if (invitation.household) this.joinHousehold(invitation).catch(this.fail); }

  /** The name signs new recipes, and decides which ones can be corrected. */
  async rename(name) {
    const member = { name: String(name).trim().replace(/\s+/g, ' ').slice(0, 40) };
    if (!member.name) throw new Error('Indique ton prénom.');
    const manager = this.repository.isManager();
    this.member = member;
    await this.repository.store.setMeta('member', member);
    if (manager) await this.manageHousehold();
    await this.sync.exclusive(() => this.#introduce());
  }

  invitationLink(household = null) { return `${location.origin}${location.pathname}#${writeInvitation({ ...this.api.access, household })}`; }
  /** The code must not stay visible in the address bar or in the history. */
  #forgetInvitationLink() { if (readInvitation(location.hash)) history.replaceState(null, '', '#recettes'); }

  async leave() {
    await this.repository.store.clear();
    this.preferences.clear();
    await globalThis.caches?.delete(PHOTO_CACHE);
    location.replace('./');
  }

  #showJoin(message) {
    this.#view = null;
    document.body.classList.add('joining');
    this.main.replaceChildren(joinView(this, message, readInvitation(location.hash)));
  }

  #onStatus() {
    const { status } = this.sync;
    const button = document.getElementById('sync');
    if (button) { button.dataset.status = status; button.setAttribute('aria-label', { offline: 'Hors ligne, réessayer', syncing: 'Mise à jour en cours', error: 'Problème de mise à jour, réessayer' }[status] ?? 'Recettes à jour, vérifier'); }
    if (status === 'signed-out') this.#showJoin(this.sync.message);
    else if (status !== 'syncing' && this.#view?.tab === 'reglages') this.#view.update();
  }

  // ---- Links shared from another app (Android) ----
  #readSharedLink() {
    const query = new URLSearchParams(location.search);
    if (!query.size) return;
    this.#sharedLink = /https?:\/\/\S+/.exec([query.get('url'), query.get('text'), query.get('title')].filter(Boolean).join(' '))?.[0] ?? '';
    history.replaceState(null, '', `./${this.#sharedLink ? '#ajouter' : location.hash}`);
  }
  takeSharedLink() { const link = this.#sharedLink; this.#sharedLink = ''; return link; }
  setDraft(draft) { this.#draft = draft; }
  takeDraft() { const draft = this.#draft; this.#draft = null; return draft; }

  // ---- Updates of the app itself ----
  async #registerWorker() {
    if (!('serviceWorker' in navigator)) return;
    const hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) location.reload(); });
    try {
      const registration = await navigator.serviceWorker.register('./sw.js');
      const offer = () => { if (registration.waiting && navigator.serviceWorker.controller) this.toast("Une nouvelle version de l'app est prête.", 'Installer', () => registration.waiting?.postMessage('update')); };
      offer();
      registration.addEventListener('updatefound', () => registration.installing?.addEventListener('statechange', offer));
      setInterval(() => registration.update().catch(() => {}), 3600_000);
    } catch (error) { console.warn('Offline mode unavailable', error); }
  }

  // ---- Navigation ----
  navigate(hash, replace = false) {
    if (replace) { history.replaceState(null, '', hash); this.render(); } else if (location.hash === hash) this.render(); else location.hash = hash;
  }

  render() {
    if (!this.demo && !this.member) return;
    document.body.classList.remove('joining');
    const path = decodeURIComponent(location.hash.slice(1));
    const [pattern, view] = ROUTES.find(([regex]) => regex.test(path));
    this.#view = view(this, pattern.exec(path)[1]);
    const { title, back, action, header, node, tab } = this.#view;
    document.title = title ? `${title} – Nos recettes` : 'Nos recettes';
    this.header.replaceChildren(h('div', { class: 'bar' },
      back && h('a', { class: 'round', href: back, 'aria-label': 'Retour' }, icon('back')),
      title ? h('h1', null, title) : h('span', { class: 'grow' }),
      !this.demo && h('button', { type: 'button', id: 'sync', class: 'round', 'data-status': this.sync.status, 'aria-label': 'Vérifier les nouveautés', onclick: () => this.#synchronise() }, icon('sync')),
      action), ...(header ? [header] : []));
    this.tabs.replaceChildren(...Object.entries(TABS).map(([key, [label, name]]) => h('a', { href: `#${key}`, 'aria-current': key === tab ? 'page' : null }, icon(name), label)));
    this.main.replaceChildren(node);
    scrollTo(0, 0);
  }

  /** Asks first, then deletes a menu with its shopping list. Returns whether it was deleted. */
  async deletePlan(plan) {
    if (!await this.confirm(`Supprimer « ${plan.name} » ?`, 'Le menu et sa liste de courses disparaîtront pour tout ton foyer. Ses recettes ne compteront plus dans les 3 dernières semaines.', 'Supprimer', true)) return false;
    await this.repository.removePlan(plan);
    if (this.state.planId === plan.id) this.state.planId = null;
    this.toast('Menu supprimé.');
    return true;
  }

  /** Asks first, then deletes a catalogue. Returns whether it was deleted. */
  async deleteCollection(collection) {
    if (!await this.confirm(`Supprimer « ${collection.name} » ?`, 'Le catalogue disparaîtra pour tout ton foyer. Ses recettes restent dans l\'app.', 'Supprimer', true)) return false;
    await this.repository.remove('collection', collection.id);
    this.toast('Catalogue supprimé.');
    return true;
  }

  // ---- Pictures ----
  isNew(record) { return Boolean(this.lastVisit && record && record.createdBy !== this.member?.name && record.createdAt > this.lastVisit); }

  #rememberPhoto(id, blob) {
    const url = URL.createObjectURL(blob);
    this.#photos.set(id, url);
    return url;
  }

  /** Address of a photo: from this phone when possible, otherwise downloaded once and kept. */
  photoUrl(id) {
    if (this.#photos.has(id)) return Promise.resolve(this.#photos.get(id));
    if (!this.#loading.has(id)) this.#loading.set(id, this.photoBlob(id).then((blob) => this.#rememberPhoto(id, blob)).finally(() => this.#loading.delete(id)));
    return this.#loading.get(id);
  }

  async photoBlob(id) {
    if (this.#photos.has(id)) return (await fetch(this.#photos.get(id))).blob();
    const cache = await globalThis.caches?.open(PHOTO_CACHE).catch(() => null);
    const key = new URL(`photo-cache/${id}`, location.href).href;
    const kept = await cache?.match(key);
    if (kept) return kept.blob();
    const blob = await this.api.getPhoto(id);
    await cache?.put(key, new Response(blob, { headers: { 'content-type': 'image/jpeg' } })).catch(() => {});
    return blob;
  }

  async addPhoto(id, blob) {
    this.#rememberPhoto(id, blob);
    await this.repository.store.putPhoto(id, blob);
  }

  /** The recipe's photo, or its drawn plate while waiting and when there is none. */
  picture(recipe, large = false) {
    const drawing = plate(recipe, (id) => this.repository.get('ingredient', id));
    if (!recipe.photoId) return drawing;
    const show = (url) => {
      const image = h('img', { class: 'photo', src: url, alt: large ? recipe.title : '', decoding: 'async' });
      image.addEventListener('error', () => image.replaceWith(drawing), { once: true });
      return image;
    };
    const known = this.#photos.get(recipe.photoId);
    if (known) return show(known);
    const load = () => this.photoUrl(recipe.photoId).then((url) => drawing.replaceWith(show(url))).catch(() => { /* the plate stays */ });
    if (large) load(); else { this.#visible.set(drawing, load); this.#observer.observe(drawing); }
    return drawing;
  }

  // Photos of a long list are only fetched when they come near the screen.
  #visible = new WeakMap();
  #observer = new IntersectionObserver((entries) => entries.forEach(({ isIntersecting, target }) => {
    if (!isIntersecting) return;
    this.#observer.unobserve(target);
    this.#visible.get(target)?.();
  }), { rootMargin: '400px' });

  // ---- Messages ----
  toast(message, label, action) {
    clearTimeout(this.toastTimer);
    const box = document.getElementById('toast');
    const close = () => box.replaceChildren();
    box.replaceChildren(h('div', null, h('span', null, message),
      label && h('button', { type: 'button', onclick: () => { close(); if (typeof action === 'string') this.navigate(action); else action(); } }, label)));
    this.toastTimer = setTimeout(close, label ? 9000 : 5000);
  }

  confirm(title, text, action, danger = false) {
    return new Promise((resolve) => {
      const dialog = h('dialog', { 'aria-labelledby': 'dialog-title', onclose: () => { resolve(dialog.returnValue === 'yes'); dialog.remove(); } },
        h('h2', { id: 'dialog-title' }, title), h('p', null, text),
        h('div', { class: 'buttons' }, h('button', { type: 'button', class: 'button', onclick: () => dialog.close('no') }, 'Annuler'), h('button', { type: 'button', class: danger ? 'button danger' : 'button primary', onclick: () => dialog.close('yes') }, action)));
      document.body.append(dialog);
      dialog.showModal();
    });
  }

  async copy(text, message) {
    try { await navigator.clipboard.writeText(text); this.toast(message); } catch {
      const area = h('textarea', { rows: 10, readonly: true, 'aria-label': 'Texte à copier' }, text);
      const dialog = h('dialog', { onclose: () => dialog.remove() }, h('h2', null, 'Copie ce texte'), area, h('div', { class: 'buttons' }, h('button', { type: 'button', class: 'button primary', onclick: () => dialog.close() }, 'Fermer')));
      document.body.append(dialog); dialog.showModal(); area.select();
    }
  }
}
