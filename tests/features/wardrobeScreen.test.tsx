import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type {
  PhotoPreparationErrorCode,
  PhotoTaggingService,
  RepositoryErrorCode,
  WardrobeRepositoryV1,
} from '../../src/domain/index.js';
import { GarmentForm, type GarmentDraft } from '../../src/features/wardrobe/GarmentForm.js';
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
    expect(getPhotoTaggingErrorMessage('INFERENCE_FAILED').toLowerCase()).not.toContain(
      'remains local',
    );
    expect(getPhotoTaggingErrorMessage('INFERENCE_FAILED')).toMatch(/Google|sent/i);
  });
});

describe('GarmentForm approval clearing and analysis-disabled safeguards', () => {
  function baseDraft(overrides?: Partial<GarmentDraft>): GarmentDraft {
    return {
      label: 'Navy shirt',
      category: 'TOP',
      colorsText: 'navy',
      pattern: 'solid',
      stylesText: 'casual',
      occasionHintsText: 'weekend',
      availability: 'AVAILABLE',
      ownerApproved: true,
      tagOrigin: 'AI_ASSISTED_REVIEW',
      ...overrides,
    };
  }

  it('requires explicit availability choice and disables submit when ownerApproved is false or disabled=true', () => {
    const missingAvailability = renderToStaticMarkup(
      <GarmentForm
        mode="create"
        draft={baseDraft({ availability: '', ownerApproved: true })}
        disabled={false}
        submitting={false}
        validationError={null}
        onChange={() => {}}
        onSubmit={() => {}}
        onCancel={() => {}}
      />,
    );
    expect(missingAvailability).toMatch(/<button[^>]*type="submit"[^>]*disabled=""/);

    const duringAnalysis = renderToStaticMarkup(
      <GarmentForm
        mode="create"
        draft={baseDraft({ availability: 'AVAILABLE', ownerApproved: true })}
        disabled={true}
        submitting={false}
        validationError={null}
        onChange={() => {}}
        onSubmit={() => {}}
        onCancel={() => {}}
      />,
    );
    expect(duringAnalysis).toMatch(/<button[^>]*type="submit"[^>]*disabled=""/);
    expect(duringAnalysis).toMatch(/<input[^>]*type="checkbox"[^>]*disabled=""/);
    expect(duringAnalysis).toMatch(/<input[^>]*type="text"[^>]*disabled=""/);
  });

  it('clears ownerApproved whenever any non-approval field changes via React element handler', () => {
    const changes: GarmentDraft[] = [];
    const element = GarmentForm({
      mode: 'create',
      draft: baseDraft({ ownerApproved: true }),
      disabled: false,
      submitting: false,
      validationError: null,
      onChange: next => changes.push(next),
      onSubmit: vi.fn(),
      onCancel: vi.fn(),
    });

    // Walk rendered React element tree to collect all onChange callbacks.
    const handlers: ((event: { target: { value?: string; checked?: boolean } }) => void)[] = [];
    function collect(node: unknown): void {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) {
        node.forEach(collect);
        return;
      }
      const el = node as { props?: { onChange?: (e: unknown) => void; children?: unknown } };
      if (el.props?.onChange) {
        handlers.push(el.props.onChange as (event: { target: { value?: string; checked?: boolean } }) => void);
      }
      if (el.props?.children) {
        collect(el.props.children);
      }
    }
    collect(element);

    // 7 field controls (label, category, colors, pattern, styles, occasionHints, availability) + 1 approval checkbox = 8.
    expect(handlers).toHaveLength(8);
    for (let i = 0; i < 7; i += 1) {
      handlers[i]({ target: { value: i === 1 ? 'LAYER' : i === 6 ? 'LAUNDRY' : 'edited' } });
      expect(changes.at(-1)?.ownerApproved).toBe(false);
    }
    handlers[7]({ target: { checked: true } });
    expect(changes.at(-1)?.ownerApproved).toBe(true);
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
