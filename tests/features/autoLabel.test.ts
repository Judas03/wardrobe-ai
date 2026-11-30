import { expect, it } from 'vitest';
import { autoLabel } from '../../src/features/chat/autoLabel.js';
it('names a piece from only reviewed visible tags when no AI name is available', () => {
  expect(autoLabel({ category: 'TOP', colors: ['blue'], pattern: 'solid', styles: [], occasionHints: [] })).toBe('Blue top');
  expect(autoLabel({ category: 'BOTTOM', colors: [], pattern: null, styles: [], occasionHints: [] })).toBe('Bottom');
});
