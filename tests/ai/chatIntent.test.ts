import { expect, it } from 'vitest';
import { explicitAvailabilityRequest, explicitAvailabilityStatus, normalizeChatIntent, explicitOutfitRequest, explicitOutfitAdjustment } from '../../src/ai/chatIntent.js';

it.each(['just use the available pant', 'use the available trousers', 'use the pants that are available', 'the pants that are clean', 'pick the trousers which are ready to wear', 'the ready-to-wear sneakers', 'available black pants', 'are my pants available?', "don't mark my shirt unavailable"])(
  'does not authorize an availability write from a choice, question or negation: %s', text => expect(explicitAvailabilityRequest(text)).toBe(false),
);
it.each(['put my top in the laundry', 'mark these trousers unavailable', 'set my shirt as ready to wear', 'my blue shirt is in the laundry', 'these trousers are clean now', 'I washed my shirt', 'my shirt needs washing'])(
  'accepts an explicit owner status statement or request: %s', text => expect(explicitAvailabilityRequest(text)).toBe(true),
);
it.each(['Help me choose an outfit for today.', 'Choose an outfit for lunch', 'what should I wear?', 'recommend me an outfit', 'dress me for today'])(
  'binds an unambiguous new outfit request to the outfit route: %s', text => expect(explicitOutfitRequest(text)).toBe(true),
);
it.each(['just use the available pant', 'choose the blue trousers', "I'll wear the first outfit", 'what is the weather?'])(
  'does not confuse a preference, acceptance or new topic with a new outfit request: %s', text => expect(explicitOutfitRequest(text)).toBe(false),
);
it.each(['my shirt is dirty?', 'is my shirt clean', 'could my shirt be available', 'if my shirt is dirty, what should I wear?', 'maybe my shirt is clean', "don't wash my shirt", 'do not clean my trousers'])(
  'does not mistake a status question, uncertainty or hypothetical for a change: %s', text => expect(explicitAvailabilityRequest(text)).toBe(false),
);
it('retains polite explicit status commands', () => {
  expect(explicitAvailabilityRequest('Could you put my shirt in the laundry?')).toBe(true);
});
it.each(['the mentioned piece dirty', 'the mentioned piece to laundry', 'the mentioned piece ready to wear'])(
  'understands concise status requests about an explicitly mentioned piece: %s', text => expect(explicitAvailabilityRequest(text)).toBe(true),
);
it.each(["don't suggest an outfit", 'do not recommend me an outfit', 'never dress me for work', 'if I ask what should I wear, what happens?'])(
  'does not force a negated or hypothetical outfit request: %s', text => expect(explicitOutfitRequest(text)).toBe(false),
);
it.each(['same but more casual, skip weather', 'make it more formal', 'something less dressy'])(
  'recognizes an explicit style adjustment: %s', text => expect(explicitOutfitAdjustment(text)).toBe(true),
);
it.each(['what is the weather?', 'same but mark my shirt dirty', 'make it more casual and delete my shirt', 'I like casual clothes'])(
  'does not force an adjustment from a new task or a general statement: %s', text => expect(explicitOutfitAdjustment(text)).toBe(false),
);
it.each([
  ["it's avaliable now", 'AVAILABLE'], ['the mentioned piece is available now', 'AVAILABLE'],
  ['the mentioned piece is avialable now', 'AVAILABLE'], ['the mentioned piece is availble', 'AVAILABLE'],
  ['the mentioned piece is ready', 'AVAILABLE'], ['the mentioned piece is clean and ready to wear again', 'AVAILABLE'],
  ['the mentioned piece is washed', 'AVAILABLE'], ['the mentioned piece is dirty', 'LAUNDRY'],
  ['put the mentioned piece in the wash', 'LAUNDRY'], ['the mentioned piece is not available', 'UNAVAILABLE'],
  ['the mentioned piece is unavaliable now', 'UNAVAILABLE'], ["it isn't ready", 'UNAVAILABLE'],
  ["it's not clean", 'LAUNDRY'],
])('interprets status meaning consistently across wording/spelling: %s', (text, expected) => {
  expect(explicitAvailabilityRequest(text)).toBe(true); expect(explicitAvailabilityStatus(text)).toBe(expected);
});
it.each(['just use whatever is avaliable', 'is it avaliable?', "don't mark it available", 'if it is available', 'maybe it is ready', 'it is available tomorrow', 'it is clean and dirty', 'it is not unavailable', 'it is dirty but I washed it'])(
  'does not bind an uncertain, mixed, conditional, negated or preference statement to a status: %s', text => expect(explicitAvailabilityStatus(text)).toBeNull(),
);
it('normalizes meaning without requiring the user to type a particular keyword', () => {
  expect(normalizeChatIntent("It’s AVALIABLE now")).toBe('it is available now');
});
it.each(['can i get the outfit for gym tomorrow?', 'can i get beach outfit for tomorrow?', 'can i get a winter outfit?', 'could I have a look for dinner?'])(
  'recognizes the reported natural outfit requests: %s', input => expect(explicitOutfitRequest(input)).toBe(true),
);
