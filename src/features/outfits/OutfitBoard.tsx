import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  Garment,
  Id,
  OutfitProposal,
  WardrobeRepositoryV1,
} from '../../domain/index.js';
import { Icon } from '../chat/icons.js';
import { CATEGORY_LABELS } from '../wardrobe/tagUtils.js';
import { buildOutfitBoardLayout, type OutfitBoardLayout } from './outfitBoardLayout.js';
import './outfitBoard.css';

type PhotoEntry =
  | { readonly status: 'ready'; readonly url: string }
  | { readonly status: 'missing' };

type BoardSlot = 'one-piece' | 'top' | 'bottom' | 'shoes' | 'layer' | 'accessory';

export interface OutfitBoardProps {
  readonly proposal: OutfitProposal;
  readonly garments: readonly Garment[];
  readonly repository: WardrobeRepositoryV1;
  readonly onClose: () => void;
}

function PieceTile({
  garment,
  slot,
  photo,
  loading,
  onImageError,
}: {
  readonly garment: Garment;
  readonly slot: BoardSlot;
  readonly photo: PhotoEntry | undefined;
  readonly loading: boolean;
  readonly onImageError: (garmentId: Id) => void;
}) {
  return (
    <figure className="outfit-board-piece" data-board-slot={slot} data-garment-id={garment.id}>
      <div className="outfit-board-frame">
        {photo?.status === 'ready' ? (
          <img
            src={photo.url}
            alt={garment.label}
            onError={() => onImageError(garment.id)}
          />
        ) : (
          <div className="outfit-board-missing" role="status">
            <Icon name="hanger" size={30} />
            <span>{loading ? 'Loading photo…' : 'Photo unavailable'}</span>
          </div>
        )}
      </div>
      <figcaption>
        <strong>{garment.label}</strong>
        <span>{CATEGORY_LABELS[garment.tags.category]}</span>
      </figcaption>
    </figure>
  );
}

