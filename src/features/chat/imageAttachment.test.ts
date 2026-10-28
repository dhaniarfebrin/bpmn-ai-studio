import { describe, expect, it } from 'vitest';
import { t } from '@/i18n';
import { MAX_IMAGE_BYTES, validateImageFile } from './imageAttachment';

describe('validateImageFile', () => {
  it('rejects an oversized image', () => {
    expect(validateImageFile({ size: MAX_IMAGE_BYTES + 1, type: 'image/png' })).toBe(
      t('errors.imageSize'),
    );
  });

  it('rejects an unsupported type', () => {
    expect(validateImageFile({ size: 10, type: 'image/gif' })).toBe(t('errors.imageType'));
  });

  it('accepts a webp image', () => {
    expect(validateImageFile({ size: 10, type: 'image/webp' })).toBeNull();
  });
});
