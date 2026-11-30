import { useEffect, useRef, useState } from 'react';
import { LIMITS, type OutfitRequest, type WardrobeRepositoryV1 } from '../../domain/index.js';
import type { OutfitRecommendations, OutfitService } from '../../ai/outfitRecommendations.js';

export function OutfitPanel({ repository, service, wardrobeVersion }: {
  repository: WardrobeRepositoryV1; service: OutfitService; wardrobeVersion: number;
}) {
  const [occasion, setOccasion] = useState('');
  const [temperature, setTemperature] = useState('');
  const [preferences, setPreferences] = useState('');
  const [ready, setReady] = useState(false);
  const [phase, setPhase] = useState<'preparing' | 'generating' | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [result, setResult] = useState<OutfitRecommendations | null>(null);
  const active = useRef<AbortController | null>(null);
  const epoch = useRef(0);

  function invalidate(message = '') {
    ++epoch.current;
    active.current?.abort();
    active.current = null;
    setPhase(null); setProgress(null); setResult(null); setError(''); setNotice(message);
  }
  useEffect(() => {
    invalidate();
    return () => { ++epoch.current; active.current?.abort(); active.current = null; };
  }, [repository, service, wardrobeVersion]);

  // A second tab may edit/delete clothes. Discard a visible result on return;
  // every generation also rereads storage before and after model inference.
  useEffect(() => {
    const returned = () => { if (document.visibilityState === 'visible') invalidate(); };
    window.addEventListener('focus', returned);
    document.addEventListener('visibilitychange', returned);
    return () => {
      window.removeEventListener('focus', returned);
      document.removeEventListener('visibilitychange', returned);
    };
  }, []);

  async function prepare() {
    invalidate(); setReady(false); setPhase('preparing');
    const controller = new AbortController(); active.current = controller;
    const sequence = epoch.current;
    const outcome = await service.prepare({ signal: controller.signal, onProgress: value => {
      if (sequence === epoch.current && !controller.signal.aborted) setProgress(Math.round(value * 100));
    } });
    if (sequence !== epoch.current || controller.signal.aborted) return;
    active.current = null; setPhase(null); setProgress(null);
    if (outcome.ok) { setReady(true); setNotice('Browser model prepared. Ask for an outfit to verify local inference.'); }
    else setError(outcome.error.message);
  }

  async function generate() {
    invalidate(); setPhase('generating');
    const controller = new AbortController(); active.current = controller;
    const sequence = epoch.current;
    const request: OutfitRequest = { occasion,
      ...(temperature.trim() ? { temperatureC: Number(temperature) } : {}),
      ...(preferences.trim() ? { preferences } : {}),
    };
    const outcome = await service.recommend({ request, repository, signal: controller.signal });
    if (sequence !== epoch.current || controller.signal.aborted) return;
    active.current = null; setPhase(null);
    if (outcome.ok) setResult(outcome.value);
    else setError(outcome.error.message);
  }

  return <section className="card outfit-panel" aria-labelledby="outfit-title">
    <div className="outfit-heading">
      <div><h2 id="outfit-title">What are you dressing for?</h2>
        <p className="muted">Choose from the clothes you own and have marked Available.</p></div>
      <span className="pill">On-device only</span>
    </div>
    <p className="small-text muted">Your occasion, saved profile influences, reviewed clothing tags and limited wear history stay in the browser for outfit reasoning.
      Photos are excluded. Preparing the model may download browser files; prepare it online before trying offline.</p>
    <div className="form-actions">
      <button type="button" className="btn btn-secondary" disabled={phase !== null} onClick={() => { void prepare(); }}>
        {ready ? 'Prepare browser model again' : 'Prepare browser model'}
      </button>
      <span className="small-text muted" role="status">{phase === 'preparing'
        ? `Preparing browser model${progress === null ? '…' : `: ${progress}%`}`
        : ready ? 'Model prepared for this page' : 'Prepare the model to begin'}</span>
    </div>
    <form className="outfit-form" onSubmit={event => { event.preventDefault(); void generate(); }}>
      <label className="field"><span>Occasion</span>
        <input name="occasion" value={occasion} required maxLength={LIMITS.occasionChars}
          placeholder="For example, a casual dinner with friends" onChange={event => { invalidate(); setOccasion(event.target.value); }} />
      </label>
      <div className="outfit-options">
        <label className="field"><span>Temperature in °C (optional)</span>
          <input name="temperature" type="number" min={-60} max={60} step="any" value={temperature}
            placeholder="Enter it yourself" onChange={event => { invalidate(); setTemperature(event.target.value); }} />
        </label>
        <label className="field"><span>Style preferences (optional)</span>
          <textarea name="outfitPreferences" rows={2} maxLength={LIMITS.preferenceChars} value={preferences}
            placeholder="For example, relaxed and mostly neutral colors" onChange={event => { invalidate(); setPreferences(event.target.value); }} />
        </label>
      </div>
      <div className="form-actions">
        <button className="btn btn-primary" disabled={!ready || phase !== null || !occasion.trim()}>
          {phase === 'generating' ? 'Choosing outfits…' : 'Suggest outfits on this device'}
        </button>
        {(phase || result) && <button type="button" className="btn btn-secondary"
          onClick={() => invalidate('Suggestions cleared. Any local calculation already started may still finish; its result will be ignored.')}>
          {phase ? 'Cancel outfit request' : 'Clear suggestions'}
        </button>}
      </div>
    </form>
    {phase === 'generating' && <p role="status" className="muted">Reading your available clothes and choosing outfits locally…</p>}
    {notice && <p role="status" className="small-text muted">{notice}</p>}
    {error && <p role="alert" className="banner banner-error">{error}</p>}
    {result && <div className="outfit-results" aria-live="polite">
      <p className="small-text outfit-source">Verified on this device <span>(SDK source: {result.inferenceSource})</span></p>
      <p className="small-text muted">Considering {result.considered} of {result.totalAvailable} available garments.
        {result.considered < result.totalAvailable && ' Suggestions cover this subset; other clothes may also work.'}</p>
      {result.output.kind === 'CLARIFICATION' ? <p className="banner banner-info">{result.output.question}</p>
        : <div className="outfit-list">{result.output.proposals.map((proposal, index) => <article className="outfit-suggestion" key={proposal.id}>
          <h3>Outfit {index + 1}</h3>
          <ul>{proposal.items.map(item => <li key={item.garmentId}>
            {result.garments.find(garment => garment.id === item.garmentId)?.label}
          </li>)}</ul>
          <p>{proposal.reason}</p>
        </article>)}</div>}
      <p className="small-text muted">Suggestions do not change clothing availability.</p>
    </div>}
  </section>;
}
