import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { InferenceSource } from 'firebase/ai';
import { LIMITS, photoInputSchema, type PhotoInput, type PhotoTaggingResult, type PhotoTaggingService } from '../domain/index.js';
import { PHOTO_INSTRUCTION, PHOTO_GENERATION_CONFIG } from './photoProtocol.js';
import { browserPhotoAIConfig, developmentAppCheckEnabled } from './browserConfig.js';

type Preview = { photo: PhotoInput; url: string };

// Temporary panel adapter only. The wardrobe track owns the reusable preparePhoto
// implementation and its browser/orientation acceptance. Never stores a photo.
async function prepareTestPreview(file: File): Promise<PhotoInput> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Choose a JPEG, PNG or WebP. Re-export HEIC or other formats as JPEG first.');
  }
  if (!file.size || file.size > LIMITS.originalImageBytes) throw new Error('Choose a nonempty photo under 20 MiB.');
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { throw new Error('This image could not be decoded. Re-export it as JPEG or PNG and try again.'); }
  try {
    const scale = Math.min(1, LIMITS.photoEdge / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Your browser could not prepare the preview. Try a current desktop browser.');
    // Flatten transparency on white; canvas re-encoding omits original EXIF.
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.86));
    const prepared = photoInputSchema.safeParse({ blob, mimeType: 'image/jpeg', width: canvas.width, height: canvas.height });
    canvas.width = canvas.height = 0;
    if (!prepared.success) throw new Error('The prepared photo exceeds 2 MiB. Choose a smaller or simpler photo and try again.');
    return prepared.data;
  } finally { bitmap.close(); }
}

