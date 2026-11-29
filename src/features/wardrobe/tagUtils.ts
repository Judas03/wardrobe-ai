import { LIMITS, reviewedTagsSchema, type Category, type ReviewedTags } from '../../domain/index.js';

export const GARMENT_CATEGORIES: readonly Category[] = [
  'TOP',
  'BOTTOM',
  'ONE_PIECE',
  'SHOES',
  'LAYER',
  'ACCESSORY',
  'OTHER',
];

export const CATEGORY_LABELS: Record<Category, string> = {
  TOP: 'Top',
  BOTTOM: 'Bottom',
  ONE_PIECE: 'One-piece',
  SHOES: 'Shoes',
  LAYER: 'Layer',
  ACCESSORY: 'Accessory',
  OTHER: 'Other',
};

/**
 * Splits a comma-separated tag input into trimmed, deduplicated values.
 */
export function parseTagList(raw: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (trimmed.length === 0 || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

export function formatTagList(tags: readonly string[]): string {
  return tags.join(', ');
}

export interface TagDraftValidationResult {
  ok: true;
  label: string;
  tags: ReviewedTags;
}

export interface TagDraftValidationError {
  ok: false;
  message: string;
}

export function validateGarmentDraftFields(input: {
  label: string;
  category: Category;
  colorsText: string;
  pattern: string;
  stylesText: string;
  occasionHintsText: string;
}): TagDraftValidationResult | TagDraftValidationError {
  const label = input.label.trim();
  if (label.length === 0) {
    return { ok: false, message: 'Enter a garment label before saving.' };
  }
  if (label.length > LIMITS.labelChars) {
    return { ok: false, message: `Label must be at most ${LIMITS.labelChars} characters.` };
  }

  const colors = parseTagList(input.colorsText);
  const styles = parseTagList(input.stylesText);
  const occasionHints = parseTagList(input.occasionHintsText);
  const patternTrimmed = input.pattern.trim();
  const pattern = patternTrimmed.length > 0 ? patternTrimmed : null;

  for (const [fieldName, values] of [
    ['Colors', colors],
    ['Styles', styles],
    ['Occasion hints', occasionHints],
  ] as const) {
    if (values.length > 3) {
      return { ok: false, message: `${fieldName} may include at most 3 tags.` };
    }
    if (values.some(tag => tag.length > LIMITS.tagChars)) {
      return { ok: false, message: `Each tag in ${fieldName} must be at most ${LIMITS.tagChars} characters.` };
    }
  }

  if (pattern !== null && pattern.length > LIMITS.tagChars) {
    return { ok: false, message: `Pattern must be at most ${LIMITS.tagChars} characters.` };
  }

  const candidate: ReviewedTags = {
    category: input.category,
    colors,
    pattern,
    styles,
    occasionHints,
  };
  const parsed = reviewedTagsSchema.safeParse(candidate);
  if (!parsed.success) {
    return { ok: false, message: 'Check tag formatting and length limits.' };
  }
  return { ok: true, label, tags: parsed.data };
}
