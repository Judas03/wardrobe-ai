import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type {
  PhotoPreparationErrorCode,
  PhotoTaggingService,
  RepositoryErrorCode,
  WardrobeRepositoryV1,
} from '../../src/domain/index.js';
import { WardrobeScreen } from '../../src/features/wardrobe/WardrobeScreen.js';
import {
  getPhotoPrepErrorMessage,
  getPhotoTaggingErrorMessage,
  getRepositoryErrorMessage,
  type PhotoTaggingErrorCode,
} from '../../src/features/wardrobe/errorMessages.js';
import {
  formatTagList,
  parseTagList,
  validateGarmentDraftFields,
} from '../../src/features/wardrobe/tagUtils.js';

describe('tagUtils', () => {
  it('trims and deduplicates comma-separated tag lists', () => {
    expect(parseTagList(' navy , white, navy , , slate ')).toEqual(['navy', 'white', 'slate']);
    expect(formatTagList(['navy', 'white'])).toBe('navy, white');
  });

  it('validates label, max 3 tags per field, and schema rules', () => {
    expect(
      validateGarmentDraftFields({
        label: '   ',
        category: 'TOP',
        colorsText: 'navy',
        pattern: '',
        stylesText: '',
        occasionHintsText: '',
      }).ok,
    ).toBe(false);

    expect(
      validateGarmentDraftFields({
        label: 'Linen shirt',
        category: 'TOP',
        colorsText: 'a, b, c, d',
        pattern: '',
        stylesText: '',
        occasionHintsText: '',
      }).ok,
    ).toBe(false);

    const valid = validateGarmentDraftFields({
      label: '  Linen shirt  ',
      category: 'TOP',
      colorsText: 'navy, white',
      pattern: '   ',
      stylesText: 'casual',
      occasionHintsText: 'office, weekend',
    });
    expect(valid).toEqual({
      ok: true,
      label: 'Linen shirt',
      tags: {
        category: 'TOP',
        colors: ['navy', 'white'],
        pattern: null,
        styles: ['casual'],
        occasionHints: ['office', 'weekend'],
      },
    });
  });
});

describe('errorMessages', () => {
  it('provides non-empty messages for every contract error code', () => {
    const repoCodes: RepositoryErrorCode[] = [
      'INVALID_INPUT',
      'NOT_FOUND',
      'STALE_REVISION',
      'NOT_AVAILABLE',
      'DUPLICATE_ITEMS',
      'INCOMPLETE_OUTFIT',
      'ACTIVE_WEAR',
      'WEAR_ALREADY_FINISHED',
      'INVALID_WEAR_STATE',
      'QUOTA_EXCEEDED',
      'STORAGE_UNAVAILABLE',
      'TRANSACTION_FAILED',
    ];
    for (const code of repoCodes) {
      expect(getRepositoryErrorMessage(code).length).toBeGreaterThan(10);
    }

    const prepCodes: PhotoPreparationErrorCode[] = [
      'UNSUPPORTED_IMAGE',
      'IMAGE_TOO_LARGE',
      'IMAGE_DECODE_FAILED',
      'CANCELLED',
    ];
    for (const code of prepCodes) {
      expect(getPhotoPrepErrorMessage(code).length).toBeGreaterThan(10);
    }
    expect(getPhotoPrepErrorMessage('UNSUPPORTED_IMAGE')).toMatch(/JPEG|PNG|WebP/);

    const taggingCodes: PhotoTaggingErrorCode[] = [
      'NOT_CONFIGURED',
      'CANCELLED',
      'TIMEOUT',
      'INFERENCE_FAILED',
      'INVALID_RESPONSE',
      'UNVERIFIED_SOURCE',
    ];
    for (const code of taggingCodes) {
      expect(getPhotoTaggingErrorMessage(code).length).toBeGreaterThan(10);
    }
  });
});

describe('WardrobeScreen SSR render and contract conformance', () => {
  it('renders WardrobeScreen cleanly with injected WardrobeScreenProps', () => {
    const stubRepo = {
      listGarments: async () => ({ ok: true as const, value: [] }),
    } as unknown as WardrobeRepositoryV1;

    const stubTagging: PhotoTaggingService = {
      analyzePhoto: async () => ({ ok: false, error: { code: 'NOT_CONFIGURED' } }),
    };

    const html = renderToStaticMarkup(
      <WardrobeScreen
        repository={stubRepo}
        photoTagging={stubTagging}
        onWardrobeChanged={() => {}}
      />,
    );

    expect(html).toContain('Wardrobe Storage');
    expect(html).toContain('Add garment photo');
    expect(html).toContain('Export local data (JSON)');
    expect(html).toContain('Delete all local data');
  });
});
