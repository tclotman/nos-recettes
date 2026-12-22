import { MAX_CHANGES } from '../domain/records.js';
import { Recipe } from '../domain/Recipe.js';
import { HouseholdMoved } from './relay.js';

const clean = (record, version = 0) => ({ ...record, baseRev: record.rev, version, dirty: false, error: null });
const sameData = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
function sorted(value) {
  if (Array.isArray(value)) return value.map(sorted);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sorted(value[key])]));
  return value;
}

/**
 * Sends local changes and fetches what the others changed.
 * Events: "status" when the state changes, "news" with the recipes added by others, "conflict" when a copy was kept.
 */
export class SyncClient extends EventTarget {
  status = 'idle'; // idle | syncing | synced | offline | signed-out | error
  message = '';
  lastSync = null;
  /** Set by the app: opens the household given, or another one when null. */
  relocate = async () => { throw new Error('No household to move to'); };
  #running = null;
  #again = false;
  #reserved = null;

  constructor(repository, api) {
    super();
    this.repository = repository;
    this.api = api;
    this.store = repository.store;
  }

  /** Runs one synchronisation at a time; a call made meanwhile triggers a second pass. */
  sync() {
    if (this.#reserved) return this.#reserved.then(() => this.sync());
    if (this.#running) { this.#again = true; return this.#running; }
    this.#running = (async () => {
      do { this.#again = false; await this.#attempt(); } while (this.#again && this.status === 'synced');
    })().finally(() => { this.#running = null; });
    return this.#running;
  }

  /** Runs an action while no synchronisation is under way. */
  async exclusive(action) {
    while (this.#running || this.#reserved) await (this.#running ?? this.#reserved);
    const result = action();
    this.#reserved = result.catch(() => {}).then(() => { this.#reserved = null; });
    await this.#reserved;
    return result;
  }

  #setStatus(status, message = '') {
    this.status = status;
    this.message = message;
    this.dispatchEvent(new Event('status'));
  }

  async #attempt() {
    this.#setStatus('syncing');
    try {
      await this.#uploadPhotos();
      await this.#exchange();
      this.lastSync = new Date();
      await this.store.setMeta('lastSync', this.lastSync.toISOString());
      this.#setStatus('synced');
    } catch (error) {
      if (error.status === 0) this.#setStatus('offline');
      else if (error.status === 401 || error.status === 404) this.#setStatus('signed-out', error.message);
      else { console.error(error); this.#setStatus('error', error.message); }
    }
  }

  async #uploadPhotos() {
    for (const photo of await this.store.pendingPhotos()) {
      try {
        await this.api.putPhoto(photo.id, new Blob([photo.bytes], { type: photo.type }));
      } catch (error) {
        if (error.status !== 413) throw error; // too large: refused for good, do not block the rest
      }
      await this.store.removePhoto(photo.id);
    }
  }

  async #exchange() {
    for (let moves = 0; ; moves += 1) {
      try { await this.#exchangeOnce(); return; } catch (error) {
        if (!(error instanceof HouseholdMoved) || moves >= 20) throw error;
        await this.relocate(error.next);
      }
    }
  }

  async #exchangeOnce() {
    let since = (await this.store.getMeta('cursor')) ?? null;
    const firstSync = this.repository.recipes().length === 0;
    const news = [];
    let more = true;
    while (more) {
      const sent = this.repository.dirtyRecords().slice(0, MAX_CHANGES);
      const answer = await this.api.sync({ since, author: this.repository.memberName(), changes: sent.map(({ kind, id, data, deleted, baseRev }) => ({ kind, id, data, deleted, baseRev })) });
      await this.#handleResults(sent, answer.results);

      const incoming = answer.records.filter((record) => {
        const local = this.repository.record(record.kind, record.id);
        if (local?.dirty) return false; // keep unsent local work; the server will report the conflict
        if (!local && record.kind === 'recipe' && !record.deleted && !firstSync) news.push(record);
        return !local || local.baseRev < record.rev;
      });
      await this.repository.apply(incoming.map((record) => clean(record, this.repository.record(record.kind, record.id)?.version)));
      since = answer.cursor;
      await this.store.setMeta('cursor', since);
      more = this.repository.dirtyRecords().length > 0;
    }
    if (news.length) this.dispatchEvent(Object.assign(new Event('news'), { recipes: news }));
  }

  async #handleResults(sent, results) {
    const updates = [];
    for (const [i, record] of sent.entries()) {
      const result = results[i];
      const local = this.repository.record(record.kind, record.id);
      const editedMeanwhile = local.version !== record.version;
      if (result.status === 'ok') {
        updates.push({ ...local, rev: result.rev, baseRev: result.rev, dirty: editedMeanwhile });
      } else if (result.status === 'rejected') {
        if (!editedMeanwhile) updates.push({ ...local, error: result.error });
      } else {
        await this.#resolveConflict(local, result.record, updates);
      }
    }
    await this.repository.apply(updates);
  }

  /** Ingredients: the shared version wins. Recipes changed twice: the shared version stays, ours becomes a copy. */
  async #resolveConflict(local, remote, updates) {
    if (remote.deleted && !local.deleted) {
      updates.push({ ...local, baseRev: remote.rev }); // edited here, deleted elsewhere: the edit wins
      return;
    }
    updates.push(clean(remote, local.version));
    if (local.kind !== 'recipe' || local.deleted || remote.deleted || sameData(local.data, remote.data)) return;
    const copy = new Recipe({ ...local.data, id: crypto.randomUUID(), title: `${local.data.title} (version de ${local.updatedBy || 'ce téléphone'})` });
    await this.repository.save('recipe', copy);
    this.dispatchEvent(Object.assign(new Event('conflict'), { title: local.data.title }));
  }
}
