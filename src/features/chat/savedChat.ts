import { z } from 'zod';
import { meetsOutfitRequirements, groundedOutfitReason } from '../../ai/outfitQuality.js';
import { clothingMentionsSchema } from '../../ai/clothingMentions.js';
import { idSchema, outfitProposalSchema, outfitRequestSchema, reviewedTagsSchema } from '../../domain/index.js';
import type { Message } from './stylistTypes.js';

export const SAVED_CHAT_KEY = 'wardrobe-active-chat-v1';
export const SAVED_CHAT_LIMIT = 100;
const snapshot = z.strictObject({ id: idSchema, revision: z.number().int().positive(), label: z.string().min(1).max(80), tags: reviewedTagsSchema });
const recommendations = z.strictObject({
  output: z.union([
    z.strictObject({ kind: z.literal('OUTFITS'), proposals: z.array(outfitProposalSchema).min(1).max(3) }),
    z.strictObject({ kind: z.literal('CLARIFICATION'), question: z.string().min(1).max(400) }),
  ]),
  notes: z.array(z.string().max(400)).max(4).optional(),
  garments: z.array(snapshot).max(24), considered: z.number().int().min(0).max(24),
  totalAvailable: z.number().int().min(0), inferenceSource: z.enum(['on_device', 'in_cloud']),
});
const schema = z.strictObject({ schemaVersion: z.literal(1), messages: z.array(z.strictObject({
  id: idSchema, role: z.enum(['user', 'assistant']), text: z.string().max(2000),
  outfits: recommendations.optional(), weather: z.custom<NonNullable<Message['weather']>>(value => value != null && outfitRequestSchema.safeParse({ occasion: 'Saved forecast', weather: value }).success).optional(),
  garmentId: idSchema.optional(), mentions: clothingMentionsSchema.optional(),
  outfitFollowup: outfitRequestSchema.optional(),
})).max(SAVED_CHAT_LIMIT) });
type ChatStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const MAX_CHARS = 1_000_000;

// Explicit metadata allowlist. Drafts, person photos, previews, consent and pending
// model/mutation operations never enter this record. Restored actions revalidate DB.
export function readSavedChat(storage: ChatStorage): Message[] {
  try {
    const raw = storage.getItem(SAVED_CHAT_KEY);
    if (!raw || raw.length > MAX_CHARS) return [];
    const parsed = schema.safeParse(JSON.parse(raw));
    if (!parsed.success) return [];
    return parsed.data.messages.map(message => {
      if (message.outfits?.output.kind !== 'OUTFITS') return message;
      const saved = message.outfits;
      const proposals = saved.output.kind === 'OUTFITS' ? saved.output.proposals.filter(proposal => {
        const pieces = proposal.items.map(ref => saved.garments.find(item => item.id === ref.garmentId));
        return pieces.every(piece => !!piece) && meetsOutfitRequirements(pieces.filter(piece => !!piece), proposal.request);
      }).map(proposal => ({ ...proposal, reason: groundedOutfitReason(proposal.reason, saved.garments.filter(piece => proposal.items.some(ref => ref.garmentId === piece.id)), proposal.request) })) : [];
      if (!proposals.length) {
        const { outfits: _outfits, ...rest } = message;
        return { ...rest, text: 'These saved suggestions no longer meet the current outfit rules. Ask for a fresh outfit from your ready-to-wear clothes.' };
      }
      return { ...message, outfits: { ...saved, output: { kind: 'OUTFITS' as const, proposals } } };
    });
  } catch { return []; }
}
export function writeSavedChat(storage: ChatStorage, messages: readonly Message[]): boolean {
  try {
    if (!messages.length) { storage.removeItem(SAVED_CHAT_KEY); return true; }
    const projected = messages.slice(-SAVED_CHAT_LIMIT).map(({ id, role, text, outfits, weather, garmentId, outfitFollowup, mentions }) => ({
      id, role, text, ...(outfits ? { outfits } : {}), ...(weather ? { weather } : {}), ...(garmentId ? { garmentId } : {}), ...(outfitFollowup ? { outfitFollowup } : {}), ...(mentions?.length ? { mentions } : {}),
    }));
    const text = JSON.stringify(schema.parse({ schemaVersion: 1, messages: projected }));
    if (text.length > MAX_CHARS) return false;
    storage.setItem(SAVED_CHAT_KEY, text); return true;
  } catch { return false; }
}
