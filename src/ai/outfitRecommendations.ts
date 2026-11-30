import { InferenceSource, type GenerateContentRequest, type SingleRequestOptions } from 'firebase/ai';
import {
  LIMITS, garmentSchema, outfitModelOutputSchema, outfitRequestSchema, readInferenceSource,
  validateOutfitProposal, type Garment, type OutfitInferenceSnapshot, type OutfitProposal,
  type OutfitRequest, type Result, type WardrobeRepositoryV1,
  personalProfileSchema, weightedProfile, type PersonalProfile,
} from '../domain/index.js';
import { outfitPrompt } from './outfitProtocol.js';
import { createOutfitSelection } from './outfitSelection.js';
import { practicalCandidates, groundedOutfitReason, outfitRequirements, meetsOutfitRequirements, outfitRequirementMessage } from './outfitQuality.js';
import { preferredBottoms } from './garmentDetails.js';
import { personalMatchScore } from './personalization.js';

export type OutfitErrorCode = 'NOT_CONFIGURED' | 'NOT_READY' | 'DEVICE_UNAVAILABLE' | 'INVALID_INPUT'
  | 'STORAGE_UNAVAILABLE' | 'NO_OUTFIT' | 'INVALID_RESPONSE' | 'UNVERIFIED_SOURCE'
  | 'UNSUITABLE_CONTEXT' | 'NO_SUITABLE_SHOES' | 'STALE_WARDROBE' | 'STALE_PROFILE' | 'CANCELLED' | 'TIMEOUT' | 'INFERENCE_FAILED';
export const outfitErrorMessages: Record<OutfitErrorCode, string> = {
  NOT_CONFIGURED: 'Firebase configuration is incomplete. Check the private .env.local and restart the preview.',
  NOT_READY: 'Prepare the browser model before asking for an outfit.',
  DEVICE_UNAVAILABLE: 'This browser could not prepare the local model. Use supported desktop Chrome, check model availability and free storage, then try again while online.',
  INVALID_INPUT: 'Enter an occasion, with temperature between −60 and 60 °C if included. Keep preferences under 600 characters.',
  STORAGE_UNAVAILABLE: 'Could not read the local wardrobe. Reload and try again.',
  UNSUITABLE_CONTEXT: 'The available pieces do not meet the occasion or weather requirements.',
  NO_SUITABLE_SHOES: 'The available footwear is not suitable for this activity. Add or mark a suitable pair ready to wear, or change the activity.',
  NO_OUTFIT: 'Add a reviewed, available top and bottom, or a one-piece, before asking for an outfit.',
  INVALID_RESPONSE: 'The model returned an invalid outfit. Nothing was accepted. Try again or refine the occasion.',
  UNVERIFIED_SOURCE: 'The SDK did not verify on-device inference. No suggestion was accepted.',
  STALE_WARDROBE: 'Your wardrobe changed while choosing outfits. Generate new suggestions from the current clothes.',
  STALE_PROFILE: 'Your profile changed while choosing outfits. Ask again to use your current preferences.',
  CANCELLED: 'Suggestions cleared. Any local calculation already started may still finish; its result will be ignored.',
  TIMEOUT: 'The local model took too long. Its result will be ignored. Prepare it again or try a smaller wardrobe.',
  INFERENCE_FAILED: 'The local model could not complete this request. Try a simpler occasion or prepare the model again.',
};
export class OutfitError extends Error {
  constructor(readonly code: OutfitErrorCode) { super(outfitErrorMessages[code]); }
}
export type OutfitResult = Result<OutfitRecommendations, { code: OutfitErrorCode; message: string }>;
type OperationResult<T> = Result<T, { code: OutfitErrorCode; message: string }>;
export interface OutfitRecommendations {
  output: { kind: 'OUTFITS'; proposals: readonly OutfitProposal[] } | { kind: 'CLARIFICATION'; question: string };
  garments: OutfitInferenceSnapshot['availableGarments'];
  considered: number;
  totalAvailable: number;
  inferenceSource: typeof InferenceSource.ON_DEVICE;
}
export interface OutfitClient {
  prepare(progress?: (value: number) => void): Promise<void>;
  generate(request: GenerateContentRequest, options: SingleRequestOptions, allowedGarmentIds?: readonly string[], responseConstraint?: object): Promise<{
    response: { inferenceSource?: unknown; text(): string };
  }>;
}
export interface OutfitService {
  reset?(): void;
  prepare(input: { signal: AbortSignal; onProgress?: (value: number) => void }): Promise<OperationResult<void>>;
  recommend(input: { request: OutfitRequest; repository: WardrobeRepositoryV1; signal: AbortSignal; allowClarification?: boolean }): Promise<OutfitResult>;
}

