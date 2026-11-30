import { describe, expect, it, vi } from 'vitest';
import { InferenceSource } from 'firebase/ai';
import { createOutfitService, selectOutfitGarments, type OutfitClient } from '../../src/ai/outfitRecommendations.js';
import { emptyPersonalProfile, type Garment, type WardrobeRepositoryV1, type WearHistoryEntry } from '../../src/domain/index.js';
import { garment, ids, activeWear } from '../contracts/fixtures.js';

const top = () => garment(ids.top, 'TOP');
const bottom = () => garment(ids.bottom, 'BOTTOM');
const valid = () => ({ kind: 'OUTFITS', outfits: [{ garmentIds: [ids.top, ids.bottom], reason: 'A simple casual combination.' }] });
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
function setup() {
  let records: readonly Garment[] = [top(), bottom()];
  const list = vi.fn(async () => ({ ok: true as const, value: records }));
  const history = vi.fn(async () => ({ ok: true as const, value: [] as WearHistoryEntry[] }));
  const repository = { listGarments: list, listWearHistory: history, getPreferences: vi.fn(async () => ({ ok: true, value: null })) } as unknown as WardrobeRepositoryV1;
  const generate = vi.fn<OutfitClient['generate']>(async () => ({ response: { inferenceSource: InferenceSource.ON_DEVICE,
    text: () => JSON.stringify(valid()) } }));
  const prepare = vi.fn<OutfitClient['prepare']>(async () => {});
  const factory = vi.fn(() => ({ generate, prepare }));
  const service = createOutfitService(factory, { preparationTimeoutMs: 80, inferenceTimeoutMs: 80 });
  const signal = new AbortController().signal;
  const run = (input = {}) => service.recommend({ request: { occasion: 'Dinner' }, repository, signal, ...input });
  const ready = () => service.prepare({ signal });
  return { service, repository, factory, generate, prepare, signal, run, ready, list, history,
    replace(value: readonly Garment[]) { records = value; } };
}

