import { groundedOutfitReason } from '../../src/ai/outfitQuality.js';
import { describe, expect, it } from 'vitest';
import { readSavedChat, writeSavedChat, SAVED_CHAT_KEY } from '../../src/features/chat/savedChat.js';
import type { Message } from '../../src/features/chat/stylistTypes.js';
import { garment, ids, proposal } from '../contracts/fixtures.js';

function storage() {
  const values = new Map<string, string>();
  return { values, getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); }, removeItem: (key: string) => { values.delete(key); } };
}
const pieces = [garment(ids.top, 'TOP'), garment(ids.bottom, 'BOTTOM')];
const message: Message = { id: ids.request, role: 'assistant', text: 'Your outfit', outfits: {
  output: { kind: 'OUTFITS', proposals: [{ ...proposal(pieces), reason: groundedOutfitReason('', pieces, proposal(pieces).request) }] },
  garments: pieces.map(({ id, revision, label, tags }) => ({ id, revision, label, tags })),
  considered: 2, totalAvailable: 2, inferenceSource: 'on_device',
} };
describe('active chat persistence without photo/consent persistence', () => {
  it('restores exact chat text and outfit revisions without performing actions', () => {
    const local = storage(); expect(writeSavedChat(local, [message])).toBe(true);
    expect(readSavedChat(local)).toEqual([message]);
    expect(JSON.stringify(readSavedChat(local))).not.toContain('photoId');
  });
  it('restores mention bindings without executing or rebinding them by display name', () => {
    const local = storage();
    const selected: Message = { id: ids.request, role: 'user', text: 'Put @"Top" in laundry', mentions: [{token:'@"Top"',garmentId:ids.top}] };
    expect(writeSavedChat(local,[selected])).toBe(true); expect(readSavedChat(local)).toEqual([selected]);
  });
  it('projects out transient person photos, previews, approvals and pending mutations', () => {
    const local = storage();
    expect(writeSavedChat(local, [{ ...message, person: 'PRIVATE_PHOTO', preview: 'PRIVATE_PREVIEW', consent: true, confirmation: 'PENDING' } as Message])).toBe(true);
    expect(local.getItem(SAVED_CHAT_KEY)).not.toMatch(/PRIVATE|consent|confirmation/);
    expect(readSavedChat(local)).toEqual([message]);
  });
  it('clears the saved conversation when New chat/delete-all supplies an empty list', () => {
    const local = storage(); writeSavedChat(local, [message]);
    expect(writeSavedChat(local, [])).toBe(true); expect(local.getItem(SAVED_CHAT_KEY)).toBe(null);
    expect(readSavedChat(local)).toEqual([]);
  });
  it('restores an accepted outfit clarification with bounded request context and no pending executable action', () => {
    const local = storage(); const clarification: Message = { id: ids.request, role: 'assistant', text: 'Any pants preference?', outfitFollowup: { occasion: 'Lunch', preferences: 'Casual', time: '17:00', requiredGarmentIds: [ids.top] } };
    expect(writeSavedChat(local, [clarification])).toBe(true);
    expect(readSavedChat(local)).toEqual([clarification]);
    expect(local.getItem(SAVED_CHAT_KEY)).not.toContain('confirmation');
  });
  it('bounds restored history and rejects corrupt or unsupported records', () => {
    const local = storage(); writeSavedChat(local, Array.from({ length: 105 }, (_, i) => ({ ...message, id: crypto.randomUUID(), text: `Message ${i}` })));
    expect(readSavedChat(local)).toHaveLength(100); expect(readSavedChat(local)[0].text).toBe('Message 5');
    for (const raw of ['{', JSON.stringify({ schemaVersion: 2, messages: [] }), 'x'.repeat(1_000_001), JSON.stringify({ schemaVersion: 1, messages: [{ ...message, person: 'extra' }] })]) {
      local.setItem(SAVED_CHAT_KEY, raw); expect(readSavedChat(local)).toEqual([]);
    }
  });
  it('reports blocked storage without throwing or pretending it was saved', () => {
    const blocked = { getItem() { throw new Error(); }, setItem() { throw new Error(); }, removeItem() { throw new Error(); } };
    expect(readSavedChat(blocked)).toEqual([]); expect(writeSavedChat(blocked, [message])).toBe(false); expect(writeSavedChat(blocked, [])).toBe(false);
  });
});

it('preserves application-authored availability notes after reload', () => {
  const local = storage();
  const saved = { ...message, outfits: { ...message.outfits!, notes: ['Black loafers are in the laundry. Using ready-to-wear alternatives.'] } };
  expect(writeSavedChat(local, [saved])).toBe(true);
  expect(readSavedChat(local)[0].outfits?.notes).toEqual(saved.outfits.notes);
});
it('removes previously saved first-date flip-flop suggestions when restoring chat', () => {
  const local = storage();
  const pieces = [{...garment(ids.top, 'TOP'), label:'White tee'}, {...garment(ids.bottom, 'BOTTOM'), label:'Orange hiking shorts'}, {...garment(ids.dress, 'SHOES'), label:'Beach flip-flops'}];
  const saved = { ...message, outfits: { ...message.outfits!, garments: pieces.map(({id,revision,label,tags})=>({id,revision,label,tags})), output: {kind:'OUTFITS' as const, proposals:[{...proposal(pieces),request:{occasion:'First date'}}]} } };
  expect(writeSavedChat(local, [saved])).toBe(true);
  expect(readSavedChat(local)[0].outfits).toBeUndefined();
  expect(readSavedChat(local)[0].text).toContain('Ask for a fresh outfit');
});
