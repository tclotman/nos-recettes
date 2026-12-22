// When someone is removed, the household moves to a new key. A relay file, left at the old place, hands the
// new key to each remaining device, sealed for that device alone. The person removed finds nothing for them.
import { decodeBytes, encodeBytes } from './encoding.js';
import { isHousehold } from './household.js';

const CURVE = { name: 'ECDH', namedCurve: 'P-256' };
const utf8 = new TextEncoder();

/** Identity of this device; the private key never leaves it. */
export async function createDevice() {
  const pair = await crypto.subtle.generateKey(CURVE, true, ['deriveBits']);
  return {
    id: crypto.randomUUID(),
    publicKey: encodeBytes(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))),
    privateKey: encodeBytes(new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey))),
  };
}

/** Only the two devices can compute this key, so it also proves who wrote the message. */
async function sharedKey(privateKey, publicKey, context) {
  const mine = await crypto.subtle.importKey('pkcs8', decodeBytes(privateKey), CURVE, false, ['deriveBits']);
  const theirs = await crypto.subtle.importKey('raw', decodeBytes(publicKey), CURVE, false, []);
  const secret = await crypto.subtle.importKey('raw', await crypto.subtle.deriveBits({ name: 'ECDH', public: theirs }, mine, 256), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: utf8.encode(context) }, secret, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

const contextOf = (oldId, from, to) => `nos-recettes relay ${oldId} ${from} ${to}`;

/** @param {{id: string, publicKey: string}[]} residents devices that stay, this one included */
export async function writeRelay(device, oldId, residents, message) {
  const to = {};
  for (const resident of residents) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await sharedKey(device.privateKey, resident.publicKey, contextOf(oldId, device.id, resident.id));
    to[resident.id] = { iv: encodeBytes(iv), data: encodeBytes(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, utf8.encode(JSON.stringify(message))))) };
  }
  return `${JSON.stringify({ moved: 1, from: device.id, to })}\n`;
}

/**
 * Returns the new household, or null when this device was not kept.
 * `managers` holds the public keys of the devices trusted to move the household.
 */
export async function readRelay(device, oldId, managers, content) {
  try {
    const { from, to } = JSON.parse(content);
    const mine = to[device.id];
    const sender = from === device.id ? device.publicKey : managers[from];
    if (!mine || !sender) return null;
    const key = await sharedKey(device.privateKey, sender, contextOf(oldId, from, device.id));
    const next = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: decodeBytes(mine.iv) }, key, decodeBytes(mine.data))));
    return isHousehold(next) ? next : null;
  } catch { return null; }
}

/** Thrown when the household in use has moved; `next` is null for a person who was removed. */
export class HouseholdMoved extends Error {
  constructor(next) {
    super('The household has moved');
    this.next = next;
  }
}
