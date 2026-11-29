import type {
  PhotoInput,
  PhotoTaggingResult,
  PhotoTaggingService,
  PreparePhoto,
  Result,
} from '../../domain/index.js';
import type { GarmentDraft } from './GarmentForm.js';
import {
  getPhotoPrepErrorMessage,
  getPhotoTaggingErrorMessage,
  type PhotoTaggingErrorCode,
} from './errorMessages.js';
import { formatTagList } from './tagUtils.js';

export function createEmptyGarmentDraft(): GarmentDraft {
  return {
    label: '',
    category: 'TOP',
    colorsText: '',
    pattern: '',
    stylesText: '',
    occasionHintsText: '',
    availability: 'AVAILABLE',
    ownerApproved: false,
    tagOrigin: 'MANUAL',
  };
}

export interface AddPhotoWorkflowState {
  isPreparingPhoto: boolean;
  photo: PhotoInput | null;
  previewUrl: string | null;
  draft: GarmentDraft | null;
  isAnalyzingPhoto: boolean;
  prepError: string | null;
  taggingNotice: { kind: 'info' | 'error'; text: string } | null;
}

export interface AddPhotoWorkflowDeps {
  preparePhoto: PreparePhoto;
  analyzePhoto: PhotoTaggingService['analyzePhoto'];
  createObjectUrl: (blob: Blob) => string;
  revokeObjectUrl: (url: string) => void;
  onStateChange: (state: AddPhotoWorkflowState) => void;
}

export interface AddPhotoWorkflow {
  getState(): AddPhotoWorkflowState;
  selectFile(file: File): Promise<void>;
  cancelPhotoPrep(): void;
  analyzePhoto(): Promise<void>;
  cancelAnalysis(): void;
  updateDraft(next: GarmentDraft): void;
  reset(): void;
}

function createInitialState(): AddPhotoWorkflowState {
  return {
    isPreparingPhoto: false,
    photo: null,
    previewUrl: null,
    draft: null,
    isAnalyzingPhoto: false,
    prepError: null,
    taggingNotice: null,
  };
}

/**
 * Coordinates photo preparation and optional AI tagging with monotonic request/session
 * IDs and AbortControllers so cancelled or outdated responses never mutate active state.
 */
