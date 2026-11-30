import { expect, it } from 'vitest';
import { continueOutfitFollowup, pendingOutfitRequest } from '../../src/ai/outfitFollowup.js';
const request = { occasion: 'Casual lunch', preferences: 'Keep it casual', time: '17:00' };
it.each(['no', 'No.', 'no preference', 'anything', 'you choose', "I don't mind", 'use what I have', "just use what's avaliable", "just use what's available", 'use whatever is available'])('continues the actual pending outfit for %s', answer => {
  const result = continueOutfitFollowup(answer, request);
  expect(result).toMatchObject({ occasion: 'Casual lunch', time: '17:00' });
  expect(result?.preferences).toContain('Keep it casual'); expect(result?.preferences).toContain('No additional clothing preferences');
  expect(request.preferences).toBe('Keep it casual');
});
it.each(['no', 'What is the weather in Bangkok?', 'delete my shirt', 'stop', 'new chat', 'no, wash that shirt', 'no rain today?'])('does not invent an outfit continuation without context or override a new topic: %s', text => {
  expect(continueOutfitFollowup(text)).toBe(null);
  if (text !== 'no') expect(continueOutfitFollowup(text, request)).toBe(null);
});
it('bounds preferences and preserves an existing forecast without fetching another one', () => {
  const result = continueOutfitFollowup('none', { ...request, preferences: 'x'.repeat(580) });
  expect(result?.preferences?.length).toBeLessThanOrEqual(600);
  expect(result?.preferences).toContain('do not ask for other pants styles.');
});

it.each(['just use the available pant', 'just use the avaliable pant', 'use the pants that are available', 'the pants that are clean', 'the blue ones', 'black trousers please', 'keep it casual', 'go with that one', 'I prefer the grey pants', 'use those trousers with the white shirt'])('keeps a natural preference answer in the active outfit task: %s', answer => {
  const result = continueOutfitFollowup(answer, request);
  expect(result).toMatchObject({ occasion: 'Casual lunch', time: '17:00' });
  expect(result?.preferences).toContain(answer);
  expect(result?.preferences).toContain('not a wardrobe-status change');
});
it.each(['my top is in the laundry', 'mark the trousers unavailable', 'are my sneakers available?', 'show my wardrobe', 'what is the weather?', 'rename my pants', 'choose an outfit for a wedding', 'cancel'])('lets an explicit new task leave the outfit follow-up: %s', text => {
  expect(continueOutfitFollowup(text, request)).toBe(null);
});
it('recovers an unfinished outfit even after the older app inserted an unrelated status response', () => {
  expect(pendingOutfitRequest([
    { role: 'user', text: 'Help me choose an outfit for today.' },
    { role: 'assistant', text: 'Could you clarify pants preferences?', outfitFollowup: request },
    { role: 'user', text: 'just use the available pant' },
    { role: 'assistant', text: 'White and black sneakers: ready to wear.' },
    { role: 'user', text: 'use the pants that are available' },
  ])).toEqual(request);
});
it.each(['my pants are dirty now', 'what is the weather?', 'choose an outfit for a wedding', 'cancel'])('clears the outstanding outfit question when the owner changes tasks: %s', text => {
  expect(pendingOutfitRequest([{ role: 'assistant', text: 'Which pants?', outfitFollowup: request }, { role: 'user', text }])).toBe(null);
});
it('clears the goal when an actual outfit is returned', () => {
  expect(pendingOutfitRequest([{ role: 'assistant', text: 'Which pants?', outfitFollowup: request }, { role: 'assistant', text: 'Here is an outfit.', outfits: { output: { kind: 'OUTFITS' } } }])).toBe(null);
});
it('keeps words inside a selected clothing name out of intent matching', () => {
  const mentions = [{token:'@"Clean shirt"',garmentId:'22222222-2222-4222-8222-222222222222'}];
  expect(continueOutfitFollowup('use @"Clean shirt"', request, mentions)?.occasion).toBe('Casual lunch');
  expect(continueOutfitFollowup('my shirt is dirty?', request)).toBeNull();
});