describe('on-device outfit inference with controlled transports', () => {
  it('uses the saved weighted profile and ranks valid alternatives without retaining body data in proposals', async () => {
    const t = setup();
    const blue = top(); blue.tags = { ...blue.tags, colors: ['blue'] };
    const red = garment(ids.dress, 'TOP'); red.tags = { ...red.tags, colors: ['red'] };
    t.replace([red, bottom(), blue]);
    const personalProfile = { ...emptyPersonalProfile(), nickname: 'PRIVATE_NICKNAME', gender: 'Non-binary', heightCm: 170,
      weightKg: 65, skinTone: 'tan' as const, favoriteColors: ['blue'], favoriteStyles: ['casual'] };
    t.repository.getPreferences = vi.fn<WardrobeRepositoryV1['getPreferences']>(async () => ({ ok: true, value: { schemaVersion: 1, id: 'preferences', revision: 1,
      aiMode: 'LOCAL_ONLY', stylePreferences: '', personalProfile, updatedAt: new Date().toISOString() } }));
    t.generate.mockResolvedValue({ response: { inferenceSource: 'on_device', text: () => JSON.stringify({ kind: 'OUTFITS', outfits: [
      { garmentIds: [ids.dress, ids.bottom], reason: 'Red alternative.' },
      { garmentIds: [ids.top, ids.bottom], reason: 'Blue alternative.' },
    ] }) } });
    await t.ready();
    const result = await t.run();
    expect(result).toMatchObject({ ok: true, value: { output: { kind: 'OUTFITS', proposals: [{ items: [{ garmentId: ids.top }, { garmentId: ids.bottom }] }, { items: [{ garmentId: ids.dress }, { garmentId: ids.bottom }] }] } } });
    const text = (t.generate.mock.calls[0][0].contents[0].parts[0] as { text: string }).text;
    const data = JSON.parse(text.split('\n\n').at(-1)!);
    expect(Object.keys(data.personalization)).toHaveLength(6);
    expect(data.personalization.height).toMatchObject({ value: 170, unit: 'cm', importance: .05 });
    expect(text).not.toContain('PRIVATE_NICKNAME');
    expect(JSON.stringify(result)).not.toContain('heightCm');
    expect(JSON.stringify(result)).not.toContain('weightKg');
    const explicit = await t.run({ request: { occasion: 'Dinner', preferences: 'red first' } });
    expect(explicit).toMatchObject({ ok: true, value: { output: { proposals: [{ items: [{ garmentId: ids.dress }, { garmentId: ids.bottom }] }, { items: [{ garmentId: ids.top }, { garmentId: ids.bottom }] }] } } });
  });
  it('stops before inference if saved preferences cannot be read', async () => {
    const t = setup(); t.repository.getPreferences = vi.fn<WardrobeRepositoryV1['getPreferences']>(async () => ({ ok: false, error: { code: 'STORAGE_UNAVAILABLE' } }));
    await t.ready(); expect(await t.run()).toMatchObject({ ok: false, error: { code: 'STORAGE_UNAVAILABLE' } });
    expect(t.generate).not.toHaveBeenCalled();
  });
  it('rejects a late outfit if the saved profile changed during inference', async () => {
    const t = setup();
    const preferences = { schemaVersion: 1 as const, id: 'preferences' as const, revision: 1,
      aiMode: 'LOCAL_ONLY' as const, stylePreferences: '', personalProfile: { ...emptyPersonalProfile(), favoriteColors: ['blue'] }, updatedAt: new Date().toISOString() };
    t.repository.getPreferences = vi.fn<WardrobeRepositoryV1['getPreferences']>()
      .mockResolvedValueOnce({ ok: true, value: preferences })
      .mockResolvedValueOnce({ ok: true, value: { ...preferences, revision: 2, personalProfile: emptyPersonalProfile() } });
    await t.ready();
    expect(await t.run()).toMatchObject({ ok: false, error: { code: 'STALE_PROFILE' } });
  });
  it('is lazy and needs explicit preparation before any model request', async () => {
    const t = setup();
    expect(t.factory).not.toHaveBeenCalled();
    expect(await t.run()).toMatchObject({ ok: false, error: { code: 'NOT_READY' } });
    expect(t.generate).not.toHaveBeenCalled();
    expect(await t.ready()).toEqual({ ok: true, value: undefined });
    const result = await t.run();
    expect(result).toMatchObject({ ok: true, value: { inferenceSource: 'on_device', considered: 2,
      output: { kind: 'OUTFITS', proposals: [{ items: [{ garmentId: ids.top, revision: 1 }, { garmentId: ids.bottom, revision: 1 }] }] } } });
    expect(t.list).toHaveBeenCalledTimes(2);
    expect(t.generate.mock.calls[0][2]).toEqual([ids.top, ids.bottom]);
  });
  it('resolves category slots from short references onto the original UUIDs and revisions', async () => {
    const t = setup(); await t.ready();
    t.generate.mockResolvedValue({response:{inferenceSource:'on_device',text:()=>JSON.stringify({kind:'OUTFITS',outfits:[{top:'G1',bottom:'G2',reason:'A casual pairing.'}]})}});
    expect(await t.run()).toMatchObject({ok:true,value:{output:{kind:'OUTFITS',proposals:[{items:[{garmentId:ids.top,revision:1},{garmentId:ids.bottom,revision:1}]}]}}});
    const prompt = (t.generate.mock.calls[0][0].contents[0].parts[0] as {text:string}).text;
    expect(prompt).not.toContain(ids.top); expect(prompt).not.toContain(ids.bottom);
    expect(prompt).toContain('G1');
    const constraint = t.generate.mock.calls[0][3] as {anyOf:{properties:{outfits?:{items:{anyOf:{required:string[]}[]}}}}[]};
    expect(constraint.anyOf[0].properties.outfits!.items.anyOf[0].required).toEqual(['top','bottom','reason']);
  });
  it('supplies sourced design guidance and real feedback to the production inference prompt without adding garment facts', async () => {
    const t = setup();
    t.replace([{ ...top(), tags: { ...top().tags, colors: ['navy'], pattern: 'striped' } }, { ...bottom(), tags: { ...bottom().tags, colors: ['cream'] } }]);
    const wear = activeWear([top(), bottom()]);
    t.history.mockResolvedValue({ ok: true, value: [{ wear, rating: { schemaVersion: 1, id: crypto.randomUUID(), wearRecordId: wear.id,
      score: 4, comment: 'PRIVATE_FEEDBACK', createdAt: wear.startedAt, updatedAt: wear.startedAt } }] });
    await t.ready(); expect(await t.run()).toMatchObject({ ok: true });
    const text = (t.generate.mock.calls[0][0].contents[0].parts[0] as { text: string }).text;
    const data = JSON.parse(text.split('\n\n').at(-1)!);
    expect(data.stylingKnowledge.principles.map((principle: { id: string }) => principle.id)).toEqual(expect.arrayContaining(['color-relationships', 'pattern-and-rhythm', 'feedback-and-rotation']));
    expect(data.ratings[0]).toMatchObject({ score: 4, garmentIds: ['G1', 'G2'] });
    expect(Object.keys(data.availableGarments[0].tags).sort()).toEqual(['category', 'colors', 'occasionHints', 'pattern', 'styles']);
    expect(text).not.toContain('PRIVATE_FEEDBACK'); expect(text).not.toContain('photoId');
  });
  it.each([
    {top:'G1',reason:'Missing bottom'}, {top:'G1',bottom:'G1',reason:'Same piece'},
    {top:'G1',bottom:'G99',reason:'Unknown reference'}, {onePiece:'G1',reason:'Wrong category'},
    {top:'G1',bottom:'G2',shoes:'G1',reason:'Wrong accessory category'},
  ])('rejects incomplete or wrong-category slot selections (case %#)', async outfit => {
    const t=setup();await t.ready();t.generate.mockResolvedValue({response:{inferenceSource:'on_device',text:()=>JSON.stringify({kind:'OUTFITS',outfits:[outfit]})}});
    expect(await t.run()).toMatchObject({ok:false,error:{code:'INVALID_RESPONSE'}});
  });
  it('accepts a one-piece and real optional pieces without allowing category duplication', async () => {
    const t=setup();t.replace([garment(ids.dress,'ONE_PIECE'),garment(ids.top,'SHOES'),garment(ids.bottom,'LAYER')]);await t.ready();
    t.generate.mockResolvedValue({response:{inferenceSource:'on_device',text:()=>JSON.stringify({kind:'OUTFITS',outfits:[{onePiece:'G1',shoes:'G2',layer:'G3',reason:'A complete look.'}]})}});
    expect(await t.run()).toMatchObject({ok:true,value:{output:{kind:'OUTFITS',proposals:[{items:[{garmentId:ids.dress},{garmentId:ids.top},{garmentId:ids.bottom}]}]}}});
  });

  it('projects only bounded reviewed metadata, history IDs and scores; no photos or comments', async () => {
    const t = setup();
    const available = [top(), bottom(), ...Array.from({ length: 30 }, () => garment(crypto.randomUUID(), 'ACCESSORY'))];
    t.replace([...available, { ...garment(ids.dress, 'ONE_PIECE'), availability: 'LAUNDRY' }]);
    const wear = activeWear([top(), bottom()]);
    t.history.mockResolvedValue({ ok: true, value: Array.from({ length: 12 }, () => ({ wear,
      rating: { id: crypto.randomUUID(), schemaVersion: 1, wearRecordId: wear.id, score: 5,
        comment: 'PRIVATE_COMMENT', createdAt: wear.startedAt, updatedAt: wear.startedAt } })) });
    await t.ready();
    const result = await t.run({ request: { occasion: 'Dinner', preferences: 'Prefer neutral colors.' } });
    expect(result).toMatchObject({ ok: true, value: { considered: 24, totalAvailable: 32 } });
    const prompt = (t.generate.mock.calls[0][0].contents[0].parts[0] as { text: string }).text;
    const payload = JSON.parse(prompt.split('\n\n').at(-1)!);
    expect(payload.availableGarments).toHaveLength(24);
    expect(payload.recentWear).toHaveLength(8); expect(payload.ratings).toHaveLength(8);
    expect(Object.keys(payload.availableGarments[0]).sort()).toEqual(['id', 'label', 'revision', 'tags']);
    for (const forbidden of ['photoId', 'blob', 'PRIVATE_COMMENT', ids.dress, 'reviewedAt']) expect(prompt).not.toContain(forbidden);
  });

  it('keeps a complete outfit in the subset even after many accessories', () => {
    const selected = selectOutfitGarments([...Array.from({ length: 30 }, () => garment(crypto.randomUUID(), 'ACCESSORY')), top(), bottom()]);
    expect(selected).toHaveLength(24);
    expect(selected.some(item => item.id === ids.top)).toBe(true);
    expect(selected.some(item => item.id === ids.bottom)).toBe(true);
  });
  it('keeps an available pair of shoes in the bounded subset, even after many accessories', () => {
    const shoes = garment(crypto.randomUUID(), 'SHOES');
    const selected = selectOutfitGarments([...Array.from({ length: 30 }, () => garment(crypto.randomUUID(), 'ACCESSORY')), top(), bottom(), shoes]);
    expect(selected).toHaveLength(24); expect(selected).toContainEqual(shoes);
  });
  it('requires a real chosen pair of shoes for both category-slot and legacy UUID responses', async () => {
    const t = setup(); const shoes = garment(ids.dress, 'SHOES'); t.replace([top(), bottom(), shoes]); await t.ready();
    for (const output of [valid(), { kind: 'OUTFITS', outfits: [{ top: 'G1', bottom: 'G2', reason: 'No shoes' }] }, { kind: 'OUTFITS', outfits: [{ top: 'G1', bottom: 'G2', shoes: null, reason: 'No shoes' }] }]) {
      t.generate.mockResolvedValue({ response: { inferenceSource: 'on_device', text: () => JSON.stringify(output) } });
      expect(await t.run()).toMatchObject({ ok: false, error: { code: 'INVALID_RESPONSE' } });
    }
    t.generate.mockResolvedValue({ response: { inferenceSource: 'on_device', text: () => JSON.stringify({ kind: 'OUTFITS', outfits: [{ top: 'G1', bottom: 'G2', shoes: 'G3', reason: 'Includes selected shoes' }] }) } });
    expect(await t.run()).toMatchObject({ ok: true });
    const constraint = t.generate.mock.calls[0][3] as { anyOf: { properties: { outfits: { items: { anyOf: { required: string[] }[] } } } }[] };
    expect(constraint.anyOf[0].properties.outfits.items.anyOf[0].required).toContain('shoes');
  });
  it('requires an outfit after an answered clarification and refuses another clarification at runtime', async () => {
    const t = setup(); await t.ready();
    t.generate.mockResolvedValue({ response: { inferenceSource: 'on_device', text: () => JSON.stringify({ kind: 'CLARIFICATION', question: 'Any other pants preference?' }) } });
    expect(await t.run({ allowClarification: false })).toMatchObject({ ok: false, error: { code: 'INVALID_RESPONSE' } });
    const constraint = t.generate.mock.calls[0][3] as { anyOf: { properties: { kind: { const: string } } }[] };
    expect(constraint.anyOf.map(item => item.properties.kind.const)).toEqual(['OUTFITS']);
    expect((t.generate.mock.calls[0][0].contents[0].parts[0] as { text: string }).text).toContain('Return OUTFITS only');
    t.generate.mockResolvedValue({ response: { inferenceSource: 'on_device', text: () => JSON.stringify(valid()) } });
    expect(await t.run({ allowClarification: false })).toMatchObject({ ok: true });
  });
  it('rejects an avoidable graphic-tee/formal-bottom clash, allowing explicit mixed-style requests', async () => {
    const t = setup(); const tee = { ...top(), label: 'White graphic t-shirt' };
    const formal = { ...bottom(), label: 'Formal suit trousers' }; const jeans = { ...garment(ids.dress, 'BOTTOM'), label: 'Black casual jeans' };
    t.replace([tee, formal, jeans]); await t.ready();
    expect(await t.run()).toMatchObject({ ok: false, error: { code: 'INVALID_RESPONSE' } });
    expect(await t.run({ request: { occasion: 'Lunch', preferences: 'Try mixed styles' } })).toMatchObject({ ok: true });
  });

  it('rejects unavailable basics and invalid inputs before model inference', async () => {
    const t = setup(); await t.ready();
    for (const request of [{ occasion: ' ' }, { occasion: 'Dinner', preferences: 'x'.repeat(601) }, { occasion: 'Dinner', temperatureC: NaN }]) {
      expect(await t.run({ request })).toMatchObject({ ok: false, error: { code: 'INVALID_INPUT' } });
    }
    t.replace([top(), { ...bottom(), availability: 'LAUNDRY' }]);
    expect(await t.run()).toMatchObject({ ok: false, error: { code: 'NO_OUTFIT' } });
    expect(t.generate).not.toHaveBeenCalled();
  });

  it.each([undefined, 'unknown', InferenceSource.IN_CLOUD])('rejects unverified/local-mismatched source %s', async source => {
    const t = setup(); await t.ready();
    t.generate.mockResolvedValue({ response: { inferenceSource: source, text: () => JSON.stringify(valid()) } });
    expect(await t.run()).toMatchObject({ ok: false, error: { code: 'UNVERIFIED_SOURCE' } });
  });

  it.each([
    'not JSON', '{}', 'x'.repeat(16_385),
    JSON.stringify({ kind: 'OUTFITS', outfits: [{ garmentIds: [ids.top], reason: 'Incomplete' }] }),
    JSON.stringify({ kind: 'OUTFITS', outfits: [{ garmentIds: [ids.top, ids.bottom, ids.top], reason: 'Duplicate' }] }),
    JSON.stringify({ kind: 'OUTFITS', outfits: [{ garmentIds: [ids.top, ids.dress], reason: 'Invented' }] }),
    JSON.stringify({ ...valid(), secret: 'extra' }),
  ])('rejects malformed, invented, duplicate or incomplete output (case %#)', async text => {
    const t = setup(); await t.ready();
    t.generate.mockResolvedValue({ response: { inferenceSource: 'on_device', text: () => text } });
    expect(await t.run()).toMatchObject({ ok: false, error: { code: 'INVALID_RESPONSE' } });
  });

  it('rejects an existing wardrobe ID outside the supplied subset', async () => {
    const t = setup(); await t.ready();
    const extras = Array.from({ length: 25 }, () => garment(crypto.randomUUID(), 'ACCESSORY'));
    t.replace([top(), bottom(), ...extras]);
    t.generate.mockResolvedValue({ response: { inferenceSource: 'on_device', text: () => JSON.stringify({
      kind: 'OUTFITS', outfits: [{ garmentIds: [ids.top, ids.bottom, extras.at(-1)!.id], reason: 'Outside subset' }],
    }) } });
    expect(await t.run()).toMatchObject({ ok: false, error: { code: 'INVALID_RESPONSE' } });
  });

  it.each(['edit', 'delete', 'laundry'])('rejects a wardrobe %s during inference without refreshing revisions', async kind => {
    const t = setup(); await t.ready();
    t.generate.mockImplementation(async () => {
      t.replace(kind === 'delete' ? [top()] : [top(), { ...bottom(), revision: 2,
        availability: kind === 'laundry' ? 'LAUNDRY' : 'AVAILABLE' }]);
      return { response: { inferenceSource: 'on_device', text: () => JSON.stringify(valid()) } };
    });
    expect(await t.run()).toMatchObject({ ok: false, error: { code: 'STALE_WARDROBE' } });
  });

  it('accepts a verified clarification and still rejects it after deletion', async () => {
    const t = setup(); await t.ready();
    t.generate.mockResolvedValue({ response: { inferenceSource: 'on_device', text: () => JSON.stringify({ kind: 'CLARIFICATION', question: 'Is this dinner casual?' }) } });
    expect(await t.run()).toMatchObject({ ok: true, value: { output: { kind: 'CLARIFICATION' } } });
    t.generate.mockImplementation(async () => { t.replace([]); return { response: { inferenceSource: 'on_device', text: () => JSON.stringify({ kind: 'CLARIFICATION', question: 'Casual?' }) } }; });
    expect(await t.run()).toMatchObject({ ok: false, error: { code: 'STALE_WARDROBE' } });
  });

  it('discards cancelled and timed-out inference even if the transport ignores abort', async () => {
    const t = setup(); await t.ready();
    const transport = deferred<Awaited<ReturnType<OutfitClient['generate']>>>();
    t.generate.mockReturnValue(transport.promise);
    const controller = new AbortController();
    const pending = t.run({ signal: controller.signal });
    await vi.waitFor(() => expect(t.generate).toHaveBeenCalled());
    controller.abort();
    expect(await pending).toMatchObject({ ok: false, error: { code: 'CANCELLED' } });
    expect(await t.run()).toMatchObject({ ok: false, error: { code: 'TIMEOUT' } });
    transport.resolve({ response: { inferenceSource: 'on_device', text: () => JSON.stringify(valid()) } });
    await Promise.resolve();
    expect(t.list).toHaveBeenCalledTimes(2); // No late post-inference reread.
  });

  it('ignores late preparation and progress after cancel, allowing a fresh preparation', async () => {
    const t = setup(); const old = deferred<void>();
    t.prepare.mockReturnValueOnce(old.promise);
    const controller = new AbortController(); const progress = vi.fn();
    const pending = t.service.prepare({ signal: controller.signal, onProgress: progress });
    controller.abort();
    expect(await pending).toMatchObject({ ok: false, error: { code: 'CANCELLED' } });
    t.prepare.mock.calls[0][0]?.(0.5); old.resolve();
    await Promise.resolve();
    expect(progress).not.toHaveBeenCalled();
    expect(await t.run()).toMatchObject({ ok: false, error: { code: 'NOT_READY' } });
    expect(await t.ready()).toMatchObject({ ok: true });
  });

  it('turns transport errors into safe messages without leaking private details', async () => {
    const t = setup(); await t.ready();
    t.generate.mockRejectedValue(new Error('PRIVATE_MODEL_OR_PROVIDER_TEXT'));
    const result = await t.run();
    expect(result).toMatchObject({ ok: false, error: { code: 'INFERENCE_FAILED' } });
    expect(JSON.stringify(result)).not.toContain('PRIVATE_MODEL_OR_PROVIDER_TEXT');
  });
});

