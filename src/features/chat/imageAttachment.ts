import type { ImageAttachment } from '@/lib/providers/types';
import { t } from '@/i18n';
import { downscaleImage } from './downscaleImage';

export type { ImageAttachment };

export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

export function validateImageFile(file: { size: number; type: string }): string | null {
  if (!ALLOWED_TYPES.includes(file.type)) return t('errors.imageType');
  if (file.size > MAX_IMAGE_BYTES) return t('errors.imageSize');
  return null;
}

export async function readImageFile(file: File): Promise<ImageAttachment> {
  const small = await downscaleImage(file);
  if (small) return { name: file.name, dataUrl: small, mediaType: 'image/jpeg' };
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve({ name: file.name, dataUrl: String(reader.result), mediaType: file.type });
    reader.onerror = () => reject(new Error(t('errors.imageRead')));
    reader.readAsDataURL(file);
  });
}
