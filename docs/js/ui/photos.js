const MAX_SIDE = 1000;

/** Shrinks a picture before it is stored: about 100 to 200 kB instead of several megabytes. */
export async function shrinkPhoto(file) {
  let bitmap;
  try { bitmap = await createImageBitmap(file); } catch { throw new Error("Cette image n'est pas lisible. Essaie avec une photo JPEG ou PNG."); }
  for (const [side, quality] of [[MAX_SIDE, 0.8], [800, 0.65]]) {
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff'; // transparent images would turn black in JPEG
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (blob && blob.size < 800_000) return blob;
  }
  throw new Error('Cette image est trop lourde.');
}

export const dataUrlToBlob = (url) => {
  const [header, content] = url.split(',');
  return new Blob([Uint8Array.from(atob(content), (char) => char.charCodeAt(0))], { type: /data:([^;]+)/.exec(header)[1] });
};

export const blobToDataUrl = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});