it('enforces the three-suggestion cap and collapses repeated combinations',async()=>{
  const t=setup();await t.ready();
  t.generate.mockResolvedValue({response:{inferenceSource:'on_device',text:()=>JSON.stringify({kind:'OUTFITS',outfits:Array.from({length:4},()=>valid().outfits[0])})}});
  expect(await t.run()).toMatchObject({ok:false,error:{code:'INVALID_RESPONSE'}});
  t.generate.mockResolvedValue({response:{inferenceSource:'on_device',text:()=>JSON.stringify({kind:'OUTFITS',outfits:Array.from({length:3},()=>valid().outfits[0])})}});
  const result=await t.run();expect(result.ok && result.value.output.kind==='OUTFITS' && result.value.output.proposals.length).toBe(1);
});
it('explains unsuitable gym footwear before inference instead of suggesting flip-flops',async()=>{
  const t=setup();await t.ready();t.replace([top(),bottom(),{...garment(crypto.randomUUID(),'SHOES'),label:'Black and grey flip flops'}]);
  expect(await t.run({request:{occasion:'Gym workout'}})).toMatchObject({ok:false,error:{code:'NO_SUITABLE_SHOES'}});
  expect(t.generate).not.toHaveBeenCalled();
});

it.each(['uuid', 'slots'])('rejects a model substitution of the owner’s required top through %s output', async format => {
  const t = setup(); await t.ready();
  const chosen = { ...top(), label: 'White graphic t-shirt' }, other = { ...garment(ids.dress, 'TOP'), label: 'Navy tee' };
  t.replace([other, bottom(), chosen]);
  const request = { occasion: 'Working out', requiredGarmentIds: [chosen.id] };
  t.generate.mockImplementation(async () => ({ response: { inferenceSource: 'on_device', text: () => JSON.stringify({ kind: 'OUTFITS', outfits: [format === 'uuid'
    ? { garmentIds: [other.id, ids.bottom], reason: 'Casual look.' }
    : { top: 'G99', bottom: 'G1', reason: 'Casual look.' }] }) } }));
  expect(await t.run({ request })).toMatchObject({ ok: false, error: { code: 'INVALID_RESPONSE' } });
});

