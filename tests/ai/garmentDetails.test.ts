import { expect, it } from 'vitest';
import { garmentDetails, preferredBottoms } from '../../src/ai/garmentDetails.js';
import { garment, ids } from '../contracts/fixtures.js';
it('keeps generic pant style unknown and never infers fit/fabric from color/category', () => {
  const item = { ...garment(ids.bottom, 'BOTTOM'), label: 'pant' };
  expect(garmentDetails(item)).toMatchObject({ style: 'unknown', bottomShape: 'trousers' });
  expect(garmentDetails(item)).not.toHaveProperty('fit'); expect(garmentDetails(item)).not.toHaveProperty('fabric');
});
it.each(['swear pant', 'sweat pants', 'sweatpants', 'Grey joggers', 'Black track pants'])('recognizes the saved sporty bottom %s as a companion for a graphic tee', label => {
  const top = { ...garment(ids.top, 'TOP'), label: 'White graphic t-shirt' };
  const pants = { ...garment(ids.bottom, 'BOTTOM'), label };
  const formal = { ...garment(ids.dress, 'BOTTOM'), label: 'Tailored trousers' };
  expect(garmentDetails(pants).style).toBe('sporty');
  expect(preferredBottoms(top, [formal, pants], { occasion: 'Working out' })).toEqual([pants]);
  expect(pants.label).toBe(label);
});
it('prefers reviewed casual supporting pieces for a graphic tee while honoring requested contrast', () => {
  const top = { ...garment(ids.top, 'TOP'), label: 'White graphic tee' };
  const formal = { ...garment(ids.bottom, 'BOTTOM'), label: 'Tailored dress trousers' };
  const casual = { ...garment(ids.dress, 'BOTTOM'), label: 'Black jeans' };
  expect(preferredBottoms(top, [formal, casual], { occasion: 'Lunch' })).toEqual([casual]);
  expect(preferredBottoms(top, [{ ...formal, label: 'pant' }, casual], { occasion: 'Lunch' })).toEqual([casual]);
  expect(preferredBottoms(top, [formal, casual], { occasion: 'Lunch', preferences: 'high-low contrast' })).toEqual([formal, casual]);
  expect(preferredBottoms(top, [formal, casual], { occasion: 'Office', dressCode: 'formal' })).toEqual([formal, casual]);
  expect(preferredBottoms(top, [formal], { occasion: 'Lunch' })).toEqual([formal]);
});
