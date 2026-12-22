// Everything the app knows is kept on the phone, so it opens instantly and works without a network.

const promisify = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

/** Persistent storage in the browser database (IndexedDB). */
export class LocalStore {
  static async open(name = 'nos-recettes') {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('records', { keyPath: ['kind', 'id'] });
      request.result.createObjectStore('photos', { keyPath: 'id' }); // photos waiting to be uploaded
      request.result.createObjectStore('meta');
    };
    const store = new LocalStore();
    store.db = await promisify(request);
    return store;
  }

  async #write(storeName, action) {
    const transaction = this.db.transaction(storeName, 'readwrite');
    action(transaction.objectStore(storeName));
    await new Promise((resolve, reject) => {
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  }

  allRecords() { return promisify(this.db.transaction('records').objectStore('records').getAll()); }
  putRecords(records) { return this.#write('records', (store) => records.forEach((record) => store.put(record))); }
  removeRecords(records) { return this.#write('records', (store) => records.forEach(({ kind, id }) => store.delete([kind, id]))); }
  pendingPhotos() { return promisify(this.db.transaction('photos').objectStore('photos').getAll()); }
  // Stored as bytes: some iPhone versions lose Blobs kept in this database.
  async putPhoto(id, blob) { const bytes = await blob.arrayBuffer(); return this.#write('photos', (store) => store.put({ id, type: blob.type, bytes })); }
  removePhoto(id) { return this.#write('photos', (store) => store.delete(id)); }
  getMeta(key) { return promisify(this.db.transaction('meta').objectStore('meta').get(key)); }
  setMeta(key, value) { return this.#write('meta', (store) => store.put(value, key)); }
  async clear() { for (const name of ['records', 'photos', 'meta']) await this.#write(name, (store) => store.clear()); }
}

/** Same interface, kept in memory: used by the demo and by the tests. */
export class MemoryStore {
  records = new Map();
  photos = new Map();
  meta = new Map();

  async allRecords() { return [...this.records.values()].map((record) => structuredClone(record)); }
  async putRecords(records) { for (const record of records) this.records.set(`${record.kind}/${record.id}`, structuredClone(record)); }
  async removeRecords(records) { for (const { kind, id } of records) this.records.delete(`${kind}/${id}`); }
  async pendingPhotos() { return [...this.photos.values()]; }
  async putPhoto(id, blob) { this.photos.set(id, { id, type: blob.type, bytes: await blob.arrayBuffer() }); }
  async removePhoto(id) { this.photos.delete(id); }
  async getMeta(key) { return this.meta.get(key); }
  async setMeta(key, value) { this.meta.set(key, value); }
  async clear() { this.records.clear(); this.photos.clear(); this.meta.clear(); }
}
