import { afterEach, describe, expect, it, vi } from 'vitest';
import { LIMITS } from '../../src/domain/index.js';
import { preparePhoto } from '../../src/features/wardrobe/preparePhoto.js';

interface MockBitmap {
  width: number;
  height: number;
  close: ReturnType<typeof vi.fn>;
}

function installCanvasMocks(options: {
  sourceWidth: number;
  sourceHeight: number;
  onConvertToBlob: (
    mimeType: string,
    quality: number | undefined,
    canvasWidth: number,
    canvasHeight: number,
  ) => Blob | null;
}): MockBitmap {
  const bitmap: MockBitmap = {
    width: options.sourceWidth,
    height: options.sourceHeight,
    close: vi.fn(),
  };

  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(async () => bitmap),
  );

  class MockOffscreenCanvas {
    width: number;
    height: number;
    constructor(width: number, height: number) {
      this.width = width;
      this.height = height;
    }
    getContext() {
      return {
        fillStyle: '',
        clearRect: vi.fn(),
        fillRect: vi.fn(),
        drawImage: vi.fn(),
      };
    }
    async convertToBlob(opts?: { type?: string; quality?: number }): Promise<Blob> {
      const mimeType = opts?.type ?? 'image/png';
      const blob = options.onConvertToBlob(mimeType, opts?.quality, this.width, this.height);
      if (!blob) {
        throw new Error('Encoding failed');
      }
      return blob;
    }
  }

  vi.stubGlobal('OffscreenCanvas', MockOffscreenCanvas);
  return bitmap;
}

describe('preparePhoto', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('rejects unsupported MIME types with UNSUPPORTED_IMAGE', async () => {
    const file = new File(['gif'], 'shirt.gif', { type: 'image/gif' });
    expect(await preparePhoto(file)).toEqual({
      ok: false,
      error: { code: 'UNSUPPORTED_IMAGE' },
    });
  });

  it('rejects files over 20 MiB before decoding', async () => {
    const oversized = {
      type: 'image/jpeg',
      size: LIMITS.originalImageBytes + 1,
    } as File;
    expect(await preparePhoto(oversized)).toEqual({
      ok: false,
      error: { code: 'IMAGE_TOO_LARGE' },
    });
  });

  it('returns CANCELLED immediately if signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const file = new File(['abc'], 'shirt.jpg', { type: 'image/jpeg' });
    expect(await preparePhoto(file, controller.signal)).toEqual({
      ok: false,
      error: { code: 'CANCELLED' },
    });
  });

  it('returns IMAGE_DECODE_FAILED when decoding throws', async () => {
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => {
        throw new Error('corrupt bytes');
      }),
    );
    const file = new File(['bad'], 'corrupt.jpg', { type: 'image/jpeg' });
    expect(await preparePhoto(file)).toEqual({
      ok: false,
      error: { code: 'IMAGE_DECODE_FAILED' },
    });
  });

  it('downscales images exceeding 1600px without upscaling smaller images', async () => {
    const largeBitmap = installCanvasMocks({
      sourceWidth: 3200,
      sourceHeight: 1600,
      onConvertToBlob: mimeType => new Blob(['normalized-jpeg'], { type: mimeType }),
    });

    const largeFile = new File(['raw-webp'], 'coat.webp', { type: 'image/webp' });
    const largeResult = await preparePhoto(largeFile);
    expect(largeResult.ok).toBe(true);
    if (largeResult.ok) {
      expect(largeResult.value.width).toBe(1600);
      expect(largeResult.value.height).toBe(800);
      expect(largeResult.value.mimeType).toBe('image/jpeg');
    }
    expect(largeBitmap.close).toHaveBeenCalledTimes(1);

    installCanvasMocks({
      sourceWidth: 640,
      sourceHeight: 480,
      onConvertToBlob: mimeType => new Blob(['small-png'], { type: mimeType }),
    });
    const smallFile = new File(['raw-png'], 'cap.png', { type: 'image/png' });
    const smallResult = await preparePhoto(smallFile);
    expect(smallResult.ok).toBe(true);
    if (smallResult.ok) {
      expect(smallResult.value.width).toBe(640);
      expect(smallResult.value.height).toBe(480);
      expect(smallResult.value.mimeType).toBe('image/png');
    }
  });

  it('falls back from oversized PNG to JPEG within 2 MiB and rejects if still too large', async () => {
    installCanvasMocks({
      sourceWidth: 1200,
      sourceHeight: 1200,
      onConvertToBlob: (mimeType, quality) => {
        if (mimeType === 'image/png') {
          return new Blob([new Uint8Array(LIMITS.storedPhotoBytes + 100)], { type: 'image/png' });
        }
        if ((quality ?? 1) <= 0.8) {
          return new Blob(['compressed-jpeg'], { type: 'image/jpeg' });
        }
        return new Blob([new Uint8Array(LIMITS.storedPhotoBytes + 10)], { type: 'image/jpeg' });
      },
    });

    const pngFile = new File(['big-png'], 'sweater.png', { type: 'image/png' });
    const fallbackResult = await preparePhoto(pngFile);
    expect(fallbackResult.ok).toBe(true);
    if (fallbackResult.ok) {
      expect(fallbackResult.value.mimeType).toBe('image/jpeg');
      expect(fallbackResult.value.blob.size).toBeLessThanOrEqual(LIMITS.storedPhotoBytes);
    }

    installCanvasMocks({
      sourceWidth: 1200,
      sourceHeight: 1200,
      onConvertToBlob: mimeType =>
        new Blob([new Uint8Array(LIMITS.storedPhotoBytes + 50)], { type: mimeType }),
    });
    const stillTooLarge = await preparePhoto(pngFile);
    expect(stillTooLarge).toEqual({
      ok: false,
      error: { code: 'IMAGE_TOO_LARGE' },
    });
  });

  it('returns CANCELLED and closes bitmap when aborted during decode', async () => {
    const controller = new AbortController();
    const bitmap: MockBitmap = { width: 400, height: 400, close: vi.fn() };
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => {
        controller.abort();
        return bitmap;
      }),
    );

    const file = new File(['raw'], 'jacket.jpg', { type: 'image/jpeg' });
    expect(await preparePhoto(file, controller.signal)).toEqual({
      ok: false,
      error: { code: 'CANCELLED' },
    });
    expect(bitmap.close).toHaveBeenCalledTimes(1);
  });
});
