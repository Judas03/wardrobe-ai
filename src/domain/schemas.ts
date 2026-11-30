import { z } from 'zod';
import { InferenceSource } from 'firebase/ai';
import { LIMITS } from './limits.js';
import { personalProfileSchema } from './personalization.js';
import type {
  Garment, GarmentRef, OutfitModelOutput, OutfitProposal, OutfitRating,
  OutfitRequest, PhotoInput, ReviewedGarmentInput, ReviewedTags, UserPreferences,
  StoredPhoto, WearRecord,
} from './types.js';

// Reject unknown keys rather than retaining hidden metadata in records/payloads.
export const idSchema = z.uuid();
export const timestampSchema = z.iso.datetime({ precision: 3 });
export const revisionSchema = z.number().int().positive();
export const availabilitySchema = z.enum(['AVAILABLE', 'WEARING', 'LAUNDRY', 'UNAVAILABLE']);
export const listGarmentsFilterSchema = z.strictObject({ availability: availabilitySchema.optional() });
const manualAvailability = z.enum(['AVAILABLE', 'LAUNDRY', 'UNAVAILABLE']);
const shortTag = z.string().trim().min(1).max(LIMITS.tagChars);
export const reviewedTagsSchema: z.ZodType<ReviewedTags> = z.strictObject({
  category: z.enum(['TOP', 'BOTTOM', 'ONE_PIECE', 'SHOES', 'LAYER', 'ACCESSORY', 'OTHER']),
  colors: z.array(shortTag).max(3), pattern: shortTag.nullable(),
  styles: z.array(shortTag).max(3), occasionHints: z.array(shortTag).max(3),
});
const photoFields = {
  blob: z.instanceof(Blob).refine(blob => blob.size > 0 && blob.size <= LIMITS.storedPhotoBytes),
  mimeType: z.enum(['image/jpeg', 'image/png']),
  width: z.number().int().positive().max(LIMITS.photoEdge),
  height: z.number().int().positive().max(LIMITS.photoEdge),
};
export const photoInputSchema: z.ZodType<PhotoInput> = z.strictObject(photoFields)
  .refine(photo => photo.blob.type === photo.mimeType);
