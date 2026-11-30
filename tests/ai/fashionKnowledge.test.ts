import { describe, expect, it } from 'vitest';
import { fashionKnowledge, FASHION_KNOWLEDGE_VERSION, FASHION_SOURCES } from '../../src/ai/fashionKnowledge.js';
import { outfitPrompt } from '../../src/ai/outfitProtocol.js';
import { createOutfitSelection } from '../../src/ai/outfitSelection.js';
import type { OutfitInferenceSnapshot } from '../../src/domain/index.js';
import { garment, ids } from '../contracts/fixtures.js';

function snapshot(): OutfitInferenceSnapshot {
  return { request: { occasion: 'Lunch' }, availableGarments: [garment(ids.top, 'TOP'), garment(ids.bottom, 'BOTTOM')], recentWear: [], ratings: [] };
}
const ruleIds = (input: OutfitInferenceSnapshot) => fashionKnowledge(input).principles.map(principle => principle.id);
describe('bounded fashion study context', () => {
  it('uses general principles without inventing color, pattern, fit or feedback when tags are unknown', () => {
    expect(ruleIds(snapshot())).toEqual(['unity-and-intent', 'occasion-and-layering', 'balance-and-emphasis']);
  });
  it('retrieves color and pattern guidance only when those details are present', () => {
    const input = snapshot();
    input.availableGarments = input.availableGarments.map(piece => ({ ...piece, tags: { ...piece.tags, colors: ['navy'], pattern: 'striped' } }));
    expect(ruleIds(input)).toContain('color-relationships'); expect(ruleIds(input)).toContain('pattern-and-rhythm');
    input.availableGarments = input.availableGarments.map(piece => ({ ...piece, tags: { ...piece.tags, pattern: 'solid' } }));
    expect(ruleIds(input)).not.toContain('pattern-and-rhythm');
  });
  it('includes proportion guidance for explicitly described silhouettes without creating fit metadata', () => {
    const input = snapshot(); input.request.preferences = 'I like oversized tops and wide-leg trousers.';
    const before = structuredClone(input);
    expect(ruleIds(input)).toContain('proportion-and-silhouette');
    expect(input).toEqual(before);
    expect(fashionKnowledge(input).principles.find(principle => principle.id === 'proportion-and-silhouette')?.guidance).toContain('Unknown fit stays unknown');
  });
  it('uses combination feedback and recent wear as context, without creating a permanent preference profile', () => {
    const input = snapshot();
    input.ratings = [{ garmentIds: [ids.top, ids.bottom], score: 5 }];
    expect(ruleIds(input)).toContain('feedback-and-rotation');
    input.ratings = []; input.recentWear = [{ garmentIds: [ids.top, ids.bottom], startedAt: '2026-11-29T00:00:00.000Z' }];
    expect(ruleIds(input)).toContain('feedback-and-rotation');
    expect(Object.keys(fashionKnowledge(input)).sort()).toEqual(['principles', 'version']);
  });
  it('keeps all relevant guidance bounded and its citations resolvable', () => {
    const input = snapshot(); input.request.preferences = 'Oversized tops';
    input.availableGarments = input.availableGarments.map(piece => ({ ...piece, tags: { ...piece.tags, colors: ['blue'], pattern: 'striped' } }));
    input.ratings = [{ garmentIds: [ids.top, ids.bottom], score: 2 }];
    const knowledge = fashionKnowledge(input);
    expect(knowledge.version).toBe(FASHION_KNOWLEDGE_VERSION); expect(knowledge.principles.length).toBeLessThanOrEqual(6);
    expect(knowledge.principles.map(principle => principle.guidance).join(' ').length).toBeLessThan(2_500);
    for (const principle of knowledge.principles) for (const id of principle.sourceIds) expect(FASHION_SOURCES.some(source => source.id === id)).toBe(true);
  });
  it.each([false, true])('adds the study guide to recommendation mode %s without changing the evidence or output grammar', selections => {
    const original = snapshot(); const selection = createOutfitSelection(original);
    const input = selections ? selection.modelSnapshot : original;
    const before = structuredClone(input);
    const request = outfitPrompt(input, selections);
    const text = (request.contents[0].parts[0] as { text: string }).text;
    const payload = JSON.parse(text.split('\n\n').at(-1)!);
    expect(payload.stylingKnowledge.version).toBe(FASHION_KNOWLEDGE_VERSION);
    expect(payload.availableGarments).toEqual(input.availableGarments);
    expect(payload.request).toEqual(input.request);
    expect(input).toEqual(before);
    expect(text).toContain('Current user preferences override generic design defaults');
    expect(selection.decode({ kind: 'OUTFITS', outfits: [{ top: 'G1', bottom: 'G2', reason: 'A simple combination for lunch.' }] })).toMatchObject({ kind: 'OUTFITS', outfits: [{ garmentIds: [ids.top, ids.bottom] }] });
  });
  it('uses garment names instead of leaking request-local references in clarification text', () => {
    const selection = createOutfitSelection(snapshot());
    expect(selection.decode({ kind: 'CLARIFICATION', question: 'Use G2 with the top (G1)?' })).toMatchObject({ question: 'Use Test BOTTOM with the top?' });
  });
});
