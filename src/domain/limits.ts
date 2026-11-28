export const CONTRACT_VERSION = '1.0.0' as const;
export const SCHEMA_VERSION = 1 as const;
export const DEFAULT_DATABASE_NAME = 'wardrobe-ai-v1';
export const LIMITS = {
  originalImageBytes: 20 * 1024 * 1024,
  storedPhotoBytes: 2 * 1024 * 1024,
  photoEdge: 1600,
  outfitItems: 8,
  proposals: 3,
  inferenceGarments: 24,
  historyEvents: 8,
  labelChars: 80,
  tagChars: 40,
  occasionChars: 160,
  preferenceChars: 600,
  reasonChars: 400,
  commentChars: 1000,
} as const;
