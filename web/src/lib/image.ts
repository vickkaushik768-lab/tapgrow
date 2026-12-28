/**
 * Shrinking an image in the browser before it is uploaded.
 *
 * A phone photograph is two to five megabytes. The upload endpoint accepts 512 KB, so without this a
 * business cannot put its own cover on its own page: it gets "that image is 2048 KB, the limit is
 * 512 KB" and gives up. The menu photos already rely on the same idea; this makes it explicit and
 * shared.
 *
 * It also matters on the other side: the cover is the largest thing on the public page, and a 2 MB
 * cover is four seconds of a customer's connection for a picture that displays at 390 pixels wide.
 */

export interface DownscaledImage {
  dataUrl: string;
  width: number;
  height: number;
  bytes: number;
}

async function loadBitmap(file: File): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file);
    } catch {
      // Fall through to an <img>, which some older WebViews still need.
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('That file could not be read as an image.'));
      image.src = url;
    });
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Scales to fit the box, never up, and encodes as JPEG unless the source needs transparency. */
export async function downscaleImage(
  file: File,
  options: { maxWidth: number; maxHeight: number; quality?: number },
): Promise<DownscaledImage> {
  const bitmap = await loadBitmap(file);
  const sourceWidth = 'width' in bitmap ? bitmap.width : 0;
  const sourceHeight = 'height' in bitmap ? bitmap.height : 0;
  if (!sourceWidth || !sourceHeight) throw new Error('That file could not be read as an image.');

  const scale = Math.min(1, options.maxWidth / sourceWidth, options.maxHeight / sourceHeight);
  const width = Math.max(1, Math.round(sourceWidth * scale));
  const height = Math.max(1, Math.round(sourceHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser cannot resize images.');
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap as CanvasImageSource, 0, 0, width, height);
  if ('close' in bitmap) bitmap.close();

  // PNG keeps its transparency for a logo; everything else becomes a JPEG, which is much smaller.
  const keepAlpha = file.type === 'image/png';
  const dataUrl = keepAlpha
    ? canvas.toDataURL('image/png')
    : canvas.toDataURL('image/jpeg', options.quality ?? 0.82);

  return { dataUrl, width, height, bytes: Math.round((dataUrl.length - dataUrl.indexOf(',') - 1) * 0.75) };
}
