import { InferenceSource } from 'firebase/ai';
import { finishWearInputSchema, garmentRefsSchema, outfitProposalSchema } from './schemas.js';
import type { Garment, OutfitProposal, RepositoryError, Result, WearRecord, WardrobeRepositoryV1 } from './types.js';

function failure(code: RepositoryError['code'], entityId?: string): Result<never> {
  return { ok: false, error: entityId === undefined ? { code } : { code, entityId } };
}

/** Pure check. Storage must invoke INSIDE the same transaction as its writes. */
export function validateOutfitSelection(
  input: unknown, currentGarments: readonly Garment[],
): Result<readonly Garment[]> {
  const parsed = garmentRefsSchema.safeParse(input);
  if (!parsed.success) return failure('INVALID_INPUT');
  const seen = new Set<string>();
  for (const ref of parsed.data) {
    if (seen.has(ref.garmentId)) return failure('DUPLICATE_ITEMS', ref.garmentId);
    seen.add(ref.garmentId);
  }
  const byId = new Map(currentGarments.map(garment => [garment.id, garment]));
  const selected: Garment[] = [];
  for (const ref of parsed.data) {
    const garment = byId.get(ref.garmentId);
    if (!garment) return failure('NOT_FOUND', ref.garmentId);
    if (garment.revision !== ref.revision) return failure('STALE_REVISION', ref.garmentId);
    if (garment.availability !== 'AVAILABLE') return failure('NOT_AVAILABLE', ref.garmentId);
    selected.push(garment);
  }
  const categories = new Set(selected.map(garment => garment.tags.category));
  if (!categories.has('ONE_PIECE') && !(categories.has('TOP') && categories.has('BOTTOM'))) {
    return failure('INCOMPLETE_OUTFIT');
  }
  return { ok: true, value: selected };
}

export function validateOutfitProposal(
  input: unknown, currentGarments: readonly Garment[],
): Result<OutfitProposal> {
  const parsed = outfitProposalSchema.safeParse(input);
  if (!parsed.success) return failure('INVALID_INPUT');
  const selection = validateOutfitSelection(parsed.data.items, currentGarments);
  return selection.ok ? { ok: true, value: parsed.data } : selection;
}

/** Pass result.response.inferenceSource here; selected UI mode is not evidence. */
export function readInferenceSource(value: unknown): Result<InferenceSource, {
  code: 'UNVERIFIED_SOURCE';
}> {
  if (value === InferenceSource.ON_DEVICE || value === InferenceSource.IN_CLOUD) {
    return { ok: true, value };
  }
  return { ok: false, error: { code: 'UNVERIFIED_SOURCE' } };
}

/** Storage must also verify no other active wear owns any selected garment. */
export function validateFinishWear(
  input: unknown, wear: WearRecord, currentGarments: readonly Garment[],
): Result<Parameters<WardrobeRepositoryV1['finishWear']>[0]> {
  const parsed = finishWearInputSchema.safeParse(input);
  if (!parsed.success) return failure('INVALID_INPUT');
  const value = parsed.data;
  if (wear.id !== value.wearRecordId) return failure('NOT_FOUND', value.wearRecordId);
  if (wear.revision !== value.expectedRevision) return failure('STALE_REVISION', wear.id);
  if (wear.finishedAt !== null) return failure('WEAR_ALREADY_FINISHED', wear.id);
  const ids = new Set(value.items.map(item => item.garmentId));
  if (ids.size !== value.items.length) return failure('DUPLICATE_ITEMS');
  if (ids.size !== wear.items.length || wear.items.some(item => !ids.has(item.garmentId))) {
    return failure('INVALID_INPUT');
  }
  const byId = new Map(currentGarments.map(garment => [garment.id, garment]));
  for (const item of wear.items) {
    const garment = byId.get(item.garmentId);
    if (!garment) return failure('NOT_FOUND', item.garmentId);
    if (item.deleted || garment.availability !== 'WEARING') {
      return failure('INVALID_WEAR_STATE', item.garmentId);
    }
  }
  return { ok: true, value };
}
