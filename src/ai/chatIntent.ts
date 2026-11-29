import { explicitWearIntent } from './wearIntent.js';
import type { Category } from '../domain/index.js';

const normalized = (text: string) => text.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
const state = '(?:ready(?: to wear)?|available|unavailable|clean|dirty|washed|in (?:the )?laundry|needs? wash(?:ing)?|needs? (?:a )?wash|not (?:available|usable))';

// "Available pants" describes an existing choice. It is not an instruction to
// change availability. A model-selected write action needs explicit user evidence.
export function explicitAvailabilityRequest(input: string): boolean {
  const text = normalized(input);
  if (/\b(?:don't|do not|never|can(?:not|'t))\s+(?:mark|set|move|put|change)\b/.test(text)) return false;
  const changeVerb = /\b(?:mark|set|move|put|change)\b/.test(text);
  if (!changeVerb && (/\b(?:use|choose|pick|select|go with)\b/.test(text) || /\b(?:that|which)\s+(?:is|are|was|were)\b/.test(text))) return false;
  if (/\b(?:mark|set|move|put|change)\b/.test(text) && new RegExp(`\\b${state}\\b|\\b(?:laundry|washing)\\b`).test(text)) return true;
  if (new RegExp(`\\b(?:is|are|was|were|isn't|aren't)\\s+(?:now\\s+)?${state}\\b`).test(text)) return true;
  return /\b(?:i(?:'ve| have)?\s+(?:washed|cleaned)|(?:needs?|need)\s+(?:washing|a wash|to be washed))\b/.test(text);
}

export function explicitOutfitRequest(input: string): boolean {
  const text = normalized(input);
  return /\b(?:help me (?:choose|pick|find)(?: an?)? outfit|(?:choose|pick|suggest|recommend|create|build|put together|give me)(?: me)? (?:an? |another |some |the )?(?:outfits?|look)|what (?:should|can|could|do) i wear|what to wear|dress me)\b/.test(text);
}

export function availabilityTargetMatches(input: string, category: Category): boolean {
  const text = normalized(input);
  const bottom = /\b(?:pants?|trousers|jeans|shorts|skirt)\b/.test(text);
  const shoes = /\b(?:shoes?|sneakers?|trainers?|boots?|sandals?|loafers?)\b/.test(text);
  if (bottom && !shoes) return category === 'BOTTOM';
  if (shoes && !bottom) return category === 'SHOES';
  return true;
}

export function changesOutfitTopic(input: string): boolean {
  const text = normalized(input);
  if (explicitWearIntent(input) || explicitAvailabilityRequest(input) || explicitOutfitRequest(input)) return true;
  if (/^(?:no[, ]+)?(?:stop|cancel|never mind|nevermind|new chat)\b/.test(text)) return true;
  if (/\b(?:rename|delete|remove|forget|wash|launder)\b/.test(text)) return true;
  if (/\b(?:show|list|open)\b.*\b(?:wardrobe|clothes|pieces|laundry)\b|\b(?:add|upload|attach)\b.*\b(?:photo|piece|clothes|garment)\b/.test(text)) return true;
  // Explicit weather questions remain independent. "Choose shoes for rain" is
  // still styling; a standalone forecast query is a topic change.
  if (/\b(?:weather|forecast|temperature|will it rain|is it raining)\b/.test(text)) return true;
  if (/\brain\b/.test(text) && text.includes('?') && !/\b(?:wear|outfit|clothes|shoes|jacket|pants|trousers|top|layer)\b/.test(text)) return true;
  if (/^(?:is|are|do|does)\b.*\b(?:available|ready|clean|dirty|laundry|wearing)\b/.test(text)) return true;
  if (/^(?:what (?:is|are)|who |when |where |why |how (?:do|does|can)|tell me about|help me with)\b/.test(text)) return true;
  return false;
}