it('binds the required piece into the grammar and short-reference request, then validates every alternative', async () => {
  const t = setup(); await t.ready();
  const chosen = { ...top(), label: 'White graphic t-shirt' };
  t.replace([chosen, bottom(), garment(ids.dress, 'ONE_PIECE')]);
  const request = { occasion: 'Working out', requiredGarmentIds: [chosen.id] };
  const result = await t.run({ request });
  expect(result).toMatchObject({ ok: true, value: { output: { proposals: [{ request: { requiredGarmentIds: [chosen.id] } }] } } });
  const payload = JSON.parse((t.generate.mock.calls[0][0].contents[0].parts[0] as { text: string }).text.split('\n\n').at(-1)!);
  expect(payload.request.requiredGarmentIds).toEqual(['G1']);
  expect(payload.availableGarments.some((item: { tags: { category: string } }) => item.tags.category === 'ONE_PIECE')).toBe(false);
  const constraint = t.generate.mock.calls[0][3] as { anyOf: { properties: { outfits: { items: { anyOf: { properties: { top: { enum: string[] } } }[] } } } }[] };
  expect(constraint.anyOf[0].properties.outfits.items.anyOf[0].properties.top.enum).toEqual(['G1']);
});

it.each(['LAUNDRY', 'WEARING', 'UNAVAILABLE', 'deleted', 'conflict', 'two tops'])('reports required-piece %s before inference without substituting another top', async state => {
  const t = setup(); await t.ready();
  const chosen = { ...top(), label: state === 'conflict' ? 'Formal button-up shirt' : 'White graphic t-shirt' };
  if (['LAUNDRY', 'WEARING', 'UNAVAILABLE'].includes(state)) chosen.availability = state as typeof chosen.availability;
  t.replace([...(state === 'deleted' ? [] : [chosen]), bottom(), garment(ids.dress, 'TOP')]);
  const result = await t.run({ request: { occasion: 'Working out', requiredGarmentIds: state === 'two tops' ? [chosen.id, ids.dress] : [chosen.id] } });
  expect(result).toMatchObject({ ok: false, error: { code: ['conflict', 'two tops'].includes(state) ? 'REQUIRED_PIECE_CONFLICT' : 'REQUIRED_PIECE_UNAVAILABLE' } });
  expect(t.generate).not.toHaveBeenCalled();
});

