// Synthetic public-safe fixtures. Blob contents are NOT a decoded-photo test.
import { InferenceSource } from 'firebase/ai';
import type { Category, Garment, OutfitProposal, ReviewedGarmentInput, WearRecord } from '../../src/domain/index.js';

export const ids = {
  top: '00000000-0000-4000-8000-000000000001',
  bottom: '00000000-0000-4000-8000-000000000002',
  dress: '00000000-0000-4000-8000-000000000003',
  photo: '00000000-0000-4000-8000-000000000004',
  proposal: '00000000-0000-4000-8000-000000000005',
  request: '00000000-0000-4000-8000-000000000006',
  wear: '00000000-0000-4000-8000-000000000007',
};
export const time = '2026-11-29T00:00:00.000Z';
export function garment(id: string, category: Category): Garment {
  return {
    schemaVersion: 1, id, photoId: ids.photo, label: `Test ${category}`,
    tags: { category, colors: [], pattern: null, styles: [], occasionHints: [] },
    reviewedAt: time, tagOrigin: 'MANUAL', availability: 'AVAILABLE', revision: 1,
    createdAt: time, updatedAt: time,
  };
}
export function reviewedInput(category: Category): ReviewedGarmentInput {
  const item = garment(ids.top, category);
  return {
    label: item.label, tags: item.tags, tagOrigin: 'MANUAL', ownerApproved: true,
    availability: 'AVAILABLE',
    photo: { blob: new Blob(['synthetic envelope fixture'], { type: 'image/png' }),
      mimeType: 'image/png', width: 1, height: 1 },
  };
}
export function proposal(items: readonly Garment[]): OutfitProposal {
  return {
    schemaVersion: 1, id: crypto.randomUUID(), requestId: ids.request,
    createdAt: time, request: { occasion: 'Synthetic unit-test occasion' },
    items: items.map(item => ({ garmentId: item.id, revision: item.revision })),
    reason: 'Synthetic fixture, not an AI recommendation.',
    inferenceSource: InferenceSource.ON_DEVICE, // fixture only; no inference occurs
  };
}
export function activeWear(items: readonly Garment[]): WearRecord {
  return {
    schemaVersion: 1, id: ids.wear, revision: 1, proposalId: ids.proposal,
    startedAt: time, finishedAt: null, finishChoices: null,
    items: items.map(item => ({ garmentId: item.id, revision: item.revision,
      deleted: false, label: item.label, tags: item.tags })),
  };
}