export function createAddPhotoWorkflow(deps: AddPhotoWorkflowDeps): AddPhotoWorkflow {
  let state = createInitialState();
  let draftSessionId = 0;
  let taggingRequestId = 0;
  let prepAbortController: AbortController | null = null;
  let taggingAbortController: AbortController | null = null;

  const setState = (next: AddPhotoWorkflowState) => {
    state = next;
    deps.onStateChange(state);
  };

  const revokeCurrentPreview = () => {
    if (state.previewUrl) {
      deps.revokeObjectUrl(state.previewUrl);
    }
  };

  return {
    getState() {
      return state;
    },

    async selectFile(file: File) {
      const sessionId = ++draftSessionId;
      taggingRequestId += 1;
      prepAbortController?.abort();
      taggingAbortController?.abort();
      taggingAbortController = null;

      const controller = new AbortController();
      prepAbortController = controller;

      revokeCurrentPreview();
      setState({
        isPreparingPhoto: true,
        photo: null,
        previewUrl: null,
        draft: null,
        isAnalyzingPhoto: false,
        prepError: null,
        taggingNotice: null,
      });

      let prepared: Awaited<ReturnType<PreparePhoto>>;
      try {
        prepared = await deps.preparePhoto(file, controller.signal);
      } catch {
        prepared = { ok: false, error: { code: 'IMAGE_DECODE_FAILED' } };
      }

      if (sessionId !== draftSessionId || controller.signal.aborted) {
        return;
      }
      if (prepAbortController === controller) {
        prepAbortController = null;
      }

      if (!prepared.ok) {
        setState({
          ...state,
          isPreparingPhoto: false,
          prepError: getPhotoPrepErrorMessage(prepared.error.code),
        });
        return;
      }

      const previewUrl = deps.createObjectUrl(prepared.value.blob);
      if (sessionId !== draftSessionId || controller.signal.aborted) {
        deps.revokeObjectUrl(previewUrl);
        return;
      }

      setState({
        isPreparingPhoto: false,
        photo: prepared.value,
        previewUrl,
        draft: createEmptyGarmentDraft(),
        isAnalyzingPhoto: false,
        prepError: null,
        taggingNotice: null,
      });
    },

    cancelPhotoPrep() {
      if (!state.isPreparingPhoto && !prepAbortController) {
        return;
      }
      draftSessionId += 1;
      prepAbortController?.abort();
      prepAbortController = null;
      setState({
        ...state,
        isPreparingPhoto: false,
      });
    },

    async analyzePhoto() {
      const photo = state.photo;
      if (!photo || !state.draft || state.isAnalyzingPhoto) {
        return;
      }

      const sessionId = draftSessionId;
      const requestId = ++taggingRequestId;
      taggingAbortController?.abort();
      const controller = new AbortController();
      taggingAbortController = controller;

      setState({
        ...state,
        isAnalyzingPhoto: true,
        taggingNotice: null,
      });

      let result: Result<PhotoTaggingResult, { code: PhotoTaggingErrorCode }>;
      try {
        result = await deps.analyzePhoto({
          photo,
          consent: { kind: 'SEND_THIS_PHOTO', granted: true },
          signal: controller.signal,
        });
      } catch {
        if (sessionId !== draftSessionId || requestId !== taggingRequestId || controller.signal.aborted) {
          return;
        }
        result = { ok: false, error: { code: 'INFERENCE_FAILED' } };
      }

      // Reject aborted or outdated responses (e.g. after cancelAnalysis or photo switch).
      if (sessionId !== draftSessionId || requestId !== taggingRequestId || controller.signal.aborted) {
        return;
      }
      if (taggingAbortController === controller) {
        taggingAbortController = null;
      }

      if (!result.ok) {
        setState({
          ...state,
          isAnalyzingPhoto: false,
          taggingNotice: {
            kind: result.error.code === 'CANCELLED' ? 'info' : 'error',
            text: getPhotoTaggingErrorMessage(result.error.code),
          },
        });
        return;
      }

      if (result.value.kind === 'CLEARER_PHOTO') {
        setState({
          ...state,
          isAnalyzingPhoto: false,
          taggingNotice: { kind: 'info', text: result.value.message },
        });
        return;
      }

      const { hints, inferenceSource } = result.value;
      const currentDraft = state.draft;
      setState({
        ...state,
        isAnalyzingPhoto: false,
        draft: currentDraft
          ? {
              ...currentDraft,
              category: hints.category,
              colorsText: formatTagList(hints.colors),
              pattern: hints.pattern ?? '',
              stylesText: formatTagList(hints.styles),
              occasionHintsText: formatTagList(hints.occasionHints),
              tagOrigin: 'AI_ASSISTED_REVIEW',
              ownerApproved: false,
            }
          : null,
        taggingNotice: {
          kind: 'info',
          text: `Suggested tags loaded (${inferenceSource}). Review and edit them, then check approval to save.`,
        },
      });
    },

    cancelAnalysis() {
      if (!state.isAnalyzingPhoto && !taggingAbortController) {
        return;
      }
      taggingRequestId += 1;
      taggingAbortController?.abort();
      taggingAbortController = null;
      setState({
        ...state,
        isAnalyzingPhoto: false,
        taggingNotice: {
          kind: 'info',
          text: getPhotoTaggingErrorMessage('CANCELLED'),
        },
      });
    },

    updateDraft(next: GarmentDraft) {
      if (!state.draft) {
        return;
      }
      setState({
        ...state,
        draft: next,
      });
    },

    reset() {
      draftSessionId += 1;
      taggingRequestId += 1;
      prepAbortController?.abort();
      taggingAbortController?.abort();
      prepAbortController = null;
      taggingAbortController = null;
      revokeCurrentPreview();
      setState(createInitialState());
    },
  };
}
