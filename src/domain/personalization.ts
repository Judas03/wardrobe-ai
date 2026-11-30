import { z } from 'zod';

// Approximate screen swatches, chosen by the user; never inferred from photos.
export const SKIN_TONES = [
  { id: 'fair', label: 'Fair', color: '#f6e4d1' },
  { id: 'light', label: 'Light', color: '#efd0b4' },
  { id: 'light-medium', label: 'Light medium', color: '#dfb595' },
  { id: 'medium', label: 'Medium', color: '#cc9b79' },
  { id: 'tan', label: 'Tan', color: '#b98460' },
  { id: 'medium-deep', label: 'Medium deep', color: '#a16e4b' },
  { id: 'deep', label: 'Deep', color: '#885638' },
  { id: 'dark', label: 'Dark', color: '#70452f' },
  { id: 'very-deep', label: 'Very deep', color: '#573726' },
  { id: 'rich-deep', label: 'Rich deep', color: '#3e281f' },
] as const;

export const PROFILE_FACTORS = [
  { key: 'gender', label: 'Gender', defaultWeight: 10 },
  { key: 'weight', label: 'Weight', defaultWeight: 5 },
  { key: 'height', label: 'Height', defaultWeight: 5 },
  { key: 'skinTone', label: 'Skin tone', defaultWeight: 10 },
  { key: 'favoriteColors', label: 'Favorite colors', defaultWeight: 30 },
  { key: 'favoriteStyles', label: 'Favorite styles', defaultWeight: 40 },
] as const;
const importance = z.number().int().min(0).max(100);
const preferences = z.array(z.string().trim().min(1).max(40)).max(5);
export const personalProfileSchema = z.strictObject({
  nickname: z.string().trim().max(40),
  gender: z.string().trim().max(40),
  weightKg: z.number().finite().min(1).max(500).nullable(),
  heightCm: z.number().finite().min(30).max(300).nullable(),
  skinTone: z.enum(SKIN_TONES.map(tone => tone.id)).nullable(),
  favoriteColors: preferences,
  favoriteStyles: preferences,
  weights: z.strictObject({ gender: importance, weight: importance, height: importance,
    skinTone: importance, favoriteColors: importance, favoriteStyles: importance }),
});
export type PersonalProfile = z.infer<typeof personalProfileSchema>;
export type ProfileFactor = typeof PROFILE_FACTORS[number]['key'];
export interface WeightedProfileFactor {
  value: string | number | string[] | typeof SKIN_TONES[number];
  importance: number;
  unit?: 'cm' | 'kg';
}
export type WeightedPersonalProfile = Partial<Record<ProfileFactor, WeightedProfileFactor>>;
export function emptyPersonalProfile(): PersonalProfile {
  return { nickname: '', gender: '', weightKg: null, heightCm: null, skinTone: null,
    favoriteColors: [], favoriteStyles: [],
    weights: { gender: 10, weight: 5, height: 5, skinTone: 10, favoriteColors: 30, favoriteStyles: 40 } };
}

// Zero-weight and empty fields never enter outfit inference. Nickname is only UI.
export function weightedProfile(profile?: PersonalProfile | null): WeightedPersonalProfile | undefined {
  if (!profile) return undefined;
  const values = { gender: /^prefer not to say$/i.test(profile.gender) ? '' : profile.gender, weight: profile.weightKg, height: profile.heightCm,
    skinTone: profile.skinTone, favoriteColors: profile.favoriteColors, favoriteStyles: profile.favoriteStyles };
  const active = PROFILE_FACTORS.filter(({ key }) => profile.weights[key] > 0 &&
    (Array.isArray(values[key]) ? (values[key] as string[]).length > 0 : values[key] !== null && values[key] !== ''));
  const total = active.reduce((sum, { key }) => sum + profile.weights[key], 0);
  if (!total) return undefined;
  return Object.fromEntries(active.map(({ key }) => [key, {
    value: key === 'skinTone' ? SKIN_TONES.find(tone => tone.id === values[key])! : values[key]!,
    importance: profile.weights[key] / total,
    ...(key === 'height' ? { unit: 'cm' } : key === 'weight' ? { unit: 'kg' } : {}),
  }]));
}
