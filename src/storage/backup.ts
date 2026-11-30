import { z } from 'zod';
import { garmentSchema, idSchema, LIMITS, preferencesSchema, ratingSchema, timestampSchema, wearRecordSchema,
  type LocalDataExportV1, type StoredPhoto } from '../domain/index.js';
import { uiSettingsSchema } from '../domain/uiSettings.js';

export const MAX_BACKUP_BYTES = 256 * 1024 * 1024;
const photoSchema = z.strictObject({
  id: idSchema, createdAt: timestampSchema, mimeType: z.enum(['image/jpeg', 'image/png']),
  width: z.number().int().positive().max(LIMITS.photoEdge), height: z.number().int().positive().max(LIMITS.photoEdge),
  encoding: z.literal('base64'), data: z.string().min(4).max(4 * Math.ceil(LIMITS.storedPhotoBytes / 3))
    .regex(/^[A-Za-z0-9+/]+={0,2}$/),
});
const schema = z.strictObject({ schemaVersion: z.literal(1), exportedAt: timestampSchema,
  garments: z.array(garmentSchema), photos: z.array(photoSchema),
  wearHistory: z.array(z.strictObject({ wear: wearRecordSchema, rating: ratingSchema.nullable() })),
  preferences: preferencesSchema.nullable(), uiSettings: uiSettingsSchema.optional() });
function unique(ids: readonly string[]) { return new Set(ids).size === ids.length; }

// Reject malformed records, broken references and inconsistent wear ownership
// before opening a write transaction. No AI/network work occurs during restore.
export function parseBackup(input: unknown): { data: LocalDataExportV1; photos: StoredPhoto[] } {
  const data = schema.parse(input);
  if (!unique(data.garments.map(g => g.id)) || !unique(data.photos.map(p => p.id)) ||
    !unique(data.garments.map(g => g.photoId)) || !unique(data.wearHistory.map(h => h.wear.id)) ||
    !unique(data.wearHistory.flatMap(h => h.rating ? [h.rating.id] : []))) throw new Error('Duplicate records');
  const photos = data.photos.map(({ encoding: _encoding, data: encoded, ...metadata }) => {
    const binary = atob(encoded);
    if (!binary.length || binary.length > LIMITS.storedPhotoBytes || btoa(binary) !== encoded) throw new Error('Invalid photo');
    const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
    return { ...metadata, blob: new Blob([bytes], { type: metadata.mimeType }) };
  });
  const photoIds = new Set(photos.map(p => p.id));
  const garments = new Map(data.garments.map(g => [g.id, g]));
  if (photos.length !== garments.size || data.garments.some(g => !photoIds.has(g.photoId))) throw new Error('Missing photo');
  const active = new Set<string>();
  for (const { wear, rating } of data.wearHistory) {
    if (rating && rating.wearRecordId !== wear.id) throw new Error('Invalid rating reference');
    for (const item of wear.items) {
      const garment = garments.get(item.garmentId);
      if (item.deleted ? !!garment : !garment) throw new Error('Invalid history reference');
      if (wear.finishedAt === null) {
        if (!garment || garment.availability !== 'WEARING' || garment.revision <= item.revision || active.has(item.garmentId)) throw new Error('Invalid active wear');
        active.add(item.garmentId);
      }
    }
  }
  if (data.garments.some(g => g.availability === 'WEARING' && !active.has(g.id))) throw new Error('Missing active wear');
  return { data, photos };
}