function failure(error: unknown, fallback: OutfitErrorCode): OperationResult<never> {
  const code = error instanceof OutfitError ? error.code : fallback;
  return { ok: false, error: { code, message: outfitErrorMessages[code] } };
}

// The SDK's local adapter does not forward SingleRequestOptions.signal to Chrome.
// Race the entire operation and guard each await so late results cannot be used.
export async function bounded<T>(signal: AbortSignal, timeout: number, work: (check: () => void) => Promise<T>): Promise<T> {
  if (signal.aborted) throw new OutfitError('CANCELLED');
  let active = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stop: () => void = () => {};
  const stopped = new Promise<never>((_, reject) => {
    stop = () => { active = false; reject(new OutfitError('CANCELLED')); };
    timer = setTimeout(() => { active = false; reject(new OutfitError('TIMEOUT')); }, timeout);
  });
  signal.addEventListener('abort', stop, { once: true });
  const check = () => { if (!active || signal.aborted) throw new OutfitError('CANCELLED'); };
  try { return await Promise.race([stopped, work(check)]); }
  finally { active = false; clearTimeout(timer); signal.removeEventListener('abort', stop); }
}

// Scan metadata from the whole wardrobe; only a balanced, relevant shortlist
// enters the local model. Photos never enter this selection or text prompt.
export function selectOutfitGarments(garments: readonly Garment[], request?: OutfitRequest, profile?: PersonalProfile): readonly Garment[] {
  const available = practicalCandidates(garments.filter(garment => garment.availability === 'AVAILABLE'), request);
  const intent = [request?.occasion, request?.preferences, request?.dressCode].filter(Boolean).join(' ').toLowerCase();
  const words = new Set(intent.match(/[a-z]{3,}/g) ?? []);
  const groups = [
    ['gym', 'workout', 'exercise', 'fitness', 'athletic', 'sport', 'sportswear', 'sporty', 'running', 'training'],
    ['beach', 'summer', 'hot', 'shorts', 'tank', 'sandals', 'swim', 'swimwear'],
    ['winter', 'cold', 'warm', 'coat', 'sweater', 'knit', 'thermal', 'boots', 'layer'],
    ['formal', 'business', 'office', 'suit', 'tailored', 'dressy'],
    ['casual', 'relaxed', 'tee', 'jeans', 'denim', 'sneakers'],
  ];
  const related = new Set(groups.filter(group => group.some(word => words.has(word))).flat());
  const score = (item: Garment) => {
    const description = [item.label, ...item.tags.colors, ...item.tags.styles, ...item.tags.occasionHints, item.tags.pattern ?? ''].join(' ').toLowerCase();
    const tokens = new Set(description.match(/[a-z]{3,}/g) ?? []);
    let value = 0;
    for (const word of tokens) value += words.has(word) ? 8 : related.has(word) ? 2 : 0;
    // A named piece should remain visible even late in a large wardrobe.
    if (intent.includes(item.label.toLowerCase())) value += 20;
    return value + personalMatchScore([item], profile);
  };
  const ranked = available.map((item, index) => ({ item, index, score: score(item) }))
    .sort((a, b) => b.score - a.score || a.index - b.index).map(entry => entry.item);
  const onePiece = ranked.find(item => item.tags.category === 'ONE_PIECE');
  const top = ranked.find(item => item.tags.category === 'TOP');
  const bottom = ranked.find(item => item.tags.category === 'BOTTOM');
  if (!onePiece && !(top && bottom)) throw new OutfitError('NO_OUTFIT');
  const selected = new Set<string>();
  const categories = ['TOP', 'BOTTOM', 'ONE_PIECE', 'SHOES', 'LAYER', 'ACCESSORY', 'OTHER'];
  const buckets = categories.map(category => ranked.filter(item => item.tags.category === category));
  // Reserve room for alternatives in every category instead of letting a large
  // run of accessories crowd out tops, bottoms or shoes.
  for (let index = 0; index < LIMITS.inferenceGarments && selected.size < Math.min(available.length, LIMITS.inferenceGarments); index++) {
    for (const bucket of buckets) {
      if (selected.size >= LIMITS.inferenceGarments) break;
      if (bucket[index]) selected.add(bucket[index].id);
    }
  }
  return available.filter(item => selected.has(item.id));
}

