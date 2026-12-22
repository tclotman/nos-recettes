// Base64 with characters that survive in links and in every messaging app.
export function encodeBytes(bytes) {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text).replace(/\+/g, '.').replace(/\//g, '_').replace(/=+$/, '');
}

export const decodeBytes = (text) => Uint8Array.from(atob(text.replace(/\./g, '+').replace(/_/g, '/')), (char) => char.charCodeAt(0));
