import { describe, expect, it } from 'vitest';
import { InferenceSource } from 'firebase/ai';
import {
  LIMITS, garmentSchema, outfitModelOutputSchema, photoInputSchema,
  ratingInputSchema, readInferenceSource, reviewedGarmentInputSchema,
  setAvailabilityInputSchema, validateFinishWear, validateOutfitProposal,
  validateOutfitSelection, wearRecordSchema,
} from '../../src/domain/index.js';
import { activeWear, garment, ids, proposal, reviewedInput, time } from './fixtures.js';

const top = garment(ids.top, 'TOP');
const bottom = garment(ids.bottom, 'BOTTOM');
const dress = garment(ids.dress, 'ONE_PIECE');
const refs = [top, bottom].map(item => ({ garmentId: item.id, revision: item.revision }));

describe('outfit validation (synthetic data; no inference)', () => {
  it('accepts top + bottom without requiring shoes or a layer', () => {
    expect(validateOutfitSelection(refs, [top, bottom]).ok).toBe(true);
  });
  it('accepts a one-piece as a complete basic outfit', () => {
    expect(validateOutfitProposal(proposal([dress]), [dress]).ok).toBe(true);
  });
  it.each(['WEARING', 'LAUNDRY', 'UNAVAILABLE'] as const)('rejects %s items', availability => {
    expect(validateOutfitSelection(refs, [{ ...top, availability }, bottom]))
      .toMatchObject({ ok: false, error: { code: 'NOT_AVAILABLE', entityId: top.id } });
  });
  it('rejects a deleted or invented ID', () => {
    expect(validateOutfitSelection(refs, [bottom])).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
  });
  it('rejects stale revisions even if the item is available again', () => {
    expect(validateOutfitSelection(refs, [{ ...top, revision: 3 }, bottom]))
      .toMatchObject({ ok: false, error: { code: 'STALE_REVISION' } });
  });
  it('rejects duplicate IDs', () => {
    expect(validateOutfitSelection([...refs, refs[0]], [top, bottom]))
      .toMatchObject({ ok: false, error: { code: 'DUPLICATE_ITEMS' } });
  });
  it('rejects a top alone without inventing a bottom', () => {
    expect(validateOutfitSelection([refs[0]], [top]))
      .toMatchObject({ ok: false, error: { code: 'INCOMPLETE_OUTFIT' } });
  });
  it('rejects empty, malformed or excessive selections', () => {
    for (const input of [[], null, ['shirt'], Array(LIMITS.outfitItems + 1).fill(refs[0])]) {
      expect(validateOutfitSelection(input, [top, bottom]))
        .toMatchObject({ ok: false, error: { code: 'INVALID_INPUT' } });
    }
  });
  it('does not change its input records on success or failure', () => {
    const before = structuredClone([top, bottom]);
    validateOutfitSelection(refs, [top, bottom]);
    validateOutfitSelection([...refs, refs[0]], [top, bottom]);
    expect([top, bottom]).toEqual(before);
  });
  it('rejects fabricated source names on a proposal', () => {
    expect(validateOutfitProposal({ ...proposal([dress]), inferenceSource: 'OFFLINE' }, [dress]).ok).toBe(false);
  });
});

