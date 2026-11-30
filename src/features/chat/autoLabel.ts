import type { ReviewedTags } from '../../domain/index.js';
import { CATEGORY_LABELS } from '../wardrobe/tagUtils.js';

// Conservative offline fallback: only reviewed color, pattern and category.
export function autoLabel(tags: ReviewedTags): string {
  const words = [tags.colors[0], tags.pattern && !/^(solid|plain)$/i.test(tags.pattern) ? tags.pattern : '', CATEGORY_LABELS[tags.category].toLowerCase()];
  const value = words.filter(Boolean).join(' ').trim();
  return (value.charAt(0).toUpperCase() + value.slice(1)).slice(0, 80);
}
