import { describe, expect, it, vi } from 'vitest';
import {
  JPEG_QUALITY,
  MAX_LONG_SIDE,
  downscaleImage,
  fitLongSide,
  type DecodedImage,
} from './downscaleImage';

const MB = 1024 * 1024;
const file = (size: number) => ({ size }) as Blob;

function decoded(width: number, height: number, out = 'data:image/jpeg;base64,AAAA') {
  const image: DecodedImage = {
    width,
    height,
    encode: vi.fn(() => out),
    close: vi.fn(),
  };
  return image;
}

describe('fitLongSide', () => {
  it('keeps a size within the limit', () => {
    expect(fitLongSide(1568, 900)).toEqual({ width: 1568, height: 900 });
  });

  it('scales a landscape image by its width', () => {
    expect(fitLongSide(4000, 3000)).toEqual({ width: MAX_LONG_SIDE, height: 1176 });
  });

  it('scales a portrait image by its height', () => {
    expect(fitLongSide(3000, 4000)).toEqual({ width: 1176, height: MAX_LONG_SIDE });
  });

  it('never returns a zero side', () => {
    expect(fitLongSide(100000, 10)).toEqual({ width: MAX_LONG_SIDE, height: 1 });
  });
});

describe('downscaleImage', () => {
  it('re-encodes a large photo as a JPEG within the long-side limit', async () => {
    const image = decoded(4000, 3000, 'data:image/jpeg;base64,SMALL');
    expect(await downscaleImage(file(5 * MB), async () => image)).toBe(
      'data:image/jpeg;base64,SMALL',
    );
    expect(image.encode).toHaveBeenCalledWith(MAX_LONG_SIDE, 1176, JPEG_QUALITY);
    expect(image.close).toHaveBeenCalled();
  });

  it('passes a small image within the limit through unchanged', async () => {
    const image = decoded(1200, 800);
    expect(await downscaleImage(file(MB), async () => image)).toBeNull();
    expect(image.encode).not.toHaveBeenCalled();
    expect(image.close).toHaveBeenCalled();
  });

  it('re-encodes a heavy image whose dimensions are already small', async () => {
    const image = decoded(1500, 1000);
    expect(await downscaleImage(file(3 * MB), async () => image)).not.toBeNull();
    expect(image.encode).toHaveBeenCalledWith(1500, 1000, JPEG_QUALITY);
  });

  it('falls back to the original when decoding fails', async () => {
    const decode = async () => {
      throw new Error('decode failed');
    };
    expect(await downscaleImage(file(5 * MB), decode)).toBeNull();
  });

  it('falls back to the original when decoding is unsupported', async () => {
    expect(await downscaleImage(file(5 * MB), async () => null)).toBeNull();
  });

  it('falls back to the original when encoding fails', async () => {
    const image = decoded(4000, 3000);
    image.encode = () => {
      throw new Error('encode failed');
    };
    expect(await downscaleImage(file(5 * MB), async () => image)).toBeNull();
    expect(image.close).toHaveBeenCalled();
  });

  it('falls back to the original when the browser did not produce a JPEG', async () => {
    const image = decoded(4000, 3000, 'data:image/png;base64,AAAA');
    expect(await downscaleImage(file(5 * MB), async () => image)).toBeNull();
  });

  it('falls back to the original in an environment without image decoding', async () => {
    expect(await downscaleImage(file(5 * MB))).toBeNull();
  });
});