describe('review, bounded model output and source evidence', () => {
  it('requires explicit owner approval and rejects uncontracted inferred fabric', () => {
    const input = reviewedInput('TOP');
    expect(reviewedGarmentInputSchema.safeParse(input).success).toBe(true);
    expect(reviewedGarmentInputSchema.safeParse({ ...input, ownerApproved: false }).success).toBe(false);
    expect(reviewedGarmentInputSchema.safeParse({ ...input, tags: { ...input.tags, fabric: 'silk' } }).success).toBe(false);
  });
  it('keeps unknown tags possible and rejects code metadata supplied to add', () => {
    expect(reviewedGarmentInputSchema.safeParse(reviewedInput('OTHER')).success).toBe(true);
    expect(reviewedGarmentInputSchema.safeParse({ ...reviewedInput('TOP'), id: ids.top }).success).toBe(false);
    expect(garmentSchema.safeParse({ ...top, revision: 0 }).success).toBe(false);
  });
  it('checks Blob envelope, MIME, dimensions and size without claiming image decoding', () => {
    const photo = reviewedInput('TOP').photo;
    expect(photoInputSchema.safeParse({ ...photo, mimeType: 'image/jpeg' }).success).toBe(false);
    expect(photoInputSchema.safeParse({ ...photo, blob: 'base64' }).success).toBe(false);
    expect(photoInputSchema.safeParse({ ...photo, width: 1601 }).success).toBe(false);
    expect(photoInputSchema.safeParse({ ...photo, blob: new Blob([new Uint8Array(LIMITS.storedPhotoBytes + 1)], { type: 'image/png' }) }).success).toBe(false);
  });
  it('cannot enter WEARING through a manual status update', () => {
    expect(setAvailabilityInputSchema.safeParse({ id: top.id, expectedRevision: 1, availability: 'WEARING' }).success).toBe(false);
  });
  it('accepts useful clarification and caps the number of model proposals', () => {
    expect(outfitModelOutputSchema.safeParse({ kind: 'CLARIFICATION', question: 'Do you have an available bottom?' }).success).toBe(true);
    const outfit = { garmentIds: [dress.id], reason: 'Synthetic test' };
    expect(outfitModelOutputSchema.safeParse({ kind: 'OUTFITS', outfits: [outfit] }).success).toBe(true);
    expect(outfitModelOutputSchema.safeParse({ kind: 'OUTFITS', outfits: [] }).success).toBe(false);
    expect(outfitModelOutputSchema.safeParse({ kind: 'OUTFITS', outfits: Array(4).fill(outfit) }).success).toBe(false);
    expect(outfitModelOutputSchema.safeParse({ kind: 'OUTFITS', outfits: [{ ...outfit, createdAt: time }] }).success).toBe(false);
  });
  it('accepts only actual SDK source constants, including neither undefined nor UI modes', () => {
    for (const source of [InferenceSource.ON_DEVICE, InferenceSource.IN_CLOUD]) {
      expect(readInferenceSource(source)).toEqual({ ok: true, value: source });
    }
    for (const source of [undefined, null, 'ON_DEVICE', 'ONLY_ON_DEVICE', 'offline']) {
      expect(readInferenceSource(source)).toEqual({ ok: false, error: { code: 'UNVERIFIED_SOURCE' } });
    }
  });
  it('requires integer ratings in 1–5', () => {
    for (const score of [0, 6, 2.5, '5']) {
      expect(ratingInputSchema.safeParse({ wearRecordId: ids.wear, score }).success).toBe(false);
    }
  });
});

describe('explicit wear completion validation', () => {
  const wear = activeWear([top, bottom]);
  const wearing = [top, bottom].map(item => ({ ...item, revision: 2, availability: 'WEARING' as const }));
  const input = { wearRecordId: wear.id, expectedRevision: 1, items: [
    { garmentId: top.id, availability: 'LAUNDRY' as const },
    { garmentId: bottom.id, availability: 'AVAILABLE' as const },
  ] };
  it('accepts one explicit laundry/available choice for each worn item', () => {
    expect(validateFinishWear(input, wear, wearing).ok).toBe(true);
  });
  it('rejects missing, extra and duplicate choices', () => {
    expect(validateFinishWear({ ...input, items: [input.items[0]] }, wear, wearing).ok).toBe(false);
    expect(validateFinishWear({ ...input, items: [...input.items, { garmentId: dress.id, availability: 'AVAILABLE' }] }, wear, wearing).ok).toBe(false);
    expect(validateFinishWear({ ...input, items: [input.items[0], input.items[0]] }, wear, wearing))
      .toMatchObject({ ok: false, error: { code: 'DUPLICATE_ITEMS' } });
  });
  it('rejects stale wear revisions and already-finished wears', () => {
    expect(validateFinishWear({ ...input, expectedRevision: 2 }, wear, wearing))
      .toMatchObject({ ok: false, error: { code: 'STALE_REVISION' } });
    expect(validateFinishWear(input, { ...wear, finishedAt: time, finishChoices: input.items }, wearing))
      .toMatchObject({ ok: false, error: { code: 'WEAR_ALREADY_FINISHED' } });
  });
  it('rejects missing items and inconsistent availability', () => {
    expect(validateFinishWear(input, wear, []))
      .toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(validateFinishWear(input, wear, [top, bottom]))
      .toMatchObject({ ok: false, error: { code: 'INVALID_WEAR_STATE' } });
  });
  it('validates active/completed record consistency and deletion redaction', () => {
    expect(wearRecordSchema.safeParse(wear).success).toBe(true);
    expect(wearRecordSchema.safeParse({ ...wear, finishedAt: time }).success).toBe(false);
    const completed = { ...wear, finishedAt: time, finishChoices: input.items };
    expect(wearRecordSchema.safeParse(completed).success).toBe(true);
    const tombstone = { garmentId: top.id, revision: 1, deleted: true };
    expect(wearRecordSchema.safeParse({ ...completed, items: [tombstone, completed.items[1]] }).success).toBe(true);
    expect(wearRecordSchema.safeParse({ ...completed, items: [{ ...tombstone, label: 'retained private label' }, completed.items[1]] }).success).toBe(false);
  });
});
