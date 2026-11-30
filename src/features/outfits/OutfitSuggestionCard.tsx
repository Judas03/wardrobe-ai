import type { ReactNode } from 'react';
import { validateOutfitProposal, type Garment, type OutfitProposal } from '../../domain/index.js';
import { Icon } from '../chat/icons.js';

export function OutfitSuggestionCard({ proposal, index, garments, busy, photo, onWear, onBoard, onGuide, onPreview }: {
  proposal: OutfitProposal; index: number; garments: readonly Garment[]; busy: boolean;
  photo(garment: Garment): ReactNode; onWear(): void; onBoard(): void; onGuide(): void; onPreview(): void;
}) {
  const stale = !validateOutfitProposal(proposal, garments).ok;
  const disabled = busy || stale;
  return <section className="chat-outfit-card" data-stale={stale} aria-label={`Outfit ${index + 1}`}>
    <div className="outfit-card-heading"><h3>Outfit {index + 1}</h3><span>{proposal.items.length} pieces</span></div>
    <div className="outfit-photo-strip">{proposal.items.map(ref => {
      const garment = garments.find(item => item.id === ref.garmentId);
      const chosen = proposal.request.requiredGarmentIds?.includes(ref.garmentId);
      return garment ? <div key={ref.garmentId} data-chosen={chosen || undefined}>{photo(garment)}<span title={garment.label}>{garment.label}</span>{chosen && <small className="outfit-chosen-label">Your pick</small>}</div> : null;
    })}</div>
    <p className="outfit-reason">{proposal.reason}</p>
    <div className="outfit-main-actions"><button className="soft-button primary wear-outfit-button" disabled={disabled} onClick={onWear}><Icon name="check" size={16} />Wear this</button><button className="soft-button" disabled={disabled} onClick={onBoard}>View outfit board</button></div>
    <details className="outfit-more"><summary>Styling &amp; virtual try-on<Icon name="chevron-down" size={16} /></summary><div className="outfit-visual-actions"><button className="soft-button" disabled={disabled} onClick={onGuide}>Show styling guide</button><button className="soft-button" disabled={disabled} onClick={onPreview}>Preview on me</button></div></details>
    {stale && <small className="outfit-stale-note">These pieces have changed. Ask for a fresh outfit to wear them.</small>}
  </section>;
}
