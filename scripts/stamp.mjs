// Lists every file of the app in the service worker, with a version derived from their content.
// Phones that already have the app then know that an update exists and download it as a whole.
import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';

const root = new URL('../docs/', import.meta.url);
const files = (await readdir(root, { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile())
  .map((entry) => `${entry.parentPath}/${entry.name}`.replace(root.pathname, '').replace(/^\/+/, ''))
  .filter((path) => path !== 'sw.js' && !path.startsWith('_') && !path.endsWith('.txt') && !path.split('/').some((part) => part.startsWith('.')))
  .sort();

const hash = createHash('sha256');
for (const file of files) hash.update(file).update(await readFile(new URL(file, root)));
const template = await readFile(new URL('sw.template.js', import.meta.url), 'utf8');
hash.update(template);
const version = hash.digest('hex').slice(0, 12);
const urls = files.map((file) => (file === 'index.html' ? './' : `./${file}`));
await writeFile(new URL('sw.js', root), template.replace("'__VERSION__'", JSON.stringify(version)).replace('__FILES__', JSON.stringify(urls)));
console.log(`App version ${version} (${files.length} files)`);
