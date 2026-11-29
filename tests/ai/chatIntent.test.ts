import { expect, it } from 'vitest';
import { explicitAvailabilityRequest, explicitOutfitRequest } from '../../src/ai/chatIntent.js';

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
