import { KIND_ORDER, toEntity } from '../domain/records.js';
import { fold } from '../domain/text.js';
import { ApiError } from './ApiError.js';
import { createHousehold, seal, unseal } from './household.js';
import { HouseholdMoved, readRelay, writeRelay } from './relay.js';
import { isDataPath, isOldMenuPath, isPrivateKind, isPrivatePath, labelOf, pathOf, photoPath, readFile, relayPath, writeFile } from './layout.js';

const API = 'https://api.github.com';
const ID = /^[a-z0-9][a-z0-9:-]{0,160}$/;
const MAX_ATTEMPTS = 6;
const BLOBS_PER_QUERY = 80;

const toBase64 = (bytes) => { let text = ''; for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(text); };
const fromBase64 = (text) => new TextDecoder().decode(Uint8Array.from(atob(text.replace(/\s/g, '')), (char) => char.charCodeAt(0)));

/** Git's identifier of a file, so that our own changes are recognised without downloading them again. */
async function blobSha(text) {
  const content = new TextEncoder().encode(text);
  const header = new TextEncoder().encode(`blob ${content.length}\0`);
  const bytes = new Uint8Array(header.length + content.length);
  bytes.set(header); bytes.set(content, header.length);
  return [...new Uint8Array(await crypto.subtle.digest('SHA-1', bytes))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Same validation as in the forms; keeps only the fields the classes know about. */
function check({ kind, id, data, deleted }) {
  if (!KIND_ORDER.includes(kind) || !ID.test(id)) return { error: 'Élément inconnu.' };
  if (deleted) return { data: {}, references: [] };
  const entity = toEntity(kind, id, data);
  const [error] = entity.validate();
  if (error) return { error };
  return { data: JSON.parse(JSON.stringify(entity)), references: kind === 'recipe' ? entity.ingredients.map((line) => line.ingredientId) : [] };
}

const EMPTY = { layout: 4, commit: null, parent: null, files: {}, oldMenus: [] };

/**
 * Uses a private GitHub repository as the shared database.
 * Each synchronisation is at most one commit. Git refuses a commit that is not based on the latest one,
 * so two phones can never overwrite each other: the slower one reads again and retries.
 */
export class GitHubStore {
  #access = null; // {repo, token, branch}
  #household = null; // {id, name, key}
  #snapshot = { ...EMPTY }; // files: path -> {sha, records}
  #fresh = new Set(); // records found in changed files and not handed over yet

  constructor({ fetcher = (...args) => fetch(...args), pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); }) } = {}) {
    this.fetcher = fetcher;
    this.pause = pause;
  }

  get access() { return this.#access; }
  get household() { return this.#household; }
  device = null; // identity of this phone inside households, see relay.js

  /** Restores what this phone already knows. */
  async attach(store) {
    this.store = store;
    this.#access = (await store.getMeta('access')) ?? null;
    this.#household = (await store.getMeta('household')) ?? null;
    this.device = (await store.getMeta('device')) ?? null;
    const snapshot = await store.getMeta('snapshot');
    if (snapshot?.layout === EMPTY.layout) this.#snapshot = snapshot;
    else if (snapshot) {
      // Made by an earlier version, which did not know every kind of file: compare everything once more.
      this.#snapshot = { ...EMPTY, files: Object.fromEntries(Object.entries(snapshot.files).filter(([, file]) => !file.broken)) };
      await store.setMeta('cursor', null);
    }
  }

  /** Changes whose menus this phone reads and writes. */
  async setHousehold(household) {
    this.#household = household;
    await this.store?.setMeta('household', household);
    const files = Object.fromEntries(Object.entries(this.#snapshot.files).filter(([path]) => !isPrivatePath(path)));
    await this.#keep({ ...this.#snapshot, commit: null, parent: null, files });
  }

  async renameHousehold(name) {
    this.#household = { ...this.#household, name };
    await this.store?.setMeta('household', this.#household);
  }

  async #request(method, path, { body, access = this.#access, accept = 'application/vnd.github+json', cache = 'no-store', allow = [] } = {}) {
    let response;
    try {
      response = await this.fetcher(API + path, {
        method, cache, credentials: 'omit', body: body && JSON.stringify(body), signal: AbortSignal.timeout?.(30_000),
        headers: { accept, authorization: `Bearer ${access.token}`, 'x-github-api-version': '2022-11-28', ...(body ? { 'content-type': 'application/json' } : {}) },
      });
    } catch {
      throw new ApiError(0, 'Pas de connexion. Réessaie quand tu auras du réseau.');
    }
    if (response.ok || allow.includes(response.status)) return response;
    const message = (await response.json().catch(() => ({}))).message ?? '';
    if (response.status === 401) throw new ApiError(401, "Le code d'invitation n'est plus valable. Demande le nouveau code.");
    if (response.status === 429 || (response.status === 403 && /rate limit|abuse/i.test(message))) throw new ApiError(429, 'GitHub demande une pause. La mise à jour reprendra toute seule.');
    if (response.status === 403) throw new ApiError(403, "Le jeton n'a pas le droit d'écrire dans le dépôt. Il lui faut « Contents : Read and write ».");
    if (response.status === 404) throw new ApiError(404, "Le dépôt des recettes est introuvable, ou ce code n'y donne pas accès.");
    throw new ApiError(response.status, `GitHub a refusé la demande (${response.status}). Réessaie dans un instant.`);
  }

  // ---- Access ----
  /** Checks the access before anything is stored on the phone. */
  async connect({ repo, token }) {
    const access = { repo, token, branch: 'main' };
    const info = await (await this.#request('GET', `/repos/${repo}`, { access })).json();
    if (!info.private) throw new ApiError(400, 'Ce dépôt est public : tout le monde pourrait lire vos recettes. Choisis un dépôt privé.');
    access.branch = info.default_branch || 'main';
    // Creating this small file also proves that the token may write, and gives an empty repository its first commit.
    const content = toBase64(new TextEncoder().encode('{ "format": "nos-recettes/1" }\n'));
    await this.#request('PUT', `/repos/${repo}/contents/nos-recettes.json`, { access, body: { message: 'Prépare le dépôt', content }, allow: [409, 422] });
    if (this.store && (await this.store.getMeta('access'))?.repo !== repo) this.#snapshot = { ...EMPTY };
    this.#access = access;
    await this.store?.setMeta('access', access);
  }

  // ---- Synchronisation ----
  async #head() {
    // "no-cache" lets GitHub answer "nothing new", which is quick and light.
    const response = await this.#request('GET', this.#path(`/git/ref/heads/${this.#access.branch}`), { cache: 'no-cache' });
    return (await response.json()).object.sha;
  }

  #path(rest) { return `/repos/${this.#access.repo}${rest}`; }

  async #texts(shas) {
    const texts = new Map();
    const [owner, name] = this.#access.repo.split('/');
    for (let i = 0; i < shas.length; i += BLOBS_PER_QUERY) {
      const group = shas.slice(i, i + BLOBS_PER_QUERY);
      const fields = group.map((sha, n) => `f${n}: object(oid: "${sha}") { ... on Blob { text isTruncated } }`).join(' ');
      const answer = await (await this.#request('POST', '/graphql', { body: { query: `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${fields} } }`, variables: { owner, name } } })).json();
      group.forEach((sha, n) => { const blob = answer.data?.repository?.[`f${n}`]; if (blob?.text != null && !blob.isTruncated) texts.set(sha, blob.text); });
    }
    for (const sha of shas.filter((key) => !texts.has(key))) { // very large file, or grouped reading unavailable
      texts.set(sha, fromBase64((await (await this.#request('GET', this.#path(`/git/blobs/${sha}`))).json()).content));
    }
    return texts;
  }

  /** Brings the snapshot up to date, downloading only the files that changed. */
  async #pull() {
    const head = await this.#head();
    if (head === this.#snapshot.commit) return;
    if (head === this.#snapshot.parent) return; // GitHub has not caught up with our own last commit yet
    const { tree } = await (await this.#request('GET', this.#path(`/git/trees/${head}?recursive=1`))).json();
    const relay = this.#household && tree.find((entry) => entry.path === relayPath(this.#household.id));
    if (relay) throw new HouseholdMoved(await readRelay(this.device, this.#household.id, { ...this.#household.managers, ...this.#managers() }, (await this.#texts([relay.sha])).get(relay.sha)));
    const entries = tree.filter((entry) => entry.type === 'blob' && isDataPath(entry.path, this.#household?.id));
    const changed = entries.filter((entry) => this.#snapshot.files[entry.path]?.sha !== entry.sha);
    const texts = await this.#texts([...new Set(changed.map((entry) => entry.sha))]);
    const files = {};
    for (const { path, sha } of entries) {
      if (!texts.has(sha)) { files[path] = this.#snapshot.files[path]; continue; }
      try {
        files[path] = { sha, records: readFile(isPrivatePath(path) ? await unseal(this.#household, labelOf(path), texts.get(sha)) : texts.get(sha)) };
      } catch (error) {
        console.warn(`Unreadable file ignored: ${path}`, error);
        files[path] = { sha, records: this.#snapshot.files[path]?.records ?? [], broken: true };
      }
    }
    for (const { path } of changed) {
      const known = new Map((this.#snapshot.files[path]?.records ?? []).map((record) => [`${record.kind}/${record.id}`, record.rev]));
      for (const { kind, id, rev } of files[path].records) if (known.get(`${kind}/${id}`) !== rev) this.#fresh.add(`${kind}/${id}`);
    }
    const oldMenus = tree.filter((entry) => entry.type === 'blob' && isOldMenuPath(entry.path)).map((entry) => entry.path);
    await this.#keep({ ...EMPTY, commit: head, files, oldMenus });
  }

  async #keep(snapshot) {
    this.#snapshot = snapshot;
    await this.store?.setMeta('snapshot', snapshot);
  }

  /**
   * Receives local changes and returns the outcome of each, plus every record newer than `since`.
   * Shared and private records are numbered separately: a phone cannot see how far other households have counted.
   */
  async sync({ since, changes, author }) {
    if (!this.#household) throw new Error('A household is needed before synchronising');
    const seen = { shared: 0, ...(since?.household === this.#household.id ? since : { shared: since?.shared ?? 0 }) };
    const checked = changes.map((change) => ({ ...change, ...check(change) }));
    for (let attempt = 0; ; attempt += 1) {
      await this.#pull();
      const { results, touched, message } = this.#prepare(checked, author);
      if ((!touched.size && !this.#snapshot.oldMenus.length) || await this.#commit(touched, message)) {
        const last = this.#lastRevisions();
        // Revision numbers are not enough: a file added by hand, or by an older app, may carry a low one.
        const fresh = this.#fresh;
        this.#fresh = new Set();
        return {
          results,
          records: this.#records().filter((record) => record.rev > ((isPrivateKind(record.kind) ? seen.private : seen.shared) ?? 0) || fresh.has(`${record.kind}/${record.id}`)),
          cursor: { shared: Math.max(seen.shared, last.shared), household: this.#household.id, private: Math.max(seen.private ?? 0, last.private) },
        };
      }
      if (attempt + 1 >= MAX_ATTEMPTS) throw new ApiError(503, "Beaucoup de changements arrivent en même temps. La mise à jour reprendra toute seule.");
      await this.pause(300 * 2 ** attempt * (0.5 + Math.random()));
    }
  }

  #records() { return Object.values(this.#snapshot.files).flatMap((file) => file.records); }

  #lastRevisions() {
    const last = { shared: 0, private: 0 };
    for (const { kind, rev } of this.#records()) { const space = isPrivateKind(kind) ? 'private' : 'shared'; last[space] = Math.max(last[space], rev); }
    return last;
  }

  #prepare(changes, author) {
    const records = new Map(this.#records().map((record) => [`${record.kind}/${record.id}`, record]));
    const last = this.#lastRevisions();
    const now = new Date().toISOString();
    const arriving = new Set(changes.filter((change) => change.kind === 'ingredient' && !change.error).map((change) => change.id));
    const touched = new Map(); // path -> records of the new file
    const labels = [];

    const results = changes.map((change) => {
      const key = `${change.kind}/${change.id}`;
      const current = records.get(key);
      if (change.error) return { status: 'rejected', error: change.error };
      const missing = change.references.find((id) => !arriving.has(id) && !(records.get(`ingredient/${id}`) && !records.get(`ingredient/${id}`).deleted));
      if (missing) return { status: 'rejected', error: `L'ingrédient « ${missing} » n'existe pas dans la base.` };
      // Recipes are never deleted, and only their author corrects them: anyone else's version becomes a new recipe.
      if (change.kind === 'recipe' && change.deleted) return current ? { status: 'conflict', record: current } : { status: 'rejected', error: 'Une recette ne peut pas être supprimée.' };
      if (change.kind === 'recipe' && current && !current.deleted && fold(current.createdBy) !== fold(author)) return { status: 'conflict', record: current };
      // Recipes and ingredients changed by someone else meanwhile are not overwritten.
      // For menus and shopping ticks, the latest action simply wins.
      const strict = change.kind === 'recipe' || change.kind === 'ingredient';
      if (strict && current && current.rev !== change.baseRev) return { status: 'conflict', record: current };

      const path = pathOf(change.kind, change.id, this.#household.id);
      const rev = (isPrivateKind(change.kind) ? last.private : last.shared) + 1;
      if (this.#snapshot.files[path]?.broken) return { status: 'rejected', error: `Le fichier ${path} du dépôt est abîmé. Restaure sa version précédente sur GitHub.` };
      if (!touched.has(path)) touched.set(path, new Map((this.#snapshot.files[path]?.records ?? []).map((record) => [`${record.kind}/${record.id}`, record])));
      const record = {
        kind: change.kind, id: change.id, rev, deleted: Boolean(change.deleted),
        createdBy: current?.createdBy ?? author, updatedBy: author, createdAt: current?.createdAt ?? now, updatedAt: now, data: change.data,
      };
      touched.get(path).set(key, record);
      if (change.kind === 'recipe') labels.push(change.data.title);
      return { status: 'ok', rev };
    });
    // The history is readable by every member: it says nothing about menus, not even whose they are.
    const shared = [...touched.keys()].some((path) => !isPrivatePath(path));
    const summary = labels.length ? labels.slice(0, 3).join(', ') + (labels.length > 3 ? ` et ${labels.length - 3} autres` : '') : 'ingrédients';
    return { results, touched, message: shared ? `${author || 'Quelqu’un'} : ${summary}` : "Mise à jour d'un foyer" };
  }

  /** Returns false when someone else was faster. */
  async #commit(touched, message) {
    const parent = this.#snapshot.commit;
    const written = await Promise.all([...touched].map(async ([path, map]) => {
      const text = writeFile(map.values());
      return { path, records: [...map.values()], content: isPrivatePath(path) ? await seal(this.#household, labelOf(path), text) : text };
    }));
    const commit = await this.#push([...written.map(({ path, content }) => ({ path, content })), ...this.#snapshot.oldMenus.map((path) => ({ path, content: null }))], message);
    if (!commit) return false;
    const files = { ...this.#snapshot.files };
    for (const { path, records, content } of written) files[path] = { sha: await blobSha(content), records };
    await this.#keep({ ...EMPTY, commit, parent, files });
    return true;
  }

  /** Writes or deletes (null content) files in one commit; returns null when someone else was faster. */
  async #push(changes, message) {
    const parent = this.#snapshot.commit;
    const base = await (await this.#request('GET', this.#path(`/git/commits/${parent}`))).json();
    const entries = changes.map(({ path, content }) => ({ path, mode: '100644', type: 'blob', ...(content === null ? { sha: null } : { content }) }));
    const tree = await (await this.#request('POST', this.#path('/git/trees'), { body: { base_tree: base.tree.sha, tree: entries } })).json();
    const commit = await (await this.#request('POST', this.#path('/git/commits'), { body: { message, tree: tree.sha, parents: [parent] } })).json();
    const moved = await this.#request('PATCH', this.#path(`/git/refs/heads/${this.#access.branch}`), { body: { sha: commit.sha, force: false }, allow: [409, 422] });
    return moved.ok ? commit.sha : null;
  }

  // ---- Household ----
  /** Public keys of the devices of the person who manages the household. */
  #managers() {
    const records = this.#records().filter((record) => !record.deleted);
    const manager = records.find((record) => record.kind === 'house')?.data.manager;
    return Object.fromEntries(records.filter((record) => record.kind === 'resident' && manager && fold(record.data.name) === fold(manager)).map((record) => [record.id, record.data.publicKey]));
  }

  /**
   * Removes devices from the household: everything is encrypted again with a new key, which only the
   * remaining devices receive. Returns the household to use from now on.
   */
  async replaceHousehold(removedIds) {
    const old = this.#household;
    for (let attempt = 0; ; attempt += 1) {
      await this.#pull();
      const current = Object.entries(this.#snapshot.files).filter(([path]) => isPrivatePath(path));
      if (current.some(([, file]) => file.broken)) throw new Error('Un fichier du foyer est illisible. Restaure sa version précédente sur GitHub, puis réessaie.');
      const records = current.flatMap(([, file]) => file.records).filter((record) => !record.deleted && !(record.kind === 'resident' && removedIds.includes(record.id)));
      const next = { ...createHousehold(records.find((record) => record.kind === 'house')?.data.name ?? old.name), managers: { ...this.#managers(), [this.device.id]: this.device.publicKey } };
      const files = new Map();
      for (const record of records) {
        const path = pathOf(record.kind, record.id, next.id);
        files.set(path, [...(files.get(path) ?? []), record]);
      }
      const residents = records.filter((record) => record.kind === 'resident').map((record) => ({ id: record.id, publicKey: record.data.publicKey }));
      // This phone is in the relay too: if it stops right after the commit, it finds its way like the others.
      if (!residents.some(({ id }) => id === this.device.id)) residents.push({ id: this.device.id, publicKey: this.device.publicKey });
      const changes = [
        ...await Promise.all([...files].map(async ([path, content]) => ({ path, content: await seal(next, labelOf(path), writeFile(content)) }))),
        ...current.map(([path]) => ({ path, content: null })),
        { path: relayPath(old.id), content: await writeRelay(this.device, old.id, residents, next) },
      ];
      if (await this.#push(changes, "Mise à jour d'un foyer")) return next;
      if (attempt + 1 >= MAX_ATTEMPTS) throw new ApiError(503, 'Beaucoup de changements arrivent en même temps. Réessaie dans un instant.');
      await this.pause(300 * 2 ** attempt * (0.5 + Math.random()));
    }
  }

  // ---- Photos ----
  /** Photos never change: a new picture gets a new id, so sending one twice is harmless. */
  async putPhoto(id, blob) {
    const content = toBase64(new Uint8Array(await blob.arrayBuffer()));
    for (let attempt = 0; ; attempt += 1) {
      const response = await this.#request('PUT', this.#path(`/contents/${photoPath(id)}`), { body: { message: 'Photo', content, branch: this.#access.branch }, allow: [409, 422] });
      if (response.ok || response.status === 422) return; // 422: already there
      if (attempt + 1 >= MAX_ATTEMPTS) throw new ApiError(503, "La photo partira un peu plus tard.");
      await this.pause(300 * 2 ** attempt * (0.5 + Math.random()));
    }
  }

  async getPhoto(id) {
    const response = await this.#request('GET', this.#path(`/contents/${photoPath(id)}`), { accept: 'application/vnd.github.raw+json' });
    return new Blob([await response.arrayBuffer()], { type: 'image/jpeg' });
  }
}
