import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChatContext } from '../../ai/chatAgent.js';
import { activeClothingMentions, type ClothingMention } from '../../ai/clothingMentions.js';
import { outfitErrorMessages } from '../../ai/outfitRecommendations.js';
import { continueOutfitFollowup, pendingOutfitRequest } from '../../ai/outfitFollowup.js';
import { reviewedTagsSchema, validateOutfitProposal, type Garment, type OutfitProposal, type OutfitRating, type OutfitRequest, type OutfitWeatherContext, type WearHistoryEntry, type WearRecord, type WardrobeRepositoryV1 } from '../../domain/index.js';
import { preparePhoto } from '../wardrobe/preparePhoto.js';
import { importWardrobeBackup, loadDemoWardrobe } from '../wardrobe/demoWardrobe.js';
import { getRepositoryErrorMessage } from '../wardrobe/errorMessages.js';
import { forecastTemperature, townLabel, type Town } from '../../weather/weather.js';
import { autoLabel } from './autoLabel.js';
import { useUiSettings } from './useUiSettings.js';
import { usePersonalProfile } from './usePersonalProfile.js';
import { readSavedChat, writeSavedChat, SAVED_CHAT_LIMIT } from './savedChat.js';
import { statusLabels, type Confirmation, type LocationAction, type Message, type PendingLocation, type PhotoDraft, type StylistProps } from './stylistTypes.js';