it('rejects a cold-weather outfit without the required owned layer, including legacy UUID responses',async()=>{
  const t=setup(); const jacket={...garment(crypto.randomUUID(),'LAYER'),label:'Insulated winter jacket'},shoes=garment(crypto.randomUUID(),'SHOES');
  t.replace([top(),bottom(),shoes,jacket]); await t.ready();
  const request={occasion:'Tomorrow',temperatureC:7};
  t.generate.mockResolvedValue({response:{inferenceSource:'on_device',text:()=>JSON.stringify({kind:'OUTFITS',outfits:[{garmentIds:[ids.top,ids.bottom,shoes.id],reason:'Comfy'}]})}});
  expect(await t.run({request,allowClarification:false})).toMatchObject({ok:false,error:{code:'INVALID_RESPONSE'}});
  t.generate.mockResolvedValue({response:{inferenceSource:'on_device',text:()=>JSON.stringify({kind:'OUTFITS',outfits:[{garmentIds:[ids.top,ids.bottom,shoes.id,jacket.id],reason:'Layered separates.'}]})}});
  const result=await t.run({request,allowClarification:false});
  expect(result).toMatchObject({ok:true,value:{output:{kind:'OUTFITS',proposals:[{reason:expect.stringContaining('7°C')}]}}});
});
it.each([
  {occasion:'Winter outfit',temperatureC:29},
  {occasion:'Tomorrow',temperatureC:7},
  {occasion:'Dinner with my business partner'},
])('reports a context or wardrobe gap before inference instead of fabricating suitability: %j',async request=>{
  const t=setup();t.replace([{...top(),label:'White T-shirt'},{...bottom(),label:'Grey shorts'}]);await t.ready();
  expect(await t.run({request,allowClarification:false})).toMatchObject({ok:false,error:{code:'UNSUITABLE_CONTEXT'}});
  expect(t.generate).not.toHaveBeenCalled();
});

