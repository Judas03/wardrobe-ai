import { useCallback, useEffect, useRef, useState } from 'react';
import { browserPhotoAIConfig, developmentAppCheckEnabled } from '../../ai/browserConfig.js';
import { PHOTO_GENERATION_CONFIG, PHOTO_INSTRUCTION } from '../../ai/photoProtocol.js';
import type {
  Availability,
  Garment,
  Id,
  PhotoInput,
  WardrobeScreenProps,
} from '../../domain/index.js';
import {
  readStoragePersistenceStatus,
  requestPersistentStorage,
  type StoragePersistenceStatus,
} from '../../pwa/storagePersistence.js';
import { GarmentForm, type GarmentDraft, type ManualAvailability } from './GarmentForm.js';
import {
  getPhotoPrepErrorMessage,
  getPhotoTaggingErrorMessage,
  getRepositoryErrorMessage,
} from './errorMessages.js';
import { preparePhoto } from './preparePhoto.js';
import {
  CATEGORY_LABELS,
  formatTagList,
  validateGarmentDraftFields,
} from './tagUtils.js';

type AvailabilityFilter = 'ALL' | Availability;

const FILTER_OPTIONS: readonly { value: AvailabilityFilter; label: string }[] = [
  { value: 'ALL', label: 'All' },
  { value: 'AVAILABLE', label: 'Available' },
  { value: 'WEARING', label: 'Wearing' },
  { value: 'LAUNDRY', label: 'Laundry' },
  { value: 'UNAVAILABLE', label: 'Unavailable' },
];

const AVAILABILITY_LABELS: Record<Availability, string> = {
  AVAILABLE: 'Available',
  WEARING: 'Wearing',
  LAUNDRY: 'Laundry',
  UNAVAILABLE: 'Unavailable',
};

function createEmptyDraft(): GarmentDraft {
  return {
    label: '',
    category: 'TOP',
    colorsText: '',
    pattern: '',
    stylesText: '',
    occasionHintsText: '',
    availability: '',
    ownerApproved: false,
    tagOrigin: 'MANUAL',
  };
}