export function useStylist({ repository, agent, outfits, photos, weather }: StylistProps) {
  const [garments, setGarments] = useState<readonly Garment[]>([]);
  const [wardrobeLoaded, setWardrobeLoaded] = useState(false);
  const [wearHistory, setWearHistory] = useState<readonly WearHistoryEntry[]>([]);
  const [wearConfirmation, setWearConfirmation] = useState<OutfitProposal | null>(null);
  const [finishReview, setFinishReview] = useState<WearRecord | null>(null);
  const [feedbackWearId, setFeedbackWearId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>(() => { try { return readSavedChat(localStorage); } catch { return []; } });
  const [chatStorageError, setChatStorageError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState(() => messages.at(-1)?.role === 'user' ? 'Your previous request did not finish. Choose Continue request to resume it.' : '');
  const [technicalError, setTechnicalError] = useState('');
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [draft, setDraft] = useState<PhotoDraft | null>(null);
  const uiSettings = useUiSettings();
  const profileSettings = usePersonalProfile(repository);
  const { town } = uiSettings;
  const [forecast, setForecast] = useState<OutfitWeatherContext | null>(null);
  const [pendingLocation, setPendingLocation] = useState<PendingLocation | null>(null);
  const [townChoices, setTownChoices] = useState<readonly Town[]>([]);
  const [canSkipWeather, setCanSkipWeather] = useState(false);
  const [outfitRetry, setOutfitRetry] = useState<{ request: OutfitRequest; weather?: OutfitWeatherContext; allowClarification: boolean } | null>(null);
  const [chatRetry, setChatRetry] = useState<string | null>(() => messages.at(-1)?.role === 'user' ? messages.at(-1)!.text : null);
  const [wardrobeOpen, setWardrobeOpen] = useState(false);
  const [selectedGarmentId, setSelectedGarmentId] = useState<string | null>(null);
  const [lastSource, setLastSource] = useState<string | null>(null);
  const active = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  const sequence = useRef(0);
  const readSequence = useRef(0);
  const writing = useRef(false);
  const ready = useRef(false);
  const lastOutfit = useRef<ChatContext['lastOutfit']>(
    [...messages].reverse().flatMap(message => message.outfits?.output.kind === 'OUTFITS' ? message.outfits.output.proposals.slice(0, 1).map(proposal => ({
      occasion: proposal.request.occasion, ...(proposal.request.preferences ? { preferences: proposal.request.preferences } : {}), ...(proposal.request.time ? { time: proposal.request.time } : {}),
    })) : [])[0],
  );
  const draftUrl = useRef<string | null>(null);
  useEffect(() => {
    let saved = false;
    try { saved = writeSavedChat(localStorage, messages); } catch { /* Storage can be blocked. */ }
    setChatStorageError(saved ? '' : 'This chat could not be saved. Keep this tab open; it may not restore after reload.');
  }, [messages]);

  function say(text: string, extra: Partial<Message> = {}) {
    setMessages(value => [...value, { id: crypto.randomUUID(), role: 'assistant' as const, text, ...extra }].slice(-SAVED_CHAT_LIMIT));
  }
  function clearDraft() {
    if (draftUrl.current) URL.revokeObjectURL(draftUrl.current);
    draftUrl.current = null; setDraft(null);
  }
  function clearOutfitRetry() {
    setOutfitRetry(null);
    setChatRetry(null);
    // Keep the original conversation/cards. The UI disables stale proposals using
    // current revisions; every action still revalidates the repository before use.
  }
  function cancel() {
    if (writing.current) return;
    ++sequence.current; active.current?.abort(); active.current = null;
    setBusy(null); setConfirmation(null); setWearConfirmation(null); setFinishReview(null); setError('');
    setOutfitRetry(null);
    setChatRetry(null);
  }
  const refresh = useCallback(async () => {
    const read = ++readSequence.current;
    try {
      const [result, history] = await Promise.all([repository.listGarments(), repository.listWearHistory()]);
      if (!mounted.current || read !== readSequence.current) return;
      if (result.ok) { setGarments(result.value); setWardrobeLoaded(true); }
      else setError('Your wardrobe couldn’t be loaded. Please reload and try again.');
      if (history.ok) setWearHistory(history.value);
      else setError('Your outfit history couldn’t be loaded. Please reload before changing what you’re wearing.');
    } catch { if (mounted.current && read === readSequence.current) setError('Your wardrobe couldn’t be loaded. Please reload and try again.'); }
  }, [repository]);
  useEffect(() => {
    mounted.current = true;
    void refresh();
    const focus = () => {
      // File pickers/model setup can move focus. Refresh records without erasing
      // chat or reviews. Transactional revision checks protect confirmed actions.
      if (!writing.current) void refresh();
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

  async function generateOutfits(request: OutfitRequest, signal: AbortSignal, check: () => void, weatherContext?: OutfitWeatherContext, allowClarification = false) {
    setOutfitRetry(null); setCanSkipWeather(false);
    setBusy('Putting an outfit together…');
    const prepared = await outfits.prepare({ signal }); check();
    if (!prepared.ok) { setError('The local stylist couldn’t finish preparing. Return to this tab and choose Try again.'); setOutfitRetry({ request, weather: weatherContext, allowClarification }); setTechnicalError(prepared.error.message); return; }
    const result = await outfits.recommend({ repository, request: { ...request, ...(weatherContext ? { weather: weatherContext } : {}) }, signal, allowClarification }); check();
    if (!result.ok) {
      setError(result.error.code === 'NO_OUTFIT' ? 'I need a ready-to-wear top and bottom, or a one-piece. Add a photo to get started.'
        : ['NO_SUITABLE_SHOES', 'UNSUITABLE_CONTEXT'].includes(result.error.code) ? result.error.message
        : result.error.code === 'STALE_WARDROBE' ? 'Your wardrobe changed while I was choosing. Ask me again for a fresh outfit.'
        : result.error.code === 'STALE_PROFILE' ? result.error.message
        : 'I couldn’t finish that selection. Please try again.');
      if (!['NO_OUTFIT', 'NO_SUITABLE_SHOES', 'UNSUITABLE_CONTEXT', 'STALE_WARDROBE', 'STALE_PROFILE', 'CANCELLED'].includes(result.error.code)) setOutfitRetry({ request, weather: weatherContext, allowClarification });
      setTechnicalError(result.error.message || outfitErrorMessages[result.error.code]); return;
    }
    setLastSource(result.value.inferenceSource); setPendingLocation(null); setTownChoices([]);
    lastOutfit.current = { occasion: request.occasion, ...(request.preferences ? {preferences:request.preferences} : {}), ...(request.time ? {time:request.time} : {}) };
    if (result.value.output.kind === 'CLARIFICATION') say(result.value.output.question, { outfitFollowup: { ...request, ...(weatherContext ? { weather: weatherContext } : {}) } });
    else say('Here’s what I’d put together.', { outfits: result.value, weather: weatherContext });
  }

  async function useTown(chosen: Town, pending: PendingLocation, signal: AbortSignal, check: () => void) {
    check(); uiSettings.rememberFirstTown(chosen); setTownChoices([]); setBusy('Checking the forecast…');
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

  async function send(text: string, append = true, mentions: ClothingMention[] = []) {
    const input = text.trim(); if (!input || input.length > 1000 || writing.current || busy) return;
    const currentMentions = activeClothingMentions(input, mentions);
    const turns = [...messages.map(({ role, text, mentions }) => ({ role, text, ...(mentions?.length ? { mentions } : {}) })), ...(append ? [{ role: 'user' as const, text: input, ...(currentMentions.length ? { mentions: currentMentions } : {}) }] : [])];
    const followup = pendingOutfitRequest([...messages, ...(append ? [{ role: 'user' as const, text: input, mentions: currentMentions }] : [])]);
    const resumed = continueOutfitFollowup(input, followup, turns.at(-1)?.mentions);
    if (append) setMessages(value => [...value, { id: crypto.randomUUID(), role: 'user' as const, text: input, ...(currentMentions.length ? { mentions: currentMentions } : {}) }].slice(-SAVED_CHAT_LIMIT));
    await run(ready.current ? 'Thinking…' : 'Getting your stylist ready…', async (signal, check) => {
      if (resumed) { await generateOutfits(resumed, signal, check, resumed.weather, false); return; }
      if (!ready.current) {
        const result = await agent.prepare(signal, value => { if (!signal.aborted) setBusy(`Getting ready… ${Math.round(value * 100)}%`); }); check();
        if (!result.ok) { setError(result.error.message); setChatRetry(input); return; } ready.current = true; setBusy('Thinking…');
      }
      const [current, history] = await Promise.all([repository.listGarments(), repository.listWearHistory()]); check();
      if (!current.ok || !history.ok) { setError('Your wardrobe couldn’t be read. Please try again.'); return; }
      setGarments(current.value); setWearHistory(history.value);
      const latest = [...messages].reverse().find(message => message.outfits?.output.kind === 'OUTFITS')?.outfits?.output;
      const proposals = latest?.kind === 'OUTFITS' ? latest.proposals : [];
      const activeWears = history.value.filter(entry => entry.wear.finishedAt === null);
      const previous = followup ?? lastOutfit.current;
      const context: ChatContext = { town: town ? townLabel(town) : null, pending: pendingLocation, selectedGarmentId, ...(followup ? { awaitingOutfitClarification: true } : {}),
        suggestedOutfitCount: proposals.length, activeWearCount: activeWears.length, ...(previous ? { lastOutfit: { occasion: previous.occasion, ...(previous.preferences ? { preferences: previous.preferences } : {}), ...(previous.time ? { time: previous.time } : {}) } } : {}) };
      const planned = await agent.plan({ turns, garments: current.value, context, signal }); check();
      if (!planned.ok) { setError(`${planned.error.message} Return to this tab and choose Continue request to try again.`); ready.current = false; setChatRetry(input); return; }
      setLastSource(planned.value.inferenceSource);
      const action = planned.value.action;
      if (action.action === 'REPLY') { say(action.text); return; }
      if (action.action === 'OUTFIT' || action.action === 'WEATHER') {
        // Retain the owner's actual activity/style words even if the argument
        // model generalizes 'business dinner' to merely 'dinner'.
        const locationRequest = action.action === 'OUTFIT' ? { ...action, preferences: [action.preferences?.slice(0, 250), `Current request: ${input.slice(0, 320)}`].filter(Boolean).join(' ') } : action;
        await locationAction(locationRequest, signal, check); return;
      }
      setPendingLocation(null); setTownChoices([]);
      if (action.action === 'SHOW_WARDROBE') { setWardrobeOpen(true); say('Here’s your wardrobe. Tap a piece if you’d like to change anything.'); return; }
      if (action.action === 'ADD_PHOTO') { say('Tap + to add a photo of one piece. I’ll suggest its name and details.'); return; }
      if (action.action === 'WEAR_OUTFIT') {
        const number = action.outfitNumber ?? (proposals.length === 1 ? 1 : null);
        const proposal = number === null ? undefined : proposals[number - 1];
        if (!proposal) { say(proposals.length ? 'Which outfit would you like? Tap Wear this on your choice.' : 'Ask me for an outfit first, then choose the one you’d like to wear.'); return; }
        const valid = validateOutfitProposal(proposal, current.value);
        if (!valid.ok) { clearOutfitRetry(); setError('Those pieces changed. Ask me for a fresh outfit before wearing it.'); return; }
        setWardrobeOpen(false); setWearConfirmation(proposal); return;
      }
      if (action.action === 'FINISH_WEAR') {
        setWardrobeOpen(false);
        if (activeWears.length === 1) setFinishReview(activeWears[0].wear);
        else say(activeWears.length ? 'Which outfit are you done with? Tap Done wearing on that outfit.' : 'You haven’t marked an outfit as wearing yet.');
        return;
      }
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
    void run('Putting an outfit together…', (signal, check) => generateOutfits(retry.request, signal, check, retry.weather, retry.allowClarification));
  }
  function retryChat() { if (chatRetry && !busy) void send(chatRetry, false); }
  function requireWardrobeForOutfit() {
    if (!wardrobeLoaded || busy || writing.current) return false;
    if (garments.length) return true;
    setError('Add clothes to your wardrobe first. Use Add a new piece to get started.');
    return false;
  }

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
      setTechnicalError('');
      if (!navigator.onLine) { setError('Photo analysis needs a connection. You can add this piece without AI.'); return; }
      const result = await photos.analyzePhoto({ photo: selected.photo, consent: { kind: 'SEND_THIS_PHOTO', granted: true }, signal }); check();
      if (!result.ok) {
        setError(result.error.code === 'NOT_CONFIGURED'
          ? 'Cloud photo analysis isn’t set up correctly for this site. You can add this piece without AI.'
          : 'I couldn’t analyze that photo. You can try again, or add it without AI.');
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
      clearDraft(); clearOutfitRetry(); await refresh(); say(`Added ${saved.value.label.toLowerCase()} to your wardrobe.`, { garmentId: saved.value.id });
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
      setConfirmation(null); clearOutfitRetry(); await refresh();
      if (!result.ok) { setError(getRepositoryErrorMessage(result.error.code)); return; }
      say(pending.kind === 'DELETE' ? `Removed ${pending.garment.label.toLowerCase()}.`
        : pending.kind === 'RENAME' ? `Renamed it to ${pending.label}.`
          : `${pending.garment.label}: ${statusLabels[pending.status].toLowerCase()}.`);
    } catch { if (mounted.current) { setConfirmation(null); setError('The change couldn’t be completed. Please check your wardrobe before trying again.'); void refresh(); } }
    finally { writing.current = false; if (mounted.current) setBusy(null); }
  }

  function propose(change: Confirmation, keepWardrobeOpen = false) { if (writing.current || busy) return; cancel(); if (!keepWardrobeOpen) setWardrobeOpen(false); setSelectedGarmentId(change.garment.id); setConfirmation(change); }
  function proposeWear(proposal: OutfitProposal) {
    if (writing.current || busy) return;
    cancel(); setWardrobeOpen(false); setWearConfirmation(proposal);
  }
  function beginFinish(wear: WearRecord) {
    if (writing.current || busy) return;
    cancel(); setWardrobeOpen(false); setFinishReview(wear);
  }
  async function confirmWear() {
    if (writing.current || busy || !wearConfirmation) return;
    const proposal = wearConfirmation;
    writing.current = true; setBusy('Saving your outfit…'); setError('');
    try {
      const result = await repository.confirmWear({ proposal });
      if (!mounted.current) return;
      setWearConfirmation(null); await refresh();
      if (!result.ok) { setError(result.error.code === 'TRANSACTION_FAILED' ? 'Your outfit didn’t save. Nothing changed. Please try again.' : getRepositoryErrorMessage(result.error.code)); return; }
      clearOutfitRetry(); setFeedbackWearId(null);
      say('You’re all set. I’ve marked these pieces as wearing. Tell me when you’re done.');
    } catch { if (mounted.current) { setWearConfirmation(null); setError('Your outfit couldn’t be saved. Please check what you’re wearing before trying again.'); void refresh(); } }
    finally { writing.current = false; if (mounted.current) setBusy(null); }
  }
  async function finishWear(items: Parameters<WardrobeRepositoryV1['finishWear']>[0]['items']) {
    if (writing.current || busy || !finishReview) return;
    const wear = finishReview;
    writing.current = true; setBusy('Putting your pieces away…'); setError('');
    try {
      const result = await repository.finishWear({ wearRecordId: wear.id, expectedRevision: wear.revision, items });
      if (!mounted.current) return;
      await refresh();
      if (!result.ok) { setError(result.error.code === 'TRANSACTION_FAILED' ? 'That didn’t save. Your pieces are still marked as wearing. Please try again.' : getRepositoryErrorMessage(result.error.code)); return; }
      setFinishReview(null); clearOutfitRetry(); setFeedbackWearId(wear.id);
      say('All done. Your pieces are back in the wardrobe with the status you chose.');
    } catch { if (mounted.current) { setError('That couldn’t be completed. Please check your wardrobe before trying again.'); void refresh(); } }
    finally { writing.current = false; if (mounted.current) setBusy(null); }
  }
  async function saveFeedback(wearRecordId: string, score: OutfitRating['score']) {
    if (writing.current || busy) return false;
    writing.current = true; setBusy('Saving your feedback…'); setError('');
    try {
      const result = await repository.saveRating({ wearRecordId, score });
      if (!mounted.current) return false;
      if (!result.ok) { setError('Your feedback didn’t save. Please try again.'); return false; }
      await refresh(); return true;
    } catch { if (mounted.current) setError('Your feedback couldn’t be saved. Please try again.'); return false; }
    finally { writing.current = false; if (mounted.current) setBusy(null); }
  }
  async function deleteAll() {
    if (writing.current) return false;
    cancel(); clearDraft(); clearOutfitRetry(); setMessages([]); setPendingLocation(null); setTownChoices([]);
    setConfirmation(null); setFeedbackWearId(null); setForecast(null); setSelectedGarmentId(null); setLastSource(null); setTechnicalError('');
    ready.current = false; lastOutfit.current = undefined; agent.reset?.(); outfits.reset?.();
    writing.current = true; setBusy('Clearing your wardrobe…');
    try {
      const result = await repository.deleteAllLocalData();
      if (!mounted.current) return false;
      await refresh();
      if (!result.ok) { setError(getRepositoryErrorMessage(result.error.code)); return false; }
      await profileSettings.reloadProfile();
      if (!uiSettings.resetSettings()) { setError('Your wardrobe was deleted, but saved settings couldn’t be removed. Please try deleting again.'); return false; }
      let chatCleared = false;
      try { chatCleared = writeSavedChat(localStorage, []); } catch { /* Blocked storage. */ }
      if (!chatCleared) { setError('Your wardrobe was deleted, but the saved chat couldn’t be removed. Please try deleting again.'); return false; }
      return true;
    } catch { if (mounted.current) setError('Your data couldn’t be cleared. Please try again.'); return false; }
    finally { writing.current = false; if (mounted.current) setBusy(null); }
  }
  async function loadDemo(): Promise<{ ok: boolean; message: string }> {
    if (writing.current || busy) return { ok: false, message: 'Finish the current step first.' };
    cancel(); writing.current = true; setBusy('Loading demo wardrobe…'); setError('');
    try {
      const result = await loadDemoWardrobe(repository, {
        onProgress: (loaded, total) => {
          if (mounted.current) setBusy(`Loading demo wardrobe (${loaded}/${total})…`);
        },
      });
      if (!mounted.current) return { ok: false, message: '' };
      if (!result.ok) { setError(result.error); return { ok: false, message: result.error }; }
      clearOutfitRetry(); await refresh();
      const { added, skipped, failed } = result.value;
      const message = added > 0
        ? `Added ${added} demo piece${added === 1 ? '' : 's'} to your wardrobe.${failed ? ` ${failed} could not be saved.` : ''}`
        : `All ${skipped} demo pieces are already in your wardrobe.`;
      if (added > 0) say(message);
      return { ok: true, message };
    } catch {
      const message = 'Demo clothes couldn’t be loaded. Please try again.';
      if (mounted.current) setError(message);
      return { ok: false, message };
    } finally { writing.current = false; if (mounted.current) setBusy(null); }
  }
  async function importBackup(file: File): Promise<{ ok: boolean; message: string }> {
    if (writing.current || busy) return { ok: false, message: 'Finish the current step first.' };
    cancel(); writing.current = true; setBusy('Importing wardrobe backup…'); setError('');
    try {
      const result = await importWardrobeBackup(repository, file);
      if (!mounted.current) return { ok: false, message: '' };
      if (!result.ok) { setError(result.error); return { ok: false, message: result.error }; }
      clearOutfitRetry(); await refresh();
      if (result.value.profileRestored) await profileSettings.reloadProfile();
      const { added, skipped, failed } = result.value;
      const message = added > 0
        ? `Imported ${added} piece${added === 1 ? '' : 's'} from your backup.${skipped ? ` Skipped ${skipped} already saved.` : ''}${failed ? ` ${failed} could not be read.` : ''}`
        : result.value.profileRestored
          ? 'Profile restored. All backup pieces were already saved.'
          : `No new pieces added (${skipped} already saved${failed ? `, ${failed} skipped` : ''}).`;
      if (added > 0 || result.value.profileRestored) say(message);
      return { ok: true, message };
    } catch {
      const message = 'That backup couldn’t be imported. Please check the file and try again.';
      if (mounted.current) setError(message);
      return { ok: false, message };
    } finally { writing.current = false; if (mounted.current) setBusy(null); }
  }
  function clearChat() { if (writing.current) return; cancel(); clearDraft(); ready.current = false; lastOutfit.current = undefined; agent.reset?.(); outfits.reset?.(); setMessages([]); setPendingLocation(null); setTownChoices([]); setSelectedGarmentId(null); setFeedbackWearId(null); }
  function stop() { const sentPhoto = busy === 'Looking at your photo…'; cancel(); if (sentPhoto) setError('Stopped. A photo already sent may still be processed by Google.'); }

  return { ...uiSettings, ...profileSettings, garments, wearHistory, wearConfirmation, finishReview, feedbackWearId, setFeedbackWearId,
    activeWears: wearHistory.filter(entry => entry.wear.finishedAt === null), proposeWear, beginFinish, confirmWear, finishWear, saveFeedback, setWearConfirmation, setFinishReview,
    messages, chatStorageError, busy, error, technicalError, confirmation, draft, forecast, pendingLocation, townChoices,
    wardrobeOpen, selectedGarmentId, lastSource, canSkipWeather, canRetryOutfit: !!outfitRetry, canRetryChat: !!chatRetry, retryOutfit, retryChat, canCancel: !writing.current, setWardrobeOpen, setSelectedGarmentId,
    setDraft, setConfirmation, dismissError: () => setError(''), send, cancel: stop, selectPhoto, analyzePhoto, manualPhoto, savePhoto, confirmChange,
    propose, chooseTown, skipWeather, wardrobeLoaded, requireWardrobeForOutfit, deleteAll, loadDemo, importBackup, clearChat, clearPhoto: () => { cancel(); clearDraft(); }, refresh };
}
