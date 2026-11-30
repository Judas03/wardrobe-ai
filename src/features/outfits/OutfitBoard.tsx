import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type {
  Garment,
  Id,
  OutfitProposal,
  WardrobeRepositoryV1,
} from '../../domain/index.js';
import { Icon } from '../chat/icons.js';
import { CATEGORY_LABELS } from '../wardrobe/tagUtils.js';
import { buildOutfitBoardLayout, replaceOutfitBoardPiece, type OutfitBoardLayout } from './outfitBoardLayout.js';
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
  readonly busy?: boolean;
  readonly photo?: (garment: Garment) => ReactNode;
  readonly onWear?: (proposal: OutfitProposal) => void;
  readonly onGuide?: (proposal: OutfitProposal) => void;
}

function PieceTile({
  garment,
  slot,
  photo,
  loading,
  onImageError,
  selected,
  disabled,
  onSelect,
}: {
  readonly garment: Garment;
  readonly slot: BoardSlot;
  readonly photo: PhotoEntry | undefined;
  readonly loading: boolean;
  readonly onImageError: (garmentId: Id) => void;
  readonly selected: boolean;
  readonly disabled: boolean;
  readonly onSelect: () => void;
}) {
  return (
    <figure className="outfit-board-piece" data-board-slot={slot} data-garment-id={garment.id}>
      <button type="button" className="outfit-board-frame" aria-label={`Change ${garment.label}`}
        aria-pressed={selected} aria-controls="outfit-board-picker" disabled={disabled} onClick={onSelect}>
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
        <span className="outfit-board-edit" aria-hidden="true"><Icon name="edit" size={13} /></span>
      </button>
      <figcaption>
        <strong title={garment.label}>{garment.label}</strong>
        <span>{CATEGORY_LABELS[garment.tags.category]}</span>
      </figcaption>
    </figure>
  );
}

