import { describe, expect, it, vi } from 'vitest';
import { createChatAgent } from '../../src/ai/chatAgent.js';
import type { OutfitClient } from '../../src/ai/outfitRecommendations.js';
import { garment, ids } from '../contracts/fixtures.js';

function setup(output: unknown = { action: 'AVAILABILITY', garmentId: ids.top, status: 'LAUNDRY' }, source = 'on_device') {
  const generate = vi.fn<OutfitClient['generate']>(async (_request, _options, _ids, constraint) => ({ response: { inferenceSource: source,
    text: () => JSON.stringify(constraint && 'enum' in constraint ? (output as {action:string}).action : output) } }));
  const factory = vi.fn(() => ({ prepare: async () => {}, generate }));
  const agent = createChatAgent(factory, 100);
  const input = { turns: [{ role: 'user' as const, text: 'Put my top in the laundry' }],
    garments: [garment(ids.top, 'TOP')], context: { town: null, pending: null, selectedGarmentId: null }, signal: new AbortController().signal };
  return { agent, input, generate, factory };
}
describe('local chat action planner', () => {
  it.each([
    [{ action: 'WEAR_OUTFIT', outfitNumber: null }, "I'll wear this"],
    [{ action: 'WEAR_OUTFIT', outfitNumber: 2 }, 'I will go with outfit 2'],
    [{ action: 'FINISH_WEAR' }, "I'm done wearing this"],
  ])('plans a wear review without inventing proposal or wear IDs: %j', async (action, message) => {
    const t = setup(action); await t.agent.prepare(t.input.signal);
    expect(await t.agent.plan({ ...t.input, turns: [{ role: 'user', text: message }],
      context: { ...t.input.context, suggestedOutfitCount: 2, activeWearCount: 1 } })).toMatchObject({ ok: true, value: { action } });
    const prompt = (t.generate.mock.calls[0][0].contents[0].parts[0] as { text: string }).text;
    expect(prompt).toContain('WEAR_OUTFIT'); expect(prompt).toContain('FINISH_WEAR');
  });
  it.each([
    { action: 'WEAR_OUTFIT', outfitNumber: 0 }, { action: 'WEAR_OUTFIT', outfitNumber: 4 },
    { action: 'WEAR_OUTFIT', outfitNumber: 1.5 }, { action: 'WEAR_OUTFIT', outfitNumber: 1, proposalId: ids.top },
    { action: 'FINISH_WEAR', wearRecordId: ids.top },
  ])('rejects out-of-range outfit choices and invented wear targets: %j', async action => {
    const t = setup(action); await t.agent.prepare(t.input.signal);
    expect(await t.agent.plan(t.input)).toMatchObject({ ok: false, error: { code: 'INVALID_RESPONSE' } });
  });
  it('does not replace a correctly classified finish request with a second-pass question', async () => {
    const t = setup({ action: 'FINISH_WEAR' }); await t.agent.prepare(t.input.signal);
    t.generate.mockImplementation(async (_request, _options, _ids, constraint) => ({ response: { inferenceSource: 'on_device',
      text: () => JSON.stringify(constraint && 'enum' in constraint ? 'FINISH_WEAR' : { action: 'REPLY', text: 'Which outfit?' }) } }));
    expect(await t.agent.plan(t.input)).toMatchObject({ ok: false, error: { code: 'INVALID_RESPONSE' } });
    const constraint = t.generate.mock.calls.at(-1)![3] as { anyOf: { properties: { action: { const: string } } }[] };
    expect(constraint.anyOf.map(branch => branch.properties.action.const)).toEqual(['FINISH_WEAR']);
  });
  it('binds an explicit wear phrase and ordinal to the SDK grammar and still requires verified inference', async () => {
    const t = setup({ action: 'WEAR_OUTFIT', outfitNumber: 1 }); await t.agent.prepare(t.input.signal);
    expect(await t.agent.plan({ ...t.input, turns: [{ role: 'user', text: "I'll wear the first outfit." }] })).toMatchObject({ ok: true, value: { action: { action: 'WEAR_OUTFIT', outfitNumber: 1 }, inferenceSource: 'on_device' } });
    expect(t.generate.mock.calls[0][3]).toEqual({ type: 'string', enum: ['WEAR_OUTFIT'] });
  });
  it('binds the reported initial request to the outfit grammar and rejects a classifier that ignores it', async () => {
    const t = setup({ action: 'REPLY', text: 'Could you clarify pants preferences?' }); await t.agent.prepare(t.input.signal);
    expect(await t.agent.plan({ ...t.input, turns: [{ role: 'user', text: 'Help me choose an outfit for today.' }] })).toMatchObject({ ok: false, error: { code: 'INVALID_RESPONSE' } });
    expect(t.generate.mock.calls[0][3]).toEqual({ type: 'string', enum: ['OUTFIT'] });
    expect(t.generate).toHaveBeenCalledTimes(1);
  });
  it('rejects an unrelated status plan for the reported available-pants answer before target extraction', async () => {
    const t = setup({ action: 'AVAILABILITY', garmentId: ids.top, status: 'AVAILABLE' }); await t.agent.prepare(t.input.signal);
    expect(await t.agent.plan({ ...t.input, turns: [{ role: 'user', text: 'just use the available pant' }] })).toMatchObject({ ok: false, error: { code: 'INVALID_RESPONSE' } });
    expect(t.generate).toHaveBeenCalledTimes(1);
  });
  it('cannot change existing sneakers when the owner explicitly names pants in a status request', async () => {
    const t = setup({ action: 'AVAILABILITY', garmentId: ids.top, status: 'AVAILABLE' }); await t.agent.prepare(t.input.signal);
    const result = await t.agent.plan({ ...t.input, turns: [{ role: 'user', text: 'My pants are clean now' }], garments: [garment(ids.top, 'SHOES'), garment(ids.bottom, 'BOTTOM')] });
    expect(result).toMatchObject({ ok: false, error: { code: 'INVALID_RESPONSE' } });
  });
  it('rejects a transport that ignores explicit wear intent or changes its chosen option', async () => {
    for (const output of [{ action: 'WEATHER', town: null, day: 'TODAY' }, { action: 'WEAR_OUTFIT', outfitNumber: 2 }]) {
      const t = setup(output); await t.agent.prepare(t.input.signal);
      expect(await t.agent.plan({ ...t.input, turns: [{ role: 'user', text: "I'll wear the first outfit." }] })).toMatchObject({ ok: false, error: { code: 'INVALID_RESPONSE' } });
    }
  });
  it('is lazy and binds a proposed change to the supplied revision without writing', async () => {
    const t = setup(); expect(t.factory).not.toHaveBeenCalled();
    expect(await t.agent.plan(t.input)).toMatchObject({ ok: false, error: { code: 'NOT_READY' } });
    await t.agent.prepare(t.input.signal);
    expect(await t.agent.plan(t.input)).toMatchObject({ ok: true, value: { target: { id: ids.top, revision: 1 }, inferenceSource: 'on_device' } });
  });
  it.each(['in_cloud', 'unknown'])('rejects source %s', async source => {
    const t = setup({ action: 'SHOW_WARDROBE' }, source); await t.agent.prepare(t.input.signal);
    expect(await t.agent.plan(t.input)).toMatchObject({ ok: false, error: { code: 'UNVERIFIED_SOURCE' } });
  });
  it.each([
    { action: 'DELETE', garmentId: ids.bottom }, { action: 'AVAILABILITY', garmentId: ids.top, status: 'WEARING' },
    { action: 'REPLY', text: 'Hello', extra: 'ignored?' }, { action: 'DO_ANYTHING', command: 'delete all' },
  ])('rejects invented targets or unsupported actions (case %#)', async output => {
    const t = setup(output); await t.agent.prepare(t.input.signal);
    expect(await t.agent.plan(t.input)).toMatchObject({ ok: false, error: { code: 'INVALID_RESPONSE' } });
  });
  it('includes selected piece in a bounded metadata-only context and excludes photos', async () => {
    const t = setup({ action: 'SHOW_WARDROBE' }); await t.agent.prepare(t.input.signal);
    const many = Array.from({ length: 30 }, () => garment(crypto.randomUUID(), 'TOP'));
    const chosen = many.at(-1)!;
    await t.agent.plan({ ...t.input, garments: many, context: { ...t.input.context, selectedGarmentId: chosen.id } });
    const text = (t.generate.mock.calls.at(-1)![0].contents[0].parts[0] as { text: string }).text;
    const data = JSON.parse(text.split('\n\n').at(-1)!);
    expect(data.wardrobe).toHaveLength(24); expect(data.wardrobe[0].id).toBe(chosen.id);
    expect(text).not.toContain('photoId'); expect(text).not.toContain('blob');
  });
  it('preserves pending context and returns weather/occasion as intent, not invented conditions', async () => {
    const t = setup({ action: 'OUTFIT', town: 'Bangkok', day: 'TOMORROW', occasion: 'Dinner', preferences: null, skipWeather: false });
    await t.agent.prepare(t.input.signal);
    expect(await t.agent.plan(t.input)).toMatchObject({ ok: true, value: { action: { action: 'OUTFIT', day: 'TOMORROW' } } });
  });
  it('includes an open outfit-preference question in routing while keeping explicit weather requests distinct', async () => {
    const t = setup({ action: 'WEATHER', town: 'Bangkok', day: 'TODAY' }); await t.agent.prepare(t.input.signal);
    await t.agent.plan({ ...t.input, turns: [{ role: 'user', text: 'What is the weather in Bangkok?' }], context: { ...t.input.context, awaitingOutfitClarification: true, lastOutfit: { occasion: 'Lunch' } } });
    const prompt = (t.generate.mock.calls[0][0].contents[0].parts[0] as { text: string }).text;
    expect(prompt).toContain('awaitingOutfitClarification'); expect(prompt).toContain('Lunch');
    expect(prompt).toContain('weather question always means WEATHER');
  });
  it('separates the latest weather question from an older outfit/skip-weather request', async () => {
    const t = setup({ action: 'WEATHER', town: 'Bangkok', day: 'TOMORROW' }); await t.agent.prepare(t.input.signal);
    await t.agent.plan({ ...t.input, turns: [
      { role: 'user', text: 'Choose an outfit. Skip weather.' }, { role: 'assistant', text: 'Here is an outfit.' },
      { role: 'user', text: 'What is the weather in Bangkok tomorrow?' },
    ] });
    const parts = t.generate.mock.calls.at(-1)![0].contents[0].parts as { text: string }[];
    const data = JSON.parse(parts[0].text.split('\n\n').at(-1)!);
    expect(data.currentMessage).toBe('What is the weather in Bangkok tomorrow?');
    expect(data.earlierConversation).toHaveLength(0);
    expect(parts[0].text).not.toContain('Choose an outfit. Skip weather.');
    expect(parts[1].text).not.toContain('Skip weather');
    expect(parts[1].text).toContain('What is the weather in Bangkok tomorrow?');
  });
  it('accepts an exact plain-text SDK enum route and still validates structured arguments', async () => {
    const t = setup({ action: 'WEATHER', town: 'Bangkok', day: 'TODAY' }); await t.agent.prepare(t.input.signal);
    const original = t.generate.getMockImplementation()!;
    t.generate.mockImplementation((request, options, ids, constraint) => constraint && 'enum' in constraint
      ? Promise.resolve({response:{inferenceSource:'on_device',text:()=> 'WEATHER'}})
      : original(request, options, ids, constraint));
    expect(await t.agent.plan(t.input)).toMatchObject({ok:true,value:{action:{action:'WEATHER',town:'Bangkok'}}});
  });
  it('treats model null placeholders as missing town/preferences, preserving ordinary names', async () => {
    const t = setup({ action: 'OUTFIT', town: 'null', day: 'TODAY', occasion: 'Lunch', preferences: ' NULL ', skipWeather: false });
    await t.agent.prepare(t.input.signal);
    expect(await t.agent.plan(t.input)).toMatchObject({ok:true,value:{action:{town:null,preferences:null}}});
    const named = setup({action:'WEATHER',town:'Nullarbor',day:'TODAY'}); await named.agent.prepare(named.input.signal);
    expect(await named.agent.plan(named.input)).toMatchObject({ok:true,value:{action:{town:'Nullarbor'}}});
  });
  it('keeps an explicitly extracted evening time and selected town in the action', async () => {
    const t=setup({action:'OUTFIT',occasion:'Casual hangout with a friend',town:null,day:'TODAY',time:'17:00',preferences:null,skipWeather:false});await t.agent.prepare(t.input.signal);
    expect(await t.agent.plan({...t.input,turns:[{role:'user',text:'what do i wear for casual hangout with my friend later this evening around 5pm'}],context:{...t.input.context,town:'Bangkok, Thailand'}})).toMatchObject({ok:true,value:{action:{time:'17:00',occasion:'Casual hangout with a friend'}}});
  });
  it('does not replay an older laundry instruction for a clean/ready follow-up', async () => {
    const t=setup({action:'AVAILABILITY',garmentId:ids.top,status:'AVAILABLE'});await t.agent.prepare(t.input.signal);
    await t.agent.plan({...t.input,context:{...t.input.context,selectedGarmentId:ids.top},turns:[{role:'user',text:'My top is in the laundry.'},{role:'assistant',text:'Top: in the laundry.'},{role:'user',text:'My top is clean and ready to wear again.'}]});
    const prompt=(t.generate.mock.calls.at(-1)![0].contents[0].parts[0] as {text:string}).text;
    const data=JSON.parse(prompt.split('\n\n').at(-1)!);
    expect(data.earlierConversation).toEqual([]);expect(data.context.selectedGarmentId).toBe(ids.top);
    expect(prompt).not.toContain('My top is in the laundry.');expect(prompt).toContain('AVAILABLE');
  });
  it('ignores a cancelled transport and never returns the late action', async () => {
    const t = setup(); await t.agent.prepare(t.input.signal);
    let resolve!: (value: Awaited<ReturnType<OutfitClient['generate']>>) => void;
    t.generate.mockImplementation((_request, _options, _ids, constraint) => constraint && 'enum' in constraint
      ? Promise.resolve({response:{inferenceSource:'on_device',text:()=>JSON.stringify('DELETE')}})
      : new Promise(done => { resolve = done; }));
    const controller = new AbortController(); const pending = t.agent.plan({ ...t.input, signal: controller.signal });
    await vi.waitFor(() => expect(resolve).toBeTypeOf('function')); controller.abort();
    expect(await pending).toMatchObject({ ok: false, error: { code: 'CANCELLED' } });
    resolve({ response: { inferenceSource: 'on_device', text: () => JSON.stringify({ action: 'DELETE', garmentId: ids.top }) } });
  });
});
