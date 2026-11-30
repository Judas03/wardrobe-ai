import { z } from 'zod';
import { idSchema, type Garment } from '../domain/index.js';

export const clothingMentionSchema = z.strictObject({
  garmentId: idSchema, token: z.string().max(100).regex(/^@"[^"\r\n]+"$/),
});
export type ClothingMention = z.infer<typeof clothingMentionSchema>;
export const clothingMentionsSchema = z.array(clothingMentionSchema).max(8).refine(items =>
  new Set(items.map(item => item.garmentId)).size === items.length && new Set(items.map(item => item.token)).size === items.length);

// The readable token is display text. Only the separately selected ID binds it
// to a piece; typing a matching name never grants an exact-target binding.
export function clothingMention(garment: Garment, garments: readonly Garment[]): ClothingMention {
  const readableName = (item: Garment) => item.label.replace(/["\\\r\n]/g, '').trim() || item.tags.category.toLowerCase();
  const name = readableName(garment);
  const same = garments.filter(item => readableName(item) === name);
  const suffix = same.length > 1 ? ` (${same.findIndex(item => item.id === garment.id) + 1})` : '';
  return { garmentId: garment.id, token: `@"${name}${suffix}"` };
}

export function activeClothingMentions(text: string, mentions: readonly ClothingMention[]): ClothingMention[] {
  return mentions.filter((mention, index) => text.includes(mention.token)
    && mentions.findIndex(other => other.token === mention.token) === index).slice(0, 8);
}

export function withoutClothingMentions(text: string, mentions: readonly ClothingMention[] = []): string {
  return mentions.reduce((value, item) => value.replaceAll(item.token, 'the mentioned piece'), text);
}

export function mentionQuery(text: string, caret: number): { start: number; end: number; query: string } | null {
  const before = text.slice(0, caret);
  const match = before.match(/(?:^|\s)@([^@"\n]{0,80})$/);
  return match ? { start: caret - match[1].length - 1, end: caret, query: match[1].toLowerCase().trim() } : null;
}
