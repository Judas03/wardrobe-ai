import { describe, expect, it } from 'vitest';
import { emptyPersonalProfile, personalProfileSchema, weightedProfile } from '../../src/domain/index.js';
import { personalMatchScore } from '../../src/ai/personalization.js';
import { selectOutfitGarments } from '../../src/ai/outfitRecommendations.js';
import { garment } from '../contracts/fixtures.js';

describe('weighted personal styling', () => {
  const profile = () => ({ ...emptyPersonalProfile(), nickname: 'PRIVATE_NICKNAME', gender: 'Non-binary',
    weightKg: 65, heightCm: 170, skinTone: 'medium' as const, favoriteColors: ['blue'], favoriteStyles: ['minimal'] });
  it('normalizes active influences and excludes nickname and disabled/empty fields from inference', () => {
    const input = profile(); input.weights.weight = 0; input.favoriteStyles = [];
    const context = weightedProfile(input)!;
    expect(context).not.toHaveProperty('nickname'); expect(context).not.toHaveProperty('weight'); expect(context).not.toHaveProperty('favoriteStyles');
    expect(context.height).toMatchObject({ value: 170, unit: 'cm' });
    expect(context.skinTone?.value).toMatchObject({ id: 'medium', color: '#cc9b79' });
    expect(Object.values(context).reduce((sum, factor) => sum + factor.importance, 0)).toBeCloseTo(1);
    expect(weightedProfile(emptyPersonalProfile())).toBeUndefined();
    expect(weightedProfile(null)).toBeUndefined();
    expect(weightedProfile({ ...emptyPersonalProfile(), gender: 'Prefer not to say' })).toBeUndefined();
  });
  it('switches outfit ranking when color and style influences are reversed', () => {
    const blue = garment(crypto.randomUUID(), 'TOP'); blue.tags = { ...blue.tags, colors: ['blue'], styles: ['classic'] };
    const minimal = garment(crypto.randomUUID(), 'TOP'); minimal.tags = { ...minimal.tags, colors: ['black'], styles: ['minimalist'] };
    const input = profile(); input.weights.favoriteColors = 100; input.weights.favoriteStyles = 5;
    expect(personalMatchScore([blue], input)).toBeGreaterThan(personalMatchScore([minimal], input));
    input.weights.favoriteColors = 5; input.weights.favoriteStyles = 100;
    expect(personalMatchScore([minimal], input)).toBeGreaterThan(personalMatchScore([blue], input));
    input.weights.favoriteColors = 0; input.weights.favoriteStyles = 0;
    expect(personalMatchScore([blue], input)).toBe(0);
    expect(personalMatchScore([minimal], input)).toBe(0);
  });
  it('keeps preferred pieces in large wardrobes while explicit outfit requests win', () => {
    const tops = Array.from({ length: 30 }, () => {
      const piece = garment(crypto.randomUUID(), 'TOP'); piece.label = 'Red top'; piece.tags = { ...piece.tags, colors: ['red'] }; return piece;
    });
    const blue = garment(crypto.randomUUID(), 'TOP'); blue.label = 'Blue top'; blue.tags = { ...blue.tags, colors: ['blue'] };
    const bottom = garment(crypto.randomUUID(), 'BOTTOM');
    const input = profile();
    expect(selectOutfitGarments([...tops, bottom, blue], { occasion: 'Casual lunch' }, input)).toContainEqual(blue);
    expect(selectOutfitGarments([...tops, bottom, blue], { occasion: 'Casual lunch', preferences: 'red' }, input)).not.toContainEqual(blue);
    blue.availability = 'LAUNDRY';
    expect(selectOutfitGarments([...tops, bottom, blue], { occasion: 'Lunch' }, input)).not.toContainEqual(blue);
  });
  it('does not invent a fit, gender restriction or color match from measurements or skin tone', () => {
    const input = profile(); input.favoriteColors = []; input.favoriteStyles = [];
    expect(personalMatchScore([garment(crypto.randomUUID(), 'TOP')], input)).toBe(0);
  });
  it.each([{ weightKg: -1 }, { heightCm: Infinity }, { skinTone: 'unknown' }, { favoriteColors: ['x'.repeat(41)] },
    { favoriteStyles: Array(6).fill('casual') }, { weights: { ...emptyPersonalProfile().weights, height: -1 } }])('rejects invalid profile values %#', patch => {
    expect(personalProfileSchema.safeParse({ ...profile(), ...patch }).success).toBe(false);
  });
});
