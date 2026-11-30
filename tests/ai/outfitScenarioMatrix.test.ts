import { describe, expect, it, vi } from 'vitest';
import { createOutfitService, type OutfitClient } from '../../src/ai/outfitRecommendations.js';
import { practicalCandidates, groundedOutfitReason } from '../../src/ai/outfitQuality.js';
import { DEMO_WARDROBE_ITEMS } from '../../src/features/wardrobe/demoWardrobe.js';
import type { Garment, WardrobeRepositoryV1, OutfitRequest } from '../../src/domain/index.js';
import { garment } from '../contracts/fixtures.js';

const catalogue = () => DEMO_WARDROBE_ITEMS.map(item => ({ ...garment(crypto.randomUUID(), item.tags.category), label: item.label, tags: item.tags }));
const scenarios = [
  { occasion: 'First date', temperatureC: 28, social: true },
  { occasion: 'First date at a restaurant', temperatureC: 20, social: true },
  { occasion: 'Date for coffee', temperatureC: 22, social: true },
  { occasion: 'Team dinner', temperatureC: 28, social: true },
  { occasion: 'Office interview', temperatureC: 22, social: true },
  { occasion: 'Brunch with friends', temperatureC: 28, social: true },
  { occasion: 'Black tie gala', temperatureC: 22, impossible: true },
  { occasion: 'Beach date', temperatureC: 30 },
  { occasion: 'Hiking date', temperatureC: 18, hiking: true },
  { occasion: 'Hiking', temperatureC: 12, hiking: true, cold: true },
  { occasion: 'Gym workout', temperatureC: 28, gym: true },
  { occasion: 'Morning running', temperatureC: 20, gym: true },
  { occasion: 'Winter dinner date', temperatureC: 5, cold: true, social: true },
  { occasion: 'Winter travel', temperatureC: 8, cold: true },
  { occasion: 'Summer everyday', temperatureC: 31 },
  { occasion: 'Autumn weekend', temperatureC: 16 },
] as const;

async function recommend(records: readonly Garment[], request: OutfitRequest, output?: object) {
  const generate = vi.fn<OutfitClient['generate']>(async (_prompt, _options, allowedIds) => {
    // Controlled transport deliberately ignores style: choose first available
    // category slots. Application constraints must prevent bad compositions.
    const eligible = records.filter(piece => allowedIds?.includes(piece.id));
    const picks = ['TOP', 'BOTTOM', 'SHOES', ...(request.temperatureC! <= 15 ? ['LAYER'] : [])].map(category => eligible.find(piece => piece.tags.category === category)).filter((p): p is Garment => !!p);
    return { response: { inferenceSource: 'on_device', text: () => JSON.stringify(output ?? { kind: 'OUTFITS', outfits: [{ garmentIds: picks.map(piece => piece.id), reason: 'Controlled transport fixture.' }] }) } };
  });
  const repository = {
    listGarments: async () => ({ ok: true, value: records }), getPreferences: async () => ({ ok: true, value: null }),
    listWearHistory: async () => ({ ok: true, value: [] }),
  } as unknown as WardrobeRepositoryV1;
  const service = createOutfitService(() => ({ prepare: async () => {}, generate }));
  const signal = new AbortController().signal;
  await service.prepare({ signal });
  return { result: await service.recommend({ request, repository, signal, allowClarification: false }), generate };
}

