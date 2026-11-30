import { describe, expect, it } from 'vitest';
import { explicitWearIntent } from '../../src/ai/wearIntent.js';
describe('explicit wear commands', () => {
  it.each([
    ["I'll wear the first outfit.", 1], ['I’ll go with option 2', 2], ['Wear this', null],
    ['I choose the third outfit', 3], ['Pick that outfit please', null],
  ])('recognizes an explicit acceptance without assuming an option: %s', (text, outfitNumber) => {
    expect(explicitWearIntent(text)).toEqual({ action: 'WEAR_OUTFIT', outfitNumber });
  });
  it.each(["I'm done wearing this outfit.", 'I am finished wearing my clothes', 'Finish wearing please'])('recognizes a finish review request: %s', text => {
    expect(explicitWearIntent(text)).toEqual({ action: 'FINISH_WEAR' });
  });
  it.each(["I won't wear this", "Don't wear this", 'Should I wear the first outfit?', 'What should I wear today?',
    "I'm done", 'I will wear this if it stops raining', 'Weather tomorrow', 'Wear outfit 4'])('leaves questions, ambiguity and negations with the planner: %s', text => {
    expect(explicitWearIntent(text)).toBe(null);
  });
});