export function OutfitBoard({ proposal, garments, repository, onClose, busy = false, photo, onWear, onGuide }: OutfitBoardProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const mountedRef = useRef(true);
  const urlsRef = useRef<string[]>([]);
  const loadEpochRef = useRef(0);
  const garmentsRef = useRef(garments);
  garmentsRef.current = garments;
  const nextFocusRef = useRef<Id | null>(null);
  const [draft, setDraft] = useState(proposal);
  const [wardrobe, setWardrobe] = useState(garments);
  const [selectedId, setSelectedId] = useState<Id | null>(null);
  const [search, setSearch] = useState('');
  const [editError, setEditError] = useState('');
  const [notice, setNotice] = useState('');
  const picker = useRef<HTMLElement>(null);

  const initialResolution = buildOutfitBoardLayout(draft, garments);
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

  const refreshBoard = useCallback(async (background = false) => {
    const epoch = ++loadEpochRef.current;
    const syncResolution = buildOutfitBoardLayout(draft, garmentsRef.current);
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
    // Refocusing the window can happen between pointer-down and pointer-up.
    // Keep already loaded controls enabled while checking for external edits.
    if (!background) setLoading(true);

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

      setWardrobe(listed.value);
      const freshResolution = buildOutfitBoardLayout(draft, listed.value);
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
          try {
            const photoResult = await repository.getPhoto(garment.photoId);
            if (!mountedRef.current || epoch !== loadEpochRef.current) return;
            if (!photoResult.ok) {
              nextPhotos[garment.id] = { status: 'missing' };
              return;
            }
            const url = URL.createObjectURL(photoResult.value.blob);
            batchUrls.push(url);
            nextPhotos[garment.id] = { status: 'ready', url };
          } catch {
            nextPhotos[garment.id] = { status: 'missing' };
          }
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
  }, [draft, repository, revokeTrackedUrls]);

  useEffect(() => {
    mountedRef.current = true;
    void refreshBoard();

    const handleFocus = () => {
      void refreshBoard(true);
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

  const edited = draft.id !== proposal.id;
  const selected = layout?.garments.find(item => item.id === selectedId);
  const disabled = busy || loading || !!readError || !!invalidMessage || !initialResolution.ok;
  const alternatives = selected ? wardrobe.filter(item =>
    item.availability === 'AVAILABLE' && item.tags.category === selected.tags.category &&
    !draft.items.some(ref => ref.garmentId === item.id)) : [];
  const choices = alternatives.filter(item =>
    [item.label, ...item.tags.colors, ...item.tags.styles].join(' ').toLowerCase().includes(search.trim().toLowerCase()));

  function selectPiece(id: Id) {
    setSelectedId(value => value === id ? null : id);
    setSearch(''); setEditError('');
  }
  useEffect(() => {
    if (selectedId) picker.current?.scrollIntoView({ block: 'nearest' });
  }, [selectedId]);
  useEffect(() => {
    if (loading || !nextFocusRef.current) return;
    const target = dialog.current?.querySelector<HTMLButtonElement>(`[data-garment-id="${nextFocusRef.current}"] button`);
    if (!target || target.disabled) return;
    target.focus();
    nextFocusRef.current = null;
  }, [draft, loading]);

  function swap(replacement: Garment) {
    if (!selected || disabled) return;
    const result = replaceOutfitBoardPiece(draft, wardrobe, selected.id, replacement.id);
    if (!result.ok) { setEditError(result.message); return; }
    nextFocusRef.current = replacement.id;
    setDraft(result.proposal);
    setSelectedId(null); setSearch(''); setEditError('');
    setNotice(`Replaced ${selected.label} with ${replacement.label}.`);
  }

  function piece(garment: Garment, slot: BoardSlot) {
    return <PieceTile key={garment.id} garment={garment} slot={slot}
      photo={photos[garment.id]} loading={loading} onImageError={handleImageError}
      selected={selectedId === garment.id} disabled={disabled} onSelect={() => selectPiece(garment.id)} />;
  }

  return (
    <dialog className="outfit-board-dialog" ref={dialog} aria-labelledby="outfit-board-title"
      onCancel={event => { event.preventDefault(); onClose(); }} onClose={onClose}>
      <header className="outfit-board-header">
        <div><h2 id="outfit-board-title">Outfit board</h2><p>See it together. Make it yours.</p></div>
        <button type="button" className="text-button" onClick={onClose} aria-label="Close outfit board">Close</button>
      </header>

      <div className="outfit-board-scroll">
        <div className="outfit-board-context">
          <span>{proposal.request.occasion}</span>
          <span>{edited ? 'Adjusted by you' : `${draft.items.length} pieces`}</span>
        </div>
        {invalidMessage ? <p className="outfit-board-alert" role="alert">{invalidMessage}</p>
          : readError ? <p className="outfit-board-alert" role="alert">{readError}</p>
          : layout ? <>
            <p className="outfit-board-subtitle">Tap a piece to try a different one.</p>
            <div className="outfit-board-canvas" data-has-aside={layout.hasAside}
              style={{ minHeight: Math.max(layout.onePieces.length + layout.tops.length + layout.bottoms.length + layout.shoes.length,
                layout.layers.length + layout.accessories.length) * 88 }}>
              <section className="outfit-board-primary" aria-label="Main outfit pieces"
                style={{ gridTemplateRows: `repeat(${layout.onePieces.length + layout.tops.length + layout.bottoms.length + layout.shoes.length}, minmax(0, 1fr))` }}>
                {layout.onePieces.map(item => piece(item, 'one-piece'))}
                {layout.tops.map(item => piece(item, 'top'))}
                {layout.bottoms.map(item => piece(item, 'bottom'))}
                {layout.shoes.map(item => piece(item, 'shoes'))}
              </section>
              {layout.hasAside && <aside className="outfit-board-aside" aria-label="Layers and accessories"
                style={{ gridTemplateRows: `repeat(${layout.layers.length + layout.accessories.length}, minmax(0, 1fr))` }}>
                {layout.layers.map(item => piece(item, 'layer'))}
                {layout.accessories.map(item => piece(item, 'accessory'))}
              </aside>}
            </div>

            {selected && <section className="outfit-board-picker" id="outfit-board-picker" ref={picker}
              aria-label={`Replace ${selected.label}`}>
              <div className="outfit-board-picker-heading"><div><h3>Change {CATEGORY_LABELS[selected.tags.category].toLowerCase()}</h3><p>{selected.label}</p></div>
                <button type="button" className="text-button" onClick={() => setSelectedId(null)}>Keep current</button></div>
              {alternatives.length > 6 && <input type="search" aria-label="Search replacement pieces" placeholder="Search your pieces" value={search} onChange={event => setSearch(event.target.value)} />}
              {choices.length ? <div className="outfit-board-choices">{choices.map(item => <button type="button" key={item.id}
                className="outfit-board-choice" disabled={disabled} onClick={() => swap(item)} aria-label={`Use ${item.label}`}>
                <span className="outfit-board-choice-photo">{photo ? photo(item) : <Icon name="hanger" />}</span>
                <span><strong>{item.label}</strong><small>{item.tags.colors.join(', ') || CATEGORY_LABELS[item.tags.category]}</small></span>
                <Icon name="arrow" size={16} />
              </button>)}</div> : <p className="outfit-board-note">{alternatives.length ? 'No matching pieces. Try another search.' : 'No other ready pieces of this type. Add one to your wardrobe to try a swap.'}</p>}
              {editError && <p className="outfit-board-alert" role="alert">{editError}</p>}
            </section>}
            {hasMissingPhoto && <p className="outfit-board-note" role="status">Some photos could not be loaded from local storage.</p>}
            <div className="outfit-board-explanation"><p className="outfit-board-reason">{draft.reason}</p></div>
          </> : null}
        <p className="outfit-board-announcement" role="status">{notice}</p>
      </div>

      <footer className="outfit-board-footer">
        {edited && <div className="outfit-board-draft"><span>Unsaved preview</span><button type="button" className="text-button" disabled={busy}
          onClick={() => { nextFocusRef.current = proposal.items[0].garmentId; setDraft(proposal); setSelectedId(null); setEditError(''); setNotice('Original outfit restored.'); }}>Reset changes</button></div>}
        <div className="outfit-board-actions">
          {onGuide && <button type="button" className="outfit-board-secondary" disabled={disabled || !layout} onClick={() => onGuide(draft)}>Styling guide</button>}
          {onWear && <button type="button" className="outfit-board-wear" disabled={disabled || !layout} onClick={() => onWear(draft)}><Icon name="check" size={17} />Wear this outfit</button>}
        </div>
        <p>Preview only. Confirm wearing in the next step.</p>
      </footer>
    </dialog>
  );
}
