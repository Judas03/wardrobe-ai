import { expect, it } from 'vitest';
import { activeClothingMentions, clothingMention, mentionQuery } from '../../src/ai/clothingMentions.js';
import { garment, ids } from '../contracts/fixtures.js';

it('binds duplicate display names to different selected pieces', () => {
  const pieces = [garment(ids.top, 'TOP'), { ...garment(ids.bottom, 'BOTTOM'), label: 'Test TOP' }];
  const first = clothingMention(pieces[0], pieces); const second = clothingMention(pieces[1], pieces);
  expect(first.token).not.toBe(second.token); expect(first.garmentId).toBe(ids.top); expect(second.garmentId).toBe(ids.bottom);
});
it('finds a mention at the caret, including before later text, but ignores emails and completed tokens', () => {
  expect(mentionQuery('put @blue in laundry', 9)).toEqual({ start: 4, end: 9, query: 'blue' });
  expect(mentionQuery('@', 1)?.query).toBe('');
  expect(mentionQuery('name@example.com', 16)).toBeNull();
  expect(mentionQuery('@"Blue shirt" ', 14)).toBeNull();
});
it('removes bindings when a token is edited/deleted and never invents one from typed text', () => {
  const mention = clothingMention(garment(ids.top, 'TOP'), [garment(ids.top, 'TOP')]);
  expect(activeClothingMentions(`put ${mention.token} in laundry`, [mention])).toEqual([mention]);
  expect(activeClothingMentions('put @"Something else" in laundry', [mention])).toEqual([]);
  expect(activeClothingMentions(mention.token, [])).toEqual([]);
});
