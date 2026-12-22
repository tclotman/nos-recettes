// A small in-memory imitation of the parts of the GitHub API used by the app, including its refusals.
import { createHash } from 'node:crypto';

const sha = (type, content) => createHash('sha1').update(`${type} ${Buffer.byteLength(content)}\0`).update(content).digest('hex');
const reply = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

export class FakeGitHub {
  constructor({ repo = 'theo/donnees', token = 'github_pat_good', isPrivate = true, readOnly = false, graphql = true } = {}) {
    Object.assign(this, { repo, token, isPrivate, readOnly, graphql });
    this.blobs = new Map(); this.trees = new Map(); this.commits = new Map();
    this.head = null; this.log = []; this.beforeMove = null;
  }

  #commit(files, parents, message) {
    const tree = sha('tree', JSON.stringify([...files])); this.trees.set(tree, files);
    const id = sha('commit', JSON.stringify([tree, parents, message, this.commits.size])); this.commits.set(id, { tree, parents, message });
    return id;
  }
  #blob(buffer) { const id = sha('blob', buffer); this.blobs.set(id, buffer); return id; }
  files() { return this.head ? this.trees.get(this.commits.get(this.head).tree) : new Map(); }
  read(path) { return this.blobs.get(this.files().get(path))?.toString(); }
  /** Someone else writes a file directly. */
  write(path, content) { const files = new Map(this.files()); files.set(path, this.#blob(Buffer.from(content))); this.head = this.#commit(files, [this.head], 'elsewhere'); }

  fetch = async (url, { method = 'GET', headers = {}, body } = {}) => {
    const { pathname } = new URL(url);
    const data = body ? JSON.parse(body) : null;
    this.log.push(`${method} ${pathname}`);
    if (headers.authorization !== `Bearer ${this.token}`) return reply(401, { message: 'Bad credentials' });
    if (pathname === '/graphql') {
      if (!this.graphql) return reply(200, { errors: [{ message: 'unavailable' }] });
      const repository = Object.fromEntries([...data.query.matchAll(/(f\d+): object\(oid: "([0-9a-f]+)"\)/g)].map(([, key, id]) => [key, this.blobs.has(id) ? { text: this.blobs.get(id).toString(), isTruncated: false } : null]));
      return reply(200, { data: { repository } });
    }
    const root = `/repos/${this.repo}`;
    if (!pathname.startsWith(root)) return reply(404, { message: 'Not Found' });
    const path = pathname.slice(root.length);
    if (path === '') return reply(200, { private: this.isPrivate, default_branch: 'main' });
    if (method !== 'GET' && this.readOnly) return reply(403, { message: 'Resource not accessible by personal access token' });
    let match;
    if ((match = /^\/contents\/(.+)$/.exec(path))) {
      const files = this.files();
      if (method === 'GET') return files.has(match[1]) ? new Response(this.blobs.get(files.get(match[1]))) : reply(404, { message: 'Not Found' });
      if (files.has(match[1])) return reply(422, { message: 'Invalid request. "sha" wasn\'t supplied.' });
      const next = new Map(files); next.set(match[1], this.#blob(Buffer.from(data.content, 'base64')));
      this.head = this.#commit(next, this.head ? [this.head] : [], data.message);
      return reply(201, {});
    }
    if (!this.head) return reply(409, { message: 'Git Repository is empty.' });
    if (path === '/git/ref/heads/main') return reply(200, { object: { sha: this.head } });
    if ((match = /^\/git\/trees\/([0-9a-f]+)$/.exec(path)) && method === 'GET') {
      const files = this.trees.get(this.commits.get(match[1])?.tree ?? match[1]);
      return reply(200, { tree: [...files].map(([name, id]) => ({ path: name, type: 'blob', sha: id })), truncated: false });
    }
    if ((match = /^\/git\/blobs\/([0-9a-f]+)$/.exec(path))) return reply(200, { content: this.blobs.get(match[1]).toString('base64'), encoding: 'base64' });
    if ((match = /^\/git\/commits\/([0-9a-f]+)$/.exec(path))) return reply(200, { tree: { sha: this.commits.get(match[1]).tree } });
    if (path === '/git/trees') {
      const files = new Map(this.trees.get(data.base_tree));
      for (const entry of data.tree) { if (entry.sha === null) files.delete(entry.path); else files.set(entry.path, this.#blob(Buffer.from(entry.content))); }
      const id = sha('tree', JSON.stringify([...files])); this.trees.set(id, files);
      return reply(201, { sha: id });
    }
    if (path === '/git/commits') return reply(201, { sha: this.#commit(this.trees.get(data.tree), data.parents, data.message) });
    if (path === '/git/refs/heads/main' && method === 'PATCH') {
      this.beforeMove?.();
      if (this.commits.get(data.sha).parents[0] !== this.head) return reply(422, { message: 'Update is not a fast forward' });
      this.head = data.sha;
      return reply(200, { object: { sha: this.head } });
    }
    return reply(404, { message: 'Not Found' });
  };
}
