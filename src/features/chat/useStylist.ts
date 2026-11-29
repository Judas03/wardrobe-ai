import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChatContext } from '../../ai/chatAgent.js';
import { outfitErrorMessages } from '../../ai/outfitRecommendations.js';
import { reviewedTagsSchema, type Garment, type OutfitRequest, type OutfitWeatherContext } from '../../domain/index.js';
import { preparePhoto } from '../wardrobe/preparePhoto.js';
import { getRepositoryErrorMessage } from '../wardrobe/errorMessages.js';
import { forecastTemperature, townLabel, type Town } from '../../weather/weather.js';
import { autoLabel } from './autoLabel.js';
import { statusLabels, type Confirmation, type LocationAction, type Message, type PendingLocation, type PhotoDraft, type StylistProps } from './stylistTypes.js';

export function useStylist({ repository, agent, outfits, photos, weather }: StylistProps) {
  const [garments, setGarments] = useState<readonly Garment[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [technicalError, setTechnicalError] = useState('');
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [draft, setDraft] = useState<PhotoDraft | null>(null);
  const [town, setTown] = useState<Town | null>(null);
  const [forecast, setForecast] = useState<OutfitWeatherContext | null>(null);
  const [pendingLocation, setPendingLocation] = useState<PendingLocation | null>(null);
  const [townChoices, setTownChoices] = useState<readonly Town[]>([]);
  const [canSkipWeather, setCanSkipWeather] = useState(false);
  const [outfitRetry, setOutfitRetry] = useState<{ request: OutfitRequest; weather?: OutfitWeatherContext } | null>(null);
  const [wardrobeOpen, setWardrobeOpen] = useState(false);
  const [selectedGarmentId, setSelectedGarmentId] = useState<string | null>(null);
  const [lastSource, setLastSource] = useState<string | null>(null);
  const active = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  const sequence = useRef(0);
  const readSequence = useRef(0);
  const writing = useRef(false);
  const ready = useRef(false);
  const lastOutfit = useRef<ChatContext['lastOutfit']>(undefined);
  const draftUrl = useRef<string | null>(null);

  function say(text: string, extra: Partial<Message> = {}) {
    setMessages(value => [...value, { id: crypto.randomUUID(), role: 'assistant', text, ...extra }]);
  }
  function clearDraft() {
    if (draftUrl.current) URL.revokeObjectURL(draftUrl.current);
    draftUrl.current = null; setDraft(null);
  }
  function invalidateResults() {
    setOutfitRetry(null);
    setMessages(value => value.map(message => message.outfits ? { ...message, outfits: undefined,
      text: 'Your wardrobe changed. Ask me for a fresh outfit.' } : message));
  }
  function cancel() {
    if (writing.current) return;
    ++sequence.current; active.current?.abort(); active.current = null;
    setBusy(null); setConfirmation(null); setError('');
    setOutfitRetry(null);
  }
  const refresh = useCallback(async () => {
    const read = ++readSequence.current;
    try {
      const result = await repository.listGarments();
      if (!mounted.current || read !== readSequence.current) return;
      if (result.ok) setGarments(result.value);
      else setError('Your wardrobe couldn’t be loaded. Please reload and try again.');
    } catch { if (mounted.current && read === readSequence.current) setError('Your wardrobe couldn’t be loaded. Please reload and try again.'); }
  }, [repository]);
  useEffect(() => {
    mounted.current = true;
    void refresh();
    const focus = () => {
      // Cross-tab changes invalidate displayed suggestions/confirmations. Local
      // model preparation may itself move focus, so don't interrupt its download.
      if (!writing.current) { setConfirmation(null); invalidateResults(); void refresh(); }
    };
    window.addEventListener('focus', focus);
    return () => {
      mounted.current = false; ++sequence.current; ++readSequence.current;
      active.current?.abort(); if (draftUrl.current) URL.revokeObjectURL(draftUrl.current);
      window.removeEventListener('focus', focus);
    };
  }, [refresh]);

  async function run(label: string, work: (signal: AbortSignal, check: () => void) => Promise<void>) {
    if (writing.current) return;
    cancel(); setBusy(label); setError('');
    const controller = new AbortController(); active.current = controller;
    const epoch = sequence.current;
    const check = () => { if (!mounted.current || epoch !== sequence.current || controller.signal.aborted) throw new DOMException('Cancelled', 'AbortError'); };
    try { await work(controller.signal, check); }
    catch { if (mounted.current && epoch === sequence.current && !controller.signal.aborted) setError('Something didn’t finish. Please try again. Nothing new was confirmed.'); }
    finally { if (mounted.current && epoch === sequence.current) { active.current = null; setBusy(null); } }
  }

  async function generateOutfits(request: OutfitRequest, signal: AbortSignal, check: () => void, weatherContext?: OutfitWeatherContext) {
    setOutfitRetry(null); setCanSkipWeather(false);
    setBusy('Putting an outfit together…');
    const prepared = await outfits.prepare({ signal }); check();
    if (!prepared.ok) { setError('The local stylist isn’t available yet. Try again in desktop Chrome.'); setTechnicalError(prepared.error.message); return; }
    const result = await outfits.recommend({ repository, request: { ...request, ...(weatherContext ? { weather: weatherContext } : {}) }, signal }); check();
    if (!result.ok) {
      setError(result.error.code === 'NO_OUTFIT' ? 'I need a ready-to-wear top and bottom, or a one-piece. Add a photo to get started.'
        : result.error.code === 'STALE_WARDROBE' ? 'Your wardrobe changed while I was choosing. Ask me again for a fresh outfit.'
        : 'I couldn’t finish that selection. Please try again.');
      if (!['NO_OUTFIT', 'STALE_WARDROBE', 'CANCELLED'].includes(result.error.code)) setOutfitRetry({ request, weather: weatherContext });
      setTechnicalError(result.error.message || outfitErrorMessages[result.error.code]); return;
    }
    setLastSource(result.value.inferenceSource); setPendingLocation(null); setTownChoices([]);
    lastOutfit.current = { occasion: request.occasion, ...(request.preferences ? {preferences:request.preferences} : {}), ...(request.time ? {time:request.time} : {}) };
    if (result.value.output.kind === 'CLARIFICATION') say(result.value.output.question);
    else say('Here’s what I’d put together.', { outfits: result.value, weather: weatherContext });
  }

  async function useTown(chosen: Town, pending: PendingLocation, signal: AbortSignal, check: () => void) {
    setTown(chosen); setTownChoices([]); setBusy('Checking the forecast…');
    const result = await weather.forecast(chosen, pending.day, signal, pending.time); check();
    if (!result.ok) { setForecast(null); setError(result.error.message); return; }
    setForecast(result.value);
    setCanSkipWeather(false);
    if (pending.kind === 'WEATHER') { say(`${chosen.name}${result.value.localTime ? ` at ${result.value.localTime}` : ''}: ${result.value.summary.toLowerCase()}, ${forecastTemperature(result.value)}.`, { weather: result.value }); setPendingLocation(null); }
    else await generateOutfits({ occasion: pending.occasion!, ...(pending.preferences ? { preferences: pending.preferences } : {}), ...(pending.time ? { time: pending.time } : {}) }, signal, check, result.value);
  }

  async function locationAction(action: LocationAction, signal: AbortSignal, check: () => void) {
    const pending: PendingLocation = { kind: action.action, day: action.day, ...(action.time ? { time: action.time } : {}),
      ...(action.action === 'OUTFIT' ? { occasion: action.occasion, ...(action.preferences ? { preferences: action.preferences } : {}) } : {}) };
    setPendingLocation(pending); setTownChoices([]);
    setCanSkipWeather(action.action === 'OUTFIT' && !action.skipWeather);
    if (action.action === 'OUTFIT' && action.skipWeather) {
      await generateOutfits({ occasion: action.occasion, ...(action.preferences ? { preferences: action.preferences } : {}), ...(action.time ? { time: action.time } : {}) }, signal, check);
      return;
    }
    const query = action.town?.trim().toLowerCase();
    if (town && (!query || [town.name, townLabel(town), `${town.name}, ${town.country}`].some(value => value.toLowerCase() === query))) {
      await useTown(town, pending, signal, check); return;
    }
    if (!action.town) {
      say('Which town will you be in? I can check the forecast for you.'); return;
    }
    setBusy('Finding your town…');
    const places = await weather.search(action.town, signal); check();
    if (!places.ok) { setError(places.error.message); return; }
    if (places.value.length === 1) await useTown(places.value[0], pending, signal, check);
    else { setTownChoices(places.value); say('Which one do you mean?'); }
  }

  async function send(text: string) {
    const input = text.trim(); if (!input || input.length > 1000 || writing.current || busy) return;
    const turns = [...messages.map(({ role, text }) => ({ role, text })), { role: 'user' as const, text: input }];
    setMessages(value => [...value, { id: crypto.randomUUID(), role: 'user', text: input }]);
    await run(ready.current ? 'Thinking…' : 'Getting your stylist ready…', async (signal, check) => {
      if (!ready.current) {
        const result = await agent.prepare(signal, value => { if (!signal.aborted) setBusy(`Getting ready… ${Math.round(value * 100)}%`); }); check();
        if (!result.ok) { setError(result.error.message); return; } ready.current = true; setBusy('Thinking…');
      }
      const current = await repository.listGarments(); check();
      if (!current.ok) { setError('Your wardrobe couldn’t be read. Please try again.'); return; }
      setGarments(current.value);
      const context: ChatContext = { town: town ? townLabel(town) : null, pending: pendingLocation, selectedGarmentId, ...(lastOutfit.current ? {lastOutfit:lastOutfit.current} : {}) };
      const planned = await agent.plan({ turns, garments: current.value, context, signal }); check();
      if (!planned.ok) { setError(planned.error.message); return; }
      setLastSource(planned.value.inferenceSource);
      const action = planned.value.action;
      if (action.action === 'REPLY') { say(action.text); return; }
      if (action.action === 'OUTFIT' || action.action === 'WEATHER') { await locationAction(action, signal, check); return; }
      setPendingLocation(null); setTownChoices([]);
      if (action.action === 'SHOW_WARDROBE') { setWardrobeOpen(true); say('Here’s your wardrobe. Tap a piece if you’d like to change anything.'); return; }
      if (action.action === 'ADD_PHOTO') { say('Tap + to add a photo of one piece. I’ll suggest its name and details.'); return; }
      const target = planned.value.target;
      const garment = target && current.value.find(item => item.id === target.id);
      if (!garment || garment.revision !== target?.revision) { setError('That piece changed. Please select it again.'); return; }
      setSelectedGarmentId(garment.id);
      if (action.action === 'AVAILABILITY') setConfirmation({ kind: action.action, garment, status: action.status });
      if (action.action === 'RENAME') setConfirmation({ kind: action.action, garment, label: action.label });
      if (action.action === 'DELETE') setConfirmation({ kind: action.action, garment });
    });
  }

  function chooseTown(chosen: Town) {
    if (!pendingLocation) return;
    const pending = pendingLocation;
    void run('Checking the forecast…', (signal, check) => useTown(chosen, pending, signal, check));
  }
  function skipWeather() {
    if (!pendingLocation || pendingLocation.kind !== 'OUTFIT') return;
    const pending = pendingLocation;
    void run('Putting an outfit together…', (signal, check) => generateOutfits({ occasion: pending.occasion!, ...(pending.preferences ? { preferences: pending.preferences } : {}), ...(pending.time ? { time: pending.time } : {}) }, signal, check));
  }
  function retryOutfit() {
    if (!outfitRetry || busy) return;
    const retry = outfitRetry;
    void run('Putting an outfit together…', (signal, check) => generateOutfits(retry.request, signal, check, retry.weather));
  }
  function askTown() { cancel(); setCanSkipWeather(false); setWardrobeOpen(false); setPendingLocation({ kind: 'WEATHER', day: 'TODAY' }); say('Which town would you like the forecast for?'); }

  async function selectPhoto(file: File) {
    if (writing.current) return;
    clearDraft(); setPendingLocation(null); setTownChoices([]); setWardrobeOpen(false);
    await run('Opening your photo…', async (signal, check) => {
      const prepared = await preparePhoto(file, signal); check();
      if (!prepared.ok) { setError('Try a clear JPEG, PNG or WebP photo of a single piece, under 20 MB.'); return; }
      const url = URL.createObjectURL(prepared.value.blob); draftUrl.current = url;
      setDraft({ photo: prepared.value, url, stage: 'consent', label: 'New piece',
        tags: { category: 'OTHER', colors: [], pattern: null, styles: [], occasionHints: [] }, origin: 'MANUAL', status: 'AVAILABLE' });
    });
  }
  function analyzePhoto() {
    if (!draft) return;
    const selected = draft;
    void run('Looking at your photo…', async (signal, check) => {
      if (!navigator.onLine) { setError('Photo analysis needs a connection. You can add this piece without AI.'); return; }
      const result = await photos.analyzePhoto({ photo: selected.photo, consent: { kind: 'SEND_THIS_PHOTO', granted: true }, signal }); check();
      if (!result.ok) {
        setError('I couldn’t analyze that photo. You can try again, or add it without AI.');
        setTechnicalError('message' in result.error ? String(result.error.message) : result.error.code); return;
      }
      setLastSource(result.value.inferenceSource);
      if (result.value.kind === 'CLEARER_PHOTO') { setError(result.value.message); return; }
      setDraft({ ...selected, stage: 'review', tags: result.value.hints,
        label: result.value.suggestedLabel || autoLabel(result.value.hints), origin: 'AI_ASSISTED_REVIEW' });
    });
  }
  function manualPhoto() {
    cancel(); if (!draft) return;
    const tags = { ...draft.tags, category: 'TOP' as const };
    setDraft({ ...draft, stage: 'review', origin: 'MANUAL', tags, label: autoLabel(tags) });
  }

  async function savePhoto() {
    if (!draft || draft.stage !== 'review' || writing.current || busy) return;
    const selected = draft;
    if (!reviewedTagsSchema.safeParse(selected.tags).success || !selected.label.trim() || selected.label.length > 80) { setError('Check the name and details before saving.'); return; }
    writing.current = true; setBusy('Saving your piece…'); setError('');
    try {
      const saved = await repository.addReviewedGarment({ label: selected.label, tags: selected.tags, tagOrigin: selected.origin,
        ownerApproved: true, photo: selected.photo, availability: selected.status });
      if (!mounted.current) return;
      if (!saved.ok) { setError(getRepositoryErrorMessage(saved.error.code)); return; }
      clearDraft(); invalidateResults(); await refresh(); say(`Added ${saved.value.label.toLowerCase()} to your wardrobe.`, { garmentId: saved.value.id });
    } catch { if (mounted.current) setError('Your piece couldn’t be saved. Please try again.'); }
    finally { writing.current = false; if (mounted.current) setBusy(null); }
  }

  async function confirmChange() {
    if (!confirmation || writing.current || busy) return;
    const pending = confirmation; writing.current = true; setBusy('Saving the change…'); setError('');
    try {
      const result = pending.kind === 'AVAILABILITY'
        ? await repository.setAvailability({ id: pending.garment.id, expectedRevision: pending.garment.revision, availability: pending.status })
        : pending.kind === 'DELETE'
          ? await repository.deleteGarment({ id: pending.garment.id, expectedRevision: pending.garment.revision })
          : await repository.updateGarment({ id: pending.garment.id, expectedRevision: pending.garment.revision,
            label: pending.label, tags: pending.garment.tags, ownerApproved: true });
      if (!mounted.current) return;
      setConfirmation(null); invalidateResults(); await refresh();
      if (!result.ok) { setError(getRepositoryErrorMessage(result.error.code)); return; }
      say(pending.kind === 'DELETE' ? `Removed ${pending.garment.label.toLowerCase()}.`
        : pending.kind === 'RENAME' ? `Renamed it to ${pending.label}.`
          : `${pending.garment.label}: ${statusLabels[pending.status].toLowerCase()}.`);
    } catch { if (mounted.current) { setConfirmation(null); setError('The change couldn’t be completed. Please check your wardrobe before trying again.'); void refresh(); } }
    finally { writing.current = false; if (mounted.current) setBusy(null); }
  }

  function propose(change: Confirmation) { if (writing.current || busy) return; cancel(); setWardrobeOpen(false); setSelectedGarmentId(change.garment.id); setConfirmation(change); }
  async function deleteAll() {
    if (writing.current) return false;
    cancel(); clearDraft(); invalidateResults(); setMessages([]); setPendingLocation(null); setTownChoices([]);
    setConfirmation(null); setTown(null); setForecast(null); setSelectedGarmentId(null); setLastSource(null); setTechnicalError('');
    ready.current = false; lastOutfit.current = undefined; agent.reset?.(); outfits.reset?.();
    writing.current = true; setBusy('Clearing your wardrobe…');
    try {
      const result = await repository.deleteAllLocalData();
      if (!mounted.current) return false;
      await refresh();
      if (!result.ok) { setError(getRepositoryErrorMessage(result.error.code)); return false; }
      return true;
    } catch { if (mounted.current) setError('Your data couldn’t be cleared. Please try again.'); return false; }
    finally { writing.current = false; if (mounted.current) setBusy(null); }
  }
  function clearChat() { if (writing.current) return; cancel(); clearDraft(); ready.current = false; lastOutfit.current = undefined; agent.reset?.(); outfits.reset?.(); setMessages([]); setPendingLocation(null); setTownChoices([]); setSelectedGarmentId(null); }
  function stop() { const sentPhoto = busy === 'Looking at your photo…'; cancel(); if (sentPhoto) setError('Stopped. A photo already sent may still be processed by Google.'); }

  return { garments, messages, busy, error, technicalError, confirmation, draft, town, forecast, pendingLocation, townChoices,
    wardrobeOpen, selectedGarmentId, lastSource, canSkipWeather, canRetryOutfit: !!outfitRetry, retryOutfit, canCancel: !writing.current, setWardrobeOpen, setSelectedGarmentId,
    setDraft, setConfirmation, send, cancel: stop, selectPhoto, analyzePhoto, manualPhoto, savePhoto, confirmChange,
    propose, chooseTown, skipWeather, askTown, deleteAll, clearChat, clearPhoto: () => { cancel(); clearDraft(); }, refresh };
}
