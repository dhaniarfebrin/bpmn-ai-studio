import { describe, expect, it } from 'vitest';
import { t } from '@/i18n';
import { MAX_IMAGE_BYTES, readImageFile, validateImageFile } from './imageAttachment';

describe('validateImageFile', () => {
  it('rejects an oversized image', () => {
    expect(validateImageFile({ size: MAX_IMAGE_BYTES + 1, type: 'image/png' })).toBe(
      t('errors.imageSize'),
    );
  });

  it('accepts an image up to 20 MB', () => {
    expect(MAX_IMAGE_BYTES).toBe(20 * 1024 * 1024);
    expect(validateImageFile({ size: MAX_IMAGE_BYTES, type: 'image/jpeg' })).toBeNull();
  });

  it('rejects an unsupported type', () => {
    expect(validateImageFile({ size: 10, type: 'image/gif' })).toBe(t('errors.imageType'));
  });

  it('accepts a webp image', () => {
    expect(validateImageFile({ size: 10, type: 'image/webp' })).toBeNull();
  });
});

describe('readImageFile', () => {
  it('rejects a large image it could not shrink instead of sending it as is', async () => {
    // jsdom has no createImageBitmap, so the downscale falls back.
    const big = new File([new Uint8Array(5 * 1024 * 1024)], 'photo.jpg', { type: 'image/jpeg' });
    await expect(readImageFile(big)).rejects.toThrow(t('errors.imageNotShrunk'));
  });
});