export const storedPhotoSchema: z.ZodType<StoredPhoto> = z.strictObject({
  ...photoFields, id: idSchema, createdAt: timestampSchema,
}).refine(photo => photo.blob.type === photo.mimeType);
export const reviewedGarmentInputSchema: z.ZodType<ReviewedGarmentInput> = z.strictObject({
  label: z.string().trim().min(1).max(LIMITS.labelChars), tags: reviewedTagsSchema,
  tagOrigin: z.enum(['MANUAL', 'AI_ASSISTED_REVIEW']), ownerApproved: z.literal(true),
  photo: photoInputSchema, availability: manualAvailability,
});
export const garmentSchema: z.ZodType<Garment> = z.strictObject({
  schemaVersion: z.literal(1), id: idSchema, photoId: idSchema,
  label: z.string().trim().min(1).max(LIMITS.labelChars), tags: reviewedTagsSchema,
  reviewedAt: timestampSchema, tagOrigin: z.enum(['MANUAL', 'AI_ASSISTED_REVIEW']),
  availability: availabilitySchema, revision: revisionSchema,
  createdAt: timestampSchema, updatedAt: timestampSchema,
});
export const garmentRefSchema: z.ZodType<GarmentRef> = z.strictObject({
  garmentId: idSchema, revision: revisionSchema,
});
export const garmentRefsSchema = z.array(garmentRefSchema).min(1).max(LIMITS.outfitItems);
export const outfitRequestSchema: z.ZodType<OutfitRequest> = z.strictObject({
  requiredGarmentIds: z.array(idSchema).min(1).max(LIMITS.outfitItems).refine(ids => new Set(ids).size === ids.length).optional(),
  time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/).optional(),
  occasion: z.string().trim().min(1).max(LIMITS.occasionChars),
  temperatureC: z.number().min(-60).max(60).optional(),
  dressCode: z.string().trim().min(1).max(LIMITS.occasionChars).optional(),
  preferences: z.string().trim().min(1).max(LIMITS.preferenceChars).optional(),
  weather: z.strictObject({
    town: z.string().trim().min(1).max(160), date: z.iso.date(),
    timezone: z.string().min(1).max(80),
    temperatureMinC: z.number().min(-90).max(65), temperatureMaxC: z.number().min(-90).max(65),
    rainProbability: z.number().min(0).max(100), windKph: z.number().min(0).max(500),
    summary: z.string().min(1).max(80), fetchedAt: timestampSchema, source: z.literal('OPEN_METEO'),
    localTime: z.string().regex(/^(?:[01]\d|2[0-3]):00$/).optional(),
    temperatureC: z.number().min(-90).max(65).optional(),
  }).refine(value => value.temperatureMinC <= value.temperatureMaxC).optional(),
});
export const inferenceSourceSchema = z.enum([InferenceSource.ON_DEVICE, InferenceSource.IN_CLOUD]);
export const outfitProposalSchema: z.ZodType<OutfitProposal> = z.strictObject({
  schemaVersion: z.literal(1), id: idSchema, requestId: idSchema,
  createdAt: timestampSchema, request: outfitRequestSchema, items: garmentRefsSchema,
  reason: z.string().trim().min(1).max(LIMITS.reasonChars), inferenceSource: inferenceSourceSchema,
});
export const outfitModelOutputSchema: z.ZodType<OutfitModelOutput> = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('OUTFITS'),
    outfits: z.array(z.strictObject({
      garmentIds: z.array(idSchema).min(1).max(LIMITS.outfitItems),
      reason: z.string().trim().min(1).max(LIMITS.reasonChars),
    })).min(1).max(LIMITS.proposals),
  }),
  z.strictObject({ kind: z.literal('CLARIFICATION'), question: z.string().trim().min(1).max(400) }),
]);
export const confirmWearInputSchema = z.strictObject({ proposal: outfitProposalSchema });
export const ratingInputSchema = z.strictObject({
  wearRecordId: idSchema,
  score: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
  comment: z.string().trim().max(LIMITS.commentChars).optional(),
});
export const ratingSchema: z.ZodType<OutfitRating> = z.strictObject({
  schemaVersion: z.literal(1), id: idSchema, wearRecordId: idSchema,
  score: ratingInputSchema.shape.score,
  comment: z.string().trim().max(LIMITS.commentChars).nullable(),
  createdAt: timestampSchema, updatedAt: timestampSchema,
});
export const preferencesSchema: z.ZodType<UserPreferences> = z.strictObject({
  schemaVersion: z.literal(1), id: z.literal('preferences'), revision: revisionSchema,
  aiMode: z.enum(['LOCAL_ONLY', 'CLOUD_PERMITTED']),
  stylePreferences: z.string().trim().max(LIMITS.preferenceChars), updatedAt: timestampSchema,
  personalProfile: personalProfileSchema.optional(),
});
export const updateGarmentInputSchema = z.strictObject({
  id: idSchema, expectedRevision: revisionSchema,
  label: z.string().trim().min(1).max(LIMITS.labelChars),
  tags: reviewedTagsSchema, ownerApproved: z.literal(true),
});
export const setAvailabilityInputSchema = z.strictObject({
  id: idSchema, expectedRevision: revisionSchema, availability: manualAvailability,
});
export const deleteGarmentInputSchema = z.strictObject({ id: idSchema, expectedRevision: revisionSchema });
export const finishWearInputSchema = z.strictObject({
  wearRecordId: idSchema, expectedRevision: revisionSchema,
  items: z.array(z.strictObject({
    garmentId: idSchema, availability: z.enum(['LAUNDRY', 'AVAILABLE']),
  })).min(1).max(LIMITS.outfitItems),
});
export const savePreferencesInputSchema = z.strictObject({
  expectedRevision: revisionSchema.nullable(),
  aiMode: z.enum(['LOCAL_ONLY', 'CLOUD_PERMITTED']),
  stylePreferences: z.string().trim().max(LIMITS.preferenceChars),
  personalProfile: personalProfileSchema.optional(),
});
const wearItemSchema = z.discriminatedUnion('deleted', [
  z.strictObject({ garmentId: idSchema, revision: revisionSchema, deleted: z.literal(true) }),
  z.strictObject({
    garmentId: idSchema, revision: revisionSchema, deleted: z.literal(false),
    label: z.string().trim().min(1).max(LIMITS.labelChars), tags: reviewedTagsSchema,
  }),
]);
export const wearRecordSchema: z.ZodType<WearRecord> = z.strictObject({
  schemaVersion: z.literal(1), id: idSchema, revision: revisionSchema,
  proposalId: idSchema, startedAt: timestampSchema, finishedAt: timestampSchema.nullable(),
  items: z.array(wearItemSchema).min(1).max(LIMITS.outfitItems),
  finishChoices: finishWearInputSchema.shape.items.nullable(),
}).refine(wear => {
  const ids = new Set(wear.items.map(item => item.garmentId));
  if (ids.size !== wear.items.length) return false;
  if (wear.finishedAt === null) {
    return wear.finishChoices === null && wear.items.every(item => !item.deleted);
  }
  const choices = wear.finishChoices;
  return wear.finishedAt >= wear.startedAt && choices !== null && choices.length === ids.size
    && new Set(choices.map(item => item.garmentId)).size === ids.size
    && choices.every(item => ids.has(item.garmentId));
});
