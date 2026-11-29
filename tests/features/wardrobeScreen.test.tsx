import { describe, expect, it, vi } from 'vitest';
import { InferenceSource } from 'firebase/ai';
import { renderToStaticMarkup } from 'react-dom/server';
import type {
  PhotoInput,
  PhotoPreparationErrorCode,
  PhotoTaggingResult,
  PhotoTaggingService,
  RepositoryErrorCode,
  Result,
  WardrobeRepositoryV1,
} from '../../src/domain/index.js';
import { WardrobeScreen } from '../../src/features/wardrobe/WardrobeScreen.js';
import {
  createAddPhotoWorkflow,
  type AddPhotoWorkflowState,
} from '../../src/features/wardrobe/addPhotoWorkflow.js';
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
  });
});

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makePhotoInput(tag: string): PhotoInput {
  return {
    blob: new Blob([tag], { type: 'image/jpeg' }),
    mimeType: 'image/jpeg',
    width: 100,
    height: 100,
  };
}

describe('addPhotoWorkflow stale and aborted AI response regression tests', () => {
  type TaggingRes = Result<PhotoTaggingResult, { code: PhotoTaggingErrorCode }>;

  it('rejects a late AI REVIEW response after cancelAnalysis() without updating draft tags', async () => {
    const deferred = createDeferred<TaggingRes>();
    const signals: AbortSignal[] = [];
    const states: AddPhotoWorkflowState[] = [];

    const workflow = createAddPhotoWorkflow({
      preparePhoto: async file => ({ ok: true, value: makePhotoInput(file.name) }),
      analyzePhoto: async ({ signal }) => {
        if (signal) signals.push(signal);
        return deferred.promise;
      },
      createObjectUrl: () => 'blob:photo-1',
      revokeObjectUrl: vi.fn(),
      onStateChange: state => states.push(state),
    });

    await workflow.selectFile(new File(['a'], 'a.jpg', { type: 'image/jpeg' }));
    const initialDraft = workflow.getState().draft!;
    workflow.updateDraft({ ...initialDraft, label: 'User Manual Shirt', colorsText: 'white' });

    const analyzePromise = workflow.analyzePhoto();
    expect(workflow.getState().isAnalyzingPhoto).toBe(true);
    expect(signals[0]?.aborted).toBe(false);

    workflow.cancelAnalysis();
    expect(signals[0]?.aborted).toBe(true);
    expect(workflow.getState().isAnalyzingPhoto).toBe(false);
    expect(workflow.getState().taggingNotice?.text).toBe(getPhotoTaggingErrorMessage('CANCELLED'));

    // Late response arrives despite abort; must be ignored.
    deferred.resolve({
      ok: true,
      value: {
        kind: 'REVIEW',
        inferenceSource: InferenceSource.IN_CLOUD,
        hints: {
          category: 'LAYER',
          colors: ['red', 'black'],
          pattern: 'plaid',
          styles: ['grunge'],
          occasionHints: ['concert'],
        },
      },
    });
    await analyzePromise;

    const finalState = workflow.getState();
    expect(finalState.isAnalyzingPhoto).toBe(false);
    expect(finalState.draft?.tagOrigin).toBe('MANUAL');
    expect(finalState.draft?.category).toBe('TOP');
    expect(finalState.draft?.colorsText).toBe('white');
    expect(finalState.draft?.label).toBe('User Manual Shirt');
    expect(finalState.taggingNotice?.text).toBe(getPhotoTaggingErrorMessage('CANCELLED'));
    expect(states.at(-1)).toEqual(finalState);
  });

  it('rejects a late AI response for Photo A after switching to Photo B', async () => {
    const deferredA = createDeferred<TaggingRes>();
    const signals: AbortSignal[] = [];
    const revokedUrls: string[] = [];
    let urlSeq = 0;

    const workflow = createAddPhotoWorkflow({
      preparePhoto: async file => ({ ok: true, value: makePhotoInput(file.name) }),
      analyzePhoto: async ({ signal }) => {
        if (signal) signals.push(signal);
        return deferredA.promise;
      },
      createObjectUrl: () => `blob:photo-${++urlSeq}`,
      revokeObjectUrl: url => revokedUrls.push(url),
      onStateChange: () => {},
    });

    await workflow.selectFile(new File(['a'], 'a.jpg', { type: 'image/jpeg' }));
    const analyzeA = workflow.analyzePhoto();
    expect(workflow.getState().isAnalyzingPhoto).toBe(true);

    // User switches to Photo B while Photo A analysis is in flight.
    await workflow.selectFile(new File(['b'], 'b.jpg', { type: 'image/jpeg' }));
    expect(signals[0]?.aborted).toBe(true);
    expect(revokedUrls).toEqual(['blob:photo-1']);
    expect(workflow.getState().previewUrl).toBe('blob:photo-2');
    expect(workflow.getState().isAnalyzingPhoto).toBe(false);

    // Late Photo A AI response resolves; must not overwrite Photo B's draft or notice.
    deferredA.resolve({
      ok: true,
      value: {
        kind: 'REVIEW',
        inferenceSource: InferenceSource.ON_DEVICE,
        hints: {
          category: 'SHOES',
          colors: ['brown'],
          pattern: null,
          styles: ['formal'],
          occasionHints: ['office'],
        },
      },
    });
    await analyzeA;

    const stateAfterLateA = workflow.getState();
    expect(stateAfterLateA.previewUrl).toBe('blob:photo-2');
    expect(stateAfterLateA.draft?.category).toBe('TOP');
    expect(stateAfterLateA.draft?.colorsText).toBe('');
    expect(stateAfterLateA.draft?.tagOrigin).toBe('MANUAL');
    expect(stateAfterLateA.taggingNotice).toBeNull();
  });

  it('ignores stale Request 1 after cancel + restart so Request 2 completes cleanly', async () => {
    const req1 = createDeferred<TaggingRes>();
    const req2 = createDeferred<TaggingRes>();
    let callCount = 0;

    const workflow = createAddPhotoWorkflow({
      preparePhoto: async file => ({ ok: true, value: makePhotoInput(file.name) }),
      analyzePhoto: async () => {
        callCount += 1;
        return callCount === 1 ? req1.promise : req2.promise;
      },
      createObjectUrl: () => 'blob:photo-1',
      revokeObjectUrl: () => {},
      onStateChange: () => {},
    });

    await workflow.selectFile(new File(['a'], 'a.jpg', { type: 'image/jpeg' }));
    const p1 = workflow.analyzePhoto();
    workflow.cancelAnalysis();

    const p2 = workflow.analyzePhoto();
    expect(workflow.getState().isAnalyzingPhoto).toBe(true);

    // Request 1 arrives late while Request 2 is still in flight: must NOT clear isAnalyzingPhoto.
    req1.resolve({
      ok: true,
      value: {
        kind: 'REVIEW',
        inferenceSource: InferenceSource.IN_CLOUD,
        hints: {
          category: 'ACCESSORY',
          colors: ['gold'],
          pattern: null,
          styles: ['vintage'],
          occasionHints: [],
        },
      },
    });
    await p1;
    expect(workflow.getState().isAnalyzingPhoto).toBe(true);
    expect(workflow.getState().draft?.category).toBe('TOP');

    // Now Request 2 finishes.
    req2.resolve({
      ok: true,
      value: {
        kind: 'REVIEW',
        inferenceSource: InferenceSource.ON_DEVICE,
        hints: {
          category: 'BOTTOM',
          colors: ['navy'],
          pattern: 'solid',
          styles: ['casual'],
          occasionHints: ['weekend'],
        },
      },
    });
    await p2;

    expect(workflow.getState().isAnalyzingPhoto).toBe(false);
    expect(workflow.getState().draft?.category).toBe('BOTTOM');
    expect(workflow.getState().draft?.colorsText).toBe('navy');
    expect(workflow.getState().draft?.tagOrigin).toBe('AI_ASSISTED_REVIEW');
  });

  it('ignores late CLEARER_PHOTO, INFERENCE_FAILED, and rejected promises after cancel', async () => {
    const reqClearer = createDeferred<TaggingRes>();
    const reqReject = createDeferred<TaggingRes>();
    let call = 0;

    const workflow = createAddPhotoWorkflow({
      preparePhoto: async file => ({ ok: true, value: makePhotoInput(file.name) }),
      analyzePhoto: async () => {
        call += 1;
        return call === 1 ? reqClearer.promise : reqReject.promise;
      },
      createObjectUrl: () => 'blob:photo-1',
      revokeObjectUrl: () => {},
      onStateChange: () => {},
    });

    await workflow.selectFile(new File(['a'], 'a.jpg', { type: 'image/jpeg' }));

    const p1 = workflow.analyzePhoto();
    workflow.cancelAnalysis();
    reqClearer.resolve({
      ok: true,
      value: {
        kind: 'CLEARER_PHOTO',
        message: 'Too blurry',
        inferenceSource: InferenceSource.IN_CLOUD,
      },
    });
    await p1;
    expect(workflow.getState().taggingNotice?.text).toBe(getPhotoTaggingErrorMessage('CANCELLED'));

    const p2 = workflow.analyzePhoto();
    workflow.cancelAnalysis();
    reqReject.reject(new Error('network drop'));
    await p2;
    expect(workflow.getState().taggingNotice?.text).toBe(getPhotoTaggingErrorMessage('CANCELLED'));
  });

  it('ignores a slow preparePhoto for Photo A if Photo B finishes first', async () => {
    const prepA = createDeferred<Result<PhotoInput, { code: PhotoPreparationErrorCode }>>();
    const prepB = createDeferred<Result<PhotoInput, { code: PhotoPreparationErrorCode }>>();
    const revoked: string[] = [];
    let urlCount = 0;

    const workflow = createAddPhotoWorkflow({
      preparePhoto: async file => (file.name === 'a.jpg' ? prepA.promise : prepB.promise),
      analyzePhoto: async () => ({ ok: false, error: { code: 'NOT_CONFIGURED' } }),
      createObjectUrl: () => `blob:url-${++urlCount}`,
      revokeObjectUrl: url => revoked.push(url),
      onStateChange: () => {},
    });

    const selectA = workflow.selectFile(new File(['a'], 'a.jpg', { type: 'image/jpeg' }));
    const selectB = workflow.selectFile(new File(['b'], 'b.jpg', { type: 'image/jpeg' }));

    prepB.resolve({ ok: true, value: makePhotoInput('b') });
    await selectB;
    expect(workflow.getState().previewUrl).toBe('blob:url-1');

    prepA.resolve({ ok: true, value: makePhotoInput('a') });
    await selectA;
    expect(workflow.getState().previewUrl).toBe('blob:url-1');
    expect(revoked).toEqual([]);
  });

  it('aborts in-flight analysis, revokes preview URL, and ignores late response on reset()', async () => {
    const deferred = createDeferred<TaggingRes>();
    const revoked: string[] = [];
    const signals: AbortSignal[] = [];

    const workflow = createAddPhotoWorkflow({
      preparePhoto: async file => ({ ok: true, value: makePhotoInput(file.name) }),
      analyzePhoto: async ({ signal }) => {
        if (signal) signals.push(signal);
        return deferred.promise;
      },
      createObjectUrl: () => 'blob:photo-reset',
      revokeObjectUrl: url => revoked.push(url),
      onStateChange: () => {},
    });

    await workflow.selectFile(new File(['a'], 'a.jpg', { type: 'image/jpeg' }));
    const p = workflow.analyzePhoto();

    workflow.reset();
    expect(signals[0]?.aborted).toBe(true);
    expect(revoked).toEqual(['blob:photo-reset']);
    expect(workflow.getState()).toEqual({
      isPreparingPhoto: false,
      photo: null,
      previewUrl: null,
      draft: null,
      isAnalyzingPhoto: false,
      prepError: null,
      taggingNotice: null,
    });

    deferred.resolve({
      ok: true,
      value: {
        kind: 'REVIEW',
        inferenceSource: InferenceSource.IN_CLOUD,
        hints: {
          category: 'ONE_PIECE',
          colors: ['black'],
          pattern: null,
          styles: [],
          occasionHints: [],
        },
      },
    });
    await p;
    expect(workflow.getState().draft).toBeNull();
    expect(workflow.getState().taggingNotice).toBeNull();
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