it('accepts only the athletic demo combination for a workout and rejects the screenshot combinations', async () => {
  const { DEMO_WARDROBE_ITEMS } = await import('../../src/features/wardrobe/demoWardrobe.js');
  const records = DEMO_WARDROBE_ITEMS.map(item => ({ ...garment(crypto.randomUUID(), item.tags.category), label: item.label, tags: item.tags }));
  const id = (label: string) => records.find(item => item.label === label)!.id;
  const t = setup(); t.replace(records); await t.ready();
  const request = { occasion: 'Gym workout', temperatureC: 28 };
  for (const labels of [
    ['White Cotton Crew-Neck Tee', 'UNIQLO Beige Slim Chino Pants', 'Converse White Jack Purcell Sneakers'],
    ['UNIQLO White Linen Shirt', 'UNIQLO Black Slim Chino Pants', 'Brown Lace-Up Hiking Boots'],
  ]) {
    t.generate.mockResolvedValueOnce({ response: { inferenceSource: 'on_device', text: () => JSON.stringify({ kind: 'OUTFITS', outfits: [{ garmentIds: labels.map(id), reason: 'For a workout.' }] }) } });
    expect(await t.run({ request })).toMatchObject({ ok: false, error: { code: 'INVALID_RESPONSE' } });
  }
  const labels = ['UNIQLO Black DRY-EX Running Tee', 'Black Athletic Running Shorts', 'Nike Free Blue Running Shoes'];
  t.generate.mockResolvedValueOnce({ response: { inferenceSource: 'on_device', text: () => JSON.stringify({ kind: 'OUTFITS', outfits: [{ garmentIds: labels.map(id), reason: 'Exercise outfit.' }] }) } });
  const result = await t.run({ request });
  expect(result).toMatchObject({ ok: true, value: { output: { kind: 'OUTFITS', proposals: [{ items: labels.map(label => ({ garmentId: id(label), revision: 1 })) }] } } });
});
