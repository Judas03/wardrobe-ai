import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Garment, OutfitProposal, PhotoInput, WardrobeRepositoryV1 } from '../../domain/index.js';
import { describeStylingStep, type StylingGuide, type StylingService } from '../../ai/stylingGuide.js';
import { prepareTryOnReview, safeTryOnError, tryOnMessages, tryOnText, type TryOnReview, type TryOnService } from '../../ai/tryOn.js';
import { preparePhoto } from '../wardrobe/preparePhoto.js';
import { getPhotoPrepErrorMessage } from '../wardrobe/errorMessages.js';
import { StylingIllustration } from './StylingIllustration.js';
import './visualization.css';

function useBlobUrl(blob?: Blob) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!blob) { setUrl(''); return; }
    const next = URL.createObjectURL(blob); setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return url;
}
function PreparedPhoto({ photo, label }: { photo: PhotoInput; label: string }) {
  const url = useBlobUrl(photo.blob);
  return <figure><img src={url || undefined} alt={label} /><figcaption>{label}<small>{photo.width} × {photo.height}px · {photo.mimeType} · {photo.blob.size.toLocaleString()} bytes</small></figcaption></figure>;
}

export function OutfitVisualization({ proposal, initialMode, garments, repository, styling, tryOn, photo, onClose }: {
  proposal: OutfitProposal; initialMode: 'guide' | 'personal'; garments: readonly Garment[]; repository: WardrobeRepositoryV1;
  styling: StylingService; tryOn: TryOnService; photo: (garment: Garment) => ReactNode; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const active = useRef<AbortController | null>(null);
  const sequence = useRef(0);
  const [mode, setMode] = useState(initialMode);
  const [guide, setGuide] = useState<StylingGuide | null>(null);
  const [review, setReview] = useState<TryOnReview | null>(null);
  const [preview, setPreview] = useState<Blob | null>(null);
  const previewUrl = useBlobUrl(preview ?? undefined);
  const [decoded, setDecoded] = useState(false);
  const [approved, setApproved] = useState(false);
  const [busy, setBusy] = useState<'guide' | 'preparing' | 'generating' | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const configuration = tryOn.configuration();
  const selected = proposal.items.flatMap(ref => garments.filter(item => item.id === ref.garmentId));
  const stale = proposal.items.some(ref => !garments.some(item => item.id === ref.garmentId && item.revision === ref.revision && item.availability === 'AVAILABLE'));
  useEffect(() => {
    const trigger = document.activeElement;
    dialog.current?.showModal();
    return () => { ++sequence.current; active.current?.abort(); if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus(); };
  }, []);
  function cancel() {
    ++sequence.current; active.current?.abort(); active.current = null; setBusy(null); setApproved(false);
  }
  function discard() { cancel(); setReview(null); setPreview(null); setDecoded(false); setError(''); setNotice('Personal photo and preview discarded from this app. Any downloaded copy stays on your device.'); }
  useEffect(() => {
    if (stale) { cancel(); setReview(null); setPreview(null); setGuide(null); setError(tryOnMessages.STALE_WARDROBE); }
  }, [stale]);
  function start(kind: NonNullable<typeof busy>) {
    cancel(); const controller = new AbortController(); active.current = controller;
    const epoch = sequence.current; setBusy(kind); setError(''); setNotice('');
    return { controller, current: () => sequence.current === epoch && !controller.signal.aborted };
  }
  async function makeGuide() {
    if (active.current || stale) return;
    const op = start('guide');
    try {
      const result = await styling.guide({ proposal, repository, signal: op.controller.signal });
      if (!op.current()) return;
      if (result.ok) { setGuide(result.value); setNotice('Guide prepared on this device. Illustrations are drawn by the app.'); }
      else setError(result.error.message);
    } catch { if (op.current()) setError('The local guide could not be prepared. Try again in supported desktop Chrome.'); }
    finally { if (op.current()) { active.current = null; setBusy(null); } }
  }
  async function choosePerson(selectedFile: File) {
    const op = start('preparing'); setReview(null); setPreview(null); setDecoded(false);
    try {
      const prepared = await preparePhoto(selectedFile, op.controller.signal);
      if (!op.current()) return;
      if (!prepared.ok) { setError(getPhotoPrepErrorMessage(prepared.error.code)); return; }
      const next = await prepareTryOnReview(repository, proposal, prepared.value, guide ?? undefined);
      if (op.current()) setReview(next);
    } catch (reason) { if (op.current()) setError(safeTryOnError(reason).message); }
    finally { if (op.current()) { active.current = null; setBusy(null); } }
  }
  async function generate() {
    if (!review || !approved || active.current || !configuration.enabled || stale) return;
    const op = start('generating'); setPreview(null); setDecoded(false);
    try {
      const result = await tryOn.generate({ review, consent: { kind: 'SEND_THIS_REVIEW', reviewId: review.id, granted: true }, repository, signal: op.controller.signal });
      if (!op.current()) return;
      if (result.ok) { setPreview(result.value); setNotice('AI-generated visualization. Check the differences from your original photos.'); }
      else setError(result.error.message);
    } catch { if (op.current()) setError(tryOnMessages.GENERATION_FAILED); }
    finally { if (op.current()) { active.current = null; setBusy(null); } }
  }
  function download() {
    if (!preview || !previewUrl || !decoded) return;
    const a = document.createElement('a'); a.href = previewUrl; a.download = `ai-outfit-preview.${preview.type === 'image/png' ? 'png' : 'jpg'}`; a.click();
    setNotice('Preview downloaded to this device. It is not added to your wardrobe or backups.');
  }
  return <dialog className="outfit-visualization" ref={dialog} aria-labelledby="visualization-title" onCancel={e => { e.preventDefault(); onClose(); }} onClose={onClose}>
    <div className="visualization-heading"><h2 id="visualization-title">How to wear this outfit</h2><button className="text-button" onClick={onClose} aria-label="Close outfit visualization">Close</button></div>
    <div className="visualization-modes" aria-label="Outfit visualization options"><button className="soft-button" aria-pressed={mode === 'guide'} disabled={!!busy} onClick={() => { setMode('guide'); setError(''); setNotice(''); }}>Local styling guide</button><button className="soft-button" aria-pressed={mode === 'personal'} disabled={!!busy} onClick={() => { setMode('personal'); setError(''); setNotice(''); }}>Preview on me</button></div>
    {mode === 'guide' ? <section aria-label="Local styling guide">
      <p>See the styling change beside your own clothes. These generic garment drawings show the technique; your body, exact fit and drape are not predicted.</p>
      <div className="outfit-photo-strip visualization-originals">{selected.map(item => <div key={item.id}>{photo(item)}<span>{item.label}</span></div>)}</div>
      {guide ? <ol className="styling-steps" data-inference-source={guide.inferenceSource}>{guide.steps.map(step => {
        const garment = selected.find(item => item.id === step.garmentId)!;
        const copy = describeStylingStep(step, selected);
        return <li key={`${step.garmentId}:${step.choice}`}><div className="styling-step-visuals"><div className="styling-actual">{photo(garment)}<small>{garment.label}</small></div><StylingIllustration choice={step.choice} garment={garment} selected={selected} /></div><div><h3>{copy.title}</h3><p>{copy.instruction}</p>{!copy.visual && <small>Text guidance; no matching diagram.</small>}</div></li>;
      })}</ol> : <button className="soft-button primary" disabled={!!busy || stale} onClick={() => { void makeGuide(); }}>Show how to wear it</button>}
      <p className="visualization-note">Prepared on this device. Skip any technique that your garment does not support.</p>
    </section> : <section aria-label="Personal try-on review">
      <p>Choose a photo of yourself and review every prepared image below. Selection and preparation stay on this device.</p>
      <p className="photo-disclosure">Generating sends the selected person and garment photos to Google’s cloud. It may incur image-generation charges.</p>
      <p>AI-generated visualization only. It may change your appearance and clothing details; it cannot reliably show fit or reproduce you or your clothes exactly.</p>
      {!configuration.enabled && <p className="visualization-warning" role="status">{tryOnMessages.NOT_CONFIGURED}</p>}
      <button className="soft-button" disabled={!!busy || stale} onClick={() => file.current?.click()}>{review ? 'Replace personal photo' : 'Choose personal photo'}</button>
      <input ref={file} type="file" className="visually-hidden" aria-label="Choose personal photo" accept="image/jpeg,image/png,image/webp" onChange={e => { const chosen = e.target.files?.[0]; e.target.value = ''; if (chosen) void choosePerson(chosen); }} />
      {review && <div className="try-on-review"><h3>Exactly these {review.garments.length + 1} prepared photos will be sent</h3><div className="try-on-photos"><PreparedPhoto photo={review.person} label="Your personal photo" />{review.garments.map((item, index) => <PreparedPhoto key={item.garmentId} photo={item.photo} label={`Garment ${index + 1}: ${selected.find(garment => garment.id === item.garmentId)?.label ?? 'Selected piece'}`} />)}</div>
        <details className="request-details"><summary>Generation & privacy details</summary><p>Model: {configuration.model ?? 'Not configured'}. Provider: Google Gemini Developer API through Firebase AI Logic, cloud only, with App Check. Only the shown photos, their order/categories and the fixed instructions below are sent. Wardrobe history, filenames, metadata and chat are excluded.</p><pre>{tryOnText(review)}</pre></details>
        <label className="try-on-consent"><input type="checkbox" checked={approved} disabled={!!busy || stale} onChange={e => setApproved(e.target.checked)} />I approve sending these exact photos to Google for one potentially paid AI generation.</label>
        <button className="soft-button primary" disabled={!!busy || !approved || !configuration.enabled || stale} onClick={() => { void generate(); }}>Generate this preview</button>
      </div>}
      {preview && <figure className="try-on-result"><img src={previewUrl || undefined} alt="AI-generated outfit visualization; appearance, clothing and fit may be inaccurate" onLoad={() => setDecoded(true)} onError={() => { setPreview(null); setDecoded(false); setError(tryOnMessages.INVALID_RESPONSE); }} /><figcaption>AI-generated visualization · not a fit prediction</figcaption><div className="visualization-actions"><button className="soft-button" disabled={!decoded} onClick={download}>Save preview to device</button><button className="text-button" onClick={() => { setPreview(null); setDecoded(false); setNotice('Generated preview discarded.'); }}>Discard preview</button></div></figure>}
      <p className="visualization-note">Your personal photo and preview are held only for this open view, never in wardrobe storage, backups or app caches. Closing, reloading or discarding clears them from the app. Save preview downloads a copy only when you choose it. Photos already sent cannot be recalled from Google; cancelling may still incur charges.</p>
      {(review || preview || busy === 'preparing') && <button className="text-button danger-text" onClick={discard}>Discard personal photo & preview</button>}
    </section>}
    {busy && <p role="status">{busy === 'guide' ? 'Preparing your guide on this device…' : busy === 'preparing' ? 'Preparing photos locally…' : 'Generating in Google’s cloud…'} <button className="text-button" onClick={() => { const kind = busy; cancel(); setNotice(kind === 'generating' ? tryOnMessages.CANCELLED : 'Stopped. Any local work already started may finish; its result will be ignored.'); }}>Cancel {busy === 'generating' ? 'generation' : 'preparation'}</button></p>}
    {notice && <p role="status">{notice}</p>}{error && <p className="visualization-warning" role="alert">{error}</p>}
  </dialog>;
}