describe('occasion and wardrobe-state matrix with controlled inference', () => {
  for (const scenario of scenarios) {
    const variants = ['all ready', 'all laundry', 'bottoms laundry', 'shoes wearing', 'layers unavailable', 'only beach shoes', 'no footwear records'] as const;
    for (const variant of variants) it(`${scenario.occasion}: ${variant}`, async () => {
      let records = catalogue();
      for (const piece of records) {
        if (variant === 'all laundry' || (variant === 'bottoms laundry' && piece.tags.category === 'BOTTOM')) piece.availability = 'LAUNDRY';
        if (variant === 'shoes wearing' && piece.tags.category === 'SHOES') piece.availability = 'WEARING';
        if (variant === 'layers unavailable' && piece.tags.category === 'LAYER') piece.availability = 'UNAVAILABLE';
        if (variant === 'only beach shoes' && piece.tags.category === 'SHOES' && !/Flip-Flops/.test(piece.label)) piece.availability = 'LAUNDRY';
      }
      if (variant === 'no footwear records') records = records.filter(piece => piece.tags.category !== 'SHOES');
      const before = structuredClone(records);
      const { result, generate } = await recommend(records, { occasion: scenario.occasion, temperatureC: scenario.temperatureC });
      const impossible = 'impossible' in scenario || ['all laundry', 'bottoms laundry'].includes(variant) || (variant === 'layers unavailable' && 'cold' in scenario)
        || (variant === 'shoes wearing' && ('social' in scenario || 'gym' in scenario || 'hiking' in scenario || 'cold' in scenario))
        || (variant === 'only beach shoes' && ('social' in scenario || 'gym' in scenario || 'hiking' in scenario || 'cold' in scenario));
      if (impossible) {
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.error.message).toMatch(/can.t|cannot|need|no suitable/i);
        expect(generate).not.toHaveBeenCalled();
      } else {
        expect(result.ok).toBe(true);
        if (result.ok && result.value.output.kind === 'OUTFITS') for (const proposal of result.value.output.proposals) {
          const pieces = proposal.items.map(ref => records.find(piece => piece.id === ref.garmentId)!);
          expect(pieces.every(piece => piece.availability === 'AVAILABLE')).toBe(true);
          const names = pieces.map(piece => piece.label).join(' ');
          if ('social' in scenario) expect(names).not.toMatch(/hiking|cargo|running|flip-flops|athletic shorts/i);
          if ('gym' in scenario) expect(names).not.toMatch(/chino|linen|oxford|hiking boots|canvas|loafers|knit/i);
          if ('hiking' in scenario && variant !== 'no footwear records') expect(names).toContain('Hiking Boots');
          if ('cold' in scenario) expect(pieces.some(piece => piece.tags.category === 'LAYER')).toBe(true);
          if (variant === 'no footwear records') expect(result.value.notes?.join(' ')).toContain('clothing only');
          if (records.some(piece => piece.availability !== 'AVAILABLE' && practicalCandidates([piece], { occasion: scenario.occasion, temperatureC: scenario.temperatureC }).length)) expect(result.value.notes?.join(' ')).toMatch(/unavailable/i);
        }
      }
      expect(records).toEqual(before);
    });
  }
  // Every demo piece, in each unavailable state, across three distinct activities.
  for (const occasion of ['First date', 'Gym workout', 'Hiking']) for (let index = 0; index < DEMO_WARDROBE_ITEMS.length; index++) for (const status of ['LAUNDRY', 'WEARING', 'UNAVAILABLE'] as const) {
    it(`${occasion}: ${DEMO_WARDROBE_ITEMS[index].label} is ${status}`, async () => {
      const records = catalogue(); records[index].availability = status;
      const { result } = await recommend(records, { occasion, temperatureC: 22 });
      if (result.ok && result.value.output.kind === 'OUTFITS') {
        for (const proposal of result.value.output.proposals) expect(proposal.items.some(ref => ref.garmentId === records[index].id)).toBe(false);
        if (practicalCandidates(records, { occasion, temperatureC: 22 }).some(piece=>piece.id===records[index].id)) expect(result.value.notes?.join(' ')).toContain(records[index].label);
      } else if (!result.ok) expect(result.error.message).toMatch(/can.t|cannot|need|no suitable/i);
    });
  }
});

it('keeps good proposals when another proposal contains an unavailable garment', async () => {
  const records = catalogue(); const shirt = records.find(p => /Blue Oxford/.test(p.label))!, pants = records.find(p => /Beige Slim/.test(p.label))!, loafers = records.find(p => /Penny Loafers/.test(p.label))!, other = records.find(p => /White Linen/.test(p.label))!;
  other.availability = 'LAUNDRY';
  const { result } = await recommend(records, { occasion: 'First date', temperatureC: 22 }, { kind: 'OUTFITS', outfits: [
    { garmentIds: [other.id, pants.id, loafers.id], reason: 'Unavailable outfit.' },
    { garmentIds: [shirt.id, pants.id, loafers.id], reason: 'Ready outfit.' },
  ] });
  expect(result).toMatchObject({ ok: true, value: { output: { proposals: [{ items: [{ garmentId: shirt.id }, { garmentId: pants.id }, { garmentId: loafers.id }] }] }, notes: [expect.stringContaining('in the laundry')] } });
});
it('rejects the reported first-date proposal even when every wardrobe item is available', async () => {
  const records = catalogue();
  const bad = records.filter(p => /White Cotton|Orange MT500|Beach Flip/.test(p.label));
  const { result } = await recommend(records, { occasion: 'First date', temperatureC: 28 }, { kind: 'OUTFITS', outfits: [{ garmentIds: bad.map(p => p.id), reason: 'Suitable for a date.' }] });
  expect(result).toMatchObject({ ok: false, error: { code: 'INVALID_RESPONSE' } });
});
it('does not describe trousers when the selected bottom is shorts', () => {
  const records = catalogue(); const pieces = records.filter(p => /White Cotton|Orange MT500|Beach Flip/.test(p.label));
  const reason = groundedOutfitReason('Wear the White Cotton Crew-Neck Tee with Olive Cargo Hiking Trousers and green flip-flops.', pieces, { occasion: 'Beach' });
  expect(reason).toContain('Forclaz Orange MT500 Hiking Shorts');
  expect(reason).not.toContain('Trousers');
});

it.each(['First date, no hiking clothes', 'First date, avoid hiking boots', 'First date, not for hiking', 'First date, without running gear'])('keeps the positive date intent when the user excludes an activity: %s', occasion => {
  const selected = practicalCandidates(catalogue(), { occasion, temperatureC: 22 });
  expect(selected.some(piece => /Blue Oxford/.test(piece.label))).toBe(true);
  expect(selected.some(piece => piece.tags.category === 'SHOES')).toBe(true);
  expect(selected.some(piece => /hiking|running|cargo|flip-flops/i.test(piece.label))).toBe(false);
});
it('honors explicit exclusions without changing availability', () => {
  const records = catalogue();
  const selected = practicalCandidates(records, { occasion:'Beach', temperatureC:30, preferences:'No shorts. No accessories. No layers. Avoid flip-flops.' });
  expect(selected.some(piece => /shorts|flip-flops/i.test(piece.label) || ['ACCESSORY','LAYER'].includes(piece.tags.category))).toBe(false);
  expect(records.every(piece => piece.availability==='AVAILABLE')).toBe(true);
});
