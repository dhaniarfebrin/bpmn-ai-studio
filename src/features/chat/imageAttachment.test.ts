import { describe, expect, it } from 'vitest';
import { MAX_IMAGE_BYTES, validateImageFile } from './imageAttachment';

describe('validateImageFile', () => {
  it('rejects an oversized image', () => {
    expect(validateImageFile({ size: MAX_IMAGE_BYTES + 1, type: 'image/png' })).toBe(
      'Image is larger than 4 MB.',
    );
  });

  it('rejects an unsupported type', () => {
    expect(validateImageFile({ size: 10, type: 'image/gif' })).toBe('Use a PNG, JPEG or WebP image.');
  });

  it('accepts a webp image', () => {
    expect(validateImageFile({ size: 10, type: 'image/webp' })).toBeNull();
  });
});
