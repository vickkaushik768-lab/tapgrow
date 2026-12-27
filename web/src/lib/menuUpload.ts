/**
 * Prepares a menu photo for upload.
 *
 * A phone camera produces 3 to 5 MB files, and the API accepts JSON under 2 MB, so the photo is
 * redrawn on a canvas first: longest edge capped, JPEG at a quality that keeps printed menu text
 * readable. This runs in the Android WebView too, because it is plain canvas work.
 */

export interface PreparedImage {
  dataUrl: string;
  width: number;
  height: number;
  bytes: number;
}

const MAX_EDGE = 2000;
const TARGET_BYTES = 700_000;

type Loaded = { width: number; height: number; source: CanvasImageSource; release: () => void };

async function load(file: File): Promise<Loaded> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
      return { width: bitmap.width, height: bitmap.height, source: bitmap, release: () => bitmap.close() };
    } catch {
      /* older WebView: fall through to the <img> path, which also respects EXIF in current Chrome */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error('That photo could not be read.'));
      element.src = url;
    });
    return { width: image.naturalWidth, height: image.naturalHeight, source: image, release: () => URL.revokeObjectURL(url) };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

function bytesOf(dataUrl: string): number {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  return Math.floor((base64.length * 3) / 4);
}

function draw(loaded: Loaded, scale: number, quality: number): string {
  const width = Math.max(1, Math.round(loaded.width * scale));
  const height = Math.max(1, Math.round(loaded.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This device could not prepare the photo.');
  // A printed menu is on paper, so transparency becomes white rather than black.
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(loaded.source, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', quality);
}

export async function prepareMenuImage(file: File): Promise<PreparedImage> {
  if (!file.type.startsWith('image/')) throw new Error('Choose a photo of the menu, not another kind of file.');
  const loaded = await load(file);
  try {
    const base = Math.min(1, MAX_EDGE / Math.max(loaded.width, loaded.height));
    const attempts: Array<[number, number]> = [
      [base, 0.85],
      [base * 0.8, 0.8],
      [base * 0.6, 0.72],
      [base * 0.45, 0.65],
    ];
    for (const [scale, quality] of attempts) {
      const dataUrl = draw(loaded, scale, quality);
      const bytes = bytesOf(dataUrl);
      if (bytes <= TARGET_BYTES) {
        return {
          dataUrl,
          width: Math.max(1, Math.round(loaded.width * scale)),
          height: Math.max(1, Math.round(loaded.height * scale)),
          bytes,
        };
      }
    }
    throw new Error('That photo is too large even after resizing. Try a smaller photo.');
  } finally {
    loaded.release();
  }
}
