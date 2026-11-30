import type { OutfitRequest } from '../domain/index.js';
import { changesOutfitTopic } from './chatIntent.js';
import { withoutClothingMentions, type ClothingMention } from './clothingMentions.js';

interface OutfitTurn {
  role: 'user' | 'assistant'; text: string; outfitFollowup?: OutfitRequest;
  outfits?: { output: { kind: string } };
  mentions?: ClothingMention[];
}
export function pendingOutfitRequest(turns: readonly OutfitTurn[]): OutfitRequest | null {
  let pending: OutfitRequest | null = null;
  for (const turn of turns) {
    if (turn.role === 'user' && changesOutfitTopic(withoutClothingMentions(turn.text, turn.mentions))) pending = null;
    if (turn.role === 'assistant' && turn.outfits?.output.kind === 'OUTFITS') pending = null;
    if (turn.role === 'assistant' && turn.outfitFollowup) pending = turn.outfitFollowup;
  }
  return pending;
}

// The active outfit question owns its next answer. Replies are preferences for
// that read-only task, unless the user explicitly starts a different task.
export function continueOutfitFollowup(text: string, pending?: OutfitRequest | null, mentions?: ClothingMention[]): OutfitRequest | null {
  if (!pending || !text.trim() || text.length > 1000 || changesOutfitTopic(withoutClothingMentions(text, mentions))) return null;
  const answer = text.toLowerCase().replace(/[’‘]/g, "'").replace(/\bavaliable\b/g, 'available').replace(/[.!?,]+$/g, '').replace(/\s+/g, ' ').trim();
  const none = /^(?:no|no thanks|nope|none|not really|no preference(?:s)?|no other preference(?:s)?|anything|either|you choose|you decide|surprise me|use what i have|just choose|i don't mind|i do not mind|(?:just )?use (?:what's|what is|whatever is|what you have|what we have)(?: available)?|(?:just )?use (?:the |whatever is )?available)$/.test(answer);
  const guidance = none
    ? 'No additional clothing preferences. Choose from the supplied owned pieces; do not ask for other pants styles.'
    : `Outfit preference answer: ${text.trim().slice(0, 320)}. Continue the original outfit using supplied owned pieces. This selects styling, not a wardrobe-status change.`;
  const earlier = pending.preferences?.slice(0, 600 - guidance.length - 1).trim();
  return { ...pending, preferences: `${earlier ? `${earlier} ` : ''}${guidance}` };
}