export function createOutfitService(getClient: () => OutfitClient,
  options: { preparationTimeoutMs?: number; inferenceTimeoutMs?: number } = {}): OutfitService {
  let ready: OutfitClient | undefined;
  let preparation = 0;
  return {
    reset() { ++preparation; ready = undefined; },
    async prepare({ signal, onProgress }) {
      const epoch = ++preparation;
      ready = undefined;
      try {
        await bounded(signal, options.preparationTimeoutMs ?? 300_000, async check => {
          // This executes synchronously inside the user's click handler.
          const client = getClient();
          await client.prepare(value => {
            try { check(); } catch { return; }
            if (!signal.aborted && epoch === preparation && Number.isFinite(value)) {
              onProgress?.(Math.max(0, Math.min(1, value)));
            }
          });
          check();
          if (epoch !== preparation) throw new OutfitError('CANCELLED');
          ready = client;
        });
        return { ok: true, value: undefined };
      } catch (error) { return failure(error, 'DEVICE_UNAVAILABLE'); }
    },
    async recommend({ request, repository, signal, allowClarification = true }) {
      const parsed = outfitRequestSchema.safeParse(request);
      if (!parsed.success) return failure(new OutfitError('INVALID_INPUT'), 'INVALID_INPUT');
      const client = ready;
      if (!client) return failure(new OutfitError('NOT_READY'), 'NOT_READY');
      try {
        return await bounded(signal, options.inferenceTimeoutMs ?? 90_000, async check => {
          const read = await repository.listGarments();
          check();
          if (!read.ok) throw new OutfitError('STORAGE_UNAVAILABLE');
          // Validate before projecting onto the small, explicit prompt allowlist.
          const garments = read.value.map(item => garmentSchema.parse(item));
          const preferences = await repository.getPreferences();
          check();
          if (!preferences.ok) throw new OutfitError('STORAGE_UNAVAILABLE');
          const savedProfile = preferences.value?.personalProfile;
          const parsedProfile = savedProfile === undefined ? undefined : personalProfileSchema.safeParse(savedProfile);
          if (parsedProfile && !parsedProfile.success) throw new OutfitError('INVALID_INPUT');
          const profile = parsedProfile?.data;
          const rules = outfitRequirements(parsed.data);
          const available = garments.filter(item => item.availability === 'AVAILABLE');
          const eligible = practicalCandidates(available, parsed.data);
          const complete = eligible.some(item => item.tags.category === 'ONE_PIECE') || (eligible.some(item => item.tags.category === 'TOP') && eligible.some(item => item.tags.category === 'BOTTOM'));
          if (rules.weatherConflict || ((rules.needsLayer || rules.business) && (!complete || (rules.needsLayer && !eligible.some(item => item.tags.category === 'LAYER')) || !eligible.some(item => item.tags.category === 'SHOES')))) {
            return { ok: false, error: { code: 'UNSUITABLE_CONTEXT' as const, message: outfitRequirementMessage(parsed.data) } };
          }
          const selected = selectOutfitGarments(garments, parsed.data, profile);
          if (garments.some(item => item.availability === 'AVAILABLE' && item.tags.category === 'SHOES') && !selected.some(item => item.tags.category === 'SHOES')) throw new OutfitError('NO_SUITABLE_SHOES');
          const history = await repository.listWearHistory();
          check();
          if (!history.ok) throw new OutfitError('STORAGE_UNAVAILABLE');
          const selectedIds = new Set(selected.map(item => item.id));
          const relevant = history.value.filter(entry => entry.wear.items.every(item => !item.deleted && selectedIds.has(item.garmentId)));
          const personalization = weightedProfile(profile);
          const snapshot: OutfitInferenceSnapshot = {
            ...(personalization ? { personalization } : {}),
            request: parsed.data,
            availableGarments: selected.map(({ id, revision, label, tags }) => ({
              id, revision, label, tags: { category: tags.category, colors: [...tags.colors],
                pattern: tags.pattern, styles: [...tags.styles], occasionHints: [...tags.occasionHints] },
            })),
            recentWear: relevant.slice(0, LIMITS.historyEvents).map(({ wear }) => ({
              garmentIds: wear.items.map(item => item.garmentId), startedAt: wear.startedAt,
            })),
            ratings: relevant.filter(entry => entry.rating).slice(0, LIMITS.historyEvents).map(({ wear, rating }) => ({
              garmentIds: wear.items.map(item => item.garmentId), score: rating!.score,
            })),
          };
          const selection = createOutfitSelection(snapshot, allowClarification);
          const result = await client.generate(outfitPrompt(selection.modelSnapshot, true, allowClarification), { signal, timeout: options.inferenceTimeoutMs ?? 90_000 }, snapshot.availableGarments.map(item => item.id), selection.constraint);
          check();
          const source = readInferenceSource(result.response.inferenceSource);
          if (!source.ok || source.value !== InferenceSource.ON_DEVICE) throw new OutfitError('UNVERIFIED_SOURCE');
          let json: unknown;
          try {
            const text = result.response.text();
            if (text.length > 16_384) throw new Error();
            json = JSON.parse(text);
          } catch { throw new OutfitError('INVALID_RESPONSE'); }
          // Older injected adapters remain compatible with the original UUID
          // format; production inference is constrained to category slots.
          const output = outfitModelOutputSchema.safeParse(selection.decode(json) ?? json);
          if (!output.success) throw new OutfitError('INVALID_RESPONSE');
          if (!allowClarification && output.data.kind === 'CLARIFICATION') throw new OutfitError('INVALID_RESPONSE');
          const requestId = crypto.randomUUID();
          const createdAt = new Date().toISOString();
          const proposals: OutfitProposal[] = [];
          if (output.data.kind === 'OUTFITS') {
            for (const outfit of output.data.outfits) {
              // This is a product requirement, including legacy UUID transports.
              // Never silently fill the gap with shoes the model did not choose.
              if (selected.some(item => item.tags.category === 'SHOES') && !outfit.garmentIds.some(id => selected.some(item => item.id === id && item.tags.category === 'SHOES'))) throw new OutfitError('INVALID_RESPONSE');
              const top = selected.find(item => outfit.garmentIds.includes(item.id) && item.tags.category === 'TOP');
              const bottom = selected.find(item => outfit.garmentIds.includes(item.id) && item.tags.category === 'BOTTOM');
              if (top && bottom && !preferredBottoms(top, selected.filter(item => item.tags.category === 'BOTTOM'), parsed.data).some(item => item.id === bottom.id)) throw new OutfitError('INVALID_RESPONSE');
              if (!meetsOutfitRequirements(selected.filter(item => outfit.garmentIds.includes(item.id)), parsed.data)) throw new OutfitError('INVALID_RESPONSE');
              const items = outfit.garmentIds.map(garmentId => {
                const original = snapshot.availableGarments.find(item => item.id === garmentId);
                if (!original) throw new OutfitError('INVALID_RESPONSE');
                return { garmentId, revision: original.revision };
              });
              const proposal: OutfitProposal = { schemaVersion: 1, id: crypto.randomUUID(), requestId,
                createdAt, request: snapshot.request, items, reason: groundedOutfitReason(outfit.reason, selected.filter(item => outfit.garmentIds.includes(item.id)), parsed.data), inferenceSource: source.value };
              if (!validateOutfitProposal(proposal, selected).ok) throw new OutfitError('INVALID_RESPONSE');
              const key = proposal.items.map(item => item.garmentId).sort().join('|');
              if (!proposals.some(existing => existing.items.map(item => item.garmentId).sort().join('|') === key)) proposals.push(proposal);
            }
          }
          const current = await repository.listGarments();
          check();
          if (!current.ok) throw new OutfitError('STORAGE_UNAVAILABLE');
          // Recheck the whole supplied subset even for clarifications. Never bind
          // a fresh revision onto an old model response.
          if (snapshot.availableGarments.some(original => !current.value.some(item => item.id === original.id
            && item.revision === original.revision && item.availability === 'AVAILABLE'))) {
            throw new OutfitError('STALE_WARDROBE');
          }
          const currentPreferences = await repository.getPreferences();
          check();
          if (!currentPreferences.ok) throw new OutfitError('STORAGE_UNAVAILABLE');
          if (JSON.stringify(currentPreferences.value?.personalProfile) !== JSON.stringify(savedProfile)) throw new OutfitError('STALE_PROFILE');
          return { ok: true, value: {
            output: output.data.kind === 'CLARIFICATION' ? output.data : { kind: 'OUTFITS', proposals: profile && !parsed.data.preferences && !parsed.data.dressCode
              ? proposals.sort((a, b) => personalMatchScore(selected.filter(item => b.items.some(ref => ref.garmentId === item.id)), profile)
                - personalMatchScore(selected.filter(item => a.items.some(ref => ref.garmentId === item.id)), profile)) : proposals },
            garments: snapshot.availableGarments, considered: selected.length,
            totalAvailable: garments.filter(item => item.availability === 'AVAILABLE').length,
            inferenceSource: InferenceSource.ON_DEVICE,
          } };
        });
      } catch (error) { return failure(error, 'INFERENCE_FAILED'); }
    },
  };
}
