import type { Garment, OutfitRequest } from '../domain/index.js';
import { changesOutfitTopic, explicitOutfitRequest, wardrobeSelectionFollowup } from './chatIntent.js';
import { withoutClothingMentions, type ClothingMention } from './clothingMentions.js';

interface OutfitTurn {
  role: 'user' | 'assistant'; text: string; outfitFollowup?: OutfitRequest;
  outfits?: { output: { kind: string } };
  mentions?: ClothingMention[];
}

// Parse only temperatures with explicit units; never treat 5pm or a bare
// number as weather. An owner-supplied temperature replaces fetched weather.
export function explicitTemperatureC(text: string): number | undefined {
  const matches = [...text.replace(/−/g, '-').matchAll(/(-?\d{1,3}(?:\.\d+)?)\s*(?:°?\s*([cf])\b|degrees?\s*(c(?:elsius)?|f(?:ahrenheit)?)\b|(celsius|fahrenheit)\b)/gi)];
  const match = matches.at(-1);
  if (!match) return undefined;
  const value = Number(match[1]);
  return /f/i.test(match[2] ?? match[3] ?? match[4]) ? Math.round((value - 32) * 5 / 9 * 10) / 10 : value;
}
export function outfitRequestFromText(text: string): OutfitRequest | null {
  if (!explicitOutfitRequest(text)) return null;
  const temperatureC = explicitTemperatureC(text);
  return { occasion: text.slice(0, 160), preferences: `Current request: ${text.slice(0, 580)}`,
    ...(temperatureC !== undefined ? { temperatureC } : {}) };
}

// Read-only styling focus. IDs come from the owner's picker or an unambiguous
// full label, never from the model's argument extraction or a fuzzy label match.
export function focusedOutfitRequest(text: string, mentions: readonly ClothingMention[], garments: readonly Garment[], selectedId?: string | null): OutfitRequest | null {
  if (!/\b(?:fashion|styl(?:e|ing)|outfit|look|wear|pair|match|goes? with)\b/i.test(text)
    || /\b(?:without|avoid|don't use|do not use|instead of|rather than)\b/i.test(text)) return null;
  const mentioned = mentions.filter(item => text.includes(item.token)).map(item => garments.find(piece => piece.id === item.garmentId)).filter((piece): piece is Garment => !!piece);
  const input = text.toLowerCase();
  const named = garments.filter(piece => input.includes(piece.label.toLowerCase()));
  const selected = garments.find(piece => piece.id === selectedId);
  const pieces = mentioned.length ? mentioned : selected && named.some(piece => piece.id === selected.id)
    ? [selected] : named.filter(piece => named.filter(other => other.label.toLowerCase() === piece.label.toLowerCase()).length === 1);
  if (!pieces.length) return null;
  return { occasion: 'Style the selected pieces', requiredGarmentIds: [...new Set(pieces.map(piece => piece.id))], preferences: text.slice(0, 600) };
}
export function pendingOutfitRequest(turns: readonly OutfitTurn[]): OutfitRequest | null {
  let pending: OutfitRequest | null = null;
  let requested: OutfitRequest | null = null;
  for (const turn of turns) {
    if (turn.role === 'user') {
      const text = withoutClothingMentions(turn.text, turn.mentions);
      if (wardrobeSelectionFollowup(text) && (pending || requested)) { pending ??= requested; continue; }
      if (changesOutfitTopic(text)) { pending = null; requested = null; }
      requested = outfitRequestFromText(text) ?? requested;
    }
    // Recover older conversations where a planner clarification had no explicit
    // outfitFollowup metadata, without interpreting unrelated replies as a task.
    if (turn.role === 'assistant' && !turn.outfits && requested && /\?/.test(turn.text) && !/\b(?:town|city|country|location|forecast)\b/i.test(turn.text)) pending ??= requested;
    if (turn.role === 'assistant' && turn.outfits?.output.kind === 'OUTFITS') { pending = null; requested = null; }
    if (turn.role === 'assistant' && turn.outfitFollowup) pending = turn.outfitFollowup;
  }
  return pending;
}

// The active outfit question owns its next answer. Replies are preferences for
// that read-only task, unless the user explicitly starts a different task.
export function continueOutfitFollowup(text: string, pending?: OutfitRequest | null, mentions?: ClothingMention[]): OutfitRequest | null {
  if (!pending || !text.trim() || text.length > 1000 || (changesOutfitTopic(withoutClothingMentions(text, mentions)) && !wardrobeSelectionFollowup(text))) return null;
  const answer = text.toLowerCase().replace(/[’‘]/g, "'").replace(/\bavaliable\b/g, 'available').replace(/[.!?,]+$/g, '').replace(/\s+/g, ' ').trim();
  const none = /^(?:no|no thanks|nope|none|not really|no preference(?:s)?|no other preference(?:s)?|anything|either|you choose|you decide|surprise me|use what i have|just choose|i don't mind|i do not mind|(?:just )?use (?:what's|what is|whatever is|what you have|what we have)(?: available)?|(?:just )?use (?:the |whatever is )?available)$/.test(answer);
  const guidance = none
    ? 'No additional clothing preferences. Choose from the supplied owned pieces; do not ask for other pants styles.'
    : `Outfit preference answer: ${text.trim().slice(0, 320)}. Continue the original outfit using supplied owned pieces. This selects styling, not a wardrobe-status change.`;
  const earlier = pending.preferences?.slice(0, 600 - guidance.length - 1).trim();
  const temperatureC = explicitTemperatureC(text) ?? pending.temperatureC;
  const { weather, ...base } = pending;
  return { ...base, ...(temperatureC !== undefined ? { temperatureC } : {}),
    ...(temperatureC === undefined && weather ? { weather } : {}),
    preferences: `${earlier ? `${earlier} ` : ''}${guidance}` };
}