/** Temporary, unsaved AI integration surface; not wardrobe capture/review UI. */
export function PhotoTestPanel({ photoTagging }: { photoTagging: PhotoTaggingService }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [consent, setConsent] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'preparing' | 'analyzing'>('idle');
  const [result, setResult] = useState<PhotoTaggingResult | null>(null);
  const [notice, setNotice] = useState('');
  const epoch = useRef(0);
  const request = useRef<AbortController | null>(null);
  const previewRef = useRef<Preview | null>(null);
  const config = browserPhotoAIConfig();
  const debug = developmentAppCheckEnabled();

  function invalidate() {
    epoch.current += 1;
    request.current?.abort();
    request.current = null;
    setConsent(false);
    setResult(null);
    setNotice('');
    setPhase('idle');
  }

  function discardPreview() {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current.url);
    previewRef.current = null;
    setPreview(null);
  }

  useEffect(() => () => {
    epoch.current += 1;
    request.current?.abort();
    if (previewRef.current) URL.revokeObjectURL(previewRef.current.url);
  }, []);

  async function selectPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    invalidate();
    discardPreview();
    const current = epoch.current;
    setPhase('preparing');
    try {
      const photo = await prepareTestPreview(file);
      if (epoch.current !== current) return;
      const next = { photo, url: URL.createObjectURL(photo.blob) };
      previewRef.current = next;
      setPreview(next);
      setPhase('idle');
    } catch (error) {
      if (epoch.current !== current) return;
      setPhase('idle');
      setNotice(error instanceof Error ? error.message : 'The photo could not be prepared. Try a JPEG or PNG.');
    }
  }

  async function analyze() {
    if (!preview || !consent || phase !== 'idle' || request.current || !config) return;
    const current = ++epoch.current;
    const controller = new AbortController();
    request.current = controller;
    setConsent(false);
    setResult(null);
    setNotice('');
    setPhase('analyzing');
    try {
      const outcome = await photoTagging.analyzePhoto({ photo: preview.photo,
        consent: { kind: 'SEND_THIS_PHOTO', granted: true }, signal: controller.signal });
      if (epoch.current !== current || controller.signal.aborted) return;
      if (outcome.ok) setResult(outcome.value);
      else {
        const message = 'message' in outcome.error && typeof outcome.error.message === 'string'
          ? outcome.error.message : `Analysis failed (${outcome.error.code}). Check Firebase setup and explicitly try again.`;
        setNotice(`${outcome.error.code}: ${message}`);
      }
    } catch {
      if (epoch.current === current) setNotice('Analysis failed unexpectedly. Check your connection and explicitly try again.');
    } finally {
      if (epoch.current === current) { setPhase('idle'); request.current = null; }
    }
  }

  return <main>
    <header className="masthead"><a className="brand" href="/">Wardrobe AI<span className="brand-stitch" aria-hidden="true">✳</span></a><span className="test-label">Photo analysis test</span></header>
    <div className="intro"><h1>Start with one garment.</h1><p>Test photo-to-tag suggestions before wardrobe integration. Every result here is temporary and unsaved.</p></div>
    <div className="workbench">
      <section className="photo-side" aria-labelledby="photo-heading">
        <div className="section-heading"><h2 id="photo-heading">Your photo</h2><span className="pill">{preview ? 'Prepared locally' : 'Stays here until you send'}</span></div>
        <div className={`photo-stage ${preview ? 'has-photo' : ''}`} aria-busy={phase === 'preparing'}>
          {preview ? <img src={preview.url} alt="Exact prepared garment image that will be sent for analysis" /> : <div className="empty-photo">
            <svg viewBox="0 0 100 100" width="100" height="100" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M43 32c0-12 18-12 18-1 0 8-11 9-11 17L16 68c-5 3-3 9 3 9h62c6 0 8-6 3-9L50 48" /><path d="M24 85h52" strokeDasharray="2 5" /></svg>
            <h3>{phase === 'preparing' ? 'Preparing your preview…' : 'One piece. A clear view.'}</h3><p>Lay it flat or hang it in good light.<br />Keep other garments out of frame.</p>
          </div>}
        </div>
        <div className="photo-actions"><label className="file-button" htmlFor="garment-photo">{preview ? 'Replace photo' : 'Choose a garment photo'}</label>
          <input id="garment-photo" className="file-input" type="file" accept="image/jpeg,image/png,image/webp" onChange={selectPhoto} />
          {(preview || phase === 'preparing') && <button className="text-button" onClick={() => { invalidate(); discardPreview(); }}>Clear photo</button>}
        </div>
        <p className="small">JPEG, PNG or WebP, up to 20 MiB. The temporary preview is re-encoded as JPEG, at most 1600 px per edge and 2 MiB. Check its orientation before sending.</p>
      </section>
      <section className="analysis-side" aria-labelledby="analysis-heading">
        <div className="section-heading"><h2 id="analysis-heading">Before you send</h2><span className="pill cloud-pill">Cloud only</span></div>
        <p className="disclosure">The image shown here and the analysis instructions below will go to Google’s cloud model through Firebase AI Logic.</p>
        {preview && <p className="image-facts">{preview.photo.width} × {preview.photo.height} px · {preview.photo.blob.size.toLocaleString()} bytes · JPEG</p>}
        <p className="small">The request includes the prepared image and fixed instructions. Your original file, filename, wardrobe, history and personal notes are excluded. Standard Firebase app identification and App Check attestation accompany the request.</p>
        <details><summary>Inspect the exact request text and settings</summary>
          <p className="small">Model: {config?.model ?? 'Not configured'}. Firebase AI Logic / Gemini Developer API. Requested mode: ONLY_IN_CLOUD.</p>
          <pre>{PHOTO_INSTRUCTION}</pre>
          <p className="small">Image payload: inline base64 of the exact JPEG preview above. Response settings and schema:</p>
          <pre>{JSON.stringify(PHOTO_GENERATION_CONFIG, null, 2)}</pre>
        </details>
        {!config && <p className="notice" role="alert">Firebase configuration is incomplete. Check the private .env.local and restart the preview. No live request has been verified.</p>}
        {debug && <details className="debug-help"><summary>Local App Check setup</summary><p className="small">On the first send, the SDK may show a private debug token in your browser console. Register it yourself in Firebase Console → App Check → Apps → Manage debug tokens. Keep it out of chat, screenshots and source control. Keep AI Logic enforcement enabled.</p></details>}
        <label className="consent"><input type="checkbox" checked={consent} disabled={!preview || phase !== 'idle'} onChange={event => setConsent(event.target.checked)} /><span>I consent to send this exact preview and the disclosed instructions to Google for this analysis.</span></label>
        <div className="send-actions"><button className="primary-button" disabled={!preview || !consent || phase !== 'idle' || !config} onClick={analyze}>{phase === 'analyzing' ? 'Analyzing in the cloud…' : 'Send photo for analysis'}</button>
          {phase === 'analyzing' && <button className="text-button" onClick={() => { invalidate(); setNotice('Cancelled. A request already sent may still finish in the cloud.'); }}>Cancel analysis</button>}
        </div>
        <div aria-live="polite" aria-atomic="true" className="response-area">
          {phase === 'analyzing' && <p role="status">Waiting for App Check and the model. You can cancel or replace the photo. Cancellation cannot recall an image already sent.</p>}
          {notice && <p className="notice" role="alert">{notice}</p>}
          {result && <div className="result"><div className="section-heading"><h2>{result.kind === 'REVIEW' ? 'Suggested tags' : 'Try a clearer photo'}</h2><span className="pill">Unsaved</span></div>
            <p className="source">SDK-reported source: {result.inferenceSource === InferenceSource.IN_CLOUD ? 'IN_CLOUD' : 'ON_DEVICE'} ({result.inferenceSource})</p>
            {result.kind === 'CLEARER_PHOTO' ? <p>{result.message}</p> : <>
              <dl className="tag-list"><dt>Category</dt><dd>{result.hints.category}</dd><dt>Colors</dt><dd>{result.hints.colors.join(', ') || 'Unknown'}</dd><dt>Pattern</dt><dd>{result.hints.pattern ?? 'Unknown'}</dd><dt>Style hints</dt><dd>{result.hints.styles.join(', ') || 'None suggested'}</dd><dt>Occasion hints</dt><dd>{result.hints.occasionHints.join(', ') || 'None suggested'}</dd></dl>
              <details><summary>Structured tag hints</summary><pre>{JSON.stringify(result.hints, null, 2)}</pre></details>
            </>}
            <p className="small">AI suggestions need your review. Nothing is saved to your wardrobe. Clearing or leaving this page discards these results.</p>
          </div>}
        </div>
      </section>
    </div>
    <footer>Temporary AI test · Owner review and wardrobe saving arrive with wardrobe integration. No offline inference in this slice.</footer>
  </main>;
}
