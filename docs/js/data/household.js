// People who live together share their menus, shopping lists and cooking history. These files are encrypted
// with a key that only the members of the household have: everyone else can see that a file exists, not read it.
import { decodeBytes, encodeBytes } from './encoding.js';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const utf8 = new TextEncoder();
const keys = new Map(); // key text -> CryptoKey

export function createHousehold(name) {
  return { id: crypto.randomUUID(), name: String(name).trim().replace(/\s+/g, ' ').slice(0, 40) || 'Mon foyer', key: encodeBytes(crypto.getRandomValues(new Uint8Array(32))) };
}

export function isHousehold(value) {
  try { return UUID.test(value?.id) && typeof value.name === 'string' && value.name.length > 0 && value.name.length <= 40 && decodeBytes(value.key).length === 32; } catch { return false; }
}

async function keyOf(household) {
  if (!keys.has(household.key)) keys.set(household.key, await crypto.subtle.importKey('raw', decodeBytes(household.key), 'AES-GCM', false, ['encrypt', 'decrypt']));
  return keys.get(household.key);
}

/** The path is authenticated too, so an encrypted file cannot be passed off as another one. */
export async function seal(household, path, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8.encode(path) }, await keyOf(household), utf8.encode(text));
  return `${JSON.stringify({ encrypted: 1, iv: encodeBytes(iv), data: encodeBytes(new Uint8Array(data)) })}\n`;
}

export async function unseal(household, path, content) {
  const { iv, data } = JSON.parse(content);
  const text = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: decodeBytes(iv), additionalData: utf8.encode(path) }, await keyOf(household), decodeBytes(data));
  return new TextDecoder().decode(text);
}