function createEditDraft(garment: Garment): GarmentDraft {
  return {
    label: garment.label,
    category: garment.tags.category,
    colorsText: formatTagList(garment.tags.colors),
    pattern: garment.tags.pattern ?? '',
    stylesText: formatTagList(garment.tags.styles),
    occasionHintsText: formatTagList(garment.tags.occasionHints),
    availability: garment.availability === 'WEARING' ? 'AVAILABLE' : garment.availability,
    ownerApproved: false,
    tagOrigin: garment.tagOrigin,
  };
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

export function WardrobeScreen({
  repository,
  photoTagging,
  onWardrobeChanged,
  onLocalDataClearing,
}: WardrobeScreenProps & { onLocalDataClearing?: (clearing: boolean) => void }) {
  const [garments, setGarments] = useState<readonly Garment[]>([]);
  const [filter, setFilter] = useState<AvailabilityFilter>('ALL');
  const [loading, setLoading] = useState(true);
  const [statusBanner, setStatusBanner] = useState<{ kind: 'info' | 'error'; text: string } | null>(
    null,
  );

  // Thumbnail URL state and ref for deterministic revocation.
  const [thumbnailUrls, setThumbnailUrls] = useState<Record<string, string>>({});
  const thumbnailCacheRef = useRef<Map<Id, { photoId: Id; url: string }>>(new Map());

  // Add-garment workflow state.
  const [isPreparingPhoto, setIsPreparingPhoto] = useState(false);
  const [draftPhoto, setDraftPhoto] = useState<PhotoInput | null>(null);
  const [draftPhotoPreviewUrl, setDraftPhotoPreviewUrl] = useState<string | null>(null);
  const draftPhotoUrlRef = useRef<string | null>(null);
  const [addDraft, setAddDraft] = useState<GarmentDraft | null>(null);
  const [addValidationError, setAddValidationError] = useState<string | null>(null);
  const [isAnalyzingPhoto, setIsAnalyzingPhoto] = useState(false);
  const [photoConsent, setPhotoConsent] = useState(false);
  const [taggingNotice, setTaggingNotice] = useState<{ kind: 'info' | 'error'; text: string } | null>(
    null,
  );
  const [submittingAdd, setSubmittingAdd] = useState(false);

  // Edit / delete garment state.
  const [editingGarmentId, setEditingGarmentId] = useState<Id | null>(null);
  const [editDraft, setEditDraft] = useState<GarmentDraft | null>(null);
  const [editValidationError, setEditValidationError] = useState<string | null>(null);
  const [submittingEdit, setSubmittingEdit] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState<Id | null>(null);
  const [busyGarmentId, setBusyGarmentId] = useState<Id | null>(null);

  // Local data & offline controls state.
  const [isOnline, setIsOnline] = useState(true);
  const [storageStatus, setStorageStatus] = useState<StoragePersistenceStatus>({
    supported: false,
    persisted: null,
    usageBytes: null,
    quotaBytes: null,
  });
  const [exporting, setExporting] = useState(false);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [isDeletingAll, setIsDeletingAll] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const prepAbortRef = useRef<AbortController | null>(null);
  const taggingAbortRef = useRef<AbortController | null>(null);
  const mutationEpochRef = useRef(0);
  const loadSequenceRef = useRef(0);
  const inFlightWriteRef = useRef<Promise<unknown> | null>(null);
  const photoConfig = browserPhotoAIConfig();

  const invalidateAnalysis = useCallback(() => {
    taggingAbortRef.current?.abort();
    taggingAbortRef.current = null;
    setIsAnalyzingPhoto(false);
    setPhotoConsent(false);
  }, []);

  const revokeDraftPreviewUrl = useCallback(() => {
    if (draftPhotoUrlRef.current) {
      URL.revokeObjectURL(draftPhotoUrlRef.current);
      draftPhotoUrlRef.current = null;
    }
    setDraftPhotoPreviewUrl(null);
  }, []);

  const revokeAllThumbnailUrls = useCallback(() => {
    for (const entry of thumbnailCacheRef.current.values()) {
      URL.revokeObjectURL(entry.url);
    }
    thumbnailCacheRef.current.clear();
    setThumbnailUrls({});
  }, []);

  const syncThumbnailsForGarments = useCallback(
    async (items: readonly Garment[], epoch: number, sequence: number) => {
      const nextIds = new Set(items.map(item => item.id));
      const cache = thumbnailCacheRef.current;

      for (const [garmentId, entry] of cache.entries()) {
        const current = items.find(item => item.id === garmentId);
        if (!nextIds.has(garmentId) || !current || current.photoId !== entry.photoId) {
          URL.revokeObjectURL(entry.url);
          cache.delete(garmentId);
        }
      }

      const missing = items.filter(item => !cache.has(item.id));
      for (const item of missing) {
        const photoResult = await repository.getPhoto(item.photoId);
        if (epoch !== mutationEpochRef.current || sequence !== loadSequenceRef.current) {
          return;
        }
        if (photoResult.ok) {
          const url = URL.createObjectURL(photoResult.value.blob);
          if (epoch !== mutationEpochRef.current || sequence !== loadSequenceRef.current) {
            URL.revokeObjectURL(url);
            return;
          }
          const existing = cache.get(item.id);
          if (existing) {
            URL.revokeObjectURL(existing.url);
          }
          cache.set(item.id, { photoId: item.photoId, url });
        }
      }

      if (epoch !== mutationEpochRef.current || sequence !== loadSequenceRef.current) return;
      const nextRecord: Record<string, string> = {};
      for (const [garmentId, entry] of cache.entries()) {
        nextRecord[garmentId] = entry.url;
      }
      setThumbnailUrls(nextRecord);
    },
    [repository],
  );

  const loadWardrobe = useCallback(async () => {
    const epoch = mutationEpochRef.current;
    const sequence = ++loadSequenceRef.current;
    setLoading(true);
    const result = await repository.listGarments();
    if (epoch !== mutationEpochRef.current || sequence !== loadSequenceRef.current) return;
    setLoading(false);

    if (!result.ok) {
      setStatusBanner({ kind: 'error', text: getRepositoryErrorMessage(result.error.code) });
      return;
    }

    setGarments(result.value);
    void syncThumbnailsForGarments(result.value, epoch, sequence);
  }, [repository, syncThumbnailsForGarments]);

  const refreshStorageStatus = useCallback(async () => {
    const status = await readStoragePersistenceStatus();
    setStorageStatus(status);
  }, []);

  useEffect(() => {
    void loadWardrobe();
    void refreshStorageStatus();

    if (typeof navigator !== 'undefined') {
      setIsOnline(navigator.onLine);
    }
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleOnline);
      window.addEventListener('offline', handleOffline);
    }

    return () => {
      mutationEpochRef.current += 1;
      prepAbortRef.current?.abort();
      taggingAbortRef.current?.abort();
      taggingAbortRef.current = null;
      prepAbortRef.current = null;
      revokeDraftPreviewUrl();
      revokeAllThumbnailUrls();
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
      }
    };
  }, [loadWardrobe, refreshStorageStatus, revokeAllThumbnailUrls, revokeDraftPreviewUrl]);

  const trackWrite = useCallback(<T,>(promise: Promise<T>): Promise<T> => {
    inFlightWriteRef.current = promise;
    return promise.finally(() => {
      if (inFlightWriteRef.current === promise) {
        inFlightWriteRef.current = null;
      }
    });
  }, []);

  const clearAddWorkflow = useCallback(() => {
    prepAbortRef.current?.abort();
    prepAbortRef.current = null;
    invalidateAnalysis();
    revokeDraftPreviewUrl();
    setIsPreparingPhoto(false);
    setIsAnalyzingPhoto(false);
    setDraftPhoto(null);
    setAddDraft(null);
    setAddValidationError(null);
    setTaggingNotice(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, [revokeDraftPreviewUrl, invalidateAnalysis]);

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || isDeletingAll || submittingAdd) return;

    prepAbortRef.current?.abort();
    invalidateAnalysis();
    revokeDraftPreviewUrl();
    setDraftPhoto(null);
    setAddDraft(null);
    setAddValidationError(null);
    setTaggingNotice(null);
    setStatusBanner(null);

    const controller = new AbortController();
    prepAbortRef.current = controller;
    const epoch = mutationEpochRef.current;
    setIsPreparingPhoto(true);

    const prepared = await preparePhoto(file, controller.signal);
    if (epoch !== mutationEpochRef.current || controller.signal.aborted || prepAbortRef.current !== controller) return;
    prepAbortRef.current = null;
    setIsPreparingPhoto(false);

    if (!prepared.ok) {
      setStatusBanner({ kind: 'error', text: getPhotoPrepErrorMessage(prepared.error.code) });
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      return;
    }

    const previewUrl = URL.createObjectURL(prepared.value.blob);
    if (epoch !== mutationEpochRef.current) {
      URL.revokeObjectURL(previewUrl);
      return;
    }
    draftPhotoUrlRef.current = previewUrl;
    setDraftPhotoPreviewUrl(previewUrl);
    setDraftPhoto(prepared.value);
    setAddDraft(createEmptyDraft());
  };

  const handleAnalyzePhoto = async () => {
    if (!draftPhoto || !addDraft || !photoConsent || !photoConfig || isDeletingAll || isAnalyzingPhoto || taggingAbortRef.current || submittingAdd) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setPhotoConsent(false);
      setTaggingNotice({ kind: 'error', text: 'Photo analysis needs an internet connection. This photo was not sent. You can review and save manually.' });
      return;
    }

    const controller = new AbortController();
    taggingAbortRef.current = controller;
    const epoch = mutationEpochRef.current;
    setIsAnalyzingPhoto(true);
    setPhotoConsent(false);
    setAddDraft(prev => prev ? { ...prev, ownerApproved: false } : prev);
    setTaggingNotice(null);

    const result = await photoTagging.analyzePhoto({
      photo: draftPhoto,
      consent: { kind: 'SEND_THIS_PHOTO', granted: true },
      signal: controller.signal,
    }).catch(() => ({ ok: false as const, error: { code: 'INFERENCE_FAILED' as const } }));

    if (epoch !== mutationEpochRef.current || controller.signal.aborted || taggingAbortRef.current !== controller) {
      return;
    }
    taggingAbortRef.current = null;
    setIsAnalyzingPhoto(false);

    if (!result.ok) {
      setTaggingNotice({
        kind: result.error.code === 'CANCELLED' ? 'info' : 'error',
        text: getPhotoTaggingErrorMessage(result.error.code),
      });
      return;
    }

    if (result.value.kind === 'CLEARER_PHOTO') {
      setTaggingNotice({ kind: 'info', text: result.value.message });
      return;
    }

    const { hints, inferenceSource } = result.value;
    setAddDraft(prev =>
      prev
        ? {
            ...prev,
            category: hints.category,
            colorsText: formatTagList(hints.colors),
            pattern: hints.pattern ?? '',
            stylesText: formatTagList(hints.styles),
            occasionHintsText: formatTagList(hints.occasionHints),
            tagOrigin: 'AI_ASSISTED_REVIEW',
            ownerApproved: false,
          }
        : prev,
    );
    setTaggingNotice({
      kind: 'info',
      text: `Suggested tags loaded (${inferenceSource}). Review and edit them, then check approval to save.`,
    });
  };

  const handleAddSubmit = async () => {
    if (!draftPhoto || !addDraft || isDeletingAll || submittingAdd || isAnalyzingPhoto) return;

    if (!addDraft.ownerApproved) {
      setAddValidationError('Check the approval box after reviewing these garment tags.');
      return;
    }

    const validated = validateGarmentDraftFields(addDraft);
    if (!validated.ok) {
      setAddValidationError(validated.message);
      return;
    }

    if (!addDraft.availability) {
      setAddValidationError('Choose initial availability before saving.');
      return;
    }

    invalidateAnalysis();
    setAddValidationError(null);
    setSubmittingAdd(true);
    const epoch = mutationEpochRef.current;

    const result = await trackWrite(
      repository.addReviewedGarment({
        label: validated.label,
        tags: validated.tags,
        tagOrigin: addDraft.tagOrigin,
        ownerApproved: true,
        photo: draftPhoto,
        availability: addDraft.availability,
      }),
    );

    if (epoch !== mutationEpochRef.current) {
      setSubmittingAdd(false);
      return;
    }
    setSubmittingAdd(false);

    if (!result.ok) {
      setAddValidationError(getRepositoryErrorMessage(result.error.code));
      return;
    }

    clearAddWorkflow();
    setStatusBanner({ kind: 'info', text: `Saved "${result.value.label}" to local wardrobe.` });
    await loadWardrobe();
    await refreshStorageStatus();
    onWardrobeChanged();
  };

  const startEditing = (garment: Garment) => {
    setEditingGarmentId(garment.id);
    setEditDraft(createEditDraft(garment));
    setEditValidationError(null);
    setPendingDeleteId(null);
  };

  const handleEditSubmit = async (garment: Garment) => {
    if (!editDraft || isDeletingAll || submittingEdit) return;
    if (!editDraft.ownerApproved) {
      setEditValidationError('Check the approval box to confirm your updated tags.');
      return;
    }

    const validated = validateGarmentDraftFields(editDraft);
    if (!validated.ok) {
      setEditValidationError(validated.message);
      return;
    }

    setEditValidationError(null);
    setSubmittingEdit(true);
    const epoch = mutationEpochRef.current;

    const result = await trackWrite(
      repository.updateGarment({
        id: garment.id,
        expectedRevision: garment.revision,
        label: validated.label,
        tags: validated.tags,
        ownerApproved: true,
      }),
    );

    if (epoch !== mutationEpochRef.current) {
      setSubmittingEdit(false);
      return;
    }
    setSubmittingEdit(false);

    if (!result.ok) {
      setEditValidationError(getRepositoryErrorMessage(result.error.code));
      return;
    }

    setEditingGarmentId(null);
    setEditDraft(null);
    setStatusBanner({ kind: 'info', text: `Updated "${result.value.label}".` });
    await loadWardrobe();
    onWardrobeChanged();
  };

  const handleAvailabilityChange = async (garment: Garment, availability: ManualAvailability) => {
    if (isDeletingAll || garment.availability === 'WEARING' || garment.availability === availability) {
      return;
    }
    const epoch = mutationEpochRef.current;
    setBusyGarmentId(garment.id);
    setStatusBanner(null);

    const result = await trackWrite(
      repository.setAvailability({
        id: garment.id,
        expectedRevision: garment.revision,
        availability,
      }),
    );

    if (epoch !== mutationEpochRef.current) {
      setBusyGarmentId(null);
      return;
    }
    setBusyGarmentId(null);

    if (!result.ok) {
      setStatusBanner({ kind: 'error', text: getRepositoryErrorMessage(result.error.code) });
      await loadWardrobe();
      return;
    }

    await loadWardrobe();
    onWardrobeChanged();
  };

  const handleConfirmDeleteGarment = async (garment: Garment) => {
    if (isDeletingAll || garment.availability === 'WEARING') return;
    const epoch = mutationEpochRef.current;
    setBusyGarmentId(garment.id);
    setStatusBanner(null);

    const result = await trackWrite(
      repository.deleteGarment({
        id: garment.id,
        expectedRevision: garment.revision,
      }),
    );

    if (epoch !== mutationEpochRef.current) {
      setBusyGarmentId(null);
      return;
    }
    setBusyGarmentId(null);
    setPendingDeleteId(null);

    if (!result.ok) {
      setStatusBanner({ kind: 'error', text: getRepositoryErrorMessage(result.error.code) });
      await loadWardrobe();
      return;
    }

    const cachedThumb = thumbnailCacheRef.current.get(garment.id);
    if (cachedThumb) {
      URL.revokeObjectURL(cachedThumb.url);
      thumbnailCacheRef.current.delete(garment.id);
    }
    if (editingGarmentId === garment.id) {
      setEditingGarmentId(null);
      setEditDraft(null);
    }

    setStatusBanner({ kind: 'info', text: `Deleted "${garment.label}" and its local photo.` });
    await loadWardrobe();
    await refreshStorageStatus();
    onWardrobeChanged();
  };

  const handleExportLocalData = async () => {
    if (exporting || isDeletingAll) return;
    setExporting(true);
    setStatusBanner(null);

    const result = await repository.exportLocalData();
    setExporting(false);

    if (!result.ok) {
      setStatusBanner({ kind: 'error', text: getRepositoryErrorMessage(result.error.code) });
      return;
    }

    const downloadUrl = URL.createObjectURL(result.value);
    try {
      const anchor = document.createElement('a');
      anchor.href = downloadUrl;
      anchor.download = `wardrobe-ai-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      setStatusBanner({
        kind: 'info',
        text: 'Exported local wardrobe JSON backup. Keep this file private.',
      });
    } finally {
      setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
    }
  };

  const handleDeleteAllLocalData = async () => {
    if (isDeletingAll) return;
    onLocalDataClearing?.(true);
    mutationEpochRef.current += 1;
    prepAbortRef.current?.abort();
    taggingAbortRef.current?.abort();
    setIsDeletingAll(true);
    setConfirmDeleteAll(false);
    setStatusBanner(null);

    if (inFlightWriteRef.current) {
      try {
        await inFlightWriteRef.current;
      } catch {
        // Ignore in-flight write error; proceed with clearing local storage.
      }
    }

    const result = await repository.deleteAllLocalData();

    clearAddWorkflow();
    revokeAllThumbnailUrls();
    setEditingGarmentId(null);
    setEditDraft(null);
    setEditValidationError(null);
    setPendingDeleteId(null);
    setGarments([]);
    setIsDeletingAll(false);
    onLocalDataClearing?.(false);

    if (!result.ok) {
      setStatusBanner({ kind: 'error', text: getRepositoryErrorMessage(result.error.code) });
      await loadWardrobe();
      return;
    }

    setStatusBanner({
      kind: 'info',
      text: 'All local garments, photos, wear history, ratings, and preferences were cleared.',
    });
    await refreshStorageStatus();
    onWardrobeChanged();
  };

  const handleRequestPersistence = async () => {
    const next = await requestPersistentStorage();
    setStorageStatus(next);
  };

  const filteredGarments =
    filter === 'ALL' ? garments : garments.filter(item => item.availability === filter);

  return (
    <section className="wardrobe-screen" aria-label="Local wardrobe management">
      <header className="wardrobe-header">
        <div>
          <h1>Wardrobe Storage</h1>
          <p className="subtitle">
            Photos, reviewed tags, wear status, and backups stay in local browser storage by default.
          </p>
        </div>
        <div className="status-pills">
          <span className={`pill ${isOnline ? 'pill-online' : 'pill-offline'}`}>
            {isOnline ? 'Online' : 'Network disconnected'}
          </span>
          <span className="pill">
            {garments.length} {garments.length === 1 ? 'garment' : 'garments'}
          </span>
        </div>
      </header>

      {statusBanner ? (
        <div
          className={`banner ${statusBanner.kind === 'error' ? 'banner-error' : 'banner-info'}`}
          role={statusBanner.kind === 'error' ? 'alert' : 'status'}
        >
          {statusBanner.text}
        </div>
      ) : null}

      <section className="card" aria-labelledby="add-garment-heading">
        <h2 id="add-garment-heading">Add garment photo</h2>
        <p className="muted">
          Select a JPEG, PNG, or WebP photo up to 20 MiB. Selecting a file resizes and strips EXIF
          metadata locally; nothing is saved or sent until you review and confirm.
        </p>

        <div className="upload-row">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            disabled={isDeletingAll || isPreparingPhoto || submittingAdd}
            onChange={handleFileChange}
            aria-label="Choose garment photo"
          />
          {isPreparingPhoto ? (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                prepAbortRef.current?.abort();
                prepAbortRef.current = null;
                setIsPreparingPhoto(false);
              }}
            >
              Cancel photo prep
            </button>
          ) : null}
        </div>

        {draftPhoto && draftPhotoPreviewUrl && addDraft ? (
          <div className="add-review-layout">
            <div className="preview-panel">
              <img
                src={draftPhotoPreviewUrl}
                alt="Normalized garment preview"
                className="preview-image"
              />
              <p className="muted small-text">
                Normalized: {draftPhoto.width}x{draftPhoto.height}px · {draftPhoto.mimeType} ·{' '}
                {formatBytes(draftPhoto.blob.size)}
              </p>

              <div className="consent-box">
                <h3>Optional AI tag hints (explicit consent required)</h3>
                {!isOnline && <p className="small-text" role="status">Photo analysis needs an internet connection. You can review and save manually while disconnected.</p>}
                <p className="small-text">
                  The exact normalized image shown above and the disclosed instructions will go to Google’s cloud model through Firebase AI Logic only when you consent and send. Analysis is cloud only.
                </p>
                <p className="small-text">Image payload: {draftPhoto.width} × {draftPhoto.height} px · {draftPhoto.blob.size.toLocaleString()} bytes · {draftPhoto.mimeType}. Your original file, filename, wardrobe, history and personal notes are excluded. Standard Firebase app identification and App Check attestation accompany the request.</p>
                <details><summary>Inspect the exact request text and settings</summary>
                  <p className="small-text">Model: {photoConfig?.model ?? 'Not configured'}. Firebase AI Logic / Gemini Developer API. Requested mode: ONLY_IN_CLOUD.</p>
                  <pre>{PHOTO_INSTRUCTION}</pre>
                  <p className="small-text">Inline base64 of this exact prepared image. Response settings and schema:</p>
                  <pre>{JSON.stringify(PHOTO_GENERATION_CONFIG, null, 2)}</pre>
                </details>
                {!photoConfig && <p className="banner banner-error" role="alert">Firebase configuration is incomplete. You can review and save manually.</p>}
                {developmentAppCheckEnabled() && <details><summary>Local App Check setup</summary><p className="small-text">If verification fails, privately register this browser’s debug token from its console in Firebase Console → App Check → Apps → Manage debug tokens, then reload. Never share the token in chat, screenshots or source control. Keep enforcement enabled.</p></details>}
                <label className="photo-consent"><input type="checkbox" checked={photoConsent}
                  disabled={isAnalyzingPhoto || submittingAdd || isDeletingAll || !photoConfig || !isOnline}
                  onChange={event => setPhotoConsent(event.target.checked)} />
                  <span>I consent to send this exact preview and the disclosed instructions to Google for this analysis.</span>
                </label>
                <div className="form-actions">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={!photoConsent || !photoConfig || isDeletingAll || isAnalyzingPhoto || submittingAdd || !isOnline}
                    onClick={handleAnalyzePhoto}
                  >
                    {isAnalyzingPhoto ? 'Analyzing photo...' : 'Send this photo for AI tag hints'}
                  </button>
                  {isAnalyzingPhoto ? (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => { invalidateAnalysis(); setTaggingNotice({ kind: 'info', text: 'Cancelled. An image already sent may still be processed by Google. Consent again to retry.' }); }}
                    >
                      Cancel analysis
                    </button>
                  ) : null}
                </div>
                {isAnalyzingPhoto && <p role="status" className="small-text">Waiting for App Check and the model. Cancellation cannot recall an image already sent.</p>}
                {taggingNotice ? (
                  <p
                    className={`banner ${
                      taggingNotice.kind === 'error' ? 'banner-error' : 'banner-info'
                    }`}
                    role={taggingNotice.kind === 'error' ? 'alert' : 'status'}
                  >
                    {taggingNotice.text}
                  </p>
                ) : null}
              </div>
            </div>

            <GarmentForm
              mode="create"
              draft={addDraft}
              disabled={isDeletingAll || isAnalyzingPhoto}
              submitting={submittingAdd}
              validationError={addValidationError}
              onChange={setAddDraft}
              onSubmit={handleAddSubmit}
              onCancel={clearAddWorkflow}
            />
          </div>
        ) : null}
      </section>

      <section className="card" aria-labelledby="wardrobe-list-heading">
        <div className="list-header">
          <h2 id="wardrobe-list-heading">Saved garments</h2>
          <div className="filter-tabs" role="tablist" aria-label="Filter garments by availability">
            {FILTER_OPTIONS.map(option => (
              <button
                key={option.value}
                type="button"
                role="tab"
                aria-selected={filter === option.value}
                className={`tab-btn ${filter === option.value ? 'tab-btn-active' : ''}`}
                onClick={() => setFilter(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <p className="muted">Loading local wardrobe...</p>
        ) : filteredGarments.length === 0 ? (
          <p className="muted">
            {garments.length === 0
              ? 'No garments saved locally yet.'
              : 'No garments match the selected availability filter.'}
          </p>
        ) : (
          <ul className="garment-grid">
            {filteredGarments.map(item => {
              const isEditing = editingGarmentId === item.id && editDraft !== null;
              const isBusy = busyGarmentId === item.id || isDeletingAll;
              const isWearing = item.availability === 'WEARING';
              const thumbUrl = thumbnailUrls[item.id];

              return (
                <li key={item.id} className="garment-card">
                  <div className="garment-card-top">
                    {thumbUrl ? (
                      <img src={thumbUrl} alt={item.label} className="garment-thumb" />
                    ) : (
                      <div className="garment-thumb garment-thumb-placeholder" aria-hidden="true">
                        Photo
                      </div>
                    )}
                    <div className="garment-meta">
                      <div className="garment-title-row">
                        <h3>{item.label}</h3>
                        <span className={`badge badge-${item.availability.toLowerCase()}`}>
                          {AVAILABILITY_LABELS[item.availability]}
                        </span>
                      </div>
                      <p className="small-text muted">
                        {CATEGORY_LABELS[item.tags.category]} · rev {item.revision} ·{' '}
                        {item.tagOrigin === 'AI_ASSISTED_REVIEW' ? 'AI-reviewed' : 'Manual'}
                      </p>
                      <dl className="tag-summary">
                        <div>
                          <dt>Colors</dt>
                          <dd>{item.tags.colors.length > 0 ? item.tags.colors.join(', ') : 'None'}</dd>
                        </div>
                        <div>
                          <dt>Pattern</dt>
                          <dd>{item.tags.pattern ?? 'Unknown'}</dd>
                        </div>
                        <div>
                          <dt>Styles</dt>
                          <dd>{item.tags.styles.length > 0 ? item.tags.styles.join(', ') : 'None'}</dd>
                        </div>
                        <div>
                          <dt>Occasions</dt>
                          <dd>
                            {item.tags.occasionHints.length > 0
                              ? item.tags.occasionHints.join(', ')
                              : 'None'}
                          </dd>
                        </div>
                      </dl>
                    </div>
                  </div>

                  {isEditing ? (
                    <GarmentForm
                      mode="edit"
                      draft={editDraft}
                      disabled={isDeletingAll}
                      submitting={submittingEdit}
                      validationError={editValidationError}
                      onChange={setEditDraft}
                      onSubmit={() => void handleEditSubmit(item)}
                      onCancel={() => {
                        setEditingGarmentId(null);
                        setEditDraft(null);
                        setEditValidationError(null);
                      }}
                    />
                  ) : (
                    <div className="garment-actions">
                      <label className="inline-select">
                        <span>Status</span>
                        <select
                          value={item.availability}
                          disabled={isBusy || isWearing}
                          onChange={event =>
                            void handleAvailabilityChange(
                              item,
                              event.target.value as ManualAvailability,
                            )
                          }
                        >
                          {isWearing ? <option value="WEARING">Wearing (active)</option> : null}
                          <option value="AVAILABLE">Available</option>
                          <option value="LAUNDRY">Laundry</option>
                          <option value="UNAVAILABLE">Unavailable</option>
                        </select>
                      </label>

                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={isBusy}
                        onClick={() => startEditing(item)}
                      >
                        Edit tags
                      </button>

                      {pendingDeleteId === item.id ? (
                        <div className="confirm-inline">
                          <button
                            type="button"
                            className="btn btn-danger"
                            disabled={isBusy || isWearing}
                            onClick={() => void handleConfirmDeleteGarment(item)}
                          >
                            Confirm delete
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            disabled={isBusy}
                            onClick={() => setPendingDeleteId(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-danger-outline"
                          disabled={isBusy || isWearing}
                          title={
                            isWearing
                              ? 'Finish active wear before deleting this garment.'
                              : undefined
                          }
                          onClick={() => setPendingDeleteId(item.id)}
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="card" aria-labelledby="local-data-heading">
        <h2 id="local-data-heading">Local storage, offline backup, and erasure</h2>
        <p className="muted small-text">
          Local storage is scoped to this browser profile and origin and may be evicted by the
          browser under storage pressure. Storage persistence is best-effort. Export backups
          periodically; deleting local data cannot erase backups you already downloaded.
        </p>

        <div className="storage-meta">
          <span>
            Persistence:{' '}
            {storageStatus.persisted === null
              ? 'Unavailable'
              : storageStatus.persisted
                ? 'Granted'
                : 'Best-effort (not guaranteed)'}
          </span>
          {storageStatus.usageBytes !== null ? (
            <span>
              Usage: {formatBytes(storageStatus.usageBytes)}
              {storageStatus.quotaBytes !== null
                ? ` / ${formatBytes(storageStatus.quotaBytes)}`
                : ''}
            </span>
          ) : null}
        </div>

        <div className="local-data-actions">
          {storageStatus.supported && !storageStatus.persisted ? (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={isDeletingAll}
              onClick={() => void handleRequestPersistence()}
            >
              Request persistent storage
            </button>
          ) : null}

          <button
            type="button"
            className="btn btn-secondary"
            disabled={exporting || isDeletingAll}
            onClick={() => void handleExportLocalData()}
          >
            {exporting ? 'Preparing JSON export...' : 'Export local data (JSON)'}
          </button>

          {confirmDeleteAll ? (
            <div className="confirm-inline">
              <button
                type="button"
                className="btn btn-danger"
                disabled={isDeletingAll}
                onClick={() => void handleDeleteAllLocalData()}
              >
                {isDeletingAll ? 'Clearing...' : 'Confirm delete all local data'}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={isDeletingAll}
                onClick={() => setConfirmDeleteAll(false)}
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="btn btn-danger-outline"
              disabled={isDeletingAll}
              onClick={() => setConfirmDeleteAll(true)}
            >
              Delete all local data
            </button>
          )}
        </div>
      </section>
    </section>
  );
}
