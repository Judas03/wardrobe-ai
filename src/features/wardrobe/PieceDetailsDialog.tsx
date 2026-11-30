import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Garment } from '../../domain/index.js';
import { Icon } from '../chat/icons.js';
import { statusLabels, type Confirmation } from '../chat/stylistTypes.js';
import { CATEGORY_LABELS } from './tagUtils.js';
import './pieceDetails.css';

export function PieceDetailsDialog({ garment, photo, busy, canClose, returnFocusTo, error, confirmation, onPropose, onConfirm, onCancel, onAsk, onClose }: {
  garment: Garment; photo: ReactNode; busy: boolean; canClose: boolean; error: string; confirmation: Confirmation | null;
  returnFocusTo: HTMLElement | null;
  onPropose(change: Confirmation): void; onConfirm(): void; onCancel(): void; onAsk(): void; onClose(): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const review = useRef<HTMLElement>(null);
  const [name, setName] = useState(garment.label);
  useEffect(() => { setName(garment.label); }, [garment.id, garment.label]);
  useEffect(() => {
    const element = dialog.current!;
    const opener = returnFocusTo;
    element.showModal();
    return () => { if (element.open) element.close(); if (opener?.isConnected) opener.focus({ preventScroll: true }); };
  }, []);
  const reviewing = confirmation?.garment.id === garment.id ? confirmation : null;
  useEffect(() => { if (reviewing) review.current?.querySelector('button')?.focus({ preventScroll: true }); }, [reviewing]);
  const locked = busy || !!reviewing;
  const wearing = garment.availability === 'WEARING';
  return <dialog className="piece-dialog" ref={dialog} aria-labelledby="piece-dialog-title" onCancel={event => { event.preventDefault(); if (canClose) onClose(); }} onClick={event => {
    if (!canClose || event.target !== event.currentTarget) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
  }}>
    <header className="piece-dialog-header"><span>Piece details</span><button className="icon-button" aria-label="Close piece details" disabled={!canClose} onClick={onClose} autoFocus><Icon name="close" /></button></header>
    <div className="piece-dialog-body">
      <div className="piece-dialog-layout"><div className="piece-dialog-photo">{photo}</div>
        <div className="piece-dialog-copy"><h2 id="piece-dialog-title">{garment.label}</h2><p className="piece-dialog-tags">{[CATEGORY_LABELS[garment.tags.category], ...garment.tags.colors, garment.tags.pattern].filter(Boolean).join(' · ')}</p>
          <p className={`piece-dialog-status ${garment.availability.toLowerCase()}`} role="status">{statusLabels[garment.availability]}</p>
          <fieldset className="piece-availability" disabled={locked || wearing}><legend>Change status</legend><div className="status-options" aria-label="Availability">{(['AVAILABLE', 'LAUNDRY', 'UNAVAILABLE'] as const).map(status => <button key={status} aria-pressed={garment.availability === status} disabled={garment.availability === status} onClick={() => onPropose({ kind: 'AVAILABILITY', garment, status })}>{statusLabels[status]}</button>)}</div></fieldset>
          {wearing && <p className="piece-dialog-hint">This piece is in an active outfit. Finish wearing that outfit before changing its status, name or removing it.</p>}
          <button className="soft-button piece-ask" disabled={locked} onClick={onAsk}>Ask about this piece<Icon name="arrow" size={15} /></button>
          <details className="piece-rename"><summary>Edit name</summary><form onSubmit={event => { event.preventDefault(); if (!locked && !wearing && name.trim() && name.trim() !== garment.label) onPropose({ kind: 'RENAME', garment, label: name.trim() }); }}><label>New name<input value={name} maxLength={80} required disabled={locked || wearing} onChange={event => setName(event.target.value)} /></label><button className="soft-button" disabled={locked || wearing || !name.trim() || name.trim() === garment.label}>Review change</button></form></details>
          <button className="text-button danger-text piece-remove" disabled={locked || wearing} onClick={() => onPropose({ kind: 'DELETE', garment })}><Icon name="trash" size={15} />Remove piece</button>
        </div>
      </div>
    </div>
    <footer className="piece-dialog-footer">
      {reviewing && <section className="piece-change-review" ref={review} aria-label="Confirm wardrobe change"><p>{reviewing.kind === 'DELETE' ? `Remove ${reviewing.garment.label.toLowerCase()}?` : reviewing.kind === 'RENAME' ? `Rename this piece to “${reviewing.label}”?` : `Mark ${reviewing.garment.label.toLowerCase()} as ${statusLabels[reviewing.status].toLowerCase()}?`}</p><div><button className="soft-button primary" disabled={busy} onClick={onConfirm}>Confirm</button><button className="text-button" disabled={busy} onClick={onCancel}>Cancel</button></div></section>}
      {!reviewing && !busy && !error && <p className="piece-footer-hint">Changes are saved after you confirm.</p>}
      {busy && <p className="piece-dialog-hint" role="status">Saving the change…</p>}
      {error && <p className="piece-dialog-error" role="alert">{error}</p>}
    </footer>
  </dialog>;
}
