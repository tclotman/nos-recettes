// The invitation code holds what a phone needs to reach the shared repository: its name and an access token.
// The token must be a fine-grained one, limited to that single repository.
const PREFIX = 'NR1-';

const encode = (text) => btoa(String.fromCharCode(...new TextEncoder().encode(text))).replace(/\+/g, '.').replace(/\//g, '_').replace(/=+$/, '');
const decode = (text) => new TextDecoder().decode(Uint8Array.from(atob(text.replace(/\./g, '+').replace(/_/g, '/')), (char) => char.charCodeAt(0)));

export const writeInvitation = ({ repo, token }) => PREFIX + encode(JSON.stringify([repo, token]));

/** Accepts the code alone or the whole link; returns null when it is not an invitation. */
export function readInvitation(text) {
  const code = /NR1-([A-Za-z0-9._]+)/.exec(String(text))?.[1];
  if (!code) return null;
  try {
    const [repo, token] = JSON.parse(decode(code.replace(/\.$/, '')));
    return isRepo(repo) && typeof token === 'string' && token ? { repo, token } : null;
  } catch { return null; }
}

export const isRepo = (repo) => /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(repo ?? '');
