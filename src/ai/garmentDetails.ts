import type { Garment, OutfitRequest } from '../domain/index.js';

type DescribedGarment = Pick<Garment, 'label' | 'tags'>;
export function garmentDetails(garment: DescribedGarment) {
  const description = [garment.label, ...garment.tags.styles, garment.tags.pattern ?? ''].join(' ').toLowerCase()
    .replace(/\bswear pants?\b|\bsweat pants\b/g, 'sweatpants');
  const longSleeves = /\blong[ -]sleeve[ds]?\b/.test(description);
  const shortSleeves = !longSleeves && /\b(?:short[ -]sleeve[ds]?|sleeveless|t[ -]?shirt|tee|tank(?: top)?)\b/.test(description);
  const graphic = /\b(?:graphic|printed|print|logo)\b/.test(description);
  const casual = /\b(?:casual|streetwear|graphic|t[ -]?shirt|tee|hoodie|jeans|denim|sneakers?|trainers?)\b/.test(description);
  const smart = /\b(?:formal|business|tailored|dress pants|dress trousers|dress shoes|suit trousers|suit jacket)\b/.test(description);
  const sporty = /\b(?:sportswear|athletic|gym|running|workout|sweatpants|joggers?|track pants)\b/.test(description);
  return {
    // These are explicit text cues, never inferred from photos, fit or fabric.
    graphic, shortSleeves, longSleeves,
    closedFront: /\b(?:pullover|closed[ -]front)\b/.test(description),
    style: casual && smart ? 'mixed' : sporty ? 'sporty' : casual ? 'casual' : smart ? 'smart' : 'unknown',
    bottomShape: /\bskirt\b/.test(description) ? 'skirt' : /\bshorts\b/.test(description) ? 'shorts' : /\b(?:pants?|trousers|jeans)\b/.test(description) ? 'trousers' : 'generic',
  } as const;
}

// Evidence aid for the local stylist, not a universal fashion score. In particular,
// an unlabelled "pant" cannot become "tailored" based on category or color.
export function outfitStyleContext(garments: readonly DescribedGarment[]) {
  return garments.map(garment => ({ label: garment.label, ...garmentDetails(garment),
    evidence: { styles: garment.tags.styles, pattern: garment.tags.pattern, colors: garment.tags.colors },
  }));
}

export function preferredBottoms<T extends DescribedGarment>(top: DescribedGarment, bottoms: readonly T[], request: OutfitRequest): readonly T[] {
  const intent = [request.occasion, request.preferences ?? '', request.dressCode ?? ''].join(' ');
  if (/\b(?:mix(?:ed)? styles?|contrast|high[ -]low|smart[ -]casual)\b/i.test(intent)) return bottoms;
  if (/\b(?:formal|business|office|wedding|black[ -]tie)\b/i.test([request.occasion, request.dressCode ?? ''].join(' '))) return bottoms;
  const upper = garmentDetails(top);
  if (!upper.graphic && upper.style !== 'sporty') return bottoms;
  const coherent = bottoms.filter(item => ['casual', 'sporty'].includes(garmentDetails(item).style));
  // Avoid an unrequested formal/casual clash when a reviewed coherent option
  // exists. Unknown trousers stay unknown; never infer their construction.
  return coherent.length ? coherent : bottoms;
}
