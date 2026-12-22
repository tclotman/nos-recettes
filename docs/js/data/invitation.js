// An invitation holds what a phone needs to reach the shared repository: its name and an access token.
// The token must be a fine-grained one, limited to that single repository.
// An invitation to a household also holds the key of its menus: NR1-<access>-F1-<household>.
import { decodeBytes, encodeBytes } from './encoding.js';
import { isHousehold } from './household.js';

const encode = (value) => encodeBytes(new TextEncoder().encode(JSON.stringify(value)));
const decode = (text) => JSON.parse(new TextDecoder().decode(decodeBytes(text.replace(/\.$/, ''))));

export function writeInvitation({ repo, token, household }) {
  return `NR1-${encode([repo, token])}${household ? `-F1-${encode([household.id, household.name, household.key])}` : ''}`;
}

/** Accepts the code alone or the whole message; returns null when it is not an invitation. */
export function readInvitation(text) {
  const match = /NR1-([A-Za-z0-9._]+)(?:-F1-([A-Za-z0-9._]+))?/.exec(String(text));
  if (!match) return null;
  try {
    const [repo, token] = decode(match[1]);
    if (!isRepo(repo) || typeof token !== 'string' || !token) return null;
    if (!match[2]) return { repo, token, household: null };
    const [id, name, key] = decode(match[2]);
    return isHousehold({ id, name, key }) ? { repo, token, household: { id, name, key } } : null;
  } catch { return null; }
}

export const isRepo = (repo) => /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(repo ?? '');
