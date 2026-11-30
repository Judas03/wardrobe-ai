// Explicit commands only. Questions, negations and hypothetical requests stay
// with the general planner; even a match opens a review, never writes storage.
export function explicitWearIntent(input: string):
  { action: 'WEAR_OUTFIT'; outfitNumber: 1 | 2 | 3 | null } | { action: 'FINISH_WEAR' } | null {
  const text = input.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim().replace(/[.!]+$/, '').trim();
  const piece = '(?:(?:this|that|my|the)(?: outfit| clothes)?)';
  if (new RegExp(`^(?:(?:i'm|i am|i have|i've) )?(?:done|finished) (?:wearing(?: ${piece})?|with ${piece} outfit)(?: now| for today)?$`).test(text)
    || new RegExp(`^(?:finish|stop) wearing(?: ${piece})?(?: now| please)?$`).test(text)) return { action: 'FINISH_WEAR' };
  const accepted = text.match(/^(?:(?:i'll|i will|i want to|i'm going to|i am going to|i) )?(?:wear|choose|pick|go with) (this(?: outfit)?|that(?: outfit)?|(?:the )?(first|second|third)(?: outfit)?|(?:outfit|option) ([1-3]))(?: please| today| now)?$/);
  if (!accepted) return null;
  const ordinal = accepted[2];
  const outfitNumber = accepted[3] ? Number(accepted[3]) as 1 | 2 | 3
    : ordinal ? ({ first: 1, second: 2, third: 3 } as const)[ordinal as 'first' | 'second' | 'third'] : null;
  return { action: 'WEAR_OUTFIT', outfitNumber };
}
