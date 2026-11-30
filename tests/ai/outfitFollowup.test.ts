import { expect, it } from 'vitest';
import { continueOutfitFollowup, focusedOutfitRequest, pendingOutfitRequest } from '../../src/ai/outfitFollowup.js';
import { garment, ids } from '../contracts/fixtures.js';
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

it('keeps the screenshot’s exact graphic tee across the occasion clarification', () => {
  const tee = { ...garment(ids.top, 'TOP'), label: 'White graphic t-shirt' };
  const focus = focusedOutfitRequest('About my white graphic t-shirt: what kind of fashion i should try with that shirt', [], [tee], tee.id);
  expect(focus?.requiredGarmentIds).toEqual([tee.id]);
  const pending = pendingOutfitRequest([{ role: 'assistant', text: 'What is the occasion?', outfitFollowup: focus! }]);
  expect(continueOutfitFollowup('working  out', pending)).toMatchObject({ requiredGarmentIds: [tee.id], preferences: expect.stringContaining('working  out') });
});
it('uses the bound mention even with duplicate labels and a different selected piece', () => {
  const first = { ...garment(ids.top, 'TOP'), label: 'White tee' }, second = { ...first, id: ids.dress };
  const token = '@"White tee (2)"';
  expect(focusedOutfitRequest(`Style ${token}`, [{ token, garmentId: second.id }], [first, second], first.id)?.requiredGarmentIds).toEqual([second.id]);
  expect(focusedOutfitRequest('Style my White tee', [], [first, second])).toBeNull();
});
it.each(['Hello', 'Choose an outfit for the gym', 'Style an outfit without my White tee', "Don't use White tee in this outfit"])('does not turn stale selection or excluded pieces into a requirement: %s', text => {
  expect(focusedOutfitRequest(text, [], [{ ...garment(ids.top, 'TOP'), label: 'White tee' }], ids.top)).toBeNull();
});

it('recovers the screenshot winter clarification and keeps 5°C after walking', () => {
  const pending = pendingOutfitRequest([
    {role:'user',text:'I’m going out in winter, and it’s 5°C. What should I wear?'},
    {role:'assistant',text:'What are you planning to do?'},
  ]);
  expect(pending?.temperatureC).toBe(5);
  expect(continueOutfitFollowup('just for walking',pending)).toMatchObject({temperatureC:5,preferences:expect.stringContaining('walking')});
});
it('updates an explicit temperature in a follow-up and clears unrelated forecast context', () => {
  const pending = { ...request, temperatureC:5 };
  expect(continueOutfitFollowup('Actually it will be 10°C',pending)?.temperatureC).toBe(10);
});
it('clears a recovered clarification for a new weather question', () => {
  expect(pendingOutfitRequest([{role:'user',text:'What should I wear in winter at 5°C?'},{role:'assistant',text:'What activity?'},{role:'user',text:'What is the weather in Bangkok?'}])).toBeNull();
});
it('parses explicit temperature units without confusing time or garment counts', async () => {
  const {explicitTemperatureC,outfitRequestFromText}=await import('../../src/ai/outfitFollowup.js');
  for(const [text,value] of [['5°C',5],['−5 degrees Celsius',-5],['41°F',5],['12.5 celsius',12.5]] as const) expect(explicitTemperatureC(text)).toBe(value);
  expect(explicitTemperatureC('At 5pm, give me 3 outfits')).toBeUndefined();
  expect(outfitRequestFromText('What is the weather at 5°C?')).toBeNull();
});
it('leaves a town clarification with the location workflow rather than bypassing weather', () => {
  expect(pendingOutfitRequest([{role:'user',text:'What should I wear for a winter walk?'},{role:'assistant',text:'Which town will you be in? I can check the forecast for you.'},{role:'user',text:'Bangkok'}])).toBeNull();
});
