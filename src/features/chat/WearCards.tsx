import { useState, type ReactNode } from 'react';
import type { Garment, OutfitProposal, OutfitRating, WardrobeRepositoryV1, WearHistoryEntry, WearRecord } from '../../domain/index.js';
import { Icon } from './icons.js';

type Photo = (garment: Garment) => ReactNode;
type FinishChoices = Parameters<WardrobeRepositoryV1['finishWear']>[0]['items'];
function Pieces({ ids, garments, photo }: { ids: readonly string[]; garments: readonly Garment[]; photo: Photo }) {
  return <div className="wear-pieces">{ids.map(id => {
    const garment = garments.find(piece => piece.id === id);
    return garment ? <div className="wear-piece" key={id}><div className="wear-piece-photo">{photo(garment)}</div><span>{garment.label}</span></div> : null;
  })}</div>;
}

export function WearConfirmation({ proposal, garments, photo, busy, onConfirm, onCancel }: {
  proposal: OutfitProposal; garments: readonly Garment[]; photo: Photo; busy: boolean;
  onConfirm: () => void; onCancel: () => void;
}) {
  return <section className="wear-card wear-confirmation" aria-label="Confirm outfit to wear">
    <h2>Wear this outfit?</h2><Pieces ids={proposal.items.map(item => item.garmentId)} garments={garments} photo={photo} />
    <p className="wear-hint">These pieces will be marked as wearing until you’re done.</p>
    <div className="wear-actions"><button className="soft-button primary" disabled={busy} onClick={onConfirm}>Confirm outfit<Icon name="check" size={16} /></button><button className="text-button" disabled={busy} onClick={onCancel}>Cancel</button></div>
  </section>;
}

export function ActiveWear({ wear, garments, photo, busy, reviewing, onBeginFinish, onFinish, onCancel }: {
  wear: WearRecord; garments: readonly Garment[]; photo: Photo; busy: boolean; reviewing: boolean;
  onBeginFinish: () => void; onFinish: (items: FinishChoices) => void; onCancel: () => void;
}) {
  return <section className="wear-card active-wear" data-wear-id={wear.id} aria-label="Wearing now">
    <div className="wear-card-heading"><h2>{reviewing ? 'What needs a wash?' : 'Wearing now'}</h2>{!reviewing && <button className="text-button" disabled={busy} onClick={onBeginFinish}>Done wearing<Icon name="arrow" size={14} /></button>}</div>
    {reviewing ? <FinishReview wear={wear} garments={garments} photo={photo} busy={busy} onFinish={onFinish} onCancel={onCancel} />
      : <Pieces ids={wear.items.map(item => item.garmentId)} garments={garments} photo={photo} />}
  </section>;
}

function FinishReview({ wear, garments, photo, busy, onFinish, onCancel }: {
  wear: WearRecord; garments: readonly Garment[]; photo: Photo; busy: boolean;
  onFinish: (items: FinishChoices) => void; onCancel: () => void;
}) {
  const [choices, setChoices] = useState<Record<string, 'LAUNDRY' | 'AVAILABLE'>>({});
  const complete = wear.items.every(item => !!choices[item.garmentId]);
  function chooseAll(availability: 'LAUNDRY' | 'AVAILABLE') { setChoices(Object.fromEntries(wear.items.map(item => [item.garmentId, availability]))); }
  return <div className="finish-review" aria-label="Finish wearing review">
    <p className="wear-hint">Choose where each piece goes.</p><div className="finish-shortcuts"><button className="text-button" disabled={busy} onClick={() => chooseAll('LAUNDRY')}>All need washing</button><button className="text-button" disabled={busy} onClick={() => chooseAll('AVAILABLE')}>All ready to wear</button></div>
    {wear.items.map(item => {
      const garment = garments.find(piece => piece.id === item.garmentId);
      const label = garment?.label ?? (!item.deleted ? item.label : 'Removed piece');
      return <div className="finish-piece" key={item.garmentId} data-garment-id={item.garmentId}>
        <div className="finish-piece-heading">{garment && <div className="wear-piece-photo">{photo(garment)}</div>}<span>{label}</span></div>
        <div className="finish-options" role="group" aria-label={`Where should ${label} go?`}>{(['AVAILABLE', 'LAUNDRY'] as const).map(status => <button key={status} disabled={busy} aria-pressed={choices[item.garmentId] === status} onClick={() => setChoices(value => ({ ...value, [item.garmentId]: status }))}>{status === 'AVAILABLE' ? 'Ready to wear' : 'Needs washing'}</button>)}</div>
      </div>;
    })}
    <div className="wear-actions"><button className="soft-button primary" disabled={busy || !complete} onClick={() => { if (complete) onFinish(wear.items.map(item => ({ garmentId: item.garmentId, availability: choices[item.garmentId] }))); }}>Finish wearing<Icon name="check" size={16} /></button><button className="text-button" disabled={busy} onClick={onCancel}>Keep wearing</button></div>
  </div>;
}

export function WearFeedback({ entry, busy, onSave, onDismiss }: {
  entry: WearHistoryEntry; busy: boolean; onSave: (id: string, score: OutfitRating['score']) => Promise<boolean>; onDismiss?: () => void;
}) {
  const [score, setScore] = useState<OutfitRating['score'] | null>(entry.rating?.score ?? null);
  const [saved, setSaved] = useState(false);
  return <section className="wear-feedback" aria-label="Outfit feedback" data-wear-id={entry.wear.id}>
    <h3>How did this outfit feel?</h3><div className="feedback-scores" role="group" aria-label="Rate this outfit">{([1, 2, 3, 4, 5] as const).map(value => <button key={value} disabled={busy} aria-label={`Rate outfit ${value} out of 5`} aria-pressed={score === value} onClick={() => { setScore(value); setSaved(false); }}><span aria-hidden="true">{value}</span></button>)}</div>
    <div className="feedback-scale" aria-hidden="true"><span>Not for me</span><span>Loved it</span></div>
    <div className="wear-actions"><button className="soft-button" disabled={busy || score === null || score === entry.rating?.score} onClick={async () => {
      if (score === null || !await onSave(entry.wear.id, score)) return;
      if (onDismiss) onDismiss();
      else setSaved(true);
    }}>Save feedback</button>{onDismiss && <button className="text-button" disabled={busy} onClick={onDismiss}>Not now</button>}</div>
    {(saved || entry.rating) && <p className="wear-hint" role="status">{saved ? `Rating saved: ${score} out of 5.` : `Your rating: ${entry.rating!.score} out of 5`}</p>}
  </section>;
}

export function WearHistory({ entries, garments, photo, busy, onSave }: {
  entries: readonly WearHistoryEntry[]; garments: readonly Garment[]; photo: Photo; busy: boolean;
  onSave: (id: string, score: OutfitRating['score']) => Promise<boolean>;
}) {
  const finished = entries.filter(entry => entry.wear.finishedAt !== null).slice(0, 6);
  if (!finished.length) return null;
  return <details className="wear-history"><summary>Recently worn</summary><div className="wear-history-list">{finished.map(entry => <article className="wear-card" key={entry.wear.id}>
    <p className="wear-history-date">{new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(new Date(entry.wear.startedAt))}</p>
    <Pieces ids={entry.wear.items.map(item => item.garmentId)} garments={garments} photo={photo} />
    {entry.wear.items.some(item => item.deleted) && <p className="wear-hint">Some pieces have been removed from your wardrobe.</p>}
    <WearFeedback entry={entry} busy={busy} onSave={onSave} />
  </article>)}</div></details>;
}