export function OutfitBoard({ proposal, garments, repository, onClose }: OutfitBoardProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const mountedRef = useRef(true);
  const urlsRef = useRef<string[]>([]);
  const loadEpochRef = useRef(0);

  const initialResolution = buildOutfitBoardLayout(proposal, garments);
  const [layout, setLayout] = useState<OutfitBoardLayout | null>(
    initialResolution.ok ? initialResolution.layout : null,
  );
  const [invalidMessage, setInvalidMessage] = useState<string | null>(
    initialResolution.ok ? null : initialResolution.message,
  );
  const [readError, setReadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(initialResolution.ok);
  const [photos, setPhotos] = useState<Record<string, PhotoEntry>>({});

  const garmentKey = garments
    .map(item => `${item.id}:${item.revision}:${item.availability}:${item.photoId}`)
    .join('|');

  const revokeTrackedUrls = useCallback(() => {
    for (const url of urlsRef.current) {
      URL.revokeObjectURL(url);
    }
    urlsRef.current = [];
  }, []);

  useEffect(() => {
    if (!triggerRef.current && document.activeElement instanceof HTMLElement) {
      triggerRef.current = document.activeElement;
    }
    const el = dialog.current;
    if (el && !el.open) {
      el.showModal();
    }
    return () => {
      const trigger = triggerRef.current;
      if (trigger && trigger.isConnected && !dialog.current?.isConnected) {
        trigger.focus();
      }
    };
  }, []);

  const refreshBoard = useCallback(async () => {
    const epoch = ++loadEpochRef.current;
    const syncResolution = buildOutfitBoardLayout(proposal, garments);
    if (!syncResolution.ok) {
      revokeTrackedUrls();
      setPhotos({});
      setLayout(null);
      setInvalidMessage(syncResolution.message);
      setReadError(null);
      setLoading(false);
      return;
    }

    setLayout(syncResolution.layout);
    setInvalidMessage(null);
    setReadError(null);
    setLoading(true);

    try {
      const listed = await repository.listGarments();
      if (!mountedRef.current || epoch !== loadEpochRef.current) return;

      if (!listed.ok) {
        revokeTrackedUrls();
        setPhotos({});
        setReadError('Could not read your local wardrobe right now. Try closing and reopening.');
        setLoading(false);
        return;
      }

      const freshResolution = buildOutfitBoardLayout(proposal, listed.value);
      if (!freshResolution.ok) {
        revokeTrackedUrls();
        setPhotos({});
        setLayout(null);
        setInvalidMessage(freshResolution.message);
        setLoading(false);
        return;
      }

      const batchUrls: string[] = [];
      const nextPhotos: Record<string, PhotoEntry> = {};

      await Promise.all(
        freshResolution.layout.garments.map(async garment => {
          const photoResult = await repository.getPhoto(garment.photoId);
          if (!mountedRef.current || epoch !== loadEpochRef.current) return;
          if (!photoResult.ok) {
            nextPhotos[garment.id] = { status: 'missing' };
            return;
          }
          const url = URL.createObjectURL(photoResult.value.blob);
          batchUrls.push(url);
          nextPhotos[garment.id] = { status: 'ready', url };
        }),
      );

      if (!mountedRef.current || epoch !== loadEpochRef.current) {
        batchUrls.forEach(URL.revokeObjectURL);
        return;
      }

      revokeTrackedUrls();
      urlsRef.current = batchUrls;
      setLayout(freshResolution.layout);
      setPhotos(nextPhotos);
      setInvalidMessage(null);
      setReadError(null);
      setLoading(false);
    } catch {
      if (!mountedRef.current || epoch !== loadEpochRef.current) return;
      revokeTrackedUrls();
      setPhotos({});
      setReadError('Could not load saved photos from local storage.');
      setLoading(false);
    }
  }, [garments, proposal, repository, revokeTrackedUrls]);

  useEffect(() => {
    mountedRef.current = true;
    void refreshBoard();

    const handleFocus = () => {
      void refreshBoard();
    };
    window.addEventListener('focus', handleFocus);

    return () => {
      mountedRef.current = false;
      ++loadEpochRef.current;
      window.removeEventListener('focus', handleFocus);
      revokeTrackedUrls();
    };
  }, [garmentKey, refreshBoard, revokeTrackedUrls]);

  const handleImageError = useCallback((garmentId: Id) => {
    setPhotos(prev => ({
      ...prev,
      [garmentId]: { status: 'missing' },
    }));
  }, []);

  const hasMissingPhoto =
    !loading &&
    layout !== null &&
    layout.garments.some(garment => photos[garment.id]?.status === 'missing');

  return (
    <dialog
      className="outfit-board-dialog"
      ref={dialog}
      aria-labelledby="outfit-board-title"
      onCancel={event => {
        event.preventDefault();
        onClose();
      }}
      onClose={onClose}
    >
      <div className="outfit-board-header">
        <h2 id="outfit-board-title">Outfit board</h2>
        <button
          type="button"
          className="text-button"
          onClick={onClose}
          aria-label="Close outfit board"
        >
          Close
        </button>
      </div>

      <p className="outfit-board-reason">{proposal.reason}</p>
      <p className="outfit-board-subtitle">
        Local view of your saved photos · read-only
      </p>

      {invalidMessage ? (
        <p className="outfit-board-alert" role="alert">
          {invalidMessage}
        </p>
      ) : readError ? (
        <p className="outfit-board-alert" role="alert">
          {readError}
        </p>
      ) : layout ? (
        <>
          <div className="outfit-board-canvas" data-has-aside={layout.hasAside}>
            <section className="outfit-board-primary" aria-label="Main outfit pieces">
              {layout.onePieces.map(garment => (
                <PieceTile
                  key={garment.id}
                  garment={garment}
                  slot="one-piece"
                  photo={photos[garment.id]}
                  loading={loading}
                  onImageError={handleImageError}
                />
              ))}
              {layout.tops.map(garment => (
                <PieceTile
                  key={garment.id}
                  garment={garment}
                  slot="top"
                  photo={photos[garment.id]}
                  loading={loading}
                  onImageError={handleImageError}
                />
              ))}
              {layout.bottoms.map(garment => (
                <PieceTile
                  key={garment.id}
                  garment={garment}
                  slot="bottom"
                  photo={photos[garment.id]}
                  loading={loading}
                  onImageError={handleImageError}
                />
              ))}
              {layout.shoes.map(garment => (
                <PieceTile
                  key={garment.id}
                  garment={garment}
                  slot="shoes"
                  photo={photos[garment.id]}
                  loading={loading}
                  onImageError={handleImageError}
                />
              ))}
            </section>

            {layout.hasAside && (
              <aside className="outfit-board-aside" aria-label="Layers and accessories">
                {layout.layers.map(garment => (
                  <PieceTile
                    key={garment.id}
                    garment={garment}
                    slot="layer"
                    photo={photos[garment.id]}
                    loading={loading}
                    onImageError={handleImageError}
                  />
                ))}
                {layout.accessories.map(garment => (
                  <PieceTile
                    key={garment.id}
                    garment={garment}
                    slot="accessory"
                    photo={photos[garment.id]}
                    loading={loading}
                    onImageError={handleImageError}
                  />
                ))}
              </aside>
            )}
          </div>

          {hasMissingPhoto && (
            <p className="outfit-board-note" role="status">
              Some photos could not be loaded from local storage.
            </p>
          )}
        </>
      ) : null}
    </dialog>
  );
}
