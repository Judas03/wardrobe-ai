import {
  LIMITS,
  photoInputSchema,
  type PhotoInput,
  type PhotoPreparationErrorCode,
  type PreparePhoto,
  type Result,
} from '../../domain/index.js';

const SUPPORTED_INPUT_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const PNG_FALLBACK_JPEG_QUALITIES = [0.92, 0.85, 0.78, 0.7, 0.6] as const;
const JPEG_QUALITIES = [0.9, 0.82, 0.74, 0.65, 0.55] as const;

type PrepResult = Result<PhotoInput, { code: PhotoPreparationErrorCode }>;

function prepError(code: PhotoPreparationErrorCode): PrepResult {
  return { ok: false, error: { code } };
}

interface DecodedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}

function decodeWithImageElement(file: File): Promise<DecodedImage> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return Promise.reject(new Error('No image decoder available'));
  }
  const objectUrl = URL.createObjectURL(file);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      resolve({
        source: img,
        width: img.naturalWidth,
        height: img.naturalHeight,
        cleanup: () => URL.revokeObjectURL(objectUrl),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Image element decode failed'));
    };
    img.src = objectUrl;
  });
}

async function decodeImage(file: File): Promise<DecodedImage> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      };
    } catch {
      try {
        const bitmap = await createImageBitmap(file);
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          cleanup: () => bitmap.close(),
        };
      } catch {
        return decodeWithImageElement(file);
      }
    }
  }
  return decodeWithImageElement(file);
}

interface RenderSurface {
  draw(source: CanvasImageSource, width: number, height: number, fillWhite: boolean): boolean;
  toBlob(mimeType: 'image/jpeg' | 'image/png', quality?: number): Promise<Blob | null>;
}

function createRenderSurface(width: number, height: number): RenderSurface | null {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    return {
      draw(source, targetWidth, targetHeight, fillWhite) {
        ctx.clearRect(0, 0, targetWidth, targetHeight);
        if (fillWhite) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, targetWidth, targetHeight);
        }
        ctx.drawImage(source, 0, 0, targetWidth, targetHeight);
        return true;
      },
      toBlob(mimeType, quality) {
        return canvas.convertToBlob({ type: mimeType, quality });
      },
    };
  }

  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    return {
      draw(source, targetWidth, targetHeight, fillWhite) {
        ctx.clearRect(0, 0, targetWidth, targetHeight);
        if (fillWhite) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, targetWidth, targetHeight);
        }
        ctx.drawImage(source, 0, 0, targetWidth, targetHeight);
        return true;
      },
      toBlob(mimeType, quality) {
        return new Promise(resolve => {
          canvas.toBlob(blob => resolve(blob), mimeType, quality);
        });
      },
    };
  }

  return null;
}

function normalizeBlobType(blob: Blob, mimeType: 'image/jpeg' | 'image/png'): Blob {
  return blob.type === mimeType ? blob : blob.slice(0, blob.size, mimeType);
}

async function encodeWithinLimit(
  surface: RenderSurface,
  source: CanvasImageSource,
  width: number,
  height: number,
  inputMime: string,
  signal?: AbortSignal,
): Promise<PrepResult> {
  if (inputMime === 'image/png') {
    surface.draw(source, width, height, false);
    const pngBlob = await surface.toBlob('image/png');
    if (signal?.aborted) return prepError('CANCELLED');
    if (pngBlob && pngBlob.size > 0 && pngBlob.size <= LIMITS.storedPhotoBytes) {
      const normalized = normalizeBlobType(pngBlob, 'image/png');
      const candidate: PhotoInput = { blob: normalized, mimeType: 'image/png', width, height };
      if (photoInputSchema.safeParse(candidate).success) {
        return { ok: true, value: candidate };
      }
    }
  }

  const qualities = inputMime === 'image/png' ? PNG_FALLBACK_JPEG_QUALITIES : JPEG_QUALITIES;
  surface.draw(source, width, height, true);

  let lastNonEmptyBlob: Blob | null = null;
  for (const quality of qualities) {
    if (signal?.aborted) return prepError('CANCELLED');
    const jpegBlob = await surface.toBlob('image/jpeg', quality);
    if (signal?.aborted) return prepError('CANCELLED');
    if (!jpegBlob || jpegBlob.size === 0) continue;
    lastNonEmptyBlob = jpegBlob;
    if (jpegBlob.size <= LIMITS.storedPhotoBytes) {
      const normalized = normalizeBlobType(jpegBlob, 'image/jpeg');
      const candidate: PhotoInput = { blob: normalized, mimeType: 'image/jpeg', width, height };
      if (photoInputSchema.safeParse(candidate).success) {
        return { ok: true, value: candidate };
      }
    }
  }

  if (lastNonEmptyBlob && lastNonEmptyBlob.size > LIMITS.storedPhotoBytes) {
    return prepError('IMAGE_TOO_LARGE');
  }
  return prepError('IMAGE_DECODE_FAILED');
}

/**
 * Decodes a JPEG/PNG/WebP upload, applies EXIF orientation, downscales to <= 1600px
 * without upscaling, strips metadata via fresh canvas re-encoding, and enforces <= 2 MiB.
 */
export const preparePhoto: PreparePhoto = async (file, signal) => {
  if (signal?.aborted) {
    return prepError('CANCELLED');
  }

  const normalizedInputType = file.type.toLowerCase();
  if (!SUPPORTED_INPUT_TYPES.has(normalizedInputType)) {
    return prepError('UNSUPPORTED_IMAGE');
  }
  if (file.size === 0) {
    return prepError('IMAGE_DECODE_FAILED');
  }
  if (file.size > LIMITS.originalImageBytes) {
    return prepError('IMAGE_TOO_LARGE');
  }

  let decoded: DecodedImage;
  try {
    decoded = await decodeImage(file);
  } catch {
    return signal?.aborted ? prepError('CANCELLED') : prepError('IMAGE_DECODE_FAILED');
  }

  try {
    if (signal?.aborted) {
      return prepError('CANCELLED');
    }
    if (decoded.width <= 0 || decoded.height <= 0) {
      return prepError('IMAGE_DECODE_FAILED');
    }

    const maxEdge = Math.max(decoded.width, decoded.height);
    const scale = maxEdge > LIMITS.photoEdge ? LIMITS.photoEdge / maxEdge : 1;
    const width = Math.max(1, Math.round(decoded.width * scale));
    const height = Math.max(1, Math.round(decoded.height * scale));

    const surface = createRenderSurface(width, height);
    if (!surface) {
      return prepError('IMAGE_DECODE_FAILED');
    }

    return await encodeWithinLimit(surface, decoded.source, width, height, normalizedInputType, signal);
  } catch {
    return signal?.aborted ? prepError('CANCELLED') : prepError('IMAGE_DECODE_FAILED');
  } finally {
    decoded.cleanup();
  }
};
