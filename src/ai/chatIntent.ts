import { explicitWearIntent } from './wearIntent.js';
import type { Category } from '../domain/index.js';

export const normalizeChatIntent = (text: string) => text.toLowerCase().replace(/[’‘]/g, "'")
  .replace(/\b(?:avaliable|avialable|availble|availabe)\b/g, 'available')
  .replace(/\bun(?:avaliable|avialable|availble|availabe)\b/g, 'unavailable')
  .replace(/\bit's\b/g, 'it is').replace(/\bthat's\b/g, 'that is').replace(/\bthey're\b/g, 'they are')
  .replace(/\bisn't\b/g, 'is not').replace(/\baren't\b/g, 'are not')
  .replace(/\s+/g, ' ').trim();
const normalized = normalizeChatIntent;
const state = '(?:ready(?: to wear)?|available|unavailable|clean|dirty|washed|in (?:the )?(?:laundry|wash)|needs? wash(?:ing)?|needs? (?:a )?wash|not (?:available|usable|ready(?: to wear)?|clean))';

// "Available pants" describes an existing choice. It is not an instruction to
// change availability. A model-selected write action needs explicit user evidence.
export function explicitAvailabilityRequest(input: string): boolean {
  const text = normalized(input);
  if (/\b(?:don't|do not|never|can(?:not|'t))\s+(?:mark|set|move|put|change|wash|clean)\b/.test(text)) return false;
  if (/\b(?:if|suppose|imagine|maybe|might|may be|would be|could be)\b/.test(text)) return false;
  const changeVerb = /\b(?:mark|set|move|put|change)\b/.test(text);
  // Checking a status (including "my shirt is dirty?") is not reporting one.
  // Polite commands such as "could you mark it clean?" remain explicit requests.
  if (!changeVerb && (/\?/.test(text) || /^(?:is|are|was|were|do|does|did|has|have|can|could|would|should)\b/.test(text))) return false;
  if (!changeVerb && (/\b(?:use|choose|pick|select|go with)\b/.test(text) || /\b(?:that|which)\s+(?:is|are|was|were)\b/.test(text))) return false;
  if (new RegExp(`^the mentioned piece\\s+(?:(?:as|to)\\s+)?(?:${state}|laundry|washing)[.!]*$`).test(text)) return true;
  if (/\b(?:mark|set|move|put|change)\b/.test(text) && new RegExp(`\\b${state}\\b|\\b(?:laundry|washing)\\b`).test(text)) return true;
  if (new RegExp(`\\b(?:is|are|was|were|isn't|aren't)\\s+(?:now\\s+)?${state}\\b`).test(text)) return true;
  return /\b(?:i(?:'ve| have)?\s+(?:washed|cleaned)|(?:needs?|need)\s+(?:washing|a wash|to be washed))\b/.test(text);
}

// Canonical meaning for a clear, current owner status statement. This never
// resolves a garment or writes storage. Ambiguous/conditional meanings stay
// with the planner instead of guessing a status from a single keyword.
export function explicitAvailabilityStatus(input: string): 'AVAILABLE' | 'LAUNDRY' | 'UNAVAILABLE' | null {
  const text = normalized(input);
  if (!explicitAvailabilityRequest(text)
    || /\b(?:but|or|unless|when|until|later|tomorrow|said|says|said that|not unavailable|not dirty)\b/.test(text)) return null;
  const statuses = new Set<'AVAILABLE' | 'LAUNDRY' | 'UNAVAILABLE'>();
  const remaining = text.replace(/\bnot (?:available|usable|ready(?: to wear)?)\b|\bunavailable\b/g, () => { statuses.add('UNAVAILABLE'); return ''; })
    .replace(/\bnot clean\b/g, () => { statuses.add('LAUNDRY'); return ''; });
  if (/\b(?:available|ready(?: to wear)?|clean|washed|cleaned)\b/.test(remaining)) statuses.add('AVAILABLE');
  if (/\b(?:dirty|laundry|washing|wash)\b/.test(remaining)) statuses.add('LAUNDRY');
  return statuses.size === 1 ? [...statuses][0] : null;
}

export function explicitOutfitRequest(input: string): boolean {
  const text = normalized(input);
  if (/\b(?:don't|do not|never|stop)\s+(?:\w+\s+){0,2}(?:suggest|recommend|choose|pick|create|build|give|dress)\b/.test(text)
    || /^(?:if|suppose|imagine)\b/.test(text)) return false;
  if (/\b(?:can|could|may) i (?:please )?(?:get|have) (?:an? |the |some )?(?:[a-z]+ ){0,3}(?:outfit|outfits|look|looks)\b/.test(text)) return true;
  return /\b(?:help me (?:choose|pick|find)(?: an?)? outfit|(?:choose|pick|suggest|recommend|create|build|put together|give me)(?: me)? (?:an? |another |some |the )?(?:outfits?|look)|what (?:should|can|could|do) i wear|what to wear|dress me)\b/.test(text);
}

// This only decides whether bounded history may help extract read-only tool
// arguments. The model still chooses the intent; these phrases never run a tool.
export function referencesEarlierChat(input: string): boolean {
  const text = normalized(input);
  return /\b(?:same|instead|there|that|those|it|them|ones?|again|another|more|less)\b/.test(text)
    || /^(?:and|but|also|actually|no[, ]|what about|how about)\b/.test(text)
    || /^(?:today|tomorrow|tonight|this evening|at \d|around \d)\b/.test(text);
}

export function explicitOutfitAdjustment(input: string): boolean {
  const text = normalized(input).replace(/\bskip (?:the )?weather\b/g, '').trim();
  return !changesOutfitTopic(text)
    && /^(?:same(?: outfit| look)? but|make (?:it|that|this|the outfit)|something (?:more|less))\b/.test(text)
    && /\b(?:casual|formal|dressy|relaxed|smart|warmer|cooler|simple|simpler|sporty|comfortable|colorful|colourful|modest)\b/.test(text);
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
  if (/\?/.test(text) && /\b(?:clean|dirty|laundry|available)\b/.test(text) && !/\b(?:wear|outfit|style|choose|use)\b/.test(text)) return true;
  if (/^(?:what (?:is|are)|who |when |where |why |how (?:do|does|can)|tell me about|help me with)\b/.test(text)) return true;
  return false;
}
