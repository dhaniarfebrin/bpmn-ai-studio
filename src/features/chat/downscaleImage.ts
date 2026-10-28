export const MAX_LONG_SIDE = 1568;
export const PASS_THROUGH_BYTES = 1024 * 1024;
export const JPEG_QUALITY = 0.85;

export interface DecodedImage {
  width: number;
  height: number;
  /** Returns a JPEG data URL at the given size. */
  encode(width: number, height: number, quality: number): string;
  close(): void;
}

export type DecodeImage = (file: Blob) => Promise<DecodedImage | null>;

export function fitLongSide(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, MAX_LONG_SIDE / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

const decodeInBrowser: DecodeImage = async (file) => {
  if (typeof createImageBitmap !== 'function') return null;
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  return {
    width: bitmap.width,
    height: bitmap.height,
    encode(width, height, quality) {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('2d canvas unavailable');
      // JPEG has no alpha: paint white first so transparent PNGs do not turn black.
      context.fillStyle = '#fff';
      context.fillRect(0, 0, width, height);
      context.drawImage(bitmap, 0, 0, width, height);
      return canvas.toDataURL('image/jpeg', quality);
    },
    close: () => bitmap.close(),
  };
};

/** A JPEG data URL of the downscaled image, or null when the original should be sent as is. */
export async function downscaleImage(
  file: Blob,
  decode: DecodeImage = decodeInBrowser,
): Promise<string | null> {
  try {
    const image = await decode(file);
    if (!image) return null;
    try {
      const { width, height } = image;
      if (Math.max(width, height) <= MAX_LONG_SIDE && file.size <= PASS_THROUGH_BYTES) return null;
      const size = fitLongSide(width, height);
      const dataUrl = image.encode(size.width, size.height, JPEG_QUALITY);
      // Browsers silently fall back to PNG when they cannot encode JPEG.
      return dataUrl.startsWith('data:image/jpeg') ? dataUrl : null;
    } finally {
      image.close();
    }
  } catch {
    return null;
  }
}
